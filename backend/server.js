// server.js — Etisalcom Accounts backend entrypoint
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const { ping } = require('./db');
const notify = require('./services/notify');
const integrations = require('./services/integrations');

const app = express();
const PORT = process.env.PORT || 4000;

// ---------- middleware ----------
const origins = (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim());
app.use(cors({ origin: origins, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan('tiny'));

// rate-limit auth endpoints to slow brute force
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);

// ---------- static frontend ----------
app.use(express.static(path.join(__dirname, '..', 'frontend')));
app.get('/health', (req, res) => res.json({ ok: true, ts: Date.now() }));

// ---------- routes ----------
app.use('/api/auth', require('./routes/auth'));
app.use('/api/companies', require('./routes/companies'));
app.use('/api/products', require('./routes/products'));
app.use('/api/agents', require('./routes/agents'));
app.use('/api/revenue', require('./routes/finance'));
app.use('/api/expenses', require('./routes/finance'));
app.use('/api/budgets', require('./routes/budgets'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/config', require('./routes/config'));
app.use('/api/system', require('./routes/system'));
app.use('/api/integrations', require('./routes/integrations'));
app.use('/api/reports', require('./routes/reports'));

// SPA fallback: any non-API GET serves index.html
app.get(/^\/(?!api|assets).*/, (req, res, next) => {
  const idx = path.join(__dirname, '..', 'frontend', 'index.html');
  if (fs.existsSync(idx)) return res.sendFile(idx);
  next();
});

// ---------- error handler (with email alert to ERROR_ALERT_EMAIL) ----------
app.use(async (err, req, res, next) => {
  console.error('[error]', err.message);
  // queue an alert email (best-effort)
  try {
    const alertEmail = process.env.ERROR_ALERT_EMAIL;
    if (alertEmail) {
      const { pool } = require('./db');
      await pool.query(
        `INSERT INTO notifications (channel, recipient, subject, body, template_code, status)
         VALUES ('email', ?, ?, ?, 'error_alert','queued')`,
        [alertEmail, `[Etisalcom Accounts] 500 error ${req.method} ${req.originalUrl}`,
         `${err.message}\n\nStack:\n${err.stack || ''}\n\nPath: ${req.method} ${req.originalUrl}\nIP: ${req.ip}`]
      );
    }
  } catch (_) { /* ignore */ }
  res.status(err.statusCode || 500).json({ error: err.message || 'Internal server error' });
});

// ---------- background: flush notifications every 60s ----------
setInterval(() => { notify.send().catch(e => console.error('notify flush:', e.message)); }, 60 * 1000);

// ---------- background: daily billing-system auto-sync (02:30 server time) ----------
// Checks every 15 min; fires the sync once per day when auto_sync is enabled.
// Self-disables when the toggle is off, so it is safe to leave registered.
let lastSyncDay = '';
setInterval(() => {
  const now = new Date();
  if (now.getHours() === 2 && now.getMinutes() >= 30 && now.getMinutes() < 45) {
    const dayKey = now.toISOString().slice(0, 10);
    if (dayKey !== lastSyncDay) {
      lastSyncDay = dayKey;
      integrations.dailyAutoSync().then(r => {
        if (r && r.ok && r.imported != null) console.log(`[integration] daily sync: ${r.imported} imported, ${r.skipped || 0} skipped`);
        else if (r && r.skipped) console.log(`[integration] daily sync skipped: ${r.skipped}`);
        else if (r && r.error) console.error('[integration] daily sync error:', r.error);
      }).catch(e => console.error('[integration] daily sync failed:', e.message));
    }
  }
}, 15 * 60 * 1000);

// ---------- boot ----------
(async () => {
  try {
    await ping();
    console.log('[db] connected');
  } catch (e) {
    console.error('[db] connection failed:', e.message);
  }
  app.listen(PORT, '0.0.0.0', () => console.log(`[server] listening on :${PORT}`));
})();

process.on('uncaughtException', e => console.error('[uncaught]', e));
process.on('unhandledRejection', e => console.error('[unhandled]', e));
