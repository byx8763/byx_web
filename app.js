/* 合併登入：優先使用 Supabase 登入；Supabase 無法回應時自動改用 Azure（Entra External ID）登入。
   兩種登入讀寫同一份 Supabase 員工資料：Supabase 版直接查詢（RLS 保護），Azure 版經由共用 Azure API。 */
const PROJECT_URL = 'https://jalkhkwnyfwudbnukmdy.supabase.co';
const SUPABASE_TIMEOUT_MS = 8000;
const $ = id => document.getElementById(id);
let client, identity, authMode = '', employees = [];
// 目前登入帳號的權限：管理員看全部；一般帳號只看所屬店。資料庫尚未升級（沒有帳號資料表）時視為管理員，維持原本行為。
const ADMIN_ME = {is_admin:true, stores:[], reports_own_stores_only:false, email:'', display_name:''};
let me = {...ADMIN_ME};
const notice = message => { $('notice').textContent = message || ''; };
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function currentAge(e) { return Number(e.age_at_entry) + new Date().getFullYear() - e.age_entry_year; }
function addYears(date, years) { const [y,m,d] = date.split('-').map(Number); const last = new Date(y + years, m, 0).getDate(); return new Date(y + years, m - 1, Math.min(d,last)); }
function exam(date, years) { if (!date) return { text:'未填寫', state:'', due:false }; const deadline = addYears(date, years); const today = new Date(); today.setHours(0,0,0,0); const days = Math.round((Date.UTC(deadline.getFullYear(),deadline.getMonth(),deadline.getDate()) - Date.UTC(today.getFullYear(),today.getMonth(),today.getDate())) / 86400000); return { text: deadline.toLocaleDateString('zh-TW'), state: days < 0 ? 'overdue' : days <= 30 ? 'soon' : '', label: days < 0 ? `已逾期 ${-days} 天` : days === 0 ? '今日到期' : days <= 30 ? `剩餘 ${days} 天` : '正常', due: days <= 30 }; }
let dueFilter = 'all';
/* ---------- 員工所屬店 ---------- */
// storeFilter：'' 全部、'none' 未分店、其餘為店號。只有看得到兩間以上（或有未分店員工）時才顯示篩選。
let storeFilter = '';
const storeName = code => window.StoreDirectory?.name(code) || code;
const storeLabel = e => e.store_code ? ` · ${escapeText(window.StoreDirectory?.shortName(e.store_code) || e.store_code)}` : (me.is_admin ? ' · <span class="unassigned">未分店</span>' : '');
const inStoreFilter = e => !storeFilter || (storeFilter === 'none' ? !e.store_code : e.store_code === storeFilter);
function renderStoreFilters() {
  const codes=[...new Set(employees.map(e=>e.store_code).filter(Boolean))].sort(), unassigned=employees.some(e=>!e.store_code);
  const show=codes.length + (unassigned?1:0) > 1;
  if (storeFilter && !(storeFilter==='none' ? unassigned : codes.includes(storeFilter))) storeFilter='';
  const html='<option value="">全部店</option>'+codes.map(c=>`<option value="${escapeText(c)}">${escapeText(storeName(c))}</option>`).join('')+(unassigned?'<option value="none">未分店</option>':'');
  document.querySelectorAll('[data-store-filter-select]').forEach(select=>{ select.innerHTML=html; select.value=storeFilter; select.hidden=!show; });
}
document.addEventListener('change', event => { const select=event.target.closest('[data-store-filter-select]'); if (!select) return; storeFilter=select.value; document.querySelectorAll('[data-store-filter-select]').forEach(s=>{s.value=storeFilter;}); render(); renderStaff(); });
// 編輯視窗的「所屬店」：管理員可選任何店或未分店；一般帳號只能選自己的店。
function fillStoreSelect(select, current) {
  const codes = me.is_admin ? (window.StoreDirectory?.codes() || []) : (me.stores || []);
  const list = current && !codes.includes(current) ? [current, ...codes] : codes;
  select.innerHTML = (me.is_admin ? '<option value="">未分店</option>' : '') + list.map(c=>`<option value="${escapeText(c)}">${escapeText(storeName(c))}</option>`).join('');
  select.value = current || (me.is_admin ? '' : list[0] || '');
  select.closest('label').hidden = !me.is_admin && list.length <= 1;
}
function examsFor(e) { const age=currentAge(e); return {age, labor:exam(e.labor_exam_date, age>=65?1:age>=40?3:5), food:exam(e.food_exam_date,1)}; }
function overallState(labor, food) { return [labor,food].some(x=>x.state==='overdue') ? 'overdue' : [labor,food].some(x=>x.state==='soon') ? 'soon' : ''; }
function setDueFilter(value) { dueFilter = ['soon','overdue'].includes(value) ? value : 'all'; document.querySelectorAll('[data-due]').forEach(b=>b.setAttribute('aria-pressed', String(b.dataset.due===dueFilter))); render(); }
function render() {
  const term=$('search').value.trim().toLowerCase(); let soon=0, overdue=0; const visible=[];
  for (const e of employees) {
    const {age,labor,food}=examsFor(e); const state=overallState(labor,food);
    if (state==='overdue') overdue++; else if (state==='soon') soon++;
    if (inStoreFilter(e) && (e.name+' '+e.employee_number).toLowerCase().includes(term) && (dueFilter==='all' || state===dueFilter)) visible.push({e,age,labor,food,state});
  }
  $('total').textContent=employees.length; $('soon').textContent=soon; $('overdue').textContent=overdue;
  $('chipAll').textContent=employees.length; $('chipSoon').textContent=soon; $('chipOverdue').textContent=overdue;
  const cell=(date,x)=>date ? `${escapeText(date)}<small>到期：${x.text}</small><span class="status ${x.state}">${x.label}</span>` : '<span class="muted">未填寫</span>';
  const badge=state=>`<span class="status row-status ${state}">${state==='overdue'?'已逾期':state==='soon'?'即將到期':'正常'}</span>`;
  $('rows').innerHTML=visible.map(({e,age,labor,food,state})=>`<tr><td><div class="who"><strong>${escapeText(e.name)}</strong>${badge(state)}</div><small>${escapeText(e.employee_number)}${storeLabel(e)}<span class="age-inline"> · ${age} 歲</span></small></td><td>${age} 歲</td><td>${cell(e.labor_exam_date,labor)}</td><td>${cell(e.food_exam_date,food)}</td><td><button class="link" data-edit="${e.id}">編輯</button><button class="link delete" data-delete="${e.id}">刪除</button></td></tr>`).join('');
  $('empty').hidden=visible.length>0;
}

/* ---------- 逾時與 Supabase 可用性 ---------- */
function timeoutSignal(ms) {
  if (window.AbortSignal?.timeout) return AbortSignal.timeout(ms);
  const controller = new AbortController(); setTimeout(() => controller.abort(), ms); return controller.signal;
}
class SupabaseUnavailable extends Error {}
// no-cors 請求只要伺服器有回應就會成功；網路中斷、DNS 失敗或逾時才會失敗。
async function supabaseReachable() {
  try { await fetch(`${PROJECT_URL}/auth/v1/health`, {mode:'no-cors', cache:'no-store', signal:timeoutSignal(SUPABASE_TIMEOUT_MS)}); return true; }
  catch { return false; }
}

/* ---------- 登入畫面切換 ---------- */
function setLoginMode(mode, reason) {
  $('loginForm').hidden = mode !== 'supabase';
  $('azureLoginForm').hidden = mode !== 'azure';
  $('loginHint').textContent = reason || (mode === 'azure' ? '前往安全登入頁面，使用你的管理系統帳號和密碼。' : '請使用你的帳號登入。');
  $('switchLogin').textContent = mode === 'azure' ? '改用電子郵件密碼登入' : '公司登入';
  $('switchLogin').dataset.target = mode === 'azure' ? 'supabase' : 'azure';
}
async function azureLogin() {
  if (!identity) throw new Error('公司登入服務無法使用' + (azureInitError ? '：' + azureInitError : ''));
  await identity.loginRedirect({scopes:[window.AZURE_SITE_CONFIG.apiScope]});
}
async function switchToAzure(reason, redirect) {
  setLoginMode('azure', reason);
  if (redirect) { notice(reason + ' 正在前往公司登入頁面…'); try { await azureLogin(); } catch (e) { notice('登入失敗：' + e.message); } }
}

/* ---------- Supabase 登入 ---------- */
function initialize(key) { if (!window.supabase) throw new SupabaseUnavailable('無法載入 Supabase 登入元件'); let role=''; try { role=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role || ''; } catch {} if (key.startsWith('sb_secret_') || role==='service_role') throw new Error('請使用公開金鑰，不可輸入私密金鑰。'); client=window.supabase.createClient(PROJECT_URL,key); }
async function supabaseLogin(email, password) {
  if (!window.supabase) throw new SupabaseUnavailable('無法載入 Supabase 登入元件');
  let response;
  try { response = await fetch(`${PROJECT_URL}/functions/v1/admin-login`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email,password}), signal:timeoutSignal(SUPABASE_TIMEOUT_MS)}); }
  catch { throw new SupabaseUnavailable('Supabase 登入沒有回應'); }
  if (response.status >= 500) throw new SupabaseUnavailable('Supabase 登入服務暫時無法使用');
  let data; try { data = await response.json(); } catch { throw new SupabaseUnavailable('Supabase 登入服務回應異常'); }
  if (!response.ok) throw new Error(data.error || '登入失敗');
  initialize(data.key);
  const {error} = await client.auth.setSession({access_token:data.access_token, refresh_token:data.refresh_token});
  if (error) throw error;
  localStorage.setItem('health_public_key', data.key);
}

/* ---------- Azure 登入（MSAL） ---------- */
let azureInitError = '';
async function initAzure() {
  const config = window.AZURE_SITE_CONFIG;
  if (!window.msal || !config?.clientId || !config.authority || !config.apiScope) throw new Error('無法載入 Azure 登入元件');
  // 固定使用網站目錄網址（例如 https://byx8763.github.io/byx_web/）作為回呼，需在 Entra 應用程式註冊。
  const redirectUri = new URL('.', window.location.href).href;
  identity = new msal.PublicClientApplication({auth:{clientId:config.clientId, authority:config.authority, knownAuthorities:['byx8763.ciamlogin.com','97935547-4042-437f-a246-c02a6145f53f.ciamlogin.com'], redirectUri}, cache:{cacheLocation:'sessionStorage'}});
  await identity.initialize();
  const result = await identity.handleRedirectPromise();
  if (result?.account) identity.setActiveAccount(result.account);
}
async function api(path, method='GET', body) {
  const accounts = identity.getAllAccounts(); if (accounts.length !== 1) throw new Error('請重新登入');
  let result;
  try { result = await identity.acquireTokenSilent({account:accounts[0], scopes:[window.AZURE_SITE_CONFIG.apiScope]}); }
  catch (error) { if (error instanceof msal.InteractionRequiredAuthError) { await identity.acquireTokenRedirect({account:accounts[0], scopes:[window.AZURE_SITE_CONFIG.apiScope]}); return; } throw error; }
  const response = await fetch(`${window.AZURE_SITE_CONFIG.apiBase}${path}`, {method, headers:{Authorization:`Bearer ${result.accessToken}`, ...(body?{'Content-Type':'application/json'}:{})}, ...(body?{body:JSON.stringify(body)}:{})});
  let data; try { data = await response.json(); } catch { throw new Error(`資料服務發生錯誤（${response.status}）`); }
  if (!response.ok) throw new Error(data.error || '資料服務發生錯誤');
  return data;
}

/* ---------- 員工資料（依登入方式選擇來源） ---------- */
// 把資料庫原始錯誤轉成看得懂的訊息（員工編號有唯一限制）。
function friendlyDbError(error) { if (error?.code === '23505') return new Error('員工編號已存在'); return error; }
const employeeStore = {
  async list() { if (authMode === 'azure') return api('/employees'); const {data,error}=await client.from('employees').select('*').order('employee_number'); if (error) throw error; return data; },
  async create(row) { if (authMode === 'azure') return api('/employees','POST',row); const {error}=await client.from('employees').insert(row); if (error) throw friendlyDbError(error); },
  async update(id,row) { if (authMode === 'azure') return api(`/employees/${encodeURIComponent(id)}`,'PUT',row); const {error}=await client.from('employees').update(row).eq('id',id); if (error) throw friendlyDbError(error); },
  async remove(id) { if (authMode === 'azure') return api(`/employees/${encodeURIComponent(id)}`,'DELETE'); const {error}=await client.from('employees').delete().eq('id',id); if (error) throw error; },
};
/* ---------- 帳號權限與共用後端 ---------- */
// 帳號管理等功能走 Azure 後端；Supabase 登入時以 Supabase 權杖呼叫，後端再向 Supabase 確認身分。
async function backend(path, method='GET', body) {
  if (authMode === 'azure') return api(path, method, body);
  if (!client) throw new Error('請先登入');
  const {data:session,error}=await client.auth.getSession();
  if (error||!session.session) throw new Error('登入已過期，請重新登入');
  const response=await fetch(window.AZURE_SITE_CONFIG.apiBase+path,{method,headers:{Authorization:'Bearer '+session.session.access_token,apikey:localStorage.getItem('health_public_key'),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  let data; try { data=await response.json(); } catch { throw new Error(`資料服務發生錯誤（${response.status}）`); }
  if (response.status===401) throw new Error('登入已失效，請登出後重新登入');
  if (!response.ok) throw new Error(data.error||'資料服務發生錯誤');
  return data;
}
/* ---------- 可瀏覽頁面：管理員在帳號管理勾選；主畫面一律可看 ---------- */
const GATED_PAGES = ['staff','health','coupons','restaurants','delivery','sales','product','revenue'];
const PAGE_GROUPS = {hr:['staff','health'], pms:['delivery','sales','product','revenue']};
function canView(page) { return !GATED_PAGES.includes(page) || !!me.is_admin || !Array.isArray(me.pages) || me.pages.includes(page); }
function applyPageAccess() {
  // 用樣式隱藏沒有權限的選單、捷徑與主畫面卡片（含之後才產生的 PMS 選單）。
  let style = document.getElementById('pageAccessStyle');
  if (!style) { style = document.createElement('style'); style.id = 'pageAccessStyle'; document.head.append(style); }
  const blocked = GATED_PAGES.filter(page => !canView(page));
  style.textContent = blocked.map(page => `button[data-page="${page}"]:not([data-tab-group]),[data-go="${page}"]{display:none!important}`).join('\n')
    + (PAGE_GROUPS.pms.every(page => blocked.includes(page)) ? '\n.pms-menu-label{display:none!important}' : '')
    + (PAGE_GROUPS.hr.every(page => blocked.includes(page)) ? '\n.home-grid>section:first-child{display:none!important}' : '');
  // 手機底部分頁：指向同組第一個可看的頁面，整組都不能看就隱藏。
  document.querySelectorAll('button[data-tab-group]').forEach(button => {
    const first = (PAGE_GROUPS[button.dataset.tabGroup] || []).find(canView);
    button.hidden = !first; if (first) button.dataset.page = first;
  });
  // 資料中心要另外開通（pages 為 null 的舊帳號不會自動取得）。
  const storeData = document.getElementById('storeDataLink');
  if (storeData) storeData.hidden = !(me.is_admin || (Array.isArray(me.pages) && me.pages.includes('storedata')));
  document.body.classList.add('access-ready');
  if (typeof currentPage !== 'undefined' && !canView(currentPage)) showPage('home');
}

async function loadMe() {
  try {
    if (authMode === 'azure') { const data=await api('/me'); if (data) me={...ADMIN_ME, ...data}; }
    else {
      const {data:user}=await client.auth.getUser(); const uid=user?.user?.id;
      const query = cols => client.from('accounts').select(cols+',account_stores(store_code)').eq('supabase_user_id',uid).maybeSingle();
      let {data,error}=await query('email,display_name,is_admin,reports_own_stores_only,disabled,pages');
      // 資料庫還沒有「可瀏覽頁面」欄位時，照舊讀取（視為可看全部頁面）。
      if (error?.code === '42703') ({data,error}=await query('email,display_name,is_admin,reports_own_stores_only,disabled'));
      if (error) { if (['42P01','PGRST205'].includes(error.code)) me={...ADMIN_ME}; else throw error; }
      else if (!data || data.disabled) me={is_admin:false, stores:[], reports_own_stores_only:true, email:user?.user?.email||'', display_name:'', missing:true};
      else me={...data, stores:(data.account_stores||[]).map(s=>s.store_code).sort()};
    }
  } catch (e) { if (authMode === 'azure' && /404|找不到/.test(e.message)) me={...ADMIN_ME}; else throw e; }
  window.Accounts?.applyMe(me);
  applyPageAccess();
  showAccount();
}
async function load() { await loadMe(); const data=(canView('staff')||canView('health')) ? await employeeStore.list() : []; if (!data) return; employees=data; if (me.missing) notice('這個帳號還沒有設定所屬店，請聯絡管理員。'); renderStoreFilters(); render(); renderStaff(); renderHome(); }
function showLoggedIn(yes) { if(!yes) { window.PMSHost?.reset(); document.body.classList.remove('access-ready'); } $('login').hidden=yes; $('logout').hidden=!yes; $('sidebar').hidden=!yes; $('mtop').hidden=!yes; $('tabbar').hidden=!yes; document.body.classList.toggle('signed-in', yes); if (yes) { showAccount(); showPage(pageFromHash()); } else { $('dashboard').hidden=true; $('staffPage').hidden=true; $('accountsPage').hidden=true; $('loginsPage').hidden=true; window.LoginRecords?.reset(); $('hrSwitch').hidden=true; $('homePage').hidden=true; $('couponPage').hidden=true; $('restaurantPage').hidden=true; $('add').hidden=true; $('pageCrumb').textContent=''; $('pageTitle').textContent='管理平台'; document.title='管理平台'; } }
// 側欄底部顯示目前登入的帳號與權限。
async function showAccount() {
  let name = '';
  try {
    if (authMode === 'azure') { const account = identity?.getActiveAccount() || identity?.getAllAccounts()[0]; name = account?.name || account?.username || ''; }
    else if (client) { const {data} = await client.auth.getUser(); name = data?.user?.email || ''; }
  } catch { /* 顯示預設名稱即可 */ }
  name = me.display_name || name;
  $('accountName').textContent = name || '管理員';
  $('accountName').title = name;
  $('accountAvatar').textContent = $('mAvatar').textContent = (name.trim()[0] || '管').toUpperCase();
  const role = me.is_admin ? '管理員' : (me.stores||[]).map(code=>window.StoreDirectory?.shortName(code)||code).join('、') || '未設定店';
  $('accountMode').textContent = role;
}

// 確認登入狀態前先不顯示登入畫面，已登入的人重新整理時就不會先閃出登入表單。
async function start() {
  try { await startSession(); } finally { document.body.classList.remove('auth-pending'); }
}
async function startSession() {
  try { await initAzure(); } catch (e) { identity = null; azureInitError = e.message; }
  try {
    if (identity && identity.getAllAccounts().length === 1) { authMode='azure'; showLoggedIn(true); await load(); return; }
    const key = localStorage.getItem('health_public_key');
    if (key) {
      initialize(key);
      const {data,error}=await client.auth.getSession(); if (error) throw error;
      if (data.session) {
        // 本機保存的登入可能已在其他裝置被撤銷；向 Supabase 確認仍有效，避免員工頁可讀但 PMS 回「未授權」。
        const check = await client.auth.getUser();
        if (check.error && (check.error.name === 'AuthSessionMissingError' || [401,403].includes(check.error.status))) { await client.auth.signOut({scope:'local'}); notice('登入已失效，請重新登入。'); }
        else { authMode='supabase'; showLoggedIn(true); await load(); return; }
      }
    }
  } catch (e) { notice(e.message); }
  document.body.classList.remove('auth-pending');
  if (!authMode && (!window.supabase || !await supabaseReachable())) await switchToAzure('電子郵件登入目前無法回應，已切換為公司登入。', false);
}

$('loginForm').addEventListener('submit', async event => {
  event.preventDefault(); notice('');
  const button = event.target.querySelector('button[type=submit]'); button.disabled = true;
  try { await supabaseLogin($('email').value.trim(), $('password').value); $('password').value=''; authMode='supabase'; showLoggedIn(true); await load(); }
  catch (e) { if (e instanceof SupabaseUnavailable) { $('password').value=''; await switchToAzure(e.message + '，已切換為公司登入。', true); } else notice('登入或讀取失敗：' + e.message); }
  finally { button.disabled = false; }
});
$('azureLoginForm').addEventListener('submit', async event => { event.preventDefault(); notice(''); try { await azureLogin(); } catch (e) { notice('登入失敗：' + e.message); } });
$('switchLogin').onclick = () => { notice(''); setLoginMode($('switchLogin').dataset.target); };
$('logout').onclick = async () => {
  if (!window.PMSHost.canLeave()) return;
  const mode = authMode; employees=[]; authMode=''; me={...ADMIN_ME}; window.Accounts?.applyMe(null); showLoggedIn(false);
  if (mode === 'azure' && identity) { const account=identity.getActiveAccount() || identity.getAllAccounts()[0]; await identity.logoutRedirect({account, postLogoutRedirectUri:new URL('.', window.location.href).href}); return; }
  // 只登出這個瀏覽器；預設的全域登出會讓其他裝置、分頁的登入同時失效。
  if (client) await client.auth.signOut({scope:'local'});
  setLoginMode('supabase'); notice('已登出');
};
function openEditor(e) { const f=$('employeeForm'); f.reset();fillStoreSelect(f.elements.store_code,e.store_code);$('recordId').value=e.id;f.elements.name.value=e.name;f.elements.employee_number.value=e.employee_number;f.elements.age.value=currentAge(e);f.elements.labor_exam_date.value=e.labor_exam_date||'';f.elements.food_exam_date.value=e.food_exam_date||'';$('formTitle').textContent='編輯員工';$('editor').showModal(); }
$('add').onclick=()=>{ if (currentPage==='staff') { openStaffEditor(null); return; } $('employeeForm').reset();fillStoreSelect($('employeeForm').elements.store_code,storeFilter&&storeFilter!=='none'?storeFilter:null);$('recordId').value='';$('formTitle').textContent='新增員工';$('editor').showModal(); };
$('close').onclick=$('cancel').onclick=()=>$('editor').close();
$('rows').onclick=async event=>{const id=event.target.dataset.edit||event.target.dataset.delete;if(!id)return;const e=employees.find(x=>String(x.id)===id);if(!e)return;if(event.target.dataset.delete){if(!confirm(`確定刪除「${e.name}」？此動作無法復原。`))return;try{await employeeStore.remove(id);await load();}catch(err){notice('刪除失敗：'+err.message);}return;} openEditor(e);};
$('employeeForm').onsubmit=async event=>{event.preventDefault();notice('');const f=event.target;const row={name:f.elements.name.value.trim(),employee_number:f.elements.employee_number.value.trim(),age_at_entry:Number(f.elements.age.value),age_entry_year:new Date().getFullYear(),labor_exam_date:f.elements.labor_exam_date.value||null,food_exam_date:f.elements.food_exam_date.value||null,store_code:f.elements.store_code.value||null};if(!me.is_admin&&!row.store_code){notice('請選擇所屬店。');return;}if(!row.name||!row.employee_number){notice('姓名與員工編號不可空白。');return;}try{const id=$('recordId').value;if(id)await employeeStore.update(id,row);else await employeeStore.create(row);$('editor').close();await load();}catch(e){notice('儲存失敗：'+e.message);}};
$('search').oninput=render;
document.querySelectorAll('[data-due]').forEach(b=>b.addEventListener('click',()=>setDueFilter(b.dataset.due)));

/* ---------- 密碼欄的眼睛按鍵：切換暗碼／明碼 ---------- */
function setPasswordVisible(button, on) {
  const input = button.closest('.pw-row')?.querySelector('input'); if (!input) return;
  input.type = on ? 'text' : 'password';
  button.setAttribute('aria-pressed', String(on));
  button.setAttribute('aria-label', on ? '隱藏密碼' : '顯示密碼');
  button.querySelector('use')?.setAttribute('href', on ? '#i-eye-off' : '#i-eye');
}
window.setPasswordVisible = setPasswordVisible;
document.addEventListener('click', event => { const button = event.target.closest('[data-pw-toggle]'); if (!button) return; event.preventDefault(); setPasswordVisible(button, button.getAttribute('aria-pressed') !== 'true'); });
