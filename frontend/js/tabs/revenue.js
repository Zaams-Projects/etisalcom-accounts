// tabs/revenue.js
window.tab_revenue = async function (root) {
  if (!hasPerm('perm.manage_revenue') && !hasPerm('perm.view_reports')) {
    root.innerHTML = '<div class="empty"><div class="ico">🔒</div>No permission.</div>'; return;
  }
  root.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading revenue…</div>';
  const fy = STATE.selectedFyId;
  const co = STATE.selectedCompanyId;
  const q = new URLSearchParams({ fy_id: fy });
  if (co !== 'all') q.set('company_id', co);
  const [rows, companies] = await Promise.all([api('/revenue?' + q), api('/companies')]);
  const flatCo = companies.flatMap(c => c.is_group ? c.children : [c]).filter(c => !c.is_group);

  function render() {
    const canEdit = hasPerm('perm.manage_revenue');
    root.innerHTML = `
      <div class="toolbar">
        <div class="alert-box info" style="margin:0;flex:1">Revenue-only products (income with no cost) are flagged. Shared revenue can be allocated across companies with the Allocate button.</div>
        <div class="spacer"></div>
        ${canEdit ? '<button class="btn" id="impRev">📥 Import CSV</button><button class="btn btn-primary" id="add">+ Add revenue</button>' : ''}
      </div>
      <div class="table-wrap">
        <table class="tbl">
          <thead><tr><th>Date</th><th>Company</th><th>Product</th><th>Agent</th><th class="num">Amount</th><th>Ref</th><th></th><th></th></tr></thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td>${fmtDate(r.txn_date)}</td>
                <td>${escapeHTML(r.company_code)}</td>
                <td><strong>${escapeHTML(r.product_code)}</strong> ${escapeHTML(r.product_name)}${r.is_shared?' <span class="badge badge-amber">shared</span>':''}</td>
                <td>${escapeHTML(r.agent_name || '—')}</td>
                <td class="num">${fmtMoney(r.amount)}</td>
                <td class="muted">${escapeHTML(r.reference_no || '')}</td>
                <td>${canEdit ? `<button class="btn btn-sm" data-edit="${r.id}">✏️</button>` : ''}</td>
                <td>${canEdit ? `<button class="btn btn-sm" data-alloc="${r.id}">Allocate</button>` : ''}</td>
              </tr>`).join('') || '<tr><td colspan="8" class="muted" style="text-align:center;padding:20px">No revenue records.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
    const addBtn = root.querySelector('#add'); if (addBtn) addBtn.onclick = () => openForm();
    const impBtn = root.querySelector('#impRev'); if (impBtn) impBtn.onclick = () => openImport();
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openForm(rows.find(r => r.id === +b.dataset.edit)));
    root.querySelectorAll('[data-alloc]').forEach(b => b.onclick = () => openAlloc(+b.dataset.alloc));
  }

  function openImport() {
    openModal({
      title: 'Import revenue (CSV)', size: 'lg',
      bodyHTML: `
        <div class="alert-box info">Upload a CSV to load <strong>revenue for the last 3 years</strong> (or any period). The financial year is matched from each row's date. Use this to verify the application with real historical data.</div>
        <div class="card" style="background:var(--grey-light);border:none">
          <div style="font-weight:600;margin-bottom:6px">CSV columns</div>
          <code style="font-size:11px">company_code, product_code, agent_code, txn_date, amount, quantity, reference_no, description</code>
          <ul class="help" style="margin:8px 0 0 16px">
            <li><code>company_code</code> &amp; <code>product_code</code> must already exist</li>
            <li><code>agent_code</code> may be blank</li>
            <li><code>txn_date</code> as YYYY-MM-DD; the FY is matched automatically</li>
          </ul>
        </div>
        <div class="field" style="margin-top:12px"><label>CSV file</label><input type="file" id="rvimp_file" accept=".csv,text/csv"></div>
        <div id="rvimpResult"></div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Close</button>
        <button class="btn" id="rvimpTpl">📥 Download template</button>
        <button class="btn btn-primary" id="rvimpGo">Upload &amp; import</button>`
    });
    document.getElementById('rvimpTpl').onclick = () => window.open('/api/revenue/import/template', '_blank');
    document.getElementById('rvimpGo').onclick = async () => {
      const file = document.getElementById('rvimp_file').files[0];
      if (!file) { toast('Choose a CSV file', 'err'); return; }
      const fd = new FormData(); fd.append('file', file);
      try {
        const r = await upload('/revenue/import', fd);
        document.getElementById('rvimpResult').innerHTML =
          `<div class="alert-box" style="margin-top:10px">
             <strong>${r.imported}</strong> revenue rows imported.
             ${r.errors && r.errors.length ? `<br><strong>${r.errors.length} rows skipped:</strong><ul style="margin:6px 0 0 16px;font-size:12px">${r.errors.slice(0,20).map(e=>`<li>${escapeHTML(e)}</li>`).join('')}</ul>${r.errors.length>20?`<div class="muted">…and ${r.errors.length-20} more</div>`:''}` : ''}
           </div>`;
        toast(`${r.imported} revenue rows imported`, 'ok');
        rows.splice(0, rows.length, ...(await api('/revenue?' + new URLSearchParams({ fy_id: fy, ...(co !== 'all' ? { company_id: co } : {}) }))));
        render();
      } catch (_) {}
    };
  }

  async function openForm(existing = null) {
    const [products, agents] = await Promise.all([
      api('/products' + (co !== 'all' ? `?company_id=${co}` : '')),
      api('/agents' + (co !== 'all' ? `?company_id=${co}` : ''))
    ]);
    openModal({
      title: existing ? 'Edit revenue' : 'Add revenue',
      bodyHTML: `
        <div class="field-row">
          <div class="field"><label>Company</label><select id="rv_co">${flatCo.map(c => `<option value="${c.id}" ${existing?.company_id===c.id?'selected':''}>${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Date</label><input type="date" id="rv_date" value="${existing?.txn_date ? existing.txn_date.slice(0,10) : new Date().toISOString().slice(0,10)}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Product</label><select id="rv_prod">${products.map(p => `<option value="${p.id}" ${existing?.product_id===p.id?'selected':''}>${escapeHTML(p.code)} — ${escapeHTML(p.name)}${p.is_revenue_account?' (rev-only)':''}</option>`).join('')}</select></div>
          <div class="field"><label>Agent (optional)</label><select id="rv_agent"><option value="">— none —</option>${agents.map(a => `<option value="${a.id}" ${existing?.agent_id===a.id?'selected':''}>${escapeHTML(a.name)}</option>`).join('')}</select></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Amount (BHD)</label><input type="number" step="0.001" id="rv_amt" value="${existing?.amount ?? ''}"></div>
          <div class="field"><label>Quantity</label><input type="number" step="0.001" id="rv_qty" value="${existing?.quantity ?? ''}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Reference no</label><input id="rv_ref" value="${existing?.reference_no || ''}"></div>
          <div class="field"><label>Description</label><input id="rv_desc" value="${existing?.description || ''}"></div>
        </div>
        <div class="checkbox-row"><input type="checkbox" id="rv_shared" ${existing?.is_shared ? 'checked' : ''}><label for="rv_shared" style="margin:0">Shared revenue (allocate across companies)</label></div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="rvSave">Save</button>`
    });
    document.getElementById('rvSave').onclick = async () => {
      const payload = {
        fy_id: fy,
        company_id: +document.getElementById('rv_co').value,
        product_id: +document.getElementById('rv_prod').value,
        agent_id: +document.getElementById('rv_agent').value || null,
        txn_date: document.getElementById('rv_date').value,
        amount: +document.getElementById('rv_amt').value,
        quantity: +document.getElementById('rv_qty').value || null,
        reference_no: document.getElementById('rv_ref').value,
        description: document.getElementById('rv_desc').value,
        is_shared: document.getElementById('rv_shared').checked
      };
      try {
        if (existing) await api('/revenue/' + existing.id, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/revenue', { method: 'POST', body: JSON.stringify(payload) });
        toast('Revenue saved', 'ok'); closeModal(); window.tab_revenue(root);
      } catch (_) {}
    };
  }

  function openAlloc(id) {
    openModal({
      title: 'Allocate shared revenue',
      size: 'lg',
      bodyHTML: `
        <div class="alert-box info">Split this revenue across companies. Percentages must total 100%.</div>
        <div id="allocRows"></div>
        <button class="btn btn-sm" id="allocAdd" style="margin-top:8px">+ Add row</button>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="allocSave">Allocate</button>`
    });
    const box = document.getElementById('allocRows');
    function addRow() {
      const div = document.createElement('div');
      div.className = 'field-row';
      div.style.marginBottom = '6px';
      div.innerHTML = `
        <select class="alloc-co">${flatCo.map(c => `<option value="${c.id}">${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select>
        <input type="number" step="0.001" class="alloc-pct" placeholder="%" style="width:120px">
        <button class="btn btn-sm btn-danger" onclick="this.parentElement.remove()">✕</button>`;
      box.appendChild(div);
    }
    document.getElementById('allocAdd').onclick = addRow; addRow(); addRow();
    document.getElementById('allocSave').onclick = async () => {
      const rows = [...box.querySelectorAll('.field-row')].map(r => ({
        to_company_id: +r.querySelector('.alloc-co').value,
        pct: +r.querySelector('.alloc-pct').value
      })).filter(r => r.to_company_id && r.pct);
      try {
        await api(`/revenue/${id}/allocate`, { method: 'POST', body: JSON.stringify({ allocations: rows }) });
        toast('Allocated', 'ok'); closeModal(); window.tab_revenue(root);
      } catch (_) {}
    };
  }

  render();
};
