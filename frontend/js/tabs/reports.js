// tabs/reports.js — management reports
window.tab_reports = async function (root) {
  if (!hasPerm('perm.view_reports')) {
    root.innerHTML = '<div class="empty"><div class="ico">🔒</div>No permission.</div>'; return;
  }
  const fy = STATE.selectedFyId;
  const co = STATE.selectedCompanyId;
  let report = 'company-summary';

  const REPORTS = [
    { id: 'company-summary',  label: 'Company Summary',     ico: '🏢', desc: 'One-row snapshot per company: revenue, expense, net, margin, target achievement.' },
    { id: 'pl',               label: 'Profit & Loss',       ico: '📑', desc: 'Full P&L: revenue, direct cost, indirect cost, net — by company and product.' },
    { id: 'agent-performance',label: 'Agent Performance',   ico: '👥', desc: 'Target vs achievement per sales agent, with shortfall and consolidated totals.' },
    { id: 'budget-variance',  label: 'Budget vs Actual',    ico: '🎯', desc: 'Approved budget vs actual revenue per product, with variance %.' },
    { id: 'expense-breakdown',label: 'Expense Breakdown',   ico: '🧾', desc: 'Direct vs indirect expense by category.' },
    { id: 'revenue-trend',    label: 'Revenue Trend',       ico: '📈', desc: 'Monthly revenue trend across companies for the year.' }
  ];

  function qs() {
    const p = { fy_id: fy };
    if (co !== 'all') p.company_id = co;
    return new URLSearchParams(p);
  }

  function downloadCSV(filename, rows) {
    if (!rows.length) { toast('Nothing to export', 'err'); return; }
    const headers = Object.keys(rows[0]);
    const csv = [headers.join(','),
      ...rows.map(r => headers.map(h => {
        const v = r[h];
        if (v == null) return '';
        if (typeof v === 'object') return `"${JSON.stringify(v).replace(/"/g, '""')}"`;
        const s = String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(','))
    ].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    toast('CSV downloaded', 'ok');
  }

  function render() {
    root.innerHTML = `
      <div class="toolbar">
        <div class="alert-box info" style="margin:0;flex:1">Management reports. Use the company &amp; financial-year selectors (top right) to scope each report. Reports honour the selected company — leave it on <strong>Consolidated</strong> for group-wide views.</div>
        <div class="spacer"></div>
      </div>
      <div class="grid-3" style="margin-bottom:14px">
        ${REPORTS.map(r => `
          <div class="card report-card ${report===r.id?'active':''}" data-rpt="${r.id}" style="cursor:pointer;${report===r.id?'border-color:var(--orange);box-shadow:0 0 0 2px var(--orange-light)':''}">
            <div style="display:flex;align-items:center;gap:10px">
              <span style="font-size:24px">${r.ico}</span>
              <div><strong>${r.label}</strong><div class="muted" style="font-size:11px;margin-top:2px">${r.desc}</div></div>
            </div>
          </div>`).join('')}
      </div>
      <div id="rptBody"><div class="empty"><div class="ico">⏳</div>Loading ${escapeHTML(REPORTS.find(r=>r.id===report)?.label||'')}…</div></div>
    `;
    root.querySelectorAll('.report-card').forEach(c => c.onclick = () => { report = c.dataset.rpt; render(); });
    loadReport();
  }

  async function loadReport() {
    const body = document.getElementById('rptBody');
    const def = REPORTS.find(r => r.id === report);
    try {
      if (report === 'company-summary') return renderCompanySummary(body);
      if (report === 'pl') return renderPL(body);
      if (report === 'agent-performance') return renderAgentPerf(body);
      if (report === 'budget-variance') return renderBudgetVariance(body);
      if (report === 'expense-breakdown') return renderExpenseBreakdown(body);
      if (report === 'revenue-trend') return renderRevenueTrend(body);
    } catch (e) {
      body.innerHTML = `<div class="empty"><div class="ico">⚠️</div>Failed: ${escapeHTML(e.message)}</div>`;
    }
  }

  function reportHeader(title, onExport) {
    return `<div class="section-title">${escapeHTML(title)} <span class="pill">${escapeHTML(STATE.fys.find(f=>f.id===fy)?.fy_code||'')} · ${co==='all'?'Consolidated':escapeHTML(STATE.companies.find(c=>c.id==co)?.code||'')}</span>
      <button class="btn btn-sm" id="rptExport" style="margin-left:auto">📥 Export CSV</button></div>`;
  }

  async function renderCompanySummary(body) {
    const d = await api('/reports/company-summary?' + qs());
    body.innerHTML = `
      ${reportHeader('Company Summary')}
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Company</th><th class="num">Revenue</th><th class="num">Expense</th><th class="num">Net</th><th class="num">Margin</th><th class="num">Target</th><th class="num">Achievement</th></tr></thead>
        <tbody>
          ${d.companies.map(c => `<tr>
            <td><strong>${escapeHTML(c.company_code)}</strong> ${escapeHTML(c.company_name)}</td>
            <td class="num">${fmtMoney(c.revenue)}</td>
            <td class="num">${fmtMoney(c.expense)}</td>
            <td class="num" style="${c.net<0?'color:var(--red)':''}">${fmtMoney(c.net)}</td>
            <td class="num">${fmtPct(c.margin_pct)}</td>
            <td class="num">${fmtMoney(c.target)}</td>
            <td class="num">${c.target_achievement_pct==null?'—':`<span class="badge ${c.target_achievement_pct>=100?'badge-green':'badge-red'}">${fmtPct(c.target_achievement_pct)}</span>`}</td>
          </tr>`).join('')}
          <tr style="background:var(--grey-light);font-weight:700">
            <td>🌐 CONSOLIDATED</td>
            <td class="num">${fmtMoney(d.consolidated.revenue)}</td>
            <td class="num">${fmtMoney(d.consolidated.expense)}</td>
            <td class="num" style="${d.consolidated.net<0?'color:var(--red)':''}">${fmtMoney(d.consolidated.net)}</td>
            <td class="num">${fmtPct(d.consolidated.margin_pct)}</td>
            <td class="num">${fmtMoney(d.consolidated.target)}</td>
            <td class="num">—</td>
          </tr>
        </tbody>
      </table></div>`;
    document.getElementById('rptExport').onclick = () => downloadCSV('company-summary.csv', d.companies.map(c => ({ company: c.company_code, revenue: c.revenue, expense: c.expense, net: c.net, margin_pct: c.margin_pct, target: c.target, achievement_pct: c.target_achievement_pct })));
  }

  async function renderPL(body) {
    const d = await api('/reports/pl?' + qs());
    let html = reportHeader('Profit & Loss Statement');
    d.companies.forEach(co => {
      html += `<div class="card" style="margin-bottom:12px"><h3>${escapeHTML(co.company_code)} — ${escapeHTML(co.company_name)} <span class="badge badge-primary">${co.products.length} products</span></h3>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Product</th><th>Level</th><th class="num">Revenue</th><th class="num">Direct Cost</th><th class="num">Indirect Cost</th><th class="num">Net</th><th class="num">Margin</th></tr></thead>
          <tbody>
            ${co.products.map(p => `<tr>
              <td><strong>${escapeHTML(p.product_code)}</strong> ${escapeHTML(p.product_name)}</td>
              <td>${escapeHTML(p.level)}</td>
              <td class="num">${fmtMoney(p.revenue)}</td>
              <td class="num">${fmtMoney(p.direct_cost)}</td>
              <td class="num">${fmtMoney(p.indirect_cost)}</td>
              <td class="num" style="${p.net<0?'color:var(--red)':''}">${fmtMoney(p.net)}</td>
              <td class="num">${fmtPct(p.margin_pct)}</td>
            </tr>`).join('')}
            <tr style="background:var(--grey-light);font-weight:700">
              <td colspan="2">TOTAL ${escapeHTML(co.company_code)}</td>
              <td class="num">${fmtMoney(co.revenue)}</td>
              <td class="num">${fmtMoney(co.expense_direct)}</td>
              <td class="num">${fmtMoney(co.expense_indirect)}</td>
              <td class="num" style="${co.net<0?'color:var(--red)':''}">${fmtMoney(co.net)}</td>
              <td class="num">${fmtPct(co.margin_pct)}</td>
            </tr>
          </tbody>
        </table></div></div>`;
    });
    html += `<div class="card" style="background:var(--orange-light);border-color:var(--orange)"><h3>🌐 Consolidated</h3>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th class="num">Revenue</th><th class="num">Direct Cost</th><th class="num">Indirect Cost</th><th class="num">Net Profit</th><th class="num">Net Margin</th></tr></thead>
        <tbody><tr style="font-weight:700">
          <td class="num">${fmtMoney(d.consolidated.revenue)}</td>
          <td class="num">${fmtMoney(d.consolidated.direct_cost)}</td>
          <td class="num">${fmtMoney(d.consolidated.indirect_cost)}</td>
          <td class="num" style="${d.consolidated.net<0?'color:var(--red)':''}">${fmtMoney(d.consolidated.net)}</td>
          <td class="num">${fmtPct(d.consolidated.margin_pct)}</td>
        </tr></tbody>
      </table></div></div>`;
    body.innerHTML = html;
    document.getElementById('rptExport').onclick = () => {
      const rows = [];
      d.companies.forEach(co => co.products.forEach(p => rows.push({ company: co.company_code, product: p.product_code, level: p.level, revenue: p.revenue, direct_cost: p.direct_cost, indirect_cost: p.indirect_cost, net: p.net, margin_pct: p.margin_pct })));
      downloadCSV('profit-and-loss.csv', rows);
    };
  }

  async function renderAgentPerf(body) {
    const d = await api('/reports/agent-performance?' + qs());
    body.innerHTML = `
      ${reportHeader('Sales Agent Performance')}
      <div class="alert-box ${d.consolidated.achievement_pct>=100?'':'danger'}" style="margin-bottom:12px">
        Group achievement: <strong>${fmtPct(d.consolidated.achievement_pct)}</strong> of target —
        ${fmtMoney(d.consolidated.achieved)} achieved vs ${fmtMoney(d.consolidated.target)} target
        (variance ${fmtMoney(d.consolidated.variance)}).
      </div>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Company</th><th>Agent</th><th class="num">Target</th><th class="num">Achieved</th><th class="num">Variance</th><th class="num">Achievement</th><th>Status</th></tr></thead>
        <tbody>
          ${d.agents.map(a => `<tr>
            <td>${escapeHTML(a.company_code)}</td>
            <td><strong>${escapeHTML(a.agent_name)}</strong><br><span class="muted">${escapeHTML(a.agent_code)}</span></td>
            <td class="num">${fmtMoney(a.target)}</td>
            <td class="num">${fmtMoney(a.achieved)}</td>
            <td class="num" style="${a.variance<0?'color:var(--red)':''}">${fmtMoney(a.variance)}</td>
            <td class="num">${a.achievement_pct==null?'—':`<span class="badge ${a.achievement_pct>=100?'badge-green':'badge-red'}">${fmtPct(a.achievement_pct)}</span>`}</td>
            <td>${a.status==='on_track'?'<span class="badge badge-green">on track</span>':'<span class="badge badge-red">shortfall</span>'}</td>
          </tr>`).join('') || '<tr><td colspan="7" class="muted" style="text-align:center;padding:20px">No agents.</td></tr>'}
        </tbody>
      </table></div>`;
    document.getElementById('rptExport').onclick = () => downloadCSV('agent-performance.csv', d.agents.map(a => ({ company: a.company_code, agent: a.agent_name, code: a.agent_code, target: a.target, achieved: a.achieved, variance: a.variance, achievement_pct: a.achievement_pct, status: a.status })));
  }

  async function renderBudgetVariance(body) {
    const d = await api('/reports/budget-variance?' + qs());
    if (!d.length) { body.innerHTML = reportHeader('Budget vs Actual') + '<div class="empty"><div class="ico">🎯</div>No approved budget for this scope.</div>'; return; }
    let html = reportHeader('Budget vs Actual Variance');
    d.forEach(b => {
      html += `<div class="card" style="margin-bottom:12px"><h3>${escapeHTML(b.company_code)} — ${escapeHTML(b.version_label)} <span class="badge ${b.variance_total>=0?'badge-green':'badge-red'}">${b.variance_pct==null?'':fmtPct(b.variance_pct)}</span></h3>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Product</th><th>Level</th><th class="num">Budget</th><th class="num">Actual</th><th class="num">Variance</th><th class="num">Variance %</th></tr></thead>
          <tbody>
            ${b.products.map(p => `<tr>
              <td><strong>${escapeHTML(p.product_code)}</strong> ${escapeHTML(p.product_name)}</td>
              <td>${escapeHTML(p.level)}</td>
              <td class="num">${fmtMoney(p.budget_revenue)}</td>
              <td class="num">${fmtMoney(p.actual_revenue)}</td>
              <td class="num" style="${p.variance<0?'color:var(--red)':''}">${fmtMoney(p.variance)}</td>
              <td class="num">${p.variance_pct==null?'—':`<span class="badge ${p.variance_pct>=0?'badge-green':'badge-red'}">${fmtPct(p.variance_pct)}</span>`}</td>
            </tr>`).join('')}
            <tr style="background:var(--grey-light);font-weight:700">
              <td colspan="2">TOTAL ${escapeHTML(b.company_code)}</td>
              <td class="num">${fmtMoney(b.budget_total)}</td>
              <td class="num">${fmtMoney(b.actual_total)}</td>
              <td class="num" style="${b.variance_total<0?'color:var(--red)':''}">${fmtMoney(b.variance_total)}</td>
              <td class="num">${b.variance_pct==null?'—':fmtPct(b.variance_pct)}</td>
            </tr>
          </tbody>
        </table></div></div>`;
    });
    body.innerHTML = html;
    document.getElementById('rptExport').onclick = () => {
      const rows = [];
      d.forEach(b => b.products.forEach(p => rows.push({ company: b.company_code, product: p.product_code, level: p.level, budget: p.budget_revenue, actual: p.actual_revenue, variance: p.variance, variance_pct: p.variance_pct })));
      downloadCSV('budget-variance.csv', rows);
    };
  }

  async function renderExpenseBreakdown(body) {
    const d = await api('/reports/expense-breakdown?' + qs());
    const dirPct = d.grand_total ? (d.direct_total / d.grand_total * 100) : 0;
    body.innerHTML = `
      ${reportHeader('Expense Breakdown')}
      <div class="grid-2" style="margin-bottom:14px">
        <div class="kpi"><div class="lbl">Direct Cost</div><div class="val" style="color:var(--orange)">${fmtMoney(d.direct_total)}</div><div class="sub">${fmtPct(dirPct)} of total</div></div>
        <div class="kpi"><div class="lbl">Indirect Cost</div><div class="val" style="color:var(--dark)">${fmtMoney(d.indirect_total)}</div><div class="sub">${fmtPct(100-dirPct)} of total</div></div>
      </div>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Category</th><th>Company</th><th>Type</th><th class="num">Amount</th><th class="num">% of Total</th></tr></thead>
        <tbody>
          ${d.categories.map(c => `<tr>
            <td><strong>${escapeHTML(c.code)}</strong> ${escapeHTML(c.name)}</td>
            <td class="muted">${escapeHTML(c.company_code)}</td>
            <td>${c.is_direct?'<span class="badge badge-red">direct</span>':'<span class="badge badge-grey">indirect</span>'}</td>
            <td class="num">${fmtMoney(c.amount)}</td>
            <td class="num">${d.grand_total?fmtPct(c.amount/d.grand_total*100):'—'}</td>
          </tr>`).join('') || '<tr><td colspan="5" class="muted" style="text-align:center;padding:20px">No expenses.</td></tr>'}
          <tr style="background:var(--grey-light);font-weight:700"><td colspan="3">TOTAL</td><td class="num">${fmtMoney(d.grand_total)}</td><td class="num">100%</td></tr>
        </tbody>
      </table></div>`;
    document.getElementById('rptExport').onclick = () => downloadCSV('expense-breakdown.csv', d.categories.map(c => ({ code: c.code, name: c.name, company: c.company_code, is_direct: c.is_direct, amount: c.amount })));
  }

  async function renderRevenueTrend(body) {
    const d = await api('/reports/revenue-trend?' + qs());
    body.innerHTML = `
      ${reportHeader('Monthly Revenue Trend')}
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Month</th>${d.companies.map(c => `<th class="num">${escapeHTML(c)}</th>`).join('')}<th class="num">Total</th></tr></thead>
        <tbody>
          ${d.months.map(m => `<tr>
            <td><strong>${escapeHTML(m.period)}</strong></td>
            ${d.companies.map(c => `<td class="num">${fmtMoney(m.companies[c]||0)}</td>`).join('')}
            <td class="num" style="font-weight:700">${fmtMoney(m.total)}</td>
          </tr>`).join('') || '<tr><td colspan="${d.companies.length+2}" class="muted" style="text-align:center;padding:20px">No revenue.</td></tr>'}
        </tbody>
      </table></div>`;
    document.getElementById('rptExport').onclick = () => downloadCSV('revenue-trend.csv', d.months.map(m => ({ month: m.period, total: m.total, ...m.companies })));
  }

  render();
};
