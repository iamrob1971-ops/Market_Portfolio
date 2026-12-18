/* Read-only projected income; actual ledger remains separate. */
(function mountProjection(model){
 "use strict";
 const host=document.getElementById("income"),actual=document.getElementById("dh-output")?.closest(".card");
 if(!host||!actual)return;
 const el=id=>document.getElementById(id),node=(p,t,v)=>{const e=document.createElement(t);if(v!==undefined)e.textContent=v;p.append(e);return e;};
 const today=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");};
 const yearNow=()=>Number(today().slice(0,4)),usd=n=>n===null?"—":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n);
 const native=(n,c)=>new Intl.NumberFormat("en-US",{minimumFractionDigits:2,maximumFractionDigits:6}).format(n)+" "+c;
 const sum=(xs,fn)=>xs.reduce((n,x)=>n+(fn(x)??0),0);
 const broker=a=>String(a.broker||"Other"),key=h=>JSON.stringify([String(h.symbol).toUpperCase(),h.currency||"USD"]);
 const mode=document.createElement("div");mode.className="card";mode.innerHTML='<h2>Investment income</h2><div class="actions"><button type="button" class="btn" id="ip-actual" aria-pressed="true">Actual income</button><button type="button" class="btn secondary" id="ip-projected" aria-pressed="false">Projected income</button></div>';host.prepend(mode);
 const profiles=[...host.children].filter(x=>x!==mode&&x!==actual);
 const wrap=document.createElement("details");wrap.className="card";node(wrap,"summary","Edit projection assumptions / existing dividend profiles");profiles.forEach(x=>wrap.append(x));host.append(wrap);wrap.hidden=true;
 const panel=document.createElement("div");panel.className="card";panel.hidden=true;panel.innerHTML='<h2>Projected investment income</h2><p class="muted">Current active holdings × estimated recurring payout. Gross USD equivalents; no cash flows, taxes or reinvestments. Forecasts are not actual receipts.</p><div class="formgrid"><label>Brokerage<select id="ip-broker"></select></label><label>Account<select id="ip-account"></select></label><label>Security<select id="ip-security"></select></label><label>Calendar year<select id="ip-year"></select></label></div><div class="actions"><button type="button" class="btn secondary" id="ip-rates">Refresh dividend rates</button><button type="button" class="btn secondary" id="ip-history">Load payment history</button><button type="button" class="btn" id="ip-research" title="Research missing dividends" aria-label="Research missing dividends">✦ Research</button><button type="button" class="btn secondary" id="ip-assumptions" title="Edit existing dividend profiles" aria-label="Edit existing dividend profiles">⚙</button></div><p id="ip-status" class="muted" role="status"></p><div id="ip-output"></div>';actual.after(panel);
 const filterbar=document.createElement("div");filterbar.className="formgrid";filterbar.style.marginTop="10px";mode.append(filterbar);const actualFilters=["dh-broker","dh-account"].map(id=>el(id)?.closest("label")).filter(Boolean),projectedFilters=["ip-broker","ip-account"].map(id=>el(id).closest("label"));for(const label of [...actualFilters,...projectedFilters])filterbar.append(label);projectedFilters.forEach(x=>x.hidden=true);const brokerCode=v=>String(v||"").toLowerCase().replace(/[^a-z]/g,"").replace("charlesschwab","schwab").replace("interactivebrokers","ibkr");const syncBroker=(from,to)=>{const v=brokerCode(el(from).value);const match=[...el(to).options].find(o=>brokerCode(o.value)===v);el(to).value=match?.value||"all";el(to).dispatchEvent(new Event("change"));};
 let active=false,history=[],historyLoaded=false,historyBusy=false,ratesBusy=false,signature=null,queued=false,historyMessage="",rateMessage="",expanded=new Set(),modeYear=Number(today().slice(5,7))===12?yearNow()+1:yearNow();
 function options(id,items,first){const s=el(id),old=s.value;s.replaceChildren(...(first?[new Option(first,"all")]:[]),...items.map(([k,v])=>new Option(v,k)));if([...s.options].some(o=>o.value===old))s.value=old;}
 function status(){el("ip-status").textContent=[rateMessage,historyMessage||"Payment history not loaded; saved profile dates used where available."].filter(Boolean).join(" · ");}
 function tbl(root,headers,rows){const w=node(root,"div");w.className="tablewrap";const t=node(w,"table"),tr=node(node(t,"thead"),"tr");headers.forEach(x=>node(tr,"th",x));const body=node(t,"tbody");for(const vals of rows){const r=node(body,"tr");vals.forEach(v=>node(r,"td",v));}return body;}
 function renderProjection(){
  if(!active)return;
  try{renderProjectionBody()}catch(e){console.error("Income projection",e);const root=el("ip-output");root.replaceChildren();node(root,"p","Projection could not render: "+e.message+". Saved holdings and dividend references are retained.").className="note";}
 }
 function projectionFor(data,selected,year,reconciliation=cashReconciliation(data)){
  const adjusted=selected.map(h=>{const a=reconciliation.byHolding.get(h.id);return a?{...h,quantity:a.quantity,reportedQuantity:h.quantity}:h;});
  const result=model({...data,holdings:adjusted},history,year,today());
  return {...result,annual:sum(result.records,r=>r.annualUSD),partial:result.missing.length>0||result.records.some(r=>r.annualUSD===null)};
 }
 function renderProjectionBody(){
  const data=state,acc=accounts(),hold=(data.holdings||[]).filter(h=>Number(h.quantity)>0);
  options("ip-broker",[...new Set(acc.map(broker))].sort().map(b=>[b,b]),"All brokerages");
  const b=el("ip-broker").value,aa=acc.filter(a=>b==="all"||broker(a)===b);
  options("ip-account",aa.map(a=>[a.id,broker(a)+" · "+a.name]),"All accounts");
  const id=el("ip-account").value,ids=new Set(aa.filter(a=>id==="all"||a.id===id).map(a=>a.id)),hh=hold.filter(h=>ids.has(h.accountId));
  options("ip-security",[...new Map(hh.map(h=>[key(h),h.symbol+" ("+(h.currency||"USD")+")"])).entries()].sort((a,b)=>a[1].localeCompare(b[1])),"All securities");
  const years=[yearNow(),yearNow()+1,yearNow()+2];options("ip-year",years.map(y=>[String(y),String(y)]));el("ip-year").value=String(modeYear);
  const sec=el("ip-security").value,selected=hh.filter(h=>sec==="all"||key(h)===sec);
  const reconciliation=cashReconciliation(data);
  const result=projectionFor(data,selected,modeYear,reconciliation),rr=result.records,root=el("ip-output");root.replaceChildren();
  const annual=result.annual,remaining=sum(rr,r=>sum(r.remainingEvents,e=>e.usd)),unplanned=rr.filter(r=>!r.frequency),unplannedUSD=sum(unplanned,r=>r.annualUSD),missingFX=rr.filter(r=>r.annualUSD===null);
  const grid=node(root,"div");grid.className="grid";
  for(const [title,v,sub] of [[modeYear+" full-year projection",annual,"Current shares held for a full calendar year"],["Average monthly",annual/12,"Annual estimate / 12"],["Remaining in "+yearNow(),remaining,"After "+today()+" through December 31; scheduled estimates only"]]){
   const c=node(grid,"div");c.className="card";node(c,"small",title);node(c,"div",usd(v)).className="metric";node(c,"small",sub);
  }
  node(root,"p",rr.length+" projected position(s) · "+result.zero.length+" zero-payout position(s) omitted · "+result.missing.length+" missing rate(s) · "+missingFX.length+" missing FX · "+unplanned.length+" unscheduled. Scope: selected owner, brokerage and account filters. Full-year estimate includes money market distributions. Remaining-year estimates use expected dates, not a reconciliation to actual receipts; ex-date eligibility is not checked.").className="muted";
  const selectedIds=new Set(selected.map(h=>h.id)),scopeIds=new Set(selected.map(h=>h.accountId)),reconciled=reconciliation.accounts.filter(a=>scopeIds.has(a.accountId)),deducted=[...reconciliation.byHolding].filter(([id])=>selectedIds.has(id)).reduce((n,[,a])=>n+a.deduction,0);
  if(deducted>0)node(root,"p","Money market projection uses adjusted earning balances: "+usd(deducted)+" estimated Fidelity cash reconciliation deduction. Original broker shares and basis are unchanged.").className="muted";
  node(root,"h3","Margin interest expense · separate from gross income");
  node(root,"p","Projected margin interest: unavailable. Current snapshots do not provide a verified margin loan balance and applicable rate. Gross income above is not reduced by margin interest.").className="muted";
  if(reconciled.some(a=>a.residual>=.01))tbl(root,["Account","Unallocated reconciliation deficit","Classification"],reconciled.filter(a=>a.residual>=.01).map(a=>[a.name,usd(a.residual),"Unconfirmed liability / timing difference; not assumed margin"]));
  const stale=rr.filter(r=>r.rateAsOf&&Date.now()-Date.parse(r.rateAsOf)>7*86400000);if(stale.length)node(root,"p",stale.length+" projected position(s) use rate data older than seven days.").className="note";
  node(root,"h3","Monthly projected distributions · "+modeYear);
  const body=tbl(root,["Month","Dividend / distributions","Money market","Total projected"],[]),chartMonths=[];
  for(let m=0;m<12;m++){
   const month=String(m+1).padStart(2,"0"),rows=rr.flatMap(r=>r.events.filter(e=>e.date.slice(5,7)===month).map(e=>({...e,r}))),tr=node(body,"tr"),td=node(tr,"td"),name=new Date(Date.UTC(modeYear,m,1)).toLocaleString("en-US",{month:"long",timeZone:"UTC"}),k=modeYear+"-"+month;
   chartMonths.push({key:k,label:name+" "+modeYear,short:name.slice(0,3),total:sum(rows,x=>x.usd),rows});
   const btn=node(td,"button",(expanded.has(k)?"▾ ":"▸ ")+name);btn.type="button";btn.className="btn secondary";btn.setAttribute("aria-expanded",String(expanded.has(k)));
   node(tr,"td",usd(sum(rows.filter(x=>x.r.h.kind!=="money"),x=>x.usd)));node(tr,"td",usd(sum(rows.filter(x=>x.r.h.kind==="money"),x=>x.usd)));node(tr,"td",usd(sum(rows,x=>x.usd)));
   const detail=node(body,"tr");detail.hidden=!expanded.has(k);detail.style.display=detail.hidden?"none":"";const cell=node(detail,"td");cell.colSpan=4;
   if(rows.length)tbl(cell,["Security","Broker / account","Shares","Div/share","Expected USD","Timing / rate source"],rows.sort((a,b)=>a.r.ticker.localeCompare(b.r.ticker)).map(x=>[x.r.ticker,broker(x.r.a)+" · "+x.r.a.name,String(Number(x.r.q.toFixed(6)))+(x.r.h.reportedQuantity!==undefined?" (adjusted)":""),native(x.perShare,x.r.payCurrency),usd(x.usd)+(x.r.payCurrency!=="USD"?" ("+native(x.native,x.r.payCurrency)+")":""),x.date+(x.exDate?" · ex "+x.exDate:"")+" · "+x.r.timing+" · "+x.r.source]));else node(cell,"p","No scheduled distributions in this month.");
   btn.onclick=()=>{if(expanded.has(k))expanded.delete(k);else expanded.add(k);detail.hidden=!expanded.has(k);detail.style.display=detail.hidden?"none":"";btn.textContent=(detail.hidden?"▸ ":"▾ ")+name;btn.setAttribute("aria-expanded",String(!detail.hidden));};
  }
  if(unplanned.length){const tr=node(body,"tr");node(tr,"td","Unscheduled annual estimate");node(tr,"td","—");node(tr,"td","—");node(tr,"td",usd(unplannedUSD));}
  const total=node(body,"tr");node(total,"td","Full year total");node(total,"td",usd(sum(rr.filter(r=>r.h.kind!=="money"),r=>r.annualUSD)));node(total,"td",usd(sum(rr.filter(r=>r.h.kind==="money"),r=>r.annualUSD)));node(total,"td",usd(annual));
  window.marketMonthlyIncomeChart?.mount(root,{mode:"projected",table:body.closest(".tablewrap"),months:chartMonths,caption:"Scheduled gross projected distributions (USD), including money market. Click a month to see securities, shares and estimated payouts.",extra:"Scheduled total: "+usd(sum(chartMonths,m=>m.total))+" · Unscheduled annual estimate: "+usd(unplannedUSD)+" · Full-year estimate: "+usd(annual)+(missingFX.length?" · Missing FX excluded.":""),detail(parent,m){if(!m.rows.length){node(parent,"p","No scheduled distributions in this month.");return;}tbl(parent,["Security","Broker / account","Shares","Div/share","Expected USD","Payment date"],m.rows.map(x=>[x.r.ticker,broker(x.r.a)+" · "+x.r.a.name,String(Number(x.r.q.toFixed(6)))+(x.r.h.reportedQuantity!==undefined?" (adjusted)":""),native(x.perShare,x.r.payCurrency),usd(x.usd),x.date]));}});
  node(root,"h3","Projected income by security");
  tbl(root,["Security","Broker / account","Shares","Payments/year","Annual USD","Remaining "+yearNow(),"Rate source"],rr.sort((a,b)=>a.ticker.localeCompare(b.ticker)).map(r=>[r.ticker,broker(r.a)+" · "+r.a.name,String(Number(r.q.toFixed(6)))+(r.h.reportedQuantity!==undefined?" (adjusted)":""),r.frequency||"Unknown",usd(r.annualUSD)+(r.payCurrency!=="USD"?" ("+native(r.annualNative,r.payCurrency)+")":""),r.frequency?usd(r.annualUSD===null?null:sum(r.remainingEvents,e=>e.usd)):"Unknown",r.source+(r.rateAsOf?" · "+String(r.rateAsOf).slice(0,10):"")]));
  if(result.missing.length){const d=node(root,"details");node(d,"summary","Positions needing dividend data ("+result.missing.length+")");tbl(d,["Security","Account","Reason"],result.missing.map(r=>[r.h.symbol,r.a.name,r.reason]));}
  status();
 }
 async function loadHistory(){
  if(historyBusy)return;historyBusy=true;el("ip-history").disabled=true;historyMessage="Loading saved SharePoint payment history…";status();
  try{const end=today(),start=(yearNow()-2)+"-01-01",r=await window.MarketTransactionLedger.load(start,end,false);history=r.rows;historyLoaded=true;historyMessage="Saved payment history loaded "+start+" to "+end+"; historical coverage is not verified.";}
  catch(e){historyMessage="Payment history unavailable: "+e.message;}
  finally{historyBusy=false;el("ip-history").disabled=false;renderProjection();}
 }
 async function refreshRates(force=false){
  if(ratesBusy){if(!force)queued=true;return;}ratesBusy=true;el("ip-rates").disabled=true;
  const targets=[...new Set((state.holdings||[]).filter(h=>Number(h.quantity)>0&&(h.currency||"USD")==="USD"&&/^[A-Z][A-Z0-9.-]{0,14}$/.test(String(h.symbol).toUpperCase())&&!/\.(OL|XOSE)$/i.test(h.symbol)&&!(state.dividends||[]).some(p=>p.holdingId===h.id)).map(h=>String(h.symbol).toUpperCase()))].filter(t=>force||Date.now()-Date.parse(state.incomeProjectionRates?.[t]?.asof||"")>7*86400000||!state.incomeProjectionRates?.[t]?.asof);
  let count=0,fail=0;const updates={};
  try{
   for(let i=0;i<targets.length;i+=20){
    const chunk=targets.slice(i,i+20);rateMessage="Refreshing dividend data "+Math.min(i+20,targets.length)+"/"+targets.length+"…";status();
    try{
     const res=await fetch("https://market-portfolio-gateway-dafrbba7grdjgbhn.westus3-01.azurewebsites.net/api/schwab/quotes?fundamentals=true&symbols="+encodeURIComponent(chunk.join(",")),{credentials:"include",cache:"no-store",signal:AbortSignal.timeout(45000)});
     if(!res.ok)throw Error("HTTP "+res.status);const d=await res.json();if(d.source!=="Charles Schwab Market Data"||!Array.isArray(d.quotes))throw Error("Unexpected quote data");
     for(const t of chunk){const v=d.quotes.find(x=>x.symbol===t&&x.available&&["EQUITY","ETF","CLOSED_END_FUND","MUTUAL_FUND"].includes(x.assetType)&&(!x.currency||x.currency==="USD"));if(!v){fail++;continue;}
      const n=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0?x:null,annual=n(v.annualDividend),yieldPct=n(v.dividendYieldPct),zero=annual===0&&yieldPct===0;
      if(!(annual>0)&&!(yieldPct>0)&&!zero){fail++;continue;}
      updates[t]={annualDividend:annual,dividendYieldPct:yieldPct,referencePrice:n(v.lastPrice),verifiedZero:zero,asof:d.retrievedAt||new Date().toISOString(),source:"Charles Schwab"};count++;
     }
    }catch(e){fail+=chunk.length;rateMessage="Dividend data refresh: "+e.message;status();if(/HTTP (401|403)/.test(e.message))break;}
   }
   if(count){state.incomeProjectionRates={...(state.incomeProjectionRates||{}),...updates};await save();}
   rateMessage=targets.length?count+" dividend rate(s) refreshed; "+fail+" unavailable or not returned. Existing cached rates retained on failure.":"Dividend-rate cache is current or no eligible US securities need lookup.";
  }catch(e){rateMessage="Dividend-rate refresh failed: "+e.message;}
  finally{ratesBusy=false;el("ip-rates").disabled=false;renderProjection();if(queued){queued=false;void refreshRates(false);}}
 }
 function update(){
  const next=JSON.stringify((state.accounts||[]).filter(a=>a.connected?.syncedAt).map(a=>[a.id,a.connected.syncedAt]).sort());
  const changed=signature!==null&&signature!==next;signature=next;renderProjection();if(changed)void refreshRates(false);
 }
 function setMode(projected){const changed=active!==projected;active=projected;actualFilters.forEach(x=>{x.hidden=projected;x.style.display=projected?"none":""});projectedFilters.forEach(x=>{x.hidden=!projected;x.style.display=projected?"":"none"});if(changed){if(projected){renderProjection();syncBroker("dh-broker","ip-broker");}else syncBroker("ip-broker","dh-broker");}actual.hidden=projected;actual.style.display=projected?"none":"";panel.hidden=!projected;wrap.hidden=!projected;wrap.style.display="none";for(const [id,on] of [["ip-actual",!projected],["ip-projected",projected]]){el(id).className=on?"btn":"btn secondary";el(id).setAttribute("aria-pressed",String(on));}if(projected){renderProjection();if(!historyLoaded&&!historyBusy)void loadHistory();void refreshRates(false);}}
 el("ip-assumptions").onclick=()=>{wrap.hidden=false;wrap.style.display=wrap.style.display==="none"?"":"none";wrap.open=wrap.style.display!=="none";if(wrap.open)wrap.scrollIntoView({block:"start",behavior:"smooth"});};
 el("ip-actual").onclick=()=>setMode(false);el("ip-projected").onclick=()=>setMode(true);
 for(const id of ["ip-broker","ip-account","ip-security"])el(id).onchange=renderProjection;
 el("ip-year").onchange=()=>{modeYear=Number(el("ip-year").value);renderProjection();};
 el("ip-rates").onclick=()=>void refreshRates(true);el("ip-history").onclick=()=>void loadHistory();
 window.marketIncomeProjection={update,model,holdingTotals(rows){const result=projectionFor(state,rows,modeYear),map=new Map();for(const r of result.records)map.set(r.h.id,{amount:r.annualUSD,source:r.source});for(const r of result.zero)map.set(r.h.id,{amount:0,source:"Verified non-paying"});return map;},dashboardTotals(scope){const ids=new Set(scope.map(a=>a.id)),hs=state.holdings.filter(h=>ids.has(h.accountId)&&Number(h.quantity)>0);const x=projectionFor(state,hs,modeYear);return {value:x.records.length||x.zero.length||!hs.length?x.annual:null,partial:x.partial,year:modeYear};},missingReferenceKeys(){const all=model(state,history,modeYear,today());const key=window.marketDividendReference?.key;return key?[...new Set([...all.missing.map(x=>x.h),...all.records.filter(x=>!x.frequency).map(x=>x.h)].map(key).filter(Boolean))]:null;}};update();
})(function projectionModel(s,history,year,today){
 const sym=h=>String(h.symbol||"").trim().toUpperCase();
 const cur=h=>String(h.currency||"USD").toUpperCase();
 const valid=n=>n!==null&&n!==undefined&&n!==""&&Number.isFinite(Number(n));
 const date=(y,m,d)=>`${y}-${String(m+1).padStart(2,"0")}-${String(Math.min(d,new Date(Date.UTC(y,m+1,0)).getUTCDate())).padStart(2,"0")}`;
 const records=[],missing=[],zero=[];
 for(const h of s.holdings||[]){
  const a=(s.accounts||[]).find(a=>a.id===h.accountId);
  if(!a||h.kind==="option"||!(Number(h.quantity)>0)||!sym(h))continue;
  const ticker=sym(h),currency=cur(h),q=Number(h.quantity);
  const p=(s.dividends||[]).find(p=>p.holdingId===h.id);
  const f=currency==="USD"&&!/\.(OL|XOSE)$/.test(ticker)?(s.incomeProjectionRates?.[ticker]||s.watchlistFundamentals?.[ticker]):null;
  const refKey=currency==="USD"?"dividend:"+ticker.replace(/\.(XOSE|OL)$/,"")+":US:USD":currency==="NOK"?"dividend:"+ticker.replace(/\.(XOSE|OL)$/,"")+":XOSE:NOK":null;
  const ref=s.dividendReferences?.[refKey];
  const match=history.filter(r=>r.includeInReporting&&!r.review&&["DIVIDEND","MONEY_MARKET_INCOME"].includes(r.category)&&Number(r.amount)>0&&String(r.symbol||"").toUpperCase()===ticker&&String(r.raw?.instrumentCurrency||r.currency||"").toUpperCase()===currency&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&r.date<=today);
  const dates=[...new Set(match.map(r=>r.date))].sort();
  const months=[...new Set(dates.map(d=>Number(d.slice(0,4))*12+Number(d.slice(5,7))-1))];
  const gaps=months.slice(1).map((m,i)=>m-months[i]);
  const historicalStep=[1,3,6,12].find(step=>gaps.length>=1&&gaps.every(g=>g%step===0)&&gaps.filter(g=>g===step).length>=1&&gaps.every(g=>g<=step*2));
  let annual=null,frequency=null,source="",payCurrency=currency,anchor=null,timing="",rateAsOf=null;
  if(p&&valid(p.perShare)&&Number(p.perShare)>=0&&[1,2,4,12].includes(Number(p.frequency))){
   frequency=Number(p.frequency);annual=Number(p.perShare)*frequency;payCurrency=p.currency||"USD";source="Saved profile";anchor=/^\d{4}-\d{2}-\d{2}$/.test(p.nextDate||"")?p.nextDate:null;
  }else if(ref?.overrideRate===true&&valid(ref.annualDividend)&&Number(ref.annualDividend)>=0){annual=Number(ref.annualDividend);source="Manual reference override";rateAsOf=ref.reviewedAt;}else if(f){
   if(valid(f.annualDividend)&&Number(f.annualDividend)>0){annual=Number(f.annualDividend);source=f.source||"Cached annual dividend";}
   else if(valid(f.dividendYieldPct)&&Number(f.dividendYieldPct)>0&&Number(f.referencePrice||h.price)>0){annual=Number(f.dividendYieldPct)/100*Number(f.referencePrice||h.price);source=(f.source||"Cached")+" yield estimate";}
   else if(f.verifiedZero===true){annual=0;source="Provider reported zero";}
   rateAsOf=f.asof||null;
  }
  if(annual===null&&ref&&["active","non-paying"].includes(ref.status)&&valid(ref.annualDividend)){annual=Number(ref.annualDividend);source="Reviewed reference fallback";rateAsOf=ref.reviewedAt;}
  if(annual===0){zero.push({h,a});continue;}
  if(!(annual>0)){missing.push({h,a,reason:"No verified per-share amount or yield"});continue;}
  const referenceMonths=(!p&&Array.isArray(ref?.paymentMonths)&&ref.paymentMonths.length&&ref.paymentMonths.every(m=>Number.isInteger(m)&&m>=1&&m<=12))?ref.paymentMonths:null;
  if(!frequency)frequency=referenceMonths?referenceMonths.length:h.kind==="money"?12:historicalStep?12/historicalStep:null;
  if(referenceMonths){anchor=ref.nextPayDate||dates.at(-1)||`${year}-12-15`;timing="Reviewed typical payment months · estimated";}else if(anchor)timing="Profile date";
  else if(dates.length&&frequency){anchor=dates.at(-1);timing="Historical payment timing";}
  else if(frequency){anchor=`${year}-12-15`;timing="Assumed payment months";}
  else timing="Timing unavailable";
  const fx=payCurrency==="USD"?1:payCurrency===currency&&Number(h.fx?.usdPerUnit)>0?Number(h.fx.usdPerUnit):null;
  const base={h,a,ticker,q,payCurrency,source,timing,rateAsOf,annualNative:q*annual,annualUSD:fx===null?null:q*annual*fx,frequency,events:[],remainingEvents:[]};
  if(frequency&&anchor){
   const step=12/frequency,am=Number(anchor.slice(5,7))-1,ad=Number(anchor.slice(8,10));
   function events(y){return Array.from({length:12},(_,m)=>m).filter(m=>referenceMonths?referenceMonths.includes(m+1):((m-am)%step+step)%step===0).map(m=>({date:referenceMonths&&ref.nextPayDate?.startsWith(y+"-"+String(m+1).padStart(2,"0"))?ref.nextPayDate:date(y,m,ad),exDate:referenceMonths&&ref.nextPayDate?.startsWith(y+"-"+String(m+1).padStart(2,"0"))?ref.nextExDate:null,perShare:annual/frequency,native:q*annual/frequency,usd:fx===null?null:q*annual/frequency*fx}));}
   base.events=events(year);base.remainingEvents=events(Number(today.slice(0,4))).filter(e=>e.date>today);
  }
  records.push(base);
 }
 return {records,missing,zero};
});
