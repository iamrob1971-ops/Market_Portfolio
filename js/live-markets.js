(function(){
"use strict";
const $=id=>document.getElementById(id),safe=v=>esc(String(v??"")),num=v=>Number(v).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2}),symok=s=>/^[A-Z][A-Z0-9.-]{0,14}(?::[A-Z0-9]{4})?$/.test(s);
const WATCHLIST_GROUP_LIMIT=20,LIVE_STREAM_LIMIT=20;
const stocks=()=>[...new Set(holdings().filter(h=>h.kind!=="money").map(holdingQuoteKey).filter(Boolean))].sort();
function init(){if(!Array.isArray(state.focusGroups))state.focusGroups=[{id:"focus",name:"Focus",symbols:[]}]}
function addPage(id,name,html){const button=document.createElement("button");button.dataset.tab=id;button.textContent=name;document.querySelector("nav").append(button);const panel=document.createElement("section");panel.id=id;panel.className="tab";panel.innerHTML=html;document.querySelector("main").append(panel);button.onclick=()=>{document.querySelectorAll(".tab").forEach(t=>t.classList.toggle("show",t===panel));document.querySelectorAll("nav button").forEach(t=>t.classList.toggle("active",t===button))};return panel}
addPage("live-focus","Watchlists & Live",'<div class="card"><h2>Focus Watchlists</h2><p>Each group supports up to 20 tickers. Create as many groups as needed. Watchlists automatically synchronize to SharePoint when connected. No brokerage trades occur.</p><p id="fw-sync-status" class="muted" role="status">Watchlists: checking local data…</p><div class="actions"><button type="button" class="btn secondary" id="fw-sync-retry">Sync watchlists now</button><button type="button" class="btn secondary" id="fw-sync-local" hidden>Keep this device version</button><button type="button" class="btn secondary" id="fw-sync-cloud" hidden>Use SharePoint version</button></div><div class="formgrid"><label>Group<select id="fw-group"></select></label><label>Group name<input id="fw-group-name" placeholder="New or renamed group"></label><label>Symbol<input id="fw-symbol" placeholder="NVDA or DOFG.OL"></label><label>From my holdings<select id="fw-holdings"></select></label></div><div class="actions"><button class="btn secondary" id="fw-create">Create group</button><button class="btn secondary" id="fw-rename">Rename selected group</button><button class="btn secondary" id="fw-add">Add symbol</button><button class="btn secondary" id="fw-add-held">Add holding</button><button class="btn secondary" id="fw-del-group">Delete group</button></div><div id="fw-list"></div></div><div class="card"><div class="row"><h2>Watchlist quotes &amp; live stream</h2><label style="display:flex;align-items:center;gap:8px;margin:0">Show group <select id="fw-view-group" style="width:auto;min-width:155px"><option value="">All groups</option></select></label></div><p>One browser WebSocket for up to 20 eligible symbols in the displayed group. All groups displays every ticker but streams only the first 20 eligible symbols; select a group to change the stream. Trades can be sparse, come from a limited exchange feed, and need not match a consolidated brokerage quote.</p><div class="actions"><button class="btn" id="fw-start">Start live updates</button><button class="btn secondary" id="fw-stop">Stop</button><button class="btn secondary" id="fw-close-refresh">Load prior closes</button><button class="btn secondary" id="fw-refresh-quotes">Refresh watchlist</button><button class="btn secondary" id="fw-apply">Apply streamed prices to holdings</button></div><p id="fw-status" class="muted" role="status">Disconnected. Enter Finnhub token in Price Refresh.</p><details><summary>Customize watchlist columns</summary><div id="fw-columns" class="actions"></div></details><div id="fw-table"></div><small>Change and % change compare the latest streamed trade (or saved price when no trade has arrived) with the available previous-close reference (Schwab or Finnhub). Use Load prior closes to request separate REST quotes (spaced to respect rate limits; all displayed eligible symbols are checked). 52-week range and dividend yield use available Schwab fundamentals; annual dividend / last price when available, otherwise provider yield. Missing data is shown as —. Group filter changes the displayed rows and active stream subscriptions. Refresh watchlist retrieves quotes for all displayed symbols in batches. A trade is not a consolidated closing quote. No reference = no calculated change.</small><small>Connection closes when this browser tab is hidden and resumes when visible unless stopped. No stream changes your saved holdings without applying.</small></div>');
const isEod=s=>/\.(OL|US)$/.test(s)||!!state.quoteProviderOverrides?.[s];
const streamable=s=>!s.includes(":")&&!isEod(s);
const focusSymbols=()=>[...new Set((state.focusGroups||[]).flatMap(g=>g.symbols||[]))];
const visibleSymbols=()=>{const id=$("fw-view-group").value;return id?[...new Set((state.focusGroups.find(g=>g.id===id)?.symbols||[]))]:focusSymbols()};
const streamedSymbols=()=>visibleSymbols().filter(streamable).slice(0,LIVE_STREAM_LIMIT);
function group(){return state.focusGroups.find(g=>g.id===$("fw-group").value)}
function watchEditable(){if(window.marketConfigSync?.watchlistConflict()){alert("Resolve the watchlist conflict before editing.");return false;}return true;}
async function saveWatch(){window.marketConfigSync?.markWatchlist();await save();void window.marketConfigSync?.syncWatchlist();}
function renderGroups(){
 init();let select=$("fw-group"),prior=select.value;select.innerHTML=state.focusGroups.map(g=>'<option value="'+safe(g.id)+'">'+safe(g.name)+'</option>').join("");if(state.focusGroups.some(g=>g.id===prior))select.value=prior;
 const view=$("fw-view-group"),viewPrior=view.value;view.replaceChildren(new Option("All groups",""),...state.focusGroups.map(g=>new Option(g.name,g.id)));view.value=state.focusGroups.some(g=>g.id===viewPrior)?viewPrior:"";
 const held=stocks(),h=$("fw-holdings"),old=h.value;h.innerHTML=held.map(t=>'<option value="'+safe(t)+'">'+safe(t)+'</option>').join("");if(held.includes(old))h.value=old;
 const g=group();$("fw-list").innerHTML='<p><strong>'+safe(g?.name||"Focus")+'</strong> ('+(g?.symbols?.length||0)+' / '+WATCHLIST_GROUP_LIMIT+' tickers)</p><div class="actions">'+(g?.symbols||[]).map(s=>'<button class="btn secondary" data-rm="'+safe(s)+'">'+safe(s)+' ×</button>').join("")+'</div>';
 renderLive();
 subscribeCurrent(true);
}
$("fw-group").onchange=renderGroups;
$("fw-view-group").onchange=()=>{renderLive();subscribeCurrent()};
$("fw-rename").onclick=async()=>{if(!watchEditable())return;const g=group();if(!g)return;const name=prompt("Rename watchlist group",g.name);if(name===null)return;const clean=name.trim().slice(0,50);if(!clean)return alert("Enter a group name.");if(state.focusGroups.some(x=>x.id!==g.id&&x.name.toLowerCase()===clean.toLowerCase()))return alert("Group name already exists.");const old=g.name;g.name=clean;try{await saveWatch();renderGroups();toast("Watchlist renamed")}catch(e){g.name=old;renderGroups();alert("Rename failed: "+e.message)}};
$("fw-create").onclick=async()=>{if(!watchEditable())return;init();let name=$("fw-group-name").value.trim().slice(0,50);if(!name)return alert("Enter a group name.");if(state.focusGroups.some(g=>g.name.toLowerCase()===name.toLowerCase()))return alert("Already exists.");const id=uid();state.focusGroups.push({id,name,symbols:[]});await saveWatch();renderGroups();$("fw-group").value=id;renderGroups();$("fw-group-name").value=""};
async function addSymbol(t){if(!watchEditable())return;init();let symbol=String(t||"").trim().toUpperCase();if(!symok(symbol))return alert("Invalid symbol.");let g=group();if(!g)return;if(g.symbols.includes(symbol))return alert("Already in this group.");if(g.symbols.length>=WATCHLIST_GROUP_LIMIT)return alert("This group already contains "+WATCHLIST_GROUP_LIMIT+" tickers. Select or create another group.");g.symbols.push(symbol);await saveWatch();renderGroups();subscribeCurrent();await refreshWatchlist([symbol])}
window.marketNewsAddWatchlist=async(raw,groupId)=>{
 if(!watchEditable())throw Error("Resolve the watchlist conflict before editing.");
 init();const symbol=String(raw||"").trim().toUpperCase(),g=state.focusGroups.find(x=>x.id===groupId);
 if(!symok(symbol)||symbol.includes(":")||!g)throw Error("Invalid security or watchlist.");
 if(g.symbols.includes(symbol))throw Error("Already in this group.");
 if(g.symbols.length>=WATCHLIST_GROUP_LIMIT)throw Error("This watchlist is full.");
 const previous=g.symbols.slice();g.symbols.push(symbol);
 try{await saveWatch();renderGroups();toast(symbol+" added to "+g.name+". Refresh quotes when ready.");}
 catch(e){g.symbols=previous;renderGroups();throw e;}
};
$("fw-add").onclick=()=>addSymbol($("fw-symbol").value);
$("fw-add-held").onclick=()=>addSymbol($("fw-holdings").value);
$("fw-del-group").onclick=async()=>{if(!watchEditable())return;let g=group();if(!g||!confirm("Delete watchlist group "+g.name+"? No holdings will be removed."))return;state.focusGroups=state.focusGroups.filter(x=>x!==g);if(!state.focusGroups.length)state.focusGroups=[{id:uid(),name:"Focus",symbols:[]}];await saveWatch();renderGroups();subscribeCurrent()};
$("fw-list").onclick=async e=>{if(!watchEditable())return;let b=e.target.closest("[data-rm]");if(!b)return;let g=group();g.symbols=g.symbols.filter(x=>x!==b.dataset.rm);await saveWatch();renderGroups();subscribeCurrent()};
const live=new Map(),closeReferences=new Map();let sock=null,manualStop=true,retry=null,retries=0,ticks=0,loadingCloses=false;
const streamStatus=s=>$("fw-status").textContent=s;
function getPrice(s){const q=state.marketQuotes?.[s];if(q&&Number(q.price)>0&&marketQuoteAgeOK(q.asof))return q;if(isEod(s))return null;const t=live.get(s);if(t)return t;let h=holdings().find(h=>h.symbol.toUpperCase()===s&&(!h.currency||h.currency==="USD"));return h?{price:effectivePrice(h),asof:h.quoteAsOf||null,source:h.quoteSource||"Saved"}:null}
const money2=n=>Number(n).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
function reference(s){return closeReferences.get(s)||null}
const watchColumns=[["symbol","Symbol / Research"],["last","Last"],["prior","Prior close"],["change","Change"],["pct","Change %"],["volume","Volume"],["open","Day Open"],["high","Day High"],["low","Day Low"],["range","52-week range"],["yield","Dividend yield"],["source","Last source"],["time","Trade / price time"]];
const watchDefaults=watchColumns.filter(([k])=>!["open","high","low"].includes(k)).map(([k])=>k);
function renderLive(){
 const selected=Array.isArray(state.watchlistColumns)?state.watchlistColumns:watchDefaults,cols=watchColumns.filter(([k])=>k==="symbol"||selected.includes(k));
 $("fw-columns").innerHTML=watchColumns.map(([k,l])=>'<label><input type="checkbox" data-fw-col="'+k+'" '+(cols.some(c=>c[0]===k)?"checked":"")+' '+(k==="symbol"?"disabled":"")+'>'+l+'</label>').join("");
 const rows=visibleSymbols().map(s=>{
  const diagnostic=s.includes(":"),q=diagnostic?state.internationalWatchlistQuotes?.[s]:getPrice(s),cached=diagnostic?q:state.marketQuotes?.[s],f=diagnostic?q||{}:state.watchlistFundamentals?.[s]||{},code=diagnostic?(q?.currency||"unverified"):q?.currency||(s.endsWith(".OL")?"NOK":"USD");
  const price=n=>n!=null&&Number.isFinite(Number(n))?num(n)+" "+safe(code):"—";
  const last=Number(diagnostic?q?.lastPrice:q?.price),prev=Number(diagnostic?q?.previousClose:q?(q.previousClose??cached?.previousClose??reference(s)?.previousClose):null),delta=last>0&&prev>0?last-prev:null;
  const low=Number(f.week52Low),high=Number(f.week52High),annual=Number(f.annualDividend),yieldPct=annual>0&&last>0&&!isEod(s)?100*annual/last:f.dividendYieldPct??null;
  const research=diagnostic?"":' <button type="button" class="market-ai-row" data-ai-holding="'+safe(s)+'" title="Open AI research for '+safe(s)+'" aria-label="Open AI research for '+safe(s)+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="M19 14v6m-3-3h6M5 3v4M3 5h4"/></svg></button><button type="button" class="holding-note-icon '+(window.marketHasRowNote?.(s)?"has-note ":"")+'note-'+safe(window.marketRowNoteStatus?.(s)?.kind||"none")+'" data-row-note="'+safe(s)+'" title="'+safe(window.marketRowNoteStatus?.(s)?.label||"Add research note")+'" aria-label="Open ticker research note"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2Z"/>'+(window.marketHasRowNote?.(s)?'<path d="m8 10 3 3 5-5"/>':'<path d="M12 7v6m-3-3h6"/>')+'</svg></button>';
  const cells={symbol:'<div class="holding-ticker-layout"><div class="holding-ticker-name"><strong>'+safe(s)+'</strong></div><div class="holding-ticker-refresh"><button type="button" class="ticker-refresh" data-watchlist-refresh="'+safe(s)+'" title="Refresh '+safe(s)+'" aria-label="Refresh '+safe(s)+'">↻</button></div><div class="holding-ticker-ai">'+research+(window.marketSecurityNews?.button(s)||"")+'</div></div>',last:last>0?price(last):"—",prior:prev>0?price(prev):"—",change:delta==null?"—":'<span class="'+(delta>=0?"positive":"negative")+'">'+(delta>=0?"+":"")+price(delta)+'</span>',pct:delta==null?"—":(delta>=0?"+":"")+(100*delta/prev).toFixed(2)+"%",volume:cached?.totalVolume==null?"—":Number(cached.totalVolume).toLocaleString("en-US"),open:price(cached?.open),high:price(cached?.high),low:price(cached?.low),range:low>0&&high>=low?num(low)+" – "+price(high):"—",yield:yieldPct==null?"—":num(yieldPct)+"%",source:safe(q?.source||"Unavailable")+(diagnostic?" · diagnostic only":""),time:safe((q?.asof||q?.tradeTime)?new Date(q.asof||q.tradeTime).toLocaleString():"Unknown")};
  return '<tr>'+cols.map(([k])=>'<td>'+cells[k]+'</td>').join("")+'</tr>';
 });
 $("fw-table").innerHTML='<div class="tablewrap"><table><thead><tr>'+cols.map(([,l])=>'<th>'+l+'</th>').join("")+'</tr></thead><tbody>'+rows.join("")+'</tbody></table></div>';
}
$("fw-columns").onchange=async()=>{if(!watchEditable()){renderLive();return;}state.watchlistColumns=["symbol",...[...$("fw-columns").querySelectorAll("input:checked")].map(e=>e.dataset.fwCol).filter(k=>k!=="symbol")];await saveWatch();renderLive()};
let watchlistQuoteBusy=false;
async function refreshWatchlist(symbols){
 if(watchlistQuoteBusy){streamStatus("Another watchlist refresh is running. New symbols are saved; use Refresh watchlist to load their data.");return;}
 if(!symbols.length)return streamStatus("Add watchlist symbols first.");
 watchlistQuoteBusy=true;
 const button=$("fw-refresh-quotes");button.disabled=true;
 const toggleRows=disabled=>document.querySelectorAll("#fw-table [data-watchlist-refresh]").forEach(b=>b.disabled=disabled);
 toggleRows(true);streamStatus("Refreshing "+symbols.length+" watchlist ticker(s) and fundamentals…");
 try{const result=await window.marketRefreshWatchlistQuotes?.(symbols);streamStatus(result?.message||"Quote refresh unavailable.");renderLive()}catch(e){streamStatus("Watchlist refresh: "+e.message)}finally{watchlistQuoteBusy=false;button.disabled=false;toggleRows(false)}
}
$("fw-refresh-quotes").onclick=()=>void refreshWatchlist(visibleSymbols());
$("fw-table").addEventListener("click",e=>{const b=e.target.closest("[data-watchlist-refresh]");if(!b)return;e.preventDefault();void refreshWatchlist([b.dataset.watchlistRefresh])});
async function loadPriorCloses(){
 if(loadingCloses)return;
 const key=$("fh-key")?.value.trim();
 if(!key)return streamStatus("Enter your Finnhub API key under Price Refresh first.");
 const symbolsToLoad=visibleSymbols().filter(s=>symok(s)&&streamable(s));
 if(!symbolsToLoad.length)return streamStatus("Add watchlist symbols first.");
 loadingCloses=true;$("fw-close-refresh").disabled=true;
 let good=0,failed=0,stopped="";
 try{
  for(let i=0;i<symbolsToLoad.length;i++){
   const symbol=symbolsToLoad[i];
   streamStatus("Loading prior closes: "+(i+1)+" of "+symbolsToLoad.length+" ("+symbol+")");
   try{
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
    let response;
    try{response=await fetch("https://api.finnhub.io/api/v1/quote?symbol="+encodeURIComponent(symbol)+"&token="+encodeURIComponent(key),{cache:"no-store",signal:controller.signal})}
    finally{clearTimeout(timer)}
    if([401,403,429].includes(response.status)){
      stopped=" Stopped (HTTP "+response.status+"); check Finnhub entitlement or request limit.";failed++;
      break;
    }
    if(!response.ok)throw Error("HTTP "+response.status);
    const q=await response.json(),pc=Number(q.pc);
    if(!(pc>0))throw Error("No valid prior close");
    closeReferences.set(symbol,{previousClose:pc,fetchedAt:new Date().toISOString(),source:"Finnhub REST /quote"});
    good++;
   }catch(e){failed++}
   renderLive();
   if(i<symbolsToLoad.length-1)await new Promise(resolve=>setTimeout(resolve,1500));
  }
  streamStatus("Prior-close references: "+good+" loaded, "+failed+" unavailable, "+(symbolsToLoad.length-good-failed)+" not attempted."+stopped+" Stream "+(sock&&sock.readyState===WebSocket.OPEN?"connected":"not connected")+".");
 }finally{loadingCloses=false;$("fw-close-refresh").disabled=false}
}
$("fw-close-refresh").onclick=()=>void loadPriorCloses();
document.addEventListener("market-quote-updated",()=>renderLive());
function streamCoverage(){const eligible=visibleSymbols().filter(streamable).length,n=streamedSymbols().length;return n+" / "+eligible+" eligible symbols"+(eligible>LIVE_STREAM_LIMIT?" (live cap; select a group to stream its tickers)":"")}
function subscribeCurrent(quiet=false){if(!sock||sock.readyState!==WebSocket.OPEN)return;let before=new Set(sock._symbols||[]),want=new Set(streamedSymbols());let changed=false;for(let s of before)if(!want.has(s)){sock.send(JSON.stringify({type:"unsubscribe",symbol:s}));changed=true}for(let s of want)if(!before.has(s)){sock.send(JSON.stringify({type:"subscribe",symbol:s}));changed=true}sock._symbols=[...want];if(!quiet||changed)streamStatus("Connected; "+streamCoverage()+"; "+ticks+" trade updates received.")}
function closeStream(stop){manualStop=stop;if(retry){clearTimeout(retry);retry=null}if(sock){let old=sock;sock=null;old.onclose=null;old.close()}streamStatus(stop?"Stopped.":"Paused: page not visible.")}
function openStream(){if(document.hidden)return;if(sock)return;let key=$("fh-key")?.value.trim();if(!key)return streamStatus("Enter Finnhub API key in Price Refresh first.");if(!streamedSymbols().length)return streamStatus("Select a group with eligible live-stream symbols first.");manualStop=false;
 try{const ws=new WebSocket("wss://ws.finnhub.io?token="+encodeURIComponent(key));sock=ws;ws._symbols=[];streamStatus("Connecting...");
 ws.onopen=()=>{if(sock!==ws)return;retries=0;subscribeCurrent()};
 ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return}if(m.type!=="trade"||!Array.isArray(m.data))return;let allowed=new Set(ws._symbols||[]),changed=false;for(let p of m.data){let s=String(p.s||"").toUpperCase(),price=Number(p.p),time=Number(p.t);if(!allowed.has(s)||!(price>0)||!Number.isFinite(time))continue;live.set(s,{price,asof:new Date(time).toISOString(),source:"Finnhub streamed trade"});ticks++;changed=true}if(changed){renderLive();streamStatus("Live; "+streamCoverage()+"; "+ticks+" trade updates; last "+new Date().toLocaleTimeString())}};
 ws.onerror=()=>{if(sock===ws)streamStatus("WebSocket connection / entitlement error.")};
 ws.onclose=e=>{if(sock!==ws)return;sock=null;if(!manualStop&&!document.hidden&&retries<5){let ms=Math.min(30000,1500*2**retries++);streamStatus("Disconnected ("+e.code+"); retrying in "+Math.round(ms/1000)+"s");retry=setTimeout(()=>{retry=null;openStream()},ms)}else streamStatus("Disconnected; use Start to retry.")};
 }catch(e){streamStatus("WebSocket unavailable: "+e.message)}
}
$("fw-start").onclick=openStream;$("fw-stop").onclick=()=>closeStream(true);
document.addEventListener("visibilitychange",()=>{if(document.hidden)closeStream(false);else if(!manualStop)openStream()});
$("fw-apply").onclick=async()=>{const selected=focusSymbols().filter(s=>streamable(s)&&live.has(s));if(!selected.length)return alert("No streamed trades received.");if(!confirm("Apply latest trades for "+selected.length+" symbols to matching holdings?"))return;let updated=0;for(let s of selected){let q=live.get(s);for(let h of state.holdings.filter(h=>h.symbol.toUpperCase()===s&&h.kind!=="money"&&!["snaptrade","schwab"].includes(h.source)&&!state.accounts.some(a=>a.id===h.accountId&&["snaptrade","schwab"].includes(a.connected?.provider)))){h.price=q.price;h.marketValue=null;h.quoteSource=q.source;h.quoteAsOf=q.asof;updated++}}await save();toast(updated+" manual positions repriced; connected brokerage positions unchanged")};
addPage("real-indexes","Actual Indexes",'<div class="card"><h2>Actual Dow, S&P 500 and Nasdaq Composite</h2><p>Tests the FMP individual quote endpoint for ^DJI, ^GSPC and ^IXIC, not the paid batch endpoint. Index points, not ETFs. Verify free-plan entitlement and freshness.</p><div class="formgrid"><label>FMP key (session only)<input id="fmp-key" type="password" autocomplete="off"></label><label>Auto interval<select id="fmp-interval"><option value="360000" selected>6 minutes (recommended)</option><option value="480000">8 minutes</option><option value="600000">10 minutes</option></select></label></div><div class="actions"><button class="btn" id="fmp-start">Enable visible-only auto updates</button><button class="btn secondary" id="fmp-test">Test once</button><button class="btn secondary" id="fmp-stop">Stop</button></div><p id="fmp-status" class="muted">No index provider connected.</p><div id="fmp-results"></div><small>Auto: weekdays 9:30 a.m.–4 p.m. ET, only while this page is visible. Three individual requests per refresh. About 195–198 calls for a six-minute trading-day cadence. Conservative 210-call browser budget; other device and account usage also counts. This is not a guaranteed licensed real-time exchange feed.</small></div>');
let timer=null,enabled=false,lastQuery=0,pending=false,used=0;
const indexes=[["^DJI","Dow Jones Industrial Average"],["^GSPC","S&P 500"],["^IXIC","Nasdaq Composite"]];
function marketOpen(){const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short",hour:"2-digit",minute:"2-digit",hour12:false}).formatToParts(new Date()).filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));let t=Number(parts.hour)*60+Number(parts.minute);return !["Sat","Sun"].includes(parts.weekday)&&t>=570&&t<=960}
function budget(){
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const d=Object.fromEntries(parts.filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));
 const key="portfolio-index-individual-"+d.year+"-"+d.month+"-"+d.day;
 let count=used;try{count=Number(sessionStorage.getItem(key))||0}catch(e){}
 return {key,count};
}
function consume(){const b=budget();used=b.count+1;try{sessionStorage.setItem(b.key,String(used))}catch(e){}}
const fmtChange=n=>Number.isFinite(n)?(n>0?"+":"")+num(n):"—";
function renderIndexes(){let data=state.indexQuotes||{},rows=indexes.map(([symbol,name])=>{let v=data[symbol],p=Number(v?.price),c=v?.change===null?NaN:Number(v?.change),pct=Number.isFinite(c)&&p-c!==0?100*c/(p-c):NaN;return '<tr><td>'+safe(name)+'</td><td>'+(p>0?num(p):"—")+'</td><td>'+fmtChange(c)+'</td><td>'+(Number.isFinite(pct)?pct.toFixed(2)+"%":"—")+'</td><td>'+safe(v?.asof?new Date(v.asof).toLocaleString():v?.fetchedAt?"Fetched "+new Date(v.fetchedAt).toLocaleString()+" (quote time not supplied)":"—")+'</td></tr>'}).join("");const html='<table><thead><tr><th>Index</th><th>Points</th><th>Change</th><th>% Chg</th><th>As of</th></tr></thead><tbody>'+rows+'</tbody></table>';$("fmp-results").innerHTML=html;const dashboard=$("fmp-dashboard");if(dashboard)dashboard.innerHTML=html}
async function fetchIndexes(force,onlySymbol){
 if(pending||document.hidden||(!force&&!marketOpen()))return;
 const key=$("fmp-key").value.trim();
 if(!key){enabled=false;return $("fmp-status").textContent="Enter FMP key for individual index quotes."}
 const interval=Number($("fmp-interval").value);
 if(Date.now()-lastQuery<20000){$("fmp-status").textContent="Wait 20 seconds between index tests.";return {error:"Wait 20 seconds between FMP index refreshes."}}
 if(!force&&Date.now()-lastQuery<interval)return;
 const targets=onlySymbol?indexes.filter(([symbol])=>symbol===onlySymbol):indexes;
 if(!targets.length)return {error:"Unknown index symbol"};
 if(budget().count+targets.length>210){enabled=false;return {error:"Conservative 210-call browser budget reached."}}
 pending=true;lastQuery=Date.now();
 let hits=0,errors=[],updates={};
 try{
  for(const [symbol,label] of targets){
   if(budget().count>=210){errors.push("Daily browser request allowance reached.");break}
   consume();
   $("fmp-status").textContent="Testing "+label+" via /stable/quote ("+budget().count+" calls today)...";
   try{
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);
    let response;
    try{response=await fetch("https://financialmodelingprep.com/stable/quote?symbol="+encodeURIComponent(symbol)+"&apikey="+encodeURIComponent(key),{cache:"no-store",signal:ctrl.signal})}
    finally{clearTimeout(timer)}
    if(!response.ok){
     errors.push(label+": HTTP "+response.status+(response.status===402?" — plan does not include this endpoint":""));
     if([401,402,403,429].includes(response.status)){enabled=false;break}
     continue;
    }
    const body=await response.json();
    const q=Array.isArray(body)?body.find(row=>String(row.symbol||"").toUpperCase()===symbol):null;
    if(!(Number(q?.price)>0)){errors.push(label+": no usable index quote returned");continue}
    let asof=null;
    if(q.timestamp!==null&&q.timestamp!==undefined&&Number(q.timestamp)>0){
      const ts=Number(q.timestamp);asof=new Date(ts>1e11?ts:ts*1000).toISOString()
    }
    let change=q.change===null||q.change===undefined?null:Number(q.change);
    if(!Number.isFinite(change))change=null;
    updates[symbol]={price:Number(q.price),change,asof,fetchedAt:new Date().toISOString(),source:"FMP individual index quote"};hits++;
   }catch(e){errors.push(label+": "+(e?.name==="AbortError"?"timeout":String(e.message||e)))}
   if(symbol!==targets[targets.length-1][0])await new Promise(resolve=>setTimeout(resolve,350));
  }
  if(hits){
   state.indexQuotes={...(state.indexQuotes||{}),...updates};
   await save();renderIndexes();
   $("fmp-status").textContent=hits+" of "+targets.length+" index quotes updated; "+budget().count+" browser calls today."+(errors.length?" Issues: "+errors.join("; "):"");
  }else{
   enabled=false;
   $("fmp-status").textContent="No valid actual index quotes. "+errors.join("; ")+" Auto stopped; previously saved data untouched.";
  }
  if(errors.length)enabled=false;
 }finally{pending=false}
 return hits?{ok:true}:{error:"No valid index quote: "+errors.join("; ")};
}
window.marketIndexRefresh=async symbol=>{
 if(!$("fmp-key").value.trim())return {error:"Enter your FMP API key under Actual Indexes first."};
 if(pending)return {error:"An index refresh is already running."};
 return fetchIndexes(true,symbol);
};
function startTimer(){if(timer)clearInterval(timer);timer=setInterval(()=>{if(enabled&&!document.hidden)void fetchIndexes(false)},15000)}
$("fmp-start").onclick=()=>{if(!$("fmp-key").value.trim())return alert("Enter FMP key.");enabled=true;startTimer();if(marketOpen())void fetchIndexes(true);else $("fmp-status").textContent="Auto enabled for regular market hours. Use Test once to check individual index access now."};
$("fmp-test").onclick=()=>void fetchIndexes(true);
$("fmp-stop").onclick=()=>{enabled=false;if(timer)clearInterval(timer);timer=null;$("fmp-status").textContent="Automatic refresh stopped."};
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&enabled)void fetchIndexes(false)});
const prior=render;render=function(){prior();renderGroups();renderIndexes()};renderGroups();renderIndexes();
})();