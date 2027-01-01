/* Read-only economic performance estimates from the saved transaction ledger.
   No tax lots, balances or broker records are modified. */
(function(){
"use strict";
const n=x=>x===null||x===undefined||x===""||!Number.isFinite(Number(x))?null:Number(x);
const eps=1e-6,near=(a,b,t=.02)=>Math.abs(a-b)<=t,canon=v=>String(v||"").toLowerCase().replace(/[^a-z]/g,"").replace("charlesschwab","schwab").replace("interactivebrokers","ibkr");
const distributionKind=r=>window.marketTransactionPreview?.securityDistributionKind(r)||null;
const sym=x=>String(x||"").trim().toUpperCase();
const last4=x=>String(x||"").match(/(?:^|[•*xX])\s*(\d{4})$/)?.[1]||null;
const available=h=>h.kind!=="option"&&h.kind!=="money"&&(h.currency||"USD")==="USD"&&Number(h.quantity)>0;
function resolveAccounts(inventory,rows){
 const exact=new Map(),masked=new Map(),history=new Map();
 const add=(m,k,v)=>{if(!m.has(k))m.set(k,new Set());m.get(k).add(v)};
 for(const a of inventory){const b=canon(a.broker);for(const id of [a.id,a.connected?.providerAccountId,a.connected?.providerKey,String(a.id).replace(/^snaptrade:/,"")].filter(Boolean))add(exact,b+"|"+id,a.id);if(b==="schwab"&&a.connected?.provider==="schwab"){const m=last4(a.connected.maskedAccountNumber||a.connected.providerKey);if(m)add(masked,b+"|"+m,a.id)}}
 for(const r of rows){const m=last4(r.accountLabel);if(canon(r.broker)==="schwab"&&m)add(history,"schwab|"+m,r.accountId)}
 return r=>{const b=canon(r.broker),k=b+"|"+r.accountId;let ids=exact.get(k);if(ids?.size===1)return [...ids][0];const m=last4(r.accountLabel),mk=b+"|"+m;if(b==="schwab"&&m&&history.get(mk)?.size===1&&masked.get(mk)?.size===1)return [...masked.get(mk)][0];return null};
}
function trade(r){
 const raw=r.raw||{},cat=String(r.category||r.type||"").toUpperCase(),type=String(r.type||"").toUpperCase(),description=String(r.description||raw.description||"");
 const reinvest=cat==="REINVESTMENT"||type==="REI"||/\breinvest(?:ment|ed)?\b/i.test(description);
 let side=cat==="BUY"?"buy":cat==="SELL"?"sell":reinvest?"buy":null,q=n(raw.quantity),price=n(raw.price);
 if(type==="TRADE"||cat==="TRADE"){
  const legs=(raw.transferItems||[]).filter(x=>x.symbol&&!/^CURRENCY_/.test(x.symbol)&&!x.feeType);
  if(legs.length!==1||sym(legs[0].symbol)!==sym(r.symbol)||!["EQUITY","ETF","MUTUAL_FUND","COLLECTIVE_INVESTMENT","CLOSED_END_FUND"].includes(String(legs[0].instrumentType||"").toUpperCase()))return {error:"Unsupported Schwab trade legs"};
  const leg=legs[0],qty=n(leg.amount),effect=String(leg.positionEffect||"").toUpperCase();q=qty===null?null:Math.abs(qty);price=n(leg.price);
  const amount=n(r.amount);
  // Economic long-only model: net debit + opening or net credit + closing.
  if(amount<0&&effect==="OPENING")side="buy";else if(amount>0&&effect==="CLOSING")side="sell";else return {error:"Ambiguous trade direction or short/complex trade"};
 }
 if(!side)return null;
 if(raw.instrumentKind&&/option|future|crypto|bond/i.test(raw.instrumentKind))return {error:"Unsupported instrument"};
 const amt=n(r.amount),qty=q===null?null:Math.abs(q);
 if(r.currency!=="USD"||qty===null||qty<=eps||price===null||price<=0||amt===null)return {error:"Missing USD quantity, execution price or cash amount"};
 if(side==="buy"&&amt>=0||side==="sell"&&amt<=0)return {error:"Trade cash sign not supported"};
 const gross=qty*price,fee=n(raw.fee);let net=Math.abs(amt);
 // Use reported net cash; reconcile against known gross and fees. Never guess proceeds.
 const tolerance=Math.max(.05,gross*.002);
 if(fee!==null&&Math.abs(fee)>.005){const expected=gross+(side==="buy"?1:-1)*Math.abs(fee);if(expected<=0)return {error:"Invalid net proceeds after fee"};if(near(net,expected,tolerance)){}else if(near(net,gross,.05))net=expected;else return {error:"Execution value and reported fee do not reconcile"};}else if(!near(net,gross,tolerance))return {error:"Execution value does not reconcile to net cash"};
 return {side,qty,cash:net,reinvest:side==="buy"&&reinvest};
}

// A payment and a reinvestment must be uniquely attributable in both directions.
function reinvestmentPairs(trades,divs){
 const eligible=trades.filter(t=>t.reinvest&&t.r.key);
 const candidates=new Map(),reverse=new Map(),pairs=new Map();
 for(const t of eligible){
  const matches=divs.filter(x=>x.r.key&&x.distributionKind!=="roc"&&x.r.currency===t.r.currency&&x.r.accountId===t.r.accountId&&canon(x.r.broker)===canon(t.r.broker)&&sym(x.r.symbol)===sym(t.r.symbol)&&near(x.amount,t.cash,.05)&&Math.abs(Date.parse(x.r.date)-Date.parse(t.r.date))<=3*86400000);
  candidates.set(t.r.key,matches);
  for(const x of matches){if(!reverse.has(x.r.key))reverse.set(x.r.key,[]);reverse.get(x.r.key).push(t.r.key)}
 }
 for(const t of eligible){const m=candidates.get(t.r.key);if(m.length===1&&reverse.get(m[0].r.key).length===1)pairs.set(t.r.key,m[0].r.key)}
 return pairs;
}

// Reviews are an overlay only. A changed source record invalidates its saved decision.
const isTransfer=r=>["TRANSFER","INTERNAL_JOURNAL","JOURNAL","JOURNALED","ACAT","ACATS"].includes(String(r.category||r.type||"").toUpperCase());
const fingerprint=r=>JSON.stringify([r.date,r.symbol,r.category,r.type,r.currency,r.amount,r.raw?.quantity??null,r.raw?.transferItems??null,r.description,r.includeInReporting,!!r.review]);
function validReviews(d){return !!d&&d.kind==="performance-reviews-v1"&&Array.isArray(d.records)&&d.records.length<=2000&&JSON.stringify(d).length<=55000&&new Set(d.records.map(x=>x?.key)).size===d.records.length&&d.records.every(x=>x&&typeof x.key==="string"&&x.key.length>0&&x.key.length<=1000&&typeof x.fingerprint==="string"&&x.fingerprint.length<=16000&&["cash","opening","reset"].includes(x.mode)&&(x.mode!=="opening"||typeof x.quantity==="number"&&Number.isFinite(x.quantity)&&x.quantity>0&&typeof x.basis==="number"&&Number.isFinite(x.basis)&&x.basis>=0)&&typeof x.updatedAt==="string");}
const reviewMap=()=>Object.fromEntries((state.performanceReviews?.records||[]).map(x=>[x.key,x]));
// Fallback is deliberately a different metric from reconstructed cycle cost.
function basisProxy(holding,rows){
 const basis=n(holding.basis),shares=n(holding.quantity);
 if(basis===null||basis<0||shares===null||shares<=eps||!rows.length)return null;
 let dividends=0,count=0,seen=new Set();
 for(const r of rows){const kind=distributionKind(r);if(!kind)continue;
  if(!r.key||seen.has(r.key)||r.review)return null;seen.add(r.key);
  if(!r.includeInReporting)continue;
  const a=n(r.amount);if(r.currency!=="USD"||a===null||a<0||kind==="roc")return null;dividends+=a;count++;
 }
 const value=n(holding.value),net=basis-dividends,profit=value===null?null:value-net;
 return {basis,shares,dividends,count,value,net,effective:net/shares,profit,returnPct:profit!==null&&basis>0?100*profit/basis:null,reason:"Approximation using current broker basis and all recorded account/security distributions (return-of-capital cases require basis reconciliation). Effective cost = (basis − distributions) ÷ shares; economic P&L = current value − basis + distributions; return % = economic P&L ÷ current broker basis. Excludes realized gains/losses; distributions may relate to previously sold shares; history may be incomplete. Not a reconstructed cycle/history return or tax basis."};
}
function autoOpening(rows,holding,reviews){
 if(rows.some(r=>distributionKind(r)==="roc"))return reviews;
 const transfers=rows.filter(r=>isTransfer(r)&&r.includeInReporting&&!r.review&&(!reviews[r.key]||reviews[r.key].mode==="reset"||reviews[r.key].fingerprint!==fingerprint(r)));
 if(transfers.length!==1)return reviews;
 const r=transfers[0],raw=r.raw||{},legs=(raw.transferItems||[]).filter(x=>x.symbol&&!/^CURRENCY_/.test(x.symbol)&&!x.feeType);
 const q=legs.length===1&&sym(legs[0].symbol)===sym(r.symbol)?n(legs[0].amount):!legs.length?n(raw.quantity):null;
 // Require explicit incoming language or an opening security leg, plus a positive signed quantity.
 if(r.currency!=="USD"||q===null||q<=eps||!( /\b(?:transfer(?:red)? in|incoming transfer|received (?:from|via)|transfer from|acat(?:s)? in)\b/i.test(r.description||"") || legs.length===1&&String(legs[0].positionEffect).toUpperCase()==="OPENING"))return reviews;
 let qty=q,cost=0;
 for(const x of rows){if(x===r||!x.includeInReporting)continue;if(isTransfer(x)||x.review)return reviews;const t=trade(x);if(t?.error||t?.side==="sell")return reviews;if(t){qty+=t.qty;cost+=t.cash;}}
 const basis=n(holding.basis);if(basis===null||basis-cost<0||!near(qty,holding.quantity,Math.max(.00001,holding.quantity*1e-7)))return reviews;
 return {...reviews,[r.key]:{key:r.key,fingerprint:fingerprint(r),mode:"opening",quantity:q,basis:basis-cost,automatic:true}};
}

const empty=()=>({buys:0,sales:0,dividends:0,reinvested:0,realized:0});
function evaluate(input,holding,year,reviews={}){
 const fail=reason=>({ok:false,reason});
 const rows=input.slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.raw?.activityTime||a.raw?.date||"").localeCompare(String(b.raw?.activityTime||b.raw?.date||""))||String(a.key).localeCompare(String(b.key)));
 if(!rows.length)return fail("No recorded history for this account/security");
 const trades=[],divs=[],seen=new Set();
 for(const r of rows){
  if(!r.key)return fail("Missing transaction identity");if(seen.has(r.key))return fail("Duplicate transaction identity");seen.add(r.key);
  if(!r.includeInReporting){if(r.review)return fail("Transaction held for review");continue}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(r.date))return fail("Invalid transaction date");
  const cat=String(r.category||r.type||"").toUpperCase();
  const kind=distributionKind(r);
  if(kind){const x=n(r.amount);if(r.currency!=="USD"||x===null||x<0)return fail("Distribution entry needs review");divs.push({r,amount:x,distributionKind:kind});continue}
  if(["MONEY_MARKET_INCOME","INTEREST","INTEREST_EXPENSE","TAX","DEPOSIT","WITHDRAWAL","CASH_SWEEP","CASHRECEIPT","CASHDISBURSEMENT"].includes(cat))continue;
  if(isTransfer(r)){
   const review=reviews[r.key];
   if(review&&review.fingerprint===fingerprint(r)&&r.includeInReporting&&!r.review){
    if(review.mode==="cash")continue;
    if(review.mode==="opening"&&r.currency==="USD"){trades.push({r,side:"buy",qty:review.quantity,cash:review.basis,reinvest:false,opening:true});continue;}
   }
  }
  const t=trade(r);if(t?.error)return fail(t.error);if(!t)return fail("Unsupported position activity: "+cat);trades.push({r,...t});
 }
 if(!trades.length)return fail("No recorded purchases or sales");
 const pairs=reinvestmentPairs(trades,divs);if(trades.some(t=>t.reinvest&&!pairs.has(t.r.key)))return fail("Dividend reinvestment could not be matched uniquely to payment");
 const days=new Map();for(const t of trades){if(!days.has(t.r.date))days.set(t.r.date,[]);days.get(t.r.date).push(t)}
 for(const ts of days.values())if(ts.some(t=>t.side==="buy")&&ts.some(t=>t.side==="sell")){const times=ts.map(t=>t.r.raw?.activityTime||t.r.raw?.date);if(times.some(x=>!x||!String(x).includes("T")||!Number.isFinite(Date.parse(x)))||new Set(times.map(x=>Date.parse(x))).size!==times.length)return fail("Same-day buys and sales lack exact execution ordering");}
 const eventTime=e=>{const t=Date.parse(e.r.raw?.activityTime||e.r.raw?.date||"");return Number.isFinite(t)?t:Date.parse(e.r.date)};
 const events=[...trades.map(t=>({...t,kind:"trade"})),...divs.map(x=>({...x,kind:"div"}))].sort((a,b)=>a.r.date.localeCompare(b.r.date)||(a.kind!==b.kind?a.kind==="div"?-1:1:eventTime(a)-eventTime(b))||String(a.r.key).localeCompare(String(b.r.key)));
 let lots=[],qty=0,all=empty(),cycle=empty(),started=false,realizedYtd=0,cycleStart=null,opening=false,rocBasis=0,saleEvents=[];
 const credit=(k,v)=>{all[k]+=v;cycle[k]+=v};
 for(const e of events){
  if(e.kind==="div"){if(!started)return fail("Distribution before first recorded purchase; opening history missing");
   if(e.distributionKind==="roc"){
    if(qty<=eps||trades.some(t=>t.side==="sell"&&t.r.date>=e.r.date))return fail("Return of capital: subsequent sale or uncertain share entitlement requires basis review");
    if(trades.some(t=>t.r.date===e.r.date))return fail("Return of capital: same-day position activity requires basis review");
    const openCost=lots.reduce((s,l)=>s+l.cost,0);
    if(rocBasis+e.amount>openCost+.005)return fail("Return of capital exceeds reconstructed open basis; review required");
    rocBasis+=e.amount;
   }
   credit("dividends",e.amount);continue}
  if(e.side==="buy"){
   if(e.opening)opening=true;
   if(qty<=eps){cycle=empty();cycleStart=e.r.date;started=true}
   if(e.reinvest&&qty<=eps)return fail("Reinvestment without an existing position");
   lots.push({qty:e.qty,cost:e.cash});qty+=e.qty;credit("buys",e.cash);if(e.reinvest)credit("reinvested",e.cash);
  }else{
   if(e.qty>qty+eps)return fail("Sale exceeds recorded shares; missing opening holdings");
   let remain=e.qty,cost=0;while(remain>eps&&lots.length){const lot=lots[0],take=Math.min(remain,lot.qty),portion=lot.cost*take/lot.qty;cost+=portion;lot.qty-=take;lot.cost-=portion;remain-=take;if(lot.qty<=eps)lots.shift()}
   if(remain>eps)return fail("Unmatched sale lot");
   qty-=e.qty;if(Math.abs(qty)<eps){qty=0;lots=[]}
   const gain=e.cash-cost;saleEvents.push({key:e.r.key,date:e.r.date,qty:e.qty,proceeds:e.cash,cost,gain});credit("sales",e.cash);credit("realized",gain);if(e.r.date.slice(0,4)===year)realizedYtd+=gain;
  }
 }
 const reconstructedBasis=lots.reduce((a,l)=>a+l.cost,0)-rocBasis,expected=n(holding.basis),value=n(holding.value),shares=n(holding.quantity);
 if(shares===null||expected===null||value===null||shares<0||!near(qty,shares,Math.max(.00001,shares*1e-7)))return fail("Recorded quantities do not match current holdings");
 if(!near(reconstructedBasis,expected,Math.max(.50,expected*.0005)))return fail("Reconstructed FIFO basis differs from broker basis");
 const metrics=(x)=>{const capital=x.buys-x.reinvested,net=x.buys-x.sales-x.dividends,profit=value-net,recovered=x.sales+x.dividends-x.reinvested;return {profit,capital,net,recovered,returnPct:capital>0?100*profit/capital:null,recoveredPct:capital>0?100*recovered/capital:null,effective:shares>0?net/shares:null}};
 return {ok:true,estimate:true,shares,realizedYtd,realizedAll:all.realized,saleEvents,cycle:metrics(cycle),all:metrics(all),cycleStart,firstDate:rows[0].date,opening,reason:(opening?"Transfer opening-basis estimate; earlier ownership history excluded. Quantity and basis reconcile; not lifetime or official tax-lot performance.":"Recorded-history FIFO estimate; quantity and basis reconcile, historical completeness not independently verified.")+(rocBasis?" Return of capital included once; remaining aggregate basis reduction reconciles.":"")};
}
// Recover only flat-to-flat trade cycles whose share boundaries can be
// independently anchored to the current broker quantity. Never invent opening lots.
function partialRealized(rows,holding,year,reviews={}){
 const shares=n(holding.quantity);if(shares===null||shares<0||!rows.length||rows.some(r=>r.includeInReporting&&distributionKind(r)==="roc"))return null;
 const keys=new Set();if(rows.some(r=>!r.key||keys.has(r.key)||!keys.add(r.key)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)))return null;
 const days=new Map();for(const r of rows){if(!days.has(r.date))days.set(r.date,[]);days.get(r.date).push(r)}
 const records=[];let q=shares;
 for(const [date,rs] of [...days.entries()].sort((a,b)=>b[0].localeCompare(a[0]))){
  const events=[];let unknown=false,roc=false;
  for(const r of rs){
   if(!r.includeInReporting){if(r.review)unknown=true;continue}
   const kind=distributionKind(r);if(kind){if(kind==="roc")roc=true;continue}
   const cat=String(r.category||r.type||"").toUpperCase();
   if(["MONEY_MARKET_INCOME","INTEREST","INTEREST_EXPENSE","TAX","DEPOSIT","WITHDRAWAL","CASH_SWEEP","CASHRECEIPT","CASHDISBURSEMENT"].includes(cat))continue;
   if(isTransfer(r)){
    const v=reviews[r.key];if(v?.fingerprint===fingerprint(r)&&v.mode==="cash")continue;
    let delta=null;
    if(v?.fingerprint===fingerprint(r)&&v.mode==="opening")delta=v.quantity;
    else {const raw=r.raw||{},legs=(raw.transferItems||[]).filter(x=>x.symbol&&!/^CURRENCY_/.test(x.symbol)&&!x.feeType),qty=legs.length===1&&sym(legs[0].symbol)===sym(r.symbol)?n(legs[0].amount):!legs.length?n(raw.quantity):null,desc=String(r.description||"");
     if(qty!==null&&qty>eps&&(/\b(?:transfer(?:red)? in|incoming transfer|received (?:from|via)|transfer from|acat(?:s)? in)\b/i.test(desc)||legs.length===1&&String(legs[0].positionEffect).toUpperCase()==="OPENING"))delta=qty;
     else if(qty!==null&&Math.abs(qty)>eps&&(/\b(?:transfer(?:red)? out|outgoing transfer|transfer to|acat(?:s)? out)\b/i.test(desc)||legs.length===1&&String(legs[0].positionEffect).toUpperCase()==="CLOSING"))delta=-Math.abs(qty);
    }
    if(delta===null){unknown=true;continue}events.push({delta,barrier:true,r});continue;
   }
   const t=trade(r);if(!t||t.error){unknown=true;continue}events.push({...t,delta:t.side==="buy"?t.qty:-t.qty,barrier:!!t.reinvest,r});
  }
  // No assumption about intra-day direction; carry through only unambiguous days.
  if(unknown||events.length>1&&events.some(x=>x.delta>0)||events.some(x=>x.barrier)&&events.length>1||events.some(x=>x.delta>0)&&events.some(x=>x.delta<0))break;
  if(!events.length){if(roc)records.unshift({date,before:q,after:q,events:[],barrier:true});continue;}
  const delta=events.reduce((s,t)=>s+t.delta,0),before=q-delta;if(before<-eps)break;
  records.unshift({date,before:Math.abs(before)<eps?0:before,after:Math.abs(q)<eps?0:q,events,barrier:roc||events.some(x=>x.barrier)});q=Math.max(0,before);
 }
 let cycle=null,all=0,ytd=0,count=0,ytdCount=0,cycles=[],saleEvents=[];
 for(const day of records){
  if(day.barrier){cycle=null;continue;}
  if(day.before===0&&day.events.some(t=>t.side==="buy"))cycle={start:day.date,lots:[],gain:0,ytd:0,sales:0,ytdSales:0,saleEvents:[]};
  if(!cycle)continue;
  for(const t of day.events){
   if(t.side==="buy")cycle.lots.push({qty:t.qty,cost:t.cash});
   else{let left=t.qty,cost=0;while(left>eps&&cycle.lots.length){const l=cycle.lots[0],take=Math.min(left,l.qty),part=l.cost*take/l.qty;cost+=part;left-=take;l.qty-=take;l.cost-=part;if(l.qty<=eps)cycle.lots.shift();}
    if(left>eps){cycle=null;break}const gain=t.cash-cost;cycle.saleEvents.push({key:t.r.key,date:day.date,qty:t.qty,proceeds:t.cash,cost,gain});cycle.gain+=gain;cycle.sales++;if(day.date.slice(0,4)===year){cycle.ytd+=gain;cycle.ytdSales++;}
   }
  }
  if(cycle&&day.after===0){if(cycle.sales&&cycle.lots.length===0){all+=cycle.gain;ytd+=cycle.ytd;count+=cycle.sales;ytdCount+=cycle.ytdSales;saleEvents.push(...cycle.saleEvents);cycles.push({start:cycle.start,end:day.date,gain:cycle.gain,sales:cycle.sales});}cycle=null;}
 }
 return count?{all,ytd:ytdCount?ytd:null,count,ytdCount,cycles,saleEvents,reason:"Independently reconstructed closed ownership cycles, anchored to current share quantity through known position movements. Other realized results may be missing; not official tax lots."}:null;
}
function addPartial(proxy,partial){
 if(!proxy)return null;const realized=partial?.all??0,historyProfit=proxy.profit===null?null:proxy.profit+realized;
 return {...proxy,historyProfit,historyReturnPct:historyProfit!==null&&proxy.basis>0?100*historyProfit/proxy.basis:null,reason:proxy.reason.replace("Excludes realized gains/losses","Current-cycle fallback excludes realized gains/losses")+(partial?" History includes known realized results. "+partial.reason:" No independently reconstructed realized results available.")};
}

function positionResults(positions){
 const source=window.marketDashboardIncome?.performanceRows?.(),out=new Map();if(!source)return out;const rows=source.map(r=>window.marketTransactionPreview?.reportingRow(r)||r);
 const groups=new Map(),inventory=state.accounts||[],resolve=resolveAccounts(inventory,rows),byKey=new Map(),unmatched=new Map(),unassigned=new Map();
 for(const r of rows){const id=resolve(r);if(!id){if(r.symbol){const k=canon(r.broker)+"|"+sym(r.symbol);if(!unmatched.has(k))unmatched.set(k,[]);unmatched.get(k).push(r);}continue}if(!r.symbol){if(/DIVIDEND|DISTRIBUTION|CAPITAL.?GAIN/i.test(r.category||r.type||"")){if(!unassigned.has(id))unassigned.set(id,[]);unassigned.get(id).push(r);}continue;}const k=JSON.stringify([id,sym(r.symbol)]);if(!byKey.has(k))byKey.set(k,[]);byKey.get(k).push(r)}
 for(const h of positions){if(!available(h)){out.set(h.id,{ok:false,reason:"Only USD long security positions supported"});continue}const key=JSON.stringify([h.accountId,sym(h.symbol)]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(h)}
 for(const [key,hs] of groups){const broker=canon(inventory.find(a=>a.id===hs[0].accountId)?.broker),all=state.holdings.filter(h=>h.accountId===hs[0].accountId&&sym(h.symbol)===sym(hs[0].symbol)&&available(h));
  const invalid=all.some(h=>n(basisUSD(h))===null||n(estimatedValue(h))===null),holding={quantity:all.reduce((s,h)=>s+Number(h.quantity),0),basis:invalid?null:all.reduce((s,h)=>s+Number(basisUSD(h)),0),value:invalid?null:all.reduce((s,h)=>s+Number(estimatedValue(h)),0)};
  const ownRows=byKey.get(key)||[],ambiguous=unmatched.get(broker+"|"+sym(hs[0].symbol))||[],reviews=reviewMap(),automatic=autoOpening(ownRows,holding,reviews);
  const result=evaluate(ownRows,holding,String(new Date().getFullYear()),automatic);if(result.ok&&Object.values(automatic).some(r=>r.automatic))result.reason+=" Incoming transfer basis inferred from broker basis less recorded buys; no recorded sales.";
  // Unmatched activity from an old account does not nullify a separately reconciled account.
  // Still flag it, and never assign it to the current account by ticker alone.
  if(ambiguous.length){result.reason+=" Retired/unmatched account activity exists and is excluded from this account.";result.unmatched=ambiguous;}
  result.reviewRows=ownRows;result.unassigned=unassigned.get(hs[0].accountId)||[];if(!ownRows.length&&result.unassigned.length)result.reason+=" Unassigned distribution records exist for this account; review source activity.";result.reviewScope={account:state.accounts.find(a=>a.id===hs[0].accountId)?.name||hs[0].accountId,symbol:hs[0].symbol};result.holding=holding;result.automatic=automatic;
  if(!result.ok){result.partialRealized=partialRealized(ownRows,holding,String(new Date().getFullYear()),automatic);result.proxy=addPartial(basisProxy(holding,ownRows),result.partialRealized);}
  const sorted=hs.slice().sort((a,b)=>String(a.id).localeCompare(String(b.id)));out.set(sorted[0].id,result);for(const h of sorted.slice(1))out.set(h.id,{duplicate:true,reason:"Performance shown once for all lots in this account/security"});}
 return out;
}
// Closed positions contribute to combined HISTORY only, never to current
// share counts, cost per share, cycle P&L or account-level holdings.
function closedResults(scope){
 const source=window.marketDashboardIncome?.performanceRows?.(),out=new Map();if(!source)return out;
 const rows=source.map(r=>window.marketTransactionPreview?.reportingRow(r)||r),resolve=resolveAccounts(state.accounts||[],rows),scopeMap=new Map(scope.map(a=>[a.id,a])),groups=new Map(),existing=new Set((state.holdings||[]).map(h=>JSON.stringify([h.accountId,sym(h.symbol)])));
 for(const r of rows){const id=resolve(r),account=scopeMap.get(id);if(!account||!r.symbol||!account.connected?.provider||!Number.isFinite(Date.parse(account.connected.asOf||account.connected.syncedAt))||!Number.isInteger(account.connected.positionCount)||(state.holdings||[]).filter(h=>h.accountId===id&&h.source!=="supplemental").length!==account.connected.positionCount)continue;
  const key=JSON.stringify([id,sym(r.symbol)]);if(existing.has(key))continue;
  if(!groups.has(key))groups.set(key,{account,symbol:sym(r.symbol),rows:[]});groups.get(key).rows.push(r);
 }
 const year=String(new Date().getFullYear()),reviews=reviewMap();
 for(const {account,symbol,rows} of groups.values()){
  // A zero position is only anchored by a connected snapshot and explicit
  // trade activity. Do not presume that dividend-only activity was sold.
  if(!rows.some(r=>r.includeInReporting&&trade(r)?.side==="sell")||rows.some(r=>r.currency!=="USD"))continue;
  const holding={quantity:0,basis:0,value:0},result=evaluate(rows,holding,year,reviews);
  result.closed=true;result.reviewRows=rows;result.reviewScope={account:account.name||account.id,symbol};result.holding=holding;result.reason="Previously held (zero current shares). "+result.reason;
  if(!out.has(symbol))out.set(symbol,[]);out.get(symbol).push(result);
 }
 return out;
}
// The registry is rebuilt for each render; the dialog holds its own snapshot.
let registry=new Map(),sequence=0;function registerReview(result){if(!result.reviewId)result.reviewId="p"+(++sequence);registry.set(result.reviewId,result);return result.reviewId;}
function clearReviewRegistry(){registry.clear();}
function reviewDialog(result){
 let dialog=document.getElementById("performance-review-dialog");if(!dialog){dialog=document.createElement("dialog");dialog.id="performance-review-dialog";dialog.style.cssText="width:min(920px,94vw);max-height:87vh;overflow:auto;background:#18232e;color:#e4edf5;border:1px solid #607086;border-radius:12px;padding:18px;box-sizing:border-box";dialog.setAttribute("aria-label","Review performance activity");document.body.append(dialog);}
 const groups=result.children||[result],reviews=reviewMap(),fmt=x=>x==null?"—":money(x);
 dialog.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2 style="margin:0">Review performance activity</h2><button type="button" class="btn secondary" data-review-close>Close ×</button></div><p class="muted">Original brokerage transactions are not changed. Verified review decisions are stored separately and synchronized with account configuration. A transfer is not a sale or a new cash purchase.</p><p id="performance-review-status" role="status">'+esc(window.marketConfigSync?.performanceReviewStatus?.()||"Local only")+'</p>';
 const close=dialog.querySelector("[data-review-close]");close.onclick=()=>dialog.close();
 const sections=document.createElement("div");dialog.append(sections);if(result.children){const summary=document.createElement("p");summary.textContent="Combined economic history: "+fmt(get(result,"economicAll"))+" · "+(result.metricInfo?.economicAll?.tip||result.reason||"")+" Current-cycle P&L: "+fmt(get(result,"economicCycle"))+".";sections.append(summary);}
 const node=(parent,tag,text)=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);return el};
 for(const g of groups){
  const section=document.createElement("section");section.style.cssText="border-top:1px solid #607086;padding:12px 0";sections.append(section);
  node(section,"h3",(g.reviewScope?.symbol||"Security")+" · "+(g.reviewScope?.account||"Account"));
  node(section,"p",g.reason||"No reconciled activity");
  if(g.partialRealized){node(section,"p","Partial realized history: "+fmt(g.partialRealized.all)+" · "+g.partialRealized.count+" independently reconstructed sale(s).");for(const c of g.partialRealized.cycles||[])node(section,"p",c.start+" – "+c.end+" · closed cycle realized "+fmt(c.gain));}
  if(g.holding)node(section,"p","Current quantity: "+g.holding.quantity+" · Broker basis: "+fmt(g.holding.basis)+" · Market value: "+fmt(g.holding.value));
  if(g.proxy)node(section,"p","Recorded distributions: "+fmt(g.proxy.dividends)+" · Approx. dividend-adjusted cost/share: "+fmt(g.proxy.effective)+" · Approx. economic P&L: "+fmt(g.proxy.profit)+" · Approx. return: "+(g.proxy.returnPct==null?"—":pct(g.proxy.returnPct))+" (current-cycle fallback excludes realized gains/losses; history P&L including known realized: "+fmt(g.proxy.historyProfit)+")");
  const rows=g.reviewRows||[],transfer=rows.filter(isTransfer);
  for(const r of transfer){
   const detail=document.createElement("div");detail.style.cssText="padding:12px;border:1px solid #607086;border-radius:7px;margin:8px 0";section.append(detail);
   const saved=reviews[r.key],auto=g.automatic?.[r.key]?.automatic?g.automatic[r.key]:null,active=saved?.fingerprint===fingerprint(r)&&saved.mode!=="reset"?saved:null;
   node(detail,"strong",r.date+" · "+(r.category||r.type)+" · "+(r.accountLabel||r.accountId));
   node(detail,"p",(r.description||"No description")+" · Cash amount: "+(r.amount??"—")+" "+(r.currency||"")+" · Reported quantity: "+(r.raw?.quantity??r.raw?.transferItems?.find(x=>sym(x.symbol)===sym(r.symbol))?.amount??"—"));
   if(active||auto)node(detail,"p",active?"Saved review: "+active.mode+(active.mode==="opening"?" · "+active.quantity+" shares, "+fmt(active.basis):""):"Automatic inferred opening: "+auto.quantity+" shares · "+fmt(auto.basis));
   if(!r.key||r.review||!r.includeInReporting){node(detail,"p","Source record is held for review in the transaction ledger; cannot override here.");continue;}
   const form=document.createElement("form");form.innerHTML='<label>Resolution <select name="mode"><option value="reset">No override / use automatic rules</option><option value="opening">Verified incoming shares and transferred original basis</option><option value="cash">Verified cash-only movement (no shares transferred)</option></select></label><div data-opening style="display:flex;flex-wrap:wrap;gap:8px"><label>Transferred shares<input name="quantity" type="number" min="0.00000001" step="any"></label><label>Original total cost basis (USD)<input name="basis" type="number" min="0" step="any"></label></div><button type="submit" class="btn secondary">Save review</button>';detail.append(form);
   const mode=form.elements.mode,qty=form.elements.quantity,basis=form.elements.basis;mode.value=active?.mode||"reset";qty.value=active?.quantity??auto?.quantity??r.raw?.quantity??"";basis.value=active?.basis??auto?.basis??"";
   const toggle=()=>{const on=mode.value==="opening";form.querySelector("[data-opening]").hidden=!on;form.querySelector("[data-opening]").style.display=on?"flex":"none";qty.required=basis.required=on;};mode.onchange=toggle;toggle();
   form.onsubmit=async e=>{e.preventDefault();const status=dialog.querySelector("#performance-review-status"),button=form.querySelector("button");if(window.marketConfigSync?.performanceReviewConflict?.()){status.textContent="Resolve performance review conflict in SharePoint before editing.";return;}
    const record={key:r.key,fingerprint:fingerprint(r),mode:mode.value,updatedAt:new Date().toISOString()};if(record.mode==="opening"){record.quantity=Number(qty.value);record.basis=Number(basis.value);if(r.currency!=="USD"||!qty.value||!basis.value||record.quantity<=0||record.basis<0){status.textContent="Enter verified positive share quantity and original USD cost basis.";return;}}
    if(record.mode!=="reset"&&!confirm(record.mode==="cash"?"Confirm this transaction moved no security shares.":"Confirm the entered incoming share quantity and original transferred cost basis (not transfer-date market value)."))return;
    const old=state.performanceReviews,data={kind:"performance-reviews-v1",records:[...(old?.records||[]).filter(x=>x.key!==r.key),record].sort((a,b)=>a.key.localeCompare(b.key))};if(!validReviews(data)){status.textContent="Review data is invalid or exceeds the SharePoint configuration size limit.";return;}
    button.disabled=true;try{state.performanceReviews=data;if(!window.marketConfigSync?.markPerformanceReviews?.()){state.performanceReviews=old;throw Error("Unable to queue review for sync.");}await save();status.textContent="Saved locally. Synchronizing…";await window.marketConfigSync.syncPerformanceReviews();status.textContent=window.marketConfigSync.performanceReviewStatus()+" · Close to inspect recalculated holdings.";button.textContent="Saved / update review";}catch(err){status.textContent=err.message;}finally{button.disabled=false;}
   };
  }
  if(g.unassigned?.length){const un=document.createElement("details");section.append(un);node(un,"summary","Account distributions with no identified ticker ("+g.unassigned.length+")");node(un,"p","These are not assigned to this security. Check the source record before attributing any payment.");for(const r of g.unassigned)node(un,"p",[r.date,r.category,r.amount+" "+r.currency,r.description||"No description"].join(" · "));}
  const history=document.createElement("details");section.append(history);node(history,"summary","Recorded transactions ("+rows.length+")");const tableNode=document.createElement("div");tableNode.style.cssText="max-height:280px;overflow:auto";history.append(tableNode);
  for(const r of rows.slice().sort((a,b)=>b.date.localeCompare(a.date)))node(tableNode,"p",[r.date,r.category||r.type,r.amount+" "+r.currency,r.description||"",r.review?"Held for review":""].filter(Boolean).join(" · "));
  if(g.unmatched?.length){const other=document.createElement("details");section.append(other);node(other,"summary","Unmatched account transactions (excluded) · "+g.unmatched.length);for(const r of g.unmatched)node(other,"p",[r.date,r.accountLabel||r.accountId,r.category,r.description].join(" · "));}
 }
 if(!dialog.open)dialog.showModal();
}
document.addEventListener("click",e=>{const b=e.target.closest("[data-performance-review]");if(!b)return;const result=registry.get(b.dataset.performanceReview);if(result){e.preventDefault();e.stopPropagation();reviewDialog(result);}},true);
const fields=["realizedYtd","realizedAll","economicCycle","economicCyclePct","economicAll","economicAllPct","effectiveCost","capitalRecovered"];
const proxyFields={effectiveCost:"effective",economicCycle:"profit",economicAll:"historyProfit",economicCyclePct:"returnPct",economicAllPct:"historyReturnPct"};
function get(result,key){if(result?.metricOverrides&&Object.hasOwn(result.metricOverrides,key))return result.metricOverrides[key];if(!result?.ok){if(key==="realizedAll")return result?.partialRealized?.all??null;if(key==="realizedYtd")return result?.partialRealized?.ytd??null;return result?.proxy?.[proxyFields[key]]??null;}return {realizedYtd:result.realizedYtd,realizedAll:result.realizedAll,economicCycle:result.cycle.profit,economicCyclePct:result.cycle.returnPct,economicAll:result.all.profit,economicAllPct:result.all.returnPct,effectiveCost:result.cycle.effective,capitalRecovered:result.cycle.recoveredPct}[key]??null}
function combinedBase(results){
 const rs=results.filter(x=>!x?.duplicate);if(!rs.length||rs.some(x=>!x?.ok)){
 const realized=rs.map(r=>({all:get(r,"realizedAll"),ytd:get(r,"realizedYtd"),count:r?.partialRealized?.count??0})),known=realized.filter(r=>r.all!==null),ytdKnown=realized.filter(r=>r.ytd!==null),partial=known.length?{all:known.reduce((s,r)=>s+r.all,0),ytd:ytdKnown.length?ytdKnown.reduce((s,r)=>s+r.ytd,0):null,count:known.reduce((s,r)=>s+r.count,0),reason:"Partial combined realized result; includes reconciled accounts and independently reconstructed closed cycles. Other results may be missing."}:null;
 const proxies=rs.map(r=>r?.holding?basisProxy(r.holding,r.reviewRows||[]):null);
 let proxy=null;
 if(proxies.length&&proxies.every(Boolean)){
  const sum=k=>proxies.reduce((s,r)=>s+r[k],0),basis=sum("basis"),net=sum("net"),shares=sum("shares"),dividends=sum("dividends"),value=proxies.every(r=>r.value!==null)?sum("value"):null,profit=value===null?null:value-net;
  proxy={basis,net,shares,dividends,value,profit,effective:net/shares,returnPct:profit!==null&&basis>0?100*profit/basis:null,reason:"Combined approximation across all included accounts, using the same basis/distribution method for every account. Economic P&L = current value − current broker basis + all recorded account/security distributions; return % = economic P&L ÷ current broker basis; effective cost = (basis − distributions) ÷ shares. Excludes realized gains/losses; distributions may relate to previously sold shares; recorded history may be incomplete. Not a reconstructed cycle/history return."};
 }
 if(proxy){proxy=addPartial(proxy,partial);if(partial)proxy.reason+=" History includes known realized results from reconciled accounts and/or closed cycles.";}
 return {ok:false,proxy,partialRealized:partial,children:rs,reason:"One or more accounts lack reconciled history: "+(rs.find(x=>!x?.ok)?.reason||"No history")};
 }
 const sum=fn=>rs.reduce((s,r)=>s+fn(r),0),shares=sum(r=>r.shares),merge=k=>{const capital=sum(r=>r[k].capital),profit=sum(r=>r[k].profit),net=sum(r=>r[k].net),recovered=sum(r=>r[k].recovered);return {capital,profit,net,recovered,returnPct:capital>0?100*profit/capital:null,effective:shares>0?net/shares:null,recoveredPct:capital>0?100*recovered/capital:null}};
 return {ok:true,children:rs,shares,realizedYtd:sum(r=>r.realizedYtd),realizedAll:sum(r=>r.realizedAll),cycle:merge("cycle"),all:merge("all"),reason:"Combined reconciled account/security estimates; current cycles may start on different dates."+(rs.some(r=>r.opening)?" Transfer opening basis included; earlier ownership history excluded.":"")};
}
function combined(results,closed=[]){
 const current=results.filter(r=>!r?.duplicate),base=combinedBase(results),children=[...current,...closed];
 // Provide the sum of known dollar results even if one account is missing.
 // Previously closed positions affect historical P&L and realized only.
 const overrides={},info={};
 for(const key of ["economicAll","economicCycle","realizedAll","realizedYtd","economicAllPct","economicCyclePct"]){
  const history=["economicAll","economicAllPct","realizedAll","realizedYtd"].includes(key),rs=history?children:current,returnMetric=key.endsWith("Pct"),dollarKey=key==="economicAllPct"?"economicAll":key==="economicCyclePct"?"economicCycle":key;
  const known=rs.map(r=>({r,v:get(r,dollarKey)})).filter(x=>typeof x.v==="number"&&Number.isFinite(x.v)),missing=rs.length-known.length,approx=known.some(x=>!x.r?.ok);
  let value=known.length?known.reduce((s,x)=>s+x.v,0):null;
  if(returnMetric){
   const denominators=known.map(x=>x.r.ok?x.r[history?"all":"cycle"]?.capital:x.r.proxy?.basis);
   const denominator=denominators.every(v=>typeof v==="number"&&Number.isFinite(v)&&v>=0)?denominators.reduce((s,v)=>s+v,0):0;
   // An incomplete dollar sum must not be presented as a full-portfolio return.
   value=!missing&&value!==null&&denominator>0?100*value/denominator:null;
  }
  overrides[key]=value;info[key]={partial:missing>0,approx:approx||missing>0,tip:(known.length+" of "+rs.length+" account/security histories contribute. ")+(missing?missing+" unavailable; omitted, not zero. ":"")+(history&&closed.length?closed.length+" previously held account(s) reviewed; current holdings and current-cycle metrics exclude closed positions. ":"")+(approx?"Includes dividend-adjusted approximations and available independently reconstructed realized gains/losses. ":"")+(returnMetric?"Return uses available reconstructed purchase capital or current basis for estimated accounts. ":"")+"Recorded history coverage is not independently verified."};
 }
 return {...base,children,metricOverrides:overrides,metricInfo:info,reason:base.reason};
}
function markup(result,key){
 const v=get(result,key),metric=result?.metricInfo?.[key],approx=(metric?metric.approx:!result?.ok)&&v!==null,tip=esc(metric?metric.tip:approx?(key==="realizedAll"||key==="realizedYtd"?result.partialRealized?.reason:result.proxy?.reason)||result.reason:result?.reason||"Load recorded trade history first."),reviewId=result&&(result.reviewRows||result.children)?registerReview(result):null;
 const reviewAttr=reviewId?' data-performance-review="'+reviewId+'"':"";
 if(v===null)return '<button type="button" class="btn secondary" data-performance-reason="'+tip+'"'+reviewAttr+' title="'+tip+'" style="padding:0 4px;border:none;background:transparent">—</button>';
 const percent=["economicCyclePct","economicAllPct","capitalRecovered"].includes(key),color=key==="effectiveCost"||key==="capitalRecovered"?"":v>=0?"positive":"negative";
 return '<span class="'+color+'" title="'+tip+'">'+(approx?'≈ ':'')+(percent?pct(v):money(v))+(metric?.partial?' (partial)':' *')+'</span>'+(reviewId&&(approx||result.opening||result.children?.some(r=>r.opening||r.closed))?'<button type="button" class="btn secondary"'+reviewAttr+' title="Review activity" aria-label="Review activity" style="padding:0 3px;border:none;background:transparent">ⓘ</button>':'');
}
window.marketPerformance={fields,evaluate,trade,reinvestmentPairs,resolveAccounts,positionResults,closedResults,combined,get,markup,validReviews,fingerprint,isTransfer,basisProxy,partialRealized,addPartial,autoOpening,clearReviewRegistry,refresh:()=>window.marketDashboardIncome?.loadArchive(true)};
})();
