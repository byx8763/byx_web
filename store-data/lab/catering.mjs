/* 外賣紀錄（資料中心「測試專區」和管理平台「營運」共用）：廠商訂餐單、當天補登、POS 核對、期間查詢與月結。
   資料存在 ct_stores／ct_vendors／ct_meals／ct_orders，計算和匯出內容在 catering-model.mjs。
   分頁和篩選條件保留在網址：資料中心是 #lab?t=catering&tab=…，管理平台是 #catering?tab=…（由 base 決定） */
import { amounts, totals, stateOf, STATE_NAME, mismatches, itemsText, invoiceNo, monthEnd, presets, settle, orderSheets, settleSheet } from './catering-model.mjs?v=20261230a';
import { planMeals, planOrders, MEAL_COLUMNS, ORDER_COLUMNS } from './catering-import.mjs?v=20270102d';
import { readSheet } from '../sheets.mjs?v=20261218d';
import { downloadXlsx } from '../xlsx-write.mjs?v=20261230a';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => `<svg class="icon" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const money = n => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US');
const minus = n => n ? '−$' + n.toLocaleString('en-US') : '$0';
const signed = n => n ? `<span class="${n < 0 ? 'down' : 'up'}">${n > 0 ? '+' : '−'}$${Math.abs(n).toLocaleString('en-US')}</span>` : '—';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const day = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}（${'日一二三四五六'[new Date(d + 'T00:00:00Z').getUTCDay()]}）`;
const when = o => day(o.meal_date) + (o.meal_time ? ' ' + o.meal_time.slice(0, 5) : '');
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));
const BADGE = { done: 'badge-success', pos: 'badge-warning', booked: 'badge-info' };
const badge = s => `<span class="badge ${BADGE[s]}">${STATE_NAME[s]}</span>`;
const stat = (label, value, desc = '') => `<div class="card stat-card"><div class="stat"><p class="stat-label">${label}</p><div class="stat-row"><p class="stat-value">${value}</p></div><p class="stat-description">${desc}</p></div></div>`;
// 表格：標題前面加 # 的欄位靠右；儲存格內容由呼叫端先跳脫。
const cells = (heads, row) => row.map((c, i) => `<td class="table-cell${heads[i][0] === '#' ? ' num' : ''}" data-label="${heads[i].replace('#', '')}">${c}</td>`).join('');
const table = (heads, rows, total) => `<div class="table-wrap"><table class="table table-compact dt many ct-table"><thead><tr class="table-row">${heads.map(h => `<th class="table-heading${h[0] === '#' ? ' num' : ''}">${h.replace('#', '')}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr class="table-row">${cells(heads, r)}</tr>`).join('')}${total ? `<tr class="table-row total">${cells(heads, total)}</tr>` : ''}</tbody></table></div>`;
const segmented = (name, options, value) => `<span class="segmented" role="group" aria-label="${name}">${options.map(([v, t]) => `<button type="button" class="segmented-item" data-seg="${v}" aria-pressed="${v === value}">${t}</button>`).join('')}</span>`;
const exportBtn = (id, text = '匯出 Excel') => `<button type="button" class="btn" id="${id}">${ic('download')}${text}</button>`;
const sumBox = (a, pct, label) => `<div><span>餐點金額</span><b>${money(a.food)}</b></div><div><span>服務費 ${Number(pct)}%</span><b>${minus(a.fee)}</b></div><div><span>扣服務費後</span><b>${money(a.afterFee)}</b></div>${a.adj ? `<div><span>手動加扣</span><b>${signed(a.adj)}</b></div>` : ''}<div class="big"><span>${label}</span><b>${money(a.net)}</b></div>`;
const clampQty = v => Math.max(0, Math.min(9999, Math.trunc(Number(v)) || 0));
const TABS = [['orders', '訂單'], ['meals', '菜單設置'], ['vendor', '廠商查詢'], ['month', '月結'], ['setup', '設定']];
const MODES = [['advance', '預先訂餐'], ['sameday', '當天補登']];

export async function show(ctx) {
  const { view, params, isAlive, catering: api, store, nameOf, storeNames, base = '#lab?t=catering&' } = ctx;
  const link = o => base + new URLSearchParams(o);
  const tab = params.tab || 'orders';
  const KEY = 'ct_store';
  let codes = await api.stores();
  if (!isAlive()) return;
  const saved = localStorage.getItem(KEY);
  // 還沒設定過的店也能先建菜單：第一次儲存時才建立這間店（fresh）。
  const storeList = Object.keys(storeNames).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'zh-Hant'));
  const code = codes.includes(saved) || storeList.includes(saved) ? saved : codes.includes(store()) ? store() : codes[0] || store() || storeList[0];
  let fresh = !codes.includes(code);
  let vendors = [], meals = [];
  if (!fresh) { ({ vendors, meals } = await api.settings(code)); if (!isAlive()) return; }
  const byId = id => vendors.find(v => v.id === id);
  const vendorName = id => byId(id)?.name || '（未知廠商）';
  const storeText = code ? `${nameOf(code)}（${code}）` : '';
  const fileName = (what, range = '') => `外賣紀錄_${nameOf(code)}_${what}${range ? '_' + range : ''}.xlsx`;
  const go = o => { location.hash = link(o); };

  view.className = 'ct';
  const ready = !fresh && vendors.length > 0;
  const tabs = ready ? TABS : TABS.filter(([k]) => ['meals', 'setup'].includes(k)), here = { mealimport: 'meals', new: 'orders', pos: 'orders', import: 'orders' }[tab] || tab;
  const shown = ready || here === 'meals' ? here : 'setup';
  view.innerHTML = `${ready ? `<p class="muted ct-store">${ic('store')}${esc(storeText)}</p>` : ''}<nav class="ct-tabs" aria-label="外賣紀錄">${tabs.map(([k, n]) => `<a href="${link({ tab: k })}" ${k === shown ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</nav><div class="ct-body" id="ctBody"></div>`;
  const body = view.querySelector('#ctBody'), q = s => body.querySelector(s), qa = s => [...body.querySelectorAll(s)];
  const status = (text, error = false) => { const el = q('#ctStatus'); if (el) { el.textContent = text; el.className = 'status' + (error ? ' error' : ''); } };
  const statusLine = '<p id="ctStatus" class="status" role="status"></p>';
  // 存檔：按鈕先鎖住避免重複送出，失敗時留在原畫面並顯示原因。
  async function saving(btn, fn) {
    btn.disabled = true; status('儲存中…');
    try { await fn(); } catch (e) { if (btn.isConnected) { btn.disabled = false; status('儲存失敗：' + e.message, true); } }
  }
  const vendorOptions = (value, all = false) => (all ? '<option value="">所有廠商</option>' : '') + vendors.filter(v => all || v.active || v.id === value).map(v => `<option value="${v.id}" ${v.id === value ? 'selected' : ''}>${esc(v.name)}${v.active ? '' : '（已停用）'}</option>`).join('');

  const storeOptions = current => storeList.map(c => `<option value="${c}" ${c === current ? 'selected' : ''}>${esc(nameOf(c))}（${c}）${codes.includes(c) ? '・已設定' : ''}</option>`).join('');
  const saveMeals = async rows => { if (fresh) { await api.save('stores', [{ store_code: code }]); codes.push(code); fresh = false; localStorage.setItem(KEY, code); } await api.save('meals', rows); };

  /* ---------- 設定：門店與廠商 ---------- */
  function setupPage() {
    let current = code;
    let draft = vendors.length ? vendors.map(v => ({ ...v })) : [{ name: '', fee_pct: '', mode: 'advance', active: true }];
    const draw = () => {
      body.innerHTML = `<div class="card"><h2>${ready ? '門店' : '第一次使用，先完成設定'}</h2><p class="muted">${ready ? '每間店的廠商、餐點和訂單各自分開。選還沒設定過的店，就會替那間店建立新的設定。' : '選門店、填合作廠商和服務費。之後可以在「設定」修改。'}</p>
        <label class="field ct-half">這是哪一間店<select class="select" id="ctStore">${storeOptions(current)}</select></label></div>
      <div class="card"><div class="sec-head"><h2>合作廠商</h2><span class="row-buttons ct-flat">${vendors.length ? exportBtn('vExport') : ''}<button type="button" class="btn" id="vAdd">＋ 新增廠商</button></span></div>
        ${table(['廠商名稱', '服務費 %', '訂餐方式', '狀態'], draft.map((v, i) => [
          `<input class="input ct-wide" data-i="${i}" data-k="name" value="${esc(v.name)}" maxlength="60" aria-label="廠商名稱" placeholder="廠商名稱">`,
          `<span class="ct-pct"><input class="input" data-i="${i}" data-k="fee_pct" value="${v.fee_pct === '' ? '' : Number(v.fee_pct)}" type="number" min="0" max="100" step="0.01" inputmode="decimal" aria-label="服務費 %"> %</span>`,
          `<select class="select" data-i="${i}" data-k="mode" aria-label="訂餐方式">${MODES.map(([m, n]) => `<option value="${m}" ${m === v.mode ? 'selected' : ''}>${n}</option>`).join('')}</select>`,
          v.id ? `<label class="check"><input type="checkbox" class="switch" role="switch" data-i="${i}" data-k="active" ${v.active ? 'checked' : ''}> 使用中</label>` : `<button type="button" class="btn btn-sm btn-quiet" data-drop="${i}">移除</button>`]))}
        <p class="muted">預先訂餐：廠商提前給訂單。當天補登：當天才知道份數，事後再記錄。改服務費只影響之後建立的訂單。</p></div>
      <div class="row-buttons"><button type="button" class="btn btn-primary" id="vSave">${ready ? '儲存設定' : '儲存，下一步設定菜單'}</button>${statusLine}</div>`;
      const read = e => { const { i, k } = e.target.dataset; if (k) draft[i][k] = k === 'active' ? e.target.checked : e.target.value; };
      qa('[data-k]').forEach(el => el.addEventListener('change', read));
      qa('[data-drop]').forEach(b => b.addEventListener('click', () => { draft.splice(+b.dataset.drop, 1); draw(); }));
      q('#vAdd').addEventListener('click', () => { draft.push({ name: '', fee_pct: '', mode: 'advance', active: true }); draw(); qa('[data-k=name]').at(-1).focus(); });
      q('#vExport')?.addEventListener('click', () => downloadXlsx(fileName('廠商'), [{ name: '廠商', widths: [24, 12, 14, 10], rows: [['廠商名稱', '服務費 %', '訂餐方式', '狀態'], ...vendors.map(v => [v.name, Number(v.fee_pct), Object.fromEntries(MODES)[v.mode], v.active ? '使用中' : '已停用'])] }]));
      q('#ctStore').addEventListener('change', async e => {
        const next = e.target.value;
        if (codes.includes(next)) { localStorage.setItem(KEY, next); return show(ctx); }
        current = next;
        draft = draft.filter(v => !v.id); if (!draft.length) draft.push({ name: '', fee_pct: '', mode: 'advance', active: true });
        vendors = []; draw(); status(`${nameOf(next)} 還沒設定過，填好廠商後儲存。`);
      });
      q('#vSave').addEventListener('click', e => {
        const rows = draft.map(v => ({ ...v, name: v.name.trim() })).filter(v => v.id || v.name || v.fee_pct !== '');
        if (!rows.length) return status('至少要有一個廠商', true);
        if (rows.some(v => !v.name)) return status('廠商名稱不能空白', true);
        if (new Set(rows.map(v => v.name)).size < rows.length) return status('廠商名稱重複', true);
        if (rows.some(v => v.fee_pct === '' || !(Number(v.fee_pct) >= 0 && Number(v.fee_pct) <= 100))) return status('服務費要填 0 到 100', true);
        saving(e.target, async () => {
          if (!codes.includes(current)) await api.save('stores', [{ store_code: current }]);
          await api.save('vendors', rows.map(v => ({ id: v.id || crypto.randomUUID(), store_code: current, name: v.name, fee_pct: Number(v.fee_pct), mode: v.mode, active: v.active })));
          localStorage.setItem(KEY, current);
          const target = link({ tab: meals.length && current === code ? (ready ? 'setup' : 'orders') : 'meals' });
          if (location.hash === target) { await show(ctx); view.querySelector('#ctStatus').textContent = '✓ 已儲存'; } else location.hash = target;
        });
      });
    };
    draw();
  }

  /* ---------- 菜單設置 ---------- */
  function mealsPage(message = '') {
    let edit = null;
    const draw = () => {
      const m = edit || { name: '', contents: '', price: '' };
      body.innerHTML = `${ready ? '' : `<div class="card"><label class="field ct-half">這是哪一間店的菜單<select class="select" id="mStore">${storeOptions(code)}</select></label><p class="muted">可以先建好菜單，再到「設定」填合作廠商和服務費，完成後就能建立訂單。</p></div>`}<form class="card" id="mForm"><h2>${edit ? '修改餐點' : '新增餐點'}</h2><div class="ct-meal">
          <label class="field">餐點名稱<input class="input" name="name" required maxlength="60" value="${esc(m.name)}" placeholder="例如：炸雞餐盒"></label>
          <label class="field">內容<input class="input" name="contents" maxlength="300" value="${esc(m.contents)}" placeholder="例如：炸雞 2 塊、薯條(小)、紅茶(小)"></label>
          <label class="field">價格<input class="input" name="price" required type="number" min="0" max="1000000" step="1" inputmode="numeric" value="${m.price}"></label>
          <span class="row-buttons ct-flat"><button class="btn btn-primary" id="mSave">${edit ? '儲存' : '新增'}</button>${edit ? '<button type="button" class="btn" id="mCancel">取消</button>' : ''}</span></div>${statusLine}</form>
        <div class="card"><div class="sec-head"><h2>餐點清單（${meals.length}）</h2><span class="row-buttons ct-flat"><a class="btn" href="${link({ tab: 'mealimport' })}">${ic('upload')}批次匯入</a>${meals.length ? exportBtn('mExport') : ''}</span></div>
          ${meals.length ? table(['餐點名稱', '內容', '#價格', '狀態', ''], meals.map(x => [`<b>${esc(x.name)}</b>`, `<span class="ct-text">${esc(x.contents) || '—'}</span>`, money(x.price), `<span class="badge ${x.active ? 'badge-success' : ''}">${x.active ? '使用中' : '已停用'}</span>`, `<button type="button" class="btn btn-sm" data-edit="${x.id}">修改</button> <button type="button" class="btn btn-sm btn-quiet" data-toggle="${x.id}">${x.active ? '停用' : '啟用'}</button>`])) : '<p class="blank">還沒有餐點，先新增一個。</p>'}
          <p class="muted">所有廠商共用同一份價格。改價格只影響之後加入的餐點，舊訂單保留當時的價格。</p></div>`;
      if (message) { status(message); message = ''; }
      q('#mStore')?.addEventListener('change', e => { localStorage.setItem(KEY, e.target.value); show(ctx); });
      const reload = async text => { ({ vendors, meals } = await api.settings(code)); if (isAlive()) mealsPage(text); };
      q('#mForm').addEventListener('submit', e => {
        e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)), name = f.name.trim();
        if (!name) return status('餐點名稱不能空白', true);
        if (meals.some(x => x.name === name && x.id !== edit?.id)) return status('已經有同名的餐點', true);
        saving(q('#mSave'), async () => { await saveMeals([{ id: edit?.id || crypto.randomUUID(), store_code: code, name, contents: f.contents.trim(), price: Number(f.price), active: edit ? edit.active : true }]); await reload('✓ 已儲存 ' + name); });
      });
      q('#mCancel')?.addEventListener('click', () => { edit = null; draw(); });
      qa('[data-edit]').forEach(b => b.addEventListener('click', () => { edit = meals.find(x => x.id === b.dataset.edit); draw(); q('[name=name]').focus(); }));
      qa('[data-toggle]').forEach(b => b.addEventListener('click', () => { const { id, store_code, name, contents, price, active } = meals.find(x => x.id === b.dataset.toggle); saving(b, async () => { await api.save('meals', [{ id, store_code, name, contents, price, active: !active }]); await reload(`✓ ${name} 已${active ? '停用' : '啟用'}`); }); }));
      q('#mExport')?.addEventListener('click', () => downloadXlsx(fileName('餐點'), [{ name: '餐點', widths: [24, 50, 10, 10], rows: [['餐點名稱', '內容', '價格', '狀態'], ...meals.map(x => [x.name, x.contents, x.price, x.active ? '使用中' : '已停用'])] }]));
    };
    draw();
  }

  /* ---------- 份數輸入：打字時只更新數字，不重畫整張表 ---------- */
  const qtyInput = (i, n) => `<span class="ct-qty"><button type="button" class="btn btn-sm btn-square" data-step="-1" data-i="${i}" aria-label="減少">−</button><input class="input" data-qty="${i}" value="${n}" inputmode="numeric" aria-label="份數"><button type="button" class="btn btn-sm btn-square" data-step="1" data-i="${i}" aria-label="增加">+</button></span>`;
  function bindQty(set, get) {
    qa('[data-qty]').forEach(el => { el.addEventListener('input', () => set(+el.dataset.qty, clampQty(el.value))); el.addEventListener('blur', () => { el.value = get(+el.dataset.qty); }); el.addEventListener('focus', () => el.select()); });
    qa('[data-step]').forEach(b => b.addEventListener('click', () => { const i = +b.dataset.i, n = clampQty(get(i) + Number(b.dataset.step)); set(i, n); q(`[data-qty="${i}"]`).value = n; }));
  }
  async function findOrder(id) { const o = await api.order(id); if (!o || o.store_code !== code) throw new Error('找不到這筆訂單，可能已經刪除'); return o; }

  /* ---------- 新增／修改訂餐單、當天補登 ---------- */
  async function formPage() {
    const old = params.id ? await findOrder(params.id) : null;
    if (!isAlive()) return;
    if (old?.status === 'done') return go({ tab: 'pos', id: old.id });
    const kind = old?.kind || (params.kind === 'sameday' ? 'sameday' : 'advance'), late = kind === 'sameday';
    const first = vendors.find(v => v.active && v.mode === kind) || vendors.find(v => v.active);
    if (!first && !old) { body.innerHTML = '<p class="card blank">沒有使用中的廠商，請先到「設定」啟用。</p>'; return; }
    const o = old || { id: crypto.randomUUID(), store_code: code, vendor_id: first.id, kind, status: 'open', meal_date: today(), meal_time: '12:00', fee_pct: first.fee_pct, items: [], pos_no: '', invoice_no: '', adjustment: 0, adjust_reason: '', note: '' };
    const refresh = () => {
      const a = amounts(o, i => i.qty);
      o.items.forEach((x, i) => { q(`[data-sub="${i}"]`).textContent = money(x.price * x.qty); });
      const total = q('tr.total'); if (total) { total.children[2].textContent = a.qty + ' 份'; total.children[3].textContent = money(a.food); }
      q('#ctSum').innerHTML = sumBox(a, o.fee_pct, '預估應收');
    };
    const drawItems = () => {
      q('#ctItems').innerHTML = o.items.length ? table(['餐點', '#單價', '份數', '#小計', ''], o.items.map((x, i) => [`<b>${esc(x.name)}</b>`, money(x.price), qtyInput(i, x.qty), `<span data-sub="${i}"></span>`, `<button type="button" class="btn btn-sm btn-quiet" data-del="${i}">移除</button>`]), ['合計', '', '', '', '']) : '<p class="blank">還沒有選餐點</p>';
      bindQty((i, n) => { o.items[i].qty = n; refresh(); }, i => o.items[i].qty);
      qa('[data-del]').forEach(b => b.addEventListener('click', () => { o.items.splice(+b.dataset.del, 1); drawItems(); }));
      refresh();
    };
    const active = meals.filter(m => m.active);
    body.innerHTML = `<div class="sec-head"><h2>${old ? '修改訂單' : late ? '當天補登' : '新增訂餐單'}</h2>${old ? '' : `<a class="btn" href="${link({ tab: 'import' })}">${ic('upload')}批次匯入</a>`}</div>
      ${late && !old ? '<p class="note">餐點已經出了，直接記錄實際份數，儲存後接著輸入 POS。</p>' : ''}
      <div class="card"><div class="ct-3"><label class="field">廠商<select class="select" id="oVendor">${vendorOptions(o.vendor_id)}</select></label>
        <label class="field">${late ? '出餐' : '用餐'}日期<input class="input" type="date" id="oDate" value="${o.meal_date}"></label>
        <label class="field">${late ? '出餐' : '取餐'}時間<input class="input" type="time" id="oTime" value="${(o.meal_time || '').slice(0, 5)}"></label></div></div>
      <div class="card"><h2>餐點與份數</h2>${active.length ? `<form class="ct-add" id="oAdd"><label class="field ct-grow">餐點<select class="select" id="aMeal"><option value="">請選擇餐點</option>${active.map(m => `<option value="${m.id}">${esc(m.name)}（${money(m.price)}）${m.contents ? '・' + esc(m.contents) : ''}</option>`).join('')}</select></label><label class="field">份數<input class="input" id="aQty" type="number" min="1" max="9999" step="1" value="1" inputmode="numeric"></label><button class="btn btn-primary">加入</button></form>` : `<p class="note">還沒有餐點，先到 <a href="${link({ tab: 'meals' })}">菜單設置</a> 新增。</p>`}<div id="ctItems"></div></div>
      <div class="card ct-2"><label class="field">備註<textarea class="input" id="oNote" rows="3" maxlength="500" placeholder="例如：分裝方式、送達地點">${esc(o.note)}</textarea></label><div class="ct-sum" id="ctSum"></div></div>
      <div class="row-buttons"><button type="button" class="btn btn-primary" id="oSave">${old ? '儲存修改' : late ? '儲存，接著輸入 POS' : '建立訂餐單'}</button><a class="btn" href="${link({ tab: 'orders' })}">取消</a>${old ? '<button type="button" class="btn btn-quiet danger-text" id="oDelete">刪除訂單</button>' : ''}${statusLine}</div>`;
    drawItems();
    q('#oAdd')?.addEventListener('submit', e => {
      e.preventDefault(); const m = meals.find(x => x.id === q('#aMeal').value), n = clampQty(q('#aQty').value);
      if (!m) return status('請先選餐點', true);
      if (n < 1) return status('份數要大於 0', true);
      // 已經在單子上的餐點直接加份數。
      const same = o.items.find(x => x.meal_id === m.id && x.price === m.price);
      if (same) same.qty = clampQty(same.qty + n); else o.items.push({ meal_id: m.id, name: m.name, contents: m.contents, price: m.price, qty: n, pos_qty: null });
      status(''); q('#aMeal').value = ''; q('#aQty').value = 1; drawItems(); q('#aMeal').focus();
    });
    q('#oVendor').addEventListener('change', e => { o.vendor_id = e.target.value; o.fee_pct = byId(o.vendor_id).fee_pct; refresh(); });
    q('#oSave').addEventListener('click', e => {
      o.meal_date = q('#oDate').value; o.meal_time = q('#oTime').value || null; o.note = q('#oNote').value.trim();
      if (!isDate(o.meal_date)) return status('請選日期', true);
      if (!o.items.length) return status('請至少選一個餐點', true);
      if (o.items.some(x => x.qty < 1)) return status('份數要大於 0；不要的餐點請按「移除」', true);
      // 改過訂餐內容，之前存的 POS 份數草稿就不能再用。
      saving(e.target, async () => { await api.save('orders', [{ ...pick(o), items: o.items.map(x => ({ ...x, pos_qty: null })) }]); go(late && !old ? { tab: 'pos', id: o.id } : { tab: 'orders' }); });
    });
    bindDelete(o);
  }
  // 存訂單時只送資料表的欄位，時間戳記由資料庫處理。
  const pick = o => Object.fromEntries(['id', 'store_code', 'vendor_id', 'kind', 'status', 'meal_date', 'meal_time', 'fee_pct', 'items', 'pos_no', 'invoice_no', 'adjustment', 'adjust_reason', 'note'].map(k => [k, o[k]]));
  function bindDelete(o) {
    const b = q('#oDelete'); if (!b) return;
    b.addEventListener('click', () => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '再按一次確定刪除'; return; } saving(b, async () => { await api.remove(o.id); go({ tab: 'orders' }); }); });
  }

  /* ---------- 輸入 POS 並核對 ---------- */
  async function posPage() {
    const o = await findOrder(params.id);
    if (!isAlive()) return;
    const items = o.items.map(x => ({ ...x, pos_qty: x.pos_qty ?? x.qty })), done = o.status === 'done';
    let sign = o.adjustment > 0 ? 1 : -1, agreed = done;
    const adjustment = () => sign * Math.min(10000000, Math.max(0, Math.trunc(Number(q('#pAdj').value)) || 0)) || 0;
    const check = x => !x.qty ? '<span class="badge badge-info">手動增加</span>' : x.pos_qty === x.qty ? '<span class="badge badge-success">相符</span>' : `<span class="badge badge-danger">${x.pos_qty < x.qty ? '少' : '多'} ${Math.abs(x.pos_qty - x.qty)} 份</span>`;
    const refresh = () => {
      const a = amounts({ ...o, items, adjustment: adjustment() }), diff = mismatches(items).length;
      items.forEach((x, i) => { q(`[data-sub="${i}"]`).textContent = money(x.price * x.pos_qty); q(`[data-check="${i}"]`).innerHTML = check(x); q(`[data-sub="${i}"]`).closest('tr').classList.toggle('flag', x.pos_qty !== x.qty); });
      const t = q('tr.total'); t.children[2].textContent = items.reduce((n, x) => n + x.qty, 0); t.children[3].textContent = a.qty + ' 份'; t.children[5].textContent = money(a.food);
      q('#ctSum').innerHTML = sumBox(a, o.fee_pct, '這筆應收');
      q('#pAgree').hidden = !diff; q('#pDiff').textContent = diff;
    };
    const drawItems = () => {
      q('#ctItems').innerHTML = table(['餐點', '#單價', '#訂餐份數', 'POS 份數', '核對', '#小計', ''], items.map((x, i) => [`<b>${esc(x.name)}</b>`, money(x.price), x.qty, qtyInput(i, x.pos_qty), `<span data-check="${i}"></span>`, `<span data-sub="${i}"></span>`, x.qty ? '' : `<button type="button" class="btn btn-sm btn-quiet" data-del="${i}">移除</button>`]), ['合計', '', '', '', '', '', '']);
      bindQty((i, n) => { items[i].pos_qty = n; agreed = q('#pOk').checked = false; refresh(); }, i => items[i].pos_qty);
      qa('[data-del]').forEach(b => b.addEventListener('click', () => { items.splice(+b.dataset.del, 1); drawItems(); }));
      refresh();
    };
    body.innerHTML = `<div class="card"><div class="sec-head"><h2>${esc(vendorName(o.vendor_id))}・${when(o)}</h2><span class="row-buttons ct-flat">${badge(stateOf(o, today()))}${done ? '' : `<a class="btn btn-sm" href="${link({ tab: 'new', id: o.id })}">修改訂餐內容</a>`}</span></div>
        <div class="ct-2"><label class="field">POS 訂單號<input class="input" id="pNo" maxlength="40" value="${esc(o.pos_no)}" autocomplete="off"></label><label class="field">發票號碼<input class="input" id="pInv" maxlength="20" value="${esc(o.invoice_no)}" placeholder="AB-12345678" autocomplete="off"></label></div><p class="muted">訂單號和發票號碼填其中一個就可以。</p></div>
      <div class="card"><div class="sec-head"><h2>核對餐點和份數</h2><span class="row-buttons ct-flat"><button type="button" class="btn" id="pAdd" aria-expanded="false" aria-controls="pAddForm">＋ 增加餐點</button><button type="button" class="btn" id="pAll">全部相符</button></span></div>
        <form class="ct-add" id="pAddForm" hidden><label class="field">餐點<select class="select" id="aMeal">${meals.filter(m => m.active).map(m => `<option value="${m.id}">${esc(m.name)}（${money(m.price)}）</option>`).join('')}<option value="">自己輸入…</option></select></label>
          <label class="field" data-own>餐點名稱<input class="input" id="aName" maxlength="60"></label><label class="field" data-own>單價<input class="input" id="aPrice" type="number" min="0" max="1000000" step="1" inputmode="numeric"></label>
          <label class="field">份數<input class="input" id="aQty" type="number" min="1" max="9999" step="1" value="1" inputmode="numeric"></label><button class="btn btn-primary">加入</button><p class="status error" id="aError" role="status"></p></form>
        <div id="ctItems"></div><label class="check ct-agree" id="pAgree"><input type="checkbox" class="checkbox" id="pOk" ${agreed ? 'checked' : ''}> <span>有 <b id="pDiff"></b> 項和訂餐不同，我已確認以 POS 份數計算</span></label></div>
      <div class="card"><h2>加扣金額與備註</h2><div class="ct-2"><div class="ct-stack"><div class="field"><span id="adjLabel">手動加扣金額</span><span class="ct-adj" id="pSign">${segmented('加收或扣除', [['1', '加收'], ['-1', '扣除']], String(sign))}<input class="input" id="pAdj" type="number" min="0" max="10000000" step="1" inputmode="numeric" value="${Math.abs(o.adjustment)}" aria-labelledby="adjLabel"></span></div>
        <label class="field">加扣原因<input class="input" id="pReason" maxlength="200" value="${esc(o.adjust_reason)}"></label><label class="field">備註<textarea class="input" id="pNote" rows="3" maxlength="500">${esc(o.note)}</textarea></label></div><div class="ct-sum" id="ctSum"></div></div></div>
      <div class="row-buttons"><button type="button" class="btn btn-primary" id="pDone">${done ? '儲存修改' : '確認完成'}</button>${done ? '' : '<button type="button" class="btn" id="pDraft">先存草稿</button>'}<a class="btn" href="${link({ tab: 'orders' })}">返回</a><button type="button" class="btn btn-quiet danger-text" id="oDelete">刪除訂單</button>${statusLine}</div>`;
    drawItems();
    q('#pOk').addEventListener('change', e => { agreed = e.target.checked; status(''); });
    q('#pAll').addEventListener('click', () => { for (const x of items) if (x.qty) x.pos_qty = x.qty; drawItems(); });
    q('#pAdj').addEventListener('input', refresh);
    qa('#pSign [data-seg]').forEach(b => b.addEventListener('click', () => { sign = Number(b.dataset.seg); qa('#pSign [data-seg]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); refresh(); }));
    const own = () => qa('[data-own]').forEach(el => { el.hidden = !!q('#aMeal').value; });
    own(); q('#aMeal').addEventListener('change', own);
    q('#pAdd').addEventListener('click', e => { const f = q('#pAddForm'); f.hidden = !f.hidden; e.target.setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) q('#aMeal').focus(); });
    q('#pAddForm').addEventListener('submit', e => {
      e.preventDefault();
      const m = meals.find(x => x.id === q('#aMeal').value), n = clampQty(q('#aQty').value), name = q('#aName').value.trim(), price = q('#aPrice').value;
      const fail = t => { q('#aError').textContent = t; };
      if (!m && !name) return fail('請填餐點名稱');
      if (!m && (price === '' || !(Number(price) >= 0))) return fail('請填單價');
      if (n < 1) return fail('份數要大於 0');
      // 已經在單子上的同一個餐點、同一個價格就直接加份數。
      const same = items.find(x => m ? x.meal_id === m.id && x.price === m.price : !x.meal_id && x.name === name && x.price === Math.trunc(price));
      if (same) same.pos_qty = clampQty(same.pos_qty + n);
      else items.push({ meal_id: m?.id || null, name: m?.name || name, contents: m?.contents || '', price: m ? m.price : Math.trunc(price), qty: 0, pos_qty: n });
      fail(''); q('#aName').value = q('#aPrice').value = ''; q('#aQty').value = 1; agreed = q('#pOk').checked = false; drawItems();
    });
    const save = (btn, state) => {
      const pos_no = q('#pNo').value.trim(), raw = q('#pInv').value.trim(), invoice_no = raw ? invoiceNo(raw) : '';
      if (invoice_no === null) return status('發票號碼格式不對，應該是兩碼英文加八碼數字', true);
      if (state === 'done') {
        if (!pos_no && !invoice_no) return status('訂單號或發票號碼至少要填一個', true);
        if (mismatches(items).length && !agreed) return status('有餐點和訂餐不同，請先勾選確認', true);
        if (!items.some(x => x.pos_qty > 0)) return status('POS 份數全部是 0，若訂單取消請按「刪除訂單」', true);
      }
      saving(btn, async () => { await api.save('orders', [pick({ ...o, status: state, items, pos_no, invoice_no, adjustment: adjustment(), adjust_reason: q('#pReason').value.trim(), note: q('#pNote').value.trim() })]); go({ tab: 'orders' }); });
    };
    q('#pDone').addEventListener('click', e => save(e.target, 'done'));
    q('#pDraft')?.addEventListener('click', e => save(e.target, 'open'));
    bindDelete(o);
  }

  /* ---------- 批次匯入：下載範例檔 → 選檔 → 預覽 → 確認 ---------- */
  function importPage({ title, help, back, sample, plan, preview, count, commit }) {
    let current = null;
    body.innerHTML = `<div class="card"><div class="sec-head"><h2>${title}</h2><button type="button" class="btn" id="iSample">${ic('download')}下載範例檔</button></div><p class="muted">${help}</p>
        <label class="drop ct-drop" id="iDrop"><input type="file" id="iFile" accept=".xlsx">${ic('upload')}<strong>拖曳檔案到這裡，或按一下選檔</strong><span>.xlsx，一次最多 2000 列</span></label></div>
      <div id="iPreview"></div><div class="row-buttons"><button type="button" class="btn btn-primary" id="iGo" disabled>匯入</button><a class="btn" href="${link(back)}">返回</a>${statusLine}</div>`;
    const draw = () => { q('#iPreview').innerHTML = `<div class="card">${preview(current)}</div>`; const n = count(current); q('#iGo').disabled = !n; q('#iGo').textContent = n ? `匯入 ${n} 筆` : '沒有可匯入的資料'; q('#iDup')?.addEventListener('change', e => { current.dup = e.target.checked; draw(); }); };
    const load = async file => {
      if (!file) return;
      current = null; q('#iPreview').innerHTML = ''; q('#iGo').disabled = true; status('讀取中…');
      try { if (!/\.xlsx$/i.test(file.name)) throw new Error('只支援 .xlsx，請用 Excel 另存成 .xlsx'); const rows = await plan(await readSheet(file)); if (!isAlive()) return; current = { rows, dup: false }; draw(); status(''); }
      catch (e) { status('無法匯入：' + e.message, true); }
    };
    q('#iSample').addEventListener('click', sample);
    q('#iFile').addEventListener('change', e => { load(e.target.files[0]); e.target.value = ''; });
    const drop = q('#iDrop');
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); }); drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); load(e.dataTransfer.files[0]); });
    q('#iGo').addEventListener('click', e => saving(e.target, async () => { await commit(current); go(back); }));
  }
  const tag = (kind, name) => `<span class="badge ${kind}">${name}</span>`;
  const errorsHtml = r => `${tag('badge-danger', '有問題')}<small class="why danger-text">${r.errors.map(esc).join('<br>')}</small>`;
  const tally = pairs => pairs.filter(([, n]) => n).map(([t, n]) => `${t} ${n} 筆`).join('、');
  const byState = (rows, s) => rows.filter(r => r.state === s);
  const mealImport = () => importPage({
    title: '批次匯入餐點', back: { tab: 'meals' }, help: '一列一個餐點。已經有同名餐點時，會更新內容和價格。',
    sample: () => downloadXlsx('餐點匯入範例.xlsx', [{ name: '餐點', widths: [24, 50, 10], rows: [MEAL_COLUMNS, ['範例 炸雞餐盒', '炸雞 2 塊、薯條(小)、紅茶(小)（範例開頭的列不會匯入，可以刪除）', 165]] }]),
    plan: rows => planMeals(rows, meals),
    preview: ({ rows }) => `<h2>預覽</h2><p class="muted">${tally([['新增', byState(rows, 'new').length], ['更新', byState(rows, 'update').length], ['沒有變更', byState(rows, 'same').length], ['有問題', byState(rows, 'error').length]])}${byState(rows, 'error').length ? '，有問題的不會匯入' : ''}</p>${table(['餐點名稱', '內容', '#價格', '結果'], rows.map(r => [`<b>${esc(r.name) || '—'}</b>`, `<span class="ct-text">${esc(r.contents) || '—'}</span>`, r.price === null ? '—' : r.state === 'update' && r.old.price !== r.price ? `<span class="dim">${money(r.old.price)} → </span>${money(r.price)}` : money(r.price), r.state === 'error' ? `<span class="ct-text">第 ${r.line} 列 ${errorsHtml(r)}</span>` : { new: tag('badge-success', '新增'), update: tag('badge-info', '更新'), same: '沒有變更' }[r.state]]))}`,
    count: ({ rows }) => byState(rows, 'new').length + byState(rows, 'update').length,
    commit: ({ rows }) => saveMeals(rows.filter(r => ['new', 'update'].includes(r.state)).map(r => ({ id: r.old?.id || crypto.randomUUID(), store_code: code, name: r.name, contents: r.contents, price: r.price, active: r.old ? r.old.active : true }))),
  });
  const orderImport = () => importPage({
    title: '批次匯入訂單', back: { tab: 'orders' }, help: '一列一個餐點，廠商、日期、時間都相同的列會合成一張訂單。廠商和餐點名稱要和設定裡的一樣，價格由「菜單設置」帶入。',
    sample: () => { const v = vendors.filter(x => x.active), m = meals.filter(x => x.active); downloadXlsx('訂單匯入範例.xlsx', [
      { name: '訂單', widths: [22, 14, 10, 24, 8, 40], rows: [ORDER_COLUMNS, ['範例廠商', today(), '11:30', '炸雞餐盒', 30, '範例開頭的列不會匯入，可以刪除'], ['範例廠商', today(), '11:30', '紅茶(中)', 30, '']] },
      { name: '可用的廠商和餐點', widths: [24, 24, 10], rows: [['廠商', '餐點', '價格'], ...Array.from({ length: Math.max(v.length, m.length) }, (_, i) => [v[i]?.name ?? '', m[i]?.name ?? '', m[i]?.price ?? ''])] }]); },
    plan: async rows => {
      const first = planOrders(rows, vendors, meals), dates = first.map(g => g.date).filter(Boolean).sort();
      return dates.length ? planOrders(rows, vendors, meals, await api.orders(code, dates[0], dates.at(-1))) : first;
    },
    preview: ({ rows, dup }) => { const d = byState(rows, 'dup').length, bad = byState(rows, 'error').length; return `<h2>預覽</h2><p class="muted">${tally([['新訂單', byState(rows, 'new').length], ['可能重複', d], ['有問題', bad]])}${bad ? '，有問題的不會匯入' : ''}</p>${d ? `<label class="check ct-agree"><input type="checkbox" class="checkbox" id="iDup" ${dup ? 'checked' : ''}> 可能重複的 ${d} 筆也要匯入</label>` : ''}
      ${table(['用餐日期', '廠商', '餐點', '#份數', '#餐點金額', '結果'], rows.map(g => { const a = amounts({ items: g.items, fee_pct: 0 }); return [g.date ? when({ meal_date: g.date, meal_time: g.time }) : esc(g.dateText) || '—', esc(g.vendorText) || '—', `<span class="ct-text">${esc(itemsText(g.items)) || '—'}${g.note ? `<small class="why">${esc(g.note)}</small>` : ''}</span>`, a.qty, money(a.food), g.state === 'error' ? `<span class="ct-text">${errorsHtml(g)}</span>` : g.state === 'dup' ? `<span class="ct-text">${tag('badge-warning', '可能重複')}<small class="why">已有同廠商、同日期時間的訂單</small></span>` : tag('badge-success', '新訂單')]; }))}`; },
    count: ({ rows, dup }) => rows.filter(g => g.state === 'new' || (dup && g.state === 'dup')).length,
    commit: ({ rows, dup }) => api.save('orders', rows.filter(g => g.state === 'new' || (dup && g.state === 'dup')).map(g => ({ id: crypto.randomUUID(), store_code: code, vendor_id: g.vendor.id, kind: g.vendor.mode, status: 'open', meal_date: g.date, meal_time: g.time || null, fee_pct: g.vendor.fee_pct, items: g.items, pos_no: '', invoice_no: '', adjustment: 0, adjust_reason: '', note: g.note }))),
  });

  /* ---------- 訂單清單 ---------- */
  const action = o => { const s = stateOf(o, today()); return `<a class="btn btn-sm ${s === 'pos' ? 'btn-primary' : ''}" href="${link(s === 'booked' ? { tab: 'new', id: o.id } : { tab: 'pos', id: o.id })}">${{ pos: '輸入 POS', booked: '修改', done: '查看' }[s]}</a>`; };
  const orderItems = o => `<span class="ct-text">${esc(itemsText(o.items))}${mismatches(o.items).length ? '<small class="why">份數和訂餐不同，以 POS 為準</small>' : ''}${o.note ? `<small class="why">${esc(o.note)}</small>` : ''}</span>`;
  const byDate = (a, b) => (a.meal_date + (a.meal_time || '')).localeCompare(b.meal_date + (b.meal_time || ''));
  async function ordersPage() {
    const t = today(), from = t.slice(0, 8) + '01';
    const [open, recent] = await Promise.all([api.openOrders(code), api.orders(code, from, monthEnd(t))]);
    if (!isAlive()) return;
    const doneList = recent.filter(o => o.status === 'done').sort(byDate).reverse(), g = s => open.filter(o => stateOf(o, t) === s).sort(byDate);
    const pos = g('pos'), booked = g('booked'), all = [...pos, ...booked, ...doneList], sums = totals(doneList), month = +t.slice(5, 7);
    let f = params.f || 'all', v = params.v || '';
    const draw = () => {
      const list = all.filter(o => (f === 'all' || stateOf(o, t) === f) && (!v || o.vendor_id === v));
      body.innerHTML = `<div class="summary">${stat('待輸入 POS', pos.length + ' 筆', pos.length ? '需要處理' : '都處理完了')}${stat('已預訂', booked.length + ' 筆', '接下來的訂單')}${stat(`${month} 月已完成`, sums.n + ' 筆', `扣服務費後 ${money(sums.afterFee)}`)}</div>
        <div class="card"><div class="sec-head"><h2>訂單</h2><span class="row-buttons ct-flat"><a class="btn" href="${link({ tab: 'import' })}">${ic('upload')}批次匯入</a><a class="btn" href="${link({ tab: 'new', kind: 'sameday' })}">當天補登</a><a class="btn btn-primary" href="${link({ tab: 'new' })}">＋ 新增訂餐單</a>${list.length ? exportBtn('oExport') : ''}</span></div>
        <div class="filters">${segmented('狀態', [['all', '全部'], ['pos', '待輸入 POS'], ['booked', '已預訂'], ['done', '已完成']], f)}<select class="select" id="oV" aria-label="廠商">${vendorOptions(v, true)}</select></div>
        ${list.length ? table(['用餐日期', '廠商', '餐點', '#份數', '#餐點金額', '#服務費', '#扣服務費後', '狀態', ''], list.map(o => { const a = amounts(o); return [when(o), esc(vendorName(o.vendor_id)), orderItems(o), a.qty, money(a.food), minus(a.fee), money(a.afterFee), badge(stateOf(o, t)), action(o)]; })) : '<p class="blank">沒有符合的訂單</p>'}
        <p class="muted">已完成的只列本月，之前的訂單請到「廠商查詢」。</p></div>`;
      qa('[data-seg]').forEach(b => b.addEventListener('click', () => { f = b.dataset.seg; draw(); }));
      q('#oV').addEventListener('change', e => { v = e.target.value; draw(); });
      q('#oExport')?.addEventListener('click', () => downloadXlsx(fileName('訂單', t), orderSheets(list, vendorName, t)));
    };
    draw();
  }

  /* ---------- 廠商期間查詢 ---------- */
  async function vendorPage() {
    const t = today(), v = vendors.some(x => x.id === params.v) ? params.v : '';
    let from = isDate(params.from) ? params.from : t.slice(0, 8) + '01', to = isDate(params.to) ? params.to : t;
    if (from > to) [from, to] = [to, from];
    const list = (await api.orders(code, from, to)).filter(o => !v || o.vendor_id === v).sort(byDate);
    if (!isAlive()) return;
    const done = list.filter(o => o.status === 'done'), s = totals(done), left = list.length - done.length;
    body.innerHTML = `<form class="card" id="rForm"><div class="ct-range"><label class="field">廠商<select class="select" id="rV">${vendorOptions(v, true)}</select></label><label class="field">開始日期<input class="input" type="date" id="rF" value="${from}" required></label><label class="field">結束日期<input class="input" type="date" id="rT" value="${to}" required></label><button class="btn btn-primary">查詢</button></div>
        <div class="chips ct-chips"><span class="chl">快速選擇</span>${presets(t).map(([n, f, e]) => `<button type="button" class="chip" data-from="${f}" data-to="${e}" aria-pressed="${f === from && e === to}">${n}</button>`).join('')}</div></form>
      <div class="summary">${stat('已完成訂單', s.n + ' 筆', s.qty + ' 份' + (left ? `，另有 ${left} 筆未完成` : ''))}${stat('餐點金額', money(s.food))}${stat('服務費', minus(s.fee))}${stat('扣服務費後', money(s.afterFee))}${stat('應收', money(s.net), s.adj ? '含手動加扣 ' + signed(s.adj) : '')}</div>
      <div class="card"><div class="sec-head"><h2>${v ? esc(vendorName(v)) : '所有廠商'}・${from.replace(/-/g, '/')} 到 ${to.replace(/-/g, '/')}</h2>${list.length ? exportBtn('rExport', '匯出這段期間') : ''}</div>
      ${list.length ? table(['用餐日期', ...(v ? [] : ['廠商']), '餐點', '#份數', '訂單號／發票', '#餐點金額', '#服務費', '#扣服務費後', '#加扣', '#應收', '狀態', ''], list.map(o => { const a = amounts(o); return [when(o), ...(v ? [] : [esc(vendorName(o.vendor_id))]), orderItems(o), a.qty, [o.pos_no, o.invoice_no].filter(Boolean).map(esc).join('<br>') || '—', money(a.food), minus(a.fee), money(a.afterFee), signed(a.adj), `<b>${money(a.net)}</b>`, badge(stateOf(o, t)), action(o)]; }), ['合計（已完成）', ...(v ? [] : ['']), '', s.qty, '', money(s.food), minus(s.fee), money(s.afterFee), signed(s.adj), money(s.net), '', '']) : '<p class="blank">這段期間沒有訂單</p>'}</div>`;
    const search = (f, e) => go({ tab: 'vendor', v: q('#rV').value, from: f, to: e });
    q('#rForm').addEventListener('submit', e => { e.preventDefault(); search(q('#rF').value, q('#rT').value); });
    q('#rV').addEventListener('change', () => search(from, to));
    qa('[data-from]').forEach(b => b.addEventListener('click', () => search(b.dataset.from, b.dataset.to)));
    q('#rExport')?.addEventListener('click', () => downloadXlsx(fileName(v ? vendorName(v).replace(/[\\/:*?"<>|]/g, ' ') : '所有廠商', from + '_' + to), orderSheets(list, vendorName, t)));
  }

  /* ---------- 月結 ---------- */
  async function monthPage() {
    const t = today(), ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.m || '') ? params.m : t.slice(0, 7), from = ym + '-01', to = monthEnd(ym);
    const list = await api.orders(code, from, to);
    if (!isAlive()) return;
    const rows = settle(list, vendors), s = totals(list.filter(o => o.status === 'done')), left = list.filter(o => o.status !== 'done').length;
    body.innerHTML = `<div class="card"><div class="sec-head"><label class="field">結算月份<input class="input" type="month" id="mM" value="${ym}"></label>${list.length ? `<span class="row-buttons ct-flat">${exportBtn('mSum', '匯出月結總表')}${exportBtn('mAll', '匯出訂單明細')}</span>` : ''}</div></div>
      ${left ? `<div class="alert alert-warning" role="status"><div class="alert-body"><p class="alert-title">還有 ${left} 筆訂單沒完成</p><p class="alert-description">沒輸入 POS 的訂單不會算進月結，處理完再結算。</p></div></div>` : ''}
      <div class="summary">${stat('餐點金額', money(s.food), `${s.n} 筆，${s.qty} 份`)}${stat('服務費', minus(s.fee))}${stat('扣服務費後', money(s.afterFee))}${stat('手動加扣', signed(s.adj))}${stat('應收總額', money(s.net))}</div>
      <div class="card"><h2>各廠商</h2>${table(['廠商', '#訂單', '#份數', '#餐點金額', '#服務費', '#扣服務費後', '#加扣', '#應收', '狀態', ''], rows.map(r => [`<b>${esc(r.vendor.name)}</b><small class="why">服務費 ${(r.fees.length ? r.fees : [Number(r.vendor.fee_pct)]).join('%、')}%</small>`, r.n, r.qty, money(r.food), minus(r.fee), money(r.afterFee), signed(r.adj), `<b>${money(r.net)}</b>`, r.pending ? `<span class="badge badge-warning">${r.pending} 筆未完成</span>` : r.n ? '<span class="badge badge-success">可結算</span>' : '沒有訂單', `<a class="btn btn-sm" href="${link({ tab: 'vendor', v: r.vendor.id, from, to })}">看明細</a>`]), ['合計', s.n, s.qty, money(s.food), minus(s.fee), money(s.afterFee), signed(s.adj), money(s.net), '', ''])}
      <p class="muted">應收＝餐點金額（以 POS 份數計算）－服務費＋手動加扣</p></div>`;
    q('#mM').addEventListener('change', e => { if (e.target.value) go({ tab: 'month', m: e.target.value }); });
    q('#mSum')?.addEventListener('click', () => downloadXlsx(fileName('月結', ym), [settleSheet(rows), ...orderSheets(list, vendorName, t)]));
    q('#mAll')?.addEventListener('click', () => downloadXlsx(fileName('訂單明細', ym), orderSheets(list, vendorName, t)));
  }

  if (!ready && here !== 'meals') return setupPage();
  await ({ orders: ordersPage, new: formPage, pos: posPage, vendor: vendorPage, month: monthPage, meals: () => mealsPage(), setup: setupPage, import: orderImport, mealimport: mealImport }[tab] || ordersPage)();
}
