// db.js — MySQL connection pool (mysql2/promise)
require('dotenv').config();
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host:               process.env.DB_HOST || '127.0.0.1',
  port:               parseInt(process.env.DB_PORT || '3306', 10),
  user:               process.env.DB_USER || 'etisalcom',
  password:           process.env.DB_PASSWORD || '',
  database:           process.env.DB_NAME || 'etisalcom_accounts',
  waitForConnections: true,
  connectionLimit:    parseInt(process.env.DB_CONNECTION_LIMIT || '10', 10),
  queueLimit:         0,
  charset:            'utf8mb4',
  timezone:           '+00:00',
  dateStrings:        true
});

// Quick connectivity probe used at boot.
async function ping() {
  const conn = await pool.getConnection();
  try { await conn.query('SELECT 1 AS ok'); } finally { conn.release(); }
}

module.exports = { pool, ping };
