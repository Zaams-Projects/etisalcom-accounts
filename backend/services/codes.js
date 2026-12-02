// services/codes.js — system-generated business codes (products & agents)
//
// Codes are derived from the company code + a zero-padded running sequence so
// they are stable, sortable and human-readable. The sequence is read from the
// highest existing numeric suffix for that company+prefix, so re-seeding or
// importing historical rows never produces a collision.
//
//   products:  <COMPANY>-P<NNN>          e.g. ETEL-P001   (primary)
//              <COMPANY>-P<NNN>-<NN>      e.g. ETEL-P001-01 (sub of P001)
//   agents:    <COMPANY>-SA<NNN>          e.g. ETEL-SA001
//
const { pool } = require('../db');

// Extract the trailing integer of a code, e.g. "ETEL-P007" -> 7, "ETEL-SA012" -> 12.
function trailingInt(code) {
  const m = String(code || '').match(/(\d+)\s*$/);
  return m ? parseInt(m[1], 10) : 0;
}

// Find the next sequence number for a prefix within a company by scanning the
// existing codes. We scan rows rather than MAX(id) so imported codes (which may
// not start at 1) are respected.
async function nextSeq(table, companyCol, companyId, codeRegex) {
  const [rows] = await pool.query(
    `SELECT code FROM \`${table}\` WHERE \`${companyCol}\` = ? AND code REGEXP ?`,
    [companyId, codeRegex.source]
  );
  let max = 0;
  for (const r of rows) {
    const n = trailingInt(r.code);
    if (n > max) max = n;
  }
  return max + 1;
}

function pad(n, width) {
  return String(n).padStart(width, '0');
}

// Generate a primary product code: <CO>-P<NNN>
async function nextPrimaryProductCode(companyId) {
  const [[co]] = await pool.query('SELECT code FROM companies WHERE id = ?', [companyId]);
  if (!co) throw Object.assign(new Error('Company not found'), { statusCode: 400 });
  const re = new RegExp('^' + co.code + '-P\\d+$');
  const seq = await nextSeq('products', 'company_id', companyId, re);
  return `${co.code}-P${pad(seq, 3)}`;
}

// Generate a sub product code: <CO>-P<NNN>-<NN>  (parent prefix + own sequence)
async function nextSubProductCode(companyId, parentProductId) {
  const [[co]] = await pool.query('SELECT code FROM companies WHERE id = ?', [companyId]);
  if (!co) throw Object.assign(new Error('Company not found'), { statusCode: 400 });
  const [[parent]] = await pool.query('SELECT code FROM products WHERE id = ?', [parentProductId]);
  if (!parent) throw Object.assign(new Error('Parent product not found'), { statusCode: 400 });
  const re = new RegExp('^' + parent.code + '-\\d+$');
  const seq = await nextSeq('products', 'company_id', companyId, re);
  return `${parent.code}-${pad(seq, 2)}`;
}

// Generate a sales agent code: <CO>-SA<NNN>
async function nextAgentCode(companyId) {
  const [[co]] = await pool.query('SELECT code FROM companies WHERE id = ?', [companyId]);
  if (!co) throw Object.assign(new Error('Company not found'), { statusCode: 400 });
  const re = new RegExp('^' + co.code + '-SA\\d+$');
  const seq = await nextSeq('sales_agents', 'company_id', companyId, re);
  return `${co.code}-SA${pad(seq, 3)}`;
}

module.exports = {
  trailingInt, pad, nextSeq,
  nextPrimaryProductCode, nextSubProductCode, nextAgentCode
};
