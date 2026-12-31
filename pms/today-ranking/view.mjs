// 今日營業額排行：只給 2026/12/31 用，選單到 2027/1/2 自動消失（app.js 的 RANKING_ON），之後可整個移除。
import { buildRows, rank, totals } from './model.mjs';

const DAY = '2026-12-31'; // 固定這一天，過了午夜也不會跳到隔天
const NEXT_DAY = '2027-01-01'; // 只取 0 到 2 點的營業額
const CSS = `
h2{margin:0}p{margin:0}
.panel{padding:20px;margin-top:18px}.panel:first-of-type{margin-top:0}
.head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.tools{display:flex;gap:8px;flex-wrap:wrap}
.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}
.card{padding:14px 18px;background:var(--color-surface-inset);box-shadow:none;min-width:0}
.card span{font-size:var(--font-size-secondary);color:var(--color-text-muted)}
.card strong{display:block;font-size:1.7rem;margin:4px 0;font-variant-numeric:tabular-nums;line-height:1.25}
.card small{display:block;color:var(--color-text-muted);line-height:1.6}
.status{padding:10px 14px;margin-top:12px;font-size:var(--font-size-secondary);line-height:1.6}
.modes{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:14px 0 10px}
.modes button{padding-inline:8px}
#search{width:100%}
ol{list-style:none;margin:10px 0 0;padding:0}
li{display:grid;grid-template-columns:2.6rem minmax(0,1fr) auto;gap:10px;align-items:center;padding:11px 4px;border-bottom:1px solid var(--color-line-divider)}
li:last-child{border-bottom:0}
li.cut{border-bottom:2px solid var(--color-line-mark)}
.place{text-align:center;font-variant-numeric:tabular-nums;color:var(--color-text-muted)}
li.top .place{font-size:1.25rem;font-weight:700;color:var(--color-text-strong)}
.store strong{display:block;overflow-wrap:anywhere}
.store small,.money small{color:var(--color-text-muted);font-variant-numeric:tabular-nums}
.money{text-align:right;font-variant-numeric:tabular-nums}
.money strong{display:block;font-size:1.05rem;white-space:nowrap}
li.top .money strong{font-size:1.2rem}
.none{padding:24px;text-align:center;color:var(--color-text-muted)}
@media(max-width:560px){.panel{padding:16px}.card{padding:12px}.card strong{font-size:1.05rem;white-space:nowrap}.tools{width:100%}.tools button{flex:1}}
`;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => Number(v || 0).toLocaleString('zh-TW', { maximumFractionDigits: 0 });
const money = v => 'NT$ ' + num(v);
const clock = iso => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

export async function mount(ctx) {
  const { root, request, setTimeout, clearTimeout } = ctx;
  // 「報表只看所屬店」的帳號只拿得到自己的店，不能寫成全市場。
  const scope = typeof me !== 'undefined' && me.reports_own_stores_only && !me.is_admin ? '所屬門市' : '全市場';
  root.innerHTML = `<style>${CSS}</style>
  <section class="panel">
    <div class="head"><h2>${scope}目前加總</h2><div class="tools"><button id="refresh" class="primary" type="button" hidden title="馬上從 PMS 抓一次營業額和 FA、UE">立即更新</button><button id="reload" type="button" title="重新讀取已存的資料">重新載入</button></div></div>
    <div id="cards" class="cards"></div>
    <div id="status" class="status" role="status" aria-live="polite">載入中…</div>
  </section>
  <section class="panel">
    <h2>門市排行</h2>
    <div class="modes" role="group" aria-label="排名方式"><button type="button" data-mode="sales">純看營業額</button><button type="button" data-mode="total">加上 FA、UE</button></div>
    <input id="search" type="search" placeholder="搜尋店號或店名" aria-label="搜尋店號或店名">
    <ol id="list"></ol>
  </section>`;
  const $ = id => root.getElementById(id);
  let names = new Map(), view = null, next = null, mode = 'sales', timer = null, busy = false;
  const status = (text, error = false) => { $('status').textContent = text; $('status').className = 'status' + (error ? ' error' : ''); };
  try { names = new Map((await (await ctx.fetch('/api/stores')).json()).map(s => [s.code, s.name])); }
  catch { /* 店名只是顯示用，拿不到就只顯示店號 */ }

  function render() {
    for (const b of root.querySelectorAll('[data-mode]')) { b.classList.toggle('primary', b.dataset.mode === mode); b.setAttribute('aria-pressed', String(b.dataset.mode === mode)); }
    if (!view) return;
    const rows = buildRows(view, names, next), t = totals(rows);
    $('cards').innerHTML = `<div class="card"><span>營業額</span><strong>${money(t.sales)}</strong><small>${t.withSales} / ${t.stores} 家有資料${t.late ? `<br>含凌晨 0–2 點 ${num(t.late)}` : ''}</small></div>
      <div class="card"><span>加上 FA、UE</span><strong>${money(t.total)}</strong><small>${t.withDelivery ? `FA ${num(t.fa)}<br>UE ${num(t.ue)}<br>${t.withDelivery} 家有外送資料` : 'FA、UE 今天還沒有資料'}</small></div>`;
    const q = $('search').value.trim().toLowerCase(), ranked = rank(rows, mode);
    const last = ranked.filter(r => r.place && r.place <= 10).at(-1);
    const shown = ranked.filter(r => !q || r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q));
    $('list').innerHTML = shown.map(r => {
      const parts = r.hasDelivery ? `FA ${num(r.fa)} · UE ${num(r.ue)}` : 'FA、UE 尚無資料';
      const sub = mode === 'total' ? `營業額 ${r.hasSales ? num(r.sales) : '—'}<br>${parts}` : `${parts}`;
      return `<li class="${r.place && r.place <= 10 ? 'top' : ''}${!q && r === last && shown.length > 10 ? ' cut' : ''}"><span class="place">${r.place ?? '—'}</span>
        <div class="store"><strong>${esc(r.name || r.code)}</strong><small>${esc(r.code)}${r.cleared ? ' · 已清機' : ''}</small></div>
        <div class="money"><strong>${r.place ? money(r[mode]) : '尚無資料'}</strong><small>${sub}</small></div></li>`;
    }).join('') || '<li class="none" style="display:block">沒有符合的門市。</li>';
  }

  async function load() {
    clearTimeout(timer);
    $('reload').disabled = true;
    try {
      view = await request('/revenue/overview?date=' + DAY);
      next = view.today > DAY ? await request('/revenue/overview?date=' + NEXT_DAY) : null;
      $('refresh').hidden = !view.admin || view.today !== DAY; // 立即更新只抓「今天」，過了午夜就不適用
      render();
      const latest = list => (list || []).map(r => r.fetched_at).filter(Boolean).sort((a, b) => new Date(a) - new Date(b)).at(-1);
      const sales = latest([...view.daily, ...(next?.daily || []).filter(d => new Date(d.fetched_at) < new Date('2027-01-01T02:30:00+08:00'))]), delivery = latest(view.delivery);
      status(`12/31 資料。最近抓取：營業額 ${sales ? clock(sales) : '尚無'}，FA、UE ${delivery ? clock(delivery) : '尚無'}。畫面每 2 分鐘自動更新。`);
    } catch (error) { status('無法載入：' + error.message, true); }
    finally { $('reload').disabled = false; if (!busy) timer = setTimeout(load, 120000); }
  }

  for (const b of root.querySelectorAll('[data-mode]')) b.addEventListener('click', () => { mode = b.dataset.mode; render(); });
  $('search').addEventListener('input', render);
  $('reload').addEventListener('click', load);
  $('refresh').addEventListener('click', async () => {
    const codes = [...view.selected].sort(), results = [];
    if (!codes.length) return;
    clearTimeout(timer); busy = true; $('refresh').disabled = true;
    let problem = '';
    try {
      for (let i = 0; i < codes.length; i += 20) {
        status(`正在從 PMS 更新 ${Math.min(i + 20, codes.length)} / ${codes.length} 家…`);
        results.push(...(await request('/revenue/refresh', { method: 'PUT', body: { stores: codes.slice(i, i + 20) } })).results);
      }
    } catch (error) { problem = '立即更新中斷：' + error.message; }
    busy = false; await load(); $('refresh').disabled = false;
    const failed = results.filter(r => r.status === 'failed').length, noDelivery = results.filter(r => r.deliveryError).length;
    if (problem) status(problem, true);
    else if (failed || noDelivery) status(`更新完成，但${[failed && `${failed} 家營業額`, noDelivery && `${noDelivery} 家外送`].filter(Boolean).join('、')}沒抓到。`, true);
  });
  render();
  await load();
}
