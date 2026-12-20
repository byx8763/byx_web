// 版面樣式；顏色、字級、按鈕和輸入框的外觀在 ../master.css（跟著管理平台的 Master UI 主題）。
import {mount as mountApp} from "./app.js?v=mui20261220";
const CSS=`
:host{container-type:inline-size;container-name:delivery}
p{margin:0;line-height:1.7}
label{display:block;margin-bottom:8px}
input,select{width:100%}
.query{margin:0 0 20px;padding:20px;display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr) auto;gap:16px;align-items:end}
.query>div{min-width:0}
#store-search{margin-bottom:10px}
#store-count{font-weight:400;color:var(--color-text-muted)}
.context{font-size:var(--font-size-secondary);overflow-wrap:anywhere}
.status{padding:10px 14px;font-size:var(--font-size-secondary);margin-top:12px;line-height:1.6}

.cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:18px 0}
.card{min-width:0;padding:18px 20px}
.label{display:flex;align-items:center;gap:8px}
.label::before{content:'';width:8px;height:8px;border-radius:50%;flex:none;background:var(--mark,var(--color-text-strong))}
.card.cancel{--mark:var(--color-danger)}
.card.fp{--mark:var(--color-category-pink-mark,#d84f8d)}
.card.ue{--mark:var(--color-category-green-mark,#2b9e71)}
.label{font-size:var(--font-size-secondary);color:var(--color-text-muted)}
.value{display:flex;align-items:baseline;gap:5px;flex-wrap:wrap;font-size:1.9rem;font-weight:600;color:var(--color-text-strong);margin:8px 0 6px;font-variant-numeric:tabular-nums;line-height:1.2}
.value>span:last-child{min-width:0;overflow-wrap:anywhere}
.currency{font-size:var(--font-size-secondary);font-weight:600}
.summary-amount{font-size:var(--font-size-secondary);font-weight:600;color:var(--color-text-strong);line-height:1.7;margin-bottom:4px;overflow-wrap:anywhere}
.card small{font-size:var(--font-size-caption);color:var(--color-text-muted);line-height:1.6;display:block}

.panel{overflow:hidden}
.panel-head{padding:18px 20px;display:flex;gap:16px;align-items:center;justify-content:space-between;border-bottom:1px solid var(--color-line-divider)}
h2{margin:0 0 4px}
.tools{display:flex;gap:8px;min-width:0}
.tools input{width:240px}
.tools select{width:136px}
.table-wrap{overflow-x:auto}
table{width:100%;min-width:960px;table-layout:fixed}
th{text-align:left;white-space:nowrap}
th,td{padding:12px 14px;overflow-wrap:anywhere}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
td.num,td:first-child{white-space:nowrap}
th:nth-child(1){width:84px}th:nth-child(2){width:120px}th:nth-child(3){width:65px}th:nth-child(4){width:165px}th:nth-child(5){width:110px}th:nth-child(6),th:nth-child(8){width:155px}th:nth-child(7){width:90px}
.mono,.id-value{font-family:var(--font-family-mono)}
.platform{font-weight:600;color:var(--color-category-green-text,var(--color-success))}
.platform.fp{color:var(--color-category-pink-text,var(--color-danger))}
.empty{text-align:center;padding:32px 16px}
footer{font-size:var(--font-size-caption);color:var(--color-text-muted);padding:14px 20px;background:var(--color-surface-inset);line-height:1.7}
.footer-note{margin-top:16px;font-size:var(--font-size-caption);color:var(--color-text-muted)}

.order-cards{display:none}
.order-card{border-radius:12px;background:var(--color-surface-raised);box-shadow:var(--shadow-flat);min-width:0}
.order-card summary{display:block;list-style:none;padding:14px 16px;cursor:pointer}
.order-card summary::-webkit-details-marker{display:none}
.order-head,.order-bottom{display:flex;align-items:center;justify-content:space-between;gap:12px}
.order-head strong{font-size:1.2rem;font-variant-numeric:tabular-nums}
.order-identifiers{display:grid;gap:6px;margin:10px 0}
.order-id-line{display:grid;grid-template-columns:4em minmax(0,1fr);gap:10px;line-height:1.6}
.id-label{font-size:var(--font-size-secondary);color:var(--color-text-muted)}
.id-value{font-size:var(--font-size-secondary);min-width:0;overflow-wrap:anywhere;color:var(--color-text-strong)}
.order-bottom{font-size:var(--font-size-secondary);color:var(--color-text-muted);flex-wrap:wrap}
.detail-hint{display:flex;justify-content:space-between;border-top:1px solid var(--color-line-divider);margin-top:10px;padding-top:10px;color:var(--color-text-strong);font-size:var(--font-size-secondary)}
.detail-hint::after{content:'＋'}
.order-card[open] .detail-hint::after{content:'−'}
.order-card dl{margin:0;padding:0 16px 14px;display:grid;gap:10px}
.order-card dl>div{display:grid;grid-template-columns:100px minmax(0,1fr);gap:12px;font-size:var(--font-size-secondary);line-height:1.6}
.order-card dt{color:var(--color-text-muted)}
.order-card dd{margin:0;overflow-wrap:anywhere;color:var(--color-text-strong)}

@container delivery (max-width:800px){
  .query{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.query button{grid-column:1/-1}
  .cards{grid-template-columns:repeat(2,minmax(0,1fr))}
  .panel-head{align-items:stretch;flex-direction:column}
  .tools{width:100%;flex-wrap:wrap}.tools input{width:100%}.tools select{flex:1;width:0;min-width:110px}
}
@container delivery (max-width:700px){
  .table-wrap{display:none}
  .order-cards{display:grid;gap:10px;padding:14px;background:var(--color-surface-inset)}
}
@container delivery (max-width:480px){
  .query{grid-template-columns:minmax(0,1fr);padding:16px;gap:14px}.query button{grid-column:auto}
  .cards{gap:10px}.card{padding:14px 16px}
  .value{font-size:1.3rem;gap:4px}.currency{font-size:var(--font-size-caption)}
  .panel-head{padding:16px}.order-cards{padding:10px}
}
`;
const HTML="<section class=\"pms-content\">\n<form id=\"query\" class=\"query\">\n <div><label for=\"store-search\">搜尋門市名稱 / 代碼</label><input id=\"store-search\" type=\"search\" autocomplete=\"off\" placeholder=\"輸入名稱或代碼，篩選門市\"><label for=\"store\">門市清單 <span id=\"store-count\"></span></label><select id=\"store\" required><option value=\"\">載入門市清單中…</option></select></div>\n <div><label for=\"date\">訂單日期</label><input id=\"date\" type=\"date\" required></div>\n <button id=\"submit\" type=\"submit\" class=\"primary\">查詢訂單</button>\n</form>\n<div id=\"context\" class=\"context\">尚未查詢</div><div id=\"message\" role=\"status\" aria-live=\"polite\" class=\"status\" hidden></div>\n<section class=\"cards\" aria-label=\"當日摘要\">\n <div class=\"card\"><div class=\"label\">兩平台總單量</div><div id=\"total\" class=\"value\">—</div><div id=\"total-amount\" class=\"summary-amount\">未取消金額 —</div><small id=\"total-note\">包含取消訂單</small></div>\n <div class=\"card cancel\"><div class=\"label\">取消單量</div><div id=\"cancel\" class=\"value\">—</div><small id=\"cancel-note\">FP 與 UE 合計</small></div>\n <div class=\"card fp\"><div class=\"label\">Foodpanda 單量</div><div id=\"fp\" class=\"value\">—</div><div id=\"fp-amount\" class=\"summary-amount\">未取消金額 —</div><small id=\"fp-note\">包含取消訂單</small></div>\n <div class=\"card ue\"><div class=\"label\">Uber Eats 單量</div><div id=\"ue\" class=\"value\">—</div><div id=\"ue-amount\" class=\"summary-amount\">未取消金額 —</div><small id=\"ue-note\">包含取消訂單</small></div>\n</section>\n<section class=\"panel\"><div class=\"panel-head\"><div><h2>訂單明細</h2><div id=\"count\" class=\"context\">查詢後顯示資料</div></div><div class=\"tools\"><input id=\"search\" type=\"search\" aria-label=\"搜尋訂單編號\" placeholder=\"搜尋系統 / 平台訂單編號\"><select id=\"platform\" aria-label=\"平台篩選\"><option value=\"\">全部平台</option><option>FP</option><option>UE</option><option value=\"OTHER\">其他平台</option></select><select id=\"state\" aria-label=\"取消狀態篩選\"><option value=\"\">全部狀態</option><option value=\"active\">未取消</option><option value=\"cancel\">已取消</option></select></div></div>\n <div class=\"table-wrap\"><table><thead><tr><th>門市</th><th>系統訂單編號</th><th>平台</th><th>平台訂單編號</th><th class=\"num\">金額</th><th>配送時間</th><th>狀態</th><th>取消時間</th></tr></thead><tbody id=\"rows\"><tr><td colspan=\"8\" class=\"empty\">請選擇門市與日期後查詢</td></tr></tbody></table></div>\n <div id=\"mobile-orders\" class=\"order-cards\" aria-label=\"訂單明細卡片\"><p class=\"empty\">請選擇門市與日期後查詢</p></div>\n <footer>金額統計 FP 與 UE 的未取消訂單；篩選僅影響明細。</footer>\n</section>\n<p class=\"footer-note\">資料來源：PMS 外送訂單 API。日期時間依來源顯示。</p>\n</section>\n";
export async function mount(ctx){
ctx.root.innerHTML=`<style>${CSS}</style>`+HTML;
await ctx.prepare(false);
await mountApp(ctx);
}
