"use strict";
const { app } = require("@azure/functions");
const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };
const json = (status, data) => ({ status, headers, jsonBody: data });
function requirePrincipal(req) {
  // CRITICAL: Configure Azure Functions Authentication > Require authentication,
  // Microsoft Entra ID > unauthenticated requests HTTP 401, before deployment.
  // x-ms-client-principal is supplied by Azure Easy Auth after validation.
  if (!req.headers.get("x-ms-client-principal")) throw Object.assign(new Error("Not authenticated. Enable Entra Easy Auth."), { status: 401 });
}
function guard(e, context) {
  context.error("Gateway request failed", e?.status || 500, e?.message);
  return json(e?.status || 502, { error: e?.message || "Provider failed" });
}
function parseSymbols(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > 20) throw Object.assign(new Error("Supply 1–20 unique ticker symbols."), { status: 400 });
  const symbols = [...new Set(list.map(x => String(x).trim().toUpperCase()))];
  if (symbols.some(x => !/^[A-Z][A-Z0-9.-]{0,14}$/.test(x))) throw Object.assign(new Error("Invalid ticker symbol."), { status: 400 });
  return symbols;
}
app.http("status", {
  methods: ["GET"], authLevel: "anonymous", route: "status",
  handler: async (req, context) => {
    try {
      requirePrincipal(req);
      return json(200, { ready: true, quotes: !!process.env.FINNHUB_API_KEY, gemini: !!process.env.GEMINI_API_KEY });
    } catch (e) { return guard(e, context); }
  }
});
app.http("quotes", {
  methods: ["POST"], authLevel: "anonymous", route: "quotes",
  handler: async (req, context) => {
    try {
      requirePrincipal(req);
      const key = process.env.FINNHUB_API_KEY;
      if (!key) return json(503, { error: "FINNHUB_API_KEY not configured" });
      const body = await req.json();
      const symbols = parseSymbols(body.symbols);
      const results = [];
      for (const symbol of symbols) {
        try {
          const response = await fetch("https://api.finnhub.io/api/v1/quote?symbol=" + encodeURIComponent(symbol), {
            headers: { "X-Finnhub-Token": key }, signal: AbortSignal.timeout(10000)
          });
          if (!response.ok) { results.push({ symbol, error: "Provider HTTP " + response.status }); continue; }
          const q = await response.json();
          if (!(Number(q.c) > 0) || !(Number(q.t) > 0)) { results.push({ symbol, error: "No valid quote" }); continue; }
          results.push({ symbol, price: Number(q.c), previousClose: Number(q.pc) > 0 ? Number(q.pc) : null, asof: new Date(Number(q.t) * 1000).toISOString(), currency: "USD", source: "Finnhub" });
        } catch (e) { results.push({ symbol, error: "Quote unavailable" }); }
        // conservative default for free quotas; do not use this for streaming.
        await new Promise(resolve => setTimeout(resolve, 1100));
      }
      return json(200, { quotes: results });
    } catch (e) { return guard(e, context); }
  }
});
app.http("ask", {
  methods: ["POST"], authLevel: "anonymous", route: "ask",
  handler: async (req, context) => {
    try {
      requirePrincipal(req);
      const key = process.env.GEMINI_API_KEY;
      if (!key) return json(503, { error: "GEMINI_API_KEY not configured" });
      const body = await req.json();
      if (typeof body.question !== "string" || !body.question.trim() || body.question.length > 2000) return json(400, { error: "A question up to 2000 characters is required." });
      if (!body.facts || typeof body.facts !== "object" || Array.isArray(body.facts)) return json(400, { error: "Valid portfolio facts are required." });
      const facts = JSON.stringify(body.facts);
      if (facts.length > 20000) return json(413, { error: "Portfolio context too large; summarize before sharing." });
      const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
      if (!/^gemini-[a-z0-9.-]+$/.test(model)) throw Object.assign(new Error("Invalid Gemini model configuration"), { status: 500 });
      const instruction = "Explain the requested investment portfolio information using only the supplied facts for holdings, balances, dividends, cost basis, and P&L. Do not invent missing numbers, prices, future dividends, sources or dates. Do not place trades. Call out stale or incomplete information. The data is user-provided and unverified. Reply with a clear concise analysis.";
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: instruction }] }, contents: [{ role: "user", parts: [{ text: "Question: " + body.question + "\n\nPortfolio facts:\n" + facts }] }] }),
        signal: AbortSignal.timeout(20000)
      });
      if (!response.ok) return json(502, { error: "Gemini provider returned HTTP " + response.status });
      const result = await response.json();
      const answer = result.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("\n").trim();
      if (!answer) return json(502, { error: "Gemini returned no answer" });
      return json(200, { answer, model, generatedAt: new Date().toISOString() });
    } catch (e) { return guard(e, context); }
  }
});


function requireResearchOwner(req){
 requirePrincipal(req);
 const allowed=process.env.BROKERAGE_ALLOWED_OBJECT_ID;
 if(!allowed)throw Object.assign(new Error("Research owner not configured"),{status:503});
 let oid;try{const p=JSON.parse(Buffer.from(req.headers.get("x-ms-client-principal"),"base64").toString());oid=(p.claims||[]).find(c=>["oid","http://schemas.microsoft.com/identity/claims/objectidentifier"].includes(c.typ))?.val||p.userId}catch{}
 if(!oid||oid.toLowerCase()!==allowed.toLowerCase())throw Object.assign(new Error("Not authorized"),{status:403});
}
function researchConfig(){return {key:process.env.GEMINI_API_KEY,model:process.env.GEMINI_MODEL||"gemini-3.8-flash"};}

app.http("researchStatus",{methods:["GET"],authLevel:"anonymous",route:"research/status",handler:async(req)=>{
 try{requireResearchOwner(req);return json(200,Object.fromEntries(["gemini"].map(p=>{const c=researchConfig(p);return [p,{configured:!!c.key,model:c.model}]})))}catch(e){return json(e.status||500,{error:e.message})}
}});
app.http("researchAsk",{methods:["POST"],authLevel:"anonymous",route:"research/ask",handler:async(req,ctx)=>{
 try{
  requireResearchOwner(req);
  if(req.headers.get("origin")!=="https://iamrob1971-ops.github.io")return json(403,{error:"Open Market Portfolio on its approved origin."});
  const b=await req.json(),provider=b.provider;
  if(provider!=="gemini"||typeof b.context!=="string"||b.context.length>4000||!Array.isArray(b.messages)||!b.messages.length||b.messages.length>29||b.messages.some(m=>!["user","assistant"].includes(m.role)||typeof m.content!=="string")||b.messages.at(-1).role!=="user"||JSON.stringify(b.messages).length>100000)return json(400,{error:"Invalid or oversized research request."});
  const {key,model}=researchConfig(provider);if(!key)return json(503,{error:provider+" key not configured."});
  if(!/^[a-zA-Z0-9._/-]{1,100}$/.test(model))return json(503,{error:"Invalid model configuration."});
  const web=b.web!==false;
  const system="Financial research only. Never invent sources or current prices. Distinguish evidence from assumptions. "+b.context;
  const url="https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent",auth={"x-goog-api-key":key};
  const body={systemInstruction:{parts:[{text:system}]},contents:b.messages.map(m=>({role:m.role==="assistant"?"model":"user",parts:[{text:m.content}]})),generationConfig:{maxOutputTokens:8192},...(web?{tools:[{google_search:{}}]}:{})};
  const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",...auth},body:JSON.stringify(body),signal:AbortSignal.timeout(100000)});
  if(!response.ok)return json(response.status===429?429:502,{error:provider+" provider HTTP "+response.status+"; check model, key, quota and search entitlement."});
  const d=await response.json(),c=d.candidates?.[0];
  const answer=c?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||"").join("\n");
  if(typeof answer!=="string"||!answer.trim())return json(502,{error:"No research answer returned."});
  const sources=(c?.groundingMetadata?.groundingChunks||[]).map(x=>({title:x.web?.title,url:x.web?.uri}));
  const safe=sources.filter(x=>typeof x.url==="string"&&/^https?:\/\//i.test(x.url)).slice(0,30);
  return json(200,{answer,provider,model:d.model||d.modelVersion||model,sources:safe,webRequested:web,usage:d.usage||d.usageMetadata||{}});
 }catch(e){ctx.error("Research request failed",e.status||500);return json(e.status||502,{error:e.status?e.message:"Research unavailable; check gateway and provider."})}
}});

// Register the private read-only Fidelity routes without changing existing handlers.
require("./brokerage");

// Separate Schwab routes; existing Fidelity adapter is unchanged.
require("./schwab");

// Gold-API: completed UTC-day reference, not exchange settlement.
const metalReferences=new Map(),metalPending=new Map(),metalAttempts=new Map();
app.http("metalPreviousClose",{
 methods:["GET"],authLevel:"anonymous",route:"metals/previous-close",
 handler:async(req,context)=>{
  try{
   requirePrincipal(req);
   const permitted=String(process.env.BROKERAGE_ALLOWED_OBJECT_ID||"").trim().toLowerCase();
   const principal=JSON.parse(Buffer.from(req.headers.get("x-ms-client-principal"),"base64").toString("utf8"));
   const oid=(principal.claims||[]).find(c=>["http://schemas.microsoft.com/identity/claims/objectidentifier","oid"].includes(c.typ))?.val||principal.userId;
   if(!permitted||String(oid||"").toLowerCase()!==permitted)return json(403,{error:"Metal reference access not authorized"});
   const symbol=req.query.get("symbol"),day=req.query.get("day");
   if(!["XAU","XAG"].includes(symbol)||!/^\d{4}-\d{2}-\d{2}$/.test(day||""))return json(400,{error:"Supply XAU or XAG and UTC quote day"});
   const boundary=Date.parse(day+"T00:00:00Z"),today=Date.parse(new Date().toISOString().slice(0,10)+"T00:00:00Z");
   if(!Number.isFinite(boundary)||new Date(boundary).toISOString().slice(0,10)!==day||boundary>today||today-boundary>3*86400000)return json(400,{error:"Quote day outside supported range"});
   const key=process.env.GOLD_API_KEY;
   if(!key)return json(503,{error:"GOLD_API_KEY not configured"});
   const cacheKey=symbol+":"+day;
   for(const k of metalReferences.keys())if(k.slice(4)<new Date(today-3*86400000).toISOString().slice(0,10))metalReferences.delete(k);
   const cached=metalReferences.get(cacheKey);if(cached)return json(200,cached);
   if(metalPending.has(cacheKey))return json(200,await metalPending.get(cacheKey));
   // Shared free quota: throttle failed retries too. In-memory per instance.
   const now=Date.now();
   for(const [k,t] of metalAttempts)if(now-t>3600000)metalAttempts.delete(k);
   if(metalAttempts.has(cacheKey)||metalAttempts.size>=8)return json(429,{error:"Metal reference retry deferred to conserve hourly quota"});
   metalAttempts.set(cacheKey,now);
   const pending=(async()=>{
    const startTimestamp=Math.floor((boundary-4*86400000)/1000),endTimestamp=Math.floor(boundary/1000)-1;
    const url=new URL("https://api.gold-api.com/ohlc/"+symbol);
    url.searchParams.set("startTimestamp",String(startTimestamp));url.searchParams.set("endTimestamp",String(endTimestamp));
    const res=await fetch(url,{headers:{"x-api-key":key,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
    if(!res.ok)throw Object.assign(Error("Gold-API history HTTP "+res.status),{status:502});
    const data=await res.json();
    if(typeof data.close!=="number"||!Number.isFinite(data.close)||data.close<=0||data.startTimestamp!==startTimestamp||data.endTimestamp!==endTimestamp)throw Object.assign(Error("Invalid Gold-API historical response"),{status:502});
    const result={symbol,currency:"USD",quoteDay:day,previousClose:data.close,referenceEnd:new Date(endTimestamp*1000).toISOString(),source:"Gold-API OHLC",convention:"Last observation before UTC quote day within preceding four days; not exchange settlement"};
    metalReferences.set(cacheKey,result);return result;
   })();
   metalPending.set(cacheKey,pending);
   try{return json(200,await pending)}finally{metalPending.delete(cacheKey)}
  }catch(e){return guard(e,context)}
 }
});



 // EODHD: account-wide quota from provider, batched cache misses, serialized per process.
 const eodCache=new Map();let eodQueue=Promise.resolve();
 async function eodUsage(key){
  const u=new URL("https://eodhd.com/api/user");u.searchParams.set("api_token",key);u.searchParams.set("fmt","json");
  const r=await fetch(u,{signal:AbortSignal.timeout(10000),headers:{Accept:"application/json"}});
  if(!r.ok)throw Error("EODHD usage HTTP "+r.status);
  const d=await r.json(),day=new Date().toISOString().slice(0,10),date=String(d.apiRequestsDate||"").slice(0,10),used=Number(d.apiRequests),limit=Number(d.dailyRateLimit);
  if(d.apiRequests==null||d.dailyRateLimit==null||!Number.isSafeInteger(used)||used<0||!Number.isSafeInteger(limit)||limit<=0||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>day)throw Error("Invalid EODHD quota response");
  const attempts=date===day?used:0;
  return {day,attempts,limit,remaining:Math.max(0,limit-attempts),scope:"account-wide",source:"EODHD User API",asof:new Date().toISOString()};
 }
 function normalizeEod(d,symbol){
  const positive=n=>typeof n==="number"&&Number.isFinite(n)&&n>0?n:null,t=Number(d?.timestamp)*1000;
  if(d?.code!==symbol||!positive(d.close)||!Number.isFinite(t)||t>Date.now()+300000||t<Date.now()-7*86400000)return {symbol,available:false,error:"Invalid identity, price or timestamp"};
  return {symbol,available:true,currency:symbol.endsWith(".OL")?"NOK":"USD",currencySource:"Explicit exchange mapping",price:d.close,previousClose:positive(d.previousClose),open:positive(d.open),high:positive(d.high),low:positive(d.low),totalVolume:typeof d.volume==="number"&&Number.isFinite(d.volume)&&d.volume>=0?d.volume:null,asof:new Date(t).toISOString(),source:"EODHD delayed / last available",fetchedAt:Date.now()};
 }
 app.http("eodhdQuotes",{methods:["GET"],authLevel:"anonymous",route:"eodhd/quotes",handler:async(req)=>{
 try{
  requireResearchOwner(req);const key=process.env.EODHD_API_KEY;if(!key)return json(503,{error:"EODHD_API_KEY not configured"});
  const usageOnly=req.query.get("usage")==="true",symbols=usageOnly?[]:[...new Set((req.query.get("symbols")||"").split(",").map(s=>s.trim().toUpperCase()))];
  if(!usageOnly&&(!symbols.length||symbols.length>20||symbols.some(s=>! /^[A-Z0-9][A-Z0-9.-]{0,14}\.(OL|US)$/.test(s))))return json(400,{error:"Supply 1–20 explicit .OL or .US symbols"});
  const work=async()=>{
   const results=new Map(),missing=[];for(const symbol of symbols){const old=eodCache.get(symbol);if(old&&Date.now()-old.fetchedAt<15*60000)results.set(symbol,{...old,cacheHit:true});else missing.push(symbol)}
   let usage;try{usage=await eodUsage(key)}catch{usage={scope:"unavailable",attempts:null,limit:null,remaining:null,error:"Provider quota unavailable; new requests paused"}}
   const batch=missing.slice(0,usage.remaining??0);
   for(const symbol of missing.slice(batch.length))results.set(symbol,{symbol,available:false,error:usage.error||"Account daily credit limit reached"});
   if(batch.length){
    try{
     const u=new URL("https://eodhd.com/api/real-time/"+encodeURIComponent(batch[0]));if(batch.length>1)u.searchParams.set("s",batch.slice(1).join(","));u.searchParams.set("api_token",key);u.searchParams.set("fmt","json");
     const response=await fetch(u,{signal:AbortSignal.timeout(15000),headers:{Accept:"application/json"}});
     if(!response.ok)throw Object.assign(Error("EODHD HTTP "+response.status),{safe:true});
     const d=await response.json(),rows=Array.isArray(d)?d:[d];
     for(const symbol of batch){const q=normalizeEod(rows.find(v=>v?.code===symbol),symbol);results.set(symbol,q);if(q.available)eodCache.set(symbol,q)}
    }catch(e){for(const symbol of batch)results.set(symbol,{symbol,available:false,error:e.safe?e.message:"EODHD request unavailable"})}
    try{usage=await eodUsage(key)}catch{usage={scope:"unavailable",attempts:null,limit:null,remaining:null,error:"Post-request provider quota unavailable"}}
   }
   return json(200,{source:"EODHD",quotes:symbols.map(s=>results.get(s)),usage});
  };
  const task=eodQueue.then(work);eodQueue=task.catch(()=>{});return await task;
 }catch(e){return json(e.status||502,{error:e.status?e.message:"EODHD request unavailable"})}
 }});


// Phase 4A: authenticated, owner-only, manually initiated public news retrieval.
const newsCache=new Map(),newsPending=new Map();let newsDay="",newsAttempts=0;
const newsLimit=30,newsTTL=30*60000;
function newsInput(b){
 if(!b||typeof b.query!=="string"||!b.query.trim()||b.query.length>400||!["day","week","month"].includes(b.range)||!["basic","advanced"].includes(b.depth))throw Object.assign(Error("Supply a public query (1–400 characters), range day/week/month and depth basic/advanced."),{status:400});
 return {query:b.query.trim().replace(/\s+/g," "),range:b.range,depth:b.depth};
}
function newsResults(data){
 if(!Array.isArray(data?.results))throw Error("Invalid Tavily response");
 const seen=new Set(),out=[];
 for(const r of data.results){
  let u;try{u=new URL(r.url);if(!["http:","https:"].includes(u.protocol)||u.username||u.password)continue;}catch{continue;}
  u.hash="";for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k)||["fbclid","gclid"].includes(k))u.searchParams.delete(k);
  const url=u.href;if(seen.has(url)||typeof r.title!=="string"||!r.title.trim())continue;seen.add(url);
  const published=Date.parse(r.published_date);
  out.push({title:r.title.slice(0,500),url,domain:u.hostname,content:typeof r.content==="string"?r.content.slice(0,4000):"",score:typeof r.score==="number"&&Number.isFinite(r.score)?r.score:null,publishedAt:Number.isFinite(published)?new Date(published).toISOString():null});
  if(out.length>=10)break;
 }
 return out;
}
function newsBudget(){const day=new Date().toISOString().slice(0,10);if(day!==newsDay){newsDay=day;newsAttempts=0;}return {day,attemptedCredits:newsAttempts,limit:newsLimit,scope:"per Azure process, not account-wide"};}
app.http("intelligenceStatus",{methods:["GET"],authLevel:"anonymous",route:"intelligence/status",handler:async(req)=>{
 try{requireResearchOwner(req);return json(200,{configured:!!process.env.TAVILY_API_KEY,provider:"Tavily",budget:newsBudget(),cacheMinutes:30});}catch(e){return json(e.status||502,{error:e.status?e.message:"Intelligence status unavailable"});}
}});
app.http("intelligenceSearch",{methods:["POST"],authLevel:"anonymous",route:"intelligence/search",handler:async(req,ctx)=>{
 try{
  requireResearchOwner(req);
  if(req.headers.get("origin")!=="https://iamrob1971-ops.github.io")return json(403,{error:"Open Market Portfolio on its approved origin."});
  const key=process.env.TAVILY_API_KEY;if(!key)return json(503,{error:"TAVILY_API_KEY not configured"});
  let body;try{body=await req.json();}catch{return json(400,{error:"Invalid JSON request"});}
  const q=newsInput(body),cost=q.depth==="advanced"?2:1,cacheKey=JSON.stringify(q),now=Date.now();
  for(const [k,v] of newsCache)if(now-v.time>=newsTTL)newsCache.delete(k);
  const old=newsCache.get(cacheKey);if(old)return json(200,{...old.data,cacheHit:true,creditsThisRequest:0,budget:newsBudget()});
  if(newsPending.has(cacheKey))return json(200,{...await newsPending.get(cacheKey),cacheHit:true,creditsThisRequest:0,budget:newsBudget()});
  newsBudget();if(newsAttempts+cost>newsLimit)return json(429,{error:"Local daily news search allowance reached. Cached searches remain available.",budget:newsBudget()});
  if(newsPending.size>=3)return json(429,{error:"Too many active searches; retry after they finish."});
  newsAttempts+=cost;
  const task=(async()=>{
   const r=await fetch("https://api.tavily.com/search",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(25000),body:JSON.stringify({query:q.query,topic:"news",time_range:q.range,search_depth:q.depth,max_results:10,auto_parameters:false,include_answer:false,include_raw_content:false,include_images:false,include_published_date:true,include_usage:true})});
   if(!r.ok)throw Object.assign(Error("Tavily HTTP "+r.status+(r.status===401?": check API key":[429,432,433].includes(r.status)?": check quota or rate limit":"")), {status:[429,432,433].includes(r.status)?429:502,safe:true});
   const data=await r.json(),result={provider:"Tavily",query:q.query,range:q.range,depth:q.depth,retrievedAt:new Date().toISOString(),results:newsResults(data),creditsThisRequest:Number.isFinite(data.usage?.credits)?data.usage.credits:cost,creditsEstimated:!Number.isFinite(data.usage?.credits)};
   if(newsCache.size>=100)newsCache.delete(newsCache.keys().next().value);newsCache.set(cacheKey,{time:Date.now(),data:result});return result;
  })();
  newsPending.set(cacheKey,task);
  try{return json(200,{...await task,cacheHit:false,budget:newsBudget()});}finally{newsPending.delete(cacheKey);}
 }catch(e){ctx.error("Intelligence search failed",e.status||502);return json(e.status||502,{error:e.status===400||e.status===401||e.status===403||e.status===503||e.safe?e.message:"Tavily search unavailable; check gateway or provider."});}
}});
