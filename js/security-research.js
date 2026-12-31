(function(){
"use strict";
const panel=document.getElementById("dashboardResearchPanel");
const toggle=document.getElementById("dashboardResearchToggle");
if(!panel||!toggle)return;
const E=v=>esc(String(v??"")),val=n=>Number.isFinite(Number(n))&&n!==null&&n!==""?Number(n):null;
let busy=false,lastCall=0;
const header='<div class="row"><h2 style="margin:0">Security lookup</h2><button type="button" class="btn secondary" id="researchClose">Close ×</button></div>'+
 '<p class="muted">Ticker details use Schwab first; company-name search uses Finnhub.</p>'+
 '<form id="researchForm" class="research-actions"><input id="researchTerm" type="search" placeholder="Ticker or company name, e.g. NVDA or Microsoft" required autocomplete="off"><button class="btn" type="submit">Search</button><button class="btn secondary" type="button" id="researchDirect">Schwab ticker details</button><button class="btn secondary" type="button" id="researchFinnhubSettings">Finnhub settings</button></form>'+
 '<div id="researchStatus" role="status" class="muted" style="margin-top:9px"></div><div id="researchResults" class="research-results"></div><div id="researchDetails"></div>';
function key(){return document.getElementById("fh-key")?.value.trim()||""}
function status(t){const el=document.getElementById("researchStatus");if(el)el.textContent=t}
function toggleOpen(open){panel.classList.toggle("hidden",!open);toggle.setAttribute("aria-expanded",String(open));if(open&&!panel.innerHTML){panel.innerHTML=header;document.getElementById("researchTerm").focus()}}
toggle.onclick=()=>toggleOpen(panel.classList.contains("hidden"));
panel.addEventListener("click",e=>{
 if(e.target.closest("#researchFinnhubSettings")){tab("live-prices");document.getElementById("fh-key")?.focus();return}
 if(e.target.closest("#researchClose")){toggleOpen(false);return}
 if(e.target.closest("#researchDirect")){void loadDetails(document.getElementById("researchTerm").value.trim().toUpperCase(),true);return} const ai=e.target.closest("[data-research-ai]");if(ai){window.MarketPortfolioAI?.openTopic("security",ai.dataset.researchAi);return} const btn=e.target.closest("[data-research-symbol]");
 if(btn)void loadDetails(btn.dataset.researchSymbol);
});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function api(endpoint,params={}){
 if(!key())throw Error("Enter your Finnhub API key in Price Refresh first.");
 const delay=Math.max(0,1500-(Date.now()-lastCall));if(delay)await pause(delay);
 lastCall=Date.now();
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  const query=new URLSearchParams({...params,token:key()});
  const response=await fetch("https://api.finnhub.io/api/v1/"+endpoint+"?"+query.toString(),{method:"GET",cache:"no-store",signal:controller.signal});
  if(!response.ok)throw Error("Finnhub HTTP "+response.status+(response.status===429?" — request limit reached":response.status===401||response.status===403?" — check key or subscription in Price Refresh":""));
  return await response.json();
 }finally{clearTimeout(timer)}
}
// Calendar responses are provider-indicated, never inferred from price or news.
function calendarEntries(data,from,to){
 if(!Array.isArray(data?.earningsCalendar))throw Error("Unexpected Finnhub earnings calendar response.");
 const map=new Map();
 for(const row of data.earningsCalendar){
  const symbol=String(row?.symbol||"").toUpperCase(),date=row?.date;
  if(!/^[A-Z][A-Z0-9.-]{0,14}$/.test(symbol)||earningsDays(date,from)===null||date<from||date>to)continue;
  const hour=["bmo","amc","dmh"].includes(row.hour)?row.hour:"",id=JSON.stringify([symbol,date]);
  if(map.has(id)){const prior=map.get(id);if(prior.hour!==hour)prior.hour="";continue}
  map.set(id,{symbol,date,hour});
 }
 return [...map.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
const datePlus=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
let lastEarningsAttempt=0,lastEarningsAttemptScope="";
function earningsScope(){
 const held=[...new Set(state.holdings.filter(h=>h.kind!=="option"&&h.kind!=="money"&&h.quantity>0&&(h.currency||"USD")==="USD").map(holdingQuoteKey).filter(s=>/^[A-Z][A-Z0-9.-]{0,14}$/.test(s||"")))].sort().map(symbol=>({symbol,calendarSymbol:symbol}));
 const watched=(window.marketWatchlistAlerts?.earningsTargets()||[]).slice().sort((a,b)=>a.symbol.localeCompare(b.symbol));
 return {held,watched,key:JSON.stringify([held.map(x=>x.symbol),watched.map(x=>[x.symbol,x.calendarSymbol])])};
}
// One public calendar response, two independent sets of alert records and dismissals.
function mergeCalendarAlerts(old,targets,entries,day,now){
 const byCalendar=new Map();
 for(const t of targets){if(!byCalendar.has(t.calendarSymbol))byCalendar.set(t.calendarSymbol,new Set());byCalendar.get(t.calendarSymbol).add(t.symbol);}
 const other=old.filter(a=>a.rule!=="earnings"),previous=old.filter(a=>a.rule==="earnings"),next=[],priorById=new Map(previous.map(a=>[a.id,a]));
 for(const row of entries)for(const symbol of byCalendar.get(row.symbol)||[]){
  const id=JSON.stringify([symbol,"USD","earnings",row.date]),prior=priorById.get(id);
  next.push({id,symbol,currency:"USD",rule:"earnings",label:"Earnings",eventDate:row.date,hour:row.hour,asof:now,source:"Finnhub",dismissed:!!prior?.dismissed});
 }
 // Retain same-event dismissals if a calendar entry temporarily disappears.
 const ids=new Set(next.map(a=>a.id)),retained=previous.filter(a=>a.dismissed&&a.eventDate>=day&&!ids.has(a.id));
 return {records:[...other,...retained,...next],count:next.length};
}
function notices(portfolio,watchlist=portfolio){window.marketEarningsNotice=portfolio;window.marketWatchlistEarningsNotice=watchlist;renderPortfolioAlerts();}
window.marketEarningsRefresh=async(force=false)=>{
 if(!window.marketPortfolioLocalReady||window.marketEarningsBusy)return;
 const initial=earningsScope(),nowMs=Date.now();
 if(!force&&state.earningsScopeKey===initial.key&&state.earningsCheckedAt&&nowMs-Date.parse(state.earningsCheckedAt)<6*3600000)return;
 // Membership changes may need a fresh calendar check, but never hammer the provider.
 if(!force&&lastEarningsAttempt&&nowMs-lastEarningsAttempt<(lastEarningsAttemptScope===initial.key?6*3600000:60000))return;
 if(!key()){notices("Finnhub key required. Enter it in Price Refresh, then Check earnings.");return;}
 if(!initial.held.length&&!initial.watched.length){notices("No eligible USD holdings to check.","No eligible US watchlist tickers to check.");return;}
 const original=state,day=earningsDayKey(),end=datePlus(day,7);
 const buttons=["dashboardEarningsRefresh","dashboardWatchlistEarningsRefresh"].map(id=>document.getElementById(id)).filter(Boolean);
 const messages=["dashboardEarningsStatus","dashboardWatchlistEarningsStatus"].map(id=>document.getElementById(id)).filter(Boolean);
 lastEarningsAttempt=nowMs;lastEarningsAttemptScope=initial.key;window.marketEarningsBusy=true;
 buttons.forEach(b=>b.disabled=true);messages.forEach(m=>m.textContent="Checking Finnhub earnings calendar…");
 try{
  const data=await api("calendar/earnings",{from:day,to:end}),entries=calendarEntries(data,day,end);
  if(state!==original)throw Error("Portfolio changed during calendar check.");
  const scope=earningsScope(),now=new Date().toISOString(),old=Array.isArray(state.portfolioAlerts)?state.portfolioAlerts:[],oldWatch=Array.isArray(state.watchlistAlerts)?state.watchlistAlerts:[];
  const portfolio=mergeCalendarAlerts(old,scope.held,entries,day,now),watchlist=mergeCalendarAlerts(oldWatch,scope.watched,entries,day,now);
  const previousCheck=state.earningsCheckedAt,previousWatchCheck=state.watchlistEarningsCheckedAt,previousScope=state.earningsScopeKey;
  state.portfolioAlerts=portfolio.records;state.watchlistAlerts=watchlist.records;state.earningsCheckedAt=now;state.watchlistEarningsCheckedAt=now;state.earningsScopeKey=scope.key;
  try{await save()}catch(err){if(state===original){
   // Roll back only if these arrays are still the staged values; do not erase concurrent quote alerts.
   if(state.portfolioAlerts===portfolio.records)state.portfolioAlerts=old;
   if(state.watchlistAlerts===watchlist.records)state.watchlistAlerts=oldWatch;
   state.earningsCheckedAt=previousCheck;state.watchlistEarningsCheckedAt=previousWatchCheck;state.earningsScopeKey=previousScope;
  }throw err;}
  window.marketEarningsNotice="Finnhub checked "+new Date(now).toLocaleString()+" · "+portfolio.count+" matching upcoming event(s) across stored portfolios. Calendar dates may change.";
  window.marketWatchlistEarningsNotice="Finnhub checked "+new Date(now).toLocaleString()+" · "+watchlist.count+" matching upcoming event(s) across "+scope.watched.length+" eligible US watchlist ticker(s). Calendar dates may change.";
 }catch(err){const message="Earnings check unavailable: "+String(err.message||err)+". Previously saved alerts retained.";window.marketEarningsNotice=message;window.marketWatchlistEarningsNotice=message;}
 finally{window.marketEarningsBusy=false;buttons.forEach(b=>b.disabled=false);renderPortfolioAlerts();}
};
window.addEventListener("focus",()=>{if(window.marketPortfolioLocalReady)renderPortfolioAlerts()});
let lastAlertDay=earningsDayKey();setInterval(()=>{const day=earningsDayKey();if(window.marketPortfolioLocalReady&&day!==lastAlertDay){lastAlertDay=day;renderPortfolioAlerts()}},60000);
let exposureSymbol=null;
window.marketResearchRenderExposure=()=>{
 const host=document.getElementById("researchExposure");
 if(!host||!exposureSymbol||!window.marketPortfolioLocalReady)return;
 if(state.dashboardPrivacyHidden){host.innerHTML='<p class="muted">Portfolio exposure hidden.</p>';return}
 const scope=accounts(),rows=holdings().filter(h=>h.kind!=="option"&&h.kind!=="money"&&holdingQuoteKey(h)===exposureSymbol&&(h.currency||"USD")==="USD"&&Number(h.quantity)!==0);
 if(!rows.length){host.innerHTML='<h4 style="margin:8px 0 3px">Portfolio exposure · all brokerages</h4><small class="muted">No matching position in the selected owner portfolio.</small>';return}
 const groups=new Map();let total=0,partial=false,shares=0;
 for(const h of rows){
  const account=scope.find(a=>a.id===h.accountId),broker=account?.broker||"Unknown brokerage",v=estimatedValue(h),g=groups.get(broker)||{value:0,shares:0,missing:false};
  g.shares+=Number(h.quantity);shares+=Number(h.quantity);if(v===null||!Number.isFinite(v)){partial=true;g.missing=true}else{total+=v;g.value+=v}groups.set(broker,g);
 }
 const denominator=marketEstimate(scope).estimated,weight=!partial&&denominator>0?100*total/denominator:null;
 const qty=n=>n.toLocaleString("en-US",{maximumFractionDigits:4});
 host.innerHTML='<h4 style="margin:10px 0 3px">Portfolio exposure · all brokerages</h4><div class="research-data">'+[box("Total shares",qty(shares)),box("Position value (USD)",moneyVal(total)+(partial?" (partial)":"")),box("Weight incl. cash",weight===null?"—":weight.toFixed(2)+"%"),box("Brokerages",String(groups.size))].join("")+'</div><small class="muted">'+E([...groups].map(([broker,g])=>broker+" · "+qty(g.shares)+" shares · "+moneyVal(g.value)+(g.missing?" (partial)":"")).join(" | "))+'</small><p class="muted" style="margin:4px 0;font-size:11px">Selected owner scope; estimated position value ÷ estimated total portfolio equity, including cash. Broker/account filters do not restrict exposure.</p>';
};
panel.addEventListener("submit",async e=>{
 if(e.target.id!=="researchForm")return;e.preventDefault();
 if(busy)return;
 const q=document.getElementById("researchTerm").value.trim();
 if(!q)return;
 if(/^[A-Z][A-Z0-9.-]{0,14}$/i.test(q)){if(await loadDetails(q.toUpperCase(),true,true))return;}
 busy=true;let exactSymbol=null;status("Searching…");document.getElementById("researchResults").innerHTML="";document.getElementById("researchDetails").innerHTML="";
 try{
  const result=await api("search",{q}),items=Array.isArray(result.result)?result.result:[];
  const clean=items.filter(x=>/^[A-Z][A-Z0-9.-]{0,14}$/i.test(String(x.symbol||""))).slice(0,12);
  document.getElementById("researchResults").innerHTML=clean.map(item=>'<button type="button" class="research-result" data-research-symbol="'+E(item.symbol)+'"><strong>'+E(item.displaySymbol||item.symbol)+'</strong><small style="display:block">'+E(item.description||"")+'</small></button>').join("");
  status(clean.length?clean.length+" matching securities. Select one to load its details.":"No covered symbols found.");
  if(clean.length===1&&String(clean[0].symbol).toUpperCase()===q.toUpperCase())exactSymbol=clean[0].symbol;
 }catch(err){status("Search unavailable: "+String(err.message||err))}
 finally{busy=false}
 if(exactSymbol)await loadDetails(exactSymbol);
});
const moneyVal=(v,unit="USD")=>v===null?"—":(unit==="USD"?"$":"")+v.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const fmtNumber=v=>v===null?"—":v.toLocaleString("en-US",{maximumFractionDigits:0});
function box(label,text){return '<div class="research-stat"><small>'+E(label)+'</small><strong>'+E(text)+'</strong></div>'}
async function loadDetails(symbol,quoteOnly=false,quiet=false){
 if(busy||! /^[A-Z][A-Z0-9.-]{0,14}$/i.test(symbol))return false;
 busy=true;symbol=symbol.toUpperCase();status("Loading "+symbol+" quote and fundamentals…");
 const output=document.getElementById("researchDetails");output.innerHTML="";document.getElementById("researchResults").innerHTML="";
 const errors=[];let stopped=false;
 const get=async(endpoint,params)=>{
  if(stopped)return null;
  try{return await api(endpoint,params)}catch(err){const msg=String(err.message||err);errors.push(endpoint+": "+msg);if(/HTTP (401|403|429)|Enter your Finnhub|Failed to fetch|abort/i.test(msg))stopped=true;return null}
 };
 try{
  let schwab=null;try{schwab=(await window.marketSchwabBatch([symbol],true))[0]}catch(e){errors.push("Schwab: "+e.message)}
  const quote=schwab?{c:schwab.price,pc:schwab.previousClose,t:Date.parse(schwab.asof)/1000,o:schwab.open,h:schwab.high,l:schwab.low}:await get("quote",{symbol});
  const rawPrice=val(quote?.c),price=rawPrice>0?rawPrice:null;
  if(price===null&&quiet)return false;
  if(price===null){status("Quote unavailable. "+(errors.join(" · ")||"No matching quote."));return false}
  let profile=null,metrics=null,calendar=null;
  const today=earningsDayKey(),future=datePlus(today,90);
  let earnings=null;
  if(schwab?.assetType!=="ETF"&&schwab?.assetType!=="MUTUAL_FUND"&&schwab?.assetType!=="CLOSED_END_FUND"){const data=await get("calendar/earnings",{from:today,to:future,symbol});if(data){try{earnings=calendarEntries(data,today,future).find(x=>x.symbol===symbol)||null}catch(e){errors.push(e.message)}}}
  if(!schwab){profile=await get("stock/profile2",{symbol});metrics=await get("stock/metric",{symbol,metric:"all"});calendar=await get("calendar/dividend",{from:today,to:future,symbol});}
  else if(schwab.assetType==="EQUITY"&&val(schwab.eps)===null&&key()&&!stopped)metrics=await get("stock/metric",{symbol,metric:"all"});
  const m=metrics?.metric||{},priorRaw=val(quote?.pc),prior=priorRaw>0?priorRaw:null,open=val(quote?.o),high=val(quote?.h),low=val(quote?.l);
  const hi52=val(schwab?.week52High??m["52WeekHigh"]),lo52=val(schwab?.week52Low??m["52WeekLow"]);
  const dividend=val(schwab?.annualDividend??m.dividendPerShareAnnual),providerYield=val(schwab?.dividendYieldPct??m.dividendYieldIndicatedAnnual),calculatedYield=dividend!==null&&dividend>=0?100*dividend/price:null;
  const yieldValue=providerYield??calculatedYield;
  const eps=val(schwab?.eps??m.epsTTM),payout=dividend!==null&&dividend>=0&&eps>0&&(schwab?.assetType==="EQUITY"||(!schwab&&profile?.name))?100*dividend/eps:null;
  const belowHigh=hi52>0?100*(hi52-price)/hi52:null,aboveLow=lo52>0?100*(price-lo52)/lo52:null;
  const futureDate=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d.slice(0,10))&&d.slice(0,10)>=today?d.slice(0,10):null;
  const entries=Array.isArray(calendar?.dividendCalendar)?calendar.dividendCalendar:[];
  const upcoming=entries.filter(x=>String(x.symbol||"").toUpperCase()===symbol&&futureDate(x.exDate||x.date)).sort((a,b)=>String(a.exDate||a.date).localeCompare(String(b.exDate||b.date)))[0];
  const nextEx=futureDate(schwab?.nextDivExDate)||futureDate(upcoming?.exDate||upcoming?.date),nextPay=futureDate(schwab?.nextDivPayDate)||futureDate(upcoming?.payDate||upcoming?.paymentDate);
  const dated=quote?.t>0?new Date(quote.t*1000).toLocaleString():"Timestamp unavailable",change=prior>0?price-prior:null,unit=schwab?.currency||profile?.currency||"USD",money=v=>moneyVal(v,unit);
  const stats=[
   box("Last trade",money(price)),
   box("Day change",change===null?"—":(change>=0?"+":"")+money(change)+" ("+(change/prior*100).toFixed(2)+"%)"),
   box("Previous close",money(prior)),
   box("52-week range",lo52>0&&hi52>=lo52?money(lo52)+" – "+money(hi52):"—"),
   box(belowHigh!==null&&belowHigh<0?"Above 52-week high":"Below 52-week high",belowHigh===null?"—":Math.abs(belowHigh).toFixed(2)+"%"),
   box(aboveLow!==null&&aboveLow<0?"Below 52-week low":"Above 52-week low",aboveLow===null?"—":Math.abs(aboveLow).toFixed(2)+"%"),
   box("Annual dividend / share",money(dividend)),
   box(providerYield!==null?"Dividend yield":"Dividend yield (calculated)",yieldValue===null?"—":yieldValue.toFixed(2)+"%"),
   box("Payout ratio (est.)",payout===null?"—":payout.toFixed(2)+"%"),
   box("Next earnings",earnings?earnings.date+" · "+earningsCountdown(earningsDays(earnings.date,today)):!key()?"Finnhub key required":"—"),
   box("Earnings session",earnings?earningsSession(earnings.hour):"—"),
   box("Next ex-dividend",nextEx||"—"),
   box("Next payment",nextPay||"—"),
   box("Open",money(open)),box("Day range",low!==null&&high!==null?money(low)+" – "+money(high):"—"),
   box("Volume",fmtNumber(val(schwab?.totalVolume))),box("Exchange",schwab?.exchange||profile?.exchange||"—")
  ];
  if(schwab?.divPayAmount>0)stats.push(box("Reported payment / share",money(val(schwab.divPayAmount))));
  if(schwab?.lastDivExDate&&!nextEx)stats.push(box("Last reported ex-date",schwab.lastDivExDate));
  if(profile?.marketCapitalization!=null)stats.push(box("Market cap",fmtNumber(val(profile.marketCapitalization))+" million"));
  if(profile?.finnhubIndustry)stats.push(box("Industry",profile.finnhubIndustry));
  output.innerHTML='<div class="row" style="margin-top:10px"><h3 style="margin:0">'+E(schwab?.description||profile?.name||symbol)+' <small>('+E(symbol)+')</small></h3><button class="btn secondary" data-research-ai="'+E(symbol)+'">AI research</button></div><p class="muted" style="margin:4px 0">'+E(schwab?.source||"Finnhub")+' · '+E(dated)+(schwab?.realtime===false?' · delayed':'')+'</p><div class="research-data">'+stats.join("")+'</div><small class="muted">— = not supplied. Dividend dates and annual figures may be estimated or stale. Earnings: Finnhub calendar, next 90 days; dates may change. Estimated payout = annual dividend per share ÷ reported EPS (positive EPS only).</small><div id="researchExposure"></div>'+
   (errors.length?'<details><summary>Provider details</summary><p class="muted">'+E(errors.join(" · "))+'</p></details>':'');
  exposureSymbol=symbol;window.marketResearchRenderExposure();status("Showing "+symbol+(earnings?" · earnings calendar: Finnhub":".") );return true;
 }catch(err){status("Could not load security: "+String(err.message||err));return false}
 finally{busy=false}
}
})();