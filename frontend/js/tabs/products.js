// tabs/products.js
window.tab_products = async function (root) {
  if (!hasPerm('perm.manage_products')) {
    root.innerHTML = '<div class="empty"><div class="ico">🔒</div>You do not have permission to manage products.</div>';
    return;
  }
  root.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading products…</div>';
  const [tree, companies] = await Promise.all([api('/products/tree'), api('/companies')]);
  const flatCompanies = companies.flatMap(c => c.is_group ? [c, ...c.children] : [c]).filter(c => !c.is_group);

  function renderTree() {
    let html = '';
    function walk(node, depth) {
      const isPrimary = !node.parent_product_id;
      html += `<div class="tree-node ${isPrimary ? '' : 'sub'}" style="padding-left:${depth * 24}px">
        <div style="display:flex;align-items:center;gap:12px;padding:10px;border:1px solid var(--grey-border);border-radius:8px;margin-bottom:6px;background:#fff">
          <span style="font-size:18px">${isPrimary ? '📁' : '📄'}</span>
          <div style="flex:1">
            <strong>${escapeHTML(node.code)} — ${escapeHTML(node.name)}</strong>
            <span class="muted"> · ${escapeHTML(node.company_code)}</span>
            ${node.is_revenue_account ? '<span class="badge badge-blue">revenue-only</span>' : ''}
            ${node.cost_is_fixed ? '<span class="badge badge-amber">fixed cost</span>' : ''}
            <div class="muted" style="font-size:12px">Direct ${fmtPct(node.direct_cost_pct)} · Indirect ${fmtPct(node.indirect_cost_pct)}${isPrimary ? ' · <strong>primary</strong>' : ' · sub of ' + escapeHTML(node.parent_code || '')}</div>
          </div>
          <div class="row-actions">
            <button class="btn btn-sm" data-edit="${node.id}">✏️ Edit</button>
            ${!isPrimary ? `<button class="btn btn-sm btn-primary" data-promote="${node.id}">⬆️ Promote to primary</button>` : ''}
            ${isPrimary ? `<button class="btn btn-sm" data-demote="${node.id}">⬇️ Demote to sub</button>` : ''}
            <button class="btn btn-sm btn-danger" data-del="${node.id}">🗑</button>
          </div>
        </div>
        ${(node.children || []).forEach(c => walk(c, depth + 1)) || ''}
      </div>`;
    }
    tree.forEach(n => walk(n, 0));
    return html;
  }

  function render() {
    root.innerHTML = `
      <div class="toolbar">
        <div class="alert-box info" style="margin:0;flex:1">Sub-products can be promoted to primary (or demoted) by admins. Cost % changes apply immediately to all budget lines and P&amp;L tables.</div>
        <div class="spacer"></div>
        <button class="btn btn-primary" id="addPrimary">+ Primary product</button>
        <button class="btn" id="addSub">+ Sub product</button>
      </div>
      ${tree.length ? renderTree() : '<div class="empty"><div class="ico">📦</div>No products yet.</div>'}
    `;
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editProduct(+b.dataset.edit));
    root.querySelectorAll('[data-del]').forEach(b => b.onclick = () => delProduct(+b.dataset.del));
    root.querySelectorAll('[data-promote]').forEach(b => b.onclick = () => promote(+b.dataset.promote));
    root.querySelectorAll('[data-demote]').forEach(b => b.onclick = () => demote(+b.dataset.demote));
    root.querySelector('#addPrimary').onclick = () => openProductForm(false);
    root.querySelector('#addSub').onclick = () => openProductForm(true);
  }

  function findProduct(id, nodes = tree) {
    for (const n of nodes) {
      if (n.id === id) return n;
      if (n.children) { const f = findProduct(id, n.children); if (f) return f; }
    }
    return null;
  }

  function openProductForm(asSub, existing = null) {
    const body = `
      <div class="alert-box info" style="margin-bottom:10px">
        ${existing ? 'Edit the product. The code can be changed manually.' :
          'Leave the <strong>Code</strong> field blank to auto-generate it (<code>&lt;CO&gt;-P###</code> for primary, <code>&lt;PARENT&gt;-##</code> for sub). Tick <strong>Create in all companies</strong> to add the same primary product to every active company in one step.'}
      </div>
      <div class="field-row">
        <div class="field">
          <label>${existing ? 'Company' : 'Company / Companies'}</label>
          ${existing
            ? `<select id="pf_company" disabled><option>${escapeHTML(flatCompanies.find(c=>c.id===existing.company_id)?.code||'')} — ${escapeHTML(flatCompanies.find(c=>c.id===existing.company_id)?.name||'')}</option></select>`
            : `<select id="pf_company"><option value="all">🌐 All active companies</option>${flatCompanies.map(c => `<option value="${c.id}">${escapeHTML(c.code)} — ${escapeHTML(c.name)}</option>`).join('')}</select>`}
        </div>
        <div class="field"><label>Code <span class="muted">(blank = auto)</span></label><input id="pf_code" value="${existing?.code || ''}" placeholder="auto-generated"></div>
      </div>
      <div class="field"><label>Name</label><input id="pf_name" value="${existing?.name || ''}"></div>
      <div class="field"><label>Description</label><input id="pf_desc" value="${existing?.description || ''}"></div>
      ${asSub ? `<div class="field"><label>Parent (primary product)</label><select id="pf_parent"><option value="">— select —</select></select></div>` : ''}
      <div class="field-row">
        <div class="field"><label>Direct cost %</label><input type="number" step="0.001" id="pf_direct" value="${existing?.direct_cost_pct ?? 0}"></div>
        <div class="field"><label>Indirect cost %</label><input type="number" step="0.001" id="pf_indirect" value="${existing?.indirect_cost_pct ?? 0}"></div>
      </div>
      <div class="checkbox-row"><input type="checkbox" id="pf_rev" ${existing?.is_revenue_account ? 'checked' : ''}><label for="pf_rev" style="margin:0">Revenue-only account (income with no direct/indirect cost)</label></div>
      <div class="checkbox-row" style="margin-top:8px"><input type="checkbox" id="pf_fixed" ${existing?.cost_is_fixed ? 'checked' : ''}><label for="pf_fixed" style="margin:0">Cost is fixed (revenue grows without raising cost)</label></div>
      <div class="help">When you raise a budget's revenue, the system auto-increases direct/indirect cost in the same proportion — unless this product is revenue-only or fixed-cost.</div>
      <div id="pfCodePreview" class="help" style="margin-top:8px"></div>
    `;
    openModal({
      title: existing ? 'Edit product' : (asSub ? 'Add sub product' : 'Add primary product'),
      bodyHTML: body,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="pfSave">Save</button>`
    });
    // populate parent dropdown based on company (single-company mode only)
    const coSel = document.getElementById('pf_company');
    const parSel = document.getElementById('pf_parent');
    const codePreview = document.getElementById('pfCodePreview');
    async function refreshCodePreview() {
      if (existing || !codePreview) return;
      const codeVal = document.getElementById('pf_code').value.trim();
      if (codeVal) { codePreview.textContent = ''; return; }
      const coVal = coSel.value;
      if (coVal === 'all') { codePreview.innerHTML = 'Codes will be generated per company, e.g. <code>ETEL-P001, EICT-P001, EFIN-P001</code>.'; return; }
      try {
        const r = await api(`/products/next-code?company_id=${coVal}&type=${asSub ? 'sub' : 'primary'}${asSub && parSel ? `&parent_id=${parSel.value}` : ''}`);
        codePreview.innerHTML = `Next code will be <code>${escapeHTML(r.code)}</code>.`;
      } catch (_) { codePreview.textContent = ''; }
    }
    async function fillParents() {
      if (!parSel) return;
      const coId = +coSel.value;
      if (!coId) { parSel.innerHTML = '<option value="">— select a single company first —</option>'; return; }
      const primaries = tree.filter(t => t.company_id === coId && !t.parent_product_id);
      parSel.innerHTML = '<option value="">— select —</option>' + primaries.map(p => `<option value="${p.id}" ${existing?.parent_product_id === p.id ? 'selected' : ''}>${escapeHTML(p.code)} — ${escapeHTML(p.name)}</option>`).join('');
      refreshCodePreview();
    }
    if (existing) coSel.value = existing.company_id;
    if (coSel) { coSel.onchange = asSub ? fillParents : refreshCodePreview; }
    if (parSel) parSel.onchange = refreshCodePreview;
    document.getElementById('pf_code').addEventListener('input', refreshCodePreview);
    fillParents();
    document.getElementById('pfSave').onclick = async () => {
      const coVal = coSel.value;
      const payload = {
        name: document.getElementById('pf_name').value.trim(),
        description: document.getElementById('pf_desc').value.trim(),
        direct_cost_pct: +document.getElementById('pf_direct').value || 0,
        indirect_cost_pct: +document.getElementById('pf_indirect').value || 0,
        is_revenue_account: document.getElementById('pf_rev').checked,
        cost_is_fixed: document.getElementById('pf_fixed').checked
      };
      const codeVal = document.getElementById('pf_code').value.trim();
      if (codeVal) payload.code = codeVal;
      if (asSub && parSel) {
        payload.parent_product_id = +parSel.value || null;
        if (!payload.parent_product_id) { toast('Select a parent product', 'err'); return; }
        payload.company_id = +coVal;   // sub is always single-company (its parent's company)
      } else if (existing) {
        payload.company_id = existing.company_id;
      } else {
        payload.company_ids = coVal === 'all' ? 'all' : [+coVal];
      }
      if (!payload.name) { toast('Name required', 'err'); return; }
      try {
        if (existing) {
          payload.company_id = existing.company_id;
          await api('/products/' + existing.id, { method: 'PUT', body: JSON.stringify(payload) });
        } else {
          await api('/products', { method: 'POST', body: JSON.stringify(payload) });
        }
        toast('Product saved', 'ok');
        closeModal();
        window.tab_products(root);
      } catch (_) {}
    };
  }

  function editProduct(id) {
    const p = findProduct(id);
    if (!p) return;
    // fetch full record
    api('/products').then(all => {
      const full = all.find(x => x.id === id);
      openProductForm(!!p.parent_product_id, full);
    });
  }

  async function delProduct(id) {
    if (!await confirmBox('Deactivate this product? It will be hidden but kept for history.', { danger: true, okText: 'Deactivate' })) return;
    await api('/products/' + id, { method: 'DELETE' });
    toast('Product deactivated', 'ok');
    window.tab_products(root);
  }

  async function promote(id) {
    if (!await confirmBox('Promote this sub-product to a primary product? Its own sub-products will move under the previous parent.', { okText: 'Promote' })) return;
    try { await api(`/products/${id}/promote`, { method: 'POST', body: '{}' }); toast('Promoted to primary', 'ok'); window.tab_products(root); } catch (_) {}
  }

  function demote(id) {
    const p = findProduct(id);
    const primaries = tree.filter(t => t.company_id === p.company_id && !t.parent_product_id && t.id !== id);
    if (!primaries.length) { toast('No primary product available to be the parent', 'err'); return; }
    openModal({
      title: 'Demote to sub-product',
      bodyHTML: `<p>Select the new parent (must be a primary product in <strong>${escapeHTML(p.company_code)}</strong>):</p>
        <div class="field"><label>New parent</label><select id="dm_parent">${primaries.map(pp => `<option value="${pp.id}">${escapeHTML(pp.code)} — ${escapeHTML(pp.name)}</option>`).join('')}</select></div>`,
      footerHTML: `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="dmGo">Demote</button>`
    });
    document.getElementById('dmGo').onclick = async () => {
      try {
        await api(`/products/${id}/demote`, { method: 'POST', body: JSON.stringify({ new_parent_id: +document.getElementById('dm_parent').value }) });
        toast('Demoted to sub-product', 'ok'); closeModal(); window.tab_products(root);
      } catch (_) {}
    };
  }

  render();
};
