# Etisalcom Accounts

**Product P&L & Budget Management System** for the Etisalcom group of companies.

A multi-company, multi-financial-year profit & loss, sales-agent target tracking and
budgeting platform. Built on Node.js (Express) + MySQL with a dependency-free vanilla-JS
SPA frontend, deployed on Ubuntu with Nginx and Let's Encrypt SSL.

- **Domain**: `https://accounts.etisalcom.net`
- **Stack**: Node.js 20 (Express) backend · vanilla JS SPA frontend · MySQL 8 · Nginx · Let's Encrypt
- **Theme**: Etisalcom orange `#ff6900` / dark `#1A1A1A` (Outfit + Plus Jakarta Sans)
- **Version**: 1.0.0 (production release)

---

## Table of contents

1. [Features by tab](#1-features-by-tab)
2. [Repository layout](#2-repository-layout)
3. [Quick start (local preview)](#3-quick-start-local-preview)
4. [First-time install (Ubuntu 22.04 / 24.04 LTS)](#4-first-time-install-ubuntu-2204--2404-lts)
5. [CI/CD via GitHub](#5-cicd-via-github)
6. [Configuration (`.env`)](#6-configuration-env)
7. [Backup & restore](#7-backup--restore)
8. [Permission catalogue](#8-permission-catalogue)
9. [Default logins](#9-default-logins)
10. [Documentation](#10-documentation)
11. [License](#11-license)

---

## 1. Features by tab

| Tab | What it does |
| --- | --- |
| **Dashboard** | Six graphical panels: 3-year group revenue/expense/net grouped bar, revenue by company, **net-profit trend line** with YoY margin %, **revenue-mix donut** by company, **expense-composition donut** (direct vs indirect), and a **per-company stacked bar** (net + direct + indirect = revenue). Plus KPI cards and a live agent-target shortfall table. Charts are compacted for an at-a-glance management view. |
| **Reports** | Six management reports, each scoped by the company/FY selectors and **exportable to CSV**: Company Summary, Profit & Loss, Agent Performance, Budget vs Actual, Expense Breakdown, and Revenue Trend. |
| **Products** | Primary & sub products per company with **system-generated codes** (`<CO>-P###`, `<PARENT>-##`) — leave the code blank to auto-generate. **Create a primary product in all companies at once.** Admin can **promote sub→primary or demote primary→sub** (applies immediately across all tables). Direct/indirect cost % per product. Revenue-only accounts (income, no cost). Fixed-cost flag. |
| **Sales Agents** | Each agent has multiple primary or sub products with their own target. **System-generated agent codes** (`<CO>-SA###`). **Bulk-import targets for the last 3 years** via CSV. Expand any agent to see per-product detail. Targets are **draft → submitted → approved (locked)**. Once approved, they are immutable for the financial year and an email is sent to the agent. **Activate/deactivate** agents (soft-delete — history preserved). |
| **Revenue** | Per-company revenue with revenue-only product flag, agent assignment, and shared-revenue allocation across companies. **Bulk-import revenue for the last 3 years** via CSV (FY matched from each row's date). |
| **Expenses** | Per-company expenses with **add-category** (direct/indirect), shared-expense allocation across companies, and **bulk-import direct + indirect expenses** via CSV so the dashboard graphs populate. |
| **Budget** | Per-company budget versions. Select primary or sub products. **Historical auto-generator** builds a new draft from last year's actuals × growth %. **Delete wrongly-created draft budgets** (before approval; approved budgets are locked for the FY). Once approved, the budget is locked (new changes require a new version). |
| **Configuration** | **Companies & financial years** management (add/edit/deactivate companies, add/close FYs). **Trial balance upload** (CSV) with a downloadable **CSV template** and account→product/category mapping. **Users & granular permissions**. **Integrations**: MSGP + **in-house billing system daily auto-fetch** (02:30, idempotent) with a manual "Sync now" button. **Settings**: email/push/WhatsApp toggles, backup schedule, brand. |
| **System** | Backup & restore (mysqldump, gzipped, with pre-restore safety snapshot), notification log (email/push/WhatsApp), audit log. |

Notifications are configurable per channel: email (SMTP), WhatsApp (Meta Cloud API), push (web-push). Error alerts are emailed to `ERROR_ALERT_EMAIL`.

---

## 2. Repository layout

```
etisalcom-accounts/
├── backend/
│   ├── server.js            # Express entrypoint (CORS, rate-limit, error alert, notif flush)
│   ├── db.js                # mysql2 pool
│   ├── package.json
│   ├── .env.example
│   ├── middleware/
│   │   ├── auth.js          # JWT + requirePerm + requireRole
│   │   └── audit.js         # audit_log writer
│   ├── routes/              # 73 endpoints across 9 files
│   │   ├── auth.js          # login, me, change-password, forgot-password
│   │   ├── companies.js     # companies (tree) + financial years + activate/deactivate
│   │   ├── products.js      # CRUD + promote/demote + cost-% cascade
│   │   ├── agents.js        # agents + multi-product targets + approve/lock + email
│   │   ├── finance.js       # revenue + expenses + categories + shared allocation
│   │   ├── budgets.js       # CRUD + versions + historical gen + approve/lock + delete
│   │   ├── dashboard.js     # 3-yr, consolidated, agent-shortfall, KPIs, company P&L
│   │   ├── config.js        # trial balance (+template), users+permissions, settings
│   │   └── system.js        # backup/restore, notifications, audit log
│   ├── services/
│   │   └── notify.js        # email/whatsapp/push dispatcher
│   └── sql/
│       ├── 01-schema.sql    # 20 tables
│       ├── 02-views.sql     # 6 views
│       └── 03-seed.sql      # Etisalcom group structure + demo data
├── frontend/
│   ├── index.html
│   ├── css/app.css
│   ├── js/
│   │   ├── api.js           # fetch wrapper + mock fallback
│   │   ├── app.js           # SPA shell, auth, routing
│   │   ├── ui.js            # forms, modals, charts (bar/grouped/line/donut/stacked)
│   │   └── tabs/            # dashboard, products, agents, revenue, expenses,
│   │       │                  budget, config, system
│   └── assets/logo-etisalcom.svg
├── deploy/
│   ├── install.sh           # one-time server installer
│   ├── deploy.sh            # git pull + npm install + restart
│   ├── backup.sh            # gzipped mysqldump (cron at 02:00)
│   ├── restore.sh           # restore with pre-restore snapshot
│   ├── seed-db.sh           # reload schema + views + seed
│   ├── issue-cert.sh        # Let's Encrypt certificate
│   ├── nginx/etisalcom-accounts.conf
│   └── systemd/etisalcom-accounts.service
├── docs/                    # ARCHITECTURE, API_REFERENCE, DEPLOYMENT, SECURITY, CONTRIBUTING
├── .github/workflows/deploy.yml   # CI/CD: push to main → SSH deploy
├── preview.html             # single-file runnable demo (open in any browser)
├── Etisalcom_Accounts_Deployment_Guide.pdf
├── CHANGELOG.md
├── LICENSE
└── README.md
```

---

## 3. Quick start (local preview)

The fastest way to see the application — no database, no install. `preview.html`
is a self-contained single-file build with an in-browser mock backend seeded with
the full Etisalcom group structure.

```bash
# Option A — just open the file
open preview.html          # macOS
xdg-open preview.html      # Linux
start preview.html         # Windows

# Option B — serve it (avoids file:// quirks)
python3 -m http.server 8080
# then visit http://localhost:8080/preview.html
```

Login with `admin@etisalcom.com` / `Admin@2025`. All eight tabs are fully
interactive against the mock — create companies, deactivate agents, delete draft
budgets, download the trial-balance CSV template, and explore the dashboard charts.

---

## 4. First-time install (Ubuntu 22.04 / 24.04 LTS)

```bash
# 1. SSH to the server, clone the repo
sudo mkdir -p /opt && sudo chown $USER /opt
git clone https://github.com/etisalcom/accounts.git /opt/etisalcom-accounts
cd /opt/etisalcom-accounts

# 2. Point DNS: A record  accounts.etisalcom.net  ->  <server IP>

# 3. Run the installer (installs Node 20, MySQL 8, Nginx, Certbot, the
#    systemd service, daily backup cron; provisions DB + seed)
sudo bash deploy/install.sh

# 4. If DNS wasn't ready during install, issue the cert now:
sudo bash deploy/issue-cert.sh
```

The installer provisions a strong random DB password and JWT secret, writes
`backend/.env` (chmod 600), creates a hardened `etisalcom` system user, loads the
schema + views + seed, configures Nginx (HTTP→HTTPS redirect, security headers,
rate limiting), enables UFW, and starts the service.

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full step-by-step with
troubleshooting.

---

## 5. CI/CD via GitHub

Pushing to `main` triggers the GitHub Actions workflow
(`.github/workflows/deploy.yml`), which SSHes into the server and runs
`deploy/deploy.sh`:

```bash
# On your laptop:
git add . && git commit -m "feat: ..." && git push origin main
# → GitHub Actions deploys to the server automatically
```

`deploy.sh` does `git fetch + reset --hard origin/main`, reinstalls npm deps,
reloads DB views (non-destructive) and restarts the service.

**GitHub secrets to set** (repo → Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `DEPLOY_SSH_HOST` | IP or hostname of the Ubuntu server |
| `DEPLOY_SSH_USER` | a sudo-capable user (e.g. `ubuntu` or `deploy`) |
| `DEPLOY_SSH_KEY` | private SSH key (PEM) for that user |
| `DEPLOY_SSH_PORT` | (optional) SSH port, default 22 |

---

## 6. Configuration (`.env`)

| Var | Meaning |
| --- | --- |
| `JWT_SECRET` | Long random string for signing tokens (auto-generated by install.sh) |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` | MySQL credentials (auto-provisioned by install.sh) |
| `CORS_ORIGINS` | Comma-separated allowed origins (the public URL) |
| `APP_URL` | Public base URL used inside notification emails |
| `ERROR_ALERT_EMAIL` | Where 500 errors are emailed |
| `UPLOAD_DIR` | Where trial balance uploads land |
| `BACKUP_DIR` | Where mysqldump gz files are written |

Channel toggles + credentials (email SMTP, WhatsApp, push, backup schedule,
brand colors, MSGP integration, **in-house billing system API**) live in the
**Configuration → Settings** tab and are stored in the `settings` table.

---

## 7. Backup & restore

- **Automatic**: daily `mysqldump` at 02:00 (cron installed by `install.sh`), 30-day retention.
- **Manual**: System → Backup & Restore → "Run backup now", or `sudo bash deploy/backup.sh`.
- **Restore**: System → Backup & Restore → "Restore", or `sudo bash deploy/restore.sh <file.sql.gz>`.
  A pre-restore safety snapshot is always taken first.

---

## 8. Permission catalogue

`perm.manage_companies`, `perm.manage_products`, `perm.manage_agents`,
`perm.set_targets`, `perm.approve_targets`, `perm.manage_revenue`,
`perm.manage_expenses`, `perm.manage_expense_categories`, `perm.add_budget`,
`perm.approve_budget`, `perm.generate_budget`, `perm.upload_trial_balance`,
`perm.manage_users`, `perm.view_reports`, `perm.export_data`,
`perm.manage_settings`, `perm.backup_restore`.

Admins bypass the granular check.

---

## 9. Default logins

| Email | Role | Password |
| --- | --- | --- |
| `admin@etisalcom.com` | admin (all permissions) | `Admin@2025` |
| `manager.ict@etisalcom.com` | manager (ICT company-scoped) | `Admin@2025` |
| `viewer@etisalcom.com` | viewer (read-only) | `Admin@2025` |

> **Change the admin password immediately after first login.**

---

## 10. Documentation

| Document | Contents |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design, data model, request flow, security model |
| [docs/API_REFERENCE.md](docs/API_REFERENCE.md) | All 73 REST endpoints grouped by resource |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Full server setup, DNS, SSL, troubleshooting, runbook |
| [docs/SECURITY.md](docs/SECURITY.md) | Threat model, hardening, responsible disclosure |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) | Development setup, code style, pull-request workflow |
| [CHANGELOG.md](CHANGELOG.md) | Versioned release history |
| [Etisalcom_Accounts_Deployment_Guide.pdf](Etisalcom_Accounts_Deployment_Guide.pdf) | Printable deployment guide |

---

## 11. License

Proprietary — © Etisalcom. See [LICENSE](LICENSE).
