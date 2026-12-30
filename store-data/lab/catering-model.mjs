/* 外賣紀錄的計算與匯出內容（不碰畫面，方便測試）。
   應收 ＝ 餐點金額 − 服務費 ＋ 手動加扣；服務費只算餐點金額，每筆訂單四捨五入到元。
   核對過 POS 的份數以 POS 為準，還沒核對的用訂餐份數。 */
export const used = i => i.pos_qty ?? i.qty;
export function amounts(o, count = used) {
  const food = o.items.reduce((a, i) => a + i.price * count(i), 0);
  const fee = Math.round(food * Number(o.fee_pct) / 100 + 1e-9);
  const adj = Number(o.adjustment) || 0;
  return { qty: o.items.reduce((a, i) => a + count(i), 0), food, fee, afterFee: food - fee, adj, net: food - fee + adj };
}
export function totals(orders) {
  const t = { n: 0, qty: 0, food: 0, fee: 0, afterFee: 0, adj: 0, net: 0 };
  for (const o of orders) { const a = amounts(o); t.n++; for (const k in a) t[k] += a[k]; }
  return t;
}
// 狀態：done 已完成；過了或到了用餐日還沒核對是 pos（待輸入 POS）；其餘 booked（已預訂）。
export const stateOf = (o, today) => o.status === 'done' ? 'done' : o.meal_date <= today ? 'pos' : 'booked';
export const STATE_NAME = { done: '已完成', pos: '待輸入 POS', booked: '已預訂' };
export const mismatches = items => items.filter(i => i.pos_qty !== null && i.pos_qty !== undefined && i.pos_qty !== i.qty);
export const itemsText = items => items.filter(i => used(i) > 0).map(i => `${i.name} ×${used(i)}`).join('、');
// 發票號碼：兩碼英文加八碼數字，統一成 AB-12345678；格式不對回傳 null。
export function invoiceNo(v) { const m = String(v).trim().toUpperCase().match(/^([A-Z]{2})[-\s]?(\d{8})$/); return m ? `${m[1]}-${m[2]}` : null; }

const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const monthEnd = ym => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
export function presets(today) {
  const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7, monday = addDays(today, -dow), prev = addDays(today.slice(0, 8) + '01', -1).slice(0, 7);
  return [['本週', monday, addDays(monday, 6)], ['本月', today.slice(0, 8) + '01', monthEnd(today)], ['上個月', prev + '-01', monthEnd(prev)], ['最近 30 天', addDays(today, -29), today]];
}
// 月結：各廠商只加總已完成的訂單，另外列出還沒完成的筆數。
export function settle(orders, vendors) {
  return vendors.map(v => { const l = orders.filter(o => o.vendor_id === v.id); return { vendor: v, ...totals(l.filter(o => o.status === 'done')), pending: l.filter(o => o.status !== 'done').length, fees: [...new Set(l.filter(o => o.status === 'done').map(o => Number(o.fee_pct)))] }; })
    .filter(r => r.n || r.pending || r.vendor.active);
}

/* ---------- 匯出 ---------- */
export function orderSheets(orders, vendorName, today) {
  const sorted = [...orders].sort((a, b) => (a.meal_date + (a.meal_time || '')).localeCompare(b.meal_date + (b.meal_time || '')));
  const base = o => [o.meal_date, (o.meal_time || '').slice(0, 5), vendorName(o.vendor_id)];
  return [
    { name: '訂單', widths: [12, 8, 18, 12, 10, 14, 44, 8, 10, 10, 10, 14, 10, 10, 22, 30], rows: [
      ['用餐日期', '時間', '廠商', '狀態', 'POS 訂單號', '發票號碼', '餐點', '份數', '餐點金額', '服務費 %', '服務費', '扣服務費後金額', '手動加扣', '應收', '加扣原因', '備註'],
      ...sorted.map(o => { const a = amounts(o); return [...base(o), STATE_NAME[stateOf(o, today)], o.pos_no, o.invoice_no, itemsText(o.items), a.qty, a.food, Number(o.fee_pct), a.fee, a.afterFee, a.adj, a.net, o.adjust_reason, o.note]; })] },
    { name: '餐點明細', widths: [12, 8, 18, 10, 18, 36, 8, 10, 10, 8, 10], rows: [
      ['用餐日期', '時間', '廠商', 'POS 訂單號', '餐點', '內容', '單價', '訂餐份數', 'POS 份數', '差異', '小計'],
      ...sorted.flatMap(o => o.items.map(i => [...base(o), o.pos_no, i.name, i.contents, i.price, i.qty, i.pos_qty ?? '', i.pos_qty == null ? '' : i.pos_qty - i.qty, i.price * used(i)]))] },
  ];
}
export function settleSheet(rows) {
  const t = k => rows.reduce((a, r) => a + r[k], 0);
  return { name: '月結總表', widths: [20, 10, 10, 12, 12, 12, 16, 12, 12, 12], rows: [
    ['廠商', '訂單數', '份數', '餐點金額', '服務費 %', '服務費', '扣服務費後金額', '手動加扣', '應收', '未完成筆數'],
    ...rows.map(r => [r.vendor.name, r.n, r.qty, r.food, r.fees.length ? r.fees.length === 1 ? r.fees[0] : r.fees.join('、') : Number(r.vendor.fee_pct), r.fee, r.afterFee, r.adj, r.net, r.pending]),
    ['合計', t('n'), t('qty'), t('food'), '', t('fee'), t('afterFee'), t('adj'), t('net'), t('pending')]] };
}
