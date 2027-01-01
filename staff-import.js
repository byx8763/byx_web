/* 批次匯入員工資料：讀 .xlsx 或 .csv → 逐列檢查 → 預覽 → 確認後才寫入。
   同一間店已有相同員工編號就更新（空白欄位維持原值），沒有就新增。檔案只在瀏覽器讀取，不會上傳。 */
(() => {
  const TRAIN_BY_LABEL = Object.fromEntries(STAFF_TRAININGS.map(([code, label]) => [label, code]));
  const COLUMNS = ['員工編號','姓名','店號','職級','生日','年齡','勞工體檢日期','供膳體檢日期', ...Object.keys(TRAIN_BY_LABEL),'外籍勞工','工作證效期','居留證效期'];
  const FIELD_LABELS = {name:'姓名', rank:'職級', birthday:'生日', age_at_entry:'年齡', labor_exam_date:'勞工體檢', food_exam_date:'供膳體檢', is_foreign:'外籍勞工', work_permit_expiry:'工作證效期', residence_permit_expiry:'居留證效期', trainings:'訓練'};
  const MAX_ROWS = 2000;
  let plan = [], running = false;

  /* ---------- 讀檔 ---------- */
  function parseCsv(text) {
    const rows = [[]]; let cell = '', quoted = false;
    const sep = text.split('\n', 1)[0].includes('\t') ? '\t' : ',';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) { if (ch !== '"') cell += ch; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else if (ch === '"' && !cell) quoted = true;
      else if (ch === sep) { rows.at(-1).push(cell); cell = ''; }
      else if (ch === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
      else if (ch !== '\r') cell += ch;
    }
    rows.at(-1).push(cell);
    return rows;
  }
  async function readRows(file) {
    const buffer = await file.arrayBuffer(), head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
    if (head[0] === 0x50 && head[1] === 0x4b) return (await import('./store-data/sheets.mjs')).readXlsx(buffer);
    if (!/\.(csv|txt)$/i.test(file.name)) throw new Error('只支援 .xlsx 或 .csv，請用 Excel 另存成 .xlsx。');
    // Excel 存的 CSV 可能是 UTF-8 或 Big5。
    let text; try { text = new TextDecoder('utf-8', {fatal:true}).decode(buffer); } catch { text = new TextDecoder('big5').decode(buffer); }
    return parseCsv(text);
  }

  /* ---------- 儲存格內容 ---------- */
  const textOf = v => v == null ? '' : String(v).trim().replace(/^'(?=[=+@\-])/, '');
  function dateOf(v) {
    const text = textOf(v); if (!text) return '';
    let m = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:\s+0?0:00(?::00)?)?$/) || text.match(/^((?:19|20)\d{2})(\d{2})(\d{2})$/);
    if (!m && /^\d{4,6}(?:\.\d+)?$/.test(text)) m = ['', ...new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86400000).toISOString().slice(0, 10).split('-')]; // Excel 日期序號
    if (!m) return null;
    const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, d = new Date(iso + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
  }
  function doneOf(v) {
    if (v === true || v === false) return v;
    const text = textOf(v).toLowerCase();
    if (['已完成','完成','是','有','v','✓','✔','○','o','y','yes','true','1'].includes(text)) return true;
    if (['未完成','否','無','沒有','x','✗','n','no','false','0'].includes(text)) return false;
    return dateOf(v) ? true : null; // 填完成日期也算完成
  }
  function storeOf(v) {
    const text = textOf(v); if (!text) return '';
    const code = text.toUpperCase().match(/TW[A-Z]\d{3}/)?.[0]; if (code) return code;
    return (window.StoreDirectory?.codes() || []).find(c => window.StoreDirectory.shortName(c) === text.replace(/餐廳$/, '')) || null;
  }

  /* ---------- 檢查每一列 ---------- */
  function buildPlan(rows) {
    const label = v => textOf(v).replace(/[\s*＊]|（.*?）|\(.*?\)/g, '');
    const headIndex = rows.slice(0, 10).findIndex(row => row.some(v => label(v) === '員工編號'));
    if (headIndex < 0) throw new Error('找不到「員工編號」欄位，請用範例檔填寫。');
    const at = {}; rows[headIndex].forEach((v, i) => { const l = label(v); if (COLUMNS.includes(l) && !(l in at)) at[l] = i; });
    const canTrain = hasPermission('staff'), canHealth = hasPermission('health');
    const allowed = me.is_admin ? window.StoreDirectory?.codes() || [] : me.stores || [];
    const today = localToday(), seen = new Map(), out = [];
    rows.slice(headIndex + 1).forEach((row, i) => {
      const get = l => l in at ? row[at[l]] : null, number = textOf(get('員工編號'));
      if (!COLUMNS.some(l => textOf(get(l)))) return;
      if (number.startsWith('範例')) return; // 範例檔裡的示範列
      const errors = [], notes = [], line = headIndex + i + 2, row_ = {}, name = textOf(get('姓名'));
      if (!number) errors.push('沒有員工編號'); else if (number.length > 100) errors.push('員工編號太長');
      if (name.length > 100) errors.push('姓名太長');
      let store = storeOf(get('店號'));
      if (store === null || (store && !allowed.includes(store))) errors.push(`店號「${textOf(get('店號'))}」${store === null || me.is_admin ? '不存在' : '不是你管理的店'}`);
      const same = employees.filter(e => String(e.employee_number) === number);
      let current = null;
      if (store) current = same.find(e => e.store_code === store) || null;
      else if (store === '') {
        if (!me.is_admin && allowed.length === 1) { store = allowed[0]; current = same.find(e => e.store_code === store) || null; }
        else if (same.length === 1) { current = same[0]; store = current.store_code; }
        else if (number) errors.push(same.length ? '有多間店使用這個員工編號，請填店號' : '新員工要填店號');
      }
      const key = `${store || ''}|${number}`;
      if (number && seen.has(key)) errors.push(`和第 ${seen.get(key)} 列重複`); else if (number) seen.set(key, line);
      if (!current && same.length && !errors.length) notes.push(`${same.map(e => window.StoreDirectory?.shortName(e.store_code) || '未分店').join('、')}已有相同編號，這裡會另外新增；換店請用「調動」`);

      if (name) row_.name = name; else if (!current) errors.push('沒有姓名');
      if (canTrain) {
        const rank = textOf(get('職級'));
        if (rank) { if (STAFF_RANKS.includes(rank)) row_.rank = rank; else errors.push(`職級「${rank}」不正確`); }
        const done = new Set(current ? trainingsOf(current) : []);
        for (const [l, code] of Object.entries(TRAIN_BY_LABEL)) {
          if (!textOf(get(l))) continue;
          const value = doneOf(get(l));
          if (value === null) errors.push(`${l}請填「已完成」或「未完成」`); else if (value) done.add(code); else done.delete(code);
        }
        row_.trainings = STAFF_TRAININGS.map(([c]) => c).filter(c => done.has(c));
      }
      const date = (l, field, past) => {
        const value = dateOf(get(l)); if (value === '') return;
        if (value === null) errors.push(`${l}「${textOf(get(l))}」看不懂，請用西元年，例如 2026/1/31`);
        else if (value < '1900-01-01' || (past && value > today)) errors.push(`${l}「${value}」不合理`);
        else row_[field] = value;
      };
      if (canHealth) { date('勞工體檢日期', 'labor_exam_date'); date('供膳體檢日期', 'food_exam_date'); }
      if (canHealth) {
        // 只填效期、沒填「外籍勞工」時當作是；填「否」會清掉兩個效期。
        const flag = textOf(get('外籍勞工')), foreign = flag ? doneOf(flag) : null;
        const before = errors.length; date('工作證效期', 'work_permit_expiry'); date('居留證效期', 'residence_permit_expiry');
        const filled = textOf(get('工作證效期')) || textOf(get('居留證效期'));
        if (flag && foreign === null) errors.push('外籍勞工請填「是」或「否」');
        else if (foreign === false && filled) errors.push('填了證件效期，外籍勞工就不能填「否」');
        else if (foreign === false) { row_.is_foreign = false; if (current) Object.assign(row_, {work_permit_expiry:null, residence_permit_expiry:null}); }
        else if (foreign || filled) row_.is_foreign = true;
        if (errors.length === before) { const due = permitsDue({...current, ...row_}).map(p => p.name + p.label); if (due.length) notes.push(due.join('、')); }
      }
      if (canHealth || !current) {
        date('生日', 'birthday', true);
        const age = textOf(get('年齡')), birthday = row_.birthday || current?.birthday;
        if (birthday) { if (row_.birthday) Object.assign(row_, ageFields(null, birthday)); }
        else if (age) {
          if (!/^\d{1,3}$/.test(age) || Number(age) > 120) errors.push(`年齡「${age}」不正確`);
          else if (!current || Number(age) !== currentAge(current)) Object.assign(row_, ageFields(age, null));
        }
        // 沒填只提醒，照樣可以匯入；已經報錯的欄位不重複提醒。
        const miss = missingInfo({...current, ...row_}).filter(l => canHealth ? !(l === '生日或年齡' ? ['生日','年齡'] : [l]).some(c => textOf(get(c))) : l === '生日或年齡' && !textOf(get('生日')) && !age);
        if (miss.length) notes.push(`還沒填：${miss.join('、')}，可以之後再補`);
      }
      let status = 'new', changed = [];
      if (current) {
        const same_ = (k, v) => k === 'trainings' ? JSON.stringify(STAFF_TRAININGS.map(([c]) => c).filter(c => trainingsOf(current).includes(c))) === JSON.stringify(v) : k === 'is_foreign' ? !!current[k] === v : (current[k] ?? '') === (v ?? '');
        if (row_.birthday === (current.birthday || undefined)) { delete row_.birthday; if (current.birthday) { delete row_.age_at_entry; delete row_.age_entry_year; } }
        for (const k of Object.keys(row_)) if (k !== 'age_entry_year' && k !== 'age_at_entry' && same_(k, row_[k])) delete row_[k];
        changed = Object.keys(row_).filter(k => FIELD_LABELS[k] && !(k === 'age_at_entry' && row_.birthday)).map(k => FIELD_LABELS[k]);
        status = changed.length ? 'update' : 'same';
      } else Object.assign(row_, {employee_number: number, store_code: store || null});
      if (errors.length) status = 'error';
      out.push({line, status, errors, notes, changed, number, store, name: name || current?.name || '', id: current?.id, row: row_});
    });
    if (!out.length) throw new Error('檔案裡沒有員工資料（「範例」開頭的列不會匯入）。');
    if (out.length > MAX_ROWS) throw new Error(`一次最多匯入 ${MAX_ROWS} 列。`);
    return out;
  }

  /* ---------- 預覽與匯入 ---------- */
  const STATUS = {new:['新增','open'], update:['更新','soon'], same:['不變',''], error:['有錯誤','overdue'], done:['完成','open'], failed:['失敗','overdue']};
  const count = s => plan.filter(p => p.status === s).length;
  function renderPlan() {
    const order = {failed:0, error:1, new:2, update:3, done:4, same:5};
    $('importPreview').hidden = !plan.length;
    $('importRows').innerHTML = plan.slice().sort((a, b) => order[a.status] - order[b.status] || a.line - b.line).map(p => {
      const detail = p.errors.length ? p.errors.join('；') : [p.changed.length ? '更新：' + p.changed.join('、') : '', ...p.notes].filter(Boolean).join('；');
      return `<tr><td>${p.line}</td><td><span class="status ${STATUS[p.status][1]}">${STATUS[p.status][0]}</span></td><td><strong>${escapeText(p.name || '—')}</strong><small>${escapeText(p.number)}${p.store ? ' · ' + escapeText(window.StoreDirectory?.shortName(p.store) || p.store) : ''}</small></td><td class="import-detail">${escapeText(detail)}</td></tr>`;
    }).join('');
    const ready = count('new') + count('update');
    $('importSubmit').disabled = running || !ready;
    $('importSubmit').textContent = ready ? `匯入 ${ready} 筆` : '匯入';
  }
  function reset() {
    plan = []; $('importFile').value = ''; $('importStatus').textContent = ''; $('importError').textContent = ''; renderPlan();
  }
  $('staffImport').addEventListener('click', () => { reset(); $('importDialog').showModal(); });
  $('importFile').addEventListener('change', async event => {
    const file = event.target.files[0]; plan = []; $('importError').textContent = ''; $('importStatus').textContent = '';
    if (file) {
      try {
        await window.StoreDirectory?.ready;
        plan = buildPlan(await readRows(file));
        $('importStatus').textContent = `新增 ${count('new')} 筆、更新 ${count('update')} 筆、不變 ${count('same')} 筆` + (count('error') ? `；有錯誤 ${count('error')} 筆，不會匯入` : '');
      } catch (e) { $('importError').textContent = '無法讀取檔案：' + e.message; }
    }
    renderPlan();
  });
  const close = () => { if (!running) $('importDialog').close(); };
  $('importClose').onclick = $('importCancel').onclick = close;
  $('importDialog').addEventListener('cancel', event => { if (running) event.preventDefault(); });
  $('importForm').onsubmit = async event => {
    event.preventDefault();
    const todo = plan.filter(p => p.status === 'new' || p.status === 'update'); if (running || !todo.length) return;
    if (!confirm(`確定匯入？\n\n新增 ${count('new')} 筆，更新 ${count('update')} 筆。`)) return;
    running = true; $('importFile').disabled = true; renderPlan();
    let ok = 0;
    for (const [i, p] of todo.entries()) {
      $('importStatus').textContent = `匯入中 ${i + 1}／${todo.length}…`;
      try { if (p.status === 'new') await employeeStore.create(p.row); else await saveStaff(p.id, p.row); p.status = 'done'; ok++; }
      catch (e) { p.status = 'failed'; p.errors = [e.message]; }
    }
    running = false; $('importFile').disabled = false; $('importFile').value = '';
    $('importStatus').textContent = `已匯入 ${ok} 筆` + (ok < todo.length ? `，失敗 ${todo.length - ok} 筆，原因列在下面` : '。');
    renderPlan();
    try { await load(); } catch (e) { $('importError').textContent = '資料已寫入，但重新讀取失敗：' + e.message; }
  };
})();
