(function(){
"use strict";
const origin="https://market-portfolio-gateway-dafrbba7grdjgbhn.westus3-01.azurewebsites.net";
const nativeFetch=window.fetch.bind(window);
const host=document.getElementById("gatewayConnectionStatus"),checkButton=document.getElementById("gatewayCheck"),signIn=document.getElementById("gatewaySignIn");
if(!host||!checkButton||!signIn)return;
let pending=null,lastCheck=0,verified=false,needsCheck=false,sequence=0;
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
   if(r.status===401){verified=false;show("Azure gateway session requires sign-in (HTTP 401). SharePoint authentication is separate. Saved data retained.","warn");return}
   if(r.status===403){verified=false;show("Azure access denied (HTTP 403). Check authorized Microsoft account.","warn");return}
   if(!r.ok){verified=false;show("Azure status unavailable (HTTP "+r.status+"). Saved data retained.","warn");return}
   const d=await r.json();
   if(token!==sequence)return;
   if(d.ready!==true)throw Error("Unexpected gateway response");
   verified=true;show("Azure / Microsoft: authenticated","ok");
   const providers=await Promise.allSettled([request("/api/schwab/status").then(async r=>({status:r.status,data:r.ok?await r.json():null})),request("/api/brokerage/connections").then(async r=>({status:r.status,data:r.ok?await r.json():null}))]);
   if(token!==sequence)return;
   const [s,b]=providers;
   const sw=s.status==="fulfilled"?s.value:null,st=b.status==="fulfilled"?b.value:null;
   const schwab=sw?.data?.connected?"Schwab: authorization stored":sw?.status===401?"Schwab: authorization required":sw?.data?"Schwab: not connected":"Schwab: check unavailable";
   const snap=Array.isArray(st?.data?.connections)?"SnapTrade: "+st.data.connections.length+" connection(s)"+(st.data.connections.some(c=>c.disabled)?" · disabled connection present":""):"SnapTrade: check unavailable";
   show("Azure / Microsoft: authenticated · "+schwab+" · "+snap,sw?.data?.connected&&Array.isArray(st?.data?.connections)&&!st.data.connections.some(c=>c.disabled)?"ok":"warn");
  }catch(e){if(token===sequence){verified=false;show("Azure / Microsoft: connection unverified. Check sign-in or network (browser may hide HTTP errors).","warn")}}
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
void check(true);
})();