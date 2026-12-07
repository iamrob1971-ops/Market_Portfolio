(function(){
"use strict";
const origin="https://market-portfolio-gateway-dafrbba7grdjgbhn.westus3-01.azurewebsites.net";
const nativeFetch=window.fetch.bind(window);
const host=document.getElementById("gatewayConnectionStatus"),checkButton=document.getElementById("gatewayCheck"),signIn=document.getElementById("gatewaySignIn");
if(!host||!checkButton||!signIn)return;
let pending=null,lastCheck=0,verified=false,needsCheck=false,sequence=0;
const renewal=document.getElementById("dashboardSchwabRenewal"),reconnect=document.getElementById("dashboardSchwabReconnect");
let schwabRecord=null,schwabFailure="",gatewayFailure="";
function renewalState(data,now=Date.now()){
 if(!data)return {label:"Schwab authorization: unverified",level:"warn",action:true};
 if(!data.connected)return {label:"Schwab: connect required",level:"warn",action:true};
 const expiry=Date.parse(data.estimatedReauthorizeAt);
 if(!Number.isFinite(expiry))return {label:"Schwab authorization stored · expiry unknown",level:"warn",action:true};
 const remaining=expiry-now;
 if(remaining<=0)return {label:"Schwab: estimated authorization expired",level:"error",action:true};
 if(remaining<=86400000)return {label:"Schwab renewal due · "+Math.max(1,Math.ceil(remaining/3600000))+"h remaining",level:"warn",action:true};
 if(remaining<=172800000)return {label:"Schwab renewal soon · "+Math.ceil(remaining/3600000)+"h remaining",level:"warn",action:true};
 return {label:"Schwab authorization · "+Math.floor(remaining/86400000)+"d "+Math.floor(remaining%86400000/3600000)+"h remaining",level:"ok",action:false};
}
function paintRenewal(){
 if(!renewal||!reconnect)return;
 const v=gatewayFailure?{label:gatewayFailure,level:"warn",action:true}:schwabFailure?{label:schwabFailure,level:"error",action:true}:renewalState(schwabRecord);
 renewal.textContent=v.label;renewal.style.color=v.level==="error"?"#e17878":v.level==="warn"?"#bc923b":"";renewal.title=schwabRecord?.estimatedReauthorizeAt?"Estimated reauthorization: "+new Date(schwabRecord.estimatedReauthorizeAt).toLocaleString():"Authorization status is not a live quote test.";
 reconnect.hidden=!v.action;reconnect.style.display=v.action?"":"none";reconnect.textContent=gatewayFailure?"Check sign-in":"Reconnect Schwab";
}
if(reconnect)reconnect.onclick=()=>{needsCheck=true;window.open(origin+(gatewayFailure?"/.auth/login/aad":"/api/schwab/view"),"_blank","noopener,noreferrer");};
window.marketSchwabQuoteAuthFailure=message=>{schwabFailure=message;paintRenewal();};
window.marketSchwabQuoteAuthSuccess=()=>{schwabFailure="";paintRenewal();};
function show(message,level){host.textContent=message;host.dataset.level=level;signIn.hidden=verified;}
function request(path){return nativeFetch(origin+path,{credentials:"include",cache:"no-store",headers:{Accept:"application/json"},signal:AbortSignal.timeout(12000)});}
async function check(force=false){
 if(pending)return pending;
 if(!force&&Date.now()-lastCheck<15000)return;
 const token=++sequence;lastCheck=Date.now();checkButton.disabled=true;show("Azure / Microsoft: checking…","neutral");
 pending=(async()=>{
  try{
   const r=await request("/api/status");
   if(token!==sequence)return;
   if(r.status===401){gatewayFailure="Azure sign-in required · Schwab unverified";paintRenewal();verified=false;show("Azure gateway session requires sign-in (HTTP 401). SharePoint authentication is separate. Saved data retained.","warn");return}
   if(r.status===403){gatewayFailure="Azure access denied · Schwab unverified";paintRenewal();verified=false;show("Azure access denied (HTTP 403). Check authorized Microsoft account.","warn");return}
   if(!r.ok){gatewayFailure="Azure status unavailable · Schwab unverified";paintRenewal();verified=false;show("Azure status unavailable (HTTP "+r.status+"). Saved data retained.","warn");return}
   const d=await r.json();
   if(token!==sequence)return;
   if(d.ready!==true)throw Error("Unexpected gateway response");
   verified=true;gatewayFailure="";show("Azure / Microsoft: authenticated","ok");
   const providers=await Promise.allSettled([request("/api/schwab/status").then(async r=>({status:r.status,data:r.ok?await r.json():null})),request("/api/brokerage/connections").then(async r=>({status:r.status,data:r.ok?await r.json():null}))]);
   if(token!==sequence)return;
   const [s,b]=providers;
   const sw=s.status==="fulfilled"?s.value:null,st=b.status==="fulfilled"?b.value:null;
   const priorAuth=schwabRecord?.authorizedAt;schwabRecord=sw?.data||null;if(schwabRecord?.authorizedAt&&priorAuth&&schwabRecord.authorizedAt!==priorAuth)schwabFailure="";paintRenewal();const schwab=schwabFailure||renewalState(schwabRecord).label;
   const snap=Array.isArray(st?.data?.connections)?"SnapTrade: "+st.data.connections.length+" connection(s)"+(st.data.connections.some(c=>c.disabled)?" · disabled connection present":""):"SnapTrade: check unavailable";
   show("Azure / Microsoft: authenticated · "+schwab+" · "+snap,!schwabFailure&&renewalState(schwabRecord).level==="ok"&&Array.isArray(st?.data?.connections)&&!st.data.connections.some(c=>c.disabled)?"ok":"warn");
  }catch(e){if(token===sequence){gatewayFailure="Azure connection unverified";paintRenewal();verified=false;show("Azure / Microsoft: connection unverified. Check sign-in or network (browser may hide HTTP errors).","warn")}}
  finally{pending=null;checkButton.disabled=false}
 })();
 return pending;
}
checkButton.onclick=()=>void check(true);
signIn.onclick=()=>{needsCheck=true;window.open(origin+"/.auth/login/aad","marketPortfolioAzureLogin");};
window.addEventListener("focus",()=>{if(needsCheck||Date.now()-lastCheck>120000){needsCheck=false;void check(true)}});
// Observe only requests to this gateway; preserve original fetch behavior and response.
window.fetch=async function(input,options){
 let target=false;try{const u=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,location.href);target=u.origin===origin&&u.pathname.startsWith("/api/")}catch(_){}
 try{
  const r=await nativeFetch(input,options);
  if(target&&(r.status===401||r.status===403||r.status>=500)){needsCheck=true;void check(true);}
  return r;
 }catch(e){
  if(target&&e.name!=="AbortError"){needsCheck=true;void check();}
  throw e;
 }
};
window.marketCheckGateway=check;
paintRenewal();setInterval(()=>{paintRenewal();if(!document.hidden&&Date.now()-lastCheck>300000)void check();},60000);
void check(true);
})();