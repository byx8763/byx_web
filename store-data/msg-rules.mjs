/* 郵件（.msg）分類規則：由上往下比對，符合第一條就用它的資料夾；都不符合放「郵件/未分類」。
   規則格式和 Azure 後端 onedrive.mjs 的 validRules 相同：{ name, enabled, match: 'all'|'any', conds: [{ field, op, value }], folder }。 */
export const MAIL_ROOT = '郵件';
export const UNSORTED = '郵件/未分類';
export const FIELDS = {
  from: { label: '寄件者', ops: { contains: '包含', equals: '是', domain: '網域是' } },
  recipients: { label: '收件者或副本', ops: { contains: '包含', equals: '是', domain: '網域是' } },
  subject: { label: '主旨', ops: { contains: '包含', startsWith: '開頭是', equals: '是' } },
  body: { label: '內文', ops: { contains: '包含' } },
  attachments: { label: '附件', ops: { has: '有附件', none: '沒有附件' } },
  attachmentType: { label: '附件類型', ops: { equals: '是' } },
};
export const PLACEHOLDERS = ['{年-月}', '{年}', '{寄件者名稱}'];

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
export function condMatch(c, msg) {
  const list = values(c.value);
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
export const ruleMatch = (rule, msg) => rule.enabled !== false && rule.conds?.length > 0 && (rule.match === 'any' ? rule.conds.some(c => condMatch(c, msg)) : rule.conds.every(c => condMatch(c, msg)));

// 資料夾名稱裡不能有的字元換成「_」。
const safeSegment = s => String(s || '').replace(/["*:<>?/\\|\u0000-\u001f]/g, '_').replace(/^[.~\s]+|[.\s]+$/g, '').slice(0, 60) || '未知';
const taipei = d => new Date(d.getTime() + 8 * 3600000).toISOString();
export function fillFolder(template, msg, now = new Date()) {
  const sent = new Date(msg.date || '');
  const when = taipei(Number.isFinite(+sent) ? sent : now);
  const sender = msg.from?.name || (msg.from?.email || '').split('@')[0];
  return String(template).replace(/\{年-月\}/g, when.slice(0, 7)).replace(/\{年\}/g, when.slice(0, 4)).replace(/\{寄件者名稱\}/g, safeSegment(sender))
    .split('/').map(s => s.trim()).filter(Boolean).join('/');
}
// 回傳 { folder, rule }；rule 是符合的規則名稱，沒有符合時是 null。
export function classify(rules, msg, now = new Date()) {
  for (const rule of rules || []) if (ruleMatch(rule, msg)) return { folder: fillFolder(rule.folder, msg, now), rule: rule.name, why: describe(rule) };
  return { folder: UNSORTED, rule: null, why: '' };
}
export function describe(rule) {
  const parts = (rule.conds || []).map(c => {
    const f = FIELDS[c.field]; if (!f) return '';
    return c.field === 'attachments' ? f.ops[c.op] : `${f.label}${f.ops[c.op] || ''}「${c.value}」`;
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
