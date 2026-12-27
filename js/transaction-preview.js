/* Read-only brokerage transaction staging; never mutates portfolio state. */
(()=>{
"use strict";
const origin="https://market-portfolio-gateway-dafrbba7grdjgbhn.westus3-01.azurewebsites.net";
const idFamily=id=>/^V01B\d{4}-\d{2}-\d{2}\d+$/.test(id)||/^\d{2}-\d{2}-\d{2}\d{10,}$/.test(id)?"compact":/^-\d{2}-\d{2}\d{4}-\d{2}-\d{2}-\d{2}\.\d{2}\.\d{2}\.\d+$/.test(id)?"timestamp":null;
function decimal(v){if(v==null||! /^[-+]?\d+(?:\.\d+)?$/.test(String(v)))return null;let s=String(v).replace(/^\+/,""),negative=s.startsWith("-");if(negative)s=s.slice(1);let [whole,frac=""]=s.split(".");whole=whole.replace(/^0+(?=\d)/,"");frac=frac.replace(/0+$/,"");return (negative&&(whole!=="0"||frac)?"-":"")+whole+(frac?"."+frac:"");}
const safe=s=>String(s??"");
function normalize(broker,account,t){
 const provider=broker==="schwab"?"schwab":"snaptrade",accountId=safe(account.accountId||account.accountKey),id=safe(t.providerTransactionId),type=safe(t.originalType).toUpperCase(),date=safe(t.tradeDate||t.date||t.activityTime).slice(0,10);let symbol=safe(t.symbol||t.transferItems?.find(i=>i.symbol&&!i.symbol.startsWith("CURRENCY_"))?.symbol).toUpperCase();
 const currency=safe(t.pricedIn?.kind==="cash"?t.pricedIn.code:t.currency||t.transferItems?.find(i=>/^CURRENCY_[A-Z]{3}$/.test(i.symbol||""))?.symbol.slice(9)).toUpperCase();
 const amount=decimal(t.amount??t.netAmount),description=safe(t.description),key=accountId&&id?JSON.stringify([provider,broker,accountId,id]):null;
 let category=type;
 const mmSymbols=["SPAXX","FDRXX","SWVXX","SNVXX","SNOXX","SNSXX","SWGXX","SWTXX","SWKXX","SWWXX"];
 const mmDescription=/SCHWAB PRIME ADVANTAGE MONEY|SCHWAB GOVERNMENT MONEY|SCHWAB TREASURY OBLIGATIONS MONEY|SCHWAB U\.S\. TREASURY MONEY/i;
 if(broker==="schwab"&&type==="DIVIDEND_OR_INTEREST"&&!symbol&&/SCHWAB PRIME ADVANTAGE MONEY INVESTOR/i.test(description))symbol="SWVXX";
 if(type==="WITHDRAWAL"&&/\bMARGIN INTEREST\b/i.test(description))category="INTEREST_EXPENSE";
 else if(["DIVIDEND","DIVIDEND_OR_INTEREST","DISTRIBUTION","CAPITALGAIN","CAPITAL_GAIN"].includes(type)&&(mmSymbols.includes(symbol)||mmDescription.test(description)))category="MONEY_MARKET_INCOME";
 else if(["REI","REINVESTMENT"].includes(type))category="REINVESTMENT";
 else if(["CONTRIBUTION","CASHRECEIPT","ACH_RECEIPT","CASH_RECEIPT","WIRE_IN"].includes(type))category="DEPOSIT";
 else if(["WITHDRAWAL","CASHDISBURSEMENT","ACH_DISBURSEMENT","CASH_DISBURSEMENT","WIRE_OUT"].includes(type))category="WITHDRAWAL";
 else if(["BUY","SELL"].includes(type)&&/\bCORE ACCOUNT\b/i.test(description))category="CASH_SWEEP";
 else if(["JOURNALED","JOURNAL"].includes(type))category="INTERNAL_JOURNAL";
 else if(type==="DIVIDEND_OR_INTEREST")category=/\b(?:INT|INTEREST)\b/i.test(description)?(Number(amount)<0?"INTEREST_EXPENSE":"INTEREST"):"DIVIDEND";
 else if(["DISTRIBUTION","CAPITALGAIN","CAPITAL_GAIN","INCOME_UNCLASSIFIED"].includes(type))category="DIVIDEND";
 else if(type==="INTEREST"&&Number(amount)<0)category="INTEREST_EXPENSE";
 
 return {provider,broker,accountId,accountLabel:safe(account.name||account.maskedAccountNumber),id,key,date,type,category,symbol,currency,amount,description,raw:t,duplicateStatus:"unique",duplicateOf:null,includeInReporting:true,review:!key||amount===null||!currency||(broker==="schwab"&&!!t.status&&t.status!=="VALID")||!/^\d{4}-\d{2}-\d{2}$/.test(date)};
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
// Reporting overlay: preserve normalized/raw source categories in the saved ledger.
// Read-time symbol recovery only from an explicit, unambiguous source symbol.
function reportingRow(r){
 if(r?.symbol)return r;
 const raw=r?.raw||{},symbols=[raw.symbol,raw.instrument?.symbol,...(Array.isArray(raw.transferItems)?raw.transferItems.flatMap(x=>[x.symbol,x.instrument?.symbol]):[])].map(s=>String(s||"").trim().toUpperCase()).filter(s=>s&&!/^CURRENCY_/.test(s)&&/^[A-Z][A-Z0-9.\-]{0,19}$/.test(s));
 const unique=[...new Set(symbols)];return unique.length===1?{...r,symbol:unique[0]}:unique.length>1?r:window.marketAttribution?.resolve(r)||r;
}
function securityDistributionKind(r){
 r=reportingRow(r);
 const category=String(r?.category||r?.type||"").toUpperCase().replace(/[ -]/g,"_"),type=String(r?.type||"").toUpperCase().replace(/[ -]/g,"_"),description=String(r?.description||r?.raw?.description||"");
 if(!r?.symbol||/^CURRENCY_/i.test(r.symbol)||["MONEY_MARKET_INCOME","INTEREST_EXPENSE","REINVESTMENT","BUY","SELL","TRADE","DEPOSIT","WITHDRAWAL","TRANSFER","INTERNAL_JOURNAL","CASH_SWEEP","TAX"].includes(category))return null;
 if(["RETURN_OF_CAPITAL","NON_DIVIDEND_DISTRIBUTION","NON_DIVIDEND_DISTRIBUTIONS","NON_DIVIDEND"].includes(category)||["RETURN_OF_CAPITAL","NON_DIVIDEND_DISTRIBUTION","NON_DIVIDEND_DISTRIBUTIONS","NON_DIVIDEND"].includes(type)||["DIVIDEND","DISTRIBUTION","CAPITALGAIN","CAPITAL_GAIN","CAPITAL_GAIN_DISTRIBUTION"].includes(category)&&/return of capital|non.?dividend distribution/i.test(description))return "roc";
 if(category==="INTEREST"&&Number(r.amount)>=0)return "interest";
 if(["DIVIDEND","QUALIFIED_DIVIDEND","NON_QUALIFIED_DIVIDEND","NONQUALIFIED_DIVIDEND","ORDINARY_DIVIDEND","SPECIAL_DIVIDEND","DISTRIBUTION","CAPITALGAIN","CAPITAL_GAIN","CAPITAL_GAIN_DISTRIBUTION","CAPITAL_GAINS_DISTRIBUTION"].includes(category))return /capital gain/i.test(description)||/CAPITAL/.test(category)||/CAPITAL/.test(type)?"capitalGain":"dividend";
 return null;
}
const summaryCategories={DIVIDEND:"Dividends / distributions",MONEY_MARKET_INCOME:"Money market income",INTEREST:"Interest",INTEREST_EXPENSE:"Interest expense",TAX:"Reported taxes",DEPOSIT:"Deposits",WITHDRAWAL:"Withdrawals"};
function usdValue(r){if(r.amount==null||!Number.isFinite(Number(r.amount)))return null;const n=Number(r.amount);if(r.currency==="USD")return n;if(r.broker==="ibkr"&&r.currency==="NOK"){const fx=Number(r.raw?.providerFxRate);if(fx>0&&fx<1)return n*fx;}return null;}
function summarize(rows){const totals=Object.fromEntries(Object.keys(summaryCategories).map(k=>[k,0]));let missing=0,held=0;for(const r of rows){const kind=securityDistributionKind(r),category=kind&&kind!=="interest"?"DIVIDEND":r.category;if(!Object.hasOwn(totals,category))continue;if(!r.includeInReporting){if(r.review)held++;continue;}const n=usdValue(r);if(n===null){missing++;continue;}totals[category]+=n;}return {totals,missing,held};}
function formatAmount(n,c="USD"){try{return Number(n).toLocaleString("en-US",{style:"currency",currency:c,minimumFractionDigits:2,maximumFractionDigits:2});}catch{return String(n)+" "+c;}}
window.marketTransactionPreview={reportingRow,securityDistributionKind,normalize,deduplicate,summaryCategories,usdValue,summarize,formatAmount};
const host=document.getElementById("transactions");if(!host)return;
const card=document.createElement("div");card.className="card";card.innerHTML='<h2>Transaction history &amp; brokerage preview</h2><p class="muted">SharePoint history or direct brokerage preview. Save requires confirmation; holdings and cash balances are unchanged. Same-day U.S. Bank duplicate pairs are excluded from reportable totals.</p><div class="formgrid"><label>Brokerage<select id="bt-broker"><option value="usbank">U.S. Bank</option><option value="fidelity">Fidelity</option><option value="ibkr">IBKR</option><option value="schwab">Schwab</option></select></label><label>Start<input id="bt-start" type="date"></label><label>End<input id="bt-end" type="date"></label><label id="bt-schwab-type" title="Controls activity requested from Schwab.">Schwab API activity<select id="bt-type"><option>DIVIDEND_OR_INTEREST</option><option value="ALL">All API activity (slower)</option><option>TRADE</option><option>ACH_RECEIPT</option><option>ACH_DISBURSEMENT</option><option>CASH_RECEIPT</option><option>CASH_DISBURSEMENT</option><option>WIRE_IN</option><option>WIRE_OUT</option><option>JOURNAL</option><option>MONEY_MARKET</option><option>RECEIVE_AND_DELIVER</option><option>ELECTRONIC_FUND</option><option>MEMORANDUM</option><option>MARGIN_CALL</option><option>SMA_ADJUSTMENT</option></select></label></div><div class="actions"><label title="Filters already retrieved records and totals; no new brokerage request.">Filter retrieved activity<select id="bt-category"><option value="all">All activity</option><option value="income">Income only</option><option value="DIVIDEND">Dividends / distributions</option><option value="MONEY_MARKET_INCOME">Money market income</option><option value="INTEREST">Cash interest</option><option value="INTEREST_EXPENSE">Interest expense</option><option value="DEPOSIT">Deposits</option><option value="WITHDRAWAL">Withdrawals</option><option value="TAX">Taxes</option><option value="REINVESTMENT">Reinvestments</option><option value="BUY">Purchases</option><option value="SELL">Sales</option></select></label><label>Account (display)<select id="bt-account"><option value="all">All accounts</option></select></label><label>Symbol / description<input id="bt-search" type="search" placeholder="AMCR or AMCOR"></label><label>Month<select id="bt-month"><option value="all">All months</option></select></label><button class="btn" id="bt-history">Load SharePoint history</button><button class="btn secondary" id="bt-load">Retrieve brokerage preview</button><button class="btn secondary" id="bt-save">Save to SharePoint</button><button class="btn secondary" id="bt-attribution">Distribution attribution</button><button class="btn secondary" id="bt-connect">Connect to Microsoft</button><button class="btn secondary" id="bt-login">Open Azure sign-in</button><label><input type="checkbox" id="bt-all" style="width:auto"> Show excluded duplicates</label><label><input type="checkbox" id="bt-noise" style="width:auto"> Show cash sweeps and journals</label></div><p id="bt-status" role="status"></p><div id="bt-result"></div>';host.prepend(card);
const $=id=>document.getElementById(id),today=new Date().toISOString().slice(0,10);$("bt-end").value=today;$("bt-start").value=new Date(Date.now()-30*86400000).toISOString().slice(0,10);
let staged=[],warnings=[],diagnostics=new Map();let loadedScope=null;let ledgerBusy=false,storedHistory=null;
const schwabTypes=[...$("bt-type").options].map(o=>o.value).filter(t=>t!=="ALL");
function dateChunks(start,end){const out=[];for(let d=Date.parse(start);d<=Date.parse(end);){const last=Math.min(d+89*86400000,Date.parse(end));out.push([new Date(d).toISOString().slice(0,10),new Date(last).toISOString().slice(0,10)]);d=last+86400000;}return out;}
function expectedSchwab(){return (typeof state!=="undefined"&&Array.isArray(state.accounts)?state.accounts:[]).filter(a=>a.connected?.provider==="schwab").map(a=>({name:a.name,last4:String(a.connected.maskedAccountNumber||"").slice(-4)})).filter(a=>/^\d{4}$/.test(a.last4));}
function labelFor(a){const label=String(a.name||a.maskedAccountNumber||a.accountLabel||"Account"),last4=label.slice(-4),matches=expectedSchwab().filter(x=>x.last4===last4);return $("bt-broker").value==="schwab"&&matches.length===1?(matches[0].name.endsWith(last4)?matches[0].name:matches[0].name+" · ••••"+last4):label;}
function setAccounts(){const old=$("bt-account").value,map=new Map();for(const [id,a] of diagnostics)map.set(id,labelFor(a));for(const r of staged)if(!map.has(r.accountId))map.set(r.accountId,labelFor(r));$("bt-account").replaceChildren(new Option("All accounts","all"),...[...map].filter(([id])=>id).map(([id,label])=>new Option(label,id)));$("bt-account").value=map.has(old)?old:"all";}

function visibleRows(){const category=$("bt-category").value,month=$("bt-month").value,account=$("bt-account").value,search=$("bt-search").value.trim().toUpperCase();return staged.map(reportingRow).filter(r=>(account==="all"||r.accountId===account)&&(!search||[r.symbol,r.description,r.type].some(v=>String(v||"").toUpperCase().includes(search)))&&(category==="all"||(category==="income"?(["DIVIDEND","MONEY_MARKET_INCOME","INTEREST"].includes(r.category)||!!securityDistributionKind(r)):r.category===category))&&(month==="all"||r.date.slice(0,7)===month));}
function resetPreview(){staged=[];warnings=[];diagnostics=new Map();loadedScope=null;setAccounts();$("bt-month").replaceChildren(new Option("All months","all"));$("bt-result").replaceChildren();$("bt-status").textContent="Retrieve preview for this selection.";}
function useStored(){const broker=$("bt-broker").value,start=$("bt-start").value,end=$("bt-end").value;if(!storedHistory||storedHistory.start>start||storedHistory.end<end)return false;staged=storedHistory.rows.filter(r=>r.broker===broker&&r.date>=start&&r.date<=end);warnings=[];diagnostics=new Map();loadedScope={broker,start,end,source:"SharePoint"};setAccounts();setMonths();draw();$("bt-status").textContent="Source: SharePoint · "+new Date(storedHistory.loadedAt).toLocaleString()+" · saved rows only; coverage not verified.";return true;}
function setMonths(){$("bt-month").replaceChildren(new Option("All months","all"),...[...new Set(staged.map(r=>r.date.slice(0,7)))].sort().map(m=>new Option(m,m)));}
function brokerControls(){$("bt-schwab-type").hidden=$("bt-broker").value!=="schwab";$("bt-type").disabled=$("bt-broker").value!=="schwab";}
brokerControls();$("bt-broker").onchange=()=>{brokerControls();if(!useStored())resetPreview()};$("bt-type").onchange=resetPreview;$("bt-start").onchange=$("bt-end").onchange=()=>{if(!useStored())resetPreview()};
function draw(){
 const root=$("bt-result");const diagnosticsOpen=root.querySelector?.("#bt-diagnostics")?.open??false;root.replaceChildren();
 const add=(parent,tag,value)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e;};
 const filtered=visibleRows();const dup=filtered.filter(r=>!r.includeInReporting).length,adj=filtered.filter(r=>r.possibleAdjacentDuplicate).length;
 add(root,"p",filtered.length+" matching / "+staged.length+" retrieved · "+dup+" excluded or held for review · "+adj+" adjacent-day warnings");
 for(const w of warnings)add(root,"p",w);
 window.marketAttribution?.summary(root,filtered);
 if(loadedScope?.broker==="schwab"&&loadedScope?.source==="Broker API"){
  const panel=add(root,"details","");panel.id="bt-diagnostics";panel.open=diagnosticsOpen;add(panel,"summary","Account retrieval diagnostics · "+diagnostics.size+" accounts returned by gateway");
  add(panel,"p","Counts are raw gateway records before display filters. Zero returned is not proof of no activity. Only nonzero categories are listed; All API activity requests each supported type separately.").className="muted";
  const table=add(panel,"table",""),h=add(add(table,"thead",""),"tr","");for(const title of ["Account","Raw records","Requests returned","Status","API activity counts"])add(h,"th",title);
  const body=add(table,"tbody","");
  for(const [id,a] of diagnostics){const row=add(body,"tr","");const c=add(row,"td","");const btn=add(c,"button",labelFor(a));btn.type="button";btn.className="btn secondary";btn.onclick=()=>{$("bt-account").value=id;draw()};for(const v of [a.received,a.calls+" / "+loadedScope.requests,a.errors||a.calls!==loadedScope.requests?"Incomplete / review":a.received?"Records returned":"Zero records returned",Object.entries(a.types).filter(([,n])=>n>0).map(([k,n])=>k+": "+n).join(" · ")||"No activity"])add(row,"td",String(v));}
  for(const a of expectedSchwab().filter(x=>![...diagnostics.values()].some(d=>String(d.maskedAccountNumber||d.name||"").endsWith(x.last4)))){const row=add(body,"tr","");for(const v of [a.name+" · ••••"+a.last4,"—","0 / "+loadedScope.requests,"Not returned by gateway","—"])add(row,"td",v);}
  const audit=add(panel,"details","");add(audit,"summary","Inspect selected raw transaction types and instrument fields");const pre=add(audit,"pre",JSON.stringify(filtered.map(r=>({date:r.date,account:r.accountLabel,apiType:r.type,appCategory:r.category,symbol:r.symbol,description:r.description,amount:r.amount,transferItems:r.raw?.transferItems,fieldNames:r.raw?.fieldNames})),null,2));pre.style.whiteSpace="pre-wrap";pre.style.overflowWrap="anywhere";
 }

 const {totals,missing,held}=summarize(filtered);
 const grid=add(root,"div","");grid.className="grid";
 const income=totals.DIVIDEND+totals.MONEY_MARKET_INCOME+totals.INTEREST;
 for(const [label,v] of [["Total investment income",income],["Net income after expense / tax",income+totals.INTEREST_EXPENSE+totals.TAX],...Object.entries(summaryCategories).map(([k,label])=>[label,totals[k]]),["Net deposits",totals.DEPOSIT+totals.WITHDRAWAL]]){const c=add(grid,"div","");c.className="card";add(c,"small",label);add(c,"div",formatAmount(v)).className="metric "+(v<0?"negative":v>0?"positive":"");}
 add(root,"p","USD equivalents · selected brokerage and retrieved activity only. "+(missing?missing+" records missing FX. ":"")+(held?held+" income/cash-flow records held for review. ":"")+"Deposits and withdrawals are independent of income.").className="muted";
 const wrap=add(root,"div","");wrap.className="tablewrap";const t=add(wrap,"table",""),head=add(t,"thead",""),hr=add(head,"tr","");
 for(const h of ["Date","Account","Type","API type","Symbol","Amount","Currency","Review status","Description"])add(hr,"th",h);
 const body=add(t,"tbody","");
 if(loadedScope?.broker==="usbank"){const details=add(root,"details","");add(details,"summary","Duplicate audit · raw IDs for matching income records");const pre=add(details,"pre",JSON.stringify(filtered.filter(r=>["DIVIDEND","MONEY_MARKET_INCOME","INTEREST","REINVESTMENT"].includes(r.category)).map(r=>({date:r.date,type:r.type,symbol:r.symbol,amount:r.amount,currency:r.currency,id:r.id,status:r.duplicateStatus,description:r.description})),null,2));pre.style.whiteSpace="pre-wrap";pre.style.overflowWrap="anywhere";}
 for(const r of filtered.filter(r=>($("bt-all").checked||r.includeInReporting)&&($("bt-noise").checked||!["CASH_SWEEP","INTERNAL_JOURNAL"].includes(r.category)))){const tr=add(body,"tr","");for(const v of [r.date,r.accountLabel,summaryCategories[r.category]||r.category.replaceAll("_"," "),r.type,(r.symbol||"—")+(r.attributionSource?" (verified)":"") ,r.amount==null?"—":formatAmount(r.amount,r.currency),r.currency||"—",r.duplicateStatus!=="unique"?r.duplicateStatus:r.review?"Needs review":r.possibleAdjacentDuplicate?"Possible adjacent-day duplicate":"Included",r.description])add(tr,"td",v);}
}
$("bt-all").onchange=$("bt-noise").onchange=$("bt-category").onchange=$("bt-month").onchange=$("bt-account").onchange=$("bt-search").oninput=()=>{if(loadedScope)draw()};
$("bt-attribution").onclick=()=>window.marketAttribution?.open();window.addEventListener("market-attribution-changed",()=>{if(loadedScope&&!$("bt-load").disabled)draw()});
$("bt-login").onclick=()=>window.open(origin+"/.auth/login/aad","_blank","noopener,noreferrer");
$("bt-load").onclick=async()=>{if(ledgerBusy)return;
 const broker=$("bt-broker").value,start=$("bt-start").value,end=$("bt-end").value,type=$("bt-type").value;
 if(!start||!end||start>end||end>new Date().toISOString().slice(0,10)||Date.parse(end)-Date.parse(start)>366*86400000){$("bt-status").textContent="Choose a valid date range of up to one year ending today or earlier.";return;}
 const button=$("bt-load");button.disabled=true;$("bt-history").disabled=$("bt-save").disabled=true;for(const id of ["bt-broker","bt-type","bt-start","bt-end"])$(id).disabled=true;loadedScope=null;staged=[];warnings=[];diagnostics=new Map();$("bt-result").replaceChildren();$("bt-status").textContent="Retrieving read-only preview…";
 try{
  async function get(extra={}){const params=new URLSearchParams({start,end,...extra});const r=await fetch(origin+(broker==="schwab"?"/api/schwab/transactions":"/api/brokerage/transactions/"+broker)+"?"+params,{credentials:"include",cache:"no-store",signal:AbortSignal.timeout(90000)});if(!r.ok)throw Error("Gateway HTTP "+r.status+(r.status===401||r.status===403?" — check Azure sign-in.":r.status===400?" — request rejected; check date range or activity type.":" — retrieval failed."));return await r.json();}
  const rows=[];let requests=1;
  if(broker==="schwab"){
   const types=type==="ALL"?schwabTypes:[type],chunks=dateChunks(start,end);requests=types.length*chunks.length;let done=0;
   for(const [s,e] of chunks)for(const apiType of types){
    $("bt-status").textContent="Retrieving Schwab "+(++done)+"/"+requests+" · "+apiType+" · "+s+" to "+e+"…";
    try{
     const data=await get({start:s,end:e,type:apiType});if(!Array.isArray(data.accounts)||!data.accounts.length)throw Error("No account inventory returned");
     for(const a of data.accounts){
      const id=String(a.accountKey||a.accountId||"");if(!id){warnings.push("Account identifier missing · "+apiType);continue;}
      const d=diagnostics.get(id)||{name:a.name,maskedAccountNumber:a.maskedAccountNumber,received:0,calls:0,errors:0,types:{}};diagnostics.set(id,d);d.calls++;
      if(a.error||a.disabled||!Array.isArray(a.transactions)){d.errors++;warnings.push(labelFor(a)+" · "+apiType+" · "+s+": "+(a.error||"Incomplete account response"));continue;}
      d.received+=a.transactions.length;d.types[apiType]=(d.types[apiType]||0)+a.transactions.length;
      if(a.truncated||Number(a.returnedCount)>a.transactions.length){d.errors++;warnings.push(labelFor(a)+" · "+apiType+" · truncated "+s+" to "+e+"; narrow period.");}
      for(const t of a.transactions)rows.push(normalize(broker,a,t));
     }
    }catch(err){warnings.push(apiType+" · "+s+" to "+e+": "+err.message);}
   }
   for(const a of diagnostics.values())if(a.calls!==requests)warnings.push(labelFor(a)+" · missing from one or more request responses.");
   for(const a of expectedSchwab())if(![...diagnostics.values()].some(d=>String(d.maskedAccountNumber||d.name||"").endsWith(a.last4)))warnings.push(a.name+" · not present in transaction gateway inventory.");
  }else{
  const first=await get({limit:"200",offset:"0"});
  if(!Array.isArray(first.accounts))throw Error("Invalid preview response");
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
  }
  staged=deduplicate(rows);if(broker==="schwab"){const outside=staged.filter(r=>r.date<start||r.date>end).length;if(outside)warnings.push(outside+" provider records have reported dates outside the requested range; shown for reconciliation.");}loadedScope={broker,start,end,type,requests,source:"Broker API"};setAccounts();$("bt-month").replaceChildren(new Option("All months","all"),...[...new Set(staged.map(r=>r.date.slice(0,7)))].sort().map(m=>new Option(m,m)));draw();$("bt-status").textContent=warnings.length?"Preview retrieved with warnings; not complete history.":"Preview retrieved. Nothing saved.";
 }catch(e){$("bt-status").textContent=e.message;staged=[];draw();}finally{button.disabled=false;$("bt-history").disabled=$("bt-save").disabled=false;for(const id of ["bt-broker","bt-start","bt-end"])$(id).disabled=false;brokerControls();}
};
async function ledgerAction(work){if(ledgerBusy||$("bt-load").disabled)return;ledgerBusy=true;for(const id of ["bt-history","bt-save","bt-load","bt-broker","bt-start","bt-end","bt-type"])$(id).disabled=true;try{await work()}catch(e){$("bt-status").textContent=e.message}finally{ledgerBusy=false;for(const id of ["bt-history","bt-save","bt-load","bt-broker","bt-start","bt-end"])$(id).disabled=false;brokerControls();}}
async function loadStored(){const start=$("bt-start").value,end=$("bt-end").value;storedHistory={...await window.MarketTransactionLedger.load(start,end,true),start,end};useStored();}
$("bt-history").onclick=()=>ledgerAction(loadStored);$("bt-connect").onclick=()=>document.getElementById("marketSpConnect").click();$("bt-save").onclick=()=>ledgerAction(async()=>{if(loadedScope?.source!=="Broker API"||warnings.length)throw Error("Retrieve a complete direct brokerage preview before saving.");if(loadedScope.broker==="schwab")throw Error("Use Income to save Schwab multi-category history; a single activity preview is not a complete range.");const {broker,start,end}=loadedScope;const sink=s=>{$("bt-status").textContent=s;$("bt-status").style.whiteSpace="pre-wrap";};const result=await window.MarketTransactionLedger.save({brokers:[broker],start,end,rows:staged},sink);if(result?.completed){const msg=$("bt-status").textContent;await loadStored();sink(msg+"\nReporting now uses SharePoint.");}});
})();