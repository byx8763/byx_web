// Each directly mounted page owns its settings, requests and cleanup callbacks.
export function createSettingsStore(host,onChange=()=>{},{delay=600}={}){
 // Changes save to the account automatically after a short pause; no Save button needed.
 const values=new Map(),dirty=new Map();let busy=false,failed=false,timer=null;
 const schedule=(ms=delay)=>{globalThis.clearTimeout(timer);timer=globalThis.setTimeout(()=>{timer=null;store.save();},ms);};
 const storage={values,dirty,getItem:key=>values.get(key)??null,setItem(key,value){values.set(key,String(value));dirty.set(key,String(value));failed=false;onChange('設定已變更，將自動儲存…');schedule();}};
 const store={storage,get busy(){return busy;},get failed(){return failed;},
  async load(){const data=await host.request('/pms/settings');for(const [key,value]of Object.entries(data.values))values.set(key,JSON.stringify(value));},
  flush(){globalThis.clearTimeout(timer);timer=null;return store.save();},
  async save(){
   if(busy||!dirty.size)return;busy=true;onChange('正在自動儲存設定…');const snapshot=new Map(dirty);
   try{await host.request('/pms/settings',{method:'PUT',body:{values:Object.fromEntries([...snapshot].map(([k,v])=>[k,JSON.parse(v)]))}});for(const [key,value]of snapshot)if(dirty.get(key)===value)dirty.delete(key);failed=false;onChange(dirty.size?'設定已變更，將自動儲存…':'設定已自動儲存至帳號');}
   catch(error){failed=true;onChange('自動儲存失敗：'+error.message+'。變更仍保留，請按「重試」。');}
   finally{busy=false;onChange(null);if(dirty.size&&!failed)schedule();}
  }};
 return store;
}
export function createContext(root,host){
 const controller=new AbortController(),cleanups=[],timers=new Set();let status,button,disposed=false;
 const paint=message=>{if(disposed)return;if(status&&message!==null)status.textContent=message||(settings.storage.dirty.size?'設定已變更，將自動儲存…':'已還原帳號設定，變更會自動儲存');if(button)button.hidden=!settings.failed||settings.busy;};
 const settings=createSettingsStore(host,paint);
 const context={root,storage:settings.storage,signal:controller.signal,
  onDispose(fn){if(disposed)fn();else cleanups.push(fn);},
  setTimeout(fn,ms){if(disposed)return null;const id=globalThis.setTimeout(()=>{timers.delete(id);if(!disposed)fn();},ms);timers.add(id);return id;},
  clearTimeout(id){globalThis.clearTimeout(id);timers.delete(id);},
  async fetch(input,options={}){controller.signal.throwIfAborted();const path=typeof input==='string'?input:null;
   if(!path?.startsWith('/api/'))throw Error('不支援的資料請求');
   options.signal?.throwIfAborted();const data=await host.request('/pms/'+path.slice(5));controller.signal.throwIfAborted();options.signal?.throwIfAborted();return Response.json(data);
  },
  // Pages that read and write their own backend data (GET / PUT / DELETE through the host's allowlist).
  async request(path,options={}){controller.signal.throwIfAborted();const data=await host.request(path,options);controller.signal.throwIfAborted();return data;},
  async prepare(useSettings){if(!useSettings)return;const bar=document.createElement('div');bar.className='pms-settings';bar.innerHTML='<strong>帳號設定</strong><span role="status" aria-live="polite">正在還原帳號設定…</span><button type="button" hidden>重試</button>';root.prepend(bar);status=bar.querySelector('span');button=bar.querySelector('button');button.onclick=()=>settings.flush();await settings.load();controller.signal.throwIfAborted();paint();},
  bindPreferences(key,ids){let saved={};try{saved=JSON.parse(settings.storage.getItem(key))||{};}catch{}
   for(const id of ids){const element=root.getElementById(id);if(!element)continue;if(typeof saved[id]==='string'){element.value=saved[id];element.dispatchEvent(new Event('change',{bubbles:true}));}element.addEventListener('change',()=>{saved[id]=element.value;settings.storage.setItem(key,JSON.stringify(saved));});}
  },
  // Pending changes keep saving after the page closes; only a failed save blocks leaving.
  hasUnsaved:()=>settings.storage.dirty.size>0,
  hasFailedSave:()=>settings.failed&&settings.storage.dirty.size>0,
  dispose(){if(disposed)return;disposed=true;if(settings.storage.dirty.size&&!settings.failed)settings.flush();controller.abort();for(const id of timers)globalThis.clearTimeout(id);timers.clear();for(const fn of cleanups)fn();for(const dialog of root.querySelectorAll('dialog[open]'))dialog.close();}
 };return context;
}
