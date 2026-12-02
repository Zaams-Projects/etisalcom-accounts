// middleware/audit.js — write to audit_log on mutating requests
const { pool } = require('../db');

async function audit(user, action, entity, entityId, companyId, changes, ip) {
  try {
    await pool.query(
      `INSERT INTO audit_log (user_id, action, entity, entity_id, company_id, changes, ip_address)
       VALUES (?,?,?,?,?,CAST(? AS JSON),?)`,
      [user ? user.id : null, action, entity, entityId ? String(entityId) : null,
       companyId || null, JSON.stringify(changes || {}), ip || null]
    );
  } catch (e) {
    // never let audit failure break the request
    console.error('audit_log write failed:', e.message);
  }
}

// Express middleware helper: call audit(req.user, 'CREATE', 'product', id, ...)
module.exports = { audit };
