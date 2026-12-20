import {groupCooking} from './live-model.mjs';
import {mountAutoRefresh} from './auto-refresh.mjs?v=direct1';
import {number,percent,productState,budgetTotal,nameMap,cookingName,isClosedProduct,normalizeResponse,isHiddenProduct,isManuallyClosed,manualProductCatalog,loadManualClosed,saveManualClosed,matchingProducts,toggleManualProduct,switchProductCatalog,loadCardHidden,saveCardHidden,taipeiToday,reportPreset,resolveStore} from './model.mjs';
export async function mount(ctx){
const {root,fetch,storage:settingsStorage,bindPreferences,setTimeout,clearTimeout,onDispose}=ctx;
const $=id=>root.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),compact=s=>s.replaceAll('-','');
let state={tab:'forecast',data:{},errors:{},query:null,stores:[],loading:false,manualKeys:new Set(),cardKeys:new Set(),manualStore:null,manualError:null},exportRows=[];
$('date').value=taipeiToday();
try{const saved=JSON.parse(settingsStorage.getItem('pms.reportRange.v1'));if(Array.isArray(saved)&&saved.length===2&&saved.every(v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v))&&saved[0]<=saved[1]){[$('start').value,$('end').value]=saved;}}catch{}
const initial=new URLSearchParams(location.search);if(['cooking','overview','status','manual'].includes(initial.get('tab')))state.tab=initial.get('tab')==='manual'?'status':initial.get('tab');if(/^TW[A-Z]\d{3}$/.test(initial.get('storeCode')||''))$('store').value=initial.get('storeCode');if(/^\d{8}$/.test(initial.get('dateAt')||''))$('date').value=initial.get('dateAt').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
const auto=mountAutoRefresh({context:ctx,host:$('autoControls'),run:()=>update(false,true),paused:()=>state.tab==='status'});
const descriptions={forecast:['每日產品下量','比較各產品的預估與實際數量，點選「時段明細」查看半小時紀錄。'],rates:['產品執行報表','依所選統計期間顯示 API 回傳比例，統一換算為百分比。'],cooking:['時間卡執行紀錄','依 fsId 對應產品名稱，保留完整執行紀錄與損耗標記。'],overview:['產品時間卡總覽','依產品顯示庫存、實際賣量及異常量；損耗標記為「是」的紀錄已隱藏。'],status:['產品開關','來源或手動產品開關關閉時，各資料分頁隱藏產品。時間卡顯示開關只控制總覽卡片。設定依門市分開，變更後會自動儲存至登入帳號。']};
const table=(headers,rows)=>rows.length?`<div class="tablewrap"><table><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div><div class="footnote">共 ${rows.length} 筆資料</div>`:'<div class="empty">沒有符合條件的資料</div>';
const pname=(name,id)=>`<span class="product">${esc(name)}</span><span class="sub">${esc(id)}</span>`;
const match=(...v)=>v.join(' ').toLowerCase().includes($('search').value.trim().toLowerCase());
const dateText=v=>/^\d{8}$/.test(v||'')?`${v.slice(0,4)}/${v.slice(4,6)}/${v.slice(6)}`:'—';
const time=v=>v?esc(String(v).includes(' ')?String(v).split(' ')[1]:v):'—';
const cookingMetrics=[['庫存','realTimeStock','var(--color-category-teal-mark)'],['實際賣量','sumActualSalesNum','var(--color-category-blue-mark)'],['異常量','sumErrorNum','var(--color-category-amber-mark)']];
function cookingGroups(){return groupCooking(state.data.forecast||[],state.data.cooking?.list||[],state.data.status?.data?.productList||[],state.query?.dateAt||'',state.manualKeys,state.cardKeys);}
function renderCookingGroups(){
 const groups=cookingGroups();
 exportRows=[['產品','fsId','開始烹調','完成烹調','保溫開始','到期時間','下量','使用量','來源']];
 for(const g of groups)for(const r of g.records)exportRows.push([g.name,g.id,r.startCookTime,r.endCookTime,r.startTime,r.expireAt,r.qty,r.useQty,r.source]);
 $('export').disabled=exportRows.length<2;
 $('content').innerHTML=groups.length?'<div class="product-groups integrated-groups">'+groups.map(g=>`<article class="product-group"><div class="group-heading"><h2>${esc(g.name)} <small>${esc(g.id)}</small></h2><span class="muted">${g.records.length} 筆紀錄</span></div><div class="group-metrics">${cookingMetrics.map(([title,key])=>`<div><span>${title}</span><strong>${state.errors.forecast?'—':number(g.forecast?.[key])}</strong></div>`).join('')}</div>${g.records.length?table(['開始烹調','完成烹調','到期時間','下量','使用量'],g.records.map(r=>[esc(r.startCookTime),esc(r.endCookTime),esc(r.expireAt),number(r.qty),number(r.useQty)])):'<div class="empty">目前沒有未標記損耗的時間卡。</div>'}</article>`).join('')+'</div>':'<div class="empty">'+($('search').value.trim()?'沒有符合條件的產品。':'所選日期沒有可顯示的產品與時間卡。')+'</div>';
}
function switchCatalog(){return switchProductCatalog(state.data.forecast,state.data.rates?.data?.productList,state.data.cooking?.list,state.data.status?.data?.productList,new Set([...state.manualKeys,...state.cardKeys]));}
function renderProductSwitches(){
 const products=state.data.status?.data?.productList||[],names=nameMap(state.data.forecast,state.data.rates?.data?.productList),rows=[];
 exportRows=[['產品','productId / fsId','來源狀態','啟用日期','關閉日期','手動產品開關','產品顯示','時間卡顯示開關']];
 for(const p of switchCatalog()){
  if(!match(p.fsName,p.productId,p.fsId,...(p.linkedFsIds||[])))continue;
  const matched=p.fsId!=null?matchingProducts(p,products,names):[p];
  const dates=matched.length===1?matched[0]:null;
  const statuses=matched.map(item=>productState(item,state.query.dateAt));
  const source=state.errors.status?'未知':statuses.length&&statuses.every(v=>v==='已關閉')?'已關閉':statuses.includes('啟用中')?'啟用中':statuses.length&&statuses.every(v=>v==='尚未啟用')?'尚未啟用':'未知';
  if($('statusFilter').value&&source!==$('statusFilter').value)continue;
  const manual=isManuallyClosed(p,products,names,state.manualKeys),cardOff=isManuallyClosed(p,products,names,state.cardKeys),hidden=source==='已關閉'||manual;
  const id=p.productId!=null?'productId '+p.productId+(p.linkedFsIds?.length?' · fsId '+p.linkedFsIds.join(', '):''):'fsId '+p.fsId;
  const control=(attribute,on,label)=>'<button type="button" role="switch" aria-checked="'+on+'" '+attribute+'="'+esc(p.key)+'" aria-label="'+esc(label+' '+p.fsName)+'" class="switch-control '+(on?'on':'off')+'">'+(on?'開啟':'關閉')+'</button>';
  rows.push([pname(p.fsName,id),'<span class="badge '+(source==='已關閉'?'off':source==='尚未啟用'?'pending':'')+'">'+source+'</span>',dateText(dates?.openDate),dateText(dates?.closeDate),control('data-manual-toggle',!manual,'手動產品開關'),hidden?'隱藏':'顯示',control('data-card-toggle',!cardOff,'時間卡顯示')+(hidden?'<span class="sub">產品已關閉</span>':'')]);
  exportRows.push([p.fsName,id,source,dateText(dates?.openDate),dateText(dates?.closeDate),manual?'關閉':'開啟',hidden?'隱藏':'顯示',cardOff?'關閉':'開啟']);
 }
 $('export').disabled=!rows.length;$('content').innerHTML=table(['產品 / productId','來源狀態','啟用日期','關閉日期','手動產品開關','產品顯示','時間卡顯示開關'],rows).replace('<div class="tablewrap">','<div class="tablewrap switch-table">')+'<div class="footnote">手動開啟不會覆蓋來源關閉。時間卡顯示關閉僅隱藏總覽卡片，完整時間卡紀錄仍保留。</div>';
}
function renderMetrics(){$('metrics').hidden=state.tab!=='rates';if(state.tab!=='rates')return;$('metrics').setAttribute('aria-label','期間比例摘要');const r=state.data.rates?.data,label=state.loading?'載入中…':state.errors.rates?'查詢失敗':null; $('metrics').innerHTML=[['執行率','executionRate','var(--color-category-teal-mark)','期間時間卡執行情況'],['異常率','errorRate','var(--color-category-amber-mark)','期間產品異常情況'],['損耗率','lossRate','var(--color-category-red-mark)','期間產品損耗情況']].map(([title,key,color,hint])=>`<article class="metric" style="--accent:${color}"><span>${title}</span><strong>${label||percent(r?.[key])}</strong><p>${hint}</p></article>`).join('');}
function render(){renderMetrics();const tab=state.tab;root.querySelector('.panelhead').hidden=tab==='overview';root.querySelector('.panel').classList.toggle('overview-panel',tab==='overview');$('reportRange').hidden=tab!=='rates';$('periodPresets').hidden=tab!=='rates';$('operationDate').hidden=tab==='rates';for(const id of ['start','end'])$(id).disabled=tab!=='rates';$('rangeLabel').textContent=state.query?(tab==='rates'?`統計期間 ${dateText(state.query.startDate)} – ${dateText(state.query.endDate)}`:`作業日 ${dateText(state.query.dateAt)}`):'';root.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);b.setAttribute('aria-pressed',String(b.dataset.tab===tab));});$('statusFilter').hidden=tab!=='status';$('panelTitle').textContent=descriptions[tab][0];$('panelHint').textContent=descriptions[tab][1];$('panelHint').hidden=!descriptions[tab][1];exportRows=[];$('export').disabled=true;
 if(state.loading){$('content').innerHTML='<div class="empty">正在查詢資料，請稍候…</div>';return;}
 if(tab!=='status'&&state.errors[tab==='overview'?'cooking':tab]){$('content').innerHTML=`<div class="empty">${esc(state.errors[tab==='overview'?'cooking':tab])}。<p>請稍後重試，或調整日期再查詢。</p><button data-retry>重試失敗項目</button></div>`;return;}
 if(!state.query){$('content').innerHTML='<div class="empty">選擇門市與日期後查詢</div>';return;}
 const products=state.data.status?.data?.productList||[],names=nameMap(state.data.forecast,state.data.rates?.data?.productList),closed=row=>isHiddenProduct(row,products,state.query.dateAt,names,state.manualKeys);
 if(tab!=='status')$('panelHint').textContent+=state.errors.status?' 來源開關查詢失敗，仍套用手動關閉設定。':' 已隱藏來源或手動關閉的產品；未能對應來源者依手動設定顯示。';
 if(state.manualError){$('panelHint').hidden=false;$('panelHint').textContent+=' '+state.manualError;}
 if(tab==='status'){renderProductSwitches();return;}
 let headers=[],rows=[];
 if(tab==='forecast'){headers=['產品 / fsId','預估銷量','實際銷量','預估下量','實際下量','損耗量','庫存','異常次數','明細'];for(const p of state.data.forecast||[]){if(closed(p)||!match(p.fsName,p.fsId))continue;const values=[p.fsName,p.fsId,budgetTotal(p,'budgetSalesNum','sumBudgetSalesNum'),p.sumActualSalesNum,budgetTotal(p,'budgetCookNum','sumBudgetCookNum'),p.sumActualCookNum,p.sumWasteNum,p.realTimeStock,p.sumErrorNum];rows.push([pname(p.fsName,p.fsId),...values.slice(2).map(number),`<button class="link" data-detail="${esc(p.fsId)}">時段明細</button>`]);exportRows.push(values);}exportRows.unshift(['產品','fsId',...headers.slice(1,-1)]);}
 if(tab==='rates'){headers=['產品 / fsId','執行率','異常率','損耗率'];for(const p of state.data.rates?.data?.productList||[]){if(closed(p)||!match(p.fsName,p.fsId))continue;const values=[percent(p.executionRate),percent(p.errorRate),percent(p.lossRate)];rows.push([pname(p.fsName,p.fsId),...values]);exportRows.push([p.fsName,p.fsId,...values]);}exportRows.unshift(['產品','fsId',...headers.slice(1)]);}

 if(tab==='overview'){renderCookingGroups();return;}
 if(tab==='cooking'){headers=['產品 / fsId','開始烹調','完成烹調','保溫開始','到期時間','下量','使用量','損耗標記','來源'];for(const r of [...(state.data.cooking?.list||[])].sort((a,b)=>String(b.startCookTime||'').localeCompare(String(a.startCookTime||'')))){const name=cookingName(r,names,state.data.status?.data?.productList);if(closed(r)||!match(name,r.fsId,r.seq))continue;const loss=r.isLoss===true?'是':r.isLoss===false?'否':'—';rows.push([pname(name,r.fsId),time(r.startCookTime),time(r.endCookTime),time(r.startTime),time(r.expireAt),number(r.qty),number(r.useQty),loss,esc(r.source)]);exportRows.push([name,r.fsId,r.startCookTime,r.endCookTime,r.startTime,r.expireAt,r.qty,r.useQty,loss,r.source]);}exportRows.unshift(['產品','fsId',...headers.slice(1)]);}


 const source=tab==='forecast'?state.data.forecast:tab==='cooking'?state.data.cooking?.list:state.data[tab]?.data?.productList;
 const empty=!source?.length?(tab==='rates'?'所選統計期間尚無產品比例資料。請調整期間或稍後更新。':tab==='cooking'?'所選作業日期尚無時間卡執行紀錄。':tab==='forecast'?'所選作業日期尚無預估下量資料。':'此門市尚無產品開關資料。'):$('search').value.trim()||tab==='status'&&$('statusFilter').value?'沒有符合搜尋或篩選條件的產品。':'符合資料的產品均已被來源或手動關閉。';
 $('export').disabled=rows.length===0;$('content').innerHTML=(rows.length?table(headers,rows):`<div class="empty">${empty}</div>`)+(tab==='forecast'?'<div class="footnote">預估總數缺值時以各時段加總；實際數量採用來源總計。庫存為來源回傳值。</div>':tab==='cooking'?'<div class="footnote">「損耗標記」原樣呈現 isLoss，不推算損耗數量。時間為來源 API 回傳時間。</div>':'');
}
async function update(retry=false,automatic=false){
 if(state.loading)return;
 let q=state.query;
 if(!retry&&!automatic){
  const selected=resolveStore($('store').value,state.stores),code=selected?.code;
  if(selected?.name)$('store').value=selected.code+' · '+selected.name;
  if(!/^TW[A-Z]\d{3}$/.test(code||'')){$('notice').innerHTML='<div class="notice error">請輸入有效店號，例如 TWI214。</div>';return;}
  if(!$('query').reportValidity())return;
  q={storeCode:code,dateAt:compact($('date').value),startDate:compact($('start').value),endDate:compact($('end').value)};
  if(state.tab!=='rates'&&(!/^\d{8}$/.test(q.startDate)||!/^\d{8}$/.test(q.endDate)||q.startDate>q.endDate)){q.startDate=state.query?.startDate||q.dateAt;q.endDate=state.query?.endDate||q.dateAt;}
  if(state.tab==='rates'&&q.startDate>q.endDate){$('notice').innerHTML='<div class="notice error">統計開始日期不可晚於結束日期。</div>';return;}
 }
 if(!q)return;
 const kinds=retry?Object.keys(state.errors):automatic?(state.tab==='overview'?['forecast','cooking']:[state.tab]):['status','forecast','rates','cooking'];if(!kinds.length)return;
 auto.cancel();state.loading=true;state.query=q;
 if(state.manualStore!==q.storeCode){
  state.manualStore=q.storeCode;state.manualError=null;
  try{state.manualKeys=loadManualClosed(settingsStorage,q.storeCode);}catch{state.manualKeys=new Set();state.manualError='無法讀取已儲存的手動產品開關設定。';}
  try{state.cardKeys=loadCardHidden(settingsStorage,q.storeCode);}catch{state.cardKeys=new Set();state.manualError=(state.manualError||'')+' 無法讀取時間卡顯示設定。';}
 }

 if(!retry&&!automatic){state.data={};state.errors={};}
 for(const kind of kinds){delete state.errors[kind];delete state.data[kind];}
 $('refresh').disabled=true;$('refresh').textContent='查詢中…';$('detail').close();
 $('storeTitle').textContent=(state.stores.find(s=>s.code===q.storeCode)?.name||q.storeCode)+' · '+q.storeCode;
 $('rangeLabel').textContent=`作業日 ${dateText(q.dateAt)} ｜ 比例 ${dateText(q.startDate)} – ${dateText(q.endDate)}`;
 $('stamp').textContent='正在查詢…';$('notice').innerHTML='<div class="notice">正在取得產品資料…</div>';render();
 try{
  await Promise.all(kinds.map(async kind=>{
   try{
    const params=new URLSearchParams({storeCode:q.storeCode,...(kind==='status'?{}:kind==='rates'?{startDate:q.startDate,endDate:q.endDate}:{dateAt:q.dateAt})});
    const response=await fetch('/api/'+kind+'?'+params,{signal:AbortSignal.timeout(35000)});
    let payload;try{payload=await response.json();}catch{throw Error(response.ok?'來源未回傳有效資料，請稍後重試':'查詢服務暫時無法使用（HTTP '+response.status+'）');}
    if(!response.ok)throw Error(payload.error||'查詢失敗（HTTP '+response.status+'）');
    state.data[kind]=normalizeResponse(kind,payload);
   }catch(e){state.errors[kind]=e.name==='TimeoutError'?'查詢逾時':e instanceof TypeError?'無法連線至資料服務，請稍後重試':e.message;}
  }));
 }finally{
  state.loading=false;$('storeTitle').textContent=(state.stores.find(s=>s.code===q.storeCode)?.name||q.storeCode)+' · '+q.storeCode;const fails=Object.entries(state.errors),r=state.data.rates?.data;
  const noRates=r&&['executionRate','errorRate','lossRate'].every(k=>r[k]==null)&&!r.productList.length;
  $('notice').innerHTML=fails.length?'<div class="notice error">'+fails.map(([k,v])=>esc(descriptions[k][0]+'：'+v)).join('；')+'。其他成功資料仍可查看。 <button data-retry>重試失敗項目</button></div>':noRates?'<div class="notice">所選統計期間尚無比例資料，其他資料可正常查看。可調整期間或稍後更新。</div>':'';
  $('stamp').textContent='本次查詢 '+new Date().toLocaleTimeString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})+(fails.length?' · 部分失敗':noRates?' · 查詢完成，比例尚無資料':' · 已更新');
  $('refresh').disabled=false;$('refresh').textContent='更新看板';render();auto.sync();
 }
}
$('query').addEventListener('submit',e=>{e.preventDefault();update();});root.querySelector('.tabs').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){state.tab=b.dataset.tab;render();auto.sync();}});$('search').addEventListener('input',render);$('statusFilter').addEventListener('change',render);
root.addEventListener('click',e=>{if(e.target.closest('[data-retry]'))update(true);});
$('content').addEventListener('click',e=>{const toggle=e.target.closest('[data-manual-toggle],[data-card-toggle]');if(toggle&&state.query&&!state.loading){
 const card=toggle.hasAttribute('data-card-toggle'),products=state.data.status?.data?.productList||[],names=nameMap(state.data.forecast,state.data.rates?.data?.productList),key=card?toggle.dataset.cardToggle:toggle.dataset.manualToggle;
 const row=switchCatalog().find(p=>p.key===key);if(!row)return;const keys=toggleManualProduct(row,products,names,card?state.cardKeys:state.manualKeys);
 try{if(card){saveCardHidden(settingsStorage,state.query.storeCode,keys);state.cardKeys=keys;}else{saveManualClosed(settingsStorage,state.query.storeCode,keys);state.manualKeys=keys;}state.manualError=null;}catch{state.manualError='產品開關儲存失敗，設定未變更。請稍後重試。';}render();return;
}const button=e.target.closest('[data-detail]');if(!button)return;const p=state.data.forecast.find(x=>String(x.fsId)===button.dataset.detail);if(!p||state.loading)return;$('detailTitle').textContent=p.fsName+' · '+dateText(state.query.dateAt);const data=p.data||[];const max=Math.max(1,...data.flatMap(r=>[r.budgetCookNum||0,r.actualCookNum||0]));$('detailBody').innerHTML='<div class="legend">淺綠：預估下量　深綠：實際下量</div><div class="chart">'+data.map((r,i)=>`<div class="barpair" title="${esc(r.timeName)} 預估 ${esc(r.budgetCookNum)} / 實際 ${esc(r.actualCookNum)}"><i style="height:${Math.max(0,Number(r.budgetCookNum)||0)/max*100}%"></i><i style="height:${Math.max(0,Number(r.actualCookNum)||0)/max*100}%"></i>${i%4===0?`<small>${esc(r.timeName?.slice(0,2))}</small>`:''}</div>`).join('')+'</div>'+table(['時段','預估銷量','實際銷量','預估下量','實際下量','損耗','庫存','異常'],data.map(r=>[esc(r.timeName?.replace(/^(\d{2})(\d{2})$/,'$1:$2')),...['budgetSalesNum','actualSalesNum','budgetCookNum','actualCookNum','wasteNum','realTimeStock','errorNum'].map(k=>number(r[k]))]));$('detail').showModal();});$('closeDetail').onclick=()=>$('detail').close();
$('export').onclick=()=>{if(exportRows.length<2)return;const csv='\ufeff'+exportRows.map(row=>row.map(v=>'"'+String(v??'').replace(/^[=+@\-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=`${state.query.storeCode}-${state.tab}-${state.tab==='rates'?state.query.startDate+'-'+state.query.endDate:state.query.dateAt}.csv`;a.click();onDispose(()=>URL.revokeObjectURL(url));setTimeout(()=>URL.revokeObjectURL(url),1000);};
function persistReportRange(){try{settingsStorage.setItem('pms.reportRange.v1',JSON.stringify([$('start').value,$('end').value]));}catch{}}
function syncPresets(){const current=[$('start').value,$('end').value];root.querySelectorAll('[data-period]').forEach(button=>{const preset=reportPreset(button.dataset.period);button.setAttribute('aria-pressed',String(current[0]===preset[0]&&current[1]===preset[1]));});}
$('periodPresets').onclick=e=>{const button=e.target.closest('[data-period]');if(!button)return;[$('start').value,$('end').value]=reportPreset(button.dataset.period);persistReportRange();syncPresets();};
for(const id of ['start','end'])$(id).addEventListener('change',()=>{persistReportRange();syncPresets();});syncPresets();
$('store').addEventListener('change',()=>{const selected=resolveStore($('store').value,state.stores);$('storeHint').hidden=Boolean(selected?.name);$('storeHint').textContent=selected?.name?selected.name+' · '+selected.code:'可輸入門市名稱或店號';});
bindPreferences("pms.productPreferences.v1",["store"]);
render();
fetch('/api/stores').then(r=>{if(!r.ok)throw Error('門市清單讀取失敗');return r.json();}).then(stores=>{state.stores=stores;$('stores').innerHTML=stores.map(s=>`<option value="${esc(s.code+' · '+s.name)}">${esc(s.name)}</option>`).join('');const selected=resolveStore($('store').value,stores);if(selected?.name){$('store').value=selected.code+' · '+selected.name;$('storeHint').textContent=selected.name+' · '+selected.code;$('storeHint').hidden=true;}}).catch(()=>{$('storeHint').hidden=false;$('storeHint').textContent='門市清單暫時無法取得，可直接輸入店號';}).finally(()=>update());
}
