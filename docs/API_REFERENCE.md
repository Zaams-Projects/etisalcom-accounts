# API Reference

All endpoints are prefixed with `/api`. Every request except `POST /api/auth/login`
and `POST /api/auth/forgot-password` requires an `Authorization: Bearer <jwt>`
header. Responses are JSON. Errors return `{ "error": "<message>" }` with the
appropriate HTTP status.

Permission annotations: 🔒 = requires the named permission (admins bypass).

## Authentication — `/api/auth`

| Method | Path | Permission | Body / Query | Returns |
| --- | --- | --- | --- | --- |
| POST | `/login` | — | `{ email, password }` | `{ token, user }` (12h JWT) |
| GET | `/me` | auth | — | current user + permissions |
| POST | `/change-password` | auth | `{ current_password, new_password }` | `{ ok }` |
| POST | `/forgot-password` | — | `{ email }` | `{ ok }` (always, to prevent enumeration) |

## Companies — `/api/companies`

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/` | auth | Returns company tree (group → children) |
| POST | `/` | 🔒 `perm.manage_companies` | Create company (code, name, group_parent_id, is_group, vat_no, …) |
| PUT | `/:id` | 🔒 `perm.manage_companies` | Update company fields incl. `is_active` |
| PATCH | `/:id/active` | 🔒 `perm.manage_companies` | `{ is_active: bool }` — activate/deactivate (soft delete) |
| GET | `/financial-years/list` | auth | All financial years |
| POST | `/financial-years` | 🔒 `perm.manage_settings` | `{ fy_code, start_date, end_date }` |
| POST | `/financial-years/:id/close` | 🔒 `perm.manage_settings` | Close an FY (read-only after) |

## Products — `/api/products`

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/` | auth | `?company_id=` filter; flat list with parent info |
| GET | `/tree` | auth | Hierarchical tree |
| GET | `/next-code` | auth | `?company_id=&type=primary\|sub&parent_id=` — preview next auto code |
| POST | `/` | 🔒 `perm.manage_products` | Create product. `code` optional (auto-generated); `company_ids: [...]` or `'all'` for multi-company primary creation |
| PUT | `/:id` | 🔒 `perm.manage_products` | Update (cost % cascade to sub-products) |
| POST | `/:id/promote` | 🔒 `perm.manage_products` | Sub-product → primary |
| POST | `/:id/demote` | 🔒 `perm.manage_products` | Primary → sub (body: `parent_product_id`) |
| DELETE | `/:id` | 🔒 `perm.manage_products` | Soft delete (`is_active = 0`) |

## Sales Agents — `/api/agents`

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/` | auth | `?company_id=` filter |
| GET | `/next-code` | auth | `?company_id=` — preview next auto agent code |
| POST | `/` | 🔒 `perm.manage_agents` | Create agent. `code` optional (auto-generated `<CO>-SA###`) |
| PUT | `/:id` | 🔒 `perm.manage_agents` | Update agent incl. `is_active` |
| DELETE | `/:id` | 🔒 `perm.manage_agents` | Deactivate (soft delete) |
| GET | `/:id/targets` | auth | `?fy_id=` — all product targets for agent in FY |
| GET | `/consolidated/all` | auth | `?fy_id=` — rolled-up target vs achieved per agent |
| GET | `/:id/detail` | auth | `?fy_id=` — per-product target detail |
| POST | `/:id/targets` | 🔒 `perm.set_targets` | `{ fy_id, targets: [{ product_id, target_amount }] }` — saves as draft |
| POST | `/:id/targets/submit` | 🔒 `perm.set_targets` | `{ fy_id }` — draft → submitted |
| POST | `/:id/targets/approve` | 🔒 `perm.approve_targets` | `{ fy_id }` — submitted → approved + locked, emails agent |
| POST | `/:id/targets/reject` | 🔒 `perm.approve_targets` | `{ fy_id, reason }` — submitted → draft |
| POST | `/targets/import` | 🔒 `perm.set_targets` | Multipart CSV — bulk targets for multiple FYs (locked rows skipped) |
| GET | `/targets/import/template` | auth | CSV template download |

## Revenue & Expenses — `/api/revenue`, `/api/expenses`

### Revenue

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/` | auth | `?fy_id=&company_id=` |
| POST | `/` | 🔒 `perm.manage_revenue` | `{ company_id, fy_id, product_id, agent_id, amount, period_month }` |
| PUT | `/:id` | 🔒 `perm.manage_revenue` | Update revenue line |
| DELETE | `/:id` | 🔒 `perm.manage_revenue` | Delete revenue line |
| POST | `/:id/allocate` | 🔒 `perm.manage_revenue` | Shared-revenue split across companies |
| POST | `/import` | 🔒 `perm.manage_revenue` | Multipart CSV — bulk revenue (FY matched from date) |
| GET | `/import/template` | auth | CSV template download |

### Expenses

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/` | auth | `?fy_id=&company_id=` |
| POST | `/` | 🔒 `perm.manage_expenses` | `{ company_id, fy_id, expense_category_id, amount, is_direct }` |
| PUT | `/:id` | 🔒 `perm.manage_expenses` | Update expense line |
| DELETE | `/:id` | 🔒 `perm.manage_expenses` | Delete expense line |
| POST | `/:id/allocate` | 🔒 `perm.manage_expenses` | Shared-expense split across companies |
| POST | `/import` | 🔒 `perm.manage_expenses` | Multipart CSV — bulk direct/indirect expenses |
| GET | `/import/template` | auth | CSV template download |

### Expense categories

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/categories/list` | auth | All categories |
| POST | `/categories` | 🔒 `perm.manage_expense_categories` | Create category |
| PUT | `/categories/:id` | 🔒 `perm.manage_expense_categories` | Update category |
| DELETE | `/categories/:id` | 🔒 `perm.manage_expense_categories` | Soft delete |

## Budgets — `/api/budgets`

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/` | auth | `?fy_id=&company_id=` — all versions |
| GET | `/:id/lines` | auth | Monthly budget lines for a version |
| POST | `/` | 🔒 `perm.add_budget` | `{ fy_id, company_id, version_label, lines: [...] }` |
| PUT | `/:id` | 🔒 `perm.add_budget` | Update draft budget lines |
| POST | `/generate-historical` | 🔒 `perm.generate_budget` | `{ fy_id, company_id, source_fy_id, growth_pct }` — new draft from last year |
| POST | `/:id/approve` | 🔒 `perm.approve_budget` | Lock budget for FY; archives prior approved version |
| GET | `/active/one` | auth | `?fy_id=&company_id=` — active (approved or latest draft) budget |
| DELETE | `/:id` | 🔒 `perm.add_budget` | Delete **draft only** — returns 423 if locked/approved |

## Dashboard — `/api/dashboard`

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/3yr` | auth | 3-year revenue/expense/net, group + per-company |
| GET | `/agent-shortfall` | auth | `?fy_id=` — agent target vs achieved |
| GET | `/company-pnl` | auth | `?fy_id=&company_id=` — product-level P&L |
| GET | `/kpis` | auth | `?fy_id=` — direct/indirect expense totals |

## Configuration — `/api/config`

### Trial balance

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| POST | `/trial-balance/upload` | 🔒 `perm.upload_trial_balance` | multipart: `file`, `fy_id`, `company_id`, `as_of_date` |
| GET | `/trial-balance/template` | auth | Downloads `trial-balance-template.csv` |
| GET | `/trial-balance/list` | auth | `?company_id=` — uploaded TBs |
| GET | `/trial-balance/:id/lines` | auth | TB account lines + mappings |
| POST | `/trial-balance/:id/map` | 🔒 `perm.upload_trial_balance` | `{ mappings: [{ line_id, product_id, expense_category_id }] }` |

### Users & permissions

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/users` | 🔒 `perm.manage_users` | All users + permissions catalogue |
| POST | `/users` | 🔒 `perm.manage_users` | Create user |
| PUT | `/users/:id` | 🔒 `perm.manage_users` | Update user |
| DELETE | `/users/:id` | 🔒 `perm.manage_users` | Deactivate user |
| GET | `/permissions` | auth | Permission catalogue |

### Settings

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/settings` | auth | All settings (brand, email, push, whatsapp, backup, integration.*) |
| PUT | `/settings` | 🔒 `perm.manage_settings` | `{ key: value, ... }` |

## System — `/api/system`

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| POST | `/backup` | 🔒 `perm.backup_restore` | Run mysqldump now |
| GET | `/backups` | 🔒 `perm.backup_restore` | Backup history |
| POST | `/restore` | 🔒 `perm.backup_restore` | Restore from a backup file (takes safety snapshot first) |
| GET | `/notifications` | 🔒 `perm.manage_settings` | Notification log |
| POST | `/notifications/send` | 🔒 `perm.manage_settings` | Flush queued notifications |
| GET | `/audit` | 🔒 `perm.manage_settings` | Audit log |

## Integrations — `/api/integrations`

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/status` | 🔒 `perm.manage_settings` | MSGP + billing config, last-sync, auto-sync flag |
| POST | `/sync` | 🔒 `perm.manage_settings` | `{ since? }` — manually pull revenue from billing system now |

The daily auto-sync runs server-side at 02:30 when
`integration.billing.enabled = 1` **and** `integration.billing.auto_sync = 1`.
It is idempotent — duplicates (same `reference_no` + `amount` + `product_id`)
are skipped, so re-running never double-counts.

## Reports — `/api/reports`

All reports honour `?fy_id=` (required), `?company_id=` (optional; omit for
consolidated), and `?from=&to=` (optional date range).

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/company-summary` | auth | One-row snapshot per company (revenue, expense, net, margin, target achievement) |
| GET | `/pl` | auth | Profit & Loss by company and product, with consolidated totals |
| GET | `/agent-performance` | auth | Target vs achievement per sales agent + consolidated |
| GET | `/budget-variance` | auth | Approved budget vs actual revenue per product, variance % |
| GET | `/expense-breakdown` | auth | Direct vs indirect by category, with totals |
| GET | `/revenue-trend` | auth | Monthly revenue trend across companies for the FY |

## Status codes

| Code | Meaning |
| --- | --- |
| 200 | Success |
| 400 | Bad request (missing/invalid input) |
| 401 | Not authenticated (missing/bad JWT) |
| 403 | Forbidden (missing permission) |
| 404 | Resource not found |
| 423 | Locked (e.g. trying to delete an approved budget) |
| 429 | Rate limited |
| 500 | Server error (alerted to `ERROR_ALERT_EMAIL`) |

## Example: approve an agent's targets

```bash
curl -X POST https://accounts.etisalcom.net/api/agents/3/targets/approve \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"fy_id": 2}'
# → { "ok": true, "locked": true, "emailed": true }
```
