/* 代碼對照：官網線上點餐的餐點代碼（Fcode）與優惠券 product_code，兩者都等於 POS 的 sku 和官網 /meal/ 網址。
   Azure 後端每次抓官網售完時順便記下看到的餐點代碼，優惠券每天從 KCouper 更新一次（頻率在「分店資料更新」設定）。
   「新增」＝ 7 天內第一次看到（第一次匯入的那批不算）；「沒再出現」＝ 最近一次更新時沒看到（可能下架或改代碼）。 */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = ts => ts ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts)) : '—';
const day = ts => ts ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(new Date(ts)) : '—';
const DAY = 86400000;
const PAGE = 200;
const SAFE = /^[A-Z0-9]{2,12}$/;

// 每筆加上狀態：new（7 天內第一次看到）、gone（最近一次更新沒看到）、expired（優惠券已過期）。
export function tag(rows, latestAt, now = Date.now(), today = new Date(now).toISOString().slice(0, 10)) {
  const latest = latestAt ? Date.parse(latestAt) : 0;
  // 第一次匯入的那一批當作基準，不算新增。
  const base = Math.min(...rows.map(r => Date.parse(r.first)).filter(Number.isFinite));
  return rows.map(r => ({ ...r,
    isNew: !!r.first && Date.parse(r.first) > base + 3600000 && now - Date.parse(r.first) < 7 * DAY,
    gone: !!latest && r.last && Date.parse(r.last) < latest - 3600000,
    expired: !!r.end && r.end < today }));
}
export const find = (r, q) => !q || Object.values(r).some(v => typeof v === 'string' && v.toLowerCase().includes(q.toLowerCase())) || String(r.coupon ?? '').includes(q);

export function createCodesPage({ load, view, head, isAlive }) {
  let d = null, tab = 'menu', q = '', f = 'all', limit = PAGE;

  async function show() {
    head('官網', '代碼對照', '官網餐點代碼與優惠券 product_code（＝ POS sku ＝ 官網 /meal/ 網址）');
    try { d = await load(); }
    catch (e) { if (isAlive()) view.innerHTML = `<div class="card blank">還沒有代碼資料：${esc(e.message)}<br><span class="muted">請管理員在「分店資料更新」啟用官網抓取。</span></div>`; return; }
    if (!isAlive()) return;
    d.menu = tag(d.menu || [], d.menuAt);
    d.coupons = tag(d.coupons || [], d.couponsAt);
    render();
  }

  function render() {
    const m = d.menu, c = d.coupons;
    const n = (list, k) => list.filter(r => r[k]).length;
    view.innerHTML = `
      <div class="summary">
        <div class="card stat-card"><div class="stat"><p class="stat-label">官網餐點代碼</p><div class="stat-row"><p class="stat-value">${m.length}</p></div><p class="stat-description">更新於 ${when(d.menuAt)}</p></div></div>
        <div class="card stat-card"><div class="stat"><p class="stat-label">餐點代碼：新增／沒再出現</p><div class="stat-row"><p class="stat-value">${n(m, 'isNew')} ／ ${n(m, 'gone')}</p></div><p class="stat-description">新增＝7 天內第一次看到（第一次匯入的不算）</p></div></div>
        <div class="card stat-card"><div class="stat"><p class="stat-label">優惠券</p><div class="stat-row"><p class="stat-value">${c.length}</p></div><p class="stat-description">更新於 ${when(d.couponsAt)}</p></div></div>
        <div class="card stat-card ${n(c, 'gone') ? 'warn' : ''}"><div class="stat"><p class="stat-label">優惠券：新增／沒再出現／已過期</p><div class="stat-row"><p class="stat-value">${n(c, 'isNew')} ／ ${n(c, 'gone')} ／ ${n(c, 'expired')}</p></div><p class="stat-description">沒再出現＝最近一次更新時已不在清單</p></div></div>
      </div>
      <div class="card">
        <div class="sec-head"><h2>${tab === 'menu' ? '官網餐點代碼' : '優惠券代碼'}</h2>
          <span class="segmented" role="group" aria-label="代碼種類"><button type="button" class="segmented-item" data-tab="menu" aria-pressed="${tab === 'menu'}">官網餐點（${m.length}）</button><button type="button" class="segmented-item" data-tab="coupons" aria-pressed="${tab === 'coupons'}">優惠券（${c.length}）</button></span></div>
        <div class="filters"><input class="input" type="search" id="cQ" placeholder="${tab === 'menu' ? '搜尋代碼、名稱或 POS 品名' : '搜尋優惠碼、product_code 或名稱'}" value="${esc(q)}" aria-label="搜尋">
          <span class="chips" style="margin:0">${[['all', '全部'], ['new', '新增'], ['gone', '沒再出現'], ...(tab === 'coupons' ? [['expired', '已過期']] : [])].map(([k, l]) => `<button type="button" class="chip" data-f="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}</span></div>
        <div id="cBody"></div>
      </div>`;
    view.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; f = 'all'; limit = PAGE; render(); }));
    view.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { f = b.dataset.f; limit = PAGE; render(); }));
    view.querySelector('#cQ').addEventListener('input', e => { q = e.target.value.trim(); limit = PAGE; table(); });
    table();
  }

  function badges(r) {
    return [r.isNew ? '<span class="badge badge-success">新增</span>' : '', r.gone ? '<span class="badge badge-warning">沒再出現</span>' : '', r.expired ? '<span class="badge">已過期</span>' : ''].join(' ') || '<span class="muted">—</span>';
  }
  const link = code => SAFE.test(code || '') ? `<a class="link" href="https://www.kfcclub.com.tw/meal/${esc(code)}" target="_blank" rel="noopener noreferrer">${esc(code)}</a>` : esc(code);

  function table() {
    const list = (tab === 'menu' ? d.menu : d.coupons).filter(r => find(r, q) && (f === 'all' || (f === 'new' && r.isNew) || (f === 'gone' && r.gone) || (f === 'expired' && r.expired)));
    const rows = list.slice(0, limit);
    const el = view.querySelector('#cBody');
    el.innerHTML = !list.length ? '<p class="blank">沒有符合的代碼</p>' : `<p class="muted">${list.length} 筆</p><div class="table-wrap"><table class="table table-compact"><thead><tr class="table-row">${tab === 'menu'
      ? '<th class="table-heading">代碼</th><th class="table-heading">官網名稱</th><th class="table-heading">分類</th><th class="table-heading num">價格</th><th class="table-heading">POS 品名</th><th class="table-heading">第一次看到</th><th class="table-heading">最後看到</th><th class="table-heading">狀態</th>'
      : '<th class="table-heading">優惠碼</th><th class="table-heading">product_code</th><th class="table-heading">名稱</th><th class="table-heading num">價格</th><th class="table-heading">期間</th><th class="table-heading">第一次看到</th><th class="table-heading">狀態</th>'}</tr></thead><tbody>
      ${rows.map(r => tab === 'menu'
        ? `<tr class="table-row"><td class="table-cell mono">${link(r.code)}</td><td class="table-cell">${esc(r.name)}</td><td class="table-cell"><span class="badge">${esc(r.cat || '—')}</span></td><td class="table-cell num">${r.price == null ? '—' : '$' + esc(r.price)}</td><td class="table-cell">${esc(r.pos || '—')}</td><td class="table-cell">${day(r.first)}</td><td class="table-cell">${when(r.last)}</td><td class="table-cell">${badges(r)}</td></tr>`
        : `<tr class="table-row"><td class="table-cell mono">${esc(r.coupon)}</td><td class="table-cell mono">${link(r.product)}</td><td class="table-cell">${esc(r.name)}</td><td class="table-cell num">${r.price == null ? '—' : '$' + esc(r.price)}</td><td class="table-cell">${esc(r.start || '—')} ～ ${esc(r.end || '—')}</td><td class="table-cell">${day(r.first)}</td><td class="table-cell">${badges(r)}</td></tr>`).join('')}
    </tbody></table></div>${list.length > limit ? `<div class="more"><button type="button" class="btn btn-sm" id="cMore">再顯示 ${Math.min(PAGE, list.length - limit)} 筆</button></div>` : ''}`;
    el.querySelector('#cMore')?.addEventListener('click', () => { limit += PAGE; table(); });
  }
  return { show };
}
