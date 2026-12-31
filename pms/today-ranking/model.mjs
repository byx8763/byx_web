// 今日營業額排行（2026/12/31 限定）：把 /revenue/overview 的資料整理成排行與全市場加總。
// next 是隔天（1/1）的資料：PMS 過午夜就換日，所以把隔天 0 到 2 點的營業額加回來。
export function buildRows(view, names = new Map(), next = null) {
  const late = new Map();
  for (const h of next?.hourly || []) if (h.hour < 2) late.set(h.rest_id, (late.get(h.rest_id) || 0) + Number(h.sales));
  const daily = new Map(view.daily.map(d => [d.rest_id, d])), delivery = new Map((view.delivery || []).map(d => [d.rest_id, d]));
  return [...new Set([...view.selected, ...daily.keys(), ...delivery.keys(), ...late.keys()])].map(code => {
    const d = daily.get(code), x = delivery.get(code);
    const after = late.get(code) || 0, sales = (d ? Number(d.sales_total) : 0) + after, fa = x ? Number(x.fp_sales) : 0, ue = x ? Number(x.ue_sales) : 0;
    return { code, name: names.get(code) || '', hasSales: !!d || after > 0, hasDelivery: !!x, sales, late: after, fa, ue, total: sales + fa + ue, cleared: !!d?.cleared_at };
  });
}
// key：'sales' 純看營業額、'total' 加上 FA、UE。還沒有資料的店排最後、不給名次；同額同名次。
export function rank(rows, key) {
  const has = r => r.hasSales || (key === 'total' && r.hasDelivery);
  const list = rows.filter(has).sort((a, b) => b[key] - a[key] || a.code.localeCompare(b.code));
  let place = 0;
  return [...list.map((r, i) => ({ ...r, place: i && r[key] === list[i - 1][key] ? place : (place = i + 1) })),
    ...rows.filter(r => !has(r)).sort((a, b) => a.code.localeCompare(b.code)).map(r => ({ ...r, place: null }))];
}
export function totals(rows) {
  const sum = key => rows.reduce((n, r) => n + r[key], 0);
  return { stores: rows.length, withSales: rows.filter(r => r.hasSales).length, withDelivery: rows.filter(r => r.hasDelivery).length, sales: sum('sales'), late: sum('late'), fa: sum('fa'), ue: sum('ue'), total: sum('total') };
}
