/* 門市售完查詢：肯德基官網線上點餐（自取）各門市的「售完」標記。
   資料來自 Azure 後端 /api/soldout/latest（後端定時抓官網 olo-api，頻率在「分店資料更新」設定）；
   後端還沒有資料時，改用 soldout-data.json（2026-12-19 第一次抓的 200 家快照）。
   優惠券（官網「全國優惠券」分類）從 2026-12-20 起一起抓；舊快照沒有 coupons 時，優惠券頁籤會說明下次抓取後才有。 */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = ts => ts ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts)) : '—';
// 「台北光復餐廳(xxx)」→「台北光復」
export const shortName = n => String(n || '').replace(/餐廳.*/, '').replace(/\(.*/, '');
export const storeLabel = s => `${s.code} ${shortName(s.name)}`;
const cat = c => String(c || '').split('>').pop().replace(/\s/g, '');

// 統計：售完合計、每家平均、幾乎每家都售完的品項（≥ 9 成營業中門市）、售完最多的店。
export function summarize(data) {
  const stores = data.stores || [], items = data.items || [];
  const open = stores.filter(s => !s.closed);
  const total = open.reduce((a, s) => a + (s.n || 0), 0);
  const order = stores.map((_, i) => i).sort((a, b) => (stores[b].n - stores[a].n) || stores[a].code.localeCompare(stores[b].code));
  const base = data.openStores ?? open.length;
  const cOpen = open.filter(s => s.ct);
  const ctotal = cOpen.reduce((a, s) => a + (s.cn || 0), 0);
  return { ctotal, cavg: cOpen.length ? ctotal / cOpen.length : 0, hasCoupons: Array.isArray(data.coupons), total, avg: open.length ? total / open.length : 0, order, open: open.length, closed: stores.length - open.length,
    common: items.filter(it => base && it.n >= base * 0.9), worst: stores[order[0]], maxItems: Math.max(0, ...stores.map(s => s.total || 0)) };
}
// 優惠券：代碼（16219）、名稱、商品代碼（TA9763）都可以搜
export const couponMatches = (c, q) => !q || c.name.includes(q) || String(c.coupon ?? '').includes(q) || c.code.toLowerCase().includes(q.toLowerCase());
export const matches = (it, q) => !q || it.name.includes(q) || it.code.toLowerCase().includes(q.toLowerCase()) || (it.posname || '').includes(q);
export const storeMatches = (s, q, city) => (!city || s.city === city) && (!q || s.code.toLowerCase().includes(q.toLowerCase()) || s.name.includes(q) || (s.area || '').includes(q));

export function createSoldoutPage({ load, view, head, isAlive, fallback = 'soldout-data.json?v=20261219a' }) {
  let data = null, sum = null, sel = 0, mode = 'store', q = '', sq = '', city = '', source = 'live', openItem = null, itemLimit = 30;

  async function show() {
    try { data = await load(); } catch { data = null; }
    if (!data?.stores?.length) {
      const res = await fetch(fallback, { cache: 'no-cache' });
      if (!res.ok) throw new Error('讀不到售完資料（' + res.status + '）');
      data = await res.json(); source = 'file';
    }
    if (!isAlive()) return;
    sum = summarize(data);
    if (mode === 'coupon' && !sum.hasCoupons) mode = 'store';
    sel = sum.order[0] ?? 0;
    head('官網', '門市售完查詢', `官網快照 ${esc(when(data.time))} ・ 自取 ・ ${data.stores.length} 家門市${sum.closed ? `（${sum.closed} 家非餐期或沒抓到）` : ''}${source === 'file' ? ' ・ 第一次匯入的資料' : ''}`);
    render();
  }

  function render() {
    const { stores } = data;
    const w = sum.worst;
    view.innerHTML = `
      <div class="summary">
        <div class="card stat-card"><div class="stat"><p class="stat-label">查詢門市</p><div class="stat-row"><p class="stat-value">${sum.open} 家</p></div><p class="stat-description">全台 ${stores.length} 家有開放線上點餐${sum.closed ? `，${sum.closed} 家沒抓到` : ''}</p></div></div>
        <div class="card stat-card"><div class="stat"><p class="stat-label">售完品項（合計）</p><div class="stat-row"><p class="stat-value">${sum.total.toLocaleString('zh-TW')} 項</p></div><p class="stat-description">平均每家 ${sum.avg.toFixed(1)} 項</p></div></div>
        <div class="card stat-card"><div class="stat"><p class="stat-label">九成以上門市都售完</p><div class="stat-row"><p class="stat-value">${sum.common.length} 項</p></div><p class="stat-description">${esc(sum.common.map(i => i.name).join('、') || '—')}</p></div></div>
        <div class="card stat-card"><div class="stat"><p class="stat-label">優惠券售完（合計）</p><div class="stat-row"><p class="stat-value">${sum.hasCoupons ? sum.ctotal.toLocaleString('zh-TW') + ' 張' : '—'}</p></div><p class="stat-description">${sum.hasCoupons ? `平均每家 ${sum.cavg.toFixed(1)} 張・共 ${data.coupons.length} 張券` : '下一次抓取後才有'}</p></div></div>
        <div class="card stat-card warn"><div class="stat"><p class="stat-label">售完最多</p><div class="stat-row"><p class="stat-value">${w ? esc(storeLabel(w)) : '—'}</p></div><p class="stat-description">${w ? `${w.n} 項${sum.maxItems > w.total ? ` ・ 另有 ${sum.maxItems - w.total} 項該店沒賣` : ''}` : ''}</p></div></div>
      </div>
      <div class="alert alert-warning" role="note"><div class="alert-body"><p class="alert-description">資料來源是肯德基官網線上點餐的「售完」標記，由門市自行設定，不一定等於店內現場庫存。「影響套餐選項」是依元件名稱推測，官網元件本身沒有售完欄位。優惠券的售完也是官網另外標的，不會因為內容餐點售完就自動標售完；門市清單裡沒有的券代表該店或該餐期不提供，不算售完。</p></div></div>
      <div class="card">
        <div class="sec-head"><h2>${{ store: '各門市售完品項', item: '各餐點售完門市', coupon: '各優惠券售完門市' }[mode]}</h2>
          <span class="segmented" role="group" aria-label="檢視"><button type="button" class="segmented-item" data-mode="store" aria-pressed="${mode === 'store'}">依門市</button><button type="button" class="segmented-item" data-mode="item" aria-pressed="${mode === 'item'}">依餐點</button><button type="button" class="segmented-item" data-mode="coupon" aria-pressed="${mode === 'coupon'}">依優惠券</button></span></div>
        <div class="filters"><input class="input" type="search" id="soQ" placeholder="${mode === 'coupon' ? '搜尋優惠券代碼、名稱或商品代碼（TA…）' : mode === 'item' ? '搜尋餐點名稱或代碼' : '搜尋餐點、優惠券名稱或代碼'}" value="${esc(q)}" aria-label="搜尋"></div>
        <div id="soBody"></div>
      </div>`;
    view.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { mode = b.dataset.mode; render(); }));
    view.querySelector('#soQ').addEventListener('input', e => { q = e.target.value.trim(); itemLimit = 30; body(); });
    body();
  }

  function body() {
    const el = view.querySelector('#soBody');
    if (mode === 'store') {
      el.innerHTML = byStore();
      el.querySelector('#soCity').addEventListener('change', e => { city = e.target.value; list(); });
      el.querySelector('#soSq').addEventListener('input', e => { sq = e.target.value.trim(); list(); });
      list(); detail();
    } else {
      el.innerHTML = mode === 'coupon' ? byCoupon() : byItem();
      el.querySelector('#soMore')?.addEventListener('click', () => { itemLimit += 30; body(); });
      el.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { openItem = openItem === b.dataset.open ? null : b.dataset.open; body(); }));
      el.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => { sel = Number(b.dataset.goto); mode = 'store'; city = ''; sq = ''; render(); }));
    }
  }

  function byStore() {
    const cities = [...new Set(data.stores.map(s => s.city))];
    return `<div class="so-grid">
      <div class="so-side">
        <div class="so-side-tools"><select class="select" id="soCity" aria-label="縣市"><option value="">全部縣市</option>${cities.map(c => `<option ${c === city ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
          <input class="input" type="search" id="soSq" placeholder="店號或店名" value="${esc(sq)}" aria-label="搜尋門市"></div>
        <p class="muted" id="soCount"></p>
        <div class="so-stores" id="soStores" role="list"></div>
      </div>
      <div class="so-detail" id="soDetail"></div></div>`;
  }
  function list() {
    const { stores } = data;
    const mx = Math.max(1, ...stores.map(x => x.n));
    const ids = sum.order.filter(i => storeMatches(stores[i], sq, city));
    view.querySelector('#soCount').textContent = `${ids.length} 家 ・ 依售完數排序`;
    const box = view.querySelector('#soStores');
    box.innerHTML = ids.map(i => { const x = stores[i]; return `<button type="button" class="so-store" role="listitem" data-store="${i}" aria-pressed="${i === sel}">
      <span class="so-store-text"><b>${esc(storeLabel(x))}</b><small>${esc(x.city + x.area)}</small>${x.closed ? `<small class="danger-text">${esc(x.closed)}</small>` : `<span class="so-bar"><i style="width:${(x.n / mx * 100).toFixed(1)}%"></i></span>`}</span>
      <span class="badge ${x.closed ? '' : 'badge-danger'}">${x.closed ? '—' : x.n}</span></button>`; }).join('') || '<p class="blank">沒有符合的門市</p>';
    box.querySelectorAll('[data-store]').forEach(b => b.addEventListener('click', () => { sel = Number(b.dataset.store); box.querySelectorAll('[data-store]').forEach(x => x.setAttribute('aria-pressed', x === b)); detail(); }));
  }
  function detail() {
    const s = data.stores[sel];
    const rows = data.items.filter(it => it.stores.includes(sel) && matches(it, q));
    view.querySelector('#soDetail').innerHTML = `
      <h3>${esc(s.code)} ${esc(s.name)}</h3>
      <p class="muted">${esc(s.addr || '')}${s.hours ? ` ・ ${esc(s.hours)}` : ''} ・ ${s.closed ? esc(s.closed) : `線上菜單 ${s.total} 項，售完 ${s.n} 項`}</p>
      ${rows.length ? `<div class="table-wrap"><table class="table table-compact"><thead><tr class="table-row"><th class="table-heading">品類</th><th class="table-heading">代碼</th><th class="table-heading">餐點</th><th class="table-heading num">自取價</th><th class="table-heading">影響套餐選項（元件）</th></tr></thead><tbody>
        ${rows.map(it => `<tr class="table-row"><td class="table-cell"><span class="badge">${esc(cat(it.cat))}</span></td><td class="table-cell mono">${esc(it.code)}</td><td class="table-cell"><b>${esc(it.name)}</b>${it.posname ? `<br><small class="muted">${esc(it.posname)}</small>` : ''}</td><td class="table-cell num">${it.price == null ? '—' : '$' + esc(it.price)}</td><td class="table-cell so-comps">${it.comps.map(c => `<span>${esc(c.code)} ${esc(c.name)}・${c.used} 餐</span>`).join('') || '—'}</td></tr>`).join('')}
      </tbody></table></div>` : `<p class="blank">${s.closed ? '這次沒抓到這家店' : '沒有符合的售完品項'}</p>`}
      ${s.closed ? '' : storeCoupons(s)}`;
  }
  function storeCoupons(s) {
    if (!sum.hasCoupons) return '<h3 class="so-sub">售完優惠券</h3><p class="muted">下一次抓取後才會有優惠券的資料。</p>';
    const rows = data.coupons.filter(c => c.stores.includes(sel) && couponMatches(c, q));
    return `<h3 class="so-sub">售完優惠券 <span class="badge ${s.cn ? 'badge-danger' : ''}">${s.cn ?? 0}</span></h3>
      <p class="muted">這家店這個餐期可用 ${s.ct ?? 0} 張優惠券，售完 ${s.cn ?? 0} 張。</p>
      ${rows.length ? `<div class="table-wrap"><table class="table table-compact"><thead><tr class="table-row"><th class="table-heading">優惠券代碼</th><th class="table-heading">名稱</th><th class="table-heading">商品代碼</th><th class="table-heading num">自取價</th></tr></thead><tbody>
        ${rows.map(c => `<tr class="table-row"><td class="table-cell mono">${esc(c.coupon ?? '—')}</td><td class="table-cell"><b>${esc(c.name)}</b></td><td class="table-cell mono">${esc(c.code)}</td><td class="table-cell num">${c.price == null ? '—' : '$' + esc(c.price)}</td></tr>`).join('')}
      </tbody></table></div>` : `<p class="blank">${s.cn ? '沒有符合搜尋的售完優惠券' : '這家店沒有售完的優惠券'}</p>`}`;
  }

  function byItem() {
    const { stores, items } = data;
    const base = Math.max(1, data.openStores ?? sum.open);
    const all = items.filter(it => matches(it, q));
    const rows = all.slice(0, itemLimit);
    return rows.length ? `<div class="table-wrap"><table class="table table-compact"><thead><tr class="table-row"><th class="table-heading">代碼</th><th class="table-heading">餐點</th><th class="table-heading">品類</th><th class="table-heading">售完門市</th><th class="table-heading"></th></tr></thead><tbody>
      ${rows.map(it => { const open = openItem === it.code; const shown = open ? it.stores : it.stores.slice(0, 4); return `<tr class="table-row"><td class="table-cell mono">${esc(it.code)}</td><td class="table-cell"><b>${esc(it.name)}</b></td><td class="table-cell"><span class="badge">${esc(cat(it.cat))}</span></td>
        <td class="table-cell so-count"><b>${it.n}</b> / ${base} 家<span class="so-bar"><i style="width:${(it.n / base * 100).toFixed(1)}%"></i></span></td>
        <td class="table-cell so-chips">${shown.map(i => `<button type="button" class="chip" data-goto="${i}">${esc(storeLabel(stores[i]))}</button>`).join('')}${it.stores.length > 4 ? `<button type="button" class="btn btn-xs btn-quiet" data-open="${esc(it.code)}">${open ? '收合' : `還有 ${it.stores.length - 4} 家`}</button>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div>${all.length > itemLimit ? `<div class="more"><button type="button" class="btn btn-sm" id="soMore">再顯示 ${Math.min(30, all.length - itemLimit)} 項（共 ${all.length} 項）</button></div>` : ''}` : '<p class="blank">沒有符合的餐點</p>';
  }

  function byCoupon() {
    const { stores } = data;
    if (!sum.hasCoupons) return '<p class="blank">下一次抓取後才會有優惠券的資料。</p>';
    const base = Math.max(1, data.couponStores || sum.open);
    const all = data.coupons.filter(c => couponMatches(c, q) && (q || c.n));
    const rows = all.slice(0, itemLimit);
    const hint = q ? '' : `<p class="muted">只列出有門市售完的 ${all.length} 張；搜尋時會列出全部 ${data.coupons.length} 張，沒有售完的也查得到。</p>`;
    return hint + (rows.length ? `<div class="table-wrap"><table class="table table-compact"><thead><tr class="table-row"><th class="table-heading">優惠券代碼</th><th class="table-heading">名稱</th><th class="table-heading num">自取價</th><th class="table-heading">售完門市</th><th class="table-heading"></th></tr></thead><tbody>
      ${rows.map(c => { const open = openItem === c.code; const shown = open ? c.stores : c.stores.slice(0, 4); return `<tr class="table-row"><td class="table-cell mono">${esc(c.coupon ?? '—')}<br><small class="muted">${esc(c.code)}</small></td><td class="table-cell"><b>${esc(c.name)}</b></td><td class="table-cell num">${c.price == null ? '—' : '$' + esc(c.price)}</td>
        <td class="table-cell so-count">${c.n ? `<b>${c.n}</b> / ${base} 家<span class="so-bar"><i style="width:${(c.n / base * 100).toFixed(1)}%"></i></span>` : '<span class="badge badge-success">沒有門市售完</span>'}</td>
        <td class="table-cell so-chips">${shown.map(i => `<button type="button" class="chip" data-goto="${i}">${esc(storeLabel(stores[i]))}</button>`).join('')}${c.stores.length > 4 ? `<button type="button" class="btn btn-xs btn-quiet" data-open="${esc(c.code)}">${open ? '收合' : `還有 ${c.stores.length - 4} 家`}</button>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div>${all.length > itemLimit ? `<div class="more"><button type="button" class="btn btn-sm" id="soMore">再顯示 ${Math.min(30, all.length - itemLimit)} 張（共 ${all.length} 張）</button></div>` : ''}` : `<p class="blank">${q ? '找不到這張優惠券（可能已下架，或今天沒有門市提供）' : '目前沒有門市售完優惠券'}</p>`);
  }

  return { show };
}
