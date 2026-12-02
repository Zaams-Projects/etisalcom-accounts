// routes/reports.js — management reports
//
// All reports honour the global company/FY selectors:
//   ?fy_id=        (required) the financial year
//   ?company_id=   (optional) restrict to one company; omit = consolidated
//   ?from=&to=     (optional) date range within the FY
//
// Reports:
//   GET /api/reports/pl                 Profit & Loss statement (revenue/expense/net by company & product)
//   GET /api/reports/agent-performance  Sales agent target vs achievement + shortfall
//   GET /api/reports/budget-variance    Budget vs actual per product (revenue + cost)
//   GET /api/reports/expense-breakdown  Direct vs indirect by category
//   GET /api/reports/revenue-trend      Monthly revenue trend for the FY
//   GET /api/reports/company-summary    One-row-per-company snapshot
const express = require('express');
const { pool } = require('../db');
const { authRequired } = require('../middleware/auth');
const router = express.Router();

// Build the WHERE clause + params common to every report.
function scope(req) {
  const p = [];
  let where = '1=1';
  if (req.query.fy_id) { where += ' AND fy_id = ?'; p.push(+req.query.fy_id); }
  if (req.query.company_id) { where += ' AND company_id = ?'; p.push(+req.query.company_id); }
  if (req.query.from) { where += ' AND txn_date >= ?'; p.push(req.query.from); }
  if (req.query.to) { where += ' AND txn_date <= ?'; p.push(req.query.to); }
  return { where, p };
}

// Helper: money round to 3dp (BHD).
const r3 = (n) => Number(Number(n || 0).toFixed(3));

// ---------- 1. Profit & Loss ----------
// Revenue, direct cost, indirect cost, net — by company, by product (primary +
// sub). Consolidated totals at the end.
router.get('/pl', authRequired, async (req, res) => {
  const fyId = +req.query.fy_id;
  if (!fyId) return res.status(400).json({ error: 'fy_id required' });
  const coFilter = req.query.company_id ? 'AND r.company_id = ?' : '';
  const params = req.query.company_id ? [fyId, +req.query.company_id] : [fyId];
  const [rows] = await pool.query(
    `SELECT r.company_id, c.code AS company_code, c.name AS company_name,
            r.product_id, p.code AS product_code, p.name AS product_name,
            p.parent_product_id, p.is_revenue_account, p.cost_is_fixed,
            p.direct_cost_pct, p.indirect_cost_pct,
            SUM(r.amount) AS revenue
     FROM revenue r
     JOIN companies c ON c.id = r.company_id
     JOIN products p ON p.id = r.product_id
     WHERE r.fy_id = ? ${coFilter}
     GROUP BY r.company_id, r.product_id
     ORDER BY c.code, p.parent_product_id IS NULL DESC, p.code`,
    params
  );
  const [expByCo] = await pool.query(
    `SELECT company_id, SUM(amount) AS expense_total,
             SUM(CASE WHEN ec.is_direct = 1 THEN amount ELSE 0 END) AS direct_total,
             SUM(CASE WHEN ec.is_direct = 0 THEN amount ELSE 0 END) AS indirect_total
     FROM expenses e JOIN expense_categories ec ON ec.id = e.expense_category_id
     WHERE e.fy_id = ? ${coFilter} GROUP BY company_id`,
    params
  );
  const expMap = new Map(expByCo.map(e => [e.company_id, e]));

  const companies = [];
  let grand = { revenue: 0, direct_cost: 0, indirect_cost: 0, net: 0 };
  let curCo = null;
  for (const row of rows) {
    if (!curCo || curCo.company_id !== row.company_id) {
      const e = expMap.get(row.company_id) || {};
      curCo = {
        company_id: row.company_id, company_code: row.company_code, company_name: row.company_name,
        products: [], revenue: 0, direct_cost: 0, indirect_cost: 0, net: 0,
        expense_direct: r3(e.direct_total), expense_indirect: r3(e.indirect_total)
      };
      companies.push(curCo);
    }
    const rev = r3(row.revenue);
    const dc = (row.is_revenue_account || row.cost_is_fixed) ? 0 : r3(rev * row.direct_cost_pct / 100);
    const ic = (row.is_revenue_account || row.cost_is_fixed) ? 0 : r3(rev * row.indirect_cost_pct / 100);
    curCo.products.push({
      product_code: row.product_code, product_name: row.product_name,
      level: row.parent_product_id == null ? 'primary' : 'sub',
      revenue: rev, direct_cost: dc, indirect_cost: ic, net: r3(rev - dc - ic),
      margin_pct: rev ? Number(((rev - dc - ic) / rev * 100).toFixed(2)) : 0
    });
    curCo.revenue = r3(curCo.revenue + rev);
    curCo.direct_cost = r3(curCo.direct_cost + dc);
    curCo.indirect_cost = r3(curCo.indirect_cost + ic);
    curCo.net = r3(curCo.revenue - curCo.direct_cost - curCo.indirect_cost - curCo.expense_direct - curCo.expense_indirect);
  }
  // recompute net using expense totals (more accurate than product-derived cost)
  companies.forEach(co => {
    co.net = r3(co.revenue - co.expense_direct - co.expense_indirect);
    co.margin_pct = co.revenue ? Number((co.net / co.revenue * 100).toFixed(2)) : 0;
    grand.revenue = r3(grand.revenue + co.revenue);
    grand.direct_cost = r3(grand.direct_cost + co.expense_direct);
    grand.indirect_cost = r3(grand.indirect_cost + co.expense_indirect);
  });
  grand.net = r3(grand.revenue - grand.direct_cost - grand.indirect_cost);
  grand.margin_pct = grand.revenue ? Number((grand.net / grand.revenue * 100).toFixed(2)) : 0;
  res.json({ companies, consolidated: grand });
});

// ---------- 2. Agent performance ----------
router.get('/agent-performance', authRequired, async (req, res) => {
  const fyId = +req.query.fy_id;
  if (!fyId) return res.status(400).json({ error: 'fy_id required' });
  const [rows] = await pool.query(
    `SELECT a.id AS agent_id, a.code AS agent_code, a.name AS agent_name,
            a.company_id, c.code AS company_code,
            COALESCE(SUM(t.target_amount),0) AS target,
            COALESCE((SELECT SUM(r.amount) FROM revenue r WHERE r.agent_id = a.id AND r.fy_id = t.fy_id),0) AS achieved
     FROM sales_agents a
     JOIN companies c ON c.id = a.company_id
     LEFT JOIN agent_product_targets t ON t.agent_id = a.id AND t.fy_id = ?
     ${req.query.company_id ? 'WHERE a.company_id = ?' : ''}
     GROUP BY a.id ORDER BY c.code, a.code`,
    req.query.company_id ? [fyId, +req.query.company_id] : [fyId]
  );
  const agents = rows.map(a => {
    const target = r3(a.target); const achieved = r3(a.achieved);
    return {
      agent_id: a.agent_id, agent_code: a.agent_code, agent_name: a.agent_name,
      company_code: a.company_code, target, achieved,
      variance: r3(achieved - target),
      achievement_pct: target ? Number((achieved / target * 100).toFixed(2)) : null,
      status: achieved >= target ? 'on_track' : 'shortfall'
    };
  });
  const total = agents.reduce((s, a) => ({
    target: s.target + a.target, achieved: s.achieved + a.achieved
  }), { target: 0, achieved: 0 });
  res.json({
    agents,
    consolidated: {
      target: r3(total.target), achieved: r3(total.achieved),
      variance: r3(total.achieved - total.target),
      achievement_pct: total.target ? Number((total.achieved / total.target * 100).toFixed(2)) : 0
    }
  });
});

// ---------- 3. Budget vs actual variance ----------
router.get('/budget-variance', authRequired, async (req, res) => {
  const fyId = +req.query.fy_id;
  if (!fyId) return res.status(400).json({ error: 'fy_id required' });
  // Use the active (locked, or latest) budget per company.
  const [budgets] = await pool.query(
    `SELECT b.id, b.company_id, c.code AS company_code, b.version_label
     FROM budgets b JOIN companies c ON c.id = b.company_id
     WHERE b.fy_id = ? ${req.query.company_id ? 'AND b.company_id = ?' : ''}
     AND (b.is_locked = 1 OR b.id = (
        SELECT id FROM budgets b2 WHERE b2.fy_id = b.fy_id AND b2.company_id = b.company_id
        ORDER BY is_locked DESC, version_no DESC LIMIT 1))
     ORDER BY c.code`,
    req.query.company_id ? [fyId, +req.query.company_id] : [fyId]
  );
  const out = [];
  for (const b of budgets) {
    const [lines] = await pool.query(
      `SELECT bl.product_id, p.code AS product_code, p.name AS product_name,
              p.parent_product_id,
              SUM(bl.revenue_amount) AS budget_revenue,
              SUM(bl.direct_cost) AS budget_direct,
              SUM(bl.indirect_cost) AS budget_indirect
       FROM budget_lines bl JOIN products p ON p.id = bl.product_id
       WHERE bl.budget_id = ? GROUP BY bl.product_id ORDER BY p.parent_product_id IS NULL DESC, p.code`,
      [b.id]
    );
    const [actuals] = await pool.query(
      `SELECT r.product_id, SUM(r.amount) AS actual_revenue
       FROM revenue r WHERE r.fy_id = ? AND r.company_id = ? GROUP BY r.product_id`, [fyId, b.company_id]
    );
    const actMap = new Map(actuals.map(a => [a.product_id, r3(a.actual_revenue)]));
    const products = lines.map(l => {
      const actual = actMap.get(l.product_id) || 0;
      const budget = r3(l.budget_revenue);
      return {
        product_code: l.product_code, product_name: l.product_name,
        level: l.parent_product_id == null ? 'primary' : 'sub',
        budget_revenue: budget, actual_revenue: actual,
        variance: r3(actual - budget),
        variance_pct: budget ? Number(((actual - budget) / budget * 100).toFixed(2)) : null,
        budget_direct: r3(l.budget_direct), budget_indirect: r3(l.budget_indirect)
      };
    });
    const tot = products.reduce((s, p) => ({
      budget: s.budget + p.budget_revenue, actual: s.actual + p.actual_revenue
    }), { budget: 0, actual: 0 });
    out.push({
      company_id: b.company_id, company_code: b.company_code, version_label: b.version_label,
      products,
      budget_total: r3(tot.budget), actual_total: r3(tot.actual),
      variance_total: r3(tot.actual - tot.budget),
      variance_pct: tot.budget ? Number(((tot.actual - tot.budget) / tot.budget * 100).toFixed(2)) : null
    });
  }
  res.json(out);
});

// ---------- 4. Expense breakdown (direct vs indirect by category) ----------
router.get('/expense-breakdown', authRequired, async (req, res) => {
  const { where, p } = scope(req);
  if (!req.query.fy_id) return res.status(400).json({ error: 'fy_id required' });
  const [rows] = await pool.query(
    `SELECT ec.id, ec.code, ec.name, ec.is_direct, c.code AS company_code,
            SUM(e.amount) AS amount
     FROM expenses e
     JOIN expense_categories ec ON ec.id = e.expense_category_id
     LEFT JOIN companies c ON c.id = e.company_id
     WHERE ${where} GROUP BY ec.id ORDER BY ec.is_direct DESC, amount DESC`,
    p
  );
  const cats = rows.map(r => ({
    code: r.code, name: r.name, company_code: r.company_code || 'shared',
    is_direct: !!r.is_direct, amount: r3(r.amount)
  }));
  const direct = r3(cats.filter(c => c.is_direct).reduce((s, c) => s + c.amount, 0));
  const indirect = r3(cats.filter(c => !c.is_direct).reduce((s, c) => s + c.amount, 0));
  res.json({ categories: cats, direct_total: direct, indirect_total: indirect, grand_total: r3(direct + indirect) });
});

// ---------- 5. Revenue trend (monthly) ----------
router.get('/revenue-trend', authRequired, async (req, res) => {
  const { where, p } = scope(req);
  if (!req.query.fy_id) return res.status(400).json({ error: 'fy_id required' });
  const [rows] = await pool.query(
    `SELECT period_month, period_year, c.code AS company_code,
            SUM(amount) AS amount
     FROM revenue r JOIN companies c ON c.id = r.company_id
     WHERE ${where} GROUP BY period_year, period_month, c.code
     ORDER BY period_year, period_month, c.code`,
    p
  );
  const months = {};
  const cos = new Set();
  rows.forEach(r => {
    const key = `${r.period_year}-${String(r.period_month).padStart(2, '0')}`;
    (months[key] ||= { period: key, companies: {} }).companies[r.company_code] = r3(r.amount);
    cos.add(r.company_code);
  });
  const companyList = [...cos].sort();
  const trend = Object.values(months).map(m => {
    let total = 0;
    companyList.forEach(co => { total += m.companies[co] || 0; });
    return { period: m.period, companies: m.companies, total: r3(total) };
  });
  res.json({ months: trend, companies: companyList });
});

// ---------- 6. Company summary (one-row snapshot) ----------
router.get('/company-summary', authRequired, async (req, res) => {
  const fyId = +req.query.fy_id;
  if (!fyId) return res.status(400).json({ error: 'fy_id required' });
  const [rows] = await pool.query(
    `SELECT c.id, c.code, c.name,
       (SELECT COALESCE(SUM(amount),0) FROM revenue r WHERE r.fy_id = ? AND r.company_id = c.id) AS revenue,
       (SELECT COALESCE(SUM(amount),0) FROM expenses e WHERE e.fy_id = ? AND e.company_id = c.id) AS expense,
       (SELECT COALESCE(SUM(t.target_amount),0) FROM agent_product_targets t
          JOIN sales_agents a ON a.id = t.agent_id WHERE t.fy_id = ? AND a.company_id = c.id) AS target
     FROM companies c WHERE c.is_group = 0 AND c.is_active = 1
     ${req.query.company_id ? 'AND c.id = ?' : ''} ORDER BY c.code`,
    req.query.company_id ? [fyId, fyId, fyId, +req.query.company_id] : [fyId, fyId, fyId]
  );
  const summary = rows.map(c => {
    const revenue = r3(c.revenue); const expense = r3(c.expense); const target = r3(c.target);
    return {
      company_id: c.id, company_code: c.code, company_name: c.name,
      revenue, expense, net: r3(revenue - expense),
      margin_pct: revenue ? Number(((revenue - expense) / revenue * 100).toFixed(2)) : 0,
      target, target_achievement_pct: target ? Number((revenue / target * 100).toFixed(2)) : null
    };
  });
  const grand = summary.reduce((s, c) => ({
    revenue: s.revenue + c.revenue, expense: s.expense + c.expense, target: s.target + c.target
  }), { revenue: 0, expense: 0, target: 0 });
  res.json({ companies: summary, consolidated: {
    revenue: r3(grand.revenue), expense: r3(grand.expense), net: r3(grand.revenue - grand.expense),
    target: r3(grand.target),
    margin_pct: grand.revenue ? Number(((grand.revenue - grand.expense) / grand.revenue * 100).toFixed(2)) : 0
  }});
});

module.exports = router;
