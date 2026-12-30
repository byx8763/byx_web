/* 新品與促銷檔期的日期計算與檢查。資料中心的設定頁和管理平台主畫面的提醒共用。 */
export const KINDS = { new: '新品', promo: '促銷' };
export const MAX_ITEMS = 50;
export const REMIND_DAYS = [0, 1, 3, 7, 14, 30];
export const taipeiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
export const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
export const slash = d => d.replaceAll('-', '/');
export const rangeText = p => `${slash(p.start_date)} – ${p.end_date ? slash(p.end_date) : '沒有結束日期'}`;
export const itemsText = p => p.items.map(i => i.name).join('、');

export function stateOf(p, today) {
  if (p.start_date > today) return 'upcoming';
  return p.end_date && p.end_date < today ? 'ended' : 'active';
}

// 需要提醒時回傳 { days, label, state }，不需要時回傳 null。開始前與結束前各依 remind_days 提醒；開始當天一定提醒。
export function reminderOf(p, today) {
  const state = stateOf(p, today);
  if (state === 'ended') return null;
  const toStart = daysBetween(today, p.start_date), toEnd = p.end_date ? daysBetween(today, p.end_date) : Infinity;
  if (state === 'upcoming') return toStart <= p.remind_days ? { days: toStart, label: `${toStart} 天後開始`, state: 'soon' } : null;
  if (toEnd === 0) return { days: 0, label: toStart === 0 ? '只有今天' : '今天結束', state: 'overdue' };
  if (toStart === 0) return { days: 0, label: '今天開始', state: 'open' };
  return toEnd <= p.remind_days ? { days: toEnd, label: `剩 ${toEnd} 天結束`, state: 'soon' } : null;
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
  return { id: form.id, kind: form.kind, name, start_date: form.start_date, end_date: form.end_date || null, items, remind_days: Number(form.remind_days), note: form.note.trim() };
}
