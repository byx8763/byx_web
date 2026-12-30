/* 資料中心：登入、權限檢查、五個頁面（銷售、外送、D365、POS、匯入）與缺漏提醒。
   兩種登入都沿用管理平台的登入（同一個網域）：
   - Supabase：共用 localStorage 的 health_public_key 與工作階段，直接查 Supabase（RLS 保護）。
   - Azure（公司登入）：共用管理平台的 MSAL 登入（同一分頁的 sessionStorage），經由 Azure 後端的 store-data API 讀寫。 */
import { readSheet } from './sheets.mjs?v=20261218d';
import { parseAny, dateRange } from './parsers.mjs?v=20261218d';
import { channelTotals } from './channels.mjs?v=20261223a';
import { dataTable } from './table.mjs?v=20261218d';
import { createOneDrivePage } from './onedrive.mjs?v=20261218d';
import { createRulesPage } from './msg-rules-page.mjs?v=20261218d';
import { createFilesPage } from './files.mjs?v=20261231a';
import { createPlacesPage } from './places-page.mjs?v=20261219a';
import { createSoldoutPage } from './soldout-page.mjs?v=20261220a';
import { createSoldoutSettings } from './soldout-settings.mjs?v=20261220a';
import { createCodesPage } from './codes-page.mjs?v=20261219a';
import { createLabPage } from './lab-page.mjs?v=20261230c';
const ic = n => `<svg class="icon" aria-hidden="true"><use href="#i-${n}"/></svg>`;
import { chartCore, chartForms } from '../vendor/master-ui/behaviors/chart-core.js?v=2.4.0';
import { chartCartesian } from '../vendor/master-ui/behaviors/chart-cartesian.js?v=2.4.0';
chartForms(chartCartesian);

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

let client = null, identity = null, authMode = '', me = null, stores = [], storeNames = {}, nameToStore = {}, coverage = {}, gaps = null;
let ignored = { d365: new Set(), pos: new Set() };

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
  // 只等 HTML 解析完（defer 的登入元件此時已執行），不必等圖片、樣式表等全部資源載完。
  if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
  try { await initAzure(); } catch (e) { identity = null; azureError = e.message; }
  try {
    // 和管理平台一樣：這個分頁已用公司登入（Azure）時優先使用。
    if (identity && identity.getAllAccounts().length === 1) { authMode = 'azure'; return await enter(); }
    const key = localStorage.getItem('health_public_key');
    if (key) {
      initialize(key);
      const { data } = await client.auth.getSession();
      if (data.session) { const check = await client.auth.getUser(); if (!check.error) { authMode = 'supabase'; return await enter(); } await client.auth.signOut({ scope: 'local' }); }
    }
  } catch (e) { authMode = ''; $('loginError').textContent = e.message; }
  showGate('login');
}
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault(); $('loginError').textContent = ''; $('loginBtn').disabled = true;
  try { await login($('email').value.trim(), $('password').value); $('password').value = ''; authMode = 'supabase'; await enter(); }
  catch (err) { $('loginError').textContent = err.message; }
  finally { $('loginBtn').disabled = false; }
});
$('azureLoginBtn').addEventListener('click', async () => {
  $('loginError').textContent = ''; $('azureLoginBtn').disabled = true;
  try { await azureLogin(); } catch (err) { $('loginError').textContent = '公司登入失敗：' + err.message; $('azureLoginBtn').disabled = false; }
});
document.querySelectorAll('[data-logout]').forEach(b => b.addEventListener('click', async () => {
  if (authMode === 'azure' && identity) {
    const account = identity.getActiveAccount() || identity.getAllAccounts()[0];
    try { await identity.logoutRedirect({ account, postLogoutRedirectUri: SITE_ROOT }); return; } catch {}
  }
  try { await client?.auth.signOut({ scope: 'local' }); } catch {}
  location.reload();
}));

/* ---------- 公司登入（Azure，MSAL） ---------- */
// 回呼網址用管理平台首頁（已在 Entra 註冊）；首頁收到登入結果後，MSAL 會自動帶回資料中心完成登入。
const SITE_ROOT = new URL('../', location.href).href;
let azureError = '';
async function initAzure() {
  const config = window.AZURE_SITE_CONFIG;
  if (!window.msal || !config?.clientId || !config.authority || !config.apiScope) throw new Error('無法載入公司登入元件');
  identity = new msal.PublicClientApplication({ auth: { clientId: config.clientId, authority: config.authority, knownAuthorities: ['byx8763.ciamlogin.com', '97935547-4042-437f-a246-c02a6145f53f.ciamlogin.com'], redirectUri: SITE_ROOT }, cache: { cacheLocation: 'sessionStorage' } });
  await identity.initialize();
  const result = await identity.handleRedirectPromise();
  if (result?.account) identity.setActiveAccount(result.account);
}
async function azureLogin() {
  if (!identity) throw new Error('公司登入服務無法使用' + (azureError ? '：' + azureError : ''));
  await identity.loginRedirect({ scopes: [window.AZURE_SITE_CONFIG.apiScope], redirectStartPage: location.href });
}
async function azureToken() {
  const accounts = identity?.getAllAccounts() || [];
  if (accounts.length !== 1) throw new Error('登入已過期，請重新登入');
  const scopes = [window.AZURE_SITE_CONFIG.apiScope];
  try { return (await identity.acquireTokenSilent({ account: accounts[0], scopes })).accessToken; }
  catch (error) {
    if (error instanceof msal.InteractionRequiredAuthError) { await identity.acquireTokenRedirect({ account: accounts[0], scopes, redirectStartPage: location.href }); return new Promise(() => {}); }
    throw error;
  }
}
async function api(path, method = 'GET', body) {
  const token = await azureToken();
  const res = await fetch(window.AZURE_SITE_CONFIG.apiBase + '/store-data/' + path, { method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  let data; try { data = await res.json(); } catch { throw new Error(`資料服務發生錯誤（${res.status}）`); }
  if (path === 'me' && (res.status === 401 || res.status === 403)) return null; // 沒有帳號或尚未開通 → 顯示「沒有使用權限」
  if (res.status === 404) throw new Error('Azure 後端尚未更新資料中心功能，請聯絡管理員部署');
  if (!res.ok) throw new Error(data.error || '資料服務發生錯誤');
  return data;
}

// 只有 Azure 後端能做的功能（OneDrive 上傳）：兩種登入都走 Azure 後端，Supabase 登入帶自己的權杖給後端驗證。
async function backendHeaders() {
  if (azure()) return { Authorization: 'Bearer ' + await azureToken() };
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) throw new Error('登入已過期，請重新登入');
  return { Authorization: 'Bearer ' + data.session.access_token, apikey: localStorage.getItem('health_public_key') || '' };
}
// 讀檔案內容（郵件預覽）：成功時回傳 ArrayBuffer，失敗時後端回 JSON 錯誤。
async function backendRaw(path) {
  const res = await fetch(window.AZURE_SITE_CONFIG.apiBase + path, { headers: await backendHeaders() });
  if (res.ok) return res.arrayBuffer();
  let data = {}; try { data = await res.json(); } catch {}
  throw new Error(data.error || `讀取失敗（${res.status}）`);
}
async function backend(path, method = 'GET', body) {
  let headers;
  if (azure()) headers = { Authorization: 'Bearer ' + await azureToken() };
  else {
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) throw new Error('登入已過期，請重新登入');
    headers = { Authorization: 'Bearer ' + data.session.access_token, apikey: localStorage.getItem('health_public_key') || '' };
  }
  const res = await fetch(window.AZURE_SITE_CONFIG.apiBase + path, { method, headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  let data; try { data = await res.json(); } catch { throw new Error(res.status === 404 ? 'Azure 後端尚未部署這個功能，請聯絡管理員部署' : `資料服務發生錯誤（${res.status}）`); }
  if (res.status === 401) throw new Error('登入已失效，請登出後重新登入');
  if (!res.ok) throw Object.assign(new Error(data.error || '資料服務發生錯誤'), { code: data.code || '' });
  return data;
}

/* ---------- 資料存取：Supabase 登入直接查詢，Azure 登入經由後端 ---------- */
// 欄位與排序和 Azure 後端 store-data.mjs 的 READS 相同。
const FLOWS = ['received', 'returned', 'transfer_in', 'transfer_out', 'waste', 'count_diff', 'other', 'usage', 'count_sheet_diff', 'other_diff', 'loss_total'];
const READS = {
  sales_daily: ['sd_sales_daily', 'biz_date,weekday,sales,ly_sales,tc,ta', q => q.order('biz_date')],
  sales_channel: ['sd_sales_channel', 'biz_date,channel,sales,tc', q => q.order('biz_date')],
  sales_period: ['sd_sales_period', 'biz_date,period,sales,tc', q => q.order('biz_date')],
  delivery: ['sd_delivery_orders', '*', q => q.order('ordered_at', { ascending: false }).order('reg_order_id')],
  d365: ['sd_d365_inventory', 'biz_date,sku,item_name,category,subcategory,unit,opening,closing,stock_days,' + FLOWS.join(','), q => q.order('biz_date').order('sku')],
  pos: ['sd_pos_daily', 'biz_date,dine_qty,dine_amt,take_qty,take_amt,deliv_qty,deliv_amt,groups,items,discounts', q => q.order('biz_date')],
};
const qs = o => new URLSearchParams(o).toString();
const azure = () => authMode === 'azure';
const must = ({ data, error }) => { if (error) throw error; return data; };
const ctMust = r => {
  if (['42P01', 'PGRST205'].includes(r.error?.code)) throw new Error('外賣紀錄的資料表還沒建立，請先在 Supabase 執行 SQL');
  if (r.error?.code === '23505') throw new Error('名稱重複');
  return must(r);
};
const promoMust = r => {
  if (['42P01', 'PGRST205'].includes(r.error?.code)) throw new Error('檔期的資料表還沒建立，請先在 Supabase 執行 SQL');
  return must(r);
};
const db = {
  async me() {
    if (azure()) return api('me');
    const { data: u } = await client.auth.getUser();
    const a = must(await client.from('accounts').select('email,display_name,is_admin,pages,disabled').eq('supabase_user_id', u.user.id).limit(1))?.[0];
    return a && !a.disabled && (a.is_admin || (Array.isArray(a.pages) && a.pages.includes('storedata'))) ? a : null;
  },
  async stores() {
    if (azure()) return api('stores');
    const { data } = await client.rpc('sd_stores'); return (data || []).map(r => r.store_code);
  },
  coverage: async code => azure() ? api('coverage?' + qs({ store: code })) : must(await client.rpc('sd_coverage', { store: code })) || [],
  rows(kind, code, from, to) {
    if (azure()) return api('rows?' + qs({ kind, store: code, from, to }));
    const [table, cols, order] = READS[kind];
    return fetchAll(() => order(client.from(table).select(cols).eq('store_code', code).gte('biz_date', from).lte('biz_date', to)));
  },
  ignored: () => azure() ? api('ignore') : fetchAll(() => client.from('sd_ignore').select('kind,sku').order('kind').order('sku')),
  // 資料庫一次最多回 1000 筆，Supabase 版分頁抓完整清單。
  catalog: () => azure() ? api('catalog') : fetchAll(() => client.rpc('sd_item_catalog').order('kind').order('sku')),
  setIgnore: async (kind, sku, name, on) => azure() ? api('ignore', 'PUT', { kind, sku, name, on }) : must(await client.rpc('sd_set_ignore', { kind, sku, name, on })),
  // 外賣紀錄（測試專區，只有管理員）：Supabase 登入直接讀寫，Azure 登入經由後端 catering API。
  catering: {
    stores: async () => (azure() ? await backend('/catering/stores') : ctMust(await client.from('ct_stores').select('store_code').order('created_at'))).map(r => r.store_code),
    settings: async code => {
      if (azure()) return backend('/catering/settings?' + qs({ store: code }));
      const [vendors, meals] = await Promise.all(['ct_vendors', 'ct_meals'].map(async t => ctMust(await client.from(t).select('*').eq('store_code', code).order('created_at').order('name'))));
      return { vendors, meals };
    },
    orders: (code, from, to) => azure() ? backend('/catering/orders?' + qs({ store: code, from, to })) : fetchAll(() => client.from('ct_orders').select('*').eq('store_code', code).gte('meal_date', from).lte('meal_date', to).order('meal_date').order('id')),
    openOrders: code => azure() ? backend('/catering/orders?' + qs({ store: code, open: 1 })) : fetchAll(() => client.from('ct_orders').select('*').eq('store_code', code).eq('status', 'open').order('meal_date').order('id')),
    order: async id => azure() ? backend('/catering/order?' + qs({ id })) : ctMust(await client.from('ct_orders').select('*').eq('id', id).maybeSingle()),
    save: async (kind, rows) => { if (azure()) await backend('/catering/' + kind, 'PUT', { rows }); else ctMust(await client.from('ct_' + kind).upsert(rows)); },
    remove: async id => { if (azure()) await backend('/catering/order?' + qs({ id }), 'DELETE'); else ctMust(await client.from('ct_orders').delete().eq('id', id)); },
  },
  // 新品與促銷檔期（測試專區，只有管理員）：Supabase 登入直接讀寫，Azure 登入經由後端 promos API。
  promos: {
    list: async () => azure() ? backend('/promos') : promoMust(await client.from('promo_periods').select('*').order('start_date').order('id')),
    save: async row => { if (azure()) await backend('/promos', 'PUT', row); else promoMust(await client.from('promo_periods').upsert(row)); },
    remove: async id => { if (azure()) await backend('/promos?' + qs({ id }), 'DELETE'); else promoMust(await client.from('promo_periods').delete().eq('id', id)); },
  },
  importRows: async (kind, code, dates, rows) => azure() ? api('import', 'POST', { kind, store: code, dates, rows }) : must(await client.rpc('sd_import', { kind, store: code, dates, rows })),
};

async function enter() {
  // 帳號、門店名稱、門店清單、涵蓋日期、忽略名單同時讀取，不再一個等一個。
  // 涵蓋日期先用上次選的門店去抓；門店清單回來後若選到別間再補抓。
  const guess = localStorage.getItem('sd_store') || DEFAULT_STORE;
  const [meR, namesR, storesR, covR, ignR] = await Promise.allSettled([
    db.me(),
    fetch('../restaurants/stores.json').then(r => r.json()),
    db.stores(),
    db.coverage(guess),
    db.ignored(),
  ]);
  if (meR.status === 'rejected') throw meR.reason;
  me = meR.value;
  if (!me) return showGate('denied');
  if (storesR.status === 'rejected') throw storesR.reason;
  document.body.classList.remove('pending'); $('gate').hidden = true; $('app').hidden = false;
  const account = authMode === 'azure' ? identity.getActiveAccount() || identity.getAllAccounts()[0] : null;
  const name = me.display_name || me.email || account?.name || account?.username || '—';
  $('whoName').textContent = name; $('avatar').textContent = $('mAvatar').textContent = name.slice(0, 1); $('whoRole').textContent = me.is_admin ? '管理員' : '一般帳號';
  document.querySelectorAll('[data-admin]').forEach(el => { el.hidden = !me.is_admin; });
  loadStores(namesR.status === 'fulfilled' ? namesR.value : [], storesR.value);
  if (store() === guess && covR.status === 'fulfilled') applyCoverage(covR.value); else await loadCoverage();
  applyIgnored(ignR.status === 'fulfilled' ? ignR.value : []);
  window.addEventListener('hashchange', route);
  route();
}

/* ---------- 外觀：淺色／深色／跟隨系統 ---------- */
const darkNow = () => (window.sdTheme?.get() === 'dark') || (window.sdTheme?.get() === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
function drawTheme() {
  const v = window.sdTheme?.get() || 'system';
  document.querySelectorAll('[data-theme-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeSet === v)));
  const dark = darkNow();
  $('mTheme').innerHTML = ic(dark ? 'sun' : 'moon'); $('mTheme').setAttribute('aria-label', dark ? '切換淺色模式' : '切換深色模式');
}
document.querySelectorAll('[data-theme-set]').forEach(b => b.addEventListener('click', () => { window.sdTheme?.set(b.dataset.themeSet); drawTheme(); }));
$('mTheme').addEventListener('click', () => { window.sdTheme?.set(darkNow() ? 'light' : 'dark'); drawTheme(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', drawTheme);
drawTheme();

/* ---------- 手機版：側欄從左邊滑出 ---------- */
function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('scrim').hidden = !open; $('menuBtn').setAttribute('aria-expanded', String(open));
  if (open) $('side').querySelector('a.nav-item[aria-current], a.nav-item')?.focus();
}
$('menuBtn').addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
$('scrim').addEventListener('click', () => setMenu(false));
$('side').addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { setMenu(false); $('menuBtn').focus(); } });

/* ---------- 門店與資料涵蓋範圍 ---------- */
function loadStores(list, codes) {
  try {
    for (const s of list) { storeNames[s.id] = s.name.replace(/餐廳$/, ''); nameToStore[storeNames[s.id]] = s.id; }
  } catch {}
  stores = [...new Set([DEFAULT_STORE, ...codes])].sort();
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
  let data = [];
  try { data = await db.coverage(store()); } catch {}
  applyCoverage(data);
}
function applyCoverage(data) {
  coverage = Object.fromEntries(KINDS.map(([k]) => [k, new Set()]));
  for (const r of data) coverage[r.kind]?.add(r.biz_date);
  computeGaps(); renderGapAlert();
}
/* 忽略名單：只影響 D365 品項明細與 POS 商品明細的顯示。 */
async function loadIgnored() {
  let data = [];
  try { data = await db.ignored(); } catch {}
  applyIgnored(data);
}
function applyIgnored(data) {
  ignored = { d365: new Set(), pos: new Set() };
  for (const r of data || []) ignored[r.kind]?.add(r.sku);
}
const hiddenNote = n => n ? ` · 忽略名單隱藏 ${n} 項${me.is_admin ? '（<a href="#ignore">管理</a>）' : ''}` : '';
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
  // 頂端提醒只在「匯入資料」頁顯示；側欄的數字一直顯示。
  const parts = KINDS.filter(([k]) => gaps.per[k].length).map(([k, n]) => `${n} 缺 ${gaps.per[k].length} 天`);
  const first = gaps.list[gaps.list.length - 1];
  el.innerHTML = `${ic('alert').replace('class="icon"', 'class="icon alert-icon"')}<div class="alert-body"><p class="alert-title">資料缺漏提醒</p><p class="alert-description">${esc(storeLabel())} ${parts.join('、')}（最早從 ${md(first)} 起）。${me.is_admin ? '' : '請通知管理員匯入。'}</p></div>` +
    (me.is_admin ? '<a class="btn btn-xs" href="#import" data-gap-link>查看缺漏清單</a>' : '');
  el.hidden = page() !== 'import' || !me.is_admin;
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
const PAGES = { sales: salesPage, delivery: deliveryPage, d365: d365Page, pos: posPage, ignore: ignorePage, import: importPage, onedrive: oneDrivePage, files: filesPage, library: libraryPage, msgrules: msgRulesPage, places: placesPage, soldout: soldoutPage, codes: codesPage, lab: labPage };
const ADMIN_PAGES = ['import', 'ignore', 'onedrive', 'files', 'msgrules', 'places', 'lab'];
let routeToken = 0;
async function route() {
  let p = page();
  if (!PAGES[p] || (ADMIN_PAGES.includes(p) && !me.is_admin)) p = 'sales';
  $('store').hidden = ['onedrive', 'files', 'library', 'msgrules', 'places', 'soldout', 'codes', 'lab'].includes(p); // OneDrive、檔案庫、分店資料更新、官網售完、代碼對照、測試專區和門店無關
  document.querySelectorAll('[data-nav]').forEach(a => a.dataset.nav === p ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  renderGapAlert();
  const token = ++routeToken;
  $('dateTools').innerHTML = ''; $('view').innerHTML = '<p class="blank">讀取中…</p>';
  try { await PAGES[p](params(), () => token === routeToken); }
  catch (e) { if (token === routeToken) $('view').innerHTML = `<p class="blank status error">讀取失敗：${esc(e.message)}</p>`; }
}
function head(crumb, title, subtitle) { $('crumb').textContent = crumb; $('title').textContent = title; $('mTitle').textContent = title; $('subtitle').innerHTML = subtitle; }
// 日期：快速選（最新一天／近 7 天／本月，以資料最新一天為準）＋自訂起訖。
function rangeTools(from, to, single = false, last = '') {
  const presets = last && !single ? [['最新一天', last, last], ['近 7 天', addDays(last, -6), last], ['本月', monthStart(last), last]] : [];
  const on = presets.findIndex(([, f, t]) => f === from && t === to);
  $('dateTools').innerHTML = (presets.length ? `<span class="segmented" role="group" aria-label="快速選日期">${presets.map(([n, f, t], i) => `<button type="button" class="segmented-item" data-f="${f}" data-t="${t}" aria-pressed="${i === on}">${n}</button>`).join('')}</span>` : '')
    + `<span class="dates">${single ? `<input class="input" type="date" id="dFrom" value="${from}" aria-label="日期">`
    : `<input class="input" type="date" id="dFrom" value="${from}" aria-label="開始日期"><span class="to">至</span><input class="input" type="date" id="dTo" value="${to}" aria-label="結束日期">`}</span>`;
  const go = () => { const f = $('dFrom').value, t = single ? f : $('dTo').value; if (!f || !t) return; patch(single ? { date: f } : { from: f <= t ? f : t, to: f <= t ? t : f }, false); };
  $('dFrom').addEventListener('change', go); $('dTo')?.addEventListener('change', go);
  $('dateTools').querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => patch({ from: b.dataset.f, to: b.dataset.t }, false)));
}
function empty(kind) {
  $('view').innerHTML = `<div class="card blank">${esc(storeLabel())} 還沒有${KIND_NAME[kind]}。${me.is_admin ? '<a class="link" href="#import">前往匯入</a>' : '請管理員匯入資料。'}</div>`;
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
// 長條圖：Master UI 的圖表（滑過或點一下長條會顯示當天數字，也能用方向鍵逐一切換）。
const chartBox = (id, height = '13rem') => `<figure class="chart" id="${id}" style="--chart-height:${height}"></figure>`;
function drawChart(id, cfg) { const el = $(id); if (el) chartCore(el, { locale: 'zh-TW', legendLabel: '圖例', toggle: false, ...cfg }); }

/* ---------- 銷售資料（最終營業額） ---------- */
const PERIOD_NAME = { Breakfast: '早餐', Lunch: '午餐', Tea: '下午茶', Dinner: '晚餐', 'Late Dinner': '宵夜' };
const tidy = s => String(s).replace(/^\d+-/, '');
async function salesPage(p, alive) {
  const last = latest('sales');
  head('銷售資料', '銷售資料', '');
  if (!last) return empty('sales');
  const to = p.to || last, from = p.from || addDays(to, -6);
  rangeTools(from, to, false, last);
  const loadFrom = [from, addDays(to, -34), monthStart(to)].sort()[0];
  const s = store();
  const [daily, chan, per] = await Promise.all([
    db.rows('sales_daily', s, loadFrom, to),
    db.rows('sales_channel', s, from, to),
    db.rows('sales_period', s, from, to),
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
  const ch = channelTotals(chan, to), pe = agg(per, 'period');
  const chTot = sum(ch, x => x.sales), peMax = Math.max(1, ...pe.map(x => x.sales));
  const chNames = ch.map(x => x.name);
  const chByDay = {}; for (const r of chan) (chByDay[r.biz_date] ||= {})[r.channel] = r.sales;
  $('view').innerHTML = `
  <div class="summary">
    <div class="card stat-card"><div class="stat"><p class="stat-label">營業額</p><div class="stat-row"><p class="stat-value">${money(sales)}</p></div><p class="stat-description">${rangeTxt}</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">去年同星期</p><div class="stat-row"><p class="stat-value">${money(ly)}</p></div><p class="stat-description">SSSG ${signPct(ly ? sales / ly - 1 : NaN)}</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">來客數 TC</p><div class="stat-row"><p class="stat-value">${fmt(tc)}</p></div><p class="stat-description">張單</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">客單價 TA</p><div class="stat-row"><p class="stat-value">${tc ? money(sales / tc) : '—'}</p></div><p class="stat-description">營業額 ÷ TC</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">${+to.slice(5, 7)} 月累計</p><div class="stat-row"><p class="stat-value">${money(mSales)}</p></div><p class="stat-description">${mtd.length} 天 · 去年同期 ${signPct(mLy ? mSales / mLy - 1 : NaN)}</p></div></div>
  </div>
  <div class="card"><div class="sec-head"><div><h2>每日營業額</h2><p class="muted">近 35 天 · 深色為目前選取的日期 · 滑過或點一下長條看當天數字</p></div></div>
    ${chartBox('salesChart', '15rem')}</div>
  <div class="grid2 even">
    <div class="card"><div class="sec-head"><div><h2>依通路</h2><p class="muted">${rangeTxt}</p></div><div class="tools" id="chTools"></div></div>
      <div class="bar" style="height:14px;margin:14px 0 6px">${ch.map(x => `<b style="width:${chTot ? x.sales / chTot * 100 : 0}%;background:${x.color}"></b>`).join('')}</div>
      <div class="table-wrap" id="chTable"></div></div>
    <div class="card"><h2>依時段</h2><p class="muted">${rangeTxt}</p><div style="margin-top:12px">
      ${pe.map(x => `<div class="prow"><span>${esc(PERIOD_NAME[tidy(x.name)] || tidy(x.name))}</span><meter class="meter" min="0" max="${peMax}" value="${x.sales}">${fmt(x.sales)}</meter><span class="num">${fmt(x.sales)}</span><span class="num dim">${fmt(x.tc)} 單</span></div>`).join('') || '<p class="dim">這段期間沒有時段資料</p>'}
    </div></div>
  </div>
  <div class="card"><div class="sec-head"><div><h2>每日明細</h2><p class="muted">三份報表依日期合併顯示，新的在上 · 點欄位標題可排序</p></div><div class="tools" id="sdTools"><button class="btn btn-sm" id="csvBtn">${ic('download')}匯出 CSV</button></div></div>
    <div class="table-wrap" style="margin-top:12px" id="sdTable"></div></div>`;
  const sel = r => r.biz_date >= from && r.biz_date <= to;
  drawChart('salesChart', { type: 'bar', stacked: true, label: '每日營業額（元）', labels: chart.map(r => `${md(r.biz_date)}（${wd(r.biz_date)}）`),
    curve: 'linear', format: v => '$' + fmt(v), tickFormat: v => v >= 10000 ? fmt(v / 10000, 1) + ' 萬' : fmt(v),
    series: [{ name: '營業額', values: chart.map(r => sel(r) ? null : r.sales || 0), category: 'pink' },
      { name: '選取範圍', values: chart.map(r => sel(r) ? r.sales || 0 : null), category: 'red' },
      { name: '去年同星期', values: chart.map(r => r.ly_sales || null), type: 'line', category: 'gray' }] });
  const chTc = sum(ch, x => x.tc);
  dataTable($('chTable'), { key: 'sales_channel', toolbar: $('chTools'), empty: '這段期間沒有通路資料', columns: [
    { id: 'name', title: '通路', fixed: true, value: x => x.name, html: x => `<i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${x.color};margin-right:6px"></i>${esc(tidy(x.name))}` },
    { id: 'sales', title: '營業額', num: 1, value: x => x.sales, html: x => fmt(x.sales) },
    { id: 'share', title: '占比', num: 1, value: x => chTot ? x.sales / chTot : null, html: x => pctTxt(chTot ? x.sales / chTot : NaN) },
    { id: 'tc', title: 'TC', num: 1, value: x => x.tc, html: x => fmt(x.tc) },
    { id: 'ta', title: 'TA', num: 1, value: x => x.tc ? x.sales / x.tc : null, html: x => x.tc ? fmt(x.sales / x.tc) : '—' },
  ], total: { name: '<strong>合計</strong>', sales: `<strong>${fmt(chTot)}</strong>`, share: '100%', tc: fmt(chTc), ta: chTc ? fmt(chTot / chTc) : '—' } }).setRows(ch);
  const ratio = r => r.ly_sales ? r.sales / r.ly_sales - 1 : null;
  dataTable($('sdTable'), { key: 'sales_daily', toolbar: $('sdTools'), columns: [
    { id: 'date', title: '日期', fixed: true, value: r => r.biz_date, html: r => slash(r.biz_date) },
    { id: 'wd', title: '星期', value: r => new Date(r.biz_date + 'T00:00:00Z').getUTCDay(), html: r => wd(r.biz_date) },
    { id: 'sales', title: '營業額', num: 1, value: r => r.sales, html: r => `<strong>${fmt(r.sales)}</strong>` },
    { id: 'ly', title: '去年同星期', num: 1, value: r => r.ly_sales, html: r => fmt(r.ly_sales) },
    { id: 'sssg', title: 'SSSG', num: 1, value: ratio, html: r => r.ly_sales ? signPct(ratio(r)) : '—' },
    { id: 'tc', title: 'TC', num: 1, value: r => r.tc, html: r => fmt(r.tc) },
    { id: 'ta', title: 'TA', num: 1, value: r => r.tc ? r.sales / r.tc : null, html: r => r.tc ? fmt(r.sales / r.tc) : '—' },
    ...chNames.map(n => ({ id: 'ch_' + tidy(n), title: tidy(n), num: 1, value: r => chByDay[r.biz_date]?.[n] ?? null, html: r => fmt(chByDay[r.biz_date]?.[n]) })),
  ] }).setRows([...inRange].reverse());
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
const yn = v => v === 'Y' || v === 'N' ? `<span class="badge ${v === 'Y' ? 'badge-success' : 'badge-danger'}">${v}</span>` : '<span class="dim">不適用</span>';
async function deliveryPage(p, alive) {
  const last = latest('delivery');
  head('外送訂單', '外送訂單（逐筆）', '');
  if (!last) return empty('delivery');
  const to = p.to || last, from = p.from || monthStart(to);
  rangeTools(from, to, false, last);
  const orders = await db.rows('delivery', store(), from, to);
  if (!alive()) return;
  if (!orders.length) { $('view').innerHTML = '<div class="card blank">這段期間沒有外送訂單。</div>'; return; }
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
    <div class="card stat-card"><div class="stat"><p class="stat-label">訂單數</p><div class="stat-row"><p class="stat-value">${fmt(orders.length)}</p></div><p class="stat-description">手動 ${manual.length} · 第三方 ${orders.length - manual.length}</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">結算金額</p><div class="stat-row"><p class="stat-value">${money(settle)}</p></div><p class="stat-description">平均 ${money(settle / orders.length)} / 單</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">準時率</p><div class="stat-row"><p class="stat-value">${pctTxt(1 - late.length / orders.length)}</p></div><p class="stat-description">遲到 ${late.length} 單${late.length ? ` · 平均晚 ${(sum(late, o => o.late_seconds) / late.length / 60).toFixed(1)} 分` : ''}</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">D7 出餐達成率</p><div class="stat-row"><p class="stat-value">${pctTxt(d7.n ? d7.y / d7.n : NaN)}</p></div><p class="stat-description">${d7.y} / ${d7.n} 單（7 分鐘內出餐）</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">D25 送達達成率</p><div class="stat-row"><p class="stat-value">${pctTxt(d25.n ? d25.y / d25.n : NaN)}</p></div><p class="stat-description">${d25.y} / ${d25.n} 單（25 分鐘內送達）</p></div></div>
    <div class="card stat-card ${flagged.length ? 'warn' : ''}"><div class="stat"><p class="stat-label">出發 >10 分</p><div class="stat-row"><p class="stat-value">${flagged.length}</p></div><p class="stat-description">非第三方，門市到達到外送出發超過 10 分鐘</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">落單到送達</p><div class="stat-row"><p class="stat-value">${lead.length ? median(lead).toFixed(0) + ' 分' : '—'}</p></div><p class="stat-description">中位數 · 不含預約單</p></div></div>
  </div>
  <div class="grid2">
    <div class="card"><h2>每日訂單與遲到</h2><p class="muted">滑過或點一下長條看當天數字</p>
      ${chartBox('dChart')}</div>
    <div class="card"><h2>落單時段</h2><p class="muted">每小時訂單數</p>
      ${chartBox('hChart')}
      <div class="dlist" style="margin-top:10px">
        <div><span>付款方式</span><span>${Object.entries(pay).map(([k, v]) => `${esc(k)} ${v}`).join(' · ')}</span></div>
        <div><span>外送員留店時間平均（非第三方）</span><span>${waits.length ? (sum(waits, x => x) / waits.length / 60).toFixed(1) + ' 分' : '—'}</span></div>
        <div><span>顧客評分（有填 ${rated.length} 單）</span><span>服務 ${avgR('service_rating')} · 速度 ${avgR('speed_rating')}</span></div>
      </div></div>
  </div>
  <div class="card"><div class="sec-head"><div><h2>訂單明細</h2><p class="muted" id="oCount"></p></div>
    <div class="segmented" role="group" aria-label="訂單分類" id="oTabs">${[['all', '全部', orders.length], ['late', '遲到', late.length], ['over10', '出發 >10 分', flagged.length], ['third', '第三方', orders.length - manual.length], ['pre', '預約單', orders.filter(isPre).length]].map(([k, n, c]) => `<button type="button" class="segmented-item" data-tab="${k}" aria-pressed="false">${n}（${c}）</button>`).join('')}</div></div>
    <div class="filters"><input class="input" type="search" id="oQ" placeholder="搜尋店內訂單編號，例如 000-6443">
      <select class="select" id="oPay"><option value="">全部付款方式</option>${Object.keys(pay).map(k => `<option>${esc(k)}</option>`).join('')}</select>
      <select class="select" id="oDis"><option value="">全部派單方式</option>${[...new Set(orders.map(o => o.dispatch_type).filter(Boolean))].map(k => `<option>${esc(k)}</option>`).join('')}</select>
      <span class="tools" id="oTools"><button class="btn btn-sm" id="csvBtn">${ic('download')}匯出 CSV</button></span></div>
    <div class="table-wrap" id="oTable"></div>
    <p class="muted" style="margin-top:8px">表格可左右捲動 · 時間顯示到分，游標停在上面可看秒數 · 標示 ⚠ 的列是非第三方訂單、門市到達到外送出發超過 10 分鐘</p></div>`;
  drawChart('dChart', { type: 'bar', stacked: true, label: '每日訂單數', labels: days.map(d => `${md(d)}（${wd(d)}）`), format: v => fmt(v) + ' 單',
    series: [{ name: '準時', values: days.map(d => (byDay[d]?.n || 0) - (byDay[d]?.late || 0)), category: 'pink' }, { name: '遲到', values: days.map(d => byDay[d]?.late || 0), category: 'red' }] });
  drawChart('hChart', { type: 'bar', label: '每小時訂單數', labels: hs.map((_, i) => `${h0 + i} 點`), format: v => fmt(v) + ' 單', series: [{ name: '訂單數', values: hs, category: 'red' }] });
  const tabTest = { all: () => true, late: isLate, over10, third: isThird, pre: isPre };
  $('oQ').value = p.q || ''; $('oPay').value = p.pay || ''; $('oDis').value = p.dis || '';
  const ts = (o, k) => o[k] || null;
  const table = dataTable($('oTable'), { key: 'delivery', toolbar: $('oTools'), limit: 300, empty: '沒有符合的訂單', rowClass: o => over10(o) ? 'flag' : '', columns: [
    { id: 'store', title: '店號', value: o => o.store_code, html: o => esc(o.store_code) },
    { id: 'date', title: '日期', value: o => o.biz_date, html: o => slash(o.biz_date) },
    { id: 'no', title: '店內訂單編號', fixed: true, value: o => o.store_order_no, html: o => `<strong>${esc(o.store_order_no)}</strong>` },
    { id: 'dispatch', title: '派單', value: o => o.dispatch_type, html: o => isThird(o) ? '<span class="badge">第三方</span>' : esc(o.dispatch_type || '') },
    ...TIME_COLS.map(([k, n]) => ({ id: k, title: n, value: o => ts(o, k), html: o => `<span title="${esc(o[k] || '')}">${hhmm(o[k]) || '<span class="dim">—</span>'}</span>` })),
    { id: 'wait', title: '外送員留店時間', value: o => o.rider_wait_seconds ?? (over10(o) ? departGap(o) : null), html: o => over10(o) ? `<span class="badge badge-warning">⚠ ${dur(o.rider_wait_seconds ?? departGap(o))}</span>` : dur(o.rider_wait_seconds) },
    { id: 'late', title: '遲到', value: o => isLate(o) ? o.late_seconds : null, html: o => isLate(o) ? `<span class="badge badge-danger">${dur(o.late_seconds)}</span>` : '' },
    { id: 'payment', title: '付款', value: o => o.payment, html: o => esc(o.payment || '') },
    { id: 'settle', title: '結算金額', num: 1, value: o => o.settle_amount, html: o => fmt(o.settle_amount) },
    { id: 'distance', title: '距離 km', num: 1, value: o => o.distance_km, html: o => o.distance_km ?? '' },
    { id: 'd7', title: 'D7', value: o => o.d7 === 'Y' || o.d7 === 'N' ? o.d7 : null, html: o => yn(o.d7) },
    { id: 'd25', title: 'D25', value: o => o.d25 === 'Y' || o.d25 === 'N' ? o.d25 : null, html: o => yn(o.d25) },
    { id: 'address', title: '顧客詳細地址', value: o => o.address_detail, html: o => esc(o.address_detail || '') },
  ] });
  const filtered = () => { const q = params(); const t = tabTest[q.tab] ? q.tab : 'all'; const s = (q.q || '').trim(); return orders.filter(o => tabTest[t](o) && (!s || o.store_order_no.includes(s) || o.reg_order_id.includes(s)) && (!q.pay || (o.payment || '未填') === q.pay) && (!q.dis || o.dispatch_type === q.dis)); };
  const draw = () => {
    const q = params(), rows = filtered(), t = tabTest[q.tab] ? q.tab : 'all';
    document.querySelectorAll('#oTabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === t)));
    $('oCount').textContent = `${slash(from)} – ${slash(to)} · 共 ${rows.length} 筆`;
    table.setRows(rows);
  };
  $('oTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { patch({ tab: b.dataset.tab === 'all' ? '' : b.dataset.tab }); draw(); } });
  $('oQ').addEventListener('input', () => { patch({ q: $('oQ').value.trim() }); draw(); });
  $('oPay').addEventListener('change', () => { patch({ pay: $('oPay').value }); draw(); });
  $('oDis').addEventListener('change', () => { patch({ dis: $('oDis').value }); draw(); });
  $('csvBtn').addEventListener('click', () => csv(`外送訂單_${store()}_${from}_${to}.csv`,
    ['店號', '日期', '店內訂單編號', '派單', ...TIME_COLS.map(([, n]) => n), '外送員留店時間', '出發>10分', '遲到時間', '付款方式', '配送費', '餐點金額', '結算金額', '距離km', 'D7', 'D25', '顧客詳細地址'],
    table.rows().map(o => [o.store_code, o.biz_date, o.store_order_no, o.dispatch_type, ...TIME_COLS.map(([k]) => o[k] || ''), dur(o.rider_wait_seconds), over10(o) ? 'Y' : '', dur(o.late_seconds), o.payment, o.delivery_fee, o.meal_amount, o.settle_amount, o.distance_km, o.d7, o.d25, o.address_detail])));
  draw();
}

/* ---------- D365 原物料進出存 ---------- */
const MOVES = [['received', '有進貨'], ['returned', '有退貨'], ['transfer_in', '調撥借入'], ['transfer_out', '調撥借出'], ['waste', '有損耗'], ['count_diff', '有盤盈虧'], ['other', '其他'], ['count_sheet_diff', '盤點單差異']];
const D365_TABLE = [['sku', '貨號'], ['item_name', '品名'], ['unit', '單位'], ['opening', '期初結存', 1], ['received', '本期進貨', 1], ['returned', '本期退貨', 1], ['transfer_in', '調撥借入', 1], ['transfer_out', '調撥借出', 1], ['waste', '損耗', 1], ['count_diff', '總盤盈虧', 1], ['other', '其他', 1], ['usage', '銷售用量', 1], ['closing', '期末結存', 1], ['stock_days', '庫存天數', 1], ['w_pct', 'W 損耗率', 1], ['l_pct', 'L 盤盈虧率', 1], ['wl_pct', 'W+L', 1]];
const noMove = r => MOVES.slice(0, 8).every(([k]) => !r[k]);
async function d365Page(p, alive) {
  const last = latest('d365');
  head('D365', '原物料進出存明細', '');
  if (!last) return empty('d365');
  const to = p.to || last, from = p.from || to;
  rangeTools(from, to, false, last);
  const raw = await db.rows('d365', store(), from, to);
  if (!alive()) return;
  $('subtitle').innerHTML = `${esc(storeLabel())} · 資料範圍 ${slash(earliest('d365'))} – ${slash(last)}（${coverage.d365.size} 天）`;
  const days = new Set(raw.map(r => r.biz_date));
  if (!raw.length) { $('view').innerHTML = '<div class="card blank">這段期間沒有 D365 資料。</div>'; return; }
  const m = new Map();
  for (const r of raw) {
    let a = m.get(r.sku);
    if (!a) { m.set(r.sku, a = { ...r, ...Object.fromEntries(FLOWS.map(k => [k, 0])) }); }
    for (const k of FLOWS) a[k] += r[k] || 0;
    a.closing = r.closing; a.stock_days = r.stock_days; a.item_name = r.item_name;
  }
  const items = [...m.values()];
  for (const a of items) { for (const k of FLOWS) a[k] = Math.round(a[k] * 1e4) / 1e4; const rate = v => a.usage ? v / a.usage : (v ? null : 0); a.w_pct = rate(a.waste); a.l_pct = rate(a.count_diff); a.wl_pct = rate(a.waste + a.count_diff); }
  $('view').innerHTML = `
  <div class="summary">
    <div class="card stat-card"><div class="stat"><p class="stat-label">品項數</p><div class="stat-row"><p class="stat-value">${items.length}</p></div><p class="stat-description">有異動 ${items.filter(r => !noMove(r)).length} 項 · ${days.size} 天</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">本期進貨品項</p><div class="stat-row"><p class="stat-value">${items.filter(r => r.received).length}</p></div><p class="stat-description">退貨 ${items.filter(r => r.returned).length} 項・調撥 ${items.filter(r => r.transfer_in || r.transfer_out).length} 項</p></div></div>
    <div class="card stat-card warn"><div class="stat"><p class="stat-label">損耗品項</p><div class="stat-row"><p class="stat-value">${items.filter(r => r.loss_total).length}</p></div><p class="stat-description">損耗＋盤盈虧＋其他不為 0</p></div></div>
    <div class="card stat-card ${items.some(r => r.closing < 0) ? 'warn' : ''}"><div class="stat"><p class="stat-label">期末結存為負</p><div class="stat-row"><p class="stat-value">${items.filter(r => r.closing < 0).length}</p></div><p class="stat-description">為 0：${items.filter(r => !r.closing).length} 項</p></div></div>
  </div>
  <div class="card"><div class="sec-head"><div><h2>品項明細</h2><p class="muted">${from === to ? md(to) : `${md(from)} – ${md(to)}：期初取第一天、期末取最後一天，其餘加總`} · 可點欄位排序 · 篩選條件會保留在網址，可直接分享</p></div></div>
    <div class="filters"><input class="input" type="search" id="fQ" placeholder="搜尋貨號或品名，例如 RM-001 或 撻皮" autocomplete="off"><button class="btn btn-sm" id="fClear">清除篩選</button><span class="tools" id="dTools"><button class="btn btn-sm" id="csvBtn">${ic('download')}匯出 CSV</button></span></div>
    <div class="chips" id="fMoves"><span class="chl">異動類型</span>${MOVES.map(([k, n]) => `<button type="button" class="chip" data-move="${k}" aria-pressed="false">${n}</button>`).join('')}</div>
    <div class="chips" id="fApplied"></div>
    <div class="table-wrap" id="dTable"></div><p class="muted" id="dCount" style="margin-top:10px"></p></div>`;
  const ids = { q: 'fQ' };
  const fill = () => { $('fQ').value = params().q || ''; };
  const filtered = () => {
    const q = params(), moves = (q.moves || '').split(',').filter(Boolean), s = (q.q || '').trim().toLowerCase();
    const rows = items.filter(r => !ignored.d365.has(r.sku) && (!s || r.sku.toLowerCase().includes(s) || (r.item_name || '').toLowerCase().includes(s))
      && (!moves.length || moves.some(k => r[k])));
    return { rows, moves };
  };
  const q0 = params();
  const table = dataTable($('dTable'), { key: 'd365', toolbar: $('dTools'), empty: '沒有符合的品項',
    sort: q0.sort === 'none' ? null : q0.sort ? { id: q0.sort, dir: q0.dir || 'asc' } : { id: 'usage', dir: 'asc' },
    onSort: st => patch({ sort: st ? st.id : 'none', dir: st ? st.dir : '' }),
    columns: D365_TABLE.map(([k, t, isNum]) => ({ id: k, title: t, num: !!isNum, fixed: k === 'item_name',
      value: r => k.endsWith('_pct') ? (r[k] || null) : isNum ? (r[k] || null) : r[k],
      html: r => { const x = r[k];
        if (k === 'sku') return `<span class="dim">${esc(x)}</span>`;
        if (k === 'item_name') return `<strong>${esc(x || '')}</strong>`;
        if (!isNum) return esc(x || '');
        if (k.endsWith('_pct')) return x ? `<span class="${x > 0 ? 'neg' : 'up'}">${pctTxt(x)}</span>` : '—';
        return x ? `<span class="${x < 0 ? 'neg' : ''}">${fmt(x, 2)}</span>` : '—'; } })) });
  const LABEL = { q: '搜尋' };
  const draw = () => {
    const { rows, moves } = filtered(), q = params();
    document.querySelectorAll('#fMoves [data-move]').forEach(b => b.setAttribute('aria-pressed', String(moves.includes(b.dataset.move))));
    const applied = Object.keys(LABEL).filter(k => q[k]).map(k => `<button type="button" class="chip applied" data-drop="${k}">${LABEL[k]}：${esc(q[k])} ✕</button>`)
      .concat(moves.map(mv => `<button type="button" class="chip applied" data-dropmove="${mv}">${MOVES.find(x => x[0] === mv)?.[1]} ✕</button>`));
    $('fApplied').innerHTML = applied.length ? '<span class="chl">已套用</span>' + applied.join('') : '';
    $('fApplied').hidden = !applied.length;
    table.setRows(rows);
    $('dCount').innerHTML = `符合 ${rows.length} 筆（共 ${items.length} 項）${hiddenNote(items.filter(r => ignored.d365.has(r.sku)).length)}`;
  };
  fill();
  for (const [k, id] of Object.entries(ids)) $(id).addEventListener(id === 'fQ' || $(id).tagName === 'INPUT' ? 'input' : 'change', () => { const upd = { [k]: $(id).value.trim() }; patch(upd); draw(); });
  $('fMoves').addEventListener('click', e => { const b = e.target.closest('[data-move]'); if (!b) return; const cur = new Set((params().moves || '').split(',').filter(Boolean)); cur.has(b.dataset.move) ? cur.delete(b.dataset.move) : cur.add(b.dataset.move); patch({ moves: [...cur].join(',') }); draw(); });
  $('fApplied').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.drop) patch({ [b.dataset.drop]: '' });
    else patch({ moves: (params().moves || '').split(',').filter(x => x && x !== b.dataset.dropmove).join(',') });
    fill(); draw();
  });
  $('fClear').addEventListener('click', () => { setHash('d365', { from: params().from, to: params().to }, true); fill(); draw(); });
  $('csvBtn').addEventListener('click', () => csv(`D365_${store()}_${from}_${to}.csv`, D365_TABLE.map(x => x[1]),
    table.rows().map(r => [...D365_TABLE.map(([k]) => k.endsWith('_pct') ? (r[k] === null ? '' : (r[k] * 100).toFixed(2) + '%') : r[k])])));
  draw();
}

/* ---------- POS 點購明細 ---------- */
async function posPage(p, alive) {
  const last = latest('pos');
  head('POS', '點購明細', '');
  if (!last) return empty('pos');
  const to = p.to || p.date || last, from = p.from || p.date || to;
  rangeTools(from, to, false, last);
  const days = await db.rows('pos', store(), from, to);
  if (!alive()) return;
  $('subtitle').innerHTML = `${esc(storeLabel())} · 資料範圍 ${slash(earliest('pos'))} – ${slash(last)}（${coverage.pos.size} 天）`;
  if (!days.length) { $('view').innerHTML = `<div class="card blank">${from === to ? slash(from) : `${slash(from)} – ${slash(to)}`} 沒有 POS 資料。</div>`; return; }
  // 多天時：數量、金額、折扣加總；同一個 SKU（含選項）合併成一列。
  const K = ['dq', 'da', 'tq', 'ta', 'lq', 'la', 'mq'];
  const add = (m, key, base, src) => { let x = m.get(key); if (!x) m.set(key, x = { ...base, ...Object.fromEntries(K.map(k => [k, 0])) }); for (const k of K) x[k] += src[k] || 0; return x; };
  const itemMap = new Map(), groupMap = new Map(), discMap = new Map();
  const d = { dine_qty: 0, dine_amt: 0, take_qty: 0, take_amt: 0, deliv_qty: 0, deliv_amt: 0 };
  for (const day of days) {
    for (const k of Object.keys(d)) d[k] += day[k] || 0;
    for (const it of day.items || []) add(itemMap, it.sku + '|' + (it.mod || ''), { group: it.group, sku: it.sku, name: it.name, mod: it.mod, price: it.price }, it).price = it.price;
    for (const g of day.groups || []) add(groupMap, g.group || '', { group: g.group }, g);
    for (const x of day.discounts || []) discMap.set(x.name, (discMap.get(x.name) || 0) + (x.amount || 0));
  }
  d.items = [...itemMap.values()]; d.groups = [...groupMap.values()];
  const date = to, rangeTxt = from === to ? `${md(to)}（${wd(to)}）` : `${md(from)} – ${md(to)} · ${days.length} 天`;
  const chTot = d.dine_amt + d.take_amt + d.deliv_amt;
  const disc = [...discMap].map(([name, amount]) => ({ name, amount })).sort((a, b) => a.amount - b.amount);
  const groups = (d.groups || []).map(g => g.group).filter(Boolean);
  $('view').innerHTML = `
  <div class="summary">
    <div class="card stat-card"><div class="stat"><p class="stat-label">內用</p><div class="stat-row"><p class="stat-value">${money(d.dine_amt)}</p></div><p class="stat-description">${fmt(d.dine_qty)} 件 · ${pctTxt(chTot ? d.dine_amt / chTot : NaN)}</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">外帶 / 自取</p><div class="stat-row"><p class="stat-value">${money(d.take_amt)}</p></div><p class="stat-description">${fmt(d.take_qty)} 件 · ${pctTxt(chTot ? d.take_amt / chTot : NaN)}</p></div></div>
    <div class="card stat-card"><div class="stat"><p class="stat-label">外送</p><div class="stat-row"><p class="stat-value">${money(d.deliv_amt)}</p></div><p class="stat-description">${fmt(d.deliv_qty)} 件 · ${pctTxt(chTot ? d.deliv_amt / chTot : NaN)}</p></div></div>
  </div>
    <div class="card"><h2>折扣明細</h2><p class="muted">${rangeTxt} · 合計 ${money(sum(disc, x => x.amount))}</p><div class="dlist" style="margin-top:8px">
      ${disc.map(x => `<div><span>${esc(x.name)}</span><span class="neg">${fmt(x.amount)}</span></div>`).join('') || '<p class="dim">沒有折扣</p>'}</div></div>
  <div class="card"><div class="sec-head"><div><h2>商品明細</h2><p class="muted">${rangeTxt} · 共 ${d.items.length} 個 SKU${hiddenNote(new Set(d.items.filter(it => ignored.pos.has(it.sku)).map(it => it.sku)).size)}</p></div><div class="segmented" role="group" aria-label="檢視方式" id="pTabs"><button type="button" class="segmented-item" data-tab="" aria-pressed="false">商品</button><button type="button" class="segmented-item" data-tab="group" aria-pressed="false">品類小計</button></div></div>
    <div class="filters"><input class="input" type="search" id="pQ" placeholder="搜尋 SKU 或商品名稱"><select class="select" id="pGroup"><option value="">全部品類</option>${groups.map(g => `<option>${esc(g)}</option>`).join('')}</select><span class="tools"><span id="pToolsI"></span><span id="pToolsG"></span><button class="btn btn-sm" id="csvBtn">${ic('download')}匯出 CSV</button></span></div>
    <div class="table-wrap" id="pTable"></div><div class="table-wrap" id="pGTable"></div></div>`;
  const COLS = [['dq', '內用 數量'], ['da', '內用 金額'], ['tq', '外帶 數量'], ['ta', '外帶 金額'], ['lq', '外送 數量'], ['la', '外送 金額']];
  const numCol = ([k, n]) => ({ id: k, title: n, num: 1, value: x => x[k] || null, html: x => x[k] ? `<span class="${x[k] < 0 ? 'neg' : ''}">${fmt(x[k])}</span>` : '—' });
  const itemsT = dataTable($('pTable'), { key: 'pos_items', toolbar: $('pToolsI'), empty: '沒有符合的商品', limit: 200, columns: [
    { id: 'group', title: '品類', value: it => it.group, html: it => `<span class="badge">${esc(it.group || '')}</span>` },
    { id: 'sku', title: 'SKU', value: it => it.sku, html: it => `<span class="dim">${esc(it.sku)}</span>` },
    { id: 'name', title: '商品名稱', fixed: true, value: it => it.name, html: it => `<strong>${esc(it.name)}</strong>${it.mod ? ` <span class="dim">${esc(it.mod)}</span>` : ''}` },
    { id: 'price', title: '單價', num: 1, value: it => it.price, html: it => fmt(it.price) },
    ...COLS.map(numCol),
    { id: 'amt', title: '金額合計', num: 1, value: it => it.da + it.ta + it.la, html: it => `<strong>${fmt(it.da + it.ta + it.la)}</strong>` },
  ] });
  const groupsT = dataTable($('pGTable'), { key: 'pos_groups', toolbar: $('pToolsG'), columns: [
    { id: 'group', title: '品類', fixed: true, value: g => g.group, html: g => `<strong>${esc(g.group || '未分類')}</strong>` },
    ...COLS.map(numCol),
    { id: 'amt', title: '金額合計', num: 1, value: g => g.da + g.ta + g.la, html: g => `<strong>${fmt(g.da + g.ta + g.la)}</strong>` },
  ] });
  const filtered = () => { const q = params(), s = (q.q || '').trim().toLowerCase(); return (d.items || []).filter(it => !ignored.pos.has(it.sku) && (!q.group || it.group === q.group) && (!s || it.sku.toLowerCase().includes(s) || (it.name || '').toLowerCase().includes(s))).sort((a, b) => (b.da + b.ta + b.la) - (a.da + a.ta + a.la)); };
  const draw = () => {
    const q = params(), byGroup = q.tab === 'group';
    document.querySelectorAll('#pTabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === (q.tab || ''))));
    $('pQ').disabled = byGroup;
    $('pTable').hidden = $('pToolsI').hidden = byGroup; $('pGTable').hidden = $('pToolsG').hidden = !byGroup;
    if (byGroup) groupsT.setRows((d.groups || []).filter(g => !q.group || g.group === q.group));
    else itemsT.setRows(filtered());
  };
  $('pQ').value = p.q || ''; $('pGroup').value = p.group || '';
  $('pTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { patch({ tab: b.dataset.tab }); draw(); } });
  $('pQ').addEventListener('input', () => { patch({ q: $('pQ').value.trim() }); draw(); });
  $('pGroup').addEventListener('change', () => { patch({ group: $('pGroup').value }); draw(); });
  $('csvBtn').addEventListener('click', () => params().tab === 'group'
    ? csv(`POS品類_${store()}_${from}_${to}.csv`, ['品類', ...COLS.map(c => c[1])], groupsT.rows().map(g => [g.group, ...COLS.map(([k]) => g[k])]))
    : csv(`POS商品_${store()}_${from}_${to}.csv`, ['品類', 'SKU', '商品名稱', '選項', '單價', ...COLS.map(c => c[1])], itemsT.rows().map(it => [it.group, it.sku, it.name, it.mod, it.price, ...COLS.map(([k]) => it[k])])));
  draw();
}

/* ---------- 忽略名單（管理員） ---------- */
async function ignorePage(p, alive) {
  head('忽略名單', '忽略名單', '');
  const data = await db.catalog();
  await loadIgnored();
  if (!alive()) return;
  const kind = p.kind === 'pos' ? 'pos' : 'd365';
  const all = (data || []).filter(r => r.kind === kind);
  const count = k => (data || []).filter(r => r.kind === k && ignored[k].has(r.sku)).length;
  $('view').innerHTML = `
  <div class="card"><div class="sec-head"><div><h2>${kind === 'pos' ? 'POS 商品明細' : 'D365 品項明細'}</h2><p class="muted" id="iInfo"></p></div>
    <div class="segmented" role="group" aria-label="資料種類" id="iKinds"><button type="button" class="segmented-item" data-kind="d365" aria-pressed="false">D365（已忽略 ${count('d365')}）</button><button type="button" class="segmented-item" data-kind="pos" aria-pressed="false">POS（已忽略 ${count('pos')}）</button></div></div>
    <div class="filters"><input class="input" type="search" id="iQ" placeholder="搜尋貨號 / SKU 或品名" autocomplete="off"><select class="select" id="iShow"><option value="">全部品項</option><option value="on">只看已忽略</option><option value="off">只看未忽略</option></select><span class="tools" id="iTools"></span></div>
    <div class="table-wrap" id="iTable"></div></div>`;
  const table = dataTable($('iTable'), { key: 'ignore_' + kind, toolbar: $('iTools'), empty: '沒有符合的品項', limit: 500,
    sort: { id: 'sku', dir: 'asc' }, rowClass: r => ignored[kind].has(r.sku) ? 'ignored' : '',
    columns: [
      { id: 'on', title: '忽略', fixed: true, value: r => ignored[kind].has(r.sku) ? 1 : 0, html: r => `<input type="checkbox" role="switch" class="switch" aria-label="忽略 ${esc(r.name || r.sku)}" data-sku="${esc(r.sku)}" ${ignored[kind].has(r.sku) ? 'checked' : ''}>` },
      { id: 'sku', title: kind === 'pos' ? 'SKU' : '貨號', value: r => r.sku, html: r => `<span class="dim">${esc(r.sku)}</span>` },
      { id: 'name', title: '品名', fixed: true, value: r => r.name, html: r => `<strong>${esc(r.name || '')}</strong>` },
      { id: 'item_group', title: kind === 'pos' ? '品類' : '類別', value: r => r.item_group, html: r => esc(r.item_group || '') },
    ] });
  const draw = () => {
    const q = params(), s = (q.q || '').trim().toLowerCase();
    document.querySelectorAll('#iKinds button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
    const rows = all.filter(r => (!s || r.sku.toLowerCase().includes(s) || (r.name || '').toLowerCase().includes(s))
      && (!q.show || (q.show === 'on') === ignored[kind].has(r.sku)));
    table.setRows(rows);
    $('iInfo').textContent = `目前資料裡共 ${all.length} 項 · 已忽略 ${all.filter(r => ignored[kind].has(r.sku)).length} 項 · 符合 ${rows.length} 項 · 打開開關的品項不會出現在明細表`;
  };
  $('iQ').value = p.q || ''; $('iShow').value = p.show || '';
  $('iKinds').addEventListener('click', e => { const b = e.target.closest('[data-kind]'); if (b) setHash('ignore', { kind: b.dataset.kind }); });
  $('iQ').addEventListener('input', () => { patch({ q: $('iQ').value.trim() }); draw(); });
  $('iShow').addEventListener('change', () => { patch({ show: $('iShow').value }); draw(); });
  $('iTable').addEventListener('change', async e => {
    const box = e.target.closest('input[data-sku]'); if (!box) return;
    const sku = box.dataset.sku, on = box.checked, row = all.find(r => r.sku === sku);
    box.disabled = true;
    let error = null;
    try { await db.setIgnore(kind, sku, row?.name || null, on); } catch (e) { error = e; }
    box.disabled = false;
    if (error) { box.checked = !on; alertBox(`儲存失敗：${error.message}`); return; }
    on ? ignored[kind].add(sku) : ignored[kind].delete(sku);
    box.closest('tr')?.classList.toggle('ignored', on);
    $('iKinds').querySelector(`[data-kind="${kind}"]`).textContent = `${kind === 'pos' ? 'POS' : 'D365'}（已忽略 ${ignored[kind].size}）`;
    $('iInfo').textContent = $('iInfo').textContent.replace(/已忽略 \d+ 項/, `已忽略 ${all.filter(r => ignored[kind].has(r.sku)).length} 項`);
  });
  draw();
}
const alertBox = msg => { const el = document.createElement('p'); el.className = 'status error'; el.textContent = msg; $('view').prepend(el); setTimeout(() => el.remove(), 5000); };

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
  head('管理', '匯入資料', '');
  $('view').innerHTML = `<div class="grid2 even">${ZONES.map(z => `
    <div class="card"><h2>${z.title}</h2><p class="muted">${z.note}</p>
      <label class="drop" data-zone="${z.id}" style="margin-top:14px"><input type="file" multiple accept=".xlsx,.xls,.XLS,.XLSX">${ic('upload')}<strong>拖曳檔案到這裡</strong> 或 點選選擇檔案<br><small>可一次選多個檔案</small></label>
      <div class="table-wrap"><table style="margin-top:14px" hidden><thead><tr><th>檔案</th><th>檔案內日期</th><th>內容</th><th>狀態</th></tr></thead><tbody></tbody></table></div>
      <p class="muted" data-db="${z.id}" style="margin-top:10px">${dbLine(z.id)}</p></div>`).join('')}</div>
  <div class="card" id="gap"></div>`;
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
const BADGE = { '': 'badge-success', cat: '', warn: 'badge-warning', miss: 'badge-danger' };
async function importFiles(zone, files, table) {
  table.hidden = false;
  const tbody = table.querySelector('tbody');
  files.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  // 第一步：全部解析
  const jobs = [];
  for (const file of files) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${esc(file.name)}</td><td class="dim">—</td><td class="dim">—</td><td><span class="badge">解析中…</span></td>`;
    tbody.prepend(tr);
    const set = (dates, summary, status, cls = '') => { tr.children[1].innerHTML = dates; tr.children[2].innerHTML = summary; tr.children[3].innerHTML = `<span class="badge ${BADGE[cls] || ''}">${status}</span>`; };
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
      await db.importRows(parsed.kind, parsed.store, ds, parsed.rows);
      const status = !old ? '已匯入' : ds.length === 1 ? '覆蓋舊資料' : `覆蓋 ${old} 天${ds.length - old ? `・新增 ${ds.length - old} 天` : ''}`;
      set(dateTxt, summary, status, old ? 'warn' : '');
      if (parsed.store === store()) for (const d of ds) coverage[IMPORT_KIND[parsed.kind]].add(d);
      else if (!stores.includes(parsed.store)) { const current = store(); stores.push(parsed.store); stores.sort(); $('store').innerHTML = byName(stores).map(storeOption).join(''); $('store').value = current; } // 重建選單前先記住目前門店，避免跳到別間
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
      <div class="filters"><input class="input" type="search" placeholder="搜尋店名" data-q><select class="select" data-s>${all.map(storeOption).join('')}</select>
      <button type="button" class="btn btn-primary" data-ok>確認匯入</button><button type="button" class="btn" data-no>取消</button></div>`;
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
  const data = await db.coverage(code).catch(() => []);
  return new Set(data.filter(r => r.kind === kind).map(r => r.biz_date));
}
function renderGapCard() {
  const el = $('gap'); if (!el) return;
  if (!gaps) { el.innerHTML = '<h2>資料完整度</h2><p class="muted">還沒有任何資料。匯入後會從四種資料都有的第一天開始逐日檢查。</p>'; return; }
  const range = list => list.length ? (list.length === 1 ? md(list[0]) : `${md(list[0])} – ${md(list[list.length - 1])}`) : '無缺漏';
  el.innerHTML = `<h2>資料完整度</h2>
    <div class="summary" style="margin-top:14px">${KINDS.map(([k, n]) => `<div class="card stat-card ${gaps.per[k].length ? 'warn' : ''}"><div class="stat"><p class="stat-label">${n} 缺漏</p><div class="stat-row"><p class="stat-value">${gaps.per[k].length} 天</p></div><p class="stat-description">${range(gaps.per[k])}</p></div></div>`).join('')}</div>
    <div class="sec-head" style="margin-top:18px"><h2 style="font-size:1rem">缺漏清單</h2><span class="muted" style="margin:0">只列出有缺資料的日期，新的在上 · 共 ${gaps.list.length} 天</span></div>
    ${gaps.list.length ? `<div class="table-wrap"><table class="table table-compact" style="margin-top:8px"><thead><tr class="table-row"><th class="table-heading">日期</th>${KINDS.map(([, n]) => `<th class="table-heading">${n}</th>`).join('')}</tr></thead><tbody>
      ${gaps.list.map(d => `<tr class="table-row"><td class="table-cell">${md(d)}（${wd(d)}）</td>${KINDS.map(([k]) => coverage[k].has(d) ? '<td class="table-cell"><span class="badge badge-success">✓</span></td>' : '<td><span class="badge badge-danger">缺</span></td>').join('')}</tr>`).join('')}
    </tbody></table></div>` : '<p class="blank">全部齊全 ✓</p>'}`;
}

/* ---------- 上傳到 OneDrive（管理員） ---------- */
const oneDriveCall = (action, method, body) => backend('/onedrive/' + action, method, body);
function oneDrivePage(q, alive) {
  return createOneDrivePage({ call: oneDriveCall, callRaw: path => backendRaw('/onedrive/' + path), view: $('view'), head, isAlive: alive, goRules: () => setHash('msgrules', {}) }).show();
}
function filesPage(q, alive) {
  return createFilesPage({ call: oneDriveCall, callRaw: path => backendRaw('/onedrive/' + path), view: $('view'), head, isAlive: alive, path: q.path || '', go: path => setHash('files', { path }), goRules: () => setHash('msgrules', {}) }).show();
}
// 檔案庫：能進資料中心的帳號都看得到；管理員才有上傳、新增資料夾、移動。
function libraryPage(q, alive) {
  return createFilesPage({ library: true, manage: !!me.is_admin, call: (action, method, body) => backend('/library/' + action, method, body), callRaw: path => backendRaw('/library/' + path), view: $('view'), head, isAlive: alive, path: q.path || '', go: path => setHash('library', { path }) }).show();
}
function msgRulesPage(q, alive) {
  return createRulesPage({ call: oneDriveCall, view: $('view'), head, isAlive: alive, back: () => setHash('onedrive', {}) }).show();
}

/* ---------- 分店資料更新（管理員）：Google Places API 金鑰與更新頻率 ---------- */
function placesPage(q, alive) {
  const soldout = createSoldoutSettings({ call: (action, method, body) => backend('/soldout/' + action, method, body), isAlive: alive });
  return createPlacesPage({ call: (action, method, body) => backend('/places/' + action, method, body), view: $('view'), head, isAlive: alive, extra: el => soldout.mount(el) }).show();
}

/* ---------- 測試專區（管理員）：還沒正式上線的功能，清單在 lab-page.mjs ---------- */
function labPage(q, alive) {
  return createLabPage({ view: $('view'), head, isAlive: alive, params: q, ctx: { db, catering: db.catering, promos: db.promos, backend, store, nameOf, storeNames } }).show();
}

start().catch(e => showGate('login', '發生錯誤：' + e.message));

/* ---------- 門市售完查詢：官網各門市售完快照 ---------- */
function soldoutPage(q, alive) {
  return createSoldoutPage({ load: () => backend('/soldout/latest'), view: $('view'), head, isAlive: alive }).show();
}

/* ---------- 代碼對照：官網餐點代碼與優惠券 product_code ---------- */
function codesPage(q, alive) {
  return createCodesPage({ load: () => backend('/soldout/codes'), view: $('view'), head, isAlive: alive }).show();
}
