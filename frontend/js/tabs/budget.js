// tabs/budget.js
window.tab_budget = async function (root) {
  if (!hasPerm('perm.add_budget') && !hasPerm('perm.view_reports')) {
    root.innerHTML = '<div class="empty"><div class="ico">🔒</div>No permission.</div>'; return;
  }
  root.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading budgets…</div>';
  const fy = STATE.selectedFyId;
  const co = STATE.selectedCompanyId;
  const q = new URLSearchParams({ fy_id: fy });
  if (co !== 'all') q.set('company_id', co);
  const [budgets, companies] = await Promise.all([api('/budgets?' + q), api('/companies')]);
  const flatCo = companies.flatMap(c => c.is_group ? c.children : [c]).filter(c => !c.is_group);

  function render() {
    const canAdd = hasPerm('perm.add_budget');
    const canGen = hasPerm('perm.generate_budget');
    const canApprove = hasPerm('perm.approve_budget');
    root.innerHTML = `
      <div class="toolbar">
        <div class="alert-box info" style="margin:0;flex:1">Each version is saved separately. The approved budget is <strong>locked for the financial year</strong>. Historical auto-generation builds a new draft from last year's actuals + growth %.</div>
        <div class="spacer"></div>
        ${canAdd ? '<button class="btn btn-primary" id="add">+ New budget</button>' : ''}
        ${canGen ? '<button class="btn" id="gen">⚙️ Generate from history</button>' : ''}
      </div>
      <div class="card">
        <h3>Budget Versions <span class="badge badge-primary">${escapeHTML(STATE.fys.find(f=>f.id===fy)?.fy_code || '')}</span></h3>
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>Company</th><th>Version</th><th>Label</th><th>Source</th><th>Status</th><th>Growth %</th><th>Approved</th><th></th><th></th><th></th><th></th></tr></thead>
            <tbody>
              ${budgets.map(b => `
                <tr>
                  <td><strong>${escapeHTML(b.company_code)}</strong> ${escapeHTML(b.company_name)}</td>
                  <td>v${b.version_no}</td>
                  <td>${escapeHTML(b.version_label)}</td>
                  <td>${b.source === 'historical' ? '<span class="badge badge-blue">historical</span>' : b.source === 'import' ? '<span class="badge badge-grey">import</span>' : '<span class="badge badge-primary">manual</span>'}</td>
                  <td>${b.is_locked ? '<span class="badge badge-green">🔒 locked</span>' : b.status === 'approved' ? '<span class="badge badge-green">approved</span>' : b.status === 'submitted' ? '<span class="badge badge-amber">submitted</span>' : b.status === 'archived' ? '<span class="badge badge-grey">archived</span>' : '<span class="badge badge-grey">draft</span>'}</td>
                  <td class="num">${b.growth_pct == null ? '—' : fmtPct(b.growth_pct)}</td>
                  <td class="muted">${b.approved_at ? fmtDate(b.approved_at) : '—'}</td>
                  <td><button class="btn btn-sm" data-view="${b.id}">View lines</button></td>
                  <td>${canAdd && !b.is_locked ? `<button class="btn btn-sm" data-edit="${b.id}">✏️ Edit</button>` : ''}</td>
                  <td>${canApprove && !b.is_locked ? `<button class="btn btn-sm btn-success" data-approve="${b.id}">Approve &amp; lock</button>` : ''}</td>
                  <td>${canAdd && !b.is_locked ? `<button class="btn btn-sm btn-danger" data-delete="${b.id}">🗑 Delete</button>` : ''}</td>
                </tr>`).join('') || '<tr><td colspan="11" class="muted" style="text-align:center;padding:20px">No budgets for this selection.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    const addBtn = root.querySelector('#add'); if (addBtn) addBtn.onclick = () => openForm();
    const genBtn = root.querySelector('#gen'); if (genBtn) genBtn.onclick = () => openGen();
    root.querySelectorAll('[data-view]').forEach(b => b.onclick = () => viewLines(+b.dataset.view));
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editBudget(+b.dataset.edit));
    root.querySelectorAll('[data-approve]').forEach(b => b.onclick = async () => {
      if (!await confirmBox('Approve &amp; lock this budget for the financial year? Any previously approved budget for this company/FY will be archived. This cannot be undone.', { okText: 'Approve & lock' })) return;
      try { await api(`/budgets/${b.dataset.approve}/approve`, { method: 'POST', body: '{}' }); toast('Budget approved & locked', 'ok'); window.tab_budget(root); } catch (_) {}
    });
    root.querySelectorAll('[data-delete]').forEach(b => b.onclick = async () => {
      if (!await confirmBox('Delete this draft budget? Only unapproved/unlocked budgets can be deleted. Approved budgets are locked for the financial year. This cannot be undone.', { okText: 'Delete', danger: true })) return;
      try { await api(`/budgets/${b.dataset.delete}`, { method: 'DELETE' }); toast('Budget deleted', 'ok'); window.tab_budget(root); } catch (_) {}
    });
  }

  async function viewLines(id) {
    const [lines, budgets2] = await Promise.all([api(`/budgets/${id}/lines`), Promise.resolve(budgets)]);
    const b = budgets2.find(x => x.id === id);
    const byProduct = {};
    lines.forEach(l => { (byProduct[l.product_id] ||= { ...l, months: Array(12).fill(null), total: 0 }); byProduct[l.product_id].months[l.period_month - 1] = l; byProduct[l.product_id].total += +l.revenue_amount; });
    openModal({
      title: `Budget lines — ${escapeHTML(b.company_code)} v${b.version_no} (${escapeHTML(b.version_label)})`, size: 'lg',
      bodyHTML: `
        <div class="table-wrap">
          <table class="tbl" style="font-size:11px">
            <thead><tr><th>Product</th><th>Level</th>${Array.from({length:12}, (_,i) => `<th class="num">${['J','F','M','A','M','J','J','A','S','O','N','D'][i]}</th>`).join('')}<th class="num">Total</th></tr></thead>
            <tbody>
              ${Object.values(byProduct).map(p => `
                <tr>
                  <td><strong>${escapeHTML(p.product_code)}</strong> ${escapeHTML(p.product_name)}</td>
                  <td>${escapeHTML(p.product_level)}</td>
                  ${p.months.map(m => `<td class="num">${m ? fmtNum(m.revenue_amount) : '—'}</td>`).join('')}
                  <td class="num"><strong>${fmtNum(p.total)}</strong></td>
                </tr>`).join('') || '<tr><td colspan="14" class="muted" style="text-align:center;padding:14px">No lines.</td></tr>'}
            </tbody>
          </table>
        </div>
        <div class="help" style="margin-top:10px">Direct cost = revenue × product direct-cost % (auto). Indirect cost = revenue × indirect-cost % (auto). Revenue-only &amp; fixed-cost products have zero cost regardless of revenue.</div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Close</button>`
    });
  }

  async function openForm(existing = null) {
    const targetCo = co !== 'all' ? +co : null;
    const products = await api('/products' + (targetCo ? `?company_id=${targetCo}` : ''));
    openModal({
      title: existing ? `Edit budget` : 'New budget',
      size: 'lg',
      bodyHTML: `
        <div class="field-row">
          <div class="field"><label>Company</label><select id="bg_co" ${existing?'disabled':''}>${flatCo.map(c => `<option value="${c.id}" ${targetCo===c.id||existing?.company_id===c.id?'selected':''}>${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Version label</label><input id="bg_label" value="${existing?.version_label || `v${(budgets.find(b=>b.company_id===(existing?.company_id||targetCo))?.version_no||0)+1}`}"></div>
        </div>
        <div class="help">Add revenue per product per month. Sub-products are selectable. Cost is auto-computed from the product's cost %.</div>
        <div id="bgLines"></div>
        <button class="btn btn-sm" id="bgAddLine" style="margin-top:8px">+ Add line</button>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="bgSave">Save budget</button>`
    });
    const box = document.getElementById('bgLines');
    function addLine(pre) {
      const div = document.createElement('div');
      div.className = 'field-row'; div.style.marginBottom = '6px';
      div.innerHTML = `
        <select class="bg-prod">${products.map(p => `<option value="${p.id}" ${pre?.product_id===p.id?'selected':''}>${escapeHTML(p.code)} — ${escapeHTML(p.name)} ${p.parent_product_id?'(sub)':'(primary)'}${p.is_revenue_account?' [rev-only]':''}</option>`).join('')}</select>
        <div style="display:flex;gap:4px">
          <input type="number" min="1" max="12" class="bg-month" placeholder="Mo" value="${pre?.period_month||''}" style="width:70px">
          <input type="number" step="0.001" class="bg-amt" placeholder="Revenue" value="${pre?.revenue_amount||''}" style="flex:1">
          <button class="btn btn-sm btn-danger" onclick="this.parentElement.parentElement.remove()">✕</button>
        </div>`;
      box.appendChild(div);
    }
    if (existing) {
      const lines = await api(`/budgets/${existing.id}/lines`);
      lines.forEach(l => addLine(l));
      if (!lines.length) addLine();
    } else { addLine(); addLine(); addLine(); }
    document.getElementById('bgAddLine').onclick = () => addLine();
    document.getElementById('bgSave').onclick = async () => {
      const lines = [...box.querySelectorAll('.field-row')].map(r => ({
        product_id: +r.querySelector('.bg-prod').value,
        period_month: +r.querySelector('.bg-month').value,
        revenue_amount: +r.querySelector('.bg-amt').value
      })).filter(l => l.product_id && l.period_month && l.revenue_amount);
      if (!lines.length) { toast('Add at least one line', 'err'); return; }
      const payload = {
        fy_id: fy,
        company_id: +document.getElementById('bg_co').value,
        version_label: document.getElementById('bg_label').value,
        lines
      };
      try {
        if (existing) await api('/budgets/' + existing.id, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/budgets', { method: 'POST', body: JSON.stringify(payload) });
        toast('Budget saved', 'ok'); closeModal(); window.tab_budget(root);
      } catch (_) {}
    };
  }

  function editBudget(id) {
    const b = budgets.find(x => x.id === id);
    openForm(b);
  }

  function openGen() {
    const fys = STATE.fys;
    const prevFy = fys.find(f => f.id < fy);
    openModal({
      title: 'Generate budget from historical data',
      bodyHTML: `
        <div class="alert-box info">The system takes last year's actual revenue per (product, month) and applies a growth %. A new draft version is created — you can edit it before approving.</div>
        <div class="field-row">
          <div class="field"><label>Company</label><select id="gen_co">${flatCo.map(c => `<option value="${c.id}" ${co!=='all'&&+co===c.id?'selected':''}>${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Source financial year</label><select id="gen_src">${fys.map(f => `<option value="${f.id}" ${prevFy?.id===f.id?'selected':''}>${escapeHTML(f.fy_code)}</option>`).join('')}</select></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Growth %</label><input type="number" step="0.001" id="gen_growth" value="8"></div>
          <div class="field"><label>Version label</label><input id="gen_label" value="AutoGen +8%"></div>
        </div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="genGo">Generate</button>`
    });
    document.getElementById('genGo').onclick = async () => {
      const payload = {
        fy_id: fy,
        company_id: +document.getElementById('gen_co').value,
        source_fy_id: +document.getElementById('gen_src').value,
        growth_pct: +document.getElementById('gen_growth').value,
        version_label: document.getElementById('gen_label').value
      };
      try {
        const r = await api('/budgets/generate-historical', { method: 'POST', body: JSON.stringify(payload) });
        toast(`Generated v${r.version_no} with ${r.lines} lines`, 'ok'); closeModal(); window.tab_budget(root);
      } catch (_) {}
    };
  }

  render();
};
