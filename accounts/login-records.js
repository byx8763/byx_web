/* 登入紀錄（只有管理員）：每次登入嘗試的帳號、登入管道、IP、成功與否；不存在的帳號以括號表示。可匯出 CSV。 */
(() => {
  let rows = [], loadedRange = '';
  const esc = escapeText;
  const pad = n => String(n).padStart(2, '0');
  const day = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const when = value => { const d = new Date(value); return `${day(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const account = r => r.account_exists ? r.email : `(${r.email})`;
  const channel = r => r.channel === 'azure' ? 'Azure' : 'Supabase';
  const result = r => r.success ? '成功' : '失敗';
  const status = text => { $('loginStatus').textContent = text || ''; };

  function setDefaultRange() {
    const today = new Date(), from = new Date(today); from.setDate(today.getDate() - 6);
    $('loginFrom').value = day(from); $('loginTo').value = day(today);
  }
  async function refresh() {
    const from = $('loginFrom').value, to = $('loginTo').value;
    if (!from || !to || from > to) { status('請選擇正確的日期範圍。'); return; }
    // 以瀏覽器所在時區的整天為範圍，送出 UTC 時間。
    const start = new Date(from + 'T00:00:00'), end = new Date(to + 'T00:00:00'); end.setDate(end.getDate() + 1);
    status('正在載入登入紀錄…');
    try {
      const data = await backend(`/login-events?from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}`);
      rows = data?.events || []; loadedRange = `${from} 至 ${to}`;
      status(data?.truncated ? `只顯示最新 ${rows.length} 筆，請縮小日期範圍。` : data?.azureNote || '');
    } catch (e) { rows = []; status('無法載入登入紀錄：' + e.message); }
    render();
  }
  function filtered() {
    const term = $('loginSearch').value.trim().toLowerCase(), ch = $('loginChannel').value, res = $('loginResult').value;
    return rows.filter(r => (!ch || r.channel === ch) && (!res || (res === 'ok') === r.success) && (!term || `${r.email} ${r.ip || ''}`.toLowerCase().includes(term)));
  }
  function render() {
    const list = filtered();
    $('loginTotal').textContent = list.length;
    $('loginFailed').textContent = list.filter(r => !r.success).length;
    $('loginUnknown').textContent = list.filter(r => !r.account_exists).length;
    $('loginRows').innerHTML = list.map(r => `<tr><td class="nowrap">${esc(when(r.created_at))}</td><td>${r.account_exists ? esc(r.email) : `<span class="unknown-account" title="這個帳號不存在">(${esc(r.email)})</span>`}</td><td>${channel(r)}</td><td class="mono">${esc(r.ip || '—')}</td><td>${r.success ? '<span class="badge badge-sm badge-success">成功</span>' : '<span class="badge badge-sm badge-danger">失敗</span>'}${r.detail ? `<small>${esc(r.detail)}</small>` : ''}</td></tr>`).join('');
    $('loginEmpty').hidden = list.length > 0;
    $('loginExport').disabled = !list.length;
  }
  // CSV 加上 BOM，Excel 打開中文不會變亂碼；以 = + - @ 開頭的值前面加 '，避免被當成公式。
  function exportCsv() {
    const list = filtered();
    const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [['時間', '帳號', '登入管道', 'IP', '結果', '原因'], ...list.map(r => [when(r.created_at), account(r), channel(r), r.ip || '', result(r), r.detail || ''])];
    const blob = new Blob(['﻿' + lines.map(line => line.map(cell).join(',')).join('\r\n')], {type: 'text/csv;charset=utf-8'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob); link.download = `login-records_${$('loginFrom').value}_${$('loginTo').value}.csv`;
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  setDefaultRange();
  window.LoginRecords = { show() { if (!me.is_admin) { showPage('home'); return; } const range = `${$('loginFrom').value} 至 ${$('loginTo').value}`; if (range !== loadedRange) refresh(); else render(); }, reset() { rows = []; loadedRange = ''; setDefaultRange(); } };
  $('loginRefresh').onclick = refresh;
  $('loginFrom').addEventListener('change', refresh); $('loginTo').addEventListener('change', refresh);
  for (const id of ['loginSearch', 'loginChannel', 'loginResult']) $(id).addEventListener('input', render);
  $('loginExport').onclick = exportCsv;
})();
