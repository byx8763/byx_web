/* 郵件分類規則（管理員）：新增、編輯、排序、停用；每次修改直接存到 Azure 後端。
   試跑：選幾封 .msg，看會被哪條規則分到哪裡（只在瀏覽器裡比對，不會上傳）。 */
import { FIELDS, PLACEHOLDERS, UNSORTED, classify, describe, ruleMatch, fillFolder } from './msg-rules.mjs?v=20261215b';
import { parseMsgBytes } from './msg-view.mjs?v=20261215b';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const blankRule = () => ({ name: '', enabled: true, match: 'all', conds: [{ field: 'subject', op: 'contains', value: '' }], folder: '郵件/' });

export function createRulesPage({ call, view, head, isAlive, back }) {
  let rules = [], editing = null, editIndex = -1, samples = [];

  async function load() {
    head('管理', '郵件分類規則', '上傳 Outlook 郵件（.msg）時，依這裡的條件自動放到對應的 OneDrive 資料夾');
    view.innerHTML = '<p class="empty">讀取中…</p>';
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
    return `<span class="cond">${joiner}${esc(f?.label || c.field)}${c.field === 'attachments' ? '：' + esc(f.ops[c.op]) : esc(f?.ops[c.op] || '') + ' <b>' + esc(c.value) + '</b>'}</span>`;
  }).join('');
  function render() {
    view.innerHTML = `<div class="card"><div class="sec-head"><div><h2>郵件（.msg）分類規則</h2><p class="muted">上傳 .msg 時由上往下比對，<b>符合第一條就套用</b>；都不符合的放到 <code>${UNSORTED}</code>，之後可以在預覽裡手動移動。用 ↑ ↓ 調整順序。</p></div>
      <div class="row-buttons"><button type="button" class="secondary" id="rBack">↩ 回上傳頁</button><button type="button" id="rAdd">＋ 新增規則</button></div></div>
      <p id="rStatus" class="status" role="status"></p>
      <div class="table-wrap"><table class="rules" style="margin-top:8px"><thead><tr><th style="width:64px">順序</th><th>規則名稱</th><th>條件</th><th></th><th>放到資料夾</th><th>啟用</th><th></th></tr></thead><tbody>
      ${rules.map((r, i) => `<tr class="${r.enabled === false ? 'ignored' : ''}"><td class="nowrap"><button type="button" class="mini" data-up="${i}" ${i ? '' : 'disabled'} aria-label="往上">↑</button><button type="button" class="mini" data-down="${i}" ${i < rules.length - 1 ? '' : 'disabled'} aria-label="往下">↓</button></td>
        <td><b>${esc(r.name)}</b></td><td>${chips(r)}</td><td class="arrow">→</td><td><code>${esc(r.folder)}</code></td>
        <td><label class="switch"><input type="checkbox" data-toggle="${i}" ${r.enabled === false ? '' : 'checked'}><span></span></label></td>
        <td class="nowrap"><a href="#" data-edit="${i}">編輯</a> · <a href="#" data-del="${i}" class="danger-text">刪除</a></td></tr>`).join('')}
      <tr><td></td><td class="muted">（都不符合）</td><td class="muted">—</td><td class="arrow">→</td><td><code>${UNSORTED}</code></td><td></td><td></td></tr>
      </tbody></table></div>
      <p class="muted" style="margin-top:12px">一格可以填多個值，用逗號分開（符合其中一個就算）。資料夾一定要在「郵件」底下，可以用 ${PLACEHOLDERS.map(p => `<code>${p}</code>`).join('、')} 自動帶入（年月依郵件寄出時間）。</p></div>
      ${editing ? editorHtml() : ''}
      <div class="card" style="margin-top:16px"><div class="sec-head"><div><h2>🔍 試跑</h2><p class="muted">選幾封 .msg，看看會被分到哪裡。只在你的瀏覽器裡比對，不會上傳。${editing ? '編輯中的規則會一起比對。' : ''}</p></div>
        <label class="button secondary">選擇 .msg 檔<input type="file" accept=".msg" multiple id="rSample" hidden></label></div><div id="rSampleOut"></div></div>`;
    bind(); drawSamples();
  }
  function editorHtml() {
    const r = editing;
    return `<div class="card" style="margin-top:16px" id="rEditor"><h2>${editIndex < 0 ? '新增規則' : '編輯規則：' + esc(rules[editIndex]?.name)}</h2>
      <div class="form"><label for="eName">規則名稱</label><input id="eName" maxlength="60" value="${esc(r.name)}" placeholder="例如 外送平台對帳">
      <label for="eMatch">符合</label><select id="eMatch"><option value="all" ${r.match === 'all' ? 'selected' : ''}>全部條件（且）</option><option value="any" ${r.match === 'any' ? 'selected' : ''}>任一條件（或）</option></select></div>
      <p class="muted" style="margin:14px 0 8px">條件</p><div id="eConds">${r.conds.map(condRow).join('')}</div>
      <button type="button" class="secondary" id="eAddCond" ${r.conds.length >= 10 ? 'disabled' : ''}>＋ 加條件</button>
      <div class="form"><label for="eFolder">放到資料夾</label><input id="eFolder" maxlength="300" value="${esc(r.folder)}" placeholder="郵件/外送對帳/{年-月}"></div>
      <p class="form-error" id="eError" role="alert"></p>
      <div class="row-buttons" style="justify-content:flex-end"><button type="button" class="secondary" id="eCancel">取消</button><button type="button" id="eSave">儲存規則</button></div></div>`;
  }
  function condRow(c, i) {
    const f = FIELDS[c.field] || FIELDS.subject;
    return `<div class="row3" data-cond="${i}"><select data-k="field" aria-label="欄位">${Object.entries(FIELDS).map(([k, v]) => `<option value="${k}" ${k === c.field ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
      <select data-k="op" aria-label="比對方式">${Object.entries(f.ops).map(([k, v]) => `<option value="${k}" ${k === c.op ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input data-k="value" maxlength="200" value="${esc(c.value)}" ${c.field === 'attachments' ? 'disabled placeholder="—"' : `placeholder="${c.field === 'attachmentType' ? '例如 xlsx, pdf' : c.op === 'domain' ? '例如 example.com' : '例如 盤點, 庫存'}"`} aria-label="值">
      <button type="button" class="secondary" data-rm="${i}" aria-label="刪除條件" ${editing.conds.length < 2 ? 'disabled' : ''}>✕</button></div>`;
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
    const folder = r.folder.split('/').map(s => s.trim()).filter(Boolean);
    if (folder[0] !== '郵件' || folder.length < 2) return '資料夾要在「郵件」底下，例如 郵件/外送對帳/{年-月}';
    if (folder.some(p => /["*:<>?\\|]/.test(p.replace(/\{[^}]+\}/g, '')))) return '資料夾名稱不能有 " * : < > ? \\ | 這些符號';
    return '';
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
      for (const f of files) { try { samples.push({ name: f.name, msg: await parseMsgBytes(await f.arrayBuffer()) }); } catch (err) { samples.push({ name: f.name, error: err.message }); } }
      drawSamples();
    });
    if (!editing) return;
    const conds = $('#eConds');
    conds.addEventListener('change', e => { if (e.target.dataset.k === 'field') { readEditor(); const i = +e.target.closest('[data-cond]').dataset.cond; editing.conds[i].op = Object.keys(FIELDS[editing.conds[i].field].ops)[0]; if (editing.conds[i].field === 'attachments') editing.conds[i].value = ''; conds.innerHTML = editing.conds.map(condRow).join(''); } drawSamples(); });
    conds.addEventListener('input', () => drawSamples());
    conds.addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (!b) return; readEditor(); editing.conds.splice(+b.dataset.rm, 1); render(); });
    $('#eAddCond').onclick = () => { readEditor(); editing.conds.push({ field: 'subject', op: 'contains', value: '' }); render(); };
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
    box.innerHTML = `<div class="table-wrap"><table style="margin-top:10px"><thead><tr><th>郵件</th><th>寄件者／主旨</th><th>目前規則會分到</th>${draft ? '<th>編輯中的規則</th>' : ''}</tr></thead><tbody>${samples.map(s => {
      if (s.error) return `<tr><td>${esc(s.name)}</td><td colspan="${draft ? 3 : 2}" class="status error">無法解析：${esc(s.error)}</td></tr>`;
      const c = classify(rules, s.msg);
      const d = draft ? (ruleMatch({ ...draft, enabled: true }, s.msg) ? `<span class="tag">✓ 符合</span> → <code>${esc(fillFolder(draft.folder, s.msg))}</code>` : '<span class="muted">不符合</span>') : '';
      return `<tr><td>${esc(s.name)}</td><td><small>${esc(s.msg.from.name || s.msg.from.email || '（未知寄件者）')}</small><br>${esc(s.msg.subject)}</td><td><span class="tag ${c.rule ? 'cat' : 'warn'}">📁 ${esc(c.folder)}</span>${c.rule ? `<span class="why">規則「${esc(c.rule)}」</span>` : ''}</td>${draft ? `<td>${d}</td>` : ''}</tr>`;
    }).join('')}</tbody></table></div><p class="muted" style="margin-top:8px"><a href="#" id="rClear">清除試跑清單</a></p>`;
    box.querySelector('#rClear').onclick = e => { e.preventDefault(); samples = []; drawSamples(); };
  }
  return { show: load };
}
export { describe };
