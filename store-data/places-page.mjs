/* 分店資料更新（管理員）：設定 Google Places API 金鑰與更新頻率，後端定時更新「餐廳資料」的電話、評分與評論數（營業時間改由官網每天更新）。
   金鑰只送到 Azure 後端加密保存，畫面上只顯示末 4 碼。 */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LABEL = { 6: '每 6 小時', 12: '每 12 小時', 24: '每天', 72: '每 3 天', 168: '每週', 336: '每兩週', 720: '每 30 天' };
const when = ts => ts ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts)) : '—';
// 每月大約要查幾次「地點詳細資料」（30 天）。
const perMonth = (hours, stores) => Math.round(720 / hours) * stores;

export function createPlacesPage({ call, view, head, isAlive, extra }) {
  let s = null, filter = 'problem';

  async function load() {
    head('管理', '分店資料更新', '用 Google Places API 定時更新「餐廳資料」的電話、評分與評論數；營業時間改由肯德基官網每天更新');
    s = await call('settings');
    if (!isAlive()) return;
    render();
  }
  function resultLine(r) {
    if (!r) return '還沒更新過';
    if (r.fatal) return `<span class="status error">失敗：${esc(r.fatal)}</span>`;
    return `成功 ${r.updated} 間${r.matched ? `（新對應 ${r.matched} 間）` : ''}${r.failed ? `，<span class="danger-text">失敗 ${r.failed} 間</span>` : ''}${r.manual ? '（手動）' : ''}`;
  }
  function render() {
    const n = s.storeCount;
    const places = s.places || [];
    const problems = places.filter(p => p.error || !p.matched);
    const rows = filter === 'problem' ? problems : places;
    view.innerHTML = `
      ${s.ready ? '' : '<div class="alert alert-warning" role="status"><div class="alert-body"><p class="alert-title">後端還沒設定加密金鑰</p><p class="alert-description">Azure Function App 需要 <code>PLACES_KEY_SECRET</code>（或既有的 <code>ONEDRIVE_TOKEN_KEY</code>）才能保存 API 金鑰。</p></div></div>'}
      <div class="card"><h2>設定</h2>
        <form id="pForm" class="stack" style="margin-top:12px;max-width:560px" autocomplete="off">
          <label class="field">Google Places API 金鑰
            <input class="input" id="pKey" type="password" spellcheck="false" autocomplete="off" placeholder="${s.hasKey ? '已設定 ' + esc(s.keyHint || '') + '，要更換才需要輸入' : '貼上 API 金鑰（AIza 開頭）'}">
          </label>
          <p class="muted">在 Google Cloud 主控台啟用「Places API (New)」後建立的金鑰。建議把金鑰的 API 限制設成只能用 Places API (New)。${s.hasKey ? ' <a href="#" id="pClear" class="danger-text">移除金鑰</a>' : ''}</p>
          <label class="field">更新頻率
            <select class="select" id="pInterval">${s.intervals.map(h => `<option value="${h}" ${h === s.interval ? 'selected' : ''}>${LABEL[h] || h + ' 小時'}</option>`).join('')}</select>
          </label>
          <p class="muted" id="pCost"></p>
          <label class="check"><input type="checkbox" role="switch" class="switch" id="pEnabled" ${s.enabled ? 'checked' : ''}> 啟用定時更新</label>
          <div class="row-buttons"><button type="submit" class="btn btn-primary" id="pSave">儲存設定</button><button type="button" class="btn" id="pRun" ${s.hasKey ? '' : 'disabled'}>立即更新一次</button></div>
          <p id="pStatus" class="status" role="status"></p>
        </form>
      </div>
      <div class="summary" style="margin-top:16px">
        <div class="card stat-card"><div class="stat"><p class="stat-label">上次更新</p><div class="stat-row"><p class="stat-value">${when(s.lastRunAt)}</p></div><p class="stat-description">${resultLine(s.lastResult)}</p></div></div>
        <div class="card stat-card"><div class="stat"><p class="stat-label">下次更新</p><div class="stat-row"><p class="stat-value">${s.enabled && s.hasKey ? when(s.nextRunAt && Date.parse(s.nextRunAt) > Date.now() ? s.nextRunAt : Date.now() + 3600000) : '未啟用'}</p></div><p class="stat-description">${s.enabled && s.hasKey ? LABEL[s.interval] || '' : '儲存金鑰並勾選啟用'}</p></div></div>
        <div class="card stat-card"><div class="stat"><p class="stat-label">已對應 Google 地點</p><div class="stat-row"><p class="stat-value">${places.filter(p => p.matched).length} / ${n}</p></div><p class="stat-description">第一次更新時自動對應</p></div></div>
        <div class="card stat-card ${problems.length ? 'warn' : ''}"><div class="stat"><p class="stat-label">需要確認</p><div class="stat-row"><p class="stat-value">${problems.length} 間</p></div><p class="stat-description">找不到或更新失敗</p></div></div>
      </div>
      <div class="card" style="margin-top:16px"><div class="sec-head"><h2>各店狀態</h2>
        <span class="segmented" role="group" aria-label="篩選"><button type="button" class="segmented-item" data-f="problem" aria-pressed="${filter === 'problem'}">需要確認（${problems.length}）</button><button type="button" class="segmented-item" data-f="all" aria-pressed="${filter === 'all'}">全部（${places.length}）</button></span></div>
        ${rows.length ? `<div class="table-wrap"><table class="table table-compact" style="margin-top:8px"><thead><tr class="table-row"><th class="table-heading">店號</th><th class="table-heading">Google 名稱</th><th class="table-heading">評分</th><th class="table-heading">評論數</th><th class="table-heading">今日營業</th><th class="table-heading">最後成功</th><th class="table-heading">狀態</th></tr></thead><tbody>
          ${rows.map(p => { const today = Array.isArray(p.hours) ? p.hours[(new Date().getDay() + 6) % 7] : ''; return `<tr class="table-row"><td class="table-cell">${esc(p.id)}</td><td class="table-cell">${esc(p.name || '—')}</td><td class="table-cell">${p.rating ?? '—'}</td><td class="table-cell">${p.reviews == null ? '—' : Number(p.reviews).toLocaleString('zh-TW')}</td><td class="table-cell">${esc(today || '—')}</td><td class="table-cell">${when(p.updatedAt)}</td><td class="table-cell">${p.error ? `<span class="badge badge-danger">${esc(p.error)}</span>` : '<span class="badge badge-success">正常</span>'}</td></tr>`; }).join('')}
        </tbody></table></div>` : `<p class="blank">${places.length ? '全部正常 ✓' : '還沒更新過。儲存金鑰後按「立即更新一次」。'}</p>`}
      </div>
      <div id="extraSection" class="extra-section"></div>`;
    const cost = () => { const h = Number(view.querySelector('#pInterval').value), c = perMonth(h, n); view.querySelector('#pCost').innerHTML = `${n} 間店 × ${LABEL[h] || h + ' 小時'} ≈ 每月 ${c.toLocaleString('zh-TW')} 次查詢。${c > 1000 ? '<span class="danger-text">超過 Google 每月 1,000 次免費額度，超過的部分會計費。</span>' : '在 Google 每月 1,000 次免費額度內。'}`; };
    cost();
    view.querySelector('#pInterval').addEventListener('change', cost);
    extra?.(view.querySelector('#extraSection'));
    view.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { filter = b.dataset.f; render(); }));
    const status = (t, err) => { const el = view.querySelector('#pStatus'); el.textContent = t; el.className = 'status' + (err ? ' error' : ''); };
    const body = extra => ({ interval: Number(view.querySelector('#pInterval').value), enabled: view.querySelector('#pEnabled').checked, ...extra });
    view.querySelector('#pForm').addEventListener('submit', async e => {
      e.preventDefault();
      const key = view.querySelector('#pKey').value.trim();
      const btn = view.querySelector('#pSave'); btn.disabled = true; status('儲存中…');
      try { await call('settings', 'PUT', body(key ? { apiKey: key } : {})); s = await call('settings'); render(); status('✓ 已儲存'); }
      catch (err) { btn.disabled = false; status('儲存失敗：' + err.message, true); }
    });
    view.querySelector('#pClear')?.addEventListener('click', async e => {
      e.preventDefault();
      try { await call('settings', 'PUT', body({ clearKey: true, enabled: false })); s = await call('settings'); render(); status('✓ 已移除金鑰，定時更新已停用'); }
      catch (err) { status('移除失敗：' + err.message, true); }
    });
    view.querySelector('#pRun').addEventListener('click', async () => {
      const btn = view.querySelector('#pRun'); btn.disabled = true; status(`更新中…（${n} 間店，約 1 分鐘）`);
      try {
        const r = await call('run', 'POST', {});
        s = await call('settings'); if (!isAlive()) return; render();
        status(r.fatal ? 'Google 回傳錯誤：' + r.fatal : `✓ 更新完成：成功 ${r.updated} 間${r.failed ? `，失敗 ${r.failed} 間` : ''}`, !!r.fatal);
      } catch (err) { btn.disabled = false; status('更新失敗：' + err.message, true); }
    });
  }
  return { show: load };
}
