// Run with node --test tests/watchlist-alerts.test.js. No network or account data required.
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.join(__dirname,".."),index=fs.readFileSync(path.join(root,"index.html"),"utf8"),
 watch=fs.readFileSync(path.join(root,"js/watchlist-alerts.js"),"utf8"),
 research=fs.readFileSync(path.join(root,"js/security-research.js"),"utf8"),
 integration=fs.readFileSync(path.join(root,"js/integrations.js"),"utf8");
function section(src,a,b){const i=src.indexOf(a),j=src.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return src.slice(i,j);}
const copy=x=>JSON.parse(JSON.stringify(x));
function fixture(){
 const nodes=new Map();function node(id){if(!nodes.has(id))nodes.set(id,{id,hidden:id.endsWith("Panel"),disabled:false,textContent:"",innerHTML:"",attrs:{},listeners:{},setAttribute(k,v){this.attrs[k]=v},focus(){this.focused=true},addEventListener(k,fn){this.listeners[k]=fn}});return nodes.get(id);}
 const state={focusGroups:[{name:"Income",symbols:["ABC","XYZ","ENH.OL"]},{name:"Energy",symbols:["XYZ","ABC","QQQ.US","ABC:XTSE"]}],holdings:[{symbol:"ABC",quantity:1,kind:"security",currency:"USD"}],marketQuotes:{},portfolioAlerts:[],watchlistAlerts:[]};
 const calls={calendar:0,refresh:[],save:0,fail:false,failCalendar:false};
 const context=vm.createContext({state,window:{marketPortfolioLocalReady:true},document:{getElementById:node},$:node,
  esc:x=>String(x).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"),
  currencyMoney:(n,c)=>c+" "+n,pct:n=>Number(n).toFixed(2)+"%",holdingQuoteKey:h=>h.symbol,holdings:()=>state.holdings,
  toast:()=>{},save:async()=>{calls.save++;if(calls.fail)throw Error("mock save failed");},key:()=>"synthetic",
  api:async(endpoint,{from,to})=>{assert.equal(endpoint,"calendar/earnings");calls.calendar++;if(calls.failCalendar)throw Error("mock calendar failed");return {earningsCalendar:[{symbol:"ABC",date:from,hour:"amc"},{symbol:"XYZ",date:to,hour:"bmo"},{symbol:"QQQ",date:to,hour:""},{symbol:"ENH",date:from,hour:"bmo"},{symbol:"UNWATCHED",date:from,hour:"bmo"}]};},
  console,Intl,Date,dashboardRefreshing:false});
 vm.runInContext(section(index,"const ALERT_RANGE_MAX_AGE=","function holdingRangeMarkup(")+section(index,"function portfolioAlertSignals(",'$("dashboardAlertsToggle").onclick=')+section(index,"function marketQuoteAgeOK(","function usableMarketQuote("),context);
 vm.runInContext(watch,context);
 vm.runInContext(section(integration,"function storeMarketQuote(","const schwabOrigin="),context);
 vm.runInContext(section(research,"function calendarEntries(",'window.addEventListener("focus"'),context);
 context.window.marketRefreshWatchlistQuotes=async symbols=>{calls.refresh.push(copy(symbols));return {message:"Quote refresh complete."};};
 return {context,state,calls,node,watch:context.window.marketWatchlistAlerts};
}
const q=(price=106,prev=100,over={})=>({price,previousClose:prev,asof:new Date().toISOString(),currency:"USD",source:"Charles Schwab",...over});
const run=(ctx,cmd)=>vm.runInContext(cmd,ctx);
test("deduplicates group membership, preserves exact symbols and skips exchange-qualified diagnostics",()=>{
 const f=fixture();
 assert.deepEqual(copy(f.watch.eligibleSymbols()),["ABC","XYZ","ENH.OL","QQQ.US"]);
 assert.deepEqual([...f.watch.members().get("XYZ")],["Income","Energy"]);
 assert.deepEqual(copy(f.watch.earningsTargets()),[{symbol:"ABC",calendarSymbol:"ABC"},{symbol:"XYZ",calendarSymbol:"XYZ"},{symbol:"QQQ.US",calendarSymbol:"QQQ"}]);
});
test("shared quote cache records independent portfolio and watchlist daily/range alerts",()=>{
 const f=fixture();f.context.quote=q(106,100,{week52Low:50,week52High:106});
 assert.equal(run(f.context,'storeMarketQuote("ABC",quote)'),true);
 assert.equal(f.state.portfolioAlerts.length,2);assert.equal(f.state.watchlistAlerts.length,2);
 f.context.quote=q(95,100,{week52Low:95,week52High:120});
 run(f.context,'storeMarketQuote("XYZ",quote)');
 assert.equal(f.state.portfolioAlerts.length,2);assert.equal(f.state.watchlistAlerts.length,4);
 run(f.context,'storeMarketQuote("XYZ",quote)');
 assert.equal(f.state.watchlistAlerts.length,4);
 f.watch.render();assert.equal(f.node("dashboardWatchlistAlertsCount").textContent,"4");
 assert.match(f.node("dashboardWatchlistAlertsList").innerHTML,/Income, Energy/);
});
test("dismissal is independent, survives repeated quotes, and retains visibility only for current groups",async()=>{
 const f=fixture();f.context.quote=q();run(f.context,'storeMarketQuote("ABC",quote)');
 const id=f.state.watchlistAlerts[0].id;
 await f.watch.dismiss([id]);assert.equal(f.watch.visible().length,0);assert.equal(f.state.portfolioAlerts[0].dismissed,false);
 run(f.context,'storeMarketQuote("ABC",quote)');assert.equal(f.watch.visible().length,0);
 f.context.quote=q(94,100);run(f.context,'storeMarketQuote("XYZ",quote)');assert.equal(f.watch.visible().length,1);
 f.state.focusGroups.forEach(g=>g.symbols=g.symbols.filter(x=>x!=="XYZ"));assert.equal(f.watch.visible().length,0);
});
test("cached quote scan respects freshness, currency, and qualified diagnostics; coverage is truthful",()=>{
 const f=fixture();const old=new Date(Date.now()-6*86400000).toISOString();
 f.state.marketQuotes={ABC:q(),XYZ:q(110,100,{asof:old}),"ENH.OL":q(110,100,{currency:"USD"}),"QQQ.US":q(100,100),"ABC:XTSE":q()};
 assert.equal(f.watch.scanCached(),1);assert.equal(f.watch.scanCached(),0);
 assert.deepEqual(copy(f.watch.coverage()),{total:5,eligible:4,unsupported:1,usable:2,daily:2,range:0,latest:f.state.marketQuotes.ABC.asof>f.state.marketQuotes["QQQ.US"].asof?f.state.marketQuotes.ABC.asof:f.state.marketQuotes["QQQ.US"].asof});
 assert.equal(f.watch.visible()[0].symbol,"ABC");
 const nok=q(110,100,{currency:"NOK",source:"EODHD"});
 assert.equal(f.watch.recordQuote("ENH.OL",nok,null,null),1);
 assert.equal(f.watch.recordQuote("ENH.OL",q(),null,null),0);
});
test("one Finnhub calendar request serves both scopes with independent earnings dismissals and no Oslo/diagnostic guesses",async()=>{
 const f=fixture();await f.context.window.marketEarningsRefresh(true);
 assert.equal(f.calls.calendar,1);assert.equal(f.state.portfolioAlerts.filter(a=>a.rule==="earnings").length,1);
 assert.deepEqual(copy(f.state.watchlistAlerts.map(a=>a.symbol)).sort(),["ABC","QQQ.US","XYZ"]);
 const id=f.state.watchlistAlerts.find(a=>a.symbol==="ABC").id;await f.watch.dismiss([id]);
 await f.context.window.marketEarningsRefresh();assert.equal(f.calls.calendar,1);
 await f.context.window.marketEarningsRefresh(true);assert.equal(f.calls.calendar,2);
 assert.equal(f.state.portfolioAlerts.find(a=>a.symbol==="ABC").dismissed,false);
 assert.equal(f.state.watchlistAlerts.find(a=>a.symbol==="ABC").dismissed,true);
 assert.equal(f.state.watchlistAlerts.find(a=>a.symbol==="XYZ").hour,"bmo");
 const saved=copy(f.state.watchlistAlerts);f.calls.failCalendar=true;await f.context.window.marketEarningsRefresh(true);
 assert.deepEqual(copy(f.state.watchlistAlerts),saved);assert.match(f.context.window.marketWatchlistEarningsNotice,/unavailable/);
});
test("calendar works for watchlists even without holdings and failed dismiss save rolls back",async()=>{
 const f=fixture();f.state.holdings=[];
 await f.context.window.marketEarningsRefresh(true);
 assert.equal(f.calls.calendar,1);assert.equal(f.state.portfolioAlerts.length,0);assert.equal(f.state.watchlistAlerts.length,3);
 const id=f.state.watchlistAlerts[0].id;f.calls.fail=true;await f.watch.dismiss([id]);
 assert.equal(f.state.watchlistAlerts[0].dismissed,false);
});
test("all-watchlist refresh is explicit and deduplicated; panels open exclusively",async()=>{
 const f=fixture();f.node("dashboardWatchlistAlertsToggle").onclick();
 assert.equal(f.node("dashboardWatchlistAlertsPanel").hidden,false);assert.equal(f.node("dashboardAlertsPanel").hidden,true);
 assert.equal(f.calls.refresh.length,0);
 await f.watch.refreshAll();assert.deepEqual(f.calls.refresh,[["ABC","XYZ","ENH.OL","QQQ.US"]]);
 run(f.context,"togglePortfolioAlerts(true)");
 assert.equal(f.node("dashboardWatchlistAlertsPanel").hidden,true);assert.equal(f.node("dashboardAlertsPanel").hidden,false);
});
test("script order, separate buttons, no broad refresh added to portfolio's refresh all",()=>{
 assert.ok(index.includes('🔔 Portfolio Alerts'));
 assert.ok(index.includes('🔔 Watchlist Alerts'));
 const ids=[...index.matchAll(/\bid="(dashboardWatchlist\w+)"/g)].map(x=>x[1]);
 assert.equal(ids.length,new Set(ids).size);
 assert.ok(index.indexOf("js/watchlist-alerts.js?v=")<index.indexOf("js/integrations.js?v="));
 assert.ok(index.indexOf("js/integrations.js?v=")<index.indexOf("js/security-research.js?v="));
 const line=index.split("\n").find(x=>x.startsWith(' $("dashboardRefreshAll").onclick')||x.startsWith('$("dashboardRefreshAll").onclick'));
 assert.ok(line&&!line.includes("marketRefreshWatchlistQuotes"));
});
