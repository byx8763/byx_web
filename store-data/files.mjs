/* 資料中心的檔案瀏覽畫面，兩個頁面共用：
   - OneDrive 檔案（只有管理員）：「網站上傳」資料夾，上傳到最上層時照分類規則放。
   - 檔案庫（能進資料中心的帳號）：獨立的「檔案庫」資料夾，一般帳號只能瀏覽、開啟、下載，管理員才能上傳、新增資料夾、移動。
   權限由後端檢查，這裡只決定要不要顯示按鈕；後端只讓我們碰各自資料夾底下的東西。 */
import { size, uploadFile, precheck, isMsg, knownFolders, fileContext } from './onedrive.mjs?v=20261218d';
import { openMsgPreview } from './msg-view.mjs?v=20261218d';
import { draftFromMsg, classify } from './msg-rules.mjs?v=20261218d';
const ic = n => `<svg class="icon" aria-hidden="true"><use href="#i-${n}"/></svg>`;

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => { try { const url = new URL(u); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; } };
const extOf = name => (String(name).match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
const IMAGES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
const viewKind = name => isMsg(name) ? 'msg' : extOf(name) === 'pdf' ? 'pdf' : IMAGES[extOf(name)] ? 'image' : '';
const ICONS = [['msg', 'm', 'MSG'], ['eml', 'm', 'EML'], ['pdf', 'p', 'PDF'], ['xlsx', 'x', 'XLS'], ['xls', 'x', 'XLS'], ['csv', 'x', 'CSV'], ['docx', 'w', 'DOC'], ['doc', 'w', 'DOC'], ['pptx', 'o', 'PPT']];
const icon = item => {
  if (item.isFolder) return `<span class="fic d">${ic('folder')}</span>`;
  const ext = extOf(item.name), hit = ICONS.find(([e]) => e === ext);
  if (hit) return `<span class="fic ${hit[1]}">${hit[2]}</span>`;
  return `<span class="fic ${IMAGES[ext] ? 'i' : 'z'}">${esc((ext || '檔').slice(0, 4).toUpperCase())}</span>`;
};
const when = iso => { const d = new Date(iso); if (!Number.isFinite(+d)) return '—'; const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
export const splitPath = path => String(path || '').split('/').map(s => s.trim()).filter(Boolean);
export const badName = name => {
  const n = String(name || '').trim();
  if (!n) return '請輸入資料夾名稱';
  if (n.length > 100) return '名稱太長（最多 100 個字）';
  if (/["*:<>?/\\|]/.test(n)) return '名稱不能有 " * : < > ? / \\ | 這些符號';
  if (/^[.~]|[. ]$/.test(n) || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) return '這個名稱 OneDrive 不接受';
  return '';
};

// 已讀過的資料夾內容（換頁回來不用重讀），每個頁面各一份；key 是相對路徑，'' 是最上層。
const caches = { files: new Map(), library: new Map() };

export function createFilesPage({ call, callRaw, view, head, isAlive, path: rawPath, go, goRules, library = false, manage = true }) {
  const cache = library ? caches.library : caches.files, rootName = library ? '檔案庫' : '網站上傳';
  const path = splitPath(rawPath);
  const key = path.join('/');
  let info = null, items = [], rules = [], filter = '', selected = new Set(), status = '', statusError = false, uploads = [];

  async function load(force = false) {
    if (library) head('資料', '檔案庫', manage ? '共用檔案；能進資料中心的帳號都可以瀏覽和下載，只有管理員可以上傳和整理' : '共用檔案，可以瀏覽、開啟和下載');
    else head('管理', 'OneDrive 檔案', '瀏覽「網站上傳」資料夾裡的檔案；郵件、PDF、圖片可以直接開啟');
    if (!cache.has(key) || force) view.innerHTML = '<p class="blank">讀取中…</p>';
    info = await call('status');
    if (!isAlive()) return;
    if (!info.linked) { view.innerHTML = `<div class="card blank">還沒有連結 OneDrive。${manage ? '<a href="#onedrive">前往「上傳到 OneDrive」連結 →</a>' : '請聯絡管理員。'}</div>`; return; }
    if (!library) { try { rules = (await call('rules')).rules || []; } catch { rules = []; } }
    // 樹狀目錄要用到的上層資料夾，沒讀過的一起讀。
    const need = [...path.map((_, i) => path.slice(0, i).join('/')), key].filter(k => force ? k === key || !cache.has(k) : !cache.has(k));
    for (const k of need) {
      try { cache.set(k, (await call('list?path=' + encodeURIComponent(k))).items || []); }
      catch (e) { if (k === key) { if (!isAlive()) return; view.innerHTML = `<div class="card"><p class="blank status error">讀取失敗：${esc(e.message)}</p><p class="blank"><a href="#${library ? 'library' : 'files'}">回到最上層</a></p></div>`; return; } }
    }
    if (!isAlive()) return;
    items = cache.get(key) || [];
    render();
  }

  /* ---------- 畫面 ---------- */
  function tree(parent, depth) {
    const kids = (cache.get(parent) || []).filter(i => i.isFolder);
    return kids.map(f => {
      const p = parent ? parent + '/' + f.name : f.name;
      const open = key === p || key.startsWith(p + '/');
      return `<a href="#" data-go="${esc(p)}" class="${key === p ? 'on' : ''}" style="padding-left:${8 + depth * 14}px">${ic('folder')}${esc(f.name)}</a>${cache.has(p) && open ? tree(p, depth + 1) : ''}`;
    }).join('');
  }
  function crumbs() {
    return `<a href="#" data-go="">${rootName}</a>` + path.map((p, i) => i === path.length - 1 ? ` › <b>${esc(p)}</b>` : ` › <a href="#" data-go="${esc(path.slice(0, i + 1).join('/'))}">${esc(p)}</a>`).join('');
  }
  function rows() {
    const q = filter.trim().toLowerCase();
    const list = q ? items.filter(i => i.name.toLowerCase().includes(q)) : items;
    if (!list.length) return `<tr><td colspan="6" class="blank">${q ? '找不到符合的檔案' : '這個資料夾是空的'}</td></tr>`;
    return list.map(item => {
      const i = items.indexOf(item), url = safeUrl(item.url), kind = viewKind(item.name);
      if (item.isFolder) return `<tr class="folder"><td></td><td><a href="#" class="fname" data-go="${esc(key ? key + '/' + item.name : item.name)}">${icon(item)}<b>${esc(item.name)}</b></a></td><td>${item.count == null ? '—' : item.count + ' 個項目'}</td><td>${when(item.modified)}</td><td></td><td></td></tr>`;
      return `<tr class="${selected.has(item.id) ? 'sel' : ''}"><td>${manage ? `<input type="checkbox" data-pick="${i}" ${selected.has(item.id) ? 'checked' : ''} aria-label="選取 ${esc(item.name)}">` : ''}</td>
        <td><a href="#" class="fname" data-open="${i}">${icon(item)}${esc(item.name)}</a></td><td>${size(item.size)}</td><td>${when(item.modified)}</td>
        <td class="nowrap acts">${kind ? `<a href="#" data-open="${i}">開啟</a>` : ''}<a href="#" data-dl="${i}">下載</a>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">OneDrive</a>` : ''}</td></tr>`;
    }).join('');
  }
  function render() {
    const files = items.filter(i => !i.isFolder);
    view.innerHTML = `<div class="card"><div class="fb">
      <nav class="ftree" aria-label="資料夾"><p class="muted">資料夾</p><a href="#" data-go="" class="${key ? '' : 'on'}">${ic('cloud')}${rootName}</a>${tree('', 1)}</nav>
      <div class="fmain"><div class="fcrumb">${crumbs()}</div>
        <div class="ftools"><input type="search" id="fFilter" placeholder="搜尋這個資料夾的檔名" value="${esc(filter)}" aria-label="搜尋">
          ${manage ? `<button type="button" class="btn" id="fMkdir">＋ 新增資料夾</button>
          <label class="btn">${ic('upload')}${key || library ? '上傳到這裡' : '上傳（自動分類）'}<input type="file" multiple id="fUpload" hidden></label>` : ''}
          <button type="button" class="btn" id="fRefresh">${ic('refresh')}重新整理</button></div>
        <form class="fnew" id="fNew" hidden><span>新資料夾：</span><input id="fNewName" maxlength="100" placeholder="資料夾名稱" aria-label="新資料夾名稱"><button type="submit" class="btn btn-primary btn-sm">建立</button><button type="button" class="btn" id="fNewCancel">取消</button></form>
        <p id="fStatus" class="status ${statusError ? 'error' : ''}" role="status">${esc(status)}</p>
        ${uploads.length ? `<div class="fup">${uploads.map(u => `<div>${esc(u.name)} <span class="${u.error ? 'status error' : 'muted'}">${esc(u.text)}</span></div>`).join('')}</div>` : ''}
        <div class="fmove" id="fMoveBar" ${selected.size ? '' : 'hidden'}><b>已選 ${selected.size} 個檔案</b><input list="fFolders" id="fMoveTo" placeholder="移到哪個資料夾，例如 會計/發票/2026-12" aria-label="目標資料夾"><datalist id="fFolders">${folderChoices().map(f => `<option value="${esc(f)}">`).join('')}</datalist><button type="button" class="btn btn-primary btn-sm" id="fMove">移動</button><button type="button" class="btn" id="fClear">取消選取</button></div>
        <div class="table-wrap"><table class="flist ${library ? 'flib' : ''} ${manage ? '' : 'readonly'}"><thead><tr><th style="width:28px">${manage && files.length ? `<input type="checkbox" id="fAll" aria-label="全選" ${files.length && files.every(f => selected.has(f.id)) ? 'checked' : ''}>` : ''}</th><th>名稱</th><th>大小</th><th>修改時間</th><th></th><th></th></tr></thead><tbody id="fRows">${rows()}</tbody></table></div>
        <p class="muted" style="margin-top:10px">郵件（.msg）、PDF、圖片可以直接在這裡開啟；其他檔案可以下載${manage ? '或在 OneDrive 開啟。勾選檔案可以一起移到別的資料夾' : ''}。${library || rules.length ? '' : ' 上傳時想自動分類，可以到 <a href="#" id="fRules">分類規則</a> 設定。'}</p>
      </div></div></div>`;
    bind();
  }
  // 移動時可選：所有讀過的資料夾、規則用到的資料夾。
  function folderChoices() {
    const seen = [];
    for (const [parent, list] of cache) for (const i of list) if (i.isFolder) seen.push(parent ? parent + '/' + i.name : i.name);
    // 「郵件/未分類」是「網站上傳」的預設資料夾，檔案庫沒有。
    return (library ? [...new Set(seen)].sort((a, b) => a.localeCompare(b, 'zh-Hant')) : knownFolders(rules, seen)).filter(f => f !== key);
  }
  function setStatus(text, error = false) { status = text; statusError = error; const el = view.querySelector('#fStatus'); if (el) { el.textContent = text; el.classList.toggle('error', error); } }

  function bind() {
    const $ = s => view.querySelector(s);
    view.querySelector('.fb').addEventListener('click', e => {
      const t = e.target.closest('[data-go],[data-open],[data-dl]'); if (!t) return;
      e.preventDefault();
      if (t.dataset.go !== undefined) go(t.dataset.go);
      else if (t.dataset.open !== undefined) open(items[+t.dataset.open]);
      else if (t.dataset.dl !== undefined) download(items[+t.dataset.dl]);
    });
    $('#fFilter').addEventListener('input', e => { filter = e.target.value; $('#fRows').innerHTML = rows(); });
    $('#fRefresh').onclick = () => { selected.clear(); load(true); };
    $('#fRules')?.addEventListener('click', e => { e.preventDefault(); goRules(); });
    if (!manage) return;
    const form = $('#fNew');
    $('#fMkdir').onclick = () => { form.hidden = false; $('#fNewName').focus(); };
    $('#fNewCancel').onclick = () => { form.hidden = true; $('#fNewName').value = ''; };
    form.onsubmit = async e => {
      e.preventDefault();
      const name = $('#fNewName').value.trim(), problem = badName(name);
      if (problem) { setStatus(problem, true); return; }
      if (items.some(i => i.name.toLowerCase() === name.toLowerCase())) { setStatus(`這裡已經有「${name}」了`, true); return; }
      form.querySelectorAll('button').forEach(b => { b.disabled = true; });
      try { await call('mkdir', 'POST', { folder: [...path, name].join('/') }); status = `✓ 已建立資料夾「${name}」`; statusError = false; await load(true); }
      catch (err) { setStatus('建立失敗：' + err.message, true); form.querySelectorAll('button').forEach(b => { b.disabled = false; }); }
    };
    $('#fUpload').addEventListener('change', e => { const files = [...e.target.files]; e.target.value = ''; upload(files); });
    $('#fRows').addEventListener('change', e => {
      const box = e.target.closest('[data-pick]'); if (!box) return;
      const item = items[+box.dataset.pick];
      if (box.checked) selected.add(item.id); else selected.delete(item.id);
      render();
    });
    $('#fAll')?.addEventListener('change', e => { for (const f of items.filter(i => !i.isFolder)) { if (e.target.checked) selected.add(f.id); else selected.delete(f.id); } render(); });
    $('#fClear').onclick = () => { selected.clear(); render(); };
    $('#fMove').onclick = () => moveSelected($('#fMoveTo').value);
  }

  /* ---------- 動作 ---------- */
  async function moveSelected(raw) {
    const folder = splitPath(raw).join('/');
    if (!folder || splitPath(raw).some(p => badName(p))) { setStatus('請輸入正確的資料夾，例如 會計/發票/2026-12', true); return; }
    if (folder === key) { setStatus('檔案已經在這個資料夾了', true); return; }
    const ids = [...selected];
    view.querySelectorAll('#fMoveBar button').forEach(b => { b.disabled = true; });
    let ok = 0; const failed = [];
    for (const id of ids) {
      const item = items.find(i => i.id === id);
      setStatus(`移動中…（${ok + failed.length + 1}/${ids.length}）`);
      try { await call('move', 'POST', { id, folder }); ok++; } catch (e) { failed.push(`${item?.name || id}：${e.message}`); }
    }
    selected.clear();
    cache.delete(folder);
    status = failed.length ? `已移動 ${ok} 個；失敗 ${failed.length} 個（${failed.join('；')}）` : `✓ 已把 ${ok} 個檔案移到 ${folder}`; statusError = failed.length > 0;
    await load(true);
  }
  async function download(item) {
    if (!item) return;
    setStatus(`準備下載 ${item.name}…`);
    try {
      const { url } = await call('download?id=' + encodeURIComponent(item.id));
      const safe = safeUrl(url); if (!safe) throw new Error('下載網址不正確');
      const a = document.createElement('a'); a.href = safe; a.rel = 'noopener'; a.download = item.name; document.body.append(a); a.click(); a.remove();
      setStatus('');
    } catch (e) { setStatus('下載失敗：' + e.message, true); }
  }
  function open(item) {
    if (!item) return;
    const kind = viewKind(item.name);
    if (!kind) return download(item);
    if (kind === 'msg') {
      openMsgPreview({ name: item.name, location: key || '（最上層）', load: () => callRaw('content?id=' + encodeURIComponent(item.id)), folders: folderChoices(), suggest: '',
        move: !manage ? null : async folder => { const m = await call('move', 'POST', { id: item.id, folder }); cache.delete(folder); cache.delete(key); items = items.filter(i => i.id !== item.id); cache.set(key, items); render(); return m; },
        createRule: library ? null : (msg, folder) => { sessionStorage.setItem('od_rule_draft', JSON.stringify(draftFromMsg(msg, folder))); goRules(); } });
      return;
    }
    openViewer(item, kind);
  }
  // PDF、圖片：從後端讀檔，在對話框裡顯示（blob 網址，關掉就釋放）。
  function openViewer(item, kind) {
    const dialog = document.createElement('dialog');
    dialog.className = 'mail fview';
    const url = safeUrl(item.url);
    dialog.innerHTML = `<div class="mail-bar"><span class="muted">${esc(item.name)} · ${size(item.size)}</span><div class="mail-tools"><button type="button" class="btn" data-dl>下載</button>${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">在 OneDrive 開啟</a>` : ''}<button type="button" class="btn" data-close aria-label="關閉">✕</button></div></div><div class="fview-body"><p class="blank">讀取中…</p></div>`;
    document.body.append(dialog);
    let blobUrl = '';
    const close = () => { dialog.close(); dialog.remove(); if (blobUrl) URL.revokeObjectURL(blobUrl); };
    dialog.querySelector('[data-close]').onclick = close;
    dialog.querySelector('[data-dl]').onclick = () => download(item);
    dialog.addEventListener('cancel', close);
    dialog.addEventListener('click', e => { if (e.target === dialog) close(); });
    dialog.showModal();
    const body = dialog.querySelector('.fview-body');
    callRaw('content?id=' + encodeURIComponent(item.id)).then(buf => {
      if (!dialog.isConnected) return;
      blobUrl = URL.createObjectURL(new Blob([buf], { type: kind === 'pdf' ? 'application/pdf' : IMAGES[extOf(item.name)] }));
      if (kind === 'pdf') {
        body.innerHTML = `<iframe class="fview-pdf" title="${esc(item.name)}" src="${blobUrl}"></iframe>`;
        // 手機瀏覽器內嵌 PDF 常常只顯示第一頁，提供新分頁開啟。
        const tab = document.createElement('a'); tab.className = 'btn'; tab.href = blobUrl; tab.target = '_blank'; tab.rel = 'noopener'; tab.textContent = '在新分頁開啟';
        dialog.querySelector('.mail-tools').prepend(tab);
      }
      else body.innerHTML = `<img class="fview-img" alt="${esc(item.name)}" src="${blobUrl}">`;
    }).catch(e => { body.innerHTML = `<p class="blank status error">無法開啟：${esc(e.message)}</p>`; });
  }
  async function upload(files) {
    const target = key; // 最上層時不指定資料夾，照分類規則／類型月份
    uploads = files.map(f => ({ name: f.name, text: '等待中', error: false }));
    render();
    let done = 0;
    for (const [n, file] of files.entries()) {
      const u = uploads[n], problem = precheck(file, info);
      const draw = () => { const box = view.querySelector('.fup'); if (box) box.children[n].innerHTML = `${esc(u.name)} <span class="${u.error ? 'status error' : 'muted'}">${esc(u.text)}</span>`; };
      if (problem) { Object.assign(u, { text: problem, error: true }); draw(); continue; }
      try {
        let folder = target;
        if (!folder && !library) folder = classify(rules, await fileContext(file, info.types)).folder;
        const session = await call('session', 'POST', { name: file.name, size: file.size, folder });
        let last = 0;
        const item = await uploadFile(session.uploadUrl, file, d => { if (Date.now() - last > 300) { last = Date.now(); u.text = `上傳中 ${Math.floor(d / file.size * 100)}%`; draw(); } });
        if (item?.id && !library) { try { await call('uploaded', 'POST', { id: item.id, rule: null }); } catch {} }
        u.text = '✓ 完成' + (session.folder && session.folder !== key ? `（放到 ${session.folder}）` : '') + (item?.name && item.name !== file.name ? `，改名為 ${item.name}` : ''); done++;
      } catch (e) { Object.assign(u, { text: e.message || '上傳失敗', error: true }); }
      draw();
    }
    if (done) { status = `✓ 上傳完成 ${done} 個`; statusError = false; const keep = uploads; await load(true); uploads = keep; render(); }
  }

  return { show: () => load() };
}
