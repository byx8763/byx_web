import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, condMatch, fillFolder, draftFromMsg, values, isMailRule, UNSORTED } from '../msg-rules.mjs';

const msg = {
  subject: 'RE: 12月盤點差異說明', date: '2026-12-14T08:32:00Z',
  from: { name: '陳志明', email: 'chen.zm@Hukou.Example.com' },
  to: [{ name: '王小美', email: 'wang@example.com' }], cc: [{ name: '區經理', email: 'area@hq.example.com' }],
  text: '附件是盤點表', html: '<p>附件是<b>盤點表</b></p>',
  attachments: [{ name: '盤點表.XLSX' }, { name: 'logo.png', hidden: true }],
};
const ctx = { name: 'RE 盤點.msg', size: 2 * 1048576, type: '郵件', msg };
const rule = (conds, folder = '郵件/x', match = 'all', extra = {}) => ({ name: 'r', enabled: true, match, conds, folder, ...extra });

test('comma-separated values', () => assert.deepEqual(values('foodpanda， ubereats ,、'), ['foodpanda', 'ubereats']));

test('each field/op', () => {
  const ok = (field, op, value) => condMatch({ field, op, value }, ctx);
  assert.ok(ok('from', 'domain', 'example.com'));         // 子網域也算
  assert.ok(ok('from', 'domain', '@hukou.example.com'));
  assert.ok(!ok('from', 'domain', 'ample.com'));
  assert.ok(ok('from', 'equals', 'chen.zm@hukou.example.com'));
  assert.ok(ok('from', 'contains', '志明'));
  assert.ok(ok('recipients', 'domain', 'hq.example.com'));  // 副本也算
  assert.ok(ok('subject', 'contains', '盤點, 庫存'));
  assert.ok(ok('subject', 'startsWith', '12月'));             // 去掉 RE:
  assert.ok(ok('body', 'contains', '盤點表'));
  assert.ok(ok('attachments', 'has', ''));
  assert.ok(!ok('attachments', 'none', ''));
  assert.ok(ok('attachmentType', 'equals', 'xlsx'));
  assert.ok(!ok('attachmentType', 'equals', 'png'));          // 內嵌圖片不算附件
});

test('first matching enabled rule wins; unmatched → 未分類', () => {
  const rules = [
    rule([{ field: 'subject', op: 'contains', value: '公告' }], '郵件/公告'),
    rule([{ field: 'subject', op: 'contains', value: '盤點' }], '郵件/盤點/{年-月}', 'all', { enabled: false }),
    rule([{ field: 'subject', op: 'contains', value: '盤點' }, { field: 'attachments', op: 'has' }], '郵件/盤點/{年}/{寄件者名稱}', 'all', { name: '盤點' }),
  ];
  assert.deepEqual(classify(rules, ctx), { folder: '郵件/盤點/2026/陳志明', rule: '盤點', why: '主旨包含「盤點」，且 有附件' });
  assert.deepEqual(classify(rules, { ...ctx, msg: { ...msg, subject: 'hi', attachments: [] } }), { folder: UNSORTED, rule: null, why: '' });
  assert.equal(classify([rule([{ field: 'subject', op: 'contains', value: 'zzz' }, { field: 'attachments', op: 'has' }], '郵件/a', 'any')], ctx).folder, '郵件/a');
});

test('placeholders use the Taipei date of the mail and sanitize sender names', () => {
  assert.equal(fillFolder('郵件/{年-月}', { msg: { date: '2026-11-30T17:00:00Z' } }), '郵件/2026-12');
  assert.equal(fillFolder('郵件/{寄件者名稱}', { msg: { from: { name: 'A/B:C' } } }), '郵件/A_B_C');
  assert.equal(fillFolder('郵件//x/ ', {}), '郵件/x');
});

test('rule draft from a mail', () => {
  assert.deepEqual(draftFromMsg(msg, '郵件/廠商/2026-12'), { name: '廠商', enabled: true, match: 'all', conds: [{ field: 'from', op: 'domain', value: 'hukou.example.com' }], folder: '郵件/廠商/{年-月}' });
  assert.equal(draftFromMsg({ ...msg, from: { email: 'a@gmail.com' } }, '郵件/x').conds[0].op, 'equals');
});

test('file conditions work for every file; mail conditions only for .msg', () => {
  const pdf = { name: 'INV-20261203.PDF', size: 300 * 1024, type: 'PDF' };
  const ok = (field, op, value, c = pdf) => condMatch({ field, op, value }, c);
  assert.ok(ok('name', 'startsWith', 'inv'));
  assert.ok(ok('name', 'endsWith', '1203'));
  assert.ok(ok('name', 'equals', 'inv-20261203'));
  assert.ok(ok('name', 'contains', '2026, x'));
  assert.ok(ok('type', 'equals', 'pdf, 圖片'));
  assert.ok(!ok('type', 'equals', '試算表'));
  assert.ok(ok('ext', 'equals', '.pdf'));
  assert.ok(ok('size', 'lt', '1'));
  assert.ok(!ok('size', 'gt', '1'));
  assert.ok(!ok('subject', 'contains', 'INV'));
  assert.ok(!ok('attachments', 'none', ''));
  const DEC = new Date('2026-12-14T19:00:00Z');
  const rules = [rule([{ field: 'from', op: 'contains', value: '志明' }], '郵件/志明'), rule([{ field: 'name', op: 'startsWith', value: 'INV' }], '會計/發票/{類型}/{年-月}', 'all', { name: '發票' })];
  assert.equal(isMailRule(rules[0]), true);
  assert.equal(isMailRule(rules[1]), false);
  assert.deepEqual(classify(rules, pdf, DEC), { folder: '會計/發票/PDF/2026-12', rule: '發票', why: '檔名開頭是「INV」' });
  assert.equal(classify(rules, { name: 'a.xlsx', size: 1, type: '試算表' }, DEC).folder, '試算表/2026-12');
  assert.equal(classify(rules, ctx, DEC).folder, '郵件/志明');
  assert.equal(classify([], { ...ctx, msg: null }, DEC).folder, UNSORTED);
  assert.equal(fillFolder('照片/{寄件者名稱}', { name: 'a.jpg', type: '圖片' }), '照片/未知寄件者');
});
