/* Account configuration and user-approved supplemental holdings; no brokerage snapshots, balances or credentials. */
(function mount(accountKey){
 "use strict";
 const host=document.getElementById("accounts"),sp=document.getElementById("sharepoint-connection");
 if(!host||!sp)return;
 const marker="settings:account-configuration-seed",status=document.createElement("p"),spStatus=document.createElement("p"),seed=document.createElement("button");
 status.className=spStatus.className="muted";status.setAttribute("role","status");spStatus.setAttribute("role","status");
 status.style.margin="0 0 12px";host.prepend(status);
 seed.className="btn secondary";seed.type="button";seed.textContent="Initialize account configuration from this computer";seed.hidden=true;seed.title="One-time migration. Use only on the original computer with your customized account names. Never replaces an existing initialized configuration.";
 const card=sp.firstElementChild,conflictPanel=document.createElement("div"),retryButton=document.createElement("button");retryButton.type="button";retryButton.className="btn secondary";retryButton.textContent="Retry configuration sync";retryButton.onclick=()=>void sync();conflictPanel.hidden=true;card.append(spStatus,retryButton,conflictPanel,seed);
 let localReady=false,remote=new Map(),initialized=false,loaded=false,tail=Promise.resolve(),conflicts=new Set(),seeding=false,yearEndReplacing=false,syncFlight=null,lastSyncFinished=0,focusTimer=null;
 const stamp=()=>new Date().toISOString(),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const supplementalKey="settings:supplemental-holdings-v1",performanceReviewKey="settings:performance-reviews-v1",attributionKey="settings:security-attributions-v1";
 const healthKey=d=>"settings:health-import-v1:"+d.device+":"+d.broker+":"+d.mode;
 const isHealthKey=k=>typeof k==="string"&&/^settings:health-import-v1:[a-z0-9-]{8,64}:(fidelity|schwab|usbank|ibkr):(standard|trades)$/.test(k);
 function validHealth(d){return !!d&&d.kind==="health-import-v1"&&typeof d.device==="string"&&/^[a-z0-9-]{8,64}$/.test(d.device)&&["fidelity","schwab","usbank","ibkr"].includes(d.broker)&&["standard","trades"].includes(d.mode)&&(d.broker==="schwab"||d.mode==="standard")&&/^\d{4}-\d{2}-\d{2}$/.test(d.start)&&/^\d{4}-\d{2}-\d{2}$/.test(d.end)&&d.start<=d.end&&Number.isFinite(Date.parse(d.checkedAt))&&["rows","accounts","missing","extra","changed","held"].every(k=>Number.isSafeInteger(d[k])&&d[k]>=0);}
 function markHealthImport(d){if(!validHealth(d))return false;const k=healthKey(d);if(conflicts.has(k))return false;const previous=state.healthImportReceipts?.[k];if(previous&&previous.end>d.end)return false;if(!mark(k,"Preference",d))return false;(state.healthImportReceipts??={})[k]=d;return true;}
 function prepareHealth(){for(const [k,d] of Object.entries(state.healthImportReceipts||{})){if(!isHealthKey(k)||!validHealth(d)||healthKey(d)!==k||pending()[k]||remote.has(k)||bases()[k])continue;mark(k,"Preference",d);}}
 const attributionData=()=>JSON.parse(JSON.stringify(state.securityAttributions||{kind:"security-attributions-v1",records:[]}));
 const validAttributions=d=>window.marketAttribution?.validData(d)===true;
 function markAttributions(){const d=attributionData();return validAttributions(d)&&!conflicts.has(attributionKey)&&mark(attributionKey,"Preference",d);}
 function attributionStatus(){return conflicts.has(attributionKey)?"Security attribution conflict · resolve in SharePoint tab.":pending()[attributionKey]?"Attributions saved locally · SharePoint sync pending.":connected()&&remote.has(attributionKey)?"Security attributions synchronized to SharePoint.":"Attributions saved locally; connect to synchronize.";}
 function prepareAttributions(){const d=attributionData(),r=remote.get(attributionKey);if(!validAttributions(d)||pending()[attributionKey])return;if(r&&!bases()[attributionKey]&&d.records.length&&!same(d,r.data)){pending()[attributionKey]={type:"Preference",data:d,base:null};conflicts.add(attributionKey);}else if(!r&&d.records.length)markAttributions();}
 const yearEndKey=y=>"settings:year-end-positions-v1:"+y, isYearEndKey=k=>typeof k==="string"&&/^settings:year-end-positions-v1:\d{4}$/.test(k);
 const validYearEnd=d=>window.marketYearEnd?.valid(d)===true;
 function markYearEnd(y){const k=yearEndKey(y),d=state.yearEndPositions?.[y];return !conflicts.has(k)&&validYearEnd(d)&&mark(k,"Preference",JSON.parse(JSON.stringify(d)));}
 function yearEndStatus(y){const k=yearEndKey(y);return conflicts.has(k)?"Year-end baseline conflict · resolve in SharePoint tab":pending()[k]?"Saved locally · SharePoint sync pending":connected()&&remote.has(k)?"Year-end baseline synchronized to SharePoint":"Saved locally; connect to synchronize";}
 // Only an intact, never-confirmed local pending record can be replaced.
 function yearEndReplacementStatus(y){
  const k=yearEndKey(y),saved=state.yearEndPositions?.[y],p=pending()[k];
  if(!localReady)return {allowed:false,reason:"Wait for local portfolio data to load."};
  if(syncFlight||seeding||yearEndReplacing)return {allowed:false,reason:"Configuration sync or baseline save is in progress. Wait, then reopen this dialog."};
  if(conflicts.has(k)||remote.has(k)||Object.hasOwn(bases(),k)||p?.base!=null)return {allowed:false,reason:"A SharePoint baseline, previous sync or conflict is known. The existing baseline is protected."};
  if(!validYearEnd(saved)||!p||p.type!=="Preference"||p.base!==null||!validYearEnd(p.data)||!same(p.data,saved))return {allowed:false,reason:"No matching unsynchronized local capture was found. The baseline is protected."};
  return {allowed:true,reason:"Local baseline can be replaced. The existing pending upload will be replaced, not duplicated."};
 }
 async function replacePendingYearEnd(y,expectedCapturedAt,data){
  const w=window.marketYearEnd?.window?.(),k=yearEndKey(y),old=state.yearEndPositions?.[y],prior=pending()[k],check=yearEndReplacementStatus(y);
  if(!check.allowed)throw Error(check.reason);
  if(!w?.eligible||w.year!==y||filter!=="mine"||state.dashboardPrivacyHidden||!validYearEnd(data)||data.year!==y||data.referenceDate!==w.final||old.capturedAt!==expectedCapturedAt)throw Error("The capture window, portfolio scope or saved baseline changed. Reopen and review.");
  const next=JSON.parse(JSON.stringify(data)),queued={type:"Preference",data:JSON.parse(JSON.stringify(next)),base:null};
  yearEndReplacing=true;
  try{
   state.yearEndPositions={...state.yearEndPositions,[y]:next};pending()[k]=queued;
   try{await save()}catch(e){state.yearEndPositions={...state.yearEndPositions,[y]:old};pending()[k]=prior;throw Error("Local replacement was not saved; previous baseline retained. "+e.message);}
   return next;
  }finally{yearEndReplacing=false;}
 }
 // Explicit user-confirmed correction of an already synchronized baseline; ordinary sync remains insert-only.
 function yearEndRecaptureStatus(y){
  const k=yearEndKey(y),saved=state.yearEndPositions?.[y],r=remote.get(k);
  if(!localReady||!connected()||!initialized||!loaded)return {allowed:false,reason:"Connect SharePoint and wait for configuration synchronization, then reopen this dialog."};
  if(syncFlight||seeding||yearEndReplacing)return {allowed:false,reason:"Configuration synchronization or baseline save is in progress. Wait, then reopen."};
  if(conflicts.has(k)||pending()[k]||!r||!r.etag||r.etag==="*"||bases()[k]!==r.etag||!validYearEnd(saved)||!same(saved,r.data))return {allowed:false,reason:"A matching, confirmed SharePoint baseline is required. Review the synchronization status first."};
  return {allowed:true,reason:"Synchronized baseline confirmed. You can deliberately recapture it within the year-end window.",revision:r.revision};
 }
 async function recaptureSyncedYearEnd(y,expectedCapturedAt,data){
  const k=yearEndKey(y),w=window.marketYearEnd?.window?.(),check=yearEndRecaptureStatus(y),old=state.yearEndPositions?.[y],prior=remote.get(k);
  if(!check.allowed)throw Error(check.reason);
  if(!w?.eligible||w.year!==y||filter!=="mine"||state.dashboardPrivacyHidden||!validYearEnd(data)||data.year!==y||data.referenceDate!==w.final||old.capturedAt!==expectedCapturedAt)throw Error("The capture window, portfolio scope or saved baseline changed. Reopen and review.");
  const next=JSON.parse(JSON.stringify(data));let attempted=false,verified=false;
  yearEndReplacing=true;
  try{
   await window.MarketSharePoint.configurations(async api=>{
    const items=await api.read(),fresh=parse(items),r=fresh.get(k),current=window.marketYearEnd?.window?.();
    if(!current?.eligible||current.year!==y||filter!=="mine"||state.dashboardPrivacyHidden||!connected()||pending()[k]||!same(state.yearEndPositions?.[y],old))throw Error("The capture window or local baseline changed; nothing written.");
    if(fresh.get(marker)?.data.status!=="complete"||!r||r.id!==prior.id||r.etag!==prior.etag||r.revision!==prior.revision||!same(r.data,old))throw Error("SharePoint baseline changed since review. Nothing written. Synchronize and reopen.");
    const f=fields(k,"Preference",next,r.revision+1);
    f.Description="User-confirmed year-end position baseline; recaptured from "+old.capturedAt;
    attempted=true;await api.patch(r.id,r.etag,f);
    const after=await api.read(),v=parse(after).get(k);
    if(!v||v.id!==r.id||!v.etag||v.etag==="*"||v.revision!==r.revision+1||!same(v.data,next))throw Error("Replacement readback did not match.");
    verified=true;setRemote(after);state.yearEndPositions={...state.yearEndPositions,[y]:next};bases()[k]=v.etag;
    await save();return v;
   });
   message(describe());return {data:next,revision:remote.get(k).revision};
  }catch(e){
   if(verified)throw Error("SharePoint replacement verified, but local save or refresh failed. Retry configuration sync to retrieve it. "+e.message);
   if(attempted)throw Error("SharePoint replacement not verified. Retry configuration sync and inspect the saved capture before trying again. "+e.message);
   throw e;
  }finally{yearEndReplacing=false;}
 }
 function prepareYearEnd(){for(const [y,d] of Object.entries(state.yearEndPositions||{})){const k=yearEndKey(y),r=remote.get(k);if(!validYearEnd(d)||pending()[k])continue;if(r&&!bases()[k]&&!same(d,r.data)){pending()[k]={type:"Preference",data:d,base:null};conflicts.add(k);}else if(!r)markYearEnd(Number(y));}}
 const reviewData=()=>JSON.parse(JSON.stringify(state.performanceReviews||{kind:"performance-reviews-v1",records:[]}));
 const validReviews=d=>window.marketPerformance?.validReviews(d)===true;
 function markPerformanceReviews(){return !conflicts.has(performanceReviewKey)&&mark(performanceReviewKey,"Preference",reviewData());}
 function performanceReviewStatus(){return conflicts.has(performanceReviewKey)?"Performance review conflict · resolve in SharePoint tab.":pending()[performanceReviewKey]?"Performance reviews saved locally · SharePoint sync pending.":connected()&&remote.has(performanceReviewKey)?"Performance reviews synchronized to SharePoint.":"Performance reviews saved locally; synchronize when connected.";}
 function prepareReviews(){const d=reviewData(),r=remote.get(performanceReviewKey);if(pending()[performanceReviewKey])return;if(r&&!bases()[performanceReviewKey]&&d.records.length&&!same(d,r.data)){pending()[performanceReviewKey]={type:"Preference",data:d,base:null};conflicts.add(performanceReviewKey);}else if(!r&&d.records.length)markPerformanceReviews();}

 const supplementalData=()=>({records:JSON.parse(JSON.stringify(state.supplementalHoldings||[]))});
 const validSupplemental=d=>window.marketSupplemental?.validData(d)===true;
 function markSupplemental(){return !conflicts.has(supplementalKey)&&mark(supplementalKey,"Preference",supplementalData());}
 function supplementalStatus(){return conflicts.has(supplementalKey)?"Supplemental holdings conflict · resolve in SharePoint tab.":pending()[supplementalKey]?"Supplemental holdings saved locally · SharePoint sync pending.":connected()&&remote.has(supplementalKey)?"Supplemental holdings synchronized to SharePoint.":"Supplemental holdings saved locally; synchronize when connected.";}
 function supplementalMessage(){window.dispatchEvent(new Event("market-supplemental-sync"));}
 const holdingsKey="settings:holdings-views-v1",focusKey="settings:focus-accounts-v1",watchKey="settings:watchlists-v1",defaultGroups=()=>[{id:"focus",name:"Focus",symbols:[]}];
 const watchData=()=>({groups:JSON.parse(JSON.stringify(state.focusGroups||defaultGroups())),columns:Array.isArray(state.watchlistColumns)?[...state.watchlistColumns]:null});
 const meaningful=d=>d.groups.some(g=>g.symbols.length||g.name!=="Focus")||d.groups.length!==1||d.columns!==null;
 const watchStatus=document.getElementById("fw-sync-status"),watchLocal=document.getElementById("fw-sync-local"),watchCloud=document.getElementById("fw-sync-cloud"),watchRetry=document.getElementById("fw-sync-retry");
 function watchMessage(s){if(watchStatus)watchStatus.textContent=s;if(watchLocal)watchLocal.hidden=!conflicts.has(watchKey);if(watchCloud)watchCloud.hidden=!conflicts.has(watchKey);}
 function watchDescribe(){if(conflicts.has(watchKey))return "Watchlist conflict · choose which version to retain. Neither version was overwritten.";if(pending()[watchKey])return "Watchlists saved locally · SharePoint sync pending.";if(remote.has(watchKey))return "Watchlists synchronized to SharePoint.";return "Watchlists ready · changes automatically synchronize.";}
 function applyWatch(d){state.focusGroups=JSON.parse(JSON.stringify(d.groups));if(d.columns===null)delete state.watchlistColumns;else state.watchlistColumns=[...d.columns];}
 function markWatchlist(){const data=watchData();if(!validWatch(data))throw Error("Invalid watchlist configuration.");if(conflicts.has(watchKey))throw Error("Resolve the watchlist sync conflict before editing.");return mark(watchKey,"Preference",data);}
 function validWatch(d){return !!d&&Array.isArray(d.groups)&&d.groups.length>0&&new Set(d.groups.map(g=>g?.id)).size===d.groups.length&&d.groups.every(g=>g&&typeof g.id==="string"&&g.id.length>0&&typeof g.name==="string"&&g.name.trim().length>0&&Array.isArray(g.symbols)&&new Set(g.symbols).size===g.symbols.length&&g.symbols.every(s=>typeof s==="string"&&/^[A-Z][A-Z0-9.-]{0,14}(?::[A-Z0-9]{4})?$/.test(s)))&&(d.columns===null||Array.isArray(d.columns)&&d.columns.every(s=>["symbol","last","prior","change","pct","volume","open","high","low","range","yield","source","time"].includes(s)));}
 function holdingsData(){return JSON.parse(JSON.stringify(holdingProfiles()))}
 function markHoldings(){return !conflicts.has(holdingsKey)&&mark(holdingsKey,"Preference",holdingsData())}
 function prepareHoldings(){const d=state.holdingsProfiles,r=remote.get(holdingsKey),p=pending(),b=bases();if(p[holdingsKey])return;if(r){if(!b[holdingsKey]&&d&&validHoldingProfiles(d)&&!same(d,r.data)){p[holdingsKey]={type:"Preference",data:holdingsData(),base:null};conflicts.add(holdingsKey);}}else if(d&&validHoldingProfiles(d))p[holdingsKey]={type:"Preference",data:holdingsData(),base:b[holdingsKey]??null};}
 function prepareWatch(){
  const local=watchData(),r=remote.get(watchKey),p=pending(),b=bases();
  if(p[watchKey])return;
  if(r){
   if(!b[watchKey]&&meaningful(local)&&!same(local,r.data)){p[watchKey]={type:"Preference",data:local,base:null};conflicts.add(watchKey);}
  }else if(meaningful(local)){p[watchKey]={type:"Preference",data:local,base:b[watchKey]??null};}
 }

 const focusData=()=>({keys:[...(state.fab6Keys||[])],sort:state.fab6Sort||"impact"});
 function validFocus(d){return !!d&&Array.isArray(d.keys)&&d.keys.length<=6&&new Set(d.keys).size===d.keys.length&&d.keys.every(k=>typeof k==="string"&&k.length>0&&k.length<=500)&&["impact","value-desc","value-asc","day-desc","day-asc"].includes(d.sort);}
 function applyFocus(d){state.fab6Keys=[...d.keys];state.fab6Sort=d.sort;}
 function prepareFocus(){const d=focusData(),r=remote.get(focusKey),p=pending(),b=bases();if(p[focusKey])return;if(r){if(!b[focusKey]&&d.keys.length&&!same(d,r.data)){p[focusKey]={type:"Preference",data:d,base:null};conflicts.add(focusKey);}}else if(d.keys.length||d.sort!=="impact")p[focusKey]={type:"Preference",data:d,base:b[focusKey]??null};}
 function markFocus(){const d=focusData();return validFocus(d)&&!conflicts.has(focusKey)&&mark(focusKey,"Preference",d);}
 function focusMessage(){window.dispatchEvent(new Event("market-fab6-sync"));}
 const pending=()=>state.configSyncPending??={};
 const bases=()=>state.configSyncBases??={};
 const connected=()=>window.MarketSharePoint?.isConnected();
 function message(s){status.textContent=spStatus.textContent=s;drawConflicts();supplementalMessage();window.marketHoldingConflictRender?.();window.dispatchEvent(new Event("market-attribution-changed"));}
 function describe(){const n=Object.keys(pending()).length;return n?"Configuration: "+n+" local change(s) not synchronized"+(conflicts.size?" · "+conflicts.size+" conflict(s); review the choices in SharePoint tab.":"."):"Account configuration synced to SharePoint.";}
 function conflictName(k,p,r){if(isHealthKey(k))return "Transaction import receipt · "+(p?.data.broker||r?.data.broker);if(isYearEndKey(k))return "Year-end position baseline "+k.slice(-4);if(k===attributionKey)return "Security attribution associations";if(k===performanceReviewKey)return "Performance activity reviews";if(k===supplementalKey)return "Supplemental holdings";if(k===watchKey)return "Watchlists";if(k===holdingsKey)return "Holdings views";if(k===focusKey)return "Fab 6 selections";if(p?.type==="Owner")return "Owner: "+(r?.data.name||p.data.name);if(p?.type==="Account")return "Account: "+(r?.data.nickname||p.data.nickname);return "Configuration";}
 function summary(k,d){if(!d)return "No saved record";if(isHealthKey(k))return d.start+" to "+d.end+" · "+d.mode+" · checked "+d.checkedAt;if(isYearEndKey(k))return d.referenceDate+" · "+d.records.length+" positions · captured "+d.capturedAt;if(k===attributionKey)return d.records.filter(a=>a.active).length+" active security associations";if(k===performanceReviewKey)return d.records.filter(r=>r.mode!=="reset").length+" active activity reviews";if(k===supplementalKey)return d.records.map(r=>r.symbol+" ("+r.quantity+" shares)").join(", ")||"No supplemental holdings";if(k===holdingsKey)return d.layout+" · "+d.table.views.length+" table / "+d.list.views.length+" list views";if(k===watchKey)return d.groups.length+" groups, "+new Set(d.groups.flatMap(g=>g.symbols)).size+" securities";if(k===focusKey)return d.keys.length+" selected accounts, sort: "+d.sort;if("nickname" in d)return d.nickname+" · "+d.accountType+" · "+(state.owners.find(o=>o.id===d.ownerId)?.name||"owner not yet loaded");if("name" in d)return d.name+(d.primary?" · primary":" · secondary");return "Saved configuration";}
 function drawConflicts(){conflictPanel.replaceChildren();conflictPanel.hidden=!localReady||!conflicts.size;if(conflictPanel.hidden)return;const heading=document.createElement("h3");heading.textContent="Configuration conflicts — neither version overwritten";conflictPanel.append(heading);for(const k of conflicts){const p=pending()[k],r=remote.get(k);if(!p)continue;const row=document.createElement("div");row.className="note";row.style.margin="8px 0";const label=document.createElement("strong");label.textContent=conflictName(k,p,r);const detail=document.createElement("p");detail.textContent="This device: "+summary(k,p.data)+" | SharePoint: "+summary(k,r?.data);row.append(label,detail);for(const cloud of (isYearEndKey(k)&&r?[true]:[true,false])){const b=document.createElement("button");b.type="button";b.className="btn secondary";b.style.marginRight="8px";b.textContent=cloud?"Use SharePoint version":"Keep this device version";b.disabled=cloud&&!r;b.onclick=async()=>{if(!connected()||!confirm(cloud?"Use the saved SharePoint configuration for this item? This discards only the conflicting local setting.":"Replace this SharePoint configuration with the displayed local setting?"))return;b.disabled=true;try{if(syncFlight)await syncFlight;const latest=remote.get(k),local=pending()[k];if(!conflicts.has(k)||!local||local!==p||latest?.etag!==r?.etag){message(describe());return;}if(cloud){if(!latest)return;delete pending()[k];conflicts.delete(k);bases()[k]=latest.etag;apply();}else mark(k,local.type,local.data);await save();await sync();}catch(e){message("Configuration recovery: "+e.message);}finally{b.disabled=false;}};row.append(b);}conflictPanel.append(row);}}

 const ownerData=o=>({id:o.id,name:o.name,primary:!!o.primary});
 const accountData=a=>({nickname:a.name,ownerId:a.ownerId,accountType:a.type});
 function valid(type,d){
  if(!d||typeof d!=="object")return false;
  if(type==="Owner")return typeof d.id==="string"&&d.id.length>0&&typeof d.name==="string"&&!!d.name.trim()&&typeof d.primary==="boolean";
  if(type==="Account")return typeof d.nickname==="string"&&!!d.nickname.trim()&&typeof d.ownerId==="string"&&!!d.ownerId&&typeof d.accountType==="string"&&!!d.accountType;
  return type==="Preference"&&(validHealth(d)||validYearEnd(d)||validReviews(d)||validAttributions(d)||validWatch(d)||validFocus(d)||validSupplemental(d)||validHoldingProfiles(d)||typeof d.seedId==="string"&&["initializing","complete"].includes(d.status));
 }
 function parse(items){
  const out=new Map();
  for(const i of items){const f=i.fields||{},k=f.ConfigKey,t=f.ConfigType;
   if(k!==marker&&!isHealthKey(k)&&!isYearEndKey(k)&&k!==performanceReviewKey&&k!==attributionKey&&k!==watchKey&&k!==focusKey&&k!==supplementalKey&&k!==holdingsKey&&t!=="Account"&&t!=="Owner")continue;
   if(typeof k!=="string"||!k||out.has(k)||Number(f.SchemaVersion)!==1||!Number.isInteger(Number(f.Revision))||Number(f.Revision)<1)throw Error("Invalid or duplicate account configuration record.");
   let data;try{data=JSON.parse(f.ConfigData)}catch(e){throw Error("Invalid configuration JSON.");}
   if(!(isHealthKey(k)?t==="Preference"&&validHealth(data)&&k===healthKey(data):isYearEndKey(k)?t==="Preference"&&validYearEnd(data)&&k===yearEndKey(data.year):k===performanceReviewKey?t==="Preference"&&validReviews(data):k===attributionKey?t==="Preference"&&validAttributions(data):k===supplementalKey?t==="Preference"&&validSupplemental(data):k===holdingsKey?t==="Preference"&&validHoldingProfiles(data):k===watchKey?t==="Preference"&&validWatch(data):k===focusKey?t==="Preference"&&validFocus(data):valid(t,data))||(k===marker&&t!=="Preference")||(t==="Owner"&&k!=="owner:"+data.id)||(t==="Account"&&!k.startsWith("account:")))throw Error("Invalid account configuration content.");
   out.set(k,{id:i.id,etag:i.eTag||i["@odata.etag"]||null,type:t,data,revision:Number(f.Revision)});
  }
  return out;
 }
 function fields(k,t,d,revision){return {Title:k,ConfigKey:k,ConfigType:t,ConfigData:JSON.stringify(d),SchemaVersion:1,Revision:revision,LastSyncedAt:stamp(),Description:isHealthKey(k)?"Brokerage transaction import receipt; no security or account details":isYearEndKey(k)?"User-confirmed year-end position baseline":k===performanceReviewKey?"User-verified security performance activity reviews":k===attributionKey?"User-verified distribution description associations":k===supplementalKey?"User-approved supplemental holdings":k===focusKey?"Fab 6 account selections and sort":k===holdingsKey?"Holdings named views and layout":k===watchKey?"Watchlist groups and display preferences":t==="Account"?"Account reporting configuration":t==="Owner"?"Owner reporting group":"Initial configuration migration"};}
 function apply(){
  if(!initialized||!localReady)return;
  const p=pending(),b=bases();
  for(const [k,r] of remote){
   if(k===marker||Object.hasOwn(p,k))continue;
   if(isHealthKey(k)){(state.healthImportReceipts??={})[k]=JSON.parse(JSON.stringify(r.data));b[k]=r.etag;continue;}
   if(isYearEndKey(k)){(state.yearEndPositions??={})[r.data.year]=JSON.parse(JSON.stringify(r.data));b[k]=r.etag;continue;}
   if(k===attributionKey){state.securityAttributions=JSON.parse(JSON.stringify(r.data));b[k]=r.etag;continue;}
   if(k===performanceReviewKey){state.performanceReviews=JSON.parse(JSON.stringify(r.data));b[k]=r.etag;continue;}
   if(k===supplementalKey){state.supplementalHoldings=JSON.parse(JSON.stringify(r.data.records));b[k]=r.etag;continue;}
   if(k===holdingsKey){state.holdingsProfiles=JSON.parse(JSON.stringify(r.data));b[k]=r.etag;continue;}
   if(k===watchKey){applyWatch(r.data);b[k]=r.etag;continue;}
   if(k===focusKey){applyFocus(r.data);b[k]=r.etag;continue;}
   if(r.type==="Owner"){const d=r.data,o=state.owners.find(x=>x.id===d.id);if(o)Object.assign(o,d);else state.owners.push({...d});b[k]=r.etag;}
  }
  for(const a of state.accounts){const k=accountKey(a),r=remote.get(k);if(!r||r.type!=="Account"||Object.hasOwn(p,k)||!state.owners.some(o=>o.id===r.data.ownerId))continue;
   Object.assign(a,{name:r.data.nickname,ownerId:r.data.ownerId,type:r.data.accountType});b[k]=r.etag;
  }
 }
 function setRemote(items){remote=parse(items);const m=remote.get(marker);initialized=m?.data.status==="complete";loaded=true;seed.hidden=initialized||(!m&&items.length>0)||(m?.data.status==="initializing"&&m.data.seedId!==state.configSyncSeedId);if(!initialized){message(seed.hidden?"Configuration initialization is incomplete or the list contains existing records. Use the original migration computer; no records were applied.":"Account configuration not initialized. On your original computer, use the one-time initialization in SharePoint.");}}
 function mark(k,type,data){
  if(!k||!valid(type,data))return false;
  const p=pending(),r=remote.get(k),prior=p[k];const base=conflicts.has(k)?r?.etag??null:prior?prior.base:loaded&&initialized?r?.etag??null:bases()[k]??null;
  p[k]={type,data:{...data},base};conflicts.delete(k);return true;
 }
 function markAccount(a){return mark(accountKey(a),"Account",accountData(a));}
 function markOwner(o){return mark("owner:"+o.id,"Owner",ownerData(o));}
 async function refreshAndFlush(){
  if(!localReady||!connected())return false;
  let writes=0;conflicts.clear();
  await window.MarketSharePoint.configurations(async api=>{
   setRemote(await api.read());if(!initialized)return;
   prepareWatch();prepareFocus();prepareHoldings();prepareReviews();prepareYearEnd();prepareAttributions();prepareHealth();
   if(!pending()[supplementalKey]&&!remote.has(supplementalKey)&&supplementalData().records.length)markSupplemental();
   for(const [k,p] of Object.entries(pending())){
    if(!valid(p.type,p.data))throw Error("Invalid pending configuration.");
    const r=remote.get(k);
    if(r&&r.type===p.type&&same(r.data,p.data)){if(pending()[k]===p)delete pending()[k];continue;}
    // Baselines are insert-only. A different remote version is a conflict even with a valid ETag.
    if(isYearEndKey(k)&&r){conflicts.add(k);continue;}
    if(r&&(!p.base||!r.etag||p.base!==r.etag||r.type!==p.type)||!r&&p.base){conflicts.add(k);continue;}
    if(r)await api.patch(r.id,r.etag,fields(k,p.type,p.data,r.revision+1));else await api.insert(fields(k,p.type,p.data,1));
    writes++;
   }
   setRemote(await api.read());
   for(const [k,p] of Object.entries(pending())){const r=remote.get(k);if(r&&r.type===p.type&&same(r.data,p.data))delete pending()[k];}
   apply();
  });
  if(initialized){await save();message(describe());watchMessage(watchDescribe());focusMessage();supplementalMessage();}else watchMessage("Watchlists saved locally · initialize account configuration in SharePoint first.");
  if(writes&&!Object.keys(pending()).length)toast("Account configuration saved to SharePoint");
  return initialized&&!Object.keys(pending()).length;
 }
 function enqueue(work){const next=tail.then(work,work);tail=next.catch(()=>{});return next;}
 function sync(){if(yearEndReplacing)return Promise.resolve(false);if(syncFlight)return syncFlight;syncFlight=enqueue(async()=>{if(!localReady||!connected()){message("Account configuration saved locally only · connect to Microsoft to synchronize.");watchMessage("Watchlists saved locally · connect Microsoft to synchronize.");return false;}message("Synchronizing account configuration…");watchMessage("Synchronizing watchlists…");try{return await refreshAndFlush()}catch(e){message("Configuration not synchronized: "+e.message);watchMessage("Watchlists retained locally · "+e.message);if(/Another SharePoint operation|Restoring Microsoft session/.test(e.message)&&!focusTimer){focusTimer=setTimeout(()=>{focusTimer=null;if(localReady&&connected())void sync();},3000);}return false;}}).finally(()=>{syncFlight=null;lastSyncFinished=Date.now();});return syncFlight;}
 async function edited(){const ok=await sync();if(!ok)toast("Configuration saved locally only — see sync status");else toast("Account configuration saved to SharePoint");}
 async function initialize(){
  if(seeding||!localReady||!connected())return;
  if(!state.accounts.some(a=>accountKey(a))){alert("Refresh your brokerage accounts on the original computer before initializing.");return;}
  if(!confirm("Initialize SharePoint with the account nicknames, owner groups and account types on THIS computer? Use only your original customized computer. No holdings, balances or credentials will be uploaded."))return;
  seeding=true;seed.disabled=true;message("Initializing account configuration…");
  try{
   await enqueue(async()=>{
    state.configSyncSeedId??=crypto.randomUUID();await save();
    const records=[...state.owners.map(o=>["owner:"+o.id,"Owner",ownerData(o)]),...state.accounts.filter(a=>accountKey(a)).map(a=>[accountKey(a),"Account",accountData(a)])];
    if(new Set(records.map(r=>r[0])).size!==records.length||records.some(([,t,d])=>!valid(t,d)))throw Error("Duplicate or invalid local account configuration.");
    await window.MarketSharePoint.configurations(async api=>{
     let items=await api.read();setRemote(items);let m=remote.get(marker);
     if(initialized)throw Error("Configuration is already initialized; no migration was performed.");
     if(!m){if(items.length)throw Error("List is not empty; refusing to initialize.");await api.insert(fields(marker,"Preference",{seedId:state.configSyncSeedId,status:"initializing"},1));setRemote(await api.read());m=remote.get(marker);}
     if(m?.data.seedId!==state.configSyncSeedId||m.data.status!=="initializing")throw Error("Initialization belongs to a different computer.");
     for(const [k,t,d] of records){const r=remote.get(k);if(r){if(r.type!==t||!same(r.data,d))throw Error("Existing migration record differs; no overwrite performed.");continue;}await api.insert(fields(k,t,d,1));}
     await api.patch(m.id,m.etag,fields(marker,"Preference",{seedId:state.configSyncSeedId,status:"complete"},m.revision+1));setRemote(await api.read());
     for(const [k,p] of Object.entries(pending()))if(remote.has(k)&&same(remote.get(k).data,p.data))delete pending()[k];
     apply();
    });await save();message(describe());toast("Account configuration initialized in SharePoint");
   });
  }catch(e){message("Initialization stopped: "+e.message+" Retry only on the original computer.");}
  finally{seeding=false;seed.disabled=false;}
 }
 seed.onclick=()=>void initialize();
 window.addEventListener("market-sp-connected",()=>{if(localReady)void sync();});
 window.addEventListener("market-sp-disconnected",()=>{initialized=false;loaded=false;remote.clear();conflicts.clear();if(focusTimer){clearTimeout(focusTimer);focusTimer=null;}seed.hidden=true;message("Configuration: Microsoft disconnected. Local configuration retained.");watchMessage("Watchlists retained locally · Microsoft disconnected.");});
 if(watchRetry)watchRetry.onclick=()=>void sync();
 if(watchLocal)watchLocal.onclick=()=>{if(!conflicts.has(watchKey)||!confirm("Replace the cloud watchlist with this device's watchlist?"))return;mark(watchKey,"Preference",watchData());void save().then(sync).catch(e=>watchMessage(e.message));};
 if(watchCloud)watchCloud.onclick=()=>{const r=remote.get(watchKey);if(!r||!conflicts.has(watchKey)||!confirm("Discard this device's conflicting watchlist and use the SharePoint version?"))return;delete pending()[watchKey];conflicts.delete(watchKey);applyWatch(r.data);bases()[watchKey]=r.etag;void save().then(sync).catch(e=>watchMessage(e.message));};
 window.addEventListener("focus",()=>{if(localReady&&connected()&&!syncFlight&&!conflicts.size&&!focusTimer&&Date.now()-lastSyncFinished>30000)void sync();});
 window.addEventListener("market-portfolio-restored",()=>{if(localReady&&connected())void sync();});
 async function resolveHoldings(useCloud){
 if(!connected())throw Error("Connect to Microsoft first.");
 const p=pending()[holdingsKey],r=remote.get(holdingsKey);
 if(!conflicts.has(holdingsKey)||!p)throw Error("No outstanding holdings view conflict.");
 if(useCloud&&!r)throw Error("No SharePoint version exists.");
 if(syncFlight)await syncFlight;
 const latest=remote.get(holdingsKey),local=pending()[holdingsKey];
 if(!conflicts.has(holdingsKey)||local!==p||latest?.etag!==r?.etag)throw Error("The configuration changed. Review the latest versions and try again.");
 if(useCloud){delete pending()[holdingsKey];conflicts.delete(holdingsKey);bases()[holdingsKey]=latest.etag;apply();}
 else if(!mark(holdingsKey,local.type,local.data))throw Error("Could not queue this device's version.");
 await save();await sync();window.marketHoldingConflictRender?.();
 return !conflicts.has(holdingsKey)&&!pending()[holdingsKey];
}
function holdingsConflictInfo(){const p=pending()[holdingsKey],r=remote.get(holdingsKey);return {conflict:conflicts.has(holdingsKey),pending:!!p,cloud:!!r,localSummary:summary(holdingsKey,p?.data),cloudSummary:summary(holdingsKey,r?.data)};}
window.marketConfigSync={markHealthImport,healthStatus:()=>({initialized,loaded,pending:Object.keys(pending()).length,conflicts:conflicts.size,healthPending:Object.keys(pending()).filter(isHealthKey).length,status:spStatus.textContent}),syncHealth:sync,markAttributions,attributionStatus,attributionConflict:()=>conflicts.has(attributionKey),syncAttributions:sync,markYearEnd,yearEndStatus,yearEndReplacementStatus,replacePendingYearEnd,yearEndRecaptureStatus,recaptureSyncedYearEnd,yearEndConflict:y=>conflicts.has(yearEndKey(y)),syncYearEnd:sync,markPerformanceReviews,performanceReviewStatus,performanceReviewConflict:()=>conflicts.has(performanceReviewKey),syncPerformanceReviews:sync,resolveHoldings,holdingsConflictInfo,markHoldings,holdingsConflict:()=>conflicts.has(holdingsKey),syncHoldings:sync,focusAccountKey:accountKey,markSupplemental,supplementalStatus,supplementalConflict:()=>conflicts.has(supplementalKey),syncSupplemental:sync,markFocus,focusConflict:()=>conflicts.has(focusKey),focusStatus:()=>conflicts.has(focusKey)?"Focus account conflict":pending()[focusKey]?"Focus selections saved locally · sync pending":connected()&&remote.has(focusKey)?"Focus selections synced to SharePoint":"Focus selections synchronize when connected",resolveFocus(useCloud){if(!conflicts.has(focusKey))return;const r=remote.get(focusKey);if(useCloud){if(!r)return;delete pending()[focusKey];conflicts.delete(focusKey);applyFocus(r.data);bases()[focusKey]=r.etag;}else mark(focusKey,"Preference",focusData());return save().then(sync);},syncFocus:sync,localReady(){localReady=true;if(connected())void sync();else{message("Configuration: connect to Microsoft to synchronize account labels and owners.");watchMessage("Watchlists saved locally · connect Microsoft to synchronize.");}},beforeSave:apply,markAccount,markOwner,markWatchlist,edited,syncWatchlist:sync,watchlistConflict:()=>conflicts.has(watchKey)};
})(function accountKey(a){
 const p=a.connected;if(!p)return null;
 const broker=String(p.brokerKey||a.broker||"").toLowerCase().replace(/[^a-z0-9]/g,"");
 const id=p.provider==="schwab"?p.providerKey:p.provider==="snaptrade"?(p.providerAccountId||String(a.id).replace(/^snaptrade:/,"")):null;
 return broker&&id?"account:"+broker+":"+encodeURIComponent(String(id)):null;
});
