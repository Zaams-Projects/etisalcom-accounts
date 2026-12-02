// routes/dashboard.js — 3-year comparison, company vs consolidated, agent shortfall
const express = require('express');
const { pool } = require('../db');
const { authRequired } = require('../middleware/auth');
const router = express.Router();

// helper: last N active financial years (by start_date desc), group-wide (company_id IS NULL) first
async function lastFYs(n) {
  const [rows] = await pool.query(
    `SELECT id, fy_code, start_date, end_date
     FROM financial_years WHERE is_active = 1
     ORDER BY start_date DESC LIMIT ?`, [n]
  );
  return rows.reverse(); // chronological
}

// GET /api/dashboard/3yr  — revenue/expense/net per company per FY + consolidated
router.get('/3yr', authRequired, async (req, res) => {
  const fys = await lastFYs(3);
  if (!fys.length) return res.json({ years: [], companies: [], consolidated: [] });
  const fyIds = fys.map(f => f.id);

  // revenue per company per fy (use allocated_amount if present else amount)
  const [rev] = await pool.query(
    `SELECT fy_id, company_id,
            SUM(COALESCE(allocated_amount, amount)) AS revenue
     FROM revenue WHERE fy_id IN (?)
     GROUP BY fy_id, company_id`, [fyIds]
  );
  // expenses per company per fy, split direct/indirect via category
  const [exp] = await pool.query(
    `SELECT e.fy_id, e.company_id,
            SUM(e.amount) AS expense,
            SUM(CASE WHEN ec.is_direct = 1 THEN e.amount ELSE 0 END) AS direct_expense,
            SUM(CASE WHEN ec.is_direct = 0 THEN e.amount ELSE 0 END) AS indirect_expense
     FROM expenses e JOIN expense_categories ec ON ec.id = e.expense_category_id
     WHERE e.fy_id IN (?)
     GROUP BY e.fy_id, e.company_id`, [fyIds]
  );
  const [companies] = await pool.query(
    `SELECT id, code, name, is_group FROM companies WHERE is_active = 1 ORDER BY is_group DESC, code`
  );

  // build matrix
  const revMap = new Map(rev.map(r => [`${r.fy_id}:${r.company_id}`, +r.revenue]));
  const expMap = new Map(exp.map(e => [`${e.fy_id}:${e.company_id}`, e]));

  const companiesOut = companies.filter(c => !c.is_group).map(c => {
    const perYear = fys.map(f => {
      const r = revMap.get(`${f.id}:${c.id}`) || 0;
      const e = expMap.get(`${f.id}:${c.id}`) || { expense: 0, direct_expense: 0, indirect_expense: 0 };
      return {
        fy_id: f.id, fy_code: f.fy_code,
        revenue: r,
        expense: +e.expense,
        direct_expense: +e.direct_expense,
        indirect_expense: +e.indirect_expense,
        net: +(r - +e.expense).toFixed(3),
        margin_pct: r ? +(((r - +e.expense) / r) * 100).toFixed(2) : 0
      };
    });
    return { company_id: c.id, company_code: c.code, company_name: c.name, years: perYear };
  });

  // consolidated = sum across non-group companies per fy
  const consolidated = fys.map(f => {
    let revT = 0, expT = 0, dirT = 0, indirT = 0;
    companiesOut.forEach(co => {
      const y = co.years.find(yy => yy.fy_id === f.id);
      if (y) { revT += y.revenue; expT += y.expense; dirT += y.direct_expense; indirT += y.indirect_expense; }
    });
    return {
      fy_id: f.id, fy_code: f.fy_code,
      revenue: +revT.toFixed(3), expense: +expT.toFixed(3),
      direct_expense: +dirT.toFixed(3), indirect_expense: +indirT.toFixed(3),
      net: +(revT - expT).toFixed(3),
      margin_pct: revT ? +(((revT - expT) / revT) * 100).toFixed(2) : 0
    };
  });

  res.json({ years: fys.map(f => ({ id: f.id, fy_code: f.fy_code })), companies: companiesOut, consolidated });
});

// GET /api/dashboard/agent-shortfall?fy_id=  — consolidated target + achieved + shortfall/profit %
router.get('/agent-shortfall', authRequired, async (req, res) => {
  const fyId = +req.query.fy_id;
  const [rows] = await pool.query(
    `SELECT v.agent_id, v.company_code, v.company_name, v.agent_code, v.agent_name, v.email,
            v.consolidated_target, v.achieved_to_date, v.variance, v.achievement_pct, v.status
     FROM v_agent_consolidated v
     WHERE v.fy_id = ? ORDER BY v.company_code, v.agent_name`, [fyId]
  );
  res.json(rows);
});

// GET /api/dashboard/company-pnl?fy_id=&company_id=  — per-product revenue/cost/net for a company/fy
router.get('/company-pnl', authRequired, async (req, res) => {
  const fyId = +req.query.fy_id;
  const companyId = +req.query.company_id;
  const [rows] = await pool.query(
    `SELECT product_id, product_code, product_name, is_revenue_account, cost_is_fixed,
            SUM(revenue) AS revenue, SUM(direct_cost) AS direct_cost, SUM(indirect_cost) AS indirect_cost
     FROM v_company_pnl
     WHERE fy_id = ? AND company_id = ?
     GROUP BY product_id, product_code, product_name, is_revenue_account, cost_is_fixed
     ORDER BY product_code`, [fyId, companyId]
  );
  // add net per product
  rows.forEach(r => {
    r.revenue = +r.revenue; r.direct_cost = +r.direct_cost; r.indirect_cost = +r.indirect_cost;
    r.net = +(r.revenue - r.direct_cost - r.indirect_cost).toFixed(3);
  });
  res.json(rows);
});

// GET /api/dashboard/kpis?fy_id=  — top-line KPIs for the selected FY (consolidated)
router.get('/kpis', authRequired, async (req, res) => {
  const fyId = +req.query.fy_id;
  const [[rev]] = await pool.query(
    'SELECT SUM(COALESCE(allocated_amount, amount)) AS revenue FROM revenue WHERE fy_id = ?', [fyId]
  );
  const [[exp]] = await pool.query(
    `SELECT SUM(e.amount) AS expense,
            SUM(CASE WHEN ec.is_direct = 1 THEN e.amount ELSE 0 END) AS direct_expense,
            SUM(CASE WHEN ec.is_direct = 0 THEN e.amount ELSE 0 END) AS indirect_expense
     FROM expenses e JOIN expense_categories ec ON ec.id = e.expense_category_id
     WHERE e.fy_id = ?`, [fyId]
  );
  const [[tgt]] = await pool.query(
    'SELECT SUM(target_amount) AS total_target FROM agent_product_targets WHERE fy_id = ? AND is_locked = 1', [fyId]
  );
  const revenue = +(rev.revenue || 0);
  const expense = +(exp.expense || 0);
  res.json({
    revenue, expense,
    direct_expense: +(exp.direct_expense || 0),
    indirect_expense: +(exp.indirect_expense || 0),
    net: +(revenue - expense).toFixed(3),
    margin_pct: revenue ? +(((revenue - expense) / revenue) * 100).toFixed(2) : 0,
    total_target: +(tgt.total_target || 0),
    target_achievement_pct: +tgt.total_target ? +((revenue / +tgt.total_target) * 100).toFixed(2) : 0
  });
});

module.exports = router;
