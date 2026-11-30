export function taipeiToday(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const get=type=>parts.find(p=>p.type===type).value;return `${get('year')}-${get('month')}-${get('day')}`;
}
export const platform=row=>String(row.FAName??'').endsWith('-FP')?'FP':String(row.FAName??'').endsWith('-UE')?'UE':'OTHER';
export const cancelled=row=>row.cancelOrderDateTime!=null&&String(row.cancelOrderDateTime).trim()!=='';
export function amountCents(value){
 if(typeof value==='string'){value=value.trim();if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value))return null;value=Number(value.replaceAll(',',''));}
 if(typeof value!=='number'||!Number.isFinite(value))return null;
 const cents=Math.round(value*100);return Number.isSafeInteger(cents)?cents:null;
}
export function summarize(orders){
 const result={FP:{cents:0,active:0,cancelled:0,missing:0},UE:{cents:0,active:0,cancelled:0,missing:0}};
 for(const row of orders){const p=platform(row);if(!result[p])continue;const s=result[p];if(cancelled(row)){s.cancelled++;continue;}s.active++;const cents=amountCents(row.amount);if(cents===null)s.missing++;else s.cents+=cents;}
 result.total={cents:result.FP.cents+result.UE.cents,active:result.FP.active+result.UE.active,cancelled:result.FP.cancelled+result.UE.cancelled,missing:result.FP.missing+result.UE.missing};return result;
}
export const money=cents=>cents===null?'—':'NT$ '+(cents/100).toLocaleString('zh-TW',{minimumFractionDigits:cents%100===0?0:2,maximumFractionDigits:2});
