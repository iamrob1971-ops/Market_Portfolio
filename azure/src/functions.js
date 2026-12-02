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
function researchConfig(provider){
 return provider==="groq"?{key:process.env.GROQ_API_KEY,model:process.env.GROQ_MODEL||"openai/gpt-oss-120b"}:{key:process.env.GEMINI_API_KEY,model:process.env.GEMINI_MODEL||"gemini-3.8-flash"};
}
app.http("researchStatus",{methods:["GET"],authLevel:"anonymous",route:"research/status",handler:async(req)=>{
 try{requireResearchOwner(req);return json(200,Object.fromEntries(["groq","gemini"].map(p=>{const c=researchConfig(p);return [p,{configured:!!c.key,model:c.model}]})))}catch(e){return json(e.status||500,{error:e.message})}
}});
app.http("researchAsk",{methods:["POST"],authLevel:"anonymous",route:"research/ask",handler:async(req,ctx)=>{
 try{
  requireResearchOwner(req);
  if(req.headers.get("origin")!=="https://iamrob1971-ops.github.io")return json(403,{error:"Open Market Portfolio on its approved origin."});
  const b=await req.json(),provider=b.provider;
  if(!["groq","gemini"].includes(provider)||typeof b.context!=="string"||b.context.length>4000||!Array.isArray(b.messages)||!b.messages.length||b.messages.length>29||b.messages.some(m=>!["user","assistant"].includes(m.role)||typeof m.content!=="string")||b.messages.at(-1).role!=="user"||JSON.stringify(b.messages).length>100000)return json(400,{error:"Invalid or oversized research request."});
  const {key,model}=researchConfig(provider);if(!key)return json(503,{error:provider+" key not configured."});
  if(!/^[a-zA-Z0-9._/-]{1,100}$/.test(model))return json(503,{error:"Invalid model configuration."});
  const web=b.web!==false;
  const system="Financial research only. Never invent sources or current prices. Distinguish evidence from assumptions. "+b.context;
  let url,body,auth;
  if(provider==="groq"){
   url="https://api.groq.com/openai/v1/chat/completions";auth={Authorization:"Bearer "+key};
   body={model,messages:[{role:"system",content:system},...b.messages],max_completion_tokens:6000,...(web?{tools:[{type:"browser_search"}]}:{tools:[]})};
  }else{
   url="https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent";auth={"x-goog-api-key":key};
   body={systemInstruction:{parts:[{text:system}]},contents:b.messages.map(m=>({role:m.role==="assistant"?"model":"user",parts:[{text:m.content}]})),generationConfig:{maxOutputTokens:8192},...(web?{tools:[{google_search:{}}]}:{})};
  }
  const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",...auth},body:JSON.stringify(body),signal:AbortSignal.timeout(100000)});
  if(!response.ok)return json(response.status===429?429:502,{error:provider+" provider HTTP "+response.status+"; check model, key, quota and search entitlement."});
  const d=await response.json(),m=d.choices?.[0]?.message,c=d.candidates?.[0];
  const answer=provider==="groq"?m?.content:c?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||"").join("\n");
  if(typeof answer!=="string"||!answer.trim())return json(502,{error:"No research answer returned."});
  const sources=provider==="gemini"?(c?.groundingMetadata?.groundingChunks||[]).map(x=>({title:x.web?.title,url:x.web?.uri})):(m?.annotations||[]).map(x=>({title:x.url_citation?.title||x.title,url:x.url_citation?.url||x.url}));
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
