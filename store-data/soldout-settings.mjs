/* 分店資料更新頁的「官網售完與代碼抓取」區塊（管理員）：
   設定抓取頻率、啟用定時抓取、排入「立即抓取」，並列出最近 30 次抓取紀錄。
   後端每 5 分鐘檢查一次，只在 09:00–22:00（台灣時間）定時抓；手動要求不受時段限制。 */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LABEL = { 1: '每 1 小時', 2: '每 2 小時', 3: '每 3 小時', 6: '每 6 小時', 12: '每 12 小時', 24: '每天' };
const when = ts => ts ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts)) : '—';
const secs = (a, b) => a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 1000)) : null;
const dur = s => s == null ? '—' : s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`;

// 一次抓取結果的文字（紀錄表和「上次抓取」共用）。
export function resultText(r) {
  if (!r) return '還沒抓過';
  if (r.fatal) return `失敗：${r.fatal}`;
  const parts = [`${r.ok}/${r.total} 家`, `售完 ${r.soldout} 項`];
  if (r.couponSoldout != null) parts.push(`優惠券售完 ${r.couponSoldout} 張`);
  if (r.closed) parts.push(`非餐期 ${r.closed} 家`);
  if (r.failed) parts.push(`失敗 ${r.failed} 家`);
  return parts.join('，');
}
export function codesText(r) {
  if (!r) return '—';
  const one = (label, x) => !x ? '' : x.error ? `${label}失敗` : x.skipped ? `${label}今天已更新` : `${label} ${x.total}${x.added ? `（新 ${x.added}）` : ''}`;
  return [one('餐點代碼', r.menuCodes), one('優惠券', r.coupons)].filter(Boolean).join('、') || '—';
}

export function createSoldoutSettings({ call, isAlive }) {
  let s = null, err = null, el = null, msg = '', msgErr = false;

  async function load() {
    try { s = await call('settings'); err = null; } catch (e) { err = e.message; }
    if (el && isAlive()) render();
  }
  function mount(target) { el = target; if (s || err) render(); else { el.innerHTML = '<div class="card"><h2>官網售完與代碼抓取</h2><p class="blank">讀取中…</p></div>'; load(); } }

  function render() {
    if (err) { el.innerHTML = `<div class="card"><h2>官網售完與代碼抓取</h2><p class="blank status error">讀取失敗：${esc(err)}</p></div>`; return; }
    const last = s.lastResult;
    el.innerHTML = `
      <div class="card"><h2>官網售完與代碼抓取</h2>
        <p class="muted">定時抓肯德基官網 200 家門市的售完標記（給「門市售完查詢」），同時更新官網餐點代碼；優惠券代碼每天更新一次（給「代碼對照」）。定時抓取只在 ${s.runHours[0]}:00–${s.runHours[1]}:00 進行。</p>
        <form id="soForm" class="stack" style="margin-top:12px;max-width:560px">
          <label class="field">抓取頻率
            <select class="select" id="soInterval">${s.intervals.map(h => `<option value="${h}" ${h === s.interval ? 'selected' : ''}>${LABEL[h] || h + ' 小時'}</option>`).join('')}</select>
          </label>
          <p class="muted">每次約 2,000 次官網查詢，約 1 分鐘內完成。</p>
          <label class="check"><input type="checkbox" role="switch" class="switch" id="soEnabled" ${s.enabled ? 'checked' : ''}> 啟用定時抓取</label>
          <div class="row-buttons"><button type="submit" class="btn btn-primary" id="soSave">儲存設定</button><button type="button" class="btn" id="soRun" ${s.running || s.queued ? 'disabled' : ''}>${s.running ? '抓取中…' : s.queued ? '已排入' : '立即抓取一次'}</button><button type="button" class="btn btn-quiet" id="soReload">重新整理</button></div>
          <p id="soStatus" class="status${msgErr ? ' error' : ''}" role="status">${esc(msg)}</p>
        </form>
      </div>
      <div class="summary">
        <div class="card stat-card"><div class="stat"><p class="stat-label">上次抓取</p><div class="stat-row"><p class="stat-value">${when(s.lastRunAt)}</p></div><p class="stat-description">${esc(resultText(last))}</p></div></div>
        <div class="card stat-card"><div class="stat"><p class="stat-label">下次抓取</p><div class="stat-row"><p class="stat-value">${s.running ? '抓取中' : s.queued ? '5 分鐘內' : s.enabled ? when(s.nextRunAt) : '未啟用'}</p></div><p class="stat-description">${s.enabled ? esc(LABEL[s.interval] || '') : '勾選啟用後儲存'}</p></div></div>
        <div class="card stat-card"><div class="stat"><p class="stat-label">代碼更新</p><div class="stat-row"><p class="stat-value">${last?.menuCodes?.total ?? '—'}</p></div><p class="stat-description">${esc(codesText(last))}</p></div></div>
        <div class="card stat-card ${last?.failed || last?.fatal ? 'warn' : ''}"><div class="stat"><p class="stat-label">上次失敗</p><div class="stat-row"><p class="stat-value">${last?.fatal ? '整批' : (last?.failed ?? 0) + ' 家'}</p></div><p class="stat-description">${last?.errors?.length ? esc(last.errors.slice(0, 3).map(e => e.code).join('、')) : '—'}</p></div></div>
      </div>
      <div class="card"><h2>抓取紀錄</h2><p class="muted">最近 30 次</p>
        ${s.runs.length ? `<div class="table-wrap"><table class="table table-compact" style="margin-top:8px"><thead><tr class="table-row"><th class="table-heading">時間</th><th class="table-heading">方式</th><th class="table-heading">花費</th><th class="table-heading">門市與售完</th><th class="table-heading">代碼</th><th class="table-heading">狀態</th></tr></thead><tbody>
          ${s.runs.map(r => { const x = r.result || {}; const bad = x.fatal || x.failed; return `<tr class="table-row"><td class="table-cell">${when(r.startedAt)}</td><td class="table-cell">${r.manual ? `手動${r.by ? `<br><small class="muted">${esc(r.by)}</small>` : ''}` : '定時'}</td><td class="table-cell">${dur(secs(r.startedAt, r.finishedAt))}</td><td class="table-cell">${esc(resultText(x))}</td><td class="table-cell">${esc(codesText(x))}</td><td class="table-cell">${x.fatal ? '<span class="badge badge-danger">失敗</span>' : bad ? '<span class="badge badge-warning">部分失敗</span>' : '<span class="badge badge-success">正常</span>'}</td></tr>`; }).join('')}
        </tbody></table></div>` : '<p class="blank">還沒有抓取紀錄</p>'}
      </div>`;
    const status = (t, e) => { msg = t; msgErr = !!e; const st = el.querySelector('#soStatus'); st.textContent = t; st.className = 'status' + (e ? ' error' : ''); };
    el.querySelector('#soForm').addEventListener('submit', async e => {
      e.preventDefault();
      const btn = el.querySelector('#soSave'); btn.disabled = true; status('儲存中…');
      try { await call('settings', 'PUT', { interval: Number(el.querySelector('#soInterval').value), enabled: el.querySelector('#soEnabled').checked }); msg = '✓ 已儲存'; msgErr = false; await load(); }
      catch (e2) { btn.disabled = false; status('儲存失敗：' + e2.message, true); }
    });
    el.querySelector('#soRun').addEventListener('click', async () => {
      const btn = el.querySelector('#soRun'); btn.disabled = true; status('排入中…');
      try { await call('run', 'POST', {}); msg = '✓ 已排入，5 分鐘內開始，約 1 分鐘完成。完成後按「重新整理」。'; msgErr = false; await load(); }
      catch (e2) { btn.disabled = false; status('排入失敗：' + e2.message, true); }
    });
    el.querySelector('#soReload').addEventListener('click', () => { msg = ''; load(); });
  }
  return { mount };
}
