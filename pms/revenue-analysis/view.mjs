// 營業額分析：讀取 Azure 定時抓取並存進資料庫的營業額（打烊前 1 小時、打烊前 30 分鐘、打烊前 3 到 1 分鐘之間隨機、打烊後 1 到 10 分鐘之間隨機、外送平台打烊後 15 分鐘）。
// 與「銷售報表」分開；這頁不直接問 PMS。
// 版面樣式；顏色、字級、按鈕和輸入框的外觀在 ../master.css（跟著管理平台的 Master UI 主題）。
const CSS = `
h2{margin:0}h3{margin:16px 0 8px}
p{line-height:1.7;margin:8px 0}
.panel{padding:20px;margin-top:18px}
section.panel:first-of-type{margin-top:0}
.head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.tools label{font-weight:400;color:var(--color-text-muted)}
.tools .switch{display:inline-flex;align-items:center;gap:6px;min-height:2.375rem;cursor:pointer;color:var(--color-text-strong)}
.note,.hint{font-size:var(--font-size-secondary)}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:14px}
.card{padding:14px 18px;background:var(--color-surface-inset);box-shadow:none}
.card.warn strong{color:color-mix(in oklch,var(--color-warning) 75%,var(--color-text-strong))}
.card span{font-size:var(--font-size-secondary);color:var(--color-text-muted)}
.card strong{display:block;font-size:1.6rem;font-weight:600;margin:6px 0 2px;font-variant-numeric:tabular-nums;line-height:1.25}
.card small{color:var(--color-text-muted)}
.status{padding:10px 14px;margin-top:12px;font-size:var(--font-size-secondary);line-height:1.6}
.status:empty{display:none}
.wrap{overflow:auto;max-height:640px}
table{width:100%;white-space:nowrap}
th,td{padding:9px 12px;text-align:right;font-variant-numeric:tabular-nums;vertical-align:top}
th{position:sticky;top:0;z-index:1}
th:first-child,td:first-child,td.left,th.left{text-align:left}
tr.picked>td{background:color-mix(in oklch,var(--color-surface-inverse) 7%,transparent)}
.name{display:block;color:var(--color-text-muted);font-size:var(--font-size-caption);margin-top:2px}
.badge{min-height:1.25rem}
.badge.wait,.badge.zero{color:var(--color-text-muted)}
.cell small{display:block;color:var(--color-text-muted);font-size:var(--font-size-caption);margin-top:3px}
.empty{text-align:center!important;padding:32px!important}

details.admin{margin-top:18px}
details.admin>summary{cursor:pointer;font-weight:600;font-size:var(--font-size-title);color:var(--color-text-strong);padding:14px 20px;list-style:none;
  background:linear-gradient(180deg,var(--color-surface-raised),var(--color-surface-raised-low)) var(--color-surface-raised-low);border-radius:calc(var(--radius-surface) * var(--corner-scale,1));box-shadow:var(--shadow-lifted,var(--shadow-flat))}
details.admin>summary::-webkit-details-marker{display:none}
details.admin>summary:after{content:'展開';float:right;font-size:var(--font-size-secondary);color:var(--color-text-muted);font-weight:500}
details.admin[open]>summary:after{content:'收合'}
.picker{max-height:320px;overflow:auto;border-radius:12px;box-shadow:inset 0 0 0 1px var(--color-line-divider);margin-top:10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
.picker label{display:flex;gap:8px;align-items:center;font-weight:400;color:var(--color-text-strong);padding:8px 12px;border-bottom:1px solid var(--color-line-divider)}
.form{display:grid;grid-template-columns:repeat(6,auto);gap:10px;align-items:end;justify-content:start}
.form label{display:flex;flex-direction:column;gap:6px}
.form .check{flex-direction:row;align-items:center;gap:8px;min-height:2.375rem}

/* 欄位設定選單 */
details.cols{position:relative}
details.cols>summary{cursor:pointer;list-style:none;display:inline-flex;align-items:center;min-height:2.375rem;padding:0 14px;border-radius:calc(var(--radius-control) * var(--corner-scale,1));
  background:linear-gradient(180deg,var(--color-surface-raised),var(--color-surface-raised-low)) var(--color-surface-raised-low);box-shadow:var(--shadow-raised);color:var(--color-text-strong);font-size:var(--font-size-control);font-weight:var(--font-weight-control,500)}
details.cols>summary::-webkit-details-marker{display:none}
details.cols[open]>summary{background:var(--color-surface-inset);box-shadow:var(--shadow-pressed)}
details.cols .menu{position:absolute;right:0;top:calc(100% + 6px);z-index:5;background:var(--color-surface-floating);border-radius:14px;box-shadow:var(--shadow-overlay,var(--shadow-floating));padding:14px;width:300px}
details.cols .hint{font-size:var(--font-size-caption);margin:0 0 8px}
#f-count{font-size:var(--font-size-caption);color:var(--color-text-muted)}
#col-list{display:grid;gap:2px;margin-bottom:10px;max-height:360px;overflow:auto}
.col-item{display:flex;justify-content:space-between;align-items:center;border-radius:8px;padding:0 4px}
.col-item[draggable=true]{cursor:grab}.col-item:hover{background:var(--color-surface-inset)}
.col-item .move button{min-height:1.75rem;padding:2px 6px;text-decoration:none;font-size:var(--font-size-caption)}.col-item .move button:disabled{opacity:.25}
#col-list label{display:flex;gap:6px;align-items:center;font-weight:400;padding:4px 0}
#col-list .off label{opacity:.45}
#store-table th{position:sticky}
.grip{position:absolute;top:0;right:-3px;width:7px;height:100%;cursor:col-resize;z-index:2}
.grip:hover,.grip.on{background:color-mix(in oklch,var(--color-text-strong) 30%,transparent)}
#store-table td.sized,#store-table th.sized{white-space:normal;overflow:hidden;text-overflow:ellipsis}

@media(max-width:900px){.cards{grid-template-columns:repeat(2,1fr)}.form{grid-template-columns:1fr 1fr}}
@media(max-width:560px){.panel{padding:16px}.card strong{font-size:1.3rem}.form{grid-template-columns:1fr}.tools{width:100%}.tools input[type=date]{flex:1}}
`;

const POINTS = [['h60', '前1小時'], ['h30', '前30分'], ['early', '提早'], ['pre', '打烊前'], ['after', '打烊後'], ['delivery', '外送平台']];
const NO_DELIVERY = new Set(['TWI203']); // 新竹湖口餐廳沒有外送平台
// 「各店抓取狀況」表格的欄位（可隱藏、可拖曳調整寬度，設定存在這台瀏覽器）。
const STORE_COLS = [['store', '門市'], ['hours', '營業時間'], ...POINTS, ['sales', '營業額'], ['tc', '來客數'], ['rate', '預算達成率'], ['avg', '客單價'],
  ['fpo', 'FP 單量'], ['fp', 'FP 營業額'], ['ueo', 'UE 單量'], ['ue', 'UE 營業額'], ['dcount', '外送單量合計'], ['dsum', '外送營業額合計'], ['total', '總營業額'], ['act', '']];
const COL_KEY = 'pms.revenue.columns.v1';
const POINT_IDS = new Set(POINTS.map(([id]) => id));
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => Number(v || 0).toLocaleString('zh-TW', { maximumFractionDigits: 0 });
const money = v => 'NT$ ' + num(v);
const pct = (a, b) => Number(b) ? (Number(a) / Number(b) * 100).toFixed(1) + '%' : '—';
const hm = v => v == null ? '' : String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0');
const clock = iso => iso ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : '';
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';

export async function mount(ctx) {
  const { root, request, setTimeout, clearTimeout } = ctx;
  root.innerHTML = `<style>${CSS}</style>
  <section class="panel">
    <div class="head"><h2>每日營業額</h2>
      <div class="tools"><label for="day">日期</label><button id="prev" class="secondary" type="button" aria-label="前一天">‹</button><input id="day" type="date"><button id="next" class="secondary" type="button" aria-label="後一天">›</button>
      <button id="refresh-now" class="primary" type="button" hidden title="馬上從 PMS 抓一次所有已勾選的門市">立即更新</button><button id="reload" class="secondary" type="button" title="重新讀取已存的資料">重新載入</button><button id="export-day" class="secondary" type="button">匯出每小時 CSV</button></div></div>
    <p class="note">每家店每天由系統自動抓：打烊前 1 小時、打烊前 30 分鐘各一次（「前1小時」「前30分」欄），打烊前 3 到 1 分鐘之間隨機一次（沒成功的打烊時再補抓一次），以及打烊後 1 到 10 分鐘之間隨機一次確認是否已清機；前一天打烊前、打烊後都顯示已清機的店，隔天會在打烊前那次之前 15 分鐘再多抓一次（「提早」欄）；外送平台（Foodpanda、Uber Eats）在打烊後 15 分鐘抓一次當天訂單，只算未取消的單量與金額<span id="total-note">，總營業額 = 營業額 + 外送營業額</span>（新竹湖口餐廳沒有外送）；管理員需要最新數字時可按「立即更新」馬上抓一次（同一家店 1 分鐘內只抓一次）。重試後仍沒成功顯示「失敗」；打烊後營業額歸 0 顯示「已清機」，當日最終數字保留最後一次成功且不是 0 的資料。</p>
    <div id="status" class="status" role="status" aria-live="polite">載入中…</div>
    <div id="cards" class="cards"></div>
  </section>
  <section class="panel">
    <div class="head"><h2>各店抓取狀況</h2>
      <div class="tools"><label for="f-point">篩選</label><select id="f-point"><option value="">任一抓取</option>${POINTS.map(([id, t]) => `<option value="${id}">${t}</option>`).join('')}</select>
      <select id="f-status"><option value="">全部狀態</option><option value="ok">成功</option><option value="retry">重試</option><option value="fail">失敗</option><option value="cleared">已清機</option><option value="wait">還沒抓</option></select><span id="f-count" class="hint"></span>
      <label class="switch" title="隱藏表格前面各次抓取的欄位（${POINTS.map(([, t]) => t).join('、')}）"><input id="hide-points" type="checkbox">隱藏抓取時間</label>
      <label class="switch" title="總營業額 = 營業額 + 外送營業額；卡片、期間彙總和匯出每日 CSV 也會一起隱藏"><input id="hide-total" type="checkbox">隱藏總營業額</label>
      <details class="cols" id="cols"><summary>欄位設定</summary><div class="menu"><p class="hint">勾選要顯示的欄位；用 ▲▼ 或拖曳項目調整順序。拖曳欄位標題右側邊線可調整寬度，雙擊邊線恢復自動寬度。</p>
        <div id="col-list"></div><div class="tools"><button id="col-all" class="secondary" type="button">全部顯示</button><button id="col-reset" class="secondary" type="button">重設寬度與順序</button></div></div></details></div></div>
    <style id="col-css"></style>
    <div class="wrap"><table id="store-table"><thead><tr>${STORE_COLS.map(([id, t]) => `<th data-col="${id}"${id === 'hours' ? ' class="left"' : ''}>${t}${t ? '<span class="grip" aria-hidden="true"></span>' : ''}</th>`).join('')}</tr></thead><tbody id="stores"></tbody></table></div>
  </section>
  <section class="panel" id="detail-panel">
    <div class="head"><h2>每小時明細</h2><div class="tools"><label for="detail-store">門市</label><select id="detail-store"></select></div></div>
    <div class="wrap"><table><thead><tr><th>時段</th><th>營業額</th><th>來客數</th><th>客單價</th><th>預算</th><th>差異</th><th>達成率</th></tr></thead><tbody id="hours"></tbody></table></div>
  </section>
  <section class="panel">
    <div class="head"><h2>期間彙總</h2>
      <div class="tools"><label for="from">從</label><input id="from" type="date"><label for="to">到</label><input id="to" type="date"><button id="range-go" class="primary" type="button">查詢</button>
      <button id="export-range" class="secondary" type="button" disabled>匯出每日 CSV</button><button id="export-range-hours" class="secondary" type="button" disabled>匯出每小時 CSV</button></div></div>
    <p class="note">最多 93 天，只計算已存進資料庫的日子。</p>
    <div id="range-status" class="status" role="status" aria-live="polite"></div>
    <div class="wrap"><table id="range-table"><thead><tr><th>門市</th><th>天數</th><th>營業額</th><th>來客數</th><th>預算</th><th>達成率</th><th>日平均</th><th>客單價</th><th>FP 單量</th><th>FP 營業額</th><th>UE 單量</th><th>UE 營業額</th><th>外送單量合計</th><th>外送營業額合計</th><th>總營業額</th></tr></thead><tbody id="range"><tr><td colspan="15" class="empty">選擇期間後按「查詢」。</td></tr></tbody></table></div>
  </section>
  <div id="admin"></div>`;
  const $ = id => root.getElementById(id);

  let stores = [], names = new Map(), view = null, rangeData = null, timer = null, admin = false, today = null;
  const status = (text, error = false) => { $('status').textContent = text; $('status').className = 'status' + (error ? ' error' : ''); };

  try { stores = await (await ctx.fetch('/api/stores')).json(); names = new Map(stores.map(s => [s.code, s.name])); }
  catch { /* 店名只是顯示用，拿不到就只顯示店號 */ }
  const label = code => `<strong>${esc(code)}</strong><span class="name">${esc(names.get(code) || '')}</span>`;

  const fetchState = f => f.status === 'ok' || f.status === 'zero' ? 'ok' : f.status === 'cleared' ? 'cleared' : f.status === 'no_data' ? 'fail' : f.attempts > 0 ? 'retry' : 'wait';
  // 抓取狀態分四種：成功、重試、失敗、已清機；還沒開始抓的只顯示預定時間。每格都顯示預定抓取時間。
  function pointCell(f, code, point) {
    if (!f && point === 'delivery' && NO_DELIVERY.has(code)) return '<td class="cell"><small>無外送</small></td>';
    if (!f) return `<td class="cell"><small>${point === 'early' || point === 'h60' || point === 'h30' ? '' : '—'}</small></td>`;
    const plan = `<small>預定 ${clock(f.due_at)}</small>`, at = f.fetched_at ? `<small>實際 ${clock(f.fetched_at)}${f.attempts > 1 ? ` · 第 ${f.attempts} 次` : ''}</small>` : '';
    const err = esc(f.last_error || '');
    // 成功只顯示狀態，滑鼠移上去可看抓取時間。
    if (f.status === 'ok' || f.status === 'zero') return `<td class="cell" title="預定 ${clock(f.due_at)} · 實際 ${clock(f.fetched_at)}"><span class="badge ok">成功</span></td>`;
    if (f.status === 'cleared') return `<td class="cell"><span class="badge clr">已清機</span>${plan}${at}</td>`;
    if (f.status === 'no_data') return `<td class="cell" title="${err}"><span class="badge no">失敗</span><small>${f.attempts} 次都沒成功</small>${plan}</td>`;
    if (f.attempts > 0) return `<td class="cell" title="${err}"><span class="badge retry">重試</span><small>已試 ${f.attempts} 次</small>${plan}</td>`;
    return `<td class="cell">${plan}</td>`;
  }

  function rows() {
    if (!view) return [];
    const codes = new Set([...view.selected, ...view.daily.map(d => d.rest_id), ...view.fetches.map(f => f.rest_id)]);
    const weekly = new Map(view.weekly.map(w => [w.rest_id, w])), special = new Map(view.overrides.map(o => [o.rest_id, o]));
    const daily = new Map(view.daily.map(d => [d.rest_id, d])), delivery = new Map((view.delivery || []).map(d => [d.rest_id, d]));
    return [...codes].sort().map(code => {
      const o = special.get(code), w = weekly.get(code);
      const hours = o ? (o.closed ? '公休' : `${hm(o.open_min)}–${hm(o.close_min)}`) : w && w.open_min != null ? `${hm(w.open_min)}–${hm(w.close_min)}` : '未設定';
      return { code, hours, special: !!o, d: daily.get(code), x: delivery.get(code), f: Object.fromEntries(view.fetches.filter(f => f.rest_id === code).map(f => [f.point, f])) };
    });
  }

  // 外送平台各欄：FP 單量、FP 營業額、UE 單量、UE 營業額、外送合計、總營業額（營業額 + 外送）。
  function deliveryCells(r) {
    const x = r.x;
    if (!x) { const blank = NO_DELIVERY.has(r.code) ? '無' : '—'; return `<td>${blank}</td><td>${blank}</td><td>${blank}</td><td>${blank}</td><td>${blank}</td><td>${blank}</td><td>${r.d ? money(r.d.sales_total) : '—'}</td>`; }
    const total = Number(x.fp_sales) + Number(x.ue_sales);
    const warn = x.missing_amounts ? `<small class="name" title="有 ${x.missing_amounts} 筆未取消的訂單沒有金額">缺 ${x.missing_amounts} 筆金額</small>` : '';
    return `<td>${num(x.fp_orders)}</td><td>${money(x.fp_sales)}</td><td>${num(x.ue_orders)}</td><td>${money(x.ue_sales)}</td><td>${num(x.fp_orders + x.ue_orders)}</td><td>${money(total)}${warn}</td><td><strong>${money((r.d ? Number(r.d.sales_total) : 0) + total)}</strong></td>`;
  }

  /* 欄位顯示與寬度 */
  let cols = { hidden: [], widths: {} };
  try { const saved = JSON.parse(localStorage.getItem(COL_KEY) || 'null'); if (saved && Array.isArray(saved.hidden) && saved.widths && typeof saved.widths === 'object') cols = saved; } catch { /* 沒存過或格式不對就用預設 */ }
  const saveCols = () => { try { localStorage.setItem(COL_KEY, JSON.stringify(cols)); } catch { /* 無法儲存時只影響這次 */ } };
  const ids = new Set(STORE_COLS.map(([id]) => id));
  // 兩個開關獨立於各欄位的勾選，關掉後會回到原本勾選的欄位。總營業額沒設定過時預設隱藏。
  const hidePoints = () => cols.hidePoints === true, hideTotal = () => cols.hideTotal !== false;
  const switchedOff = id => (POINT_IDS.has(id) && hidePoints()) || (id === 'total' && hideTotal());
  function colCss() {
    $('col-css').textContent = (hideTotal() ? '#range-table th:nth-child(15),#range-table td:nth-child(15){display:none}\n' : '') + [...ids].filter(id => cols.hidden.includes(id) || switchedOff(id)).map(id => `#store-table [data-col="${id}"]{display:none}`).join('\n') + '\n' +
      Object.entries(cols.widths).filter(([id, w]) => ids.has(id) && Number.isFinite(w)).map(([id, w]) => `#store-table [data-col="${id}"]{width:${w}px;min-width:${w}px;max-width:${w}px}`).join('\n');
    $('total-note').hidden = hideTotal(); $('hide-points').checked = hidePoints(); $('hide-total').checked = hideTotal();
    for (const th of root.querySelectorAll('#store-table th')) th.classList.toggle('sized', th.dataset.col in cols.widths);
  }
  // 每列的格子標上欄位代號，隱藏與寬度才套得上；提示列（合併欄位）不處理。
  // 欄位順序：照存過的順序；新加的欄位插在預設順序中它前一欄的後面；「門市」固定第一欄、「明細」固定最後。
  const order = () => {
    const list = [...new Set(Array.isArray(cols.order) ? cols.order.filter(id => ids.has(id) && id !== 'store' && id !== 'act') : [])];
    let prev = null;
    for (const [id] of STORE_COLS) {
      if (id === 'store' || id === 'act') continue;
      if (!list.includes(id)) list.splice(prev == null ? 0 : list.indexOf(prev) + 1, 0, id);
      prev = id;
    }
    return ['store', ...list, 'act'];
  };
  const arrange = tr => { const byId = new Map([...tr.cells].map(c => [c.dataset.col, c])); for (const id of order()) { const c = byId.get(id); if (c) tr.append(c); } };
  function markCols() {
    for (const tr of $('stores').rows) {
      if (tr.cells.length !== STORE_COLS.length) continue;
      [...tr.cells].forEach((td, i) => { td.dataset.col = STORE_COLS[i][0]; td.classList.toggle('sized', STORE_COLS[i][0] in cols.widths); });
      arrange(tr);
    }
  }
  const titles = new Map(STORE_COLS);
  function colList() {
    $('col-list').innerHTML = order().filter(id => titles.get(id)).map((id, i, all) => `<div class="col-item${switchedOff(id) ? ' off' : ''}" draggable="${id !== 'store'}" data-id="${id}"><label><input type="checkbox" data-toggle="${id}"${cols.hidden.includes(id) || switchedOff(id) ? '' : ' checked'}${switchedOff(id) ? ' disabled' : ''}>${esc(titles.get(id))}</label>
      ${id === 'store' ? '' : `<span class="move"><button type="button" class="link" data-move="${id}" data-dir="-1" aria-label="往前"${i <= 1 ? ' disabled' : ''}>▲</button><button type="button" class="link" data-move="${id}" data-dir="1" aria-label="往後"${i === all.length - 1 ? ' disabled' : ''}>▼</button></span>`}</div>`).join('');
  }
  function moveCol(id, target) {
    const list = order().filter(x => x !== 'store' && x !== 'act'), from = list.indexOf(id);
    if (from < 0 || target < 0 || target >= list.length || target === from) return;
    list.splice(from, 1); list.splice(target, 0, id);
    cols.order = list; saveCols(); arrange($('store-table').tHead.rows[0]); markCols(); colList();
  }
  colList();
  arrange($('store-table').tHead.rows[0]);
  $('col-list').addEventListener('click', event => {
    const b = event.target.closest('[data-move]'); if (!b) return;
    const list = order().filter(x => x !== 'store' && x !== 'act');
    moveCol(b.dataset.move, list.indexOf(b.dataset.move) + Number(b.dataset.dir));
  });
  // 也可以直接拖曳清單項目調整順序。
  let dragging = null;
  $('col-list').addEventListener('dragstart', event => { dragging = event.target.closest('.col-item')?.dataset.id || null; event.dataTransfer.effectAllowed = 'move'; });
  $('col-list').addEventListener('dragover', event => { if (dragging) event.preventDefault(); });
  $('col-list').addEventListener('drop', event => {
    event.preventDefault();
    const over = event.target.closest('.col-item')?.dataset.id; if (!dragging || !over || over === 'store') return;
    moveCol(dragging, order().filter(x => x !== 'store' && x !== 'act').indexOf(over)); dragging = null;
  });
  $('col-list').addEventListener('change', event => {
    const id = event.target.dataset.toggle; if (!id) return;
    cols.hidden = event.target.checked ? cols.hidden.filter(x => x !== id) : [...new Set([...cols.hidden, id])];
    saveCols(); colCss();
  });
  $('col-all').addEventListener('click', () => { cols.hidden = []; cols.hidePoints = cols.hideTotal = false; saveCols(); colCss(); colList(); render(); });
  for (const [id, key] of [['hide-points', 'hidePoints'], ['hide-total', 'hideTotal']]) $(id).addEventListener('change', event => {
    cols[key] = event.target.checked; saveCols(); colCss(); colList(); render();
  });
  $('col-reset').addEventListener('click', () => { cols.widths = {}; delete cols.order; saveCols(); colCss(); arrange($('store-table').tHead.rows[0]); markCols(); colList(); });
  // 拖曳欄位標題右邊的邊線調整寬度；點邊線不會觸發排序。
  for (const grip of root.querySelectorAll('#store-table .grip')) {
    const th = grip.parentElement, id = th.dataset.col;
    grip.addEventListener('click', event => event.stopPropagation());
    grip.addEventListener('dblclick', event => { event.stopPropagation(); delete cols.widths[id]; saveCols(); colCss(); markCols(); });
    grip.addEventListener('pointerdown', event => {
      event.preventDefault(); event.stopPropagation();
      const startX = event.clientX, startW = th.getBoundingClientRect().width;
      grip.setPointerCapture(event.pointerId); grip.classList.add('on');
      const move = e => { cols.widths[id] = Math.max(48, Math.min(600, Math.round(startW + e.clientX - startX))); colCss(); markCols(); };
      const up = () => { grip.classList.remove('on'); grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); saveCols(); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
  }
  colCss();

  for (const id of ['f-point', 'f-status']) $(id).addEventListener('change', () => render());

  function render() {
    const list = rows();
    const withData = list.filter(r => r.d);
    const sales = withData.reduce((n, r) => n + Number(r.d.sales_total), 0), tc = withData.reduce((n, r) => n + r.d.tc_total, 0);
    const budget = withData.reduce((n, r) => n + Number(r.d.budget_sales), 0);
    const noData = view ? view.fetches.filter(f => f.status === 'no_data').length : 0;
    const dsum = list.reduce((n, r) => n + (r.x ? Number(r.x.fp_sales) + Number(r.x.ue_sales) : 0), 0), dorders = list.reduce((n, r) => n + (r.x ? r.x.fp_orders + r.x.ue_orders : 0), 0);
    const fp = list.reduce((n, r) => n + (r.x ? Number(r.x.fp_sales) : 0), 0), ue = dsum - fp;
    $('cards').innerHTML = `
      <div class="card"><span>抓取門市</span><strong>${list.length}</strong><small>有資料 ${withData.length} 家</small></div>
      <div class="card"><span>營業額合計</span><strong>${money(sales)}</strong><small>預算 ${money(budget)} · 達成 ${pct(sales, budget)}</small></div>
      <div class="card"><span>來客數合計</span><strong>${num(tc)}</strong><small>客單價 ${tc ? money(sales / tc) : '—'}</small></div>
      <div class="card"><span>外送營業額合計</span><strong>${money(dsum)}</strong><small>${num(dorders)} 單 · FP ${money(fp)} · UE ${money(ue)}</small></div>
      ${!hideTotal() ? `<div class="card"><span>總營業額</span><strong>${money(sales + dsum)}</strong><small>營業額 + 外送平台營業額</small></div>` : ''}
      <div class="card${noData ? ' warn' : ''}"><span>失敗次數</span><strong>${noData}</strong><small>重試都失敗的抓取</small></div>`;
    // 狀態篩選只影響這張表，上方卡片仍是全部門市。
    const fPoint = $('f-point').value, fState = $('f-status').value;
    const shown = fState ? list.filter(r => (fPoint ? [fPoint] : POINTS.map(([p]) => p)).some(p => r.f[p] && fetchState(r.f[p]) === fState)) : list;
    $('f-count').textContent = fState ? `${shown.length} / ${list.length} 家` : '';
    $('stores').innerHTML = shown.length ? shown.map(r => `<tr data-code="${esc(r.code)}"${$('detail-store').value === r.code ? ' class="picked"' : ''}>
      <td>${label(r.code)}</td><td class="left">${esc(r.hours)}${r.special ? ' <span class="badge special">特殊</span>' : ''}</td>
      ${POINTS.map(([p]) => pointCell(r.f[p], r.code, p)).join('')}
      <td>${r.d ? money(r.d.sales_total) : '—'}${r.d?.cleared_at ? '<small class="name">已清機</small>' : ''}</td><td>${r.d ? num(r.d.tc_total) : '—'}</td>
      <td>${r.d ? pct(r.d.sales_total, r.d.budget_sales) : '—'}</td><td>${r.d && r.d.tc_total ? money(r.d.sales_total / r.d.tc_total) : '—'}</td>
      ${deliveryCells(r)}
      <td><button class="link" type="button" data-detail="${esc(r.code)}">明細</button></td></tr>`).join('')
      : `<tr><td colspan="${STORE_COLS.length}" class="empty">${list.length ? '沒有符合篩選的門市。' : admin ? '還沒有選擇要抓取的門市，請在下方「管理設定」勾選。' : '這天沒有營業額資料。'}</td></tr>`;
    markCols();
    const current = $('detail-store').value;
    $('detail-store').innerHTML = list.map(r => `<option value="${esc(r.code)}">${esc(r.code)} ${esc(names.get(r.code) || '')}</option>`).join('');
    // 預設顯示第一家有資料的店。
    $('detail-store').value = list.some(r => r.code === current) ? current : (list.find(r => r.d) || list[0])?.code || '';
    renderHours();
  }

  function renderHours() {
    const code = $('detail-store').value;
    const hours = view ? view.hourly.filter(h => h.rest_id === code) : [];
    if (!hours.length) { $('hours').innerHTML = `<tr><td colspan="7" class="empty">${code ? '這家店這天還沒有成功抓到的資料。' : '沒有門市。'}</td></tr>`; return; }
    const total = { sales: 0, tc: 0, budget: 0 };
    $('hours').innerHTML = hours.map(h => {
      total.sales += Number(h.sales); total.tc += h.tc; total.budget += Number(h.budget_sales);
      const diff = Number(h.sales) - Number(h.budget_sales);
      return `<tr><td>${String(h.hour).padStart(2, '0')}:00–${String(h.hour + 1).padStart(2, '0')}:00</td><td>${money(h.sales)}</td><td>${num(h.tc)}</td><td>${h.tc ? money(h.sales / h.tc) : '—'}</td>
        <td>${money(h.budget_sales)}</td><td class="${diff < 0 ? 'negative' : 'positive'}">${diff > 0 ? '+' : ''}${num(diff)}</td><td>${pct(h.sales, h.budget_sales)}</td></tr>`;
    }).join('') + `<tr><td><strong>合計</strong></td><td><strong>${money(total.sales)}</strong></td><td><strong>${num(total.tc)}</strong></td><td>${total.tc ? money(total.sales / total.tc) : '—'}</td><td>${money(total.budget)}</td><td></td><td>${pct(total.sales, total.budget)}</td></tr>`;
  }

  async function load() {
    clearTimeout(timer);
    const day = $('day').value;
    $('reload').disabled = true; status('載入中…');
    try {
      view = await request('/revenue/overview' + (day ? '?date=' + day : ''));
      admin = !!view.admin; today = view.today;
      $('refresh-now').hidden = !admin; // 立即更新只給管理員
      if (!day) { $('day').value = view.date; $('to').value = view.date; $('from').value = addDays(view.date, -6); }
      $('day').max = today;
      render();
      const last = view.fetches.map(f => f.fetched_at).filter(Boolean).sort().at(-1);
      status(last ? `資料已更新，最近一次抓取在 ${clock(last)}。` : '這天還沒有抓取紀錄。');
      if (admin && !$('admin').firstChild) mountAdmin();
    } catch (error) { status('無法載入：' + error.message, true); }
    finally {
      $('reload').disabled = false;
      // 看今天的資料時，每 5 分鐘自動更新一次。
      if (view && view.date === today) timer = setTimeout(load, 300000);
    }
  }

  function csv(rows, name) {
    const text = '﻿' + rows.map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name + '.csv';
    root.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const hourRow = (code, day, h) => [code, names.get(code) || '', day, String(h.hour).padStart(2, '0') + ':00', h.sales, h.tc, h.budget_sales, h.budget_tc];
  const hourHead = ['店號', '門市', '日期', '時段', '營業額', '來客數', '預算營業額', '預算來客數'];

  $('day').addEventListener('change', load);
  $('prev').addEventListener('click', () => { if (!$('day').value) return; $('day').value = addDays($('day').value, -1); load(); });
  $('next').addEventListener('click', () => { if (!$('day').value || $('day').value >= today) return; $('day').value = addDays($('day').value, 1); load(); });
  $('reload').addEventListener('click', load);
  $('refresh-now').addEventListener('click', async () => {
    const codes = view ? [...view.selected].sort() : [];
    if (!codes.length) { status('沒有已勾選抓取的門市。', true); return; }
    $('refresh-now').disabled = true;
    const results = [];
    try {
      for (let i = 0; i < codes.length; i += 20) {
        status(`正在從 PMS 更新 ${Math.min(i + 20, codes.length)} / ${codes.length} 家…`);
        results.push(...(await request('/revenue/refresh', { method: 'PUT', body: { stores: codes.slice(i, i + 20) } })).results);
      }
    } catch (error) { status('立即更新失敗：' + error.message, true); $('refresh-now').disabled = false; return; }
    const count = s => results.filter(r => r.status === s).length;
    const failed = results.filter(r => r.status === 'failed');
    await load();
    status(`立即更新完成：成功 ${count('ok')} 家` + (count('cleared') ? `，已清機 ${count('cleared')} 家` : '') + (count('zero') ? `，營業額 0 的 ${count('zero')} 家` : '')
      + (count('skipped') ? `，1 分鐘內已更新而略過 ${count('skipped')} 家` : '') + (failed.length ? `，失敗 ${failed.length} 家（${failed.map(r => r.code + '：' + r.message).join('；')}）` : '') + '。', failed.length > 0);
    $('refresh-now').disabled = false;
  });
  $('detail-store').addEventListener('change', () => { render(); });
  $('stores').addEventListener('click', e => { const b = e.target.closest('[data-detail]'); if (!b) return; $('detail-store').value = b.dataset.detail; render(); $('detail-panel').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('export-day').addEventListener('click', () => { if (!view) return; csv([hourHead, ...view.hourly.map(h => hourRow(h.rest_id, view.date, h))], '營業額-每小時-' + view.date); });

  $('range-go').addEventListener('click', async () => {
    const from = $('from').value, to = $('to').value;
    if (!from || !to || from > to) { $('range-status').textContent = '請選擇正確的期間。'; $('range-status').className = 'status error'; return; }
    $('range-go').disabled = true; $('range-status').textContent = '查詢中…'; $('range-status').className = 'status';
    try {
      rangeData = { from, to, ...await request(`/revenue/range?from=${from}&to=${to}`) };
      const by = new Map();
      for (const d of rangeData.days) {
        const s = by.get(d.rest_id) || { days: 0, sales: 0, tc: 0, budget: 0, fpo: 0, fp: 0, ueo: 0, ue: 0 };
        if (d.sales_total != null) { s.days++; s.sales += Number(d.sales_total); s.tc += d.tc_total; s.budget += Number(d.budget_sales); }
        s.fpo += d.fp_orders || 0; s.fp += Number(d.fp_sales || 0); s.ueo += d.ue_orders || 0; s.ue += Number(d.ue_sales || 0);
        by.set(d.rest_id, s);
      }
      $('range').innerHTML = by.size ? [...by].sort().map(([code, s]) => `<tr><td>${label(code)}</td><td>${s.days}</td><td>${money(s.sales)}</td><td>${num(s.tc)}</td><td>${money(s.budget)}</td><td>${pct(s.sales, s.budget)}</td><td>${money(s.sales / s.days)}</td><td>${s.tc ? money(s.sales / s.tc) : '—'}</td>
        <td>${num(s.fpo)}</td><td>${money(s.fp)}</td><td>${num(s.ueo)}</td><td>${money(s.ue)}</td><td>${num(s.fpo + s.ueo)}</td><td>${money(s.fp + s.ue)}</td><td><strong>${money(s.sales + s.fp + s.ue)}</strong></td></tr>`).join('')
        : '<tr><td colspan="15" class="empty">這段期間沒有資料。</td></tr>';
      $('range-status').textContent = `${from} 到 ${to}，共 ${rangeData.days.length} 筆每日資料。`;
      $('export-range').disabled = $('export-range-hours').disabled = !rangeData.days.length;
    } catch (error) { $('range-status').textContent = '查詢失敗：' + error.message; $('range-status').className = 'status error'; }
    finally { $('range-go').disabled = false; }
  });
  $('export-range').addEventListener('click', () => { if (!rangeData) return; csv([['店號', '門市', '日期', '營業額', '來客數', '預算營業額', '預算來客數', '達成率', '已清機', 'FP 單量', 'FP 營業額', 'UE 單量', 'UE 營業額', '外送單量合計', '外送營業額合計', '總營業額'], ...rangeData.days.map(d => {
    const x = d.fp_orders == null ? null : Number(d.fp_sales) + Number(d.ue_sales);
    return [d.rest_id, names.get(d.rest_id) || '', d.day, d.sales_total ?? '', d.tc_total ?? '', d.budget_sales ?? '', d.budget_tc ?? '', d.sales_total == null ? '' : pct(d.sales_total, d.budget_sales), d.cleared ? '是' : '',
      d.fp_orders ?? '', d.fp_sales ?? '', d.ue_orders ?? '', d.ue_sales ?? '', d.fp_orders == null ? '' : d.fp_orders + d.ue_orders, x ?? '', Number(d.sales_total || 0) + (x || 0)];
  })].map(row => hideTotal() ? row.slice(0, -1) : row), `營業額-每日-${rangeData.from}_${rangeData.to}`); });
  $('export-range-hours').addEventListener('click', async () => {
    if (!rangeData) return;
    $('export-range-hours').disabled = true;
    try { const data = await request(`/revenue/range?from=${rangeData.from}&to=${rangeData.to}&hourly=1`); csv([hourHead, ...data.hourly.map(h => hourRow(h.rest_id, h.day, h))], `營業額-每小時-${rangeData.from}_${rangeData.to}`); }
    catch (error) { $('range-status').textContent = '匯出失敗：' + error.message; $('range-status').className = 'status error'; }
    finally { $('export-range-hours').disabled = false; }
  });

  /* ---------- 管理設定（只有管理員） ---------- */
  function mountAdmin() {
    $('admin').innerHTML = `<details class="admin"><summary>管理設定</summary>
    <section class="panel"><div class="head"><h2>抓取門市</h2><div class="tools"><input id="store-search" placeholder="搜尋店號或名稱" aria-label="搜尋店號或名稱"><button id="pick-all" class="secondary" type="button">全選</button><button id="pick-none" class="secondary" type="button">全不選</button><button id="save-stores" class="primary" type="button">儲存</button></div></div>
      <p class="note">勾選的門市才會被抓取。新勾選的店從下一個抓取時間開始；今天已經過的抓取時間不會補抓。</p><div id="store-status" class="status" role="status" aria-live="polite"></div><div id="store-picker" class="picker"></div></section>
    <section class="panel"><div class="head"><h2>特殊營業時間</h2></div>
      <p class="note">設定某店某天的營業時間或公休，優先於每週固定時間。公休當天不抓取。</p>
      <form id="override-form" class="form"><label>門市<select id="o-store" required></select></label><label>日期<input id="o-day" type="date" required></label>
        <label class="check"><input id="o-closed" type="checkbox"> 公休</label><label>開店<input id="o-open" type="time" value="10:00"></label><label>打烊<input id="o-close" type="time" value="22:00"></label>
        <label>備註<input id="o-note" maxlength="200" placeholder="例如：除夕提早打烊"></label><button class="primary" type="submit">加入</button></form>
      <p class="note">打烊時間是 24:00 的請填 00:00。</p>
      <div id="override-status" class="status" role="status" aria-live="polite"></div>
      <div class="wrap"><table><thead><tr><th>日期</th><th class="left">門市</th><th class="left">營業時間</th><th class="left">備註</th><th></th></tr></thead><tbody id="overrides"></tbody></table></div></section>
    <section class="panel"><div class="head"><h2>原始資料打包檔</h2><button id="load-archives" class="secondary" type="button">重新整理</button></div>
      <p class="note">每店每天只留一筆原始資料（最後一次成功且不是 0 的 PMS 回應）。每天台北凌晨 3:15 自動打包前一天的資料；資料庫內的原始資料保留 1 個月，打包檔可以隨時下載。</p>
      <div id="archive-status" class="status" role="status" aria-live="polite"></div>
      <div class="wrap"><table><thead><tr><th>日期</th><th>門市數</th><th>大小</th><th></th></tr></thead><tbody id="archives"></tbody></table></div></section></details>`;
    let selected = new Set(), filter = '';
    const say = (id, text, error = false) => { $(id).textContent = text; $(id).className = 'status' + (error ? ' error' : ''); };
    const picker = () => {
      const f = filter.toLowerCase();
      $('store-picker').innerHTML = stores.filter(s => !f || s.code.toLowerCase().includes(f) || s.name.includes(filter)).map(s => `<label><input type="checkbox" value="${esc(s.code)}"${selected.has(s.code) ? ' checked' : ''}>${esc(s.code)} ${esc(s.name)}</label>`).join('') || '<p class="note" style="padding:12px">找不到門市。</p>';
      say('store-status', `已勾選 ${selected.size} 家。`);
    };
    const overrides = list => {
      $('overrides').innerHTML = list.length ? list.map(o => `<tr><td>${esc(o.day)}</td><td class="left">${label(o.rest_id)}</td><td class="left">${o.closed ? '公休' : `${hm(o.open_min)}–${hm(o.close_min)}`}</td><td class="left">${esc(o.note || '')}</td>
        <td><button class="danger" type="button" data-del="${esc(o.rest_id)}|${esc(o.day)}">刪除</button></td></tr>`).join('') : '<tr><td colspan="5" class="empty">沒有特殊營業時間。</td></tr>';
    };
    async function loadConfig() {
      try { const c = await request('/revenue/config'); selected = new Set(c.stores); picker(); overrides(c.overrides); }
      catch (error) { say('store-status', '無法載入設定：' + error.message, true); }
    }
    async function loadArchives() {
      try {
        const { archives } = await request('/revenue/archives');
        $('archives').innerHTML = archives.length ? archives.map(a => `<tr><td>${esc(a.day)}</td><td>${num(a.stores)}</td><td>${kb(a.bytes)}</td><td><button class="link" type="button" data-archive="${esc(a.day)}">下載</button></td></tr>`).join('') : '<tr><td colspan="4" class="empty">還沒有打包檔。第一次會在明天凌晨產生。</td></tr>';
        say('archive-status', '');
      } catch (error) { say('archive-status', '無法載入打包檔：' + error.message, true); }
    }
    $('o-store').innerHTML = stores.map(s => `<option value="${esc(s.code)}">${esc(s.code)} ${esc(s.name)}</option>`).join('');
    $('o-day').value = today; $('o-day').min = addDays(today, -7);
    $('o-closed').addEventListener('change', () => { $('o-open').disabled = $('o-close').disabled = $('o-closed').checked; });
    $('store-search').addEventListener('input', e => { filter = e.target.value.trim(); picker(); });
    $('store-picker').addEventListener('change', e => { if (e.target.checked) selected.add(e.target.value); else selected.delete(e.target.value); say('store-status', `已勾選 ${selected.size} 家，按「儲存」後生效。`); });
    $('pick-all').addEventListener('click', () => { const f = filter.toLowerCase(); stores.filter(s => !f || s.code.toLowerCase().includes(f) || s.name.includes(filter)).forEach(s => selected.add(s.code)); picker(); });
    $('pick-none').addEventListener('click', () => { selected.clear(); picker(); });
    $('save-stores').addEventListener('click', async () => {
      $('save-stores').disabled = true; say('store-status', '儲存中…');
      try { await request('/revenue/stores', { method: 'PUT', body: { stores: [...selected] } }); say('store-status', `已儲存，共 ${selected.size} 家。`); load(); }
      catch (error) { say('store-status', '儲存失敗：' + error.message, true); }
      finally { $('save-stores').disabled = false; }
    });
    $('override-form').addEventListener('submit', async e => {
      e.preventDefault();
      const close = $('o-close').value === '00:00' ? '24:00' : $('o-close').value;
      const body = { rest_id: $('o-store').value, day: $('o-day').value, closed: $('o-closed').checked, open: $('o-open').value, close, note: $('o-note').value };
      try { await request('/revenue/override', { method: 'PUT', body }); say('override-status', `已設定 ${body.rest_id} ${body.day}。`); $('o-note').value = ''; loadConfig(); if (body.day === $('day').value) load(); }
      catch (error) { say('override-status', '設定失敗：' + error.message, true); }
    });
    $('overrides').addEventListener('click', async e => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      const [code, day] = b.dataset.del.split('|');
      b.disabled = true;
      try { await request(`/revenue/override?rest_id=${encodeURIComponent(code)}&day=${encodeURIComponent(day)}`, { method: 'DELETE' }); say('override-status', `已刪除 ${code} ${day}。`); loadConfig(); if (day === $('day').value) load(); }
      catch (error) { b.disabled = false; say('override-status', '刪除失敗：' + error.message, true); }
    });
    $('load-archives').addEventListener('click', loadArchives);
    $('archives').addEventListener('click', async e => {
      const b = e.target.closest('[data-archive]'); if (!b) return;
      b.disabled = true;
      try { const { url } = await request('/revenue/archive?date=' + encodeURIComponent(b.dataset.archive)); const a = document.createElement('a'); a.href = url; a.rel = 'noopener'; root.append(a); a.click(); a.remove(); }
      catch (error) { say('archive-status', '下載失敗：' + error.message, true); }
      finally { b.disabled = false; }
    });
    loadConfig(); loadArchives();
  }

  await load();
}
