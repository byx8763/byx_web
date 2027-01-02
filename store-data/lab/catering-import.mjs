/* 外賣紀錄的批次匯入：檢查試算表的每一列，先整理成預覽，確認後才寫入。檔案只在瀏覽器讀取，不會上傳。
   廠商或餐點名稱以「範例」開頭的列是範例檔的示範，匯入時略過。 */
const text = v => v == null ? '' : String(v).trim();
const label = v => text(v).replace(/[\s*＊]|（.*?）|\(.*?\)/g, '');
const EXCEL_DAY0 = Date.UTC(1899, 11, 30);
export function dateOf(v) {
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(text(v))) { const n = Number(v); return n > 36525 && n < 73051 ? new Date(EXCEL_DAY0 + Math.floor(n) * 86400000).toISOString().slice(0, 10) : null; }
  const m = text(v).match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(\s.*)?$/); if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, d = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}
// 空白回傳 ''，看不懂回傳 null。Excel 的時間是一天的小數。
export function timeOf(v) {
  if (text(v) === '') return '';
  if (typeof v === 'number') { const s = Math.round((v % 1) * 1440) % 1440; return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
  const m = text(v).match(/^(\d{1,2})[:：](\d{2})(?::\d{2})?$/);
  return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}
const intOf = v => { const s = text(v).replace(/[,$\s]/g, ''); return /^\d+(\.0+)?$/.test(s) ? Number(s) : null; };

const MAX_ROWS = 2000;
function readTable(rows, columns, key) {
  const at = rows.slice(0, 10).findIndex(r => r.some(v => label(v) === key));
  if (at < 0) throw new Error(`找不到「${key}」欄位，請用範例檔填寫`);
  const pos = {}; rows[at].forEach((v, i) => { const l = label(v); if (columns.includes(l) && !(l in pos)) pos[l] = i; });
  const missing = columns.filter(c => !(c in pos) && !['內容', '時間', '備註'].includes(c));
  if (missing.length) throw new Error(`缺少欄位：${missing.join('、')}，請用範例檔填寫`);
  const out = rows.slice(at + 1).map((r, i) => ({ line: at + i + 2, ...Object.fromEntries(columns.map(c => [c, c in pos ? r[pos[c]] : null])) }))
    .filter(r => columns.some(c => text(r[c])) && !text(r[key]).startsWith('範例'));
  if (!out.length) throw new Error('檔案裡沒有資料（「範例」開頭的列會略過）');
  if (out.length > MAX_ROWS) throw new Error(`一次最多匯入 ${MAX_ROWS} 列`);
  return out;
}

export const MEAL_COLUMNS = ['餐點名稱', '內容', '價格'];
// 同名的餐點更新內容和價格（內容空白就保留原本的），沒有的新增。
export function planMeals(rows, meals) {
  const seen = new Map();
  return readTable(rows, MEAL_COLUMNS, '餐點名稱').map(r => {
    const name = text(r.餐點名稱), price = intOf(r.價格), old = meals.find(m => m.name === name), contents = text(r.內容) || old?.contents || '', errors = [];
    if (!name) errors.push('沒有餐點名稱'); else if (name.length > 60) errors.push('餐點名稱超過 60 字');
    if (contents.length > 300) errors.push('內容超過 300 字');
    if (price === null || price > 1000000) errors.push('價格要填整數');
    if (name && seen.has(name)) errors.push(`和第 ${seen.get(name)} 列重複`); else seen.set(name, r.line);
    return { line: r.line, name, contents, price, old, errors, state: errors.length ? 'error' : !old ? 'new' : old.price !== price || old.contents !== contents ? 'update' : 'same' };
  });
}

export const ORDER_COLUMNS = ['廠商', '用餐日期', '時間', '餐點', '份數', '備註'];
// 一列一個餐點；廠商、日期、時間都相同的列合成一張訂單。existing 是同期間已有的訂單，用來提醒重複。
export function planOrders(rows, vendors, meals, existing = []) {
  const groups = new Map();
  for (const r of readTable(rows, ORDER_COLUMNS, '廠商')) {
    const vendorText = text(r.廠商), mealText = text(r.餐點), errors = [], at = t => `第 ${r.line} 列：${t}`;
    const vendor = vendors.find(v => v.active && v.name === vendorText), meal = meals.find(m => m.active && m.name === mealText);
    const date = dateOf(r.用餐日期), time = timeOf(r.時間), qty = intOf(r.份數), note = text(r.備註);
    if (!vendor) errors.push(at(vendorText ? `沒有廠商「${vendorText}」` : '沒有填廠商'));
    if (!date) errors.push(at('用餐日期不正確'));
    if (time === null) errors.push(at('時間不正確'));
    if (!meal) errors.push(at(mealText ? `菜單設置裡沒有「${mealText}」` : '沒有填餐點'));
    if (!qty || qty > 9999) errors.push(at('份數要填 1 到 9999'));
    const key = [vendorText, date || text(r.用餐日期), time ?? text(r.時間)].join('|');
    const g = groups.get(key) || { vendorText, vendor, date, dateText: text(r.用餐日期), time, items: [], notes: [], errors: [], lines: [] };
    groups.set(key, g); g.lines.push(r.line); g.errors.push(...errors);
    if (note && !g.notes.includes(note)) g.notes.push(note);
    if (meal && qty) { const same = g.items.find(i => i.meal_id === meal.id); if (same) same.qty += qty; else g.items.push({ meal_id: meal.id, name: meal.name, contents: meal.contents, price: meal.price, qty, pos_qty: null }); }
  }
  return [...groups.values()].map(({ notes, ...g }) => {
    const note = notes.join('；'); if (note.length > 500) g.errors.push('備註超過 500 字');
    if (g.items.some(i => i.qty > 9999)) g.errors.push('同一餐點合計超過 9999 份');
    if (g.items.length > 100) g.errors.push('一張訂單最多 100 種餐點');
    const dup = !g.errors.length && existing.some(o => o.vendor_id === g.vendor.id && o.meal_date === g.date && (o.meal_time || '').slice(0, 5) === g.time);
    return { ...g, note, state: g.errors.length ? 'error' : dup ? 'dup' : 'new' };
  });
}
