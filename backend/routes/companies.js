// routes/companies.js — companies + financial years
const express = require('express');
const { pool } = require('../db');
const { authRequired, requirePerm } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const router = express.Router();

// GET /api/companies — tree of companies (group + children)
router.get('/', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, code, name, legal_name, group_parent_id, is_group,
            logo_url, vat_no, cr_no, address, phone, email, currency, is_active
     FROM companies ORDER BY is_group DESC, code ASC`
  );
  // build a tree
  const byId = {};
  rows.forEach(r => { byId[r.id] = { ...r, children: [] }; });
  const tree = [];
  rows.forEach(r => {
    if (r.group_parent_id && byId[r.group_parent_id]) {
      byId[r.group_parent_id].children.push(byId[r.id]);
    } else {
      tree.push(byId[r.id]);
    }
  });
  res.json(tree);
});

// POST /api/companies — create a company (admin only)
router.post('/', authRequired, requirePerm('perm.manage_companies'), async (req, res) => {
  const b = req.body || {};
  if (!b.code || !b.name) return res.status(400).json({ error: 'code and name required' });
  const [r] = await pool.query(
    `INSERT INTO companies (code, name, legal_name, group_parent_id, is_group, logo_url, vat_no, cr_no,
                            address, phone, email, currency, fiscal_month_start, created_by, updated_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [b.code, b.name, b.legal_name || null, b.group_parent_id || null, b.is_group ? 1 : 0,
     b.logo_url || null, b.vat_no || null, b.cr_no || null, b.address || null, b.phone || null,
     b.email || null, b.currency || 'BHD', b.fiscal_month_start || 1, req.user.id, req.user.id]
  );
  await audit(req.user, 'CREATE', 'company', r.insertId, r.insertId, b, req.ip);
  res.json({ id: r.insertId, ok: true });
});

// PUT /api/companies/:id
router.put('/:id', authRequired, requirePerm('perm.manage_companies'), async (req, res) => {
  const b = req.body || {};
  await pool.query(
    `UPDATE companies SET code=?, name=?, legal_name=?, group_parent_id=?, is_group=?, logo_url=?,
        vat_no=?, cr_no=?, address=?, phone=?, email=?, currency=?, fiscal_month_start=?,
        is_active=?, updated_by=?
     WHERE id=?`,
    [b.code, b.name, b.legal_name || null, b.group_parent_id || null, b.is_group ? 1 : 0,
     b.logo_url || null, b.vat_no || null, b.cr_no || null, b.address || null, b.phone || null,
     b.email || null, b.currency || 'BHD', b.fiscal_month_start || 1,
     b.is_active === false ? 0 : 1, req.user.id, req.params.id]
  );
  await audit(req.user, 'UPDATE', 'company', req.params.id, +req.params.id, b, req.ip);
  res.json({ ok: true });
});

// PATCH /api/companies/:id/active  — activate/deactivate a company (soft delete)
router.patch('/:id/active', authRequired, requirePerm('perm.manage_companies'), async (req, res) => {
  const active = req.body && req.body.is_active === false ? 0 : 1;
  await pool.query('UPDATE companies SET is_active=?, updated_by=? WHERE id=?',
    [active, req.user.id, req.params.id]);
  await audit(req.user, active ? 'ACTIVATE' : 'DEACTIVATE', 'company', req.params.id,
    +req.params.id, { is_active: active }, req.ip);
  res.json({ ok: true, is_active: active });
});

// ---- Financial years ----
// GET /api/financial-years
router.get('/financial-years/list', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, company_id, fy_code, start_date, end_date, is_closed, is_active
     FROM financial_years ORDER BY start_date DESC`
  );
  res.json(rows);
});

// POST /api/financial-years
router.post('/financial-years', authRequired, requirePerm('perm.manage_settings'), async (req, res) => {
  const b = req.body || {};
  if (!b.fy_code || !b.start_date || !b.end_date) {
    return res.status(400).json({ error: 'fy_code, start_date, end_date required' });
  }
  const [r] = await pool.query(
    `INSERT INTO financial_years (company_id, fy_code, start_date, end_date, is_closed, is_active)
     VALUES (?,?,?,?,?,?)`,
    [b.company_id || null, b.fy_code, b.start_date, b.end_date, b.is_closed ? 1 : 0, 1]
  );
  await audit(req.user, 'CREATE', 'financial_year', r.insertId, null, b, req.ip);
  res.json({ id: r.insertId, ok: true });
});

// POST /api/companies/financial-years/:id/close — close a financial year (read-only after)
router.post('/financial-years/:id/close', authRequired, requirePerm('perm.manage_settings'), async (req, res) => {
  await pool.query('UPDATE financial_years SET is_closed = 1 WHERE id = ?', [req.params.id]);
  await audit(req.user, 'CLOSE', 'financial_year', req.params.id, null, { closed: true }, req.ip);
  res.json({ ok: true });
});

module.exports = router;
