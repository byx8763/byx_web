import {taipeiToday,platform,cancelled,amountCents,summarize,money} from './model.mjs';
export async function mount(ctx){
const {root,fetch,storage:settingsStorage,bindPreferences,setTimeout,clearTimeout,onDispose}=ctx;
const $=id=>root.getElementById(id);
let stores=[],orders=[],loaded=false;
const esc=value=>String(value??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const platformLabel=row=>platform(row)==='OTHER'?row.FAName:platform(row);
const stateLabel=row=>cancelled(row)?'已取消':'未取消';
function message(text,error=false){$('message').hidden=!text;$('message').textContent=text;$('message').className='status'+(error?' error':'');}
function empty(text){$('rows').innerHTML='<tr><td colspan="8" class="empty">'+esc(text)+'</td></tr>';$('mobile-orders').innerHTML='<p class="empty">'+esc(text)+'</p>';}
function reset(){orders=[];loaded=false;for(const key of ['total','cancel','fp','ue'])$(key).textContent='—';for(const key of ['total','fp','ue']){$(key+'-amount').textContent='未取消金額 —';$(key+'-note').textContent='包含取消訂單';}$('cancel-note').textContent='FP 與 UE 合計';$('count').textContent='查詢後顯示資料';empty('尚無查詢結果');}
function renderSummary(){
 const summary=summarize(orders);
 for(const [id,key]of [['total','total'],['fp','FP'],['ue','UE']]){const item=summary[key];$(id).textContent=item.active+item.cancelled;$(id+'-amount').textContent='未取消金額 '+(item.missing?'無法計算':money(item.cents));$(id+'-note').textContent='未取消 '+item.active+' 筆 · 取消 '+item.cancelled+' 筆'+(item.missing?' · '+item.missing+' 筆金額缺漏':'');}
 $('cancel').textContent=summary.total.cancelled;$('cancel-note').textContent='FP '+summary.FP.cancelled+' 筆 · UE '+summary.UE.cancelled+' 筆';
}
function render(){
 if(!loaded)return;
 const query=$('search').value.trim().toLowerCase(),p=$('platform').value,state=$('state').value;
 const shown=orders.filter(row=>(!query||String(row.orderNumber??'').toLowerCase().includes(query)||String(row.FAOrderNumber??'').toLowerCase().includes(query))&&(!p||platform(row)===p)&&(!state||(state==='cancel'?cancelled(row):!cancelled(row))));
 $('count').textContent='顯示 '+shown.length+' / '+orders.length+' 筆';
 if(!shown.length){empty(orders.length?'沒有符合篩選條件的訂單':'當天沒有訂單資料');return;}
 const badge=row=>'<span class="tag '+(cancelled(row)?'cancelled':'')+'">'+stateLabel(row)+'</span>';
 const platformBadge=row=>'<span class="platform '+(platform(row)==='FP'?'fp':'')+'">'+esc(platformLabel(row))+'</span>';
 $('rows').innerHTML=shown.map(row=>'<tr><td>'+esc(row.storeCode)+'</td><td class="mono">'+esc(row.orderNumber)+'</td><td>'+platformBadge(row)+'</td><td class="mono">'+esc(row.FAOrderNumber)+'</td><td class="num">'+esc(money(amountCents(row.amount)))+'</td><td>'+esc(row.deliveryDateTime)+'</td><td>'+badge(row)+'</td><td>'+esc(row.cancelOrderDateTime||'—')+'</td></tr>').join('');
 $('mobile-orders').innerHTML=shown.map(row=>'<details class="order-card"><summary><span class="order-head">'+platformBadge(row)+'<strong>'+esc(money(amountCents(row.amount)))+'</strong></span><span class="order-identifiers"><span class="order-id-line"><span class="id-label">系統編號</span><span class="id-value">'+esc(row.orderNumber)+'</span></span><span class="order-id-line"><span class="id-label">平台編號</span><span class="id-value">'+esc(row.FAOrderNumber)+'</span></span></span><span class="order-bottom"><span>'+esc(row.deliveryDateTime)+'</span>'+badge(row)+'</span><span class="detail-hint">訂單明細</span></summary><dl><div><dt>門市</dt><dd>'+esc(row.storeCode)+'</dd></div><div><dt>系統訂單編號</dt><dd>'+esc(row.orderNumber)+'</dd></div><div><dt>平台訂單編號</dt><dd>'+esc(row.FAOrderNumber)+'</dd></div><div><dt>配送時間</dt><dd>'+esc(row.deliveryDateTime)+'</dd></div>'+(cancelled(row)?'<div><dt>取消時間</dt><dd>'+esc(row.cancelOrderDateTime)+'</dd></div>':'')+'</dl></details>').join('');
}
for(const id of ['search','platform','state'])$(id).addEventListener('input',render);
for(const id of ['store','date'])$(id).addEventListener('input',()=>{reset();$('context').textContent='查詢條件已變更，請按「查詢訂單」';message('');});
$('query').addEventListener('submit',async event=>{
 event.preventDefault();const store=stores.find(item=>item.code===$('store').value);if(!store){message('請從門市清單選擇有效的門市。',true);return;}
 const date=$('date').value;if(!date)return;reset();$('submit').disabled=true;$('submit').textContent='查詢中…';$('store').disabled=$('date').disabled=true;message('正在取得訂單資料…');$('context').textContent=store.name+'（'+store.code+'） · '+date;
 try{const response=await fetch('/api/orders?'+new URLSearchParams({storeCode:store.code,orderDate:date.replaceAll('-','')}),{cache:'no-store'});const data=await response.json();if(!response.ok||data.success!==true||!Array.isArray(data.list))throw Error(data.msg||'資料格式不正確');orders=data.list.sort((a,b)=>String(a.deliveryDateTime??'').localeCompare(String(b.deliveryDateTime??''))||String(a.orderNumber??'').localeCompare(String(b.orderNumber??'')));loaded=true;renderSummary();render();const other=orders.filter(row=>platform(row)==='OTHER').length;message((data.storedAt?'資料來自資料庫（打烊後抓取於 '+new Date(data.storedAt).toLocaleString('zh-TW',{hour12:false,timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+'）':'資料已更新 · '+new Date().toLocaleTimeString('zh-TW',{hour12:false,timeZone:'Asia/Taipei'}))+(other?'；另有其他平台 '+other+' 筆，不計入金額':''));}
 catch(error){message('查詢失敗：'+error.message+'。請稍後重試。',true);empty('無法取得資料，請重新查詢');}
 finally{$('submit').disabled=false;$('submit').textContent='查詢訂單';$('store').disabled=$('date').disabled=false;}
});
function renderStores(){const query=$('store-search').value.trim().toLowerCase(),selected=$('store').value;const matches=stores.filter(item=>!query||item.code.toLowerCase().includes(query)||item.name.toLowerCase().includes(query));$('store-count').textContent='（'+matches.length+' / '+stores.length+' 間）';$('store').innerHTML='<option value="">'+(matches.length?'請選擇門市':'找不到符合的門市')+'</option>'+matches.map(item=>'<option value="'+esc(item.code)+'">'+esc(item.code+' · '+item.name)+'</option>').join('');$('store').value=matches.some(item=>item.code===selected)?selected:'';}
$('store-search').addEventListener('input',()=>{renderStores();reset();$('context').textContent='請選擇門市後按「查詢訂單」';message('');});
$('date').value=taipeiToday();
try{const response=await fetch('/api/stores');if(!response.ok)throw Error();stores=await response.json();renderStores();const code=new URLSearchParams(location.search).get('storeCode')||'TWI214';const selected=stores.find(item=>item.code===code)||stores[0];if(selected){$('store').value=selected.code;$('query').requestSubmit();}else message('目前沒有可查詢的門市。',true);}
catch{message('無法載入門市清單，請重新整理網頁。',true);}
}
