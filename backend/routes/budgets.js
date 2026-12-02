// routes/budgets.js — budgets: CRUD + versions + historical generator + approve/lock
const express = require('express');
const { pool } = require('../db');
const { authRequired, requirePerm } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const router = express.Router();

// GET /api/budgets?fy_id=&company_id=
router.get('/', authRequired, async (req, res) => {
  const p = []; let where = '1=1';
  if (req.query.fy_id)      { where += ' AND b.fy_id = ?';      p.push(+req.query.fy_id); }
  if (req.query.company_id) { where += ' AND b.company_id = ?'; p.push(+req.query.company_id); }
  const [rows] = await pool.query(
    `SELECT b.*, c.code AS company_code, c.name AS company_name
     FROM budgets b JOIN companies c ON c.id = b.company_id
     WHERE ${where} ORDER BY b.company_id, b.version_no DESC`, p
  );
  res.json(rows);
});

// GET /api/budgets/:id/lines
router.get('/:id/lines', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT bl.*, p.code AS product_code, p.name AS product_name, p.parent_product_id,
            CASE WHEN p.parent_product_id IS NULL THEN 'primary' ELSE 'sub' END AS product_level
     FROM budget_lines bl JOIN products p ON p.id = bl.product_id
     WHERE bl.budget_id = ? ORDER BY p.code, bl.period_month`, [req.params.id]
  );
  res.json(rows);
});

// POST /api/budgets  — create a new draft budget (manual)
// body: { fy_id, company_id, version_label, lines: [ { product_id, period_month, revenue_amount } ] }
// direct/indirect auto-computed from product cost % unless cost_is_fixed (then 0; revenue grows free)
router.post('/', authRequired, requirePerm('perm.add_budget'), async (req, res) => {
  const b = req.body || {};
  if (!b.fy_id || !b.company_id) return res.status(400).json({ error: 'fy_id and company_id required' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [vc] = await conn.query(
      'SELECT COALESCE(MAX(version_no),0)+1 AS next_v FROM budgets WHERE fy_id=? AND company_id=?',
      [b.fy_id, b.company_id]
    );
    const versionNo = vc[0].next_v;
    const [r] = await conn.query(
      `INSERT INTO budgets (fy_id, company_id, version_no, version_label, source, status, growth_pct, created_by, updated_by)
       VALUES (?,?,?,?, 'manual','draft', ?, ?, ?)`,
      [b.fy_id, b.company_id, versionNo, b.version_label || `v${versionNo}`, b.growth_pct || null, req.user.id, req.user.id]
    );
    const budgetId = r.insertId;
    if (Array.isArray(b.lines)) {
      for (const ln of b.lines) {
        const [[prod]] = await conn.query(
          'SELECT direct_cost_pct, indirect_cost_pct, cost_is_fixed, is_revenue_account FROM products WHERE id = ?',
          [ln.product_id]
        );
        if (!prod) continue;
        const dir  = (prod.is_revenue_account || prod.cost_is_fixed) ? 0 : +(Number(ln.revenue_amount) * prod.direct_cost_pct / 100).toFixed(3);
        const indir = (prod.is_revenue_account || prod.cost_is_fixed) ? 0 : +(Number(ln.revenue_amount) * prod.indirect_cost_pct / 100).toFixed(3);
        await conn.query(
          `INSERT INTO budget_lines (budget_id, product_id, period_month, revenue_amount, direct_cost, indirect_cost, notes)
           VALUES (?,?,?,?,?,?,?)
           ON DUPLICATE KEY UPDATE revenue_amount=VALUES(revenue_amount), direct_cost=VALUES(direct_cost), indirect_cost=VALUES(indirect_cost)`,
          [budgetId, ln.product_id, ln.period_month, ln.revenue_amount, dir, indir, ln.notes || null]
        );
      }
    }
    await conn.commit();
    await audit(req.user, 'CREATE', 'budget', budgetId, b.company_id, { version: versionNo, lines: (b.lines||[]).length }, req.ip);
    res.json({ id: budgetId, version_no: versionNo, ok: true });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

// PUT /api/budgets/:id  — edit lines of a NON-locked budget
router.put('/:id', authRequired, requirePerm('perm.add_budget'), async (req, res) => {
  const [[bg]] = await pool.query('SELECT is_locked FROM budgets WHERE id = ?', [req.params.id]);
  if (!bg) return res.status(404).json({ error: 'Budget not found' });
  if (bg.is_locked === 1) return res.status(423).json({ error: 'Budget is locked for the financial year' });
  const b = req.body || {};
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (b.version_label) await conn.query('UPDATE budgets SET version_label=?, updated_by=? WHERE id=?', [b.version_label, req.user.id, req.params.id]);
    if (Array.isArray(b.lines)) {
      await conn.query('DELETE FROM budget_lines WHERE budget_id = ?', [req.params.id]);
      for (const ln of b.lines) {
        const [[prod]] = await conn.query(
          'SELECT direct_cost_pct, indirect_cost_pct, cost_is_fixed, is_revenue_account FROM products WHERE id = ?', [ln.product_id]
        );
        if (!prod) continue;
        const dir  = (prod.is_revenue_account || prod.cost_is_fixed) ? 0 : +(Number(ln.revenue_amount) * prod.direct_cost_pct / 100).toFixed(3);
        const indir = (prod.is_revenue_account || prod.cost_is_fixed) ? 0 : +(Number(ln.revenue_amount) * prod.indirect_cost_pct / 100).toFixed(3);
        await conn.query(
          `INSERT INTO budget_lines (budget_id, product_id, period_month, revenue_amount, direct_cost, indirect_cost, notes)
           VALUES (?,?,?,?,?,?,?)`,
          [req.params.id, ln.product_id, ln.period_month, ln.revenue_amount, dir, indir, ln.notes || null]
        );
      }
    }
    await conn.commit();
    await audit(req.user, 'UPDATE', 'budget', req.params.id, null, { lines: (b.lines||[]).length }, req.ip);
    res.json({ ok: true });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

// POST /api/budgets/generate-historical
// body: { fy_id, company_id, source_fy_id, growth_pct, version_label }
// Auto-builds a new budget version by taking the source FY's actual revenue per (product, month)
// and applying growth_pct. Direct/indirect recomputed from current product cost %. Admin can edit after.
router.post('/generate-historical', authRequired, requirePerm('perm.generate_budget'), async (req, res) => {
  const b = req.body || {};
  if (!b.fy_id || !b.company_id || !b.source_fy_id) {
    return res.status(400).json({ error: 'fy_id, company_id, source_fy_id required' });
  }
  const growth = Number(b.growth_pct || 0);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [vc] = await conn.query(
      'SELECT COALESCE(MAX(version_no),0)+1 AS next_v FROM budgets WHERE fy_id=? AND company_id=?',
      [b.fy_id, b.company_id]
    );
    const versionNo = vc[0].next_v;
    const [r] = await conn.query(
      `INSERT INTO budgets (fy_id, company_id, version_no, version_label, source, status, growth_pct, created_by, updated_by)
       VALUES (?,?,?,?, 'historical','draft', ?, ?, ?)`,
      [b.fy_id, b.company_id, versionNo, b.version_label || `AutoGen +${growth}%`, growth, req.user.id, req.user.id]
    );
    const budgetId = r.insertId;
    // aggregate actual revenue per (product, month) from the source FY
    const [actuals] = await conn.query(
      `SELECT product_id, period_month, SUM(amount) AS amt
       FROM revenue WHERE fy_id = ? AND company_id = ?
       GROUP BY product_id, period_month`, [b.source_fy_id, b.company_id]
    );
    for (const a of actuals) {
      const [[prod]] = await conn.query(
        'SELECT direct_cost_pct, indirect_cost_pct, cost_is_fixed, is_revenue_account FROM products WHERE id = ?', [a.product_id]
      );
      if (!prod) continue;
      const rev = +(Number(a.amt) * (1 + growth / 100)).toFixed(3);
      const dir  = (prod.is_revenue_account || prod.cost_is_fixed) ? 0 : +(rev * prod.direct_cost_pct / 100).toFixed(3);
      const indir = (prod.is_revenue_account || prod.cost_is_fixed) ? 0 : +(rev * prod.indirect_cost_pct / 100).toFixed(3);
      await conn.query(
        `INSERT INTO budget_lines (budget_id, product_id, period_month, revenue_amount, direct_cost, indirect_cost)
         VALUES (?,?,?,?,?,?)`,
        [budgetId, a.product_id, a.period_month, rev, dir, indir]
      );
    }
    await conn.commit();
    await audit(req.user, 'GENERATE', 'budget', budgetId, b.company_id,
      { source_fy: b.source_fy_id, growth_pct: growth, version: versionNo }, req.ip);
    res.json({ id: budgetId, version_no: versionNo, lines: actuals.length, ok: true });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

// POST /api/budgets/:id/approve  — approve + LOCK budget for the FY
// (Any later edits would require a new version.)
router.post('/:id/approve', authRequired, requirePerm('perm.approve_budget'), async (req, res) => {
  const [[bg]] = await pool.query('SELECT fy_id, company_id, is_locked FROM budgets WHERE id = ?', [req.params.id]);
  if (!bg) return res.status(404).json({ error: 'Budget not found' });
  if (bg.is_locked === 1) return res.status(423).json({ error: 'Budget already locked' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // lock this budget and mark as approved
    await conn.query(
      `UPDATE budgets SET status='approved', is_locked=1, approved_by=?, approved_at=NOW(), updated_by=? WHERE id=?`,
      [req.user.id, req.user.id, req.params.id]
    );
    // archive any older approved/locked budgets for the same company+fy (keep history but inactive)
    await conn.query(
      `UPDATE budgets SET status='archived', is_locked=1
       WHERE fy_id=? AND company_id=? AND id <> ? AND is_locked=1`,
      [bg.fy_id, bg.company_id, req.params.id]
    );
    await conn.commit();
    await audit(req.user, 'APPROVE', 'budget', req.params.id, bg.company_id, { locked: true }, req.ip);
    res.json({ ok: true, locked: true });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

// GET /api/budgets/active?fy_id=&company_id=  — the latest approved-or-draft budget
router.get('/active/one', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT * FROM v_budget_active WHERE fy_id=? AND company_id=?`,
    [+req.query.fy_id, +req.query.company_id]
  );
  res.json(rows[0] || null);
});

// DELETE /api/budgets/:id  — delete a budget (only if NOT locked/approved)
router.delete('/:id', authRequired, requirePerm('perm.add_budget'), async (req, res) => {
  const [[bg]] = await pool.query('SELECT id, fy_id, company_id, is_locked, status FROM budgets WHERE id = ?', [req.params.id]);
  if (!bg) return res.status(404).json({ error: 'Budget not found' });
  if (bg.is_locked === 1 || bg.status === 'approved') {
    return res.status(423).json({ error: 'Approved/locked budgets cannot be deleted. They are locked for the financial year.' });
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM budget_lines WHERE budget_id = ?', [req.params.id]);
    await conn.query('DELETE FROM budgets WHERE id = ?', [req.params.id]);
    await conn.commit();
    await audit(req.user, 'DELETE', 'budget', req.params.id, bg.company_id, { version: bg.version_no }, req.ip);
    res.json({ ok: true });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally { conn.release(); }
});

module.exports = router;
