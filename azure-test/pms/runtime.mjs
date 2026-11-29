// Each directly mounted page owns its settings, requests and cleanup callbacks.
export function createSettingsStore(host,onChange=()=>{}){
 const values=new Map(),dirty=new Map();let busy=false;
 const storage={values,dirty,getItem:key=>values.get(key)??null,setItem(key,value){values.set(key,String(value));dirty.set(key,String(value));onChange();}};
 return {storage,get busy(){return busy;},async load(){const data=await host.request('/pms/settings');for(const [key,value]of Object.entries(data.values))values.set(key,JSON.stringify(value));},async save(){
  if(busy||!dirty.size)return;busy=true;onChange('正在儲存設定…');const snapshot=new Map(dirty);
  try{await host.request('/pms/settings',{method:'PUT',body:{values:Object.fromEntries([...snapshot].map(([k,v])=>[k,JSON.parse(v)]))}});for(const [key,value]of snapshot)if(dirty.get(key)===value)dirty.delete(key);onChange(dirty.size?'仍有新變更，請再次儲存':'設定已儲存至帳號');}
  catch(error){onChange('儲存失敗：'+error.message+'。變更仍保留，請重試。');}
  finally{busy=false;onChange(null);}
 }};
}
export function createContext(root,host){
 const controller=new AbortController(),cleanups=[],timers=new Set();let status,button,disposed=false;
 const paint=message=>{if(disposed)return;if(status&&message!==null)status.textContent=message||(settings.storage.dirty.size?'設定已變更，請儲存至帳號':'已還原帳號設定');if(button)button.disabled=settings.busy||!settings.storage.dirty.size;};
 const settings=createSettingsStore(host,paint);
 const context={root,storage:settings.storage,signal:controller.signal,
  onDispose(fn){if(disposed)fn();else cleanups.push(fn);},
  setTimeout(fn,ms){if(disposed)return null;const id=globalThis.setTimeout(()=>{timers.delete(id);if(!disposed)fn();},ms);timers.add(id);return id;},
  clearTimeout(id){globalThis.clearTimeout(id);timers.delete(id);},
  async fetch(input,options={}){controller.signal.throwIfAborted();const path=typeof input==='string'?input:null;
   if(!path?.startsWith('/api/'))throw Error('不支援的資料請求');
   options.signal?.throwIfAborted();const data=await host.request('/pms/'+path.slice(5));controller.signal.throwIfAborted();options.signal?.throwIfAborted();return Response.json(data);
  },
  async prepare(useSettings){if(!useSettings)return;const bar=document.createElement('div');bar.className='pms-settings';bar.innerHTML='<strong>帳號設定</strong><button type="button" disabled>儲存設定</button><span role="status" aria-live="polite">正在還原帳號設定…</span>';root.prepend(bar);status=bar.querySelector('span');button=bar.querySelector('button');button.onclick=()=>settings.save();await settings.load();controller.signal.throwIfAborted();paint();},
  bindPreferences(key,ids){let saved={};try{saved=JSON.parse(settings.storage.getItem(key))||{};}catch{}
   for(const id of ids){const element=root.getElementById(id);if(!element)continue;if(typeof saved[id]==='string'){element.value=saved[id];element.dispatchEvent(new Event('change',{bubbles:true}));}element.addEventListener('change',()=>{saved[id]=element.value;settings.storage.setItem(key,JSON.stringify(saved));});}
  },
  hasUnsaved:()=>settings.storage.dirty.size>0,
  dispose(){if(disposed)return;disposed=true;controller.abort();for(const id of timers)globalThis.clearTimeout(id);timers.clear();for(const fn of cleanups)fn();for(const dialog of root.querySelectorAll('dialog[open]'))dialog.close();}
 };return context;
}
