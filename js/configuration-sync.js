/* Account metadata sync only; no positions, balances or credentials. */
(function mount(accountKey){
 "use strict";
 const host=document.getElementById("accounts"),sp=document.getElementById("sharepoint-connection");
 if(!host||!sp)return;
 const marker="settings:account-configuration-seed",status=document.createElement("p"),spStatus=document.createElement("p"),seed=document.createElement("button");
 status.className=spStatus.className="muted";status.setAttribute("role","status");spStatus.setAttribute("role","status");
 status.style.margin="0 0 12px";host.prepend(status);
 seed.className="btn secondary";seed.type="button";seed.textContent="Initialize account configuration from this computer";seed.hidden=true;seed.title="One-time migration. Use only on the original computer with your customized account names. Never replaces an existing initialized configuration.";
 const card=sp.firstElementChild;card.append(spStatus,seed);
 let localReady=false,remote=new Map(),initialized=false,loaded=false,tail=Promise.resolve(),conflicts=new Set(),seeding=false;
 const stamp=()=>new Date().toISOString(),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const pending=()=>state.configSyncPending??={};
 const bases=()=>state.configSyncBases??={};
 const connected=()=>window.MarketSharePoint?.isConnected();
 function message(s){status.textContent=spStatus.textContent=s;}
 function describe(){const n=Object.keys(pending()).length;return n?"Configuration: "+n+" local change(s) not synchronized"+(conflicts.size?" · "+conflicts.size+" conflict(s); re-edit to save your chosen value.":"."):"Account configuration synced to SharePoint.";}
 const ownerData=o=>({id:o.id,name:o.name,primary:!!o.primary});
 const accountData=a=>({nickname:a.name,ownerId:a.ownerId,accountType:a.type});
 function valid(type,d){
  if(!d||typeof d!=="object")return false;
  if(type==="Owner")return typeof d.id==="string"&&d.id.length>0&&typeof d.name==="string"&&!!d.name.trim()&&typeof d.primary==="boolean";
  if(type==="Account")return typeof d.nickname==="string"&&!!d.nickname.trim()&&typeof d.ownerId==="string"&&!!d.ownerId&&typeof d.accountType==="string"&&!!d.accountType;
  return type==="Preference"&&typeof d.seedId==="string"&&["initializing","complete"].includes(d.status);
 }
 function parse(items){
  const out=new Map();
  for(const i of items){const f=i.fields||{},k=f.ConfigKey,t=f.ConfigType;
   if(k!==marker&&t!=="Account"&&t!=="Owner")continue;
   if(typeof k!=="string"||!k||out.has(k)||Number(f.SchemaVersion)!==1||!Number.isInteger(Number(f.Revision))||Number(f.Revision)<1)throw Error("Invalid or duplicate account configuration record.");
   let data;try{data=JSON.parse(f.ConfigData)}catch(e){throw Error("Invalid configuration JSON.");}
   if(!valid(t,data)||(k===marker&&t!=="Preference")||(t==="Owner"&&k!=="owner:"+data.id)||(t==="Account"&&!k.startsWith("account:")))throw Error("Invalid account configuration content.");
   out.set(k,{id:i.id,etag:i.eTag||i["@odata.etag"]||null,type:t,data,revision:Number(f.Revision)});
  }
  return out;
 }
 function fields(k,t,d,revision){return {Title:k,ConfigKey:k,ConfigType:t,ConfigData:JSON.stringify(d),SchemaVersion:1,Revision:revision,LastSyncedAt:stamp(),Description:t==="Account"?"Account reporting configuration":t==="Owner"?"Owner reporting group":"Initial configuration migration"};}
 function apply(){
  if(!initialized||!localReady)return;
  const p=pending(),b=bases();
  for(const [k,r] of remote){
   if(k===marker||Object.hasOwn(p,k))continue;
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
   for(const [k,p] of Object.entries(pending())){
    if(!valid(p.type,p.data))throw Error("Invalid pending configuration.");
    const r=remote.get(k);
    if(r&&r.type===p.type&&same(r.data,p.data)){if(pending()[k]===p)delete pending()[k];continue;}
    if(r&&(!p.base||!r.etag||p.base!==r.etag||r.type!==p.type)||!r&&p.base){conflicts.add(k);continue;}
    if(r)await api.patch(r.id,r.etag,fields(k,p.type,p.data,r.revision+1));else await api.insert(fields(k,p.type,p.data,1));
    writes++;
   }
   setRemote(await api.read());
   for(const [k,p] of Object.entries(pending())){const r=remote.get(k);if(r&&r.type===p.type&&same(r.data,p.data))delete pending()[k];}
   apply();
  });
  if(initialized){await save();message(describe());}
  if(writes&&!Object.keys(pending()).length)toast("Account configuration saved to SharePoint");
  return initialized&&!Object.keys(pending()).length;
 }
 function enqueue(work){const next=tail.then(work,work);tail=next.catch(()=>{});return next;}
 function sync(){return enqueue(async()=>{if(!localReady||!connected()){message("Account configuration saved locally only · connect to Microsoft to synchronize.");return false;}message("Synchronizing account configuration…");try{return await refreshAndFlush()}catch(e){message("Configuration not synchronized: "+e.message);return false;}});}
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
 window.addEventListener("market-sp-disconnected",()=>{initialized=false;loaded=false;remote.clear();seed.hidden=true;message("Configuration: Microsoft disconnected. Local configuration retained.");});
 window.marketConfigSync={localReady(){localReady=true;if(connected())void sync();else message("Configuration: connect to Microsoft to synchronize account labels and owners.");},beforeSave:apply,markAccount,markOwner,edited};
})(function accountKey(a){
 const p=a.connected;if(!p)return null;
 const broker=String(p.brokerKey||a.broker||"").toLowerCase().replace(/[^a-z0-9]/g,"");
 const id=p.provider==="schwab"?p.providerKey:p.provider==="snaptrade"?(p.providerAccountId||String(a.id).replace(/^snaptrade:/,"")):null;
 return broker&&id?"account:"+broker+":"+encodeURIComponent(String(id)):null;
});
