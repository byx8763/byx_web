import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, shortName, storeLabel, matches, storeMatches, couponMatches } from '../soldout-page.mjs';
import { tag, find } from '../codes-page.mjs';
import { resultText, codesText } from '../soldout-settings.mjs';

const data = { openStores: 2, stores: [
  { code: 'TWI178', name: '台北光復餐廳', city: '台北市', area: '信義區', total: 96, n: 3 },
  { code: 'TWI202', name: '板橋忠孝餐廳(捷運站)', city: '新北市', area: '板橋區', total: 132, n: 2 },
  { code: 'TWI001', name: '關門餐廳', city: '台北市', area: '中正區', total: 0, n: 0, closed: '非餐期' }],
  items: [{ code: 'FA254', name: '奶皇比司吉', posname: '(奶皇)比司吉', n: 2, stores: [0, 1] }, { code: 'EA018', name: '熱紅茶', n: 1, stores: [0] }] };

test('售完統計：非餐期的店不算、九成以上門市售完、售完最多的店', () => {
  const s = summarize(data);
  assert.equal(s.total, 5); assert.equal(s.open, 2); assert.equal(s.closed, 1); assert.equal(s.avg, 2.5);
  assert.deepEqual(s.common.map(i => i.code), ['FA254']);
  assert.equal(s.worst.code, 'TWI178'); assert.equal(s.maxItems, 132);
});

test('店名、搜尋', () => {
  assert.equal(shortName('板橋忠孝餐廳(捷運站)'), '板橋忠孝');
  assert.equal(storeLabel(data.stores[1]), 'TWI202 板橋忠孝');
  assert.ok(matches(data.items[0], '比司吉')); assert.ok(matches(data.items[0], 'fa254')); assert.ok(!matches(data.items[1], '比司吉'));
  assert.ok(storeMatches(data.stores[0], 'twi178', '')); assert.ok(!storeMatches(data.stores[0], '', '新北市')); assert.ok(storeMatches(data.stores[1], '板橋', '新北市'));
});

test('代碼狀態：新增、沒再出現、已過期', () => {
  const now = Date.parse('2026-12-19T04:00:00Z');
  const rows = tag([{ code: 'A', first: '2026-12-18T00:00:00Z', last: '2026-12-19T03:55:00Z' }, { code: 'B', first: '2026-11-01T00:00:00Z', last: '2026-12-18T00:00:00Z', end: '2026-12-01' }, { code: 'C', first: '2026-12-10T00:00:00Z', last: '2026-12-19T03:55:00Z' }], '2026-12-19T03:55:00Z', now);
  assert.deepEqual(rows.map(r => [r.isNew, r.gone, r.expired]), [[true, false, false], [false, true, true], [false, false, false]]);
  assert.ok(tag([{ code: 'A', first: '2026-12-18T00:00:00Z' }], null, now).every(r => !r.isNew)); // 第一次匯入那批不算新增
  assert.ok(find({ coupon: 26302, product: 'TA10621', name: '屈臣氏' }, '26302'));
  assert.ok(find({ coupon: 1, product: 'TA10621' }, 'ta106'));
});

test('抓取結果文字', () => {
  assert.equal(resultText(null), '還沒抓過');
  assert.equal(resultText({ fatal: '官網回應 HTTP 500' }), '失敗：官網回應 HTTP 500');
  assert.equal(resultText({ ok: 198, total: 200, soldout: 1983, closed: 1, failed: 1 }), '198/200 家，售完 1983 項，非餐期 1 家，失敗 1 家');
  assert.equal(resultText({ ok: 200, total: 200, soldout: 1900, couponSoldout: 3000 }), '200/200 家，售完 1900 項，優惠券售完 3000 張');
  assert.equal(codesText({ menuCodes: { total: 132, added: 2 }, coupons: { skipped: true } }), '餐點代碼 132（新 2）、優惠券今天已更新');
});

test('優惠券：合計、搜尋代碼／名稱／商品代碼；舊快照沒有優惠券', () => {
  const d = { ...data, couponStores: 2, stores: data.stores.map((s, i) => ({ ...s, ct: i < 2 ? 950 : 0, cn: [3, 1, 0][i] })),
    coupons: [{ code: 'TA9763', coupon: 16219, name: '夏午海味', price: 129, n: 2, stores: [0, 1] }] };
  const s = summarize(d);
  assert.equal(s.hasCoupons, true); assert.equal(s.ctotal, 4); assert.equal(s.cavg, 2);
  assert.equal(summarize(data).hasCoupons, false);
  const c = d.coupons[0];
  assert.ok(couponMatches(c, '16219')); assert.ok(couponMatches(c, '海味')); assert.ok(couponMatches(c, 'ta976')); assert.ok(!couponMatches(c, '蛋撻'));
});
