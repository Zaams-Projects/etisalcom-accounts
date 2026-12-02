// services/notify.js — multi-channel notification dispatcher
// Reads channel toggles + credentials from the settings table.
// Channels: email (nodemailer), whatsapp (Meta Cloud API), push (web-push placeholder).
// All sends are best-effort: rows are queued in `notifications`, this service flushes them.

const nodemailer = require('nodemailer');
const { pool } = require('../db');

async function getSettings() {
  const [rows] = await pool.query('SELECT `key`, value FROM settings');
  const out = {};
  rows.forEach(r => { out[r.key] = r.value; });
  return out;
}

async function sendEmail(transporter, from, n) {
  const info = await transporter.sendMail({
    from,
    to: n.recipient,
    subject: n.subject || 'Etisalcom Accounts notification',
    text: n.body || ''
  });
  return info.messageId;
}

async function sendWhatsapp(s, n) {
  if (!s['whatsapp.phone_id'] || !s['whatsapp.token']) throw new Error('WhatsApp not configured');
  // Meta Cloud API: POST https://graph.facebook.com/v20.0/<phone_id>/messages
  const phone = n.recipient.replace(/[^0-9]/g, '');
  const res = await fetch(`https://graph.facebook.com/v20.0/${s['whatsapp.phone_id']}/messages`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${s['whatsapp.token']}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: phone,
      type: 'text',
      text: { body: `${n.subject || ''}\n\n${n.body || ''}`.slice(0, 4000) }
    })
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`WhatsApp API ${res.status}: ${t}`);
  }
}

async function sendPush(s, n) {
  // Web-push placeholder: integrate web-push + VAPID keys when a subscription store exists.
  if (!s['push.vapid_public']) throw new Error('Push not configured');
  // no-op for now — log to console
  console.log('[push] (simulated) ->', n.recipient, n.subject);
}

// Main flusher. Sends all 'queued' notifications whose channel is enabled.
// Returns the count of successfully sent messages.
async function send() {
  const s = await getSettings();
  let transporter = null;
  if (s['email.enabled'] === '1' && s['email.host']) {
    transporter = nodemailer.createTransport({
      host: s['email.host'],
      port: +s['email.port'] || 587,
      secure: (+s['email.port'] || 587) === 465,
      auth: s['email.user'] ? { user: s['email.user'], pass: s['email.password'] || '' } : undefined
    });
  }
  const [queued] = await pool.query(
    `SELECT * FROM notifications WHERE status = 'queued' ORDER BY created_at ASC LIMIT 200`
  );
  let sent = 0;
  for (const n of queued) {
    try {
      if (n.channel === 'email') {
        if (!transporter) throw new Error('Email channel disabled or not configured');
        await sendEmail(transporter, s['email.from'] || 'no-reply@etisalcom.com', n);
      } else if (n.channel === 'whatsapp') {
        if (s['whatsapp.enabled'] !== '1') throw new Error('WhatsApp channel disabled');
        await sendWhatsapp(s, n);
      } else if (n.channel === 'push') {
        if (s['push.enabled'] !== '1') throw new Error('Push channel disabled');
        await sendPush(s, n);
      } else if (n.channel === 'inapp') {
        // no external send; just mark as sent
      } else {
        throw new Error(`Unknown channel: ${n.channel}`);
      }
      await pool.query("UPDATE notifications SET status='sent', sent_at=NOW() WHERE id=?", [n.id]);
      sent++;
    } catch (e) {
      await pool.query(
        "UPDATE notifications SET status='failed', error_message=? WHERE id=?",
        [String(e.message).slice(0, 500), n.id]
      );
    }
  }
  return sent;
}

module.exports = { send };
