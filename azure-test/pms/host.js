/* The dashboards borrow the signed-in host's API; credentials stay in this window. */
(() => {
  const pages = {delivery:['外送訂單','Foodpanda / UberEats 外送訂單','delivery-orders'],sales:['銷售報表','TC Sales 報表與多店比較','sales-dashboard'],product:['產品管理','預估下量、執行報表與產品設定','product-dashboard']};
  let generation = 0;
  const section = document.createElement('section');
  section.id = 'pmsPage'; section.hidden = true;
  document.querySelector('.shell').append(section);
  const group = document.createElement('div'); group.className = 'pms-menu';
  group.innerHTML = '<p class="pms-menu-label">PMS 營運</p>'+Object.entries(pages).map(([key,[title]])=>`<button class="nav-item" data-page="${key}">${title}</button>`).join('');
  document.querySelector('#sidebar nav').append(group);
  const shortcuts = document.querySelector('.shortcut-grid');
  if(shortcuts) shortcuts.insertAdjacentHTML('beforeend',Object.entries(pages).map(([key,[title,description]])=>`<button class="shortcut" data-go="${key}"><strong>${title}</strong><span>${description}</span></button>`).join(''));
  const style = document.createElement('link'); style.rel='stylesheet'; style.href=new URL('host.css',document.currentScript.src).href; document.head.append(style);
  const base = new URL('.',document.currentScript.src);
  window.PMSHost = {
    async request(path, options={}) {
      if(!/^\/pms\/(stores|orders|sales|status|forecast|rates|cooking|settings)(\?|$)/.test(path)) throw Error('無效的 PMS 請求');
      const current = generation;
      let data;
      if(window.AZURE_SITE_CONFIG) data=await api(path,options.method||'GET',options.body);
      else {
        if(!client) throw Error('請先登入');
        const {data:session,error}=await client.auth.getSession();
        if(error||!session.session) throw Error('登入已過期，請重新登入');
        const response=await fetch('https://byx-c4amh3a7dse0hfbz.southeastasia-01.azurewebsites.net/api'+path,{method:options.method||'GET',headers:{Authorization:'Bearer '+session.session.access_token,apikey:localStorage.getItem('health_public_key'),'Content-Type':'application/json'},...(options.body?{body:JSON.stringify(options.body)}:{})});
        data=await response.json();if(!response.ok) throw Error(data.error||data.msg||'PMS 服務發生錯誤');
      }
      if(current!==generation||!data) throw Error('登入狀態已變更，請重新開啟看板');
      return data;
    },
    showPage(page) {
      section.hidden=!pages[page];
      // Unmount on navigation so hidden dashboards cannot keep refreshing or saving.
      if(!pages[page]) {section.replaceChildren(); return;}
      if(section.dataset.page!==page||!section.firstChild){
        section.dataset.page=page;
        const frame=document.createElement('iframe');frame.title=pages[page][0];frame.className='pms-frame';frame.src=new URL(pages[page][2]+'/index.html',base).href;section.replaceChildren(frame);
      }
    },
    canLeave(page){if(page&&page===section.dataset.page)return true;const frame=section.querySelector('iframe');return !frame?.contentWindow.PMSSettings?.hasUnsaved()||confirm('有尚未儲存至帳號的設定，確定離開此頁面？');},
    reset(){generation++;section.replaceChildren();section.hidden=true;delete section.dataset.page;}
  };
})();
