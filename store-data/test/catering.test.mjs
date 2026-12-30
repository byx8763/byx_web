import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amounts, totals, stateOf, invoiceNo, presets, monthEnd, settle, settleSheet, orderSheets, mismatches } from '../lab/catering-model.mjs';
import { planMeals, planOrders } from '../lab/catering-import.mjs';
import { buildXlsx } from '../xlsx-write.mjs';
import { readXlsx } from '../sheets.mjs';

const A = { id: 'a', name: '甲 & <廠商>', fee_pct: 15, active: true }, B = { id: 'b', name: '乙', fee_pct: 12, active: false };
const order = (x = {}) => ({ vendor_id: 'a', status: 'done', meal_date: '2026-12-30', meal_time: '11:30:00', fee_pct: 15, adjustment: -100, adjust_reason: '折讓', note: '', pos_no: '0238', invoice_no: 'AB-10003038',
  items: [{ name: '餐盒', contents: '炸雞', price: 165, qty: 30, pos_qty: 30 }, { name: '堡', contents: '', price: 150, qty: 20, pos_qty: 19 }], ...x });

test('金額：以 POS 份數計算，服務費不含加扣', () => {
  assert.deepEqual(amounts(order()), { qty: 49, food: 7800, fee: 1170, afterFee: 6630, adj: -100, net: 6530 });
  const open = order({ items: [{ price: 150, qty: 20, pos_qty: null }] });
  assert.equal(amounts(open).food, 3000);
  assert.equal(mismatches(order().items).length, 1);
  assert.equal(mismatches(open.items).length, 0);
});
test('服務費四捨五入', () => {
  assert.equal(amounts({ fee_pct: '12.50', items: [{ price: 100, qty: 1 }] }).fee, 13);
  assert.equal(amounts({ fee_pct: 0, items: [{ price: 100, qty: 1 }] }).fee, 0);
});
test('狀態、發票、日期', () => {
  assert.equal(stateOf({ status: 'open', meal_date: '2026-12-30' }, '2026-12-30'), 'pos');
  assert.equal(stateOf({ status: 'open', meal_date: '2026-12-31' }, '2026-12-30'), 'booked');
  assert.equal(invoiceNo(' ab12345678 '), 'AB-12345678'); assert.equal(invoiceNo('A-1234'), null);
  assert.equal(monthEnd('2028-02'), '2028-02-29');
  assert.deepEqual(presets('2027-01-01').map(p => p.slice(1)), [['2026-12-28', '2027-01-03'], ['2027-01-01', '2027-01-31'], ['2026-12-01', '2026-12-31'], ['2026-12-03', '2027-01-01']]);
});
test('月結：未完成不加總，停用又沒訂單的廠商不列', () => {
  const r = settle([order(), order({ status: 'open' })], [A, B]);
  assert.equal(r.length, 1); assert.equal(r[0].n, 1); assert.equal(r[0].pending, 1); assert.equal(r[0].net, 6530);
  assert.equal(totals([order(), order()]).afterFee, 13260);
});
test('匯出的 .xlsx 可以讀回來，數字是數字', async () => {
  const s = orderSheets([order()], () => A.name, '2026-12-30');
  const rows = await readXlsx(buildXlsx(s).buffer);
  assert.equal(rows[1][2], A.name); assert.equal(rows[1][5], 'AB-10003038'); assert.equal(rows[1][4], '0238');
  assert.deepEqual([8, 10, 11, 12, 13].map(i => rows[1][i]), [7800, 1170, 6630, -100, 6530]);
  assert.equal(s[1].rows[2][9], -1);
  const m = settleSheet(settle([order()], [A]));
  assert.equal(m.rows.at(-1)[8], 6530);
});

test('匯入餐點：新增、更新、重複與錯誤，範例列略過', async () => {
  const sheet = [['餐點名稱', '內容', '價格'], ['範例 A', '', 1], ['餐盒', '', 170], ['新餐', '雞', '1,200'], ['新餐', '', 5], ['壞', '', 'abc'], ['同', '', 10], [null, null, null]];
  const rows = await readXlsx(buildXlsx([{ name: 'x', rows: sheet }]).buffer);
  const p = planMeals(rows, [{ id: 1, name: '餐盒', contents: '炸雞', price: 165 }, { id: 2, name: '同', contents: '', price: 10 }]);
  assert.deepEqual(p.map(r => r.state), ['update', 'new', 'error', 'error', 'same']);
  assert.equal(p[0].contents, '炸雞'); assert.equal(p[1].price, 1200); assert.equal(p[2].line, 5);
  assert.throws(() => planMeals([['名稱']], []), /範例檔/);
});
test('匯入訂單：同廠商日期時間合成一張，找出重複和錯誤', () => {
  const V = [{ id: 'v', name: '甲', active: true, fee_pct: 15, mode: 'advance' }], M = [{ id: 'm', name: '餐盒', contents: '', price: 165, active: true }, { id: 'n', name: '茶', contents: '', price: 38, active: true }];
  const H = ['廠商', '用餐日期', '時間', '餐點', '份數', '備註'];
  const p = planOrders([H, ['範例廠商', '2026-12-31', '11:30', '餐盒', 1, ''], ['甲', 46387, 11.5 / 24, '餐盒', 30, '急'], ['甲', '2026/12/31', '11:30', '茶', 30, ''], ['甲', '2027-01-02', '', '餐盒', 5, ''], ['乙', '2026-02-30', '25:00', '無', 0, '']], V, M, [{ vendor_id: 'v', meal_date: '2027-01-02', meal_time: null }]);
  assert.equal(p.length, 3);
  assert.deepEqual([p[0].date, p[0].time, p[0].items.length, p[0].state, p[0].note], ['2026-12-31', '11:30', 2, 'new', '急']);
  assert.equal(p[1].state, 'dup'); assert.equal(p[2].errors.length, 5);
});
