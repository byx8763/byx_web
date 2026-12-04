/* 員工資料管理：職級與訓練紀錄。與員工體檢共用 employees 同一份資料（app.js 的 employees 陣列）。
   勾選訓練即儲存；組長以上未完成 LAS、任何人未完成迎新簡介會標紅提醒並列入主畫面待處理。 */
const STAFF_RANKS = ['服務員','訓練員','組長','襄理','副理','餐廳經理'];
const STAFF_TRAININGS = [['orientation','迎新簡介'],['boh','BOH廚房'],['moh','MOH總配'],['foh','FOH櫃台'],['las','LAS'],['food_safety','食安複訓'],['delivery','外送']];
const LEADER_RANKS = ['組長','襄理','副理','餐廳經理'];
let staffRank = 'all', staffMissing = '';

const trainingsOf = e => Array.isArray(e.trainings) ? e.trainings : [];
const rankOf = e => STAFF_RANKS.includes(e.rank) ? e.rank : '服務員';
// 必修：全員迎新簡介；組長以上 LAS。
function requiredMissing(e) {
  const done = trainingsOf(e), missing = [];
  if (!done.includes('orientation')) missing.push('orientation');
  if (LEADER_RANKS.includes(rankOf(e)) && !done.includes('las')) missing.push('las');
  return missing;
}
const trainingLabel = code => (STAFF_TRAININGS.find(([c]) => c === code) || [code, code])[1];
function formatUpdated(value) {
  if (!value) return {date:'—', time:''};
  const d = new Date(value); if (Number.isNaN(d.getTime())) return {date:'—', time:''};
  return {date:`${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()}`, time:`${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`};
}

/* ---------- 儲存（依登入方式） ---------- */
async function saveStaff(id, patch) {
  if (authMode === 'azure') return api(`/employees/${encodeURIComponent(id)}`, 'PUT', patch);
  const {data, error} = await client.from('employees').update(patch).eq('id', id).select().single();
  if (error) throw friendlyDbError(error);
  return data;
}
function mergeEmployee(id, row) {
  const e = employees.find(x => String(x.id) === String(id)); if (!e) return;
  if (row && typeof row === 'object' && !Array.isArray(row)) Object.assign(e, row);
}

/* ---------- 畫面 ---------- */
function renderStaff() {
  if (!$('staffPage')) return;
  const term = $('staffSearch').value.trim().toLowerCase();
  const leaders = employees.filter(e => LEADER_RANKS.includes(rankOf(e))).length;
  const newMiss = employees.filter(e => requiredMissing(e).includes('orientation'));
  const lasMiss = employees.filter(e => requiredMissing(e).includes('las'));
  const foodMiss = employees.filter(e => !trainingsOf(e).includes('food_safety')).length;
  $('staffTotal').textContent = employees.length; $('staffLeaders').textContent = leaders;
  $('staffNewMiss').textContent = newMiss.length; $('staffLasMiss').textContent = lasMiss.length; $('staffFoodMiss').textContent = foodMiss;

  const counts = Object.fromEntries(STAFF_RANKS.map(r => [r, employees.filter(e => rankOf(e) === r).length]));
  if (staffRank !== 'all' && !counts[staffRank]) staffRank = 'all';
  $('staffChips').innerHTML = `<button type="button" class="chip" data-rank="all" aria-pressed="${staffRank==='all'}">全部 <span>${employees.length}</span></button>` +
    STAFF_RANKS.filter(r => counts[r]).map(r => `<button type="button" class="chip" data-rank="${r}" aria-pressed="${staffRank===r}">${r} <span>${counts[r]}</span></button>`).join('');

  const line = (text, list, withRank) => `<p><svg class="i" aria-hidden="true"><use href="#i-bell"/></svg><span>${text}，尚未完成：<b>${list.map(e => escapeText(e.name) + (withRank ? `（${rankOf(e)}）` : '')).join('、')}</b></span></p>`;
  $('staffWarn').innerHTML = (newMiss.length ? line('全員必須完成迎新簡介', newMiss, false) : '') + (lasMiss.length ? line('組長以上必須完成 LAS', lasMiss, true) : '');
  $('staffWarn').hidden = !(newMiss.length + lasMiss.length);

  $('staffHead').innerHTML = '<th>員工</th><th>職級</th>' + STAFF_TRAININGS.map(([code, label]) =>
    `<th class="tc">${label}<small>${code==='orientation' ? '全員必修' : code==='las' ? '組長以上必修' : `${employees.filter(e => trainingsOf(e).includes(code)).length}/${employees.length}`}</small></th>`).join('') + '<th>最後變更</th><th>操作</th>';

  const visible = employees.filter(e => inStoreFilter(e) && (staffRank === 'all' || rankOf(e) === staffRank) &&
    (!staffMissing || !trainingsOf(e).includes(staffMissing)) &&
    (e.name + ' ' + e.employee_number).toLowerCase().includes(term));
  const rankClass = e => `rank r${STAFF_RANKS.indexOf(rankOf(e))}`;
  const tick = (e, code, label) => `<input type="checkbox" class="tick" data-staff="${escapeText(e.id)}" data-code="${code}" aria-label="${escapeText(e.name)} ${label}"${trainingsOf(e).includes(code) ? ' checked' : ''}>`;
  $('staffRows').innerHTML = visible.map(e => {
    const miss = requiredMissing(e), up = formatUpdated(e.updated_at);
    return `<tr><td><strong>${escapeText(e.name)}</strong><small>${escapeText(e.employee_number)}${storeLabel(e)}</small></td><td><span class="${rankClass(e)}">${rankOf(e)}</span></td>` +
      STAFF_TRAININGS.map(([code, label]) => `<td class="tc${miss.includes(code) ? ' need' : ''}">${tick(e, code, label)}${miss.includes(code) ? '<span class="need-t">需完成</span>' : ''}</td>`).join('') +
      `<td class="upd">${up.date}<small>${up.time}</small></td><td><button type="button" class="link" data-staff-edit="${escapeText(e.id)}">編輯</button><span class="saved" data-saved="${escapeText(e.id)}" role="status"></span></td></tr>`;
  }).join('');
  $('staffCards').innerHTML = visible.map(e => {
    const miss = requiredMissing(e), up = formatUpdated(e.updated_at);
    return `<article class="staff-card"><div class="staff-card-head"><div><strong>${escapeText(e.name)}</strong><small>${escapeText(e.employee_number)}${storeLabel(e)}</small></div><div class="staff-tags"><span class="${rankClass(e)}">${rankOf(e)}</span>${miss.map(c => `<span class="status overdue">${trainingLabel(c)}未完成</span>`).join('')}</div></div>` +
      `<div class="train-grid">${STAFF_TRAININGS.map(([code, label]) => `<label class="${miss.includes(code) ? 'need' : ''}">${tick(e, code, label)}${label}</label>`).join('')}</div>` +
      `<div class="staff-card-foot"><small>最後變更 ${up.date} ${up.time}</small><span class="saved" data-saved="${escapeText(e.id)}" role="status"></span><button type="button" class="link" data-staff-edit="${escapeText(e.id)}">編輯</button></div></article>`;
  }).join('');
  $('staffEmpty').hidden = visible.length > 0;
}

// 主畫面「待處理」用：必修訓練未完成。
function trainingReminders() {
  const items = [];
  for (const e of employees) for (const code of requiredMissing(e)) items.push({e, code, label: trainingLabel(code), rule: code === 'las' ? `${rankOf(e)}・組長以上必修` : '全員必修'});
  return items;
}

/* ---------- 勾選即儲存 ---------- */
const savedTimers = {};
function flashSaved(id, text) {
  document.querySelectorAll(`[data-saved="${CSS.escape(String(id))}"]`).forEach(el => { el.textContent = text; });
  clearTimeout(savedTimers[id]); savedTimers[id] = setTimeout(() => document.querySelectorAll(`[data-saved="${CSS.escape(String(id))}"]`).forEach(el => { el.textContent = ''; }), 1800);
}
document.addEventListener('change', async event => {
  const box = event.target.closest('[data-staff][data-code]'); if (!box) return;
  const e = employees.find(x => String(x.id) === box.dataset.staff); if (!e) return;
  const before = trainingsOf(e).slice(), code = box.dataset.code;
  const next = box.checked ? [...new Set([...before, code])] : before.filter(c => c !== code);
  e.trainings = STAFF_TRAININGS.map(([c]) => c).filter(c => next.includes(c));
  renderStaff(); renderHome();
  try { mergeEmployee(e.id, await saveStaff(e.id, {trainings: e.trainings})); renderStaff(); renderHome(); flashSaved(e.id, '已儲存'); }
  catch (err) { e.trainings = before; renderStaff(); renderHome(); notice('儲存失敗：' + err.message); }
});

/* ---------- 篩選 ---------- */
$('staffSearch').addEventListener('input', renderStaff);
$('staffMissing').innerHTML = '<option value="">缺少訓練：不限</option>' + STAFF_TRAININGS.map(([c, l]) => `<option value="${c}">缺少：${l}</option>`).join('');
$('staffMissing').addEventListener('change', event => { staffMissing = event.target.value; renderStaff(); });
$('staffChips').addEventListener('click', event => { const b = event.target.closest('[data-rank]'); if (!b) return; staffRank = b.dataset.rank; renderStaff(); });

/* ---------- 新增／編輯 ---------- */
$('staffRankInput').innerHTML = STAFF_RANKS.map(r => `<option value="${r}">${r}</option>`).join('');
$('staffTrainInput').innerHTML = STAFF_TRAININGS.map(([c, l]) => `<label><input type="checkbox" class="tick" name="training" value="${c}">${l}</label>`).join('');
function openStaffEditor(e) {
  const f = $('staffForm'); f.reset();
  $('staffId').value = e ? e.id : '';
  fillStoreSelect(f.elements.store_code, e ? e.store_code : (storeFilter && storeFilter !== 'none' ? storeFilter : null));
  $('staffFormTitle').textContent = e ? '編輯員工' : '新增員工';
  $('staffAgeRow').hidden = !!e; f.elements.age.required = !e;
  $('staffFormHint').textContent = e ? '年齡與體檢日期請到「員工體檢」頁編輯。' : '體檢日期可之後到「員工體檢」頁補上。';
  if (e) {
    f.elements.name.value = e.name; f.elements.employee_number.value = e.employee_number; f.elements.rank.value = rankOf(e);
    f.querySelectorAll('[name=training]').forEach(c => { c.checked = trainingsOf(e).includes(c.value); });
  }
  $('staffEditor').showModal();
}
document.addEventListener('click', event => {
  const b = event.target.closest('[data-staff-edit]'); if (!b) return;
  const e = employees.find(x => String(x.id) === b.dataset.staffEdit); if (e) openStaffEditor(e);
});
$('staffClose').onclick = $('staffCancel').onclick = () => $('staffEditor').close();
$('staffForm').onsubmit = async event => {
  event.preventDefault(); notice('');
  const f = event.target, id = $('staffId').value;
  const row = {name: f.elements.name.value.trim(), employee_number: f.elements.employee_number.value.trim(), rank: f.elements.rank.value,
    trainings: [...f.querySelectorAll('[name=training]:checked')].map(c => c.value), store_code: f.elements.store_code.value || null};
  if (!me.is_admin && !row.store_code) { notice('請選擇所屬店。'); return; }
  if (!row.name || !row.employee_number) { notice('姓名與員工編號不可空白。'); return; }
  try {
    if (id) await saveStaff(id, row);
    else await employeeStore.create({...row, age_at_entry: Number(f.elements.age.value), age_entry_year: new Date().getFullYear()});
    $('staffEditor').close(); await load();
  } catch (e) { notice('儲存失敗：' + e.message); }
};
