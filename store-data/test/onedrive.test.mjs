import { test } from 'node:test';
import assert from 'node:assert/strict';
import { precheck, typeOf, taipeiMonth, size, uploadFile } from '../onedrive.mjs';

const info = { maxBytes: 250 * 1048576, blocked: ['exe', 'bat'], allowed: [] };
const file = (name, bytes) => ({ name, size: bytes, slice: (a, b) => ({ size: b - a, a, b }) });

test('precheck mirrors the backend rules', () => {
  assert.equal(precheck(file('a.xlsx', 10), info), '');
  assert.equal(precheck(file('a.xlsx', 0), info), '檔案是空的');
  assert.equal(precheck(file('a.mp4', 251 * 1048576), info), '超過 250 MB');
  assert.equal(precheck(file('setup.EXE', 5), info), '不能上傳執行檔');
  assert.equal(precheck(file('a.docx', 5), { ...info, allowed: ['pdf'] }), '不允許的檔案類型');
});

test('type and month labels', () => {
  assert.equal(typeOf('月報.CSV'), '試算表');
  assert.equal(typeOf('x.heic'), '圖片');
  assert.equal(typeOf('x'), '其他');
  assert.equal(taipeiMonth(new Date('2026-12-31T16:00:00Z')), '2027-01');
  assert.equal(size(1536), '2 KB');
  assert.equal(size(5 * 1048576), '5.0 MB');
});

test('uploadFile sends 10 MiB chunks with Content-Range progress and follows nextExpectedRanges', async () => {
  const total = 25 * 1048576, sent = [];
  const put = async (url, blob, start, all) => {
    sent.push([start, blob.size, all]);
    const end = start + blob.size;
    return end >= all ? { status: 201, body: { name: 'big.zip', webUrl: 'https://onedrive.live.com/x' } } : { status: 202, body: { nextExpectedRanges: [`${end}-`] } };
  };
  const progress = [];
  const item = await uploadFile('https://up', file('big.zip', total), n => progress.push(n), { put });
  assert.deepEqual(sent, [[0, 10485760, total], [10485760, 10485760, total], [20971520, total - 20971520, total]]);
  assert.equal(item.webUrl, 'https://onedrive.live.com/x');
  assert.equal(progress.at(-1), total);
});

test('uploadFile retries network/5xx errors 3 times, then gives up; 4xx fails at once', async () => {
  let n = 0;
  const flaky = async () => (++n < 3 ? { status: 503 } : { status: 201, body: { name: 'a' } });
  await uploadFile('u', file('a.pdf', 10), () => {}, { put: flaky, wait: async () => {} });
  assert.equal(n, 3);
  let m = 0;
  await assert.rejects(uploadFile('u', file('a.pdf', 10), () => {}, { put: async () => (m++, { status: 0 }), wait: async () => {} }), /網路中斷/);
  assert.equal(m, 4);
  await assert.rejects(uploadFile('u', file('a.pdf', 10), () => {}, { put: async () => ({ status: 416 }), wait: async () => {} }), /416/);
});
