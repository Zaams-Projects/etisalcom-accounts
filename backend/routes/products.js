// routes/products.js — products: list tree, CRUD, promote/demote, cost % update
const express = require('express');
const { pool } = require('../db');
const { authRequired, requirePerm } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const { nextPrimaryProductCode, nextSubProductCode } = require('../services/codes');
const router = express.Router();

// GET /api/products?company_id=&fy_id=
router.get('/', authRequired, async (req, res) => {
  const params = [];
  let where = '1=1';
  if (req.query.company_id) { where += ' AND p.company_id = ?'; params.push(+req.query.company_id); }
  if (req.query.active !== undefined) { where += ' AND p.is_active = ?'; params.push(req.query.active === '1' ? 1 : 0); }
  const [rows] = await pool.query(
    `SELECT p.*, c.code AS company_code, c.name AS company_name,
            pp.code AS parent_code, pp.name AS parent_name
     FROM products p
     JOIN companies c ON c.id = p.company_id
     LEFT JOIN products pp ON pp.id = p.parent_product_id
     WHERE ${where}
     ORDER BY c.code, p.parent_product_id IS NULL DESC, p.code`, params
  );
  res.json(rows);
});

// GET /api/products/tree  — nested tree per company
router.get('/tree', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT p.id, p.company_id, c.code AS company_code, c.name AS company_name,
            p.code, p.name, p.parent_product_id, p.is_revenue_account,
            p.direct_cost_pct, p.indirect_cost_pct, p.cost_is_fixed, p.is_active
     FROM products p JOIN companies c ON c.id = p.company_id
     ORDER BY c.code, p.parent_product_id IS NULL DESC, p.code`
  );
  const byId = {};
  rows.forEach(r => { byId[r.id] = { ...r, children: [] }; });
  const forest = [];
  rows.forEach(r => {
    if (r.parent_product_id && byId[r.parent_product_id]) byId[r.parent_product_id].children.push(byId[r.id]);
    else forest.push(byId[r.id]);
  });
  res.json(forest);
});

// GET /api/products/next-code?company_id=&type=primary|sub&parent_id=
// Returns the system-generated code that WOULD be assigned next, so the UI can
// preview it on the create form. Read-only, no side effects.
router.get('/next-code', authRequired, async (req, res) => {
  const companyId = +req.query.company_id;
  if (!companyId) return res.status(400).json({ error: 'company_id required' });
  try {
    const type = (req.query.type || 'primary');
    let code;
    if (type === 'sub') {
      const parentId = +req.query.parent_id;
      if (!parentId) return res.status(400).json({ error: 'parent_id required for sub' });
      code = await nextSubProductCode(companyId, parentId);
    } else {
      code = await nextPrimaryProductCode(companyId);
    }
    res.json({ code });
  } catch (e) {
    res.status(e.statusCode || 500).json({ error: e.message });
  }
});

// POST /api/products  — create primary or sub product
// Body supports two modes:
//   (a) single company  : { company_id, code?, name, ... }
//   (b) all companies   : { company_ids: [...] | 'all', code?, name, ... }
// When `code` is omitted/blank the code is system-generated:
//   primary -> <CO>-P<NNN>   sub -> <PARENT>-<NN>
router.post('/', authRequired, requirePerm('perm.manage_products'), async (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: 'name required' });

  // Resolve the list of target companies.
  let companyIds = [];
  if (Array.isArray(b.company_ids) && b.company_ids.length) {
    companyIds = b.company_ids.map(Number);
  } else if (b.company_ids === 'all') {
    const [rows] = await pool.query("SELECT id FROM companies WHERE is_group = 0 AND is_active = 1 ORDER BY code");
    companyIds = rows.map(r => r.id);
  } else if (b.company_id) {
    companyIds = [+b.company_id];
  } else {
    return res.status(400).json({ error: 'company_id or company_ids required' });
  }
  if (!companyIds.length) return res.status(400).json({ error: 'No active companies selected' });

  // For a sub product the parent must already exist; fetch it once.
  let parent = null;
  if (b.parent_product_id) {
    const [[p]] = await pool.query('SELECT id, company_id, code FROM products WHERE id = ?', [b.parent_product_id]);
    if (!p) return res.status(400).json({ error: 'Parent product not found' });
    parent = p;
  }

  const conn = await pool.getConnection();
  const created = [];
  try {
    await conn.beginTransaction();
    for (const cid of companyIds) {
      // For multi-company sub creation, the parent linkage only applies to the
      // company that owns the parent; skip other companies (a sub cannot exist
      // without its primary in the same company).
      if (parent && parent.company_id !== cid) continue;

      // System-generate the code unless the caller supplied one.
      let code = (b.code || '').trim();
      if (!code) {
        code = parent
          ? await nextSubProductCode(cid, parent.id)
          : await nextPrimaryProductCode(cid);
      }

      const [r] = await conn.query(
        `INSERT INTO products (company_id, parent_product_id, code, name, description,
            is_revenue_account, direct_cost_pct, indirect_cost_pct, cost_is_fixed, unit_of_measure, created_by, updated_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [cid, parent ? parent.id : null, code, b.name, b.description || null,
         b.is_revenue_account ? 1 : 0, b.direct_cost_pct || 0, b.indirect_cost_pct || 0,
         b.cost_is_fixed ? 1 : 0, b.unit_of_measure || null, req.user.id, req.user.id]
      );
      created.push({ company_id: cid, id: r.insertId, code });
    }
    await conn.commit();
    await audit(req.user, 'CREATE', 'product', created.map(c => c.id).join(','), companyIds[0],
      { name: b.name, code: b.code || 'auto', companies: companyIds, count: created.length }, req.ip);
    res.json({ ok: true, created });
  } catch (e) {
    await conn.rollback();
    res.status(e.statusCode || 500).json({ error: e.message });
  } finally {
    conn.release();
  }
});

// PUT /api/products/:id  — edit (incl. cost %)
router.put('/:id', authRequired, requirePerm('perm.manage_products'), async (req, res) => {
  const b = req.body || {};
  await pool.query(
    `UPDATE products SET code=?, name=?, description=?, is_revenue_account=?, direct_cost_pct=?,
        indirect_cost_pct=?, cost_is_fixed=?, unit_of_measure=?, is_active=?, updated_by=? WHERE id=?`,
    [b.code, b.name, b.description || null, b.is_revenue_account ? 1 : 0,
     b.direct_cost_pct || 0, b.indirect_cost_pct || 0, b.cost_is_fixed ? 1 : 0,
     b.unit_of_measure || null, b.is_active === false ? 0 : 1, req.user.id, req.params.id]
  );
  // If cost % changed, reflect immediately on existing budget_lines that are NOT cost_is_fixed.
  if (b.direct_cost_pct !== undefined || b.indirect_cost_pct !== undefined) {
    await pool.query(
      `UPDATE budget_lines bl
       JOIN products p ON p.id = bl.product_id
       SET bl.direct_cost  = CASE WHEN p.cost_is_fixed = 1 THEN bl.direct_cost
                                  ELSE bl.revenue_amount * p.direct_cost_pct / 100 END,
           bl.indirect_cost = CASE WHEN p.cost_is_fixed = 1 THEN bl.indirect_cost
                                   ELSE bl.revenue_amount * p.indirect_cost_pct / 100 END
       WHERE bl.product_id = ?`, [req.params.id]
    );
  }
  await audit(req.user, 'UPDATE', 'product', req.params.id, b.company_id, b, req.ip);
  res.json({ ok: true });
});

// POST /api/products/:id/promote  — sub -> primary (admin)
// Removes parent linkage. Any children of this product become children of the (old) parent.
router.post('/:id/promote', authRequired, requirePerm('perm.manage_products'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT id, parent_product_id, company_id FROM products WHERE id = ?', [req.params.id]);
    if (!rows.length) { conn.release(); return res.status(404).json({ error: 'Not found' }); }
    if (!rows[0].parent_product_id) { conn.release(); return res.status(400).json({ error: 'Already a primary product' }); }
    const oldParent = rows[0].parent_product_id;
    // re-parent any children of this product to the old parent
    await conn.query('UPDATE products SET parent_product_id = ? WHERE parent_product_id = ?', [oldParent, req.params.id]);
    // promote this product
    await conn.query('UPDATE products SET parent_product_id = NULL, updated_by = ? WHERE id = ?', [req.user.id, req.params.id]);
    await conn.commit();
    await audit(req.user, 'PROMOTE', 'product', req.params.id, rows[0].company_id,
      { from_parent: oldParent, note: 'sub promoted to primary' }, req.ip);
    res.json({ ok: true });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally {
    conn.release();
  }
});

// POST /api/products/:id/demote   { new_parent_id }
// Make a primary product a sub of another primary product (admin).
router.post('/:id/demote', authRequired, requirePerm('perm.manage_products'), async (req, res) => {
  const { new_parent_id } = req.body || {};
  if (!new_parent_id) return res.status(400).json({ error: 'new_parent_id required' });
  if (+new_parent_id === +req.params.id) return res.status(400).json({ error: 'Cannot be own parent' });
  const [[me], [parent]] = await Promise.all([
    pool.query('SELECT id, parent_product_id, company_id FROM products WHERE id = ?', [req.params.id]),
    pool.query('SELECT id, parent_product_id, company_id FROM products WHERE id = ?', [new_parent_id])
  ]);
  if (!me.length) return res.status(404).json({ error: 'Product not found' });
  if (!parent.length) return res.status(404).json({ error: 'Parent not found' });
  if (me[0].company_id !== parent[0].company_id) return res.status(400).json({ error: 'Parent must be same company' });
  if (parent[0].parent_product_id) return res.status(400).json({ error: 'Parent must itself be a primary product' });
  // block cycles: new_parent cannot be a descendant of me
  const [desc] = await pool.query(
    `WITH RECURSIVE d AS (
       SELECT id FROM products WHERE parent_product_id = ?
       UNION ALL
       SELECT p.id FROM products p JOIN d ON p.parent_product_id = d.id
     ) SELECT id FROM d`, [req.params.id]
  );
  if (desc.some(d => d.id === +new_parent_id)) return res.status(400).json({ error: 'Cycle detected' });

  await pool.query('UPDATE products SET parent_product_id = ?, updated_by = ? WHERE id = ?',
    [new_parent_id, req.user.id, req.params.id]);
  await audit(req.user, 'DEMOTE', 'product', req.params.id, me[0].company_id,
    { to_parent: new_parent_id, note: 'primary demoted to sub' }, req.ip);
  res.json({ ok: true });
});

// DELETE /api/products/:id — soft delete
router.delete('/:id', authRequired, requirePerm('perm.manage_products'), async (req, res) => {
  await pool.query('UPDATE products SET is_active = 0, updated_by = ? WHERE id = ?', [req.user.id, req.params.id]);
  await audit(req.user, 'DELETE', 'product', req.params.id, null, {}, req.ip);
  res.json({ ok: true });
});

module.exports = router;
