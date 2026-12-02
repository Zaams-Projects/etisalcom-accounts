// api.js — thin fetch wrapper with JWT + toast on errors
const API_BASE = '/api';

function getToken() { return localStorage.getItem('ea_token') || ''; }
function setToken(t) { t ? localStorage.setItem('ea_token', t) : localStorage.removeItem('ea_token'); }

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (getToken()) headers.Authorization = 'Bearer ' + getToken();
  let res;
  try {
    res = await fetch(API_BASE + path, { ...opts, headers });
  } catch (e) {
    toast('Network error: ' + e.message, 'err');
    throw e;
  }
  if (res.status === 401) {
    setToken(null);
    if (!location.hash.startsWith('#/login')) location.hash = '#/login';
    throw new Error('Session expired');
  }
  let body = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) body = await res.json();
  else body = { text: await res.text() };
  if (!res.ok) {
    const msg = (body && body.error) || `Request failed (${res.status})`;
    toast(msg, 'err');
    throw new Error(msg);
  }
  return body;
}

// multipart upload helper (no JSON content-type)
async function upload(path, formData) {
  const headers = {};
  if (getToken()) headers.Authorization = 'Bearer ' + getToken();
  const res = await fetch(API_BASE + path, { method: 'POST', headers, body: formData });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { toast(body.error || 'Upload failed', 'err'); throw new Error(body.error || 'Upload failed'); }
  return body;
}

window.api = api;
window.upload = upload;
window.getToken = getToken;
window.setToken = setToken;
