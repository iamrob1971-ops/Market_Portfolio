/* Read-only economic performance estimates from the saved transaction ledger.
   No tax lots, balances or broker records are modified. */
(function(){
"use strict";
const n=x=>x===null||x===undefined||x===""||!Number.isFinite(Number(x))?null:Number(x);
const eps=1e-6,near=(a,b,t=.02)=>Math.abs(a-b)<=t,canon=v=>String(v||"").toLowerCase().replace(/[^a-z]/g,"").replace("charlesschwab","schwab").replace("interactivebrokers","ibkr");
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
const empty=()=>({buys:0,sales:0,dividends:0,reinvested:0,realized:0});
function evaluate(input,holding,year){
 const fail=reason=>({ok:false,reason});
 const rows=input.slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.raw?.activityTime||a.raw?.date||"").localeCompare(String(b.raw?.activityTime||b.raw?.date||""))||String(a.key).localeCompare(String(b.key)));
 if(!rows.length)return fail("No recorded history for this account/security");
 const trades=[],divs=[],seen=new Set(),usedDivs=new Set();
 for(const r of rows){
  if(!r.key)return fail("Missing transaction identity");if(seen.has(r.key))return fail("Duplicate transaction identity");seen.add(r.key);
  if(!r.includeInReporting){if(r.review)return fail("Transaction held for review");continue}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(r.date))return fail("Invalid transaction date");
  const cat=String(r.category||r.type||"").toUpperCase();
  if(cat==="DIVIDEND"){const x=n(r.amount);if(r.currency!=="USD"||x===null||x<0||/return of capital|non.?dividend distribution|capital gain distribution/i.test(String(r.description||"")))return fail("Dividend/return-of-capital entry needs review");divs.push({r,amount:x});continue}
  if(["MONEY_MARKET_INCOME","INTEREST","INTEREST_EXPENSE","TAX","DEPOSIT","WITHDRAWAL","CASH_SWEEP","CASHRECEIPT","CASHDISBURSEMENT"].includes(cat))continue;
  const t=trade(r);if(t?.error)return fail(t.error);if(!t)return fail("Unsupported position activity: "+cat);trades.push({r,...t});
 }
 if(!trades.length)return fail("No recorded purchases or sales");
 for(const t of trades.filter(t=>t.reinvest)){const candidates=divs.filter(x=>!usedDivs.has(x.r.key)&&near(x.amount,t.cash,.05)&&Math.abs(Date.parse(x.r.date)-Date.parse(t.r.date))<=3*86400000);if(candidates.length!==1)return fail("Dividend reinvestment could not be matched uniquely to payment");usedDivs.add(candidates[0].r.key);}
 const days=new Map();for(const t of trades){if(!days.has(t.r.date))days.set(t.r.date,[]);days.get(t.r.date).push(t)}
 for(const ts of days.values())if(ts.some(t=>t.side==="buy")&&ts.some(t=>t.side==="sell")){const times=ts.map(t=>t.r.raw?.activityTime||t.r.raw?.date);if(times.some(x=>!x||!String(x).includes("T")||!Number.isFinite(Date.parse(x)))||new Set(times.map(x=>Date.parse(x))).size!==times.length)return fail("Same-day buys and sales lack exact execution ordering");}
 const eventTime=e=>{const t=Date.parse(e.r.raw?.activityTime||e.r.raw?.date||"");return Number.isFinite(t)?t:Date.parse(e.r.date)};
 const events=[...trades.map(t=>({...t,kind:"trade"})),...divs.map(x=>({...x,kind:"div"}))].sort((a,b)=>a.r.date.localeCompare(b.r.date)||(a.kind!==b.kind?a.kind==="div"?-1:1:eventTime(a)-eventTime(b))||String(a.r.key).localeCompare(String(b.r.key)));
 let lots=[],qty=0,all=empty(),cycle=empty(),started=false,realizedYtd=0,cycleStart=null;
 const credit=(k,v)=>{all[k]+=v;cycle[k]+=v};
 for(const e of events){
  if(e.kind==="div"){if(!started)return fail("Dividend before first recorded purchase; opening history missing");credit("dividends",e.amount);continue}
  if(e.side==="buy"){
   if(qty<=eps){cycle=empty();cycleStart=e.r.date;started=true}
   if(e.reinvest&&qty<=eps)return fail("Reinvestment without an existing position");
   lots.push({qty:e.qty,cost:e.cash});qty+=e.qty;credit("buys",e.cash);if(e.reinvest)credit("reinvested",e.cash);
  }else{
   if(e.qty>qty+eps)return fail("Sale exceeds recorded shares; missing opening holdings");
   let remain=e.qty,cost=0;while(remain>eps&&lots.length){const lot=lots[0],take=Math.min(remain,lot.qty),portion=lot.cost*take/lot.qty;cost+=portion;lot.qty-=take;lot.cost-=portion;remain-=take;if(lot.qty<=eps)lots.shift()}
   if(remain>eps)return fail("Unmatched sale lot");
   qty-=e.qty;if(Math.abs(qty)<eps){qty=0;lots=[]}
   const gain=e.cash-cost;credit("sales",e.cash);credit("realized",gain);if(e.r.date.slice(0,4)===year)realizedYtd+=gain;
  }
 }
 const reconstructedBasis=lots.reduce((a,l)=>a+l.cost,0),expected=n(holding.basis),value=n(holding.value),shares=n(holding.quantity);
 if(shares===null||expected===null||value===null||shares<=0||!near(qty,shares,Math.max(.00001,shares*1e-7)))return fail("Recorded quantities do not match current holdings");
 if(!near(reconstructedBasis,expected,Math.max(.50,expected*.0005)))return fail("Reconstructed FIFO basis differs from broker basis");
 const metrics=(x)=>{const capital=x.buys-x.reinvested,net=x.buys-x.sales-x.dividends,profit=value-net,recovered=x.sales+x.dividends-x.reinvested;return {profit,capital,net,recovered,returnPct:capital>0?100*profit/capital:null,recoveredPct:capital>0?100*recovered/capital:null,effective:net/shares}};
 return {ok:true,estimate:true,shares,realizedYtd,realizedAll:all.realized,cycle:metrics(cycle),all:metrics(all),cycleStart,firstDate:rows[0].date,reason:"Recorded-history FIFO estimate; quantity and basis reconcile, historical completeness not independently verified."};
}
function positionResults(positions){
 const rows=window.marketDashboardIncome?.performanceRows?.(),out=new Map();if(!rows)return out;
 const groups=new Map(),inventory=state.accounts||[],resolve=resolveAccounts(inventory,rows),byKey=new Map(),unmatched=new Set();
 for(const r of rows){const id=resolve(r);if(!id){if(r.symbol)unmatched.add(canon(r.broker)+"|"+sym(r.symbol));continue}if(!r.symbol)continue;const k=JSON.stringify([id,sym(r.symbol)]);if(!byKey.has(k))byKey.set(k,[]);byKey.get(k).push(r)}
 for(const h of positions){if(!available(h)){out.set(h.id,{ok:false,reason:"Only USD long security positions supported"});continue}const key=JSON.stringify([h.accountId,sym(h.symbol)]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(h)}
 for(const [key,hs] of groups){const broker=canon(inventory.find(a=>a.id===hs[0].accountId)?.broker),all=state.holdings.filter(h=>h.accountId===hs[0].accountId&&sym(h.symbol)===sym(hs[0].symbol)&&available(h));
  const invalid=all.some(h=>n(basisUSD(h))===null||n(estimatedValue(h))===null),holding={quantity:all.reduce((s,h)=>s+Number(h.quantity),0),basis:invalid?null:all.reduce((s,h)=>s+Number(basisUSD(h)),0),value:invalid?null:all.reduce((s,h)=>s+Number(estimatedValue(h)),0)};
  const result=unmatched.has(broker+"|"+sym(hs[0].symbol))?{ok:false,reason:"Unmatched brokerage account activity"}:evaluate(byKey.get(key)||[],holding,String(new Date().getFullYear()));
  const sorted=hs.slice().sort((a,b)=>String(a.id).localeCompare(String(b.id)));out.set(sorted[0].id,result);for(const h of sorted.slice(1))out.set(h.id,{duplicate:true,reason:"Performance shown once for all lots in this account/security"});}
 return out;
}
const fields=["realizedYtd","realizedAll","economicCycle","economicCyclePct","economicAll","economicAllPct","effectiveCost","capitalRecovered"];
function get(result,key){if(!result?.ok)return null;return {realizedYtd:result.realizedYtd,realizedAll:result.realizedAll,economicCycle:result.cycle.profit,economicCyclePct:result.cycle.returnPct,economicAll:result.all.profit,economicAllPct:result.all.returnPct,effectiveCost:result.cycle.effective,capitalRecovered:result.cycle.recoveredPct}[key]??null}
function combined(results){
 const rs=results.filter(x=>!x?.duplicate);if(!rs.length||rs.some(x=>!x?.ok))return {ok:false,reason:rs.find(x=>!x?.ok)?.reason||"One or more accounts lack reconciled history"};
 const sum=fn=>rs.reduce((s,r)=>s+fn(r),0),shares=sum(r=>r.shares),merge=k=>{const capital=sum(r=>r[k].capital),profit=sum(r=>r[k].profit),net=sum(r=>r[k].net),recovered=sum(r=>r[k].recovered);return {capital,profit,net,recovered,returnPct:capital>0?100*profit/capital:null,effective:shares>0?net/shares:null,recoveredPct:capital>0?100*recovered/capital:null}};
 return {ok:true,shares,realizedYtd:sum(r=>r.realizedYtd),realizedAll:sum(r=>r.realizedAll),cycle:merge("cycle"),all:merge("all"),reason:"Combined reconciled account/security estimates; current cycles may start on different dates."};
}
function markup(result,key){
 const v=get(result,key),tip=esc(result?.reason||"Load recorded trade history first.");
 if(v===null)return '<button type="button" class="btn secondary" data-performance-reason="'+tip+'" title="'+tip+'" style="padding:0 4px;border:none;background:transparent">—</button>';
 const percent=["economicCyclePct","economicAllPct","capitalRecovered"].includes(key),color=key==="effectiveCost"||key==="capitalRecovered"?"":v>=0?"positive":"negative";
 return '<span class="'+color+'" title="'+tip+'">'+(percent?pct(v):money(v))+' *</span>';
}
window.marketPerformance={fields,evaluate,trade,positionResults,combined,get,markup,refresh:()=>window.marketDashboardIncome?.loadArchive(true)};
})();
