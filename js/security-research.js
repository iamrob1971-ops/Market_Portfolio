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
  const today=new Date().toISOString().slice(0,10),future=new Date(Date.now()+90*86400000).toISOString().slice(0,10);
  if(!schwab){profile=await get("stock/profile2",{symbol});metrics=await get("stock/metric",{symbol,metric:"all"});calendar=await get("calendar/dividend",{from:today,to:future,symbol});}
  const m=metrics?.metric||{},priorRaw=val(quote?.pc),prior=priorRaw>0?priorRaw:null,open=val(quote?.o),high=val(quote?.h),low=val(quote?.l);
  const hi52=val(schwab?.week52High??m["52WeekHigh"]),lo52=val(schwab?.week52Low??m["52WeekLow"]);
  const dividend=val(schwab?.annualDividend??m.dividendPerShareAnnual),providerYield=val(schwab?.dividendYieldPct??m.dividendYieldIndicatedAnnual),calculatedYield=dividend!==null&&dividend>=0?100*dividend/price:null;
  const yieldValue=providerYield??calculatedYield;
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
   box("Annual dividend / share",money(dividend)),
   box(providerYield!==null?"Dividend yield":"Dividend yield (calculated)",yieldValue===null?"—":yieldValue.toFixed(2)+"%"),
   box("Next ex-dividend",nextEx||"—"),
   box("Next payment",nextPay||"—"),
   box("Open",money(open)),box("Day range",low!==null&&high!==null?money(low)+" – "+money(high):"—"),
   box("Volume",fmtNumber(val(schwab?.totalVolume))),box("Exchange",schwab?.exchange||profile?.exchange||"—")
  ];
  if(schwab?.divPayAmount>0)stats.push(box("Reported payment / share",money(val(schwab.divPayAmount))));
  if(schwab?.lastDivExDate&&!nextEx)stats.push(box("Last reported ex-date",schwab.lastDivExDate));
  if(profile?.marketCapitalization!=null)stats.push(box("Market cap",fmtNumber(val(profile.marketCapitalization))+" million"));
  if(profile?.finnhubIndustry)stats.push(box("Industry",profile.finnhubIndustry));
  output.innerHTML='<div class="row" style="margin-top:10px"><h3 style="margin:0">'+E(schwab?.description||profile?.name||symbol)+' <small>('+E(symbol)+')</small></h3><button class="btn secondary" data-research-ai="'+E(symbol)+'">AI research</button></div><p class="muted" style="margin:4px 0">'+E(schwab?.source||"Finnhub")+' · '+E(dated)+(schwab?.realtime===false?' · delayed':'')+'</p><div class="research-data">'+stats.join("")+'</div><small class="muted">— = not supplied. Dividend dates and annual figures are provider-reported, may be estimated or stale, and are not guaranteed.</small>'+
   (errors.length?'<details><summary>Provider details</summary><p class="muted">'+E(errors.join(" · "))+'</p></details>':'');
  status("Showing "+symbol+".");return true;
 }catch(err){status("Could not load security: "+String(err.message||err));return false}
 finally{busy=false}
}
})();