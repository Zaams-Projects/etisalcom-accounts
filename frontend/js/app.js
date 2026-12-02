// app.js — app shell, auth state, router, global selectors
let STATE = {
  user: null,
  companies: [],
  fys: [],
  selectedCompanyId: 'all',  // 'all' = consolidated
  selectedFyId: null,
  perms: new Set()
};

const TABS = [
  { id: 'dashboard',  label: 'Dashboard',     ico: '📊', perm: 'perm.view_reports' },
  { id: 'reports',    label: 'Reports',       ico: '📑', perm: 'perm.view_reports' },
  { id: 'products',   label: 'Products',      ico: '📦', perm: 'perm.manage_products' },
  { id: 'agents',     label: 'Sales Agents',  ico: '👥', perm: 'perm.manage_agents' },
  { id: 'revenue',    label: 'Revenue',       ico: '💰', perm: 'perm.manage_revenue' },
  { id: 'expenses',   label: 'Expenses',      ico: '🧾', perm: 'perm.manage_expenses' },
  { id: 'budget',     label: 'Budget',        ico: '🎯', perm: 'perm.add_budget' },
  { id: 'config',     label: 'Configuration', ico: '⚙️', perm: 'perm.manage_settings' },
  { id: 'system',     label: 'System',        ico: '🛠️', perm: 'perm.backup_restore' }
];

function hasPerm(code) {
  if (!STATE.user) return false;
  if (STATE.user.role === 'admin') return true;
  return STATE.perms.has(code);
}
window.hasPerm = hasPerm;

async function bootApp() {
  // load me, companies, fys
  try {
    STATE.user = await api('/auth/me');
    STATE.perms = new Set(STATE.user.permissions || []);
  } catch (e) {
    return location.hash = '#/login';
  }
  STATE.companies = await api('/companies');
  STATE.fys = await api('/companies/financial-years/list');
  // default FY = the latest non-closed one
  const open = STATE.fys.find(f => !f.is_closed) || STATE.fys[0];
  STATE.selectedFyId = open ? open.id : null;
  renderShell();
  route();
}

function renderShell() {
  const app = document.getElementById('app');
  const visibleTabs = TABS.filter(t => hasPerm(t.perm) || t.id === 'dashboard');
  app.innerHTML = `
    <div class="app" id="appRoot">
      <aside class="sidebar">
        <div class="brand">
          <div class="brand-mark">E</div>
          <div>
            <div class="brand-name">Etisalcom</div>
            <div class="brand-sub">Accounts</div>
          </div>
        </div>
        <nav>
          ${visibleTabs.map(t => `<div class="nav-item" data-tab="${t.id}"><span class="ico">${t.ico}</span> ${t.label}</div>`).join('')}
          <div class="nav-item" data-tab="logout"><span class="ico">🚪</span> Sign out</div>
        </nav>
        <div class="foot">© ${new Date().getFullYear()} Etisalcom<br>I C Tomorrow</div>
      </aside>
      <div class="main">
        <div class="topbar">
          <button class="menu-btn" id="menuBtn">☰</button>
          <div class="page-title" id="pageTitle">Dashboard</div>
          <div class="selectors" id="selectors"></div>
          <div class="user-chip"><div class="av">${((STATE.user && STATE.user.full_name)||'?')[0]}</div>${escapeHTML((STATE.user && STATE.user.full_name)?STATE.user.full_name.split(' ')[0]:'')}</div>
        </div>
        <div class="content" id="tabContent"><div class="empty"><div class="ico">⏳</div>Loading…</div></div>
      </div>
    </div>`;

  app.querySelectorAll('.nav-item').forEach(el => {
    el.addEventListener('click', () => {
      const tab = el.dataset.tab;
      if (tab === 'logout') { setToken(null); location.hash = '#/login'; location.reload(); return; }
      location.hash = '#/' + tab;
      document.getElementById('appRoot').classList.remove('mobile-nav');
    });
  });
  document.getElementById('menuBtn').addEventListener('click', () => {
    document.getElementById('appRoot').classList.toggle('mobile-nav');
  });
  renderSelectors();
}

function renderSelectors() {
  const sel = document.getElementById('selectors');
  if (!sel) return;
  const co = STATE.companies.flatMap(c => c.is_group ? [c, ...c.children] : [c]);
  sel.innerHTML = `
    <label style="margin:0">Company
      <select id="coSel">
        <option value="all">🌐 Consolidated</option>
        ${co.filter(c => !c.is_group).map(c => `<option value="${c.id}" ${+STATE.selectedCompanyId===c.id?'selected':''}>${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}
      </select>
    </label>
    <label style="margin:0">Financial Year
      <select id="fySel">
        ${STATE.fys.map(f => `<option value="${f.id}" ${+STATE.selectedFyId===f.id?'selected':''}>${escapeHTML(f.fy_code)}${f.is_closed?' (closed)':''}</option>`).join('')}
      </select>
    </label>`;
  document.getElementById('coSel').addEventListener('change', e => { STATE.selectedCompanyId = e.target.value; route(); });
  document.getElementById('fySel').addEventListener('change', e => { STATE.selectedFyId = +e.target.value; route(); });
}

function route() {
  const hash = location.hash.replace(/^#\//, '') || 'dashboard';
  const tab = hash.split('/')[0];
  const navEl = document.querySelector(`.nav-item[data-tab="${tab}"]`);
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  if (navEl) navEl.classList.add('active');
  const titleEl = document.getElementById('pageTitle');
  const tabDef = TABS.find(t => t.id === tab);
  if (titleEl && tabDef) titleEl.textContent = tabDef.label;
  const content = document.getElementById('tabContent');
  if (!content) return;
  content.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading…</div>';
  // dynamic load tab module
  const tabFile = tab === 'system' ? 'system' : tab;
  const loader = window[`tab_${tab}`];
  if (loader) {
    Promise.resolve(loader(content)).catch(e => {
      content.innerHTML = `<div class="empty"><div class="ico">⚠️</div>Failed to load tab: ${escapeHTML(e.message)}</div>`;
    });
  } else {
    // try to load script then call
    const s = document.createElement('script');
    s.src = `js/tabs/${tabFile}.js`;
    s.onload = () => { const fn = window[`tab_${tab}`]; if (fn) fn(content); };
    s.onerror = () => { content.innerHTML = `<div class="empty"><div class="ico">⚠️</div>Module not found: ${tab}</div>`; };
    document.head.appendChild(s);
  }
}

window.addEventListener('hashchange', route);
window.STATE = STATE;
window.bootApp = bootApp;
window.TABS = TABS;
window.renderShell = renderShell;
window.renderSelectors = renderSelectors;
window.route = route;

// ---------- entry ----------
(async function init() {
  if (location.hash === '#/login' || !getToken()) {
    if (!getToken()) { location.hash = '#/login'; }
  }
  if (getToken()) {
    bootApp();
  } else {
    location.hash = '#/login';
    renderLogin();
  }
})();
