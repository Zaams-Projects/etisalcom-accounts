// middleware/auth.js — JWT verification + permission gate
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const JWT_EXPIRES = process.env.JWT_EXPIRES_IN || '12h';

function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, company_id: user.company_id },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES }
  );
}

// Express middleware: require a valid Bearer token; attach req.user
function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const m = header.match(/^Bearer\s+(.+)$/);
  if (!m) return res.status(401).json({ error: 'Authentication required' });
  try {
    const payload = jwt.verify(m[1], JWT_SECRET);
    req.user = { id: payload.sub, email: payload.email, role: payload.role, company_id: payload.company_id };
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// Optional auth: attach req.user if a token is present, but never 401
function authOptional(req, res, next) {
  const header = req.headers.authorization || '';
  const m = header.match(/^Bearer\s+(.+)$/);
  if (m) {
    try {
      const payload = jwt.verify(m[1], JWT_SECRET);
      req.user = { id: payload.sub, email: payload.email, role: payload.role, company_id: payload.company_id };
    } catch (_) { /* ignore */ }
  }
  next();
}

// Permission gate. Usage: router.post('/', requirePerm('perm.add_budget'), ...)
function requirePerm(code) {
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    // admin bypasses the granular check
    if (req.user.role === 'admin') return next();
    const { pool } = require('../db');
    const [rows] = await pool.query(
      'SELECT 1 FROM user_permissions WHERE user_id=? AND permission_code=? LIMIT 1',
      [req.user.id, code]
    );
    if (!rows.length) return res.status(403).json({ error: `Missing permission: ${code}` });
    next();
  };
}

// Restrict to a role list
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Insufficient role' });
    next();
  };
}

module.exports = { signToken, authRequired, authOptional, requirePerm, requireRole, JWT_SECRET };
