/* Read-only brokerage transaction staging; never mutates portfolio state. */
(()=>{
"use strict";
const origin="https://market-portfolio-gateway-dafrbba7grdjgbhn.westus3-01.azurewebsites.net";
const idFamily=id=>/^V01B\d{4}-\d{2}-\d{2}\d+$/.test(id)||/^\d{2}-\d{2}-\d{2}\d{10,}$/.test(id)?"compact":/^-\d{2}-\d{2}\d{4}-\d{2}-\d{2}-\d{2}\.\d{2}\.\d{2}\.\d+$/.test(id)?"timestamp":null;
function decimal(v){if(v==null||! /^[-+]?\d+(?:\.\d+)?$/.test(String(v)))return null;let s=String(v).replace(/^\+/,""),negative=s.startsWith("-");if(negative)s=s.slice(1);let [whole,frac=""]=s.split(".");whole=whole.replace(/^0+(?=\d)/,"");frac=frac.replace(/0+$/,"");return (negative&&(whole!=="0"||frac)?"-":"")+whole+(frac?"."+frac:"");}
const safe=s=>String(s??"");
function normalize(broker,account,t){
 const provider=broker==="schwab"?"schwab":"snaptrade",accountId=safe(account.accountId||account.accountKey),id=safe(t.providerTransactionId),type=safe(t.originalType).toUpperCase(),date=safe(t.tradeDate||t.date||t.activityTime).slice(0,10),symbol=safe(t.symbol||t.transferItems?.find(i=>i.symbol&&!i.symbol.startsWith("CURRENCY_"))?.symbol).toUpperCase();
 const currency=safe(t.pricedIn?.kind==="cash"?t.pricedIn.code:t.currency||t.transferItems?.find(i=>/^CURRENCY_[A-Z]{3}$/.test(i.symbol||""))?.symbol.slice(9)).toUpperCase();
 const amount=decimal(t.amount??t.netAmount),description=safe(t.description),key=accountId&&id?JSON.stringify([provider,broker,accountId,id]):null;
 let category=type;
 if(type==="WITHDRAWAL"&&/\bMARGIN INTEREST\b/i.test(description))category="INTEREST_EXPENSE";
 else if(type==="DIVIDEND"&&["SPAXX","FDRXX","SWVXX"].includes(symbol))category="MONEY_MARKET_INCOME";
 else if(["REI","REINVESTMENT"].includes(type))category="REINVESTMENT";
 else if(["CONTRIBUTION","CASHRECEIPT","ACH_RECEIPT","CASH_RECEIPT","WIRE_IN"].includes(type))category="DEPOSIT";
 else if(["WITHDRAWAL","CASHDISBURSEMENT","ACH_DISBURSEMENT","CASH_DISBURSEMENT","WIRE_OUT"].includes(type))category="WITHDRAWAL";
 else if(["BUY","SELL"].includes(type)&&/\bCORE ACCOUNT\b/i.test(description))category="CASH_SWEEP";
 else if(["JOURNALED","JOURNAL"].includes(type))category="INTERNAL_JOURNAL";
 else if(type==="DIVIDEND_OR_INTEREST")category=/\b(?:INT|INTEREST)\b/i.test(description)?"INTEREST":"INCOME_UNCLASSIFIED";
 return {provider,broker,accountId,accountLabel:safe(account.name||account.maskedAccountNumber),id,key,date,type,category,symbol,currency,amount,description,raw:t,duplicateStatus:"unique",duplicateOf:null,includeInReporting:true,review:!key||amount===null||!currency||!/^\d{4}-\d{2}-\d{2}$/.test(date)};
}
function deduplicate(rows){
 const seen=new Map(),groups=new Map();
 const result=rows.map(r=>({...r,duplicateStatus:"unique",duplicateOf:null,includeInReporting:!r.review}));
 for(const r of result){
  if(r.key&&seen.has(r.key)){
   const prev=seen.get(r.key);
   const same=["date","type","symbol","currency","amount"].every(k=>r[k]===prev[k]);
   r.duplicateStatus=same?"same_provider_id":"id_conflict";r.duplicateOf=prev.key;r.includeInReporting=false;if(!same){prev.review=true;prev.includeInReporting=false;r.review=true;}continue;
  }
  if(r.key)seen.set(r.key,r);
  if(r.broker!=="usbank"||r.review||!["DIVIDEND","REINVESTMENT","CASHRECEIPT","CASHDISBURSEMENT"].includes(r.type))continue;
  const family=idFamily(r.id);if(!family)continue;
  const fp=JSON.stringify([r.accountId,r.date,r.type,r.symbol,r.amount,r.currency]);r.fingerprint=fp;
  if(!groups.has(fp))groups.set(fp,[]);groups.get(fp).push({r,family});
 }
 for(const group of groups.values()){
  const compact=group.filter(x=>x.family==="compact"),timestamp=group.filter(x=>x.family==="timestamp");
  if(compact.length===1&&timestamp.length===1){const keep=compact[0].r,drop=timestamp[0].r;drop.duplicateStatus="usbank_matched_duplicate";drop.duplicateOf=keep.key;drop.includeInReporting=false;}
  else if(compact.length&&timestamp.length){for(const {r} of group){r.duplicateStatus="needs_review";r.review=true;r.includeInReporting=false;}}
 }
 // Across-day cash matches are warnings only, not exclusions.
 const cash=result.filter(r=>r.broker==="usbank"&&r.includeInReporting&&["CASHRECEIPT","CASHDISBURSEMENT"].includes(r.type));
 for(let i=0;i<cash.length;i++)for(let j=i+1;j<cash.length;j++){const a=cash[i],b=cash[j];if(a.accountId===b.accountId&&a.type===b.type&&a.amount===b.amount&&a.currency===b.currency&&idFamily(a.id)&&idFamily(b.id)&&idFamily(a.id)!==idFamily(b.id)&&Math.abs(Date.parse(a.date)-Date.parse(b.date))===86400000){a.possibleAdjacentDuplicate=b.possibleAdjacentDuplicate=true;}}
 return result;
}
window.marketTransactionPreview={normalize,deduplicate};
const host=document.getElementById("transactions");if(!host)return;
const card=document.createElement("div");card.className="card";card.innerHTML='<h2>Brokerage transaction preview</h2><p class="muted">Read-only staging. No changes to holdings, cash or SharePoint. Original records remain in memory until reload. Same-day U.S. Bank duplicate pairs are excluded from reportable totals.</p><div class="formgrid"><label>Brokerage<select id="bt-broker"><option value="usbank">U.S. Bank</option><option value="fidelity">Fidelity</option><option value="ibkr">IBKR</option><option value="schwab">Schwab</option></select></label><label>Start<input id="bt-start" type="date"></label><label>End<input id="bt-end" type="date"></label><label>Schwab type<select id="bt-type"><option>DIVIDEND_OR_INTEREST</option><option>TRADE</option><option>ACH_RECEIPT</option><option>ACH_DISBURSEMENT</option><option>CASH_RECEIPT</option><option>CASH_DISBURSEMENT</option><option>WIRE_IN</option><option>WIRE_OUT</option><option>JOURNAL</option><option>MONEY_MARKET</option><option>RECEIVE_AND_DELIVER</option><option>ELECTRONIC_FUND</option><option>MEMORANDUM</option><option>MARGIN_CALL</option><option>SMA_ADJUSTMENT</option></select></label></div><div class="actions"><button class="btn" id="bt-load">Retrieve preview</button><button class="btn secondary" id="bt-login">Open Azure sign-in</button><label><input type="checkbox" id="bt-all" style="width:auto"> Show excluded duplicates</label><label><input type="checkbox" id="bt-noise" style="width:auto"> Show cash sweeps and journals</label></div><p id="bt-status" role="status"></p><div id="bt-result"></div>';host.prepend(card);
const $=id=>document.getElementById(id),today=new Date().toISOString().slice(0,10);$("bt-end").value=today;$("bt-start").value=new Date(Date.now()-30*86400000).toISOString().slice(0,10);
let staged=[],warnings=[];
function draw(){
 const root=$("bt-result");root.replaceChildren();
 const add=(parent,tag,value)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e;};
 const dup=staged.filter(r=>!r.includeInReporting).length,adj=staged.filter(r=>r.possibleAdjacentDuplicate).length;
 add(root,"p",staged.length+" retrieved · "+dup+" excluded or held for review · "+adj+" adjacent-day warnings");
 for(const w of warnings)add(root,"p",w);
 const totals=new Map();for(const r of staged.filter(r=>r.includeInReporting&&["DIVIDEND","MONEY_MARKET_INCOME","INCOME_UNCLASSIFIED","INTEREST","INTEREST_EXPENSE","DEPOSIT","WITHDRAWAL","TAX"].includes(r.category))){const k=r.category+" / "+r.currency;totals.set(k,(totals.get(k)||0)+Number(r.amount));}
 for(const [k,v] of totals)add(root,"div",k+": "+v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}));
 const wrap=add(root,"div","");wrap.className="tablewrap";const t=add(wrap,"table",""),head=add(t,"thead",""),hr=add(head,"tr","");
 for(const h of ["Date","Account","Type","Symbol","Amount","Currency","Review status","Description"])add(hr,"th",h);
 const body=add(t,"tbody","");
 for(const r of staged.filter(r=>($("bt-all").checked||r.includeInReporting)&&($("bt-noise").checked||!["CASH_SWEEP","INTERNAL_JOURNAL"].includes(r.category)))){const tr=add(body,"tr","");for(const v of [r.date,r.accountLabel,r.category,r.symbol||"—",r.amount??"—",r.currency||"—",r.duplicateStatus!=="unique"?r.duplicateStatus:r.review?"Needs review":r.possibleAdjacentDuplicate?"Possible adjacent-day duplicate":"Included",r.description])add(tr,"td",v);}
}
$("bt-all").onchange=$("bt-noise").onchange=draw;
$("bt-login").onclick=()=>window.open(origin+"/.auth/login/aad","_blank","noopener,noreferrer");
$("bt-load").onclick=async()=>{
 const broker=$("bt-broker").value,start=$("bt-start").value,end=$("bt-end").value,type=$("bt-type").value;
 const button=$("bt-load");button.disabled=true;staged=[];warnings=[];$("bt-result").replaceChildren();$("bt-status").textContent="Retrieving read-only preview…";
 try{
  async function get(extra={}){const params=new URLSearchParams({start,end,...extra});const r=await fetch(origin+(broker==="schwab"?"/api/schwab/transactions":"/api/brokerage/transactions/"+broker)+"?"+params,{credentials:"include",cache:"no-store",signal:AbortSignal.timeout(90000)});if(!r.ok)throw Error("Gateway HTTP "+r.status+" — check Azure sign-in.");return await r.json();}
  const first=await get(broker==="schwab"?{type}:{limit:"200",offset:"0"});
  if(!Array.isArray(first.accounts))throw Error("Invalid preview response");
  const rows=[];
  for(const a of first.accounts){
   if(a.error||a.disabled){warnings.push((a.name||a.maskedAccountNumber||"Account")+": "+(a.error||"disabled connection"));continue;}
   const append=b=>{for(const t of b.transactions||[])rows.push(normalize(broker,a,t));};append(a);
   if(a.truncated)warnings.push("Schwab preview truncated; narrow date range.");
   if(broker!=="schwab"){const total=Number(a.pagination?.total),pageSize=Number(a.pagination?.limit);let offset=(a.transactions||[]).length;
    if(!Number.isSafeInteger(total)||!Number.isSafeInteger(pageSize)||pageSize<1){warnings.push("Missing pagination metadata; history may be incomplete.");continue;}
    while(offset<total&&offset<10000){const page=await get({account:a.accountId,limit:String(pageSize),offset:String(offset)}),next=page.accounts?.find(b=>b.accountId===a.accountId);if(!next||next.error||!next.transactions?.length||Number(next.pagination?.offset)!==offset){warnings.push("Pagination incomplete for "+a.name);break;}append(next);offset+=next.transactions.length;}
    if(offset<total)warnings.push("Incomplete history for "+a.name+": "+offset+" of "+total);
   }
  }
  staged=deduplicate(rows);draw();$("bt-status").textContent=warnings.length?"Preview retrieved with warnings; not complete history.":"Preview retrieved. Nothing saved.";
 }catch(e){$("bt-status").textContent=e.message;staged=[];draw();}finally{button.disabled=false;}
};
})();