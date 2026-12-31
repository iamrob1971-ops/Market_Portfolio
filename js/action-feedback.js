/* Operation tooltips and busy feedback. Results remain owned by existing handlers. */
(function init(tips){
 const css=document.createElement("style");css.textContent="@keyframes mp-action-spin{to{transform:rotate(360deg)}}button:not(:disabled){transition:filter .12s,transform .12s,box-shadow .12s}button:not(:disabled):hover{filter:brightness(.94)}button:not(:disabled):active,button.mp-clicked{transform:translateY(1px);filter:brightness(.87);box-shadow:inset 0 0 0 2px #8499b2!important}button.mp-action-running,button.mp-action-running:disabled{opacity:1!important;outline:2px solid #d9a441!important;outline-offset:2px;cursor:progress!important;filter:none!important;transform:none!important} .mp-action-running::before{content:'';display:inline-block;width:.85em;height:.85em;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;margin-right:.5em;vertical-align:-.08em;animation:mp-action-spin .8s linear infinite} .mp-action-progress{font-size:12px;font-weight:600;color:inherit;display:block;margin:5px 0 8px;white-space:normal} .mp-action-progress[hidden]{display:none!important}@media(prefers-reduced-motion:reduce){.mp-action-running::before{animation:none}button{transition:none!important}}";document.head.append(css);
 const groups={dh:"dh-status",bt:"bt-status",ip:"ip-status",tl:"tl-status",dashboard:"dashboardRefreshAll"};
 const tracked=new Map();const actions=new Set([...Object.keys(tips).filter(id=>!/(connect|login|clear|Accounts|ip-actual|ip-projected)$/i.test(id)), "dr-apply","spUpload","spDownload","marketSpConnect","marketSpVerify","marketSpDisconnect","aiSend","aiCheckGateway","fh-refresh","fw-refresh"]);
 function group(id){return id.startsWith("dashboard")?"dashboard":id.split("-")[0];}
 function line(b){const parent=b.closest(".card")||b.parentElement;let p=parent.querySelector(".mp-action-progress");if(!p){p=document.createElement("div");p.className="mp-action-progress";p.setAttribute("role","status");p.hidden=true;const anchor=b.closest(".actions,.dashboard-top-actions,.dashboard-value-top")||b.parentElement;anchor.after(p);}return p;}
 function tick(){for(const b of [...tracked.keys()])if(b.id==="marketSpConnect"&&window.MarketSharePoint?.isConnected()||b.id==="marketSpDisconnect"&&!window.MarketSharePoint?.isConnected())finish(b,false);const groups=new Map();for(const [b,job] of tracked){if(!groups.has(job.line))groups.set(job.line,[]);groups.get(job.line).push(job.label+" · Processing… "+Math.floor((Date.now()-job.start)/1000)+"s");}for(const [p,labels] of groups){p.hidden=false;p.textContent=labels.join(" | ");}}
 function finish(b,refresh=true){const job=tracked.get(b);if(!job)return;tracked.delete(b);b.classList.remove("mp-action-running");b.removeAttribute("aria-busy");if(![...tracked.values()].some(x=>x.line===job.line)){job.line.hidden=true;job.line.textContent="";}if(refresh)tick();}
 function start(b){if(tracked.has(b))return;const p=line(b);tracked.set(b,{start:Date.now(),line:p,label:b.textContent.trim()});b.classList.add("mp-action-running");b.setAttribute("aria-busy","true");tick();}
 for(const [id,tip] of Object.entries(tips)){const b=document.getElementById(id);if(b){b.title=tip;}}
 const latest=document.getElementById("dh-latest");if(latest)latest.textContent="Pull & Save Latest Transactions";
 document.addEventListener("click",e=>{const b=e.target.closest("button");if(!b||b.disabled)return;b.classList.add("mp-clicked");setTimeout(()=>b.classList.remove("mp-clicked"),180);if(!actions.has(b.id))return;start(b);setTimeout(()=>{if(!b.disabled)finish(b);},0);},true);
 const observer=new MutationObserver(records=>{for(const rec of records){const b=rec.target;if(tracked.has(b)&&!b.disabled)finish(b);if(b.disabled&&(b.id==="ip-rates"||b.id==="ip-history"))start(b);}});observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:["disabled"]});
 setInterval(tick,1000);
})({
  "dh-history": "Load saved SharePoint transactions for the selected reporting period. Read only; no brokerage requests or writes.",
  "dh-latest": "Retrieve the last 14 calendar days from selected brokerages (all their accounts), check SharePoint for duplicates and differences, confirm any new inserts, then verify and reload. Older gaps require historical retrieval.",
  "dh-refresh": "Retrieve brokerage transactions for the selected dates and brokerages. Preview only; use Save to SharePoint to persist them.",
  "dh-save": "Save missing records from the retrieved brokerage preview after confirmation. Existing records are not overwritten. Readback verifies the result.",
  "dh-compare": "Compare retrieved brokerage records with saved SharePoint history; no records changed.",
  "dh-connect": "Connect to Microsoft to authorize access to your private SharePoint ledger.",
  "dh-login": "Open Azure sign-in to authorize brokerage API requests.",
  "dh-security-clear": "Clear the income security filter; cash flows remain account-wide.",
  "ip-rates": "Refresh available US dividend fundamentals via Schwab, retaining saved manual profiles and cached rates on failure. Recalculate projected income.",
  "ip-history": "Read saved SharePoint transactions to refine forecast payment months. No records are written.",
  "ip-actual": "View actual income and cash flows from the transaction ledger.",
  "ip-projected": "Estimate calendar-year income and remaining-year payments for current holdings. Estimates are not actual receipts.",
  "bt-history": "Load saved SharePoint transactions for the selected dates; read only.",
  "bt-load": "Retrieve a read-only brokerage transaction preview. Nothing is saved automatically.",
  "bt-save": "Save missing preview records to SharePoint after confirmation and verify readback. Schwab multi-category saves are performed from Income.",
  "bt-connect": "Connect to Microsoft for private SharePoint access.",
  "bt-login": "Open Azure sign-in for brokerage access.",
  "tl-schema": "Verify the private transaction list schema and required columns.",
  "tl-save": "Save missing transaction records after confirmation; existing records are not overwritten.",
  "tl-compare": "Compare retrieved transactions against SharePoint without writing records.",
  "dashboardRefreshPrices": "Refresh independent market prices; brokerage balances, quantities and basis are unchanged.",
  "dashboardRefreshPricesQuick": "Refresh independent market prices; brokerage balances, quantities and basis are unchanged.",
  "dashboardRefreshAll": "Run brokerage refreshes and market price/index/commodity refreshes sequentially. Review prompts if shown.",
  "dashboardRefreshFidelity": "Retrieve Fidelity holdings and balances; confirm the reviewed snapshot before applying.",
  "dashboardRefreshSchwab": "Retrieve Schwab holdings and balances; review mappings if required.",
  "dashboardRefreshUSBank": "Retrieve U.S. Bank holdings and balances; confirm the reviewed snapshot before applying.",
  "dashboardRefreshIBKR": "Retrieve IBKR holdings and balances, including saved foreign FX references; provider snapshot may be cached.",
  "dashboardRefreshIndexes": "Refresh market indices; does not refresh brokerage positions.",
  "dashboardRefreshAccounts": "Open the secure brokerage connection management page."
});
