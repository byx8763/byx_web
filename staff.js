/* 員工資料管理：職級、訓練與體檢在同一頁（資料是 app.js 的 employees 陣列）。
   帳號只有 staff 或 health 其中一個權限時，只顯示、儲存、匯出那一部分的欄位。
   勾選訓練即儲存；組長以上未完成 LAS、任何人未完成迎新簡介會標紅提醒並列入主畫面待處理。 */
const STAFF_RANKS = ['服務員','訓練員','組長','襄理','副理','餐廳經理'];
const STAFF_TRAININGS = [['orientation','迎新簡介'],['boh','BOH廚房'],['moh','MOH總配'],['foh','FOH櫃台'],['las','LAS'],['food_safety','食安複訓'],['delivery','外送']];
const LEADER_RANKS = ['組長','襄理','副理','餐廳經理'];
let staffRank = 'all', staffMissing = '', dueFilter = 'all';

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
// 目前篩選條件下的員工；畫面和匯出共用。
function visibleStaff() {
  const term = $('staffSearch').value.trim().toLowerCase(), train = hasPermission('staff'), health = hasPermission('health');
  return employees.filter(e => {
    if (!inStoreFilter(e) || !(e.name + ' ' + e.employee_number).toLowerCase().includes(term)) return false;
    if (train && ((staffRank !== 'all' && rankOf(e) !== staffRank) || (staffMissing && trainingsOf(e).includes(staffMissing)))) return false;
    if (!health || dueFilter === 'all') return true;
    if (dueFilter === 'missing') return missingInfo(e).length > 0;
    if (dueFilter === 'foreign') return !!e.is_foreign;
    if (dueFilter === 'permit') return permitsDue(e).length > 0;
    const {labor, food} = examsFor(e); return overallState(labor, food) === dueFilter;
  });
}
// 從主畫面的體檢卡片或待處理進來：清掉其他篩選，人數才會和卡片一致。
function showStaffByDue(value) {
  dueFilter = value; staffRank = 'all'; staffMissing = ''; storeFilter = '';
  $('staffSearch').value = ''; $('staffDue').value = value; $('staffMissing').value = '';
  document.querySelectorAll('[data-store-filter-select]').forEach(s => { s.value = ''; });
  renderStaff();
}
function renderStaff() {
  if (!$('staffPage')) return;
  const train = hasPermission('staff'), health = hasPermission('health');
  const newMiss = employees.filter(e => requiredMissing(e).includes('orientation'));
  const lasMiss = employees.filter(e => requiredMissing(e).includes('las'));
  const states = employees.map(e => { const {labor, food} = examsFor(e); return overallState(labor, food); });
  $('staffTotal').textContent = employees.length;
  $('staffLeaders').textContent = employees.filter(e => LEADER_RANKS.includes(rankOf(e))).length;
  $('staffOverdue').textContent = states.filter(s => s === 'overdue').length; $('staffSoon').textContent = states.filter(s => s === 'soon').length;
  $('staffNewMiss').textContent = newMiss.length; $('staffLasMiss').textContent = lasMiss.length;
  $('staffFoodMiss').textContent = employees.filter(e => !trainingsOf(e).includes('food_safety')).length;

  const counts = Object.fromEntries(STAFF_RANKS.map(r => [r, employees.filter(e => rankOf(e) === r).length]));
  if (staffRank !== 'all' && !counts[staffRank]) staffRank = 'all';
  $('staffChips').innerHTML = `<button type="button" class="chip" data-rank="all" aria-pressed="${staffRank==='all'}">全部 <span>${employees.length}</span></button>` +
    STAFF_RANKS.filter(r => counts[r]).map(r => `<button type="button" class="chip" data-rank="${r}" aria-pressed="${staffRank===r}">${r} <span>${counts[r]}</span></button>`).join('');

  const line = (text, list, withRank) => `<p><svg class="i" aria-hidden="true"><use href="#i-bell"/></svg><span>${text}，尚未完成：<b>${list.map(e => escapeText(e.name) + (withRank ? `（${rankOf(e)}）` : '')).join('、')}</b></span></p>`;
  $('staffWarn').innerHTML = (newMiss.length ? line('全員必須完成迎新簡介', newMiss, false) : '') + (lasMiss.length ? line('組長以上必須完成 LAS', lasMiss, true) : '');
  $('staffWarn').hidden = !train || !(newMiss.length + lasMiss.length);
  const infoMiss = health ? employees.map(e => ({e, miss: missingInfo(e)})).filter(x => x.miss.length) : [];
  $('staffInfoWarn').innerHTML = infoMiss.length ? `<p><svg class="i" aria-hidden="true"><use href="#i-bell"/></svg><span>${infoMiss.length} 位員工有資料還沒填：<b>${infoMiss.slice(0, 5).map(({e, miss}) => `${escapeText(e.name)}（${miss.join('、')}）`).join('、')}</b>${infoMiss.length > 5 ? ' 等' : ''}</span><button type="button" class="link" id="staffInfoShow">只看這些人</button></p>` : '';
  $('staffInfoWarn').hidden = !infoMiss.length;
  const permitDue = health ? employees.map(e => ({e, due: permitsDue(e)})).filter(x => x.due.length) : [];
  const permitOver = permitDue.some(x => x.due.some(p => p.state === 'overdue'));
  $('staffPermitWarn').className = 'staff-warn action' + (permitOver ? '' : ' soft');
  $('staffPermitWarn').innerHTML = permitDue.length ? `<p><svg class="i" aria-hidden="true"><use href="#i-bell"/></svg><span>${permitDue.length} 位外籍勞工的證件要處理：<b>${permitDue.slice(0, 5).map(({e, due}) => `${escapeText(e.name)}（${due.map(p => p.name + p.label).join('、')}）`).join('、')}</b>${permitDue.length > 5 ? ' 等' : ''}</span><button type="button" class="link" id="staffPermitShow">只看這些人</button></p>` : '';
  $('staffPermitWarn').hidden = !permitDue.length;
  const showPermits = health && employees.some(e => e.is_foreign);

  $('staffHead').innerHTML = '<th>員工</th>' + (train ? '<th>職級</th>' : '') + (health ? '<th>生日</th><th>勞工體檢<small>體檢日／到期日</small></th><th>供膳體檢<small>體檢日／到期日</small></th>' : '') + (showPermits ? '<th>外籍證件<small>工作證／居留證</small></th>' : '') +
    (train ? STAFF_TRAININGS.map(([code, label]) =>
      `<th class="tc">${label}<small>${code==='orientation' ? '全員必修' : code==='las' ? '組長以上' : `${employees.filter(e => trainingsOf(e).includes(code)).length}/${employees.length}`}</small></th>`).join('') : '') + '<th>最後變更</th><th>員工異動</th><th>操作</th>';

  const visible = visibleStaff();
  const rankTag = e => `<span class="rank r${STAFF_RANKS.indexOf(rankOf(e))}">${rankOf(e)}</span>`;
  const tick = (e, code, label) => `<input type="checkbox" class="tick" data-staff="${escapeText(e.id)}" data-code="${code}" aria-label="${escapeText(e.name)} ${label}"${trainingsOf(e).includes(code) ? ' checked' : ''}>`;
  const sub = e => `${escapeText(e.employee_number)}${storeLabel(e)}`;
  const permit = p => `${p.name} ${p.date ? escapeText(p.date) : ''}<span class="status ${p.state}">${p.label}</span>`;
  const exam = (date, x) => date ? `${escapeText(date)}${x.text ? `<small>至 ${x.text}</small>` : '<br>'}<span class="status ${x.state}">${x.label}</span>` : '<span class="muted">未填寫</span>';
  const ageText = e => currentAge(e) === null ? '年齡未填' : `${currentAge(e)} 歲`;
  const editButton = e => `<button type="button" class="link" data-staff-edit="${escapeText(e.id)}">編輯</button>`;
  const moveButtons = e => `<button type="button" class="link" data-staff-transfer="${escapeText(e.id)}">調動</button>${health ? `<button type="button" class="link delete" data-staff-leave="${escapeText(e.id)}">離職</button>` : ''}`;
  const saved = e => `<span class="saved" data-saved="${escapeText(e.id)}" role="status"></span>`;
  const list = visible.map(e => ({e, miss: train ? requiredMissing(e) : [], up: formatUpdated(e.updated_at), ...examsFor(e)}));
  $('staffRows').innerHTML = list.map(({e, miss, up, labor, food}) =>
    `<tr><td><strong>${escapeText(e.name)}</strong><small>${sub(e)}</small></td>` + (train ? `<td>${rankTag(e)}</td>` : '') +
      (health ? `<td class="exam" data-sort-value="${escapeText(e.birthday || '')}">${e.birthday ? escapeText(e.birthday) : '<span class="muted">未填寫</span>'}<small>${ageText(e)}</small></td><td class="exam" data-sort-value="${escapeText(e.labor_exam_date || '')}">${exam(e.labor_exam_date, labor)}</td><td class="exam" data-sort-value="${escapeText(e.food_exam_date || '')}">${exam(e.food_exam_date, food)}</td>` : '') +
      (showPermits ? `<td class="exam permits" data-sort-value="${permitsOf(e).map(p => p.date).filter(Boolean).sort()[0] || ''}">${permitsOf(e).map(p => `<div>${permit(p)}</div>`).join('') || '<span class="muted">—</span>'}</td>` : '') +
      (train ? STAFF_TRAININGS.map(([code, label]) => `<td class="tc${miss.includes(code) ? ' need' : ''}">${tick(e, code, label)}${miss.includes(code) ? '<span class="need-t">需完成</span>' : ''}</td>`).join('') : '') +
      `<td class="upd">${up.date}<small>${up.time}</small></td><td class="moves">${moveButtons(e)}</td><td>${editButton(e)}${saved(e)}</td></tr>`).join('');
  $('staffCards').innerHTML = list.map(({e, miss, up, labor, food}) =>
    `<article class="staff-card"><div class="staff-card-head"><div><strong>${escapeText(e.name)}</strong><small>${sub(e)}</small></div><div class="staff-tags">${train ? rankTag(e) : ''}${miss.map(c => `<span class="status overdue">${trainingLabel(c)}未完成</span>`).join('')}</div></div>` +
      (health ? `<div class="staff-exams"><div class="staff-birthday"><b>生日</b>${e.birthday ? escapeText(e.birthday) : '<span class="muted">未填寫</span>'} · ${ageText(e)}</div><div><b>勞工體檢</b>${exam(e.labor_exam_date, labor)}</div><div><b>供膳體檢</b>${exam(e.food_exam_date, food)}</div>${permitsOf(e).map(p => `<div><b>${p.name}效期</b>${p.date ? escapeText(p.date) + '<br>' : ''}<span class="status ${p.state}">${p.label}</span></div>`).join('')}</div>` : '') +
      (train ? `<div class="train-grid">${STAFF_TRAININGS.map(([code, label]) => `<label class="${miss.includes(code) ? 'need' : ''}">${tick(e, code, label)}${label}</label>`).join('')}</div>` : '') +
      `<div class="staff-card-foot"><small>最後變更 ${up.date} ${up.time}</small>${saved(e)}${moveButtons(e)}${editButton(e)}</div></article>`).join('');
  $('staffEmpty').hidden = visible.length > 0; $('staffExport').disabled = !visible.length;
}

/* ---------- 匯出（目前篩選出來的員工） ---------- */
function staffExportRows(list) {
  const train = hasPermission('staff'), health = hasPermission('health');
  const head = ['員工編號','姓名','店號','所屬店', ...(train ? ['職級'] : []),
    ...(health ? ['生日','年齡','勞工體檢日期','勞工體檢到期日','勞工體檢狀態','供膳體檢日期','供膳體檢到期日','供膳體檢狀態','外籍勞工','工作證效期','工作證狀態','居留證效期','居留證狀態'] : []),
    ...(train ? STAFF_TRAININGS.map(([, label]) => label) : []), '最後變更'];
  const exam = (date, x) => date ? [date, x.text, x.label] : ['', '', '未填寫'];
  return [head, ...list.map(e => {
    const {age, labor, food} = examsFor(e), up = formatUpdated(e.updated_at);
    return [e.employee_number, e.name, e.store_code || '', e.store_code ? window.StoreDirectory?.shortName(e.store_code) || '' : '未分店', ...(train ? [rankOf(e)] : []),
      ...(health ? [e.birthday || '', age, ...exam(e.labor_exam_date, labor), ...exam(e.food_exam_date, food), e.is_foreign ? '是' : '否', ...(e.is_foreign ? permitsOf(e).flatMap(p => [p.date, p.label]) : ['', '', '', ''])] : []),
      ...(train ? STAFF_TRAININGS.map(([code]) => trainingsOf(e).includes(code) ? '已完成' : '未完成') : []), up.time ? `${up.date} ${up.time}` : ''];
  })];
}
$('staffExport').addEventListener('click', () => {
  // 開頭是 = + - @ 的內容加單引號，避免 Excel 當成公式執行。
  const cell = v => '"' + String(v ?? '').replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""') + '"';
  const text = '\ufeff' + staffExportRows(visibleStaff()).map(row => row.map(cell).join(',')).join('\r\n');
  const now = new Date(), url = URL.createObjectURL(new Blob([text], {type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a'); link.href = url;
  link.download = `員工資料_${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}.csv`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});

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
$('staffDue').addEventListener('change', event => { dueFilter = event.target.value; renderStaff(); });
$('staffMissing').addEventListener('change', event => { staffMissing = event.target.value; renderStaff(); });
$('staffPermitWarn').addEventListener('click', event => { if (event.target.closest('#staffPermitShow')) showStaffByDue('permit'); });
$('staffInfoWarn').addEventListener('click', event => { if (event.target.closest('#staffInfoShow')) showStaffByDue('missing'); });
$('staffChips').addEventListener('click', event => { const b = event.target.closest('[data-rank]'); if (!b) return; staffRank = b.dataset.rank; renderStaff(); });

/* ---------- 新增／編輯 ---------- */
$('staffRankInput').innerHTML = STAFF_RANKS.map(r => `<option value="${r}">${r}</option>`).join('');
$('staffTrainInput').innerHTML = STAFF_TRAININGS.map(([c, l]) => `<label><input type="checkbox" class="tick" name="training" value="${c}">${l}</label>`).join('');
function openStaffEditor(e) {
  const f = $('staffForm'), health = hasPermission('health'); f.reset(); $('staffFormError').textContent = '';
  $('staffId').value = e ? e.id : '';
  fillStoreSelect(f.elements.store_code, e ? e.store_code : (storeFilter && storeFilter !== 'none' ? storeFilter : null));
  $('staffFormTitle').textContent = e ? '編輯員工' : '新增員工';
  // 年齡只影響體檢期限：沒有體檢權限的帳號只在新增時填寫。
  const askAge = health || !e;
  $('staffAgeRow').hidden = !askAge; f.elements.birthday.max = localToday();
  if (e) {
    f.elements.name.value = e.name; f.elements.employee_number.value = e.employee_number; f.elements.rank.value = rankOf(e);
    f.elements.birthday.value = e.birthday || ''; f.elements.age.value = currentAge(e) ?? ''; f.elements.labor_exam_date.value = e.labor_exam_date || ''; f.elements.food_exam_date.value = e.food_exam_date || '';
    f.elements.is_foreign.checked = !!e.is_foreign; PERMITS.forEach(([field]) => { f.elements[field].value = e[field] || ''; });
    f.querySelectorAll('[name=training]').forEach(c => { c.checked = trainingsOf(e).includes(c.value); });
  }
  syncAge(); syncFormMissing(); $('staffEditor').showModal();
}
// 填了生日，年齡就由生日帶出，不能另外改。
function syncAge() {
  const {birthday, age} = $('staffForm').elements;
  if (birthday.value) age.value = Math.max(0, ageFromBirthday(birthday.value));
  age.readOnly = !!birthday.value;
}
$('staffForm').elements.birthday.addEventListener('input', syncAge);
// 生日／年齡、體檢日期和外籍證件效期沒填只提醒，不擋儲存。
function syncFormMissing() {
  const f = $('staffForm').elements, health = hasPermission('health'), foreign = health && f.is_foreign.checked;
  $('staffPermitRow').hidden = !foreign;
  const miss = [!$('staffAgeRow').hidden && !f.birthday.value && !f.age.value && '生日或年齡', health && !f.labor_exam_date.value && '勞工體檢日期', health && !f.food_exam_date.value && '供膳體檢日期', ...PERMITS.map(([field, name]) => foreign && !f[field].value && `${name}效期`)].filter(Boolean);
  const due = foreign ? permitsDue({is_foreign:true, ...Object.fromEntries(PERMITS.map(([field]) => [field, f[field].value]))}).filter(p => p.date).map(p => p.name + p.label) : [];
  $('staffFormMissing').textContent = (due.length ? `注意：${due.join('、')}。` : '') + (miss.length ? `還沒填：${miss.join('、')}。可以先儲存，之後再補。` : '');
}
$('staffForm').addEventListener('input', syncFormMissing);
document.addEventListener('click', event => {
  const b = event.target.closest('[data-staff-edit],[data-staff-transfer],[data-staff-leave]'); if (!b) return;
  const {staffEdit, staffTransfer, staffLeave} = b.dataset, id = staffEdit || staffTransfer || staffLeave;
  const e = employees.find(x => String(x.id) === id); if (!e) return;
  if (staffEdit) openStaffEditor(e); else if (staffTransfer) openTransfer(e); else staffLeaves(e);
});

/* ---------- 員工異動：離職（刪除資料）、調動（換所屬店，其餘資料不變） ---------- */
async function staffLeaves(e) {
  if (!confirm(`確定「${e.name}」（${e.employee_number}）離職？\n\n職級、訓練和體檢資料會直接刪除，無法復原。`)) return;
  notice('');
  try { await employeeStore.remove(e.id); await load(); notice(`${e.name} 已離職，資料已刪除。`); } catch (err) { notice('離職處理失敗：' + err.message); }
}
let transferring = null;
const storeText = code => code ? storeName(code) : '未分店';
// 管理員可調到任何店；一般帳號只能調到自己管理的店（資料庫也這樣限制）。
const transferStores = e => (me.is_admin ? window.StoreDirectory?.codes() || [] : me.stores || []).filter(code => code !== e.store_code);
function renderTransferStores() {
  const term = $('transferSearch').value.trim().toLowerCase(), select = $('transferStore'), before = select.value;
  const list = transferStores(transferring).filter(code => storeName(code).toLowerCase().includes(term));
  select.innerHTML = `<option value="">${list.length ? '請選擇門店' : '找不到符合的店'}</option>` + list.map(c => `<option value="${escapeText(c)}">${escapeText(storeName(c))}</option>`).join('');
  select.value = list.includes(before) ? before : list.length === 1 ? list[0] : '';
}
function openTransfer(e) {
  if (!transferStores(e).length) { notice('沒有其他可以調動的店。調到不是你管理的店，請聯絡管理員處理。'); window.scrollTo(0, 0); return; }
  transferring = e; $('transferForm').reset(); $('transferStore').innerHTML = ''; $('transferError').textContent = '';
  $('transferWho').textContent = `${e.name}（${e.employee_number}），目前在 ${storeText(e.store_code)}`;
  renderTransferStores(); $('transferDialog').showModal();
}
$('transferSearch').addEventListener('input', renderTransferStores);
$('transferForm').addEventListener('input', () => { $('transferError').textContent = ''; });
$('transferClose').onclick = $('transferCancel').onclick = () => $('transferDialog').close();
$('transferForm').onsubmit = async event => {
  event.preventDefault();
  const e = transferring, to = $('transferStore').value;
  $('transferError').textContent = '';
  if (!to) { $('transferError').textContent = '請選擇要調動到哪間店。'; return; }
  if (!confirm(`確定將「${e.name}」（${e.employee_number}）調動？\n\n從：${storeText(e.store_code)}\n到：${storeText(to)}\n\n職級、訓練和體檢資料會一起移過去。`)) return;
  $('transferSubmit').disabled = true;
  try { await saveStaff(e.id, {store_code: to}); $('transferDialog').close(); await load(); notice(`${e.name} 已調動到 ${storeText(to)}。`); }
  catch (err) { $('transferError').textContent = '調動失敗：' + err.message; }
  finally { $('transferSubmit').disabled = false; }
};
$('staffClose').onclick = $('staffCancel').onclick = () => $('staffEditor').close();
$('staffForm').onsubmit = async event => {
  event.preventDefault(); notice('');
  const f = event.target, id = $('staffId').value, fail = message => { $('staffFormError').textContent = message; };
  fail('');
  // 只送出這個帳號有權限編輯的欄位，其他欄位維持資料庫原值。
  const row = {name: f.elements.name.value.trim(), employee_number: f.elements.employee_number.value.trim(), store_code: f.elements.store_code.value || null};
  if (hasPermission('staff')) Object.assign(row, {rank: f.elements.rank.value, trainings: [...f.querySelectorAll('[name=training]:checked')].map(c => c.value)});
  if (hasPermission('health')) Object.assign(row, {labor_exam_date: f.elements.labor_exam_date.value || null, food_exam_date: f.elements.food_exam_date.value || null,
    is_foreign: f.elements.is_foreign.checked, ...Object.fromEntries(PERMITS.map(([field]) => [field, f.elements.is_foreign.checked && f.elements[field].value || null]))});
  if (!$('staffAgeRow').hidden) Object.assign(row, {birthday: f.elements.birthday.value || null, ...ageFields(f.elements.age.value, f.elements.birthday.value)});
  if (!me.is_admin && !row.store_code) { fail('請選擇所屬店。'); return; }
  if (!row.name || !row.employee_number) { fail('姓名與員工編號不可空白。'); return; }
  try {
    if (id) await saveStaff(id, row); else await employeeStore.create(row);
    $('staffEditor').close(); await load();
  } catch (e) { fail('儲存失敗：' + e.message); }
};
