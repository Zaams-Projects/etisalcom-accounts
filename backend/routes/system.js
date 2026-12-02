// routes/system.js — backup, restore, notifications log, audit log
const express = require('express');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pool } = require('../db');
const { authRequired, requirePerm } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const router = express.Router();

const BACKUP_DIR = process.env.BACKUP_DIR || '/var/backups/etisalcom-accounts';
const DB_NAME = process.env.DB_NAME || 'etisalcom_accounts';
const DB_USER = process.env.DB_USER || 'etisalcom';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_HOST = process.env.DB_HOST || '127.0.0.1';

// POST /api/system/backup  — run mysqldump now
router.post('/backup', authRequired, requirePerm('perm.backup_restore'), async (req, res) => {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `${DB_NAME}-${stamp}.sql.gz`;
  const filePath = path.join(BACKUP_DIR, fileName);
  const args = [
    `--host=${DB_HOST}`, `--user=${DB_USER}`,
    `--password=${DB_PASSWORD}`, '--single-transaction', '--routines', '--triggers', DB_NAME
  ];
  // pipe mysqldump -> gzip > file
  execFile('mysqldump', args, { maxBuffer: 50 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) {
      pool.query(
        'INSERT INTO backup_history (file_name, status, error_message, created_by) VALUES (?,?,?,?)',
        [fileName, 'failed', err.message, req.user.email]
      ).catch(()=>{});
      return res.status(500).json({ error: 'mysqldump failed: ' + err.message });
    }
    try {
      const zlib = require('zlib');
      fs.writeFileSync(filePath, zlib.gzipSync(stdout));
      const stat = fs.statSync(filePath);
      const sizeMb = +(stat.size / 1024 / 1024).toFixed(2);
      pool.query(
        'INSERT INTO backup_history (file_name, file_size_mb, status, created_by) VALUES (?,?,?,?)',
        [fileName, sizeMb, 'success', req.user.email]
      ).catch(()=>{});
      audit(req.user, 'BACKUP', 'database', null, null, { file: fileName, size_mb: sizeMb }, req.ip);
      res.json({ ok: true, file: fileName, size_mb: sizeMb });
    } catch (e) {
      res.status(500).json({ error: 'gzip failed: ' + e.message });
    }
  });
});

// GET /api/system/backups  — list backup files (DB history)
router.get('/backups', authRequired, requirePerm('perm.backup_restore'), async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, file_name, file_size_mb, status, error_message, created_by, created_at FROM backup_history ORDER BY created_at DESC LIMIT 100'
  );
  res.json(rows);
});

// POST /api/system/restore  { file_name }  — restore from a backup file
router.post('/restore', authRequired, requirePerm('perm.backup_restore'), async (req, res) => {
  const { file_name } = req.body || {};
  if (!file_name) return res.status(400).json({ error: 'file_name required' });
  const filePath = path.join(BACKUP_DIR, file_name);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Backup file not found' });
  // safety: take a pre-restore snapshot first
  const preStamp = `pre-restore-${new Date().toISOString().replace(/[:.]/g,'-')}.sql.gz`;
  const prePath = path.join(BACKUP_DIR, preStamp);
  const args = [
    `--host=${DB_HOST}`, `--user=${DB_USER}`, `--password=${DB_PASSWORD}`,
    '--single-transaction', '--routines', '--triggers', DB_NAME
  ];
  execFile('mysqldump', args, { maxBuffer: 50*1024*1024 }, (e, stdout) => {
    if (e) return res.status(500).json({ error: 'pre-restore snapshot failed: ' + e.message });
    const zlib = require('zlib');
    fs.writeFileSync(prePath, zlib.gzipSync(stdout));
    // now restore: gunzip < file | mysql
    const restore = require('child_process').spawnSync('sh', ['-c',
      `gunzip -c "${filePath}" | mysql --host=${DB_HOST} --user=${DB_USER} --password=${DB_PASSWORD} ${DB_NAME}`], { encoding: 'utf8' });
    if (restore.status !== 0) {
      return res.status(500).json({ error: 'restore failed: ' + restore.stderr });
    }
    audit(req.user, 'RESTORE', 'database', null, null, { file: file_name, snapshot: preStamp }, req.ip);
    res.json({ ok: true, restored: file_name, pre_restore_snapshot: preStamp });
  });
});

// GET /api/system/notifications?status=
router.get('/notifications', authRequired, requirePerm('perm.manage_settings'), async (req, res) => {
  const p = []; let where = '1=1';
  if (req.query.status) { where += ' AND status = ?'; p.push(req.query.status); }
  const [rows] = await pool.query(
    `SELECT id, channel, recipient, subject, template_code, status, error_message, sent_at, created_at
     FROM notifications WHERE ${where} ORDER BY created_at DESC LIMIT 200`, p
  );
  res.json(rows);
});

// POST /api/system/notifications/send  — manually flush queued notifications
router.post('/notifications/send', authRequired, requirePerm('perm.manage_settings'), async (req, res) => {
  const notify = require('../services/notify');
  const n = await notify.send();
  res.json({ ok: true, sent: n });
});

// GET /api/system/audit?entity=&limit=
router.get('/audit', authRequired, requirePerm('perm.manage_settings'), async (req, res) => {
  const p = []; let where = '1=1';
  if (req.query.entity) { where += ' AND entity = ?'; p.push(req.query.entity); }
  const limit = Math.min(+req.query.limit || 200, 1000);
  const [rows] = await pool.query(
    `SELECT a.id, a.user_id, u.email AS user_email, a.action, a.entity, a.entity_id,
            a.company_id, a.changes, a.ip_address, a.created_at
     FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE ${where} ORDER BY a.created_at DESC LIMIT ?`, [...p, limit]
  );
  res.json(rows);
});

module.exports = router;
