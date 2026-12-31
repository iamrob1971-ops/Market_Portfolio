/* Persistent public-news cache, independent of the portfolio backup and ledger. */
(()=>{
"use strict";
const DAY=86400000, DB="MarketPortfolioNewsV1", store="articles", rows=new Map();
let db=null,ready=false,syncing=false,again=false,retry=null,problem="",loadedCloud=false,lastCloudRead=0,serial=Promise.resolve(),revision=0,countCache=null;
const stamp=()=>new Date().toISOString(), time=s=>Date.parse(s), validDate=s=>Number.isFinite(time(s))&&time(s)<=Date.now()+DAY?s:null;
const age=(r,now=Date.now())=>(now-time(r.publishedAt||r.firstRetrievedAt))/DAY;
const expired=(r,now=Date.now())=>age(r,now)>90&&!r.pinned&&!r.pending;
// Older local articles are hidden, not automatically deleted. Cloud cleanup is deferred.
function canonical(raw){const u=new URL(raw);if(!["http:","https:"].includes(u.protocol)||u.username||u.password)throw Error("Invalid article URL");u.hash="";for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k)||/^(fbclid|gclid|mc_cid|mc_eid)$/i.test(k))u.searchParams.delete(k);u.searchParams.sort();return u.href;}
async function identity(url){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(url))),n=>n.toString(16).padStart(2,"0")).join("");}
function normalizeSymbol(s){s=String(s||"").toUpperCase().trim().replace(/\.XOSE$/,".OL").replace(/\.US$/,"");return /^[A-Z][A-Z0-9.-]{0,14}$/.test(s)?s:"";}
function holdingsAll(){return Array.isArray(state.holdings)?state.holdings.filter(h=>h.kind!=="money"&&h.kind!=="option"&&Number.isFinite(Number(h.quantity))&&Number(h.quantity)!==0):[];}
function heldKey(h){return normalizeSymbol(holdingQuoteKey(h));}
function catalog(){
 const map=new Map();
 function add(s,n,held=false,watched=false){s=normalizeSymbol(s);if(!s)return;const x=map.get(s)||{symbol:s,names:[],held:false,watched:false};x.held||=held;x.watched||=watched;const name=String(n||"").trim();if(name.length>=5&&name.toUpperCase()!==s&&!x.names.includes(name))x.names.push(name);map.set(s,x);}
 for(const h of holdingsAll())add(heldKey(h),h.name||h.description||h.companyName,true);
 for(const g of Array.isArray(state.focusGroups)?state.focusGroups:[])for(const s of Array.isArray(g.symbols)?g.symbols:[])add(s,state.watchlistFundamentals?.[s]?.name||state.marketQuotes?.[s]?.name,false,true);
 // Small illustrative public-company alias seed; no portfolio data in source.
 for(const [s,...names] of [["RIG","Transocean"],["VAL","Valaris"],["SDRL","Seadrill"],["NE","Noble Corporation","Noble Corp"],["BORR","Borr Drilling"],["HP","Helmerich & Payne"],["NBR","Nabors Industries"],["DOFG.OL","DOF Group"],["ODL.OL","Odfjell Drilling"],["ENH.OL","Enhanced Drilling"],["VAR.OL","Vår Energi"]])for(const n of names)add(s,n);
 return map;
}
const reEscape=s=>s.replace(/[.*+?^$\{\}()|[\]\\]/g,"\\$&");
function hasToken(text,s,insensitive=false){return new RegExp("(^|[^\\p{L}\\p{N}_.-])"+reEscape(s)+"(?=$|[^\\p{L}\\p{N}_.-])",insensitive?"iu":"u").test(text);}
function scan(r,dict=catalog()){
 const title=String(r.title||""),body=String(r.content||""),all=title+"\n"+body,out=new Map();
 function put(symbol,name,kind,evidence){if(!symbol)return;const old=out.get(symbol);if(!old||old.kind==="candidate"&&kind!=="candidate"||old.kind==="mention"&&kind==="direct")out.set(symbol,{symbol,name:name||"",kind,evidence});}
 for(const x of dict.values()){
  const shortened=x.names.map(n=>n.replace(/\s+(incorporated|corporation|limited|inc\.?|corp\.?|ltd\.?|plc|asa|llc)$/i,"")).filter(n=>/\s/.test(n));const names=[...x.names,...shortened].filter(n=>n.length>=5);
  const strong=names.find(n=>hasToken(all,n,true));const explicit=hasToken(all,x.symbol)&& (x.symbol.length>=4||x.symbol.includes("."));
  // Bare words that also happen to be tickers are candidates only.
  if(strong)put(x.symbol,x.names[0],hasToken(title,strong,true)?"direct":"mention","Company name: "+strong);
  else if(explicit)put(x.symbol,x.names[0],"candidate","Ticker-like token; verify identity");
 }
 const pattern=/(?:NASDAQ|NYSE(?: American)?|AMEX|OSE|OSLO|XOSE)\s*:\s*([A-Z][A-Z0-9.-]{0,14})\b/g;
 for(const m of all.matchAll(pattern)){let s=normalizeSymbol(m[1]);if(/^(OSE|OSLO|XOSE)/.test(m[0])&&!s.endsWith(".OL"))s+=".OL";put(s,dict.get(s)?.names[0],title.includes(m[0])?"direct":"mention","Exchange-qualified: "+m[0]);}
 for(const m of all.matchAll(/(?:^|[\s(])\$([A-Z][A-Z0-9.-]{0,9})\b/g))put(normalizeSymbol(m[1]),"","candidate","Cashtag; verify identity");
 return [...out.values()].slice(0,100);
}
const levels={candidate:1,mention:2,direct:3};
function mergeMatches(...sets){const merged=new Map();for(const items of sets)for(const x of Array.isArray(items)?items:[]){if(!x||normalizeSymbol(x.symbol)!==x.symbol||!levels[x.kind])continue;const old=merged.get(x.symbol);if(!old||levels[x.kind]>levels[old.kind])merged.set(x.symbol,{symbol:x.symbol,name:String(x.name||"").slice(0,200),kind:x.kind,evidence:String(x.evidence||"").slice(0,400)});}return [...merged.values()].slice(0,100);}
function matches(r,dict=catalog()){return mergeMatches(r.securities,scan(r,dict));}
function category(s){const d=catalog().get(normalizeSymbol(s));return d?.held?"Holding":d?.watched?"Watchlist":"New";}
function securityInfo(s){const symbol=normalizeSymbol(s),item=catalog().get(symbol);return {symbol,name:item?.names?.[0]||"",currency:symbol.endsWith(".OL")?"NOK":"USD"};}
const visibleArchive=r=>r.pinned||r.pending||!expired(r);
const fresh=r=>!!validDate(r.publishedAt)&&age(r)<=7;
function forTicker(s,freshOnly=false,includeRetrieved=false){
 const key=normalizeSymbol(s),dict=catalog();if(!key)return [];
 return [...rows.values()].filter(r=>visibleArchive(r)&&(!freshOnly||fresh(r))&&(matches(r,dict).some(x=>x.symbol===key&&x.kind!=="candidate")||(includeRetrieved&&(r.history||[]).some(h=>h.targetSymbol===key)))).sort((a,b)=>time(b.publishedAt||b.lastRetrievedAt)-time(a.publishedAt||a.lastRetrievedAt));
}
function recentCounts(){const dict=catalog(),key=JSON.stringify([revision,Math.floor(Date.now()/3600000),[...dict.values()]]);if(countCache?.key===key)return countCache.counts;const counts=new Map();for(const r of rows.values())if(fresh(r)&&visibleArchive(r))for(const x of matches(r,dict))if(x.kind!=="candidate")counts.set(x.symbol,(counts.get(x.symbol)||0)+1);countCache={key,counts};return counts;}
function notify(){window.dispatchEvent(new Event("market-news-changed"));}
function transact(mode,fn){return new Promise((resolve,reject)=>{const tx=db.transaction(store,mode);let value;try{value=fn(tx.objectStore(store));}catch(e){tx.abort();reject(e);return;}tx.oncomplete=()=>resolve(value?.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error("News transaction aborted"));});}
function queue(work){const p=serial.then(work,work);serial=p.catch(()=>{});return p;}
async function put(r){await transact("readwrite",s=>s.put(r));rows.set(r.id,r);revision++;}
async function prune(){/* 90-day hiding is computed by views; no destructive local or cloud pruning. */}
const init=new Promise((resolve,reject)=>{const request=indexedDB.open(DB,1);request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(store))request.result.createObjectStore(store,{keyPath:"id"});};request.onsuccess=async()=>{db=request.result;try{for(const r of await transact("readonly",s=>s.getAll())){try{const url=canonical(r.url);if(await identity(url)===r.id)rows.set(r.id,{...r,url});}catch{/* Do not render invalid legacy URLs; preserve stored records. */}}revision++;await prune();ready=true;notify();resolve();}catch(e){reject(e)}};request.onerror=()=>reject(request.error);});
init.catch(e=>{problem="Local news storage unavailable: "+e.message;notify();});
async function ingest(results,context){await init;return queue(async()=>{const saved=new Map(),dict=catalog(),when=validDate(context.retrievedAt)||stamp(),targetSymbol=normalizeSymbol(context.targetSymbol);for(const raw of results){
 let url;try{url=canonical(raw.url);}catch{continue;}if(typeof raw.title!=="string"||!raw.title.trim())continue;
 const id=await identity(url),old=rows.get(id),date=validDate(raw.publishedAt),history=[...(old?.history||[]),{query:String(context.query||"").slice(0,400),scope:String(context.scope||"market"),at:when,score:raw.score,targetSymbol:targetSymbol||null}];
 const r={...old,id,url,title:raw.title.slice(0,1000),domain:new URL(url).hostname,content:String(raw.content||"").slice(0,4000)||old?.content||"",publishedAt:validDate(old?.publishedAt)||date,firstRetrievedAt:validDate(old?.firstRetrievedAt)||when,lastRetrievedAt:time(old?.lastRetrievedAt)>time(when)?old.lastRetrievedAt:when,score:raw.score,pinned:!!old?.pinned,history:history.filter((x,i,a)=>a.findIndex(y=>y.query===x.query&&y.at===x.at&&y.targetSymbol===x.targetSymbol)===i).slice(-20)};
 r.securities=matches(r,dict);await put(r);saved.set(id,r);
}notify();return [...saved.values()];});}
function fields(r,revision){return {Title:r.title.slice(0,255),ArticleId:r.id,ArticleURL:r.url,SourceDomain:r.domain.slice(0,255),PublishedAt:r.publishedAt||null,FirstRetrievedAt:r.firstRetrievedAt,LastRetrievedAt:r.lastRetrievedAt,ArticleExcerpt:r.content||"",SecuritiesJSON:JSON.stringify(matches(r)),IsPinned:!!r.pinned,PinnedAt:r.pinnedAt||null,UnpinnedAt:r.unpinnedAt||null,UserNotes:r.notes||"",Revision:revision,SchemaVersion:1};}
async function decode(item){const f=item.fields||{},url=canonical(f.ArticleURL),id=await identity(url);if(f.ArticleId!==id||Number(f.SchemaVersion)!==1||!Number.isInteger(Number(f.Revision))||Number(f.Revision)<1||!validDate(f.FirstRetrievedAt))throw Error("Invalid news record in SharePoint: "+item.id);
 let securities;try{securities=JSON.parse(f.SecuritiesJSON||"[]");}catch{throw Error("Invalid news security metadata.");}if(!Array.isArray(securities))throw Error("Invalid news security metadata.");
 return {id,url,title:String(f.Title||""),domain:new URL(url).hostname,content:String(f.ArticleExcerpt||"").slice(0,4000),publishedAt:validDate(f.PublishedAt),firstRetrievedAt:f.FirstRetrievedAt,lastRetrievedAt:validDate(f.LastRetrievedAt)||f.FirstRetrievedAt,pinned:f.IsPinned===true,pinnedAt:validDate(f.PinnedAt),unpinnedAt:validDate(f.UnpinnedAt),notes:String(f.UserNotes||""),securities:securities.filter(x=>x&&normalizeSymbol(x.symbol)===x.symbol&&["direct","mention","candidate"].includes(x.kind)).slice(0,100),remoteId:item.id,etag:item.eTag||item["@odata.etag"]||f["@odata.etag"],revision:Number(f.Revision)};
}
function merge(local,remote){return {...local,...remote,title:local?.title||remote.title,content:local?.content||remote.content,publishedAt:remote.publishedAt||local?.publishedAt||null,firstRetrievedAt:time(local?.firstRetrievedAt)<time(remote.firstRetrievedAt)?local.firstRetrievedAt:remote.firstRetrievedAt,lastRetrievedAt:time(local?.lastRetrievedAt)>time(remote.lastRetrievedAt)?local.lastRetrievedAt:remote.lastRetrievedAt,securities:mergeMatches(local?.securities,remote.securities,scan({...remote,content:local?.content||remote.content})),pending:null,conflict:false};}
async function syncWork(){if(!window.MarketSharePoint?.isConnected())return;await window.MarketSharePoint.news(async api=>{
 const remote=new Map();for(const item of await api.read()){const r=await decode(item);if(remote.has(r.id))throw Error("Duplicate cloud article");remote.set(r.id,r);}
 // Never resurrect a remotely removed pin. Offline pending updates require matching base revision.
 for(const local of [...rows.values()]){
  const cloud=remote.get(local.id);
  if(!local.pending){if(cloud)await put(merge(local,cloud));else if(local.remoteId)await put({...local,pinned:false,remoteId:null,etag:null,revision:0});continue;}
  if(cloud&&cloud.pinned===local.pinned){await put(merge(local,cloud));continue;}
  if((cloud?.revision||0)!==local.pending.base||(!cloud&&local.pending.base!==0)){
   await put({...local,conflict:true});continue;
  }
  if(!cloud&&!local.pinned){await put({...local,pending:null,conflict:false});continue;}
  let result;
  if(cloud){await api.patch(cloud.remoteId,cloud.etag,fields(local,cloud.revision+1));result=await api.readItem(cloud.remoteId);}
  else {const created=await api.insert(fields(local,1));if(!created?.id)throw Error("News insert not confirmed; refresh before retry.");result=await api.readItem(created.id);}
  const verified=await decode(result);if(verified.id!==local.id||verified.pinned!==local.pinned||verified.revision!==(cloud?.revision||0)+1)throw Error("News write not confirmed by readback.");
  remote.set(local.id,verified);await put(merge(local,verified));
 }
 for(const cloud of remote.values())if(!rows.has(cloud.id)&&cloud.pinned)await put(merge(null,cloud));
 loadedCloud=true;lastCloudRead=Date.now();
 });await prune();}
function schedule(){if(retry)return;retry=setTimeout(()=>{retry=null;void sync();},2500);}
async function sync(){await init.catch(()=>{});if(!ready)return;if(!window.MarketSharePoint?.isConnected()){problem="Connect to Microsoft to synchronize pins.";notify();return;}if(syncing){again=true;return;}syncing=true;problem="";notify();try{await queue(syncWork);}catch(e){problem=e.message;if(/Another SharePoint operation|Restoring Microsoft/.test(problem))schedule();}finally{syncing=false;notify();if(again){again=false;schedule();}}}
async function pin(id){await init;await queue(async()=>{const r=rows.get(id);if(!r)throw Error("Article no longer available");if(r.conflict)throw Error("Resolve the news pin conflict first.");const pinned=!r.pinned,now=stamp();await put({...r,pinned,pinnedAt:pinned?now:r.pinnedAt,unpinnedAt:pinned?null:now,pending:{base:r.pending?.base??r.revision??0}});notify();});void sync();}
async function resolveCloud(id){await init;if(!window.MarketSharePoint?.isConnected())throw Error("Connect to Microsoft before resolving a pin conflict.");await queue(async()=>{const r=rows.get(id);if(!r?.conflict)return;await window.MarketSharePoint.news(async api=>{let cloud;for(const item of await api.read()){const record=await decode(item);if(record.id===id){if(cloud)throw Error("Duplicate cloud article");cloud=record;}}await put(cloud?merge(r,cloud):{...r,pinned:false,remoteId:null,etag:null,revision:0,pending:null,conflict:false});});notify();});await sync();}
window.marketNews={init,ingest,canonical,identity,scan,matches,catalog,category,securityInfo,heldKey,age,expired,normalizeSymbol,rows:(view="recent")=>[...rows.values()].filter(r=>view==="pinned"?r.pinned:r.pinned||r.pending||age(r)<=(view==="archive"?90:45)),get:id=>rows.get(id),pin,sync,resolveCloud,status:()=>({ready,syncing,problem,loadedCloud,pending:[...rows.values()].filter(r=>r.pending).length,total:rows.size,hidden:[...rows.values()].filter(r=>expired(r)).length}),forTicker,recentCounts};
window.addEventListener("market-sp-connected",()=>void sync());window.addEventListener("focus",()=>{notify();if(window.MarketSharePoint?.isConnected()&&Date.now()-lastCloudRead>=5*60000)void sync();});setInterval(notify,60*60*1000);init.then(()=>{if(window.MarketSharePoint?.isConnected())void sync();}).catch(()=>{});
})();
