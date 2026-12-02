// routes/config.js — configuration: trial balance, users, settings
const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { pool } = require('../db');
const { authRequired, requirePerm, requireRole } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const router = express.Router();

const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({ dest: uploadDir, limits: { fileSize: 25 * 1024 * 1024 } });

// ====================== TRIAL BALANCE ======================
// POST /api/config/trial-balance/upload  (multipart: file, fy_id, company_id, as_of_date)
router.post('/trial-balance/upload', authRequired, requirePerm('perm.upload_trial_balance'),
  upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'file required' });
    const { fy_id, company_id, as_of_date } = req.body || {};
    if (!fy_id || !company_id || !as_of_date) {
      return res.status(400).json({ error: 'fy_id, company_id, as_of_date required' });
    }
    const [r] = await pool.query(
      `INSERT INTO trial_balances (company_id, fy_id, file_name, uploaded_by, as_of_date, status)
       VALUES (?,?,?,?,?,'uploaded')`,
      [company_id, fy_id, req.file.originalname, req.user.id, as_of_date]
    );
    const tbId = r.insertId;
    // parse CSV (simple): account_code,account_name,debit,credit
    const csv = fs.readFileSync(req.file.path, 'utf8');
    const lines = csv.split(/\r?\n/).filter(l => l.trim());
    let totalDebit = 0, totalCredit = 0, inserted = 0;
    for (let i = 0; i < lines.length; i++) {
      const cells = lines[i].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
      if (i === 0 && /account.?code/i.test(cells[0])) continue; // header
      if (cells.length < 4) continue;
      const [code, name, debit, credit] = cells;
      const d = parseFloat(debit) || 0;
      const c = parseFloat(credit) || 0;
      totalDebit += d; totalCredit += c;
      await pool.query(
        `INSERT INTO trial_balance_lines (trial_balance_id, account_code, account_name, debit, credit, is_opening)
         VALUES (?,?,?,?,?,1)`,
        [tbId, code, name, d, c]
      );
      inserted++;
    }
    await pool.query('UPDATE trial_balances SET total_debit=?, total_credit=? WHERE id=?',
      [totalDebit, totalCredit, tbId]);
    await audit(req.user, 'UPLOAD', 'trial_balance', tbId, +company_id,
      { file: req.file.originalname, lines: inserted, balanced: Math.abs(totalDebit - totalCredit) < 0.01 }, req.ip);
    res.json({ id: tbId, lines: inserted, total_debit: totalDebit, total_credit: totalCredit,
               balanced: Math.abs(totalDebit - totalCredit) < 0.01 });
  });

// GET /api/config/trial-balance/template  — download a CSV template
router.get('/trial-balance/template', authRequired, (req, res) => {
  const csv = [
    'account_code,account_name,debit,credit',
    '1000,"Cash at Bank",150000,0',
    '1200,"Accounts Receivable",85000,0',
    '1500,"Inventory",42000,0',
    '2000,"Accounts Payable",0,68000',
    '3000,"Share Capital",0,500000',
    '4000,"Fiber Broadband Revenue",0,540000',
    '4200,"FTTR Revenue",0,260000',
    '5000,"Cost of Goods Sold - Fiber",420000,0',
    '6000,"Salaries and Wages",540000,0',
    '7000,"Rent and Facilities",120000,0',
    '8000,"Utilities",36000,0',
    '9000,"Depreciation",45000,0'
  ].join('\r\n') + '\r\n';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="trial-balance-template.csv"');
  res.send(csv);
});

// GET /api/config/trial-balance/list?company_id=
router.get('/trial-balance/list', authRequired, async (req, res) => {
  const p = []; let where = '1=1';
  if (req.query.company_id) { where += ' AND tb.company_id = ?'; p.push(+req.query.company_id); }
  const [rows] = await pool.query(
    `SELECT tb.id, tb.file_name, tb.as_of_date, tb.status, tb.total_debit, tb.total_credit,
            tb.uploaded_at, c.code AS company_code
     FROM trial_balances tb JOIN companies c ON c.id = tb.company_id
     WHERE ${where} ORDER BY tb.uploaded_at DESC`, p
  );
  res.json(rows);
});

// GET /api/config/trial-balance/:id/lines
router.get('/trial-balance/:id/lines', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT tbl.*, p.code AS product_code, p.name AS product_name,
            ec.code AS category_code, ec.name AS category_name
     FROM trial_balance_lines tbl
     LEFT JOIN products p ON p.id = tbl.product_id
     LEFT JOIN expense_categories ec ON ec.id = tbl.expense_category_id
     WHERE tbl.trial_balance_id = ? ORDER BY tbl.account_code`, [req.params.id]
  );
  res.json(rows);
});

// POST /api/config/trial-balance/:id/map  { mappings: [ { line_id, product_id?, expense_category_id? } ] }
router.post('/trial-balance/:id/map', authRequired, requirePerm('perm.upload_trial_balance'), async (req, res) => {
  const { mappings } = req.body || {};
  if (!Array.isArray(mappings)) return res.status(400).json({ error: 'mappings[] required' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const m of mappings) {
      await conn.query(
        'UPDATE trial_balance_lines SET product_id = ?, expense_category_id = ? WHERE id = ? AND trial_balance_id = ?',
        [m.product_id || null, m.expense_category_id || null, m.line_id, req.params.id]
      );
    }
    await conn.query("UPDATE trial_balances SET status='mapped' WHERE id = ?", [req.params.id]);
    await conn.commit();
    await audit(req.user, 'MAP', 'trial_balance', req.params.id, null, { count: mappings.length }, req.ip);
    res.json({ ok: true });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

// ====================== USERS ======================
const PERM_CATALOGUE = [
  'perm.manage_companies','perm.manage_products','perm.manage_agents','perm.set_targets',
  'perm.approve_targets','perm.manage_revenue','perm.manage_expenses','perm.manage_expense_categories',
  'perm.add_budget','perm.approve_budget','perm.generate_budget','perm.upload_trial_balance',
  'perm.manage_users','perm.view_reports','perm.export_data','perm.manage_settings','perm.backup_restore'
];

// GET /api/config/users
router.get('/users', authRequired, requirePerm('perm.manage_users'), async (req, res) => {
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.full_name, u.role, u.company_id, u.phone, u.whatsapp, u.is_active,
            u.last_login_at, c.code AS company_code, c.name AS company_name
     FROM users u LEFT JOIN companies c ON c.id = u.company_id
     ORDER BY u.email`
  );
  const [perms] = await pool.query('SELECT user_id, permission_code FROM user_permissions');
  const byUser = {};
  perms.forEach(p => { (byUser[p.user_id] ||= []).push(p.permission_code); });
  rows.forEach(r => { r.permissions = byUser[r.id] || []; });
  res.json({ users: rows, catalogue: PERM_CATALOGUE });
});

// POST /api/config/users  { email, full_name, password, role, company_id, phone, whatsapp, permissions[] }
router.post('/users', authRequired, requirePerm('perm.manage_users'), async (req, res) => {
  const b = req.body || {};
  if (!b.email || !b.full_name || !b.password) return res.status(400).json({ error: 'email, full_name, password required' });
  if (b.password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  const hash = bcrypt.hashSync(b.password, 10);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query(
      `INSERT INTO users (email, password_hash, full_name, role, company_id, phone, whatsapp, is_active)
       VALUES (?,?,?,?,?,?,?,1)`,
      [b.email.toLowerCase(), hash, b.full_name, b.role || 'viewer', b.company_id || null,
       b.phone || null, b.whatsapp || null]
    );
    const userId = r.insertId;
    if (Array.isArray(b.permissions)) {
      for (const p of b.permissions) {
        if (PERM_CATALOGUE.includes(p)) await conn.query(
          'INSERT INTO user_permissions (user_id, permission_code) VALUES (?,?)', [userId, p]
        );
      }
    }
    await conn.commit();
    await audit(req.user, 'CREATE', 'user', userId, b.company_id, { email: b.email, role: b.role }, req.ip);
    res.json({ id: userId, ok: true });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

// PUT /api/config/users/:id  { email, full_name, role, company_id, phone, whatsapp, is_active, permissions[], password? }
router.put('/users/:id', authRequired, requirePerm('perm.manage_users'), async (req, res) => {
  const b = req.body || {};
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (b.password) {
      if (b.password.length < 8) throw new Error('Password must be at least 8 characters');
      const hash = bcrypt.hashSync(b.password, 10);
      await conn.query(
        `UPDATE users SET email=?, full_name=?, role=?, company_id=?, phone=?, whatsapp=?, is_active=?, password_hash=? WHERE id=?`,
        [b.email.toLowerCase(), b.full_name, b.role, b.company_id || null, b.phone || null, b.whatsapp || null,
         b.is_active === false ? 0 : 1, hash, req.params.id]
      );
    } else {
      await conn.query(
        `UPDATE users SET email=?, full_name=?, role=?, company_id=?, phone=?, whatsapp=?, is_active=? WHERE id=?`,
        [b.email.toLowerCase(), b.full_name, b.role, b.company_id || null, b.phone || null, b.whatsapp || null,
         b.is_active === false ? 0 : 1, req.params.id]
      );
    }
    if (Array.isArray(b.permissions)) {
      await conn.query('DELETE FROM user_permissions WHERE user_id = ?', [req.params.id]);
      for (const p of b.permissions) {
        if (PERM_CATALOGUE.includes(p)) await conn.query(
          'INSERT INTO user_permissions (user_id, permission_code) VALUES (?,?)', [req.params.id, p]
        );
      }
    }
    await conn.commit();
    await audit(req.user, 'UPDATE', 'user', req.params.id, b.company_id, { email: b.email, role: b.role }, req.ip);
    res.json({ ok: true });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

// DELETE /api/config/users/:id  — deactivate (never hard delete)
router.delete('/users/:id', authRequired, requirePerm('perm.manage_users'), async (req, res) => {
  if (+req.params.id === req.user.id) return res.status(400).json({ error: 'Cannot deactivate yourself' });
  await pool.query('UPDATE users SET is_active = 0 WHERE id = ?', [req.params.id]);
  await audit(req.user, 'DELETE', 'user', req.params.id, null, {}, req.ip);
  res.json({ ok: true });
});

// GET /api/config/permissions  — the catalogue
router.get('/permissions', authRequired, (req, res) => res.json(PERM_CATALOGUE));

// ====================== SETTINGS ======================
// GET /api/config/settings
router.get('/settings', authRequired, async (req, res) => {
  const [rows] = await pool.query('SELECT `key`, value, category, description FROM settings ORDER BY category, `key`');
  const out = {};
  rows.forEach(r => { out[r.key] = { value: r.value, category: r.category, description: r.description }; });
  res.json(out);
});

// PUT /api/config/settings  { key: value, ... }  (admin)
router.put('/settings', authRequired, requirePerm('perm.manage_settings'), async (req, res) => {
  const entries = Object.entries(req.body || {});
  if (!entries.length) return res.status(400).json({ error: 'No settings provided' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const [k, v] of entries) {
      await conn.query(
        'UPDATE settings SET value = ? WHERE `key` = ?', [String(v), k]
      );
    }
    await conn.commit();
    await audit(req.user, 'UPDATE', 'settings', null, null, req.body, req.ip);
    res.json({ ok: true, updated: entries.length });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

module.exports = router;
