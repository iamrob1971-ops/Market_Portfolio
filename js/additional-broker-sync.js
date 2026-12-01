(function(){
"use strict";
// U.S. Bank import uses the authenticated Azure snapshot. IBKR stays preview-only
// until its multi-currency accounting and actual response have been validated.
const origin="https://market-portfolio-gateway-dafrbba7grdjgbhn.westus3-01.azurewebsites.net";
const text=v=>String(v??"").trim();
const number=v=>v==null||text(v)===""||!Number.isFinite(Number(v))?null:Number(v);
const isUS=a=>["usbank","usbancorp","usbancorpadvisors","usbancorpinvestments"].includes(text(a.broker).toLowerCase().replace(/[^a-z0-9]/g,""));
let busy=false;
function status(key,s){const e=document.getElementById(key==="usbank"?"dashboardUSBankStatus":"dashboardIBKRStatus");if(e)e.textContent=s;}
async function get(key){
 const r=await fetch(origin+"/api/brokerage/preview/"+key,{credentials:"include",cache:"no-store",signal:AbortSignal.timeout(45000),headers:{Accept:"application/json"}});
 if(!r.ok)throw Error("Azure HTTP "+r.status+"; check Microsoft sign-in or connection status.");
 return r.json();
}
function prepare(d){
 if(d?.source!=="SnapTrade Commercial Test / U.S. Bank"||!Array.isArray(d.accounts)||!d.accounts.length||d.accounts.length!==d.investmentAccountCount||!Number.isFinite(Date.parse(d.retrievedAt)))throw Error("Incomplete U.S. Bank snapshot.");
 const ids=new Set();
 return d.accounts.map(a=>{
  const id=text(a.id),b=a.balances,e=number(b?.netValue?.amount??a.reportedNetValue?.amount);
  if(!id||ids.has(id)||!text(a.name)||a.brokerageSlug!=="US-BANK"||!text(a.connectionId)||!b||e===null||(b.netValue?.currency??a.reportedNetValue?.currency)!=="USD"||!Array.isArray(a.positions)||!Array.isArray(a.errors)||a.errors.length)throw Error("Invalid or incomplete U.S. Bank account.");
  ids.add(id);
  if(!Array.isArray(b.cash)||b.cash.some(c=>c.currency!=="USD"||number(c.amount)===null))throw Error("Cash unavailable or unsupported currency.");
  const cash=b.cash.reduce((n,c)=>n+number(c.amount),0);
  const positions=[],seen=new Set();
  for(const p of a.positions){
   const symbol=text(p.symbol).toUpperCase(),q=number(p.units),raw=number(p.price),basis=number(p.costBasisPerUnit),key=text(p.instrumentId)||symbol;
   if(!symbol||!key||seen.has(key)||q===null||q<0||p.currency!=="USD"||(raw!==null&&raw<0)||(basis!==null&&basis<0))throw Error("Unsupported or duplicate position: "+symbol);
   seen.add(key);
   const price=raw>0?raw:null;
   positions.push({providerPositionKey:key,instrumentId:text(p.instrumentId)||null,symbol,description:text(p.description),quantity:q,price,marketValue:price===null?null:q*price,brokerPriceMissing:price===null&&q>0,basis:basis===null?null:q*basis,kind:p.cashEquivalent===true?"money":"security",currency:"USD",source:"snaptrade",quoteSource:"SnapTrade / U.S. Bank",quoteAsOf:a.positionsAsOf||b.asOf||d.retrievedAt,basketId:null});
  }
  const funds=positions.filter(h=>h.kind==="money");
  return {providerId:id,name:text(a.name),type:text(a.accountType)||"Brokerage",positions,connected:{provider:"snaptrade",brokerKey:"usbank",providerAccountId:id,reportedEquity:e,currency:"USD",reportedCash:cash,cashForTotals:funds.length?0:cash,cashOverlapUnverified:funds.length>0,flaggedMoneyMarketValue:funds.reduce((n,h)=>n+(h.marketValue??0),0),reconstructedPositionValue:positions.reduce((n,h)=>n+(h.marketValue??0),0),missingPriceCount:positions.filter(h=>h.brokerPriceMissing).length,basisMissing:positions.filter(h=>h.basis===null).length,positionCount:positions.length,asOf:b.asOf||null,positionsAsOf:a.positionsAsOf||null,syncedAt:d.retrievedAt,maskedAccountNumber:text(a.maskedAccountNumber),institutionId:text(a.institutionId),cashOrMargin:text(b.cashOrMargin)}};
 });
}
async function refresh(){
 if(busy)return;busy=true;status("usbank","U.S. Bank: retrieving…");
 try{
  const rows=prepare(await get("usbank"));
  const old=state.accounts.filter(a=>isUS(a)&&a.connected?.provider==="snaptrade");
  if(old.some(a=>!rows.some(r=>r.providerId===(a.connected.providerAccountId||a.id.replace(/^snaptrade:/,"")))))throw Error("Previously connected account missing; no replacement.");
  const chosen=new Set(),plans=[];
  for(const r of rows){
   let a=old.find(a=>(a.connected.providerAccountId||a.id.replace(/^snaptrade:/,""))===r.providerId);
   if(a&&Date.parse(a.connected.syncedAt)>Date.parse(r.connected.syncedAt))throw Error("Older snapshot rejected.");
   if(!a){
    const manual=state.accounts.filter(a=>isUS(a)&&!a.connected?.provider&&!chosen.has(a.id));
    if(manual.length){
     const choice=prompt("Map "+r.name+" to an existing U.S. Bank account? Enter its number, or 0 for a new account. Cancel aborts.\n"+manual.map((x,i)=>(i+1)+": "+x.name).join("\n"),"");
     if(choice===null)throw Error("Canceled");
     if(!/^\d+$/.test(choice)||Number(choice)>manual.length)throw Error("Invalid mapping.");
     a=manual[Number(choice)-1];
    }
   }
   const id=a?.id||"snaptrade:usbank:"+r.providerId;
   if(chosen.has(id)||(!a&&state.accounts.some(x=>x.id===id)))throw Error("Account identity collision.");
   chosen.add(id);
   const prior=state.holdings.filter(h=>h.accountId===id);
   if(prior.length&&!r.positions.length)throw Error("Previously populated account returned no positions.");
   if(a&&!a.connected?.provider&&(state.transactions.some(t=>t.accountId===id||prior.some(h=>h.id===t.holdingId))||state.pendingAdjustments.some(p=>p.accountId===id)||state.reconciliations.some(p=>p.parentAccountId===id||p.childAccountId===id)))throw Error("Manual account has transaction or reconciliation history; mapping requires separate review.");
   let owner=a?.ownerId;
   if(!owner){
    const owners=state.owners;
    const choice=prompt("Owner for "+r.name+"? Enter number.\n"+owners.map((o,i)=>(i+1)+": "+o.name).join("\n"),String(Math.max(1,owners.findIndex(o=>o.id==="me")+1)));
    if(choice===null||!/^\d+$/.test(choice)||!owners[Number(choice)-1])throw Error("Owner selection canceled or invalid.");
    owner=owners[Number(choice)-1].id;
   }
   const used=new Set();
   const holdings=r.positions.map(h=>{
    const matches=prior.filter(p=>!used.has(p.id)&&(p.providerPositionKey?p.providerPositionKey===h.providerPositionKey:p.symbol===h.symbol));
    const same=matches.length===1?matches[0]:null;
    if(same)used.add(same.id);
    const hid=same?.id||id+":"+h.providerPositionKey;
    return {...h,id:hid,accountId:id,basketId:same?.basketId||null,localNotes:same?.localNotes||null,previousClose:same?.previousClose??null};
   });
   plans.push({account:{...a,id,name:a?.name||r.name,type:a?.type||r.type,ownerId:owner,broker:"U.S. Bank",source:"snaptrade",connected:r.connected},holdings,prior});
  }
  const summary=plans.map(p=>p.account.name+" · "+money(p.account.connected.reportedEquity)+" · "+p.holdings.length+" positions · "+p.account.connected.missingPriceCount+" missing prices").join("\n");
  if(!confirm("Import / refresh U.S. Bank only?\n\n"+summary+"\n\nBroker equity remains authoritative. Missing prices are not losses. Existing mapped holdings are replaced; other brokers remain unchanged.")){status("usbank","U.S. Bank: canceled");return}
  const original=state,priorIds=new Set(plans.flatMap(p=>p.prior.map(h=>h.id))),holdings=plans.flatMap(p=>p.holdings),newIds=new Set(holdings.map(h=>h.id));
  if(newIds.size!==holdings.length||state.holdings.some(h=>!chosen.has(h.accountId)&&newIds.has(h.id)))throw Error("Holding identity collision.");
  state={...state,accounts:[...state.accounts.filter(a=>!chosen.has(a.id)),...plans.map(p=>p.account)],holdings:[...state.holdings.filter(h=>!chosen.has(h.accountId)),...holdings],cash:state.cash.filter(c=>!chosen.has(c.accountId)),dividends:state.dividends.filter(d=>!priorIds.has(d.holdingId)||newIds.has(d.holdingId))};
  try{await save()}catch(e){state=original;render();throw e}
  const missing=[...new Set(holdings.filter(h=>h.brokerPriceMissing).map(h=>h.symbol))];
  status("usbank","U.S. Bank: "+plans.length+" account(s), "+holdings.length+" positions"+(missing.length?" · missing broker quote: "+missing.join(", "):""));
  for(const symbol of missing){try{await window.marketQuoteRefresh?.(symbol)}catch(_){}}
 }catch(e){status("usbank","U.S. Bank: "+e.message);toast("U.S. Bank: "+e.message)}
 finally{busy=false}
}
async function previewIBKR(){
 try{status("ibkr","IBKR: checking snapshot…");const d=await get("ibkr");
 if(d?.source!=="SnapTrade Commercial Test / Interactive Brokers"||!Array.isArray(d.accounts))throw Error("Unexpected preview");
 status("ibkr",d.accounts.length?"IBKR: "+d.accounts.length+" account(s) available; currency validation required before import":"IBKR: no investment accounts available yet; existing records unchanged");
 if(d.accounts.length)toast("IBKR data available. Open Brokerage connections to review.");
 }catch(e){status("ibkr","IBKR: "+e.message)}
}
window.marketRefreshUSBank=refresh;
window.marketPreviewIBKR=previewIBKR;
})();