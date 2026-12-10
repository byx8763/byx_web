/* 資料中心：登入、權限檢查、五個頁面（銷售、外送、D365、POS、匯入）與缺漏提醒。
   沿用管理平台的 Supabase 登入（同一個網域共用 localStorage 的 health_public_key 與工作階段）。 */
import { readSheet } from './sheets.mjs?v=20261211';
import { parseAny, dateRange } from './parsers.mjs?v=20261211';

const PROJECT_URL = 'https://jalkhkwnyfwudbnukmdy.supabase.co';
const DEFAULT_STORE = 'TWI214';
const KINDS = [['sales', '銷售資料'], ['delivery', '外送訂單'], ['d365', 'D365'], ['pos', 'POS']];
const KIND_NAME = Object.fromEntries(KINDS);
const IMPORT_KIND = { d365: 'd365', pos: 'pos', sales_daily: 'sales', sales_channel: 'sales', sales_period: 'sales', delivery: 'delivery' };

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => n === null || n === undefined || Number.isNaN(n) ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const money = n => n === null || n === undefined ? '—' : (n < 0 ? '−$' : '$') + fmt(Math.abs(n));
const pctTxt = (x, d = 1) => x === null || x === undefined || !Number.isFinite(x) ? '—' : (x * 100).toFixed(d) + '%';
const signPct = x => !Number.isFinite(x) ? '—' : `<b class="${x >= 0 ? 'up' : 'down'}">${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%</b>`;
const sum = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const wd = d => WD[new Date(d + 'T00:00:00Z').getUTCDay()];
const md = d => d ? d.slice(5).replace('-', '/') : '—';
const slash = d => d ? d.replace(/-/g, '/') : '—';
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const taipeiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const monthStart = d => d.slice(0, 8) + '01';
const hhmm = ts => ts ? ts.slice(11, 16) : '';
const dur = s => { if (s === null || s === undefined) return ''; const a = Math.abs(s); return (s < 0 ? '-' : '') + [Math.floor(a / 3600), Math.floor(a % 3600 / 60), a % 60].map(x => String(x).padStart(2, '0')).join(':'); };
const tsSec = ts => ts ? Date.parse(ts.replace(' ', 'T') + 'Z') / 1000 : null;
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

let client = null, me = null, stores = [], storeNames = {}, nameToStore = {}, coverage = {}, gaps = null;

/* ---------- 登入 ---------- */
function initialize(key) {
  if (!window.supabase) throw new Error('無法載入 Supabase 登入元件');
  let role = ''; try { role = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role || ''; } catch {}
  if (key.startsWith('sb_secret_') || role === 'service_role') throw new Error('請使用公開金鑰，不可使用私密金鑰。');
  client = window.supabase.createClient(PROJECT_URL, key);
}
async function login(email, password) {
  const res = await fetch(`${PROJECT_URL}/functions/v1/admin-login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  let data; try { data = await res.json(); } catch { throw new Error('登入服務回應異常'); }
  if (!res.ok) throw new Error(data.error || '登入失敗');
  initialize(data.key);
  const { error } = await client.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
  if (error) throw error;
  localStorage.setItem('health_public_key', data.key);
}
function showGate(which, status = '') {
  document.body.classList.remove('pending');
  $('app').hidden = true; $('gate').hidden = false;
  $('login').hidden = which !== 'login'; $('denied').hidden = which !== 'denied';
  $('gateStatus').textContent = status;
}
async function start() {
  await new Promise(r => window.supabase ? r() : window.addEventListener('load', r, { once: true }));
  try {
    const key = localStorage.getItem('health_public_key');
    if (key) {
      initialize(key);
      const { data } = await client.auth.getSession();
      if (data.session) { const check = await client.auth.getUser(); if (!check.error) return enter(); await client.auth.signOut({ scope: 'local' }); }
    }
  } catch (e) { $('loginError').textContent = e.message; }
  showGate('login');
}
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault(); $('loginError').textContent = ''; $('loginBtn').disabled = true;
  try { await login($('email').value.trim(), $('password').value); $('password').value = ''; await enter(); }
  catch (err) { $('loginError').textContent = err.message; }
  finally { $('loginBtn').disabled = false; }
});
document.querySelectorAll('[data-logout]').forEach(b => b.addEventListener('click', async () => { try { await client?.auth.signOut(); } catch {} location.reload(); }));

async function enter() {
  const { data: u } = await client.auth.getUser();
  const { data: rows, error } = await client.from('accounts').select('email,display_name,is_admin,pages,disabled').eq('supabase_user_id', u.user.id).limit(1);
  if (error) throw error;
  me = rows?.[0];
  if (!me || me.disabled || !(me.is_admin || (Array.isArray(me.pages) && me.pages.includes('storedata')))) return showGate('denied');
  document.body.classList.remove('pending'); $('gate').hidden = true; $('app').hidden = false;
  const name = me.display_name || me.email || '—';
  $('whoName').textContent = name; $('avatar').textContent = name.slice(0, 1); $('whoRole').textContent = me.is_admin ? '管理員' : '一般帳號';
  document.querySelectorAll('[data-admin]').forEach(el => { el.hidden = !me.is_admin; });
  await loadStores();
  await loadCoverage();
  window.addEventListener('hashchange', route);
  route();
}

/* ---------- 門店與資料涵蓋範圍 ---------- */
async function loadStores() {
  try {
    const list = await (await fetch('../restaurants/stores.json')).json();
    for (const s of list) { storeNames[s.id] = s.name.replace(/餐廳$/, ''); nameToStore[storeNames[s.id]] = s.id; }
  } catch {}
  const { data } = await client.rpc('sd_stores');
  stores = [...new Set([DEFAULT_STORE, ...(data || []).map(r => r.store_code)])].sort();
  const saved = localStorage.getItem('sd_store');
  $('store').innerHTML = byName(stores).map(storeOption).join('');
  $('store').value = stores.includes(saved) ? saved : DEFAULT_STORE;
  $('store').addEventListener('change', async () => { localStorage.setItem('sd_store', $('store').value); await loadCoverage(); setHash(page(), {}); });
}
const store = () => $('store').value;
const nameOf = code => storeNames[code] || code;
const storeLabel = () => nameOf(store());
const byName = list => [...list].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'zh-Hant'));
const storeOption = c => `<option value="${c}" title="${c}">${esc(nameOf(c))}</option>`;
async function loadCoverage() {
  const { data, error } = await client.rpc('sd_coverage', { store: store() });
  coverage = Object.fromEntries(KINDS.map(([k]) => [k, new Set()]));
  if (!error) for (const r of data) coverage[r.kind]?.add(r.biz_date);
  computeGaps(); renderGapAlert();
}
const latest = k => [...coverage[k]].sort().pop() || null;
const earliest = k => [...coverage[k]].sort()[0] || null;
function computeGaps() {
  const firsts = KINDS.map(([k]) => earliest(k)).filter(Boolean);
  const end = addDays(taipeiToday(), -1);
  if (!firsts.length) { gaps = null; return; }
  const startDate = [...firsts].sort().pop();
  const days = startDate <= end ? dateRange(startDate, end) : [];
  const per = Object.fromEntries(KINDS.map(([k]) => [k, days.filter(d => !coverage[k].has(d))]));
  const list = days.filter(d => KINDS.some(([k]) => !coverage[k].has(d))).reverse();
  gaps = { start: startDate, end, per, list, allFour: firsts.length === 4 };
}
function renderGapAlert() {
  const el = $('gapAlert'), badge = $('gapBadge');
  if (!gaps || !gaps.list.length) { el.hidden = true; badge.hidden = true; return; }
  const parts = KINDS.filter(([k]) => gaps.per[k].length).map(([k, n]) => `${n} 缺 ${gaps.per[k].length} 天`);
  const first = gaps.list[gaps.list.length - 1];
  el.innerHTML = `⚠️ <strong>資料缺漏提醒：</strong>${esc(storeLabel())} ${parts.join('、')}（最早從 ${md(first)} 起）。` +
    (me.is_admin ? '<a href="#import" data-gap-link>查看缺漏清單 →</a>' : '<span>請通知管理員匯入。</span>');
  el.hidden = false;
  badge.textContent = gaps.list.length; badge.hidden = !me.is_admin;
  el.querySelector('[data-gap-link]')?.addEventListener('click', () => setTimeout(() => $('gap')?.scrollIntoView({ behavior: 'smooth' }), 300));
}

/* ---------- 路由（篩選條件保留在網址） ---------- */
const page = () => (location.hash.slice(1).split('?')[0] || 'sales');
const params = () => Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''));
function setHash(p, obj, replace = false) {
  const qs = new URLSearchParams(Object.entries(obj).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
  const h = '#' + p + (qs ? '?' + qs : '');
  if (replace) history.replaceState(null, '', h); else if (location.hash !== h) location.hash = h; else route();
}
const patch = (obj, replace = true) => setHash(page(), { ...params(), ...obj }, replace);
const PAGES = { sales: salesPage, delivery: deliveryPage, d365: d365Page, pos: posPage, import: importPage };
let routeToken = 0;
async function route() {
  let p = page();
  if (!PAGES[p] || (p === 'import' && !me.is_admin)) p = 'sales';
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === p));
  const token = ++routeToken;
  $('dateTools').innerHTML = ''; $('view').innerHTML = '<p class="empty">讀取中…</p>';
  try { await PAGES[p](params(), () => token === routeToken); }
  catch (e) { if (token === routeToken) $('view').innerHTML = `<p class="empty status error">讀取失敗：${esc(e.message)}</p>`; }
}
function head(crumb, title, subtitle) { $('crumb').textContent = '資料中心 / ' + crumb; $('title').textContent = title; $('subtitle').innerHTML = subtitle; }
function rangeTools(from, to, single = false) {
  $('dateTools').innerHTML = single ? `<input type="date" id="dFrom" value="${from}">`
    : `<input type="date" id="dFrom" value="${from}"><span class="to">至</span><input type="date" id="dTo" value="${to}">`;
  const go = () => { const f = $('dFrom').value, t = single ? f : $('dTo').value; if (!f || !t) return; patch(single ? { date: f } : { from: f <= t ? f : t, to: f <= t ? t : f }, false); };
  $('dFrom').addEventListener('change', go); $('dTo')?.addEventListener('change', go);
}
function empty(kind) {
  $('view').innerHTML = `<div class="card empty">${esc(storeLabel())} 還沒有${KIND_NAME[kind]}。${me.is_admin ? '<a href="#import">前往匯入 →</a>' : '請管理員匯入資料。'}</div>`;
}
async function fetchAll(make) {
  const out = [];
  for (let i = 0; ; i += 1000) { const { data, error } = await make().range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; }
}
function csv(name, header, rows) {
  const q = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const blob = new Blob(['﻿' + [header, ...rows].map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function bars(values, { title = () => '', cls = () => '', inner = () => '' } = {}) {
  const mx = Math.max(1, ...values);
  return `<div class="chart">${values.map((v, i) => `<i class="${cls(i)}" style="height:${(v / mx * 100).toFixed(2)}%" title="${esc(title(i))}">${inner(i, v)}</i>`).join('')}</div>`;
}
function axis(labels) { const n = labels.length; if (!n) return ''; const idx = [...new Set([0, Math.round((n - 1) / 4), Math.round((n - 1) / 2), Math.round((n - 1) * 3 / 4), n - 1])]; return `<div class="axis">${idx.map(i => `<span>${esc(labels[i])}</span>`).join('')}</div>`; }
function sortable(table, state, onChange) {
  table.querySelectorAll('th[data-sort]').forEach(th => {
    if (th.dataset.sort === state.key) { th.classList.add('sorted'); th.dataset.dir = state.dir === 'asc' ? '▲' : '▼'; }
    th.addEventListener('click', () => { onChange(th.dataset.sort, state.key === th.dataset.sort && state.dir === 'desc' ? 'asc' : 'desc'); });
  });
}

/* ---------- 銷售資料（最終營業額） ---------- */
const PERIOD_NAME = { Breakfast: '早餐', Lunch: '午餐', Tea: '下午茶', Dinner: '晚餐', 'Late Dinner': '宵夜' };
const tidy = s => String(s).replace(/^\d+-/, '');
const COLORS = ['#a32128', '#e08a8f', '#c9a27a', '#6c8f84', '#8a7f7d', '#d9b8b5'];
async function salesPage(p, alive) {
  const last = latest('sales');
  head('銷售資料', '銷售資料', '');
  if (!last) return empty('sales');
  const to = p.to || last, from = p.from || addDays(to, -6);
  rangeTools(from, to);
  const loadFrom = [from, addDays(to, -34), monthStart(to)].sort()[0];
  const s = store();
  const [daily, chan, per] = await Promise.all([
    fetchAll(() => client.from('sd_sales_daily').select('biz_date,weekday,sales,ly_sales,tc,ta').eq('store_code', s).gte('biz_date', loadFrom).lte('biz_date', to).order('biz_date')),
    fetchAll(() => client.from('sd_sales_channel').select('biz_date,channel,sales,tc').eq('store_code', s).gte('biz_date', from).lte('biz_date', to).order('biz_date')),
    fetchAll(() => client.from('sd_sales_period').select('biz_date,period,sales,tc').eq('store_code', s).gte('biz_date', from).lte('biz_date', to).order('biz_date')),
  ]);
  if (!alive()) return;
  const inRange = daily.filter(r => r.biz_date >= from && r.biz_date <= to);
  const sales = sum(inRange, r => r.sales), ly = sum(inRange, r => r.ly_sales), tc = sum(inRange, r => r.tc);
  const mtd = daily.filter(r => r.biz_date >= monthStart(to) && r.biz_date <= to);
  const mSales = sum(mtd, r => r.sales), mLy = sum(mtd, r => r.ly_sales);
  const one = from === to;
  $('subtitle').innerHTML = `${esc(storeLabel())} · 資料範圍 ${slash(earliest('sales'))} – ${slash(last)}（${coverage.sales.size} 天）· <strong>這裡的營業額為最終營業額</strong>`;
  const rangeTxt = one ? `${md(to)}（${wd(to)}）` : `${md(from)} – ${md(to)} · ${inRange.length} 天`;
  const chart = daily.filter(r => r.biz_date > addDays(to, -35));
  const agg = (rows, key) => { const m = new Map(); for (const r of rows) { const g = m.get(r[key]) || { name: r[key], sales: 0, tc: 0 }; g.sales += r.sales || 0; g.tc += r.tc || 0; m.set(r[key], g); } return [...m.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))); };
  const ch = agg(chan, 'channel'), pe = agg(per, 'period');
  const chTot = sum(ch, x => x.sales), peMax = Math.max(1, ...pe.map(x => x.sales));
  const chNames = ch.map(x => x.name);
  const chByDay = {}; for (const r of chan) (chByDay[r.biz_date] ||= {})[r.channel] = r.sales;
  $('view').innerHTML = `
  <div class="summary">
    <div class="metric"><span>營業額</span><strong>${money(sales)}</strong><small>${rangeTxt}</small></div>
    <div class="metric"><span>去年同星期</span><strong>${money(ly)}</strong><small>SSSG ${signPct(ly ? sales / ly - 1 : NaN)}</small></div>
    <div class="metric"><span>來客數 TC</span><strong>${fmt(tc)}</strong><small>張單</small></div>
    <div class="metric"><span>客單價 TA</span><strong>${tc ? money(sales / tc) : '—'}</strong><small>營業額 ÷ TC</small></div>
    <div class="metric"><span>${+to.slice(5, 7)} 月累計</span><strong>${money(mSales)}</strong><small>${mtd.length} 天 · 去年同期 ${signPct(mLy ? mSales / mLy - 1 : NaN)}</small></div>
  </div>
  <div class="card"><div class="sec-head"><div><h2>每日營業額</h2><p class="muted">近 35 天 · 深色為目前選取的日期 · 灰線為去年同星期</p></div></div>
    ${bars(chart.map(r => r.sales || 0), { cls: i => chart[i].biz_date >= from && chart[i].biz_date <= to ? 'we' : '', title: i => `${md(chart[i].biz_date)}（${wd(chart[i].biz_date)}）營業額 ${fmt(chart[i].sales)} · 去年同星期 ${fmt(chart[i].ly_sales)}`, inner: i => chart[i].ly_sales && chart[i].sales ? `<s style="bottom:${(chart[i].ly_sales / chart[i].sales * 100).toFixed(2)}%"></s>` : '' })}
    ${axis(chart.map(r => md(r.biz_date)))}
    <div class="legend"><span><i style="background:#e3a5a8"></i>營業額</span><span><i style="background:#a32128"></i>選取範圍</span><span><i style="background:#8a7f7d;height:2px"></i>去年同星期</span></div></div>
  <div class="grid2 even">
    <div class="card"><h2>依通路</h2><p class="muted">${rangeTxt}</p>
      <div class="bar" style="height:14px;margin:14px 0 6px">${ch.map((x, i) => `<b style="width:${chTot ? x.sales / chTot * 100 : 0}%;background:${COLORS[i % 6]}"></b>`).join('')}</div>
      <div class="table-wrap"><table><thead><tr><th>通路</th><th class="num">營業額</th><th class="num">占比</th><th class="num">TC</th><th class="num">TA</th></tr></thead><tbody>
      ${ch.map((x, i) => `<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${COLORS[i % 6]};margin-right:6px"></i>${esc(tidy(x.name))}</td><td class="num">${fmt(x.sales)}</td><td class="num">${pctTxt(chTot ? x.sales / chTot : NaN)}</td><td class="num">${fmt(x.tc)}</td><td class="num">${x.tc ? fmt(x.sales / x.tc) : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="dim">這段期間沒有通路資料</td></tr>'}
      ${ch.length ? `<tr><td><strong>合計</strong></td><td class="num"><strong>${fmt(chTot)}</strong></td><td class="num">100%</td><td class="num">${fmt(sum(ch, x => x.tc))}</td><td class="num">${sum(ch, x => x.tc) ? fmt(chTot / sum(ch, x => x.tc)) : '—'}</td></tr>` : ''}
      </tbody></table></div></div>
    <div class="card"><h2>依時段</h2><p class="muted">${rangeTxt}</p><div style="margin-top:12px">
      ${pe.map(x => `<div class="prow"><span>${esc(PERIOD_NAME[tidy(x.name)] || tidy(x.name))}</span><div class="bar"><b style="width:${x.sales / peMax * 100}%;background:#a32128"></b></div><span class="num">${fmt(x.sales)}</span><span class="num dim">${fmt(x.tc)} 單</span></div>`).join('') || '<p class="dim">這段期間沒有時段資料</p>'}
    </div></div>
  </div>
  <div class="card"><div class="sec-head"><div><h2>每日明細</h2><p class="muted">三份報表依日期合併顯示，新的在上</p></div><button class="secondary" id="csvBtn">匯出 CSV</button></div>
    <div class="table-wrap" style="margin-top:12px"><table><thead><tr><th>日期</th><th>星期</th><th class="num">營業額</th><th class="num">去年同星期</th><th class="num">SSSG</th><th class="num">TC</th><th class="num">TA</th>${chNames.map(n => `<th class="num">${esc(tidy(n))}</th>`).join('')}</tr></thead><tbody>
    ${[...inRange].reverse().map(r => `<tr><td>${slash(r.biz_date)}</td><td>${wd(r.biz_date)}</td><td class="num"><strong>${fmt(r.sales)}</strong></td><td class="num">${fmt(r.ly_sales)}</td><td class="num">${r.ly_sales ? signPct(r.sales / r.ly_sales - 1) : '—'}</td><td class="num">${fmt(r.tc)}</td><td class="num">${r.tc ? fmt(r.sales / r.tc) : '—'}</td>${chNames.map(n => `<td class="num">${fmt(chByDay[r.biz_date]?.[n])}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div></div>`;
  $('csvBtn').addEventListener('click', () => csv(`銷售資料_${store()}_${from}_${to}.csv`, ['日期', '星期', '營業額', '去年同星期', 'SSSG%', 'TC', 'TA', ...chNames.map(tidy)],
    inRange.map(r => [r.biz_date, wd(r.biz_date), Math.round(r.sales), Math.round(r.ly_sales || 0), r.ly_sales ? ((r.sales / r.ly_sales - 1) * 100).toFixed(1) : '', r.tc, r.tc ? Math.round(r.sales / r.tc) : '', ...chNames.map(n => Math.round(chByDay[r.biz_date]?.[n] || 0))])));
}

/* ---------- 外送訂單（逐筆） ---------- */
const TIME_COLS = [['ordered_at', '落單時間'], ['eta_at', '預計送達時間'], ['orig_eta_at', '原預計送達時間'], ['assigned_at', '指派時間'], ['store_arrival_at', '門市到達時間'], ['departed_at', '外送出發'], ['arrived_at', '到達時間'], ['returned_at', '到店時間']];
const isThird = o => o.dispatch_type === '第三方';
const departGap = o => { const a = tsSec(o.store_arrival_at), b = tsSec(o.departed_at); return a !== null && b !== null ? b - a : o.rider_wait_seconds; };
const over10 = o => !isThird(o) && departGap(o) > 600;
const isLate = o => o.late_seconds > 0;
const isPre = o => { const a = tsSec(o.ordered_at), b = tsSec(o.eta_at); return a !== null && b !== null && b - a > 3600; };
const yn = v => v === 'Y' || v === 'N' ? `<span class="tag ${v === 'Y' ? '' : 'miss'}">${v}</span>` : '<span class="dim">不適用</span>';
async function deliveryPage(p, alive) {
  const last = latest('delivery');
  head('外送訂單', '外送訂單（逐筆）', '');
  if (!last) return empty('delivery');
  const to = p.to || last, from = p.from || monthStart(to);
  rangeTools(from, to);
  const orders = await fetchAll(() => client.from('sd_delivery_orders').select('*').eq('store_code', store()).gte('biz_date', from).lte('biz_date', to).order('ordered_at', { ascending: false }).order('reg_order_id'));
  if (!alive()) return;
  $('subtitle').innerHTML = `${esc(storeLabel())} · ${slash(from)} – ${slash(to)} · ${fmt(orders.length)} 筆 · 不存外送員、顧客電話等個資（詳細地址保留）`;
  if (!orders.length) { $('view').innerHTML = '<div class="card empty">這段期間沒有外送訂單。</div>'; return; }
  const manual = orders.filter(o => !isThird(o)), late = orders.filter(isLate), flagged = orders.filter(over10);
  const rate = k => { const v = orders.filter(o => o[k] === 'Y' || o[k] === 'N'); return { n: v.length, y: v.filter(o => o[k] === 'Y').length }; };
  const d7 = rate('d7'), d25 = rate('d25');
  const settle = sum(orders, o => o.settle_amount);
  const lead = orders.filter(o => !isPre(o) && o.arrived_at).map(o => (tsSec(o.arrived_at) - tsSec(o.ordered_at)) / 60);
  const days = dateRange(from, to), byDay = {}; for (const o of orders) { const d = byDay[o.biz_date] ||= { n: 0, late: 0 }; d.n++; if (isLate(o)) d.late++; }
  const hours = Array.from({ length: 24 }, (_, h) => orders.filter(o => +o.ordered_at.slice(11, 13) === h).length);
  const h0 = hours.findIndex(x => x), h1 = 23 - [...hours].reverse().findIndex(x => x), hs = hours.slice(h0, h1 + 1);
  const pay = {}; for (const o of orders) pay[o.payment || '未填'] = (pay[o.payment || '未填'] || 0) + 1;
  const waits = manual.map(o => o.rider_wait_seconds).filter(v => v !== null);
  const rated = orders.filter(o => o.service_rating || o.speed_rating);
  const avgR = k => { const v = rated.map(o => Number(o[k])).filter(Number.isFinite); return v.length ? (sum(v, x => x) / v.length).toFixed(1) : '—'; };
  $('view').innerHTML = `
  <div class="summary">
    <div class="metric"><span>訂單數</span><strong>${fmt(orders.length)}</strong><small>手動 ${manual.length} · 第三方 ${orders.length - manual.length}</small></div>
    <div class="metric"><span>結算金額</span><strong>${money(settle)}</strong><small>平均 ${money(settle / orders.length)} / 單</small></div>
    <div class="metric"><span>準時率</span><strong>${pctTxt(1 - late.length / orders.length)}</strong><small>遲到 ${late.length} 單${late.length ? ` · 平均晚 ${(sum(late, o => o.late_seconds) / late.length / 60).toFixed(1)} 分` : ''}</small></div>
    <div class="metric"><span>D7 出餐達成率</span><strong>${pctTxt(d7.n ? d7.y / d7.n : NaN)}</strong><small>${d7.y} / ${d7.n} 單（7 分鐘內出餐）</small></div>
    <div class="metric"><span>D25 送達達成率</span><strong>${pctTxt(d25.n ? d25.y / d25.n : NaN)}</strong><small>${d25.y} / ${d25.n} 單（25 分鐘內送達）</small></div>
    <div class="metric ${flagged.length ? 'warn' : ''}"><span>出發 >10 分</span><strong>${flagged.length}</strong><small>非第三方，門市到達到外送出發超過 10 分鐘</small></div>
    <div class="metric"><span>落單到送達</span><strong>${lead.length ? median(lead).toFixed(0) + ' 分' : '—'}</strong><small>中位數 · 不含預約單</small></div>
  </div>
  <div class="grid2">
    <div class="card"><h2>每日訂單與遲到</h2><p class="muted">深色為遲到的單</p>
      ${bars(days.map(d => byDay[d]?.n || 0), { title: i => `${md(days[i])} ${byDay[days[i]]?.n || 0} 單 · 遲到 ${byDay[days[i]]?.late || 0}`, inner: i => byDay[days[i]] ? `<b style="height:${byDay[days[i]].late / byDay[days[i]].n * 100}%"></b>` : '' })}
      ${axis(days.map(md))}</div>
    <div class="card"><h2>落單時段</h2><p class="muted">每小時訂單數</p>
      ${bars(hs, { title: i => `${h0 + i} 點 ${hs[i]} 單` })}${axis(hs.map((_, i) => `${h0 + i} 點`))}
      <div class="dlist" style="margin-top:10px">
        <div><span>付款方式</span><span>${Object.entries(pay).map(([k, v]) => `${esc(k)} ${v}`).join(' · ')}</span></div>
        <div><span>外送員留店時間平均（非第三方）</span><span>${waits.length ? (sum(waits, x => x) / waits.length / 60).toFixed(1) + ' 分' : '—'}</span></div>
        <div><span>顧客評分（有填 ${rated.length} 單）</span><span>服務 ${avgR('service_rating')} · 速度 ${avgR('speed_rating')}</span></div>
      </div></div>
  </div>
  <div class="card"><div class="sec-head"><div><h2>訂單明細</h2><p class="muted" id="oCount"></p></div>
    <div class="tabs" id="oTabs">${[['all', '全部', orders.length], ['late', '遲到', late.length], ['over10', '出發 >10 分', flagged.length], ['third', '第三方', orders.length - manual.length], ['pre', '預約單', orders.filter(isPre).length]].map(([k, n, c]) => `<button type="button" data-tab="${k}">${n}（${c}）</button>`).join('')}</div></div>
    <div class="filters"><input type="search" id="oQ" placeholder="搜尋店內訂單編號，例如 000-6443">
      <select id="oPay"><option value="">全部付款方式</option>${Object.keys(pay).map(k => `<option>${esc(k)}</option>`).join('')}</select>
      <select id="oDis"><option value="">全部派單方式</option>${[...new Set(orders.map(o => o.dispatch_type).filter(Boolean))].map(k => `<option>${esc(k)}</option>`).join('')}</select>
      <button class="secondary" id="csvBtn">匯出 CSV</button></div>
    <div class="table-wrap" id="oTable"></div>
    <p class="muted" style="margin-top:8px">表格可左右捲動 · 時間顯示到分，游標停在上面可看秒數 · 標示 ⚠ 的列是非第三方訂單、門市到達到外送出發超過 10 分鐘</p></div>`;
  const tabTest = { all: () => true, late: isLate, over10, third: isThird, pre: isPre };
  $('oQ').value = p.q || ''; $('oPay').value = p.pay || ''; $('oDis').value = p.dis || '';
  let limit = 200;
  const filtered = () => { const q = params(); const t = tabTest[q.tab] ? q.tab : 'all'; const s = (q.q || '').trim(); return orders.filter(o => tabTest[t](o) && (!s || o.store_order_no.includes(s) || o.reg_order_id.includes(s)) && (!q.pay || (o.payment || '未填') === q.pay) && (!q.dis || o.dispatch_type === q.dis)); };
  const draw = () => {
    const q = params(), rows = filtered(), t = tabTest[q.tab] ? q.tab : 'all';
    document.querySelectorAll('#oTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    $('oCount').textContent = `${slash(from)} – ${slash(to)} · 顯示 ${Math.min(limit, rows.length)} / ${rows.length} 筆`;
    $('oTable').innerHTML = `<table><thead><tr><th>店號</th><th>日期</th><th>店內訂單編號</th><th>派單</th>${TIME_COLS.map(([, n]) => `<th>${n}</th>`).join('')}<th>外送員留店時間</th><th>遲到</th><th>付款</th><th class="num">結算金額</th><th class="num">距離 km</th><th>D7</th><th>D25</th><th>顧客詳細地址</th></tr></thead><tbody>
    ${rows.slice(0, limit).map(o => `<tr class="${over10(o) ? 'flag' : ''}"><td>${esc(o.store_code)}</td><td>${slash(o.biz_date)}</td><td><strong>${esc(o.store_order_no)}</strong></td><td>${isThird(o) ? '<span class="tag cat">第三方</span>' : esc(o.dispatch_type || '')}</td>
      ${TIME_COLS.map(([k]) => `<td title="${esc(o[k] || '')}">${hhmm(o[k]) || '<span class="dim">—</span>'}</td>`).join('')}
      <td>${over10(o) ? `<span class="tag warnt">⚠ ${dur(o.rider_wait_seconds ?? departGap(o))}</span>` : dur(o.rider_wait_seconds)}</td>
      <td>${isLate(o) ? `<span class="tag miss">${dur(o.late_seconds)}</span>` : ''}</td><td>${esc(o.payment || '')}</td><td class="num">${fmt(o.settle_amount)}</td><td class="num">${o.distance_km ?? ''}</td>
      <td>${yn(o.d7)}</td><td>${yn(o.d25)}</td><td>${esc(o.address_detail || '')}</td></tr>`).join('') || '<tr><td colspan="22" class="dim">沒有符合的訂單</td></tr>'}
    </tbody></table>${rows.length > limit ? '<button class="secondary more" id="moreBtn">再顯示 200 筆</button>' : ''}`;
    $('moreBtn')?.addEventListener('click', () => { limit += 200; draw(); });
  };
  $('oTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { limit = 200; patch({ tab: b.dataset.tab === 'all' ? '' : b.dataset.tab }); draw(); } });
  $('oQ').addEventListener('input', () => { limit = 200; patch({ q: $('oQ').value.trim() }); draw(); });
  $('oPay').addEventListener('change', () => { patch({ pay: $('oPay').value }); draw(); });
  $('oDis').addEventListener('change', () => { patch({ dis: $('oDis').value }); draw(); });
  $('csvBtn').addEventListener('click', () => csv(`外送訂單_${store()}_${from}_${to}.csv`,
    ['店號', '日期', '店內訂單編號', '派單', ...TIME_COLS.map(([, n]) => n), '外送員留店時間', '出發>10分', '遲到時間', '付款方式', '配送費', '餐點金額', '結算金額', '距離km', 'D7', 'D25', '顧客詳細地址'],
    filtered().map(o => [o.store_code, o.biz_date, o.store_order_no, o.dispatch_type, ...TIME_COLS.map(([k]) => o[k] || ''), dur(o.rider_wait_seconds), over10(o) ? 'Y' : '', dur(o.late_seconds), o.payment, o.delivery_fee, o.meal_amount, o.settle_amount, o.distance_km, o.d7, o.d25, o.address_detail])));
  draw();
}

/* ---------- D365 原物料進出存 ---------- */
const FLOWS = ['received', 'returned', 'transfer_in', 'transfer_out', 'waste', 'count_diff', 'other', 'usage', 'count_sheet_diff', 'other_diff', 'loss_total'];
const MOVES = [['received', '有進貨'], ['returned', '有退貨'], ['transfer_in', '調撥借入'], ['transfer_out', '調撥借出'], ['waste', '有損耗'], ['count_diff', '有盤盈虧'], ['other', '其他'], ['count_sheet_diff', '盤點單差異'], ['none', '無異動']];
const D365_TABLE = [['category', '類別'], ['sku', '貨號'], ['item_name', '品名'], ['unit', '單位'], ['opening', '期初結存', 1], ['received', '本期進貨', 1], ['returned', '本期退貨', 1], ['transfer_in', '調撥借入', 1], ['transfer_out', '調撥借出', 1], ['waste', '損耗', 1], ['count_diff', '總盤盈虧', 1], ['other', '其他', 1], ['usage', '銷售用量', 1], ['closing', '期末結存', 1], ['stock_days', '庫存天數', 1], ['loss_pct', '損耗率', 1]];
const noMove = r => MOVES.slice(0, 8).every(([k]) => !r[k]);
async function d365Page(p, alive) {
  const last = latest('d365');
  head('D365', '原物料進出存明細', '');
  if (!last) return empty('d365');
  const to = p.to || last, from = p.from || to;
  rangeTools(from, to);
  const raw = await fetchAll(() => client.from('sd_d365_inventory').select('biz_date,sku,item_name,category,subcategory,unit,opening,closing,stock_days,' + FLOWS.join(',')).eq('store_code', store()).gte('biz_date', from).lte('biz_date', to).order('biz_date').order('sku'));
  if (!alive()) return;
  $('subtitle').innerHTML = `${esc(storeLabel())} · 資料範圍 ${slash(earliest('d365'))} – ${slash(last)}（${coverage.d365.size} 天）`;
  const days = new Set(raw.map(r => r.biz_date));
  if (!raw.length) { $('view').innerHTML = '<div class="card empty">這段期間沒有 D365 資料。</div>'; return; }
  const m = new Map();
  for (const r of raw) {
    let a = m.get(r.sku);
    if (!a) { m.set(r.sku, a = { ...r, ...Object.fromEntries(FLOWS.map(k => [k, 0])) }); }
    for (const k of FLOWS) a[k] += r[k] || 0;
    a.closing = r.closing; a.stock_days = r.stock_days; a.item_name = r.item_name;
  }
  const items = [...m.values()];
  for (const a of items) { for (const k of FLOWS) a[k] = Math.round(a[k] * 1e4) / 1e4; a.loss_pct = a.usage ? a.loss_total / a.usage : (a.loss_total ? null : 0); }
  const cats = [...new Set(items.map(r => r.category).filter(Boolean))].sort();
  const units = [...new Set(items.map(r => r.unit).filter(Boolean))].sort();
  $('view').innerHTML = `
  <div class="summary">
    <div class="metric"><span>品項數</span><strong>${items.length}</strong><small>有異動 ${items.filter(r => !noMove(r)).length} 項 · ${days.size} 天</small></div>
    <div class="metric"><span>本期進貨品項</span><strong>${items.filter(r => r.received).length}</strong><small>退貨 ${items.filter(r => r.returned).length} 項・調撥 ${items.filter(r => r.transfer_in || r.transfer_out).length} 項</small></div>
    <div class="metric warn"><span>損耗品項</span><strong>${items.filter(r => r.loss_total).length}</strong><small>損耗＋盤盈虧＋其他不為 0</small></div>
    <div class="metric ${items.some(r => r.closing < 0) ? 'warn' : ''}"><span>期末結存為負</span><strong>${items.filter(r => r.closing < 0).length}</strong><small>為 0：${items.filter(r => !r.closing).length} 項</small></div>
  </div>
  <div class="card"><div class="sec-head"><div><h2>品項明細</h2><p class="muted">${from === to ? md(to) : `${md(from)} – ${md(to)}：期初取第一天、期末取最後一天，其餘加總`} · 可點欄位排序 · 篩選條件會保留在網址，可直接分享</p></div></div>
    <div class="filters"><input type="search" id="fQ" placeholder="搜尋貨號或品名"><button class="secondary" id="fClear">清除篩選</button><button class="secondary" id="csvBtn">匯出 CSV</button></div>
    <div class="adv">
      <label>產品類別<select id="fCat"><option value="">全部類別（${cats.length}）</option>${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label>子類別<select id="fSub"></select></label>
      <label>庫存單位<select id="fUnit"><option value="">全部單位</option>${units.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label>庫存天數<span class="rng"><input id="fDmin" inputmode="decimal" placeholder="0"><em>–</em><input id="fDmax" inputmode="decimal" placeholder="不限"></span></label>
      <label>損耗率 ≥<span class="rng"><input id="fLoss" inputmode="decimal" placeholder="0"><em>%</em></span></label>
      <label>期末結存<select id="fClose"><option value="">全部</option><option value="zero">為 0</option><option value="neg">為負數（異常）</option></select></label>
    </div>
    <div class="chips" id="fMoves"><span class="chl">異動類型</span>${MOVES.map(([k, n]) => `<button type="button" class="chip" data-move="${k}">${n}</button>`).join('')}</div>
    <div class="chips" id="fApplied"></div>
    <div class="table-wrap" id="dTable"></div><p class="muted" id="dCount" style="margin-top:10px"></p></div>`;
  const ids = { q: 'fQ', cat: 'fCat', sub: 'fSub', unit: 'fUnit', dmin: 'fDmin', dmax: 'fDmax', loss: 'fLoss', close: 'fClose' };
  const subs = () => { const c = $('fCat').value; const list = [...new Set(items.filter(r => !c || r.category === c).map(r => r.subcategory).filter(Boolean))].sort(); $('fSub').innerHTML = `<option value="">全部子類別</option>${list.map(s => `<option>${esc(s)}</option>`).join('')}`; };
  const fill = () => { const q = params(); $('fQ').value = q.q || ''; $('fCat').value = q.cat || ''; subs(); for (const k of ['sub', 'unit', 'dmin', 'dmax', 'loss', 'close']) $(ids[k]).value = q[k] || ''; };
  const n = v => v === '' || v === undefined ? null : Number(v);
  const filtered = () => {
    const q = params(), moves = (q.moves || '').split(',').filter(Boolean), s = (q.q || '').trim().toLowerCase();
    const dmin = n(q.dmin), dmax = n(q.dmax), loss = n(q.loss);
    const rows = items.filter(r => (!s || r.sku.toLowerCase().includes(s) || (r.item_name || '').toLowerCase().includes(s))
      && (!q.cat || r.category === q.cat) && (!q.sub || r.subcategory === q.sub) && (!q.unit || r.unit === q.unit)
      && (dmin === null || (r.stock_days ?? 0) >= dmin) && (dmax === null || (r.stock_days ?? 0) <= dmax)
      && (loss === null || Math.abs(r.loss_pct || 0) * 100 >= loss)
      && (!q.close || (q.close === 'zero' ? !r.closing : r.closing < 0))
      && (!moves.length || moves.some(k => k === 'none' ? noMove(r) : r[k])));
    const key = q.sort || 'usage', dir = q.dir || (q.sort ? 'desc' : 'asc');
    const v = r => key === 'loss_pct' ? Math.abs(r.loss_pct || 0) : r[key];
    rows.sort((a, b) => { const x = v(a), y = v(b); const c = typeof x === 'number' || typeof y === 'number' ? (x ?? -Infinity) - (y ?? -Infinity) : String(x ?? '').localeCompare(String(y ?? '')); return dir === 'asc' ? c : -c; });
    return { rows, key, dir, moves };
  };
  const LABEL = { cat: '類別', sub: '子類別', unit: '單位', dmin: '庫存天數 ≥', dmax: '庫存天數 ≤', loss: '損耗率 ≥', close: '期末結存', q: '搜尋' };
  const draw = () => {
    const { rows, key, dir, moves } = filtered(), q = params();
    document.querySelectorAll('#fMoves [data-move]').forEach(b => b.classList.toggle('on', moves.includes(b.dataset.move)));
    const applied = Object.keys(LABEL).filter(k => q[k]).map(k => `<button type="button" class="applied" data-drop="${k}">${LABEL[k]}：${esc(k === 'close' ? (q[k] === 'zero' ? '為 0' : '為負數') : q[k] + (k === 'loss' ? '%' : ''))} ✕</button>`)
      .concat(moves.map(mv => `<button type="button" class="applied" data-dropmove="${mv}">${MOVES.find(x => x[0] === mv)?.[1]} ✕</button>`));
    $('fApplied').innerHTML = applied.length ? '<span class="chl">已套用</span>' + applied.join('') : '';
    $('fApplied').hidden = !applied.length;
    $('dTable').innerHTML = `<table><thead><tr>${D365_TABLE.map(([k, t, isNum]) => `<th data-sort="${k}" class="${isNum ? 'num' : ''}">${t}</th>`).join('')}</tr></thead><tbody>
      ${rows.slice(0, 500).map(r => `<tr><td><span class="tag cat">${esc(r.category || '')}</span></td><td class="dim">${esc(r.sku)}</td><td><strong>${esc(r.item_name || '')}</strong></td><td>${esc(r.unit || '')}</td>
      ${D365_TABLE.slice(4).map(([k]) => { const x = r[k]; if (k === 'loss_pct') return `<td class="num ${x ? 'neg' : ''}">${x ? pctTxt(Math.abs(x)) : '—'}</td>`; return `<td class="num ${x < 0 ? 'neg' : ''}">${x ? fmt(x, 2) : '—'}</td>`; }).join('')}</tr>`).join('') || `<tr><td colspan="${D365_TABLE.length}" class="dim">沒有符合的品項</td></tr>`}
    </tbody></table>`;
    $('dCount').textContent = `顯示 ${Math.min(rows.length, 500)} / ${rows.length} 筆（共 ${items.length} 項）`;
    sortable($('dTable'), { key, dir }, (k, d) => { patch({ sort: k, dir: d }); draw(); });
  };
  fill();
  for (const [k, id] of Object.entries(ids)) $(id).addEventListener(id === 'fQ' || $(id).tagName === 'INPUT' ? 'input' : 'change', () => { const upd = { [k]: $(id).value.trim() }; if (k === 'cat') { upd.sub = ''; subs(); } patch(upd); draw(); });
  $('fMoves').addEventListener('click', e => { const b = e.target.closest('[data-move]'); if (!b) return; const cur = new Set((params().moves || '').split(',').filter(Boolean)); cur.has(b.dataset.move) ? cur.delete(b.dataset.move) : cur.add(b.dataset.move); patch({ moves: [...cur].join(',') }); draw(); });
  $('fApplied').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.drop) patch({ [b.dataset.drop]: '', ...(b.dataset.drop === 'cat' ? { sub: '' } : {}) });
    else patch({ moves: (params().moves || '').split(',').filter(x => x && x !== b.dataset.dropmove).join(',') });
    fill(); draw();
  });
  $('fClear').addEventListener('click', () => { setHash('d365', { from: params().from, to: params().to }, true); fill(); draw(); });
  $('csvBtn').addEventListener('click', () => csv(`D365_${store()}_${from}_${to}.csv`, ['類別', '子類別', ...D365_TABLE.slice(1).map(x => x[1])],
    filtered().rows.map(r => [r.category, r.subcategory, ...D365_TABLE.slice(1).map(([k]) => k === 'loss_pct' ? (r[k] === null ? '' : (r[k] * 100).toFixed(2) + '%') : r[k])])));
  draw();
}

/* ---------- POS 點購明細 ---------- */
async function posPage(p, alive) {
  const last = latest('pos');
  head('POS', '點購明細', '');
  if (!last) return empty('pos');
  const date = p.date || last;
  rangeTools(date, date, true);
  const [{ data: dayRows, error }, series] = await Promise.all([
    client.from('sd_pos_daily').select('*').eq('store_code', store()).eq('biz_date', date).limit(1),
    fetchAll(() => client.from('sd_pos_daily').select('biz_date,total_sales').eq('store_code', store()).gt('biz_date', addDays(date, -63)).lte('biz_date', date).order('biz_date')),
  ]);
  if (error) throw error;
  if (!alive()) return;
  $('subtitle').innerHTML = `${esc(storeLabel())} · 資料範圍 ${slash(earliest('pos'))} – ${slash(last)}（${coverage.pos.size} 天）`;
  const d = dayRows?.[0];
  if (!d) { $('view').innerHTML = `<div class="card empty">${slash(date)} 沒有 POS 資料。</div>`; return; }
  const chTot = (d.dine_amt || 0) + (d.take_amt || 0) + (d.deliv_amt || 0);
  const vals = series.map(r => r.total_sales || 0);
  const mx = series.reduce((a, r) => !a || r.total_sales > a.total_sales ? r : a, null), mn = series.reduce((a, r) => !a || r.total_sales < a.total_sales ? r : a, null);
  const disc = [...(d.discounts || [])].sort((a, b) => a.amount - b.amount);
  const groups = (d.groups || []).map(g => g.group).filter(Boolean);
  $('view').innerHTML = `
  <div class="summary">
    <div class="metric"><span>POS 報表金額</span><strong>${money(d.total_sales)}</strong><small>${md(date)}（${wd(date)}）· 稅額 ${money(d.tax)} · 非最終營業額</small></div>
    <div class="metric"><span>內用</span><strong>${money(d.dine_amt)}</strong><small>${fmt(d.dine_qty)} 件 · ${pctTxt(chTot ? d.dine_amt / chTot : NaN)}</small></div>
    <div class="metric"><span>外帶 / 自取</span><strong>${money(d.take_amt)}</strong><small>${fmt(d.take_qty)} 件 · ${pctTxt(chTot ? d.take_amt / chTot : NaN)}</small></div>
    <div class="metric"><span>外送</span><strong>${money(d.deliv_amt)}</strong><small>${fmt(d.deliv_qty)} 件 · ${pctTxt(chTot ? d.deliv_amt / chTot : NaN)}</small></div>
  </div>
  <div class="grid2">
    <div class="card"><h2>每日 POS 報表金額</h2><p class="muted">近 63 天 · 深色為週五、週六 · 最終營業額請看「銷售資料」</p>
      ${bars(vals, { cls: i => [5, 6].includes(new Date(series[i].biz_date + 'T00:00:00Z').getUTCDay()) ? 'we' : '', title: i => `${md(series[i].biz_date)}（${wd(series[i].biz_date)}）${fmt(vals[i])}` })}
      ${axis(series.map(r => md(r.biz_date)))}
      <div class="summary" style="margin-top:14px"><div><span class="muted">平均</span><strong style="display:block">${money(sum(vals, x => x) / vals.length)}</strong></div><div><span class="muted">最高 ${md(mx.biz_date)}</span><strong style="display:block">${money(mx.total_sales)}</strong></div><div><span class="muted">最低 ${md(mn.biz_date)}</span><strong style="display:block">${money(mn.total_sales)}</strong></div></div></div>
    <div class="card"><h2>折扣明細</h2><p class="muted">${md(date)} · 合計 ${money(sum(disc, x => x.amount))}</p><div class="dlist" style="margin-top:8px">
      ${disc.map(x => `<div><span>${esc(x.name)}</span><span class="neg">${fmt(x.amount)}</span></div>`).join('') || '<p class="dim">沒有折扣</p>'}</div></div>
  </div>
  <div class="card"><div class="sec-head"><div><h2>商品明細</h2><p class="muted">${md(date)} · 共 ${(d.items || []).length} 個 SKU</p></div><div class="tabs" id="pTabs"><button type="button" data-tab="">商品</button><button type="button" data-tab="group">品類小計</button></div></div>
    <div class="filters"><input type="search" id="pQ" placeholder="搜尋 SKU 或商品名稱"><select id="pGroup"><option value="">全部品類</option>${groups.map(g => `<option>${esc(g)}</option>`).join('')}</select><button class="secondary" id="csvBtn">匯出 CSV</button></div>
    <div class="table-wrap" id="pTable"></div></div>`;
  let pLimit = 150;
  const COLS = [['dq', '內用 數量'], ['da', '內用 金額'], ['tq', '外帶 數量'], ['ta', '外帶 金額'], ['lq', '外送 數量'], ['la', '外送 金額']];
  const filtered = () => { const q = params(), s = (q.q || '').trim().toLowerCase(); return (d.items || []).filter(it => (!q.group || it.group === q.group) && (!s || it.sku.toLowerCase().includes(s) || (it.name || '').toLowerCase().includes(s))).sort((a, b) => (b.da + b.ta + b.la) - (a.da + a.ta + a.la)); };
  const draw = () => {
    const q = params(), byGroup = q.tab === 'group';
    document.querySelectorAll('#pTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === (q.tab || '')));
    $('pQ').disabled = byGroup;
    if (byGroup) {
      const gs = (d.groups || []).filter(g => !q.group || g.group === q.group);
      $('pTable').innerHTML = `<table><thead><tr><th>品類</th>${COLS.map(([, n]) => `<th class="num">${n}</th>`).join('')}<th class="num">金額合計</th></tr></thead><tbody>${gs.map(g => `<tr><td><strong>${esc(g.group || '未分類')}</strong></td>${COLS.map(([k]) => `<td class="num">${fmt(g[k])}</td>`).join('')}<td class="num"><strong>${fmt(g.da + g.ta + g.la)}</strong></td></tr>`).join('')}</tbody></table>`;
      return;
    }
    const rows = filtered();
    $('pMore')?.remove();
    $('pTable').innerHTML = `<table><thead><tr><th>品類</th><th>SKU</th><th>商品名稱</th><th class="num">單價</th>${COLS.map(([, n]) => `<th class="num">${n}</th>`).join('')}</tr></thead><tbody>
      ${rows.slice(0, pLimit).map(it => `<tr><td><span class="tag cat">${esc(it.group || '')}</span></td><td class="dim">${esc(it.sku)}</td><td><strong>${esc(it.name)}</strong>${it.mod ? ` <span class="dim">${esc(it.mod)}</span>` : ''}</td><td class="num">${fmt(it.price)}</td>${COLS.map(([k]) => `<td class="num ${it[k] < 0 ? 'neg' : ''}">${it[k] ? fmt(it[k]) : '—'}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="10" class="dim">沒有符合的商品</td></tr>'}
    </tbody></table>${rows.length > pLimit ? `<button class="secondary more" id="pMore">再顯示 150 筆（目前 ${pLimit} / ${rows.length}）</button>` : ''}`;
    $('pMore')?.addEventListener('click', () => { pLimit += 150; draw(); });
  };
  $('pQ').value = p.q || ''; $('pGroup').value = p.group || '';
  $('pTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { patch({ tab: b.dataset.tab }); draw(); } });
  $('pQ').addEventListener('input', () => { pLimit = 150; patch({ q: $('pQ').value.trim() }); draw(); });
  $('pGroup').addEventListener('change', () => { patch({ group: $('pGroup').value }); draw(); });
  $('csvBtn').addEventListener('click', () => params().tab === 'group'
    ? csv(`POS品類_${store()}_${date}.csv`, ['品類', ...COLS.map(c => c[1])], (d.groups || []).map(g => [g.group, ...COLS.map(([k]) => g[k])]))
    : csv(`POS商品_${store()}_${date}.csv`, ['品類', 'SKU', '商品名稱', '選項', '單價', ...COLS.map(c => c[1])], filtered().map(it => [it.group, it.sku, it.name, it.mod, it.price, ...COLS.map(([k]) => it[k])])));
  draw();
}

/* ---------- 匯入資料（管理員） ---------- */
const ZONES = [
  { id: 'd365', title: 'D365 原物料進出存', note: '.xlsx・日期取自檔案內「開始日期／結束日期」，兩者必須是同一天，否則略過（不看檔名）', kinds: ['d365'] },
  { id: 'pos', title: 'POS 點購明細', note: '.XLS（R1003 報表）・日期取自檔案內「Date:」那一行（不看檔名）', kinds: ['pos'] },
  { id: 'sales', title: '銷售資料（最終營業額）', note: '三份匯出報表（每日營業額、依通路、依時段），可一次全選。系統依表頭自動辨識，日期取自每一列的 DATE。<b>覆蓋更新</b>：檔案涵蓋的日期會整天換成新資料。上傳後會先詢問要匯入到哪間店。', kinds: ['sales_daily', 'sales_channel', 'sales_period'] },
  { id: 'delivery', title: '外送訂單（逐筆）', note: '外送中心匯出的 report_by-order_起日_迄日.xlsx。日期取自每筆的「落單時間」，訂單編號拆成店號／日期／店內訂單編號。<b>覆蓋更新</b>：檔案涵蓋的日期整天換成新資料。不存員工編號、外送員、分享、手機編號、門市留言、顧客電話、顧客地址（保留顧客詳細地址）。', kinds: ['delivery'] },
];
const KIND_LABEL = { d365: 'D365', pos: 'POS', sales_daily: '每日營業額', sales_channel: '依通路', sales_period: '依時段', delivery: '外送訂單' };
function dbLine(k) { const n = coverage[k].size; return n ? `資料庫目前（${esc(storeLabel())}）：${n} 天 · ${slash(earliest(k))} – ${slash(latest(k))}` : `資料庫目前（${esc(storeLabel())}）：尚無資料`; }
async function importPage() {
  head('管理', '匯入資料', '只有管理員看得到。四種資料分別存在獨立的資料表，不會混合計算。');
  $('view').innerHTML = `<div class="grid2 even">${ZONES.map(z => `
    <div class="card"><h2>${z.title}</h2><p class="muted">${z.note}</p>
      <label class="drop" data-zone="${z.id}" style="margin-top:14px"><input type="file" multiple accept=".xlsx,.xls,.XLS,.XLSX"><strong>拖曳檔案到這裡</strong> 或 點選選擇檔案<br><small>可一次選多個檔案</small></label>
      <div class="table-wrap"><table style="margin-top:14px" hidden><thead><tr><th>檔案</th><th>檔案內日期</th><th>內容</th><th>狀態</th></tr></thead><tbody></tbody></table></div>
      <p class="muted" data-db="${z.id}" style="margin-top:10px">${dbLine(z.id)}</p></div>`).join('')}</div>
  <div class="card" id="gap"></div>
  <div class="note">同一天重複匯入會覆蓋該天舊資料，不會重複計算。檔案在瀏覽器內解析後才上傳，原始檔不會存到網站上。</div>`;
  renderGapCard();
  document.querySelectorAll('.drop').forEach(zone => {
    const input = zone.querySelector('input');
    const z = ZONES.find(x => x.id === zone.dataset.zone);
    const go = files => { if (files.length) importFiles(z, [...files], zone.closest('.card').querySelector('table')); };
    input.addEventListener('change', () => { go(input.files); input.value = ''; });
    zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('over'); go(e.dataTransfer.files); });
  });
}
async function importFiles(zone, files, table) {
  table.hidden = false;
  const tbody = table.querySelector('tbody');
  files.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  // 第一步：全部解析
  const jobs = [];
  for (const file of files) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${esc(file.name)}</td><td class="dim">—</td><td class="dim">—</td><td><span class="tag cat">解析中…</span></td>`;
    tbody.prepend(tr);
    const set = (dates, summary, status, cls = '') => { tr.children[1].innerHTML = dates; tr.children[2].innerHTML = summary; tr.children[3].innerHTML = `<span class="tag ${cls}">${status}</span>`; };
    try {
      const rows = await readSheet(file);
      const parsed = parseAny(rows, { fileName: file.name, defaultStore: store(), storeByName: name => nameToStore[name] || null, storeInText });
      if (!zone.kinds.includes(parsed.kind)) throw new Error(`這是「${parsed.label}」，請放到對應的區塊`);
      const ds = [...parsed.dates].sort();
      const dateTxt = ds.length === 1 ? slash(ds[0]) : `${slash(ds[0])} – ${slash(ds[ds.length - 1])}`;
      set(dateTxt, `${KIND_LABEL[parsed.kind]} · ${esc(parsed.summary)}`, '等待中…', 'cat');
      jobs.push({ parsed, ds, dateTxt, tr, set });
    } catch (e) {
      set(tr.children[1].innerHTML, tr.children[2].innerHTML, '已略過：' + esc(e.message || String(e)), 'miss');
    }
  }
  // 銷售資料檔案裡沒有店號：上傳後先詢問要匯入到哪間店（若標題或檔名認得出店名，預先選好）。
  const salesJobs = jobs.filter(j => j.parsed.kind.startsWith('sales_'));
  if (salesJobs.length) {
    const guess = salesJobs.find(j => j.parsed.storeSource !== 'selector')?.parsed.store || store();
    const chosen = await askStore(table.closest('.card'), salesJobs.length, guess);
    for (const j of salesJobs) {
      if (!chosen) { j.set(j.dateTxt, j.tr.children[2].innerHTML, '已略過：取消匯入', 'miss'); continue; }
      j.parsed.store = chosen;
    }
    if (!chosen) jobs.splice(0, jobs.length, ...jobs.filter(j => !salesJobs.includes(j)));
  }
  // 第二步：逐一上傳
  for (const { parsed, ds, dateTxt, tr, set } of jobs) {
    try {
      const summary = `${tr.children[2].innerHTML} · ${esc(nameOf(parsed.store))}`;
      set(dateTxt, summary, '上傳中…', 'cat');
      const cov = parsed.store === store() ? coverage[IMPORT_KIND[parsed.kind]] : await kindDates(parsed.store, IMPORT_KIND[parsed.kind]);
      const old = ds.filter(d => cov.has(d)).length;
      const { error } = await client.rpc('sd_import', { kind: parsed.kind, store: parsed.store, dates: ds, rows: parsed.rows });
      if (error) throw error;
      const status = !old ? '已匯入' : ds.length === 1 ? '覆蓋舊資料' : `覆蓋 ${old} 天${ds.length - old ? `・新增 ${ds.length - old} 天` : ''}`;
      set(dateTxt, summary, status, old ? 'warn' : '');
      if (parsed.store === store()) for (const d of ds) coverage[IMPORT_KIND[parsed.kind]].add(d);
      else if (!stores.includes(parsed.store)) { stores.push(parsed.store); stores.sort(); $('store').innerHTML = byName(stores).map(storeOption).join(''); $('store').value = store(); }
    } catch (e) {
      set(dateTxt, tr.children[2].innerHTML, '已略過：' + esc(e.message || String(e)), 'miss');
    }
  }
  await loadCoverage();
  document.querySelectorAll('[data-db]').forEach(p => { p.innerHTML = dbLine(p.dataset.db); });
  renderGapCard();
}
// 在卡片裡顯示門店選擇，回傳選到的店號；按取消回傳 null。
function askStore(card, count, preset) {
  return new Promise(resolve => {
    card.querySelector('.ask')?.remove();
    const all = byName(Object.keys(storeNames).length ? Object.keys(storeNames) : stores);
    const box = document.createElement('div');
    box.className = 'ask';
    box.innerHTML = `<strong>這 ${count} 份銷售資料是哪間店的？</strong><p class="muted">銷售報表裡沒有店號，請選擇要匯入的門店${preset !== store() ? '（已依標題或檔名預先選好）' : ''}。</p>
      <div class="filters"><input type="search" placeholder="搜尋店名" data-q><select data-s>${all.map(storeOption).join('')}</select>
      <button type="button" data-ok>確認匯入</button><button type="button" class="secondary" data-no>取消</button></div>`;
    card.querySelector('.drop').after(box);
    const sel = box.querySelector('[data-s]'); sel.value = all.includes(preset) ? preset : all[0];
    box.querySelector('[data-q]').addEventListener('input', e => {
      const q = e.target.value.trim(); const opts = [...sel.options];
      opts.forEach(o => { o.hidden = !!q && !o.textContent.includes(q) && !o.value.toLowerCase().includes(q.toLowerCase()); });
      const first = opts.find(o => !o.hidden); if (first && sel.selectedOptions[0]?.hidden) sel.value = first.value;
    });
    const done = v => { box.remove(); resolve(v); };
    box.querySelector('[data-ok]').addEventListener('click', () => done(sel.value));
    box.querySelector('[data-no]').addEventListener('click', () => done(null));
    sel.focus();
  });
}
// 在文字中找店名（最長的店名優先，避免「中正」誤配到「新竹中正」）。
function storeInText(text) {
  const t = String(text || '').replace(/\s+/g, '');
  if (!t) return null;
  const code = t.match(/TW[A-Z]\d{3}/);
  if (code) return code[0];
  const hit = Object.keys(nameToStore).filter(n => n.length >= 2 && t.includes(n)).sort((a, b) => b.length - a.length)[0];
  return hit ? nameToStore[hit] : null;
}
async function kindDates(code, kind) {
  const { data } = await client.rpc('sd_coverage', { store: code });
  return new Set((data || []).filter(r => r.kind === kind).map(r => r.biz_date));
}
function renderGapCard() {
  const el = $('gap'); if (!el) return;
  if (!gaps) { el.innerHTML = '<h2>資料完整度</h2><p class="muted">還沒有任何資料。匯入後會從四種資料都有的第一天開始逐日檢查。</p>'; return; }
  const range = list => list.length ? (list.length === 1 ? md(list[0]) : `${md(list[0])} – ${md(list[list.length - 1])}`) : '無缺漏';
  el.innerHTML = `<h2>資料完整度</h2>
    <p class="muted">${gaps.allFour ? `從四種資料都有的第一天 <strong>${slash(gaps.start)}</strong>` : `目前還不是四種資料都有，暫時從 <strong>${slash(gaps.start)}</strong>`} 開始逐日檢查，到昨天（${md(gaps.end)}）為止。更早的資料照樣保留，只是不列入檢查。</p>
    <div class="summary" style="margin-top:14px">${KINDS.map(([k, n]) => `<div class="metric ${gaps.per[k].length ? 'warn' : ''}"><span>${n} 缺漏</span><strong>${gaps.per[k].length} 天</strong><small>${range(gaps.per[k])}</small></div>`).join('')}</div>
    <div class="sec-head" style="margin-top:18px"><h2 style="font-size:1rem">缺漏清單</h2><span class="muted" style="margin:0">只列出有缺資料的日期，新的在上 · 共 ${gaps.list.length} 天</span></div>
    ${gaps.list.length ? `<div class="table-wrap"><table style="margin-top:8px"><thead><tr><th>日期</th>${KINDS.map(([, n]) => `<th>${n}</th>`).join('')}</tr></thead><tbody>
      ${gaps.list.map(d => `<tr><td>${md(d)}（${wd(d)}）</td>${KINDS.map(([k]) => coverage[k].has(d) ? '<td><span class="tag">✓</span></td>' : '<td><span class="tag miss">缺</span></td>').join('')}</tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">全部齊全 ✓</p>'}`;
}

start().catch(e => showGate('login', '發生錯誤：' + e.message));
