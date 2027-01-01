/* 新品與促銷檔期的日期計算與檢查。資料中心的設定頁和管理平台主畫面的提醒共用。 */
export const KINDS = { new: '新品', promo: '促銷' };
export const MAX_ITEMS = 50;
export const SHOW_DAYS = 7; // 開始前幾天出現在管理平台主畫面
export const taipeiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
export const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
export const slash = d => d.replaceAll('-', '/');
export const rangeText = p => `${slash(p.start_date)} – ${p.end_date ? slash(p.end_date) : '沒有結束日期'}`;
export const itemsText = p => p.items.map(i => i.name).join('、');

export function stateOf(p, today) {
  if (p.start_date > today) return 'upcoming';
  return p.end_date && p.end_date < today ? 'ended' : 'active';
}

// 主畫面要顯示時回傳 { days, label, state }，不顯示時回傳 null。
// 從開始前 7 天顯示到結束日當天，隔天就消失；沒有結束日期的，開始後一直顯示。days 只用來排序。
export function reminderOf(p, today) {
  const toStart = daysBetween(today, p.start_date), toEnd = p.end_date ? daysBetween(today, p.end_date) : Infinity;
  if (toStart > SHOW_DAYS || toEnd < 0) return null;
  if (toStart > 0) return { days: toStart, label: `${toStart} 天後開始`, state: 'soon' };
  if (toEnd === 0) return { days: 0, label: toStart === 0 ? '只有今天' : '今天結束', state: 'overdue' };
  if (toStart === 0) return { days: 0, label: '今天開始', state: 'open' };
  if (!p.end_date) return { days: Infinity, label: '進行中', state: 'open' };
  return { days: toEnd, label: `進行中，剩 ${toEnd} 天`, state: toEnd <= SHOW_DAYS ? 'soon' : 'open' };
}
export const remindersOf = (list, today) => list.map(p => ({ p, r: reminderOf(p, today) })).filter(x => x.r).sort((a, b) => a.r.days - b.r.days || a.p.name.localeCompare(b.p.name, 'zh-Hant'));

// 把表單內容整理成要存的資料；有問題就丟出看得懂的錯誤。
export function normalize(form) {
  const name = form.name.trim();
  if (!name) throw new Error('請填檔期名稱');
  if (!form.start_date) throw new Error('請選開始日期');
  if (form.end_date && form.end_date < form.start_date) throw new Error('結束日期不能早於開始日期');
  const items = form.items.map(i => ({ code: i.code.trim(), name: i.name.trim(), price: String(i.price ?? '').trim() })).filter(i => i.code || i.name || i.price);
  if (!items.length) throw new Error('請至少加入一項商品');
  if (items.length > MAX_ITEMS) throw new Error(`一個檔期最多 ${MAX_ITEMS} 項商品`);
  for (const i of items) {
    if (!i.name) throw new Error('有商品沒有填名稱');
    if (i.price && !/^\d{1,6}$/.test(i.price)) throw new Error(`「${i.name}」的價格要填整數`);
    i.price = i.price ? Number(i.price) : null;
  }
  return { id: form.id, kind: form.kind, name, start_date: form.start_date, end_date: form.end_date || null, items, remind_days: SHOW_DAYS, note: form.note.trim() };
}
