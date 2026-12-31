/* Watchlist alert view: independent local dismissals, shared quote/earnings providers. */
(()=>{
"use strict";
const $=id=>document.getElementById(id), records=()=>Array.isArray(state.watchlistAlerts)?state.watchlistAlerts:[];
const supported=s=>/^[A-Z][A-Z0-9.-]{0,14}$/.test(s),validSymbol=s=>/^[A-Z][A-Z0-9.-]{0,14}(?::[A-Z0-9]{4})?$/.test(s);
const currencyFor=s=>s.endsWith(".OL")?"NOK":"USD";
function members(){
 const map=new Map();
 for(const group of Array.isArray(state.focusGroups)?state.focusGroups:[]){
  const name=String(group.name||"Unnamed watchlist");
  for(const raw of Array.isArray(group.symbols)?group.symbols:[]){
   const symbol=String(raw||"").trim().toUpperCase();if(!validSymbol(symbol))continue;
   if(!map.has(symbol))map.set(symbol,new Set());
   map.get(symbol).add(name);
  }
 }
 return map;
}
function eligibleSymbols(){return [...members().keys()].filter(supported);}
function earningsTargets(){return eligibleSymbols().filter(s=>currencyFor(s)==="USD").map(symbol=>({symbol,calendarSymbol:symbol.replace(/\.US$/,"")}));}
function validQuote(symbol,q,now=Date.now()){
 return supported(symbol)&&!!q&&Number(q.price)>0&&marketQuoteAgeOK(q.asof,now)&&(q.currency||"USD")===currencyFor(symbol)&&(currencyFor(symbol)!=="NOK"||String(q.source||"").startsWith("EODHD"));
}
function recordQuote(symbol,q,priorRange,currentRange,now=Date.now()){
 if(!members().has(symbol)||!validQuote(symbol,q,now))return 0;
 const signals=portfolioAlertSignals(q,priorRange,currentRange,now);if(!signals.length)return 0;
 const currency=q.currency||"USD",day=new Intl.DateTimeFormat("en-CA",{timeZone:currency==="NOK"?"Europe/Oslo":"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(q.asof));
 const old=records(),next=old.filter(a=>!a.dismissed||now-Date.parse(a.asof)<30*86400000),ids=new Set(next.map(a=>a.id));
 let count=0;for(const signal of signals){
  const id=JSON.stringify([symbol,currency,signal.rule,day]);if(ids.has(id))continue;ids.add(id);
  next.push({...signal,id,symbol,currency,asof:q.asof,price:Number(q.price),source:q.source||"Market data",dismissed:false});count++;
 }
 if(count)state.watchlistAlerts=next;
 return count;
}
function scanCached(now=Date.now()){
 let count=0;for(const s of eligibleSymbols()){
  const q=state.marketQuotes?.[s];if(validQuote(s,q,now))count+=recordQuote(s,q,null,q.range52,now);
 }
 return count;
}
function visible(){
 const map=members();
 return records().filter(a=>{
  if(a.dismissed||a.inactive||!map.has(a.symbol)||!supported(a.symbol)||a.currency!==currencyFor(a.symbol))return false;
  if(a.rule!=="earnings")return true;const days=earningsDays(a.eventDate);return days!==null&&days>=0&&days<=7;
 }).sort((a,b)=>a.rule==="earnings"&&b.rule==="earnings"?a.eventDate.localeCompare(b.eventDate):a.rule==="earnings"?-1:b.rule==="earnings"?1:Date.parse(b.asof)-Date.parse(a.asof));
}
function coverage(now=Date.now()){
 const map=members(),eligible=[...map.keys()].filter(supported);let usable=0,daily=0,range=0,latest=null;
 for(const s of eligible){
  const q=state.marketQuotes?.[s];if(!validQuote(s,q,now))continue;
  usable++;if(Number(q.previousClose)>0)daily++;
  const r=q.range52;if(validHoldingRange(r,now)&&r.high>r.low&&r.currency===currencyFor(s)&&r.source===q.source)range++;
  if(Number.isFinite(Date.parse(q.asof))&&(!latest||Date.parse(q.asof)>Date.parse(latest)))latest=q.asof;
 }
 return {total:map.size,eligible:eligible.length,unsupported:map.size-eligible.length,usable,daily,range,latest};
}
let refreshing=false,refreshMessage="";
function render(){
 const host=$("dashboardWatchlistAlertsList");if(!host)return;
 const map=members(),alerts=visible(),c=coverage(),groups=(state.focusGroups||[]).length;
 $("dashboardWatchlistAlertsCount").textContent=String(alerts.length);
 $("dashboardWatchlistAlertsDismissAll").disabled=!alerts.length;
 $("dashboardWatchlistRefresh").disabled=refreshing||!c.eligible;
 $("dashboardWatchlistCoverage").textContent=c.total+" unique ticker"+(c.total===1?"":"s")+" across "+groups+" watchlist"+(groups===1?"":"s")+" · "+c.usable+"/"+c.eligible+" usable dated quotes (up to 5 days old) · "+c.daily+" with prior close · "+c.range+" with usable 52-week range"+(c.unsupported?" · "+c.unsupported+" exchange-qualified diagnostic ticker(s) excluded from alerts":"")+(c.latest?" · Latest dated quote: "+new Date(c.latest).toLocaleString():"")+".";
 $("dashboardWatchlistRefreshStatus").textContent=refreshMessage||"Refresh all watchlists to retrieve quotes for all eligible tickers. Opening this panel does not fetch quotes.";
 if(!window.marketEarningsBusy)$("dashboardWatchlistEarningsStatus").textContent=window.marketWatchlistEarningsNotice||(state.watchlistEarningsCheckedAt?"Finnhub calendar last checked "+new Date(state.watchlistEarningsCheckedAt).toLocaleString()+" · US tickers only; dates may change.":"Watchlist earnings calendar not checked. Check earnings or refresh prices.");
 host.innerHTML=alerts.length?alerts.map(a=>{
  const earnings=a.rule==="earnings",days=earnings?earningsDays(a.eventDate):null;
  const detail=earnings?esc(a.eventDate+" · "+earningsCountdown(days)+" · "+earningsSession(a.hour)+" · "+a.source+" · calendar date may change"):(state.dashboardPrivacyHidden?"":esc(currencyMoney(a.price,a.currency)+" · "+(a.move==null?"Reference "+currencyMoney(a.reference,a.currency):(a.move>0?"+":"")+pct(a.move)+" vs previous close"))+" · ")+esc(new Date(a.asof).toLocaleString()+" · "+a.source);
  return '<div class="dashboard-alert-item"><div><strong>'+esc(a.symbol)+' · <span '+(earnings?'style="color:var(--dash-accent)"':'class="'+(a.tone==="positive"?"positive":"negative")+'"')+'>'+esc(earnings?"Earnings · "+earningsCountdown(days):a.label)+'</span></strong><small>'+detail+'</small><small>Watchlists: '+esc([...map.get(a.symbol)].join(", "))+'</small></div><div style="display:flex;align-items:center;gap:6px">'+(window.marketSecurityNews?.button(a.symbol)||"")+'<button type="button" class="dashboard-icon-btn" data-dismiss-watchlist-alert="'+esc(a.id)+'">Dismiss</button></div></div>';
 }).join(""):'<p class="muted">'+(c.total?"No undismissed watchlist alerts. Check quote coverage or refresh for updated data.":"Add securities in Watchlists &amp; Live to start monitoring.")+'</p>';
}
async function dismiss(ids){
 const changed=records().filter(a=>ids.includes(a.id)&&!a.dismissed);if(!changed.length)return;
 changed.forEach(a=>a.dismissed=true);try{await save();}catch(e){changed.forEach(a=>a.dismissed=false);render();toast("Could not save watchlist alert dismissal: "+e.message);}
}
async function seedCached(){
 const previous=state.watchlistAlerts;
 if(scanCached()){
  const staged=state.watchlistAlerts;
  try{await save();}catch(e){if(state.watchlistAlerts===staged)state.watchlistAlerts=previous;render();toast("Could not save cached watchlist alerts: "+e.message);}
 }
}
async function initializeCached(){await seedCached();await window.marketEarningsRefresh?.();}
function close(restoreFocus=true){
 $("dashboardWatchlistAlertsPanel").hidden=true;$("dashboardWatchlistAlertsToggle").setAttribute("aria-expanded","false");
 if(restoreFocus)$("dashboardWatchlistAlertsToggle").focus();
}
function open(){
 togglePortfolioAlerts(false,false);window.marketNewsDashboard?.close(false);$("dashboardWatchlistAlertsPanel").hidden=false;$("dashboardWatchlistAlertsToggle").setAttribute("aria-expanded","true");render();void initializeCached();
}
async function refreshAll(){
 if(refreshing)return;const symbols=eligibleSymbols();
 if(!symbols.length){refreshMessage="No eligible watchlist tickers to refresh.";render();return;}
 if(typeof dashboardRefreshing!=="undefined"&&dashboardRefreshing){refreshMessage="Wait for the current Dashboard refresh.";render();return;}
 if(!window.marketRefreshWatchlistQuotes){refreshMessage="Watchlist quote refresh unavailable. Reload the app.";render();return;}
 refreshing=true;refreshMessage="Refreshing "+symbols.length+" unique watchlist tickers…";render();
 try{
  const result=await window.marketRefreshWatchlistQuotes(symbols);
  refreshMessage=result?.message||"Quote refresh returned no status.";
  if(!result?.busy)await window.marketEarningsRefresh?.();
 }catch(e){refreshMessage="Watchlist refresh failed: "+e.message;}
 finally{refreshing=false;render();}
}
$("dashboardWatchlistAlertsToggle").onclick=()=>($("dashboardWatchlistAlertsPanel").hidden?open():close());
$("dashboardWatchlistAlertsClose").onclick=()=>close();
$("dashboardWatchlistAlertsPanel").addEventListener("keydown",e=>{if(e.key==="Escape")close();});
$("dashboardWatchlistRefresh").onclick=()=>void refreshAll();
$("dashboardWatchlistEarningsRefresh").onclick=()=>void window.marketEarningsRefresh?.(true);
$("dashboardWatchlistAlertsDismissAll").onclick=()=>void dismiss(visible().map(a=>a.id));
$("dashboardWatchlistAlertsList").addEventListener("click",e=>{const b=e.target.closest("[data-dismiss-watchlist-alert]");if(b)void dismiss([b.dataset.dismissWatchlistAlert]);});
window.marketWatchlistAlerts={members,eligibleSymbols,earningsTargets,recordQuote,scanCached,seedCached,visible,coverage,render,close,refreshAll,dismiss};
})();
