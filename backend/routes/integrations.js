// routes/integrations.js — MSGP + billing integration status & manual sync
const express = require('express');
const { pool } = require('../db');
const { authRequired, requirePerm } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const { getConfig, syncRevenue, isAutoSyncEnabled } = require('../services/integrations');
const router = express.Router();

// GET /api/integrations/status — current config + whether auto-sync is on
router.get('/status', authRequired, requirePerm('perm.manage_settings'), async (req, res) => {
  const cfg = await getConfig();
  const autoOn = await isAutoSyncEnabled();
  res.json({
    msgp: { enabled: cfg['integration.msgp.enabled'] === '1', url: cfg['integration.msgp.url'] || '' },
    billing: {
      enabled: cfg['integration.billing.enabled'] === '1',
      url: cfg['integration.billing.url'] || '',
      timeout: parseInt(cfg['integration.billing.timeout'], 10) || 30,
      last_sync: cfg['integration.billing.last_sync'] || '',
      auto_sync: cfg['integration.billing.auto_sync'] === '1'
    },
    auto_sync_active: autoOn,
    next_run_hint: autoOn ? '02:30 server time (daily)' : null
  });
});

// POST /api/integrations/sync  { since? }  — manually pull revenue now
router.post('/sync', authRequired, requirePerm('perm.manage_settings'), async (req, res) => {
  const since = (req.body || {}).since;
  const result = await syncRevenue(since);
  await audit(req.user, 'SYNC', 'integration', null, null, { since, ok: result.ok, imported: result.imported }, req.ip);
  res.status(result.ok ? 200 : 502).json(result);
});

module.exports = router;
