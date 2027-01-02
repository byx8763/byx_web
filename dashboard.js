const PAGE_INFO = {
  home:['主畫面','主畫面'], staff:['員工資料管理','人事'], coupons:['優惠券查詢','營運'], restaurants:['餐廳資料','營運'], catering:['外賣紀錄','營運'], accounts:['帳號管理','系統'], logins:['登入紀錄','系統'],
  delivery:['外送訂單','PMS 營運'], sales:['銷售報表','PMS 營運'], product:['產品管理','PMS 營運'], revenue:['營業額分析','PMS 營運'], ranking:['今日營業額排行','PMS 營運'],
};
const PMS_PAGES = ['delivery','sales','product','revenue','ranking'];
// 舊網址：體檢已併入員工資料頁。
const PAGE_ALIAS = {health:'staff'};
let currentPage = 'home';
// 目前頁面記在網址的 # 後面（例如 #sales），重新整理或分享連結時會回到同一頁。
function pageFromHash() { const hash = decodeURIComponent(location.hash.slice(1).split('?')[0]), page = Object.hasOwn(PAGE_ALIAS, hash) ? PAGE_ALIAS[hash] : hash; return Object.hasOwn(PAGE_INFO, page) ? page : 'home'; }
function syncHash() {
  if (pageFromHash() === currentPage && !Object.hasOwn(PAGE_ALIAS, location.hash.slice(1)) && (currentPage !== 'home' || !location.hash)) return;
  history.replaceState(history.state, '', currentPage === 'home' ? location.pathname + location.search : '#' + currentPage);
}
window.addEventListener('hashchange', () => { if (document.body.classList.contains('signed-in')) { showPage(pageFromHash()); syncHash(); } });
const mobileNav = window.matchMedia('(max-width: 800px)');

/* ---------- 手機側欄（抽屜） ---------- */
function setMenu(open) {
  const show = open && mobileNav.matches;
  $('sidebar').classList.toggle('open', show);
  $('navBackdrop').hidden = !show;
  $('menuOpen').setAttribute('aria-expanded', String(show));
  $('menuTop').setAttribute('aria-expanded', String(show));
}
$('menuOpen').addEventListener('click', () => setMenu(!$('sidebar').classList.contains('open')));
$('menuTop').addEventListener('click', () => setMenu(!$('sidebar').classList.contains('open')));

/* ---------- 外觀：淺色、深色、跟隨系統（和資料中心共用設定） ---------- */
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function showTheme() {
  const value = window.sdTheme?.get() || 'system';
  document.querySelectorAll('[data-theme-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeSet === value)));
  const dark = value === 'dark' || (value === 'system' && darkQuery.matches);
  $('mTheme').setAttribute('aria-label', dark ? '切換淺色模式' : '切換深色模式');
  $('mTheme').querySelector('use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
}
document.querySelectorAll('[data-theme-set]').forEach(b => b.addEventListener('click', () => { window.sdTheme?.set(b.dataset.themeSet); showTheme(); }));
$('mTheme').addEventListener('click', () => { const v = window.sdTheme?.get() || 'system'; const dark = v === 'dark' || (v === 'system' && darkQuery.matches); window.sdTheme?.set(dark ? 'light' : 'dark'); showTheme(); });
darkQuery.addEventListener('change', showTheme);
showTheme();
$('navBackdrop').addEventListener('click', () => setMenu(false));
document.addEventListener('keydown', event => { if (event.key === 'Escape') setMenu(false); });
mobileNav.addEventListener('change', () => setMenu(false));

function showPage(page) {
  if (!canView(page)) page = 'home';
  if (!window.PMSHost.canLeave(page)) return;
  setMenu(false);
  window.PMSHost.showPage(page);
  $('homePage').hidden = page !== 'home'; $('couponPage').hidden = page !== 'coupons'; $('restaurantPage').hidden = page !== 'restaurants';
  $('staffPage').hidden = page !== 'staff'; $('accountsPage').hidden = page !== 'accounts'; $('loginsPage').hidden = page !== 'logins';
  $('add').hidden = page !== 'staff';
  currentPage = page;
  syncHash();
  const [title, crumb] = PAGE_INFO[page];
  $('pageTitle').textContent = page === 'home' ? homeGreeting() : title; $('pageCrumb').textContent = crumb; $('mTitle').textContent = title;
  document.title = `${title}｜管理平台`;
  document.querySelectorAll('[data-page]').forEach(b => {
    const on = b.dataset.page === page || (b.dataset.tabGroup === 'pms' && PMS_PAGES.includes(page));
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
  if (page === 'staff') renderStaff();
  if (page === 'home') { renderHome(); if (!couponLoaded && !coupons.length) { couponLoaded = true; refreshCoupons(); } }
  if (page === 'catering') showCatering(); else hideCatering();
  if (page === 'restaurants') window.Restaurants?.show();
  if (page === 'accounts') window.Accounts?.show();
  if (page === 'logins') window.LoginRecords?.show();
  if (page === 'coupons' && !couponLoaded) { couponLoaded = true; refreshCoupons(); }
  window.scrollTo(0, 0);
}
document.addEventListener('click', event => {
  const target = event.target.closest('[data-page],[data-go]');
  // PMS 頁面的 section 也帶 data-page（記錄目前頁面），頁面內的點擊不能當成換頁，否則會捲回頂端。
  if (!target || target.id === 'pmsPage') return;
  if (target.dataset.filter) showStaffByDue(target.dataset.filter);
  // 已經在外賣紀錄裡，再點選單就回到訂單清單。
  if (target.dataset.page === 'catering' && currentPage === 'catering') history.replaceState(history.state, '', '#catering');
  showPage(target.dataset.page || target.dataset.go);
});

/* ---------- 外賣紀錄：頁面和資料與資料中心「測試專區」共用，第一次打開才載入 ---------- */
let cateringHost = null, cateringTurn = 0;
function hideCatering() { cateringTurn++; $('cateringPage').hidden = true; cateringHost?.clear(); }
async function showCatering() {
  const turn = ++cateringTurn, section = $('cateringPage'); section.hidden = false;
  // 剛登入或重新整理時還不知道是哪個帳號（me 暫時是管理員），等權限讀完由 applyPageAccess 再叫一次，否則會列出全部門店。
  if (!document.body.classList.contains('access-ready')) { section.innerHTML = '<p class="blank">讀取中…</p>'; return; }
  try {
    const [host] = await Promise.all([import('./catering/host.mjs?v=20270102d'), window.StoreDirectory.ready]);
    if (turn !== cateringTurn) return;
    cateringHost = host;
    const stores = Object.fromEntries((me.is_admin ? window.StoreDirectory.codes() : me.stores || []).map(code => [code, window.StoreDirectory.shortName(code)]));
    if (!Object.keys(stores).length) throw new Error('門店清單載入失敗，請重新整理');
    await host.open({section, params:Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || '')), stores, defaultStore:me.stores?.[0] || '', azure:() => authMode === 'azure', client:() => client, backend});
  } catch (e) { if (turn === cateringTurn) section.innerHTML = `<p class="card blank" role="alert">外賣紀錄讀取失敗：${escapeText(e.message)}</p>`; }
}

/* ---------- 主畫面：營運總覽 ---------- */
function homeGreeting() {
  const now = new Date(), hour = now.getHours();
  const greeting = hour < 5 ? '晚安' : hour < 11 ? '早安' : hour < 18 ? '午安' : '晚安';
  return `${greeting}，今天是 ${now.getMonth() + 1} 月 ${now.getDate()} 日（週${'日一二三四五六'[now.getDay()]}）`;
}
// 主畫面「目前新品及促銷活動」：由管理員在資料中心「測試專區」設定。一般帳號沒有活動或讀不到時，整個區塊不顯示。
const PROMO_PAGE = 'store-data/#lab?t=promos';
let promoList = [], promoError = '', promoModel = null;
async function loadPromos() {
  promoList = []; promoError = ''; $('homePromoCard').hidden = true;
  // 設定與修改只有管理員看得到；其他帳號直接隱藏。
  $('promoSettings').hidden = $('promoEdit').hidden = !me.is_admin;
  try {
    promoModel ||= await import('./store-data/lab/promo-model.mjs?v=20270102a');
    if (authMode === 'azure') promoList = await backend('/promos') || [];
    else {
      const {data,error} = await client.from('promo_periods').select('*');
      if (error) throw ['42P01','PGRST205'].includes(error.code) ? new Error('資料表還沒建立，請先在 Supabase 執行 SQL') : error;
      promoList = data;
    }
  } catch (e) { promoError = e.message; }
  renderPromos();
}
// 主畫面一直開著時，過了午夜就重新整理活動，結束的檔期立刻消失。
let promoDay = '';
setInterval(() => { const day = promoModel?.taipeiToday(); if (day && promoDay && day !== promoDay) renderPromos(); }, 30000);
function renderPromos() {
  let html = '';
  if (promoError) html = `<p class="blank">讀取失敗：${escapeText(promoError)}</p>`;
  else {
    const {KINDS, remindersOf, taipeiToday, rangeText, itemsText} = promoModel;
    promoDay = taipeiToday();
    html = remindersOf(promoList, promoDay).map(({p,r}) => `<button type="button" class="reminder" aria-haspopup="dialog" data-promo="${escapeText(p.id)}"><span><strong>${escapeText(p.name)} · ${KINDS[p.kind]}</strong><small>${escapeText(rangeText(p))}　${escapeText(itemsText(p))}</small></span><span class="status ${r.state}">${r.label}</span></button>`).join('');
  }
  $('homePromos').innerHTML = html || '<p class="blank">目前沒有新品或促銷活動。</p>';
  $('homePromoCard').hidden = !me.is_admin && (!!promoError || !html);
}
// 點活動：在主畫面直接跳出視窗看詳細資料，要修改才前往資料中心。
$('homePromos').addEventListener('click', event => {
  const button = event.target.closest('[data-promo]'), p = button && promoList.find(x => x.id === button.dataset.promo); if (!p) return;
  const {KINDS, reminderOf, taipeiToday, rangeText} = promoModel, r = reminderOf(p, taipeiToday());
  $('promoTitle').textContent = p.name;
  $('promoBody').innerHTML = `<dl class="promo-info"><div><dt>類型</dt><dd>${KINDS[p.kind]}</dd></div><div><dt>期間</dt><dd>${escapeText(rangeText(p))}</dd></div>${r ? `<div><dt>狀態</dt><dd><span class="status ${r.state}">${r.label}</span></dd></div>` : ''}${p.note ? `<div><dt>備註</dt><dd class="promo-note">${escapeText(p.note)}</dd></div>` : ''}</dl>
    <p class="sub-label">商品（${p.items.length} 項）</p><ul class="promo-items">${p.items.map(i => `<li><span><strong>${escapeText(i.name)}</strong>${i.code ? `<small>${escapeText(i.code)}</small>` : ''}</span><span>${i.price == null ? '—' : '$' + Number(i.price).toLocaleString('en-US')}</span></li>`).join('')}</ul>`;
  $('promoEdit').href = `${PROMO_PAGE}&id=${encodeURIComponent(p.id)}`;
  $('promoDialog').showModal();
});
$('promoClose').onclick = $('promoDone').onclick = () => $('promoDialog').close();
// 點視窗外面也會關閉。
$('promoDialog').addEventListener('click', event => { if (event.target !== $('promoDialog')) return; const box = $('promoDialog').getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) $('promoDialog').close(); });
function renderHome() {
  const items = []; let soon = 0, overdue = 0, longest = 0;
  for (const e of employees) {
    const {age, labor, food} = examsFor(e), state = overallState(labor, food);
    if (state === 'overdue') overdue++; else if (state === 'soon') soon++;
    for (const [type, date, years, result] of [['勞工體檢',e.labor_exam_date,laborYears(age),labor],['供膳體檢',e.food_exam_date,1,food]]) {
      if (!result.due) continue;
      const deadline = addYears(date, years);
      items.push({e,type,result,deadline});
      if (result.state === 'overdue') longest = Math.max(longest, Math.round((Date.now() - deadline) / 86400000));
    }
  }
  $('kpiOverdue').textContent = overdue; $('kpiSoon').textContent = soon;
  $('kpiOverdueNote').textContent = overdue ? `人，最久約 ${longest} 天` : '人';
  items.sort((a,b) => a.deadline - b.deadline);
  if (!hasPermission('health')) items.length = 0;
  const permits = hasPermission('health') ? employees.flatMap(e => permitsDue(e).map(p => ({e, type:p.name, result:p, deadline:p.date ? addYears(p.date, 0) : null}))) : [];
  items.push(...permits.filter(p => p.deadline)); items.sort((a,b) => a.deadline - b.deadline);
  items.push(...permits.filter(p => !p.deadline));
  const training = hasPermission('staff') ? trainingReminders() : [];
  $('homeReminders').innerHTML = items.length + training.length ? items.map(({e,type,result}) => `<button type="button" class="reminder" data-employee="${escapeText(e.id)}"><span><strong>${escapeText(e.name)} · ${type}</strong><small>${result.text ? `到期日：${escapeText(result.text)}` : '外籍勞工，請補上效期'}</small></span><span class="status ${result.state}">${escapeText(result.label)}</span></button>`).join('') +
    training.map(({e,label,rule}) => `<button type="button" class="reminder" data-employee="${escapeText(e.id)}"><span><strong>${escapeText(e.name)} · ${label}</strong><small>${escapeText(rule)}</small></span><span class="status overdue">訓練未完成</span></button>`).join('') : '<p class="blank">目前沒有待處理事項。</p>';
  renderCouponKpi();
}
$('homeReminders').addEventListener('click', event => {
  const button = event.target.closest('[data-employee]'); if (!button) return;
  const e = employees.find(x => String(x.id) === button.dataset.employee); if (!e) return;
  showStaffByDue('all'); showPage('staff'); openStaffEditor(e);
});

function renderCouponKpi() {
  if (!coupons.length) { $('kpiCoupons').textContent = '—'; $('kpiCouponsNote').textContent = couponLoaded ? '尚無資料' : '載入中…'; return; }
  const valid = coupons.filter(couponValid), today = new Date(), week = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7);
  const limit = `${week.getFullYear()}-${String(week.getMonth()+1).padStart(2,'0')}-${String(week.getDate()).padStart(2,'0')}`;
  const ending = valid.filter(c => c.end_date <= limit).length;
  $('kpiCoupons').textContent = valid.length;
  $('kpiCouponsNote').textContent = ending ? `張，7 天內到期 ${ending} 張` : '張';
}
document.addEventListener('coupons-updated', renderCouponKpi);

start();
