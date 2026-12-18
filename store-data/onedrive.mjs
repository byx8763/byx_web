/* 資料中心：上傳到 OneDrive（只有管理員）。
   後端（Azure onedrive/{action}）確認是管理員後，替每個檔案建立一次性的上傳網址；
   瀏覽器直接把檔案分段傳到 OneDrive，不經過 Azure。檔案先照「分類規則」分，都不符合就依「類型／月份」放。 */
import { classify, UNSORTED, draftFromMsg, fillFolder } from './msg-rules.mjs?v=20261218c';
import { parseMsgBytes, openMsgPreview } from './msg-view.mjs?v=20261218c';

const CHUNK = 320 * 1024 * 32; // 10 MiB，OneDrive 規定分段大小要是 320 KiB 的倍數
const TYPES_FALLBACK = [['試算表', ['xlsx', 'xls', 'xlsm', 'xlsb', 'csv', 'ods', 'numbers']], ['PDF', ['pdf']], ['文件', ['doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'pages', 'ppt', 'pptx', 'odp', 'key']], ['圖片', ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp', 'tif', 'tiff', 'svg']], ['影片', ['mp4', 'mov', 'avi', 'mkv', 'wmv', 'm4v', 'webm']], ['音訊', ['mp3', 'm4a', 'wav', 'aac', 'flac', 'ogg']], ['壓縮檔', ['zip', 'rar', '7z', 'tar', 'gz']], ['郵件', ['msg', 'eml']]];

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const size = n => n == null ? '—' : n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';
const extOf = name => name.includes('.') ? name.split('.').pop().toLowerCase() : '';
export const typeOf = (name, types = TYPES_FALLBACK) => types.find(([, exts]) => exts.includes(extOf(name)))?.[0] || '其他';
export const taipeiMonth = (now = new Date()) => new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 7);
const when = iso => { const d = new Date(iso); if (!Number.isFinite(+d)) return '—'; const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
// 只允許連到 OneDrive 自己的網址（最近上傳的連結、上傳網址）。
const safeUrl = u => { try { const url = new URL(u); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; } };

// 瀏覽器先擋一次（後端還會再檢查一次）。
export function precheck(file, info) {
  const ext = extOf(file.name);
  if (!file.size) return '檔案是空的';
  if (file.size > info.maxBytes) return `超過 ${Math.round(info.maxBytes / 1048576)} MB`;
  if ((info.blocked || []).includes(ext)) return '不能上傳執行檔';
  if (info.allowed?.length && !info.allowed.includes(ext)) return '不允許的檔案類型';
  if (/["*:<>?/\\|]/.test(file.name)) return '檔名有不允許的符號';
  return '';
}

// 一段一段 PUT 到上傳網址；網路或 5xx 錯誤每段最多重試 3 次。
function putChunk(url, blob, start, total, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Range', `bytes ${start}-${start + blob.size - 1}/${total}`);
    xhr.upload.onprogress = e => onProgress(start + e.loaded);
    xhr.onload = () => { let body = null; try { body = JSON.parse(xhr.responseText || 'null'); } catch {} resolve({ status: xhr.status, body }); };
    xhr.onerror = () => resolve({ status: 0, body: null });
    xhr.onabort = () => reject(new Error('已取消'));
    xhr.send(blob);
  });
}
export async function uploadFile(url, file, onProgress, { put = putChunk, wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let start = 0, item = null;
  while (start < file.size) {
    const end = Math.min(start + CHUNK, file.size);
    let res;
    for (let attempt = 0; ; attempt++) {
      res = await put(url, file.slice(start, end), start, file.size, onProgress);
      if (res.status === 0 || res.status >= 500) { if (attempt < 3) { await wait(1000 * 2 ** attempt); continue; } }
      break;
    }
    if (res.status === 200 || res.status === 201) { item = res.body; break; }
    if (res.status !== 202) throw new Error(res.status ? `OneDrive 拒絕（${res.status}）` : '網路中斷');
    // OneDrive 告訴我們下一段從哪裡開始。
    const next = Number(String(res.body?.nextExpectedRanges?.[0] || '').split('-')[0]);
    start = Number.isFinite(next) && next > start ? next : end;
    onProgress(start);
  }
  onProgress(file.size);
  return item;
}

export const isMsg = name => /\.msg$/i.test(name);
// 分類用的資料：.msg 會先在瀏覽器解析，讓郵件條件（寄件者、主旨…）也能比對。
export async function fileContext(file, types) {
  const ctx = { name: file.name, size: file.size, type: typeOf(file.name, types), msg: null };
  if (isMsg(file.name)) { try { ctx.msg = await parseMsgBytes(await file.arrayBuffer()); } catch { ctx.parseError = true; } }
  return ctx;
}
// 移動或「上傳到這裡」時可以選的資料夾：規則用到的、最近出現過的。
export function knownFolders(rules, extra = [], ctx = { type: '其他' }) {
  const set = new Set([UNSORTED]);
  for (const r of rules || []) if (!/\{寄件者名稱\}/.test(r.folder)) set.add(fillFolder(r.folder, ctx));
  for (const f of extra) if (f) set.add(f);
  return [...set].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
}
export function createOneDrivePage({ call, callRaw, view, head, isAlive, goRules }) {
  let info = null, queue = [], running = false, recent = [], rules = [];

  async function load() {
    head('管理', '上傳到 OneDrive', '檔案直接存到指定的 OneDrive 資料夾，只有管理員看得到這頁');
    view.innerHTML = '<p class="blank">讀取中…</p>';
    info = await call('status');
    if (info.linked) { try { rules = (await call('rules')).rules || []; } catch { rules = []; } }
    if (!isAlive()) return;
    render();
    if (info.linked) loadRecent();
  }
  const statusCard = () => info.linked
    ? `<div class="card"><div class="sec-head"><div><h2>OneDrive 已連結</h2><p class="muted"><b>${esc(info.account)}</b> · 上傳到 <code>${esc(info.folder)}</code> · 自動分類：分類規則（${rules.filter(r => r.enabled !== false).length} 條）＋類型／月份 · 單檔上限 ${Math.round(info.maxBytes / 1048576)} MB</p></div>
        <div class="row-buttons"><button type="button" class="btn" id="odRelink">重新連結</button><button type="button" class="btn" id="odUnlink">取消連結</button></div></div></div>`
    : `<div class="card"><div class="sec-head"><div><h2>還沒有連結 OneDrive</h2><p class="muted">用要存放檔案的 outlook／hotmail 帳號授權一次，之後所有管理員上傳的檔案都會存到這個帳號的 <code>${esc(info.folder)}</code>。</p></div>
        <div class="row-buttons"><button type="button" class="btn btn-primary" id="odLink">連結 OneDrive</button></div></div></div>`;
  function render() {
    view.innerHTML = statusCard() + (info.linked ? `
      <div class="card" style="margin-top:16px"><h2>上傳檔案</h2><div class="sec-head"><p class="muted">可一次選多個檔案。先照「分類規則」由上往下比對；都不符合就依類型和上傳月份放（例如 <code>試算表/${taipeiMonth()}</code>，郵件放 <code>${UNSORTED}</code>）。Outlook 郵件（.msg）可以先預覽。同名檔案自動改名，不會覆蓋。</p><button type="button" class="btn" id="odRules">分類規則</button></div>
        <label class="drop" id="odDrop" style="margin-top:14px"><input type="file" multiple id="odInput"><strong>拖曳檔案到這裡</strong> 或 點選選擇檔案<br><small>單檔最大 ${Math.round(info.maxBytes / 1048576)} MB・不收執行檔（.exe、.bat 等）${info.allowed?.length ? '・只收 ' + esc(info.allowed.map(e => '.' + e).join('、')) : ''}</small></label>
        <div class="table-wrap"><table style="margin-top:14px" id="odQueue" hidden><thead><tr><th>檔案</th><th>大小</th><th>分類到</th><th>狀態</th></tr></thead><tbody></tbody></table></div></div>
      <div class="card" style="margin-top:16px"><div class="sec-head"><div><h2>最近上傳</h2><p class="muted">從資料中心上傳的最新 50 個檔案，點檔名在 OneDrive 開啟；郵件可以預覽、移到其他資料夾。要看整個資料夾請到「OneDrive 檔案」。</p></div><button type="button" class="btn" id="odRefresh">重新整理</button></div>
        <div class="table-wrap" id="odRecent"><p class="blank">讀取中…</p></div></div>` : '');
    bind();
  }
  function bind() {
    view.querySelector('#odLink')?.addEventListener('click', link);
    view.querySelector('#odRelink')?.addEventListener('click', link);
    view.querySelector('#odUnlink')?.addEventListener('click', unlink);
    view.querySelector('#odRefresh')?.addEventListener('click', loadRecent);
    view.querySelector('#odRules')?.addEventListener('click', () => goRules());
    view.querySelector('#odQueue')?.addEventListener('click', e => { const b = e.target.closest('[data-preview]'); if (b) previewJob(queue[+b.dataset.preview]); });
    view.querySelector('#odRecent')?.addEventListener('click', e => { const b = e.target.closest('[data-rpreview]'); if (b) previewRecent(recent[+b.dataset.rpreview]); });
    const zone = view.querySelector('#odDrop'), input = view.querySelector('#odInput');
    if (!zone) return;
    input.addEventListener('change', () => { add([...input.files]); input.value = ''; });
    zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('over'); add([...e.dataTransfer.files]); });
    drawQueue();
  }

  /* ---------- 上傳佇列：一次傳一個 ---------- */
  async function add(files) {
    const jobs = [];
    for (const file of files) {
      const problem = precheck(file, info);
      const job = { file, folder: '', state: problem ? 'error' : 'parse', message: problem, done: 0 };
      queue.push(job); jobs.push(job);
    }
    drawQueue();
    // 每個檔案都照分類規則決定資料夾（.msg 先在瀏覽器解析）；解析失敗的郵件放「郵件/未分類」。
    for (const job of jobs.filter(j => j.state === 'parse')) {
      const ctx = await fileContext(job.file, info.types);
      const c = classify(rules, ctx);
      Object.assign(job, { folder: c.folder, rule: c.rule, why: c.rule ? `符合規則「${c.rule}」：${c.why}` : ctx.parseError ? '無法解析這封郵件，放到未分類' : ctx.type === '郵件' ? '沒有符合的規則，放到未分類' : rules.length ? '沒有符合的規則，照類型／月份' : '' });
      job.state = 'wait'; drawRow(job);
    }
    pump();
  }
  function rowHtml(job, i) {
    const pct = job.file.size ? Math.floor(job.done / job.file.size * 100) : 0;
    const state = job.state === 'done' ? `<span class="badge badge-success">✓ 完成</span>${safeUrl(job.url) ? ` <a href="${esc(safeUrl(job.url))}" target="_blank" rel="noopener">開啟</a>` : ''}`
      : job.state === 'error' ? `<span class="badge badge-danger">${esc(job.message)}</span>`
      : job.state === 'up' ? `<span class="od-bar"><i style="width:${pct}%"></i></span> 上傳中 ${pct}%`
      : '<span class="muted">等待中</span>';
    const unsorted = job.folder === UNSORTED;
    const where = job.folder ? `<span class="badge ${unsorted ? 'badge-warning' : ''}">${esc(job.folder.split('/').join(' / '))}</span>${job.why ? `<span class="why">${esc(job.why)}${unsorted && job.state === 'done' ? ' · <a href="#" data-preview="' + i + '">預覽並移到資料夾</a>' : ''}</span>` : ''}` : '<span class="muted">—</span>';
    const preview = isMsg(job.file.name) && job.state !== 'error' ? ` <button type="button" class="btn btn-xs" data-preview="${i}">預覽</button>` : '';
    return `<tr data-i="${i}"><td>${esc(job.name || job.file.name)}${preview}${job.message && job.state === 'done' ? `<span class="why">${esc(job.message)}</span>` : ''}</td><td>${size(job.file.size)}</td><td>${where}</td><td>${job.state === 'parse' ? '<span class="muted">分類中…</span>' : state}</td></tr>`;
  }
  function drawQueue() {
    const table = view.querySelector('#odQueue'); if (!table) return;
    table.hidden = !queue.length;
    table.querySelector('tbody').innerHTML = queue.map(rowHtml).join('');
  }
  function drawRow(job) {
    const i = queue.indexOf(job), tr = view.querySelector(`#odQueue tr[data-i="${i}"]`);
    if (tr) tr.outerHTML = rowHtml(job, i); else drawQueue();
  }
  async function pump() {
    if (running) return;
    running = true;
    let uploaded = 0;
    try {
      for (let job; (job = queue.find(j => j.state === 'wait'));) {
        job.state = 'up'; drawRow(job);
        try {
          const session = await call('session', 'POST', { name: job.file.name, size: job.file.size, folder: job.folder });
          job.folder = session.folder || job.folder;
          let last = 0;
          const item = await uploadFile(session.uploadUrl, job.file, done => { job.done = done; if (Date.now() - last > 200) { last = Date.now(); drawRow(job); } });
          job.state = 'done'; job.url = item?.webUrl || ''; job.id = item?.id || ''; uploaded++;
          if (item?.name && item.name !== job.file.name) { job.message = '同名檔案已存在，改名為 ' + item.name; job.name = item.name; }
          // 登記到「最近上傳」（預覽、移動都靠這筆紀錄）；失敗不影響檔案本身。
          if (job.id) { try { await call('uploaded', 'POST', { id: job.id, rule: job.rule || null }); } catch {} }
        } catch (e) {
          job.state = 'error'; job.message = e.message || '上傳失敗';
          if (e.code === 'NOT_LINKED') { info.linked = false; queue.filter(j => j.state === 'wait').forEach(j => { j.state = 'error'; j.message = '需要重新連結 OneDrive'; }); }
        }
        drawRow(job);
      }
    } finally { running = false; }
    if (uploaded) loadRecent();
  }

  /* ---------- 最近上傳 ---------- */
  async function loadRecent() {
    const box = view.querySelector('#odRecent'); if (!box) return;
    box.innerHTML = '<p class="blank">讀取中…</p>';
    try { recent = (await call('files')).files || []; }
    catch (e) { box.innerHTML = `<p class="blank status error">讀取失敗：${esc(e.message)}</p>`; return; }
    box.innerHTML = recent.length ? `<table style="margin-top:10px"><thead><tr><th>時間</th><th>檔案</th><th>資料夾</th><th>大小</th><th>上傳者</th></tr></thead><tbody>${recent.map((f, i) => `<tr><td>${when(f.modified)}</td><td>${safeUrl(f.url) ? `<a href="${esc(safeUrl(f.url))}" target="_blank" rel="noopener">${esc(f.name)}</a>` : esc(f.name)}${isMsg(f.name) ? ` <button type="button" class="btn btn-xs" data-rpreview="${i}">預覽</button>` : ''}</td><td>${f.folder === UNSORTED ? `<span class="badge badge-warning">${esc(f.folder)}</span>` : esc(f.folder || '（最上層）')}${f.rule ? `<span class="why">規則「${esc(f.rule)}」</span>` : ''}</td><td>${size(f.size)}</td><td>${esc(f.by || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="blank">還沒有從資料中心上傳過檔案。</p>';
  }

  /* ---------- 郵件預覽與移動 ---------- */
  const mailFolders = () => knownFolders(rules, [...recent.map(f => f.folder), ...queue.map(j => j.folder)], { type: '郵件' });
  const ruleDraft = (msg, folder) => { sessionStorage.setItem('od_rule_draft', JSON.stringify(draftFromMsg(msg, folder))); goRules(true); };
  function previewJob(job) {
    if (!job) return;
    const canMove = job.state === 'done' && job.id;
    openMsgPreview({ name: job.name || job.file.name, location: job.state === 'done' ? job.folder : '', load: () => job.file.arrayBuffer(), folders: mailFolders(), suggest: job.folder === UNSORTED ? '' : job.folder,
      move: canMove ? async folder => { const m = await call('move', 'POST', { id: job.id, folder }); Object.assign(job, { folder: m.folder, name: m.name, url: m.url, rule: null, why: '手動移動' }); drawRow(job); loadRecent(); return m; } : null,
      createRule: canMove ? ruleDraft : null });
  }
  function previewRecent(f) {
    if (!f) return;
    openMsgPreview({ name: f.name, location: f.folder, load: () => callRaw('content?id=' + encodeURIComponent(f.id)), folders: mailFolders(), suggest: f.folder === UNSORTED ? '' : f.folder,
      move: async folder => { const m = await call('move', 'POST', { id: f.id, folder }); Object.assign(f, m); loadRecent(); return m; }, createRule: ruleDraft });
  }

  /* ---------- 連結／取消連結 ---------- */
  async function link() {
    let start;
    try { start = await call('link', 'POST', {}); } catch (e) { alert('無法開始連結：' + e.message); return; }
    const dialog = document.createElement('dialog');
    dialog.className = 'od-dialog';
    const verify = safeUrl(start.verificationUri) || 'https://www.microsoft.com/link';
    dialog.innerHTML = `<h2>連結 OneDrive</h2><ol class="od-steps"><li>開啟微軟登入頁（新分頁）：<br><a href="${esc(verify)}" target="_blank" rel="noopener">${esc(verify)}</a></li>
      <li>輸入這組代碼：<div class="od-code">${esc(start.userCode)}</div><button type="button" class="btn" data-copy>複製代碼</button></li>
      <li>用要存放檔案的 outlook／hotmail 帳號登入，按「接受」。</li></ol>
      <p class="muted" data-wait>⏳ 等待你完成登入…（15 分鐘內有效）</p><div class="row-buttons" style="justify-content:flex-end"><button type="button" class="btn" data-close>取消</button></div>`;
    document.body.append(dialog);
    let open = true;
    const close = () => { open = false; dialog.close(); dialog.remove(); };
    dialog.querySelector('[data-close]').onclick = close;
    dialog.addEventListener('cancel', close);
    dialog.querySelector('[data-copy]').onclick = async e => { try { await navigator.clipboard.writeText(start.userCode); e.target.textContent = '已複製'; } catch {} };
    dialog.showModal();
    const wait = dialog.querySelector('[data-wait]');
    while (open) {
      await new Promise(r => setTimeout(r, (start.interval || 5) * 1000));
      if (!open) return;
      try {
        const res = await call('link-poll', 'POST', { handle: start.handle });
        if (res.linked) { close(); return load(); }
      } catch (e) { wait.textContent = e.message; wait.classList.add('status', 'error'); return; }
    }
  }
  async function unlink() {
    if (!confirm(`取消連結後，所有管理員都不能上傳，直到重新連結。確定要取消連結 ${info.account}？（OneDrive 裡的檔案不會被刪除）`)) return;
    try { await call('link', 'DELETE'); } catch (e) { alert('取消連結失敗：' + e.message); return; }
    queue = []; load();
  }

  return { show: load };
}
