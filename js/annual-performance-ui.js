/* Annual reports and Holdings column integration, using saved SharePoint activity only. */
(function(){
"use strict";
const engine=window.marketAnnualEngine,host=document.getElementById("income");
if(!engine||!host)return;
const $=id=>document.getElementById(id),currentDay=()=>engine.dateKey(new Date()),currentYear=()=>Number(currentDay().slice(0,4)),number=v=>v==null||!Number.isFinite(Number(v))?null:Number(v);
const keys=["economicYtd","economicYtdPct","realizedYtd"];
let cache=new Map(),view="summary",year=null,broker="",account="",security="",sort={key:"symbol",asc:true};
const hidden=()=>!!state.dashboardPrivacyHidden;
const fmt=(v,percent=false)=>hidden()?"****":v==null?"—":percent?pct(v):money(v);
const quantity=v=>hidden()?"****":v==null?"—":num(v);
const tone=v=>hidden()||v==null?"":v<0?"negative":v>0?"positive":"";
const node=(p,tag,text,className)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(className)x.className=className;p.append(x);return x;};
const actual=document.createElement("div");actual.id="annual-existing-income";while(host.firstChild)actual.append(host.firstChild);host.append(actual);
const shell=document.createElement("div");shell.className="card annual-report";host.prepend(shell);
shell.innerHTML='<div class="row"><h2>Income &amp; Performance</h2><div class="actions"><button type="button" class="btn" id="annual-connect" title="Connect to Microsoft for the saved SharePoint transaction ledger">Connect to Microsoft</button><button type="button" class="btn secondary" id="annual-refresh" title="Reload saved SharePoint transactions, not brokerage activity">Refresh saved history</button></div></div><div class="actions annual-tabs" role="group" aria-label="Income and performance views"><button type="button" class="btn" data-annual-view="summary">Summary</button><button type="button" class="btn secondary" data-annual-view="realized">Realized Gain/Loss</button><button type="button" class="btn secondary" data-annual-view="income">Income &amp; Cash Flows</button></div><div id="annual-report-panel"><div class="formgrid annual-filters"><label>Year<select id="annual-year"></select></label><label>Brokerage<select id="annual-broker"></select></label><label>Account<select id="annual-account"></select></label><label>Security<select id="annual-security"></select></label></div><p class="muted annual-status" id="annual-status" role="status"></p><div id="annual-output"></div></div>';
const panel=$("annual-report-panel"),output=$("annual-output");
function beginRender(){cache=new Map();}
function report(y=currentYear()){
 if(cache.has(y))return cache.get(y);
 const inventory=state.accounts||[],scope=accounts(),positionRows=(state.holdings||[]).map(h=>({id:h.id,accountId:h.accountId,symbol:h.symbol,kind:h.kind,currency:String(h.currency||"USD").toUpperCase(),quantity:number(h.quantity),basis:number(basisUSD(h)),value:number(estimatedValue(h)),source:h.source,identity:typeof combinedHoldingIdentity==="function"?combinedHoldingIdentity(h):undefined}));
 const baselines=Object.fromEntries(Object.entries(state.yearEndPositions||{}).filter(([,d])=>window.marketYearEnd?.valid(d)));
 const conflicts=Object.keys(baselines).map(Number).filter(v=>window.marketConfigSync?.yearEndConflict?.(v));
 const r=engine.calculate({year:y,today:currentDay(),inventory,scope,positions:positionRows,rows:window.marketDashboardIncome?.performanceRows(),baselines,conflicts,reviews:Object.fromEntries((state.performanceReviews?.records||[]).map(r=>[r.key,r])),lib:window.marketTransactionPreview,perf:window.marketPerformance});
 r.positions=positionRows.filter(h=>scope.some(a=>String(a.id)===String(h.accountId)));r.scope=scope;
 cache.set(y,r);return r;
}
const key=h=>engine.key(h.accountId,h.symbol,String(h.currency||"USD").toUpperCase());
function positionResults(rows,r=report()){
 const byKey=new Map(r.groups.map(g=>[g.key,g])),first=new Map(),out=new Map();
 for(const h of rows.slice().sort((a,b)=>String(a.id).localeCompare(String(b.id)))){if(h.kind==="money"||h.kind==="option")continue;const k=key(h);if(first.has(k)){out.set(h.id,{duplicate:true});continue;}first.set(k,h.id);const g=byKey.get(k);if(g)out.set(h.id,engine.summarize(r,x=>x===g));}
 return out;
}
function combined(g,scope,r=report()){
 if(g.money||g.representative?.kind==="option")return null;
 const ids=new Set(scope.map(a=>String(a.id))),currency=g.currency,symbol=engine.sym(g.ticker,currency);
 // The baseline has account/ticker/currency, not an independent listing ID.
 // Never duplicate an annual result across distinct combined listings.
 const identities=new Set(r.positions.filter(h=>h.currency===currency&&engine.sym(h.symbol,currency)===symbol&&h.identity).map(h=>h.identity));
 if(identities.size>1)return null;
 return engine.summarize(r,x=>ids.has(x.accountId)&&x.currency===currency&&x.symbol===symbol);
}
function metric(s,k){if(!s||s.duplicate)return null;return k==="economicYtd"?s.economic:k==="economicYtdPct"?s.returnPct:s.realized;}
function tip(s,k){
 if(s?.duplicate)return "Displayed once per account and security.";
 if(!s)return "No supported annual result. Open Income & Performance to review.";
 const reasons=[...new Set(s.groups.flatMap(g=>g.reasons))].slice(0,4);
 const text=k==="realizedYtd"?"Recorded sale proceeds less estimated acquisition cost. "+s.knownSales+" of "+s.sales.length+" sale records have reconstructed cost. Not official tax lots.":s.covered+" of "+s.total+" account/security histories covered. Uses opening market value, recorded transactions and matched distributions. Return is simple return on opening value plus non-reinvestment purchases.";
 return text+" Activity coverage is not independently verified."+(reasons.length?" "+reasons.join("; ")+".":"");
}
function markup(s,k){const v=metric(s,k),partial=k==="realizedYtd"?s?.realizedPartial:s?.economicPartial;return '<span title="'+esc(tip(s,k))+'" class="'+tone(v)+'">'+(v==null?"—":(partial||k==="realizedYtd"?"≈ ":"")+fmt(v,k==="economicYtdPct")+(partial?" (partial)":" *"))+'</span>';}
function selectOptions(sel,entries,value){sel.replaceChildren(...entries.map(([v,t])=>new Option(t,v)));sel.value=entries.some(([v])=>String(v)===String(value))?String(value):String(entries[0]?.[0]??"");return sel.value;}
function filters(){
 const rows=window.marketDashboardIncome?.performanceRows()||[],now=currentYear(),years=new Set([now,now-1,...Object.keys(state.yearEndPositions||{}).map(Number).flatMap(y=>[y,y+1]),...rows.map(r=>Number(String(r.date).slice(0,4)))]);
 year=Number(selectOptions($("annual-year"),[...years].filter(y=>Number.isInteger(y)&&y>=1900&&y<=now).sort((a,b)=>b-a).map(y=>[y,String(y)]),year??now));
 const r=report(year),byId=new Map(r.scope.map(a=>[String(a.id),a]));
 broker=selectOptions($("annual-broker"),[["","All brokerages"],...[...new Set(r.scope.map(a=>a.broker))].sort().map(b=>[b,b])],broker);
 const accts=r.scope.filter(a=>!broker||a.broker===broker);
 account=selectOptions($("annual-account"),[["","All accounts"],...accts.map(a=>[String(a.id),label(a)])],account);
 const ids=new Set(accts.filter(a=>!account||String(a.id)===account).map(a=>String(a.id)));
 const sk=(s,c)=>JSON.stringify([engine.sym(s,c),c||"USD"]);
 const symbols=new Map();
 for(const g of r.groups)if(ids.has(g.accountId))symbols.set(sk(g.symbol,g.currency),g.symbol+(g.currency!=="USD"?" · "+g.currency:""));
 for(const h of r.positions)if(ids.has(String(h.accountId))&&h.symbol)symbols.set(sk(h.symbol,h.currency),engine.sym(h.symbol,h.currency)+(h.currency!=="USD"?" · "+h.currency:""));
 for(const row of r.accountRows)if(ids.has(row.reportAccountId)&&row.symbol){const c=String(row.reportSecurityCurrency||row.raw?.instrumentCurrency||row.currency||"USD").toUpperCase();symbols.set(sk(row.symbol,c),engine.sym(row.symbol,c)+(c!=="USD"?" · "+c:""));}
 security=selectOptions($("annual-security"),[["","All securities"],...[...symbols].sort((a,b)=>a[1].localeCompare(b[1]))],security);
 const selected=(id,s,c)=>ids.has(String(id))&&(!security||sk(s,c)===security);
 return {r,byId,ids,group:g=>selected(g.accountId,g.symbol,g.currency),position:h=>selected(h.accountId,h.symbol,h.currency),row:x=>selected(x.reportAccountId,x.symbol,String(x.reportSecurityCurrency||x.raw?.instrumentCurrency||x.currency||"USD").toUpperCase())};
}
function list(p,title,rows){const section=node(p,"section",undefined,"annual-section");node(section,"h3",title);for(const [name,v,opts={}] of rows){const line=node(section,"div",undefined,"annual-line"+(opts.total?" annual-total":""));node(line,"span",name);const val=node(line,"strong",fmt(v,opts.pct)+(opts.partial&&v!=null&&!hidden()?" *":""),opts.signed?tone(v):"");if(opts.tip)val.title=opts.tip;}return section;}
function detailTable(parent,headers,rows){const wrap=node(parent,"div",undefined,"tablewrap"),t=node(wrap,"table");const head=node(node(t,"thead"),"tr");headers.forEach((h,i)=>node(head,"th",h,i?"num":""));const body=node(t,"tbody");for(const vals of rows){const tr=node(body,"tr");for(const [i,v] of vals.entries())node(tr,"td",v,i?"num":"");}return t;}
function summary(f){
 const {r}=f,s=engine.summarize(r,f.group),rows=r.accountRows.filter(f.row),lib=window.marketTransactionPreview,totals=lib.summarize(rows),t=totals.totals,available=r.loaded;
 const val=k=>available?t[k]:null,net=available?t.DIVIDEND+t.MONEY_MARKET_INCOME+t.INTEREST+t.INTEREST_EXPENSE+t.TAX:null;
 const holds=r.positions.filter(h=>f.position(h)&&h.kind!=="money"),current=holds.map(h=>h.value!=null&&h.basis!=null?h.value-h.basis:null),known=current.filter(v=>v!==null),unreal=known.length?known.reduce((a,b)=>a+b,0):holds.length?null:0,up=known.reduce((a,b)=>a+Math.max(0,b),0),down=known.reduce((a,b)=>a+Math.min(0,b),0);
 const hero=node(output,"div",undefined,"annual-hero");node(hero,"small","Security economic P&L · "+(year===currentYear()?"YTD":year));node(hero,"div",fmt(s.economic)+(s.economicPartial&&s.economic!=null&&!hidden()?" *":""),"metric "+tone(s.economic));node(hero,"small",s.covered+" of "+s.total+" account/security groups covered · simple return "+fmt(s.returnPct,true));node(hero,"p","Includes matched security distributions. Excludes money-market/cash income, and unsupported or unresolved activity. Not total account value growth.","muted");
 const grid=node(output,"div",undefined,"annual-grid");
 list(grid,"Investment income · "+year,[["Distributions",val("DIVIDEND")],["Money market",val("MONEY_MARKET_INCOME")],["Interest",val("INTEREST")],["Total income",available?t.DIVIDEND+t.MONEY_MARKET_INCOME+t.INTEREST:null,{total:true,partial:totals.missing>0||totals.held>0||r.unmatchedCount>0}],["Interest expense",val("INTEREST_EXPENSE")],["Reported taxes",val("TAX")],["Net investment income",net,{total:true,partial:totals.missing>0||totals.held>0||r.unmatchedCount>0}]]);
 const realized=list(grid,"Realized gain/loss · "+year,[["Gains",s.gains,{signed:true,partial:s.realizedPartial}],["Losses",s.losses,{signed:true,partial:s.realizedPartial}],["Net realized",s.realized,{total:true,signed:true,partial:s.realizedPartial}]]);
 node(realized,"p",s.knownSales+" of "+s.sales.length+" recorded sale entries have estimated acquisition cost.","muted");
 node(realized,"button","View realized sales","btn secondary").onclick=()=>open("realized");
 const u=list(grid,"Current unrealized gain/loss",[["Gains",known.length||!holds.length?up:null,{signed:true}],["Losses",known.length||!holds.length?down:null,{signed:true}],["Net unrealized",unreal,{total:true,signed:true,partial:known.length!==holds.length}]]);
 node(u,"p","Current positions, independent of year selected · "+known.length+" of "+holds.length+" values available.","muted");
 const exceptions=s.groups.filter(g=>g.reasons.length||g.economic===null||g.realizedPartial);
 if(exceptions.length){const d=node(output,"details",undefined,"annual-exceptions");node(d,"summary","Review calculation coverage ("+exceptions.length+")");for(const g of exceptions){node(d,"p",g.symbol+" · "+label(f.byId.get(g.accountId))+" — "+(g.reasons.join("; ")||"Partial recorded activity coverage"));}}
 if(totals.missing||totals.held)node(output,"p",totals.missing+" income record(s) need conversion; "+totals.held+" held for review.","muted");
}
function realized(f){
 const s=engine.summarize(f.r,f.group),groups=new Map();
 for(const g of s.groups)if(g.sales.length){const k=JSON.stringify([g.symbol,g.currency]);if(!groups.has(k))groups.set(k,{symbol:g.symbol,currency:g.currency,groups:[],sales:[]});const v=groups.get(k);v.groups.push(g);v.sales.push(...g.sales.map(x=>({...x,accountId:g.accountId}))); }
 const vals=(xs,k)=>{const a=xs.map(x=>x[k]);return a.every(v=>v!=null)?a.reduce((n,v)=>n+v,0):null;};
 const rows=[...groups.values()].map(g=>({...g,qty:vals(g.sales,"qty"),cost:vals(g.sales,"cost"),proceeds:vals(g.sales,"proceeds"),gain:vals(g.sales,"gain")}));
 rows.sort((a,b)=>{const x=a[sort.key],y=b[sort.key];if(x==null||y==null)return x==null?(y==null?a.symbol.localeCompare(b.symbol):1):-1;return (sort.asc?1:-1)*(typeof x==="string"?x.localeCompare(y):x-y);});
 node(output,"h3","Recorded sales · "+year);
 node(output,"p",s.knownSales+" of "+s.sales.length+" sale records have estimated acquisition cost. Expanded rows show each account and transaction. Unresolved costs stay blank; totals only include known amounts.","muted");
 if(!rows.length){node(output,"p",f.r.loaded?"No recorded sales matched these filters. This does not certify that no sales occurred.":"Load saved transaction history to view sales.");return;}
 const t=node(node(output,"div",undefined,"tablewrap"),"table",undefined,"annual-sales"),header=node(node(t,"thead"),"tr");
 for(const [k,name] of [["symbol","Security"],["qty","Qty sold"],["cost","Acquisition cost"],["proceeds","Net proceeds"],["gain","Realized P&L"]]){
  const th=node(header,"th",undefined,k==="symbol"?"":"num"),b=node(th,"button",name+(sort.key===k?(sort.asc?" ▲":" ▼"):""),"holdings-sort");b.type="button";b.onclick=()=>{sort={key:k,asc:sort.key===k?!sort.asc:k==="symbol"};draw();};
 }
 const body=node(t,"tbody");
 for(const g of rows){const tr=node(body,"tr"),cell=node(tr,"td"),b=node(cell,"button","▸ "+g.symbol+(g.currency!=="USD"?" · "+g.currency:""),"btn secondary");b.type="button";b.setAttribute("aria-expanded","false");node(cell,"small",g.groups.every(x=>x.status==="Closed / flat")?"Closed / flat":g.groups.some(x=>x.status==="Ending position unknown")?"Ending position unknown":"Held / partial sale","quote-time");
  node(tr,"td",quantity(g.qty),"num");node(tr,"td",fmt(g.cost),"num");node(tr,"td",fmt(g.proceeds),"num");node(tr,"td",fmt(g.gain),"num "+tone(g.gain));
  const detail=node(body,"tr");detail.hidden=true;detail.style.display="none";const td=node(detail,"td");td.colSpan=5;
  const child=node(td,"div",undefined,"annual-drill");detailTable(child,["Date · account","Shares","Cost","Proceeds","P&L","Method"],g.sales.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(x=>[x.date+" · "+label(f.byId.get(x.accountId)),quantity(x.qty),fmt(x.cost),fmt(x.proceeds),fmt(x.gain),x.method]));for(const reason of new Set(g.sales.filter(x=>x.gain==null).map(x=>x.reason)))node(child,"p",reason,"muted");
  b.onclick=()=>{detail.hidden=!detail.hidden;detail.style.display=detail.hidden?"none":"table-row";b.setAttribute("aria-expanded",String(!detail.hidden));b.textContent=(detail.hidden?"▸ ":"▾ ")+g.symbol+(g.currency!=="USD"?" · "+g.currency:"");};
 }
 const foot=node(node(t,"tfoot"),"tr"),known=s.sales.filter(x=>x.gain!==null);
 node(foot,"th","Known totals");node(foot,"th","");node(foot,"th",fmt(known.length?vals(known,"cost"):null),"num");node(foot,"th",fmt(known.length?vals(known,"proceeds"):null),"num");node(foot,"th",fmt(s.realized)+(s.realizedPartial&&s.realized!=null&&!hidden()?" *":""),"num "+tone(s.realized));
}
function connectionControls(){
 const connected=!!window.MarketSharePoint?.isConnected(),shown=view!=="income";
 $("annual-connect").hidden=!shown||connected;
 $("annual-refresh").hidden=!shown||!connected;
 return connected;
}
function draw(){
 const connected=connectionControls();
 if(!window.marketPortfolioLocalReady||view==="income"||!host.classList.contains("show"))return;
 try{
  const f=filters(),r=f.r,info=window.marketDashboardIncome?.performanceInfo?.()||{},scope=filter==="mine"?"My Portfolio":filter==="all"?"All portfolios (oversight)":"Selected owner";
  $("annual-status").textContent=[scope,connected?"Microsoft SharePoint connected":$("marketSpStatus")?.textContent||"Microsoft sign-in required",r.loaded?"Saved SharePoint activity"+(info.loadedAt?" · loaded "+new Date(info.loadedAt).toLocaleString():""):"No saved history loaded",info.loading?"Loading…":info.error||"",r.opening?"User-confirmed opening baseline "+r.opening.referenceDate:"No opening baseline for "+year,r.warnings.join(" "),"Recorded coverage is not independently verified. * Partial / estimated. — unavailable."].filter(Boolean).join(" · ");
  $("annual-refresh").disabled=!!info.loading;
  output.replaceChildren();if(view==="summary")summary(f);else realized(f);
 }catch(e){console.error("Annual report",e);output.replaceChildren();node(output,"p","Annual report could not be calculated: "+e.message,"negative");}
}
function open(v=view){
 view=v;actual.hidden=v!=="income";panel.hidden=v==="income";connectionControls();
 for(const b of shell.querySelectorAll("[data-annual-view]")){const active=b.dataset.annualView===v;b.classList.toggle("secondary",!active);b.setAttribute("aria-pressed",String(active));}
 if(v!=="income"){draw();if(window.MarketSharePoint?.isConnected()&&!Array.isArray(window.marketDashboardIncome?.performanceRows()))void window.marketDashboardIncome?.loadArchive();}
}
for(const b of shell.querySelectorAll("[data-annual-view]"))b.onclick=()=>open(b.dataset.annualView);
$("annual-refresh").onclick=()=>{if(!window.MarketSharePoint?.isConnected()){draw();return;}void window.marketDashboardIncome?.loadArchive(true);};
$("annual-connect").onclick=async()=>{
 if(window.MarketSharePoint?.isConnected()){draw();return;}
 const button=$("marketSpConnect");
 if(!button||typeof button.onclick!=="function"){toast("Open the SharePoint tab to connect to Microsoft.");return;}
 if(button.disabled){draw();toast("Microsoft connection is being checked or another operation is running. Try again shortly.");return;}
 $("annual-connect").disabled=true;
 try{await button.onclick();}finally{$("annual-connect").disabled=false;draw();}
};
$("annual-year").onchange=e=>{year=Number(e.target.value);draw();};
$("annual-broker").onchange=e=>{broker=e.target.value;account="";security="";draw();};
$("annual-account").onchange=e=>{account=e.target.value;security="";draw();};
$("annual-security").onchange=e=>{security=e.target.value;draw();};
window.addEventListener("market-sp-connected",()=>{draw();if(host.classList.contains("show")&&view!=="income")void window.marketDashboardIncome?.loadArchive();});
window.addEventListener("market-sp-disconnected",draw);
window.marketAnnualPerformance={keys,beginRender,report,positionResults,combined,metric,markup,draw,open,onTab:()=>open(view)};
open("summary");
})();
