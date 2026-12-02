const PAGE_INFO = {
  home:['主畫面','主畫面'], health:['員工體檢管理','人事'], coupons:['優惠券查詢','營運'],
  delivery:['外送訂單','PMS 營運'], sales:['銷售報表','PMS 營運'], product:['產品管理','PMS 營運'],
};
const PMS_PAGES = ['delivery','sales','product'];
const mobileNav = window.matchMedia('(max-width: 800px)');

/* ---------- 手機側欄（抽屜） ---------- */
function setMenu(open) {
  const show = open && mobileNav.matches;
  $('sidebar').classList.toggle('open', show);
  $('navBackdrop').hidden = !show;
  $('menuOpen').setAttribute('aria-expanded', String(show));
}
$('menuOpen').addEventListener('click', () => setMenu(!$('sidebar').classList.contains('open')));
$('navBackdrop').addEventListener('click', () => setMenu(false));
document.addEventListener('keydown', event => { if (event.key === 'Escape') setMenu(false); });
mobileNav.addEventListener('change', () => setMenu(false));

function showPage(page) {
  if (!window.PMSHost.canLeave(page)) return;
  setMenu(false);
  window.PMSHost.showPage(page);
  $('homePage').hidden = page !== 'home'; $('dashboard').hidden = page !== 'health'; $('couponPage').hidden = page !== 'coupons';
  $('add').hidden = page !== 'health';
  const [title, crumb] = PAGE_INFO[page];
  $('pageTitle').textContent = page === 'home' ? homeGreeting() : title; $('pageCrumb').textContent = crumb;
  document.title = `${title}｜管理平台`;
  document.querySelectorAll('[data-page]').forEach(b => {
    const on = b.dataset.page === page || (b.dataset.tabGroup === 'pms' && PMS_PAGES.includes(page));
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
  if (page === 'home') { renderHome(); loadHomeDelivery(); if (!couponLoaded && !coupons.length) { couponLoaded = true; refreshCoupons(); } }
  if (page === 'coupons' && !couponLoaded) { couponLoaded = true; refreshCoupons(); }
  window.scrollTo(0, 0);
}
document.addEventListener('click', event => {
  const target = event.target.closest('[data-page],[data-go]');
  if (!target || target.closest('#rows')) return;
  if (target.dataset.filter) setDueFilter(target.dataset.filter);
  showPage(target.dataset.page || target.dataset.go);
});

/* ---------- 主畫面：營運總覽 ---------- */
function homeGreeting() {
  const now = new Date(), hour = now.getHours();
  const greeting = hour < 5 ? '晚安' : hour < 11 ? '早安' : hour < 18 ? '午安' : '晚安';
  return `${greeting}，今天是 ${now.getMonth() + 1} 月 ${now.getDate()} 日（週${'日一二三四五六'[now.getDay()]}）`;
}
function renderHome() {
  const items = []; let soon = 0, overdue = 0, longest = 0;
  for (const e of employees) {
    const {age, labor, food} = examsFor(e), state = overallState(labor, food);
    if (state === 'overdue') overdue++; else if (state === 'soon') soon++;
    for (const [type, date, years, result] of [['勞工體檢',e.labor_exam_date,age>=65?1:age>=40?3:5,labor],['供膳體檢',e.food_exam_date,1,food]]) {
      if (!result.due) continue;
      const deadline = addYears(date, years);
      items.push({e,type,result,deadline});
      if (result.state === 'overdue') longest = Math.max(longest, Math.round((Date.now() - deadline) / 86400000));
    }
  }
  $('kpiOverdue').textContent = overdue; $('kpiSoon').textContent = soon;
  $('kpiOverdueNote').textContent = overdue ? `人，最久約 ${longest} 天` : '人';
  items.sort((a,b) => a.deadline - b.deadline);
  $('homeReminders').innerHTML = items.length ? items.map(({e,type,result}) => `<button type="button" class="reminder" data-employee="${escapeText(e.id)}"><span><strong>${escapeText(e.name)} · ${type}</strong><small>到期日：${escapeText(result.text)}</small></span><span class="status ${result.state}">${escapeText(result.label)}</span></button>`).join('') : '<p class="empty">目前沒有體檢提醒。</p>';
  renderCouponKpi();
}
$('homeReminders').addEventListener('click', event => {
  const button = event.target.closest('[data-employee]'); if (!button) return;
  const e = employees.find(x => String(x.id) === button.dataset.employee); if (!e) return;
  setDueFilter('all'); showPage('health'); openEditor(e);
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

/* 今日外送：沿用外送訂單頁的預設門市（TWI214，找不到時用第一間）。 */
let deliveryLoadedAt = 0, deliveryLoading = null, deliveryRun = 0;
function taipeiToday() {
  const parts = new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get = type => parts.find(p => p.type === type).value; return `${get('year')}${get('month')}${get('day')}`;
}
const isCancelled = row => row.cancelOrderDateTime != null && String(row.cancelOrderDateTime).trim() !== '';
const orderPlatform = row => String(row.FAName ?? '').endsWith('-FP') ? 'FP' : String(row.FAName ?? '').endsWith('-UE') ? 'UE' : 'OTHER';
function orderHour(row) { const match = [...String(row.deliveryDateTime ?? '').matchAll(/(\d{1,2}):(\d{2})/g)].pop(); const hour = match ? Number(match[1]) : NaN; return hour >= 0 && hour < 24 ? hour : null; }
function renderDeliveryChart(orders) {
  const counts = new Map();
  for (const row of orders) { const hour = orderHour(row); if (hour !== null) counts.set(hour, (counts.get(hour) || 0) + 1); }
  if (!counts.size) { $('deliveryChart').innerHTML = '<p class="empty">今天還沒有外送訂單。</p>'; return; }
  const hours = [...counts.keys()], first = Math.min(10, ...hours), last = Math.max(21, ...hours), max = Math.max(...counts.values());
  const bars = [];
  for (let h = first; h <= last; h++) { const n = counts.get(h) || 0; bars.push(`<span class="bar${n && n >= max * .8 ? ' peak' : ''}" style="height:${Math.max(n / max * 100, n ? 4 : 0)}%" title="${h}:00 ${n} 單"><span class="sr">${h}:00 ${n} 單</span></span>`); }
  $('deliveryChart').innerHTML = `<div class="bars">${bars.join('')}</div><div class="axis"><span>${first}:00</span><span>${Math.round((first + last) / 2)}:00</span><span>${last}:00</span></div>`;
}
async function loadHomeDelivery() {
  if (deliveryLoading || Date.now() - deliveryLoadedAt < 5 * 60 * 1000) return;
  const run = ++deliveryRun;
  deliveryLoading = (async () => {
    try {
      const stores = await window.PMSHost.request('/pms/stores');
      const store = Array.isArray(stores) ? stores.find(s => s.code === 'TWI214') || stores[0] : null;
      if (!store) throw new Error('沒有可查詢的門市');
      const data = await window.PMSHost.request('/pms/orders?' + new URLSearchParams({storeCode:store.code, orderDate:taipeiToday()}));
      if (run !== deliveryRun) return;
      if (data.success !== true || !Array.isArray(data.list)) throw new Error(data.msg || '資料格式不正確');
      const active = data.list.filter(row => !isCancelled(row));
      const fp = active.filter(row => orderPlatform(row) === 'FP').length, ue = active.filter(row => orderPlatform(row) === 'UE').length;
      $('kpiDelivery').textContent = active.length;
      $('kpiDeliveryNote').textContent = `單（不含取消）FP ${fp} · UE ${ue}`;
      $('deliveryStore').textContent = `${store.code} · ${store.name}`;
      renderDeliveryChart(active);
      deliveryLoadedAt = Date.now();
    } catch (error) {
      if (run !== deliveryRun) return;
      $('kpiDelivery').textContent = '—'; $('kpiDeliveryNote').textContent = '無法取得資料';
      $('deliveryChart').innerHTML = `<p class="empty">無法取得外送資料：${escapeText(error.message)}</p>`;
    } finally { if (run === deliveryRun) deliveryLoading = null; }
  })();
}
window.resetHome = () => {
  deliveryLoadedAt = 0; deliveryRun++; deliveryLoading = null;
  $('kpiDelivery').textContent = '—'; $('kpiDeliveryNote').textContent = '載入中…'; $('deliveryStore').textContent = ''; $('deliveryChart').replaceChildren();
};
start();
