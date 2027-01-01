/* Calendar-year reporting. Read-only: baseline and ledger are never modified.
   Economic performance uses opening/end market values; realized uses acquisition basis.
   No inference of complete activity from a successful history read. */
(function(root){
"use strict";
const N=v=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?null:Number(v);
const sym=(v,c)=>{const t=String(v||"").trim().toUpperCase();return c==="NOK"?t.replace(/\.(OL|XOSE)$/,""):t;};
const canon=v=>String(v||"").toLowerCase().replace(/[^a-z]/g,"").replace("charlesschwab","schwab").replace("interactivebrokers","ibkr");
const key=(a,s,c)=>JSON.stringify([String(a),sym(s,c),c||"USD"]);
const qtyNear=(a,b)=>Math.abs(a-b)<=Math.max(.00001,Math.abs(b)*1e-7);
const sum=(rows,f)=>{const v=rows.map(f);return v.every(x=>N(x)!==null)?v.reduce((s,x)=>s+Number(x),0):null;};
const category=r=>String(r.category||r.type||"").toUpperCase();
const dateKey=d=>{const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).map(x=>[x.type,x.value]));return parts.year+"-"+parts.month+"-"+parts.day;};
const isCash=r=>["MONEY_MARKET_INCOME","INTEREST","INTEREST_EXPENSE","TAX","DEPOSIT","WITHDRAWAL","CASH_SWEEP","CASHRECEIPT","CASHDISBURSEMENT"].includes(category(r));
const securityActivity=(r,lib,perf)=>!!lib.securityDistributionKind(r)||!!perf.trade(r)||perf.isTransfer(r)||!isCash(r);
const supported=p=>p.kind!=="money"&&p.kind!=="option"&&N(p.quantity)!==null&&p.quantity>=0;
const aggregate=ps=>({quantity:sum(ps,h=>N(h.quantity)),basis:sum(ps,h=>N(h.basis)),value:sum(ps,h=>N(h.value))});
function baselinePositions(d){return (d?.records||[]).map(r=>({accountId:r[0],symbol:r[1],kind:r[2],currency:r[3],quantity:r[4],basis:r[5],value:r[6],asOf:r[9],id:r[11]}));}
function calculate({year,today,inventory,scope,positions,rows,baselines,conflicts=[],reviews={},lib,perf}){
 const currentYear=Number(today.slice(0,4)),start=year+"-01-01",end=year===currentYear?today:year+"-12-31";
 const selected=new Set(scope.map(a=>String(a.id))),brokers=new Set(scope.map(a=>canon(a.broker)));
 const usable=y=>!conflicts.includes(y)&&baselines[y]?.confirmed===true&&baselines[y]?.year===y?baselines[y]:null;
 const opening=usable(year-1),closing=year===currentYear?null:usable(year);
 const opened=new Set((opening?.accounts||[]).map(a=>String(a[0]))),closed=new Set((closing?.accounts||[]).map(a=>String(a[0])));
 const groups=new Map(),accountRows=[],warnings=[],unsafe=new Set(),unmatched=new Set(),unassigned=new Set();
 const group=(a,s,c)=>{const k=key(a,s,c);if(!groups.has(k))groups.set(k,{key:k,accountId:String(a),symbol:sym(s,c),currency:c||"USD",opening:[],closing:[],current:[],rows:[]});return groups.get(k);};
 for(const [field,ps] of [["opening",baselinePositions(opening)],["closing",baselinePositions(closing)],["current",positions]]){
  for(const p of ps)if(selected.has(String(p.accountId))&&p.symbol)group(p.accountId,p.symbol,p.currency||"USD")[field].push(p);
 }
 const loaded=Array.isArray(rows),source=loaded?rows.map(lib.reportingRow):[];
 const resolve=perf.resolveAccounts(inventory,source);
 // Account + exact instrument currency. If a cash denomination differs, do not
 // guess which security it belongs to. NOK venue suffixes are normalized.
 const seen=new Set();
 for(const r of source){
  if(!brokers.has(canon(r.broker))||r.date>today)continue;
  const id=resolve(r),inPeriod=r.date>=start&&r.date<=end;
  if(!id){if(inPeriod&&(r.includeInReporting||r.review))unmatched.add(canon(r.broker));continue;}
  if(!selected.has(String(id)))continue;
  if(!r.key||seen.has(r.key)){if(inPeriod&&r.includeInReporting)unsafe.add(String(id));continue;}seen.add(r.key);
  const reported=inPeriod?{...r,reportAccountId:String(id)}:null;if(reported)accountRows.push(reported);
  if(!r.symbol||/^CURRENCY_/i.test(r.symbol)){
   if(inPeriod&&(r.includeInReporting||r.review)){
    if(lib.securityDistributionKind(r)||/DIVIDEND|DISTRIBUTION|CAPITAL.?GAIN/i.test(category(r)))unassigned.add(String(id));
    else if(securityActivity(r,lib,perf))unsafe.add(String(id));
   }continue;
  }
  // Keep money-market and other cash activity out of the security engine,
  // except classified security distributions (interest included).
  if(isCash(r)&&!lib.securityDistributionKind(r)&&!r.review)continue;
  let c=String(r.raw?.instrumentCurrency||r.currency||"").toUpperCase();
  // A dividend can be paid in a different currency than the underlying security.
  // Prefer an existing unique account/instrument identity for explicitly identified income only.
  if(lib.securityDistributionKind(r)&&!r.raw?.instrumentCurrency){
   const candidates=[...groups.values()].filter(g=>g.accountId===String(id)&&g.symbol===sym(r.symbol,g.currency)&&(g.opening.length||g.closing.length||g.current.length));
   if(candidates.length===1)c=candidates[0].currency;
   else if(candidates.length>1&&!candidates.some(g=>g.currency===c)){if(inPeriod)unassigned.add(String(id));continue;}
  }
  if(reported)reported.reportSecurityCurrency=c;
  if(!c){if(inPeriod)unsafe.add(String(id));continue;}
  group(id,r.symbol,c).rows.push(r);
 }
 const accountMap=new Map(scope.map(a=>[String(a.id),a]));
 const currentComplete=a=>!!a?.connected?.provider&&Number.isInteger(a.connected.positionCount)&&Number.isFinite(Date.parse(a.connected.asOf||a.connected.syncedAt))&&positions.filter(h=>String(h.accountId)===String(a.id)&&h.source!=="supplemental").length===a.connected.positionCount;
 const completeOn=(a,last)=>currentComplete(a)&&String(a.connected.asOf||a.connected.syncedAt).slice(0,10)>=last;
 const results=[];
 for(const g of groups.values()){
  const account=accountMap.get(g.accountId),inYear=g.rows.filter(r=>r.date>=start&&r.date<=end),periodRelevant=g.opening.length||g.closing.length||(year===currentYear&&g.current.length)||inYear.length;
  if(!periodRelevant)continue;
  const kinds=[...g.opening,...g.closing,...g.current],moneyFund=kinds.length&&kinds.every(h=>h.kind==="money");
  if(moneyFund)continue;
  const instrumentOK=new Set(g.current.map(h=>h.identity).filter(Boolean)).size<=1&&kinds.every(supported)&&!kinds.some(h=>h.kind==="option")&&!/\d{6}[CP]\d{8}$/.test(g.symbol);
  const open=aggregate(g.opening),finish=aggregate(year===currentYear?g.current:g.closing),live=aggregate(g.current);
  const last=inYear.filter(r=>r.includeInReporting&&securityActivity(r,lib,perf)).reduce((d,r)=>r.date>d?r.date:d,start);
  const openKnown=opened.has(g.accountId),endKnown=year===currentYear?(g.current.length>0||completeOn(account,last)):closed.has(g.accountId);
  // An absent position is zero only given a complete snapshot for that account.
  const currentAnchor=(g.current.length>0||currentComplete(account))&&(!account?.connected||completeOn(account,g.rows.reduce((d,r)=>r.date>d?r.date:d,start)));
  const reasons=[],saleCandidates=[],trades=[],divs=[];
  let income=0,buy=0,sell=0,reinvest=0,blocked=false,roc=false;
  const block=reason=>{blocked=true;if(!reasons.includes(reason))reasons.push(reason);};
  if(!loaded)block("Load saved transaction history");
  if(!instrumentOK)block("Unsupported instrument / short position");
  if(unsafe.has(g.accountId))block("Unattributed position activity in this account");
  for(const r of inYear){
   if(!r.includeInReporting){if(r.review){block("Transaction held for review");if(category(r)==="SELL"||category(r)==="TRADE"&&N(r.amount)>0)saleCandidates.push({key:r.key,date:r.date,qty:null,proceeds:null,cost:null,gain:null,method:"Held for review",reason:"Source transaction held for review"});}continue;}
   const kind=lib.securityDistributionKind(r);
   if(kind){
    const v=lib.usdValue(r);if(v===null){block("Distribution missing USD conversion");continue;}
    income+=v;divs.push({r,amount:v,distributionKind:kind});if(kind==="roc")roc=true;continue;
   }
   if(isCash(r)&&!perf.isTransfer(r))continue;
   if(perf.isTransfer(r)){
    const v=reviews[r.key];if(v?.mode==="cash"&&v.fingerprint===perf.fingerprint(r))continue;
    block("Security transfer or journal needs period valuation");continue;
   }
   const t=perf.trade(r);
   if(t?.side==="sell"||category(r)==="SELL"||category(r)==="TRADE"&&N(r.amount)>0){
    saleCandidates.push({key:r.key,date:r.date,qty:t?.side==="sell"?t.qty:null,proceeds:t?.side==="sell"?t.cash:null,cost:null,gain:null,method:"Unresolved",reason:t?.error||"Acquisition basis not yet reconciled"});
   }
   if(!t||t.error||g.currency!=="USD"){block(t?.error||"Unsupported position activity / foreign trade");continue;}
   trades.push({...t,r});if(t.side==="buy"){buy+=t.cash;if(t.reinvest)reinvest+=t.cash;}else sell+=t.cash;
  }
  const pairs=perf.reinvestmentPairs(trades,divs);
  if(trades.some(t=>t.reinvest&&!pairs.has(t.r.key)))block("Unmatched reinvestment payment");
  const delta=trades.reduce((s,t)=>s+(t.side==="buy"?t.qty:-t.qty),0);
  const groupedDays=new Map();for(const t of trades){if(!groupedDays.has(t.r.date))groupedDays.set(t.r.date,[]);groupedDays.get(t.r.date).push(t);}
  const stamp=t=>Date.parse(t.r.raw?.activityTime||t.r.raw?.date||"");
  let ordered=true;
  for(const ts of groupedDays.values())if(ts.some(t=>t.side==="buy")&&ts.some(t=>t.side==="sell")){const times=ts.map(stamp);if(times.some(x=>!Number.isFinite(x))||new Set(times).size!==times.length||ts.some(t=>!String(t.r.raw?.activityTime||t.r.raw?.date||"").includes("T")))ordered=false;}
  const orderedTrades=trades.slice().sort((a,b)=>a.r.date.localeCompare(b.r.date)||(stamp(a)-stamp(b)||0)||a.r.key.localeCompare(b.r.key));
  const quantityOK=openKnown&&endKnown&&open.quantity!==null&&finish.quantity!==null&&qtyNear(open.quantity+delta,finish.quantity);
  if(!openKnown)reasons.push("No opening baseline for this account");
  if(!endKnown)reasons.push("No confirmed ending position snapshot");
  if(openKnown&&endKnown&&!quantityOK)reasons.push("Opening shares and recorded trades do not reconcile");
  if(year===currentYear&&account?.connected&&g.current.length&&last>String(account.connected.asOf||account.connected.syncedAt||"").slice(0,10))block("Broker snapshot predates recorded activity");
  if(openKnown&&ordered){let q=open.quantity;for(const t of orderedTrades){q+=t.side==="buy"?t.qty:-t.qty;if(q<-.00001){block("Sale exceeds reconciled position");break;}}}
  const stale=g.opening.some(p=>!p.asOf||p.asOf.slice(0,10)<opening.referenceDate)||(year!==currentYear&&g.closing.some(p=>!p.asOf||p.asOf.slice(0,10)<closing.referenceDate));
  if(stale)reasons.push("Opening or ending market value has an older source timestamp");
  const economic=!blocked&&quantityOK&&open.value!==null&&finish.value!==null&&open.value>=0&&finish.value>=0?finish.value-open.value+sell-buy+income:null;
  const capital=economic!==null?open.value+buy-reinvest:null;
  // Prefer independently reconciled historical sale details. This extends the
  // existing engine without changing any historical metric or review decision.
  const bySale=new Map();
  if(saleCandidates.length&&loaded&&instrumentOK&&g.currency==="USD"&&currentAnchor&&live.basis!==null&&live.value!==null&&g.rows.length){
   const automatic=perf.autoOpening(g.rows,live,reviews),history=perf.evaluate(g.rows,live,String(year),automatic);
   const events=history.ok?history.saleEvents:perf.partialRealized(g.rows,live,String(year),automatic)?.saleEvents;
   for(const e of events||[])if(e.date>=start&&e.date<=end)bySale.set(e.key,{...e,method:history.ok?"Reconciled recorded FIFO estimate":"Reconciled closed-cycle estimate",reason:history.ok?history.reason:"Independent closed cycle; other sales may be unresolved"});
  }
  // Aggregate opening basis is not a tax lot. Allocate it proportionally
  // across opening shares, then consume later recorded purchases FIFO.
  if(!blocked&&quantityOK&&ordered&&!roc&&open.basis!==null&&open.basis>=0&&g.currency==="USD"){
   const lots=open.quantity>0?[{qty:open.quantity,cost:open.basis}]:[];
   for(const t of orderedTrades){
    if(t.side==="buy"){lots.push({qty:t.qty,cost:t.cash});continue;}
    let left=t.qty,cost=0;
    while(left>1e-6&&lots.length){const l=lots[0],take=Math.min(left,l.qty),part=l.cost*take/l.qty;cost+=part;l.qty-=take;l.cost-=part;left-=take;if(l.qty<=1e-6)lots.shift();}
    if(left>1e-6)break;
    if(!bySale.has(t.r.key))bySale.set(t.r.key,{key:t.r.key,date:t.r.date,qty:t.qty,proceeds:t.cash,cost,gain:t.cash-cost,method:"Opening aggregate basis estimate",reason:"Opening broker cost allocated over opening shares; actual sold lots may differ."});
   }
  }
  const sales=saleCandidates.map(s=>bySale.get(s.key)||s);
  if(roc&&sales.some(s=>s.cost===null))reasons.push("Return of capital requires realized-basis review");
  if(sales.some(s=>s.cost===null))reasons.push("Some sale cost bases are unresolved");
  const realizedPartial=sales.some(s=>s.gain===null)||unsafe.has(g.accountId)||unmatched.has(canon(account.broker))||blocked&&inYear.some(r=>!isCash(r)&&!lib.securityDistributionKind(r));
  const knownSales=sales.filter(s=>s.gain!==null);
  const realized=loaded?(knownSales.length?sum(knownSales,s=>s.gain):sales.length||realizedPartial?null:0):null;
  const partial=stale||unassigned.has(g.accountId)||unmatched.has(canon(account.broker));
  results.push({...g,open,finish,live,economic,capital,returnPct:economic!==null&&capital>0?100*economic/capital:null,realized,realizedPartial:realizedPartial||partial,partial,sourceStale:stale,reasons:[...new Set(reasons)],sales,status:endKnown&&finish.quantity===0?"Closed / flat":endKnown?"Held":"Ending position unknown"});
 }
 if(unmatched.size)warnings.push("Some saved activity could not be matched to an account for the selected brokerages.");
 if(unassigned.size)warnings.push("Some distributions lack security attribution; included in account income where possible, not ticker P&L.");
 if(unsafe.size)warnings.push("Some position activity has no reliable security identity; affected estimates withheld.");
 return {year,start,end,opening,closing,loaded,groups:results,accountRows,warnings,unmatchedCount:unmatched.size,unsafeCount:unsafe.size};
}
function summarize(report,filter=()=>true){
 const gs=report.groups.filter(filter),eligible=gs.filter(g=>g.economic!==null),sales=gs.flatMap(g=>g.sales),known=sales.filter(s=>s.gain!==null),partial=gs.some(g=>g.economic===null||g.partial)||!gs.length&&(report.unmatchedCount>0||report.unsafeCount>0);
 const incompleteRealized=gs.some(g=>g.realizedPartial)||!gs.length&&(report.unmatchedCount>0||report.unsafeCount>0);
 const add=(a,f)=>a.reduce((n,x)=>n+f(x),0),economic=eligible.length?add(eligible,g=>g.economic):null,capital=add(eligible,g=>g.capital||0);
 return {groups:gs,economic,capital,returnPct:!partial&&eligible.length&&capital>0?100*economic/capital:null,economicPartial:partial,covered:eligible.length,total:gs.length,sales,knownSales:known.length,realized:!report.loaded?null:known.length?add(known,s=>s.gain):sales.length||incompleteRealized?null:0,realizedPartial:incompleteRealized||known.length<sales.length,gains:known.length?add(known,s=>Math.max(0,s.gain)):sales.length||incompleteRealized?null:report.loaded?0:null,losses:known.length?add(known,s=>Math.min(0,s.gain)):sales.length||incompleteRealized?null:report.loaded?0:null};
}
const api={calculate,summarize,key,sym,dateKey};
if(typeof module!=="undefined"&&module.exports)module.exports=api;
if(root)root.marketAnnualEngine=api;
})(typeof window!=="undefined"?window:null);
