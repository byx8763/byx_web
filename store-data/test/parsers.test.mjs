// 用真實報表測試解析：node --test store-data/test/（需要環境變數 FIXTURES 指向測試檔資料夾）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readXlsx, readXls } from '../sheets.mjs';
import { parseAny, detect } from '../parsers.mjs';
const dir = process.env.FIXTURES;
const load = async (name) => { const b = await readFile(dir + '/' + name); const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); return /\.xls$/i.test(name) ? readXls(ab) : readXlsx(ab); };
const storeByName = n => n === '新竹中正' ? 'TWI214' : null;
test('D365', { skip: !dir }, async () => {
  const p = parseAny(await load('D365/1202.xlsx'));
  assert.equal(p.kind, 'd365'); assert.equal(p.store, 'TWI214'); assert.deepEqual(p.dates, ['2026-12-02']);
  assert.equal(p.rows.length, 146);
  const tart = p.rows.find(r => r.sku === 'RM-001-003-00066');
  assert.equal(tart.item_name, '撻皮FC'); assert.equal(tart.opening, 8221); assert.equal(tart.usage, -1304); assert.equal(tart.closing, 6900); assert.equal(tart.waste, -17);
  console.log(JSON.stringify(p.rows[0]));
});
test('POS', { skip: !dir }, async () => {
  const rows = await load('POS/R10031202.XLS');
  assert.equal(detect(rows), 'pos');
  const p = parseAny(rows, { storeByName });
  assert.equal(p.store, 'TWI214'); assert.deepEqual(p.dates, ['2026-12-02']);
  const r = p.rows[0];
  assert.equal(r.total_sales, 123175); assert.equal(r.tax, 4983);
  assert.equal(r.dine_amt, 4604); assert.equal(r.take_amt, 111014); assert.equal(r.deliv_amt, 75140);
  assert.equal(r.items.length, 416);
  const sum0 = k => r.items.reduce((a, x) => a + x[k], 0);
  assert.equal(sum0('da'), r.dine_amt); assert.equal(sum0('ta'), r.take_amt); assert.equal(sum0('la'), r.deliv_amt);
  assert.ok(r.discounts.some(d => d.name === '熊貓外送-0元月結' && d.amount === -44392));
  const sum = k => r.items.reduce((a, x) => a + x[k], 0);
  console.log('items sum', sum('da'), sum('ta'), sum('la'), 'groups', r.groups.map(g => g.group).join(','));
});
test('POS 10/01', { skip: !dir }, async () => {
  const p = parseAny(await load('POS/R10031001.XLS'), { storeByName });
  assert.deepEqual(p.dates, ['2026-10-01']); assert.equal(p.rows[0].total_sales, 109935);
});
test('sales store from title row', { skip: !dir }, async () => {
  const names = { '新竹中正': 'TWI214', '中正': 'TWX999' };
  const storeInText = t => { const hit = Object.keys(names).filter(n => t.includes(n)).sort((a, b) => b.length - a.length)[0]; return hit ? names[hit] : null; };
  const rows = await load('sales-channel.xlsx');
  const p = parseAny([['KFC 新竹中正餐廳 銷售報表'], [], ...rows], { defaultStore: 'TWB506', storeInText });
  assert.equal(p.kind, 'sales_channel'); assert.equal(p.store, 'TWI214'); assert.equal(p.storeSource, 'title'); assert.equal(p.dates.length, 340);
  const q = parseAny(rows, { defaultStore: 'TWB506', storeInText });
  assert.equal(q.store, 'TWB506'); assert.equal(q.storeSource, 'selector');
  const d = parseAny([['新竹中正'], ...await load('sales-daily.xlsx')], { storeInText });
  assert.equal(d.store, 'TWI214'); assert.equal(d.rows.length, 340);
});
test('sales', { skip: !dir }, async () => {
  const d = parseAny(await load('sales-daily.xlsx'), { defaultStore: 'TWI214' });
  assert.equal(d.kind, 'sales_daily'); assert.equal(d.rows.length, 340);
  const r = d.rows.find(x => x.biz_date === '2026-12-02'); assert.equal(Math.round(r.sales), 173508); assert.equal(r.tc, 602);
  const c = parseAny(await load('sales-channel.xlsx'), { defaultStore: 'TWI214' });
  assert.equal(c.kind, 'sales_channel'); assert.equal(c.dates.length, 340);
  const ch = c.rows.filter(x => x.biz_date === '2026-12-06'); assert.deepEqual(ch.map(x => x.channel), ['1-外送', '2-外帶', '5-內用', '9-FA外送']);
  assert.equal(Math.round(ch[0].sales), 19423); assert.equal(ch[0].tc, 28);
  const pe = parseAny(await load('sales-period.xlsx'), { defaultStore: 'TWI214' });
  assert.equal(pe.kind, 'sales_period'); const pp = pe.rows.filter(x => x.biz_date === '2026-12-06');
  assert.equal(pp.length, 5); assert.equal(Math.round(pp[3].sales), 108124); assert.equal(pp[3].tc, 330);
  console.log(c.summary, '|', pe.summary, '|', JSON.stringify(ch[0]));
});
test('delivery', { skip: !dir }, async () => {
  const p = parseAny(await load('delivery.xlsx'), { fileName: 'report_by-order_2026-11-01_2026-11-30.xlsx' });
  assert.equal(p.kind, 'delivery'); assert.equal(p.store, 'TWI214'); assert.equal(p.rows.length, 711); assert.equal(p.dates.length, 30);
  const o = p.rows.find(r => r.reg_order_id === 'TWI214-20261130-000-6443');
  assert.equal(o.store_order_no, '000-6443'); assert.equal(o.biz_date, '2026-11-30'); assert.equal(o.late_seconds, 265); assert.equal(o.rider_wait_seconds, 445);
  assert.equal(o.distance_km, 0.87); assert.equal(o.ordered_at, '2026-11-30 19:12:30');
  for (const k of ['員工編號', '外送員', '顧客電話', 'customer_phone']) assert.ok(!(k in o));
  assert.equal(p.rows.filter(r => r.dispatch_type !== '第三方' && r.rider_wait_seconds > 600).length, 22);
  console.log(JSON.stringify(o));
});
