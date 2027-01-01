/* Portfolio Health Center. No automatic brokerage imports or conflict resolution.
 * Import receipts are small shared operational metadata; underlying transactions stay in ledger. */
(function(){
"use strict";
const $=id=>document.getElementById(id),root=$("health-center");
if(!root)return;
const brokers={fidelity:"Fidelity",schwab:"Schwab",usbank:"U.S. Bank",ibkr:"IBKR"};
const storeKey="market-health-local-v1",deviceKey="market-health-device-v1";
const local=()=>{try{return JSON.parse(localStorage.getItem(storeKey)||"{}")||{}}catch{return {}}};
function put(k,v){try{localStorage.setItem(storeKey,JSON.stringify({...local(),[k]:v}))}catch(e){console.warn("Health device metadata unavailable",e.message)}}
function device(){try{let id=localStorage.getItem(deviceKey);if(!/^[a-z0-9-]{8,64}$/.test(id||"")){id=crypto.randomUUID();localStorage.setItem(deviceKey,id)}return id}catch{return null}}
const dateKey=d=>{if(d===null||d===undefined||d==="")return null;const x=new Date(d);return Number.isFinite(+x)?x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0"):null};
const dayAge=(d,now=new Date())=>{const day=typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)?d:dateKey(d);return day?Math.round((Date.parse(dateKey(now))-Date.parse(day))/86400000):null};
const time=d=>d&&Number.isFinite(Date.parse(d))?new Date(d).toLocaleString():"Not recorded";
const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const brokerOf=a=>a.connected?.provider==="schwab"?"schwab":String(a.connected?.brokerKey||a.broker||"").toLowerCase().replace(/[^a-z]/g,"").replace("interactivebrokers","ibkr");
function newest(receipts,b,mode){return receipts.filter(r=>r?.broker===b&&(!mode||r.mode===mode)&&r.kind==="health-import-v1"&&r.end<=dateKey(new Date())).sort((a,b)=>b.end.localeCompare(a.end)||b.checkedAt.localeCompare(a.checkedAt))[0]}
function importStatus(r,now=new Date()){
 if(!r)return {level:"unknown",label:"No receipt",detail:"No tracked import yet. Run a reviewed import; older saved history is not proof of coverage."};
 const age=dayAge(r.end,now),issues=r.missing+r.extra+r.changed+r.held,detail=r.start+" → "+r.end+" · "+r.rows+" returned rows · "+r.accounts+" reported accounts · checked "+time(r.checkedAt)+(issues?" · batch differs: "+r.missing+" missing, "+r.extra+" extra, "+r.changed+" changed, "+r.held+" held":" · batch comparison matched");
 if(age===null||age<0)return {level:"unknown",label:"Date unverified",detail};
 if(age>=14)return {level:"error",label:"Overdue · "+age+"d",detail};
 if(age>=7)return {level:"warn",label:"Due · "+age+"d",detail};
 if(issues||!r.rows||!r.accounts)return {level:"warn",label:issues?"Review differences":"Review coverage",detail};
 return {level:"ok",label:"Recent check · "+age+"d",detail};
}
async function recordImport(snap,result){
 if(!result?.completed||!Array.isArray(snap.brokers)||!window.marketConfigSync?.markHealthImport)return;
 const id=device();if(!id)throw Error("Device identity unavailable; receipt not recorded.");
 let changed=false;
 for(const b of new Set(snap.brokers)){
  if(!Object.hasOwn(brokers,b))continue;
  const d={kind:"health-import-v1",device:id,broker:b,mode:b==="schwab"&&snap.includeTrades===true?"trades":"standard",start:snap.start,end:snap.end,checkedAt:new Date().toISOString(),rows:(snap.rows||[]).filter(r=>r.broker===b).length,accounts:new Set((snap.accounts||[]).filter(a=>a.broker===b).map(a=>a.accountId)).size,missing:count(result.missing?.length),extra:count(result.extra?.length),changed:count(result.changed?.length),held:count(result.held)};
  if(window.marketConfigSync.markHealthImport(d))changed=true;
 }
 if(changed){await save();setTimeout(()=>void window.marketConfigSync?.syncHealth(),8000);}draw();
}
function recordManual(direction,names,conflicts,transferred){put(direction,{at:new Date().toISOString(),categories:[...names],conflicts,transferred});draw()}
function recordBackup(){put("backup",{at:new Date().toISOString()});draw()}
const el=(parent,tag,value,cls)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;parent.append(n);return n};
const btn=(parent,label,action)=>{const b=el(parent,"button",label,"btn secondary");b.type="button";b.onclick=action;return b};
function go(name,target,click=false){tab(name);if(name==="income"&&$(name)?.classList.contains("show"))window.marketAnnualPerformance?.open("income");if(!$(name)?.classList.contains("show"))return;const x=$(target);if(x){x.scrollIntoView({block:"center",behavior:"smooth"});if(click&&!x.disabled)x.click()}}
let ledger=null,ledgerError="",ledgerBusy=false,syncBusy=false;
const panel=el(root,"div",undefined,"card health-panel"),head=el(panel,"div",undefined,"health-header");
el(head,"h2","Portfolio Health Center");const summary=el(head,"div","Checking local status…","health-summary");
el(panel,"p","Shared import receipts and saved configuration; brokerage snapshots and manual reviews remain device-specific. Recent checks do not prove historical completeness.","muted");
const controls=el(panel,"div",undefined,"actions");
btn(controls,"Refresh status",()=>{draw();void inspectLedger(true)});
btn(controls,"Check connections",()=>go("dashboard","gatewayCheck",true));
const syncButton=btn(controls,"Sync shared settings & checkpoints",async()=>{if(syncBusy)return;if(!window.MarketSharePoint?.isConnected()){go("sharepoint-connection","marketSpConnect");return}syncBusy=true;syncButton.disabled=true;draw();try{await window.marketConfigSync?.syncHealth();await window.marketCheckpointPerformance?.sync();window.marketTickerNoteSync?.retry();}catch(e){alert("Synchronization stopped: "+e.message)}finally{syncBusy=false;syncButton.disabled=false;draw()}});
btn(controls,"Refresh all brokerages",()=>go("dashboard","dashboardRefreshAll",true));
const tableArea=el(panel,"div",undefined,"health-grid");
const dataArea=el(panel,"div",undefined,"health-grid");
let warnings=0;
function group(parent,title){const box=el(parent,"div",undefined,"health-section");el(box,"h3",title);return box}
function line(parent,title,level,label,detail,actions=[]){
 if(level!=="ok")warnings++;
 const box=el(parent,"div",undefined,"health-line"),top=el(box,"div",undefined,"health-line-top");el(top,"strong",title);el(top,"span",label,"health-status health-"+level);if(detail)el(box,"div",detail,"health-detail");if(actions.length){const a=el(box,"div",undefined,"health-actions");for(const [name,fn] of actions)btn(a,name,fn)}
}
function snapshot(a){
 const p=a.connected,age=dayAge(p?.asOf||p?.positionsAsOf||p?.syncedAt),retr=dayAge(p?.syncedAt);
 if(age===null||retr===null||age<0||retr<0)return {level:"unknown",label:"Timestamp unverified"};
 const old=Math.max(age,retr);
 return old>=7?{level:"error",label:"Stale · "+old+"d"}:old>=4?{level:"warn",label:"Check freshness · "+old+"d"}:{level:"ok",label:"Recent snapshot · "+old+"d"};
}
function draw(){
 if(!window.marketPortfolioLocalReady)return;
 warnings=0;tableArea.replaceChildren();dataArea.replaceChildren();
 const connected=!!window.MarketSharePoint?.isConnected(),cfg=window.marketConfigSync?.healthStatus?.()||{},pending=cfg.pending||0;
 const connections=group(tableArea,"Connections & device snapshots"),gw=$("gatewayConnectionStatus");
 line(connections,"Azure / brokerage authorization",gw?.dataset.level==="ok"?"ok":gw?.dataset.level==="warn"?"warn":"unknown",gw?.dataset.level==="ok"?"Checked":"Check required",gw?.textContent,[["Check",()=>go("dashboard","gatewayCheck",true)],["Brokerage connections",()=>go("dashboard","dashboardRefreshAccounts",true)]]);
 line(connections,"Microsoft SharePoint",connected?"ok":"warn",connected?"Connected":"Not connected",connected?"Authentication available on this browser; individual operations still require successful access.":"Sign in separately from Azure.",[["SharePoint",()=>go("sharepoint-connection","marketSpConnect")]]);
 for(const [b,name] of Object.entries(brokers)){
  const aa=(state.accounts||[]).filter(a=>a.connected&&brokerOf(a)===b),stats=aa.map(snapshot),rank={ok:0,unknown:1,warn:2,error:3},worst=stats.reduce((w,x)=>rank[x.level]>rank[w.level]?x:w,{level:"ok",label:"Recent snapshots"});
  const detail=aa.map((a,i)=>a.name+": "+stats[i].label+" · source "+time(a.connected.asOf||a.connected.positionsAsOf)+" · retrieved "+time(a.connected.syncedAt)).join("\n");
  line(connections,name,aa.length?worst.level:"unknown",aa.length?worst.label:"No linked snapshot",detail||"No connected account snapshot on this browser.",[["Refresh",()=>go("dashboard","dashboardRefresh"+({fidelity:"Fidelity",schwab:"Schwab",usbank:"USBank",ibkr:"IBKR"}[b]),true)]]);
 }
 const imports=group(tableArea,"Transaction history · shared import receipts");
 const receipts=Object.values(state.healthImportReceipts||{}),shared=connected&&cfg.loaded&&cfg.initialized&&!cfg.healthPending;
 el(imports,"p",shared?"Shared configuration checked; status is based on recorded retrieval windows only.":"Local/cached receipts — synchronize configuration to see other computers' latest checks.","health-detail");
 for(const [b,name] of Object.entries(brokers)){
  const modes=b==="schwab"?[["",name+" income / cash flow"],["trades",name+" trades & position activity"]]:[["",name]];
  for(const [mode,title] of modes){const r=newest(receipts,b,mode),v=importStatus(r);
   line(imports,title,v.level,v.label,v.detail,[["Import / backfill",()=>{go("income","dh-broker");if(!$("income")?.classList.contains("show"))return;const sel=$("dh-broker");if(sel){sel.value=b;sel.dispatchEvent(new Event("change"))}if(b==="schwab"&&$("dh-trades")){$("dh-trades").checked=true;$("dh-trades").dispatchEvent(new Event("change"))}}]]);
  }
 }
 const sharedBox=group(dataArea,"SharePoint synchronization");
 line(sharedBox,"Shared configuration",cfg.conflicts?"error":!connected||!cfg.loaded||!cfg.initialized||pending?"warn":"ok",cfg.conflicts?cfg.conflicts+" conflicts":pending?pending+" pending":connected&&cfg.loaded&&cfg.initialized?"Checked":"Not verified",cfg.status||"Account labels, owners, holdings views, attribution, watchlists, supplemental holdings and performance reviews.",[["Review / resolve",()=>go("sharepoint-connection","marketSpConnect")]]);
 const cpPending=(state.checkpointPending||[]).length,cpText=$("cpSyncStatus")?.textContent||"Not yet checked",cpOk=connected&&!cpPending&&/sync complete/i.test(cpText);
 line(sharedBox,"Portfolio checkpoint sync",cpPending||/conflict|failed|skipped|sync pending/i.test(cpText)?"warn":cpOk?"ok":"unknown",cpPending?cpPending+" pending":cpOk?"Synchronized":"Check status",cpText,[["Sync / review",()=>go("sharepoint-connection","cpSyncRetry")]]);
 const snaps=(state.snapshots||[]).filter(x=>x.filter==="mine").sort((a,b)=>String(b.capturedAt||b.date).localeCompare(String(a.capturedAt||a.date))),daily=snaps.find(x=>x.type==="daily"),dailyAge=dayAge(daily?.dateKey||daily?.capturedAt||daily?.date);
 line(sharedBox,"Last daily checkpoint",dailyAge===null?"unknown":dailyAge>=4?"warn":"ok",dailyAge===null?"Not recorded":dailyAge+"d ago",daily?time(daily.capturedAt||daily.date)+" · My Portfolio":"Successful Refresh all can create one eligible daily checkpoint.",[["Dashboard",()=>go("dashboard","dashboardRefreshAll")]]);
 const notePending=(state.tickerNoteSyncQueue||[]).length+(state.researchPromptSyncQueue||[]).length+(state.researchSessionSyncQueue||[]).length,noteStatus=window.marketTickerNoteSync?.status?.()||"Not checked";
 line(sharedBox,"Ticker notes / curated research",notePending||/conflict|failed|pending|error/i.test(noteStatus)?"warn":connected&&/synchroniz|complete/i.test(noteStatus)?"ok":"unknown",notePending?notePending+" queued":"Review status",noteStatus,[["Review sync",()=>go("sharepoint-connection","spTickerNoteRetry")]]);
 const l=local();for(const [key,title,target] of [["upload","Manual upload review","spUpload"],["download","Manual retrieve review","spDownload"]]){
  const r=l[key],age=dayAge(r?.at);line(sharedBox,title,!r?"unknown":r.conflicts||age>=7?"warn":"ok",!r?"Not recorded":r.conflicts?r.conflicts+" differing":age+"d ago",r?time(r.at)+" · "+r.transferred+" transferred · "+r.categories.join(", "):"Review missing records on this computer; selected categories only.",[["Open review",()=>go("sharepoint-connection",target)]]);
 }
 const quality=group(dataArea,"Integrity & maintenance");
 const source=ledger?.rows;
 const unresolved=source?source.filter(r=>window.marketAttribution?.isDistribution(r)&&r.includeInReporting&&!window.marketTransactionPreview.reportingRow(r).symbol).length:null;
 const held=source?source.filter(r=>r.review).length:null;
 line(quality,"Distribution attribution",ledgerError?"warn":unresolved===null?"unknown":unresolved?"warn":"ok",ledgerBusy?"Checking…":unresolved===null?"Not checked":unresolved+" unmapped",ledgerError|| (source?source.length+" saved rows checked · "+time(ledger.loadedAt)+" · review only, completeness not verified.":"Read saved ledger to calculate unresolved ticker counts."),[["Check ledger",()=>inspectLedger(true)],["Review attribution",()=>go("income","dh-attribution",true)]]);
 line(quality,"Transaction exceptions",held===null?"unknown":held?"warn":"ok",held===null?"Not checked":held+" held for review",source?"Flags from saved source rows; not a reconciliation against brokerage statements.":"Read saved history to see held rows.",[["Review income",()=>go("income","dh-history")],["Transactions",()=>go("transactions")]]);
 const perf=window.marketDashboardIncome?.performanceStatus?.();line(quality,"Economic performance history",perf?"warn":"unknown",perf?"History not ready":"Review estimates",perf||"Loaded history does not establish reconciled performance for every position. Inspect History and metric tooltips.",[["Holdings",()=>go("holdings")]]);
 const year=window.marketYearEnd?.window?.(),baseline=state.yearEndPositions?.[year?.year];
 line(quality,"Year-end positions baseline",baseline?"ok":year?.eligible?"warn":"unknown",baseline?"Captured":year?.eligible?"Capture window open":"Not captured",baseline?baseline.referenceDate+" · "+baseline.records.length+" positions":year?"Target "+year.year+" · final session "+year.final:"Open Checkpoint menu for eligible capture window.",[["Dashboard / checkpoint",()=>go("dashboard")]]);
 const backup=l.backup,ba=dayAge(backup?.at);line(quality,"Local backup",ba===null?"unknown":ba>=30?"warn":"ok",ba===null?"Not recorded":ba+"d ago",backup?"Export requested "+time(backup.at)+"; verify download is stored safely.":"Export a JSON backup periodically and before major changes.",[["Backup",()=>go("data","backup")]]);
 summary.textContent=warnings===0?"No attention flags in available checks":warnings+" checks need review or verification";
 const dash=$("dashboardHealthOpen");if(dash)dash.textContent="Health Center"+(warnings?" · "+warnings:"");
}
async function inspectLedger(force){if(ledgerBusy)return;if(!window.MarketSharePoint?.isConnected()){ledgerError="Connect to Microsoft first.";draw();return}ledgerBusy=true;ledgerError="";draw();try{ledger=await window.MarketTransactionLedger.loadAll(force)}catch(e){ledgerError=e.message}finally{ledgerBusy=false;draw()}}
window.marketPortfolioHealth={recordImport,recordManual,recordBackup,importStatus,newest,dayAge,draw};
window.addEventListener("market-sp-connected",draw);window.addEventListener("market-sp-disconnected",()=>{ledger=null;ledgerError="";draw()});window.addEventListener("market-portfolio-restored",()=>{ledger=null;draw()});window.addEventListener("market-attribution-changed",draw);
document.querySelector('[data-tab="health-center"]')?.addEventListener("click",()=>{draw();if(!ledger&&window.MarketSharePoint?.isConnected())void inspectLedger(false)});
$("dashboardHealthOpen")?.addEventListener("click",()=>{tab("health-center");draw();if(!ledger&&window.MarketSharePoint?.isConnected())void inspectLedger(false)});
setInterval(()=>{if(!root.contains(document.activeElement)||!document.activeElement?.closest(".health-actions"))draw()},15000);setTimeout(draw,1000);
})();
