// Actual configuration sync + baseline validation; isolated local persistence and SharePoint mock.
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.join(__dirname,".."),index=fs.readFileSync(path.join(root,"index.html"),"utf8"),config=fs.readFileSync(path.join(root,"js/configuration-sync.js"),"utf8"),clone=x=>JSON.parse(JSON.stringify(x)),key="settings:year-end-positions-v1:2026",tick=()=>new Promise(r=>setImmediate(r));
function section(start,end){const a=index.indexOf(start),b=index.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return index.slice(a,b);}
const baseline=(quantity=10,capturedAt="2027-01-01T12:30:00.000Z")=>({kind:"year-end-positions-v1",year:2026,scope:"mine",referenceDate:"2026-12-31",capturedAt,confirmed:true,accounts:[["a","Fidelity","Example account","2026-12-31T21:00:00Z",1000]],records:[["a","XYZ","stock","USD",quantity,100,150,15,1,"2026-12-31T21:00:00Z","Broker","h1"]]});
const row=(k,d,id="1",etag='"etag1"')=>({id,eTag:etag,fields:{Title:k,ConfigKey:k,ConfigType:"Preference",ConfigData:JSON.stringify(d),SchemaVersion:1,Revision:1}});
const marker=row("settings:account-configuration-seed",{seedId:"seed",status:"complete"},"seed");
function fixture({existing,initial,cloudRecords=[],failSave=false}={}){
 const state=initial?clone(initial):{accounts:[],owners:[],yearEndPositions:{},configSyncPending:{},configSyncBases:{}};
 if(existing){state.yearEndPositions[2026]=clone(existing);state.configSyncPending[key]={type:"Preference",data:clone(existing),base:null};}
 let disk=clone(state),online=false,fail=failSave,now="2027-01-01T13:30:00Z",holdSave=null,holdRead=null;
 const events={},writes=[],reads=[],nodes=new Map(),cloud=new Map([["seed",clone(marker)],...cloudRecords.map(r=>[r.id,clone(r)])]);
 class Element{constructor(){this.children=[];this.style={};this.hidden=false;this.disabled=false;this.textContent="";this.firstElementChild={append:(...args)=>this.children.push(...args)};}setAttribute(){}prepend(n){this.children.unshift(n)}append(...args){this.children.push(...args)}replaceChildren(...args){this.children=args}}
 const get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)};
 class FixedDate extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return Date.parse(now)}}
 const window={addEventListener:(e,fn)=>{(events[e]??=[]).push(fn)},dispatchEvent:()=>{},marketCheckpointPerformance:{trading:k=>![0,6].includes(new Date(k+"T12:00:00Z").getUTCDay())&&!k.endsWith("-01-01")},MarketSharePoint:{isConnected:()=>online,configurations:async fn=>fn({read:async()=>{reads.push(1);if(holdRead)await holdRead;return [...cloud.values()].map(clone)},insert:async f=>{assert.ok(![...cloud.values()].some(r=>r.fields.ConfigKey===f.ConfigKey),"unique key");writes.push(["insert",clone(f)]);cloud.set("new",row(f.ConfigKey,JSON.parse(f.ConfigData),"new"))},patch:async(id,etag,f)=>{writes.push(["patch",clone(f)]);assert.equal(cloud.get(id).eTag,etag);const next=row(f.ConfigKey,JSON.parse(f.ConfigData),id,etag+"-new");next.fields.Revision=f.Revision;next.fields.Description=f.Description;cloud.set(id,next)}})}};
 const context=vm.createContext({state,window,Date:FixedDate,Intl,Event,console,filter:"mine",document:{getElementById:get,createElement:()=>new Element()},accounts:()=>state.accounts,validHoldingProfiles:()=>false,holdingProfiles:()=>({}),confirm:()=>true,toast:()=>{},setTimeout:()=>0,clearTimeout:()=>{},save:async()=>{window.marketConfigSync.beforeSave();if(holdSave)await holdSave;if(fail)throw Error("disk failed");disk=clone(state)}});
 vm.runInContext(section("function yearEndWindow(","function yearEndPositionRecord("),context);
 vm.runInContext(config,context);
 const api=window.marketConfigSync;api.localReady();
 return {state,api,window,writes,reads,cloud,nodes,disk:()=>disk,online:v=>online=v,fail:v=>fail=v,date:v=>now=v,scope:v=>context.filter=v,holdSave:v=>holdSave=v,holdRead:v=>holdRead=v,trigger:e=>(events[e]||[]).forEach(fn=>fn())};
}
test("offline replacement swaps saved baseline and single pending upload; reload uploads only replacement",async()=>{
 const old=baseline(),candidate=baseline(23,"2027-01-01T13:30:00Z"),f=fixture({existing:old});
 assert.equal(f.api.yearEndReplacementStatus(2026).allowed,true);
 await f.api.replacePendingYearEnd(2026,old.capturedAt,candidate);
 assert.deepEqual(clone(f.state.yearEndPositions[2026]),candidate);assert.deepEqual(clone(f.state.configSyncPending[key]),{type:"Preference",base:null,data:candidate});assert.equal(Object.keys(f.state.configSyncPending).length,1);assert.equal(f.writes.length,0);assert.equal(f.reads.length,0);
 const g=fixture({initial:f.disk()});assert.equal(g.api.yearEndReplacementStatus(2026).allowed,true);g.online(true);await g.api.syncYearEnd();
 assert.equal(g.writes.length,1);assert.equal(g.writes[0][0],"insert");assert.deepEqual(JSON.parse(g.writes[0][1].ConfigData),candidate);assert.equal(g.state.configSyncPending[key],undefined);assert.ok(Object.hasOwn(g.state.configSyncBases,key));assert.equal(g.api.yearEndReplacementStatus(2026).allowed,false);
 await g.api.syncYearEnd();assert.equal(g.writes.length,1);
});
test("cloud record never overwritten even when offline cannot know it exists",async()=>{
 const old=baseline(),remote=baseline(99,"2027-01-01T12:00:00Z"),f=fixture({existing:old,cloudRecords:[row(key,remote,"remote")]});
 await f.api.replacePendingYearEnd(2026,old.capturedAt,baseline(23,"2027-01-01T13:30:00Z"));
 f.online(true);await f.api.syncYearEnd();assert.equal(f.writes.length,0);assert.ok(f.api.yearEndConflict(2026));assert.deepEqual(JSON.parse(f.cloud.get("remote").fields.ConfigData),remote);assert.equal(f.api.yearEndReplacementStatus(2026).allowed,false);
 assert.equal(f.state.configSyncPending[key].data.records[0][4],23);
 // An ETag matching an existing baseline must never authorize a patch either.
 f.state.configSyncPending[key].base='"etag1"';await f.api.syncYearEnd();assert.equal(f.writes.length,0);
});
test("same remote record reconciles without duplicate, previously synced baseline protected offline",async()=>{
 const old=baseline(),f=fixture({existing:old,cloudRecords:[row(key,old,"remote")]});
 f.online(true);await f.api.syncYearEnd();assert.equal(f.writes.length,0);assert.equal(f.state.configSyncPending[key],undefined);f.online(false);f.trigger("market-sp-disconnected");
 assert.equal(f.api.yearEndReplacementStatus(2026).allowed,false);
 await assert.rejects(f.api.replacePendingYearEnd(2026,old.capturedAt,baseline(11)),/protected/);
});
test("replacement requires matching pending local capture, live eligible window, owner and privacy",async()=>{
 const old=baseline(),f=fixture({existing:old}),next=baseline(12,"2027-01-01T13:30:00Z");
 await assert.rejects(f.api.replacePendingYearEnd(2026,"1970-01-01",next),/changed/);
 f.date("2027-01-04T05:01:00Z");await assert.rejects(f.api.replacePendingYearEnd(2026,old.capturedAt,next),/changed/);
 f.date("2027-01-01T13:30:00Z");f.scope("all");await assert.rejects(f.api.replacePendingYearEnd(2026,old.capturedAt,next),/changed/);f.scope("mine");
 f.state.dashboardPrivacyHidden=true;await assert.rejects(f.api.replacePendingYearEnd(2026,old.capturedAt,next),/changed/);f.state.dashboardPrivacyHidden=false;
 f.state.configSyncPending[key].data.records[0][4]=1000;assert.equal(f.api.yearEndReplacementStatus(2026).allowed,false);
 assert.equal(f.state.yearEndPositions[2026].records[0][4],10);assert.equal(f.writes.length,0);
});
test("local save failure restores old baseline and pending queue; sync is blocked during replacement",async()=>{
 const old=baseline(),next=baseline(23,"2027-01-01T13:30:00Z"),f=fixture({existing:old,failSave:true});
 await assert.rejects(f.api.replacePendingYearEnd(2026,old.capturedAt,next),/previous baseline retained/);
 assert.deepEqual(clone(f.state.yearEndPositions[2026]),old);assert.deepEqual(clone(f.state.configSyncPending[key].data),old);assert.deepEqual(f.disk().yearEndPositions[2026],old);
 f.fail(false);let release;f.holdSave(new Promise(r=>release=r));const work=f.api.replacePendingYearEnd(2026,old.capturedAt,next);await tick();assert.equal(f.api.yearEndReplacementStatus(2026).allowed,false);
 f.online(true);assert.equal(await f.api.syncYearEnd(),false);assert.equal(f.reads.length,0);release();await work;f.holdSave(null);await f.api.syncYearEnd();assert.equal(f.writes.length,1);assert.deepEqual(JSON.parse(f.writes[0][1].ConfigData),next);
});
test("active configuration sync prevents replacement before any remote write",async()=>{
 const old=baseline(),f=fixture({existing:old});f.online(true);let release;f.holdRead(new Promise(r=>release=r));
 const active=f.api.syncYearEnd();await tick();assert.equal(f.api.yearEndReplacementStatus(2026).allowed,false);await assert.rejects(f.api.replacePendingYearEnd(2026,old.capturedAt,baseline(23)),/in progress/);release();await active;assert.equal(f.writes.length,1);assert.deepEqual(JSON.parse(f.writes[0][1].ConfigData),old);
});
test("broker snapshot warning independent of current market quote; dialog wiring and update protection",()=>{
 const w={final:"2026-12-31"},d=baseline();d.accounts[0][3]="2026-12-29T21:00:00Z";const c=vm.createContext({accounts:()=>[{id:"a",connected:{}}]});vm.runInContext(section("function yearEndBrokerageReview(","function openYearEndPositions("),c);const review=c.yearEndBrokerageReview(d,w);assert.equal(review.stalePositions,0);assert.equal(review.staleAccounts.length,1);
 const dialog=section("function openYearEndPositions(", 'document.addEventListener("click",e=>{if(e.target.closest("#yearEndPositionsOpen"))');
 assert.ok(dialog.includes("Replace local baseline")&&dialog.includes("Previous capture:")&&dialog.includes("Replacement:")&&dialog.includes("Current brokerage snapshot timestamps")&&dialog.includes("sync.replacePendingYearEnd"));
 assert.ok(config.includes("if(isYearEndKey(k)&&r){conflicts.add(k);continue;}"));
});
test("explicit synchronized recapture uses ETag patch of same record, increments revision and verifies readback",async()=>{
 const old=baseline(),f=fixture({existing:old,cloudRecords:[row(key,old,"remote")]});f.online(true);await f.api.syncYearEnd();
 assert.equal(f.api.yearEndRecaptureStatus(2026).allowed,true);
 const next=baseline(27,"2027-01-01T13:30:00Z");next.records.push(["a","SIL","stock","USD",5,50,75,15,1,"2026-12-31T21:00:00Z","Broker","h2"]);
 const result=await f.api.recaptureSyncedYearEnd(2026,old.capturedAt,next);
 assert.equal(result.revision,2);assert.equal(f.writes.length,1);assert.equal(f.writes[0][0],"patch");assert.equal(f.cloud.size,2);assert.equal(f.cloud.get("remote").fields.Revision,2);
 assert.deepEqual(JSON.parse(f.cloud.get("remote").fields.ConfigData),next);assert.deepEqual(f.disk().yearEndPositions[2026],next);assert.equal(f.state.configSyncPending[key],undefined);assert.equal(f.state.configSyncBases[key],'"etag1"-new');
 await f.api.syncYearEnd();assert.equal(f.writes.length,1);assert.equal(f.api.yearEndRecaptureStatus(2026).revision,2);
});
test("changed server revision and closed window abort recapture without write",async()=>{
 const old=baseline(),f=fixture({existing:old,cloudRecords:[row(key,old,"remote")]});f.online(true);await f.api.syncYearEnd();
 const next=baseline(27,"2027-01-01T13:30:00Z");f.date("2027-01-04T05:01:00Z");await assert.rejects(f.api.recaptureSyncedYearEnd(2026,old.capturedAt,next),/changed/);f.date("2027-01-01T13:30:00Z");
 const independent=row(key,baseline(100),"remote","different");independent.fields.Revision=2;f.cloud.set("remote",independent);
 await assert.rejects(f.api.recaptureSyncedYearEnd(2026,old.capturedAt,next),/SharePoint baseline changed/);assert.equal(f.writes.length,0);assert.deepEqual(f.disk().yearEndPositions[2026],old);
});
test("cloud recapture refuses disconnected or pending capture; UI exposes explicit separate action",async()=>{
 const old=baseline(),f=fixture({existing:old});assert.equal(f.api.yearEndRecaptureStatus(2026).allowed,false);
 await assert.rejects(f.api.recaptureSyncedYearEnd(2026,old.capturedAt,baseline(27)),/Connect SharePoint/);
 assert.ok(index.includes("Recapture synchronized baseline"));assert.ok(index.includes("New securities in capture:"));assert.ok(index.includes("SUCCESS · SharePoint baseline recaptured and verified"));
});

test("year-end controls show exactly the applicable action, never a disabled alternative",()=>{
 const c=vm.createContext({});vm.runInContext(section("function yearEndActionMode(","function openYearEndPositions("),c);
 const mode=c.yearEndActionMode,yes={allowed:true},no={allowed:false};
 assert.equal(mode(null,true,null,null),"new");
 assert.equal(mode({},true,yes,no),"local");
 assert.equal(mode({},true,no,yes),"cloud");
 assert.equal(mode({},true,no,no),null);
 assert.equal(mode({},false,no,yes),null);
 assert.equal(mode({},false,yes,no),null);
 assert.equal(mode(null,false,null,null),null);
 assert.ok(index.includes("esc(action.tip)"));
 assert.ok(index.includes('data-state="success"'));
});
