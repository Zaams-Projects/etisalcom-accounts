// tabs/config.js
window.tab_config = async function (root) {
  if (!hasPerm('perm.manage_settings') && !hasPerm('perm.manage_users') && !hasPerm('perm.upload_trial_balance')) {
    root.innerHTML = '<div class="empty"><div class="ico">🔒</div>No permission.</div>'; return;
  }
  let view = 'tb';
  const views = [];
  if (hasPerm('perm.upload_trial_balance') || hasPerm('perm.manage_settings')) views.push({ id: 'tb', label: 'Trial Balance' });
  if (hasPerm('perm.manage_companies') || hasPerm('perm.manage_settings')) views.push({ id: 'companies', label: 'Companies & FYs' });
  if (hasPerm('perm.manage_users')) views.push({ id: 'users', label: 'Users & Permissions' });
  if (hasPerm('perm.manage_settings')) views.push({ id: 'integrations', label: 'Integrations' });
  if (hasPerm('perm.manage_settings')) views.push({ id: 'settings', label: 'Settings' });

  function render() {
    root.innerHTML = `
      <div class="toolbar">
        <div class="btn-group" style="display:flex;gap:0;border:1px solid var(--grey-border);border-radius:8px;overflow:hidden">
          ${views.map(v => `<button class="btn vbtn" data-v="${v.id}" style="border:none;border-radius:0;border-left:1px solid var(--grey-border);${view===v.id?'background:var(--orange);color:#fff':''}">${v.label}</button>`).join('')}
        </div>
      </div>
      <div id="cfgBody"></div>
    `;
    root.querySelectorAll('.vbtn').forEach(b => b.onclick = () => { view = b.dataset.v; render(); });
    if (view === 'tb') renderTB();
    else if (view === 'companies') renderCompanies();
    else if (view === 'users') renderUsers();
    else if (view === 'integrations') renderIntegrations();
    else if (view === 'settings') renderSettings();
  }

  async function renderTB() {
    const body = document.getElementById('cfgBody');
    body.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading…</div>';
    const [list, companies] = await Promise.all([api('/config/trial-balance/list'), api('/companies')]);
    const flatCo = companies.flatMap(c => c.is_group ? c.children : [c]).filter(c => !c.is_group);
    body.innerHTML = `
      <div class="card">
        <h3>Upload Trial Balance <span class="badge badge-primary">opening balances</span></h3>
        <div class="alert-box info">CSV format: <code>account_code,account_name,debit,credit</code>. The opening balance for each product/service/project is loaded from this file. Map each account to a product or expense category afterwards.</div>
        <form id="tbForm" enctype="multipart/form-data">
          <div class="field-row">
            <div class="field"><label>Company</label><select id="tb_co">${flatCo.map(c => `<option value="${c.id}">${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select></div>
            <div class="field"><label>Financial year</label><select id="tb_fy">${STATE.fys.map(f => `<option value="${f.id}" ${f.id===STATE.selectedFyId?'selected':''}>${escapeHTML(f.fy_code)}</option>`).join('')}</select></div>
          </div>
          <div class="field-row">
            <div class="field"><label>As-of date</label><input type="date" id="tb_date" value="${new Date().toISOString().slice(0,10)}"></div>
            <div class="field"><label>CSV file</label><input type="file" id="tb_file" accept=".csv,text/csv"></div>
          </div>
          <button type="button" class="btn btn-primary" id="tbUpload">Upload &amp; parse</button>
          <button type="button" class="btn" id="tbTemplate">📥 Download CSV template</button>
        </form>
      </div>
      <div class="card">
        <h3>Uploaded Trial Balances</h3>
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>Company</th><th>File</th><th>As-of</th><th class="num">Debit</th><th class="num">Credit</th><th>Balanced</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${list.map(t => `
                <tr>
                  <td>${escapeHTML(t.company_code)}</td>
                  <td>${escapeHTML(t.file_name)}</td>
                  <td>${fmtDate(t.as_of_date)}</td>
                  <td class="num">${fmtMoney(t.total_debit)}</td>
                  <td class="num">${fmtMoney(t.total_credit)}</td>
                  <td>${Math.abs(t.total_debit - t.total_credit) < 0.01 ? '<span class="badge badge-green">✓</span>' : '<span class="badge badge-red">✗</span>'}</td>
                  <td>${escapeHTML(t.status)}</td>
                  <td><button class="btn btn-sm" data-map="${t.id}">Map accounts</button></td>
                </tr>`).join('') || '<tr><td colspan="8" class="muted" style="text-align:center;padding:14px">None uploaded yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById('tbUpload').onclick = async () => {
      const file = document.getElementById('tb_file').files[0];
      if (!file) { toast('Choose a CSV file', 'err'); return; }
      const fd = new FormData();
      fd.append('file', file);
      fd.append('fy_id', document.getElementById('tb_fy').value);
      fd.append('company_id', document.getElementById('tb_co').value);
      fd.append('as_of_date', document.getElementById('tb_date').value);
      try {
        const r = await upload('/config/trial-balance/upload', fd);
        toast(`Uploaded ${r.lines} lines — balanced: ${r.balanced}`, 'ok'); renderTB();
      } catch (_) {}
    };
    document.getElementById('tbTemplate').onclick = () => {
      window.open('/api/config/trial-balance/template', '_blank');
    };
    body.querySelectorAll('[data-map]').forEach(b => b.onclick = () => openMap(+b.dataset.map));
  }

  async function openMap(tbId) {
    const [lines, products, cats] = await Promise.all([
      api(`/config/trial-balance/${tbId}/lines`),
      api('/products'),
      api('/expenses/categories/list')
    ]);
    openModal({
      title: 'Map trial balance accounts', size: 'lg',
      bodyHTML: `
        <div class="alert-box info">Map each account to a product (revenue) or expense category. Unmapped accounts stay as raw opening balance.</div>
        <div class="table-wrap" style="max-height:400px;overflow-y:auto">
          <table class="tbl" style="font-size:11px">
            <thead><tr><th>Code</th><th>Account</th><th class="num">Dr</th><th class="num">Cr</th><th>→ Product</th><th>→ Category</th></tr></thead>
            <tbody>
              ${lines.map(l => `
                <tr>
                  <td><strong>${escapeHTML(l.account_code)}</strong></td>
                  <td>${escapeHTML(l.account_name)}</td>
                  <td class="num">${fmtNum(l.debit, 3)}</td>
                  <td class="num">${fmtNum(l.credit, 3)}</td>
                  <td><select data-line="${l.id}" data-kind="prod"><option value="">—</option>${products.map(p => `<option value="${p.id}" ${l.product_id===p.id?'selected':''}>${escapeHTML(p.code)} ${escapeHTML(p.name)}</option>`).join('')}</select></td>
                  <td><select data-line="${l.id}" data-kind="cat"><option value="">—</option>${cats.map(c => `<option value="${c.id}" ${l.expense_category_id===c.id?'selected':''}>${escapeHTML(c.code)} ${escapeHTML(c.name)}</option>`).join('')}</select></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="mapSave">Save mappings</button>`
    });
    document.getElementById('mapSave').onclick = async () => {
      const mappings = [...document.querySelectorAll('[data-line]')].map(el => ({
        line_id: +el.dataset.line,
        product_id: el.dataset.kind === 'prod' ? (+el.value || null) : null,
        expense_category_id: el.dataset.kind === 'cat' ? (+el.value || null) : null
      }));
      // merge rows for the same line
      const merged = {};
      mappings.forEach(m => { merged[m.line_id] = { line_id: m.line_id, product_id: m.product_id, expense_category_id: m.expense_category_id }; });
      try { await api(`/config/trial-balance/${tbId}/map`, { method: 'POST', body: JSON.stringify({ mappings: Object.values(merged) }) }); toast('Mappings saved', 'ok'); closeModal(); renderTB(); } catch (_) {}
    };
  }

  async function renderCompanies() {
    const body = document.getElementById('cfgBody');
    body.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading…</div>';
    const [companies, fys] = await Promise.all([api('/companies'), api('/companies/financial-years/list')]);
    // flatten tree for display but keep parent indicator
    const flat = [];
    (function walk(nodes, depth) {
      nodes.forEach(n => { flat.push({ ...n, _depth: depth }); if (n.children && n.children.length) walk(n.children, depth + 1); });
    })(companies, 0);
    body.innerHTML = `
      <div class="toolbar">
        <div class="alert-box info" style="margin:0;flex:1">Companies are organised as a group with subsidiaries. Deactivating a company is a soft-delete — historical data is preserved. New financial years are created here.</div>
        <div class="spacer"></div>
        ${hasPerm('perm.manage_companies') ? '<button class="btn btn-primary" id="addCo">+ Add company</button>' : ''}
      </div>
      <div class="card">
        <h3>Companies <span class="badge badge-primary">${flat.length}</span></h3>
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>Code</th><th>Name / Legal name</th><th>VAT / CR</th><th>Currency</th><th>Contact</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${flat.map(c => `
                <tr style="${c._depth? 'padding-left:'+(c._depth*16)+'px':''}">
                  <td><strong>${escapeHTML(c.code)}</strong>${c.is_group ? ' <span class="badge badge-blue">group</span>' : ''}</td>
                  <td>${'&nbsp;'.repeat(c._depth * 3)}${escapeHTML(c.name)}<br><span class="muted">${escapeHTML(c.legal_name || '—')}</span></td>
                  <td class="muted">${escapeHTML(c.vat_no || '—')}<br>${escapeHTML(c.cr_no || '—')}</td>
                  <td>${escapeHTML(c.currency || 'BHD')}</td>
                  <td class="muted">${escapeHTML(c.email || '—')}<br>${escapeHTML(c.phone || '—')}</td>
                  <td>${c.is_active ? '<span class="badge badge-green">active</span>' : '<span class="badge badge-grey">inactive</span>'}</td>
                  <td>
                    ${hasPerm('perm.manage_companies') ? `<button class="btn btn-sm" data-edit-co="${c.id}">✏️</button>` : ''}
                    ${hasPerm('perm.manage_companies') && !c.is_group ? `<button class="btn btn-sm ${c.is_active?'btn-danger':''}" data-toggle-co="${c.id}" data-active="${c.is_active?1:0}">${c.is_active ? 'Deactivate' : 'Activate'}</button>` : ''}
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
      <div class="card">
        <h3>Financial Years <span class="badge badge-primary">${fys.length}</span></h3>
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>FY Code</th><th>Start</th><th>End</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${fys.map(f => `
                <tr>
                  <td><strong>${escapeHTML(f.fy_code)}</strong></td>
                  <td>${fmtDate(f.start_date)}</td>
                  <td>${fmtDate(f.end_date)}</td>
                  <td>${f.is_closed ? '<span class="badge badge-grey">closed</span>' : '<span class="badge badge-green">open</span>'}</td>
                  <td>${hasPerm('perm.manage_settings') && !f.is_closed ? `<button class="btn btn-sm btn-danger" data-close-fy="${f.id}">Close FY</button>` : ''}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${hasPerm('perm.manage_settings') ? '<button class="btn btn-primary" id="addFy" style="margin-top:10px">+ Add financial year</button>' : ''}
      </div>
    `;
    const addCo = document.getElementById('addCo'); if (addCo) addCo.onclick = () => openCompanyForm(null, flat);
    body.querySelectorAll('[data-edit-co]').forEach(b => b.onclick = () => {
      const c = flat.find(x => x.id === +b.dataset.editCo);
      openCompanyForm(c, flat);
    });
    body.querySelectorAll('[data-toggle-co]').forEach(b => b.onclick = async () => {
      const id = +b.dataset.toggleCo;
      const makeActive = b.dataset.active !== '1';
      if (makeActive) {
        try { await api(`/companies/${id}/active`, { method: 'PATCH', body: JSON.stringify({ is_active: true }) }); toast('Company activated', 'ok'); renderCompanies(); } catch (_) {}
      } else if (await confirmBox('Deactivate this company? It is a soft-delete — historical data is preserved but the company will be hidden from active lists.', { okText: 'Deactivate', danger: true })) {
        try { await api(`/companies/${id}/active`, { method: 'PATCH', body: JSON.stringify({ is_active: false }) }); toast('Company deactivated', 'ok'); renderCompanies(); } catch (_) {}
      }
    });
    const addFy = document.getElementById('addFy'); if (addFy) addFy.onclick = () => openFyForm();
    body.querySelectorAll('[data-close-fy]').forEach(b => b.onclick = async () => {
      if (!await confirmBox('Close this financial year? Once closed it cannot be edited.', { okText: 'Close FY', danger: true })) return;
      try { await api(`/companies/financial-years/${b.dataset.closeFy}/close`, { method: 'POST', body: '{}' }); toast('FY closed', 'ok'); renderCompanies(); } catch (_) {}
    });
  }

  function openCompanyForm(existing, flat) {
    const parents = flat.filter(c => c.is_group);
    openModal({
      title: existing ? 'Edit company' : 'Add company', size: 'lg',
      bodyHTML: `
        <div class="field-row">
          <div class="field"><label>Code *</label><input id="co_code" value="${existing?.code || ''}" placeholder="e.g. ETEL"></div>
          <div class="field"><label>Name *</label><input id="co_name" value="${existing?.name || ''}"></div>
        </div>
        <div class="field"><label>Legal name</label><input id="co_legal" value="${existing?.legal_name || ''}"></div>
        <div class="field-row">
          <div class="field"><label>Parent (group)</label><select id="co_parent"><option value="">— none (top-level) —</option>${parents.map(p => `<option value="${p.id}" ${existing?.group_parent_id===p.id?'selected':''}>${escapeHTML(p.code)} — ${escapeHTML(p.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Type</label><select id="co_group"><option value="0" ${!existing?.is_group?'selected':''}>Subsidiary</option><option value="1" ${existing?.is_group?'selected':''}>Group / holding</option></select></div>
        </div>
        <div class="field-row">
          <div class="field"><label>VAT no.</label><input id="co_vat" value="${existing?.vat_no || ''}"></div>
          <div class="field"><label>CR no.</label><input id="co_cr" value="${existing?.cr_no || ''}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Currency</label><input id="co_cur" value="${existing?.currency || 'BHD'}"></div>
          <div class="field"><label>Fiscal year start month</label><input type="number" min="1" max="12" id="co_fm" value="${existing?.fiscal_month_start || 1}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Email</label><input type="email" id="co_email" value="${existing?.email || ''}"></div>
          <div class="field"><label>Phone</label><input id="co_phone" value="${existing?.phone || ''}"></div>
        </div>
        <div class="field"><label>Address</label><input id="co_addr" value="${existing?.address || ''}"></div>
        ${existing ? `<div class="checkbox-row"><input type="checkbox" id="co_active" ${existing.is_active?'checked':''}><label for="co_active" style="margin:0">Active</label></div>` : ''}
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="coSave">Save</button>`
    });
    document.getElementById('coSave').onclick = async () => {
      const payload = {
        code: document.getElementById('co_code').value.trim(),
        name: document.getElementById('co_name').value.trim(),
        legal_name: document.getElementById('co_legal').value.trim() || null,
        group_parent_id: +document.getElementById('co_parent').value || null,
        is_group: +document.getElementById('co_group').value === 1,
        vat_no: document.getElementById('co_vat').value.trim() || null,
        cr_no: document.getElementById('co_cr').value.trim() || null,
        currency: document.getElementById('co_cur').value.trim() || 'BHD',
        fiscal_month_start: +document.getElementById('co_fm').value || 1,
        email: document.getElementById('co_email').value.trim() || null,
        phone: document.getElementById('co_phone').value.trim() || null,
        address: document.getElementById('co_addr').value.trim() || null
      };
      if (existing) payload.is_active = document.getElementById('co_active').checked;
      if (!payload.code || !payload.name) { toast('Code and name required', 'err'); return; }
      try {
        if (existing) await api('/companies/' + existing.id, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/companies', { method: 'POST', body: JSON.stringify(payload) });
        toast('Company saved', 'ok'); closeModal(); renderCompanies();
        STATE.companies = await api('/companies'); // refresh global
      } catch (_) {}
    };
  }

  function openFyForm() {
    const yr = new Date().getFullYear();
    openModal({
      title: 'Add financial year',
      bodyHTML: `
        <div class="alert-box info">A financial year spans a full calendar (Jan–Dec by default). Once closed it is read-only.</div>
        <div class="field-row">
          <div class="field"><label>FY code *</label><input id="fy_code" value="FY${yr+1}"></div>
          <div class="field"><label>Start date *</label><input type="date" id="fy_start" value="${yr+1}-01-01"></div>
        </div>
        <div class="field"><label>End date *</label><input type="date" id="fy_end" value="${yr+1}-12-31"></div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="fySave">Save</button>`
    });
    document.getElementById('fySave').onclick = async () => {
      const payload = {
        fy_code: document.getElementById('fy_code').value.trim(),
        start_date: document.getElementById('fy_start').value,
        end_date: document.getElementById('fy_end').value
      };
      if (!payload.fy_code || !payload.start_date || !payload.end_date) { toast('All fields required', 'err'); return; }
      try { await api('/companies/financial-years', { method: 'POST', body: JSON.stringify(payload) }); toast('Financial year added', 'ok'); closeModal(); renderCompanies(); } catch (_) {}
    };
  }

  async function renderUsers() {
    const body = document.getElementById('cfgBody');
    body.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading…</div>';
    const { users, catalogue } = await api('/config/users');
    const companies = await api('/companies');
    const flatCo = companies.flatMap(c => c.is_group ? c.children : [c]).filter(c => !c.is_group);
    body.innerHTML = `
      <div class="toolbar"><div class="spacer"></div><button class="btn btn-primary" id="addUser">+ Add user</button></div>
      <div class="table-wrap">
        <table class="tbl">
          <thead><tr><th>Email</th><th>Name</th><th>Role</th><th>Company</th><th>Permissions</th><th>Status</th><th>Last login</th><th></th></tr></thead>
          <tbody>
            ${users.map(u => `
              <tr>
                <td><strong>${escapeHTML(u.email)}</strong></td>
                <td>${escapeHTML(u.full_name)}</td>
                <td><span class="badge badge-${u.role==='admin'?'red':u.role==='manager'?'primary':'grey'}">${escapeHTML(u.role)}</span></td>
                <td>${escapeHTML(u.company_code || '🌐 all')}</td>
                <td><span class="muted">${u.permissions.length} perms</span></td>
                <td>${u.is_active ? '<span class="badge badge-green">active</span>' : '<span class="badge badge-grey">inactive</span>'}</td>
                <td class="muted">${u.last_login_at ? fmtDate(u.last_login_at) : '—'}</td>
                <td><button class="btn btn-sm" data-edit="${u.id}">✏️</button></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
    document.getElementById('addUser').onclick = () => openUserForm(null, flatCo, catalogue);
    body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openUserForm(users.find(u => u.id === +b.dataset.edit), flatCo, catalogue));
  }

  function openUserForm(existing, flatCo, catalogue) {
    const friendly = {
      'perm.manage_companies':'Manage companies','perm.manage_products':'Manage products','perm.manage_agents':'Manage agents',
      'perm.set_targets':'Set targets','perm.approve_targets':'Approve & lock targets','perm.manage_revenue':'Manage revenue',
      'perm.manage_expenses':'Manage expenses','perm.manage_expense_categories':'Manage expense categories','perm.add_budget':'Add budget',
      'perm.approve_budget':'Approve & lock budget','perm.generate_budget':'Generate budget (historical)','perm.upload_trial_balance':'Upload trial balance',
      'perm.manage_users':'Manage users','perm.view_reports':'View reports','perm.export_data':'Export data','perm.manage_settings':'Manage settings','perm.backup_restore':'Backup & restore'
    };
    openModal({
      title: existing ? 'Edit user' : 'Add user', size: 'lg',
      bodyHTML: `
        <div class="field-row">
          <div class="field"><label>Email</label><input type="email" id="u_email" value="${existing?.email || ''}"></div>
          <div class="field"><label>Full name</label><input id="u_name" value="${existing?.full_name || ''}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Role</label><select id="u_role"><option value="admin" ${existing?.role==='admin'?'selected':''}>admin</option><option value="manager" ${existing?.role==='manager'?'selected':''}>manager</option><option value="accountant" ${existing?.role==='accountant'?'selected':''}>accountant</option><option value="viewer" ${existing?.role==='viewer'?'selected':''}>viewer</option></select></div>
          <div class="field"><label>Company (blank = group-wide)</label><select id="u_co"><option value="">🌐 all companies</option>${flatCo.map(c => `<option value="${c.id}" ${existing?.company_id===c.id?'selected':''}>${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Phone</label><input id="u_phone" value="${existing?.phone || ''}"></div>
          <div class="field"><label>WhatsApp</label><input id="u_wa" value="${existing?.whatsapp || ''}"></div>
        </div>
        <div class="field"><label>${existing ? 'New password (blank = keep)' : 'Password'}</label><input type="password" id="u_pass" placeholder="min 8 chars"></div>
        <label>Permissions</label>
        <div class="perm-grid">
          ${catalogue.map(p => `<div class="checkbox-row"><input type="checkbox" id="p_${p}" ${existing?.permissions.includes(p)?'checked':''}><label for="p_${p}" style="margin:0">${escapeHTML(friendly[p]||p)}</label></div>`).join('')}
        </div>
        <div class="checkbox-row" style="margin-top:10px"><input type="checkbox" id="u_active" ${existing?existing.is_active?'checked':'':true}><label for="u_active" style="margin:0">Active</label></div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="uSave">Save</button>`
    });
    document.getElementById('uSave').onclick = async () => {
      const perms = catalogue.filter(p => document.getElementById('p_' + p).checked);
      const payload = {
        email: document.getElementById('u_email').value.trim(),
        full_name: document.getElementById('u_name').value.trim(),
        role: document.getElementById('u_role').value,
        company_id: +document.getElementById('u_co').value || null,
        phone: document.getElementById('u_phone').value,
        whatsapp: document.getElementById('u_wa').value,
        is_active: document.getElementById('u_active').checked,
        permissions: perms
      };
      const pw = document.getElementById('u_pass').value;
      if (pw) payload.password = pw;
      try {
        if (existing) await api('/config/users/' + existing.id, { method: 'PUT', body: JSON.stringify(payload) });
        else { if (!pw) { toast('Password required', 'err'); return; } await api('/config/users', { method: 'POST', body: JSON.stringify(payload) }); }
        toast('User saved', 'ok'); closeModal(); renderUsers();
      } catch (_) {}
    };
  }

  async function renderIntegrations() {
    const body = document.getElementById('cfgBody');
    body.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading…</div>';
    let st;
    try { st = await api('/integrations/status'); }
    catch (e) { body.innerHTML = `<div class="empty"><div class="ico">⚠️</div>${escapeHTML(e.message)}</div>`; return; }
    body.innerHTML = `
      <div class="alert-box info">Once the connector between <strong>Microsoft GP (MSGP)</strong> and the in-house billing system is configured here, the application fetches new revenue transactions <strong>automatically every day at 02:30</strong>. The sync is idempotent — re-running it never duplicates rows.</div>
      <div class="card">
        <h3>In-house Billing System <span class="badge ${st.billing.enabled?'badge-green':'badge-grey'}">${st.billing.enabled?'enabled':'disabled'}</span></h3>
        <div class="table-wrap"><table class="tbl">
          <tr><th style="width:240px">Integration enabled</th><td>${st.billing.enabled?'✅ yes':'❌ no — set <code>integration.billing.enabled=1</code> in Settings'}</td></tr>
          <tr><th>API base URL</th><td>${escapeHTML(st.billing.url || '—')}</td></tr>
          <tr><th>Request timeout</th><td>${escapeHTML(String(st.billing.timeout))} s</td></tr>
          <tr><th>Daily auto-sync</th><td>${st.billing.auto_sync?'✅ on — runs 02:30 daily':'❌ off'}</td></tr>
          <tr><th>Last successful sync</th><td>${st.billing.last_sync?fmtDate(st.billing.last_sync)+' '+escapeHTML(String(st.billing.last_sync).slice(11,19)):'— never —'}</td></tr>
        </table></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <button class="btn btn-primary" id="intSync">🔄 Sync now</button>
          <button class="btn" id="intToggleAuto">${st.billing.auto_sync?'Disable':'Enable'} daily auto-sync</button>
          <button class="btn" id="intGoSettings">Configure connection</button>
        </div>
        <div id="intResult" style="margin-top:10px"></div>
      </div>
      <div class="card">
        <h3>Microsoft GP (MSGP) <span class="badge ${st.msgp.enabled?'badge-green':'badge-grey'}">${st.msgp.enabled?'enabled':'disabled'}</span></h3>
        <div class="table-wrap"><table class="tbl">
          <tr><th style="width:240px">Connector enabled</th><td>${st.msgp.enabled?'✅ yes':'❌ no'}</td></tr>
          <tr><th>SOAP endpoint</th><td>${escapeHTML(st.msgp.url || '—')}</td></tr>
        </table></div>
        <div class="help" style="margin-top:8px">MSGP integration exposes the same revenue-fetch contract as the billing connector. Enable it in Settings and point <code>integration.msgp.url</code> at the MSGP export endpoint.</div>
      </div>
      <div class="card">
        <h3>How the daily auto-fetch works</h3>
        <ol style="margin:0 0 0 18px;line-height:1.8">
          <li>At <strong>02:30 server time</strong> the backend calls the billing API: <code>GET &lt;billing.url&gt;?since=YYYY-MM-DD</code></li>
          <li>The endpoint must return a JSON array of transactions (company_code, product_code, agent_code, txn_date, amount, reference_no, description)</li>
          <li>Each transaction is matched to a company, product and financial year; duplicates (same reference_no + amount + product) are skipped</li>
          <li>On success <code>integration.billing.last_sync</code> is updated and the new revenue appears on the dashboard and in reports</li>
        </ol>
        <div class="help" style="margin-top:8px">Authentication uses a bearer API key from <code>integration.billing.api_key</code> (Settings). If your MSGP export has a different shape, map it at the endpoint.</div>
      </div>
    `;
    document.getElementById('intSync').onclick = async () => {
      const res = document.getElementById('intResult');
      res.innerHTML = '<div class="alert-box info">Syncing…</div>';
      try {
        const r = await api('/integrations/sync', { method: 'POST', body: JSON.stringify({}) });
        if (r.ok) {
          res.innerHTML = `<div class="alert-box">✅ Sync complete: ${r.imported} imported, ${r.skipped||0} skipped${r.fetched!=null?`, ${r.fetched} fetched`:''}.${r.errors&&r.errors.length?` ${r.errors.length} errors.`:''}</div>`;
          toast(`${r.imported} revenue rows synced`, 'ok');
          renderIntegrations();
        } else {
          res.innerHTML = `<div class="alert-box danger">⚠️ Sync failed: ${escapeHTML(r.error||'unknown error')}</div>`;
        }
      } catch (e) { res.innerHTML = `<div class="alert-box danger">⚠️ ${escapeHTML(e.message)}</div>`; }
    };
    document.getElementById('intToggleAuto').onclick = async () => {
      try {
        await api('/config/settings', { method: 'PUT', body: JSON.stringify({ 'integration.billing.auto_sync': st.billing.auto_sync ? '0' : '1' }) });
        toast(`Daily auto-sync ${st.billing.auto_sync ? 'disabled' : 'enabled'}`, 'ok');
        renderIntegrations();
      } catch (_) {}
    };
    document.getElementById('intGoSettings').onclick = () => { view = 'settings'; render(); };
  }

  async function renderSettings() {
    const body = document.getElementById('cfgBody');
    body.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading…</div>';
    const s = await api('/config/settings');
    const cats = {};
    Object.entries(s).forEach(([k, v]) => { (cats[v.category || 'other'] ||= []).push({ key: k, ...v }); });
    const labels = {
      'brand.name':'Brand name','brand.tagline':'Tagline','brand.color.primary':'Primary color','brand.color.dark':'Dark color','brand.color.grey':'Grey color','brand.logo_url':'Logo URL',
      'email.enabled':'Email enabled','email.host':'SMTP host','email.port':'SMTP port','email.user':'SMTP user','email.from':'From address','email.password':'SMTP password',
      'push.enabled':'Push enabled','push.vapid_public':'VAPID public key',
      'whatsapp.enabled':'WhatsApp enabled','whatsapp.provider':'Provider','whatsapp.phone_id':'Sender phone id','whatsapp.token':'API token',
      'backup.schedule':'Schedule (cron)','backup.retention_days':'Retention (days)','backup.dir':'Backup directory',
      'error_alert.email':'Error alert email','integration.msgp.enabled':'MSGP enabled','integration.msgp.url':'MSGP endpoint',
      'integration.billing.enabled':'Billing system enabled','integration.billing.url':'Billing API base URL','integration.billing.api_key':'Billing API key',
      'integration.billing.timeout':'Billing API timeout (s)','integration.billing.last_sync':'Last billing sync','integration.billing.auto_sync':'Auto-sync revenue daily'
    };
    body.innerHTML = `
      <div class="alert-box info">Configure notification channels (email/push/whatsapp), backup, brand, and integrations. Disabled channels will not send even if a notification is queued.</div>
      <form id="settingsForm">
        ${Object.entries(cats).map(([cat, items]) => `
          <div class="card">
            <h3>${escapeHTML(cat.charAt(0).toUpperCase() + cat.slice(1))}</h3>
            ${items.map(it => `
              <div class="field-row">
                <div class="field"><label>${escapeHTML(labels[it.key] || it.key)}</label><input data-key="${escapeHTML(it.key)}" value="${escapeHTML(it.value || '')}" ${it.key.includes('password')||it.key.includes('token')?'type="password"':''}></div>
                <div class="field" style="display:flex;align-items:flex-end"><span class="help">${escapeHTML(it.description || '')}</span></div>
              </div>`).join('')}
          </div>`).join('')}
        <button type="button" class="btn btn-primary" id="sSave">Save settings</button>
      </form>
    `;
    document.getElementById('sSave').onclick = async () => {
      const payload = {};
      document.querySelectorAll('[data-key]').forEach(el => { payload[el.dataset.key] = el.value; });
      try { await api('/config/settings', { method: 'PUT', body: JSON.stringify(payload) }); toast('Settings saved', 'ok'); } catch (_) {}
    };
  }

  render();
};
