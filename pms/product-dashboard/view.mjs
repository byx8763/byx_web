// 版面樣式；顏色、字級、按鈕和輸入框的外觀在 ../master.css（跟著管理平台的 Master UI 主題）。
import {mount as mountApp} from "./app.js?v=mui20261220";
const CSS=`
p{margin:6px 0}
.muted,.stamp{font-size:var(--font-size-secondary);color:var(--color-text-muted)}
.heading{display:flex;align-items:center;justify-content:flex-end;margin:0 0 14px}
.heading>div:first-child{display:none}
.stamp{align-self:flex-end}
.filters{display:flex;align-items:flex-end;gap:16px;padding:18px 20px}
.filters label{display:grid;gap:8px}
.range>span{display:block;font-size:var(--font-size-secondary);font-weight:500;color:var(--color-text-strong);margin-bottom:8px}
.range>div{display:flex;align-items:center;gap:10px}
.filters #store{width:280px}
.store-hint{font-size:var(--font-size-caption);font-weight:400;color:var(--color-text-muted)}
.primary{margin-left:auto;white-space:nowrap}
.period-presets{display:flex;flex-wrap:wrap;gap:6px;align-self:flex-end;padding-bottom:1px}
.period-presets button{min-height:2rem;padding:.25rem .75rem;border-radius:999px;font-size:var(--font-size-meta);background:var(--color-surface-chip);box-shadow:inset 0 0 0 var(--contour-width,.5px) var(--color-line-contour)}
.period-presets button[aria-pressed="true"]{background:var(--color-surface-inverse);color:var(--color-text-inverse);box-shadow:none}

.auto-controls{display:flex;align-items:center;gap:12px;margin:14px 0}
.auto-note{font-size:var(--font-size-caption);color:var(--color-text-muted)}
#notice:empty{display:none}
.notice{padding:10px 14px;margin-top:14px;font-size:var(--font-size-secondary);line-height:1.7}

.sectionline{display:flex;align-items:center;justify-content:space-between;margin:24px 0 14px}
h2{margin:0}
h2 small{color:var(--color-text-muted);font-size:var(--font-size-secondary);font-weight:500;margin-left:8px}

.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:22px}
.metric{padding:18px 22px}
.metric>span{display:flex;align-items:center;gap:8px;color:var(--color-text-muted);font-size:var(--font-size-secondary)}
.metric>span::before{content:'';width:8px;height:8px;border-radius:50%;flex:none;background:var(--accent)}
.metric strong{display:block;font-size:2rem;font-weight:600;margin:8px 0 4px;font-variant-numeric:tabular-nums;line-height:1.2}
.metric p{font-size:var(--font-size-caption);color:var(--color-text-muted)}

/* 分頁：Master UI 的底線分頁 */
.tabs{display:flex;gap:4px;border-bottom:1px solid var(--color-line-divider);margin-bottom:16px;overflow-x:auto}
.tabs button{flex-shrink:0;white-space:nowrap;min-height:2.75rem;padding:0 12px;border-radius:0;background:none;box-shadow:inset 0 -2px 0 transparent;color:var(--color-text-muted);font-size:var(--font-size-body)}
@media(hover:hover){.tabs button:hover:not(:disabled){translate:none;color:var(--color-text-strong);background:none;box-shadow:inset 0 -2px 0 var(--color-line-divider)}}
.tabs button.active,.tabs button.active:hover{color:var(--color-text-strong);box-shadow:inset 0 -2px 0 var(--color-text-strong)!important}

.panel{overflow:hidden}
.panelhead{padding:18px 20px;display:flex;justify-content:space-between;gap:16px;align-items:center}
.panelhead p{margin-top:6px}
.tools{display:flex;gap:8px;align-items:center}
.search{display:flex;gap:8px;align-items:center;font-weight:400;color:var(--color-text-muted)}
.search span{white-space:nowrap}
.search input{width:210px}
.tablewrap{overflow:auto}
table{width:100%;white-space:nowrap;text-align:right}
th{padding:12px 16px;border-top:1px solid var(--color-line-divider)}
td{padding:12px 16px;font-variant-numeric:tabular-nums}
td:first-child,th:first-child{text-align:left;padding-left:20px}
tr:last-child td{border-bottom:0}
.product{display:block;font-weight:600;color:var(--color-text-strong)}
.sub{display:block;font-size:var(--font-size-caption);color:var(--color-text-muted);margin-top:3px}
.badge:not(.off):not(.pending){background:color-mix(in oklch,var(--color-success) 12%,transparent);color:var(--color-success);box-shadow:inset 0 0 0 1px color-mix(in oklch,var(--color-success) 28%,transparent)}
.empty{padding:48px 20px;text-align:center}
.footnote{padding:12px 20px;font-size:var(--font-size-caption);color:var(--color-text-muted);background:var(--color-surface-inset);border-top:1px solid var(--color-line-divider)}
footer{display:flex;justify-content:space-between;font-size:var(--font-size-caption);color:var(--color-text-muted);margin:18px 0;gap:12px}

.switch-control{min-width:66px;min-height:2rem;border-radius:999px;font-size:var(--font-size-meta)}
.switch-control.on{background:color-mix(in oklch,var(--color-success) 13%,var(--color-surface-raised));color:var(--color-success);box-shadow:inset 0 0 0 1px color-mix(in oklch,var(--color-success) 32%,transparent)}
.switch-control.off{background:var(--color-surface-inset);color:var(--color-text-muted);box-shadow:var(--shadow-pressed)}
.switch-table table{table-layout:fixed;min-width:730px}
.switch-table th,.switch-table td{padding:12px 8px;text-align:center}
.switch-table th{white-space:normal}
.switch-table th:first-child,.switch-table td:first-child{padding-left:12px;text-align:left;width:22%;white-space:normal}
.switch-table th:nth-child(2){width:10%}.switch-table th:nth-child(3),.switch-table th:nth-child(4){width:12%}.switch-table th:nth-child(5){width:14%}.switch-table th:nth-child(6){width:10%}.switch-table th:nth-child(7){width:20%}
.switch-table .sub{overflow-wrap:anywhere}

dialog{width:min(1200px,94vw);max-height:85vh;padding:0}
.dialoghead{display:flex;justify-content:space-between;align-items:center;padding:18px 22px;position:sticky;top:0;z-index:2;background:var(--color-surface-floating);border-bottom:1px solid var(--color-line-divider)}
dialog th{background:var(--color-surface-floating)}
.chart{display:flex;align-items:end;gap:4px;height:150px;padding:10px 22px 24px}
.barpair{display:flex;gap:1px;align-items:end;height:110px;flex:1;position:relative}
.barpair i{width:50%;min-height:0;border-radius:2px 2px 0 0;background:color-mix(in oklch,var(--color-category-teal-mark,var(--color-text-muted)) 35%,transparent)}
.barpair i:last-of-type{background:var(--color-category-teal-mark,var(--color-text-strong))}
.barpair small{position:absolute;bottom:-18px;font-size:var(--font-size-micro);color:var(--color-text-muted)}
.legend{padding:10px 22px;color:var(--color-text-muted);font-size:var(--font-size-caption)}
.auto-dialog{width:min(440px,94vw);padding:22px}
.auto-dialog label{display:grid;gap:8px;margin:18px 0}
.auto-dialog p{line-height:1.7}
#autoError{color:var(--color-danger)}
.dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
.dialog-actions .primary{margin:0}
.page-link{display:inline-flex;align-items:center;min-height:2.375rem;text-decoration:none;color:var(--color-text-strong);border-radius:var(--radius-control);padding:0 12px;box-shadow:var(--shadow-raised);font-size:var(--font-size-control);white-space:nowrap}

.live-toolbar{display:flex;justify-content:space-between;align-items:center;gap:16px;margin:24px 0 18px}
.product-groups{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:16px}
.product-group{min-width:0;overflow:hidden}
.group-heading{display:flex;justify-content:space-between;gap:12px;padding:18px 20px}
.group-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:0 20px 18px}
.group-metrics>div{background:var(--color-surface-inset);border-radius:10px;padding:10px 12px}
.group-metrics span{display:block;font-size:var(--font-size-secondary);color:var(--color-text-muted)}
.group-metrics strong{display:block;font-size:1.5rem;font-weight:600;margin-top:4px;font-variant-numeric:tabular-nums}
.product-group .empty{padding:22px 18px;font-size:var(--font-size-secondary);border-top:1px solid var(--color-line-divider)}
.product-group td,.product-group th{padding:10px 12px}
.product-group td:first-child,.product-group th:first-child{padding-left:20px}
.integrated-groups{padding:18px;background:var(--color-surface-inset);border-top:1px solid var(--color-line-divider)}
.panel.overview-panel{background:transparent;box-shadow:none;overflow:visible}
.overview-panel .integrated-groups{padding:0;border:0;background:transparent}

@media(max-width:1100px){
  .filters{flex-wrap:wrap;gap:12px}.primary{margin-left:0}
  .panelhead{align-items:flex-start;flex-direction:column}.tools{flex-wrap:wrap}
  .stamp{font-size:var(--font-size-caption)}
  .product-groups{grid-template-columns:1fr}
}
@media(max-width:650px){
  .heading{display:block}.stamp{margin-top:12px}
  .metrics{gap:8px}.metric{padding:14px 12px}.metric strong{font-size:1.5rem}.metric p{display:none}
  .filters{padding:16px}.filters label,.filters #store{width:100%}
  .range,.period-presets{width:100%}.range input{width:calc(50% - 20px)}
  .sectionline{display:block}.sectionline>span{display:block;margin-top:6px}
  .tabs button{font-size:var(--font-size-secondary)}
  .panelhead{padding:16px}.search input{width:170px}
  footer{flex-direction:column}
  .auto-controls,.live-toolbar{align-items:flex-start;flex-direction:column}
  .group-heading{padding:16px}.group-metrics{padding:0 16px 16px}.group-heading h2{font-size:1rem}.group-heading .muted{font-size:var(--font-size-caption)}
  .integrated-groups{padding:10px}
}
`;
const HTML="\n<section class=\"pms-content\"><div class=\"heading\"><div><p class=\"eyebrow\">PRODUCT OPERATIONS</p><h1>產品管理看板</h1><p class=\"muted\">掌握產品供應、預估下量與時間卡執行情況。</p></div><div class=\"stamp\" id=\"stamp\">尚未更新</div></div>\n<form id=\"query\" class=\"filters\"><label>查詢門市<input id=\"store\" list=\"stores\" value=\"TWI214\" required autocomplete=\"off\" placeholder=\"門市名稱或店號\"><datalist id=\"stores\"></datalist><span id=\"storeHint\" class=\"store-hint\" hidden>可輸入門市名稱或店號</span></label><label id=\"operationDate\">作業日期<input id=\"date\" type=\"date\" required></label><div class=\"range\" id=\"reportRange\" hidden><span>報表統計期間</span><div><input id=\"start\" aria-label=\"比例開始日期\" type=\"date\" value=\"2026-11-01\" required><span>至</span><input id=\"end\" aria-label=\"比例結束日期\" type=\"date\" value=\"2026-11-27\" required></div></div><div class=\"period-presets\" id=\"periodPresets\" hidden><button type=\"button\" data-period=\"today\" aria-pressed=\"false\">今天</button><button type=\"button\" data-period=\"yesterday\" aria-pressed=\"false\">昨天</button><button type=\"button\" data-period=\"week\" aria-pressed=\"false\" title=\"含今天的最近七天\">一個禮拜</button><button type=\"button\" data-period=\"month\" aria-pressed=\"false\">當月</button></div><button id=\"refresh\" class=\"primary\">更新看板</button></form>\n<div class=\"auto-controls\" id=\"autoControls\"></div><div id=\"notice\" role=\"status\" aria-live=\"polite\"></div><div class=\"sectionline\"><h2 id=\"storeTitle\">新竹中正餐廳 <small>TWI214</small></h2><span id=\"rangeLabel\" class=\"muted\"></span></div>\n<section class=\"metrics\" id=\"metrics\" aria-label=\"期間比例摘要\"></section>\n<nav class=\"tabs\" aria-label=\"看板分頁\"><button data-tab=\"forecast\" class=\"active\" aria-pressed=\"true\">預估下量</button><button data-tab=\"rates\" aria-pressed=\"false\">產品執行報表</button><button data-tab=\"cooking\" aria-pressed=\"false\">時間卡紀錄</button><button data-tab=\"overview\" aria-pressed=\"false\">產品時間卡總覽</button><button data-tab=\"status\" aria-pressed=\"false\">產品開關</button></nav>\n<section class=\"panel\"><div class=\"panelhead\"><div><h2 id=\"panelTitle\">每日產品下量</h2><p id=\"panelHint\" class=\"muted\"></p></div><div class=\"tools\"><label class=\"search\"><span>搜尋</span><input id=\"search\" placeholder=\"產品名稱或編號\" aria-label=\"搜尋產品名稱或編號\"></label><select id=\"statusFilter\" aria-label=\"產品狀態\" hidden><option value=\"\">全部狀態</option><option>啟用中</option><option>已關閉</option><option>尚未啟用</option><option>未知</option></select><button id=\"export\">匯出 CSV</button></div></div><div id=\"content\"></div></section>\n<footer><span>資料來源：PMS API</span><span>產品依來源或手動關閉設定隱藏 · 總體比例採來源全體統計</span></footer></section>\n<dialog id=\"detail\"><div class=\"dialoghead\"><h2 id=\"detailTitle\"></h2><button id=\"closeDetail\">關閉</button></div><div id=\"detailBody\"></div></dialog>";
export async function mount(ctx){
ctx.root.innerHTML=`<style>${CSS}</style>`+HTML;
await ctx.prepare(true);
await mountApp(ctx);
}
