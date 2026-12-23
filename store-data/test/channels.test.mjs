import test from 'node:test';
import assert from 'node:assert/strict';
import { channelTotals } from '../channels.mjs';
import { parseSalesChannel } from '../parsers.mjs';

const G = n => [n, null, null, null], SUB = ['Sales', 'Sales%', 'TC', 'TA'], NONE = [null, null, null, null];
const report = [
  ['CODE_TXT', ...G('1-外送'), ...G('8-FA自取'), ...G('9-FA外送'), ...G('Total')],
  ['DATE', ...SUB, ...SUB, ...SUB, ...SUB],
  ['2026-12-21', 100, 0.5, 1, 100, ...NONE, 100, 0.5, 2, 50, 200, 1, 3, 66],
  ['2026-12-22', 100, 0.4, 1, 100, 50, 0.2, 2, 25, 100, 0.4, 2, 50, 250, 1, 5, 50],
  ['Total'],
];

test('FA自取：匯入報表時自成一個通路，12/22 前沒有資料列', () => {
  const { rows } = parseSalesChannel(report, 'TWI214');
  const fa = rows.filter(r => r.channel === '8-FA自取');
  assert.deepEqual(fa, [{ biz_date: '2026-12-22', channel: '8-FA自取', sales: 50, share: 0.2, tc: 2, ta: 25 }]);
  const totals = channelTotals(rows, '2026-12-22');
  assert.deepEqual(totals.map(t => [t.name, t.sales, t.tc]), [['1-外送', 200, 2], ['8-FA自取', 50, 2], ['9-FA外送', 200, 4]]);
});
test('FA自取：範圍到 12/22 以後就列出，之前不列；其他通路的顏色不變', () => {
  const rows = [{ channel: '1-外送', sales: 1, tc: 1 }, { channel: '9-FA外送', sales: 1, tc: 1 }];
  const before = channelTotals(rows, '2026-12-21'), after = channelTotals(rows, '2026-12-23');
  assert.deepEqual(before.map(t => t.name), ['1-外送', '9-FA外送']);
  assert.deepEqual(after.map(t => t.name), ['1-外送', '8-FA自取', '9-FA外送']);
  assert.equal(before[1].color, after[2].color);
  assert.deepEqual(channelTotals([], '2026-12-23'), []);
});
test('沒登記的新通路照常顯示', () => {
  assert.equal(channelTotals([{ channel: '10-新通路', sales: 5, tc: 1 }], '2026-12-20')[0].sales, 5);
});
