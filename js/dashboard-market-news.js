/* Dashboard market news: shared local archive, explicit one-query retrieval, no financial records sent. */
(()=>{
"use strict";
const news=window.marketNews,service=window.marketNewsService,$=id=>document.getElementById(id);
const panel=$("dashboardMarketNewsPanel"),toggle=$("dashboardMarketNewsToggle");
if(!news||!service||!panel||!toggle)return;
const DAY=86400000,BATCH=6,SCOPES=["portfolio","watchlist","macro"];
const topics=[
 ["overview","Market overview","Major financial market headlines, market-moving economic releases, central banks, equity and bond markets, commodities, currencies and global market developments"],
 ["rates","Rates & inflation","Federal Reserve and other major central banks, interest rate decisions, inflation CPI PCE, government bonds and Treasury yields, monetary policy"],
 ["growth","Growth & employment","Economic growth GDP, employment nonfarm payrolls unemployment, consumer spending retail sales, manufacturing PMI, recession indicators"],
 ["markets","Markets & currencies","Major global equity indices, stock market broad moves, government bond market, US dollar, exchange rates and major currencies"],
 ["commodities","Energy & commodities","Crude oil Brent WTI, natural gas, OPEC production decisions, gold silver, commodity prices and global supply disruptions"],
 ["policy","Policy & geopolitics","Trade tariffs sanctions, fiscal policy, government spending, geopolitical risks and global supply chain developments affecting financial markets"]
];
// Conservative headline-based tags: no general company headlines treated as macro news just because a search returned them.
const macroRules=[
 ["Rates & inflation",/\b(?:federal reserve|fed (?:rate|cuts?|hikes?|holds?|chair|minutes|meeting|decision|policy|officials?)|fomc|central banks?|ecb|bank of england|bank of japan|interest rates?|rate (?:cuts?|hikes?|decision)|inflation|consumer price index|producer price index|cpi|pce (?:inflation|price|data)|treasury yields?|bond yields?|monetary policy)\b/i],
 ["Growth & employment",/\b(?:gross domestic product|gdp|economic growth|recession|nonfarm payrolls|jobs report|jobless claims|unemployment (?:rate|claims|rises|falls)|labor market|retail sales|consumer spending|purchasing managers|manufacturing pmi|economic outlook)\b/i],
 ["Markets & currencies",/\b(?:s&p 500|dow jones|nasdaq composite|stock markets?|global (?:markets|equities|stocks)|wall street (?:rallies|falls|rises|slides|gains|slips|opens|closes)|equity markets?|bond markets?|u\.?s\.? dollar|dollar index|exchange rates?|forex|currency markets?)\b/i],
 ["Energy & commodities",/\b(?:oil prices?|crude prices?|crude oil (?:prices?|futures|supply|demand)|brent crude|wti crude|opec(?:\+)?|natural gas prices?|gold prices?|silver prices?|commodity prices?|commodity markets?|oil (?:supply|demand|output))\b/i],
 ["Policy & geopolitics",/\b(?:trade wars?|trade tariffs?|tariff (?:hikes?|cuts?|deal|policy|rates?|announcement)|new tariffs|trade sanctions?|economic sanctions|fiscal policy|government shutdown|debt ceiling|global supply chains?|geopolitical risks?)\b/i]
];
function macroTags(r){return macroRules.filter(([,pattern])=>pattern.test(String(r.title||""))).map(([label])=>label);}
function portfolioSymbols(){
 const result=new Set();for(const h of holdings()){
  if(h.kind==="money"||!Number.isFinite(Number(h.quantity))||Number(h.quantity)===0)continue;
  const symbol=news.normalizeSymbol(h.kind==="option"?h.option?.underlying:holdingQuoteKey(h));if(symbol)result.add(symbol);
 }return [...result].sort();
}
function watchlistMembers(){
 const map=new Map();for(const g of Array.isArray(state.focusGroups)?state.focusGroups:[])for(const raw of Array.isArray(g.symbols)?g.symbols:[]){
  const s=news.normalizeSymbol(raw);if(!s)continue;if(!map.has(s))map.set(s,new Set());map.get(s).add(String(g.name||"Unnamed watchlist"));
 }return map;
}
function batches(symbols){const list=[];for(let i=0;i<symbols.length;i+=BATCH)list.push(symbols.slice(i,i+BATCH));return list;}
function tickerQuery(symbols){
 if(!symbols.length)return "";
 const names=symbols.map(s=>{const info=news.securityInfo(s),name=String(info.name||"").replace(/[\r\n\t]/g," ").trim().slice(0,29);return s+(s.endsWith(".OL")?" (Oslo)":"")+(name?" "+name:"");});
 const query="Recent material company news, earnings, guidance, dividends, catalysts and sector developments for any of: "+names.join("; ");
 // Keep all tickers in the batch, even when company names exhaust the gateway's 400-character limit.
 return query.length<=400?query:"Recent material company news, earnings, guidance, dividends, catalysts and sector developments for any of: "+symbols.join("; ");
}
const isFresh=(r,now=Date.now())=>{const t=Date.parse(r.publishedAt);return Number.isFinite(t)&&t<=now&&now-t<=7*DAY;};
function classify(r,portfolio,watchlist,dict){
 const strong=news.matches(r,dict).filter(x=>x.kind==="direct"||x.kind==="mention");
 const only=set=>strong.filter(x=>set.has(x.symbol));
 return {r,portfolio:only(portfolio),watchlist:only(watchlist),macro:macroTags(r)};
}
function countRecent(items,now=Date.now()){
 const c={portfolio:0,watchlist:0,macro:0,total:0};for(const x of items)if(isFresh(x.r,now)){let any=false;for(const s of SCOPES)if(x[s].length){c[s]++;any=true;}if(any)c.total++;}return c;
}
let scope="portfolio",busy=false,limit=30,generated="",controlKey="",cache=null,archiveVersion=0;
const latest=new Map(),drafts=new Map(),scopeButtons=[...panel.querySelectorAll("[data-mn-scope]")];
const stateNow=()=>{const portfolio=portfolioSymbols(),watch=watchlistMembers();return {portfolio,watch,symbols:scope==="portfolio"?portfolio:scope==="watchlist"?[...watch.keys()].sort():[]};};
const scopeKey=(s,ctx)=>s==="portfolio"?s+":"+ctx.portfolio.join(","):s==="watchlist"?s+":"+[...ctx.watch.keys()].sort().join(","):s;
function dataset(ctx){
 const dict=news.catalog(),key=JSON.stringify([archiveVersion,ctx.portfolio,[...ctx.watch].map(([s,g])=>[s,[...g]]),[...dict.values()]]);
 if(cache?.key===key)return cache.items;
 const p=new Set(ctx.portfolio),w=new Set(ctx.watch.keys());
 const seen=new Set(),items=[];for(const r of news.rows("archive")){if(seen.has(r.id))continue;seen.add(r.id);items.push(classify(r,p,w,dict));}
 cache={key,items};return items;
}
function desc(ctx,bs){
 if(scope==="macro")return "Major market developments · headline-based topic matching. Choose a topic to retrieve public sources.";
 const n=ctx.symbols.length;return (scope==="portfolio"?"Selected owner portfolio (all included accounts)":"All watchlist groups")+" · "+n+" unique supported securit"+(n===1?"y":"ies")+" · "+bs.length+" search batch"+(bs.length===1?"":"es")+". One search covers the selected batch only, not every holding or watched security.";
}
function selectOptions(el,items,preferred){el.replaceChildren(...items.map(([value,label])=>new Option(label,value)));el.value=items.some(([v])=>v===preferred)?preferred:(items[0]?.[0]||"");}
function suggestion(ctx){return scope==="macro"?(topics.find(x=>x[0]===$("mn-topic").value)||topics[0])[2]:tickerQuery(batches(ctx.symbols)[Number($("mn-batch").value)]||[]);}
function controls(ctx,force=false){
 const key=scopeKey(scope,ctx),bs=batches(ctx.symbols),changed=key!==controlKey;
 $("mn-scope-help").textContent=desc(ctx,bs);
 if(changed||force){
  const d=drafts.get(key);
  selectOptions($("mn-batch"),bs.map((b,i)=>[String(i),(i+1)+"/"+bs.length+" · "+b.join(", ")]),d?.batch);
  if(d?.topic)$("mn-topic").value=d.topic;
  controlKey=key;generated=suggestion(ctx);$("mn-query").value=d?.query??generated;
 }
 $("mn-batch-label").hidden=scope==="macro";$("mn-topic-label").hidden=scope!=="macro";$("mn-next").hidden=scope==="macro"||bs.length<2;
 $("mn-next").disabled=busy||!bs.length||Number($("mn-batch").value)>=bs.length-1;
 for(const id of ["mn-batch","mn-topic","mn-range","mn-depth","mn-query","mn-reset"])$(id).disabled=busy;
 $("mn-search").disabled=busy||!$("mn-query").value.trim()||(scope!=="macro"&&!ctx.symbols.length);
 scopeButtons.forEach(b=>{b.disabled=busy;b.setAttribute("aria-pressed",String(b.dataset.mnScope===scope));});
 const last=latest.get(key),opt=$("mn-view").querySelector('option[value="latest"]');opt.disabled=!last;if(!last&&$("mn-view").value==="latest")$("mn-view").value="week";
}
function remember(){if(controlKey)drafts.set(controlKey,{batch:$("mn-batch").value,topic:$("mn-topic").value,query:$("mn-query").value});}
function resetQuery(ctx){generated=suggestion(ctx);$("mn-query").value=generated;remember();controls(ctx);}
function updateBadge(items){
 const c=countRecent(items);$("dashboardMarketNewsCount").textContent=String(c.total);
 for(const s of SCOPES)panel.querySelector('[data-mn-count="'+s+'"]').textContent=String(c[s]);
}
function published(r){return r.publishedAt?new Date(r.publishedAt).toLocaleDateString():"Publication date unavailable";}
function node(tag,text,cls){const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;}
function action(text,fn){const b=node("button",text,"dashboard-icon-btn");b.type="button";b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){$("mn-status").textContent=e.message;}finally{b.disabled=false;}};return b;}
function article(x,ctx,view){
 const r=x.r,card=node("article",null,"mn-article"),h=node("h3"),a=node("a",r.title);
 try{a.href=news.canonical(r.url);}catch{return null;}a.target="_blank";a.rel="noopener noreferrer";h.append(a);
 card.append(h,node("p",(r.domain||"Source")+" · "+published(r)+(r.lastRetrievedAt?" · Retrieved "+new Date(r.lastRetrievedAt).toLocaleDateString():""),"muted mn-small"));
 const tags=node("div",null,"mn-actions mn-tags");
 if(scope==="macro"){for(const t of x.macro)tags.append(node("span",t,"mn-tag"));}
 else for(const m of x[scope]){
  const group=scope==="watchlist"?[...(ctx.watch.get(m.symbol)||[])].join(", "):"";
  const b=action(m.symbol+(m.kind==="mention"?" · mention":""),()=>window.marketSecurityNews?.open(m.symbol));b.title=(group?group+" · ":"")+m.evidence;tags.append(b);
 }
 if(!x[scope].length)tags.append(node("span","Unverified search result — not counted as related news","muted mn-small"));card.append(tags);
 if(r.content)card.append(node("p",r.content.length>360?r.content.slice(0,360)+"…":r.content,"mn-excerpt"));
 if(r.id){
  const bar=node("div",null,"mn-actions");bar.append(action(r.pinned?"Unpin":"Pin to SharePoint",()=>news.pin(r.id)));
  if(r.pending){bar.append(node("small",r.conflict?"Pin conflict":"Pin sync pending","muted"));if(r.conflict)bar.append(action("Use SharePoint status",()=>news.resolveCloud(r.id)));}
  card.append(bar);
 }else if(view==="latest")card.append(node("small","Not saved to local archive","muted"));
 return card;
}
function renderRows(ctx,items){
 const mode=$("mn-view").value,key=scopeKey(scope,ctx),last=latest.get(key),dict=news.catalog(),p=new Set(ctx.portfolio),w=new Set(ctx.watch.keys()),query=$("mn-filter").value.toLowerCase().trim();
 let selected=mode==="latest"?(last?.results||[]).map(r=>classify(r.id?news.get(r.id)||r:r,p,w,dict)):items.filter(x=>x[scope].length&&(mode==="pinned"?x.r.pinned:mode==="week"?isFresh(x.r):mode==="recent"?x.r.pinned||x.r.pending||news.age(x.r)<=45:true));
 const total=selected.length;selected=selected.filter(x=>{const text=[x.r.title,x.r.domain,x.r.content,...x.macro,...x.portfolio.map(m=>m.symbol),...x.watchlist.map(m=>m.symbol)].join(" ").toLowerCase();return query.split(/\s+/).every(t=>text.includes(t));});
 selected.sort((a,b)=>(Date.parse(b.r.publishedAt)||0)-(Date.parse(a.r.publishedAt)||0)||(Date.parse(b.r.lastRetrievedAt)||0)-(Date.parse(a.r.lastRetrievedAt)||0));
 const info=news.status();$("mn-count").textContent=selected.length+" of "+total+" articles · "+(mode==="latest"?"Latest search (unverified results labelled)":"Cached matches, newest published first")+" · "+info.pending+" pending pin change(s)"+(info.problem?" · "+info.problem:"");
 const list=$("mn-results");list.replaceChildren();for(const x of selected.slice(0,limit)){const el=article(x,ctx,mode);if(el)list.append(el);}
 if(!selected.length)list.append(node("p",query?"No articles match this filter.":"No cached articles match this view. Select Retrieve news to make an explicit search.","muted"));
 $("mn-more").hidden=selected.length<=limit;$("mn-more").textContent="Show "+Math.min(30,selected.length-limit)+" more articles";
 $("mn-sync").disabled=info.syncing;
}
function refresh(){try{const ctx=stateNow(),items=dataset(ctx);updateBadge(items);if(!panel.hidden){controls(ctx);renderRows(ctx,items);}}catch(e){if(!panel.hidden)$("mn-status").textContent="News view unavailable: "+e.message;}}
function close(restore=true){remember();panel.hidden=true;toggle.setAttribute("aria-expanded","false");if(restore)toggle.focus();}
function open(){togglePortfolioAlerts(false,false);window.marketWatchlistAlerts?.close(false);panel.hidden=false;toggle.setAttribute("aria-expanded","true");refresh();}
toggle.onclick=()=>panel.hidden?open():close();
$("dashboardMarketNewsClose").onclick=()=>close();
panel.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();close();}});
$("dashboardMarketNewsLibrary").onclick=()=>{close(false);document.querySelector('nav button[data-tab="market-intelligence"]')?.click();};
$("mn-topic").replaceChildren(...topics.map(([id,label])=>new Option(label,id)));
scopeButtons.forEach(b=>b.onclick=()=>{if(busy||scope===b.dataset.mnScope)return;remember();scope=b.dataset.mnScope;controlKey="";limit=30;$("mn-filter").value="";$("mn-view").value="week";$("mn-status").textContent="Ready · no search runs when switching views.";refresh();});
$("mn-query").oninput=()=>{remember();controls(stateNow());};
function changeSuggestion(){if($("mn-query").value!==generated&&$("mn-query").value.trim()&&!confirm("Replace your edited news query with the selected suggestion?")){const d=drafts.get(controlKey);if(d){$("mn-batch").value=d.batch;$("mn-topic").value=d.topic;}return;}resetQuery(stateNow());}
$("mn-batch").onchange=changeSuggestion;$("mn-topic").onchange=changeSuggestion;
$("mn-next").onclick=()=>{if(busy)return;$("mn-batch").value=String(Number($("mn-batch").value)+1);changeSuggestion();};
$("mn-reset").onclick=()=>resetQuery(stateNow());
$("mn-auth").onclick=()=>service.login();
$("mn-sync").onclick=()=>void news.sync();
$("mn-view").onchange=$("mn-filter").oninput=()=>{limit=30;refresh();};
$("mn-more").onclick=()=>{limit+=30;refresh();};
$("mn-form").onsubmit=async e=>{
 e.preventDefault();const ctx=stateNow(),key=scopeKey(scope,ctx),query=$("mn-query").value.trim();if(busy||!query||(scope!=="macro"&&!ctx.symbols.length))return;
 const requestedScope=scope,batch=scope==="macro"?$("mn-topic").selectedOptions[0]?.textContent:"Batch "+(Number($("mn-batch").value)+1)+"/"+batches(ctx.symbols).length;
 busy=true;remember();controls(ctx);$("mn-status").textContent="Retrieving public news · "+batch+"…";
 try{
  const d=await service.search({query,range:$("mn-range").value,depth:$("mn-depth").value,scope:requestedScope});latest.set(key,d);limit=30;
  if(scopeKey(scope,stateNow())===key){$("mn-view").querySelector('option[value="latest"]').disabled=false;$("mn-view").value="latest";$("mn-filter").value="";}
  $("mn-status").textContent=batch+" · "+service.summary(d)+" · Search may return unrelated articles; only identified matches count toward news badges.";
 }catch(e){$("mn-status").textContent=e.message+" · Cached articles retained.";}
 finally{busy=false;archiveVersion++;refresh();}
};
const changed=()=>{archiveVersion++;refresh();};
window.addEventListener("market-news-changed",changed);news.init.then(changed).catch(changed);
window.marketNewsDashboard={refresh,close,open,macroTags,portfolioSymbols,watchlistMembers,batches,tickerQuery,classify,countRecent,isFresh};
})();
