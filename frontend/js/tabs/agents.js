// tabs/agents.js
window.tab_agents = async function (root) {
  if (!hasPerm('perm.manage_agents') && !hasPerm('perm.set_targets') && !hasPerm('perm.view_reports')) {
    root.innerHTML = '<div class="empty"><div class="ico">🔒</div>No permission.</div>'; return;
  }
  root.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading agents…</div>';
  const fy = STATE.selectedFyId;
  const [agents, consolidated] = await Promise.all([
    api('/agents' + (STATE.selectedCompanyId !== 'all' ? `?company_id=${STATE.selectedCompanyId}` : '')),
    api(`/agents/consolidated/all?fy_id=${fy}`)
  ]);

  function render() {
    root.innerHTML = `
      <div class="toolbar">
        <div class="alert-box info" style="margin:0;flex:1">Click an agent to expand all assigned products &amp; targets. Once a target is <strong>approved</strong> it is <strong>locked for the financial year</strong> and an email is sent to the agent.</div>
        <div class="spacer"></div>
        ${hasPerm('perm.set_targets') ? '<button class="btn" id="impTargets">📥 Import targets (3 yrs)</button>' : ''}
        ${hasPerm('perm.manage_agents') ? '<button class="btn btn-primary" id="addAgent">+ Add agent</button>' : ''}
      </div>
      <div class="card">
        <h3>Consolidated Targets — ${escapeHTML(STATE.fys.find(f=>f.id===fy)?.fy_code || '')} <span class="badge badge-primary">live</span></h3>
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>Company</th><th>Agent</th><th class="num">Consolidated Target</th><th class="num">Achieved</th><th class="num">Variance</th><th class="num">Achievement %</th><th>Status</th><th></th><th></th></tr></thead>
            <tbody>
              ${consolidated.map(a => {
                const ag = agents.find(x => x.id === a.agent_id) || {};
                const active = ag.is_active !== 0;
                return `
                <tr>
                  <td>${escapeHTML(a.company_code)}</td>
                  <td><strong>${escapeHTML(a.agent_name)}</strong><br><span class="muted">${escapeHTML(a.agent_code)}</span>${!active ? ' <span class="badge badge-grey">inactive</span>' : ''}</td>
                  <td class="num">${fmtMoney(a.consolidated_target)}</td>
                  <td class="num">${fmtMoney(a.achieved_to_date)}</td>
                  <td class="num" style="${a.variance<0?'color:var(--red)':''}">${fmtMoney(a.variance)}</td>
                  <td class="num">${a.achievement_pct == null ? '—' : `<span class="badge ${a.achievement_pct>=100?'badge-green':'badge-red'}">${fmtPct(a.achievement_pct)}</span>`}</td>
                  <td>${a.status === 'profit' ? '<span class="badge badge-green">profit</span>' : '<span class="badge badge-red">shortfall</span>'}</td>
                  <td><button class="btn btn-sm" data-expand="${a.agent_id}">Expand ▾</button></td>
                  <td>
                    ${hasPerm('perm.manage_agents') ? `<button class="btn btn-sm" data-edit-agent="${a.agent_id}">✏️</button>` : ''}
                    ${hasPerm('perm.manage_agents') ? `<button class="btn btn-sm ${active?'btn-danger':''}" data-toggle-agent="${a.agent_id}" data-active="${active?1:0}">${active ? 'Deactivate' : 'Activate'}</button>` : ''}
                  </td>
                </tr>
                <tr data-detail="${a.agent_id}" style="display:none"><td colspan="9" style="background:var(--grey-light);padding:0"><div id="detail_${a.agent_id}"></div></td></tr>`;
              }).join('') || '<tr><td colspan="9" class="muted" style="text-align:center;padding:20px">No agents.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    root.querySelectorAll('[data-expand]').forEach(b => b.onclick = async () => {
      const id = +b.dataset.expand;
      const row = root.querySelector(`[data-detail="${id}"]`);
      const box = document.getElementById('detail_' + id);
      if (row.style.display === 'none') {
        row.style.display = '';
        b.textContent = 'Collapse ▴';
        box.innerHTML = '<div class="empty" style="padding:14px">Loading detail…</div>';
        const [targets, detail] = await Promise.all([
          api(`/agents/${id}/targets?fy_id=${fy}`),
          api(`/agents/${id}/detail?fy_id=${fy}`)
        ]);
        const agent = agents.find(a => a.id === id) || {};
        const hasLocked = targets.some(t => t.is_locked);
        const hasDraft = targets.some(t => t.status === 'draft');
        const hasSubmitted = targets.some(t => t.status === 'submitted');
        box.innerHTML = `
          <div style="padding:12px 16px">
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
              ${hasPerm('perm.set_targets') ? `<button class="btn btn-sm btn-primary" data-edit-targets="${id}">✏️ Edit targets</button>` : ''}
              ${hasPerm('perm.set_targets') && hasDraft ? `<button class="btn btn-sm" data-submit="${id}">Submit for approval</button>` : ''}
              ${hasPerm('perm.approve_targets') && (hasSubmitted || hasDraft) && !hasLocked ? `<button class="btn btn-sm btn-success" data-approve="${id}">Approve &amp; lock (sends email)</button>` : ''}
              ${hasPerm('perm.approve_targets') && hasSubmitted ? `<button class="btn btn-sm btn-danger" data-reject="${id}">Reject</button>` : ''}
              ${hasLocked ? '<span class="badge badge-green">🔒 Targets locked for FY — email sent</span>' : ''}
            </div>
            <div class="table-wrap">
              <table class="tbl">
                <thead><tr><th>Product</th><th>Level</th><th class="num">Target</th><th class="num">Achieved</th><th class="num">Variance</th><th>Status</th></tr></thead>
                <tbody>
                  ${(detail.length ? detail : targets).map(t => `
                    <tr>
                      <td><strong>${escapeHTML(t.product_code)}</strong> ${escapeHTML(t.product_name)}</td>
                      <td>${escapeHTML(t.product_level || (t.product_id ? '—' : '—'))}</td>
                      <td class="num">${fmtMoney(t.target_amount)}</td>
                      <td class="num">${fmtMoney(t.achieved || 0)}</td>
                      <td class="num" style="${(t.achieved - t.target_amount)<0?'color:var(--red)':''}">${fmtMoney((t.achieved || 0) - t.target_amount)}</td>
                      <td>${t.is_locked ? '<span class="badge badge-green">🔒 locked</span>' : t.status === 'approved' ? '<span class="badge badge-green">approved</span>' : t.status === 'submitted' ? '<span class="badge badge-amber">submitted</span>' : '<span class="badge badge-grey">draft</span>'}</td>
                    </tr>`).join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:14px">No targets set for this FY.</td></tr>'}
                </tbody>
              </table>
            </div>
            <div class="help" style="margin-top:8px">Email: ${escapeHTML(agent.email || '—')}</div>
          </div>
        `;
        box.querySelectorAll('[data-edit-targets]').forEach(x => x.onclick = () => editTargets(id, targets));
        box.querySelectorAll('[data-submit]').forEach(x => x.onclick = async () => {
          await api(`/agents/${id}/targets/submit`, { method: 'POST', body: JSON.stringify({ fy_id: fy }) });
          toast('Submitted for approval', 'ok'); window.tab_agents(root);
        });
        box.querySelectorAll('[data-approve]').forEach(x => x.onclick = async () => {
          if (!await confirmBox('Approve &amp; lock all targets for this agent for the financial year? An email will be sent to the agent. This cannot be undone.', { okText: 'Approve & lock' })) return;
          await api(`/agents/${id}/targets/approve`, { method: 'POST', body: JSON.stringify({ fy_id: fy }) });
          toast('Approved & locked — email queued', 'ok'); window.tab_agents(root);
        });
        box.querySelectorAll('[data-reject]').forEach(x => x.onclick = async () => {
          const reason = prompt('Reason for rejection?') || '';
          await api(`/agents/${id}/targets/reject`, { method: 'POST', body: JSON.stringify({ fy_id: fy, reason }) });
          toast('Rejected — back to draft', 'ok'); window.tab_agents(root);
        });
      } else {
        row.style.display = 'none'; b.textContent = 'Expand ▾';
      }
    });
    const addBtn = root.querySelector('#addAgent');
    if (addBtn) addBtn.onclick = () => openAgentForm();
    const impBtn = root.querySelector('#impTargets');
    if (impBtn) impBtn.onclick = () => openImportTargets();
    root.querySelectorAll('[data-edit-agent]').forEach(b => b.onclick = () => {
      const ag = agents.find(a => a.id === +b.dataset.editAgent);
      openAgentForm(ag);
    });
    root.querySelectorAll('[data-toggle-agent]').forEach(b => b.onclick = async () => {
      const id = +b.dataset.toggleAgent;
      const makeActive = b.dataset.active !== '1';
      if (makeActive) {
        try { await api(`/agents/${id}`, { method: 'PUT', body: JSON.stringify({ is_active: true }) }); toast('Agent activated', 'ok'); window.tab_agents(root); } catch (_) {}
      } else if (await confirmBox('Deactivate this sales agent? Their targets and history are preserved but they will be hidden from active lists.', { okText: 'Deactivate', danger: true })) {
        try { await api(`/agents/${id}`, { method: 'DELETE' }); toast('Agent deactivated', 'ok'); window.tab_agents(root); } catch (_) {}
      }
    });
  }

  async function editTargets(agentId, current) {
    const agent = agents.find(a => a.id === agentId);
    // fetch all products for that company
    const products = await api(`/products?company_id=${agent.company_id}`);
    const map = new Map(current.map(t => [t.product_id, t]));
    const rows = products.map(p => {
      const t = map.get(p.id);
      return `<tr>
        <td><strong>${escapeHTML(p.code)}</strong> ${escapeHTML(p.name)} <span class="muted">${p.parent_product_id ? 'sub' : 'primary'}</span></td>
        <td><input type="number" step="0.001" data-pid="${p.id}" value="${t?.target_amount ?? ''}" style="width:160px" placeholder="0"></td>
        <td>${t?.is_locked ? '<span class="badge badge-green">🔒 locked</span>' : (t ? `<span class="badge badge-${t.status==='approved'?'green':t.status==='submitted'?'amber':'grey'}">${escapeHTML(t.status)}</span>` : '<span class="muted">new</span>')}</td>
      </tr>`;
    }).join('');
    openModal({
      title: `Edit targets — ${escapeHTML(agent.name)} (${escapeHTML(STATE.fys.find(f=>f.id===fy)?.fy_code)})`,
      size: 'lg',
      bodyHTML: `<div class="alert-box info">Locked targets cannot be edited. Setting a value for a locked row will be ignored. Empty = no target for that product.</div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Product</th><th>Target (BHD)</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="tgSave">Save targets</button>`
    });
    document.getElementById('tgSave').onclick = async () => {
      const inputs = document.querySelectorAll('[data-pid]');
      const targets = [];
      inputs.forEach(inp => {
        const pid = +inp.dataset.pid;
        const existing = map.get(pid);
        if (existing && existing.is_locked) return; // skip locked
        const v = inp.value.trim();
        if (v === '') return;
        targets.push({ product_id: pid, target_amount: +v });
      });
      try {
        await api(`/agents/${agentId}/targets`, { method: 'POST', body: JSON.stringify({ fy_id: fy, targets }) });
        toast('Targets saved (draft)', 'ok'); closeModal(); window.tab_agents(root);
      } catch (_) {}
    };
  }

  async function openAgentForm(existing = null) {
    const companies = await api('/companies');
    const flat = companies.flatMap(c => c.is_group ? c.children : [c]).filter(c => !c.is_group);
    openModal({
      title: existing ? 'Edit agent' : 'Add sales agent',
      bodyHTML: `
        <div class="alert-box info" style="margin-bottom:10px">${existing
          ? 'Edit the agent. The code can be changed manually.'
          : 'Leave the <strong>Code</strong> field blank to auto-generate it as <code>&lt;CO&gt;-SA###</code> (e.g. ETEL-SA001).'}</div>
        <div class="field-row">
          <div class="field"><label>Company</label><select id="af_co" ${existing?'disabled':''}>${flat.map(c => `<option value="${c.id}" ${existing?.company_id===c.id?'selected':''}>${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Code <span class="muted">(blank = auto)</span></label><input id="af_code" value="${existing?.code || ''}" placeholder="auto-generated"></div>
        </div>
        <div class="field"><label>Name</label><input id="af_name" value="${existing?.name || ''}"></div>
        <div class="field-row">
          <div class="field"><label>Email</label><input type="email" id="af_email" value="${existing?.email || ''}"></div>
          <div class="field"><label>Phone</label><input id="af_phone" value="${existing?.phone || ''}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>WhatsApp</label><input id="af_wa" value="${existing?.whatsapp || ''}"></div>
          <div class="field"><label>Designation</label><input id="af_desig" value="${existing?.designation || ''}"></div>
        </div>
        <div class="field"><label>Hire date</label><input type="date" id="af_hire" value="${existing?.hire_date ? existing.hire_date.slice(0,10) : ''}"></div>
        <div id="afCodePreview" class="help"></div>
        ${existing ? `<div class="checkbox-row"><input type="checkbox" id="af_active" ${existing.is_active?'checked':''}><label for="af_active" style="margin:0">Active</label></div>` : ''}
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="afSave">Save</button>`
    });
    const coSel = document.getElementById('af_co');
    const codeInp = document.getElementById('af_code');
    const preview = document.getElementById('afCodePreview');
    async function refreshPreview() {
      if (existing || !preview) return;
      if (codeInp.value.trim()) { preview.textContent = ''; return; }
      try {
        const r = await api(`/agents/next-code?company_id=${coSel.value}`);
        preview.innerHTML = `Next code will be <code>${escapeHTML(r.code)}</code>.`;
      } catch (_) { preview.textContent = ''; }
    }
    if (!existing) { coSel.onchange = refreshPreview; codeInp.addEventListener('input', refreshPreview); refreshPreview(); }
    document.getElementById('afSave').onclick = async () => {
      const payload = {
        company_id: existing ? existing.company_id : +coSel.value,
        name: document.getElementById('af_name').value.trim(),
        email: document.getElementById('af_email').value.trim(),
        phone: document.getElementById('af_phone').value.trim(),
        whatsapp: document.getElementById('af_wa').value.trim(),
        designation: document.getElementById('af_desig').value.trim(),
        hire_date: document.getElementById('af_hire').value
      };
      const codeVal = codeInp.value.trim();
      if (codeVal) payload.code = codeVal;
      if (existing) payload.is_active = document.getElementById('af_active').checked;
      if (!payload.name) { toast('Name required', 'err'); return; }
      try {
        if (existing) await api('/agents/' + existing.id, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/agents', { method: 'POST', body: JSON.stringify(payload) });
        toast('Agent saved', 'ok'); closeModal(); window.tab_agents(root);
      } catch (_) {}
    };
  }

  function openImportTargets() {
    openModal({
      title: 'Import sales agent targets (CSV)', size: 'lg',
      bodyHTML: `
        <div class="alert-box info">Upload one CSV to set targets for the <strong>last 3 financial years</strong> at once. Each row is one agent's target for one product in one FY. Already-locked targets are skipped automatically.</div>
        <div class="card" style="background:var(--grey-light);border:none">
          <div style="font-weight:600;margin-bottom:6px">CSV columns</div>
          <code style="font-size:11px">agent_code, product_code, fy_code, target_amount, notes</code>
          <ul class="help" style="margin:8px 0 0 16px">
            <li><code>agent_code</code> &amp; <code>product_code</code> must already exist</li>
            <li><code>fy_code</code> e.g. FY2024, FY2025, FY2026</li>
            <li>Existing draft targets are overwritten; locked ones are skipped</li>
          </ul>
        </div>
        <div class="field" style="margin-top:12px"><label>CSV file</label><input type="file" id="it_file" accept=".csv,text/csv"></div>
        <div id="itResult"></div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Close</button>
        <button class="btn" id="itTpl">📥 Download template</button>
        <button class="btn btn-primary" id="itGo">Upload &amp; import</button>`
    });
    document.getElementById('itTpl').onclick = () => window.open('/api/agents/targets/import/template', '_blank');
    document.getElementById('itGo').onclick = async () => {
      const file = document.getElementById('it_file').files[0];
      if (!file) { toast('Choose a CSV file', 'err'); return; }
      const fd = new FormData(); fd.append('file', file);
      try {
        const r = await upload('/agents/targets/import', fd);
        document.getElementById('itResult').innerHTML =
          `<div class="alert-box" style="margin-top:10px">
             <strong>${r.imported}</strong> target rows imported. ${r.skipped_locked ? `<br><strong>${r.skipped_locked}</strong> locked targets skipped.`
             : ''}${r.errors && r.errors.length ? `<br><strong>${r.errors.length} rows skipped:</strong><ul style="margin:6px 0 0 16px;font-size:12px">${r.errors.slice(0,20).map(e=>`<li>${escapeHTML(e)}</li>`).join('')}</ul>${r.errors.length>20?`<div class="muted">…and ${r.errors.length-20} more</div>`:''}` : ''}
           </div>`;
        toast(`${r.imported} targets imported`, 'ok');
      } catch (_) {}
    };
  }

  render();
};
