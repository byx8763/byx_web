import {isHiddenProduct,isManuallyClosed,nameMap,cookingName} from './model.mjs';
export function groupCooking(forecasts,records,products,date,manualKeys=new Set(),cardHiddenKeys=new Set()){
 const names=nameMap(forecasts),groups=new Map();
 const hidden=p=>isHiddenProduct(p,products,date,names,manualKeys)||isManuallyClosed(p,products,names,cardHiddenKeys);
 for(const p of forecasts){if(hidden(p))continue;groups.set(String(p.fsId),{id:String(p.fsId),name:p.fsName,forecast:p,records:[]});}
 for(const r of records){if(r.isLoss===true||hidden(r))continue;const id=String(r.fsId);if(!groups.has(id))groups.set(id,{id,name:cookingName(r,names,products),forecast:null,records:[]});groups.get(id).records.push(r);}
 return [...groups.values()].map(g=>({...g,records:g.records.sort((a,b)=>String(b.startCookTime||'').localeCompare(String(a.startCookTime||'')))})).sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant'));
}
export function sumForecast(groups,key){const values=groups.map(g=>g.forecast?.[key]).filter(v=>typeof v==='number'&&Number.isFinite(v));return values.length?values.reduce((a,b)=>a+b,0):null;}
