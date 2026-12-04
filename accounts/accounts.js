/* 帳號管理（只有管理員）：新增帳號會同時建立 Supabase 與 Azure 登入；設定所屬店、報表範圍、停用與重設密碼。
   所有變更都經由 Azure 後端，管理金鑰只在後端，不在網頁上。 */
(() => {
  const DATA_URL = new URL('../restaurants/stores.json?v=rating20261203', document.currentScript.src);
  let stores = [], storeMap = new Map(), accounts = [], loaded = false, picked = new Set(), editing = null;

  /* ---------- 店家清單（員工資料、帳號共用） ---------- */
  const short = name => String(name || '').replace(/餐廳$/, '');
  window.StoreDirectory = {
    ready: fetch(DATA_URL).then(r => r.ok ? r.json() : []).then(list => { stores = list.map(s => ({code: s.id, name: s.name, city: s.city || ''})).sort((a, b) => a.code.localeCompare(b.code)); storeMap = new Map(stores.map(s => [s.code, s])); document.dispatchEvent(new Event('stores-ready')); }).catch(() => {}),
    codes: () => stores.map(s => s.code),
    name: code => storeMap.has(code) ? `${code} ${storeMap.get(code).name}` : code,
    shortName: code => storeMap.has(code) ? short(storeMap.get(code).name) : code,
  };
  // 店名載入後重畫一次，讓已顯示的店號換成店名。
  document.addEventListener('stores-ready', () => { if (authMode) { renderStoreFilters(); render(); renderStaff(); showAccount(); } });

  /* ---------- 只有管理員看得到的選單 ---------- */
  window.Accounts = {
    applyMe(info) {
      const admin = !!info?.is_admin;
      document.querySelectorAll('[data-admin-only]').forEach(el => { el.hidden = !admin; });
      if (!admin) { accounts = []; loaded = false; if (['accounts','logins'].includes(currentPage)) showPage('home'); }
    },
    show() { if (!me.is_admin) { showPage('home'); return; } if (!loaded) refresh(); else renderList(); },
  };

  const esc = escapeText;
  const status = text => { $('acctStatus').textContent = text || ''; };
  async function refresh() {
    status('正在載入帳號…');
    try { accounts = await backend('/accounts') || []; loaded = true; status(''); }
    catch (e) { status('無法載入帳號：' + e.message); accounts = []; }
    renderList();
  }
  function storeText(codes) { return codes.length ? codes.map(c => esc(window.StoreDirectory.shortName(c))).join('、') : '<span class="muted">—</span>'; }
  function renderList() {
    const term = $('acctSearch').value.trim().toLowerCase();
    $('acctTotal').textContent = accounts.length;
    $('acctAdmins').textContent = accounts.filter(a => a.is_admin).length;
    $('acctDisabled').textContent = accounts.filter(a => a.disabled).length;
    const visible = accounts.filter(a => !term || [a.email, a.display_name, ...a.stores, ...a.stores.map(c => window.StoreDirectory.name(c))].join(' ').toLowerCase().includes(term));
    $('acctRows').innerHTML = visible.map(a => `<tr>
      <td><strong>${esc(a.display_name || a.email)}</strong>${a.display_name ? `<small>${esc(a.email)}</small>` : ''}${!a.has_supabase || !a.has_azure ? `<small class="unassigned">只有 ${a.has_supabase ? 'Supabase' : 'Azure'} 登入</small>` : ''}</td>
      <td class="acct-stores">${a.is_admin ? '<span class="muted">全部店</span>' : storeText(a.stores)}</td>
      <td>${a.is_admin ? '<span class="badge admin">管理員</span>' : '<span class="badge">一般</span>'}</td>
      <td>${a.is_admin || !a.reports_own_stores_only ? '全部店' : '只看所屬店'}</td>
      <td>${a.disabled ? '<span class="badge off">已停用</span>' : '<span class="badge on">啟用中</span>'}</td>
      <td><button type="button" class="link" data-acct-edit="${esc(a.id)}">編輯</button></td></tr>`).join('');
    $('acctEmpty').hidden = visible.length > 0 || !loaded;
  }

  /* ---------- 新增／編輯 ---------- */
  function renderPicker() {
    const term = $('acctStoreSearch').value.trim().toLowerCase();
    const list = stores.filter(s => !term || `${s.code} ${s.name} ${s.city}`.toLowerCase().includes(term));
    $('acctStoreList').innerHTML = list.slice(0, 300).map(s => `<label><input type="checkbox" value="${esc(s.code)}"${picked.has(s.code) ? ' checked' : ''}>${esc(s.code)} ${esc(s.name)}<small>${esc(s.city)}</small></label>`).join('') || '<p class="empty">找不到符合的店</p>';
    $('acctPicked').innerHTML = [...picked].sort().map(c => `<button type="button" data-unpick="${esc(c)}" aria-label="移除 ${esc(window.StoreDirectory.name(c))}">${esc(window.StoreDirectory.name(c))}</button>`).join('');
    $('acctStoreCount').textContent = picked.size ? `已選 ${picked.size} 間` : '';
  }
  function generatePassword() {
    const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%*?'];
    const random = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
    const chars = sets.map(s => s[random(s.length)]);
    const all = sets.join('');
    while (chars.length < 12) chars.push(all[random(all.length)]);
    for (let i = chars.length - 1; i > 0; i--) { const j = random(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
    return chars.join('');
  }
  const passwordOk = v => v.length >= 8 && v.length <= 256 && !/\s/.test(v) && [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(p => p.test(v)).length >= 3;
  function openEditor(account) {
    editing = account; const f = $('acctForm'); f.reset();
    $('acctFormError').textContent = ''; $('acctStoreSearch').value = '';
    picked = new Set(account ? account.stores : []);
    $('acctFormTitle').textContent = account ? '編輯帳號' : '新增帳號';
    $('acctEmailRow').hidden = !!account; f.elements.email.required = !account;
    $('acctEmailShow').hidden = !account; $('acctEmailShow').textContent = account ? '登入帳號：' + account.email : '';
    $('acctPwLabel').textContent = account ? '重設密碼（不改請留空）' : '密碼';
    f.elements.password.required = !account;
    $('acctDisabledRow').hidden = !account; $('acctDelete').hidden = !account;
    if (account) {
      f.elements.display_name.value = account.display_name || '';
      f.elements.is_admin.checked = account.is_admin; f.elements.disabled.checked = account.disabled;
      f.elements.reports_own_stores_only.checked = account.reports_own_stores_only;
    } else f.elements.password.value = generatePassword();
    renderPicker(); $('acctEditor').showModal();
  }
  $('acctAdd').onclick = () => openEditor(null);
  $('acctSearch').addEventListener('input', renderList);
  $('acctStoreSearch').addEventListener('input', renderPicker);
  $('acctStoreList').addEventListener('change', event => { const box = event.target.closest('input[type=checkbox]'); if (!box) return; if (box.checked) picked.add(box.value); else picked.delete(box.value); renderPicker(); });
  $('acctPicked').addEventListener('click', event => { const b = event.target.closest('[data-unpick]'); if (!b) return; picked.delete(b.dataset.unpick); renderPicker(); });
  $('acctGen').onclick = () => { $('acctForm').elements.password.value = generatePassword(); };
  $('acctRows').addEventListener('click', event => { const b = event.target.closest('[data-acct-edit]'); if (!b) return; const a = accounts.find(x => x.id === b.dataset.acctEdit); if (a) openEditor(a); });
  $('acctClose').onclick = $('acctCancel').onclick = () => $('acctEditor').close();

  $('acctForm').onsubmit = async event => {
    event.preventDefault();
    const f = event.target, error = $('acctFormError'); error.textContent = '';
    const password = f.elements.password.value.trim(), body = {
      display_name: f.elements.display_name.value.trim(), stores: [...picked].sort(),
      is_admin: f.elements.is_admin.checked, reports_own_stores_only: f.elements.reports_own_stores_only.checked,
    };
    if (!editing) body.email = f.elements.email.value.trim();
    if (password || !editing) { if (!passwordOk(password)) { error.textContent = '密碼至少 8 碼，且要包含大寫、小寫、數字、符號其中三種，不能有空白。'; return; } body.password = password; }
    if (editing) body.disabled = f.elements.disabled.checked;
    if (!body.is_admin && !body.stores.length) { error.textContent = '請至少選一間所屬店（管理員可以不選）。'; return; }
    const save = $('acctSave'); save.disabled = true; save.textContent = editing ? '儲存中…' : '建立中…';
    try {
      if (editing) {
        // 只送有變更的欄位，避免不必要地動到登入服務。
        for (const key of ['display_name', 'is_admin', 'reports_own_stores_only', 'disabled']) if (body[key] === editing[key] || (key === 'display_name' && body[key] === (editing[key] || ''))) delete body[key];
        if (JSON.stringify(body.stores) === JSON.stringify([...editing.stores].sort())) delete body.stores;
        if (Object.keys(body).length) await backend(`/accounts/${encodeURIComponent(editing.id)}`, 'PUT', body);
      } else await backend('/accounts', 'POST', body);
      $('acctEditor').close();
      if (!editing) status(`已建立 ${body.email}，請把密碼告訴使用者：${password}`);
      else status(password ? `已更新 ${editing.email}，新密碼：${password}` : `已更新 ${editing.email}`);
      const message = $('acctStatus').textContent;
      await refresh(); status(message);
    } catch (e) { error.textContent = e.message; }
    finally { save.disabled = false; save.textContent = '儲存'; }
  };
  $('acctDelete').onclick = async () => {
    if (!editing || !confirm(`確定刪除「${editing.email}」？Supabase 和 Azure 的登入都會刪除，無法復原。\n（只想暫停使用，請改勾「停用這個帳號」。）`)) return;
    try { await backend(`/accounts/${encodeURIComponent(editing.id)}`, 'DELETE'); const email = editing.email; $('acctEditor').close(); await refresh(); status(`已刪除 ${email}`); }
    catch (e) { $('acctFormError').textContent = e.message; }
  };
})();
