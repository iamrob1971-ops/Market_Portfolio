/* Shared explicit Tavily search path. No holdings, account or research-note objects leave the browser. */
(()=>{
"use strict";
const origin="https://market-portfolio-gateway-dafrbba7grdjgbhn.westus3-01.azurewebsites.net",news=window.marketNews;
let busy=false;
async function request(path,body){
 let r;try{r=await fetch(origin+"/api/intelligence/"+path,{credentials:"include",cache:"no-store",headers:{Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{method:"POST",body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(35000)});}catch{throw Error("Gateway request unavailable; check Azure sign-in, CORS and network.");}
 let d;try{d=await r.json()}catch{throw Error("Gateway HTTP "+r.status+" · check Azure deployment and sign-in.");}if(!r.ok)throw Error(d.error||"Gateway HTTP "+r.status);return d;
}
function safeResults(data){
 if(!Array.isArray(data?.results))throw Error("Unexpected intelligence response");
 const seen=new Set(),out=[];for(const r of data.results){
  let url;try{url=news.canonical(r.url);}catch{continue;}if(seen.has(url)||typeof r.title!=="string"||!r.title.trim())continue;seen.add(url);
  out.push({url,title:r.title.slice(0,1000),domain:new URL(url).hostname,content:typeof r.content==="string"?r.content.slice(0,4000):"",publishedAt:Number.isFinite(Date.parse(r.publishedAt))&&Date.parse(r.publishedAt)<=Date.now()+86400000?r.publishedAt:null,score:typeof r.score==="number"&&Number.isFinite(r.score)?r.score:null});
 }return out;
}
function queryForSecurity(raw){
 const info=news.securityInfo(raw),s=info.symbol;if(!s)return "";
 const name=String(info.name||"").replace(/[\r\n\t]/g," ").trim().slice(0,100);
 let query=(name?name+" · ":"")+(s.endsWith(".OL")?"Oslo Stock Exchange ticker "+s:"US market ticker "+s)+" · recent company news, announcements, earnings, sector developments and possible price-movement catalysts";
 const q=state.marketQuotes?.[s]||state.marketQuotes?.[raw],price=Number(q?.price),prior=Number(q?.previousClose);
 if(q&&price>0&&prior>0&&marketQuoteAgeOK(q.asof)&&((q.currency||"USD")===info.currency)){
  const change=(price/prior-1)*100;if(Math.abs(change)>=4)query+="; observed "+(change>=0?"+":"")+change.toFixed(1)+"% vs previous close on "+new Date(q.asof).toISOString().slice(0,10);
 }return query.slice(0,400);
}
function budget(b){return b?" · Azure process attempted credits today: "+b.attemptedCredits+"/"+b.limit:"";}
function summary(d){return d.results.length+(d.storageError?" sources (not fully saved)":" unique articles retained")+" · "+(d.cacheHit?"cached · 0 new credits":Number.isFinite(d.creditsThisRequest)?d.creditsThisRequest+" credit"+(d.creditsThisRequest===1?"":"s")+(d.creditsEstimated?" (estimated)":""):"credits not reported")+budget(d.budget)+(d.storageError?" · "+d.storageError:"");}
async function search({query,range="week",depth="basic",scope="market",targetSymbol=null}={}){
 query=String(query||"").trim();if(!query||query.length>400||!["day","week","month"].includes(range)||!["basic","advanced"].includes(depth))throw Error("Enter a public query (1–400 characters), time range and search depth.");
 if(busy)throw Error("Another news search is running. Wait for it to complete.");
 busy=true;try{
  // Require working local storage before spending credits; a write failure after retrieval still returns the sources.
  await news.init;
  const d=await request("search",{query,range,depth}),raw=safeResults(d);
  try{const results=await news.ingest(raw,{query,scope,targetSymbol,retrievedAt:d.retrievedAt});return {...d,query,scope,results};}
  catch(e){return {...d,query,scope,results:raw,storageError:"Local archive write failed: "+e.message};}
 }finally{busy=false;}
}
window.marketNewsService={search,queryForSecurity,summary,budget,status:()=>request("status"),login:()=>window.open(origin+"/.auth/login/aad","_blank","noopener,noreferrer"),busy:()=>busy,safeResults};
})();
