/* Verified portfolio-wide distribution attribution; reporting overlay only. */
(()=>{
"use strict";
const kind="security-attributions-v1",sym=v=>String(v||"").trim().toUpperCase(),name=v=>String(v||"").trim().replace(/\s+/g," ").toUpperCase(),iso=v=>/^[A-Z]{3}$/.test(v),ticker=v=>/^[A-Z][A-Z0-9.-]{0,19}$/.test(v)&&!v.startsWith("CURRENCY_"),key=(n,c)=>JSON.stringify([name(n),sym(c)]);
const codes=new Set(["DIVIDEND","QUALIFIED_DIVIDEND","NON_QUALIFIED_DIVIDEND","NONQUALIFIED_DIVIDEND","ORDINARY_DIVIDEND","SPECIAL_DIVIDEND","DISTRIBUTION","CAPITALGAIN","CAPITAL_GAIN","CAPITAL_GAIN_DISTRIBUTION","CAPITAL_GAINS_DISTRIBUTION","RETURN_OF_CAPITAL","NON_DIVIDEND_DISTRIBUTION","NON_DIVIDEND_DISTRIBUTIONS","NON_DIVIDEND","MONEY_MARKET_INCOME"]);
const isDistribution=r=>codes.has(sym(r?.category||r?.type).replace(/[ -]/g,"_"));
const currency=r=>sym(r?.raw?.instrumentCurrency||r?.currency),description=r=>name(r?.description||r?.raw?.description),exchange=r=>sym(r?.raw?.exchange);
function cusips(r){const raw=r?.raw||{};return [...new Set([raw.cusip,raw.instrument?.cusip,...(Array.isArray(raw.transferItems)?raw.transferItems.flatMap(x=>[x.cusip,x.instrument?.cusip]):[])].map(sym).filter(x=>/^[A-Z0-9]{9}$/.test(x)))];}
function explicit(r){const raw=r?.raw||{};return [...new Set([r?.symbol,raw.symbol,raw.instrument?.symbol,...(Array.isArray(raw.transferItems)?raw.transferItems.flatMap(x=>[x.symbol,x.instrument?.symbol]):[])].map(sym).filter(ticker))];}
let cachedData=null,cachedValid=false;const empty={kind,records:[]};const data=()=>{const d=typeof state!=="undefined"?state.securityAttributions:null;if(d!==cachedData){cachedData=d;cachedValid=validData(d);}return cachedValid?d:empty;};
function validData(d){return !!d&&d.kind===kind&&Array.isArray(d.records)&&d.records.length<=400&&JSON.stringify(d).length<=55000&&new Set(d.records.map(x=>key(x?.description,x?.currency))).size===d.records.length&&d.records.every(x=>x&&typeof x.description==="string"&&x.description===name(x.description)&&x.description.length>0&&x.description.length<=240&&typeof x.currency==="string"&&iso(x.currency)&&typeof x.symbol==="string"&&ticker(x.symbol)&&typeof x.active==="boolean"&&typeof x.exchange==="string"&&x.exchange.length<=40&&typeof x.cusip==="string"&&(!x.cusip||/^[A-Z0-9]{9}$/.test(x.cusip))&&typeof x.updatedAt==="string"&&Number.isFinite(Date.parse(x.updatedAt)));}
function holdingCandidates(n,c){return [...new Set((typeof state!=="undefined"?state.holdings||[]:[]).filter(h=>h.kind!=="option"&&sym(h.currency||"USD")===c&&[h.description,h.name].some(v=>name(v)===n)).map(h=>sym(h.symbol)).filter(ticker))];}
function resolve(r){
 if(!r||r.symbol||!isDistribution(r)||explicit(r).length)return r;
 const n=description(r),c=currency(r),x=exchange(r),ids=cusips(r);if(!n||!iso(c)||ids.length>1||sym(r.currency)!==c)return r;
 const active=data().records.filter(a=>a.active&&a.currency===c);
 const alias=active.find(a=>a.description===n),byId=ids.length?active.filter(a=>a.cusip===ids[0]):[];
 if(byId.length&&new Set(byId.map(a=>a.symbol)).size!==1)return r;
 const a=alias||byId[0];if(!a||byId.some(i=>i.symbol!==a.symbol)||a.cusip&&ids.length&&a.cusip!==ids[0]||a.exchange&&x&&a.exchange!==x)return r;
 const known=holdingCandidates(n,c);if(known.some(t=>t!==a.symbol))return r;
 return {...r,symbol:a.symbol,attributionSource:"verified association",attributionDescription:a.description};
}
function stats(rows){const groups=new Map();for(const raw of rows||[]){if(!isDistribution(raw)||!raw.includeInReporting)continue;const r=window.marketTransactionPreview.reportingRow(raw),b=r.broker||"unknown",g=groups.get(b)||{broker:b,total:0,unassigned:0,totalCount:0,unassignedCount:0,missingFx:0};const v=window.marketTransactionPreview.usdValue(r);g.totalCount++;if(v==null)g.missingFx++;else g.total+=v;if(!r.symbol){g.unassignedCount++;if(v!=null)g.unassigned+=v;}groups.set(b,g);}return [...groups.values()];}
function reviewGroups(rows){
 const groups=new Map(),known=new Map();
 for(const r of rows){const n=description(r),c=currency(r),k=key(n,c);if(!n||!iso(c))continue;const t=explicit(r);if(t.length){const set=known.get(k)||new Set();t.forEach(s=>set.add(s));known.set(k,set);}}
 for(const raw of rows){if(!raw.includeInReporting||!isDistribution(raw))continue;const r=window.marketTransactionPreview.reportingRow(raw);if(r.symbol)continue;
  const n=description(raw),c=currency(raw),k=key(n,c),g=groups.get(k)||{n,c,rows:[],brokers:new Set(),amount:0,missingFx:0,ids:new Set(),exchanges:new Set()};
  g.rows.push(raw);g.brokers.add(raw.broker);const v=window.marketTransactionPreview.usdValue(raw);if(v==null)g.missingFx++;else g.amount+=v;cusips(raw).forEach(i=>g.ids.add(i));if(exchange(raw))g.exchanges.add(exchange(raw));groups.set(k,g);
 }
 return [...groups.values()].map(g=>({...g,candidates:[...new Set([...holdingCandidates(g.n,g.c),...(known.get(key(g.n,g.c))||[])])],blocked:!g.n||!iso(g.c)||g.ids.size>1||g.exchanges.size>1||g.rows.some(r=>explicit(r).length>0||sym(r.currency)!==g.c)})).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount));
}
const money=n=>window.marketTransactionPreview.formatAmount(n);
const original=r=>{if(!r.attributionSource)return r;const copy={...r,symbol:""};delete copy.attributionSource;delete copy.attributionDescription;return copy;};
let dialog=null,rows=[],source="",working=false,view="review",notice="";
const el=(parent,tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;parent?.append(e);return e;};
function button(p,label,fn){const b=el(p,"button",label);b.type="button";b.className="btn secondary";b.onclick=fn;return b;}
function summary(parent,list){const s=stats(list),count=s.reduce((n,g)=>n+g.unassignedCount,0),amount=s.reduce((n,g)=>n+g.unassigned,0),fx=s.reduce((n,g)=>n+g.missingFx,0);if(!s.length)return;
 const p=el(parent,"p",count?count+" distribution record(s) without ticker · "+money(amount)+" known USD equivalent unattributed"+(fx?" · "+fx+" distribution(s) lack supported FX":"")+".":"All "+s.reduce((n,g)=>n+g.totalCount,0)+" included distribution records have a ticker. Broker history completeness not verified.");p.className="muted";button(p,"Review attribution",()=>open(list,"Current reporting selection"));}
async function loadSaved(){if(working)return;working=true;notice="Loading saved SharePoint transactions…";draw();try{const x=await window.MarketTransactionLedger.loadAll(true);rows=x.rows;source="All saved SharePoint history";notice="Loaded "+rows.length+" saved transactions. Coverage not verified.";}catch(e){notice="Could not load saved history: "+e.message;}finally{working=false;draw();}}
async function update(record,prior){
 if(working)return;
 if(window.marketConfigSync?.attributionConflict?.()){notice="Resolve the attribution configuration conflict in SharePoint before editing.";draw();return;}
 if(!window.marketConfigSync?.markAttributions){notice="Configuration synchronization unavailable.";draw();return;}
 const original=state.securityAttributions,old=data(),k=key(record.description,record.currency),existing=old.records.find(a=>key(a.description,a.currency)===k);
 if(prior&&JSON.stringify(existing)!==JSON.stringify(prior)){notice="Association changed; reload and review it again.";draw();return;}
 if(existing&&existing.active&&existing.symbol!==record.symbol&&!confirm("Change verified "+existing.description+" from "+existing.symbol+" to "+record.symbol+"? This changes attribution of historical records, not recorded amounts."))return;
 const explicitConflicts=rows.filter(r=>description(r)===record.description&&currency(r)===record.currency).flatMap(explicit).filter(t=>t!==record.symbol);
 if(record.active&&(explicitConflicts.length||holdingCandidates(record.description,record.currency).some(t=>t!==record.symbol))){notice="Conflicting explicit ticker or holding identifier; no association saved.";draw();return;}
 const next={kind,records:old.records.filter(a=>key(a.description,a.currency)!==k).concat(record).sort((a,b)=>key(a.description,a.currency).localeCompare(key(b.description,b.currency)))};
 if(!validData(next)){notice="Invalid association or configuration capacity reached.";draw();return;}
 working=true;notice="Saving verified association…";draw();
 try{state.securityAttributions=next;if(!window.marketConfigSync.markAttributions()){state.securityAttributions=original;throw Error("Unable to queue association.");}await save();window.dispatchEvent(new Event("market-attribution-changed"));await window.marketConfigSync.syncAttributions();notice=window.marketConfigSync.attributionStatus();}catch(e){notice="Save/sync: "+e.message;}finally{working=false;draw();}
}
function draw(){if(!dialog?.open)return;dialog.replaceChildren();const top=el(dialog,"div");top.className="actions";el(top,"h2","Distribution attribution");button(top,"Close ×",()=>dialog.close());el(dialog,"p","Verified description + currency associations are shared across brokers and computers. Explicit transaction tickers take precedence. Original transactions are unchanged.").className="muted";
 const bar=el(dialog,"div");bar.className="actions";const load=button(bar,"Load all SharePoint history",loadSaved);load.disabled=working;button(bar,"Review missing tickers",()=>{view="review";draw()});button(bar,"Manage associations",()=>{view="manage";draw()});const sync=button(bar,"Retry configuration sync",async()=>{if(working)return;working=true;draw();try{await window.marketConfigSync.syncAttributions();notice=window.marketConfigSync.attributionStatus();}finally{working=false;draw();}});sync.disabled=working;
 el(dialog,"p",source||"No transaction history loaded. Load all SharePoint history to review saved records.");el(dialog,"p",notice||window.marketConfigSync?.attributionStatus?.()||"Local configuration").setAttribute("role","status");
 const ss=stats(rows),tbl=el(dialog,"table"),hr=el(el(tbl,"thead"),"tr");for(const v of ["Brokerage","Distribution records","Without ticker","Unattributed USD","Known total USD"])el(hr,"th",v);const tb=el(tbl,"tbody");for(const g of ss){const tr=el(tb,"tr");for(const v of [g.broker,g.totalCount,g.unassignedCount,money(g.unassigned),money(g.total)+(g.missingFx?" · FX incomplete":"")])el(tr,"td",v);}
 const filter=el(dialog,"input");filter.type="search";filter.placeholder="Search description, ticker or brokerage";const list=el(dialog,"div");const renderList=()=>{list.replaceChildren();const q=name(filter.value);
 if(view==="review"){
  const groups=reviewGroups(rows).filter(g=>!q||[g.n,g.c,...g.candidates,...g.brokers].some(v=>name(v).includes(q)));el(list,"p",groups.length+" unresolved description/currency group(s). Confirm only after checking the security identity.").className="muted";
  for(const g of groups){const box=el(list,"div");box.className="note";box.style.margin="8px 0";el(box,"strong",g.n||"Missing description");el(box,"p",g.c+" · "+g.rows.length+" payments · "+money(g.amount)+" known USD · "+[...g.brokers].join(", ")+(g.missingFx?" · FX incomplete":"")).className="muted";
   const samples=el(box,"details");el(samples,"summary","Review payment dates and amounts");for(const r of g.rows.slice(0,30))el(samples,"div",r.date+" · "+r.accountLabel+" · "+r.amount+" "+r.currency);if(g.rows.length>30)el(samples,"div","Showing first 30 payments.");
   if(g.blocked||g.candidates.length>1){el(box,"p","Ambiguous or incomplete identifiers. Do not assign a shared alias; review the source records.").className="muted";continue;}
   const form=el(box,"form");form.className="actions";const inp=el(form,"input");inp.placeholder="Verified ticker";inp.value=g.candidates[0]||"";inp.required=true;inp.maxLength=20;inp.disabled=working;const b=el(form,"button","Confirm & save association");b.type="submit";b.className="btn";b.disabled=working;
   form.onsubmit=e=>{e.preventDefault();if(!ticker(sym(inp.value))){notice="Enter a valid ticker.";draw();return;}if(!confirm("Associate "+g.n+" ("+g.c+") with "+sym(inp.value)+" across brokerages for historical and future distributions?"))return;void update({description:g.n,currency:g.c,symbol:sym(inp.value),active:true,exchange:[...g.exchanges][0]||"",cusip:[...g.ids][0]||"",updatedAt:new Date().toISOString()});};
  }
 }else{const recs=data().records.filter(a=>!q||[a.description,a.symbol,a.currency].some(v=>v.includes(q)));el(list,"p",recs.length+" saved association(s). Deactivating restores unmatched transactions for review.").className="muted";for(const a of recs){const box=el(list,"div");box.className="note";const n=rows.filter(r=>isDistribution(r)&&!explicit(r).length&&description(r)===a.description&&currency(r)===a.currency).length;el(box,"strong",a.description+" · "+a.currency+" · "+(a.active?"Active":"Inactive"));el(box,"p",n+" potentially affected payment(s) in loaded history.").className="muted";const line=el(box,"div");line.className="actions";const input=el(line,"input");input.value=a.symbol;input.maxLength=20;input.disabled=working;const b=button(line,"Update ticker",()=>{if(ticker(sym(input.value)))void update({...a,symbol:sym(input.value),updatedAt:new Date().toISOString()},a);else{notice="Enter a valid ticker.";draw();}});b.disabled=working;const toggle=button(line,a.active?"Deactivate":"Reactivate",()=>{if(confirm((a.active?"Deactivate":"Reactivate")+" this association for all brokers?"))void update({...a,active:!a.active,updatedAt:new Date().toISOString()},a);});toggle.disabled=working;}}
 };filter.oninput=renderList;renderList();}
function open(list,scope){if(!dialog){dialog=el(document.body,"dialog");dialog.style.width="min(1050px, 94vw)";dialog.style.maxHeight="85vh";dialog.style.overflow="auto";dialog.className="card";}if(working)return;rows=Array.isArray(list)?list.map(original):[];source=scope||"";view="review";notice="";if(!dialog.open)dialog.showModal();draw();if(!Array.isArray(list))void loadSaved();}
window.marketAttribution={resolve,validData,isDistribution,stats,reviewGroups,summary,open};
window.addEventListener("market-attribution-changed",()=>{if(dialog?.open&&!working)draw();});
})();
