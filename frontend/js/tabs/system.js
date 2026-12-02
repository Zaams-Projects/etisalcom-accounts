// tabs/system.js
window.tab_system = async function (root) {
  if (!hasPerm('perm.backup_restore') && !hasPerm('perm.manage_settings')) {
    root.innerHTML = '<div class="empty"><div class="ico">🔒</div>No permission.</div>'; return;
  }
  let view = 'backup';
  function render() {
    root.innerHTML = `
      <div class="toolbar">
        <div class="btn-group" style="display:flex;gap:0;border:1px solid var(--grey-border);border-radius:8px;overflow:hidden">
          <button class="btn vbtn" data-v="backup" style="border:none;border-radius:0;${view==='backup'?'background:var(--orange);color:#fff':''}">Backup &amp; Restore</button>
          <button class="btn vbtn" data-v="notif" style="border:none;border-radius:0;border-left:1px solid var(--grey-border);${view==='notif'?'background:var(--orange);color:#fff':''}">Notifications</button>
          <button class="btn vbtn" data-v="audit" style="border:none;border-radius:0;border-left:1px solid var(--grey-border);${view==='audit'?'background:var(--orange);color:#fff':''}">Audit Log</button>
        </div>
      </div>
      <div id="sysBody"></div>
    `;
    root.querySelectorAll('.vbtn').forEach(b => b.onclick = () => { view = b.dataset.v; render(); });
    if (view === 'backup') renderBackup();
    else if (view === 'notif') renderNotif();
    else renderAudit();
  }

  async function renderBackup() {
    const body = document.getElementById('sysBody');
    body.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading…</div>';
    const list = await api('/system/backups');
    body.innerHTML = `
      <div class="card">
        <h3>Database Backup &amp; Restore <span class="badge badge-primary">mysqldump</span></h3>
        <div class="alert-box info">Backups are gzipped SQL dumps stored on the server. A daily cron also runs automatically (configure schedule in Settings). Restore first takes a safety snapshot.</div>
        <button class="btn btn-primary" id="bkNow">Run backup now</button>
      </div>
      <div class="card">
        <h3>Backup History</h3>
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>File</th><th class="num">Size (MB)</th><th>Status</th><th>By</th><th>When</th><th></th></tr></thead>
            <tbody>
              ${list.map(b => `
                <tr>
                  <td>${escapeHTML(b.file_name)}</td>
                  <td class="num">${b.file_size_mb ?? '—'}</td>
                  <td>${b.status==='success'?'<span class="badge badge-green">success</span>':'<span class="badge badge-red">failed</span>'}</td>
                  <td class="muted">${escapeHTML(b.created_by || 'system')}</td>
                  <td class="muted">${fmtDate(b.created_at)}</td>
                  <td>${b.status==='success' ? `<button class="btn btn-sm btn-danger" data-restore="${escapeHTML(b.file_name)}">Restore</button>` : ''}</td>
                </tr>`).join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:14px">No backups yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById('bkNow').onclick = async () => {
      const btn = document.getElementById('bkNow'); btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Backing up…';
      try { const r = await api('/system/backup', { method: 'POST', body: '{}' }); toast(`Backup ${r.file} (${r.size_mb} MB)`, 'ok'); renderBackup(); }
      catch (_) { btn.disabled = false; btn.innerHTML = 'Run backup now'; }
    };
    body.querySelectorAll('[data-restore]').forEach(b => b.onclick = async () => {
      if (!await confirmBox(`Restore from ${b.dataset.restore}? A safety snapshot will be taken first. This OVERWRITES the current database.`, { danger: true, okText: 'Restore' })) return;
      try { const r = await api('/system/restore', { method: 'POST', body: JSON.stringify({ file_name: b.dataset.restore }) }); toast('Restored. Snapshot: ' + r.pre_restore_snapshot, 'ok'); } catch (_) {}
    });
  }

  async function renderNotif() {
    const body = document.getElementById('sysBody');
    body.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading…</div>';
    const [list, settings] = await Promise.all([api('/system/notifications'), api('/config/settings')]);
    const em = settings['email.enabled']?.value === '1';
    const wa = settings['whatsapp.enabled']?.value === '1';
    const pu = settings['push.enabled']?.value === '1';
    body.innerHTML = `
      <div class="card">
        <h3>Notification Channels <span class="badge badge-primary">configurable</span></h3>
        <div class="grid-3">
          <div><strong>Email</strong> ${em?'<span class="badge badge-green">enabled</span>':'<span class="badge badge-grey">disabled</span>'}</div>
          <div><strong>WhatsApp</strong> ${wa?'<span class="badge badge-green">enabled</span>':'<span class="badge badge-grey">disabled</span>'}</div>
          <div><strong>Push</strong> ${pu?'<span class="badge badge-green">enabled</span>':'<span class="badge badge-grey">disabled</span>'}</div>
        </div>
        <div class="help" style="margin-top:8px">Toggles and credentials live in Configuration → Settings. The server flushes queued notifications every 60 seconds.</div>
        <button class="btn btn-primary" id="flushNow" style="margin-top:10px">Flush queued now</button>
      </div>
      <div class="card">
        <h3>Notification Log</h3>
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>Channel</th><th>Recipient</th><th>Subject</th><th>Template</th><th>Status</th><th>When</th><th>Error</th></tr></thead>
            <tbody>
              ${list.map(n => `
                <tr>
                  <td><span class="badge badge-${n.channel==='email'?'primary':n.channel==='whatsapp'?'green':'blue'}">${escapeHTML(n.channel)}</span></td>
                  <td>${escapeHTML(n.recipient)}</td>
                  <td>${escapeHTML(n.subject || '—')}</td>
                  <td class="muted">${escapeHTML(n.template_code || '—')}</td>
                  <td>${n.status==='sent'?'<span class="badge badge-green">sent</span>':n.status==='failed'?'<span class="badge badge-red">failed</span>':'<span class="badge badge-amber">queued</span>'}</td>
                  <td class="muted">${fmtDate(n.created_at)}</td>
                  <td class="muted" style="max-width:200px;overflow:hidden;text-overflow:ellipsis">${escapeHTML(n.error_message || '')}</td>
                </tr>`).join('') || '<tr><td colspan="7" class="muted" style="text-align:center;padding:14px">None.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById('flushNow').onclick = async () => {
      try { const r = await api('/system/notifications/send', { method: 'POST', body: '{}' }); toast(`Sent ${r.sent} notification(s)`, 'ok'); renderNotif(); } catch (_) {}
    };
  }

  async function renderAudit() {
    const body = document.getElementById('sysBody');
    body.innerHTML = '<div class="empty"><div class="ico">⏳</div>Loading…</div>';
    const list = await api('/system/audit?limit=200');
    body.innerHTML = `
      <div class="card">
        <h3>Audit Log <span class="badge badge-primary">last 200</span></h3>
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>When</th><th>User</th><th>Action</th><th>Entity</th><th>ID</th><th>IP</th><th>Changes</th></tr></thead>
            <tbody>
              ${list.map(a => `
                <tr>
                  <td class="muted">${fmtDate(a.created_at)}</td>
                  <td>${escapeHTML(a.user_email || 'system')}</td>
                  <td><span class="badge badge-${['CREATE','APPROVE','LOCK','BACKUP','UPLOAD','GENERATE','PROMOTE','DEMOTE'].includes(a.action)?'green':['DELETE','REJECT','RESTORE'].includes(a.action)?'red':'primary'}">${escapeHTML(a.action)}</span></td>
                  <td>${escapeHTML(a.entity || '—')}</td>
                  <td class="muted">${escapeHTML(a.entity_id || '—')}</td>
                  <td class="muted">${escapeHTML(a.ip_address || '—')}</td>
                  <td class="muted" style="max-width:280px;overflow:hidden;text-overflow:ellipsis">${escapeHTML(typeof a.changes === 'string' ? a.changes : JSON.stringify(a.changes || {}))}</td>
                </tr>`).join('') || '<tr><td colspan="7" class="muted" style="text-align:center;padding:14px">No audit entries.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  render();
};
