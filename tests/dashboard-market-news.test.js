// Dashboard news integration tests using the actual store and service with isolated synthetic fixtures.
// No brokerage, Graph, Azure or Tavily network calls.
const {test}=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path"),{webcrypto}=require("node:crypto");
const root=path.join(__dirname,".."),read=f=>fs.readFileSync(path.join(root,f),"utf8"),index=read("index.html"),copy=x=>structuredClone(x),ago=d=>new Date(Date.now()-d*86400000).toISOString(),tick=()=>new Promise(r=>setImmediate(r));
const arr=x=>Array.from(x);
function setup(){
 const nodes=new Map(),handlers=new Map(),attrs=new Map(),storage=new Map(),fetches=[],pins=[],opens=[],calls={portfolio:0,watchlist:0,library:0,confirm:0},capture=[];
 let response={results:[]},heldResponse=null,owner="me",allowReplace=true;
 class Elem{
  constructor(tag="div",id=""){this.tagName=tag;this.id=id;this.children=[];this.hidden=false;this.disabled=false;this.value="";this.textContent="";this.dataset={};this.attributes={};}
  append(...kids){this.children.push(...kids);}
  replaceChildren(...kids){this.children=kids;if(this.tagName==="select"&&kids.length)this.value=kids[0].value;}
  querySelector(q){if(q==='option[value="latest"]')return this.children.find(c=>c.value==="latest");if(q.startsWith("[data-mn-count="))return nodes.get(q.match(/"([^"]+)"/)[1]+"-count");return null;}
  querySelectorAll(q){if(q==="[data-mn-scope]")return ["portfolio","watchlist","macro"].map(k=>nodes.get(k+"-scope"));return [];}
  get selectedOptions(){return this.children.filter(c=>c.value===this.value);}
  setAttribute(k,v){this.attributes[k]=v;}
  focus(){this.focused=true;}
  addEventListener(k,fn){this[k]=fn;}
 }
 function get(id){if(!nodes.has(id))nodes.set(id,new Elem(/mn-(batch|topic|range|depth|view)$/.test(id)?"select":"div",id));return nodes.get(id);}
 const Option=function(label,value){const e=new Elem("option");e.textContent=label;e.value=value;return e;};
 for(const s of ["portfolio","watchlist","macro"]){get(s+"-scope").dataset.mnScope=s;get(s+"-count");}
 get("dashboardMarketNewsPanel").hidden=true;get("mn-view").replaceChildren(...["week","recent","archive","pinned","latest"].map(x=>new Option(x,x)));get("mn-view").value="week";get("mn-range").value="week";get("mn-depth").value="basic";
 const document={getElementById:get,createElement:t=>new Elem(t),querySelector:q=>q==='nav button[data-tab="market-intelligence"]'?{click(){calls.library++}}:null};
 const db={objectStoreNames:{contains:()=>true},transaction(){const tx={objectStore:()=>({getAll:()=>({result:[...storage.values()].map(copy)}),put(r){storage.set(r.id,copy(r));return{result:r.id}}}),abort(){}};setImmediate(()=>tx.oncomplete?.());return tx}};
 const indexedDB={open(){const req={result:db};setImmediate(()=>req.onsuccess());return req}};
 const state={holdings:[{symbol:"ABCD",description:"Example Robotics Corporation",quantity:1,kind:"security",owner:"me"},{symbol:"RIG",description:"Transocean",quantity:3,kind:"security",owner:"me"},{symbol:"RIG",quantity:7,kind:"security",owner:"me"},{symbol:"CASH",quantity:1,kind:"money",owner:"me"},{symbol:"ZERO",quantity:0,kind:"security",owner:"me"},{symbol:"OPTION",option:{underlying:"VAL"},quantity:-1,kind:"option",owner:"me"},{symbol:"OTHER",description:"Other Aerospace",quantity:1,kind:"security",owner:"child"},{symbol:"DOFG.OL",quantity:1,kind:"security",owner:"me"}],focusGroups:[{name:"Energy",symbols:["RIG","DOFG.XOSE","WATCH","XYZ:XTSE"]},{name:"Income",symbols:["RIG.US","WATCH","NE"]}],marketQuotes:{}};
 const window={addEventListener(k,fn){const list=handlers.get(k)||[];list.push(fn);handlers.set(k,list);},dispatchEvent(e){for(const fn of handlers.get(e.type)||[])fn(e);},MarketSharePoint:{isConnected:()=>false,news:async()=>{throw Error("unexpected cloud access");}},marketWatchlistAlerts:{close(){calls.watchlist++}},marketSecurityNews:{open(s){opens.push(s)}}};
 const holdingQuoteKey=h=>h.symbol,holdings=()=>state.holdings.filter(h=>h.owner===owner);
 const context=vm.createContext({window,state,holdings,holdingQuoteKey,marketQuoteAgeOK:()=>false,togglePortfolioAlerts(){calls.portfolio++},document,Option,URL,TextEncoder,crypto:webcrypto,Date,Event,AbortSignal,indexedDB,setTimeout:()=>0,setInterval:()=>0,confirm:()=>{calls.confirm++;return allowReplace},fetch:async(url,opt)=>{fetches.push(JSON.parse(opt.body));if(heldResponse)await heldResponse;return{ok:!response.error,status:response.error?500:200,json:async()=>copy(response)}}});
 for(const n of ["js/market-news-store.js","js/market-news-service.js","js/dashboard-market-news.js"])vm.runInContext(read(n),context);
 return{window,news:window.marketNews,api:window.marketNewsDashboard,service:window.marketNewsService,state,get,fetches,calls,opens,storage,setOwner:v=>{owner=v;window.marketNewsDashboard.refresh()},respond:v=>{response=v},allow:v=>{allowReplace=v},hold:v=>{heldResponse=v},switch:s=>get(s+"-scope").onclick(),submit:()=>get("mn-form").onsubmit({preventDefault(){}})};
}
const raw=(suffix,title,d=1,content="")=>({url:"https://example.com/"+suffix,title,publishedAt:d==null?null:ago(d),content,score:.8});
async function populate(f){
 await f.news.init;
 return f.news.ingest([raw("one","Example Robotics Corporation launches product"),raw("two","Transocean wins contracts"),raw("three","Other Aerospace announces results"),raw("four","Federal Reserve cuts interest rates"),raw("five","Oil prices fall as OPEC raises output",2,"Odfjell Drilling and DOF Group"),raw("six","WATCH shares climb"),raw("old","Transocean releases results",60),raw("undated","Transocean contract",null),raw("candidate","ABCD movement")],{query:"public"});
}
test("scoped cached headlines, unique badge across overlapping portfolio/watchlist/macro, owner changes",async()=>{
 const f=setup();await populate(f);
 assert.deepEqual(arr(f.api.portfolioSymbols()),["ABCD","DOFG.OL","RIG","VAL"]);assert.deepEqual(arr(f.api.watchlistMembers().keys()).sort(),["DOFG.OL","NE","RIG","WATCH"]);
 assert.equal(f.get("dashboardMarketNewsCount").textContent,"4");assert.equal(f.get("portfolio-count").textContent,"3");assert.equal(f.get("watchlist-count").textContent,"2");assert.equal(f.get("macro-count").textContent,"2");
 f.api.open();assert.equal(f.calls.portfolio,1);assert.equal(f.calls.watchlist,1);assert.equal(f.get("dashboardMarketNewsPanel").hidden,false);assert.equal(f.fetches.length,0);assert.equal(f.get("mn-results").children.length,3);
 f.switch("watchlist");assert.equal(f.get("mn-results").children.length,2);f.switch("macro");assert.equal(f.get("mn-results").children.length,2);f.switch("portfolio");
 f.setOwner("child");assert.equal(f.get("portfolio-count").textContent,"1");assert.equal(f.get("mn-results").children.length,1);assert.ok(f.get("mn-query").value.includes("OTHER"));assert.ok(!f.get("mn-query").value.includes("ABCD"));assert.equal(f.fetches.length,0);
 f.api.close();assert.equal(f.get("dashboardMarketNewsPanel").hidden,true);assert.equal(f.get("dashboardMarketNewsToggle").focused,true);
});
test("one explicitly selected ticker batch per query, all groups dedup, long names bounded, no account data",async()=>{
 const f=setup();await f.news.init;for(let i=0;i<16;i++)f.state.focusGroups[1].symbols.push("TEST"+i);
 f.api.open();f.switch("watchlist");const expected=arr(f.api.watchlistMembers().keys()).sort();const slices=arr(f.api.batches(expected)).flatMap(arr);assert.deepEqual(slices,expected);
 assert.ok(f.get("mn-scope-help").textContent.includes("One search covers the selected batch only"));
 const first=f.get("mn-query").value;f.get("mn-next").onclick();assert.notEqual(f.get("mn-query").value,first);assert.equal(f.fetches.length,0);
 const query=f.get("mn-query").value;f.respond({results:[raw("fresh","Transocean expands fleet"),raw("noise","Unrelated headline")],retrievedAt:ago(0),creditsThisRequest:1});
 await f.submit();assert.equal(f.fetches.length,1);assert.deepEqual(Object.keys(f.fetches[0]).sort(),["depth","query","range"]);assert.equal(f.fetches[0].query,query);assert.ok(query.length<=400);assert.ok(!query.includes("Energy")&&!query.includes("Income"));assert.equal(f.get("mn-view").value,"latest");
 assert.equal(f.get("mn-results").children.length,2);assert.equal(f.news.rows().length,2);
 const text=f.get("mn-results").children.flatMap(x=>x.children.flatMap(y=>[y.textContent,...y.children.map(z=>z.textContent)])).join(" ");
 assert.ok(text.includes("Unverified search result"));assert.ok(text.includes("Transocean expands fleet"));assert.ok(f.get("mn-status").textContent.includes("1 credit"));
 f.switch("portfolio");assert.equal(f.get("mn-view").value,"week");assert.equal(f.fetches.length,1);
});
test("macro classification is conservative, macro topics change query but do not trigger credit usage",async()=>{
 const f=setup();await populate(f);f.api.open();f.switch("macro");
 assert.equal(arr(f.api.macroTags({title:"Company announces earnings",content:"inflation interest rates"})).length,0);
 assert.deepEqual(arr(f.api.macroTags({title:"Fed cuts rates as inflation falls"})),["Rates & inflation"]);
 assert.deepEqual(arr(f.api.macroTags({title:"Oil prices rise after OPEC output decision"})),["Energy & commodities"]);
 assert.ok(f.get("mn-topic").children.length>=6);f.get("mn-topic").value="growth";f.get("mn-topic").onchange();assert.ok(f.get("mn-query").value.includes("nonfarm payrolls"));assert.equal(f.fetches.length,0);
 f.respond({results:[raw("macro-new","GDP growth slows"),raw("company","Company reports record earnings")],retrievedAt:ago(0)});await f.submit();assert.equal(f.fetches.length,1);assert.equal(f.get("macro-count").textContent,"3");assert.equal(f.get("mn-results").children.length,2);
 f.get("mn-view").value="week";f.get("mn-view").onchange();assert.equal(f.get("mn-results").children.length,3);
});
test("archive date handling, local pin controls, search failure preserves cached news",async()=>{
 const f=setup();const rows=await populate(f);f.api.open();
 f.get("mn-view").value="recent";f.get("mn-view").onchange();assert.equal(f.get("mn-results").children.length,4);
 f.get("mn-view").value="archive";f.get("mn-view").onchange();assert.equal(f.get("mn-results").children.length,5);
 const old=rows.find(r=>r.url.endsWith("/old"));await f.news.pin(old.id);await tick();
 f.get("mn-view").value="pinned";f.get("mn-view").onchange();assert.equal(f.get("mn-results").children.length,1);assert.ok(f.news.get(old.id).pending);assert.ok(f.get("mn-count").textContent.includes("1 pending pin"));
 f.respond({error:"Unavailable"});await f.submit();assert.ok(f.get("mn-status").textContent.includes("Cached articles retained"));assert.equal(f.news.rows("pinned").length,1);
 f.get("mn-filter").value="missing";f.get("mn-filter").oninput();assert.equal(f.get("mn-results").children[0].textContent,"No articles match this filter.");
 f.get("dashboardMarketNewsLibrary").onclick();assert.equal(f.calls.library,1);assert.equal(f.fetches.length,1);
});
test("query edits retained, rejected batch switch restores selection, busy guard avoids concurrent call",async()=>{
 const f=setup();await f.news.init;for(let i=0;i<8;i++)f.state.focusGroups[0].symbols.push("EXTRA"+i);
 f.api.open();f.switch("watchlist");f.get("mn-query").value="My edited public query";f.get("mn-query").oninput();f.allow(false);const batch=f.get("mn-batch").value;f.get("mn-next").onclick();assert.equal(f.get("mn-batch").value,batch);assert.equal(f.get("mn-query").value,"My edited public query");
 f.switch("macro");f.switch("watchlist");assert.equal(f.get("mn-query").value,"My edited public query");let done;f.hold(new Promise(r=>{done=r}));const p=f.submit();await tick();await f.submit();assert.equal(f.fetches.length,1);assert.equal(f.get("mn-search").disabled,true);done();await p;assert.equal(f.get("mn-search").disabled,false);
});
test("wiring, all three alerts/news panels are mutually exclusive, no automatic retrieval",()=>{
 const js=read("js/dashboard-market-news.js"),watch=read("js/watchlist-alerts.js");
 assert.ok(index.indexOf('id="dashboardWatchlistAlertsToggle"')<index.indexOf('id="dashboardMarketNewsToggle"'));
 assert.ok(index.includes('id="dashboardMarketNewsPanel"')&&index.includes('window.marketNewsDashboard?.close(false)')&&watch.includes('window.marketNewsDashboard?.close(false)'));
 assert.ok(index.indexOf("js/dashboard-market-news.js?")>index.indexOf("js/market-news-service.js?"));assert.equal((js.match(/service\.search\(/g)||[]).length,1);assert.ok(js.includes('$("mn-form").onsubmit=async'));
});
