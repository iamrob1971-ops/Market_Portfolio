"use strict";
// Private, read-only SnapTrade Commercial Test adapter.
// Easy Auth must REQUIRE authentication at the platform layer.
// BROKERAGE_ALLOWED_OBJECT_ID must be set to the authorized Entra user's object ID.
const { app } = require("@azure/functions");
const { Snaptrade, SnaptradeAuth } = require("snaptrade-typescript-sdk");
const noStore = { "Cache-Control": "no-store, private", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const reply = (status, body) => ({ status, headers: { ...noStore, "Content-Type": "application/json; charset=utf-8" }, jsonBody: body });
const fail = (status, error) => reply(status, { error });
function authorize(req) {
  const raw = req.headers.get("x-ms-client-principal");
  if (!raw) return { status: 401, error: "Microsoft sign-in required." };
  const permitted = (process.env.BROKERAGE_ALLOWED_OBJECT_ID || "").trim().toLowerCase();
  if (!permitted) return { status: 503, error: "Brokerage user authorization not configured." };
  try {
    const p = JSON.parse(Buffer.from(raw, "base64").toString("utf8"));
    const oid = (p.claims || []).find(c => ["http://schemas.microsoft.com/identity/claims/objectidentifier", "oid"].includes(c.typ))?.val || p.userId;
    if (!oid || String(oid).toLowerCase() !== permitted) return { status: 403, error: "Not authorized for brokerage data." };
  } catch (_) { return { status: 401, error: "Invalid authenticated principal." }; }
  return null;
}
const clean = value => value == null ? null : String(value);
const amount = value => value == null || value === "" ? null : String(value);
function normalizePositions(payload) {
  const rows = Array.isArray(payload?.results) ? payload.results : [];
  return rows.map((p, i) => ({
    row: i + 1,
    instrumentId: clean(p.instrument?.id),
    kind: clean(p.instrument?.kind),
    symbol: clean(p.instrument?.symbol || p.instrument?.raw_symbol),
    description: clean(p.instrument?.description),
    units: amount(p.units),
    price: amount(p.price),
    costBasisPerUnit: amount(p.cost_basis),
    currency: clean(p.currency || p.instrument?.currency),
    cashEquivalent: p.cash_equivalent === true
  }));
}
function normalizeBalances(b) {
  if (!b) return null;
  const entries = values => Array.isArray(values) ? values.map(x => ({
    currency: clean(x.currency), amount: amount(x.amount),
    ...(x.basis ? { basis: clean(x.basis) } : {})
  })) : null;
  return {
    netValue: b.net_value ? { amount: amount(b.net_value.amount), currency: clean(b.net_value.currency) } : null,
    cashOrMargin: clean(b.cash_or_margin),
    cash: entries(b.cash), buyingPower: entries(b.buying_power),
    marginLoanBalances: entries(b.margin?.loan_balances),
    asOf: clean(b.data_freshness?.as_of)
  };
}
const brokerLabel = b => clean(b?.display_name || b?.name || b?.slug);
const normalizeSlug = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
function brokerKey(b) {
  const slug = normalizeSlug(b?.slug);
  if (slug === "FIDELITY") return "fidelity";
  if (["IBKR","IBKRFLEX","INTERACTIVEBROKERS","INTERACTIVEBROKERSFLEX"].includes(slug)) return "ibkr";
  if (["USBANK","USBANCORP","USBANCORPADVISORS","USBANCORPINVESTMENTS"].includes(slug)) return "usbank";
  return null;
}
const brokerNames = { fidelity: "Fidelity", ibkr: "Interactive Brokers", usbank: "U.S. Bank" };
function snapClient() {
  const keys = ["SNAPTRADE_CLIENT_ID", "SNAPTRADE_CONSUMER_KEY", "SNAPTRADE_USER_ID", "SNAPTRADE_USER_SECRET"];
  if (keys.some(k => !process.env[k] || process.env[k].startsWith("@Microsoft.KeyVault("))) return null;
  const api = new Snaptrade({auth: SnaptradeAuth.commercialApiKey({
    clientId: process.env.SNAPTRADE_CLIENT_ID, consumerKey: process.env.SNAPTRADE_CONSUMER_KEY
  })});
  return { api, userId: process.env.SNAPTRADE_USER_ID, userSecret: process.env.SNAPTRADE_USER_SECRET };
}
async function inventory(client) {
  const {api,userId,userSecret}=client;
  const [list,auths]=await Promise.all([
    api.accountInformation.listAllUserAccounts({userId,userSecret}),
    api.connections.listBrokerageAuthorizations({userId,userSecret})
  ]);
  if (!Array.isArray(list.data?.results) || !Array.isArray(auths.data)) throw Error("Unexpected provider inventory schema");
  const all=list.data.results;
  const connections=auths.data;
  const byId=new Map(connections.map(c=>[c.id,c]));
  function match(a) {
    const c=byId.get(a.connection_id);
    if (!c || !c.brokerage || (a.institution_id && c.brokerage.id && a.institution_id!==c.brokerage.id)) return null;
    return c;
  }
  return {all,connections,match};
}
async function preview(key="fidelity") {
  const client=snapClient();
  if (!client) return fail(503,"One or more SnapTrade Key Vault references are unavailable.");
  const {api,userId,userSecret}=client;
  const {all,connections,match}=await inventory(client);
  const unknown=all.filter(a=>a.kind==="investment"&&!match(a));
  if (unknown.length) return fail(409,"One or more investment accounts could not be matched to an institution. No snapshot returned.");
  const selected=all.filter(a=>a.kind==="investment"&&brokerKey(match(a)?.brokerage)===key);
  if (connections.some(c=>brokerKey(c.brokerage)===key&&c.disabled)) return fail(409,"A connection for this brokerage is disabled. Reconnect before refreshing.");
  const accounts = await Promise.all(selected.map(async a => {
    const result = {
      id: clean(a.id), name: clean(a.display_name || a.name), accountType: clean(a.raw_type || a.type),
      institutionId: clean(a.institution_id), brokerageSlug: clean(match(a)?.brokerage?.slug), connectionId: clean(a.connection_id), maskedAccountNumber: clean(a.masked_account_number),
      reportedNetValue: a.net_value || null, balances: null, positions: [], positionsAsOf: null, errors: []
    };
    const [balances, positions] = await Promise.allSettled([
      api.accountInformation.getAccountBalancesV2({ accountId: a.id, userId, userSecret }),
      api.accountInformation.getAllAccountPositions({ accountId: a.id, userId, userSecret })
    ]);
    if (balances.status === "fulfilled") result.balances = normalizeBalances(balances.value.data);
    else result.errors.push("Balance retrieval unavailable");
    if (positions.status === "fulfilled") {
      result.positions = normalizePositions(positions.value.data);
      result.positionsAsOf = clean(positions.value.data?.data_freshness?.as_of);
    } else result.errors.push("Positions retrieval unavailable");
    return result;
  }));
  return reply(200, {
    source: "SnapTrade Commercial Test / " + brokerNames[key],
    retrievedAt: new Date().toISOString(),
    providerDataMayBeCached: true,
    allAccountCount: all.length, investmentAccountCount: selected.length,
    note: "Broker-reported net equity is authoritative; do not add cash twice to cash-equivalent holdings. Null margin loan is unknown, not proof of a loan.",
    accounts
  });
}
app.http("fidelityPreview", {
  methods: ["GET"], authLevel: "anonymous", route: "brokerage/fidelity/preview",
  handler: async (req, ctx) => {
    const denied = authorize(req);
    if (denied) return reply(denied.status, { error: denied.error });
    try { return await preview(); }
    catch (e) {
      // Never log request data, account data, provider errors or raw secrets.
      ctx.error("Fidelity preview provider request failed (sanitized)");
      return reply(502, { error: "SnapTrade request failed. Check the existing connection and Azure settings." });
    }
  }
});
// Diagnostics and connection management never import or mutate portfolio records.
function protectedRoute(name,method,route,fn) {
  app.http(name,{methods:[method],authLevel:"anonymous",route,handler:async(req,ctx)=>{
    const denied=authorize(req);
    if(denied)return fail(denied.status,denied.error);
    const client=snapClient();
    if(!client)return fail(503,"SnapTrade settings unavailable.");
    try{return await fn(req,client);}
    catch(_){ctx.error(name+" provider request failed (sanitized)");return fail(502,"SnapTrade request failed. Check connection and gateway settings.");}
  }});
}
protectedRoute("snaptradeConnections","GET","brokerage/connections",async(req,client)=>{
  const {all,connections,match}=await inventory(client);
  return reply(200,{retrievedAt:new Date().toISOString(),connectionCount:connections.length,
    unmatchedInvestmentAccounts:all.filter(a=>a.kind==="investment"&&!match(a)).length,
    connections:connections.map(c=>({connectionId:clean(c.id),brokerage:brokerLabel(c.brokerage),slug:clean(c.brokerage?.slug),brokerKey:brokerKey(c.brokerage),
      disabled:c.disabled===true,type:clean(c.type),investmentAccountCount:all.filter(a=>a.kind==="investment"&&match(a)?.id===c.id).length}))});
});
const managerOrigin="https://market-portfolio-gateway-dafrbba7grdjgbhn.westus3-01.azurewebsites.net";
function checkedPortal(response){
  const url=new URL(response.data?.redirectURI);
  if(url.protocol!=="https:"||url.hostname!=="app.snaptrade.com"||url.username||url.password||url.port)throw Error("Unexpected portal URL");
  return reply(200,{url:url.href});
}
protectedRoute("snaptradeReconnect","POST","brokerage/reconnect",async(req,client)=>{
  if(req.headers.get("origin")!==managerOrigin)return fail(403,"Open the secure Azure brokerage manager to reconnect.");
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return fail(415,"JSON request required.");
  let body;
  try{body=await req.json();}catch(_){return fail(400,"Invalid request.");}
  const id=body?.connectionId;
  if(typeof id!=="string"||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))return fail(400,"Select an existing connection.");
  const {api,userId,userSecret}=client;
  // Verify against the configured user's current connections, not caller-supplied broker names.
  const result=await api.connections.listBrokerageAuthorizations({userId,userSecret});
  if(!Array.isArray(result.data))throw Error("Unexpected provider connection schema");
  const connection=result.data.find(c=>c.id===id);
  if(!connection||!brokerKey(connection.brokerage))return fail(404,"Supported connection not found.");
  if(connection.disabled!==true)return fail(409,"Connection is already active. Check connections again.");
  const response=await api.authentication.loginSnapTradeUser({userId,userSecret,reconnect:id,connectionType:"read"});
  return checkedPortal(response);
});
protectedRoute("snaptradeConnect","POST","brokerage/connect",async(req,client)=>{
  // Same-origin only; no arbitrary redirect or trading permission.
  const origin=req.headers.get("origin");
  if(origin!==managerOrigin)return fail(403,"Open the secure Azure brokerage manager to connect.");
  const {api,userId,userSecret}=client;
  const response=await api.authentication.loginSnapTradeUser({userId,userSecret,connectionType:"read"});
  return checkedPortal(response);
});
protectedRoute("snaptradeBrokerPreview","GET","brokerage/preview/{broker}",async(req)=>{
  const key=req.params.broker;
  if(!["ibkr","usbank"].includes(key))return fail(400,"Choose ibkr or usbank.");
  return preview(key);
});
const managerPage=String.raw`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Brokerage Connections</title><style>
body{font:16px system-ui;background:#f4f7fb;color:#16283e;margin:clamp(12px,4vw,28px);max-width:1100px}h1{font-size:25px}button{font:inherit;padding:9px 13px;margin:3px;cursor:pointer;border:1px solid #b8c9db;border-radius:7px;background:white;color:#163b6b}button:disabled{opacity:.55;cursor:default}button.reconnect{background:#2457bb;color:white;border-color:#2457bb}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:white;padding:18px;border:1px solid #dce4ef}a{color:#2357c6}.card{background:white;border:1px solid #dce4ef;border-radius:10px;padding:16px;margin:12px 0;display:flex;align-items:center;gap:12px;flex-wrap:wrap}.broker{flex:1;min-width:160px}.badge{font-size:13px;font-weight:600;padding:4px 9px;border-radius:14px;background:#dcfce7;color:#166534}.disabled{background:#fef3c7;color:#92400e}.muted{color:#52657b;font-size:14px}.actions{display:flex;flex-wrap:wrap;gap:4px}#message{min-height:23px}
</style><h1>Brokerage Connections</h1><p class="muted">Read-only SnapTrade connections. Repair a disabled connection without creating a duplicate. Complete authorization on SnapTrade, then return here and check connections before refreshing portfolio holdings.</p><div class="actions"><button id="status">Check connections</button><button id="connect">Connect a new brokerage</button><button id="usb">Preview U.S. Bank</button><button id="ib">Preview Interactive Brokers</button></div><p><a href="/api/brokerage/fidelity">Fidelity diagnostic viewer</a></p><p id="message" role="status" aria-live="polite"></p><section id="connections" aria-label="Brokerage connection status"></section><pre id="output" hidden></pre><script>
"use strict";
const msg=document.getElementById("message"),out=document.getElementById("output"),cards=document.getElementById("connections");
let busy=false;
async function load(path,method="GET",body){
 const headers={"Accept":"application/json"};
 if(body!==undefined)headers["Content-Type"]="application/json";
 const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
 const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed");return d;
}
function setBusy(value){busy=value;document.querySelectorAll("button").forEach(b=>b.disabled=value);}
function node(tag,text,cls){const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n}
async function launch(path,body,question){
 if(busy||!confirm(question))return;
 setBusy(true);msg.textContent="Generating secure portal...";
 try{const d=await load(path,"POST",body);const url=new URL(d.url);if(url.protocol!=="https:"||url.hostname!=="app.snaptrade.com"||url.username||url.password||url.port)throw Error("Unexpected portal URL.");location.assign(url.href);}
 catch(e){msg.textContent=e.message;setBusy(false)}
}
async function check(){
 if(busy)return;setBusy(true);cards.replaceChildren();out.hidden=true;msg.textContent="Checking connections...";
 try{
 const d=await load("/api/brokerage/connections");
 for(const c of d.connections||[]){
  const card=node("article","","card"),broker=node("div","","broker");
  broker.append(node("strong",c.brokerage||c.slug||"Unknown brokerage"),node("div",String(c.investmentAccountCount)+" investment account(s) · "+(c.type||"Access type unavailable"),"muted"));
  card.append(broker,node("span",c.disabled?"Disabled":"Active","badge"+(c.disabled?" disabled":"")));
  if(c.disabled&&c.brokerKey&&c.connectionId){
   const b=node("button","Reconnect","reconnect");b.type="button";b.onclick=()=>launch("/api/brokerage/reconnect",{connectionId:c.connectionId},"Repair the existing "+(c.brokerage||"brokerage")+" connection? Continue with the same brokerage account in read-only mode.");card.append(b);
  }
  cards.append(card);
 }
 if(!d.connections?.length)cards.append(node("p","No brokerage connections found."));
 msg.textContent="Checked "+new Date(d.retrievedAt).toLocaleString()+". No portfolio records changed."+(d.unmatchedInvestmentAccounts?" "+d.unmatchedInvestmentAccounts+" unmatched investment account(s).":"");
 }catch(e){msg.textContent=e.message}finally{setBusy(false)}
}
async function show(path){if(busy)return;setBusy(true);out.textContent="";out.hidden=false;msg.textContent="Retrieving...";try{const d=await load(path);out.textContent=JSON.stringify(d,null,2);msg.textContent="Retrieved. No portfolio changes."}catch(e){msg.textContent=e.message}finally{setBusy(false)}}
document.getElementById("status").onclick=check;
document.getElementById("usb").onclick=()=>show("/api/brokerage/preview/usbank");
document.getElementById("ib").onclick=()=>show("/api/brokerage/preview/ibkr");
document.getElementById("connect").onclick=()=>launch("/api/brokerage/connect",undefined,"Create a NEW read-only SnapTrade connection? For an existing disabled connection, use Reconnect instead.");
window.addEventListener("pageshow",()=>{setBusy(false);void check()});
</script></html>`;
app.http("snaptradeManager",{methods:["GET"],authLevel:"anonymous",route:"brokerage/manage",handler:async req=>{
  const denied=authorize(req);
  if(denied)return fail(denied.status,denied.error);
  return {status:200,headers:{...noStore,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"},body:managerPage};
}});
const page = String.raw`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fidelity  -  Connected Preview</title><style>body{font:15px system-ui;background:#f4f7fb;color:#16283e;margin:0}main{max-width:1200px;margin:auto;padding:22px}h1{font-size:25px}button{background:#2457bb;color:white;border:0;border-radius:8px;padding:11px 17px;cursor:pointer}button:disabled{opacity:.6}section{background:white;border:1px solid #dce4ef;border-radius:12px;padding:18px;margin:14px 0}.muted{color:#62758b}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;white-space:nowrap}th,td{border-bottom:1px solid #e8eef5;text-align:left;padding:9px}td.num{text-align:right}th{font-size:12px;color:#64748b}strong{font-weight:700}</style><main><h1>Fidelity  -  Connected Preview</h1><p class="muted">Read-only SnapTrade Commercial Test data. When opened from Market Portfolio, use Send to Market Portfolio after reviewing the connected Fidelity accounts. The receiver confirms replacement before updating IndexedDB. Account data may be cached; confirm all accounts are Fidelity.</p><button id="load">Retrieve Fidelity preview</button> <button id="send" disabled>Send to Market Portfolio</button> <button id="copy" disabled>Copy for dashboard</button> <span id="message" role="status"></span><div id="results"></div></main><script>
"use strict";
const root=document.getElementById("results"),msg=document.getElementById("message"),btn=document.getElementById("load"),send=document.getElementById("send"),copy=document.getElementById("copy");
let lastPreview=null;
const fmt=(v,c)=>v===null||v===undefined||v===""?"--":c&&Number.isFinite(Number(v))?new Intl.NumberFormat(undefined,{style:"currency",currency:c}).format(Number(v)):String(v);
const safeText=v=>String(v??"").replace(/Â·|·/g," - ");
const numeric=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
const money=(v,c)=>v===null?"Unavailable":fmt(v,c||"USD");
function summary(a){
 const b=a.balances,cur=b?.netValue?.currency||a.reportedNetValue?.currency||"USD";
 const equity=numeric(b?.netValue?.amount??a.reportedNetValue?.amount);
 let holdings=0,cashEquivalent=0,complete=true,priced=0;
 for(const p of a.positions){const units=numeric(p.units),price=numeric(p.price);if(units===null||price===null||(p.currency&&p.currency!==cur)){complete=false;continue}const v=units*price;holdings+=v;priced++;if(p.cashEquivalent)cashEquivalent+=v}
 const cash=(b?.cash||[]).filter(x=>x.currency===cur).reduce((n,x)=>n+(numeric(x.amount)||0),0);
 const hasCash=Array.isArray(b?.cash)&&b.cash.some(x=>x.currency===cur);
 return {cur,equity,holdings:complete?holdings:null,cashEquivalent:complete?cashEquivalent:null,cash:hasCash?cash:null,priced,total:a.positions.length,complete:complete&&!a.errors.length};
}
const node=(tag,txt,parent,cls)=>{const e=document.createElement(tag);e.textContent=txt??"";if(cls)e.className=cls;parent.append(e);return e};
function table(parent,heads,rows){const wrap=node("div","",parent,"scroll"),t=node("table","",wrap),tr=node("tr","",t);heads.forEach(x=>node("th",x,tr));rows.forEach(r=>{const tr=node("tr","",t);r.forEach((v,i)=>node("td",v,tr,i>0?"num":""))})}
btn.onclick=async()=>{
  btn.disabled=true;send.disabled=true;copy.disabled=true;lastPreview=null;msg.textContent="Requesting brokerage data...";root.replaceChildren();
  try{
    const res=await fetch("/api/brokerage/fidelity/preview",{method:"GET",credentials:"same-origin",headers:{"Accept":"application/json"}});
    const type=res.headers.get("content-type")||"";
    if(!type.includes("application/json"))throw Error("Azure returned HTTP "+res.status+" without JSON. Check Microsoft sign-in, then reload.");
    const d=await res.json();
    if(!res.ok)throw Error(d.error||"HTTP "+res.status);
    msg.textContent="Retrieved "+new Date(d.retrievedAt).toLocaleString()+"  -  "+d.investmentAccountCount+" connected investment accounts";
    lastPreview=d;
    copy.disabled=false;
    send.disabled=!window.opener||!new URLSearchParams(window.location.search).has("sync");
    if(!d.accounts.length){node("section","No investment accounts were returned. "+d.allAccountCount+" connected accounts were returned; no data was modified.",root);return}
    for(const a of d.accounts){
      const s=node("section","",root);node("h2",a.name||"Investment account",s);
      node("p","Type: "+(a.accountType||"--")+"  -  Account: "+(a.maskedAccountNumber||"Masked number unavailable")+"  -  Institution ID: "+(a.institutionId||"Unavailable"),s,"muted");
      const b=a.balances,su=summary(a);
      table(s,["Account reconciliation","Amount"],[
        ["Broker-reported net equity",money(su.equity,su.cur)],
        ["Priced positions (includes money-market funds)",money(su.holdings,su.cur)],
        ["Of which: flagged cash equivalents",money(su.cashEquivalent,su.cur)],
        ["Separately reported cash (may overlap with funds)",money(su.cash,su.cur)],
        ["Positions with usable units and prices",su.priced+" of "+su.total],
        ["Data status",su.complete?"Retrieved; accounting overlap unverified":"Incomplete; do not sync"]
      ]);
      node("p","Do not add cash equivalents to positions a second time. Broker net equity is the reference figure; position and cash totals are not yet a proven reconciliation formula.",s,"muted");
      node("p","Margin classification: "+(b?.cashOrMargin||"Unknown")+"  -  Balance as of: "+(b?.asOf||"Unknown"),s,"muted");
      if(b?.cash?.length)table(s,["Reported cash currency","Amount"],b.cash.map(x=>[x.currency,fmt(x.amount,x.currency)]));
      if(b?.marginLoanBalances?.length)table(s,["Reported margin loan currency","Amount"],b.marginLoanBalances.map(x=>[x.currency,fmt(x.amount,x.currency)]));
      else node("p","Margin loan detail: "+(b?.marginLoanBalances===null?"Not reported":"No reported loan entries"),s,"muted");
      node("h3","Positions ("+a.positions.length+")",s);
      table(s,["Symbol","Type","Units","Price","Average basis/unit","Currency","Counted in cash"],a.positions.map(p=>[
        (safeText(p.symbol)||"--")+" - "+safeText(p.description),p.kind||"--",fmt(p.units),fmt(p.price,p.currency),fmt(p.costBasisPerUnit,p.currency),
        p.currency||"--",p.cashEquivalent?"Yes":"No"
      ]));
      node("p","Positions as of: "+(a.positionsAsOf||"Unknown"),s,"muted");
      a.errors.forEach(x=>node("p","Unavailable: "+x,s,"muted"));
    }
  }catch(e){msg.textContent=e.message||"Unable to retrieve Fidelity data"}
  finally{btn.disabled=false}
};
copy.onclick=async()=>{
  if(!lastPreview){msg.textContent="Retrieve Fidelity accounts first.";return}
  const snapshot=JSON.stringify({transferFormat:"market-portfolio-fidelity-snapshot-v1",payload:lastPreview});
  try{await navigator.clipboard.writeText(snapshot);msg.textContent="Fidelity snapshot copied. Return to Market Portfolio, paste in the Fidelity Connected tab and review replacement. Clipboard contains private account data."}
  catch(_){
    const field=document.createElement("textarea");field.value=snapshot;field.setAttribute("aria-label","Fidelity snapshot to copy");field.style.width="100%";field.style.height="100px";root.prepend(field);field.focus();field.select();msg.textContent="Clipboard permission unavailable. Use Ctrl+C on the selected snapshot, then paste into Market Portfolio.";
  }
};
send.onclick=()=>{
  const token=new URLSearchParams(window.location.search).get("sync");
  if(!window.opener||!token||!lastPreview){msg.textContent="Open this viewer using Replace / Refresh Fidelity in Market Portfolio.";return}
  if(!confirm("Send these "+lastPreview.accounts.length+" account summaries and positions to the Market Portfolio tab for REVIEW before replacement?"))return;
  window.opener.postMessage({type:"market-portfolio:fidelity-v1",nonce:token,payload:lastPreview},"https://iamrob1971-ops.github.io");
  msg.textContent="Sent to Market Portfolio. Review and confirm replacement in the dashboard window.";
};
</script></html>`;
app.http("fidelityViewer", {
  methods: ["GET"], authLevel: "anonymous", route: "brokerage/fidelity",
  handler: async req => {
    const denied = authorize(req);
    if (denied) return { status: denied.status, headers: { ...noStore, "Content-Type": "text/plain" }, body: denied.error };
    return { status: 200, headers: { ...noStore, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }, body: page };
  }
});

 // Read-only transaction diagnostic; no portfolio or SharePoint writes.
 protectedRoute("snaptradeTransactionPreview","GET","brokerage/transactions/{broker}",async(req,client)=>{
  const key=req.params.broker;if(!Object.hasOwn(brokerNames,key))return fail(400,"Choose fidelity, usbank or ibkr.");
  const today=new Date().toISOString().slice(0,10),start=req.query.get("start")||new Date(Date.now()-30*86400000).toISOString().slice(0,10),end=req.query.get("end")||today;
  const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
  if(!valid(start)||!valid(end)||start>end||end>today||Date.parse(end)-Date.parse(start)>366*86400000)return fail(400,"Use valid UTC dates spanning no more than 366 days.");
  const offset=Number(req.query.get("offset")||0),limit=Number(req.query.get("limit")||100),account=req.query.get("account");
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>200)return fail(400,"Invalid offset or limit (1–200).");
  const {all,match}=await inventory(client),selected=all.filter(a=>a.kind==="investment"&&brokerKey(match(a)?.brokerage)===key&&(!account||a.id===account));
  if(account&&!selected.length)return fail(404,"Account not found for selected brokerage.");
  const accounts=await Promise.all(selected.map(async a=>{
   const result={accountId:a.id,name:clean(a.display_name||a.name),maskedAccountNumber:clean(a.masked_account_number),disabled:match(a)?.disabled===true,transactions:[],pagination:null,error:null};
   try{
    const method=client.api.accountInformation.getAccountTransactions;
    if(typeof method!=="function"){result.error="Installed SDK lacks getAccountTransactions; inspect SDK version.";return result;}
    const response=await method.call(client.api.accountInformation,{accountId:a.id,userId:client.userId,userSecret:client.userSecret,startDate:start,endDate:end,offset,limit});
    const payload=response.data;
    if(!Array.isArray(payload?.data)||!payload.pagination){result.error="Unexpected transaction schema";result.responseKeys=Object.keys(payload||{});return result;}
    result.pagination=payload.pagination;
    result.transactions=payload.data.map(t=>({providerTransactionId:clean(t.transaction_id),originalType:clean(t.type),date:clean(t.date),description:clean(t.description),symbol:clean(t.instrument?.symbol||t.instrument?.raw_symbol),instrumentId:clean(t.instrument?.id),instrumentKind:clean(t.instrument?.kind),exchange:clean(t.instrument?.exchange),instrumentCurrency:clean(t.instrument?.currency),pricedIn:t.priced_in?{kind:clean(t.priced_in.kind),code:clean(t.priced_in.code)}:null,amount:amount(t.amount),quantity:amount(t.units),price:amount(t.price),fee:amount(t.fee),providerFxRate:amount(t.fx_rate),fieldNames:Object.keys(t)}));
   }catch(e){const status=e?.response?.status||e?.status;result.error="Transaction retrieval failed"+(Number.isInteger(status)?" (HTTP "+status+")":"");}
   return result;
  }));
  return reply(200,{source:"SnapTrade / "+brokerNames[key],start,end,retrievedAt:new Date().toISOString(),providerDataMayBeCached:true,accountCount:accounts.length,unmatchedInvestmentAccounts:all.filter(a=>a.kind==="investment"&&!match(a)).length,accounts,note:"Preview only. Amount currency follows priced_in, not instrument currency. No automatic import or balance adjustment."});
 });
