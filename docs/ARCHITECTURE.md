# Architecture

This document describes the system design, data model, request flow, and security
model of Etisalcom Accounts.

## 1. High-level design

```
                    ┌──────────────────────────────────────────┐
                    │              Browser (SPA)                │
                    │  vanilla JS · hash routing · SVG charts   │
                    └────────────────┬─────────────────────────┘
                                     │ HTTPS
                          ┌──────────▼──────────┐
                          │   Nginx (reverse     │  TLS termination,
                          │   proxy + static)    │  rate limiting,
                          │   accounts.etisalcom │  security headers
                          └──────────┬──────────┘
                                     │ :4000
                          ┌──────────▼──────────┐
                          │  Node.js / Express   │  JWT auth, RBAC,
                          │  backend (server.js)  │  audit log,
                          │                       │  error alerts
                          └─────┬──────────┬──────┘
                                │          │
                  ┌─────────────▼──┐  ┌────▼──────────────┐
                  │   MySQL 8      │  │  External channels │
                  │  (20 tables,   │  │  SMTP / WhatsApp   │
                  │   6 views)     │  │  Cloud API / push  │
                  └────────────────┘  └────────────────────┘
```

### Principles

- **Single-tenant, on-premise**: one MySQL database, one Node process, one Nginx
  vhost. The "group of companies" is modelled inside the data, not as separate
  deployments.
- **No frontend build step**: the SPA is plain HTML/CSS/JS served statically by
  Nginx. This eliminates a Node build dependency in CI and keeps the deploy
  surface tiny.
- **Soft deletes everywhere**: business rows (companies, products, agents,
  budgets) carry `is_active TINYINT(1)`. Nothing is physically deleted except
  draft budget lines, preserving audit history.
- **Approve-and-lock semantics**: sales-agent targets and budgets, once approved,
  are immutable for the financial year. Edits require a new version. This is the
  core financial-control guarantee.

## 2. Data model

20 tables, 6 views. The schema lives in `backend/sql/01-schema.sql`.

### Core entities

| Table | Purpose | Key columns |
| --- | --- | --- |
| `companies` | Group + subsidiaries (self-referential tree) | `group_parent_id`, `is_group`, `is_active` |
| `financial_years` | FY periods (e.g. FY2025, Jan–Dec) | `fy_code`, `start_date`, `end_date`, `is_closed` |
| `users` | Login accounts | `email`, `password_hash`, `role`, `company_id` |
| `user_permissions` | Granular perms (many-to-many) | `user_id`, `permission` |
| `products` | Revenue/cost lines per company | `parent_product_id`, `direct_cost_pct`, `indirect_cost_pct`, `is_revenue_account`, `cost_is_fixed` |
| `sales_agents` | Sales reps per company | `company_id`, `code`, `is_active`, `hire_date` |
| `agent_product_targets` | Per-agent, per-product, per-FY target | `agent_id`, `product_id`, `fy_id`, `target_amount`, `status`, `is_locked` |
| `revenue` | Recorded revenue lines | `company_id`, `fy_id`, `product_id`, `agent_id`, `amount`, `period_month` |
| `expenses` | Recorded expense lines | `company_id`, `fy_id`, `expense_category_id`, `amount`, `is_direct` |
| `expense_categories` | Chart-of-accounts for expenses | `code`, `name`, `is_direct` |
| `budgets` | Budget version headers | `fy_id`, `company_id`, `version_no`, `status`, `is_locked`, `growth_pct` |
| `budget_lines` | Monthly budget per product | `budget_id`, `product_id`, `period_month`, `revenue_amount` |
| `trial_balances` | TB upload headers | `company_id`, `fy_id`, `file_name`, `total_debit`, `total_credit` |
| `trial_balance_lines` | TB account lines + mapping | `account_code`, `product_id`, `expense_category_id` |
| `allocations` | Shared revenue/expense splits | `source_type`, `source_id`, `company_id`, `pct` |
| `notifications` | Email/WhatsApp/push queue | `channel`, `recipient`, `status`, `sent_at` |
| `settings` | Key-value app configuration | `key`, `value`, `category` |
| `audit_log` | Append-only change log | `user_id`, `action`, `entity`, `changes` (JSON) |
| `backup_history` | Backup run records | `file_name`, `file_size_mb`, `status` |
| `password_resets` | Self-service reset tokens | `user_id`, `token`, `expires_at` |

### Views (computed in SQL)

| View | Purpose |
| --- | --- |
| `v_products_tree` | Flattened product hierarchy with company |
| `v_agent_consolidated` | Per-agent rolled-up target vs achieved |
| `v_agent_product_detail` | Per-agent per-product target detail |
| `v_company_pnl` | Company-level P&L (revenue, direct, indirect, net) |
| `v_dashboard_3yr` | 3-year revenue/expense/net for dashboard |
| `v_budget_active` | The active (approved or latest draft) budget per company/FY |

### Why views?

P&L and target rollups are read-heavy and change shape with the data. Encoding
them as SQL views keeps the aggregation in the database (fast, consistent) and
the route handlers thin. The dashboard simply `SELECT * FROM v_dashboard_3yr`.

## 3. Request flow

1. **Auth**: `POST /api/auth/login` → returns a JWT (12h). The SPA stores it in
   `localStorage` and sends `Authorization: Bearer <token>` on every request.
2. **Middleware chain**: `authRequired` decodes the JWT and attaches `req.user`;
   `requirePerm('perm.xxx')` checks `user_permissions` (admins bypass).
3. **Route handler**: validates input, runs parameterised SQL via the mysql2 pool,
   writes an `audit_log` row for mutations, returns JSON.
4. **Error handler**: a final Express middleware catches errors, logs to stderr,
   queues an email alert to `ERROR_ALERT_EMAIL`, and returns a JSON error.
5. **Notifications**: mutations that need to notify (target approval, etc.) insert
   a row into `notifications` with `status='queued'`. A flush loop in `server.js`
   dispatches queued rows via SMTP / WhatsApp / push and marks them `sent`.

### Rate limiting

- `/api/auth/*` — 30 requests per 15 min per IP (brute-force protection).
- All `/api/*` — Nginx `limit_req` at 20 r/s with burst 40.

## 4. Frontend architecture

The SPA has no framework and no build step. It is a set of small modules:

- `app.js` — shell: top bar, company/FY selector, tab routing (hash-based),
  login/logout, permission gate.
- `api.js` — `fetch` wrapper that injects the JWT, handles 401, and falls back
  to the in-browser mock when the backend is unreachable (this powers
  `preview.html`).
- `ui.js` — shared primitives: modals, toasts, confirm dialogs, formatters
  (`fmtMoney`, `fmtDate`, `fmtPct`), and SVG chart helpers (`barChart`,
  `groupedBar`, `lineChart`, `donutChart`, `stackedBar`).
- `tabs/*.js` — one module per tab, each exporting `window.tab_<name>(root)`.

### The mock fallback

`preview.html` is the real frontend with the mock backend inlined. The mock
(`scripts/etisalcom/mock-*.js` in the source tree, inlined at assembly time)
intercepts `fetch` and `window.open`, returns seeded JSON, and mutates in-memory
state. This lets the preview run with zero infrastructure while exercising the
exact same UI code as production.

## 5. Security model

- **Authentication**: JWT (HS256), 12h expiry, secret in `.env`.
- **Authorization**: role + granular permissions. Routes declare
  `requirePerm('perm.xxx')`; admins bypass.
- **Company scoping**: managers are bound to a `company_id` and see only their
  company's data (enforced in SQL `WHERE` clauses, not just UI hiding).
- **SQL injection**: every query uses parameterised placeholders via mysql2.
- **Secrets**: `.env` is chmod 600, owned by the `etisalcom` user, never
  committed. `JWT_SECRET` and `DB_PASSWORD` are generated at install time.
- **Transport**: HTTPS-only (HSTS preload), TLS 1.2/1.3, OCSP stapling.
- **Process hardening**: the systemd unit sets `NoNewPrivileges`,
  `ProtectSystem=full`, `ProtectHome`, `ProtectKernelTunables`, etc.
- **Audit**: every mutation writes an `audit_log` row with the user, action,
  entity, and a JSON diff of changes.

See [SECURITY.md](SECURITY.md) for the full threat model and disclosure policy.
