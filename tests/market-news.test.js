// Isolated integration tests. No account data, Azure credits, Graph writes or network.
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),{webcrypto}=require("node:crypto");
const root=path.join(__dirname,".."),src=n=>fs.readFileSync(path.join(root,n),"utf8"),copy=x=>structuredClone(x),now=()=>new Date().toISOString(),ago=n=>new Date(Date.now()-n*86400000).toISOString(),tick=()=>new Promise(r=>setImmediate(r));
async function until(f){for(let i=0;i<200;i++){if(f())return;await tick();}assert.fail("Timed out waiting for sync");}
function setup({disk=new Map(),cloud=new Map(),failStorage=false,connected=false}={}){
 let online=connected,fetches=[],writes=[],events=new Map(),reply={results:[]},holdFetch=null;
 const db={objectStoreNames:{contains:()=>true},transaction(){const tx={objectStore:()=>({getAll:()=>({result:[...disk.values()].map(copy)}),put(r){disk.set(r.id,copy(r));return{result:r.id}}}),abort(){}};setImmediate(()=>tx.oncomplete?.());return tx}};
 const indexedDB={open(){const req={result:db,error:new Error("blocked")};setImmediate(()=>failStorage?req.onerror():req.onsuccess());return req}};
 const api={read:async()=>[...cloud.values()].map(copy),readItem:async id=>copy(cloud.get(id)),insert:async fields=>{const id=String(cloud.size+1);writes.push(["insert",copy(fields)]);cloud.set(id,{id,eTag:"1",fields:copy(fields)});return{id}},patch:async(id,etag,fields)=>{assert.equal(etag,cloud.get(id).eTag);writes.push(["patch",copy(fields)]);cloud.set(id,{id,eTag:String(Number(etag)+1),fields:copy(fields)})}};
 const state={holdings:[{symbol:"ABCD",description:"Example Robotics Corporation",kind:"security",quantity:10,currency:"USD"}],focusGroups:[{symbols:["RIG","DOFG.OL","OTHER"]}],marketQuotes:{}};
 const window={addEventListener:(k,f)=>{const a=events.get(k)||[];a.push(f);events.set(k,a)},dispatchEvent:e=>{for(const f of events.get(e.type)||[])f(e)},MarketSharePoint:{isConnected:()=>online,news:async fn=>fn(api)}};
 const ctx=vm.createContext({window,state,indexedDB,URL,TextEncoder,crypto:webcrypto,Event,Date,AbortSignal,console,setTimeout:()=>0,setInterval:()=>0,holdingQuoteKey:h=>h.symbol,marketQuoteAgeOK:()=>true,fetch:async(url,opt)=>{fetches.push({url,body:opt.body&&JSON.parse(opt.body)});if(holdFetch)await holdFetch;return{ok:!reply.error,status:reply.error?500:200,json:async()=>copy(reply)}}});
 for(const n of ["js/market-news-store.js","js/market-news-service.js"])vm.runInContext(src(n),ctx);
 return{news:window.marketNews,service:window.marketNewsService,disk,cloud,fetches,writes,state,connect:v=>{online=v},respond:v=>{reply=v},hold:v=>{holdFetch=v}};
}
const raw=(url,title,date=now(),content="")=>({url,title,publishedAt:date,content,score:.9});
const symbols=r=>Array.from(r,x=>x.symbol);
test("explicit public search only, canonical dedupe, persistence, no remote writes",async()=>{
 const f=setup();await f.news.init;
 f.respond({results:[raw("https://example.com/story?utm_source=x&b=2&a=1#frag","Example Robotics earnings"),raw("https://example.com/story?a=1&b=2","Duplicate"),raw("javascript:alert(1)","Unsafe")],retrievedAt:now(),creditsThisRequest:1});
 assert.equal(f.fetches.length,0);
 const d=await f.service.search({query:f.service.queryForSecurity("ABCD"),range:"week",depth:"basic",scope:"security",targetSymbol:"ABCD"});
 assert.equal(d.results.length,1);assert.deepEqual(Object.keys(f.fetches[0].body).sort(),["depth","query","range"]);assert.ok(f.fetches[0].body.query.includes("Example Robotics"));assert.equal(d.results[0].url,"https://example.com/story?a=1&b=2");
 assert.equal(f.news.recentCounts().get("ABCD"),1);assert.equal(f.writes.length,0);assert.equal(f.disk.size,1);
 const g=setup({disk:f.disk});await g.news.init;assert.equal(g.news.rows("recent").length,1);assert.equal(g.news.forTicker("ABCD").length,1);assert.equal(g.fetches.length,0);
});
test("relevance, unknown dates, exchange identity and 45/90 day retention",async()=>{
 const f=setup();await f.news.init;
 await f.news.ingest([raw("https://example.com/a","ABCD rallies"),raw("https://example.com/b","Example Robotics Corporation announces results",ago(2)),raw("https://example.com/c","Sector update",ago(1),"OSE: DOFG announced a new contract"),raw("https://example.com/d","Transocean contract",null),raw("https://example.com/e","Transocean archive",ago(60)),raw("https://example.com/f","Transocean older",ago(100))],{query:"sector",scope:"security",targetSymbol:"ABCD"});
 assert.equal(f.news.forTicker("ABCD",true).length,1);assert.equal(f.news.forTicker("ABCD",false,true).length,5);
 assert.equal(f.news.recentCounts().get("ABCD"),1);assert.equal(f.news.recentCounts().get("DOFG.OL"),1);assert.equal(f.news.recentCounts().has("DOFG"),false);assert.equal(f.news.recentCounts().has("RIG"),false);
 assert.equal(f.news.rows("recent").length,4);assert.equal(f.news.rows("archive").length,5);assert.equal(f.news.status().hidden,1);assert.equal(f.disk.size,6);
 assert.deepEqual(symbols(f.news.scan({title:"NYSE: RIG"})),["RIG"]);
});
test("offline pins, explicit cloud sync, cross-device pinned only, unpin",async()=>{
 const f=setup();await f.news.init;
 const [r]=await f.news.ingest([raw("https://example.com/pinned","Transocean update"),raw("https://example.com/local","Transocean other")],{query:"public",scope:"security",targetSymbol:"RIG"});
 await f.news.pin(r.id);await until(()=>f.news.status().pending===1);assert.equal(f.writes.length,0);assert.equal(f.news.get(r.id).pinned,true);
 f.connect(true);await f.news.sync();assert.equal(f.news.status().pending,0);assert.equal(f.writes.length,1);assert.equal(f.writes[0][0],"insert");assert.equal(f.writes[0][1].Revision,1);assert.ok(!("history" in f.writes[0][1]));assert.ok(!("query" in f.writes[0][1]));assert.equal(f.cloud.size,1);
 const g=setup({cloud:f.cloud});await g.news.init;g.connect(true);await g.news.sync();assert.equal(g.news.rows("pinned").length,1);assert.equal(g.disk.size,1);
 await f.news.pin(r.id);await until(()=>f.news.status().pending===0&&!f.news.status().syncing);assert.equal(f.writes[1][0],"patch");assert.equal(f.writes[1][1].Revision,2);assert.equal(f.writes[1][1].IsPinned,false);
 await g.news.sync();assert.equal(g.news.rows("pinned").length,0);assert.equal(g.disk.size,1);
});
test("stale conflicting pin survives offline resolution and adopts cloud only after read",async()=>{
 const f=setup();await f.news.init;
 const [r]=await f.news.ingest([raw("https://example.com/story","Transocean update")],{query:"public"});
 await f.news.pin(r.id);f.connect(true);await f.news.sync();await until(()=>f.news.status().pending===0);
 f.connect(false);await f.news.pin(r.id);const row=f.cloud.get("1");row.fields.Revision=2;row.eTag="2";
 f.connect(true);await f.news.sync();assert.equal(f.news.get(r.id).conflict,true);assert.equal(f.news.status().pending,1);
 f.connect(false);await assert.rejects(f.news.resolveCloud(r.id),/Connect to Microsoft/);assert.equal(f.news.get(r.id).conflict,true);
 f.connect(true);await f.news.resolveCloud(r.id);assert.equal(f.news.get(r.id).pinned,true);assert.equal(f.news.get(r.id).conflict,false);assert.equal(f.news.status().pending,0);assert.equal(f.writes.length,1);
});
test("storage blocks paid calls; gateway failure and in-flight guard preserve local articles",async()=>{
 const bad=setup({failStorage:true});await assert.rejects(bad.service.search({query:"public"}),/blocked/);assert.equal(bad.fetches.length,0);
 const f=setup();await f.news.init;await f.news.ingest([raw("https://example.com/old","Transocean")],{query:"public"});
 f.respond({error:"Unavailable"});await assert.rejects(f.service.search({query:"public"}),/Unavailable/);assert.equal(f.news.rows().length,1);
 let release;f.hold(new Promise(r=>{release=r}));f.respond({results:[]});const active=f.service.search({query:"public"});await until(()=>f.fetches.length===2);await assert.rejects(f.service.search({query:"other"}),/Another news search/);release();await active;assert.equal(f.disk.size,1);
});
test("page wiring and no automatic search on opening security dialog",()=>{
 const index=src("index.html"),ui=src("js/security-news.js"),live=src("js/live-markets.js"),watch=src("js/watchlist-alerts.js");
 const scripts=["market-news-store.js","market-news-service.js","market-intelligence-next.js","security-news.js"];assert.ok(scripts.every((s,i)=>index.includes("js/"+s+"?")&&(!i||index.indexOf("js/"+s+"?")>index.indexOf("js/"+scripts[i-1]+"?"))));assert.ok(!index.includes('src="js/market-intelligence.js?'));
 assert.ok((index.match(/marketSecurityNews\?\.holdingButton/g)||[]).length>=2);assert.ok(index.includes("marketSecurityNews?.button(a.symbol)"));assert.ok(live.includes("marketSecurityNews?.button("));assert.ok(watch.includes("marketSecurityNews?.button("));assert.ok(ui.includes('el("form").onsubmit=async'));assert.equal((ui.match(/service\.search\(/g)||[]).length,1);
});
