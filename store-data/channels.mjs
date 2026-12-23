/* 銷售資料的通路：固定的顏色，以及某個日期起才開始有資料的通路。
   匯入時通路名稱取自報表表頭，不需要在這裡登記；沒列在這裡的新通路也會照常顯示。 */

// from：開始有資料的日期。顯示範圍包含這天以後時，即使還沒有訂單也會列出。
const CHANNELS = [
  { name: '1-外送', color: '#c8102e' },
  { name: '2-外帶', color: '#e08a8f' },
  { name: '5-內用', color: '#c9a27a' },
  { name: '8-FA自取', color: '#4f79a7', from: '2026-12-22' },
  { name: '9-FA外送', color: '#6c8f84' },
];
const OTHER_COLORS = ['#8a7f7d', '#d9b8b5'];

/** 把通路資料加總成每個通路一列（依報表的編號排序），to 是顯示範圍的最後一天。 */
export function channelTotals(rows, to) {
  const totals = new Map();
  const get = name => { if (!totals.has(name)) totals.set(name, { name, sales: 0, tc: 0 }); return totals.get(name); };
  if (rows.length) for (const c of CHANNELS) if (c.from && to >= c.from) get(c.name);
  for (const r of rows) { const t = get(r.channel); t.sales += r.sales || 0; t.tc += r.tc || 0; }
  let other = 0;
  return [...totals.values()].sort((a, b) => a.name.localeCompare(b.name))
    .map(t => ({ ...t, color: CHANNELS.find(c => c.name === t.name)?.color || OTHER_COLORS[other++ % OTHER_COLORS.length] }));
}
