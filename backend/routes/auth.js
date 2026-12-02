// routes/auth.js — authentication endpoints
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { pool } = require('../db');
const { signToken, authRequired } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const router = express.Router();

// POST /api/auth/login  { email, password }
router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.password_hash, u.full_name, u.role, u.company_id, u.is_active,
            c.code AS company_code, c.name AS company_name
     FROM users u LEFT JOIN companies c ON c.id = u.company_id
     WHERE u.email = ? LIMIT 1`,
    [email.toLowerCase().trim()]
  );
  const u = rows[0];
  if (!u || !u.is_active) return res.status(401).json({ error: 'Invalid credentials' });
  if (!bcrypt.compareSync(password, u.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [u.id]);
  await audit({ id: u.id }, 'LOGIN', 'user', u.id, null, { email: u.email }, req.ip);

  const [perms] = await pool.query(
    'SELECT permission_code FROM user_permissions WHERE user_id = ?', [u.id]
  );

  const token = signToken(u);
  res.json({
    token,
    user: {
      id: u.id, email: u.email, full_name: u.full_name, role: u.role,
      company_id: u.company_id, company_code: u.company_code, company_name: u.company_name,
      permissions: perms.map(p => p.permission_code)
    }
  });
});

// GET /api/auth/me  — return current user + permissions
router.get('/me', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.full_name, u.role, u.company_id, u.is_active,
            c.code AS company_code, c.name AS company_name
     FROM users u LEFT JOIN companies c ON c.id = u.company_id
     WHERE u.id = ? LIMIT 1`, [req.user.id]
  );
  const u = rows[0];
  if (!u) return res.status(404).json({ error: 'User not found' });
  const [perms] = await pool.query(
    'SELECT permission_code FROM user_permissions WHERE user_id = ?', [u.id]
  );
  res.json({
    id: u.id, email: u.email, full_name: u.full_name, role: u.role,
    company_id: u.company_id, company_code: u.company_code, company_name: u.company_name,
    is_active: !!u.is_active,
    permissions: perms.map(p => p.permission_code)
  });
});

// POST /api/auth/change-password  { old_password, new_password }
router.post('/change-password', authRequired, async (req, res) => {
  const { old_password, new_password } = req.body || {};
  if (!old_password || !new_password || new_password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!rows[0] || !bcrypt.compareSync(old_password, rows[0].password_hash)) {
    return res.status(401).json({ error: 'Current password incorrect' });
  }
  const hash = bcrypt.hashSync(new_password, 10);
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
  await audit(req.user, 'UPDATE', 'user', req.user.id, null, { field: 'password' }, req.ip);
  res.json({ ok: true });
});

// POST /api/auth/forgot-password  { email }  — issue a one-time reset token
router.post('/forgot-password', async (req, res) => {
  const { email } = req.body || {};
  const [rows] = await pool.query('SELECT id FROM users WHERE email = ? AND is_active = 1', [String(email||'').toLowerCase()]);
  if (!rows.length) return res.json({ ok: true }); // do not leak existence
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 60 * 60 * 1000); // 1h
  await pool.query(
    'INSERT INTO password_resets (user_id, token, expires_at) VALUES (?,?,?)',
    [rows[0].id, token, expires]
  );
  // The notification service will pick queued reset emails; we store in in-app table too.
  await pool.query(
    `INSERT INTO notifications (channel, recipient, user_id, subject, body, template_code, status)
     VALUES ('email', ?, ?, ?, ?, 'password_reset','queued')`,
    [email, rows[0].id, 'Etisalcom Accounts — password reset',
     `Use this link to reset your password:\n${process.env.APP_URL || ''}/#/reset?token=${token}\nExpires in 1 hour.`]
  );
  res.json({ ok: true });
});

module.exports = router;
