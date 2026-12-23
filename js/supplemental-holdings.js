/* Supplemental IBKR holdings: user-maintained read-only reporting overlay. */
(()=>{
"use strict";
const idPrefix="supplemental:", root=document.getElementById("supplementalPanel");
const get=id=>document.getElementById(id), records=()=>state.supplementalHoldings??[];
const key=a=>a?window.marketConfigSync?.focusAccountKey(a):null;
const isIBKR=a=>a?.connected?.provider==="snaptrade"&&a.connected.brokerKey==="ibkr";
const canonical=s=>String(s||"").trim().toUpperCase().replace(/\.(OL|XOSE)$/,"");
const matching=(h,r,a)=>h.source!=="supplemental"&&h.accountId===a.id&&canonical(h.symbol)===canonical(r.symbol)&&String(h.currency||"USD").toUpperCase()===r.currency;
function validData(d){
 if(!d||!Array.isArray(d.records)||d.records.length>50)return false;
 const rs=d.records;
 return new Set(rs.map(r=>r?.id)).size===rs.length&&new Set(rs.map(r=>[r?.accountKey,r?.currency,canonical(r?.symbol)].join("|"))).size===rs.length&&rs.every(r=>r&&typeof r.id==="string"&&/^[a-zA-Z0-9-]{1,80}$/.test(r.id)&&typeof r.accountKey==="string"&&r.accountKey.startsWith("account:ibkr:")&&r.accountKey.length<=500&&["USD","NOK"].includes(r.currency)&&typeof r.symbol==="string"&&/^[A-Z][A-Z0-9.-]{0,14}$/.test(r.symbol)&&(r.currency==="NOK"?r.symbol.endsWith(".OL"):!r.symbol.endsWith(".OL")&&!r.symbol.endsWith(".XOSE"))&&Number.isFinite(r.quantity)&&r.quantity>0&&Number.isFinite(r.price)&&r.price>0&&(r.basis===null||Number.isFinite(r.basis)&&r.basis>=0)&&Number.isFinite(Date.parse(r.priceAsOf)));
}
function materialize(s=state){
 const original=s.holdings||[],base=original.filter(h=>h.source!=="supplemental"),rs=s.supplementalHoldings||[];
 if(!validData({records:rs})){s.holdings=base;return;}
 for(const r of rs){
  const a=s.accounts.find(a=>isIBKR(a)&&key(a)===r.accountKey);
  if(!a||base.some(h=>matching(h,r,a)))continue;
  const fx=r.currency==="USD"?{currency:"USD",usdPerUnit:1,date:r.priceAsOf.slice(0,10),source:"USD identity"}:a.connected.fxRates?.[r.currency]||null;
  base.push({id:idPrefix+r.id,accountId:a.id,symbol:r.symbol,quantity:r.quantity,price:r.price,basis:r.basis,marketValue:r.quantity*r.price,kind:"security",currency:r.currency,fx,source:"supplemental",quoteSource:"Manual supplemental reference",quoteAsOf:r.priceAsOf,basketId:null});
 }
 s.holdings=base;
}
const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text||"";if(cls)n.className=cls;return n};
let editing=null,writing=false;
function render(){
 if(!root)return;
 const sel=get("suppAccount"),prior=sel.value,aa=holdingsViewAccounts().filter(a=>isIBKR(a)&&key(a));
 sel.replaceChildren();for(const a of aa){const o=el("option",label(a));o.value=a.id;sel.append(o)}if(aa.some(a=>a.id===prior))sel.value=prior;
 const conflict=window.marketConfigSync?.supplementalConflict();
 get("suppSubmit").disabled=writing||!!conflict||!aa.length;
 get("suppStatus").textContent=window.marketConfigSync?.supplementalStatus?.()||"Saved locally; SharePoint status unavailable.";
 const list=get("suppList");list.replaceChildren();
 const shown=records().filter(r=>aa.some(a=>key(a)===r.accountKey)||!state.accounts.some(a=>key(a)===r.accountKey));
 if(!shown.length)list.append(el("p","No supplemental holdings in this view.","muted"));
 for(const r of shown){
  const a=aa.find(a=>key(a)===r.accountKey),found=a&&state.holdings.some(h=>matching(h,r,a));
  const row=el("div","","row");row.style.margin="8px 0";
  const detail=el("div");detail.append(el("strong",r.symbol+" · "+num(r.quantity)+" shares · "+currencyMoney(r.price,r.currency)),el("p",found?"Broker now reports this security. Supplemental row suppressed; remove this entry to prevent it returning after a sale.":a?"Manual reference · "+new Date(r.priceAsOf).toLocaleDateString()+" · remove when sold.":"Account not loaded on this device; refresh IBKR first.","muted"));
  row.append(detail);
  const edit=el("button","Edit","btn secondary");edit.type="button";edit.disabled=writing||!!conflict||!a||!!found;edit.onclick=()=>{editing=r.id;sel.value=a.id;get("suppSymbol").value=r.symbol;get("suppCurrency").value=r.currency;get("suppQuantity").value=r.quantity;get("suppPrice").value=r.price;get("suppBasis").value=r.basis??"";get("suppSubmit").textContent="Save changes";get("suppCancel").hidden=false;get("suppSymbol").focus();};
  const remove=el("button","Remove","btn danger");remove.type="button";remove.disabled=writing||!!conflict;remove.onclick=()=>void removeRecord(r.id);
  row.append(edit,remove);list.append(row);
 }
}
function reset(){editing=null;get("suppForm").reset();get("suppSubmit").textContent="Save supplemental holding";get("suppCancel").hidden=true;render();}
async function commit(next){
 if(!validData({records:next}))throw Error("Invalid or duplicate supplemental holding.");
 const previous=state.supplementalHoldings,oldHoldings=state.holdings,oldPending={...(state.configSyncPending||{})};
 state.supplementalHoldings=next;
 try{if(!window.marketConfigSync?.markSupplemental())throw Error("Resolve any supplemental holdings sync conflict first.");await save();}
 catch(e){state.supplementalHoldings=previous;state.holdings=oldHoldings;state.configSyncPending=oldPending;render();throw e;}
 void window.marketConfigSync.syncSupplemental();
}
async function removeRecord(id){
 if(writing||window.marketConfigSync?.supplementalConflict())return;
 const r=records().find(r=>r.id===id);if(!r||!confirm("Remove supplemental "+r.symbol+"? This only removes your manual tracking record, not the brokerage holding or a trade."))return;
 writing=true;render();try{await commit(records().filter(x=>x.id!==id));if(editing===id)reset();toast("Supplemental holding removed");}catch(e){alert(e.message)}finally{writing=false;render()}
}
if(root){
 get("suppCancel").onclick=reset;
 get("suppRetry").onclick=()=>void window.marketConfigSync?.syncSupplemental();
 get("suppForm").onsubmit=async e=>{
  e.preventDefault();if(writing)return;
  const a=state.accounts.find(a=>a.id===get("suppAccount").value),currency=get("suppCurrency").value;
  let symbol=get("suppSymbol").value.trim().toUpperCase();if(currency==="NOK")symbol=canonical(symbol)+".OL";
  const basis=get("suppBasis").value.trim(),r={id:editing||crypto.randomUUID(),accountKey:key(a),symbol,currency,quantity:Number(get("suppQuantity").value),price:Number(get("suppPrice").value),basis:basis===""?null:Number(basis),priceAsOf:new Date().toISOString()};
  if(!isIBKR(a)||!key(a))return alert("Select a connected IBKR account.");
  if(state.holdings.some(h=>matching(h,r,a)))return alert("The broker already reports this position. No supplemental holding needed.");
  if(!editing&&!confirm("Save manual holdings details locally and synchronize them to your existing private SharePoint configuration when connected? This position is assumed to already be included in broker-reported equity."))return;
  writing=true;render();try{await commit([...records().filter(x=>x.id!==r.id),r]);reset();toast("Supplemental holding saved");}catch(e){alert(e.message)}finally{writing=false;render()}
 };
 document.addEventListener("click",e=>{const b=e.target.closest("[data-supp-remove]");if(b)void removeRecord(b.dataset.suppRemove)});
 window.addEventListener("market-supplemental-sync",render);
}
window.marketSupplemental={validData,materialize,render};
})();
