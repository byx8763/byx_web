import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LABS, listHtml, createLabPage } from '../lab-page.mjs';

const setup = (labs, t) => {
  const body = { innerHTML: '' }, view = { innerHTML: '', querySelector: () => body }, heads = [];
  return { body, view, heads, page: createLabPage({ view, head: (...a) => heads.push(a), isAlive: () => true, params: { t }, labs, ctx: { db: 'db' } }) };
};
const lab = (load, name = 'A&B') => ({ id: 'a', name, desc: '說明', load });

test('清單每一筆都有必要欄位、代號不重複', () => {
  assert.equal(new Set(LABS.map(l => l.id)).size, LABS.length);
  assert.ok(LABS.every(l => l.id && l.name && l.desc && typeof l.load === 'function'));
});
test('沒有功能時顯示空白說明；有功能時列出連結並跳脫文字', () => {
  assert.match(listHtml([]), /目前沒有測試中的功能/);
  assert.match(listHtml([lab()]), /href="#lab\?t=a".*A&amp;B/);
});
test('打開測試功能會帶入共用資料', async () => {
  let got; const s = setup([lab(async () => ({ show: c => { got = c; } }))], 'a');
  await s.page.show();
  assert.equal(got.db, 'db'); assert.equal(got.view, s.body); assert.equal(s.heads[0][1], 'A&B');
});
test('測試功能出錯只顯示在自己的區塊；找不到的代號回到清單', async () => {
  const bad = setup([lab(async () => { throw new Error('壞了'); })], 'a'); await bad.page.show();
  assert.match(bad.body.innerHTML, /發生錯誤：壞了/);
  const none = setup([lab()], 'x'); await none.page.show();
  assert.match(none.view.innerHTML, /找不到這個測試功能/);
});
