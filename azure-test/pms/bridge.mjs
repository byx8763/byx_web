const host=window.parent!==window?window.parent.PMSHost:null;
const nativeFetch=window.fetch.bind(window);
export const storage={values:new Map(),dirty:new Map(),getItem(key){return this.values.get(key)??null;},setItem(key,value){this.values.set(key,String(value));this.dirty.set(key,String(value));paint();}};
let status,button,busy=false;
window.PMSSettings={hasUnsaved:()=>storage.dirty.size>0};
function paint(message){if(status)status.textContent=message||(storage.dirty.size?'設定已變更，請儲存至帳號':'已還原帳號設定');if(button)button.disabled=busy||!storage.dirty.size;}
export async function saveSettings(){
  if(busy||!storage.dirty.size)return;
  const snapshot=new Map(storage.dirty);busy=true;paint('正在儲存設定…');
  try{
    await host.request('/pms/settings',{method:'PUT',body:{values:Object.fromEntries([...snapshot].map(([k,v])=>[k,JSON.parse(v)]))}});
    for(const [key,value] of snapshot)if(storage.dirty.get(key)===value)storage.dirty.delete(key);
    paint(storage.dirty.size?'仍有新變更，請再次儲存':'設定已儲存至帳號');
  }catch(error){paint('儲存失敗：'+error.message+'。變更仍保留，請重試。');}
  finally{busy=false;if(button)button.disabled=!storage.dirty.size;}
}
export async function prepare(settings=false){
  const style=document.createElement('style');style.textContent='body>header,#app>header{display:none!important}.pms-settings{display:flex;gap:16px;align-items:center;flex-wrap:wrap;padding:16px 4vw;background:#fff;border-bottom:1px solid #dce4ec;font:16px system-ui;color:#182b38}.pms-settings button{font:inherit;background:#087e70;color:#fff;padding:10px 18px;border:0;border-radius:8px;cursor:pointer}.pms-settings button:disabled{opacity:.55;cursor:default}.pms-settings a{color:#087e70}';document.head.append(style);
  if(!host){document.body.innerHTML='<main><h1>請從管理平台開啟看板</h1><a href="../../index.html">返回管理平台</a></main>';throw Error('請先登入管理平台');}
  window.fetch=async(input,options={})=>{
    const path=typeof input==='string'?input:null;
    if(!path?.startsWith('/api/'))return nativeFetch(input,options);
    const signal=options.signal;signal?.throwIfAborted();
    const result=await host.request('/pms/'+path.slice(5));signal?.throwIfAborted();return Response.json(result);
  };
  if(settings){
    const bar=document.createElement('div');bar.className='pms-settings';bar.innerHTML='<strong>帳號設定</strong><button type="button" disabled>儲存設定</button><span role="status" aria-live="polite">正在還原帳號設定…</span>';document.body.prepend(bar);status=bar.querySelector('span');button=bar.querySelector('button');button.onclick=saveSettings;
    try{const data=await host.request('/pms/settings');for(const [key,value]of Object.entries(data.values))storage.values.set(key,JSON.stringify(value));paint();}
    catch(error){paint('無法還原設定：'+error.message+'。請重新載入後再試。');const retry=document.createElement('button');retry.textContent='重新載入';retry.onclick=()=>location.reload();bar.append(retry);throw error;}
    window.addEventListener('beforeunload',event=>{if(storage.dirty.size){event.preventDefault();event.returnValue='';}});
  }
}
export function bindPreferences(key,ids){
  let saved={};try{saved=JSON.parse(storage.getItem(key))||{};}catch{}
  for(const id of ids){const element=document.getElementById(id);if(!element)continue;
    if(typeof saved[id]==='string'){element.value=saved[id];element.dispatchEvent(new Event('change',{bubbles:true}));}
    element.addEventListener('change',()=>{saved[id]=element.value;storage.setItem(key,JSON.stringify(saved));});
  }
}
