/* The dashboards borrow the signed-in host's API; credentials stay in this window. */
(() => {
  const pages = {delivery:['外送訂單','Foodpanda / UberEats 外送訂單','delivery-orders'],sales:['銷售報表','TC Sales 報表與多店比較','sales-dashboard'],product:['產品管理','預估下量、執行報表與產品設定','product-dashboard'],revenue:['營業額分析','每日營業額與每小時明細','revenue-analysis']};
  if(RANKING_ON) pages.ranking=['今日營業額排行','12/31 門市排名與全市場加總','today-ranking'];
  const icon=key=>`<svg class="icon" aria-hidden="true"><use href="#i-${key}"/></svg>`;
  let generation = 0;
  const section = document.createElement('section');
  section.id = 'pmsPage'; section.hidden = true;
  document.querySelector('.shell').append(section);
  const group = document.createElement('div'); group.className = 'pms-menu';
  group.innerHTML = '<p class="nav-label pms-menu-label">PMS 營運</p>'+Object.entries(pages).map(([key,[title]])=>`<button class="nav-item" data-page="${key}">${icon(key==='ranking'?'star':key)}${title}</button>`).join('');
  document.querySelector('#sidebar nav').append(group);
  const shortcuts = document.querySelector('.shortcut-grid');
  if(shortcuts) shortcuts.insertAdjacentHTML('beforeend',Object.entries(pages).map(([key,[title,description]])=>`<button class="shortcut" data-go="${key}"><strong>${icon(key==='ranking'?'star':key)}${title}</strong><span>${description}</span></button>`).join(''));
  const style = document.createElement('link'); style.rel='stylesheet'; style.href=new URL('host.css?v=mui20261220',document.currentScript.src).href; document.head.append(style);
  const base = new URL('.',document.currentScript.src);
  // 看板在 shadow DOM 裡，Master UI 的元件 class 進不去；master.css 用繼承進來的 Master UI 變數做出同樣的外觀，載入一次後各看板共用。
  let sharedSheet=null;
  const masterSheet=()=>sharedSheet??=fetch(new URL('master.css?v=mui20261220',base)).then(response=>{if(!response.ok)throw Error();return response.text();}).then(text=>{const sheet=new CSSStyleSheet();sheet.replaceSync(text);return sheet;}).catch(()=>{sharedSheet=null;return null;});
  let activeContext=null,viewGeneration=0;
  const dispose=()=>{viewGeneration++;activeContext?.dispose();activeContext=null;section.replaceChildren();};
  window.addEventListener('beforeunload',event=>{if(activeContext?.hasUnsaved()){event.preventDefault();event.returnValue='';}});
  window.PMSHost = {
    async request(path, options={}) {
      if(!/^\/(pms\/(stores|orders|sales|status|forecast|rates|cooking|settings)|revenue\/(overview|range|config|stores|override|archives|archive|refresh))(\?|$)/.test(path)) throw Error('無效的 PMS 請求');
      const current = generation;
      let data;
      if(authMode==='azure') data=await api(path,options.method||'GET',options.body);
      else {
        if(!client) throw Error('請先登入');
        const {data:session,error}=await client.auth.getSession();
        if(error||!session.session) throw Error('登入已過期，請重新登入');
        const response=await fetch('https://byx-c4amh3a7dse0hfbz.southeastasia-01.azurewebsites.net/api'+path,{method:options.method||'GET',headers:{Authorization:'Bearer '+session.session.access_token,apikey:localStorage.getItem('health_public_key'),'Content-Type':'application/json'},...(options.body?{body:JSON.stringify(options.body)}:{})});
        try{data=await response.json();}catch{throw Error('PMS 服務暫時無法使用（'+response.status+'）');}if(response.status===401) throw Error('登入已失效，請登出後重新登入');if(!response.ok) throw Error(data.error||data.msg||'PMS 服務發生錯誤');
      }
      if(current!==generation||!data) throw Error('登入狀態已變更，請重新開啟看板');
      return data;
    },
    async showPage(page) {
      section.hidden=!pages[page];
      if(!pages[page]) {dispose();delete section.dataset.page;return;}
      if(section.dataset.page===page&&section.firstChild)return;
      dispose();section.dataset.page=page;const current=viewGeneration;
      const loading=document.createElement('p');loading.setAttribute('role','status');loading.textContent='正在載入'+pages[page][0]+'…';section.append(loading);
      try{
        const [{createContext},view,sheet]=await Promise.all([import(new URL('runtime.mjs?v=revenue20261204',base)),import(new URL(pages[page][2]+'/view.mjs?v=revenue20261229',base)),masterSheet()]);
        if(current!==viewGeneration)return;
        const element=document.createElement('div');element.className='pms-view';
        // Native same-document components isolate styles and IDs without a nested document.
        const root=element.attachShadow({mode:'open'});if(sheet)root.adoptedStyleSheets=[sheet];window.TableSort?.watch(root);section.replaceChildren(element);activeContext=createContext(root,window.PMSHost);
        await view.mount(activeContext);
      }catch(error){if(current!==viewGeneration)return;activeContext?.dispose();activeContext=null;section.replaceChildren();const message=document.createElement('p');message.setAttribute('role','alert');message.textContent='無法載入看板：'+error.message;const retry=document.createElement('button');retry.textContent='重試';retry.className='btn';retry.onclick=()=>{delete section.dataset.page;window.PMSHost.showPage(page);};section.append(message,retry);}
    },
    canLeave(page){if(page&&page===section.dataset.page)return true;return !activeContext?.hasFailedSave()||confirm('設定自動儲存失敗，離開後這些變更不會保留。確定離開此頁面？');},
    reset(){generation++;dispose();section.hidden=true;delete section.dataset.page;}
  };
})();
