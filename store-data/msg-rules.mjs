/* 上傳分類規則：每個上傳的檔案由上往下比對，符合第一條就用它的資料夾；都不符合時郵件放「郵件/未分類」，其他檔案照「類型／月份」。
   規則格式和 Azure 後端 onedrive.mjs 的 validRules 相同：{ name, enabled, match: 'all'|'any', conds: [{ field, op, value }], folder }。
   比對的對象是 { name, size, type, msg }：msg 是解析過的郵件（只有 .msg 才有），郵件條件遇到其他檔案一律不符合。 */
export const MAIL_ROOT = '郵件';
export const UNSORTED = '郵件/未分類';
export const FILE_FIELDS = ['name', 'type', 'ext', 'size'];
export const FIELDS = {
  name: { label: '檔名', ops: { contains: '包含', startsWith: '開頭是', endsWith: '結尾是', equals: '是' } },
  type: { label: '類型', ops: { equals: '是' } },
  ext: { label: '副檔名', ops: { equals: '是' } },
  size: { label: '大小（MB）', ops: { gt: '大於', lt: '小於' } },
  from: { label: '寄件者', ops: { contains: '包含', equals: '是', domain: '網域是' } },
  recipients: { label: '收件者或副本', ops: { contains: '包含', equals: '是', domain: '網域是' } },
  subject: { label: '主旨', ops: { contains: '包含', startsWith: '開頭是', equals: '是' } },
  body: { label: '內文', ops: { contains: '包含' } },
  attachments: { label: '附件', ops: { has: '有附件', none: '沒有附件' } },
  attachmentType: { label: '附件類型', ops: { equals: '是' } },
};
export const PLACEHOLDERS = ['{年-月}', '{年}', '{類型}', '{寄件者名稱}'];
export const isMailRule = rule => (rule.conds || []).some(c => !FILE_FIELDS.includes(c.field));
const baseName = name => String(name || '').replace(/\.[^.]+$/, '');

const lower = v => String(v ?? '').toLowerCase();
// 一格可以填多個值，用逗號分開，符合其中一個就算。
export const values = v => String(v ?? '').split(/[,，、;；]/).map(x => x.trim().toLowerCase()).filter(Boolean);
const stripTags = html => String(html || '').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
const domainOf = email => lower(email).split('@')[1] || '';
const sameDomain = (email, d) => { const dom = domainOf(email), want = d.replace(/^@/, ''); return !!dom && (dom === want || dom.endsWith('.' + want)); };
const cleanSubject = s => String(s || '').replace(/^\s*((re|fw|fwd|回覆|轉寄|答覆)\s*[:：]\s*)+/i, '');
const visibleAttachments = msg => (msg.attachments || []).filter(a => !a.hidden);
const extOf = name => (String(name).match(/\.([^.]+)$/)?.[1] || '').toLowerCase();

function personMatch(people, op, list) {
  return people.some(p => list.some(v => op === 'equals' ? lower(p.email) === v || lower(p.name) === v
    : op === 'domain' ? sameDomain(p.email, v) : lower(p.email).includes(v) || lower(p.name).includes(v)));
}
export function condMatch(c, ctx) {
  const list = values(c.value);
  switch (c.field) {
    case 'name': {
      const full = lower(ctx.name), base = lower(baseName(ctx.name));
      return list.some(v => c.op === 'equals' ? full === v || base === v : c.op === 'startsWith' ? full.startsWith(v) : c.op === 'endsWith' ? full.endsWith(v) || base.endsWith(v) : full.includes(v));
    }
    case 'type': return list.includes(lower(ctx.type));
    case 'ext': return list.map(v => v.replace(/^\./, '')).includes(extOf(ctx.name));
    case 'size': { const mb = Number(c.value), bytes = Number(ctx.size); if (!Number.isFinite(mb) || !Number.isFinite(bytes)) return false; return c.op === 'gt' ? bytes > mb * 1048576 : bytes < mb * 1048576; }
  }
  const msg = ctx.msg;
  if (!msg) return false; // 郵件條件只對 .msg 有效
  switch (c.field) {
    case 'from': return personMatch([msg.from || {}], c.op, list);
    case 'recipients': return personMatch([...(msg.to || []), ...(msg.cc || [])], c.op, list);
    case 'subject': {
      const raw = lower(msg.subject), clean = lower(cleanSubject(msg.subject));
      return list.some(v => c.op === 'equals' ? raw === v || clean === v : c.op === 'startsWith' ? raw.startsWith(v) || clean.startsWith(v) : raw.includes(v));
    }
    case 'body': { const text = lower((msg.text || '') + ' ' + stripTags(msg.html)); return list.some(v => text.includes(v)); }
    case 'attachments': return c.op === 'none' ? !visibleAttachments(msg).length : visibleAttachments(msg).length > 0;
    case 'attachmentType': return visibleAttachments(msg).some(a => list.includes(extOf(a.name)) || list.includes('.' + extOf(a.name)));
    default: return false;
  }
}
export const ruleMatch = (rule, ctx) => rule.enabled !== false && rule.conds?.length > 0 && (rule.match === 'any' ? rule.conds.some(c => condMatch(c, ctx)) : rule.conds.every(c => condMatch(c, ctx)));

// 資料夾名稱裡不能有的字元換成「_」。
const safeSegment = s => String(s || '').replace(/["*:<>?/\\|\u0000-\u001f]/g, '_').replace(/^[.~\s]+|[.\s]+$/g, '').slice(0, 60) || '未知';
const taipei = d => new Date(d.getTime() + 8 * 3600000).toISOString();
// 年月：郵件用寄出時間，其他檔案用上傳當下（台北時間）。
export function fillFolder(template, ctx, now = new Date()) {
  const msg = ctx.msg;
  const sent = new Date(msg?.date || '');
  const when = taipei(Number.isFinite(+sent) ? sent : now);
  const sender = msg ? msg.from?.name || (msg.from?.email || '').split('@')[0] : '';
  return String(template).replace(/\{年-月\}/g, when.slice(0, 7)).replace(/\{年\}/g, when.slice(0, 4)).replace(/\{類型\}/g, safeSegment(ctx.type || '其他'))
    .replace(/\{寄件者名稱\}/g, safeSegment(sender || '未知寄件者'))
    .split('/').map(s => s.trim()).filter(Boolean).join('/');
}
// 都不符合時的資料夾：郵件放未分類，其他照「類型／上傳月份」。
export const fallbackFolder = (ctx, now = new Date()) => ctx.type === '郵件' ? UNSORTED : `${ctx.type || '其他'}/${taipei(now).slice(0, 7)}`;
// 回傳 { folder, rule, why }；rule 是符合的規則名稱，沒有符合時是 null。
export function classify(rules, ctx, now = new Date()) {
  for (const rule of rules || []) if (ruleMatch(rule, ctx)) return { folder: fillFolder(rule.folder, ctx, now), rule: rule.name, why: describe(rule) };
  return { folder: fallbackFolder(ctx, now), rule: null, why: '' };
}
export function describe(rule) {
  const parts = (rule.conds || []).map(c => {
    const f = FIELDS[c.field]; if (!f) return '';
    return c.field === 'attachments' ? f.ops[c.op] : c.field === 'size' ? `大小${f.ops[c.op] || ''} ${c.value} MB` : `${f.label}${f.ops[c.op] || ''}「${c.value}」`;
  }).filter(Boolean);
  return parts.join(rule.match === 'any' ? ' 或 ' : '，且 ');
}
// 從一封信預先填好一條規則（「移動並建立規則」用）。
export function draftFromMsg(msg, folder) {
  const email = msg.from?.email || '', domain = domainOf(email);
  const cond = domain && !/^(gmail|yahoo|hotmail|outlook|live|msn|icloud)\./.test(domain) ? { field: 'from', op: 'domain', value: domain }
    : email ? { field: 'from', op: 'equals', value: email } : { field: 'subject', op: 'contains', value: cleanSubject(msg.subject).slice(0, 40) };
  return { name: (folder.split('/').slice(1).filter(s => !/^\d{4}(-\d{2})?$/.test(s)).join(' ') || '新規則').slice(0, 60), enabled: true, match: 'all', conds: [cond], folder: folder.replace(/\d{4}-\d{2}$/, '{年-月}') };
}
