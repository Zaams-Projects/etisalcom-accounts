# Contributing

Thanks for your interest in improving Etisalcom Accounts. This document covers
the development setup, code style, and pull-request workflow.

## Development setup

### Prerequisites

- **Node.js 20 LTS** (or >= 18)
- **MySQL 8** (or use the mock preview for UI work)
- **Git**

### Local development

```bash
git clone https://github.com/etisalcom/accounts.git
cd etisalcom-accounts

# Backend
cd backend
cp .env.example .env          # edit DB credentials, JWT secret
npm install
npm run dev                   # node --watch server.js (auto-restart on change)

# Frontend — serve the static files
cd ../frontend
python3 -m http.server 5173   # visit http://localhost:5173
```

The backend listens on `:4000`. The frontend dev server proxies `/api/*` to it
(see the CORS origin `http://localhost:5173` in `.env.example`).

### Frontend-only work with the mock

For pure UI work you don't need MySQL or the backend. The `preview.html` build
inlines a complete mock backend:

```bash
python3 -m http.server 8080
# open http://localhost:8080/preview.html
```

Log in with `admin@etisalcom.com` / `Admin@2025`. All tabs are interactive.

The mock source lives in `scripts/etisalcom/mock-data.js` and
`scripts/etisalcom/mock-router.js`. Reassemble the preview after mock changes:

```bash
cd scripts/etisalcom
python3 assemble_preview.py
```

## Code style

### Backend (Node.js / Express)

- **Style**: Prettier defaults (2-space indent, single quotes, no semicolons at
  line starts). No strict linter is enforced; match the surrounding file.
- **Routes**: one file per resource in `backend/routes/`. Each route declares
  its permission with `requirePerm('perm.xxx')` — never skip this on a
  mutating endpoint.
- **SQL**: always parameterised (`pool.query(sql, [params])`). Never concatenate
  user input into SQL.
- **Errors**: throw or `return res.status(...).json({ error })`. The global
  error handler catches thrown errors and alerts `ERROR_ALERT_EMAIL`.
- **Audit**: every `POST`/`PUT`/`PATCH`/`DELETE` must call `audit(...)` with the
  user, action, entity, and a JSON diff of changes.

### Frontend (vanilla JS)

- **No framework, no build step.** Each tab is one file in `frontend/js/tabs/`,
  exporting `window.tab_<name>(root)`.
- **Render**: tabs build HTML strings and assign to `root.innerHTML`, then
  attach event handlers. Use `escapeHTML()` on any user-derived string before
  inserting it into HTML.
- **Charts**: use the SVG helpers in `ui.js` (`barChart`, `groupedBar`,
  `lineChart`, `donutChart`, `stackedBar`). Don't add a charting library.
- **API**: use the `api()` and `upload()` helpers from `api.js` — they inject
  the JWT and handle 401 redirects. Never call `fetch` directly for `/api/*`.
- **Money/format**: use `fmtMoney`, `fmtNum`, `fmtPct`, `fmtDate` from `ui.js`.

### SQL migrations

- Schema changes go in `backend/sql/01-schema.sql`. Use
  `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` so re-runs are safe.
- View changes go in `backend/sql/02-views.sql` (uses
  `CREATE OR REPLACE VIEW`).
- **Never** write a destructive `DROP TABLE` or `DROP COLUMN` in a migration
  without a backup-first note in the PR description.

## Pull-request workflow

1. **Branch** from `main`: `git checkout -b feat/<short-description>`.
2. **Commit** with conventional prefixes:
   - `feat:` new feature
   - `fix:` bug fix
   - `docs:` documentation only
   - `refactor:` code change that neither fixes a bug nor adds a feature
   - `chore:` tooling, deps, config
   - Example: `feat: add CSV template download for trial balance`
3. **Test locally**: run the preview, click through the affected tab(s), verify
   no console errors.
4. **Open a PR** against `main`. Describe what changed and why. Link any issue.
5. **Review**: a maintainer reviews. Address comments by pushing new commits
   (don't force-push during review).
6. **Merge**: squash-merge to `main`. The CI/CD workflow auto-deploys.

## Testing

There is no automated test suite yet (planned for v1.1). Until then:

- **Manual checklist**: log in as admin, hit every tab, perform one CRUD action
  per tab, confirm no console errors and the data persists on reload.
- **Mock preview**: reassemble and verify all 8 tabs render after any frontend
  change.
- **Backend smoke**: `curl` each new endpoint with a valid JWT.

## Areas that need contribution

- Automated test suite (Jest for backend, Playwright for E2E).
- Database migration tooling (replace raw SQL file re-runs).
- i18n (currently English-only; strings are inline).
- Dark mode toggle (CSS variables are already theme-ready).

## Questions

Open a GitHub Discussion, or email **dev@etisalcom.com**.
