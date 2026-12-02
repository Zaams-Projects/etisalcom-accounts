// tabs/expenses.js
window.tab_expenses = async function (root) {
  if (!hasPerm('perm.manage_expenses') && !hasPerm('perm.view_reports')) {
    root.innerHTML = '<div class="empty"><div class="ico">🔒</div>No permission.</div>'; return;
  }
  root.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading expenses…</div>';
  const fy = STATE.selectedFyId;
  const co = STATE.selectedCompanyId;
  const q = new URLSearchParams({ fy_id: fy });
  if (co !== 'all') q.set('company_id', co);
  const [rows, categories, companies] = await Promise.all([
    api('/expenses?' + q),
    api('/expenses/categories/list'),
    api('/companies')
  ]);
  const flatCo = companies.flatMap(c => c.is_group ? c.children : [c]).filter(c => !c.is_group);

  let view = 'expenses'; // or 'categories'
  const canEdit = hasPerm('perm.manage_expenses');
  const canCat = hasPerm('perm.manage_expense_categories');

  function render() {
    root.innerHTML = `
      <div class="toolbar">
        <div class="btn-group" style="display:flex;gap:0;border:1px solid var(--grey-border);border-radius:8px;overflow:hidden">
          <button class="btn" id="vExp" style="border:none;border-radius:0;${view==='expenses'?'background:var(--orange);color:#fff':''}">Expenses</button>
          <button class="btn" id="vCat" style="border:none;border-radius:0;border-left:1px solid var(--grey-border);${view==='categories'?'background:var(--orange);color:#fff':''}">Categories</button>
        </div>
        <div class="spacer"></div>
        ${view === 'expenses' && canEdit ? '<button class="btn" id="impExp">📥 Import CSV</button><button class="btn btn-primary" id="add">+ Add expense</button>' : ''}
        ${view === 'categories' && canCat ? '<button class="btn btn-primary" id="addCat">+ Add category</button>' : ''}
      </div>
      <div id="expBody"></div>
    `;
    root.querySelector('#vExp').onclick = () => { view = 'expenses'; render(); };
    root.querySelector('#vCat').onclick = () => { view = 'categories'; render(); };
    // Wire the toolbar buttons here so they work in BOTH views (the previous bug
    // was that #addCat was only wired inside renderExpenses, so it did nothing).
    const addBtn = root.querySelector('#add');
    if (addBtn) addBtn.onclick = () => openForm();
    const addCatBtn = root.querySelector('#addCat');
    if (addCatBtn) addCatBtn.onclick = () => openCatForm();
    const impBtn = root.querySelector('#impExp');
    if (impBtn) impBtn.onclick = () => openImport();
    if (view === 'expenses') renderExpenses(); else renderCategories();
  }

  function renderExpenses() {
    const body = document.getElementById('expBody');
    body.innerHTML = `
      <div class="alert-box info" style="margin-bottom:12px">Shared expenses are allocated across companies. Direct vs Indirect is set per category.</div>
      <div class="table-wrap">
        <table class="tbl">
          <thead><tr><th>Date</th><th>Company</th><th>Category</th><th>Product</th><th class="num">Amount</th><th>Type</th><th>Ref</th><th></th><th></th></tr></thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td>${fmtDate(r.txn_date)}</td>
                <td>${escapeHTML(r.company_code)}</td>
                <td><strong>${escapeHTML(r.category_code)}</strong> ${escapeHTML(r.category_name)}${r.is_shared?' <span class="badge badge-amber">shared</span>':''}</td>
                <td>${escapeHTML(r.product_name || '—')}</td>
                <td class="num">${fmtMoney(r.amount)}</td>
                <td>${r.is_direct ? '<span class="badge badge-red">direct</span>' : '<span class="badge badge-grey">indirect</span>'}</td>
                <td class="muted">${escapeHTML(r.reference_no || '')}</td>
                <td>${canEdit ? `<button class="btn btn-sm" data-edit="${r.id}">✏️</button>` : ''}</td>
                <td>${canEdit ? `<button class="btn btn-sm" data-alloc="${r.id}">Allocate</button>` : ''}</td>
              </tr>`).join('') || '<tr><td colspan="9" class="muted" style="text-align:center;padding:20px">No expense records.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
    const addBtn = root.querySelector('#add'); if (addBtn) addBtn.onclick = () => openForm();  // legacy: kept for safety; also wired in render()
    body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openForm(rows.find(r => r.id === +b.dataset.edit)));
    body.querySelectorAll('[data-alloc]').forEach(b => b.onclick = () => openAlloc(+b.dataset.alloc));
  }

  function renderCategories() {
    const body = document.getElementById('expBody');
    body.innerHTML = `
      <div class="alert-box info" style="margin-bottom:12px">Manage expense categories. Mark a category <strong>shared</strong> to enable cross-company allocation; choose direct vs indirect.</div>
      <div class="table-wrap">
        <table class="tbl">
          <thead><tr><th>Code</th><th>Name</th><th>Company</th><th>Type</th><th>Shared</th><th>Allocation basis</th><th></th></tr></thead>
          <tbody>
            ${categories.map(c => `
              <tr>
                <td><strong>${escapeHTML(c.code)}</strong></td>
                <td>${escapeHTML(c.name)}</td>
                <td>${escapeHTML(c.company_code || '🌐 shared (all)')}</td>
                <td>${c.is_direct ? '<span class="badge badge-red">direct</span>' : '<span class="badge badge-grey">indirect</span>'}</td>
                <td>${c.is_shared ? '✅' : '—'}</td>
                <td>${escapeHTML(c.allocation_basis)}</td>
                <td>${hasPerm('perm.manage_expense_categories') ? `<button class="btn btn-sm" data-editcat="${c.id}">✏️</button>` : ''}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
    body.querySelectorAll('[data-editcat]').forEach(b => b.onclick = () => openCatForm(categories.find(c => c.id === +b.dataset.editcat)));
  }

  async function openForm(existing = null) {
    const [products, cats] = await Promise.all([
      api('/products' + (co !== 'all' ? `?company_id=${co}` : '')),
      Promise.resolve(categories)
    ]);
    openModal({
      title: existing ? 'Edit expense' : 'Add expense',
      bodyHTML: `
        <div class="field-row">
          <div class="field"><label>Company</label><select id="ex_co">${flatCo.map(c => `<option value="${c.id}" ${existing?.company_id===c.id?'selected':''}>${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Date</label><input type="date" id="ex_date" value="${existing?.txn_date ? existing.txn_date.slice(0,10) : new Date().toISOString().slice(0,10)}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Category</label><select id="ex_cat">${cats.map(c => `<option value="${c.id}" ${existing?.expense_category_id===c.id?'selected':''}>${escapeHTML(c.code)} — ${escapeHTML(c.name)} (${c.is_direct?'direct':'indirect'})</option>`).join('')}</select></div>
          <div class="field"><label>Product (optional)</label><select id="ex_prod"><option value="">— none —</option>${products.map(p => `<option value="${p.id}" ${existing?.product_id===p.id?'selected':''}>${escapeHTML(p.code)} — ${escapeHTML(p.name)}</option>`).join('')}</select></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Amount (BHD)</label><input type="number" step="0.001" id="ex_amt" value="${existing?.amount ?? ''}"></div>
          <div class="field"><label>Reference no</label><input id="ex_ref" value="${existing?.reference_no || ''}"></div>
        </div>
        <div class="field"><label>Description</label><input id="ex_desc" value="${existing?.description || ''}"></div>
        <div class="checkbox-row"><input type="checkbox" id="ex_shared" ${existing?.is_shared ? 'checked' : ''}><label for="ex_shared" style="margin:0">Shared expense (allocate across companies)</label></div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="exSave">Save</button>`
    });
    document.getElementById('exSave').onclick = async () => {
      const payload = {
        fy_id: fy,
        company_id: +document.getElementById('ex_co').value,
        product_id: +document.getElementById('ex_prod').value || null,
        expense_category_id: +document.getElementById('ex_cat').value,
        txn_date: document.getElementById('ex_date').value,
        amount: +document.getElementById('ex_amt').value,
        reference_no: document.getElementById('ex_ref').value,
        description: document.getElementById('ex_desc').value,
        is_shared: document.getElementById('ex_shared').checked
      };
      try {
        if (existing) await api('/expenses/' + existing.id, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/expenses', { method: 'POST', body: JSON.stringify(payload) });
        toast('Expense saved', 'ok'); closeModal(); window.tab_expenses(root);
      } catch (_) {}
    };
  }

  function openCatForm(existing = null) {
    openModal({
      title: existing ? 'Edit expense category' : 'Add expense category',
      bodyHTML: `
        <div class="field-row">
          <div class="field"><label>Code</label><input id="cat_code" value="${existing?.code || ''}"></div>
          <div class="field"><label>Company (blank = shared)</label><select id="cat_co"><option value="">🌐 shared (all)</option>${flatCo.map(c => `<option value="${c.id}" ${existing?.company_id===c.id?'selected':''}>${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select></div>
        </div>
        <div class="field"><label>Name</label><input id="cat_name" value="${existing?.name || ''}"></div>
        <div class="checkbox-row"><input type="checkbox" id="cat_direct" ${existing?.is_direct ? 'checked' : ''}><label for="cat_direct" style="margin:0">Direct cost (COGS)</label></div>
        <div class="checkbox-row" style="margin-top:6px"><input type="checkbox" id="cat_shared" ${existing?.is_shared ? 'checked' : ''}><label for="cat_shared" style="margin:0">Shared across companies</label></div>
        <div class="field" style="margin-top:10px"><label>Allocation basis</label><select id="cat_basis"><option value="revenue" ${existing?.allocation_basis==='revenue'?'selected':''}>By revenue</option><option value="equal" ${existing?.allocation_basis==='equal'?'selected':''}>Equal</option><option value="manual" ${existing?.allocation_basis==='manual'?'selected':''}>Manual</option></select></div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="catSave">Save</button>`
    });
    document.getElementById('catSave').onclick = async () => {
      const payload = {
        company_id: +document.getElementById('cat_co').value || null,
        code: document.getElementById('cat_code').value.trim(),
        name: document.getElementById('cat_name').value.trim(),
        is_direct: document.getElementById('cat_direct').checked,
        is_shared: document.getElementById('cat_shared').checked,
        allocation_basis: document.getElementById('cat_basis').value
      };
      try {
        if (existing) await api('/expenses/categories/' + existing.id, { method: 'PUT', body: JSON.stringify(payload) });
        else await api('/expenses/categories', { method: 'POST', body: JSON.stringify(payload) });
        toast('Category saved', 'ok'); closeModal(); window.tab_expenses(root);
      } catch (_) {}
    };
  }

  function openAlloc(id) {
    openModal({
      title: 'Allocate shared expense', size: 'lg',
      bodyHTML: `<div class="alert-box info">Split this expense across companies. Percentages must total 100%.</div><div id="allocRows"></div><button class="btn btn-sm" id="allocAdd" style="margin-top:8px">+ Add row</button>`,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="allocSave">Allocate</button>`
    });
    const box = document.getElementById('allocRows');
    function addRow() {
      const div = document.createElement('div');
      div.className = 'field-row'; div.style.marginBottom = '6px';
      div.innerHTML = `<select class="alloc-co">${flatCo.map(c => `<option value="${c.id}">${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select><input type="number" step="0.001" class="alloc-pct" placeholder="%" style="width:120px"><button class="btn btn-sm btn-danger" onclick="this.parentElement.remove()">✕</button>`;
      box.appendChild(div);
    }
    document.getElementById('allocAdd').onclick = addRow; addRow(); addRow();
    document.getElementById('allocSave').onclick = async () => {
      const rows = [...box.querySelectorAll('.field-row')].map(r => ({ to_company_id: +r.querySelector('.alloc-co').value, pct: +r.querySelector('.alloc-pct').value })).filter(r => r.to_company_id && r.pct);
      try { await api(`/expenses/${id}/allocate`, { method: 'POST', body: JSON.stringify({ allocations: rows }) }); toast('Allocated', 'ok'); closeModal(); window.tab_expenses(root); } catch (_) {}
    };
  }

  function openImport() {
    openModal({
      title: 'Import expenses (CSV)', size: 'lg',
      bodyHTML: `
        <div class="alert-box info">Upload a CSV to load <strong>direct + indirect expense</strong> records (e.g. the last 3 years) so the dashboard graphs populate. Locked financial years are still importable — new rows simply add to the totals.</div>
        <div class="card" style="background:var(--grey-light);border:none">
          <div style="font-weight:600;margin-bottom:6px">CSV columns</div>
          <code style="font-size:11px">company_code, category_code, product_code, txn_date, amount, is_shared, reference_no, description</code>
          <ul class="help" style="margin:8px 0 0 16px">
            <li><code>category_code</code> must already exist (shared or company-specific)</li>
            <li><code>product_code</code> may be blank for company-level expenses</li>
            <li><code>txn_date</code> as YYYY-MM-DD; the FY is matched automatically</li>
            <li><code>is_shared</code> = 1 for cross-company allocation</li>
          </ul>
        </div>
        <div class="field" style="margin-top:12px"><label>CSV file</label><input type="file" id="imp_file" accept=".csv,text/csv"></div>
        <div id="impResult"></div>
      `,
      footerHTML: `<button class="btn" onclick="closeModal()">Close</button>
        <button class="btn" id="impTpl">📥 Download template</button>
        <button class="btn btn-primary" id="impGo">Upload &amp; import</button>`
    });
    document.getElementById('impTpl').onclick = () => window.open('/api/expenses/import/template', '_blank');
    document.getElementById('impGo').onclick = async () => {
      const file = document.getElementById('imp_file').files[0];
      if (!file) { toast('Choose a CSV file', 'err'); return; }
      const fd = new FormData(); fd.append('file', file);
      try {
        const r = await upload('/expenses/import', fd);
        document.getElementById('impResult').innerHTML =
          `<div class="alert-box ${r.errors && r.errors.length ? '' : ''}" style="margin-top:10px">
             <strong>${r.imported}</strong> expense rows imported.
             ${r.errors && r.errors.length ? `<br><strong>${r.errors.length} rows skipped:</strong><ul style="margin:6px 0 0 16px;font-size:12px">${r.errors.slice(0, 20).map(e => `<li>${escapeHTML(e)}</li>`).join('')}</ul>${r.errors.length > 20 ? `<div class="muted">…and ${r.errors.length - 20} more</div>` : ''}` : ''}
           </div>`;
        toast(`${r.imported} expenses imported`, 'ok');
        // refresh the underlying data
        rows.splice(0, rows.length, ...(await api('/expenses?' + new URLSearchParams({ fy_id: fy, ...(co !== 'all' ? { company_id: co } : {}) }))));
        renderExpenses();
      } catch (_) {}
    };
  }

  render();
};
