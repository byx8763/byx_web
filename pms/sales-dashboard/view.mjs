// 版面樣式；顏色、字級、按鈕和輸入框的外觀在 ../master.css（跟著管理平台的 Master UI 主題）。
import {mount as mountApp} from "./compare.js?v=mui20261220";
const CSS=`
p{line-height:1.7;margin:8px 0}
.panel{padding:20px;margin-top:18px}
.compare-query{margin-top:0}
label{display:block;margin-bottom:8px}
.panel-head{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:16px}
h2{margin:0}
.note{font-size:var(--font-size-secondary)}
.meta{font-size:var(--font-size-secondary);margin-top:16px;line-height:1.8}
.status{padding:10px 14px;margin-top:12px;line-height:1.7;font-size:var(--font-size-secondary);white-space:pre-line}
.status:empty{display:none}

/* 餐廳設定：輸入、新增及更新控制列，下方為已選餐廳標籤 */
.restaurant-controls{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.restaurant-controls input{width:225px;max-width:100%}
.restaurant-controls label{margin:0;font-weight:400;color:var(--color-text-muted)}
.restaurant-controls select{width:145px}
.restaurant-tags{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 8px}
.restaurant-tag{display:inline-flex;gap:8px;align-items:center;border-radius:999px;background:var(--color-surface-chip);color:var(--color-text-strong);box-shadow:inset 0 0 0 var(--contour-width,.5px) var(--color-line-contour);padding:3px 4px 3px 12px;font-size:var(--font-size-secondary)}
.restaurant-tag button{background:none;box-shadow:none;color:var(--color-text-muted);padding:0;min-height:26px;min-width:26px;font-size:1.1rem;font-weight:400;border-radius:50%}
@media(hover:hover){.restaurant-tag button:hover:not(:disabled){translate:none;background:var(--color-surface-inset);color:var(--color-text-strong);box-shadow:none}}
#selection-save{font-size:var(--font-size-caption);margin:6px 0}

.compare-tools{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.compare-tools label{margin:0;white-space:nowrap;font-weight:400;color:var(--color-text-muted)}
.compare-tools select{width:auto;max-width:280px}
.table-wrap{overflow:auto}
table{width:100%;white-space:nowrap}
th,td{padding:12px 14px;text-align:right;font-variant-numeric:tabular-nums}
th{position:sticky;top:0;z-index:1}
th:first-child,td:first-child{text-align:left}
#comparison td:nth-last-child(2){white-space:normal;min-width:120px;max-width:240px}
.store-name{display:block;color:var(--color-text-muted);font-size:var(--font-size-caption);margin-top:3px}
.detail-button{min-height:2rem;padding:.25rem .75rem;font-size:var(--font-size-meta)}
.future,.future>td{color:var(--color-text-disabled)}
.empty{text-align:center!important;padding:40px!important}

.analysis-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(300px,1fr);gap:18px}
.trend-panel,.operations{min-height:430px}
.operations p{margin:18px 0}
.operations .note{margin:14px 0}
.operations hr{margin:20px 0}
.chart-wrap{overflow:auto}
.chart{display:block;width:100%;min-width:620px;height:auto}
.chart line{stroke:var(--color-line-divider)}
.chart text{fill:var(--color-text-muted);font-family:var(--font-family-sans)}
.chart circle{stroke:var(--color-surface-raised);stroke-width:1}
.chart-empty{min-height:315px;display:flex;align-items:center;padding:30px;color:var(--color-text-muted)}
.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:var(--font-size-secondary);color:var(--color-text-muted);margin-top:16px}
.legend span:before{content:'';display:inline-block;width:18px;height:4px;border-radius:2px;vertical-align:middle;margin-right:6px;background:var(--color)}
footer{margin:20px 0;font-size:var(--font-size-secondary);color:var(--color-text-muted)}

/* 時段明細採緊湊列距 */
#detail-panel{scroll-margin-top:20px}
#detail-panel th,#detail-panel td{padding:7px 10px;line-height:1.35}
#detail-panel .panel-head{margin-bottom:10px}
#detail-panel .note{margin:6px 0 10px}
#detail-panel tbody tr:nth-child(even)>td{background:color-mix(in oklch,var(--color-surface-inset) 70%,transparent)}

@media(max-width:1100px){.analysis-grid{grid-template-columns:1fr}.trend-panel,.operations{min-height:0}}
@media(max-width:650px){
  .panel{padding:16px}
  .panel-head{align-items:flex-start;flex-direction:column}
  .compare-query .panel-head{flex-direction:row;align-items:center}
  .compare-tools{width:100%}.compare-tools select{flex:1;min-width:100px}
  .restaurant-controls input{width:100%}.restaurant-controls button{flex:1}
  .chart-empty{min-height:220px}
}
`;
const HTML="<div id=\"app\"></div>";
export async function mount(ctx){
ctx.root.innerHTML=`<style>${CSS}</style>`+HTML;
await ctx.prepare(true);
await mountApp(ctx);
}
