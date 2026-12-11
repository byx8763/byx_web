/* 在瀏覽器內讀取 Excel 檔，不需要外部函式庫，原始檔不會上傳。
   - .xlsx：解壓縮（DecompressionStream）後讀第一個工作表。
   - .XLS：POS R1003 報表是單一工作表的舊版 BIFF4 格式，文字是 Big5 編碼（檔案標示的字碼頁不正確，一律用 Big5 解碼）。
   兩者都回傳二維陣列 rows[r][c]，值為字串、數字或 null。 */

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/* ---------- ZIP ---------- */
async function unzip(bytes, wanted) {
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('不是有效的 .xlsx 檔');
  const count = u16(bytes, eocd + 10);
  let p = u32(bytes, eocd + 16);
  const out = {}, utf8 = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (u32(bytes, p) !== 0x02014b50) throw new Error('.xlsx 檔已損毀');
    const method = u16(bytes, p + 10), size = u32(bytes, p + 20), nameLen = u16(bytes, p + 28);
    const extraLen = u16(bytes, p + 30), commentLen = u16(bytes, p + 32), local = u32(bytes, p + 42);
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;
    if (!wanted(name)) continue;
    const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
    const data = bytes.subarray(start, start + size);
    out[name] = method === 0 ? data : method === 8 ? await inflateRaw(data) : null;
    if (!out[name]) throw new Error('.xlsx 壓縮方式不支援');
  }
  return out;
}

/* ---------- XLSX ---------- */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? m));
const textOf = xml => { let s = ''; for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) s += m[1]; return unescapeXml(s); };
const attr = (tag, name) => (tag.match(new RegExp('\\s' + name + '="([^"]*)"')) || [])[1];
function colIndex(ref) { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }

export async function readXlsx(buffer) {
  const bytes = new Uint8Array(buffer);
  const files = await unzip(bytes, name => /^xl\/(sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(name));
  // 有些系統直接匯出的檔案（沒經過 Excel 另存）標籤帶命名空間前綴，例如 <x:row>、<x:c>：一律去掉前綴再解析。
  const dec = new TextDecoder(), utf8 = { decode: b => dec.decode(b).replace(/<(\/?)[A-Za-z_][\w.-]*:(?=[A-Za-z_])/g, '<$1') };
  const shared = files['xl/sharedStrings.xml'] ? [...utf8.decode(files['xl/sharedStrings.xml']).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1])) : [];
  // 第一個工作表：依 workbook.xml 的順序找出對應檔案。
  let sheetPath = Object.keys(files).filter(n => n.startsWith('xl/worksheets/')).sort()[0];
  try {
    const wb = utf8.decode(files['xl/workbook.xml']), rels = utf8.decode(files['xl/_rels/workbook.xml.rels']);
    const rid = attr(wb.match(/<sheet\s[^>]*>/)[0], 'r:id');
    const rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)].map(m => m[0]).find(t => attr(t, 'Id') === rid);
    const target = attr(rel, 'Target').replace(/^\/?(xl\/)?/, '');
    if (files['xl/' + target]) sheetPath = 'xl/' + target;
  } catch { /* 用預設工作表 */ }
  if (!sheetPath) throw new Error('.xlsx 檔沒有工作表');
  const xml = utf8.decode(files[sheetPath]);
  const rows = [];
  let rowNo = -1;
  for (const rm of xml.matchAll(/<row(\s[^>]*)?>([\s\S]*?)<\/row>|<row(\s[^>]*)?\/>/g)) {
    const r = attr(rm[1] || rm[3] || '', 'r'); rowNo = r ? Number(r) - 1 : rowNo + 1;
    const row = []; let col = -1;
    for (const cm of (rm[2] || '').matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = cm[1] || '', body = cm[2] || '', ref = attr(tag, 'r'), type = attr(tag, 't');
      col = ref ? colIndex(ref) : col + 1;
      let value = null;
      if (type === 'inlineStr') value = textOf(body);
      else {
        const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        if (v !== undefined) value = type === 's' ? shared[Number(v)] ?? '' : type === 'str' || type === 'e' ? unescapeXml(v) : type === 'b' ? v === '1' : Number(v);
      }
      row[col] = value;
    }
    for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = null;
    rows[rowNo] = row;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}

/* ---------- XLS（BIFF2–BIFF4 單一工作表，Big5 文字） ---------- */
function rk(v) { let n = (v & 2) ? (v >> 2) : (() => { const b = new DataView(new ArrayBuffer(8)); b.setUint32(4, v & 0xfffffffc, true); return b.getFloat64(0, true); })(); return (v & 1) ? n / 100 : n; }

export function readXls(buffer) {
  const b = new Uint8Array(buffer), view = new DataView(buffer instanceof ArrayBuffer ? buffer : b.buffer, b.byteOffset, b.byteLength);
  if (u32(b, 0) === 0xe011cfd0) throw new Error('這個 .XLS 是新版格式，請另存為 .xlsx 後再匯入');
  if (![0x0009, 0x0209, 0x0409].includes(u16(b, 0))) throw new Error('看不懂這個 .XLS 檔的格式');
  const big5 = new TextDecoder('big5'), rows = [];
  const put = (r, c, v) => { (rows[r] ||= [])[c] = v; };
  for (let p = 0; p + 4 <= b.length;) {
    const type = u16(b, p), len = u16(b, p + 2), d = p + 4;
    if (type === 0x0204 && len >= 8) put(u16(b, d), u16(b, d + 2), big5.decode(b.subarray(d + 8, d + 8 + u16(b, d + 6))));
    else if (type === 0x0004 && len >= 8) put(u16(b, d), u16(b, d + 2), big5.decode(b.subarray(d + 8, d + 8 + b[d + 7]))); // BIFF2 LABEL
    else if (type === 0x0203 && len >= 14) put(u16(b, d), u16(b, d + 2), view.getFloat64(d + 6, true));
    else if (type === 0x0003 && len >= 15) put(u16(b, d), u16(b, d + 2), view.getFloat64(d + 7, true)); // BIFF2 NUMBER
    else if (type === 0x027e && len >= 10) put(u16(b, d), u16(b, d + 2), rk(u32(b, d + 6)));
    else if (type === 0x000a) break; // EOF
    p = d + len;
  }
  for (let i = 0; i < rows.length; i++) { rows[i] ||= []; for (let j = 0; j < rows[i].length; j++) if (rows[i][j] === undefined) rows[i][j] = null; }
  return rows;
}

export async function readSheet(file) {
  const buffer = await file.arrayBuffer();
  const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  return head[0] === 0x50 && head[1] === 0x4b ? readXlsx(buffer) : readXls(buffer);
}
