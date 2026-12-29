/* Manual, insert-only SharePoint sync. Never sends credentials or raw brokerage records. */
(()=>{
"use strict";
const host=document.getElementById("sharepoint-connection");if(!host||!window.MarketSharePoint)return;
const box=document.createElement("div");box.className="card";box.innerHTML='<h2>Ticker note synchronization</h2><p class="muted" id="spTickerNoteStatus" role="status" aria-live="polite">Waiting for local data.</p><button type="button" id="spTickerNoteRetry" class="btn secondary">Sync ticker notes now</button><hr><h2>Manual record synchronization</h2><p>Only selected data is transferred. Review the destination list permissions first. Existing records are never overwritten; differences are reported for review. Local deletions do not delete cloud records.</p><label><input style="width:auto" type="checkbox" id="spResearch"> Research threads and messages (including manually entered text)</label><label><input style="width:auto" type="checkbox" id="spCheckpoints"> My Portfolio checkpoint summaries (financial values; no account detail)</label><label><input style="width:auto" type="checkbox" id="spPrompts" checked> Reusable prompts</label><div class="actions"><button class="btn" id="spUpload">Review and upload missing records</button><button class="btn secondary" id="spDownload">Review and retrieve missing records</button></div><pre id="spSyncStatus" style="white-space:pre-wrap;overflow-wrap:anywhere" role="status">No synchronization performed.</pre><hr><h3>Reusable prompt library</h3><select id="spPromptSelect"><option value="">New prompt</option></select><label>Title<input id="spPromptTitle" maxlength="200"></label><label>Topic<select id="spPromptTopic"><option>security</option><option>portfolio</option><option>market</option></select></label><label>Prompt text<textarea id="spPromptText" maxlength="12000"></textarea></label><button class="btn secondary" id="spPromptSave">Save new prompt locally</button><p class="muted">Editing creates a new version with a new ID. Use the sidebar prompt selector to apply a saved prompt. Existing remote versions remain unchanged.</p>';host.append(box);
const $=id=>document.getElementById(id),report=s=>$("spSyncStatus").textContent=s,stamp=()=>new Date().toISOString(),id=()=>crypto.randomUUID();
const T="Market_AI_Threads",M="Market_AI_Messages",C="Market_Checkpoints",P="Market_AI_Prompts";
const keys={[T]:"ThreadId",[M]:"MessageId",[C]:"CheckpointId",[P]:"PromptId"};
const date=x=>x&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
const str=(x,n=255)=>String(x??"").slice(0,n);
const num=x=>x!==null&&x!==undefined&&x!==""&&Number.isFinite(Number(x))?Number(x):null;
const valid=x=>typeof x==="string"&&x.length>0&&x.length<=255;
const clean=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==null&&v!==undefined));
const threadFields=t=>clean({Title:str(t.title),ThreadId:t.threadId,TopicType:t.topicType,TopicKey:str(t.topicKey),OwnerScope:"mine",CreatedAt:date(t.createdAt),UpdatedAt:date(t.updatedAt),LastModel:str(t.lastUsedModel),Tier:["free","paid","local"].includes(t.tierPreference)?t.tierPreference:"local",MessageCount:(t.messages||[]).length,ForkedFrom:str(t.forkedFrom),IsDefault:!t.forkedFrom,IsArchived:!!t.archived,IsPinned:!!t.pinned,IsDeleted:false,Revision:t.revision||1,SchemaVersion:1});
const messageFields=(t,m,i)=>clean({Title:str(m.role==="note"?"Research note":m.role==="assistant"?"Recorded response":"Research question"),MessageId:m.messageId,ThreadId:t.threadId,MessageRole:m.role,MessageText:String(m.content??""),SequenceNo:i+1,CreatedAt:date(m.createdAt),UpdatedAt:date(m.updatedAt||m.createdAt),Model:str(m.model),Tier:["free","paid","local"].includes(m.tier)?m.tier:"local",MessageStatus:["complete","manual","saved_not_sent","error","cancelled"].includes(m.status)?m.status:m.role==="note"?"manual":"saved_not_sent",ContextScope:m.role==="note"?"local_only":"public_market_only",IncludedPosition:false,SourceReference:str(m.source,60000),SourceDate:date(m.sourceDate),Revision:m.revision||1,IsDeleted:false});
const checkpointFields=s=>clean({Title:"My Portfolio checkpoint "+str(s.capturedAt||s.date,10),CheckpointId:s.id,CheckpointType:s.type==="daily"?"daily":s.type==="monthly"?"monthly":"extra",DateKey:window.marketCheckpointPerformance?.dateKey(s.capturedAt||s.date),WeekKey:window.marketCheckpointPerformance?.weekKey(window.marketCheckpointPerformance.dateKey(s.capturedAt||s.date)),MonthKey:str(s.monthKey||(s.capturedAt||s.date||"").slice(0,7)),PortfolioGroup:"mine",CapturedAt:date(s.capturedAt||s.date),ReportedValue:num(s.reportedValue??s.total),EstimatedValue:num(s.estimatedValue),MarketAdjustment:num(s.marketAdjustment),CashValue:num(s.cash),UnrealizedPnL:num(s.estimatedPnl??s.pnl),EstimatedAnnualDividends:num(s.income),CoveragePercent:num(s.coveragePercent),CurrencyCode:"USD",Revision:1,SchemaVersion:1,IsDeleted:false});
const promptFields=p=>clean({Title:str(p.title),PromptId:p.promptId,TopicType:p.topicType,Category:"Custom",PromptText:str(p.text,12000),IsDefault:false,IsActive:!p.inactive,IsPinned:false,SortOrder:0,CreatedAt:date(p.createdAt),UpdatedAt:date(p.updatedAt),Revision:1});
window.marketCheckpointFields=checkpointFields;
function selected(){return [...($("spResearch").checked?[T,M]:[]),...($("spCheckpoints").checked?[C]:[]),...($("spPrompts").checked?[P]:[])]}
function local(){const threads=(state.aiThreads||[]).filter(t=>valid(t.threadId)&&["security","portfolio","market"].includes(t.topicType)&&(!String(t.topicKey).startsWith("BROKER_SCOPE:")||t.pinned&&!t.messages?.some(m=>m.includedPosition)));return {[T]:threads.map(threadFields),[M]:threads.flatMap(t=>(t.messages||[]).filter(m=>valid(m.messageId)&&["user","assistant","note"].includes(m.role)&&!m.includedPosition).map((m,i)=>messageFields(t,m,i))),[C]:(state.snapshots||[]).filter(s=>s.filter==="mine"&&valid(s.id)&&date(s.capturedAt||s.date)).map(checkpointFields),[P]:(state.aiPrompts||[]).filter(p=>valid(p.promptId)).map(promptFields)}}
function comparable(v){if(v===null||v===undefined||v==="")return "";if(typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T/.test(v)&&date(v))return date(v);return String(v)}
function same(a,b,name){const ignored=new Set(name===T?["MessageCount","UpdatedAt","Revision"]:[]);return Object.keys(a).every(k=>ignored.has(k)||(name===C&&["DateKey","WeekKey"].includes(k)&&!b[k])||comparable(a[k])===comparable(b[k]))}
function remoteMap(items,name){const map=new Map();for(const item of items){const f=item.fields||{},k=f[keys[name]];if(!valid(k))continue;if(map.has(k))throw Error("Duplicate remote ID in "+name);map.set(k,f)}return map}
let running=false;
async function sync(direction){
 if(running||!db)return;const names=selected();if(!names.length){report("Select at least one category.");return}running=true;$("spUpload").disabled=$("spDownload").disabled=true;let transferred=0,removed=0;
 try{await MarketSharePoint.run(async api=>{
  const original=state,locals=local(),remote={};for(const n of names)remote[n]=remoteMap(await api.read(n),n);
  if(state!==original)throw Error("Local records were restored during preview. Retry.");
  const known=new Set(state.syncedCheckpointIds||[]),removedIds=new Set();
  if(names.includes(C)){for(const f of locals[C]){const r=remote[C].get(f.CheckpointId);if(r?.IsDeleted===true||(!r&&known.has(f.CheckpointId)))removedIds.add(f.CheckpointId);}}
  const missing={},conflicts=[];for(const n of names){const lm=new Map(locals[n].map(f=>[f[keys[n]],f]));missing[n]=[];for(const f of locals[n]){const other=remote[n].get(f[keys[n]]);if(other&&!same(f,other,n))conflicts.push(n+" / "+f[keys[n]])}
   if(direction==="upload")missing[n]=locals[n].filter(f=>!remote[n].has(f[keys[n]])&&!(n===C&&removedIds.has(f.CheckpointId)));else missing[n]=[...remote[n].values()].filter(f=>!f.IsDeleted&&!lm.has(f[keys[n]]));
  }
  const summary=names.map(n=>n+": "+missing[n].length+" missing").join("\n")+(removedIds.size?"\n"+removedIds.size+" previously synchronized checkpoint(s) deleted in SharePoint will "+(direction==="download"?"be removed locally.":"not be uploaded again."):"")+"\nExisting differing records: "+conflicts.length+"\n"+conflicts.slice(0,20).join("\n");
  report(summary);if(!confirm((direction==="upload"?"Upload":"Retrieve")+" missing records only?\n\n"+summary+"\n\nExisting records will not be overwritten. Previously synchronized checkpoints deleted in SharePoint may be removed locally as listed above. Ensure you have permission to share selected research text or financial summaries."))return;
  if(direction==="upload"){for(const n of names){for(const f of missing[n]){if(n===M&&(!remote[T]?.has(f.ThreadId)||remote[T].get(f.ThreadId).IsDeleted))continue;await api.insert(n,f);remote[n].set(f[keys[n]],f);transferred++}}}
  else{
   if(state!==original)throw Error("Local records changed by restore. Retry.");
   const old={aiThreads:state.aiThreads,aiPrompts:state.aiPrompts,snapshots:state.snapshots};
   const ts=structuredClone(state.aiThreads||[]),ps=structuredClone(state.aiPrompts||[]),ss=structuredClone(state.snapshots||[]).filter(x=>!(x.filter==="mine"&&removedIds.has(x.id)));removed=(state.snapshots||[]).length-ss.length;
   for(const f of missing[T]||[]){if(ts.some(t=>t.threadId===f.ThreadId)||!["security","portfolio","market"].includes(f.TopicType)||!valid(f.TopicKey))continue;ts.push({threadId:f.ThreadId,topicType:f.TopicType,topicKey:f.TopicKey,title:f.Title,ownerScope:"mine",createdAt:date(f.CreatedAt)||stamp(),updatedAt:date(f.UpdatedAt)||stamp(),forkedFrom:f.ForkedFrom||undefined,archived:!!f.IsArchived,pinned:!!f.IsPinned,lastUsedModel:f.LastModel||null,tierPreference:f.Tier||"local",revision:f.Revision||1,syncState:"local",messages:[]});transferred++}
   for(const f of (missing[M]||[]).sort((a,b)=>Number(a.SequenceNo)-Number(b.SequenceNo))){const t=ts.find(t=>t.threadId===f.ThreadId);if(!t||f.IncludedPosition||!["user","note","assistant"].includes(f.MessageRole)||t.messages.some(m=>m.messageId===f.MessageId))continue;t.messages.push({messageId:f.MessageId,role:f.MessageRole,content:String(f.MessageText??""),createdAt:date(f.CreatedAt)||stamp(),source:f.SourceReference||"",sourceDate:f.SourceDate?str(f.SourceDate,10):null,contextScope:f.ContextScope,includedPosition:false,status:f.MessageStatus,model:f.Model||"",tier:f.Tier||"local"});transferred++}
   for(const f of missing[C]||[]){if(f.PortfolioGroup!=="mine"||f.CurrencyCode!=="USD"||!date(f.CapturedAt)||ss.some(s=>s.id===f.CheckpointId))continue;ss.push({id:f.CheckpointId,date:date(f.CapturedAt),capturedAt:date(f.CapturedAt),type:f.CheckpointType==="daily"?"daily":f.CheckpointType==="monthly"?"monthly":"manual",dateKey:f.DateKey,weekKey:f.WeekKey,monthKey:f.MonthKey,filter:"mine",total:num(f.ReportedValue),reportedValue:num(f.ReportedValue),estimatedValue:num(f.EstimatedValue),marketAdjustment:num(f.MarketAdjustment),cash:num(f.CashValue),estimatedPnl:num(f.UnrealizedPnL),income:num(f.EstimatedAnnualDividends),coveragePercent:num(f.CoveragePercent)});transferred++}
   for(const f of missing[P]||[]){if(!["security","portfolio","market"].includes(f.TopicType)||ps.some(p=>p.promptId===f.PromptId))continue;ps.push({promptId:f.PromptId,title:f.Title,text:str(f.PromptText,12000),inactive:f.IsActive===false,topicType:f.TopicType,createdAt:date(f.CreatedAt)||stamp(),updatedAt:date(f.UpdatedAt)||stamp()});transferred++}
   ss.sort((a,b)=>String(a.capturedAt||a.date).localeCompare(String(b.capturedAt||b.date)));
   Object.assign(state,{aiThreads:ts,aiPrompts:ps,snapshots:ss});try{await save()}catch(e){Object.assign(state,old);throw e}window.dispatchEvent(new Event("market-portfolio-sync-complete"));refreshPrompts();
  }
  if(names.includes(C)){for(const [k,f] of remote[C])if(f.PortfolioGroup==="mine"&&f.CurrencyCode==="USD"&&!f.IsDeleted)known.add(k);state.syncedCheckpointIds=[...known];await save();}
  try{window.marketPortfolioHealth?.recordManual(direction,names,conflicts.length,transferred)}catch(e){console.warn("Health review receipt",e.message)};report(summary+"\n\n"+(removed?removed+" deleted checkpoint(s) removed locally.\n":"")+"Confirmed "+transferred+" records "+(direction==="upload"?"inserted":"retrieved and saved locally")+". No existing records overwritten. Last successful operation: "+stamp());
 })}catch(e){report("Operation stopped: "+e.message+"\nConfirmed transfers before stop: "+transferred+". Re-run preview to reconcile partial results.")}finally{running=false;$("spUpload").disabled=$("spDownload").disabled=false}
}

 // Curated ticker note synchronization. Immutable revisions; no automatic chat upload.
 const noteTopic=(type,key)=>type==="security"||type==="portfolio"&&typeof key==="string"&&key.startsWith("BROKER_SCOPE:");
 const rowNote=t=>!!t&&noteTopic(t.topicType,t.topicKey)&&t.archived===true&&t.title===t.topicKey+" — Row note";
 const rowField=f=>noteTopic(f.TopicType,f.TopicKey)&&f.IsArchived===true&&f.Title===f.TopicKey+" — Row note"&&!f.IsDeleted;
 function sessionQueue(){return Array.isArray(state.researchSessionSyncQueue)?state.researchSessionSyncQueue:[];}
 function promptQueue(){return Array.isArray(state.researchPromptSyncQueue)?state.researchPromptSyncQueue:[];}
 let noteRunning=false,noteRequested=false,noteTimer=null,noteAttempts=0,noteStatus="Not synchronized yet.",noteReady=false,noteError=false,noteBlocked=new Set();
 function noteNotify(message){noteStatus=message;const el=$("spTickerNoteStatus");if(el)el.textContent=message;window.dispatchEvent(new Event("market-ticker-note-sync"));}
 function noteQueue(){return Array.isArray(state.tickerNoteSyncQueue)?state.tickerNoteSyncQueue:[];}
 function noteKnown(){return Array.isArray(state.tickerNoteCloudIds)?state.tickerNoteCloudIds:[];}
 function scheduleNotes(delay=500){clearTimeout(noteTimer);noteTimer=setTimeout(()=>void syncTickerNotes(),delay);}
 function pendingSummary(){return noteQueue().length+" note revisions · "+promptQueue().length+" prompts · "+sessionQueue().length+" sessions pending.";}
 function retryNotes(){
  noteAttempts=0;noteError=false;
  if(!noteReady&&window.marketPortfolioLocalReady&&db)noteReady=true;
  if(!noteReady||!db){noteNotify("Waiting for local database initialization. Sync will start automatically after loading.");return;}
  if(noteRunning){noteRequested=true;noteNotify("Synchronization running; another pass requested. "+pendingSummary());return;}
  noteNotify("Local database ready. "+(MarketSharePoint.isConnected()?"Microsoft connected; synchronization requested. ":"Waiting for Microsoft connection. ")+pendingSummary());
  scheduleNotes(0);
 }
 // A successful POST alone is not a verified cloud save. Read the created item back.
 async function insertVerified(api,name,fields){
  const created=await api.insert(name,fields);
  if(!created?.id)throw Error(name+": insert acknowledged without an item ID; retry to reconcile.");
  const item=await api.readItem(name,created.id),f=item?.fields;
  const required=name===T?["ThreadId","TopicType","TopicKey","Title","IsArchived","IsPinned","IsDeleted",...(fields.IsPinned?["MessageCount"]:[])]:name===M?["MessageId","ThreadId","MessageRole","MessageText","Model","IncludedPosition","IsDeleted"]:["PromptId","Title","TopicType","PromptText","IsActive"];
  if(!f||required.some(k=>comparable(f[k])!==comparable(fields[k])))throw Error(name+": cloud readback differs from the saved record; pending changes retained.");
  return f;
 }
 function rowRevision(f){return {messageId:f.MessageId,role:"note",content:String(f.MessageText??""),createdAt:date(f.CreatedAt)||stamp(),source:f.SourceReference||"",sourceDate:f.SourceDate?str(f.SourceDate,10):null,contextScope:f.ContextScope||"local_only",includedPosition:false,status:"manual",model:f.Model||"",tier:f.Tier||"local"};}
 async function syncTickerNotes(){
  if(!noteReady&&window.marketPortfolioLocalReady&&db)noteReady=true;
  if(!noteReady||!db){noteNotify("Waiting for local database initialization.");return;}
  if(noteRunning){noteRequested=true;return;}
  if(!MarketSharePoint.isConnected()){noteNotify(noteQueue().length||promptQueue().length||sessionQueue().length?"Research saved locally · pending Microsoft connection.":"Connect to Microsoft to retrieve saved research.");return;}
  noteRunning=true;noteNotify("Local database ready · Microsoft connected. Verifying SharePoint lists… "+pendingSummary());
  let synced=0,downloaded=0,conflicts=0,needsRetry=false;
  try{
   await MarketSharePoint.run(async api=>{
    noteNotify("SharePoint list schemas verified. Reading saved research… "+pendingSummary());
    const original=state,remoteT=remoteMap(await api.read(T),T),remoteM=remoteMap(await api.read(M),M),remoteP=remoteMap(await api.read(P),P);
    noteNotify("Reconciling and verifying queued research… "+pendingSummary());
    if(state!==original)throw Error("Local data changed during synchronization; retry.");
    const pending=noteQueue().slice(),known=new Set(noteKnown()),approved=new Set(pending.map(p=>p.messageId)),completed=new Set(),blocked=new Set();
    const localThreads=(state.aiThreads||[]).filter(rowNote);
    // Detect independently created newer revisions; keep both histories intact and report.
    for(const p of pending){const t=localThreads.find(t=>t.threadId===p.threadId),m=t?.messages?.find(m=>m.messageId===p.messageId);if(!m||m.includedPosition||!t){completed.add(p.messageId);continue;}
     if(m.model==="market-note-revision-deleted-v1")continue;
     const others=[...remoteM.values()].filter(f=>f.Model!=="market-note-revision-deleted-v1"&&!f.IsDeleted&&!f.IncludedPosition&&f.MessageRole==="note"&&rowField(remoteT.get(f.ThreadId)||{})&&remoteT.get(f.ThreadId).TopicKey===t.topicKey&&remoteT.get(f.ThreadId).TopicType===t.topicType&&!approved.has(f.MessageId)&&!known.has(f.MessageId));
     if(others.some(f=>f.MessageId!==p.baseId&&Date.parse(f.CreatedAt)>=Date.parse(p.baseDate||m.createdAt))){blocked.add(p.messageId);conflicts++;}
    }
    for(const p of pending){if(blocked.has(p.messageId)||completed.has(p.messageId))continue;const t=localThreads.find(t=>t.threadId===p.threadId),m=t?.messages?.find(m=>m.messageId===p.messageId);if(!m||!t)continue;
     let rt=remoteT.get(t.threadId);if(rt&&(!rowField(rt)||rt.TopicKey!==t.topicKey||rt.TopicType!==t.topicType))throw Error("Remote ticker thread identity differs; no overwrite performed.");
     if(!rt){const fields=threadFields(t);rt=await insertVerified(api,T,fields);remoteT.set(t.threadId,rt);}
     const fields=messageFields(t,m,t.messages.indexOf(m)),rm=remoteM.get(m.messageId);
     if(rm){if(rm.IsDeleted||rm.ThreadId!==t.threadId||rm.MessageRole!=="note"||rm.IncludedPosition||String(rm.MessageText??"")!==fields.MessageText||comparable(rm.Model)!==comparable(fields.Model)){conflicts++;blocked.add(m.messageId);continue;}}
     else{remoteM.set(m.messageId,await insertVerified(api,M,fields));synced++;}
     known.add(m.messageId);completed.add(m.messageId);
    }
    if(state!==original)throw Error("Local data changed; recheck synchronized records.");
    // Merge only archived ticker-note threads; ordinary AI chats stay untouched.
    const threads=state.aiThreads||[],byId=new Map(threads.map(t=>[t.threadId,t]));
    for(const f of remoteT.values()){if(!rowField(f)||!valid(f.TopicKey))continue;
     const revisions=[...remoteM.values()].filter(m=>m.ThreadId===f.ThreadId&&m.MessageRole==="note"&&!m.IsDeleted&&!m.IncludedPosition&&valid(m.MessageId));
     if(!revisions.length)continue;let t=byId.get(f.ThreadId);
     if(t&&(!rowNote(t)||t.topicKey!==f.TopicKey||t.topicType!==f.TopicType)){conflicts++;continue;}
     if(!t){t={threadId:f.ThreadId,topicType:f.TopicType,topicKey:f.TopicKey,title:f.Title,ownerScope:"mine",createdAt:date(f.CreatedAt)||stamp(),updatedAt:date(f.UpdatedAt)||stamp(),archived:true,revision:f.Revision||1,tierPreference:"local",messages:[]};threads.push(t);byId.set(t.threadId,t);}
     for(const m of revisions){const existing=(t.messages||[]).find(x=>x.messageId===m.MessageId);if(existing&&(existing.content!==String(m.MessageText??"")||comparable(existing.model)!==comparable(m.Model))){conflicts++;known.delete(m.MessageId);continue;}if(!existing){t.messages.push(rowRevision(m));downloaded++;}known.add(m.MessageId);}
    }
    const doneSessions=new Set(),knownSessions=new Set(state.researchSessionCloudIds||[]);for(const id of sessionQueue().slice()){const t=(state.aiThreads||[]).find(x=>x.threadId===id&&x.pinned&&!rowNote(x));if(!t){doneSessions.add(id);continue;}if(t.messages.some(m=>m.includedPosition)){conflicts++;continue;}const tf=threadFields(t),rt=remoteT.get(id);if(rt&&(!rt.IsPinned||rt.IsDeleted||rt.TopicKey!==t.topicKey)){conflicts++;continue;}if(!rt){remoteT.set(id,await insertVerified(api,T,tf));}let ok=true;for(const [i,m] of t.messages.entries()){const mf=messageFields(t,m,i),rm=remoteM.get(m.messageId);if(rm){if(rm.IsDeleted||rm.ThreadId!==id||rm.MessageText!==mf.MessageText){ok=false;conflicts++;}}else{remoteM.set(m.messageId,await insertVerified(api,M,mf));}}if(ok){doneSessions.add(id);knownSessions.add(id);}}for(const f of remoteT.values()){if(!f.IsPinned||f.IsDeleted||rowField(f)||!["security","portfolio","market"].includes(f.TopicType))continue;const ms=[...remoteM.values()].filter(m=>m.ThreadId===f.ThreadId&&!m.IsDeleted&&!m.IncludedPosition&&["user","assistant","note"].includes(m.MessageRole)).sort((a,b)=>Number(a.SequenceNo)-Number(b.SequenceNo));if(!ms.length||ms.length<Number(f.MessageCount||0))continue;let t=byId.get(f.ThreadId);if(!t){t={threadId:f.ThreadId,topicType:f.TopicType,topicKey:f.TopicKey,title:f.Title,ownerScope:"mine",createdAt:date(f.CreatedAt)||stamp(),updatedAt:date(f.UpdatedAt)||stamp(),forkedFrom:f.ForkedFrom||undefined,pinned:true,archived:!!f.IsArchived,revision:f.Revision||1,tierPreference:f.Tier||"local",messages:[]};threads.push(t);byId.set(t.threadId,t);}for(const m of ms){if(!t.messages.some(x=>x.messageId===m.MessageId))t.messages.push({...rowRevision(m),role:m.MessageRole,status:m.MessageStatus});}knownSessions.add(f.ThreadId);}state.researchSessionCloudIds=[...knownSessions];state.researchSessionSyncQueue=sessionQueue().filter(id=>!doneSessions.has(id));
    const donePrompts=new Set();for(const id of promptQueue().slice()){const q=(state.aiPrompts||[]).find(x=>x.promptId===id);if(!q){donePrompts.add(id);continue;}const fields=promptFields(q),remote=remoteP.get(id);if(remote&&!same(fields,remote,P)){conflicts++;continue;}if(!remote){remoteP.set(id,await insertVerified(api,P,fields));}donePrompts.add(id);}if(state!==original)throw Error("Local data changed; retry.");state.aiPrompts??=[];for(const f of remoteP.values()){if(!["security","portfolio","market"].includes(f.TopicType)||state.aiPrompts.some(x=>x.promptId===f.PromptId))continue;state.aiPrompts.push({promptId:f.PromptId,title:f.Title,text:str(f.PromptText,12000),inactive:f.IsActive===false,topicType:f.TopicType,createdAt:date(f.CreatedAt)||stamp(),updatedAt:date(f.UpdatedAt)||stamp()});}state.researchPromptSyncQueue=promptQueue().filter(id=>!donePrompts.has(id));
    noteBlocked=blocked;state.aiThreads=threads;state.tickerNoteCloudIds=[...known];state.tickerNoteSyncQueue=noteQueue().filter(p=>!completed.has(p.messageId));
    await save();window.dispatchEvent(new Event("market-portfolio-sync-complete"));
   });
   noteAttempts=0;noteError=false;noteNotify((conflicts?"Review concurrent or differing revisions in History; "+conflicts+" conflict(s), no existing records overwritten. ":"Research notes synchronized. ")+synced+" uploaded · "+downloaded+" retrieved · "+noteQueue().length+" note revisions · "+promptQueue().length+" prompts · "+sessionQueue().length+" sessions pending.");
  }catch(e){needsRetry=/Another SharePoint operation|Restoring Microsoft session|HTTP (429|502|503|504)\b|Failed to fetch|NetworkError/i.test(e.message);noteError=!needsRetry;noteNotify("Research notes retained locally. "+e.message+" · "+noteQueue().length+" note revisions · "+promptQueue().length+" prompts · "+sessionQueue().length+" sessions pending.");}
  finally{noteRunning=false;if(noteRequested){noteRequested=false;scheduleNotes(500);}else if(needsRetry&&noteAttempts++<6){const delay=1500+noteAttempts*1000;noteNotify(noteStatus+" Automatic retry "+noteAttempts+" of 6 scheduled.");scheduleNotes(delay);}}
 }
 window.marketTickerNoteSync={
  localReady(){if(noteReady)return;noteReady=true;retryNotes();},
  queue(t,m,base){if(!rowNote(t)||m.includedPosition)return;const q=noteQueue();if(!q.some(p=>p.messageId===m.messageId))state.tickerNoteSyncQueue=[...q,{threadId:t.threadId,messageId:m.messageId,baseId:base?.messageId||null,baseDate:base?.createdAt||null}];},
  unqueue(messageId){state.tickerNoteSyncQueue=noteQueue().filter(p=>p.messageId!==messageId);},
  queuePrompt(p){if(!promptQueue().includes(p.promptId))state.researchPromptSyncQueue=[...promptQueue(),p.promptId];},
  unqueuePrompt(id){state.researchPromptSyncQueue=promptQueue().filter(x=>x!==id);},
  queueSession(t){if(!sessionQueue().includes(t.threadId))state.researchSessionSyncQueue=[...sessionQueue(),t.threadId];},
  unqueueSession(id){state.researchSessionSyncQueue=sessionQueue().filter(x=>x!==id);},
  sessionStatus:t=>sessionQueue().includes(t.threadId)?"Pending SharePoint sync":(state.researchSessionCloudIds||[]).includes(t.threadId)?"Saved to SharePoint":"Local snapshot",
  async resolvePending(key){const ids=new Set((state.aiThreads||[]).filter(t=>rowNote(t)&&t.topicKey===key).map(t=>t.threadId));const old=noteQueue();state.tickerNoteSyncQueue=old.filter(p=>!ids.has(p.threadId));try{await save();retryNotes();}catch(e){state.tickerNoteSyncQueue=old;throw e;}},
  retry:retryNotes,
  status:()=>noteStatus,
  tickerStatus(key){const rows=(state.aiThreads||[]).filter(t=>rowNote(t)&&t.topicKey===key),ids=new Set(rows.map(t=>t.threadId)),pending=noteQueue().filter(p=>ids.has(p.threadId)),revs=rows.flatMap(t=>t.messages||[]).filter(m=>m.role==="note").sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))||String(b.messageId).localeCompare(String(a.messageId))),deleted=new Set(revs.filter(m=>m.model==="market-note-revision-deleted-v1").map(m=>m.content)),current=revs.find(m=>m.model!=="market-note-revision-deleted-v1"&&(m.model==="market-note-deleted-v1"||!deleted.has(m.messageId)));if(pending.length)return {kind:noteError||pending.some(p=>noteBlocked.has(p.messageId))?"error":"pending",label:noteError||pending.some(p=>noteBlocked.has(p.messageId))?"Research sync needs attention":"Pending SharePoint sync"};if(!current||current.model==="market-note-deleted-v1")return {kind:"none",label:"No active research note"};return noteKnown().includes(current.messageId)?{kind:"saved",label:"Saved to SharePoint"}:{kind:"local",label:"Saved locally · migrate existing history"};},
  revisionStatus:m=>!m?"No saved note":noteQueue().some(p=>p.messageId===m.messageId)?"Pending SharePoint sync":noteKnown().includes(m.messageId)?"Saved to SharePoint":"Saved locally",
  async approveHistory(key){const ts=(state.aiThreads||[]).filter(t=>rowNote(t)&&t.topicKey===key);if(!ts.length)return;const old=noteQueue().slice();for(const t of ts)for(const m of t.messages||[]){if(m.role==="note"&&!m.includedPosition&&!noteKnown().includes(m.messageId))this.queue(t,m,null);}try{await save();retryNotes();}catch(e){state.tickerNoteSyncQueue=old;throw e;}}
 };
 window.addEventListener("market-sp-connected",()=>{if(!noteReady&&window.marketPortfolioLocalReady&&db)noteReady=true;if(noteReady){noteAttempts=0;noteNotify("Local database ready · Microsoft connected. Automatic synchronization scheduled. "+pendingSummary());if(noteRunning)noteRequested=true;else scheduleNotes(4500);}});
 window.addEventListener("online",()=>{if(noteReady&&db&&(noteQueue().length||promptQueue().length||sessionQueue().length))retryNotes();});
 window.addEventListener("market-sp-disconnected",()=>noteNotify("Microsoft disconnected; research notes remain local."));
 $("spTickerNoteRetry").onclick=retryNotes;
 if(window.marketPortfolioLocalReady&&db)window.marketTickerNoteSync.localReady();

function refreshPrompts(){const select=$("spPromptSelect"),v=select.value;select.replaceChildren(new Option("New prompt",""));for(const p of state.aiPrompts||[])select.add(new Option(p.title,p.promptId));select.value=v}
$("spPromptSelect").onchange=()=>{const p=(state.aiPrompts||[]).find(p=>p.promptId===$("spPromptSelect").value);$("spPromptTitle").value=p?.title||"";$("spPromptText").value=p?.text||"";$("spPromptTopic").value=p?.topicType||"security"};
$("spPromptSave").onclick=async()=>{if(!db||running)return;const title=$("spPromptTitle").value.trim(),text=$("spPromptText").value.trim();if(!title||!text){report("Enter a prompt title and text.");return}if(!Array.isArray(state.aiPrompts))state.aiPrompts=[];const p={promptId:id(),title,text,topicType:$("spPromptTopic").value,createdAt:stamp(),updatedAt:stamp()};state.aiPrompts.push(p);try{await save();refreshPrompts();$("spPromptSelect").value=p.promptId;report("Prompt saved locally. Upload missing records to share it.");window.dispatchEvent(new Event("market-portfolio-prompts-changed"))}catch(e){state.aiPrompts=state.aiPrompts.filter(x=>x!==p);report("Save failed: "+e.message)}};
$("spUpload").onclick=()=>sync("upload");$("spDownload").onclick=()=>sync("download");document.querySelector('[data-tab="sharepoint-connection"]').addEventListener("click",()=>{if(db)refreshPrompts()});window.addEventListener("market-portfolio-restored",refreshPrompts);
})();
