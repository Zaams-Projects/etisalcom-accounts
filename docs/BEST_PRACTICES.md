# Best-Practice Review & Suggestions

A review of the Etisalcom Accounts v1.1.0 codebase with recommended next steps,
prioritised by impact. Items marked **Done** are already in this release; the
rest are recommendations for a future iteration.

---

## 1. Security (highest priority)

| Area | Status | Recommendation |
| --- | --- | --- |
| JWT auth on every API route | ✅ Done | — |
| bcrypt password hashing | ✅ Done | — |
| Rate limiting on login (30 / 15 min) | ✅ Done | Consider lowering to 10 for production, and add CAPTCHA after 3 failures. |
| Granular permissions + admin bypass | ✅ Done | — |
| Soft delete (never physical delete business rows) | ✅ Done | — |
| `.env` excluded from git | ✅ Done | — |
| **HTTPS enforcement** | ⚠️ Recommended | Nginx already terminates TLS via Certbot; add `Strict-Transport-Security` + `X-Content-Type-Options` headers in the Nginx config. |
| **Secrets rotation** | ⚠️ Recommended | Document a quarterly `JWT_SECRET` rotation runbook; rotating it invalidates all sessions (acceptable if announced). |
| **Audit log immutability** | ⚠️ Recommended | The `audit_log` table is append-only by convention; add a DB trigger or make the table `INSERT`-only via a restricted DB user to prevent tampering. |
| **Row-level company scoping** | ⚠️ Recommended | Currently a manager with `company_id=3` can still query other companies' data if they guess the ID. Add a server-side filter that restricts every list query to `req.user.company_id` for non-admins. This is the single most important security hardening left. |
| **File upload validation** | ⚠️ Recommended | CSV imports trust content type only. Validate the file magic bytes and cap at 5 MB (currently 10 MB). Store uploads outside the web root (already done) and purge after parse. |

## 2. Data integrity

| Area | Status | Recommendation |
| --- | --- | --- |
| Money stored as DECIMAL(18,3) for BHD | ✅ Done | — |
| All mutations in transactions where needed | ✅ Done | — |
| Foreign keys with sensible ON DELETE | ✅ Done | — |
| **Database backups** | ✅ Done | Daily mysqldump cron + retention. Consider adding **binlog** replication to a second host for point-in-time recovery. |
| **CSV import idempotency** | ✅ Done (revenue/billing) | The revenue and billing-sync paths deduplicate on `reference_no + amount + product`. Extend the same dedup key to the **expense** and **target** imports so re-uploads don't double-count. |
| **Trial balance → posting** | ⚠️ Recommended | The trial balance can be uploaded and mapped, but mapping does not yet create `revenue`/`expenses` rows. Add a "Post to ledger" action that converts mapped TB lines into actuals for the opening period. |
| **Closed-FY protection** | ⚠️ Recommended | Revenue/expense imports accept any date, including dates in a closed FY. Reject rows whose FY `is_closed = 1` unless an admin explicitly overrides. |

## 3. Performance & scalability

| Area | Status | Recommendation |
| --- | --- | --- |
| Connection pooling (mysql2) | ✅ Done | — |
| Indexed FK columns | ✅ Done | — |
| Denormalised `period_month`/`period_year` for fast filtering | ✅ Done | — |
| **Query limits** | ⚠️ Watch | Revenue/expense lists cap at 2000 rows. As data grows, add server-side pagination (`?page=&size=`) and a total-count header. |
| **Materialised dashboard views** | ⚠️ Recommended | The dashboard recomputes 3-year aggregates on every load. The SQL views help, but for >5 years of data consider a nightly rollup table (`daily_revenue_summary`) refreshed by the same scheduler that runs the billing sync. |
| **Report caching** | ⚠️ Recommended | Reports re-query on every tab switch. Cache the last report result in memory for 60 seconds keyed by (report, fy, company) to make tab-switching instant. |

## 4. Operations

| Area | Status | Recommendation |
| --- | --- | --- |
| systemd service with auto-restart | ✅ Done | — |
| Structured logging (morgan) | ✅ Done | Consider switching to JSON logs (`pino`) for log aggregation (Loki/CloudWatch). |
| Error alerting by email | ✅ Done | — |
| **Health check** | ✅ Done | `/health` returns `{ok:true}`. Extend it to verify the DB ping so the load balancer can drain on DB loss. |
| **Monitoring** | ⚠️ Recommended | Add a Prometheus `/metrics` endpoint (request count, DB pool usage, sync latency) and alert on error-rate > 1%. |
| **Blue-green deploy** | ⚠️ Recommended | The current deploy is stop-start. For zero-downtime, run two app instances behind Nginx upstream and toggle. |
| **DB migrations** | ⚠️ Recommended | Schema changes are raw SQL files run manually. Adopt a migration tool (e.g. `node-pg-migrate` equivalent for MySQL, or `umzug`) so upgrades are versioned and reversible. |

## 5. UX & accessibility

| Area | Status | Recommendation |
| --- | --- | --- |
| Responsive layout (mobile/tablet/desktop) | ✅ Done | — |
| Permission-gated tabs | ✅ Done | — |
| Toast notifications | ✅ Done | — |
| **Keyboard navigation** | ⚠️ Recommended | Modals trap focus only partially. Add focus-trap + Escape-to-close for full keyboard support. |
| **ARIA labels** | ⚠️ Recommended | Tables and charts lack `aria-label`/`role`. Add them so screen readers can announce the charts. |
| **Bulk actions** | ⚠️ Recommended | Revenue/expense tables have no multi-select. Add checkbox + bulk-delete for month-end cleanups. |
| **Dark mode** | 💡 Optional | The CSS uses CSS variables; a `prefers-color-scheme` media query would be low-effort. |

## 6. Suggested additional reports

The six reports shipped (Company Summary, P&L, Agent Performance, Budget vs
Actual, Expense Breakdown, Revenue Trend) cover the core management asks. For a
finance team, consider adding:

1. **Cash-flow projection** — revenue (budgeted) − direct cost − indirect cost,
   rolled up weekly, to flag months where the group dips negative.
2. **Product profitability ranking** — net margin % per product across the
   group, sorted, to identify loss-making products.
3. **Year-over-year growth matrix** — revenue/expense/net per company per year
   with % change, a single screen for the board pack.
4. **Agent target attainment heatmap** — agents × products, colour-coded by
   attainment %, to spot laggards at a glance.
5. **Shared-allocation audit** — every shared revenue/expense and how it was
   split, for the auditors.

Each maps to a new `/reports/<name>` endpoint reusing the existing scope helper
and a new card in the Reports tab — roughly 1–2 hours each.

## 7. Integration hardening (MSGP / billing)

The daily auto-fetch is functional but generic. Before going live:

1. **Contract the schema** — lock down the exact JSON shape the billing system
   returns and document it in `docs/INTEGRATION_CONTRACT.md`.
2. **Retry + backoff** — the current sync fails fast. Add 3 retries with
   exponential backoff for transient 5xx/network errors.
3. **Alert on sync failure** — if a daily sync fails, queue an email to
   `ERROR_ALERT_EMAIL` (the notify service already supports this).
4. **Reconciliation report** — after each sync, store a row count + total amount
   in a new `integration_sync_log` table so finance can reconcile against the
   billing system's own totals.

## 8. Recommended release cadence

- Tag every release (`v1.1.0`, `v1.1.1`, …) and keep `CHANGELOG.md` updated.
- Run the preview (this `preview.html`) as a smoke test before every deploy —
  it exercises every tab against the mock backend in seconds.
- Keep the mock backend in sync with new endpoints; it is the fastest regression
  catch.
