// ui.js — shared UI helpers: toast, modal, format, simple bar chart
function toast(msg, kind = 'ok') {
  let wrap = document.querySelector('.toast-wrap');
  if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toast-wrap'; document.body.appendChild(wrap); }
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.textContent = msg;
  wrap.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 300); }, 3500);
}
window.toast = toast;

function fmtMoney(n, cur = 'BHD') {
  const v = Number(n || 0);
  return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' ' + cur;
}
window.fmtMoney = fmtMoney;

function fmtNum(n, dp = 0) {
  return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
window.fmtNum = fmtNum;

function fmtPct(n, dp = 1) {
  return (Number(n || 0)).toFixed(dp) + '%';
}
window.fmtPct = fmtPct;

function fmtDate(d) {
  if (!d) return '';
  const dt = new Date(d);
  return dt.toISOString().slice(0, 10);
}
window.fmtDate = fmtDate;

// generic modal builder. opts: { title, bodyHTML, footerHTML, size }
function openModal(opts) {
  closeModal();
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `
    <div class="modal ${opts.size || ''}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <h3>${opts.title || ''}</h3>
        <button class="modal-close" aria-label="Close">&times;</button>
      </div>
      <div class="modal-body">${opts.bodyHTML || ''}</div>
      ${opts.footerHTML ? `<div class="modal-foot">${opts.footerHTML}</div>` : ''}
    </div>`;
  ov.addEventListener('click', e => { if (e.target === ov || e.target.classList.contains('modal-close')) closeModal(); });
  document.body.appendChild(ov);
  return ov;
}
window.openModal = openModal;
function closeModal() {
  document.querySelectorAll('.modal-overlay').forEach(m => m.remove());
}
window.closeModal = closeModal;

// confirm dialog -> Promise<bool>
function confirmBox(msg, opts = {}) {
  return new Promise(resolve => {
    openModal({
      title: opts.title || 'Please confirm',
      bodyHTML: `<p>${msg}</p>`,
      footerHTML: `<button class="btn" data-act="no">Cancel</button>
                   <button class="btn ${opts.danger ? 'btn-danger' : 'btn-primary'}" data-act="yes">${opts.okText || 'Confirm'}</button>`
    });
    document.querySelector('.modal-foot').addEventListener('click', e => {
      const a = e.target.dataset.act;
      if (!a) return;
      closeModal();
      resolve(a === 'yes');
    });
  });
}
window.confirmBox = confirmBox;

// simple SVG bar chart: data = [{label, value, color?}], opts: {height, money, max}
function barChart(data, opts = {}) {
  const h = opts.height || 220;
  const pad = { l: 50, r: 12, t: 16, b: 28 };
  const w = 100; // viewBox width in arbitrary units; scales via CSS
  const max = opts.max || Math.max(1, ...data.map(d => Math.abs(d.value)));
  const barW = (100 - pad.l - pad.r) / Math.max(1, data.length) * 0.6;
  const gap  = (100 - pad.l - pad.r) / Math.max(1, data.length);
  let bars = '', labels = '', grid = '';
  // gridlines (4)
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (h - pad.t - pad.b) * (i / 4);
    const val = max * (1 - i / 4);
    grid += `<line x1="${pad.l}" y1="${y}" x2="${100 - pad.r}" y2="${y}" stroke="#eee" stroke-width=".3"/>`;
    grid += `<text x="${pad.l - 4}" y="${y + 1.5}" font-size="3.4" fill="#555" text-anchor="end">${opts.money ? fmtMoney(val).replace(' BHD','') : Math.round(val)}</text>`;
  }
  data.forEach((d, i) => {
    const x = pad.l + gap * i + (gap - barW) / 2;
    const bh = (h - pad.t - pad.b) * (Math.abs(d.value) / max);
    const y = h - pad.b - bh;
    const color = d.color || (d.value < 0 ? '#c0392b' : '#ff6900');
    bars += `<rect x="${x}" y="${y}" width="${barW}" height="${bh}" fill="${color}" rx="1.2">
               <title>${d.label}: ${opts.money ? fmtMoney(d.value) : fmtNum(d.value)}</title></rect>`;
    labels += `<text x="${x + barW/2}" y="${h - pad.b + 6}" font-size="3.2" fill="#555" text-anchor="middle">${d.label}</text>`;
  });
  return `<svg viewBox="0 0 ${100} ${h}" preserveAspectRatio="none" class="chart-box" style="height:${Math.round(h*1.45)}px">
    ${grid}${bars}${labels}</svg>`;
}
window.barChart = barChart;

// grouped bar chart for 3-year comparison: series = [{label, values:[y1,y2,y3]}], years=[c1,c2,c3]
function groupedBar(series, years, opts = {}) {
  const h = opts.height || 240;
  const pad = { l: 50, r: 12, t: 16, b: 36 };
  const w = 100;
  const n = years.length;
  const groupW = (100 - pad.l - pad.r) / series.length;
  const barW = groupW * 0.7 / n;
  const max = opts.max || Math.max(1, ...series.flatMap(s => s.values));
  let grid = '', bars = '', labels = '', legend = '';
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (h - pad.t - pad.b) * (i / 4);
    const val = max * (1 - i / 4);
    grid += `<line x1="${pad.l}" y1="${y}" x2="${100 - pad.r}" y2="${y}" stroke="#eee" stroke-width=".3"/>`;
    grid += `<text x="${pad.l - 4}" y="${y + 1.5}" font-size="3.4" fill="#555" text-anchor="end">${opts.money ? fmtMoney(val).replace(' BHD','') : Math.round(val)}</text>`;
  }
  const colors = ['#ff6900', '#1A1A1A', '#2563eb', '#1b873f'];
  series.forEach((s, si) => {
    const gx = pad.l + groupW * si;
    s.values.forEach((v, yi) => {
      const x = gx + (groupW - barW * n) / 2 + barW * yi;
      const bh = (h - pad.t - pad.b) * (Math.abs(v) / max);
      const y = h - pad.b - bh;
      bars += `<rect x="${x}" y="${y}" width="${barW * .9}" height="${bh}" fill="${colors[yi % colors.length]}" rx="1">
                 <title>${s.label} ${years[yi]}: ${opts.money ? fmtMoney(v) : fmtNum(v)}</title></rect>`;
    });
    labels += `<text x="${gx + groupW/2}" y="${h - pad.b + 6}" font-size="3.2" fill="#555" text-anchor="middle">${s.label.length > 12 ? s.label.slice(0,11)+'…' : s.label}</text>`;
  });
  years.forEach((yr, i) => {
    legend += `<span style="display:inline-flex;align-items:center;gap:4px;margin-right:12px;font-size:12px"><span style="width:10px;height:10px;background:${colors[i]};border-radius:2px;display:inline-block"></span>${yr}</span>`;
  });
  return `<div style="margin-bottom:8px">${legend}</div><svg viewBox="0 0 ${100} ${h}" preserveAspectRatio="none" class="chart-box" style="height:${Math.round(h*1.45)}px">${grid}${bars}${labels}</svg>`;
}
window.groupedBar = groupedBar;

// line chart for trend
function lineChart(data, opts = {}) {
  const h = opts.height || 220;
  const pad = { l: 50, r: 12, t: 16, b: 28 };
  const w = 100;
  const max = opts.max || Math.max(1, ...data.map(d => d.value));
  let grid = '', path = '', labels = '', dots = '';
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (h - pad.t - pad.b) * (i / 4);
    const val = max * (1 - i / 4);
    grid += `<line x1="${pad.l}" y1="${y}" x2="${100 - pad.r}" y2="${y}" stroke="#eee" stroke-width=".3"/>`;
    grid += `<text x="${pad.l - 4}" y="${y + 1.5}" font-size="3.4" fill="#555" text-anchor="end">${opts.money ? fmtMoney(val).replace(' BHD','') : Math.round(val)}</text>`;
  }
  const stepX = (100 - pad.l - pad.r) / Math.max(1, data.length - 1);
  data.forEach((d, i) => {
    const x = pad.l + stepX * i;
    const y = h - pad.b - (h - pad.t - pad.b) * (d.value / max);
    if (i === 0) path += `M ${x} ${y}`;
    else path += ` L ${x} ${y}`;
    dots += `<circle cx="${x}" cy="${y}" r="1.3" fill="#ff6900"><title>${d.label}: ${opts.money ? fmtMoney(d.value) : fmtNum(d.value)}</title></circle>`;
    labels += `<text x="${x}" y="${h - pad.b + 6}" font-size="3.2" fill="#555" text-anchor="middle">${d.label}</text>`;
  });
  return `<svg viewBox="0 0 ${100} ${h}" preserveAspectRatio="none" class="chart-box" style="height:${Math.round(h*1.45)}px">${grid}<path d="${path}" fill="none" stroke="#ff6900" stroke-width="1.2"/>${dots}${labels}</svg>`;
}
window.lineChart = lineChart;

// donut chart: data = [{label, value, color?}], opts: {size, inner}
function donutChart(data, opts = {}) {
  const total = data.reduce((s, d) => s + Math.max(0, +d.value || 0), 0) || 1;
  const cx = 50, cy = 50, rOut = 46, rIn = opts.inner || 28;
  const palette = ['#ff6900', '#1A1A1A', '#2563eb', '#1b873f', '#9b59b6', '#e67e22', '#16a085', '#c0392b'];
  let slices = '', legend = '';
  let angle = -Math.PI / 2;
  data.forEach((d, i) => {
    const v = Math.max(0, +d.value || 0);
    if (v <= 0) return;
    const frac = v / total;
    const a2 = angle + frac * Math.PI * 2;
    const large = frac > 0.5 ? 1 : 0;
    const x1 = cx + rOut * Math.cos(angle), y1 = cy + rOut * Math.sin(angle);
    const x2 = cx + rOut * Math.cos(a2), y2 = cy + rOut * Math.sin(a2);
    const x3 = cx + rIn * Math.cos(a2), y3 = cy + rIn * Math.sin(a2);
    const x4 = cx + rIn * Math.cos(angle), y4 = cy + rIn * Math.sin(angle);
    const color = d.color || palette[i % palette.length];
    slices += `<path d="M ${x1} ${y1} A ${rOut} ${rOut} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${rIn} ${rIn} 0 ${large} 0 ${x4} ${y4} Z" fill="${color}" stroke="#fff" stroke-width="0.6"><title>${escapeHTML(d.label)}: ${opts.money ? fmtMoney(v) : fmtNum(v)} (${(frac*100).toFixed(1)}%)</title></path>`;
    legend += `<div style="display:flex;align-items:center;gap:6px;font-size:12.5px;margin:2px 0"><span style="width:10px;height:10px;background:${color};border-radius:2px;display:inline-block;flex-shrink:0"></span><span>${escapeHTML(d.label)}</span><span class="muted" style="margin-left:auto">${opts.money ? fmtMoney(v) : fmtNum(v)}</span><span class="muted">(${(frac*100).toFixed(1)}%)</span></div>`;
    angle = a2;
  });
  const centerLabel = opts.centerLabel || '';
  return `<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
    <svg viewBox="0 0 100 100" style="width:${opts.size||140}px;height:${opts.size||140}px;flex-shrink:0">${slices}${centerLabel ? `<text x="50" y="47" text-anchor="middle" font-size="7" fill="#888" font-family="sans-serif">${escapeHTML(centerLabel.split('|')[0])}</text><text x="50" y="57" text-anchor="middle" font-size="9" font-weight="700" fill="#1A1A1A" font-family="sans-serif">${escapeHTML(centerLabel.split('|')[1]||'')}</text>` : ''}</svg>
    <div style="flex:1;min-width:120px">${legend}</div>
  </div>`;
}
window.donutChart = donutChart;

// stacked bar: series stacked within each x category. data=[{label, segments:[{label,value,color}]}]
function stackedBar(data, opts = {}) {
  const h = opts.height || 220;
  const pad = { l: 50, r: 12, t: 16, b: 28 };
  const max = opts.max || Math.max(1, ...data.map(d => d.segments.reduce((s, x) => s + Math.abs(+x.value || 0), 0)));
  let grid = '', bars = '', labels = '', legend = '';
  const palette = ['#ff6900', '#1A1A1A', '#2563eb', '#1b873f', '#9b59b6', '#e67e22'];
  const segLabels = data[0] ? data[0].segments.map((s, i) => ({ label: s.label, color: s.color || palette[i % palette.length] })) : [];
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (h - pad.t - pad.b) * (i / 4);
    const val = max * (1 - i / 4);
    grid += `<line x1="${pad.l}" y1="${y}" x2="${100 - pad.r}" y2="${y}" stroke="#eee" stroke-width=".3"/>`;
    grid += `<text x="${pad.l - 4}" y="${y + 1.5}" font-size="3.4" fill="#555" text-anchor="end">${opts.money ? fmtMoney(val).replace(' BHD','') : Math.round(val)}</text>`;
  }
  const groupW = (100 - pad.l - pad.r) / Math.max(1, data.length);
  const barW = groupW * 0.6;
  data.forEach((d, i) => {
    const gx = pad.l + groupW * i + (groupW - barW) / 2;
    let acc = 0;
    d.segments.forEach((seg, si) => {
      const v = Math.abs(+seg.value || 0);
      const bh = (h - pad.t - pad.b) * (v / max);
      const y = h - pad.b - bh - (h - pad.t - pad.b) * (acc / max);
      const color = seg.color || palette[si % palette.length];
      bars += `<rect x="${gx}" y="${y}" width="${barW}" height="${bh}" fill="${color}" rx="0.6"><title>${d.label} · ${seg.label}: ${opts.money ? fmtMoney(v) : fmtNum(v)}</title></rect>`;
      acc += v;
    });
    labels += `<text x="${gx + barW/2}" y="${h - pad.b + 6}" font-size="3.2" fill="#555" text-anchor="middle">${d.label}</text>`;
  });
  segLabels.forEach(s => { legend += `<span style="display:inline-flex;align-items:center;gap:4px;margin-right:12px;font-size:12px"><span style="width:10px;height:10px;background:${s.color};border-radius:2px;display:inline-block"></span>${escapeHTML(s.label)}</span>`; });
  return `<div style="margin-bottom:8px">${legend}</div><svg viewBox="0 0 ${100} ${h}" preserveAspectRatio="none" class="chart-box" style="height:${Math.round(h*1.45)}px">${grid}${bars}${labels}</svg>`;
}
window.stackedBar = stackedBar;

// agent performance chart: paired bars (target vs achieved) per agent, sorted.
// data = [{ name, target, achieved }]. Achievement ratio recolours the achieved
// bar (green >= 100%, red otherwise) so under/over performers read instantly.
function agentGroupedBar(data, opts = {}) {
  const h = opts.height || 130;
  const pad = { l: 48, r: 10, t: 14, b: 30 };
  const max = Math.max(1, ...data.flatMap(d => [d.target, d.achieved]));
  const groupW = (100 - pad.l - pad.r) / Math.max(1, data.length);
  const barW = groupW * 0.34;
  let grid = '', bars = '', labels = '';
  for (let i = 0; i <= 3; i++) {
    const y = pad.t + (h - pad.t - pad.b) * (i / 3);
    const val = max * (1 - i / 3);
    grid += `<line x1="${pad.l}" y1="${y}" x2="${100 - pad.r}" y2="${y}" stroke="#eee" stroke-width=".3"/>`;
    grid += `<text x="${pad.l - 3}" y="${y + 1.5}" font-size="3.2" fill="#666" text-anchor="end">${fmtMoney(val).replace(' BHD','')}</text>`;
  }
  data.forEach((d, i) => {
    const gx = pad.l + groupW * i;
    // target bar (blue)
    const th = (h - pad.t - pad.b) * (d.target / max);
    const ty = h - pad.b - th;
    bars += `<rect x="${gx + (groupW - barW * 2) / 2}" y="${ty}" width="${barW * .9}" height="${th}" fill="#2563eb" rx="1"><title>${escapeHTML(d.name)} target: ${fmtMoney(d.target)}</title></rect>`;
    // achieved bar (green if >= target, red otherwise)
    const ah = (h - pad.t - pad.b) * (d.achieved / max);
    const ay = h - pad.b - ah;
    const aColor = d.target > 0 && d.achieved >= d.target ? '#1b873f' : '#c0392b';
    bars += `<rect x="${gx + (groupW - barW * 2) / 2 + barW}" y="${ay}" width="${barW * .9}" height="${ah}" fill="${aColor}" rx="1"><title>${escapeHTML(d.name)} achieved: ${fmtMoney(d.achieved)} (${d.target ? (d.achieved/d.target*100).toFixed(0) : 0}%)</title></rect>`;
    const lbl = d.name.length > 8 ? d.name.slice(0, 7) + '…' : d.name;
    labels += `<text x="${gx + groupW/2}" y="${h - pad.b + 6}" font-size="2.8" fill="#666" text-anchor="middle">${escapeHTML(lbl)}</text>`;
  });
  return `<svg viewBox="0 0 100 ${h}" preserveAspectRatio="none" class="chart-box" style="height:${Math.round(h*1.45)}px">${grid}${bars}${labels}</svg>`;
}
window.agentGroupedBar = agentGroupedBar;

function escapeHTML(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
window.escapeHTML = escapeHTML;

// ---------- Login page ----------
function renderLogin() {
  document.getElementById('app').innerHTML = `
    <div class="login-wrap">
      <div class="login-hero">
        <div class="brand">
          <div class="brand-mark">E</div>
          <div>
            <div class="brand-name" style="font-family:var(--font-head);font-weight:700;font-size:20px">Etisalcom</div>
            <div class="tag">I C Tomorrow</div>
          </div>
        </div>
        <div>
          <div class="tag">Etisalcom Accounts</div>
          <h1>Product P&amp;L &amp; Budget Management for the whole group.</h1>
          <p style="color:rgba(255,255,255,.75);max-width:420px">Track revenue, expenses and budgets across every Etisalcom company — consolidated and side-by-side, with three-year growth comparison.</p>
          <ul>
            <li>📊 3-year group &amp; per-company comparison</li>
            <li>👥 Sales agent targets with approval &amp; lock</li>
            <li>🎯 Budget versions, historical auto-generation, FY lock</li>
            <li>⚙️ Trial balance upload, users &amp; permissions</li>
            <li>🔔 Email · Push · WhatsApp notifications</li>
          </ul>
        </div>
        <div style="color:rgba(255,255,255,.4);font-size:12px">© ${new Date().getFullYear()} Etisalcom · accounts.etisalcom.net</div>
      </div>
      <div class="login-form">
        <div class="login-card">
          <h2>Sign in</h2>
          <div class="sub">Use your Etisalcom Accounts credentials.</div>
          <div id="loginErr" class="err" style="display:none"></div>
          <form id="loginForm">
            <div class="field">
              <label>Email</label>
              <input type="email" id="loginEmail" placeholder="you@etisalcom.com" required autofocus>
            </div>
            <div class="field">
              <label>Password</label>
              <input type="password" id="loginPass" placeholder="••••••••" required>
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%;justify-content:center;padding:11px" id="loginBtn">Sign in</button>
          </form>
          <div style="margin-top:12px;text-align:center">
            <a href="#/forgot" id="forgotLink" style="color:var(--orange);font-size:13px;text-decoration:none">Forgot password?</a>
          </div>
          <div class="help" style="margin-top:12px;text-align:center">
            Default admin: <strong>admin@etisalcom.com</strong> / <strong>Admin@2025</strong>
          </div>
        </div>
      </div>
    </div>`;
  document.getElementById('forgotLink').onclick = (e) => { e.preventDefault(); openForgot(); };
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('loginBtn');
    const errBox = document.getElementById('loginErr');
    errBox.style.display = 'none';
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Signing in…';
    try {
      const r = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('loginEmail').value,
          password: document.getElementById('loginPass').value
        })
      });
      setToken(r.token);
      location.hash = '#/dashboard';
      bootApp();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
      btn.disabled = false; btn.textContent = 'Sign in';
    }
  });
}

// ---------- Forgot password ----------
function openForgot() {
  openModal({
    title: 'Reset your password',
    bodyHTML: `
      <div class="alert-box info">Enter your email and we will send a one-time reset link (valid for 1 hour).</div>
      <div class="field"><label>Email</label><input type="email" id="fgEmail" placeholder="you@etisalcom.com"></div>
      <div id="fgResult"></div>`,
    footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="fgSend">Send reset link</button>`
  });
  document.getElementById('fgSend').onclick = async () => {
    const email = document.getElementById('fgEmail').value.trim();
    if (!email) { toast('Enter your email', 'err'); return; }
    try {
      await api('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
      document.getElementById('fgResult').innerHTML = '<div class="alert-box">If that email exists, a reset link has been queued. Check your inbox.</div>';
      toast('Reset link queued', 'ok');
    } catch (_) {}
  };
}
window.openForgot = openForgot;

window.renderLogin = renderLogin;
