(function(){
"use strict";
const origin="https://market-portfolio-gateway-dafrbba7grdjgbhn.westus3-01.azurewebsites.net";
const nav=document.querySelector("nav"),main=document.querySelector("main");
if(!nav||!main)return;
const tab=document.createElement("button");tab.textContent="Schwab Connected";tab.dataset.tab="schwab-connected";
const section=document.createElement("section");section.id="schwab-connected";section.className="tab";
section.innerHTML='<div class="card"><h2>Charles Schwab · Direct API</h2><p>Read-only account and position snapshots through the Microsoft-authenticated Azure gateway. No orders are placed.</p><div class="actions"><button class="btn" id="schwab-refresh">Refresh Schwab</button><button class="btn secondary" id="schwab-check">Check connection</button><button class="btn secondary" id="schwab-login">Microsoft sign-in</button><button class="btn secondary" id="schwab-view">Secure viewer / reauthorize</button></div><p id="schwab-message" role="status" class="muted">First import requires review. Known accounts refresh automatically; new accounts require mapping.</p><div id="schwab-details"></div><div id="schwab-review"></div><details><summary>Fallback: transfer snapshot manually</summary><p>Open the secure viewer, retrieve accounts and positions, copy the JSON output here and review it. This contains private financial data.</p><textarea id="schwab-paste" rows="4"></textarea><button class="btn secondary" id="schwab-paste-review">Review JSON</button></details></div>';
nav.append(tab);main.append(section);
const el=id=>document.getElementById(id),msg=s=>{el("schwab-message").textContent=s;const d=el("dashboardSchwabStatus");if(d)d.textContent=s};
tab.onclick=()=>{document.querySelectorAll(".tab").forEach(s=>s.classList.toggle("show",s===section));document.querySelectorAll("nav button").forEach(b=>b.classList.toggle("active",b===tab))};
const connected=a=>a.connected?.provider==="schwab";
const manual=a=>!a.connected&&/schwab/i.test(a.broker||"");
const numeric=v=>typeof v==="number"&&Number.isFinite(v);
const moneyFunds=new Set(["SWVXX","SNVXX","SNOXX","SNSXX","SWGXX","SWTXX","SWKXX","SWOXX","SCOXX","SGUXX"]);
let staged=null,busy=false;
function prepare(data){
 if(data?.source!=="Charles Schwab"||!Array.isArray(data.accounts)||!data.accounts.length||!Number.isFinite(Date.parse(data.retrievedAt)))throw Error("Invalid or empty Schwab snapshot.");
 const keys=new Set();
 return data.accounts.map(a=>{
  const label=String(a.label||"").trim(),match=label.match(/•(\d{4})$/),key=match?.[1];
  if(!key||keys.has(key)||!numeric(a.liquidationValue)||!Array.isArray(a.positions))throw Error("Missing account identity, duplicate last four digits, or incomplete balance. Nothing imported.");
  keys.add(key);
  const symbols=new Set();
  const holdings=a.positions.map(p=>{
   const symbol=String(p.symbol||"").trim().toUpperCase(),asset=String(p.assetType||"").toUpperCase();
   const issue=!symbol?"missing symbol":symbols.has(symbol)?"duplicate symbol":!["EQUITY","ETF","MUTUAL_FUND","MONEY_MARKET","COLLECTIVE_INVESTMENT","CASH_EQUIVALENT","SWEEP_VEHICLE"].includes(asset)?"unsupported asset type "+(asset||"(missing)"):!numeric(p.longQuantity)||p.longQuantity<=0?"missing or nonpositive long quantity":p.shortQuantity!=null&&(!numeric(p.shortQuantity)||p.shortQuantity!==0)?"short quantity present or invalid":!numeric(p.marketValue)||p.marketValue<0?"missing or negative market value":null;
   if(issue)throw Error("Position "+(symbol||"unknown")+" ("+(asset||"unknown type")+") in "+label+": "+issue+". No records imported.");
   symbols.add(symbol);
   return {symbol,quantity:p.longQuantity,price:p.marketValue/p.longQuantity,marketValue:p.marketValue,basis:numeric(p.averagePrice)&&p.averagePrice>=0?p.averagePrice*p.longQuantity:null,kind:moneyFunds.has(symbol)||["MONEY_MARKET","CASH_EQUIVALENT","SWEEP_VEHICLE"].includes(asset)?"money":"security",currency:"USD",source:"schwab",quoteSource:"Charles Schwab",quoteAsOf:data.retrievedAt};
  });
  return {key,label,type:String(a.type||"Other"),holdings,meta:{provider:"schwab",providerKey:key,maskedAccountNumber:key,reportedEquity:a.liquidationValue,reportedCash:numeric(a.cashBalance)?a.cashBalance:null,availableFunds:numeric(a.availableFunds)?a.availableFunds:null,currency:"USD",asOf:data.retrievedAt,syncedAt:data.retrievedAt,positionCount:holdings.length,basisMissing:holdings.filter(h=>h.basis==null).length,reconstructedPositionValue:holdings.reduce((n,h)=>n+h.marketValue,0),flaggedMoneyMarketValue:holdings.filter(h=>h.kind==="money").reduce((n,h)=>n+h.marketValue,0)}};
 });
}
function showDetails(){
 const root=el("schwab-details");root.replaceChildren();
 for(const a of state.accounts.filter(connected)){
  const p=document.createElement("p");p.textContent=a.name+" •"+a.connected.maskedAccountNumber+" · "+money(a.connected.reportedEquity)+" equity · "+(a.connected.reportedCash==null?"cash unavailable":money(a.connected.reportedCash)+" cash")+" · "+a.connected.positionCount+" positions · "+new Date(a.connected.syncedAt).toLocaleString();root.append(p);
 }
}
async function get(path){
 const r=await fetch(origin+"/api/schwab/"+path,{credentials:"include",mode:"cors",cache:"no-store",headers:{Accept:"application/json"},signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw Error("Azure HTTP "+r.status+". Sign in or reauthorize using the secure viewer.");
 return r.json();
}
async function review(data,allowAutomatic=false){
 const rows=prepare(data),root=el("schwab-review");root.replaceChildren();
 const manualRows=state.accounts.filter(manual),existing=state.accounts.filter(connected);
 if(existing.some(a=>!rows.some(r=>r.key===a.connected.providerKey)))throw Error("A previously connected Schwab account is absent; refusing partial refresh.");
 staged=rows;
 if(allowAutomatic&&existing.length===rows.length&&rows.every(r=>existing.some(a=>a.connected.providerKey===r.key))){
  for(const r of rows)r.target=existing.find(a=>a.connected.providerKey===r.key).id;
  await apply(true);return;
 }
 const head=document.createElement("p");head.textContent="Review "+rows.length+" accounts · "+money(rows.reduce((n,a)=>n+a.meta.reportedEquity,0))+" reported equity. Match existing manual accounts explicitly to avoid duplicates.";root.append(head);
 for(const r of rows){
  const p=document.createElement("p");p.textContent=r.label+" · "+money(r.meta.reportedEquity)+" equity · "+(r.meta.reportedCash==null?"cash unavailable":money(r.meta.reportedCash)+" cash")+" · "+r.holdings.length+" positions";root.append(p);
  const old=existing.find(a=>a.connected.providerKey===r.key);
  if(old){r.target=old.id;continue}
  const label=document.createElement("label");label.textContent="Import "+r.label+" as";
  const sel=document.createElement("select");r.select=sel;
  for(const [v,t] of [["","Choose account"],["new","New connected account"],...manualRows.map(a=>[a.id,a.name+" (existing manual account)"])]){const opt=document.createElement("option");opt.value=v;opt.textContent=t;sel.append(opt)}
  if(!manualRows.length)sel.value="new";label.append(sel);root.append(label);
 }
 const b=document.createElement("button");b.className="btn";b.textContent="Apply reviewed Schwab snapshot";b.onclick=()=>void apply();root.append(b);msg("Snapshot retrieved. Review account mapping before applying.");
}
async function apply(automatic=false){
 if((busy&&!automatic)||!staged)return;busy=true;
 try{
  const rows=staged,used=new Set(),prior=state.accounts.filter(connected);
  if(prior.some(a=>!rows.some(r=>r.key===a.connected.providerKey)))throw Error("Account scope changed; refresh again.");
  if(automatic&&(prior.length!==rows.length||rows.some(r=>!prior.some(a=>a.id===r.target&&a.connected.providerKey===r.key))))throw Error("Account mapping changed; review required.");
  const next={...state,accounts:[...state.accounts],holdings:[...state.holdings],cash:[...state.cash],dividends:[...state.dividends]};
  const owner=state.owners.find(o=>o.id==="me")||state.owners.find(o=>o.primary);if(!owner)throw Error("No primary owner.");
  for(const r of rows){
   const target=r.target||r.select?.value;if(!target)throw Error("Choose an account for every row.");
   const old=target==="new"?null:state.accounts.find(a=>a.id===target);
   if(target!=="new"&&(!old||!(manual(old)||connected(old)&&old.connected.providerKey===r.key)))throw Error("Account mapping changed; refresh again.");
   const id=old?.id||"schwab:"+r.key;
   if(used.has(id)||(!old&&state.accounts.some(a=>a.id===id)))throw Error("Duplicate account mapping.");
   used.add(id);
   const prev=state.holdings.filter(h=>h.accountId===id),prevIds=new Set(prev.map(h=>h.id));
   if(state.transactions.some(t=>t.accountId===id||prevIds.has(t.holdingId))||state.pendingAdjustments.some(p=>p.accountId===id)||state.reconciliations.some(p=>p.parentAccountId===id||p.childAccountId===id))throw Error("Account "+(old?.name||r.label)+" has local journal or reconciliation records; migration blocked to preserve history.");
   if(connected(old||{})&&prev.length&&!r.holdings.length&&r.meta.reportedEquity!==0){
    const cashOnly=r.meta.reportedCash!=null&&Math.abs(r.meta.reportedEquity-r.meta.reportedCash)<0.01;
    if(!cashOnly)throw Error("Previously populated account returned no positions and cash does not reconcile; refresh blocked.");
    if(automatic&&!confirm("All positions in "+old.name+" are now absent and equity reconciles to cash. Confirm this account was liquidated before refreshing?"))return;
   }
   if(connected(old||{})&&Date.parse(old.connected.syncedAt)>Date.parse(r.meta.syncedAt))throw Error("Snapshot is older than saved data.");
   const fresh=r.holdings.map(h=>{
    const matches=prev.filter(p=>p.symbol.toUpperCase()===h.symbol);
    if(matches.length>1)throw Error("Multiple local lots for "+h.symbol+"; migration blocked.");
    const p=matches[0];
    return {...h,id:p?.id||id+":"+h.symbol,accountId:id,basketId:p?.basketId||null,localNotes:p?.localNotes||null,previousClose:p?.previousClose??null,previousCloseSource:p?.previousCloseSource||null,previousCloseAsOf:p?.previousCloseAsOf||null};
   });
   const retained=new Set(fresh.map(h=>h.id));
   next.accounts=next.accounts.filter(a=>a.id!==id);next.accounts.push({...old,id,broker:"Schwab",name:old?.name||r.label,type:old?.type||r.type,ownerId:old?.ownerId||owner.id,source:"schwab",connected:r.meta});
   next.holdings=next.holdings.filter(h=>h.accountId!==id).concat(fresh);
   next.cash=next.cash.filter(c=>c.accountId!==id);
   next.dividends=next.dividends.filter(d=>!prevIds.has(d.holdingId)||retained.has(d.holdingId));
  }
  const unmatched=state.accounts.filter(a=>manual(a)&&!used.has(a.id));
  if(!automatic&&unmatched.length&&!confirm("These manual Schwab accounts will remain unchanged and may double count if they represent the same accounts: "+unmatched.map(a=>a.name).join(", ")+". Continue ONLY if they are distinct accounts?"))return;
  if(!automatic&&!confirm("Apply "+rows.length+" Schwab accounts? Mapped account holdings and cash will be replaced by broker data. Other accounts remain unchanged. Export a local backup first if needed."))return;
  const old=state;try{state=next;await save()}catch(e){state=old;render();throw e}
  staged=null;el("schwab-review").replaceChildren();el("schwab-paste").value="";msg("Schwab refreshed: "+rows.length+" accounts. Fidelity and unrelated accounts unchanged.");
 }catch(e){msg(e.message+" No snapshot applied.")}finally{busy=false}
}
el("schwab-refresh").onclick=async()=>{if(busy)return;busy=true;staged=null;el("schwab-review").replaceChildren();msg("Retrieving Schwab accounts...");try{await review(await get("accounts"),true)}catch(e){msg(e.message+(e instanceof TypeError?" Use secure viewer / manual transfer if browser access is blocked.":""))}finally{busy=false}};
window.marketRefreshSchwab=async()=>{await el("schwab-refresh").onclick();if(staged){tab.click();msg("Review required before applying Schwab snapshot.");}};
el("schwab-check").onclick=async()=>{try{const d=await get("status");msg(d.connected?"Connected · estimated reauthorization "+(d.estimatedReauthorizeAt?new Date(d.estimatedReauthorizeAt).toLocaleString():"unknown"):"Not connected. Open secure viewer.")}catch(e){msg(e.message)}};
el("schwab-login").onclick=()=>window.open(origin+"/.auth/login/aad","_blank","noopener,noreferrer");
el("schwab-view").onclick=()=>window.open(origin+"/api/schwab/view","_blank","noopener,noreferrer");
el("schwab-paste-review").onclick=()=>{if(busy)return;staged=null;el("schwab-review").replaceChildren();try{void review(JSON.parse(el("schwab-paste").value)).catch(e=>msg(e.message))}catch(e){msg(e.message)}};
const prevRender=render;render=function(){prevRender();showDetails()};showDetails();
})();