/* Outlook 郵件（.msg）預覽：像 Outlook 閱讀窗格一樣顯示主旨、寄件者、收件者、副本、時間、附件與內文。
   全部在瀏覽器裡解析，不經過後端。內文放在沙箱 iframe 裡（不執行任何程式），外部圖片與資源一律不載入，
   信裡的內嵌圖片（cid:）換成附件本身。 */
const PARSER = new URL('../vendor/msgreader/msg.mjs?v=20261218d', import.meta.url).href;
let parserModule = null;
export async function parseMsgBytes(bytes) {
  parserModule ||= await import(PARSER);
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return parserModule.parseMsg(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
}

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const size = n => !n ? '' : n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const person = p => p.name && p.email && p.name !== p.email ? `${esc(p.name)} &lt;${esc(p.email)}&gt;` : esc(p.name || p.email || '');
const people = list => list.map(person).join('；');
const when = iso => {
  const d = new Date(iso || ''); if (!Number.isFinite(+d)) return '';
  const p = n => String(n).padStart(2, '0'), h = d.getHours();
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}（${'日一二三四五六'[d.getDay()]}）${h < 12 ? '上午' : '下午'} ${p(h % 12 || 12)}:${p(d.getMinutes())}`;
};
const extOf = name => (String(name).match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
const ICONS = { xlsx: ['X', 'x'], xls: ['X', 'x'], csv: ['X', 'x'], docx: ['W', 'w'], doc: ['W', 'w'], pptx: ['P', 'pp'], ppt: ['P', 'pp'], pdf: ['PDF', 'p'], msg: ['✉', 'm'], eml: ['✉', 'm'], zip: ['ZIP', 'z'] };
const IMAGE = /^(png|jpe?g|gif|webp|bmp)$/;
const icon = name => IMAGE.test(extOf(name)) ? ['🖼', 'i'] : ICONS[extOf(name)] || ['📎', 'o'];
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
function toDataUrl(bytes, mime) {
  let bin = ''; const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}
function download(name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// 準備給 iframe 的內文：內嵌圖片換成 data:，外部資源移除並計數。
export function bodyDocument(msg) {
  const cid = new Map();
  for (const a of msg.attachments) {
    if (!a.contentId || !MIME[extOf(a.name)]) continue;
    try { const got = msg.attachment(a.index); cid.set(a.contentId.toLowerCase(), toDataUrl(got.bytes, MIME[extOf(a.name)])); a.inline = true; } catch {}
  }
  let blocked = 0, html;
  if (msg.html) {
    const doc = new DOMParser().parseFromString(msg.html, 'text/html');
    doc.querySelectorAll('script,iframe,frame,frameset,object,embed,applet,form,meta,link,base,noscript').forEach(el => el.remove());
    doc.querySelectorAll('*').forEach(el => {
      for (const attr of [...el.attributes]) {
        const n = attr.name.toLowerCase(), v = attr.value.trim();
        if (n.startsWith('on')) { el.removeAttribute(attr.name); continue; }
        if (['src', 'background', 'poster', 'srcset', 'lowsrc', 'dynsrc'].includes(n)) {
          const m = v.match(/^cid:(.+)$/i);
          if (m && cid.has(m[1].toLowerCase())) el.setAttribute(n === 'background' ? 'background' : 'src', cid.get(m[1].toLowerCase()));
          else if (!/^data:image\//i.test(v)) { el.removeAttribute(attr.name); if (n === 'src' && el.tagName === 'IMG') { blocked++; el.setAttribute('alt', el.getAttribute('alt') || '（外部圖片未載入）'); } }
        }
        if (n === 'href' && /^\s*(javascript|data|vbscript):/i.test(v)) el.removeAttribute(attr.name);
        if (n === 'style' && /url\s*\(/i.test(v)) { el.setAttribute('style', v.replace(/url\s*\([^)]*\)/gi, 'none')); blocked++; }
      }
    });
    doc.querySelectorAll('style').forEach(st => { if (/url\s*\(|@import/i.test(st.textContent)) { st.textContent = st.textContent.replace(/@import[^;]+;/gi, '').replace(/url\s*\([^)]*\)/gi, 'none'); blocked++; } });
    html = doc.body ? (doc.head?.querySelectorAll('style') ? [...doc.head.querySelectorAll('style')].map(s => s.outerHTML).join('') : '') + doc.body.innerHTML : '';
  } else {
    html = `<pre style="white-space:pre-wrap;font:inherit;margin:0">${esc(msg.text || '（沒有內文）')}</pre>`;
  }
  const csp = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";
  return { blocked, html: `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>body{margin:0;font:15px/1.6 -apple-system,"Segoe UI","Microsoft JhengHei",sans-serif;color:#292526;word-wrap:break-word}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>${html}</body></html>` };
}

/* openMsgPreview({ name, load, location, move, createRule, folders })
   load: async () => bytes；move(folder) 與 createRule(msg, folder) 有給才會出現「移到資料夾」。 */
export async function openMsgPreview(opts) {
  const dialog = document.createElement('dialog');
  dialog.className = 'mail';
  dialog.innerHTML = `<div class="mail-bar"><span class="muted">郵件預覽 · ${esc(opts.name)}${opts.location ? ' · 目前在 ' + esc(opts.location) : ''}</span><span class="mail-tools"><button type="button" class="btn" data-dl hidden>下載 .msg</button><button type="button" class="btn" data-close aria-label="關閉">✕</button></span></div><div class="mail-main"><p class="blank">讀取郵件中…</p></div>`;
  document.body.append(dialog);
  const close = () => { dialog.close(); dialog.remove(); };
  dialog.querySelector('[data-close]').onclick = close;
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  dialog.addEventListener('click', e => { if (e.target === dialog) close(); });
  dialog.showModal();
  const main = dialog.querySelector('.mail-main');
  let msg, bytes;
  try { bytes = await opts.load(); msg = await parseMsgBytes(bytes); }
  catch (e) { main.innerHTML = `<p class="blank status error">無法開啟這封郵件：${esc(e.message)}</p>`; return; }
  const dl = dialog.querySelector('[data-dl]'); dl.hidden = false; dl.onclick = () => download(opts.name, bytes);
  const body = bodyDocument(msg);
  const atts = msg.attachments.filter(a => !a.inline && !a.hidden);
  const initial = (msg.from.name || msg.from.email || '?').trim().slice(0, 1).toUpperCase();
  main.innerHTML = `${opts.move ? `<div class="movebox"><b>移到資料夾</b><input list="mailFolders" data-folder value="${esc(opts.suggest || '')}" placeholder="例如 郵件/廠商/2026-12" aria-label="目標資料夾"><datalist id="mailFolders">${(opts.folders || []).map(f => `<option value="${esc(f)}">`).join('')}</datalist><button type="button" class="btn btn-primary btn-sm" data-move>移動</button>${opts.createRule ? '<button type="button" class="btn" data-rule>移動並建立規則…</button>' : ''}<span class="hint2" data-movemsg>可以選現有的資料夾或輸入新的（例如 郵件/廠商/2026-12），不存在會自動建立。「移動並建立規則」會用這封信的寄件者預先填好一條規則，以後同類信件自動分過去。</span></div>` : ''}
    <h1 class="mail-subj">${esc(msg.subject || '（沒有主旨）')}</h1>
    <div class="mail-head"><div class="mail-av">${esc(initial)}</div><div class="mail-who"><div><b>${person(msg.from) || '（未知寄件者）'}</b></div>
      ${msg.to.length ? `<div class="muted">收件者：${people(msg.to)}</div>` : ''}${msg.cc.length ? `<div class="muted">副本：${people(msg.cc)}</div>` : ''}${msg.bcc.length ? `<div class="muted">密件副本：${people(msg.bcc)}</div>` : ''}</div>
      <div class="muted mail-date">${esc(when(msg.date))}</div></div>
    ${atts.length ? `<div class="mail-att">${atts.map(a => { const [t, c] = icon(a.name); return `<div class="att"><span class="ico ${c}">${esc(t)}</span><div><b>${esc(a.name)}</b><small>${size(a.size)}${a.isMsg ? ' · 內含郵件，可再預覽' : ''}</small></div><span class="att-links">${a.isMsg ? `<a href="#" data-open="${a.index}">預覽</a> ` : ''}<a href="#" data-att="${a.index}">下載</a></span></div>`; }).join('')}</div>` : ''}
    ${body.blocked ? `<p class="mail-blocked">為了安全，已封鎖 ${body.blocked} 個外部圖片或資源（和 Outlook 預設一樣）。</p>` : ''}
    <iframe class="mail-body" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" title="郵件內文"></iframe>`;
  const frame = main.querySelector('iframe');
  const fit = () => { try { frame.style.height = Math.max(120, frame.contentDocument.documentElement.scrollHeight + 8) + 'px'; } catch {} };
  frame.addEventListener('load', () => { fit(); setTimeout(fit, 300); });
  frame.srcdoc = body.html;
  main.querySelectorAll('[data-att]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); const got = msg.attachment(+a.dataset.att); if (got) download(got.name, got.bytes); }));
  main.querySelectorAll('[data-open]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); const got = msg.attachment(+a.dataset.open); if (got) openMsgPreview({ name: got.name, load: async () => got.bytes }); }));
  if (opts.move) {
    const input = main.querySelector('[data-folder]'), note = main.querySelector('[data-movemsg]');
    const go = async withRule => {
      const folder = input.value.split('/').map(s => s.trim()).filter(Boolean).join('/');
      if (!folder || folder.split('/').some(p => p === '.' || p === '..' || /["*:<>?\\|]/.test(p))) { note.textContent = '請輸入資料夾，例如 郵件/廠商/2026-12（不能有 " * : < > ? \\ | 這些符號）'; note.classList.add('error'); return; }
      main.querySelectorAll('.movebox button').forEach(b => { b.disabled = true; });
      try {
        const moved = await opts.move(folder);
        note.classList.remove('error'); note.textContent = `✓ 已移到 ${moved?.folder || folder}${moved?.name && moved.name !== opts.name ? '（改名為 ' + moved.name + '）' : ''}`;
        dialog.querySelector('.mail-bar .muted').textContent = `郵件預覽 · ${moved?.name || opts.name} · 目前在 ${moved?.folder || folder}`;
        if (withRule) { close(); opts.createRule(msg, folder); }
      } catch (e) { note.textContent = '移動失敗：' + e.message; note.classList.add('error'); }
      main.querySelectorAll('.movebox button').forEach(b => { b.disabled = false; });
    };
    main.querySelector('[data-move]').onclick = () => go(false);
    main.querySelector('[data-rule]')?.addEventListener('click', () => go(true));
  }
  return msg;
}
