-- =====================================================================
--  Etisalcom Accounts — Seed Data
--  Run AFTER 01-schema.sql and 02-views.sql
-- =====================================================================
USE etisalcom_accounts;

-- Use DELETE FROM instead of TRUNCATE TABLE because TRUNCATE fails on
-- InnoDB tables referenced by foreign key constraints even when
-- FOREIGN_KEY_CHECKS = 0 (MySQL ERROR 3730). DELETE respects FK_CHECKS=0.
-- AUTO_INCREMENT is reset afterwards so seed inserts with explicit IDs
-- don't drift from the counter on re-runs.
SET FOREIGN_KEY_CHECKS = 0;
DELETE FROM user_permissions;
DELETE FROM trial_balance_lines;
DELETE FROM trial_balances;
DELETE FROM budget_lines;
DELETE FROM budgets;
DELETE FROM expenses;
DELETE FROM revenue;
DELETE FROM agent_product_targets;
DELETE FROM sales_agents;
DELETE FROM products;
DELETE FROM expense_categories;
DELETE FROM allocations;
DELETE FROM notifications;
DELETE FROM financial_years;
DELETE FROM users;
DELETE FROM companies;
ALTER TABLE user_permissions       AUTO_INCREMENT = 1;
ALTER TABLE trial_balance_lines    AUTO_INCREMENT = 1;
ALTER TABLE trial_balances         AUTO_INCREMENT = 1;
ALTER TABLE budget_lines           AUTO_INCREMENT = 1;
ALTER TABLE budgets                AUTO_INCREMENT = 1;
ALTER TABLE expenses               AUTO_INCREMENT = 1;
ALTER TABLE revenue                AUTO_INCREMENT = 1;
ALTER TABLE agent_product_targets  AUTO_INCREMENT = 1;
ALTER TABLE sales_agents           AUTO_INCREMENT = 1;
ALTER TABLE products               AUTO_INCREMENT = 1;
ALTER TABLE expense_categories     AUTO_INCREMENT = 1;
ALTER TABLE allocations            AUTO_INCREMENT = 1;
ALTER TABLE notifications          AUTO_INCREMENT = 1;
ALTER TABLE financial_years        AUTO_INCREMENT = 1;
ALTER TABLE users                  AUTO_INCREMENT = 1;
ALTER TABLE companies              AUTO_INCREMENT = 1;
SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------------
-- 1. COMPANIES — Etisalcom group structure
-- ---------------------------------------------------------------------
INSERT INTO companies (id, code, name, legal_name, group_parent_id, is_group, logo_url, vat_no, cr_no, address, phone, email, currency, fiscal_month_start) VALUES
 (1,'ETIS','Etisalcom Group (Holding)','Etisalcom Group B.S.C.(c)',NULL,1,'/assets/logo-etisalcom.png','GROUP-VAT-0001','CR-000001','Al Moayyed Tower, Manama, Bahrain','+973 1750 0000','info@etisalcom.com','BHD',1),
 (2,'ETEL','Etisalcom Telecom','Etisalcom Telecom W.L.L.',1,0,'/assets/logo-etisalcom.png','BH-VAT-10012345','CR-100123','Al Moayyed Tower, Manama, Bahrain','+973 1750 0100','telecom@etisalcom.com','BHD',1),
 (3,'EICT','Etisalcom ICT Solutions','Etisalcom ICT Solutions W.L.L.',1,0,'/assets/logo-etisalcom.png','BH-VAT-10022345','CR-100223','Seef District, Manama, Bahrain','+973 1750 0200','ict@etisalcom.com','BHD',1),
 (4,'EFIN','Etisalcom Finance & Leasing','Etisalcom Finance B.S.C.(c)',1,0,'/assets/logo-etisalcom.png','BH-VAT-10032345','CR-100323','Bahrain Financial Harbour, Manama','+973 1750 0300','finance@etisalcom.com','BHD',1);

-- ---------------------------------------------------------------------
-- 2. FINANCIAL YEARS — 3 years (FY2024, FY2025, FY2026)
--    company_id NULL = group-wide year used by all companies.
-- ---------------------------------------------------------------------
INSERT INTO financial_years (id, company_id, fy_code, start_date, end_date, is_closed, is_active) VALUES
 (1, NULL,'FY2024','2024-01-01','2024-12-31',1,1),
 (2, NULL,'FY2025','2025-01-01','2025-12-31',0,1),
 (3, NULL,'FY2026','2026-01-01','2026-12-31',0,1);

-- ---------------------------------------------------------------------
-- 3. USERS — admin + manager + viewer sample
--    password for admin: Admin@2025  (bcrypt hash below)
-- ---------------------------------------------------------------------
INSERT INTO users (id, email, password_hash, full_name, role, company_id, phone, whatsapp, is_active) VALUES
 (1,'admin@etisalcom.com','$2a$10$stqCutpKY1ysk8rNYS2MAuDqCr7dsbgLnGhR8y.dxFjbFYdh7nUXK','System Administrator','admin',NULL,'+973 1750 0001','+973 1750 0001',1),
 (2,'manager.ict@etisalcom.com','$2a$10$stqCutpKY1ysk8rNYS2MAuDqCr7dsbgLnGhR8y.dxFjbFYdh7nUXK','ICT Finance Manager','manager',3,'+973 1750 0201','+973 1750 0201',1),
 (3,'viewer@etisalcom.com','$2a$10$stqCutpKY1ysk8rNYS2MAuDqCr7dsbgLnGhR8y.dxFjbFYdh7nUXK','Read-only Viewer','viewer',NULL,'+973 1750 0002','+973 1750 0002',1);

-- ---------------------------------------------------------------------
-- 4. PERMISSION CATALOGUE (reference list)
--    codes used by user_permissions table
-- ---------------------------------------------------------------------
--  perm.manage_companies
--  perm.manage_products         (incl. promote sub->primary, demote)
--  perm.manage_agents
--  perm.set_targets             (create/edit agent targets)
--  perm.approve_targets         (approve + lock targets, triggers email)
--  perm.manage_revenue
--  perm.manage_expenses
--  perm.manage_expense_categories
--  perm.add_budget
--  perm.approve_budget          (lock budget for FY)
--  perm.generate_budget         (historical generator)
--  perm.upload_trial_balance
--  perm.manage_users
--  perm.view_reports
--  perm.export_data
--  perm.manage_settings
--  perm.backup_restore

INSERT INTO user_permissions (user_id, permission_code) VALUES
-- admin: full
(1,'perm.manage_companies'),
(1,'perm.manage_products'),
(1,'perm.manage_agents'),
(1,'perm.set_targets'),
(1,'perm.approve_targets'),
(1,'perm.manage_revenue'),
(1,'perm.manage_expenses'),
(1,'perm.manage_expense_categories'),
(1,'perm.add_budget'),
(1,'perm.approve_budget'),
(1,'perm.generate_budget'),
(1,'perm.upload_trial_balance'),
(1,'perm.manage_users'),
(1,'perm.view_reports'),
(1,'perm.export_data'),
(1,'perm.manage_settings'),
(1,'perm.backup_restore'),
-- manager.ict: products, agents, targets, revenue, expenses, budget (no approve)
(2,'perm.manage_products'),
(2,'perm.manage_agents'),
(2,'perm.set_targets'),
(2,'perm.manage_revenue'),
(2,'perm.manage_expenses'),
(2,'perm.add_budget'),
(2,'perm.generate_budget'),
(2,'perm.view_reports'),
(2,'perm.export_data'),
-- viewer: read only
(3,'perm.view_reports'),
(3,'perm.export_data');

-- ---------------------------------------------------------------------
-- 5. EXPENSE CATEGORIES (shared + company-specific)
-- ---------------------------------------------------------------------
INSERT INTO expense_categories (id, company_id, code, name, is_direct, is_shared, allocation_basis, parent_category_id, is_active) VALUES
 -- shared/group categories
 (1, NULL,'COGS-D','Cost of Goods Sold (Direct)',1,1,'revenue',NULL,1),
 (2, NULL,'SALARIES','Salaries & Wages',0,1,'revenue',NULL,1),
 (3, NULL,'RENT','Rent & Facilities',0,1,'equal',NULL,1),
 (4, NULL,'UTIL','Utilities',0,1,'revenue',NULL,1),
 (5, NULL,'MKTG','Marketing & Advertising',0,0,'revenue',NULL,1),
 (6, NULL,'TEL-OP','Telecom Operations Cost',1,1,'revenue',NULL,1),
 (7, NULL,'DEP','Depreciation',0,1,'revenue',NULL,1),
 (8, NULL,'LEGAL','Legal & Professional Fees',0,0,'revenue',NULL,1),
 (9, NULL,'MAINT','Maintenance & Support',0,1,'revenue',NULL,1),
 (10,NULL,'INS','Insurance',0,1,'equal',NULL,1),
 (11,NULL,'TRAVEL','Travel & Entertainment',0,0,'revenue',NULL,1),
 (12,NULL,'IT-LIC','Software Licenses & IT',0,1,'revenue',NULL,1),
 -- company-specific sub-categories
 (13,2,'COGS-D-FIBER','Fiber Cabling & Materials',1,0,'revenue',1,1),
 (14,2,'COGS-D-PEER','International Peering & Upstream',1,0,'revenue',1,1),
 (15,3,'COGS-D-HW','ICT Hardware Procurement',1,0,'revenue',1,1),
 (16,4,'COGS-D-INT','Interest Expense (Finance)',1,0,'revenue',1,1);

-- ---------------------------------------------------------------------
-- 6. PRODUCTS — per company, primary + sub, with cost % and revenue-only flag
-- ---------------------------------------------------------------------
-- Etisalcom Telecom (company 2)
INSERT INTO products (id, company_id, parent_product_id, code, name, is_revenue_account, direct_cost_pct, indirect_cost_pct, cost_is_fixed, is_active) VALUES
 (1, 2, NULL,'FIBER','Fiber Broadband Services',0, 35.000, 12.000, 0, 1),
 (2, 2, 1,  'FIBER-RES','Residential Fiber',     0, 30.000, 12.000, 0, 1),
 (3, 2, 1,  'FIBER-ENT','Enterprise Fiber',      0, 40.000, 12.000, 0, 1),
 (4, 2, NULL,'FTTR','FTTR (Fiber-to-the-Room)',  0, 38.000, 14.000, 0, 1),
 (5, 2, NULL,'VOICE','Voice & Telephony',        0, 25.000, 18.000, 0, 1),
 (6, 2, NULL,'INTL','International Connectivity',0, 45.000, 10.000, 0, 1),
 (7, 2, NULL,'OTHER-INC','Other Operating Income',1, 0.000, 0.000, 0, 1);  -- revenue-only account

-- Etisalcom ICT Solutions (company 3)
INSERT INTO products (id, company_id, parent_product_id, code, name, is_revenue_account, direct_cost_pct, indirect_cost_pct, cost_is_fixed, is_active) VALUES
 (8, 3, NULL,'CLOUD','Cloud Services',           0, 30.000, 15.000, 0, 1),
 (9, 3, 8,  'CLOUD-IAAS','IaaS',                 0, 35.000, 15.000, 0, 1),
 (10,3, 8,  'CLOUD-SAAS','SaaS',                 0, 25.000, 15.000, 0, 1),
 (11,3, NULL,'MANAGED','Managed Services',       0, 40.000, 18.000, 0, 1),
 (12,3, NULL,'SECURITY','Cybersecurity Services',0, 38.000, 16.000, 0, 1),
 (13,3, NULL,'HARDWARE','Hardware Resale',       0, 70.000,  8.000, 0, 1),
 (14,3, NULL,'INTEREST-INC','Interest Income',   1, 0.000, 0.000, 0, 1);  -- revenue-only

-- Etisalcom Finance & Leasing (company 4)
INSERT INTO products (id, company_id, parent_product_id, code, name, is_revenue_account, direct_cost_pct, indirect_cost_pct, cost_is_fixed, is_active) VALUES
 (15,4, NULL,'LEASE','Leasing Income',           0, 0.000, 10.000, 1, 1),  -- cost fixed (interest cost in expenses)
 (16,4, NULL,'FACT','Factoring',                 0, 0.000, 12.000, 1, 1),
 (17,4, NULL,'LOANS','Loan Interest Income',     0, 0.000, 10.000, 1, 1),
 (18,4, NULL,'FX','Foreign Exchange Gain',       1, 0.000, 0.000, 0, 1);   -- revenue-only

-- ---------------------------------------------------------------------
-- 7. SALES AGENTS
-- ---------------------------------------------------------------------
INSERT INTO sales_agents (id, company_id, code, name, email, phone, whatsapp, designation, hire_date, is_active) VALUES
 (1, 2,'SA-T-001','Ahmed Al-Mansoor','ahmed.m@etisalcom.com','+973 3600 0001','+973 3600 0001','Senior Account Manager','2022-03-01',1),
 (2, 2,'SA-T-002','Fatima Hassan',   'fatima.h@etisalcom.com','+973 3600 0002','+973 3600 0002','Account Manager','2023-06-15',1),
 (3, 3,'SA-I-001','Khalid Mahmood',  'khalid.m@etisalcom.com','+973 3600 0003','+973 3600 0003','ICT Sales Lead','2021-11-10',1),
 (4, 3,'SA-I-002','Sara Ahmed',      'sara.a@etisalcom.com','+973 3600 0004','+973 3600 0004','Solutions Consultant','2024-01-20',1),
 (5, 4,'SA-F-001','Mohammed Yusuf',  'mohammed.y@etisalcom.com','+973 3600 0005','+973 3600 0005','Finance Relationship Manager','2023-02-01',1);

-- ---------------------------------------------------------------------
-- 8. AGENT PRODUCT TARGETS — FY2025 (some approved/locked, some draft)
-- ---------------------------------------------------------------------
INSERT INTO agent_product_targets (fy_id, agent_id, product_id, target_amount, status, approved_by, approved_at, is_locked, created_by) VALUES
 -- Ahmed: enterprise fiber + intl
 (2,1,3,  150000.000,'approved',1,'2025-01-15 09:00:00',1,1),
 (2,1,6,  220000.000,'approved',1,'2025-01-15 09:00:00',1,1),
 -- Fatima: residential fiber + FTTR
 (2,2,2,  120000.000,'approved',1,'2025-01-15 09:05:00',1,1),
 (2,2,4,   95000.000,'approved',1,'2025-01-15 09:05:00',1,1),
 -- Khalid: cloud + managed
 (2,3,8,  180000.000,'approved',1,'2025-01-16 10:00:00',1,1),
 (2,3,11, 140000.000,'approved',1,'2025-01-16 10:00:00',1,1),
 -- Sara: security + hardware (draft)
 (2,4,12, 110000.000,'draft',    NULL,NULL,0,1),
 (2,4,13, 160000.000,'draft',    NULL,NULL,0,1),
 -- Mohammed: lease + factoring (approved)
 (2,5,15, 250000.000,'approved',1,'2025-01-17 08:30:00',1,1),
 (2,5,16, 130000.000,'approved',1,'2025-01-17 08:30:00',1,1);

-- ---------------------------------------------------------------------
-- 9. REVENUE (sample for FY2024 + FY2025, multiple months)
-- ---------------------------------------------------------------------
INSERT INTO revenue (fy_id, company_id, product_id, agent_id, txn_date, period_month, period_year, amount, quantity) VALUES
 -- FY2024 actuals (for 3-yr comparison + historical budget generator)
 (1,2,3,1,'2024-03-31',3,2024,38000.000,NULL),
 (1,2,3,1,'2024-06-30',6,2024,42000.000,NULL),
 (1,2,3,1,'2024-09-30',9,2024,45000.000,NULL),
 (1,2,3,1,'2024-12-31',12,2024,40000.000,NULL),
 (1,2,6,1,'2024-03-31',3,2024,55000.000,NULL),
 (1,2,6,1,'2024-06-30',6,2024,60000.000,NULL),
 (1,2,6,1,'2024-09-30',9,2024,58000.000,NULL),
 (1,2,6,1,'2024-12-31',12,2024,62000.000,NULL),
 (1,2,2,2,'2024-03-31',3,2024,28000.000,NULL),
 (1,2,2,2,'2024-06-30',6,2024,30000.000,NULL),
 (1,2,2,2,'2024-09-30',9,2024,32000.000,NULL),
 (1,2,2,2,'2024-12-31',12,2024,29000.000,NULL),
 (1,2,4,2,'2024-03-31',3,2024,22000.000,NULL),
 (1,2,4,2,'2024-06-30',6,2024,24000.000,NULL),
 (1,2,4,2,'2024-09-30',9,2024,23000.000,NULL),
 (1,2,4,2,'2024-12-31',12,2024,25000.000,NULL),
 (1,3,8,3,'2024-03-31',3,2024,40000.000,NULL),
 (1,3,8,3,'2024-06-30',6,2024,44000.000,NULL),
 (1,3,8,3,'2024-09-30',9,2024,46000.000,NULL),
 (1,3,8,3,'2024-12-31',12,2024,48000.000,NULL),
 (1,3,11,3,'2024-03-31',3,2024,32000.000,NULL),
 (1,3,11,3,'2024-06-30',6,2024,35000.000,NULL),
 (1,3,11,3,'2024-09-30',9,2024,33000.000,NULL),
 (1,3,11,3,'2024-12-31',12,2024,37000.000,NULL),
 (1,3,12,4,'2024-03-31',3,2024,26000.000,NULL),
 (1,3,12,4,'2024-06-30',6,2024,28000.000,NULL),
 (1,3,12,4,'2024-09-30',9,2024,30000.000,NULL),
 (1,3,12,4,'2024-12-31',12,2024,31000.000,NULL),
 (1,4,15,5,'2024-03-31',3,2024,62000.000,NULL),
 (1,4,15,5,'2024-06-30',6,2024,68000.000,NULL),
 (1,4,15,5,'2024-09-30',9,2024,72000.000,NULL),
 (1,4,15,5,'2024-12-31',12,2024,75000.000,NULL),
 (1,4,16,5,'2024-03-31',3,2024,30000.000,NULL),
 (1,4,16,5,'2024-06-30',6,2024,32000.000,NULL),
 (1,4,16,5,'2024-09-30',9,2024,34000.000,NULL),
 (1,4,16,5,'2024-12-31',12,2024,36000.000,NULL),
 -- revenue-only accounts (FY2024)
 (1,2,7,NULL,'2024-12-31',12,2024,8000.000,NULL),
 (1,3,14,NULL,'2024-12-31',12,2024,12000.000,NULL),
 (1,4,18,NULL,'2024-12-31',12,2024,5000.000,NULL),
 -- FY2025 actuals (Jan-Sep) for achievement calc
 (2,2,3,1,'2025-03-31',3,2025,40000.000,NULL),
 (2,2,3,1,'2025-06-30',6,2025,44000.000,NULL),
 (2,2,3,1,'2025-09-30',9,2025,39000.000,NULL),
 (2,2,6,1,'2025-03-31',3,2025,58000.000,NULL),
 (2,2,6,1,'2025-06-30',6,2025,61000.000,NULL),
 (2,2,6,1,'2025-09-30',9,2025,57000.000,NULL),
 (2,2,2,2,'2025-03-31',3,2025,30000.000,NULL),
 (2,2,2,2,'2025-06-30',6,2025,32000.000,NULL),
 (2,2,4,2,'2025-03-31',3,2025,24000.000,NULL),
 (2,2,4,2,'2025-06-30',6,2025,25000.000,NULL),
 (2,3,8,3,'2025-03-31',3,2025,45000.000,NULL),
 (2,3,8,3,'2025-06-30',6,2025,47000.000,NULL),
 (2,3,11,3,'2025-03-31',3,2025,36000.000,NULL),
 (2,3,11,3,'2025-06-30',6,2025,38000.000,NULL),
 (2,3,12,4,'2025-03-31',3,2025,28000.000,NULL),
 (2,3,12,4,'2025-06-30',6,2025,30000.000,NULL),
 (2,4,15,5,'2025-03-31',3,2025,65000.000,NULL),
 (2,4,15,5,'2025-06-30',6,2025,70000.000,NULL),
 (2,4,16,5,'2025-03-31',3,2025,32000.000,NULL),
 (2,4,16,5,'2025-06-30',6,2025,34000.000,NULL),
 (2,2,7,NULL,'2025-06-30',6,2025,5000.000,NULL),
 (2,3,14,NULL,'2025-06-30',6,2025,8000.000,NULL),
 (2,4,18,NULL,'2025-06-30',6,2025,3000.000,NULL);

-- ---------------------------------------------------------------------
-- 10. EXPENSES (sample for FY2024 + FY2025)
-- ---------------------------------------------------------------------
INSERT INTO expenses (fy_id, company_id, product_id, expense_category_id, txn_date, period_month, period_year, amount, is_shared, reference_no, description, created_by) VALUES
 -- FY2024 direct costs (Telecom)
 (1,2,1,1,'2024-03-31',3,2024, 52000.000,0,'JV-2401','Fiber COGS Q1',1),
 (1,2,1,1,'2024-06-30',6,2024, 55000.000,0,'JV-2402','Fiber COGS Q2',1),
 (1,2,1,1,'2024-09-30',9,2024, 58000.000,0,'JV-2403','Fiber COGS Q3',1),
 (1,2,1,1,'2024-12-31',12,2024, 60000.000,0,'JV-2404','Fiber COGS Q4',1),
 (1,2,6,6,'2024-03-31',3,2024, 28000.000,1,'JV-2405','Intl peering Q1',1),
 (1,2,6,6,'2024-06-30',6,2024, 30000.000,1,'JV-2406','Intl peering Q2',1),
 (1,2,6,6,'2024-09-30',9,2024, 31000.000,1,'JV-2407','Intl peering Q3',1),
 (1,2,6,6,'2024-12-31',12,2024, 33000.000,1,'JV-2408','Intl peering Q4',1),
 -- FY2024 indirect (shared categories applied per company)
 (1,2,NULL,2,'2024-12-31',12,2024, 180000.000,1,'PAY-2401','Salaries Telecom',1),
 (1,3,NULL,2,'2024-12-31',12,2024, 220000.000,1,'PAY-2402','Salaries ICT',1),
 (1,4,NULL,2,'2024-12-31',12,2024, 140000.000,1,'PAY-2403','Salaries Finance',1),
 (1,2,NULL,3,'2024-12-31',12,2024, 48000.000,1,'JV-2410','Rent Telecom',1),
 (1,3,NULL,3,'2024-12-31',12,2024, 52000.000,1,'JV-2411','Rent ICT',1),
 (1,4,NULL,3,'2024-12-31',12,2024, 60000.000,1,'JV-2412','Rent Finance',1),
 -- FY2024 finance interest cost (fixed cost, revenue grows free)
 (1,4,15,16,'2024-12-31',12,2024, 45000.000,0,'JV-2415','Interest on lease book',1),
 (1,4,16,16,'2024-12-31',12,2024, 18000.000,0,'JV-2416','Interest on factoring book',1),
 -- FY2025 direct costs
 (2,2,1,1,'2025-03-31',3,2025, 55000.000,0,'JV-2501','Fiber COGS Q1',1),
 (2,2,1,1,'2025-06-30',6,2025, 58000.000,0,'JV-2502','Fiber COGS Q2',1),
 (2,2,6,6,'2025-03-31',3,2025, 30000.000,1,'JV-2503','Intl peering Q1',1),
 (2,2,6,6,'2025-06-30',6,2025, 32000.000,1,'JV-2504','Intl peering Q2',1),
 (2,3,8,15,'2025-03-31',3,2025, 14000.000,0,'JV-2505','Cloud hardware Q1',1),
 (2,3,8,15,'2025-06-30',6,2025, 15000.000,0,'JV-2506','Cloud hardware Q2',1),
 -- FY2025 indirect (shared)
 (2,2,NULL,2,'2025-06-30',6,2025, 95000.000,1,'PAY-2501','Salaries Telecom H1',1),
 (2,3,NULL,2,'2025-06-30',6,2025, 115000.000,1,'PAY-2502','Salaries ICT H1',1),
 (2,4,NULL,2,'2025-06-30',6,2025, 72000.000,1,'PAY-2503','Salaries Finance H1',1),
 (2,2,NULL,3,'2025-06-30',6,2025, 24000.000,1,'JV-2510','Rent Telecom H1',1),
 (2,3,NULL,3,'2025-06-30',6,2025, 26000.000,1,'JV-2511','Rent ICT H1',1),
 (2,4,NULL,3,'2025-06-30',6,2025, 30000.000,1,'JV-2512','Rent Finance H1',1),
 (2,4,15,16,'2025-06-30',6,2025, 24000.000,0,'JV-2515','Interest on lease H1',1);

-- ---------------------------------------------------------------------
-- 11. BUDGET — FY2025 v1 approved+locked (with monthly lines for 4 products)
-- ---------------------------------------------------------------------
INSERT INTO budgets (id, fy_id, company_id, version_no, version_label, source, status, approved_by, approved_at, is_locked, growth_pct, created_by) VALUES
 (1,2,2,1,'Initial Approved','manual','approved',1,'2025-01-10 08:00:00',1,8.000,1),
 (2,2,3,1,'Initial Approved','manual','approved',1,'2025-01-10 08:10:00',1,8.000,1),
 (3,2,4,1,'Initial Approved','manual','approved',1,'2025-01-10 08:20:00',1,8.000,1);

-- Budget lines: monthly revenue + auto direct/indirect for FY2025 (12 months x 3 cos x 2 prods = illustrative)
-- Direct/indirect computed via product cost %. We'll insert annual/12 per month for simplicity.
INSERT INTO budget_lines (budget_id, product_id, period_month, revenue_amount, direct_cost, indirect_cost)
SELECT b.id, p.product_id, m.m, p.annual_rev/12,
       (p.annual_rev/12) * pr.direct_cost_pct/100,
       (p.annual_rev/12) * pr.indirect_cost_pct/100
FROM budgets b
JOIN (
  -- annual revenue per (company, product)
  SELECT 2 company_id, 3 product_id, 600000.000 annual_rev UNION ALL
  SELECT 2, 6, 880000.000 UNION ALL
  SELECT 3, 8, 720000.000 UNION ALL
  SELECT 3, 11, 560000.000 UNION ALL
  SELECT 4, 15, 1000000.000 UNION ALL
  SELECT 4, 16, 520000.000
) p ON p.company_id = b.company_id
JOIN products pr ON pr.id = p.product_id
JOIN (
  SELECT 1 m UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL
  SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL
  SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12
) m ON 1=1
WHERE b.fy_id = 2;

-- ---------------------------------------------------------------------
-- 12. SETTINGS — brand, notification toggles, backup, integrations
-- ---------------------------------------------------------------------
INSERT INTO settings (`key`, value, category, description) VALUES
 ('brand.name','Etisalcom Accounts','brand','Application brand name'),
 ('brand.tagline','I C Tomorrow','brand','Brand tagline from etisalcom.com'),
 ('brand.color.primary','#ff6900','brand','Etisalcom orange'),
 ('brand.color.dark','#1A1A1A','brand','Etisalcom dark'),
 ('brand.color.grey','#4A4A4A','brand','Etisalcom grey'),
 ('brand.logo_url','/assets/logo-etisalcom.png','brand','Brand logo path'),
 ('email.enabled','1','email','Master email notification toggle'),
 ('email.host','smtp.etisalcom.com','email','SMTP host'),
 ('email.port','587','email','SMTP port'),
 ('email.user','accounts@etisalcom.com','email','SMTP user'),
 ('email.from','accounts@etisalcom.com','email','From address'),
 ('push.enabled','0','push','Web push notification toggle'),
 ('push.vapid_public','','push','VAPID public key'),
 ('whatsapp.enabled','0','whatsapp','WhatsApp notification toggle'),
 ('whatsapp.provider','meta','whatsapp','WhatsApp Business API provider'),
 ('whatsapp.phone_id','','whatsapp','WhatsApp sender phone id'),
 ('whatsapp.token','','whatsapp','WhatsApp API token'),
 ('backup.schedule','0 2 * * *','backup','Daily 02:00 cron for mysqldump'),
 ('backup.retention_days','30','backup','Days to keep backup files'),
 ('backup.dir','/var/backups/etisalcom-accounts','backup','Backup directory'),
 ('error_alert.email','admin@etisalcom.com','backup','Where 500 errors are emailed'),
 ('integration.msgp.enabled','0','integration','Microsoft GP connector toggle'),
 ('integration.msgp.url','','integration','MSGP SOAP endpoint'),
 ('integration.billing.enabled','0','integration','In-house billing system API toggle'),
 ('integration.billing.url','','integration','In-house billing system API base URL'),
 ('integration.billing.api_key','','integration','In-house billing system API key'),
 ('integration.billing.timeout','30','integration','Billing API request timeout (seconds)'),
 ('integration.billing.last_sync','','integration','Last successful billing sync (timestamp)'),
 ('integration.billing.auto_sync','0','integration','Auto-sync revenue from billing system daily');

-- ---------------------------------------------------------------------
-- 13. AUDIT LOG — bootstrap entry
-- ---------------------------------------------------------------------
INSERT INTO audit_log (user_id, action, entity, entity_id, company_id, changes, ip_address) VALUES
 (1,'SYSTEM','database','seed',NULL,JSON_OBJECT('note','Database seeded with Etisalcom group structure'),'127.0.0.1');
