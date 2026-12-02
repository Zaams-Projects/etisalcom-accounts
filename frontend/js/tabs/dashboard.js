// tabs/dashboard.js
window.tab_dashboard = async function (root) {
  const fy = STATE.selectedFyId;
  if (!fy) { root.innerHTML = '<div class="empty"><div class="ico">⚠️</div>Select a financial year</div>'; return; }

  root.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading dashboard…</div>';

  const [three, shortfall, kpis, pnl] = await Promise.all([
    api('/dashboard/3yr'),
    api(`/dashboard/agent-shortfall?fy_id=${fy}`),
    api(`/dashboard/kpis?fy_id=${fy}`),
    STATE.selectedCompanyId !== 'all'
      ? api(`/dashboard/company-pnl?fy_id=${fy}&company_id=${STATE.selectedCompanyId}`)
      : Promise.resolve(null)
  ]);

  const years = three.years.map(y => y.fy_code);
  const coSeries = three.companies.map(c => ({ label: c.company_code, values: c.years.map(y => y.revenue) }));

  const coRows = three.companies.map(c => {
    const latest = c.years[c.years.length - 1] || {};
    const prev = c.years[c.years.length - 2] || {};
    const growth = prev.revenue ? ((latest.revenue - prev.revenue) / prev.revenue) * 100 : null;
    return { ...c, latest, prev, growth };
  });
  const consol = three.consolidated;
  const consolSelected = consol.find(c => c.fy_id === fy) || consol[consol.length - 1] || {};
  const selIdx = consol.findIndex(c => c.fy_id === fy);
  const consolPrev = (selIdx > 0 ? consol[selIdx - 1] : consol[consol.length - 2]) || {};
  const consolGrowth = consolPrev.revenue ? ((consolSelected.revenue - consolPrev.revenue) / consolPrev.revenue) * 100 : null;
  const selFyCode = consolSelected.fy_code || (STATE.fys.find(f => f.id === fy) || {}).fy_code || '';

  const totTarget = shortfall.reduce((s, a) => s + Number(a.consolidated_target || 0), 0);
  const totAchieved = shortfall.reduce((s, a) => s + Number(a.achieved_to_date || 0), 0);

  // ---- Sales-agent performance chart data (top agents by achievement) ----
  const agentChart = shortfall
    .map(a => ({ name: a.agent_name || a.agent_code, target: +a.consolidated_target || 0, achieved: +a.achieved_to_date || 0 }))
    .sort((a, b) => b.achieved - a.achieved)
    .slice(0, 8);

  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi ${consolSelected.net >= 0 ? 'pos' : 'neg'}">
        <div class="lbl">Group Revenue (${selFyCode})</div>
        <div class="val">${fmtMoney(consolSelected.revenue)}</div>
        <div class="sub">${consolGrowth == null ? 'no prior year' : (consolGrowth >= 0 ? '▲ ' : '▼ ') + fmtPct(consolGrowth) + ' vs ' + (consolPrev.fy_code||'')}</div>
        <div class="accent-bar"></div>
      </div>
      <div class="kpi ${consolSelected.net >= 0 ? 'pos' : 'neg'}">
        <div class="lbl">Group Net (${selFyCode || ''})</div>
        <div class="val">${fmtMoney(consolSelected.net)}</div>
        <div class="sub">Margin ${fmtPct(consolSelected.margin_pct)}</div>
        <div class="accent-bar"></div>
      </div>
      <div class="kpi">
        <div class="lbl">Total Direct Expense</div>
        <div class="val">${fmtMoney(kpis.direct_expense)}</div>
        <div class="sub">Indirect ${fmtMoney(kpis.indirect_expense)}</div>
      </div>
      <div class="kpi ${totAchieved >= totTarget ? 'pos' : 'neg'}">
        <div class="lbl">Agent Target Achievement</div>
        <div class="val">${fmtPct(totTarget ? (totAchieved/totTarget)*100 : 0)}</div>
        <div class="sub">${fmtMoney(totAchieved)} / ${fmtMoney(totTarget)}</div>
      </div>
    </div>

    <div class="grid-3">
      <div class="card">
        <h3>3-Year Group Revenue &amp; Expense <span class="badge badge-primary">${years.join('·')}</span></h3>
        ${groupedBar([
          { label: 'Revenue', values: consol.map(c => c.revenue) },
          { label: 'Expense', values: consol.map(c => c.expense) },
          { label: 'Net', values: consol.map(c => c.net) }
        ], years, { money: true, height: 118 })}
      </div>
      <div class="card">
        <h3>Revenue by Company (3-Year) <span class="badge badge-primary">growth</span></h3>
        ${groupedBar(coSeries, years, { money: true, height: 118 })}
      </div>
      <div class="card">
        <h3>Net Profit Trend <span class="badge badge-primary">3-year</span></h3>
        ${lineChart(consol.map(c => ({ label: c.fy_code, value: c.net })), { money: true, height: 100 })}
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
          ${consol.map((c, i) => {
            const prev = i > 0 ? consol[i-1] : null;
            const g = prev && prev.net ? ((c.net - prev.net) / Math.abs(prev.net)) * 100 : null;
            const m = c.revenue ? (c.net / c.revenue) * 100 : 0;
            return `<div style="flex:1;min-width:80px;padding:5px 7px;background:var(--grey-light);border-radius:6px">
              <div class="muted" style="font-size:10px">${c.fy_code}</div>
              <div style="font-weight:700;font-size:12px">${fmtMoney(c.net)}</div>
              <div style="font-size:10px;margin-top:1px">Margin <strong>${fmtPct(m)}</strong>${g == null ? '' : ` · <span style="color:${g>=0?'var(--green)':'var(--red)'}">${g>=0?'▲':'▼'} ${fmtPct(Math.abs(g))}</span>`}</div>
            </div>`;
          }).join('')}
        </div>
      </div>
    </div>

    <div class="grid-3">
      <div class="card">
        <h3>Revenue Mix by Company <span class="badge badge-primary">${selFyCode || ''}</span></h3>
        ${donutChart(
          three.companies.map(c => ({ label: c.company_code, value: (c.years.find(y => y.fy_id === fy) || c.years[c.years.length-1] || {}).revenue || 0 })),
          { money: true, size: 118, centerLabel: `${selFyCode}|${fmtMoney(consolSelected.revenue).replace(' BHD','').replace(/,/g,'')}` }
        )}
      </div>

      <div class="card">
        <h3>Revenue, Expense &amp; Cost Composition <span class="badge badge-primary">per company · ${selFyCode || ''}</span></h3>
        ${stackedBar(
          three.companies.map(c => {
            const y = c.years.find(yy => yy.fy_id === fy) || c.years[c.years.length-1] || {};
            return { label: c.company_code, segments: [
              { label: 'Net', value: Math.max(0, y.net || 0), color: '#1b873f' },
              { label: 'Direct', value: y.direct_expense || 0, color: '#ff6900' },
              { label: 'Indirect', value: y.indirect_expense || 0, color: '#1A1A1A' }
            ]};
          }),
          { money: true, height: 110 }
        )}
        <div style="display:flex;gap:8px;margin-top:8px">
          <div style="flex:1;padding:6px 8px;background:#fff4ed;border:1px solid #ffd9bf;border-radius:6px">
            <div class="muted" style="font-size:10px">Direct cost</div>
            <div style="font-weight:700;font-size:12px;color:#ff6900">${fmtMoney(kpis.direct_expense)}</div>
            <div style="font-size:10px">${fmtPct(kpis.direct_expense + kpis.indirect_expense ? kpis.direct_expense/(kpis.direct_expense + kpis.indirect_expense)*100 : 0)}</div>
          </div>
          <div style="flex:1;padding:6px 8px;background:#f0f0f0;border:1px solid #d9d9d9;border-radius:6px">
            <div class="muted" style="font-size:10px">Indirect cost</div>
            <div style="font-weight:700;font-size:12px;color:#1A1A1A">${fmtMoney(kpis.indirect_expense)}</div>
            <div style="font-size:10px">${fmtPct(kpis.direct_expense + kpis.indirect_expense ? kpis.indirect_expense/(kpis.direct_expense + kpis.indirect_expense)*100 : 0)}</div>
          </div>
        </div>
        <div class="help" style="margin-top:6px;font-size:10px">Bars stack net profit (green), direct cost (orange) and indirect cost (dark) — total height = revenue. Tiles show the consolidated direct/indirect split.</div>
      </div>

      <div class="card">
        <h3>Sales Agent Performance <span class="badge badge-primary">${selFyCode || ''}</span></h3>
        ${agentChart.length
          ? agentGroupedBar(agentChart, { height: 110 })
          : '<div class="muted" style="padding:20px;text-align:center;font-size:12px">No agent targets for this FY.</div>'}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
          <span style="display:inline-flex;align-items:center;gap:4px;font-size:11px"><span style="width:9px;height:9px;background:#2563eb;border-radius:2px;display:inline-block"></span>Target</span>
          <span style="display:inline-flex;align-items:center;gap:4px;font-size:11px"><span style="width:9px;height:9px;background:#1b873f;border-radius:2px;display:inline-block"></span>Achieved</span>
        </div>
      </div>
    </div>

    <div class="section-title">Company-wise P&amp;L — Consolidated <span class="pill">all companies · grouped by year</span></div>
    <div class="table-wrap">
      <table class="tbl pnl-by-year">
        <thead>
          <tr>
            <th rowspan="2" style="vertical-align:bottom">Company</th>
            ${years.map((y, i) => `<th colspan="3" class="yr-hdr yr-${i}">${y}</th>`).join('')}
            <th rowspan="2" class="num" style="vertical-align:bottom">Growth %</th>
          </tr>
          <tr>
            ${years.map((y, i) => `
              <th class="num yr-${i}">Revenue</th>
              <th class="num yr-${i}">Expense</th>
              <th class="num yr-${i}">Net</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${coRows.map(c => `
            <tr>
              <td><strong>${escapeHTML(c.company_code)}</strong><br><span class="muted">${escapeHTML(c.company_name)}</span></td>
              ${c.years.map((y, i) => `
                <td class="num yr-${i}">${fmtMoney(y.revenue)}</td>
                <td class="num yr-${i}">${fmtMoney(y.expense)}</td>
                <td class="num yr-${i}" style="${y.net<0?'color:var(--red);font-weight:600':''}">${fmtMoney(y.net)}</td>`).join('')}
              <td class="num">${c.growth == null ? '<span class="muted">—</span>' : `<span class="badge ${c.growth>=0?'badge-green':'badge-red'}">${c.growth>=0?'+':''}${fmtPct(c.growth)}</span>`}</td>
            </tr>`).join('')}
          <tr style="font-weight:700">
            <td>🌐 CONSOLIDATED</td>
            ${consol.map((y, i) => `
              <td class="num yr-${i}" style="background:var(--grey-light)">${fmtMoney(y.revenue)}</td>
              <td class="num yr-${i}" style="background:var(--grey-light)">${fmtMoney(y.expense)}</td>
              <td class="num yr-${i}" style="background:var(--grey-light);${y.net<0?'color:var(--red)':''}">${fmtMoney(y.net)}</td>`).join('')}
            <td class="num" style="background:var(--grey-light)">${consolGrowth == null ? '<span class="muted">—</span>' : `<span class="badge ${consolGrowth>=0?'badge-green':'badge-red'}">${consolGrowth>=0?'+':''}${fmtPct(consolGrowth)}</span>`}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="help" style="margin-top:6px;font-size:11px">Columns are grouped by financial year — each year band has its own tinted background so you can read one year's revenue → expense → net in a single glance.</div>

    ${pnl ? `
    <div class="section-title">Product P&amp;L — ${escapeHTML(STATE.companies.find(c=>c.id==STATE.selectedCompanyId)?.name || 'Company')} <span class="pill">${selFyCode||''}</span></div>
    <div class="table-wrap">
      <table class="tbl">
        <thead><tr><th>Product</th><th>Level</th><th class="num">Revenue</th><th class="num">Direct Cost</th><th class="num">Indirect Cost</th><th class="num">Net</th><th class="num">Margin</th></tr></thead>
        <tbody>
          ${pnl.map(p => `
            <tr>
              <td><strong>${escapeHTML(p.product_code)}</strong> ${escapeHTML(p.product_name)}${p.is_revenue_account?' <span class="badge badge-blue">rev-only</span>':''}${p.cost_is_fixed?' <span class="badge badge-amber">fixed cost</span>':''}</td>
              <td>${escapeHTML(p.parent_product_id == null ? 'primary' : 'sub')}</td>
              <td class="num">${fmtMoney(p.revenue)}</td>
              <td class="num">${fmtMoney(p.direct_cost)}</td>
              <td class="num">${fmtMoney(p.indirect_cost)}</td>
              <td class="num" style="${p.net<0?'color:var(--red)':''}">${fmtMoney(p.net)}</td>
              <td class="num">${p.revenue ? fmtPct((p.net/p.revenue)*100) : '—'}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>` : `<div class="alert-box info">Select a specific company (not Consolidated) to see product-level P&amp;L.</div>`}

    <div class="section-title">Sales Agent Targets — Consolidated &amp; Shortfall <span class="pill">${selFyCode||''}</span></div>
    <div class="alert-box ${totAchieved >= totTarget ? '' : 'danger'}">
      ${totAchieved >= totTarget
        ? `✅ Group is <strong>${fmtPct((totAchieved/totTarget)*100)}</strong> of consolidated target (${fmtMoney(totAchieved)} / ${fmtMoney(totTarget)}).`
        : `⚠️ Group is at <strong>${fmtPct((totAchieved/totTarget)*100)}</strong> of consolidated target. Shortfall: <strong>${fmtMoney(totTarget - totAchieved)}</strong>.`}
    </div>
    <div class="table-wrap">
      <table class="tbl">
        <thead><tr><th>Company</th><th>Agent</th><th class="num">Consolidated Target</th><th class="num">Achieved</th><th class="num">Variance</th><th class="num">Achievement %</th><th>Status</th></tr></thead>
        <tbody>
          ${shortfall.map(a => `
            <tr>
              <td>${escapeHTML(a.company_code)}</td>
              <td><strong>${escapeHTML(a.agent_name)}</strong><br><span class="muted">${escapeHTML(a.agent_code)}</span></td>
              <td class="num">${fmtMoney(a.consolidated_target)}</td>
              <td class="num">${fmtMoney(a.achieved_to_date)}</td>
              <td class="num" style="${a.variance<0?'color:var(--red)':''}">${fmtMoney(a.variance)}</td>
              <td class="num">${a.achievement_pct == null ? '—' : `<span class="badge ${a.achievement_pct>=100?'badge-green':'badge-red'}">${fmtPct(a.achievement_pct)}</span>`}</td>
              <td>${a.status === 'profit' ? '<span class="badge badge-green">profit</span>' : '<span class="badge badge-red">shortfall</span>'}</td>
            </tr>`).join('') || `<tr><td colspan="7" class="muted" style="text-align:center;padding:20px">No agent targets for this FY.</td></tr>`}
        </tbody>
      </table>
    </div>
    <div class="help" style="margin-top:12px">Targets are recalculated live: any approved/locked target change reflects immediately here and across all tables.</div>
  `;
};
