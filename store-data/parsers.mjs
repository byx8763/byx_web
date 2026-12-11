/* 把四種報表轉成資料庫的列。日期一律取自檔案內容，不看檔名（外送訂單的檔名只用來決定覆蓋範圍）。
   每個 parse 函式回傳 { kind, label, store, dates, rows, summary } 或丟出錯誤（錯誤訊息會顯示為「已略過」的原因）。 */

const clean = v => String(v ?? '').replace(/\s+/g, '');
const num = v => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/,/g, '').trim();
  if (!s || s === '-') return null;
  const n = Number(s); return Number.isFinite(n) ? n : null;
};
const text = v => { const s = String(v ?? '').trim(); return s ? s : null; };
const pad = n => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const slashDate = s => { const m = String(s).match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/); return m ? ymd(m[1], +m[2], +m[3]) : null; };
// Excel 日期序號（1900 系統）轉 YYYY-MM-DD。
const serialDate = n => { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000); return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
const cellDate = v => typeof v === 'number' ? (v > 20000 && v < 80000 ? serialDate(v) : null) : slashDate(v);
export const dateRange = (from, to) => { const out = []; for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10)); return out; };
const seconds = v => { const m = String(v ?? '').trim().match(/^(-?)(\d+):(\d{2}):(\d{2})$/); return m ? (m[1] ? -1 : 1) * (+m[2] * 3600 + +m[3] * 60 + +m[4]) : null; };
const stamp = v => { const m = String(v ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/); return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] || '00'}` : null; };
const STORE = /^TW[A-Z]\d{3}$/;

/* ---------- 判斷是哪一種報表 ---------- */
// 銷售資料的表頭列可能在標題列（含中文店名）下方，所以往下找幾列。
function salesHeader(rows) {
  for (let h = 0; h < Math.min(rows.length, 15); h++) {
    const r = (rows[h] || []).map(c => clean(c).toUpperCase());
    if (r[0] === 'CODE_TXT') return { kind: 'sales_channel', h };
    if (r[0] === 'TIME_PERIOD') return { kind: 'sales_period', h };
    if (r[0] === 'DATE' && r.some(c => /SALES/.test(c)) && r.some(c => c === '星期')) return { kind: 'sales_daily', h };
  }
  return null;
}
export function detect(rows) {
  const first = (rows[0] || []).map(clean);
  const top = rows.slice(0, 6).map(r => r.map(clean).join('|')).join('\n');
  if (/開始日期/.test(top) && /原物料進出存/.test(top)) return 'd365';
  if (/點購明細報表/.test(top) || /ID:R1003/.test(top)) return 'pos';
  const sales = salesHeader(rows);
  if (sales) return sales.kind;
  if (first.includes('regorderid') || first.includes('reg order id'.replace(/\s/g, ''))) return 'delivery';
  return null;
}

/* ---------- D365 原物料進出存 ---------- */
const D365_COLUMNS = {
  'RC': 'rc', 'RC名稱': 'rc_name', 'AC': 'ac', 'AC名稱': 'ac_name', '門店代號': 'store_code', '門店名稱': 'store_name',
  '產品類別': 'category_code', '產品類別描述': 'category', '產品子類別': 'subcategory_code', '產品子類別描述': 'subcategory',
  '貨號': 'sku', '品名': 'item_name', '盤點單位轉換': 'count_unit', '庫存單位': 'unit',
  '期初結存': 'opening', '本期進貨': 'received', '本期退貨': 'returned', '餐廳調撥(借入)': 'transfer_in', '餐廳調撥(借出)': 'transfer_out',
  '損耗': 'waste', '總盤盈虧': 'count_diff', '其他': 'other', '銷售用量': 'usage', '期末結存': 'closing',
  '盤點單差異值': 'count_sheet_diff', '其他盤盈虧': 'other_diff', '庫存天數': 'stock_days',
  '損耗+總盤盈虧+其他': 'loss_total', '損耗+總盤盈虧+其他數量%': 'loss_pct', '說明備註': 'note',
};
const D365_TEXT = new Set(['rc', 'rc_name', 'ac', 'ac_name', 'store_code', 'store_name', 'category_code', 'category', 'subcategory_code', 'subcategory', 'sku', 'item_name', 'count_unit', 'unit', 'note']);

export function parseD365(rows) {
  const head = rows.slice(0, 3).flat().map(v => String(v ?? '')).join('\n');
  const start = slashDate((head.match(/開始日期\s*[:：]\s*([\d/-]+)/) || [])[1] || '');
  const end = slashDate((head.match(/結束日期\s*[:：]\s*([\d/-]+)/) || [])[1] || '');
  if (!start || !end) throw new Error('找不到開始日期或結束日期');
  if (start !== end) throw new Error(`開始日期（${start}）與結束日期（${end}）不同`);
  const h = rows.findIndex(r => r.map(clean).includes('貨號'));
  if (h < 0) throw new Error('找不到「貨號」欄位');
  const map = rows[h].map(c => D365_COLUMNS[clean(c)] || null);
  const out = [], seen = new Map(), stores = new Set();
  for (const r of rows.slice(h + 1)) {
    const row = { biz_date: start };
    map.forEach((key, i) => { if (key) row[key] = D365_TEXT.has(key) ? text(r[i]) : num(r[i]); });
    if (!row.sku || !row.store_code) continue; // 小計列、空白列
    stores.add(row.store_code);
    if (seen.has(row.sku)) { // 同一天同貨號出現兩次：數量相加
      const prev = seen.get(row.sku);
      for (const k of Object.keys(row)) if (!D365_TEXT.has(k) && k !== 'biz_date' && typeof row[k] === 'number') prev[k] = (prev[k] || 0) + row[k];
      continue;
    }
    seen.set(row.sku, row); out.push(row);
  }
  if (!out.length) throw new Error('沒有任何品項');
  if (stores.size !== 1) throw new Error('一個檔案裡有多間店：' + [...stores].join('、'));
  const store = [...stores][0];
  if (!STORE.test(store)) throw new Error('店號格式不正確：' + store);
  out.forEach(r => { delete r.store_code; });
  return { kind: 'd365', label: 'D365 原物料進出存', store, dates: [start], rows: out, summary: `${out.length} 項` };
}

/* ---------- POS 點購明細（R1003） ---------- */
export function parsePos(rows, storeByName) {
  const label = text(rows[0]?.[0]) || '';
  const storeName = label.replace(/^KFC\s*[–-]\s*/, '').trim();
  const dates = new Set();
  for (const r of rows) { const s = String(r[0] ?? ''); if (/^Date:/.test(s)) { const d = slashDate(s); if (d) dates.add(d); } }
  if (!dates.size) throw new Error('找不到 Date');
  if (dates.size > 1) throw new Error('一個檔案裡有多個 Date：' + [...dates].join('、'));
  const date = [...dates][0];
  const store = storeByName(storeName);
  if (!store) throw new Error(`找不到「${storeName}」對應的店號`);
  const items = [], discounts = [];
  let group = null, total = null, totalSales = null, tax = null;
  const isHeader = s => /^KFC\s*[–-]/.test(s) || /點購明細報表/.test(s) || /^Date:/.test(s) || s === '項目';
  for (const r of rows) {
    const c0 = String(r[0] ?? '').trim(), c1 = String(r[1] ?? '').trim();
    if (!c0 && !c1) { if (r.some(v => v === '總計')) total = r; continue; }
    if (r.slice(0, 3).some(v => v === '總計')) { total = r; continue; }
    if (isHeader(c0) || /Subtotal$/.test(c1)) continue;
    if (/^Less Discount:/i.test(c0)) { discounts.push({ name: c0.replace(/^Less Discount:\s*/i, ''), amount: r.slice(1).find(v => typeof v === 'number') ?? 0 }); continue; }
    if (/^TOTAL SALES/i.test(c0)) { totalSales = r.slice(1).find(v => typeof v === 'number') ?? null; continue; }
    if (/^Government Tax/i.test(c0)) { tax = r.slice(1).find(v => typeof v === 'number') ?? null; continue; }
    if (typeof r[5] === 'number' && text(r[2])) {
      items.push({ group, sku: c0, name: text(r[2]), mod: text(r[4]), price: r[5], dq: num(r[6]) || 0, da: num(r[8]) || 0, tq: num(r[10]) || 0, ta: num(r[12]) || 0, lq: num(r[14]) || 0, la: num(r[16]) || 0, mq: num(r[18]) || 0 });
      continue;
    }
    if (c0 && r.slice(1).every(v => v === null || v === '')) group = c0; // 品類標題
  }
  if (!items.length) throw new Error('沒有任何商品');
  const t = (total || []).filter(v => typeof v === 'number');
  const sum = k => items.reduce((a, x) => a + x[k], 0);
  const groups = [];
  for (const it of items) { let g = groups.find(x => x.group === it.group); if (!g) groups.push(g = { group: it.group, dq: 0, da: 0, tq: 0, ta: 0, lq: 0, la: 0 }); for (const k of ['dq', 'da', 'tq', 'ta', 'lq', 'la']) g[k] += it[k]; }
  const row = {
    biz_date: date, store_label: storeName, total_sales: totalSales, tax,
    dine_qty: t[0] ?? sum('dq'), dine_amt: t[1] ?? sum('da'), take_qty: t[2] ?? sum('tq'), take_amt: t[3] ?? sum('ta'),
    deliv_qty: t[4] ?? sum('lq'), deliv_amt: t[5] ?? sum('la'), markout_qty: t[6] ?? sum('mq'),
    groups, items, discounts, printed_at: text(rows[0]?.[15]),
  };
  return { kind: 'pos', label: 'POS 點購明細', store, dates: [date], rows: [row], summary: `${items.length} 個 SKU · POS 報表金額 ${totalSales ?? '—'}` };
}

/* ---------- 銷售資料（三種，最終營業額） ---------- */
function salesRows(rows, start) {
  const out = [];
  for (const r of rows.slice(start)) { const d = cellDate(r[0]); if (d) out.push([d, r]); else if (clean(r[0]) === 'Total') break; }
  if (!out.length) throw new Error('沒有任何日期資料');
  return out;
}
export function parseSalesDaily(rows, store) {
  const h = rows[0].map(clean), col = re => h.findIndex(c => re.test(c));
  const ci = { weekday: col(/^星期$/), ly: col(/去年/), sales: col(/^●?Sales$/i), sssg: col(/SSSG/i), tc: col(/^●?TC$/i), ta: col(/^●?TA$/i) };
  if (ci.sales < 0 || ci.tc < 0) throw new Error('找不到 Sales 或 TC 欄位');
  const out = salesRows(rows, 1).map(([d, r]) => ({ biz_date: d, weekday: text(r[ci.weekday]), sales: num(r[ci.sales]), ly_sales: num(r[ci.ly]), sssg: num(r[ci.sssg]), tc: num(r[ci.tc]), ta: num(r[ci.ta]) }));
  return { kind: 'sales_daily', label: '銷售資料・每日營業額', store, dates: out.map(r => r.biz_date), rows: out, summary: `${out.length} 天` };
}
function grouped(rows, size, fields, key, kind, label, store) {
  const top = rows[0], sub = rows[1].map(clean);
  const groups = [];
  for (let c = 1; c < top.length; c++) { const name = text(top[c]); if (name && name !== 'Total' && (c === 1 || text(top[c - 1]) !== name)) groups.push({ name, col: c }); }
  if (!groups.length) throw new Error('找不到分類欄位');
  const out = [];
  for (const [d, r] of salesRows(rows, 2)) for (const g of groups) {
    const row = { biz_date: d, [key]: g.name };
    fields.forEach((f, i) => { if (sub[g.col + i] && sub[g.col + i].replace('%', 'pct') !== undefined) row[f] = num(r[g.col + i]); });
    if (fields.every(f => row[f] === null)) continue;
    out.push(row);
  }
  const dates = [...new Set(out.map(r => r.biz_date))];
  return { kind, label, store, dates, rows: out, summary: `${dates.length} 天 · ${groups.map(g => g.name).join('、')}` };
}
export const parseSalesChannel = (rows, store) => grouped(rows, 4, ['sales', 'share', 'tc', 'ta'], 'channel', 'sales_channel', '銷售資料・依通路', store);
export const parseSalesPeriod = (rows, store) => grouped(rows, 2, ['sales', 'tc'], 'period', 'sales_period', '銷售資料・依時段', store);

/* ---------- 外送訂單（逐筆）：個資欄位不讀取，只保留顧客詳細地址 ---------- */
const DELIVERY_COLUMNS = {
  'reg order id': 'reg_order_id', 'RC': 'rc', 'AC': 'ac', 'ID': 'store_name', '訂單': 'status', '自動/手動': 'dispatch_type',
  '落單時間': 'ordered_at', '預計送達時間': 'eta_at', '原預計送達時間': 'orig_eta_at', '指派時間': 'assigned_at', '門市到達時間': 'store_arrival_at',
  '外送出發': 'departed_at', '到達時間': 'arrived_at', '到店時間': 'returned_at', '外送員留店時間': 'rider_wait_seconds', '遲到時間': 'late_seconds',
  'Quote Time': 'quote_minutes', '付款方式': 'payment', '配送費': 'delivery_fee', '餐點金額': 'meal_amount', '結算金額': 'settle_amount', '距離': 'distance_km',
  '外送員的服務': 'service_rating', '外送員的速度': 'speed_rating', 'D7': 'd7', 'D25': 'd25', '顧客詳細地址': 'address_detail',
};
export const DELIVERY_DROPPED = ['員工編號', '外送員', '分享', '手機編號', '門市留言', '顧客電話', '顧客地址'];
const ORDER_ID = /^(TW[A-Z]\d{3})-(\d{4})(\d{2})(\d{2})-(\d{3}-\d{4})$/;

export function parseDelivery(rows, fileName = '') {
  const header = rows[0].map(c => String(c ?? '').trim());
  const map = header.map(c => DELIVERY_COLUMNS[c] || null);
  if (!map.includes('reg_order_id') || !map.includes('ordered_at')) throw new Error('找不到 reg order id 或 落單時間 欄位');
  const out = [], skipped = [], stores = new Set();
  for (const r of rows.slice(1)) {
    const raw = {}; map.forEach((k, i) => { if (k) raw[k] = r[i]; });
    const id = String(raw.reg_order_id ?? '').trim();
    if (!id) continue;
    const m = id.match(ORDER_ID), ordered = stamp(raw.ordered_at);
    if (!m || !ordered) { skipped.push(id); continue; }
    stores.add(m[1]);
    const row = {
      reg_order_id: id, store_code: m[1], biz_date: ordered.slice(0, 10), store_order_no: m[5],
      rc: text(raw.rc), ac: text(raw.ac), store_name: text(raw.store_name), status: text(raw.status), dispatch_type: text(raw.dispatch_type),
      ordered_at: ordered, eta_at: stamp(raw.eta_at), orig_eta_at: stamp(raw.orig_eta_at), assigned_at: stamp(raw.assigned_at), store_arrival_at: stamp(raw.store_arrival_at),
      departed_at: stamp(raw.departed_at), arrived_at: stamp(raw.arrived_at), returned_at: stamp(raw.returned_at),
      rider_wait_seconds: seconds(raw.rider_wait_seconds), late_seconds: seconds(raw.late_seconds), quote_minutes: num(raw.quote_minutes),
      payment: text(raw.payment), delivery_fee: num(raw.delivery_fee), meal_amount: num(raw.meal_amount), settle_amount: num(raw.settle_amount),
      distance_km: num(String(raw.distance_km ?? '').replace(/km/i, '')), service_rating: text(raw.service_rating), speed_rating: text(raw.speed_rating),
      d7: text(raw.d7), d25: text(raw.d25), address_detail: text(raw.address_detail),
    };
    out.push(row);
  }
  if (!out.length) throw new Error('沒有任何訂單');
  if (stores.size !== 1) throw new Error('一個檔案裡有多間店：' + [...stores].join('、'));
  const seen = out.map(r => r.biz_date).sort();
  let from = seen[0], to = seen[seen.length - 1];
  const fm = fileName.match(/(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
  if (fm && fm[1] <= from && fm[2] >= to) [from, to] = [fm[1], fm[2]];
  const store = [...stores][0];
  out.forEach(r => { delete r.store_code; });
  return { kind: 'delivery', label: '外送訂單', store, dates: dateRange(from, to), rows: out, skipped, summary: `${out.length} 筆` + (skipped.length ? ` · 略過 ${skipped.length} 筆編號格式不符` : '') };
}

// storeInText：在一段文字裡找出店名，回傳店號（找不到回傳 null）。
// 表格左邊整欄空白（例如從 B 欄開始）時，把空白欄去掉，讓表頭回到第一欄。
function trimLeft(rows) {
  let n = Infinity;
  for (const r of rows) { const i = (r || []).findIndex(v => clean(v) !== ''); if (i >= 0) n = Math.min(n, i); }
  return n > 0 && n !== Infinity ? rows.map(r => (r || []).slice(n)) : rows;
}
export function parseAny(rows, { fileName = '', defaultStore = '', storeByName = () => null, storeInText = () => null } = {}) {
  rows = trimLeft(rows);
  const kind = detect(rows);
  if (kind === 'd365') return parseD365(rows);
  if (kind === 'pos') return parsePos(rows, storeByName);
  if (kind === 'delivery') return parseDelivery(rows, fileName);
  if (kind && kind.startsWith('sales_')) {
    const { h } = salesHeader(rows);
    // 店名優先從標題列找，其次是檔名，都找不到才用匯入頁選的門店。
    const title = rows.slice(0, h).flat().map(v => String(v ?? '')).join(' ');
    const found = storeInText(title) || storeInText(fileName);
    const store = found || defaultStore;
    if (!store) throw new Error('找不到店名，請先在右上角選擇門店');
    const body = rows.slice(h);
    const parsed = kind === 'sales_daily' ? parseSalesDaily(body, store) : kind === 'sales_channel' ? parseSalesChannel(body, store) : parseSalesPeriod(body, store);
    parsed.storeSource = found ? (storeInText(title) ? 'title' : 'filename') : 'selector';
    return parsed;
  }
  throw new Error('看不出是哪一種報表');
}
