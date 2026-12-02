# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] — 2026-11-29

Management review release — system-generated codes, bulk CSV import, daily
auto-fetch integration, management reports, and a polished login flow.

### Added

- **System-generated product & agent codes (F1, F2)** — leaving the *Code* field
  blank on the create form now auto-generates a stable, sortable code:
  `<CO>-P###` (primary product), `<PARENT>-##` (sub product), `<CO>-SA###`
  (sales agent). The next code is previewed live on the form. New endpoints
  `GET /products/next-code`, `GET /agents/next-code`.
- **Create a product in all companies at once (F1)** — the product form's
  *Company* dropdown now offers "🌐 All active companies"; a single save creates
  the same primary product in every subsidiary. `POST /products` accepts
  `company_ids: [...]` or `company_ids: 'all'` and returns the created list.
- **Bulk sales-agent target upload — last 3 years (F3)** —
  `POST /agents/targets/import` (CSV: `agent_code, product_code, fy_code,
  target_amount, notes`) loads targets for multiple financial years in one
  upload. Locked targets are skipped and reported. Template at
  `GET /agents/targets/import/template`. Button on the Sales Agents tab.
- **Revenue CSV import — last 3 years (F4)** — `POST /revenue/import` (CSV:
  `company_code, product_code, agent_code, txn_date, amount, quantity,
  reference_no, description`) loads historical revenue; the FY is matched from
  each row's date. Template + button on the Revenue tab.
- **Expense CSV import — direct & indirect (F6)** — `POST /expenses/import`
  (CSV: `company_code, category_code, product_code, txn_date, amount,
  is_shared, reference_no, description`) loads direct + indirect expense so the
  dashboard graphs populate. Template + button on the Expenses tab.
- **MSGP / in-house billing daily auto-fetch (F7)** — a new Integration service
  (`backend/services/integrations.js`) polls the billing API daily at 02:30 and
  imports new revenue idempotently (duplicates skipped by reference_no + amount
  + product). Self-disables when the toggle is off. New routes
  `GET /integrations/status`, `POST /integrations/sync`, and a new Configuration
  → Integrations view showing status, last-sync, a manual "Sync now" button, and
  an enable/disable auto-sync toggle.
- **Management reports (F8)** — new Reports tab with six reports, each scoped by
  the company/FY selectors and exportable to CSV: Company Summary, Profit &
  Loss, Agent Performance, Budget vs Actual, Expense Breakdown, Revenue Trend.
  Endpoints under `GET /reports/*`.
- **Login page with credentials + forgot-password (F9)** — the credential login
  page now has a "Forgot password?" link that queues a one-time reset email.

### Fixed

- **Expenses → "Add category" button did nothing (F5)** — the button was rendered
  in the Categories view but never wired to a handler. It is now wired in the
  shared `render()` so it works in both views.

### Changed

- Dashboard charts compacted for an at-a-glance management view (scroll height
  down ~41%, from 3678px to 2177px).
- `package.json` version bumped to 1.1.0.

## [1.0.0] — 2026-11-29

First production release.

### Added

- **Company management** — Configuration → Companies & FYs sub-tab to add, edit,
  and deactivate companies (soft delete) and manage financial years (add/close).
  New endpoints: `PATCH /companies/:id/active`, `POST /companies/financial-years`,
  `POST /companies/financial-years/:id/close`.
- **In-house billing system integration** — six new settings keys
  (`integration.billing.enabled`, `.url`, `.api_key`, `.timeout`, `.last_sync`,
  `.auto_sync`) surfaced in Configuration → Settings → Integration, alongside the
  existing MSGP connector.
- **Sales agent activate/deactivate** — every agent row has a Deactivate/Activate
  toggle and an Active checkbox in the edit form. Deactivation is a soft delete
  preserving targets and history; deactivated agents show an `inactive` badge and
  an Activate button to reinstate.
- **Budget deletion (draft only)** — `DELETE /budgets/:id` removes a wrongly-created
  draft budget and its lines. Approved/locked budgets return 423 and show no delete
  button, enforcing the locked-for-the-FY rule.
- **Trial balance CSV template** — `GET /config/trial-balance/template` downloads a
  ready-to-edit `trial-balance-template.csv` (balanced, 12 sample accounts). A
  "Download CSV template" button sits next to the upload form.
- **Enhanced dashboard graphics** — six chart panels: 3-year group revenue/expense/net
  grouped bar, revenue by company, net-profit trend line with YoY margin %,
  revenue-mix donut by company, expense-composition donut (direct vs indirect),
  and a per-company stacked bar (net + direct + indirect = revenue). New SVG chart
  helpers `donutChart` and `stackedBar` in `ui.js`.

### Core platform

- Multi-company, multi-financial-year P&L, budgeting, and sales-agent target tracking.
- 20-table MySQL schema with 6 computed views.
- 73-endpoint REST API (Express + mysql2) with JWT auth and granular RBAC
  (17 permissions).
- Dependency-free vanilla-JS SPA with hash routing and inline SVG charts.
- Sales-agent targets and budgets with approve-and-lock semantics for the FY.
- Trial balance upload with account→product/category mapping.
- Users & permissions management.
- Email (SMTP), WhatsApp (Meta Cloud API), and web-push notifications, configurable
  per channel.
- System tab: backup & restore (mysqldump gzipped, 30-day retention, pre-restore
  safety snapshots), notification log, audit log.

### Infrastructure

- One-command Ubuntu installer (`deploy/install.sh`): Node 20, MySQL 8, Nginx,
  Certbot, systemd service, UFW, daily backup cron, DB provisioning.
- Hardened systemd service (`NoNewPrivileges`, `ProtectSystem`, etc.).
- Nginx reverse proxy with HSTS preload, OCSP stapling, security headers, rate
  limiting, static asset caching, gzip.
- GitHub Actions CI/CD: push to `main` → SSH deploy (`deploy/deploy.sh`).
- Backup/restore scripts with automatic pruning and pre-restore snapshots.
- Single-file `preview.html` demo with an in-browser mock backend for zero-setup
  evaluation.

### Documentation

- README with quick start, install guide, CI/CD, config reference.
- `docs/ARCHITECTURE.md` — system design, data model, request flow, security model.
- `docs/API_REFERENCE.md` — all 73 endpoints.
- `docs/DEPLOYMENT.md` — full server setup with troubleshooting runbook.
- `docs/SECURITY.md` — threat model, hardening checklist, disclosure policy.
- `docs/CONTRIBUTING.md` — dev setup, code style, PR workflow.
- `Etisalcom_Accounts_Deployment_Guide.pdf` — printable guide.

### Security

- bcrypt password hashing (cost 10).
- JWT auth (12h expiry, HS256).
- 100% parameterised SQL (no injection vectors).
- All user input HTML-escaped on render (XSS prevention).
- Append-only audit log on every mutation.
- Secrets generated at install, `.env` chmod 600, git-ignored.
- HTTPS-only with HSTS; TLS 1.2/1.3.

## [Unreleased]

### Planned

- Automated test suite (Jest backend, Playwright E2E).
- Database migration tooling.
- Dark mode toggle.
- i18n / multi-language support.
- MSGP and billing-system live sync jobs.
