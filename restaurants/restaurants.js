/* 餐廳資料：門市店號、名稱、地址與營業時間（資料來源：肯德基官網，見 restaurants/stores.json）。 */
(() => {
  const DAYS = ['一','二','三','四','五','六','日'];
  const filters = new Set();
  const DATA_URL = new URL('stores.json?v=20261203', document.currentScript.src);
  let stores = [], loading = null;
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
  const safeMap = url => /^https:\/\/maps\.google\.com\/\?cid=\d+$/.test(url) ? url : '';
  const tags = s => (s.breakfast || s.driveThru) ? `<div class="store-tags">${s.breakfast ? '<span class="store-tag breakfast">供應早餐</span>' : ''}${s.driveThru ? '<span class="store-tag drive">點餐車道</span>' : ''}</div>` : '';
  const icon = id => `<svg class="i store-icon" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  function render() {
    if (!stores.length) return;
    const now = taipeiNow(), term = el('storeSearch').value.trim().toLowerCase(), city = el('storeCity').value;
    el('storeTotal').textContent = stores.length;
    el('storeOpen').textContent = stores.filter(s => isOpen(s, now)).length;
    el('storeBreakfast').textContent = stores.filter(s => s.breakfast).length;
    el('storeDrive').textContent = stores.filter(s => s.driveThru).length;
    const list = stores.filter(s => (!city || s.city === city) && (!term || `${s.id} ${s.name} ${s.address}`.toLowerCase().includes(term)) && [...filters].every(k => TESTS[k](s, now)));
    el('storeCount').textContent = `共 ${list.length} 間餐廳`;
    el('storeEmpty').hidden = list.length > 0;
    el('storeRows').innerHTML = list.map(s => {
      const open = isOpen(s, now), map = safeMap(s.map);
      return `<div class="store-row" role="row">
<div class="store-id" role="cell"><span class="store-code">${esc(s.id)}</span><span class="store-name">${esc(s.name)}</span>${tags(s)}</div>
<div class="store-name-col" role="cell"><div class="store-name">${esc(s.name)}</div>${tags(s)}</div>
<div class="store-addr" role="cell">${icon('pin')}<div>${esc(s.address)}${map ? `<br><a href="${esc(map)}" target="_blank" rel="noopener noreferrer"><svg class="i" aria-hidden="true"><use href="#i-pin"/></svg>Google 地圖</a>` : ''}</div></div>
<div class="store-hours" role="cell">${icon('clock')}<div class="store-hour-list">${groups(s.hours).map(([d, t]) => `<div><span>${esc(d)}</span><span>${esc(t)}</span></div>`).join('')}</div></div>
<div class="store-today" role="cell"><span class="status ${open ? 'open' : 'overdue'}">${open ? '營業中' : '已打烊'}</span><small>今日 ${esc(s.hours[now.day])}</small></div></div>`;
    }).join('');
  }

  async function load() {
    if (stores.length) { render(); return; }
    if (!loading) loading = fetch(DATA_URL).then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); });
    el('storeCount').textContent = '載入中…';
    try {
      stores = await loading;
      const cities = [...new Set(stores.map(s => s.city))];
      el('storeCity').insertAdjacentHTML('beforeend', cities.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join(''));
      render();
    } catch (err) { loading = null; el('storeCount').textContent = '餐廳資料載入失敗：' + err.message; }
  }

  el('storeSearch').addEventListener('input', render);
  el('storeCity').addEventListener('change', render);
  const chips = [...document.querySelectorAll('#storeChips .chip')];
  chips.forEach(b => b.addEventListener('click', () => {
    const key = b.dataset.storeFilter;
    if (key === 'all') filters.clear(); else if (filters.has(key)) filters.delete(key); else filters.add(key);
    chips.forEach(x => x.setAttribute('aria-pressed', String(x.dataset.storeFilter === 'all' ? filters.size === 0 : filters.has(x.dataset.storeFilter))));
    render();
  }));
  window.Restaurants = {show: load};
})();
