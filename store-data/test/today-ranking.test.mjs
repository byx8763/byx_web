import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRows, rank, totals } from '../../pms/today-ranking/model.mjs';

const view = { selected: ['A', 'B', 'C', 'D'],
  daily: [{ rest_id: 'A', sales_total: '100.00' }, { rest_id: 'B', sales_total: '90.00', cleared_at: 'x' }, { rest_id: 'C', sales_total: '90.00' }],
  delivery: [{ rest_id: 'B', fp_sales: '30.00', ue_sales: '5.00' }, { rest_id: 'A', fp_sales: '0', ue_sales: '10.00' }] };

test('兩種排法名次不同，同額同名次，沒資料的排最後', () => {
  const rows = buildRows(view);
  assert.deepEqual(rank(rows, 'sales').map(r => [r.code, r.place]), [['A', 1], ['B', 2], ['C', 2], ['D', null]]);
  assert.deepEqual(rank(rows, 'total').map(r => [r.code, r.place, r.total]), [['B', 1, 125], ['A', 2, 110], ['C', 3, 90], ['D', null, 0]]);
});
test('全市場加總包含所有門市', () => {
  assert.deepEqual(totals(buildRows(view)), { stores: 4, withSales: 3, withDelivery: 2, sales: 280, late: 0, fa: 30, ue: 15, total: 325 });
});
test('過午夜只加隔天 0 到 2 點的營業額', () => {
  const next = { hourly: [{ rest_id: 'C', hour: 0, sales: '20' }, { rest_id: 'C', hour: 1, sales: '5' }, { rest_id: 'C', hour: 2, sales: '999' }, { rest_id: 'C', hour: 11, sales: '999' }] };
  assert.equal(rank(buildRows(view, new Map(), next), 'sales')[0].sales, 115);
  assert.equal(totals(buildRows(view, new Map(), next)).late, 25);
});
