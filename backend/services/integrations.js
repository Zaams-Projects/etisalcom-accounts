// services/integrations.js — MSGP + in-house billing system integration
//
// Once the MSGP / in-house billing connector is enabled in Configuration →
// Settings, this service fetches new revenue transactions daily and inserts
// them into the `revenue` table. The fetch is idempotent: a transaction already
// present (same external reference_no + amount + product) is skipped, so the
// daily job can be re-run safely.
//
// The connector is deliberately generic: it expects the billing system to
// expose a JSON endpoint (integration.billing.url) that returns an array of
// { company_code, product_code, agent_code, txn_date, amount, reference_no,
//   description }. If your MSGP export has a different shape, map it at the
// endpoint or extend `mapBillingRow` below. Authentication uses a bearer
// API key (integration.billing.api_key).
//
const { pool } = require('../db');

// Read a setting value from the settings table.
async function setting(key) {
  const [rows] = await pool.query('SELECT value FROM settings WHERE `key` = ? LIMIT 1', [key]);
  return rows.length ? rows[0].value : '';
}

// Are both the billing integration and auto-sync enabled?
async function isAutoSyncEnabled() {
  const [billing, auto] = await Promise.all([
    setting('integration.billing.enabled'),
    setting('integration.billing.auto_sync')
  ]);
  return billing === '1' && auto === '1';
}

// Fetch the full integration configuration (used by the route + scheduler).
async function getConfig() {
  const keys = [
    'integration.msgp.enabled', 'integration.msgp.url',
    'integration.billing.enabled', 'integration.billing.url', 'integration.billing.api_key',
    'integration.billing.timeout', 'integration.billing.last_sync', 'integration.billing.auto_sync'
  ];
  const [rows] = await pool.query('SELECT `key`, value FROM settings WHERE `key` IN (?)', [keys]);
  const map = {};
  rows.forEach(r => { map[r.key] = r.value; });
  return map;
}

// Transform a billing-system row into our revenue shape. Override this for a
// custom MSGP mapping. Returns null if the row is unusable.
function mapBillingRow(row, coByCode, prodByCo, agentByCo, fys, fyFor) {
  const co = coByCode.get(row.company_code);
  if (!co) return { error: `unknown company "${row.company_code}"` };
  const prod = prodByCo.get(`${co.id}:${row.product_code}`);
  if (!prod) return { error: `unknown product "${row.product_code}" for ${row.company_code}` };
  const txnDate = row.txn_date;
  if (!txnDate || !/^\d{4}-\d{2}-\d{2}$/.test(txnDate)) return { error: `bad date "${txnDate}"` };
  const fy = fyFor(txnDate);
  if (!fy) return { error: `no FY covers ${txnDate}` };
  const agent = row.agent_code ? agentByCo.get(`${co.id}:${row.agent_code}`) : null;
  const amt = parseFloat(row.amount);
  if (!isFinite(amt)) return { error: `bad amount "${row.amount}"` };
  return { fy_id: fy.id, company_id: co.id, product_id: prod.id, agent_id: agent ? agent.id : null,
           txn_date: txnDate, amount: amt, reference_no: row.reference_no || null,
           description: row.description || 'Imported from billing system' };
}

// Fetch new revenue from the billing system since `sinceDate` and insert it.
// Returns { fetched, imported, skipped, errors }.
async function syncRevenue(sinceDate) {
  const cfg = await getConfig();
  if (cfg['integration.billing.enabled'] !== '1') {
    return { ok: false, error: 'Billing integration is disabled' };
  }
  const url = cfg['integration.billing.url'];
  if (!url) return { ok: false, error: 'integration.billing.url is not set' };

  const since = sinceDate || new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const timeout = (parseInt(cfg['integration.billing.timeout'], 10) || 30) * 1000;

  // Call the billing system. The connector is the customer's responsibility to
  // expose; we only consume the agreed JSON shape.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let rows;
  try {
    const res = await fetch(`${url}?since=${encodeURIComponent(since)}`, {
      headers: cfg['integration.billing.api_key']
        ? { Authorization: `Bearer ${cfg['integration.billing.api_key']}` } : {},
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`billing API returned ${res.status}`);
    rows = await res.json();
  } catch (e) {
    clearTimeout(timer);
    return { ok: false, error: `billing fetch failed: ${e.message}`, since };
  }
  clearTimeout(timer);
  if (!Array.isArray(rows)) return { ok: false, error: 'billing API did not return an array', since };

  // Lookups
  const [cos] = await pool.query('SELECT id, code FROM companies');
  const [prods] = await pool.query('SELECT id, company_id, code FROM products');
  const [agents] = await pool.query('SELECT id, company_id, code FROM sales_agents');
  const [fys] = await pool.query('SELECT id, fy_code, start_date, end_date FROM financial_years');
  const coByCode = new Map(cos.map(c => [c.code, c]));
  const prodByCo = new Map(prods.map(p => [`${p.company_id}:${p.code}`, p]));
  const agentByCo = new Map(agents.map(a => [`${a.company_id}:${a.code}`, a]));
  const fyFor = (d) => fys.find(f => d >= f.start_date && d <= f.end_date);

  const conn = await pool.getConnection();
  const result = { ok: true, since, fetched: rows.length, imported: 0, skipped: 0, errors: [] };
  try {
    await conn.beginTransaction();
    for (let i = 0; i < rows.length; i++) {
      const mapped = mapBillingRow(rows[i], coByCode, prodByCo, agentByCo, fys, fyFor);
      if (mapped.error) { result.errors.push(`row ${i + 1}: ${mapped.error}`); continue; }
      // idempotency: skip if a row with the same reference_no + amount + product exists
      if (mapped.reference_no) {
        const [dup] = await conn.query(
          'SELECT 1 FROM revenue WHERE reference_no = ? AND product_id = ? AND amount = ? LIMIT 1',
          [mapped.reference_no, mapped.product_id, mapped.amount]
        );
        if (dup.length) { result.skipped++; continue; }
      }
      const d = new Date(mapped.txn_date);
      await conn.query(
        `INSERT INTO revenue (fy_id, company_id, product_id, agent_id, txn_date, period_month, period_year,
            amount, reference_no, description, is_shared, created_by, updated_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,0,1,1)`,
        [mapped.fy_id, mapped.company_id, mapped.product_id, mapped.agent_id, mapped.txn_date,
         d.getMonth() + 1, d.getFullYear(), mapped.amount, mapped.reference_no, mapped.description]
      );
      result.imported++;
    }
    await conn.commit();
    await pool.query("UPDATE settings SET value = NOW() WHERE `key` = 'integration.billing.last_sync'");
    return result;
  } catch (e) {
    await conn.rollback();
    return { ok: false, error: e.message, ...result };
  } finally {
    conn.release();
  }
}

// Daily auto-sync job. Called by the server's scheduler. Self-disables if the
// toggle is off, so it is safe to leave registered permanently.
async function dailyAutoSync() {
  try {
    if (!(await isAutoSyncEnabled())) return { ok: true, skipped: 'auto_sync disabled' };
    return await syncRevenue();
  } catch (e) {
    console.error('[integration] daily sync failed:', e.message);
    return { ok: false, error: e.message };
  }
}

module.exports = { getConfig, syncRevenue, dailyAutoSync, isAutoSyncEnabled };
