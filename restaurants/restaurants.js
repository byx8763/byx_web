/* 餐廳資料：門市店號、名稱、地址與營業時間（資料來源：肯德基官網，見 restaurants/stores.json）。
   營業時間由後端每天 05:00 從官網更新；管理員設定 Google Places API 後，後端定時更新的電話、評分與評論數會覆蓋 stores.json 的值。 */
(() => {
  const DAYS = ['一','二','三','四','五','六','日'];
  const filters = new Set();
  const DATA_URL = new URL('stores.json?v=rating20261203', document.currentScript.src);
  const BASE = new URL('../', document.currentScript.src);
  let stores = [], loading = null, view = 'list', current = [];
  let map = null, markerLayer = null, leafletLoading = null, markers = new Map();
  const el = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // 把連續相同的營業時間合併，例如「週一至五 10:00-23:00」。
  const groups = h => {
    if (h.every(x => x === h[0])) return [['每日', h[0]]];
    const out = [];
    for (let i = 0; i < 7;) {
      let j = i; while (j < 6 && h[j + 1] === h[i]) j++;
      const n = j - i + 1;
      out.push([n === 1 ? '週' + DAYS[i] : n === 2 ? `週${DAYS[i]}、${DAYS[j]}` : `週${DAYS[i]}至${DAYS[j]}`, h[i]]);
      i = j + 1;
    }
    return out;
  };
  // 以台灣時間判斷今天星期幾與目前時刻（分鐘）。
  const taipeiNow = () => {
    const parts = {}; new Intl.DateTimeFormat('en-US', {timeZone:'Asia/Taipei', weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).formatToParts(new Date()).forEach(p => parts[p.type] = p.value);
    return {day: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(parts.weekday), minute: Number(parts.hour) * 60 + Number(parts.minute)};
  };
  const toMinute = t => { const [h, m] = t.split(':'); return Number(h) * 60 + Number(m); };
  const isOpen = (s, now) => { const [a, b] = String(s.hours[now.day] || '').split('-'); return Boolean(a && b) && now.minute >= toMinute(a) && now.minute < toMinute(b); };
  const TESTS = {open: (s, now) => isOpen(s, now), breakfast: s => s.breakfast, driveThru: s => s.driveThru, varies: s => new Set(s.hours).size > 1};
  const telHref = p => /^0\d{1,2}-\d{3,4}-\d{3,4}$/.test(p || '') ? 'tel:+886' + p.slice(1).replace(/-/g, '') : '';
  const phoneLink = s => { const t = telHref(s.phone); return t ? `<a class="store-tel" href="${t}"><svg class="i" aria-hidden="true"><use href="#i-phone"/></svg>${esc(s.phone)}</a>` : ''; };
  const ratingHtml = s => Number.isFinite(s.rating) ? `<span class="store-rating" title="Google 評分"><svg class="i" aria-hidden="true"><use href="#i-star"/></svg>${s.rating.toFixed(1)}<small>${Number(s.reviews || 0).toLocaleString('zh-TW')} 則評論</small></span>` : '';
  const safeMap = url => /^https:\/\/maps\.google\.com\/\?cid=\d+$/.test(url) ? url : '';
  const tags = s => (s.breakfast || s.driveThru) ? `<div class="store-tags">${s.breakfast ? '<span class="store-tag breakfast">供應早餐</span>' : ''}${s.driveThru ? '<span class="store-tag drive">點餐車道</span>' : ''}</div>` : '';
  const icon = id => `<svg class="i store-icon" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  const hourLines = s => groups(s.hours).map(([d, t]) => `<div><span>${esc(d)}</span><span>${esc(t)}</span></div>`).join('');
  const popupHtml = (s, now) => {
    const open = isOpen(s, now), link = safeMap(s.map);
    return `<div class="store-pop"><strong>${esc(s.name)}</strong><span class="store-code">${esc(s.id)}</span> <span class="status ${open ? 'open' : 'overdue'}">${open ? '營業中' : '已打烊'}</span>${ratingHtml(s) ? `<div>${ratingHtml(s)}</div>` : ''}<p>${esc(s.address)}</p>${s.phone ? `<p>${phoneLink(s)}</p>` : ''}<div class="store-hour-list">${hourLines(s)}</div>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">在 Google 地圖開啟</a>` : ''}</div>`;
  };

  // Leaflet 放在 vendor/leaflet，第一次切到地圖時才載入。
  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (!leafletLoading) leafletLoading = new Promise((resolve, reject) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('vendor/leaflet/leaflet.css?v=1.9.4', BASE).href; document.head.append(css);
      const js = document.createElement('script'); js.src = new URL('vendor/leaflet/leaflet.js?v=1.9.4', BASE).href; js.onload = resolve; js.onerror = () => { leafletLoading = null; reject(Error('地圖元件載入失敗')); }; document.head.append(js);
    });
    return leafletLoading;
  }
  async function drawMap(fit = true) {
    if (view !== 'map') return;
    try { await loadLeaflet(); } catch (err) { el('storeMap').textContent = err.message; return; }
    if (!map) {
      map = L.map('storeMap', {scrollWheelZoom: true}).setView([23.7, 120.9], 7);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'}).addTo(map);
      map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>');
      markerLayer = L.layerGroup().addTo(map);
    }
    map.invalidateSize();
    const now = taipeiNow();
    markerLayer.clearLayers(); markers.clear();
    const points = current.filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lng));
    points.forEach(s => {
      const m = L.circleMarker([s.lat, s.lng], {radius: 7, color: '#fff', weight: 2, fillColor: '#a32128', fillOpacity: 0.95}).bindPopup(popupHtml(s, now), {maxWidth: 280}).bindTooltip(s.name, {direction: 'top', offset: [0, -6]});
      markerLayer.addLayer(m); markers.set(s.id, m);
    });
    if (fit && points.length) map.fitBounds(L.latLngBounds(points.map(s => [s.lat, s.lng])), {padding: [30, 30], maxZoom: 15});
  }
  function setView(next) {
    view = next;
    document.querySelectorAll('[data-store-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.storeView === view)));
    el('storeListView').hidden = view !== 'list'; el('storeMapView').hidden = view !== 'map';
    return drawMap();
  }
  async function focusStore(id) {
    const s = stores.find(x => x.id === id); if (!s) return;
    if (!current.includes(s)) current = [...current, s];
    await setView('map');
    if (!map) return;
    map.setView([s.lat, s.lng], 16);
    markers.get(id)?.openPopup();
    el('storeMapView').scrollIntoView({block: 'nearest'});
  }

  function render() {
    if (!stores.length) return;
    const now = taipeiNow(), term = el('storeSearch').value.trim().toLowerCase(), city = el('storeCity').value;
    el('storeTotal').textContent = stores.length;
    el('storeOpen').textContent = stores.filter(s => isOpen(s, now)).length;
    el('storeBreakfast').textContent = stores.filter(s => s.breakfast).length;
    el('storeDrive').textContent = stores.filter(s => s.driveThru).length;
    const list = stores.filter(s => (!city || s.city === city) && (!term || `${s.id} ${s.name} ${s.address} ${s.phone || ''} ${(s.phone || '').replace(/-/g, '')}`.toLowerCase().includes(term)) && [...filters].every(k => TESTS[k](s, now)));
    const sort = el('storeSort').value, byId = (a, b) => a.id.localeCompare(b.id);
    const SORTS = {
      id: byId,
      name: (a, b) => a.name.localeCompare(b.name, 'zh-Hant') || byId(a, b),
      rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || (b.reviews || 0) - (a.reviews || 0) || byId(a, b),
      reviews: (a, b) => (b.reviews || 0) - (a.reviews || 0) || byId(a, b),
      open: (a, b) => isOpen(b, now) - isOpen(a, now) || byId(a, b),
      city: (a, b) => a.city.localeCompare(b.city, 'zh-Hant') || a.district.localeCompare(b.district, 'zh-Hant') || byId(a, b)
    };
    if (SORTS[sort]) list.sort(SORTS[sort]);
    el('storeCount').textContent = `共 ${list.length} 間餐廳`;
    current = list;
    el('storeEmpty').hidden = list.length > 0;
    drawMap();
    el('storeRows').innerHTML = list.map(s => {
      const open = isOpen(s, now), map = safeMap(s.map);
      return `<div class="store-row" role="row">
<div class="store-id" role="cell"><span class="store-code">${esc(s.id)}</span><span class="store-name">${esc(s.name)}</span>${ratingHtml(s)}${tags(s)}</div>
<div class="store-name-col" role="cell"><div class="store-name">${esc(s.name)}</div>${ratingHtml(s)}${phoneLink(s)}${tags(s)}</div>
${s.phone ? `<div class="store-phone">${icon('phone')}${phoneLink(s)}</div>` : ''}
<div class="store-addr" role="cell">${icon('pin')}<div>${esc(s.address)}${map ? `<br><a href="${esc(map)}" target="_blank" rel="noopener noreferrer"><svg class="i" aria-hidden="true"><use href="#i-pin"/></svg>Google 地圖</a>` : ''}${Number.isFinite(s.lat) ? `<button type="button" class="link store-locate" data-store-locate="${esc(s.id)}"><svg class="i" aria-hidden="true"><use href="#i-map"/></svg>在地圖上看</button>` : ''}</div></div>
<div class="store-hours" role="cell">${icon('clock')}<div class="store-hour-list">${hourLines(s)}</div></div>
<div class="store-today" role="cell"><span class="status ${open ? 'open' : 'overdue'}">${open ? '營業中' : '已打烊'}</span><small>今日 ${esc(s.hours[now.day])}</small></div></div>`;
    }).join('');
  }

  async function load() {
    if (stores.length) { render(); return; }
    if (!loading) loading = fetch(DATA_URL).then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); });
    el('storeCount').textContent = '載入中…';
    try {
      stores = await loading;
      applyGoogle();
      const cities = [...new Set(stores.map(s => s.city))];
      el('storeCity').insertAdjacentHTML('beforeend', cities.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join(''));
      render();
    } catch (err) { loading = null; el('storeCount').textContent = '餐廳資料載入失敗：' + err.message; }
  }

  // Google 定時更新的資料：讀不到（後端未部署、沒設定）就用 stores.json 原本的值，不影響頁面。
  const HOURS = /^\d{2}:\d{2}-\d{2}:\d{2}$/;
  let google = null, googleTried = false;
  function applyGoogle() {
    if (!google) return;
    const byId = new Map(google.map(g => [g.id, g]));
    stores = stores.map(s => {
      const g = byId.get(s.id); if (!g) return s;
      const out = {...s};
      if (Number.isFinite(g.rating)) out.rating = g.rating;
      if (Number.isInteger(g.reviews)) out.reviews = g.reviews;
      if (Array.isArray(g.hours) && g.hours.length === 7 && g.hours.every(h => HOURS.test(h))) out.hours = g.hours;
      if (g.phone) out.phone = g.phone;
      if (g.map) out.map = g.map;
      return out;
    });
    const latest = google.map(g => g.updatedAt).filter(Boolean).sort().pop();
    if (latest) el('storeUpdated').textContent = ' Google 資料更新於 ' + new Intl.DateTimeFormat('zh-TW', {timeZone:'Asia/Taipei', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).format(new Date(latest));
  }
  function loadGoogle() {
    if (googleTried || typeof backend !== 'function') return;
    googleTried = true;
    backend('/places/stores').then(list => { if (!Array.isArray(list) || !list.length) return; google = list; if (stores.length) { applyGoogle(); render(); } }).catch(() => {});
  }

  el('storeSearch').addEventListener('input', render);
  el('storeCity').addEventListener('change', render);
  el('storeSort').addEventListener('change', render);
  const chips = [...document.querySelectorAll('#storeChips .chip')];
  chips.forEach(b => b.addEventListener('click', () => {
    const key = b.dataset.storeFilter;
    if (key === 'all') filters.clear(); else if (filters.has(key)) filters.delete(key); else filters.add(key);
    chips.forEach(x => x.setAttribute('aria-pressed', String(x.dataset.storeFilter === 'all' ? filters.size === 0 : filters.has(x.dataset.storeFilter))));
    render();
  }));
  document.querySelectorAll('[data-store-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.storeView)));
  el('storeRows').addEventListener('click', event => { const b = event.target.closest('[data-store-locate]'); if (b) focusStore(b.dataset.storeLocate); });
  window.Restaurants = {show: async () => { loadGoogle(); await load(); if (view === 'map') drawMap(false); }};
})();
