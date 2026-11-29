export function validMinutes(value){const n=Number(value);return Number.isInteger(n)&&n>=0&&n<=1440?n:null;}
export class RefreshTimer{
 constructor({run,paused=()=>false,setTimer=(fn,ms)=>setTimeout(fn,ms),clearTimer=id=>clearTimeout(id)}){Object.assign(this,{run,paused,setTimer,clearTimer});this.minutes=0;this.handle=null;this.running=false;this.generation=0;}
 cancel(){this.generation++;if(this.handle!==null)this.clearTimer(this.handle);this.handle=null;}
 setMinutes(value){const minutes=validMinutes(value);if(minutes===null)throw Error('請輸入 0 至 1440 的整數分鐘');this.minutes=minutes;this.schedule();}
 schedule(){this.cancel();if(!this.minutes||this.paused()||this.running)return;const generation=this.generation;this.handle=this.setTimer(async()=>{this.handle=null;if(generation!==this.generation||this.paused())return;this.running=true;try{await this.run();}finally{this.running=false;this.schedule();}},this.minutes*60000);}
}
export function mountAutoRefresh({context,host,run,paused=()=>false}){
 const {root,storage:settingsStorage,onDispose,setTimeout,clearTimeout}=context;
 host.innerHTML='<button type="button" id="autoSettings">自動更新：關閉</button><span class="auto-note" id="autoNote">僅在本頁開啟時執行</span>';
 const dialog=document.createElement('dialog');dialog.className='auto-dialog';dialog.innerHTML='<form id="autoForm"><h2>自動更新設定</h2><label>更新間隔（分鐘）<input id="autoMinutes" type="number" min="0" max="1440" step="1" value="0" required></label><p class="muted">輸入 0 關閉，或設定 1–1440 分鐘。每次查詢完成後再開始計時。</p><p id="autoError" role="alert"></p><div class="dialog-actions"><button type="button" id="autoCancel">取消</button><button class="primary">套用設定</button></div></form>';root.append(dialog);
 const button=host.querySelector('button'),input=dialog.querySelector('input'),note=host.querySelector('#autoNote');
 const timer=new RefreshTimer({run,paused,setTimer:setTimeout,clearTimer:clearTimeout});
 const saved=Number(settingsStorage.getItem("pms.productRefresh.v1"));if(validMinutes(saved)!==null)timer.minutes=saved;
 const sync=()=>{timer.schedule();button.textContent=timer.minutes?`自動更新：每 ${timer.minutes} 分鐘`:'自動更新：關閉';host.hidden=paused();note.textContent=timer.minutes?'依上次查詢條件更新，僅在本頁開啟時執行':'僅在本頁開啟時執行';};
 button.onclick=()=>{input.value=timer.minutes;dialog.querySelector('#autoError').textContent='';dialog.showModal();};dialog.querySelector('#autoCancel').onclick=()=>dialog.close();
 dialog.querySelector('form').onsubmit=e=>{e.preventDefault();try{timer.setMinutes(input.value);settingsStorage.setItem("pms.productRefresh.v1",JSON.stringify(timer.minutes));dialog.close();sync();}catch(error){dialog.querySelector('#autoError').textContent=error.message;}};
 onDispose(()=>timer.cancel());sync();return {sync,cancel:()=>timer.cancel()};
}
