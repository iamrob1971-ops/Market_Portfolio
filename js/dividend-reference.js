/* Public security reference research. */
(function mount(key,validate){
 const host=document.getElementById("ip-output")?.parentElement;if(!host)return;
 const box=document.createElement("details");box.className="card";box.id="dividendResearchPanel";box.innerHTML='<summary><strong>Dividend research &amp; import</strong> — fill missing payment dates and rates</summary><p class="muted">Research public security data only. Paste JSON, validate, then apply. Approved references are saved to SharePoint when connected.</p><label>Research scope<select id="dr-scope"><option value="missing">Missing dividend rates or payment timing</option><option value="norway">Norwegian holdings (Oslo / NOK)</option><option value="all">All active securities</option></select></label><div class="actions"><button type="button" class="btn secondary" id="dr-copy">Generate &amp; copy research prompt</button><button type="button" class="btn" id="dr-chat">Copy &amp; launch ChatGPT</button><button type="button" class="btn secondary" id="dr-grok">Copy &amp; launch Grok</button></div><label>Generated prompt<textarea id="dr-prompt" rows="5" readonly placeholder="Click a research button to generate your prompt"></textarea></label><label>AI response — paste JSON below</label><textarea id="dr-input" rows="7" placeholder="Paste JSON array"></textarea><div class="actions"><button class="btn" id="dr-preview">Validate & preview</button><button class="btn secondary" id="dr-apply" disabled>Apply approved references</button></div><p id="dr-status" role="status"></p><div id="dr-preview-output" style="overflow:auto"></div>';host.insertBefore(box,document.getElementById("ip-output"));
 const el=id=>document.getElementById(id),status=t=>el("dr-status").textContent=t;
 let staged=null,busy=false,remote=new Map();
 const refs=()=>state.dividendReferences??={};
 const active=()=>[...new Set(state.holdings.filter(h=>Number(h.quantity)>0).map(key).filter(Boolean))].sort();
 async function copy(launch){const scope=el("dr-scope").value,missing=window.marketIncomeProjection?.missingReferenceKeys?.();const list=active().filter(k=>scope==="all"||scope==="norway"&&k.endsWith(":XOSE:NOK")||scope==="missing"&&(!missing||missing.includes(k)));if(!list.length){status("No missing or stale reference data.");return;}
 const names={DOFG:["DOF Group ASA","https://www.dof.com/investor-relations"],ENH:["SED Energy Holdings Plc (formerly SeaBird Exploration)","https://www.energyholdings.cy/"],ODL:["Odfjell Drilling Ltd","https://www.odfjelldrilling.com/investor/stock-exchange-notices/"],VAR:["Vår Energi ASA","https://varenergi.no/"]};
 const prompt="Research each security using live web research. First check issuer investor relations, dividend history, quarterly results and official exchange announcements; for Oslo use Euronext Oslo Børs / NewsWeb (https://live.euronext.com/). Search full company name plus cash distribution, capital distribution, key information relating to cash dividend, ex date and payment date. If initially unknown, make a second targeted search of issuer and exchange before returning unknown. For ETFs use issuer distribution history. Prefer exact announcement URLs over homepages. Verify listing and currency; some Oslo stocks declare in USD but settle in NOK: annualDividend must be in the currency in the supplied key, using documented NOK per-share payments or a documented FX conversion with source; if conversion cannot be supported return null. Never put USD amounts directly into a NOK field. Separate recurring from special payments; variable distributions are estimates, not guaranteed. Return ONLY a JSON array with key (exact supplied key), status (active/non-paying/suspended/unknown), annualDividend (recurring annual per share in key currency or null), paymentMonths (typical payment month numbers 1-12, not ex-date months, empty if unknown), nextExDate and nextPayDate (YYYY-MM-DD only when declared, else null), reviewedAt (today YYYY-MM-DD), sources (HTTPS evidence URLs; empty allowed only for unknown). Do not invent dates, rates or source links; do not infer non-paying from missing data. Securities:\n"+list.map(k=>{const t=k.split(":")[1],n=k.endsWith(":XOSE:NOK")?names[t]:null;return k+(n?" | "+n.join(" | "):"");}).join("\n");
 el("dr-prompt").value=prompt;const tab=launch?window.open("about:blank","_blank"):null;if(tab)tab.opener=null;try{await navigator.clipboard.writeText(prompt);status("Research prompt copied for "+list.length+" securities. Paste into your AI with Ctrl+V.");if(tab)tab.location.href=launch;else if(launch)status("Prompt copied. Popup blocked; open the AI manually.")}catch(e){if(tab)tab.close();status("Clipboard unavailable. Select and copy the generated prompt manually: "+e.message)}}
 el("dr-copy").onclick=()=>void copy(null);el("dr-chat").onclick=()=>void copy("https://chatgpt.com/");el("dr-grok").onclick=()=>void copy("https://grok.com/");
 function openResearch(){tab("income");document.getElementById("ip-projected")?.click();box.open=true;box.scrollIntoView({block:"start",behavior:"smooth"});}
 const launchButton=document.getElementById("ip-research");if(launchButton)launchButton.onclick=openResearch;document.getElementById("aiDividendResearch")?.addEventListener("click",()=>{document.getElementById("aiClose")?.click();openResearch();});
 el("dr-input").oninput=()=>{staged=null;el("dr-preview-output").replaceChildren();el("dr-apply").disabled=true;};
 el("dr-preview").onclick=()=>{
  try{
   const raw=el("dr-input").value.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,"").replace(/\s*\x60\x60\x60$/,""),ds=JSON.parse(raw),allowed=new Set(active());
   if(!Array.isArray(ds)||!ds.length||ds.length>500)throw Error("Expected JSON array (1–500 records)");
   const counts=new Map();for(const d of ds)counts.set(d?.key,(counts.get(d?.key)||0)+1);
   const root=el("dr-preview-output");root.replaceChildren();
   const table=document.createElement("table"),head=table.createTHead().insertRow();
   for(const label of ["Use","Security","Current annual/share","Imported annual/share","Pay months","Next ex / pay","Review / sources"]){const th=document.createElement("th");th.textContent=label;head.append(th);}
   const body=table.createTBody();root.append(table);staged=[];let skipped=0,flagged=0;
   const fmt=n=>n==null?"Unknown":String(Number(n).toFixed(6)).replace(/\.?0+$/,"")||"0";
   for(const d of ds){
    const k=String(d?.key||""),row=body.insertRow(),use=row.insertCell(),ticker=k.split(":")[1]||k,cur=k.split(":").at(-1),existing=refs()[k],f=cur==="USD"?(state.incomeProjectionRates?.[ticker]||state.watchlistFundamentals?.[ticker]):null;
    const old=existing?.annualDividend??f?.annualDividend??null;
    function cell(t){const c=row.insertCell();c.textContent=t;return c;}
    cell(ticker+" · "+cur);cell(fmt(old));cell(fmt(d?.annualDividend));cell(Array.isArray(d?.paymentMonths)?d.paymentMonths.join(", "):"—");cell((d?.nextExDate||"—")+" / "+(d?.nextPayDate||"—"));const note=cell("");
    try{
     if(!allowed.has(k)||counts.get(k)>1)throw Error("Unmatched or duplicate key");
     const v=validate(d,k);
     if(v.status==="unknown"||v.status==="suspended"||v.status==="active"&&v.annualDividend===null&&!v.paymentMonths.length){skipped++;note.textContent="Skip — insufficient or uncertain data; existing values retained";continue;}
     const large=old!==null&&v.annualDividend!==null&&Math.abs(v.annualDividend-old)>Math.max(.01,Math.abs(old)*.2);
     const incomplete=v.annualDividend===null&&old!==null;
     if(incomplete){skipped++;note.textContent="Skip — missing rate would replace existing reference; retain current data";continue;}
     const check=document.createElement("input");check.type="checkbox";check.checked=!large;check.style.width="auto";use.append(check);
     if(large)flagged++;note.textContent=large?"Review — rate differs by more than 20%; select explicitly if correct":existing?"Update":"Add reference";
     for(const url of v.sources){const a=document.createElement("a");a.href=url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=" Source";note.append(a);}
     staged.push({d:v,check});
    }catch(e){skipped++;note.textContent="Skip — "+e.message;}
   }
   el("dr-apply").disabled=!staged.length;status(staged.length+" eligible · "+skipped+" skipped · "+flagged+" material rate changes unchecked. Review source accuracy before applying.");
  }catch(e){staged=null;el("dr-apply").disabled=true;status(e.message);}
 };
 async function read(api){const map=new Map();for(const item of await api.read()){const f=item.fields||{};if(f.ConfigType!=="DividendReference")continue;const k=f.ConfigKey;if(map.has(k)||Number(f.SchemaVersion)!==1)throw Error("Invalid or duplicate dividend reference");const d=validate(JSON.parse(f.ConfigData),k);map.set(k,{d,id:item.id,etag:item.eTag||item["@odata.etag"],revision:Number(f.Revision)});}return map;}
 async function sync(write=[]){if(busy)return;busy=true;el("dr-apply").disabled=true;status("Synchronizing dividend references…");try{if(!window.MarketSharePoint?.isConnected())throw Error("Connect to Microsoft first; references retained locally.");await MarketSharePoint.configurations(async api=>{const current=await read(api);for(const d of write){const r=current.get(d.key),prior=remote.get(d.key);if(r&&(!prior||prior.etag!==r.etag)&&JSON.stringify(r.d)!==JSON.stringify(d))throw Error("SharePoint reference changed: "+d.key+"; reconnect and review before applying.");if(r&&JSON.stringify(r.d)===JSON.stringify(d))continue;const f={Title:d.key,ConfigKey:d.key,ConfigType:"DividendReference",ConfigData:JSON.stringify(d),SchemaVersion:1,Revision:(r?.revision||0)+1,LastSyncedAt:new Date().toISOString(),Description:"Public dividend research"};if(r)await api.patch(r.id,r.etag,f);else await api.insert(f);}remote=await read(api);for(const [k,r] of remote)refs()[k]=r.d;});await save();status("Dividend references synchronized · "+remote.size+" records.");if(write.length)toast("Dividend references saved to SharePoint");}catch(e){status("Dividend references: "+e.message);}finally{busy=false;el("dr-apply").disabled=!staged;}}
 el("dr-apply").onclick=async()=>{if(!staged||busy||!confirm("Apply these reviewed dividend references?"))return;const ds=staged.filter(x=>x.check.checked).map(x=>x.d);if(!ds.length){status("Select at least one approved reference.");return;}for(const d of ds)refs()[d.key]=d;await save();await sync(ds);};
 window.addEventListener("market-sp-connected",()=>{setTimeout(()=>{void sync()},1500);});
 window.marketDividendReference={key,sync};
})(function referenceKey(h){const c=String(h.currency||"USD").toUpperCase(),s=String(h.symbol||"").toUpperCase().replace(/\.(XOSE|OL)$/,"");return c==="USD"?"dividend:"+s+":US:USD":c==="NOK"?"dividend:"+s+":XOSE:NOK":null;},function validate(d,key){
 const day=v=>v===null||v===undefined||typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
 if(!d||d.key!==key||!/^dividend:[A-Z0-9.-]+:(US:USD|XOSE:NOK)$/.test(key)||!["active","non-paying","suspended","unknown"].includes(d.status))throw Error("Invalid identity/status: "+key);
 if(d.annualDividend!==null&&(!Number.isFinite(d.annualDividend)||d.annualDividend<0))throw Error("Invalid annual dividend: "+key);
 if(!Array.isArray(d.paymentMonths)||new Set(d.paymentMonths).size!==d.paymentMonths.length||d.paymentMonths.some(x=>!Number.isInteger(x)||x<1||x>12))throw Error("Invalid payment months: "+key);
 if(!day(d.nextExDate)||!day(d.nextPayDate)||!day(d.reviewedAt)||!d.reviewedAt||d.reviewedAt>new Date().toISOString().slice(0,10)||d.nextExDate&&d.nextPayDate&&d.nextExDate>d.nextPayDate)throw Error("Invalid dates: "+key);
 if(!Array.isArray(d.sources)||(!d.sources.length&&d.status!=="unknown")||d.sources.some(u=>typeof u!=="string"||!/^https:\/\/[^\s]+$/.test(u)))throw Error("Source URLs required: "+key);
 if(d.status==="non-paying"&&d.annualDividend!==0||d.status==="suspended"&&d.annualDividend!==null&&d.annualDividend!==0)throw Error("Inconsistent status: "+key);
 return {key,status:d.status,annualDividend:d.annualDividend,paymentMonths:d.paymentMonths.slice().sort((a,b)=>a-b),nextExDate:d.nextExDate||null,nextPayDate:d.nextPayDate||null,reviewedAt:d.reviewedAt,sources:d.sources.slice(0,8)};
});
