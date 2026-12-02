// routes/finance.js — revenue + expenses + expense categories + shared allocation + CSV import
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const { pool } = require('../db');
const { authRequired, requirePerm } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const router = express.Router();
const upload = multer({ dest: require('os').tmpdir(), limits: { fileSize: 10 * 1024 * 1024 } });

// ============================ REVENUE ============================

// GET /api/revenue?fy_id=&company_id=&product_id=&from=&to=
router.get('/', authRequired, async (req, res) => {
  const p = []; let where = '1=1';
  if (req.query.fy_id)      { where += ' AND r.fy_id = ?';      p.push(+req.query.fy_id); }
  if (req.query.company_id) { where += ' AND r.company_id = ?'; p.push(+req.query.company_id); }
  if (req.query.product_id) { where += ' AND r.product_id = ?'; p.push(+req.query.product_id); }
  if (req.query.agent_id)   { where += ' AND r.agent_id = ?';   p.push(+req.query.agent_id); }
  if (req.query.from)       { where += ' AND r.txn_date >= ?';  p.push(req.query.from); }
  if (req.query.to)         { where += ' AND r.txn_date <= ?';  p.push(req.query.to); }
  const [rows] = await pool.query(
    `SELECT r.*, c.code AS company_code, p.code AS product_code, p.name AS product_name,
            a.code AS agent_code, a.name AS agent_name
     FROM revenue r
     JOIN companies c ON c.id = r.company_id
     JOIN products p ON p.id = r.product_id
     LEFT JOIN sales_agents a ON a.id = r.agent_id
     WHERE ${where} ORDER BY r.txn_date DESC, r.id DESC LIMIT 2000`, p
  );
  res.json(rows);
});

// POST /api/revenue  (single)
router.post('/', authRequired, requirePerm('perm.manage_revenue'), async (req, res) => {
  const b = req.body || {};
  if (!b.fy_id || !b.company_id || !b.product_id || !b.txn_date || b.amount == null) {
    return res.status(400).json({ error: 'fy_id, company_id, product_id, txn_date, amount required' });
  }
  const d = new Date(b.txn_date);
  const [r] = await pool.query(
    `INSERT INTO revenue (fy_id, company_id, product_id, agent_id, txn_date, period_month, period_year,
        amount, quantity, is_shared, reference_no, description, created_by, updated_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [b.fy_id, b.company_id, b.product_id, b.agent_id || null, b.txn_date,
     d.getMonth() + 1, d.getFullYear(), b.amount, b.quantity || null,
     b.is_shared ? 1 : 0, b.reference_no || null, b.description || null, req.user.id, req.user.id]
  );
  await audit(req.user, 'CREATE', 'revenue', r.insertId, b.company_id, b, req.ip);
  res.json({ id: r.insertId, ok: true });
});

// PUT /api/revenue/:id
router.put('/:id', authRequired, requirePerm('perm.manage_revenue'), async (req, res) => {
  const b = req.body || {};
  const d = new Date(b.txn_date);
  await pool.query(
    `UPDATE revenue SET product_id=?, agent_id=?, txn_date=?, period_month=?, period_year=?, amount=?,
        quantity=?, is_shared=?, reference_no=?, description=?, updated_by=? WHERE id=?`,
    [b.product_id, b.agent_id || null, b.txn_date, d.getMonth()+1, d.getFullYear(), b.amount,
     b.quantity || null, b.is_shared ? 1 : 0, b.reference_no || null, b.description || null,
     req.user.id, req.params.id]
  );
  await audit(req.user, 'UPDATE', 'revenue', req.params.id, b.company_id, b, req.ip);
  res.json({ ok: true });
});

// DELETE /api/revenue/:id
router.delete('/:id', authRequired, requirePerm('perm.manage_revenue'), async (req, res) => {
  await pool.query('DELETE FROM revenue WHERE id = ?', [req.params.id]);
  await audit(req.user, 'DELETE', 'revenue', req.params.id, null, {}, req.ip);
  res.json({ ok: true });
});

// POST /api/revenue/:id/allocate  { allocations: [ { to_company_id, pct } ] }
// Splits a shared revenue across companies; writes to allocations + sets allocated_amount per share.
router.post('/:id/allocate', authRequired, requirePerm('perm.manage_revenue'), async (req, res) => {
  const { allocations } = req.body || {};
  if (!Array.isArray(allocations) || !allocations.length) return res.status(400).json({ error: 'allocations[] required' });
  const sumPct = allocations.reduce((s, a) => s + Number(a.pct), 0);
  if (Math.abs(sumPct - 100) > 0.001) return res.status(400).json({ error: 'Allocation pct must sum to 100' });
  const [[rev]] = await pool.query('SELECT id, fy_id, company_id, amount FROM revenue WHERE id = ?', [req.params.id]);
  if (!rev) return res.status(404).json({ error: 'Revenue not found' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM allocations WHERE source_type = "revenue" AND source_id = ?', [rev.id]);
    let allocatedTotal = 0;
    for (const a of allocations) {
      const amt = +(Number(rev.amount) * Number(a.pct) / 100).toFixed(3);
      allocatedTotal += amt;
      await conn.query(
        `INSERT INTO allocations (fy_id, source_type, source_id, from_company_id, to_company_id, allocated_amount, allocation_pct, basis)
         VALUES (?,?,?,?,?,?,?,?)`,
        [rev.fy_id, 'revenue', rev.id, rev.company_id, a.to_company_id, amt, a.pct, a.basis || 'manual']
      );
    }
    await conn.query('UPDATE revenue SET is_shared = 1, allocated_amount = ? WHERE id = ?', [allocatedTotal, rev.id]);
    await conn.commit();
    await audit(req.user, 'ALLOCATE', 'revenue', rev.id, rev.company_id, { allocations }, req.ip);
    res.json({ ok: true, allocated: allocatedTotal });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

// ============================ REVENUE CSV IMPORT ============================
//
// POST /api/revenue/import  (multipart: file)
// CSV columns: company_code, product_code, agent_code, txn_date, amount, quantity, reference_no, description
// agent_code may be blank. The FY is derived from txn_date's year against the
// financial_years table; if no FY covers the date the row is rejected.
// Designed to load 3 years of historical revenue in one upload.
router.post('/import', authRequired, requirePerm('perm.manage_revenue'), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'CSV file required' });
  const csv = fs.readFileSync(req.file.path, 'utf8');
  fs.unlink(req.file.path, () => {});
  const lines = csv.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return res.status(400).json({ error: 'CSV is empty (header only)' });

  const [cos] = await pool.query('SELECT id, code FROM companies');
  const [prods] = await pool.query('SELECT id, company_id, code FROM products');
  const [agents] = await pool.query('SELECT id, company_id, code FROM sales_agents');
  const [fys] = await pool.query('SELECT id, fy_code, start_date, end_date FROM financial_years');
  const coByCode = new Map(cos.map(c => [c.code, c]));
  const prodByCo = new Map(prods.map(p => [`${p.company_id}:${p.code}`, p]));
  const agentByCo = new Map(agents.map(a => [`${a.company_id}:${a.code}`, a]));
  const fyFor = (d) => fys.find(f => d >= f.start_date && d <= f.end_date);

  const conn = await pool.getConnection();
  const result = { imported: 0, errors: [] };
  try {
    await conn.beginTransaction();
    for (let i = 1; i < lines.length; i++) {
      const cells = lines[i].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
      const [companyCode, productCode, agentCode, txnDate, amount, quantity, referenceNo, ...descParts] = cells;
      const ln = i + 1;
      const co = coByCode.get(companyCode);
      if (!co) { result.errors.push(`row ${ln}: unknown company "${companyCode}"`); continue; }
      const prod = prodByCo.get(`${co.id}:${productCode}`);
      if (!prod) { result.errors.push(`row ${ln}: unknown product "${productCode}" for ${companyCode}`); continue; }
      if (!txnDate || !/^\d{4}-\d{2}-\d{2}$/.test(txnDate)) { result.errors.push(`row ${ln}: bad date "${txnDate}"`); continue; }
      const amt = parseFloat(amount);
      if (!isFinite(amt)) { result.errors.push(`row ${ln}: bad amount "${amount}"`); continue; }
      const fy = fyFor(txnDate);
      if (!fy) { result.errors.push(`row ${ln}: no financial year covers ${txnDate}`); continue; }
      const agent = agentCode ? agentByCo.get(`${co.id}:${agentCode}`) : null;
      const d = new Date(txnDate);
      await conn.query(
        `INSERT INTO revenue (fy_id, company_id, product_id, agent_id, txn_date, period_month, period_year,
            amount, quantity, reference_no, description, created_by, updated_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [fy.id, co.id, prod.id, agent ? agent.id : null, txnDate,
         d.getMonth() + 1, d.getFullYear(), amt, quantity || null,
         referenceNo || null, descParts.join(',').trim() || null, req.user.id, req.user.id]
      );
      result.imported++;
    }
    await conn.commit();
    await audit(req.user, 'IMPORT', 'revenue', null, null, { imported: result.imported, errors: result.errors.length }, req.ip);
    res.json({ ok: true, ...result });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally {
    conn.release();
  }
});

// GET /api/revenue/import/template
router.get('/import/template', authRequired, (req, res) => {
  const csv = [
    'company_code,product_code,agent_code,txn_date,amount,quantity,reference_no,description',
    'ETEL,FIBER-ENT,ETEL-SA001,2024-03-31,38000,,INV-2401,Enterprise fiber Q1 2024',
    'ETEL,FIBER-ENT,ETEL-SA001,2025-03-31,40000,,INV-2501,Enterprise fiber Q1 2025',
    'EICT,CLOUD, EICT-SA001 ,2024-06-30,44000,,INV-2402,Cloud Q2 2024',
    'EFIN,LEASE,EFIN-SA001,2024-12-31,75000,,INV-2403,Lease income Dec 2024'
  ].join('\r\n') + '\r\n';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="revenue-template.csv"');
  res.send(csv);
});

// ============================ EXPENSES ============================

// GET /api/expenses?fy_id=&company_id=&category_id=&from=&to=
router.get('/', authRequired, async (req, res) => {
  const p = []; let where = '1=1';
  if (req.query.fy_id)      { where += ' AND e.fy_id = ?';      p.push(+req.query.fy_id); }
  if (req.query.company_id) { where += ' AND e.company_id = ?'; p.push(+req.query.company_id); }
  if (req.query.category_id){ where += ' AND e.expense_category_id = ?'; p.push(+req.query.category_id); }
  if (req.query.product_id) { where += ' AND e.product_id = ?'; p.push(+req.query.product_id); }
  if (req.query.from)       { where += ' AND e.txn_date >= ?';  p.push(req.query.from); }
  if (req.query.to)         { where += ' AND e.txn_date <= ?';  p.push(req.query.to); }
  const [rows] = await pool.query(
    `SELECT e.*, c.code AS company_code, ec.code AS category_code, ec.name AS category_name,
            ec.is_direct, p.code AS product_code, p.name AS product_name
     FROM expenses e
     JOIN companies c ON c.id = e.company_id
     JOIN expense_categories ec ON ec.id = e.expense_category_id
     LEFT JOIN products p ON p.id = e.product_id
     WHERE ${where} ORDER BY e.txn_date DESC, e.id DESC LIMIT 2000`, p
  );
  res.json(rows);
});

// POST /api/expenses
router.post('/', authRequired, requirePerm('perm.manage_expenses'), async (req, res) => {
  const b = req.body || {};
  if (!b.fy_id || !b.company_id || !b.expense_category_id || !b.txn_date || b.amount == null) {
    return res.status(400).json({ error: 'fy_id, company_id, expense_category_id, txn_date, amount required' });
  }
  const d = new Date(b.txn_date);
  const [r] = await pool.query(
    `INSERT INTO expenses (fy_id, company_id, product_id, expense_category_id, txn_date, period_month, period_year,
        amount, is_shared, reference_no, description, created_by, updated_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [b.fy_id, b.company_id, b.product_id || null, b.expense_category_id, b.txn_date,
     d.getMonth()+1, d.getFullYear(), b.amount, b.is_shared ? 1 : 0, b.reference_no || null,
     b.description || null, req.user.id, req.user.id]
  );
  await audit(req.user, 'CREATE', 'expense', r.insertId, b.company_id, b, req.ip);
  res.json({ id: r.insertId, ok: true });
});

// PUT /api/expenses/:id
router.put('/:id', authRequired, requirePerm('perm.manage_expenses'), async (req, res) => {
  const b = req.body || {};
  const d = new Date(b.txn_date);
  await pool.query(
    `UPDATE expenses SET product_id=?, expense_category_id=?, txn_date=?, period_month=?, period_year=?,
        amount=?, is_shared=?, reference_no=?, description=?, updated_by=? WHERE id=?`,
    [b.product_id || null, b.expense_category_id, b.txn_date, d.getMonth()+1, d.getFullYear(),
     b.amount, b.is_shared ? 1 : 0, b.reference_no || null, b.description || null, req.user.id, req.params.id]
  );
  await audit(req.user, 'UPDATE', 'expense', req.params.id, b.company_id, b, req.ip);
  res.json({ ok: true });
});

// DELETE /api/expenses/:id
router.delete('/:id', authRequired, requirePerm('perm.manage_expenses'), async (req, res) => {
  await pool.query('DELETE FROM expenses WHERE id = ?', [req.params.id]);
  await audit(req.user, 'DELETE', 'expense', req.params.id, null, {}, req.ip);
  res.json({ ok: true });
});

// POST /api/expenses/:id/allocate — same pattern as revenue
router.post('/:id/allocate', authRequired, requirePerm('perm.manage_expenses'), async (req, res) => {
  const { allocations } = req.body || {};
  if (!Array.isArray(allocations) || !allocations.length) return res.status(400).json({ error: 'allocations[] required' });
  const sumPct = allocations.reduce((s, a) => s + Number(a.pct), 0);
  if (Math.abs(sumPct - 100) > 0.001) return res.status(400).json({ error: 'Allocation pct must sum to 100' });
  const [[exp]] = await pool.query('SELECT id, fy_id, company_id, amount FROM expenses WHERE id = ?', [req.params.id]);
  if (!exp) return res.status(404).json({ error: 'Expense not found' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM allocations WHERE source_type = "expense" AND source_id = ?', [exp.id]);
    let allocatedTotal = 0;
    for (const a of allocations) {
      const amt = +(Number(exp.amount) * Number(a.pct) / 100).toFixed(3);
      allocatedTotal += amt;
      await conn.query(
        `INSERT INTO allocations (fy_id, source_type, source_id, from_company_id, to_company_id, allocated_amount, allocation_pct, basis)
         VALUES (?,?,?,?,?,?,?,?)`,
        [exp.fy_id, 'expense', exp.id, exp.company_id, a.to_company_id, amt, a.pct, a.basis || 'manual']
      );
    }
    await conn.query('UPDATE expenses SET is_shared = 1, allocated_amount = ? WHERE id = ?', [allocatedTotal, exp.id]);
    await conn.commit();
    await audit(req.user, 'ALLOCATE', 'expense', exp.id, exp.company_id, { allocations }, req.ip);
    res.json({ ok: true, allocated: allocatedTotal });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

// ============================ EXPENSE CSV IMPORT ============================
//
// POST /api/expenses/import  (multipart: file)
// CSV columns: company_code, category_code, product_code, txn_date, amount, is_shared, reference_no, description
// product_code may be blank (company-level expense). category_code is matched
// against the expense_categories table (shared categories match any company;
// company-specific categories match only that company). Loads 3 years of
// direct + indirect expense data so the dashboard graphs populate.
router.post('/import', authRequired, requirePerm('perm.manage_expenses'), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'CSV file required' });
  const csv = fs.readFileSync(req.file.path, 'utf8');
  fs.unlink(req.file.path, () => {});
  const lines = csv.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return res.status(400).json({ error: 'CSV is empty (header only)' });

  const [cos] = await pool.query('SELECT id, code FROM companies');
  const [cats] = await pool.query('SELECT id, company_id, code FROM expense_categories');
  const [prods] = await pool.query('SELECT id, company_id, code FROM products');
  const [fys] = await pool.query('SELECT id, fy_code, start_date, end_date FROM financial_years');
  const coByCode = new Map(cos.map(c => [c.code, c]));
  // shared category (company_id NULL) matches any company; company-specific only its own
  const catFor = (companyId, code) =>
    cats.find(c => c.code === code && (c.company_id === null || c.company_id === companyId));
  const prodByCo = new Map(prods.map(p => [`${p.company_id}:${p.code}`, p]));
  const fyFor = (d) => fys.find(f => d >= f.start_date && d <= f.end_date);

  const conn = await pool.getConnection();
  const result = { imported: 0, errors: [] };
  try {
    await conn.beginTransaction();
    for (let i = 1; i < lines.length; i++) {
      const cells = lines[i].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
      const [companyCode, categoryCode, productCode, txnDate, amount, isShared, referenceNo, ...descParts] = cells;
      const ln = i + 1;
      const co = coByCode.get(companyCode);
      if (!co) { result.errors.push(`row ${ln}: unknown company "${companyCode}"`); continue; }
      const cat = catFor(co.id, categoryCode);
      if (!cat) { result.errors.push(`row ${ln}: unknown category "${categoryCode}" for ${companyCode}`); continue; }
      if (!txnDate || !/^\d{4}-\d{2}-\d{2}$/.test(txnDate)) { result.errors.push(`row ${ln}: bad date "${txnDate}"`); continue; }
      const amt = parseFloat(amount);
      if (!isFinite(amt)) { result.errors.push(`row ${ln}: bad amount "${amount}"`); continue; }
      const fy = fyFor(txnDate);
      if (!fy) { result.errors.push(`row ${ln}: no financial year covers ${txnDate}`); continue; }
      const prod = productCode ? prodByCo.get(`${co.id}:${productCode}`) : null;
      const d = new Date(txnDate);
      await conn.query(
        `INSERT INTO expenses (fy_id, company_id, product_id, expense_category_id, txn_date, period_month, period_year,
            amount, is_shared, reference_no, description, created_by, updated_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [fy.id, co.id, prod ? prod.id : null, cat.id, txnDate,
         d.getMonth() + 1, d.getFullYear(), amt, isShared === '1' || isShared.toLowerCase() === 'true' ? 1 : 0,
         referenceNo || null, descParts.join(',').trim() || null, req.user.id, req.user.id]
      );
      result.imported++;
    }
    await conn.commit();
    await audit(req.user, 'IMPORT', 'expense', null, null, { imported: result.imported, errors: result.errors.length }, req.ip);
    res.json({ ok: true, ...result });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally {
    conn.release();
  }
});

// GET /api/expenses/import/template
router.get('/import/template', authRequired, (req, res) => {
  const csv = [
    'company_code,category_code,product_code,txn_date,amount,is_shared,reference_no,description',
    'ETEL,COGS-D-FIBER,FIBER,2024-03-31,52000,0,JV-2401,Fiber COGS Q1 2024',
    'ETEL,SALARIES,,2024-12-31,180000,1,PAY-2401,Salaries Telecom 2024',
    'EICT,COGS-D-HW,HARDWARE,2025-03-31,14000,0,JV-2505,Cloud hardware Q1 2025',
    'EFIN,COGS-D-INT,LEASE,2024-12-31,45000,0,JV-2415,Interest on lease book 2024',
    'ETEL,RENT,,2025-06-30,24000,1,JV-2510,Rent Telecom H1 2025'
  ].join('\r\n') + '\r\n';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="expense-template.csv"');
  res.send(csv);
});

// ================= EXPENSE CATEGORIES =================

// GET /api/expenses/categories/list
router.get('/categories/list', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT ec.*, c.code AS company_code
     FROM expense_categories ec LEFT JOIN companies c ON c.id = ec.company_id
     WHERE ec.is_active = 1 ORDER BY ec.is_direct DESC, ec.name`
  );
  res.json(rows);
});

// POST /api/expenses/categories
router.post('/categories', authRequired, requirePerm('perm.manage_expense_categories'), async (req, res) => {
  const b = req.body || {};
  if (!b.code || !b.name) return res.status(400).json({ error: 'code and name required' });
  const [r] = await pool.query(
    `INSERT INTO expense_categories (company_id, code, name, is_direct, is_shared, allocation_basis, parent_category_id)
     VALUES (?,?,?,?,?,?,?)`,
    [b.company_id || null, b.code, b.name, b.is_direct ? 1 : 0, b.is_shared ? 1 : 0,
     b.allocation_basis || 'revenue', b.parent_category_id || null]
  );
  await audit(req.user, 'CREATE', 'expense_category', r.insertId, b.company_id, b, req.ip);
  res.json({ id: r.insertId, ok: true });
});

// PUT /api/expenses/categories/:id
router.put('/categories/:id', authRequired, requirePerm('perm.manage_expense_categories'), async (req, res) => {
  const b = req.body || {};
  await pool.query(
    `UPDATE expense_categories SET code=?, name=?, is_direct=?, is_shared=?, allocation_basis=?, is_active=? WHERE id=?`,
    [b.code, b.name, b.is_direct ? 1 : 0, b.is_shared ? 1 : 0, b.allocation_basis || 'revenue',
     b.is_active === false ? 0 : 1, req.params.id]
  );
  await audit(req.user, 'UPDATE', 'expense_category', req.params.id, b.company_id, b, req.ip);
  res.json({ ok: true });
});

// DELETE /api/expenses/categories/:id — soft delete
router.delete('/categories/:id', authRequired, requirePerm('perm.manage_expense_categories'), async (req, res) => {
  await pool.query('UPDATE expense_categories SET is_active = 0 WHERE id = ?', [req.params.id]);
  await audit(req.user, 'DELETE', 'expense_category', req.params.id, null, {}, req.ip);
  res.json({ ok: true });
});

module.exports = router;
