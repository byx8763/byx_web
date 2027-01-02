/* 登入：畫面和流程與資料中心（store-data/）一致，同一張卡片提供電子郵件（Supabase）和公司登入（Azure，Entra External ID）。
   Supabase 無法回應時只提示改用公司登入，不自動跳轉。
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
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
// 有生日就算實際年齡；沒有的用登記時的年齡，每年 1 月 1 日加一歲；兩者都沒填是 null。
function ageFromBirthday(birthday) { const today = localToday(); return Number(today.slice(0,4)) - Number(birthday.slice(0,4)) - (today.slice(5) < birthday.slice(5) ? 1 : 0); }
function currentAge(e) { return e.birthday ? ageFromBirthday(e.birthday) : e.age_at_entry == null ? null : Number(e.age_at_entry) + new Date().getFullYear() - e.age_entry_year; }
function ageFields(age, birthday) { if (!birthday && String(age ?? '').trim() === '') return {age_at_entry:null, age_entry_year:null}; return {age_at_entry: birthday ? ageFromBirthday(birthday) : Number(age), age_entry_year: new Date().getFullYear()}; }
function addYears(date, years) { const [y,m,d] = date.split('-').map(Number); const last = new Date(y + years, m, 0).getDate(); return new Date(y + years, m - 1, Math.min(d,last)); }
function exam(date, years) { if (!date) return { text:'未填寫', state:'', due:false }; const deadline = addYears(date, years); const today = new Date(); today.setHours(0,0,0,0); const days = Math.round((Date.UTC(deadline.getFullYear(),deadline.getMonth(),deadline.getDate()) - Date.UTC(today.getFullYear(),today.getMonth(),today.getDate())) / 86400000); return { text: deadline.toLocaleDateString('zh-TW'), state: days < 0 ? 'overdue' : days <= 30 ? 'soon' : '', label: days < 0 ? `已逾期 ${-days} 天` : days === 0 ? '今日到期' : days <= 30 ? `剩餘 ${days} 天` : '正常', due: days <= 30 }; }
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
document.addEventListener('change', event => { const select=event.target.closest('[data-store-filter-select]'); if (!select) return; storeFilter=select.value; document.querySelectorAll('[data-store-filter-select]').forEach(s=>{s.value=storeFilter;}); renderStaff(); });
// 編輯視窗的「所屬店」：管理員可選任何店或未分店；一般帳號只能選自己的店。
function fillStoreSelect(select, current) {
  const codes = me.is_admin ? (window.StoreDirectory?.codes() || []) : (me.stores || []);
  const list = current && !codes.includes(current) ? [current, ...codes] : codes;
  select.innerHTML = (me.is_admin ? '<option value="">未分店</option>' : '') + list.map(c=>`<option value="${escapeText(c)}">${escapeText(storeName(c))}</option>`).join('');
  select.value = current || (me.is_admin ? '' : list[0] || '');
  select.closest('label').hidden = !me.is_admin && list.length <= 1;
}
const laborYears = age => age >= 65 ? 1 : age >= 40 ? 3 : 5;
// 年齡沒填就不知道勞工體檢幾年一次：超過最長的 5 年一定逾期，其餘不推估到期日。
function laborExam(date, age) { const result = exam(date, laborYears(age)); return !date || age !== null || result.state === 'overdue' ? result : {text:'', state:'', label:'填年齡後才能算', due:false}; }
function examsFor(e) { const age=currentAge(e); return {age, labor:laborExam(e.labor_exam_date, age), food:exam(e.food_exam_date,1)}; }
// 外籍勞工的工作證和居留證：效期當天仍有效；未填、30 天內到期（比照體檢）、已過期都要提醒。
const PERMITS = [['work_permit_expiry','工作證'],['residence_permit_expiry','居留證']];
function permitsOf(e) {
  if (!e.is_foreign) return [];
  return PERMITS.map(([field, name]) => { const date = e[field] || ''; return {name, date, ...(date ? exam(date, 0) : {text:'', state:'soon', label:'效期未填', due:true})}; });
}
const permitsDue = e => permitsOf(e).filter(p => p.due);
// 沒填也能儲存、只提醒要補的資料。
function missingInfo(e) { return [currentAge(e) === null && '生日或年齡', !e.labor_exam_date && '勞工體檢日期', !e.food_exam_date && '供膳體檢日期'].filter(Boolean); }
function overallState(labor, food) { return [labor,food].some(x=>x.state==='overdue') ? 'overdue' : [labor,food].some(x=>x.state==='soon') ? 'soon' : ''; }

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

/* ---------- 登入畫面 ---------- */
function loginError(message) { $('loginError').textContent = message; }
async function azureLogin() {
  if (!identity) throw new Error('公司登入服務無法使用' + (azureInitError ? '：' + azureInitError : ''));
  await identity.loginRedirect({scopes:[window.AZURE_SITE_CONFIG.apiScope]});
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
// 員工資料頁分成兩個權限：staff（職級與訓練）、health（體檢），有其中一個就能進頁面，只看得到有權限的欄位。
// 今日營業額排行只給 2026/12/31 用，1/2 起自動從選單消失；權限跟營業額分析相同。
const RANKING_ON = Date.now() < Date.parse('2027-01-02T00:00:00+08:00');
const GATED_PAGES = ['staff','coupons','restaurants','delivery','sales','product','revenue','ranking'];
const PAGE_GROUPS = {hr:['staff'], pms:['delivery','sales','product','revenue']};
const hasPermission = key => !!me.is_admin || !Array.isArray(me.pages) || me.pages.includes(key);
// 外賣紀錄預設不出現在選單，管理員在「帳號管理 › 選單顯示」打開後才看得到。
const CATERING_KEY = 'menu_catering';
const cateringOn = () => localStorage.getItem(CATERING_KEY) === '1';
function canView(page) { if (page === 'catering') return !!me.is_admin && cateringOn(); if (page === 'ranking') return RANKING_ON && hasPermission('revenue'); return !GATED_PAGES.includes(page) || hasPermission(page) || (page === 'staff' && hasPermission('health')); }
function applyPageAccess() {
  // 用樣式隱藏沒有權限的選單、捷徑與主畫面卡片（含之後才產生的 PMS 選單）。
  let style = document.getElementById('pageAccessStyle');
  if (!style) { style = document.createElement('style'); style.id = 'pageAccessStyle'; document.head.append(style); }
  const blocked = GATED_PAGES.filter(page => !canView(page));
  style.textContent = blocked.map(page => `button[data-page="${page}"]:not([data-tab-group]),[data-go="${page}"]{display:none!important}`).join('\n')
    + ['staff','health'].filter(key => !hasPermission(key)).map(key => `\n[data-need="${key}"]{display:none!important}`).join('')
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
  $('cateringNav').hidden = !canView('catering'); $('cateringShow').checked = cateringOn();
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
async function load() { await loadMe(); const data=canView('staff') ? await employeeStore.list() : []; if (!data) return; employees=data; if (me.missing) notice('這個帳號還沒有設定所屬店，請聯絡管理員。'); renderStoreFilters(); renderStaff(); renderHome(); loadPromos(); }
function showLoggedIn(yes) { if(!yes) { window.PMSHost?.reset(); document.body.classList.remove('access-ready'); } $('login').hidden=yes; $('logout').hidden=!yes; $('sidebar').hidden=!yes; $('mtop').hidden=!yes; $('tabbar').hidden=!yes; document.body.classList.toggle('signed-in', yes); if (yes) { showAccount(); showPage(pageFromHash()); } else { $('staffPage').hidden=true; $('accountsPage').hidden=true; $('loginsPage').hidden=true; window.LoginRecords?.reset(); $('homePage').hidden=true; hideCatering(); $('couponPage').hidden=true; $('restaurantPage').hidden=true; $('add').hidden=true; $('pageCrumb').textContent=''; $('pageTitle').textContent='管理平台'; document.title='管理平台'; } }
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
        if (check.error && (check.error.name === 'AuthSessionMissingError' || [401,403].includes(check.error.status))) { await client.auth.signOut({scope:'local'}); loginError('登入已失效，請重新登入。'); }
        else { authMode='supabase'; showLoggedIn(true); await load(); return; }
      }
    }
  } catch (e) { if (authMode) notice(e.message); else loginError(e.message); }
  document.body.classList.remove('auth-pending');
  if (!authMode && (!window.supabase || !await supabaseReachable())) { if (!authMode && !$('loginError').textContent) loginError('電子郵件登入目前無法回應，請改用公司登入。'); }
}

$('loginForm').addEventListener('submit', async event => {
  event.preventDefault(); notice(''); loginError(''); $('loginBtn').disabled = true;
  try { await supabaseLogin($('email').value.trim(), $('password').value); $('password').value=''; authMode='supabase'; showLoggedIn(true); await load(); }
  catch (e) { if (authMode) notice('讀取失敗：' + e.message); else loginError(e instanceof SupabaseUnavailable ? e.message + '，請改用公司登入。' : e.message); }
  finally { $('loginBtn').disabled = false; }
});
$('azureLoginBtn').addEventListener('click', async () => {
  notice(''); loginError(''); $('azureLoginBtn').disabled = true;
  try { await azureLogin(); } catch (e) { loginError('公司登入失敗：' + e.message); $('azureLoginBtn').disabled = false; }
});
// 從公司登入頁按「上一頁」回來時，瀏覽器可能直接還原離開前的畫面，要讓按鈕恢復可按。
window.addEventListener('pageshow', event => { if (event.persisted) $('azureLoginBtn').disabled = false; });
$('logout').onclick = async () => {
  if (!window.PMSHost.canLeave()) return;
  const mode = authMode; employees=[]; authMode=''; me={...ADMIN_ME}; window.Accounts?.applyMe(null); showLoggedIn(false);
  if (mode === 'azure' && identity) { const account=identity.getActiveAccount() || identity.getAllAccounts()[0]; await identity.logoutRedirect({account, postLogoutRedirectUri:new URL('.', window.location.href).href}); return; }
  // 只登出這個瀏覽器；預設的全域登出會讓其他裝置、分頁的登入同時失效。
  if (client) await client.auth.signOut({scope:'local'});
  loginError(''); notice('已登出');
};
$('add').onclick = () => openStaffEditor(null);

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
