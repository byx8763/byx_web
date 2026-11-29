export const timeLabel=id=>String(Math.floor(id/2)).padStart(2,'0')+':'+(id%2?'30':'00');
export const rate=(actual,budget)=>budget===0?null:actual/budget*100;
export function summarize(rows,cutoff){
 const sum=(key,list)=>list.reduce((n,r)=>n+r[key],0),past=rows.filter(r=>r.TimeID<=cutoff);
 return {sales:sum('Sales',past),tc:sum('TC',past),budget:sum('BudgetSales',past),budgetTC:sum('BudgetTC',past),dailyBudget:sum('BudgetSales',rows),dailyBudgetTC:sum('BudgetTC',rows)};
}
export function taipeiNow(){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(p=>[p.type,p.value]));return {date:parts.year+'-'+parts.month+'-'+parts.day,slot:Number(parts.hour)*2+Math.floor(Number(parts.minute)/30)};}
export const sourceDate=data=>/\d{4}-\d{2}-\d{2}/.exec(data.Message||'')?.[0]||null;
