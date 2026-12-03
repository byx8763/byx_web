/* 合併登入：優先使用 Supabase 登入；Supabase 無法回應時自動改用 Azure（Entra External ID）登入。
   兩種登入讀寫同一份 Supabase 員工資料：Supabase 版直接查詢（RLS 保護），Azure 版經由共用 Azure API。 */
const PROJECT_URL = 'https://jalkhkwnyfwudbnukmdy.supabase.co';
const SUPABASE_TIMEOUT_MS = 8000;
const $ = id => document.getElementById(id);
let client, identity, authMode = '', employees = [];
const notice = message => { $('notice').textContent = message || ''; };
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function currentAge(e) { return Number(e.age_at_entry) + new Date().getFullYear() - e.age_entry_year; }
function addYears(date, years) { const [y,m,d] = date.split('-').map(Number); const last = new Date(y + years, m, 0).getDate(); return new Date(y + years, m - 1, Math.min(d,last)); }
function exam(date, years) { if (!date) return { text:'未填寫', state:'', due:false }; const deadline = addYears(date, years); const today = new Date(); today.setHours(0,0,0,0); const days = Math.round((Date.UTC(deadline.getFullYear(),deadline.getMonth(),deadline.getDate()) - Date.UTC(today.getFullYear(),today.getMonth(),today.getDate())) / 86400000); return { text: deadline.toLocaleDateString('zh-TW'), state: days < 0 ? 'overdue' : days <= 30 ? 'soon' : '', label: days < 0 ? `已逾期 ${-days} 天` : days === 0 ? '今日到期' : days <= 30 ? `剩餘 ${days} 天` : '正常', due: days <= 30 }; }
let dueFilter = 'all';
function examsFor(e) { const age=currentAge(e); return {age, labor:exam(e.labor_exam_date, age>=65?1:age>=40?3:5), food:exam(e.food_exam_date,1)}; }
function overallState(labor, food) { return [labor,food].some(x=>x.state==='overdue') ? 'overdue' : [labor,food].some(x=>x.state==='soon') ? 'soon' : ''; }
function setDueFilter(value) { dueFilter = ['soon','overdue'].includes(value) ? value : 'all'; document.querySelectorAll('[data-due]').forEach(b=>b.setAttribute('aria-pressed', String(b.dataset.due===dueFilter))); render(); }
function render() {
  const term=$('search').value.trim().toLowerCase(); let soon=0, overdue=0; const visible=[];
  for (const e of employees) {
    const {age,labor,food}=examsFor(e); const state=overallState(labor,food);
    if (state==='overdue') overdue++; else if (state==='soon') soon++;
    if ((e.name+' '+e.employee_number).toLowerCase().includes(term) && (dueFilter==='all' || state===dueFilter)) visible.push({e,age,labor,food,state});
  }
  $('total').textContent=employees.length; $('soon').textContent=soon; $('overdue').textContent=overdue;
  $('chipAll').textContent=employees.length; $('chipSoon').textContent=soon; $('chipOverdue').textContent=overdue;
  const cell=(date,x)=>date ? `${escapeText(date)}<small>到期：${x.text}</small><span class="status ${x.state}">${x.label}</span>` : '<span class="muted">未填寫</span>';
  const badge=state=>`<span class="status row-status ${state}">${state==='overdue'?'已逾期':state==='soon'?'即將到期':'正常'}</span>`;
  $('rows').innerHTML=visible.map(({e,age,labor,food,state})=>`<tr><td><div class="who"><strong>${escapeText(e.name)}</strong>${badge(state)}</div><small>${escapeText(e.employee_number)}<span class="age-inline"> · ${age} 歲</span></small></td><td>${age} 歲</td><td>${cell(e.labor_exam_date,labor)}</td><td>${cell(e.food_exam_date,food)}</td><td><button class="link" data-edit="${e.id}">編輯</button><button class="link delete" data-delete="${e.id}">刪除</button></td></tr>`).join('');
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
  $('loginHint').textContent = reason || (mode === 'azure' ? '前往安全登入頁面，使用你的管理系統帳號和密碼。' : '請使用管理員帳號登入。');
  $('switchLogin').textContent = mode === 'azure' ? '改用電子郵件密碼登入' : '改用 Azure 安全登入';
  $('switchLogin').dataset.target = mode === 'azure' ? 'supabase' : 'azure';
}
async function azureLogin() {
  if (!identity) throw new Error('Azure 登入服務無法使用' + (azureInitError ? '：' + azureInitError : ''));
  await identity.loginRedirect({scopes:[window.AZURE_SITE_CONFIG.apiScope]});
}
async function switchToAzure(reason, redirect) {
  setLoginMode('azure', reason);
  if (redirect) { notice(reason + ' 正在前往 Azure 登入頁面…'); try { await azureLogin(); } catch (e) { notice('登入失敗：' + e.message); } }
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
async function load() { const data=await employeeStore.list(); if (!data) return; employees=data; render(); renderStaff(); renderHome(); }
function showLoggedIn(yes) { if(!yes) { window.PMSHost?.reset(); } $('login').hidden=yes; $('logout').hidden=!yes; $('sidebar').hidden=!yes; $('tabbar').hidden=!yes; document.body.classList.toggle('signed-in', yes); if (yes) { showAccount(); showPage('home'); } else { $('dashboard').hidden=true; $('staffPage').hidden=true; $('hrSwitch').hidden=true; $('homePage').hidden=true; $('couponPage').hidden=true; $('restaurantPage').hidden=true; $('add').hidden=true; $('pageCrumb').textContent=''; $('pageTitle').textContent='管理平台'; document.title='管理平台'; } }
// 側欄底部顯示目前登入的帳號與登入方式。
async function showAccount() {
  let name = '';
  try {
    if (authMode === 'azure') { const account = identity?.getActiveAccount() || identity?.getAllAccounts()[0]; name = account?.name || account?.username || ''; }
    else if (client) { const {data} = await client.auth.getUser(); name = data?.user?.email || ''; }
  } catch { /* 顯示預設名稱即可 */ }
  $('accountName').textContent = name || '管理員';
  $('accountName').title = name;
  $('accountAvatar').textContent = (name.trim()[0] || '管').toUpperCase();
  $('accountMode').textContent = authMode === 'azure' ? 'Azure 登入' : 'Supabase 登入';
}

async function start() {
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
  if (!authMode && (!window.supabase || !await supabaseReachable())) await switchToAzure('Supabase 登入目前無法回應，已切換為 Azure 安全登入。', false);
}

$('loginForm').addEventListener('submit', async event => {
  event.preventDefault(); notice('');
  const button = event.target.querySelector('button[type=submit]'); button.disabled = true;
  try { await supabaseLogin($('email').value.trim(), $('password').value); $('password').value=''; authMode='supabase'; showLoggedIn(true); await load(); }
  catch (e) { if (e instanceof SupabaseUnavailable) { $('password').value=''; await switchToAzure(e.message + '，已切換為 Azure 安全登入。', true); } else notice('登入或讀取失敗：' + e.message); }
  finally { button.disabled = false; }
});
$('azureLoginForm').addEventListener('submit', async event => { event.preventDefault(); notice(''); try { await azureLogin(); } catch (e) { notice('登入失敗：' + e.message); } });
$('switchLogin').onclick = () => { notice(''); setLoginMode($('switchLogin').dataset.target); };
$('logout').onclick = async () => {
  if (!window.PMSHost.canLeave()) return;
  const mode = authMode; employees=[]; authMode=''; showLoggedIn(false);
  if (mode === 'azure' && identity) { const account=identity.getActiveAccount() || identity.getAllAccounts()[0]; await identity.logoutRedirect({account, postLogoutRedirectUri:new URL('.', window.location.href).href}); return; }
  // 只登出這個瀏覽器；預設的全域登出會讓其他裝置、分頁的登入同時失效。
  if (client) await client.auth.signOut({scope:'local'});
  setLoginMode('supabase'); notice('已登出');
};
function openEditor(e) { const f=$('employeeForm'); f.reset();$('recordId').value=e.id;f.elements.name.value=e.name;f.elements.employee_number.value=e.employee_number;f.elements.age.value=currentAge(e);f.elements.labor_exam_date.value=e.labor_exam_date||'';f.elements.food_exam_date.value=e.food_exam_date||'';$('formTitle').textContent='編輯員工';$('editor').showModal(); }
$('add').onclick=()=>{ if (currentPage==='staff') { openStaffEditor(null); return; } $('employeeForm').reset();$('recordId').value='';$('formTitle').textContent='新增員工';$('editor').showModal(); };
$('close').onclick=$('cancel').onclick=()=>$('editor').close();
$('rows').onclick=async event=>{const id=event.target.dataset.edit||event.target.dataset.delete;if(!id)return;const e=employees.find(x=>String(x.id)===id);if(!e)return;if(event.target.dataset.delete){if(!confirm(`確定刪除「${e.name}」？此動作無法復原。`))return;try{await employeeStore.remove(id);await load();}catch(err){notice('刪除失敗：'+err.message);}return;} openEditor(e);};
$('employeeForm').onsubmit=async event=>{event.preventDefault();notice('');const f=event.target;const row={name:f.elements.name.value.trim(),employee_number:f.elements.employee_number.value.trim(),age_at_entry:Number(f.elements.age.value),age_entry_year:new Date().getFullYear(),labor_exam_date:f.elements.labor_exam_date.value||null,food_exam_date:f.elements.food_exam_date.value||null};if(!row.name||!row.employee_number){notice('姓名與員工編號不可空白。');return;}try{const id=$('recordId').value;if(id)await employeeStore.update(id,row);else await employeeStore.create(row);$('editor').close();await load();}catch(e){notice('儲存失敗：'+e.message);}};
$('search').oninput=render;
document.querySelectorAll('[data-due]').forEach(b=>b.addEventListener('click',()=>setDueFilter(b.dataset.due)));
