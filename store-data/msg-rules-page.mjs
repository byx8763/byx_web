/* 分類規則（管理員）：新增、編輯、排序、停用；每次修改直接存到 Azure 後端。所有上傳的檔案都會套用。
   試跑：選幾個檔案，看會被哪條規則分到哪裡（只在瀏覽器裡比對，不會上傳）。 */
import { FIELDS, FILE_FIELDS, PLACEHOLDERS, UNSORTED, classify, describe, ruleMatch, fillFolder, isMailRule } from './msg-rules.mjs?v=20261218b';
import { fileContext, size } from './onedrive.mjs?v=20261218b';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const blankRule = () => ({ name: '', enabled: true, match: 'all', conds: [{ field: 'name', op: 'contains', value: '' }], folder: '' });
const PLACE = { name: '例如 月報, INV', type: '例如 PDF, 圖片, 試算表', ext: '例如 pdf, xlsx', size: '例如 10', attachmentType: '例如 xlsx, pdf', domain: '例如 example.com' };
const badFolder = folder => {
  const parts = folder.split('/').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return '請填要放到哪個資料夾，例如 會計/發票/{年-月}';
  if (parts.length > 8) return '資料夾最多 8 層';
  if (parts.some(p => p === '.' || p === '..' || /["*:<>?\\|]/.test(p.replace(/\{[^}]+\}/g, '')))) return '資料夾名稱不能有 " * : < > ? \\ | 這些符號';
  return '';
};

export function createRulesPage({ call, view, head, isAlive, back }) {
  let rules = [], editing = null, editIndex = -1, samples = [];

  async function load() {
    head('管理', '分類規則', '所有上傳的檔案都可以依條件自動放到對應的 OneDrive 資料夾');
    view.innerHTML = '<p class="blank">讀取中…</p>';
    rules = (await call('rules')).rules || [];
    if (!isAlive()) return;
    const draft = sessionStorage.getItem('od_rule_draft');
    if (draft) { sessionStorage.removeItem('od_rule_draft'); try { editing = JSON.parse(draft); editIndex = -1; } catch {} }
    render();
  }
  async function save(next, note) {
    const status = view.querySelector('#rStatus');
    status.textContent = '儲存中…'; status.className = 'status';
    try { rules = (await call('rules', 'PUT', { rules: next })).rules; status.textContent = note || '已儲存'; render(); view.querySelector('#rStatus').textContent = '✓ ' + (note || '已儲存'); return true; }
    catch (e) { status.textContent = '儲存失敗：' + e.message; status.className = 'status error'; return false; }
  }

  const chips = r => r.conds.map((c, i) => {
    const f = FIELDS[c.field], joiner = i ? (r.match === 'any' ? '或 ' : '且 ') : '';
    const label = c.field === 'size' ? '大小' : f?.label || c.field;
    return `<span class="cond${FILE_FIELDS.includes(c.field) ? ' t' : ''}">${joiner}${esc(label)}${c.field === 'attachments' ? '：' + esc(f.ops[c.op]) : esc(f?.ops[c.op] || '') + ' <b>' + esc(c.value) + (c.field === 'size' ? ' MB' : '') + '</b>'}</span>`;
  }).join('');
  function render() {
    view.innerHTML = `<div class="card"><div class="sec-head"><div><h2>上傳分類規則</h2><p class="muted"><b>所有上傳的檔案</b>都由上往下比對，<b>符合第一條就套用</b>；都不符合就照「類型／月份」放（例如 <code>試算表/2026-12</code>），郵件放 <code>${UNSORTED}</code>。用 ↑ ↓ 調整順序。</p></div>
      <div class="row-buttons"><button type="button" class="btn" id="rBack">↩ 回上傳頁</button><button type="button" class="btn btn-primary" id="rAdd">＋ 新增規則</button></div></div>
      <p id="rStatus" class="status" role="status"></p>
      <div class="table-wrap"><table class="rules" style="margin-top:8px"><thead><tr><th style="width:64px">順序</th><th>規則名稱</th><th>條件</th><th></th><th>放到資料夾</th><th>啟用</th><th></th></tr></thead><tbody>
      ${rules.map((r, i) => `<tr class="${r.enabled === false ? 'ignored' : ''}"><td class="nowrap"><button type="button" class="btn btn-xs" data-up="${i}" ${i ? '' : 'disabled'} aria-label="往上">↑</button><button type="button" class="btn btn-xs" data-down="${i}" ${i < rules.length - 1 ? '' : 'disabled'} aria-label="往下">↓</button></td>
        <td><b>${esc(r.name)}</b>${isMailRule(r) ? '<span class="badge badge-sm rtag">郵件</span>' : '<span class="badge badge-sm badge-info rtag">所有檔案</span>'}</td><td>${chips(r)}</td><td class="arrow">→</td><td><code>${esc(r.folder)}</code></td>
        <td><input type="checkbox" role="switch" class="switch" aria-label="啟用 ${esc(r.name)}" data-toggle="${i}" ${r.enabled === false ? '' : 'checked'}></td>
        <td class="nowrap"><a href="#" data-edit="${i}">編輯</a> · <a href="#" data-del="${i}" class="danger-text">刪除</a></td></tr>`).join('')}
      <tr><td></td><td class="muted">（都不符合）</td><td class="muted">—</td><td class="arrow">→</td><td><code>{類型}/{年-月}</code><span class="why">郵件放 ${UNSORTED}</span></td><td></td><td></td></tr>
      </tbody></table></div>
      <p class="muted" style="margin-top:12px"><span class="cond t">藍色</span>是每種檔案都能用的條件（檔名、類型、副檔名、大小）；<span class="cond">灰色</span>是只對 Outlook 郵件（.msg）有效的條件（寄件者、收件者、主旨、內文、附件）。一格可以填多個值，用逗號分開（符合其中一個就算）。資料夾可以放在上傳資料夾底下任何地方，可以用 ${PLACEHOLDERS.map(p => `<code>${p}</code>`).join('、')} 自動帶入（郵件的年月依寄出時間，其他檔案依上傳時間）。</p></div>
      ${editing ? editorHtml() : ''}
      <div class="card" style="margin-top:16px"><div class="sec-head"><div><h2>試跑</h2><p class="muted">選幾個檔案（任何類型，郵件請選 .msg），看看會被分到哪裡。只在你的瀏覽器裡比對，不會上傳。${editing ? '編輯中的規則會一起比對。' : ''}</p></div>
        <label class="btn">選擇檔案<input type="file" multiple id="rSample" hidden></label></div><div id="rSampleOut"></div></div>`;
    bind(); drawSamples();
  }
  function editorHtml() {
    const r = editing;
    return `<div class="card" style="margin-top:16px" id="rEditor"><h2>${editIndex < 0 ? '新增規則' : '編輯規則：' + esc(rules[editIndex]?.name)}</h2>
      <div class="frm"><label for="eName">規則名稱</label><input id="eName" maxlength="60" value="${esc(r.name)}" placeholder="例如 外送平台對帳">
      <label for="eMatch">符合</label><select id="eMatch"><option value="all" ${r.match === 'all' ? 'selected' : ''}>全部條件（且）</option><option value="any" ${r.match === 'any' ? 'selected' : ''}>任一條件（或）</option></select></div>
      <p class="muted" style="margin:14px 0 8px">條件</p><div id="eConds">${r.conds.map(condRow).join('')}</div>
      <button type="button" class="btn" id="eAddCond" ${r.conds.length >= 10 ? 'disabled' : ''}>＋ 加條件</button>
      <div class="frm"><label for="eFolder">放到資料夾</label><input id="eFolder" maxlength="300" value="${esc(r.folder)}" placeholder="例如 會計/發票/{年-月}、郵件/外送對帳/{年-月}"></div>
      <p class="form-error" id="eError" role="alert"></p>
      <div class="row-buttons" style="justify-content:flex-end"><button type="button" class="btn" id="eCancel">取消</button><button type="button" class="btn btn-primary" id="eSave">儲存規則</button></div></div>`;
  }
  function condRow(c, i) {
    const f = FIELDS[c.field] || FIELDS.subject;
    const opt = ([k, v]) => `<option value="${k}" ${k === c.field ? 'selected' : ''}>${v.label}</option>`;
    const entries = Object.entries(FIELDS);
    return `<div class="row3" data-cond="${i}"><select data-k="field" aria-label="欄位"><optgroup label="所有檔案">${entries.filter(([k]) => FILE_FIELDS.includes(k)).map(opt).join('')}</optgroup><optgroup label="只有郵件（.msg）">${entries.filter(([k]) => !FILE_FIELDS.includes(k)).map(opt).join('')}</optgroup></select>
      <select data-k="op" aria-label="比對方式">${Object.entries(f.ops).map(([k, v]) => `<option value="${k}" ${k === c.op ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input data-k="value" maxlength="200" value="${esc(c.value)}" ${c.field === 'size' ? 'type="number" min="0" step="0.1" inputmode="decimal"' : ''} ${c.field === 'attachments' ? 'disabled placeholder="—"' : `placeholder="${PLACE[c.field] || (c.op === 'domain' ? PLACE.domain : '例如 盤點, 庫存')}"`} aria-label="值">
      <button type="button" class="btn" data-rm="${i}" aria-label="刪除條件" ${editing.conds.length < 2 ? 'disabled' : ''}>✕</button></div>`;
  }
  // 從表單讀回編輯中的規則。
  function readEditor() {
    if (!editing || !view.querySelector('#rEditor')) return editing;
    editing.name = view.querySelector('#eName').value; editing.match = view.querySelector('#eMatch').value; editing.folder = view.querySelector('#eFolder').value;
    editing.conds = [...view.querySelectorAll('[data-cond]')].map(row => ({ field: row.querySelector('[data-k=field]').value, op: row.querySelector('[data-k=op]').value, value: row.querySelector('[data-k=value]').value }));
    return editing;
  }
  function checkRule(r) {
    if (!r.name.trim()) return '請填規則名稱';
    if (r.conds.some(c => c.field !== 'attachments' && !c.value.trim())) return '每個條件都要填值';
    if (r.conds.some(c => c.field === 'size' && !(Number(c.value) >= 0))) return '大小請填數字（MB）';
    return badFolder(r.folder);
  }
  function bind() {
    const $ = s => view.querySelector(s);
    $('#rBack').onclick = () => back();
    $('#rAdd').onclick = () => { editing = blankRule(); editIndex = -1; render(); $('#eName')?.focus(); };
    view.querySelector('tbody').addEventListener('click', async e => {
      const t = e.target.closest('[data-up],[data-down],[data-edit],[data-del]'); if (!t) return;
      e.preventDefault();
      const next = rules.map(r => ({ ...r }));
      if (t.dataset.up) { const i = +t.dataset.up; [next[i - 1], next[i]] = [next[i], next[i - 1]]; await save(next, '已調整順序'); }
      else if (t.dataset.down) { const i = +t.dataset.down; [next[i + 1], next[i]] = [next[i], next[i + 1]]; await save(next, '已調整順序'); }
      else if (t.dataset.edit) { editIndex = +t.dataset.edit; editing = structuredClone(rules[editIndex]); render(); $('#rEditor')?.scrollIntoView({ behavior: 'smooth' }); }
      else if (t.dataset.del && confirm(`刪除規則「${rules[+t.dataset.del].name}」？已上傳的郵件不會移動。`)) { next.splice(+t.dataset.del, 1); if (editIndex === +t.dataset.del) { editing = null; editIndex = -1; } await save(next, '已刪除'); }
    });
    view.querySelectorAll('[data-toggle]').forEach(box => box.addEventListener('change', () => { const next = rules.map(r => ({ ...r })); next[+box.dataset.toggle].enabled = box.checked; save(next, box.checked ? '已啟用' : '已停用'); }));
    $('#rSample').addEventListener('change', async e => {
      const files = [...e.target.files]; e.target.value = '';
      for (const f of files) samples.push(await fileContext(f));
      drawSamples();
    });
    if (!editing) return;
    const conds = $('#eConds');
    conds.addEventListener('change', e => { if (e.target.dataset.k === 'field') { readEditor(); const i = +e.target.closest('[data-cond]').dataset.cond; editing.conds[i].op = Object.keys(FIELDS[editing.conds[i].field].ops)[0]; if (editing.conds[i].field === 'attachments') editing.conds[i].value = ''; conds.innerHTML = editing.conds.map(condRow).join(''); } drawSamples(); });
    conds.addEventListener('input', () => drawSamples());
    conds.addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (!b) return; readEditor(); editing.conds.splice(+b.dataset.rm, 1); render(); });
    $('#eAddCond').onclick = () => { readEditor(); editing.conds.push({ field: 'name', op: 'contains', value: '' }); render(); };
    for (const id of ['#eName', '#eMatch', '#eFolder']) $(id).addEventListener('input', () => drawSamples());
    $('#eCancel').onclick = () => { editing = null; editIndex = -1; render(); };
    $('#eSave').onclick = async () => {
      const r = readEditor(), problem = checkRule(r);
      if (problem) { $('#eError').textContent = problem; return; }
      const clean = { ...r, name: r.name.trim(), folder: r.folder.split('/').map(s => s.trim()).filter(Boolean).join('/'), conds: r.conds.map(c => ({ ...c, value: c.field === 'attachments' ? '' : c.value.trim() })) };
      const next = rules.map(x => ({ ...x }));
      if (editIndex < 0) next.push(clean); else next[editIndex] = clean;
      const wasNew = editIndex < 0, keep = editing;
      editing = null; editIndex = -1;
      if (!await save(next, wasNew ? '已新增規則' : '已更新規則')) { editing = keep; render(); }
    };
  }
  function drawSamples() {
    const box = view.querySelector('#rSampleOut'); if (!box) return;
    if (!samples.length) { box.innerHTML = ''; return; }
    const draft = editing ? readEditor() : null;
    box.innerHTML = `<div class="table-wrap"><table style="margin-top:10px"><thead><tr><th>檔案</th><th>內容</th><th>目前規則會分到</th>${draft ? '<th>編輯中的規則</th>' : ''}</tr></thead><tbody>${samples.map(s => {
      const c = classify(rules, s);
      const d = draft ? (ruleMatch({ ...draft, enabled: true }, s) ? `<span class="badge badge-success">✓ 符合</span> → <code>${esc(fillFolder(draft.folder, s))}</code>` : '<span class="muted">不符合</span>') : '';
      const about = s.msg ? `<small>${esc(s.msg.from?.name || s.msg.from?.email || '（未知寄件者）')}</small><br>${esc(s.msg.subject)}` : `${esc(s.type)} · ${size(s.size)}${s.parseError ? '<span class="why status error">郵件無法解析，只比對檔案條件</span>' : ''}`;
      return `<tr><td>${esc(s.name)}</td><td>${about}</td><td><span class="badge ${c.rule ? '' : 'badge-warning'}">${esc(c.folder)}</span>${c.rule ? `<span class="why">規則「${esc(c.rule)}」</span>` : ''}</td>${draft ? `<td>${d}</td>` : ''}</tr>`;
    }).join('')}</tbody></table></div><p class="muted" style="margin-top:8px"><a href="#" id="rClear">清除試跑清單</a></p>`;
    box.querySelector('#rClear').onclick = e => { e.preventDefault(); samples = []; drawSamples(); };
  }
  return { show: load };
}
export { describe };
