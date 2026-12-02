-- =====================================================================
--  Etisalcom Accounts — Views & Helpers
--  MySQL 8.0+
-- =====================================================================
USE etisalcom_accounts;

-- ---------------------------------------------------------------------
-- v_products_tree : primary + sub products as a flat tree
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_products_tree AS
SELECT
  p.id,
  p.company_id,
  c.code            AS company_code,
  c.name            AS company_name,
  p.code,
  p.name,
  pp.code           AS parent_code,
  pp.name           AS parent_name,
  CASE WHEN p.parent_product_id IS NULL THEN 'primary' ELSE 'sub' END AS level,
  p.is_revenue_account,
  p.direct_cost_pct,
  p.indirect_cost_pct,
  p.cost_is_fixed,
  p.is_active
FROM products p
JOIN companies  c  ON c.id = p.company_id
LEFT JOIN products pp ON pp.id = p.parent_product_id;

-- ---------------------------------------------------------------------
-- v_agent_consolidated : one row per agent+fy, consolidated target
--                        + achievement-to-date + shortfall/profit %
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_agent_consolidated AS
SELECT
  a.id           AS agent_id,
  a.company_id,
  c.code         AS company_code,
  c.name         AS company_name,
  a.code         AS agent_code,
  a.name         AS agent_name,
  a.email,
  fy.id          AS fy_id,
  fy.fy_code,
  SUM(t.target_amount)                       AS consolidated_target,
  COALESCE((
    SELECT SUM(r.amount)
    FROM revenue r
    WHERE r.agent_id = a.id AND r.fy_id = fy.id
  ),0)                                        AS achieved_to_date,
  COALESCE((
    SELECT SUM(r.amount)
    FROM revenue r
    WHERE r.agent_id = a.id AND r.fy_id = fy.id
  ),0) - COALESCE(SUM(t.target_amount),0)     AS variance,
  CASE
    WHEN SUM(t.target_amount) = 0 THEN NULL
    ELSE ROUND( (COALESCE((
        SELECT SUM(r.amount) FROM revenue r
        WHERE r.agent_id = a.id AND r.fy_id = fy.id
    ),0) / SUM(t.target_amount)) * 100, 2)
  END                                          AS achievement_pct,
  CASE
    WHEN SUM(t.target_amount) = 0 THEN NULL
    WHEN (COALESCE((
        SELECT SUM(r.amount) FROM revenue r
        WHERE r.agent_id = a.id AND r.fy_id = fy.id
    ),0) - SUM(t.target_amount)) >= 0 THEN 'profit'
    ELSE 'shortfall'
  END                                          AS status
FROM sales_agents a
JOIN companies         c  ON c.id  = a.company_id
JOIN financial_years   fy ON fy.company_id IS NULL OR fy.company_id = a.company_id
LEFT JOIN agent_product_targets t
       ON t.agent_id = a.id AND t.fy_id = fy.id
GROUP BY a.id, a.company_id, c.code, c.name, a.code, a.name, a.email, fy.id, fy.fy_code;

-- ---------------------------------------------------------------------
-- v_agent_product_detail : expand an agent to all assigned products
--                          with target + achievement per product
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_agent_product_detail AS
SELECT
  t.fy_id,
  fy.fy_code,
  t.agent_id,
  a.name  AS agent_name,
  t.product_id,
  p.code  AS product_code,
  p.name  AS product_name,
  CASE WHEN p.parent_product_id IS NULL THEN 'primary' ELSE 'sub' END AS product_level,
  t.target_amount,
  COALESCE((
     SELECT SUM(r.amount) FROM revenue r
     WHERE r.agent_id = a.id AND r.product_id = p.id AND r.fy_id = fy.id
  ),0)                                          AS achieved,
  t.status,
  t.is_locked,
  t.approved_at
FROM agent_product_targets t
JOIN financial_years fy ON fy.id = t.fy_id
JOIN sales_agents    a  ON a.id  = t.agent_id
JOIN products        p  ON p.id  = t.product_id;

-- ---------------------------------------------------------------------
-- v_company_pnl : revenue + direct + indirect + net per company/fy/period
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_company_pnl AS
SELECT
  fy.id            AS fy_id,
  fy.fy_code,
  r.company_id,
  c.code           AS company_code,
  c.name           AS company_name,
  r.period_year,
  r.period_month,
  p.id             AS product_id,
  p.code           AS product_code,
  p.name           AS product_name,
  p.is_revenue_account,
  p.cost_is_fixed,
  -- revenue: sum of (allocated_amount if present, else amount) per row
  SUM(COALESCE(r.allocated_amount, r.amount))        AS revenue,
  -- direct cost: revenue_account or cost_is_fixed -> 0; else revenue * direct_cost_pct
  -- (CASE is safe without an outer SUM because all CASE inputs are in GROUP BY)
  CASE
    WHEN p.is_revenue_account = 1 THEN 0
    WHEN p.cost_is_fixed = 1 THEN 0
    ELSE SUM(COALESCE(r.allocated_amount, r.amount)) * p.direct_cost_pct / 100.0
  END                                               AS direct_cost,
  -- indirect cost: revenue_account or cost_is_fixed -> 0; else revenue * indirect_cost_pct
  CASE
    WHEN p.is_revenue_account = 1 THEN 0
    WHEN p.cost_is_fixed = 1 THEN 0
    ELSE SUM(COALESCE(r.allocated_amount, r.amount)) * p.indirect_cost_pct / 100.0
  END                                               AS indirect_cost
FROM revenue r
JOIN financial_years fy ON fy.id = r.fy_id
JOIN companies      c  ON c.id  = r.company_id
JOIN products       p  ON p.id  = r.product_id
GROUP BY fy.id, fy.fy_code, r.company_id, c.code, c.name,
         r.period_year, r.period_month, p.id, p.code, p.name,
         p.is_revenue_account, p.cost_is_fixed;

-- ---------------------------------------------------------------------
-- v_dashboard_3yr : consolidated + per-company totals across FYs
--                  (one row per company per fy). Direct/indirect split
--                  is computed in the API; this view gives revenue +
--                  expense roll-ups. Revenues use allocated_amount when
--                  present (shared revenue already split), else amount.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_dashboard_3yr AS
SELECT
  fy.id            AS fy_id,
  fy.fy_code,
  fy.start_date,
  c.id             AS company_id,
  c.code           AS company_code,
  c.name           AS company_name,
  c.is_group,
  COALESCE((
    SELECT SUM(COALESCE(r.allocated_amount, r.amount))
    FROM revenue r WHERE r.fy_id = fy.id AND r.company_id = c.id
  ),0)                                              AS total_revenue,
  COALESCE((
    SELECT SUM(e.amount)
    FROM expenses e WHERE e.fy_id = fy.id AND e.company_id = c.id
  ),0)                                              AS total_expense,
  COALESCE((
    SELECT SUM(e.amount)
    FROM expenses e
    JOIN expense_categories ec ON ec.id = e.expense_category_id
    WHERE e.fy_id = fy.id AND e.company_id = c.id AND ec.is_direct = 1
  ),0)                                              AS direct_expense,
  COALESCE((
    SELECT SUM(e.amount)
    FROM expenses e
    JOIN expense_categories ec ON ec.id = e.expense_category_id
    WHERE e.fy_id = fy.id AND e.company_id = c.id AND ec.is_direct = 0
  ),0)                                              AS indirect_expense
FROM financial_years fy
CROSS JOIN companies c
WHERE fy.is_active = 1
ORDER BY fy.start_date DESC, c.code;

-- The dashboard API (routes/dashboard.js) does NOT use this view; it runs
-- equivalent grouped queries directly for full control. The view is kept
-- as a convenience for ad-hoc analyst queries.

-- ---------------------------------------------------------------------
-- v_budget_active : latest approved (or latest draft) budget per company/fy
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_budget_active AS
SELECT
  b.id, b.fy_id, b.company_id, b.version_no, b.version_label,
  b.status, b.is_locked, b.approved_at, b.growth_pct
FROM budgets b
INNER JOIN (
  SELECT fy_id, company_id,
         MAX(CASE WHEN is_locked = 1 THEN id ELSE NULL END) AS locked_id,
         MAX(id) AS latest_id
  FROM budgets
  GROUP BY fy_id, company_id
) x ON x.company_id = b.company_id AND x.fy_id = b.fy_id
   AND b.id = COALESCE(x.locked_id, x.latest_id);
