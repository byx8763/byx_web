import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateOf, reminderOf, remindersOf, normalize } from '../lab/promo-model.mjs';

const T = '2026-12-30', p = (start_date, end_date) => ({ name: 'x', start_date, end_date, items: [] });
const label = (...a) => reminderOf(p(...a), T)?.label ?? null;
test('檔期狀態包含開始日與結束日', () => {
  assert.equal(stateOf(p('2026-12-31', null), T), 'upcoming');
  assert.equal(stateOf(p('2026-12-01', T), T), 'active');
  assert.equal(stateOf(p('2026-12-01', '2026-12-29'), T), 'ended');
  assert.equal(stateOf(p('2020-01-01', null), T), 'active');
});
test('從開始前 7 天顯示到結束日當天，隔天消失', () => {
  assert.equal(label('2027-01-07', '2027-02-01'), null);
  assert.equal(label('2027-01-06', '2027-02-01'), '7 天後開始');
  assert.equal(label(T, '2027-01-31'), '今天開始');
  assert.equal(label('2026-12-01', '2027-03-01'), '進行中，剩 61 天');
  assert.equal(label('2026-12-01', '2027-01-02'), '進行中，剩 3 天');
  assert.equal(label('2026-12-01', T), '今天結束');
  assert.equal(label(T, T), '只有今天');
  assert.equal(label('2026-12-01', '2026-12-29'), null);
});
test('沒有結束日期：開始後一直顯示', () => {
  assert.equal(label('2026-12-23', null), '進行中');
  assert.equal(label('2020-01-01', null), '進行中');
  assert.equal(label('2027-01-07', null), null);
});
test('提醒依剩餘天數排序', () => {
  assert.deepEqual(remindersOf([p('2027-01-03', null), p('2026-12-31', null), p('2027-03-01', null)], T).map(x => x.r.days), [1, 4]);
});
test('儲存前檢查與整理', () => {
  const f = { id: 'a', kind: 'promo', name: ' 春節 ', start_date: '2027-02-01', end_date: '', note: '', items: [{ code: '', name: '分享餐', price: '599' }, { code: '', name: '', price: '' }] };
  const r = normalize(f);
  assert.equal(r.name, '春節'); assert.equal(r.end_date, null); assert.equal(r.remind_days, 7); assert.deepEqual(r.items, [{ code: '', name: '分享餐', price: 599 }]);
  assert.throws(() => normalize({ ...f, end_date: '2027-01-31' }), /不能早於/);
  assert.throws(() => normalize({ ...f, items: [] }), /至少加入一項/);
  assert.throws(() => normalize({ ...f, items: [{ code: 'A1', name: '', price: '' }] }), /沒有填名稱/);
  assert.throws(() => normalize({ ...f, items: [{ code: '', name: 'x', price: '9.5' }] }), /整數/);
});
