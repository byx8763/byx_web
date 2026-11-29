export const number=v=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('zh-TW');
export const percent=v=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?'無資料':(Number(v)*100).toFixed(2)+'%';
export function normalizeResponse(kind,payload){
 if(payload?.success===false)throw Error(payload.msg||'來源查詢失敗');
 const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const list=(owner,key)=>{if(!object(owner)||!Object.hasOwn(owner,key))throw Error('來源資料格式不符');const value=owner[key];if(value===null)return [];if(!Array.isArray(value)||value.some(v=>!object(v)))throw Error('來源資料格式不符');return value;};
 if(kind==='forecast'){
  if(!Array.isArray(payload)||payload.some(p=>!object(p)||p.fsId==null||typeof p.fsName!=='string'||(p.data!=null&&!Array.isArray(p.data))||p.data?.some(r=>!object(r))))throw Error('來源資料格式不符');
  return payload.map(p=>({...p,data:p.data||[]}));
 }
 if(kind==='rates'){
  if(!object(payload)||!Object.hasOwn(payload,'data'))throw Error('來源資料格式不符');
  if(payload.data===null)return {...payload,data:{productList:[]}};
  const productList=list(payload.data,'productList');
  if(productList.some(p=>p.fsId==null||typeof p.fsName!=='string'))throw Error('來源資料格式不符');
  return {...payload,data:{...payload.data,productList}};
 }
 if(kind==='status'){const productList=list(payload?.data,'productList');if(productList.some(p=>p.productId==null||typeof p.productName!=='string'))throw Error('來源資料格式不符');return {...payload,data:{...payload.data,productList}};}
 if(kind==='cooking'){const rows=list(payload,'list');if(rows.some(p=>p.fsId==null))throw Error('來源資料格式不符');return {...payload,list:rows};}
 throw Error('未知資料來源');
}
export function productState(p,date){if(!/^\d{8}$/.test(p.openDate||'')||!/^\d{8}$/.test(p.closeDate||''))return '未知';return date<p.openDate?'尚未啟用':date>p.closeDate?'已關閉':'啟用中';}
export function budgetTotal(p,key,sumKey){if(p[sumKey]!=null)return p[sumKey];const values=(p.data||[]).map(r=>r[key]).filter(v=>typeof v==='number'&&Number.isFinite(v));return values.length?values.reduce((a,b)=>a+b,0):null;}
export function nameMap(forecasts=[],rates=[]){return new Map([...rates,...forecasts].map(p=>[String(p.fsId),p.fsName]));}
export function cookingName(row,names,products=[]){return names.get(String(row.fsId))||products.find(p=>p.fsId!=null&&String(p.fsId)===String(row.fsId))?.productName||`未對應產品（${row.fsId}）`;}
// Match explicit IDs first, then exact names. Ambiguous names are hidden only
// when every matching switch is closed, so an active variant is preserved.
export function matchingProducts(row,products,names=new Map()){
 if(row.productId!=null)return products.filter(p=>String(p.productId)===String(row.productId));
 const id=row.fsId==null?null:String(row.fsId);
 let matches=id===null?[]:products.filter(p=>p.fsId!=null&&String(p.fsId)===id);
 if(!matches.length&&id!==null)matches=products.filter(p=>p.productId!=null&&String(p.productId)===id);
 if(!matches.length){const name=row.fsName||names.get(id);if(name)matches=products.filter(p=>p.productName===name);}
 return matches;
}
export function isClosedProduct(row,products,date,names=new Map()){
 const matches=matchingProducts(row,products,names);
 return matches.length>0&&matches.every(p=>productState(p,date)==='已關閉');
}
export function isManuallyClosed(row,products,names,keys=new Set()){
 if(row.linkedFsIds?.some(id=>keys.has('fs:'+id)))return true;
 if(row.fsId!=null&&keys.has('fs:'+row.fsId))return true;
 if(row.productId!=null&&keys.has('product:'+row.productId))return true;
 return matchingProducts(row,products,names).some(p=>keys.has('product:'+p.productId));
}
export function isHiddenProduct(row,products,date,names=new Map(),keys=new Set()){
 return isManuallyClosed(row,products,names,keys)||isClosedProduct(row,products,date,names);
}
export function toggleManualProduct(row,products,names,keys){
 const next=new Set(keys);
 if(isManuallyClosed(row,products,names,keys)){
  next.delete(row.key);if(row.fsId!=null)next.delete('fs:'+row.fsId);if(row.productId!=null)next.delete('product:'+row.productId);
  row.linkedFsIds?.forEach(id=>next.delete('fs:'+id));
  matchingProducts(row,products,names).forEach(p=>next.delete('product:'+p.productId));
 }else next.add(row.key);
 return next;
}
export function manualProductCatalog(forecasts=[],rates=[],records=[],products=[],keys=new Set()){
 const names=nameMap(forecasts,rates),catalog=new Map(),matched=new Set();
 for(const row of [...forecasts,...rates,...records]){
  const key='fs:'+row.fsId;if(catalog.has(key))continue;
  const entry={key,fsId:String(row.fsId),fsName:names.get(String(row.fsId))||cookingName(row,names,products)};
  matchingProducts(entry,products,names).forEach(p=>matched.add(String(p.productId)));catalog.set(key,entry);
 }
 for(const p of products){if(matched.has(String(p.productId)))continue;const key='product:'+p.productId;catalog.set(key,{...p,key,fsName:p.productName});}
 for(const key of keys){if(!catalog.has(key))catalog.set(key,{key,fsName:'未在本次資料出現的產品',...(key.startsWith('fs:')?{fsId:key.slice(3)}:{productId:key.slice(8)})});}
 return [...catalog.values()].sort((a,b)=>a.fsName.localeCompare(b.fsName,'zh-Hant')||a.key.localeCompare(b.key));
}
const manualStorageKey=store=>'pms.manualClosed.v1:'+store;
const validManualKey=k=>typeof k==='string'&&/^(fs|product):[A-Za-z0-9_-]{1,128}$/.test(k);
export function loadManualClosed(storage,store){
 const raw=storage.getItem(manualStorageKey(store));if(raw===null)return new Set();
 const value=JSON.parse(raw);if(!Array.isArray(value)||!value.every(validManualKey))throw Error('手動開關設定格式不正確');return new Set(value);
}
export function saveManualClosed(storage,store,keys){
 const values=[...keys];if(!values.every(validManualKey))throw Error('手動開關編號不正確');storage.setItem(manualStorageKey(store),JSON.stringify(values));
}
export function switchProductCatalog(forecasts=[],rates=[],records=[],products=[],keys=new Set()){
 const names=nameMap(forecasts,rates),rows=products.map(p=>({...p,key:'product:'+p.productId,fsName:p.productName,linkedFsIds:[]})),byId=new Map(rows.map(p=>[String(p.productId),p]));
 for(const entry of manualProductCatalog(forecasts,rates,records,products,keys)){
  if(entry.fsId==null){if(!byId.has(String(entry.productId)))rows.push(entry);continue;}
  const matches=matchingProducts(entry,products,names);
  if(matches.length){for(const p of matches){const row=byId.get(String(p.productId));if(!row.linkedFsIds.includes(entry.fsId))row.linkedFsIds.push(entry.fsId);}}
  else rows.push(entry);
 }
 return rows;
}
export function loadCardHidden(storage,store){
 const raw=storage.getItem('pms.cardHidden.v1:'+store);if(raw===null)return new Set();const value=JSON.parse(raw);
 if(!Array.isArray(value)||!value.every(validManualKey))throw Error('時間卡顯示設定格式不正確');return new Set(value);
}
export function saveCardHidden(storage,store,keys){
 const values=[...keys];if(!values.every(validManualKey))throw Error('時間卡產品編號不正確');storage.setItem('pms.cardHidden.v1:'+store,JSON.stringify(values));
}
export function taipeiToday(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const part=type=>parts.find(p=>p.type===type).value;return `${part('year')}-${part('month')}-${part('day')}`;
}
export function reportPreset(kind,today=taipeiToday()){
 const shift=days=>{const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
 if(kind==='today')return [today,today];if(kind==='yesterday')return [shift(-1),shift(-1)];
 if(kind==='week')return [shift(-6),today];if(kind==='month')return [today.slice(0,7)+'-01',today];throw Error('未知期間');
}
export function resolveStore(value,stores=[]){
 const text=value.trim(),code=text.toUpperCase().match(/^(TW[A-Z]\d{3})(?:\s|·|$)/)?.[1];
 if(code)return stores.find(s=>s.code===code)||{code,name:''};
 const matches=stores.filter(s=>s.name===text);return matches.length===1?matches[0]:null;
}
