// routes/agents.js — sales agents + multi-product targets + approval/lock + email
const express = require('express');
const { pool } = require('../db');
const { authRequired, requirePerm } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const notify = require('../services/notify');
const { nextAgentCode } = require('../services/codes');
const router = express.Router();

// GET /api/agents?company_id=
router.get('/', authRequired, async (req, res) => {
  const params = [];
  let where = '1=1';
  if (req.query.company_id) { where += ' AND a.company_id = ?'; params.push(+req.query.company_id); }
  const [rows] = await pool.query(
    `SELECT a.id, a.company_id, c.code AS company_code, c.name AS company_name,
            a.code, a.name, a.email, a.phone, a.whatsapp, a.designation, a.hire_date, a.is_active
     FROM sales_agents a JOIN companies c ON c.id = a.company_id
     WHERE ${where} ORDER BY c.code, a.code`, params
  );
  res.json(rows);
});

// POST /api/agents
// `code` is optional: when omitted the system generates <CO>-SA<NNN>.
router.post('/', authRequired, requirePerm('perm.manage_agents'), async (req, res) => {
  const b = req.body || {};
  if (!b.company_id || !b.name) return res.status(400).json({ error: 'company_id, name required' });
  const code = (b.code || '').trim() || await nextAgentCode(b.company_id);
  const [r] = await pool.query(
    `INSERT INTO sales_agents (company_id, code, name, email, phone, whatsapp, designation, hire_date, created_by, updated_by)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [b.company_id, code, b.name, b.email || null, b.phone || null, b.whatsapp || null,
     b.designation || null, b.hire_date || null, req.user.id, req.user.id]
  );
  await audit(req.user, 'CREATE', 'agent', r.insertId, b.company_id, { ...b, code }, req.ip);
  res.json({ id: r.insertId, code, ok: true });
});

// GET /api/agents/next-code?company_id=  — preview the next auto-generated agent code
router.get('/next-code', authRequired, async (req, res) => {
  const companyId = +req.query.company_id;
  if (!companyId) return res.status(400).json({ error: 'company_id required' });
  try { res.json({ code: await nextAgentCode(companyId) }); }
  catch (e) { res.status(e.statusCode || 500).json({ error: e.message }); }
});

// PUT /api/agents/:id
router.put('/:id', authRequired, requirePerm('perm.manage_agents'), async (req, res) => {
  const b = req.body || {};
  await pool.query(
    `UPDATE sales_agents SET code=?, name=?, email=?, phone=?, whatsapp=?, designation=?, hire_date=?,
        is_active=?, updated_by=? WHERE id=?`,
    [b.code, b.name, b.email || null, b.phone || null, b.whatsapp || null, b.designation || null,
     b.hire_date || null, b.is_active === false ? 0 : 1, req.user.id, req.params.id]
  );
  await audit(req.user, 'UPDATE', 'agent', req.params.id, b.company_id, b, req.ip);
  res.json({ ok: true });
});

// DELETE /api/agents/:id
router.delete('/:id', authRequired, requirePerm('perm.manage_agents'), async (req, res) => {
  await pool.query('UPDATE sales_agents SET is_active = 0, updated_by = ? WHERE id = ?', [req.user.id, req.params.id]);
  await audit(req.user, 'DELETE', 'agent', req.params.id, null, {}, req.ip);
  res.json({ ok: true });
});

// ---- Targets ----

// GET /api/agents/:id/targets?fy_id=  — all product targets for an agent in an FY
router.get('/:id/targets', authRequired, async (req, res) => {
  const fyId = +req.query.fy_id;
  const [rows] = await pool.query(
    `SELECT t.id, t.fy_id, t.agent_id, t.product_id, p.code AS product_code, p.name AS product_name,
            CASE WHEN p.parent_product_id IS NULL THEN 'primary' ELSE 'sub' END AS product_level,
            t.target_amount, t.status, t.is_locked, t.approved_at, t.notes
     FROM agent_product_targets t
     JOIN products p ON p.id = t.product_id
     WHERE t.agent_id = ? AND t.fy_id = ?`, [req.params.id, fyId]
  );
  res.json(rows);
});

// GET /api/agents/consolidated?fy_id=  — consolidated view (all agents, target+achieved+shortfall)
router.get('/consolidated/all', authRequired, async (req, res) => {
  const fyId = +req.query.fy_id;
  const [rows] = await pool.query(
    `SELECT v.* FROM v_agent_consolidated v WHERE v.fy_id = ? ORDER BY v.company_code, v.agent_name`, [fyId]
  );
  res.json(rows);
});

// GET /api/agents/:id/detail?fy_id=  — expand to per-product detail
router.get('/:id/detail', authRequired, async (req, res) => {
  const fyId = +req.query.fy_id;
  const [rows] = await pool.query(
    `SELECT v.* FROM v_agent_product_detail v WHERE v.agent_id = ? AND v.fy_id = ?`,
    [req.params.id, fyId]
  );
  res.json(rows);
});

// POST /api/agents/:id/targets  — bulk upsert targets for an agent+fy (draft state)
// body: { fy_id, targets: [ { product_id, target_amount, notes } ] }
router.post('/:id/targets', authRequired, requirePerm('perm.set_targets'), async (req, res) => {
  const { fy_id, targets } = req.body || {};
  if (!fy_id || !Array.isArray(targets)) return res.status(400).json({ error: 'fy_id and targets[] required' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const t of targets) {
      // if a target already exists and is locked, reject
      const [exist] = await conn.query(
        'SELECT id, is_locked, status FROM agent_product_targets WHERE fy_id=? AND agent_id=? AND product_id=?',
        [fy_id, req.params.id, t.product_id]
      );
      if (exist.length && exist[0].is_locked === 1) {
        const err = new Error(`Target for product ${t.product_id} is locked and cannot be modified`);
        err.statusCode = 423; // Locked
        throw err;
      }
      if (exist.length) {
        await conn.query(
          `UPDATE agent_product_targets SET target_amount=?, notes=?, status='draft', is_locked=0, updated_by=?
           WHERE id=?`,
          [t.target_amount, t.notes || null, req.user.id, exist[0].id]
        );
      } else {
        await conn.query(
          `INSERT INTO agent_product_targets (fy_id, agent_id, product_id, target_amount, notes, status, created_by, updated_by)
           VALUES (?,?,?,?,?,'draft',?,?)`,
          [fy_id, req.params.id, t.product_id, t.target_amount, t.notes || null, req.user.id, req.user.id]
        );
      }
    }
    await conn.commit();
    await audit(req.user, 'UPDATE', 'agent_targets', req.params.id, null, { fy_id, count: targets.length }, req.ip);
    res.json({ ok: true, count: targets.length });
  } catch (e) {
    await conn.rollback();
    res.status(e.statusCode || 500).json({ error: e.message });
  } finally {
    conn.release();
  }
});

// POST /api/agents/:id/targets/submit  { fy_id }  — mark draft targets as submitted
router.post('/:id/targets/submit', authRequired, requirePerm('perm.set_targets'), async (req, res) => {
  const { fy_id } = req.body || {};
  await pool.query(
    `UPDATE agent_product_targets SET status='submitted' WHERE agent_id=? AND fy_id=? AND status='draft'`,
    [req.params.id, fy_id]
  );
  await audit(req.user, 'SUBMIT', 'agent_targets', req.params.id, null, { fy_id }, req.ip);
  res.json({ ok: true });
});

// POST /api/agents/:id/targets/approve  { fy_id }  — approve + LOCK all targets for the FY (admin)
router.post('/:id/targets/approve', authRequired, requirePerm('perm.approve_targets'), async (req, res) => {
  const { fy_id } = req.body || {};
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query(
      `UPDATE agent_product_targets
       SET status='approved', is_locked=1, approved_by=?, approved_at=NOW(), updated_by=?
       WHERE agent_id=? AND fy_id=?`, [req.user.id, req.user.id, req.params.id, fy_id]
    );
    await conn.commit();
    // queue email notification to the agent
    const [agent] = await pool.query(
      `SELECT a.name, a.email, a.code, c.name AS company_name, fy.fy_code
       FROM sales_agents a JOIN companies c ON c.id=a.company_id
       JOIN financial_years fy ON fy.id = ? WHERE a.id = ?`, [fy_id, req.params.id]
    );
    if (agent[0] && agent[0].email) {
      const [targets] = await pool.query(
        `SELECT t.target_amount, p.code, p.name FROM agent_product_targets t
         JOIN products p ON p.id = t.product_id WHERE t.agent_id = ? AND t.fy_id = ?`,
        [req.params.id, fy_id]
      );
      const total = targets.reduce((s, t) => s + Number(t.target_amount), 0);
      const lines = targets.map(t => `  - ${t.name} (${t.code}): ${Number(t.target_amount).toLocaleString()} BHD`).join('\n');
      const body = `Dear ${agent[0].name},\n\nYour sales targets for ${agent[0].fy_code} have been approved and finalized.\n\n` +
                   `Company: ${agent[0].company_name}\nConsolidated target: ${total.toLocaleString()} BHD\n\nProduct targets:\n${lines}\n\n` +
                   `These targets are now locked for the financial year and cannot be changed.\n\n— Etisalcom Accounts`;
      await pool.query(
        `INSERT INTO notifications (channel, recipient, user_id, subject, body, template_code, status)
         VALUES ('email', ?, NULL, ?, ?, 'target_approved','queued')`,
        [agent[0].email, `Etisalcom Accounts — Your ${agent[0].fy_code} sales targets are approved`, body]
      );
      // fire-and-forget send attempt
      notify.send().catch(e => console.error('notify send failed:', e.message));
    }
    await audit(req.user, 'APPROVE', 'agent_targets', req.params.id, null, { fy_id, locked: r.affectedRows }, req.ip);
    res.json({ ok: true, locked: r.affectedRows });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally {
    conn.release();
  }
});

// POST /api/agents/:id/targets/reject  { fy_id, reason }
router.post('/:id/targets/reject', authRequired, requirePerm('perm.approve_targets'), async (req, res) => {
  const { fy_id, reason } = req.body || {};
  await pool.query(
    `UPDATE agent_product_targets SET status='draft', is_locked=0, notes=?
     WHERE agent_id=? AND fy_id=? AND status='submitted'`,
    [reason || 'Rejected', req.params.id, fy_id]
  );
  await audit(req.user, 'REJECT', 'agent_targets', req.params.id, null, { fy_id, reason }, req.ip);
  res.json({ ok: true });
});

// ===================== BULK TARGET IMPORT (last 3 years) =====================
//
// POST /api/agents/targets/import  (multipart: file)
// CSV columns: agent_code, product_code, fy_code, target_amount, notes
// One row = one agent's target for one product in one FY. Existing (fy,agent,product)
// rows that are NOT locked are overwritten; locked rows are skipped and reported.
// Designed to load 3 years of historical targets in a single upload.
const multer = require('multer');
const fs = require('fs');
const upload = multer({ dest: require('os').tmpdir(), limits: { fileSize: 10 * 1024 * 1024 } });

router.post('/targets/import', authRequired, requirePerm('perm.set_targets'), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'CSV file required' });
  const csv = fs.readFileSync(req.file.path, 'utf8');
  fs.unlink(req.file.path, () => {});
  const lines = csv.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return res.status(400).json({ error: 'CSV is empty (header only)' });

  // Pre-load lookups: agent by code, product by code, fy by code.
  const [agents] = await pool.query('SELECT id, company_id, code FROM sales_agents');
  const [products] = await pool.query('SELECT id, company_id, code FROM products');
  const [fys] = await pool.query('SELECT id, fy_code FROM financial_years');
  const agentByCode = new Map(agents.map(a => [a.code, a]));
  const productByCode = new Map(products.map(p => [`${p.company_id}:${p.code}`, p]));
  const fyByCode = new Map(fys.map(f => [f.fy_code, f]));

  const conn = await pool.getConnection();
  const result = { imported: 0, skipped_locked: 0, errors: [] };
  try {
    await conn.beginTransaction();
    for (let i = 1; i < lines.length; i++) {
      const cells = lines[i].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
      const [agentCode, productCode, fyCode, amount, notes] = cells;
      const ln = i + 1;
      const agent = agentByCode.get(agentCode);
      if (!agent) { result.errors.push(`row ${ln}: unknown agent "${agentCode}"`); continue; }
      const product = productByCode.get(`${agent.company_id}:${productCode}`);
      if (!product) { result.errors.push(`row ${ln}: unknown product "${productCode}" for agent company`); continue; }
      const fy = fyByCode.get(fyCode);
      if (!fy) { result.errors.push(`row ${ln}: unknown financial year "${fyCode}"`); continue; }
      const targetAmount = parseFloat(amount);
      if (!isFinite(targetAmount) || targetAmount < 0) { result.errors.push(`row ${ln}: bad amount "${amount}"`); continue; }

      const [exist] = await conn.query(
        'SELECT id, is_locked FROM agent_product_targets WHERE fy_id=? AND agent_id=? AND product_id=?',
        [fy.id, agent.id, product.id]
      );
      if (exist.length && exist[0].is_locked === 1) { result.skipped_locked++; continue; }
      if (exist.length) {
        await conn.query(
          `UPDATE agent_product_targets SET target_amount=?, notes=?, status='draft', is_locked=0, updated_by=? WHERE id=?`,
          [targetAmount, notes || null, req.user.id, exist[0].id]
        );
      } else {
        await conn.query(
          `INSERT INTO agent_product_targets (fy_id, agent_id, product_id, target_amount, notes, status, created_by, updated_by)
           VALUES (?,?,?,?,?,'draft',?,?)`,
          [fy.id, agent.id, product.id, targetAmount, notes || null, req.user.id, req.user.id]
        );
      }
      result.imported++;
    }
    await conn.commit();
    await audit(req.user, 'IMPORT', 'agent_targets', null, null, { imported: result.imported, errors: result.errors.length }, req.ip);
    res.json({ ok: true, ...result });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: e.message });
  } finally {
    conn.release();
  }
});

// GET /api/agents/targets/import/template  — CSV template + the 3 FY codes
router.get('/targets/import/template', authRequired, (req, res) => {
  const csv = [
    'agent_code,product_code,fy_code,target_amount,notes',
    'ETEL-SA001,FIBER-ENT,FY2024,140000,Enterprise fiber 2024',
    'ETEL-SA001,FIBER-ENT,FY2025,150000,Enterprise fiber 2025',
    'ETEL-SA001,FIBER-ENT,FY2026,165000,Enterprise fiber 2026',
    'ETEL-SA002,FIBER-RES,FY2024,110000,Residential fiber 2024',
    'ETEL-SA002,FIBER-RES,FY2025,120000,Residential fiber 2025'
  ].join('\r\n') + '\r\n';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="agent-targets-template.csv"');
  res.send(csv);
});

module.exports = router;
