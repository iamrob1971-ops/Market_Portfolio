/* Microsoft Graph connection and read-only schema verification. No portfolio data uploaded. */
(()=>{
"use strict";
const CLIENT="bc4efc91-8b56-4f59-bf0e-f42e4724e2f6",TENANT="daa6322e-b4e5-415c-8cc7-258c866f29d7";
const REDIRECT="https://iamrob1971-ops.github.io/Market_Portfolio/";
const HOST="rmr1971.sharepoint.com",SITE="/sites/Bible_App",BASE="https://graph.microsoft.com/v1.0";
const scopes=["User.Read","Sites.ReadWrite.All"];
const schema={
 Market_AI_Threads:{Title:"text",ThreadId:"text",TopicType:"choice",TopicKey:"text",OwnerScope:"text",CreatedAt:"dateTime",UpdatedAt:"dateTime",LastModel:"text",Tier:"choice",MessageCount:"number",ForkedFrom:"text",IsDefault:"boolean",IsArchived:"boolean",IsPinned:"boolean",IsDeleted:"boolean",Revision:"number",SchemaVersion:"number"},
 Market_AI_Messages:{Title:"text",MessageId:"text",ThreadId:"text",MessageRole:"choice",MessageText:"text:multi",SequenceNo:"number",CreatedAt:"dateTime",UpdatedAt:"dateTime",Model:"text",Tier:"choice",MessageStatus:"choice",ContextScope:"choice",IncludedPosition:"boolean",SourceReference:"text:multi",SourceDate:"dateTime",InputTokens:"number",OutputTokens:"number",Revision:"number",IsDeleted:"boolean"},
 Market_Checkpoints:{Title:"text",CheckpointId:"text",CheckpointType:"choice",MonthKey:"text",PortfolioGroup:"text",CapturedAt:"dateTime",SourceAsOf:"dateTime",ReportedValue:"number",EstimatedValue:"number",MarketAdjustment:"number",CashValue:"number",UnrealizedPnL:"number",EstimatedAnnualDividends:"number",CoveragePercent:"number",CurrencyCode:"text",SnapshotJSON:"text:multi",Notes:"text:multi",Revision:"number",SchemaVersion:"number",IsDeleted:"boolean"},
 Market_AI_Prompts:{Title:"text",PromptId:"text",TopicType:"choice",Category:"choice",PromptText:"text:multi",IsDefault:"boolean",IsActive:"boolean",IsPinned:"boolean",SortOrder:"number",CreatedAt:"dateTime",UpdatedAt:"dateTime",Revision:"number"}
};
const ids={Market_AI_Threads:"ThreadId",Market_AI_Messages:"MessageId",Market_Checkpoints:"CheckpointId",Market_AI_Prompts:"PromptId"};
let app=null,account=null,busy=false,restoring=false;
let operationTail=Promise.resolve(),queued=0,sessionVersion=0;
window.addEventListener("market-sp-disconnected",()=>{sessionVersion++;});
const nav=document.querySelector("main nav");if(!nav)return;
const button=document.createElement("button");button.type="button";button.textContent="SharePoint";button.dataset.tab="sharepoint-connection";nav.append(button);
const panel=document.createElement("section");panel.id="sharepoint-connection";panel.className="tab";panel.innerHTML='<div class="card"><h2>SharePoint connection</h2><p class="muted">Connect to Microsoft and verify the four configured Market lists. Verification reads metadata only. Separate manual synchronization controls below transfer selected records after review. No permission changes are made.</p><p><strong>Site:</strong> rmr1971.sharepoint.com/sites/Bible_App</p><div class="actions"><button type="button" class="btn" id="marketSpConnect">Connect to Microsoft</button><button type="button" class="btn secondary" id="marketSpVerify" disabled>Verify lists and schema</button><button type="button" class="btn secondary" id="marketSpDisconnect" disabled>Disconnect</button></div><p id="marketSpStatus" role="status" class="muted">Not connected.</p><p id="marketSpQueue" role="status" class="muted"></p><div id="marketSpResults"></div></div>';nav.parentNode.append(panel);
button.onclick=()=>tab("sharepoint-connection");
const el=id=>document.getElementById(id),status=s=>el("marketSpStatus").textContent=s;
function controls(){el("marketSpConnect").disabled=busy||restoring||!!account;el("marketSpVerify").disabled=busy||!account;el("marketSpDisconnect").disabled=busy||queued>0||!account;el("marketSpVerify").disabled=busy||queued>0||!account;el("marketSpConnect").disabled=busy||queued>0||restoring||!!account;el("marketSpQueue").textContent=queued?queued+" SharePoint operation(s) waiting or running.":"";}
function ensureApp(){if(app)return app;if(!window.msal)throw Error("Microsoft sign-in library did not load. Refresh and check browser network settings.");app=new msal.PublicClientApplication({auth:{clientId:CLIENT,authority:"https://login.microsoftonline.com/"+TENANT,redirectUri:REDIRECT,navigateToLoginRequestUrl:false},cache:{cacheLocation:"sessionStorage",storeAuthStateInCookie:false}});return app}
function announce(){window.dispatchEvent(new Event("market-sp-connected"))}
async function restore(){if(busy||restoring||account)return;restoring=true;controls();status("Checking saved Microsoft session…");try{const client=ensureApp(),cached=client.getAllAccounts().filter(a=>a.tenantId===TENANT),active=client.getActiveAccount();const candidate=active&&cached.some(a=>a.homeAccountId===active.homeAccountId)?active:cached.length===1?cached[0]:null;if(!candidate){status(cached.length>1?"Select your Microsoft account to continue.":"Microsoft sign-in required.");return;}const result=await client.acquireTokenSilent({account:candidate,scopes});account=result.account||candidate;client.setActiveAccount(account);status("Microsoft session restored · connected.");}catch(e){status("Microsoft session could not be restored. Connect to Microsoft to continue.");}finally{restoring=false;controls();if(account)announce();}}
async function token(){try{return (await app.acquireTokenSilent({account,scopes})).accessToken}catch(e){if(e instanceof msal.InteractionRequiredAuthError||["interaction_required","login_required","consent_required"].includes(e.errorCode)){account=null;status("Microsoft session expired. Select Connect to Microsoft to renew.");window.dispatchEvent(new Event("market-sp-disconnected"));throw Error("Microsoft sign-in required. Select Connect to Microsoft.");}throw e;}}
async function get(url,access){const u=new URL(url);if(u.origin!=="https://graph.microsoft.com")throw Error("Unexpected Graph endpoint.");const res=await fetch(u.href,{headers:{Authorization:"Bearer "+access}});if(!res.ok)throw Error("Microsoft Graph returned HTTP "+res.status+". Check consent and site permissions.");return res.json()}
async function pages(url,access){const out=[];while(url){const data=await get(url,access);out.push(...(data.value||[]));url=data["@odata.nextLink"]||null}return out}
function typeMatches(column,type){if(type==="text:multi")return !!column.text&&column.text.allowMultipleLines===true;if(type==="text")return !!column.text&&column.text.allowMultipleLines!==true;return !!column[type]}
function renderResult(name,lines,ok){const card=document.createElement("div");card.className="card";const h=document.createElement("h3");h.textContent=(ok?"✓ ":"Review: ")+name;card.append(h);for(const line of lines){const p=document.createElement("p");p.className="muted";p.textContent=line;card.append(p)}el("marketSpResults").append(card)}
el("marketSpConnect").onclick=async()=>{if(busy||restoring||account)return;busy=true;controls();try{const client=ensureApp(),cached=client.getAllAccounts().filter(a=>a.tenantId===TENANT);const result=await client.loginPopup({scopes,...(cached.length>1?{prompt:"select_account"}:cached.length===1?{loginHint:cached[0].username}:{})});account=result.account;if(!account||account.tenantId!==TENANT){account=null;throw Error("Select an account from the configured Microsoft tenant.");}client.setActiveAccount(account);status("Connected. Loading portfolio configuration automatically.")}catch(e){account=null;status("Sign-in failed: "+(e.errorCode||e.message||"Unknown error"))}finally{busy=false;controls();if(account)window.dispatchEvent(new Event("market-sp-connected"));}};
el("marketSpDisconnect").onclick=async()=>{busy=true;controls();try{if(app&&account)await app.logoutPopup({account,postLogoutRedirectUri:REDIRECT,mainWindowRedirectUri:REDIRECT});account=null;el("marketSpResults").replaceChildren();status("Disconnected.");window.dispatchEvent(new Event("market-sp-disconnected"))}catch(e){status("Disconnect failed. Close this tab to clear its session cache.")}finally{busy=false;controls()}};
el("marketSpVerify").onclick=async()=>{busy=true;controls();el("marketSpResults").replaceChildren();status("Checking site and list metadata…");try{const access=await token(),site=await get(BASE+"/sites/"+HOST+":"+SITE,access);const lists=await pages(BASE+"/sites/"+encodeURIComponent(site.id)+"/lists?$select=id,name,displayName",access);let passed=0;
for(const [name,expected] of Object.entries(schema)){const list=lists.find(x=>x.name===name||x.displayName===name);if(!list){renderResult(name,["List not found."],false);continue}
try{const columns=await pages(BASE+"/sites/"+encodeURIComponent(site.id)+"/lists/"+encodeURIComponent(list.id)+"/columns",access);const byName=new Map(columns.map(c=>[c.name,c]));const problems=[];for(const [field,type] of Object.entries(expected)){const c=byName.get(field);if(!c)problems.push("Missing internal field: "+field);else if(!typeMatches(c,type))problems.push("Unexpected data type: "+field+" (expected "+type+")");}
const key=byName.get(ids[name]);if(key&&!key.enforceUniqueValues)problems.push("Enable unique values on "+ids[name]+".");if(key&&!key.required)problems.push("Make "+ids[name]+" required.");
const ok=problems.length===0;if(ok)passed++;renderResult(name,["List GUID: "+list.id,"Expected fields: "+Object.keys(expected).length,...(ok?["All expected names and types matched; unique ID is required and enforced."]:problems)],ok)}catch(e){renderResult(name,[e.message],false)}}
status("Verified "+passed+" of 4 list schemas. No list records were read or changed.")}catch(e){status("Verification failed: "+e.message)}finally{busy=false;controls()}};

// Separate, on-demand delegated mail consent; never changes SharePoint scopes.
let mailBusy=false;
window.MarketMail={
 account:()=>account?.username||"",
 async authorize(interactive=false,mode="draft"){
  const permission=mode==="send"?"Mail.Send":"Mail.ReadWrite";
  if(!account||restoring)throw Error("Connect to Microsoft in the SharePoint tab first.");
  if(mailBusy)throw Error("Mail authorization is already running.");
  const selected=account,request={account:selected,scopes:[permission]};
  mailBusy=true;
  try{
   const result=interactive?await ensureApp().acquireTokenPopup(request):await ensureApp().acquireTokenSilent(request);
   if(!account||account.homeAccountId!==selected.homeAccountId||result.account?.homeAccountId!==selected.homeAccountId)throw Error("Microsoft account changed. Reopen the email dialog.");
   if(!result.accessToken||!result.scopes?.some(s=>s.toLowerCase().split("/").at(-1)===permission.toLowerCase()))throw Error(permission+" consent is required.");
   return result.accessToken;
  }finally{mailBusy=false;}
 },
 async draft(subject,recipients,html,expectedAccount){
  if(!expectedAccount||account?.username!==expectedAccount)throw Error("Microsoft account changed; reopen the email dialog.");
  if(!subject||subject.length>255||!Array.isArray(recipients)||!recipients.length||recipients.length>20||typeof html!=="string"||!html||html.length>1000000)throw Error("Review subject, recipients and message size.");
  const access=await this.authorize(false);
  if(account?.username!==expectedAccount)throw Error("Microsoft account changed; reopen the email dialog.");
  let response;
  try{response=await fetch(BASE+"/me/messages",{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({subject,body:{contentType:"HTML",content:html},toRecipients:recipients.map(address=>({emailAddress:{address}}))})});}
  catch(e){throw Error("Draft creation could not be confirmed. Check Outlook Drafts before retrying to avoid duplicates.");}
  if(response.status!==201)throw Error("Outlook draft creation returned HTTP "+response.status+". Check mail consent, mailbox access and Outlook Drafts before retrying.");
  let result;try{result=await response.json()}catch(e){throw Error("Draft response could not be read. Check Outlook Drafts before retrying.");}
  if(!result.id||result.isDraft!==true)throw Error("Draft status could not be confirmed. Check Outlook Drafts before retrying.");
  return {id:result.id,webLink:result.webLink||""};
 },
 async send(subject,recipients,html,expectedAccount){
  if(!expectedAccount||account?.username!==expectedAccount)throw Error("Microsoft account changed; reopen the email dialog.");
  if(!subject||subject.length>255||!Array.isArray(recipients)||!recipients.length||recipients.length>20||typeof html!=="string"||!html||html.length>1000000)throw Error("Review subject, recipients and message size.");
  const access=await this.authorize(false,"send");
  if(account?.username!==expectedAccount)throw Error("Microsoft account changed; reopen the email dialog.");
  let response;try{response=await fetch(BASE+"/me/sendMail",{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({message:{subject,body:{contentType:"HTML",content:html},toRecipients:recipients.map(address=>({emailAddress:{address}}))},saveToSentItems:true})});}catch{throw Error("Send could not be confirmed. Check Outlook Sent Items before trying again to avoid duplicate emails.");}
  if(response.status!==202)throw Error("Microsoft returned HTTP "+response.status+". Send was not confirmed; check Sent Items before retrying.");
  return {accepted:true};
 }
};
window.MarketSharePoint={
 isConnected:()=>!!account,
 // Independent configuration list; existing AI/transaction synchronization is unchanged.
 async configurations(work){
  if(restoring)throw Error("Restoring Microsoft session; try again shortly.");if(!account)throw Error("Connect to Microsoft first.");if(busy)throw Error("Another SharePoint operation is running; no new sign-in is needed.");
  busy=true;controls();
  try{
   const access=await token(),site=await get(BASE+"/sites/"+HOST+":"+SITE,access),path=BASE+"/sites/"+encodeURIComponent(site.id)+"/lists/b526bbe1-ea5e-49a0-bfbb-a950f098c781";
   const list=await get(path+"?$select=id,name,displayName",access);
   if(list.id.toLowerCase()!=="b526bbe1-ea5e-49a0-bfbb-a950f098c781"||![list.name,list.displayName].includes("Market_Portfolio_State"))throw Error("Unexpected configuration list identity.");
   const cols=new Map((await pages(path+"/columns",access)).map(c=>[c.name,c]));
   const expected={Title:"text",ConfigKey:"text",ConfigType:"text",ConfigData:"text:multi",SchemaVersion:"number",Revision:"number",LastSyncedAt:"dateTime",Description:"text"};
   for(const [field,type] of Object.entries(expected))if(!cols.has(field)||!typeMatches(cols.get(field),type))throw Error("Market_Portfolio_State: missing or invalid column "+field);
   const key=cols.get("ConfigKey");if(!key.required||!key.enforceUniqueValues)throw Error("ConfigKey must be required and enforce unique values.");
   if(cols.get("ConfigData").text.appendChangesToExistingText===true||cols.get("ConfigData").text.textType&&cols.get("ConfigData").text.textType!=="plain")throw Error("ConfigData must be plain text without append changes.");
   async function write(url,method,body,etag){const headers={Authorization:"Bearer "+access,"Content-Type":"application/json"};if(etag)headers["If-Match"]=etag;const res=await fetch(url,{method,headers,body:JSON.stringify(body)});if(!res.ok)throw Error(res.status===412?"Configuration changed in SharePoint; re-read before editing again.":"Configuration write failed (HTTP "+res.status+").");const raw=await res.text();if(!raw.trim()){if(method==="PATCH")return null;throw Error("Configuration insert returned an empty response; re-read before retrying.");}try{return JSON.parse(raw);}catch(e){throw Error("Configuration "+method+" returned invalid JSON (HTTP "+res.status+"); re-read before retrying.");}}
   return await work({dividendMetadata:["Ticker","Exchange","Currency"].every(k=>cols.has(k)&&typeMatches(cols.get(k),"text")),read:()=>pages(path+"/items?$expand=fields&$top=200",access),insert:fields=>write(path+"/items","POST",{fields}),patch:(id,etag,fields)=>{if(!etag||etag==="*")throw Error("Missing configuration version; refusing overwrite.");return write(path+"/items/"+encodeURIComponent(id)+"/fields","PATCH",fields,etag);}});
  }finally{busy=false;controls()}
 },
 // Independent news adapter; preserve existing research and ledger contracts.
 async news(work){
  if(restoring)throw Error("Restoring Microsoft session; try again shortly.");if(!account)throw Error("Connect to Microsoft first.");if(busy)throw Error("Another SharePoint operation is running; no new sign-in is needed.");
  busy=true;controls();
  try{
   const selected=account.homeAccountId,access=await token(),site=await get(BASE+"/sites/"+HOST+":"+SITE,access),guid="2dc959cb-4cd0-4964-a876-1331decbd612",path=BASE+"/sites/"+encodeURIComponent(site.id)+"/lists/"+guid;
   const list=await get(path+"?$select=id,name,displayName",access);
   if(list.id.toLowerCase()!==guid||![list.name,list.displayName].includes("Market_News_Articles"))throw Error("Unexpected news list identity.");
   const expected={Title:"text",ArticleId:"text",ArticleURL:"text:multi",SourceDomain:"text",PublishedAt:"dateTime",FirstRetrievedAt:"dateTime",LastRetrievedAt:"dateTime",ArticleExcerpt:"text:multi",SecuritiesJSON:"text:multi",IsPinned:"boolean",PinnedAt:"dateTime",UnpinnedAt:"dateTime",UserNotes:"text:multi",Revision:"number",SchemaVersion:"number"};
   const cols=new Map((await pages(path+"/columns",access)).map(c=>[c.name,c]));
   for(const [k,t] of Object.entries(expected)){const c=cols.get(k);if(!c||!typeMatches(c,t))throw Error("Market_News_Articles: invalid column "+k);if(t==="text:multi"&&(c.text.appendChangesToExistingText===true||(c.text.textType&&c.text.textType!=="plain")))throw Error(k+" must be plain text without append changes.");}
   if(!cols.get("ArticleId").enforceUniqueValues||!cols.get("ArticleId").indexed)throw Error("ArticleId must be unique and indexed.");
   const item=id=>{if(!/^\d+$/.test(String(id)))throw Error("Invalid news item identity.");return path+"/items/"+encodeURIComponent(id);};
   async function write(url,method,fields,etag){
    if(account?.homeAccountId!==selected)throw Error("Microsoft account changed.");
    if(method!=="POST"&&(!etag||etag==="*"))throw Error("Missing news ETag; refusing write.");
    if(fields)for(const k of Object.keys(fields))if(!Object.hasOwn(expected,k))throw Error("Unexpected news field "+k);
    const headers={Authorization:"Bearer "+access,"Content-Type":"application/json"};if(etag)headers["If-Match"]=etag;
    const res=await fetch(url,{method,headers,...(fields?{body:JSON.stringify(method==="POST"?{fields}:fields)}:{})});
    if(!res.ok)throw Error(res.status===412?"News changed on another device; refresh before retrying.":"News write HTTP "+res.status+". Recheck before retry.");
    return res.status===204?null:res.json();
   }
   return await work({read:()=>pages(path+"/items?$expand=fields&$top=200",access),readItem:id=>get(item(id)+"?$expand=fields",access),insert:f=>write(path+"/items","POST",f),patch:(id,etag,f)=>write(item(id)+"/fields","PATCH",f,etag),remove:(id,etag)=>write(item(id),"DELETE",null,etag)});
  }finally{busy=false;controls()}
 },
 // Dedicated ledger discovery; does not alter existing list schemas.
 async transactions(work){
  if(restoring)throw Error("Restoring Microsoft session; try again shortly.");if(!account)throw Error("Connect to Microsoft first.");if(busy)throw Error("Another SharePoint operation is running; no new sign-in is needed.");
  busy=true;controls();
  try{
   const access=await token(),site=await get(BASE+"/sites/"+HOST+":"+SITE,access);
   const lists=await pages(BASE+"/sites/"+encodeURIComponent(site.id)+"/lists?$select=id,name,displayName",access);
   const matches=lists.filter(x=>["Portfolio_Transactions","Market_Transactions"].includes(x.name)||["Portfolio_Transactions","Market_Transactions"].includes(x.displayName));
   if(matches.length!==1)throw Error("Expected exactly one Portfolio_Transactions or Market_Transactions list on the configured site; found "+matches.length+".");
   const list=matches[0],path=BASE+"/sites/"+encodeURIComponent(site.id)+"/lists/"+encodeURIComponent(list.id),columns=await pages(path+"/columns",access);
   return await work({list,columns,
    readAll:()=>pages(path+"/items?$expand=fields&$top=200",access),
    read:async(start,end)=>{
     if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start>end)throw Error("Valid bounded ledger dates required.");
     const month=columns.find(c=>c.name==="TransactionMonth"),date=columns.find(c=>c.name==="TransactionDate");
     if(!month?.indexed&&!date?.indexed)throw Error("Index TransactionMonth and TransactionDate in SharePoint list settings first.");
     const query=filter=>pages(path+"/items?"+new URLSearchParams({"$expand":"fields","$top":"200","$filter":filter}),access);
     const dayRange=async(a,b)=>{const next=new Date(Date.parse(b)+86400000).toISOString().slice(0,10);try{return await query("fields/TransactionDate ge '"+a+"T00:00:00Z' and fields/TransactionDate lt '"+next+"T00:00:00Z'");}catch(e){if(a===b||! /HTTP (400|500|503)\b/.test(e.message))throw e;const mid=new Date(Date.parse(a)+Math.floor((Date.parse(b)-Date.parse(a))/172800000)*86400000).toISOString().slice(0,10);return [...await dayRange(a,mid),...await dayRange(new Date(Date.parse(mid)+86400000).toISOString().slice(0,10),b)];}};
     const out=[];for(let d=new Date(start.slice(0,7)+"-01T00:00:00Z");d.toISOString().slice(0,10)<=end;d.setUTCMonth(d.getUTCMonth()+1)){const first=d.toISOString().slice(0,10),last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).toISOString().slice(0,10);let items;try{if(!month?.indexed)throw Error("Use date index");items=await query("fields/TransactionMonth eq '"+first.slice(0,7)+"'");}catch(e){if(!date?.indexed)throw e;items=await dayRange(first,last);}out.push(...items.filter(x=>{const t=String(x.fields?.TransactionDate||"").slice(0,10);return t>=start&&t<=end;}));}return out;
    },
    insert:async fields=>{const res=await fetch(path+"/items",{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({fields})});if(!res.ok)throw Error("Transaction insert failed (HTTP "+res.status+"). Re-read before retrying.");return res.json();}
   });
  }finally{busy=false;controls()}
 },

 async run(work){
  if(restoring)throw Error("Restoring Microsoft session; try again shortly.");if(!account)throw Error("Connect to Microsoft first.");if(busy)throw Error("Another SharePoint operation is running; no new sign-in is needed.");
  busy=true;controls();
  try{
   const access=await token(),site=await get(BASE+"/sites/"+HOST+":"+SITE,access);
   const lists=await pages(BASE+"/sites/"+encodeURIComponent(site.id)+"/lists?$select=id,name,displayName",access);
   const paths={},columnMaps={};
   for(const name of Object.keys(schema)){
    const list=lists.find(x=>x.name===name||x.displayName===name);
    if(!list)throw Error("Missing list "+name);
    const path=BASE+"/sites/"+encodeURIComponent(site.id)+"/lists/"+encodeURIComponent(list.id);
    const cols=await pages(path+"/columns",access);
    const map=new Map(cols.map(c=>[c.name,c]));
    for(const [field,type] of Object.entries(schema[name]))if(!map.has(field)||!typeMatches(map.get(field),type))throw Error(name+": invalid column "+field);
    const k=map.get(ids[name]);if(!k.required||!k.enforceUniqueValues)throw Error(name+": unique required identifier needed.");
    paths[name]=path;columnMaps[name]=map;
   }
   return await work({
    read:async name=>{if(!paths[name])throw Error("Unknown list");return pages(paths[name]+"/items?$expand=fields",access)},
    readItem:async(name,id)=>{if(!paths[name]||!/^[0-9]+$/.test(String(id)))throw Error("Invalid list item identity");return get(paths[name]+"/items/"+encodeURIComponent(String(id))+"?$expand=fields",access)},
    insert:async(name,fields)=>{
     if(!paths[name])throw Error("Unknown list");
     fields={...fields};
     for(const k of Object.keys(fields)){
      if(Object.hasOwn(schema[name],k))continue;
      if(name==="Market_Checkpoints"&&["DateKey","WeekKey"].includes(k)){
       const col=columnMaps[name].get(k);if(!col){delete fields[k];continue}
       if(!typeMatches(col,"text"))throw Error("Market_Checkpoints: invalid column "+k);
      }else throw Error("Unexpected field "+k);
     }
     if(name==="Market_Checkpoints"&&fields.CheckpointType==="daily"&&!columnMaps[name].get("CheckpointType")?.choice?.choices?.includes("daily"))throw Error("Add daily to the CheckpointType choices in SharePoint.");
     const res=await fetch(paths[name]+"/items",{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({fields})});
     if(!res.ok)throw Error(name+": create failed (HTTP "+res.status+"). Recheck before retrying.");
     return res.json();
    }
   });
  }finally{busy=false;controls()}
 }
};

// Queue complete adapter operations, not individual requests, preserving read/compare/write boundaries.
for(const name of ["configurations","news","transactions","run"]){const original=window.MarketSharePoint[name];window.MarketSharePoint[name]=function(work){if(restoring)return Promise.reject(Error("Restoring Microsoft session; try again shortly."));if(!account)return Promise.reject(Error("Connect to Microsoft first."));const selected=account.homeAccountId,version=sessionVersion;queued++;controls();const task=operationTail.then(async()=>{if(version!==sessionVersion||account?.homeAccountId!==selected)throw Error("Microsoft session changed; reopen or retry the operation.");if(busy)throw Error("Another SharePoint operation is running; no new sign-in is needed.");return original.call(window.MarketSharePoint,work);});const finished=task.finally(()=>{queued--;controls();});operationTail=finished.catch(()=>{});return finished;};}
controls();
// Defer until all listeners in the application have registered.
setTimeout(()=>void restore(),0);
})();
