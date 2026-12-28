/* Read-only holding transaction drill-through, using the saved SharePoint ledger. */
(function(){
"use strict";
const node=(parent,tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;parent.append(e);return e};
const sym=x=>String(x||"").trim().toUpperCase();
const number=x=>x===null||x===undefined||x===""||!Number.isFinite(Number(x))?null:Number(x);
const fmt=(v,c)=>{const n=number(v);return n===null?"—":n.toLocaleString("en-US",{maximumFractionDigits:4,minimumFractionDigits:2})+" "+(c||"")};
function button(h,combined){return '<button type="button" class="holding-history-icon" data-holding-history="'+(combined?"combined":"single")+'" data-history-id="'+esc(h.id)+'" title="Inspect saved trades, distributions and reinvestments" aria-label="Transaction history for '+esc(h.symbol)+'">≡ History</button>'}
const style=document.createElement("style");style.textContent=".holding-history-icon{font-size:10px;padding:2px 5px;margin:3px 0 0;line-height:1.3;border:1px solid currentColor;border-radius:4px;background:transparent;color:#567a9c;cursor:pointer;white-space:nowrap}.dashboard-dark .holding-history-icon,.holdings-dark .holding-history-icon{color:#a9c6e7}.holding-activity-dialog{box-sizing:border-box;width:min(1260px,96vw);max-height:88vh;overflow:auto;padding:20px;border:1px solid #aebac8;border-radius:14px;background:#fff;color:#17283b}.holding-activity-dialog::backdrop{background:#07132199}.holding-activity-dialog.dark{background:#17212e;color:#ecf1f7;color-scheme:dark;border-color:#425269}.holding-activity-dialog .ha-top,.holding-activity-dialog .ha-controls{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.holding-activity-dialog .ha-top h2{margin:0;flex:1}.holding-activity-dialog .ha-controls label{font-size:12px;min-width:135px;flex:1}.holding-activity-dialog .ha-controls select{width:100%;margin:4px 0}.holding-activity-dialog.dark select,.holding-activity-dialog.dark button{background:#29384b;color:#ecf1f7;border-color:#425269}.holding-activity-dialog .ha-table{overflow:auto;max-height:55vh}.holding-activity-dialog table{width:100%;min-width:900px;border-collapse:collapse;font-size:12px}.holding-activity-dialog td,.holding-activity-dialog th{padding:8px;border-bottom:1px solid #8795a64a;text-align:left;vertical-align:top;white-space:normal}.holding-activity-dialog th{position:sticky;top:0;background:#edf2f8;z-index:1}.holding-activity-dialog.dark th{background:#233041}.holding-activity-dialog .ha-muted{font-size:12px;opacity:.8}.holding-activity-dialog .ha-summary{font-size:13px;padding:10px 0}.holding-activity-dialog .ha-table td:nth-child(4),.holding-activity-dialog .ha-table td:nth-child(5),.holding-activity-dialog .ha-table td:nth-child(6){white-space:nowrap}.holding-activity-dialog details{margin-top:12px}";document.head.append(style);
function matches(r,h){
 const currency=sym(r.raw?.instrumentCurrency||r.currency),target=sym(h.currency||"USD");if(currency!==target)return false;
 if(sym(r.symbol)===sym(h.symbol))return true;
 return target==="NOK"&&/\.(OL|XOSE)$/.test(sym(r.symbol))&&/\.(OL|XOSE)$/.test(sym(h.symbol))&&sym(r.symbol).replace(/\.(OL|XOSE)$/,"")===sym(h.symbol).replace(/\.(OL|XOSE)$/,"");
}
function classify(r){const kind=window.marketTransactionPreview.securityDistributionKind(r);if(kind)return {kind:"distribution",name:kind==="roc"?"Return of capital":kind==="interest"?"Security interest":"Distribution"};const trade=window.marketPerformance.trade(r);if(trade?.error)return {kind:"other",name:r.category||r.type,error:trade.error};if(trade)return {kind:trade.reinvest?"reinvestment":"trade",name:trade.reinvest?"Reinvest shares":trade.side==="buy"?"Buy":"Sell",trade};return {kind:"other",name:r.category||r.type||"Other"}}
async function open(h,combined){
 if(state.dashboardPrivacyHidden){alert("Show balances before opening transaction history.");return}
 const scope=combined?accounts():accounts().filter(a=>a.id===h.accountId);if(!scope.length)return;
 const accountMap=new Map(scope.map(a=>[a.id,a]));
 const d=node(document.body,"dialog");d.className="holding-activity-dialog"+(state.dashboardTheme==="dark"?" dark":"");d.setAttribute("aria-label","Holding transaction history");
 const top=node(d,"div");top.className="ha-top";node(top,"h2",h.symbol+" · Transaction history");const close=node(top,"button","Close ×");close.type="button";close.onclick=()=>d.close();d.addEventListener("close",()=>d.remove(),{once:true});
 node(d,"p",combined?"Combined: all accounts in the selected owner scope, including accounts with previously sold positions.":"Account: "+label(scope[0])).className="ha-muted";
 node(d,"p","Saved SharePoint activity only. No brokerage retrieval or changes. A missing transaction is not proof that it never occurred.").className="ha-muted";
 const filters=node(d,"div");filters.className="ha-controls";
 const select=(name,opts)=>{const l=node(filters,"label",name),s=node(l,"select");for(const [v,t] of opts){const o=node(s,"option",t);o.value=v}return s};
 const acct=select("Account",[["all","All in scope"],...scope.map(a=>[a.id,label(a)])]);if(!combined){acct.value=scope[0].id;acct.disabled=true}
 const period=select("Period",[["all","All recorded"],["ytd","Year to date"],["last","Previous year"]]);
 const activity=select("Activity",[["all","All activity"],["trade","Buys & sells"],["distribution","Distributions"],["reinvestment","Reinvestments"],["other","Other / needs review"]]);const refresh=node(filters,"button","Refresh saved history");refresh.type="button";
 const status=node(d,"p");status.setAttribute("role","status");status.className="ha-summary";const output=node(d,"div");let entries=[],unassigned=[],pairs=new Map(),loading=false;
 function render(){
  output.replaceChildren();const y=new Date().getFullYear(),inPeriod=r=>period.value==="all"||String(r.date).slice(0,4)===String(period.value==="ytd"?y:y-1),inAccount=x=>acct.value==="all"||x.id===acct.value;
  const rows=entries.filter(x=>inAccount(x)&&inPeriod(x.r)&&(activity.value==="all"||activity.value===x.c.kind)).sort((a,b)=>String(b.r.date).localeCompare(String(a.r.date)));
  node(output,"p",rows.length+" matching / "+entries.length+" attributed saved records in scope · "+rows.filter(x=>x.r.review||!x.r.includeInReporting).length+" held or excluded").className="ha-muted";
  const amounts=new Map();for(const x of rows){const {r,c}=x;if(c.kind!=="distribution"||!r.includeInReporting||r.review||number(r.amount)===null)continue;amounts.set(r.currency,(amounts.get(r.currency)||0)+Number(r.amount))}
  if(amounts.size)node(output,"p","Recorded distributions in this filter: "+[...amounts].map(([c,v])=>fmt(v,c)).join(" · ")).className="ha-summary";
  const wrap=node(output,"div");wrap.className="ha-table";const table=node(wrap,"table");const tr=node(node(table,"thead"),"tr");for(const t of ["Date","Account","Activity / API type","Cash amount","Quantity","Price","Reinvestment / status","Description"])node(tr,"th",t);const body=node(table,"tbody");
  for(const x of rows){const {r,c,id}=x,leg=r.raw?.transferItems?.find(v=>sym(v.symbol)===sym(r.symbol));const partner=pairs.get(r.key);const pairing=partner?"Matched "+(c.kind==="distribution"?"reinvest shares":"payment")+" · "+partner.date:c.kind==="reinvestment"?"Unmatched or ambiguous · review":"";const review=r.review?"Held for review":!r.includeInReporting?"Excluded":r.possibleAdjacentDuplicate?"Possible adjacent duplicate":"Included";const line=node(body,"tr");for(const v of [r.date,label(accountMap.get(id)),c.name+" / "+(r.type||"—"),fmt(r.amount,r.currency),c.trade?.qty??r.raw?.quantity??leg?.amount??"—",r.raw?.price??leg?.price??"—",[pairing,review,c.error,r.attributionSource?"Ticker attributed":null].filter(Boolean).join(" · "),r.description||"—"])node(line,"td",v)}
  if(!rows.length)node(output,"p","No matching saved activity. Try All activity / All recorded, or import missing history from Income.");
  const unknown=unassigned.filter(x=>inAccount(x)&&inPeriod(x.r));if(unknown.length){const details=node(output,"details");node(details,"summary",unknown.length+" account distributions without an identified ticker (not included)");node(details,"p","These payments are not linked to "+h.symbol+". Review them in Income → Distribution attribution.");for(const x of unknown)node(details,"p",[x.r.date,label(accountMap.get(x.id)),fmt(x.r.amount,x.r.currency),x.r.description].join(" · "))}
 }
 async function load(force){
  if(loading)return;loading=true;refresh.disabled=true;status.textContent="Loading saved SharePoint history…";try{
   if(!window.MarketSharePoint?.isConnected())throw Error("Connect to Microsoft in SharePoint first.");
   const result=await window.MarketTransactionLedger.loadAll(force);if(!d.open)return;
   const rows=result.rows.map(r=>window.marketTransactionPreview.reportingRow(r)),resolve=window.marketPerformance.resolveAccounts(state.accounts||[],rows);
   entries=[];unassigned=[];pairs=new Map();
   for(const r of rows){const id=resolve(r);if(!accountMap.has(id))continue;if(!r.symbol&&/DIVIDEND|DISTRIBUTION|CAPITAL.?GAIN/i.test(r.category||r.type||""))unassigned.push({r,id});if(matches(r,h))entries.push({r,id,c:classify(r)})}
   const valid=entries.filter(x=>x.r.includeInReporting&&!x.r.review);const trades=valid.filter(x=>x.c.trade).map(x=>({r:x.r,...x.c.trade})),divs=valid.filter(x=>x.c.kind==="distribution"&&number(x.r.amount)!==null&&Number(x.r.amount)>=0).map(x=>({r:x.r,amount:Number(x.r.amount),distributionKind:window.marketTransactionPreview.securityDistributionKind(x.r)}));
   const linked=window.marketPerformance.reinvestmentPairs(trades,divs),byKey=new Map(valid.map(x=>[x.r.key,x.r]));for(const [a,b] of linked){pairs.set(a,byKey.get(b));pairs.set(b,byKey.get(a))}
   status.textContent="Saved history loaded · "+new Date().toLocaleString()+" · completeness not independently verified.";render();
  }catch(e){status.textContent="Unable to load history: "+e.message;output.replaceChildren()}finally{loading=false;refresh.disabled=false}
 }
 for(const s of [acct,period,activity])s.onchange=render;refresh.onclick=()=>load(true);d.showModal();void load(false);
}
document.addEventListener("click",e=>{const b=e.target.closest?.("[data-holding-history]");if(!b)return;const h=(state.holdings||[]).find(x=>x.id===b.dataset.historyId);if(h&&accounts().some(a=>a.id===h.accountId))void open(h,b.dataset.holdingHistory==="combined");});
window.marketHoldingActivity={button};
})();
