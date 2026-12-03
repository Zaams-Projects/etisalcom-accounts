-- =====================================================================
--  Etisalcom Accounts — Product P&L & Budget Management System
--  MySQL 8.0+ schema
--  Domain: accounts.etisalcom.net  (group of companies under Etisalcom)
-- =====================================================================
--  Conventions
--    * All money columns DECIMAL(18,3) — Bahraini Dinar (BHD) is 3-dp.
--    * Every business table has: company_id (nullable where group-level),
--      is_active, created_at, updated_at, created_by, updated_by.
--    * Soft delete via is_active = 0; never physically DELETE business rows.
-- =====================================================================

CREATE DATABASE IF NOT EXISTS etisalcom_accounts
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE etisalcom_accounts;

SET NAMES utf8mb4;
-- FK checks OFF for the whole drop/recreate section: the script drops parent
-- tables (companies) before their children (financial_years, users, ...),
-- which fails with ERROR 3730 on re-runs when tables already exist. With
-- checks off, drop order is irrelevant. Restored to ON at the end of the file.
SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------
-- 1. GROUP & COMPANIES
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS companies;
CREATE TABLE companies (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  code            VARCHAR(20)  NOT NULL UNIQUE,            -- e.g. ETIS, ESOL, EFIN
  name            VARCHAR(150) NOT NULL,
  legal_name      VARCHAR(200),
  group_parent_id INT          NULL,                       -- NULL => top-level group co.
  is_group        TINYINT(1)   NOT NULL DEFAULT 0,         -- 1 = holding/group company
  logo_url        VARCHAR(255),
  vat_no          VARCHAR(50),
  cr_no           VARCHAR(50),                             -- Commercial Registration
  address         VARCHAR(300),
  phone           VARCHAR(40),
  email           VARCHAR(120),
  currency        VARCHAR(3)   NOT NULL DEFAULT 'BHD',
  fiscal_month_start TINYINT  NOT NULL DEFAULT 1,          -- 1 = January
  is_active       TINYINT(1)   NOT NULL DEFAULT 1,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by      INT,
  updated_by      INT,
  CONSTRAINT fk_companies_parent FOREIGN KEY (group_parent_id)
      REFERENCES companies(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 2. FINANCIAL YEARS
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS financial_years;
CREATE TABLE financial_years (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  company_id   INT          NULL,                          -- NULL => group-wide year
  fy_code      VARCHAR(20)  NOT NULL,                      -- e.g. FY2025
  start_date   DATE         NOT NULL,
  end_date     DATE         NOT NULL,
  is_closed    TINYINT(1)   NOT NULL DEFAULT 0,
  is_active    TINYINT(1)   NOT NULL DEFAULT 1,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fy (company_id, fy_code),
  CONSTRAINT fk_fy_company FOREIGN KEY (company_id)
      REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 3. USERS & PERMISSIONS
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS users;
CREATE TABLE users (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  email           VARCHAR(150) NOT NULL UNIQUE,
  password_hash   VARCHAR(255) NOT NULL,                   -- bcrypt
  full_name       VARCHAR(150) NOT NULL,
  role            ENUM('admin','manager','accountant','viewer') NOT NULL DEFAULT 'viewer',
  company_id      INT          NULL,                       -- NULL = group-level access
  phone           VARCHAR(40),
  whatsapp        VARCHAR(40),
  is_active       TINYINT(1)  NOT NULL DEFAULT 1,
  last_login_at   DATETIME    NULL,
  created_at      DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_company FOREIGN KEY (company_id)
      REFERENCES companies(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Granular permission flags (sum-of-permissions pattern).
DROP TABLE IF EXISTS user_permissions;
CREATE TABLE user_permissions (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  user_id         INT NOT NULL,
  permission_code VARCHAR(50) NOT NULL,    -- see seed for the catalogue
  CONSTRAINT fk_perm_user FOREIGN KEY (user_id)
      REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uq_user_perm (user_id, permission_code)
) ENGINE=InnoDB;

DROP TABLE IF EXISTS password_resets;
CREATE TABLE password_resets (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  user_id    INT NOT NULL,
  token      VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  used       TINYINT(1) NOT NULL DEFAULT 0,
  CONSTRAINT fk_pr_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 4. PRODUCTS  (primary + sub, with cost % and revenue-only flag)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS products;
CREATE TABLE products (
  id                  INT AUTO_INCREMENT PRIMARY KEY,
  company_id          INT          NOT NULL,
  parent_product_id   INT          NULL,                   -- NULL => primary product
  code                VARCHAR(40)  NOT NULL,
  name                VARCHAR(200) NOT NULL,
  description         TEXT,
  -- cost model
  is_revenue_account  TINYINT(1)   NOT NULL DEFAULT 0,     -- 1 = revenue-only, no cost
  direct_cost_pct     DECIMAL(6,3) NOT NULL DEFAULT 0.000, -- % of revenue
  indirect_cost_pct   DECIMAL(6,3) NOT NULL DEFAULT 0.000, -- % of revenue
  cost_is_fixed       TINYINT(1)   NOT NULL DEFAULT 0,     -- 1 = cost fixed, revenue grows free
  unit_of_measure     VARCHAR(20),
  is_active           TINYINT(1)   NOT NULL DEFAULT 1,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by          INT,
  updated_by          INT,
  UNIQUE KEY uq_product_code (company_id, code),
  KEY idx_parent (parent_product_id),
  CONSTRAINT fk_prod_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_prod_parent  FOREIGN KEY (parent_product_id) REFERENCES products(id) ON DELETE RESTRICT,
  CONSTRAINT chk_cost_pct CHECK (direct_cost_pct BETWEEN 0 AND 100 AND indirect_cost_pct BETWEEN 0 AND 100)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 5. SALES AGENTS  + multi-product targets
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS sales_agents;
CREATE TABLE sales_agents (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  company_id    INT          NOT NULL,
  code          VARCHAR(40)  NOT NULL,
  name          VARCHAR(150) NOT NULL,
  email         VARCHAR(150),
  phone         VARCHAR(40),
  whatsapp      VARCHAR(40),
  designation   VARCHAR(100),
  line_manager  INT          NULL,                         -- self-ref to sales_agents
  hire_date     DATE,
  is_active     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by    INT,
  updated_by    INT,
  UNIQUE KEY uq_agent_code (company_id, code),
  CONSTRAINT fk_agent_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_agent_mgr     FOREIGN KEY (line_manager)  REFERENCES sales_agents(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Agent ↔ product target (one row = one agent's target for one product in one FY)
DROP TABLE IF EXISTS agent_product_targets;
CREATE TABLE agent_product_targets (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  fy_id           INT NOT NULL,
  agent_id        INT NOT NULL,
  product_id      INT NOT NULL,
  target_amount   DECIMAL(18,3) NOT NULL DEFAULT 0,
  notes           VARCHAR(255),
  -- approval / lock workflow
  status          ENUM('draft','submitted','approved','rejected') NOT NULL DEFAULT 'draft',
  approved_by     INT  NULL,
  approved_at     DATETIME NULL,
  is_locked       TINYINT(1) NOT NULL DEFAULT 0,           -- 1 once approved within FY => immutable
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by      INT,
  updated_by      INT,
  UNIQUE KEY uq_apt (fy_id, agent_id, product_id),
  KEY idx_apt_agent (agent_id),
  KEY idx_apt_product (product_id),
  CONSTRAINT fk_apt_fy      FOREIGN KEY (fy_id)      REFERENCES financial_years(id) ON DELETE CASCADE,
  CONSTRAINT fk_apt_agent   FOREIGN KEY (agent_id)   REFERENCES sales_agents(id)    ON DELETE CASCADE,
  CONSTRAINT fk_apt_product FOREIGN KEY (product_id) REFERENCES products(id)        ON DELETE CASCADE,
  CONSTRAINT chk_apt_lock CHECK (NOT (is_locked = 1 AND status <> 'approved'))
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 6. EXPENSE CATEGORIES + EXPENSES
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS expense_categories;
CREATE TABLE expense_categories (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  company_id   INT          NULL,                          -- NULL = shared/group category
  code         VARCHAR(40)  NOT NULL,
  name         VARCHAR(150) NOT NULL,
  is_direct    TINYINT(1)   NOT NULL DEFAULT 0,            -- 1 = direct, 0 = indirect
  is_shared    TINYINT(1)   NOT NULL DEFAULT 0,            -- 1 = allocate across companies
  allocation_basis ENUM('revenue','equal','manual') NOT NULL DEFAULT 'revenue',
  parent_category_id INT    NULL,
  is_active    TINYINT(1)   NOT NULL DEFAULT 1,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_cat_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_cat_parent  FOREIGN KEY (parent_category_id) REFERENCES expense_categories(id) ON DELETE SET NULL
) ENGINE=InnoDB;

DROP TABLE IF EXISTS expenses;
CREATE TABLE expenses (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  fy_id             INT          NOT NULL,
  company_id        INT          NOT NULL,
  product_id        INT          NULL,                     -- NULL = company-level
  expense_category_id INT        NOT NULL,
  txn_date          DATE         NOT NULL,
  period_month      TINYINT      NOT NULL,                 -- 1..12 (denormalised for fast filter)
  period_year       SMALLINT     NOT NULL,
  amount            DECIMAL(18,3) NOT NULL,
  is_shared         TINYINT(1)   NOT NULL DEFAULT 0,
  allocated_amount  DECIMAL(18,3) NULL,                    -- this co's share after allocation
  reference_no      VARCHAR(80),
  description       VARCHAR(255),
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by        INT,
  updated_by        INT,
  KEY idx_exp_fy (fy_id),
  KEY idx_exp_company (company_id),
  KEY idx_exp_product (product_id),
  KEY idx_exp_period (period_year, period_month),
  CONSTRAINT fk_exp_fy        FOREIGN KEY (fy_id)               REFERENCES financial_years(id)    ON DELETE CASCADE,
  CONSTRAINT fk_exp_company   FOREIGN KEY (company_id)          REFERENCES companies(id)          ON DELETE CASCADE,
  CONSTRAINT fk_exp_product   FOREIGN KEY (product_id)          REFERENCES products(id)           ON DELETE SET NULL,
  CONSTRAINT fk_exp_category  FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 7. REVENUE
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS revenue;
CREATE TABLE revenue (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  fy_id         INT          NOT NULL,
  company_id    INT          NOT NULL,
  product_id    INT          NOT NULL,
  agent_id      INT          NULL,
  txn_date      DATE         NOT NULL,
  period_month  TINYINT      NOT NULL,
  period_year   SMALLINT     NOT NULL,
  amount        DECIMAL(18,3) NOT NULL,
  quantity      DECIMAL(18,3) NULL,
  is_shared     TINYINT(1)   NOT NULL DEFAULT 0,
  allocated_amount DECIMAL(18,3) NULL,
  reference_no  VARCHAR(80),
  description   VARCHAR(255),
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by    INT,
  updated_by    INT,
  KEY idx_rev_fy (fy_id),
  KEY idx_rev_company (company_id),
  KEY idx_rev_product (product_id),
  KEY idx_rev_period (period_year, period_month),
  CONSTRAINT fk_rev_fy       FOREIGN KEY (fy_id)      REFERENCES financial_years(id) ON DELETE CASCADE,
  CONSTRAINT fk_rev_company  FOREIGN KEY (company_id) REFERENCES companies(id)       ON DELETE CASCADE,
  CONSTRAINT fk_rev_product  FOREIGN KEY (product_id) REFERENCES products(id)        ON DELETE RESTRICT,
  CONSTRAINT fk_rev_agent    FOREIGN KEY (agent_id)   REFERENCES sales_agents(id)    ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 8. BUDGET  (versions + lines, historical generator, lock)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS budgets;
CREATE TABLE budgets (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  fy_id         INT          NOT NULL,
  company_id    INT          NOT NULL,
  version_no    INT          NOT NULL DEFAULT 1,
  version_label VARCHAR(80)  NOT NULL,                     -- e.g. "Initial", "AutoGen 2025-11-29"
  source        ENUM('manual','historical','import') NOT NULL DEFAULT 'manual',
  status        ENUM('draft','submitted','approved','rejected','archived') NOT NULL DEFAULT 'draft',
  approved_by   INT          NULL,
  approved_at   DATETIME     NULL,
  is_locked     TINYINT(1)   NOT NULL DEFAULT 0,           -- 1 once approved => immutable for the FY
  growth_pct    DECIMAL(6,3) NULL,                         -- applied by the historical generator
  notes         VARCHAR(500),
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by    INT,
  updated_by    INT,
  UNIQUE KEY uq_budget_version (fy_id, company_id, version_no),
  CONSTRAINT fk_budget_fy      FOREIGN KEY (fy_id)      REFERENCES financial_years(id) ON DELETE CASCADE,
  CONSTRAINT fk_budget_company FOREIGN KEY (company_id) REFERENCES companies(id)       ON DELETE CASCADE
) ENGINE=InnoDB;

DROP TABLE IF EXISTS budget_lines;
CREATE TABLE budget_lines (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  budget_id       INT          NOT NULL,
  product_id      INT          NOT NULL,                   -- can be primary OR sub
  period_month    TINYINT      NOT NULL,                   -- 1..12
  revenue_amount  DECIMAL(18,3) NOT NULL DEFAULT 0,
  direct_cost     DECIMAL(18,3) NOT NULL DEFAULT 0,        -- auto = revenue * product.direct_cost_pct (unless cost_is_fixed)
  indirect_cost   DECIMAL(18,3) NOT NULL DEFAULT 0,        -- auto = revenue * product.indirect_cost_pct
  notes           VARCHAR(255),
  UNIQUE KEY uq_bl (budget_id, product_id, period_month),
  CONSTRAINT fk_bl_budget  FOREIGN KEY (budget_id)  REFERENCES budgets(id)  ON DELETE CASCADE,
  CONSTRAINT fk_bl_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 9. TRIAL BALANCE (uploaded as opening balances)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS trial_balances;
CREATE TABLE trial_balances (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  company_id    INT          NOT NULL,
  fy_id         INT          NOT NULL,
  file_name     VARCHAR(255) NOT NULL,
  uploaded_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  uploaded_by   INT,
  as_of_date    DATE         NOT NULL,
  total_debit   DECIMAL(18,3) NOT NULL DEFAULT 0,
  total_credit  DECIMAL(18,3) NOT NULL DEFAULT 0,
  status        ENUM('uploaded','mapped','posted') NOT NULL DEFAULT 'uploaded',
  CONSTRAINT fk_tb_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_tb_fy      FOREIGN KEY (fy_id)      REFERENCES financial_years(id) ON DELETE CASCADE
) ENGINE=InnoDB;

DROP TABLE IF EXISTS trial_balance_lines;
CREATE TABLE trial_balance_lines (
  id                 INT AUTO_INCREMENT PRIMARY KEY,
  trial_balance_id   INT          NOT NULL,
  account_code       VARCHAR(40)  NOT NULL,
  account_name       VARCHAR(200),
  debit              DECIMAL(18,3) NOT NULL DEFAULT 0,
  credit             DECIMAL(18,3) NOT NULL DEFAULT 0,
  -- mapping to a product / category (NULL = unmapped)
  product_id         INT          NULL,
  expense_category_id INT         NULL,
  is_opening         TINYINT(1)   NOT NULL DEFAULT 1,
  CONSTRAINT fk_tbl_tb       FOREIGN KEY (trial_balance_id)    REFERENCES trial_balances(id)     ON DELETE CASCADE,
  CONSTRAINT fk_tbl_product  FOREIGN KEY (product_id)          REFERENCES products(id)           ON DELETE SET NULL,
  CONSTRAINT fk_tbl_category FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 10. SHARED ALLOCATION LEDGER (revenue & expense shared across companies)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS allocations;
CREATE TABLE allocations (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  fy_id            INT          NOT NULL,
  source_type      ENUM('revenue','expense') NOT NULL,
  source_id        INT          NOT NULL,
  from_company_id  INT          NOT NULL,
  to_company_id    INT          NOT NULL,
  allocated_amount DECIMAL(18,3) NOT NULL,
  allocation_pct   DECIMAL(8,5) NOT NULL,
  basis            ENUM('revenue','equal','manual') NOT NULL DEFAULT 'revenue',
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_alloc_source (source_type, source_id),
  CONSTRAINT fk_alloc_fy   FOREIGN KEY (fy_id)           REFERENCES financial_years(id) ON DELETE CASCADE,
  CONSTRAINT fk_alloc_from FOREIGN KEY (from_company_id) REFERENCES companies(id)       ON DELETE CASCADE,
  CONSTRAINT fk_alloc_to   FOREIGN KEY (to_company_id)   REFERENCES companies(id)       ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 11. NOTIFICATIONS  (email / push / whatsapp — all configurable)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS notifications;
CREATE TABLE notifications (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  channel       ENUM('email','push','whatsapp','inapp') NOT NULL,
  recipient     VARCHAR(200) NOT NULL,    -- email / phone / user-id
  user_id       INT NULL,
  subject       VARCHAR(255),
  body          TEXT,
  template_code VARCHAR(60),              -- e.g. 'target_approved','budget_locked'
  status        ENUM('queued','sent','failed') NOT NULL DEFAULT 'queued',
  error_message VARCHAR(500),
  sent_at       DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notif_status (status),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 12. SETTINGS  (notification toggles, brand, integrations)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS settings;
CREATE TABLE settings (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  `key`        VARCHAR(80)  NOT NULL UNIQUE,
  value        TEXT,
  category     VARCHAR(40),                -- brand, email, push, whatsapp, backup, integration
  description  VARCHAR(255),
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 13. AUDIT LOG
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS audit_log;
CREATE TABLE audit_log (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT,
  action      VARCHAR(40)  NOT NULL,       -- CREATE / UPDATE / DELETE / APPROVE / LOCK / LOGIN / EXPORT
  entity      VARCHAR(60),
  entity_id   VARCHAR(40),
  company_id  INT,
  changes     JSON,
  ip_address  VARCHAR(45),
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_user (user_id),
  KEY idx_audit_entity (entity, entity_id),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 14. BACKUP HISTORY  (records of each backup.sh run)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS backup_history;
CREATE TABLE backup_history (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  file_name     VARCHAR(255) NOT NULL,
  file_size_mb  DECIMAL(10,2),
  status        ENUM('success','failed') NOT NULL,
  error_message VARCHAR(500),
  created_by    VARCHAR(60),               -- 'system' or user email
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Restore FK checks (schema load complete).
SET FOREIGN_KEY_CHECKS = 1;
