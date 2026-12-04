/* Manual, append-only transaction ledger; validate actual Graph schema before writes. */
(()=>{
"use strict";
const host=document.getElementById("sharepoint-connection");if(!host||!window.MarketSharePoint)return;
const card=document.createElement("div");card.className="card";card.innerHTML='<h2>Transaction ledger · SharePoint</h2><p class="muted">Use the Income tab to retrieve the brokerage history first. This workflow saves the selected brokerage/date scope (all its accounts), not just the account display filter. Review private list permissions before transferring financial records.</p><div class="actions"><button class="btn secondary" id="tl-schema">Verify transaction list</button><button class="btn" id="tl-save">Review and save history</button><button class="btn secondary" id="tl-compare">Read and compare history</button></div><pre id="tl-status" role="status" style="white-space:pre-wrap;overflow-wrap:anywhere">No ledger operation performed.</pre>';host.append(card);
const $=id=>document.getElementById(id),report=s=>$("tl-status").textContent=s,lib=window.marketTransactionPreview;
const schema={Title:"text",TransactionKey:"text",ProviderTransactionID:"text",AccountID:"text",Brokerage:"choice",TransactionDate:"dateTime",TransactionType:"choice",OriginalType:"text",Symbol:"text",CurrencyCode:"text",NetAmount:"number",RawJSON:"multi"};
const aliases={ProviderTransactionID:["ProviderTransactionId"],AccountID:["AccountId"],RawJSON:["RawJson"],TransactionType:["NormalizedType"]};
const brokerLabels={fidelity:"Fidelity",usbank:"U.S. Bank",ibkr:"IBKR",schwab:"Schwab"};
const categoryLabels={...lib.summaryCategories,REINVESTMENT:"Reinvestment",CASH_SWEEP:"Cash sweep",INTERNAL_JOURNAL:"Internal journal",BUY:"Purchase",SELL:"Sale"};
function schemaMap(columns){
 const byName=new Map(columns.map(c=>[c.name,c])),map={},issues=[];
 for(const [k,type] of Object.entries(schema)){const c=byName.get(k)||(aliases[k]||[]).map(n=>byName.get(n)).find(Boolean);if(!c){issues.push("Missing "+k+" ("+type+")");continue;}const ok=type==="multi"?c.text?.allowMultipleLines===true:type==="text"?c.text&&c.text.allowMultipleLines!==true:!!c[type]||(type==="choice"&&!!c.text&&!c.text.allowMultipleLines);if(!ok)issues.push("Wrong type: "+c.name+" (expected "+type+")");map[k]=c;}
 const key=map.TransactionKey;if(key&&(!key.required||!key.enforceUniqueValues))issues.push("TransactionKey must be required and enforce unique values.");
 return {map,issues,byName};
}
const normalizeChoice=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,"");
function choose(c,values){if(!c.choice)return values[0];const choices=c.choice.choices||[];for(const v of values){const matches=choices.filter(x=>normalizeChoice(x)===normalizeChoice(v));if(matches.length===1)return matches[0];}throw Error("No choice in "+c.name+" for "+values[0]);}
async function ledgerKey(r){if(!r.key)throw Error("Missing transaction identity");const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(r.key));return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");}
function payload(r){return {version:1,broker:r.broker,accountId:r.accountId,accountLabel:r.accountLabel,provider:r.provider,id:r.id,key:r.key,date:r.date,type:r.type,category:r.category,symbol:r.symbol,currency:r.currency,amount:r.amount,description:r.description,raw:r.raw,duplicateStatus:r.duplicateStatus,duplicateOf:r.duplicateOf,includeInReporting:r.includeInReporting,review:r.review,possibleAdjacentDuplicate:!!r.possibleAdjacentDuplicate};}
function stable(v){if(v===null||typeof v!=="object")return JSON.stringify(v);if(Array.isArray(v))return "["+v.map(stable).join(",")+"]";return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+stable(v[k])).join(",")+"}";}
async function encode(r,config){const {map,byName}=config,f={},p=payload(r),k=await ledgerKey(r);
 const set=(logical,v)=>{const c=map[logical]||byName.get(logical);if(!c||v===null||v===undefined)return;if(c.readOnly)throw Error("Read-only field "+c.name);if(c.choice&&!c.choice.choices?.includes(v))throw Error("Unsupported choice "+c.name+": "+v);if(c.text&&!c.text.allowMultipleLines&&String(v).length>(c.text.maxLength||255))throw Error("Value too long: "+c.name);f[c.name]=v;};
 set("Title",[r.date,r.symbol||"",r.category].join(" ").slice(0,120));set("TransactionKey",k);set("ProviderTransactionID",r.id);set("AccountID",r.accountId);
 set("Brokerage",choose(map.Brokerage,[brokerLabels[r.broker],r.broker]));
 const preferred={DIVIDEND:["Dividend","Distribution"],MONEY_MARKET_INCOME:["Money market income"],INTEREST:["Interest"],INTEREST_EXPENSE:["Interest expense"],BUY:["Buy"],SELL:["Sell"],CORPORATEACTION:["Corporate action"],LOAN_REPAYMENT:["Loan repayment"],LOANREPAYMENT:["Loan repayment"],REI:["Reinvestment"],REINVESTMENT:["Reinvestment"],CASH_SWEEP:["Cash sweep"],INTERNAL_JOURNAL:["Internal journal"],TRADE:["Trade"]};
 const alternatives=[...(preferred[r.category]||[]),r.category,categoryLabels[r.category]||r.category,"Other"];
 set("TransactionType",choose(map.TransactionType,alternatives));set("OriginalType",r.type);set("TransactionDate",r.date+"T00:00:00Z");set("Symbol",r.symbol);set("CurrencyCode",r.currency);set("NetAmount",r.amount===null?null:Number(r.amount));const json=JSON.stringify(p);if(json.length>60000)throw Error("RawJSON exceeds safe multiline field size.");set("RawJSON",json);
 // Optional columns are populated only when compatible with the actual schema.
 const sourceFX=r.currency==="USD"?"USD native":r.broker==="ibkr"&&r.currency==="NOK"&&lib.usdValue(r)!==null?"SnapTrade reported FX (provisional)":"Unavailable";
 const optional={FXSource:sourceFX,RelatedTransactionKey:r.duplicateOf?await ledgerKey({key:r.duplicateOf}):null,SettlementDate:r.raw?.settlementDate&&Number.isFinite(Date.parse(r.raw.settlementDate))?new Date(r.raw.settlementDate).toISOString():null,TransactionYear:Number(r.date.slice(0,4)),TransactionMonth:r.date.slice(0,7),Description:r.description,Quantity:r.raw?.quantity==null?null:Number(r.raw.quantity),Price:r.raw?.price==null?null:Number(r.raw.price),Fees:r.raw?.fee==null?null:Number(r.raw.fee),AmountUSD:lib.usdValue(r),ExchangeRate:r.currency==="USD"?1:r.broker==="ibkr"&&r.currency==="NOK"&&lib.usdValue(r)!==null?Number(r.raw.providerFxRate):null,InstrumentCurrency:r.raw?.instrumentCurrency,InstrumentID:r.raw?.instrumentId,ExchangeCode:r.raw?.exchange,ImportedAt:new Date().toISOString(),LastSyncedAt:new Date().toISOString(),IncludeInReporting:r.includeInReporting};
 for(const [name,v] of Object.entries(optional)){const c=byName.get(name);if(!c||v==null||typeof v==="number"&&!Number.isFinite(v))continue;if(typeof v==="number"&&c.number||typeof v==="boolean"&&c.boolean||typeof v==="string"&&(c.text||c.dateTime))set(name,v);}
 for(const [name,values] of [["Source",[r.provider==="schwab"?"Schwab":"SnapTrade",r.provider]],["DuplicateStatus",[r.duplicateStatus,r.duplicateStatus==="unique"?"Unique":r.duplicateStatus==="usbank_matched_duplicate"?"Confirmed duplicate":"Needs review"]]]){const c=byName.get(name);if(c){try{set(name,choose(c,values))}catch(e){if(c.required)throw e;}}}
 for(const c of byName.values())if(c.required&&!c.readOnly&&!c.hidden&&!Object.hasOwn(f,c.name)&&!c.defaultValue&& !["ContentType","ContentTypeId","Attachments","LinkTitle","LinkTitleNoMenu","Edit","_UIVersionString"].includes(c.name))throw Error("Required field not mapped: "+c.name);
 return {k,f,p};}
function decode(item,config){const f=item.fields||{},m=config.map;let p;try{p=JSON.parse(f[m.RawJSON.name]);}catch{throw Error("Existing ledger record has unreadable RawJSON; no writes performed.");}if(p.version!==1||!p.key||!p.raw||!p.broker||!p.date)throw Error("Existing record uses an unsupported ledger format.");const expected={ProviderTransactionID:p.id,AccountID:p.accountId,OriginalType:p.type,Symbol:p.symbol,CurrencyCode:p.currency};
 for(const [name,v] of Object.entries(expected))if(String(f[m[name].name]??"")!==String(v??""))throw Error("Stored field differs from RawJSON: "+name);
 if(String(f[m.TransactionDate.name]||"").slice(0,10)!==p.date)throw Error("Stored date differs from RawJSON.");
 const amt=f[m.NetAmount.name];if(p.amount==null?amt!=null:amt==null||Math.abs(Number(amt)-Number(p.amount))>1e-8)throw Error("Stored amount differs from RawJSON.");
 const flag=config.byName.get("IncludeInReporting");if(flag&&f[flag.name]!==p.includeInReporting)throw Error("Stored reporting flag differs from RawJSON.");
 return {k:f[m.TransactionKey.name],p};}
function comparable(p){return stable(p);}
function summarizeScope(rows){const s=lib.summarize(rows);return s;}
function summaryText(s){return Object.entries(s.totals).map(([k,v])=>(lib.summaryCategories[k]||k)+": "+lib.formatAmount(v)).join("\n")+"\nMissing FX: "+s.missing+" · Held: "+s.held;}
function compare(direct,remote){const a=new Map(direct.map(x=>[x.k,x.p])),b=new Map(remote.map(x=>[x.k,x.p]));const missing=[...a.keys()].filter(k=>!b.has(k)),extra=[...b.keys()].filter(k=>!a.has(k)),changed=[...a.keys()].filter(k=>b.has(k)&&comparable(a.get(k))!==comparable(b.get(k)));const sa=summarizeScope([...a.values()]),sb=summarizeScope([...b.values()]);const delta=Object.keys(sa.totals).map(k=>[k,sb.totals[k]-sa.totals[k]]).filter(([,v])=>Math.abs(v)>.005);return {missing,extra,changed,delta,sa,sb,match:!missing.length&&!extra.length&&!changed.length&&!delta.length&&sa.missing===sb.missing&&sa.held===sb.held};}
let running=false;
async function run(action,provided=null,statusSink=report){if(running)return;running=true;for(const id of ["tl-schema","tl-save","tl-compare"])$(id).disabled=true;let inserted=0;
 try{const snap=action==="schema"?null:provided||window.marketDividendHistory.snapshot();return await MarketSharePoint.transactions(async api=>{const cfg=schemaMap(api.columns);const info=api.list.displayName+" · "+api.list.id+"\n"+api.columns.filter(c=>!c.hidden&&!c.readOnly).map(c=>c.name+" ("+(c.choice?"choice: "+c.choice.choices.join(", "):c.text?.allowMultipleLines?"multiline text":c.text?"text":c.number?"number":c.dateTime?"date":c.boolean?"yes/no":"other")+")"+(c.required?" required":"")+(c.enforceUniqueValues?" unique":"")).join("\n");
 if(action==="schema"){report(info+"\n\n"+(cfg.issues.length?cfg.issues.join("\n"):"Core schema verified. Save also validates required fields and choice values against retrieved records."));return;}
 if(cfg.issues.length){statusSink(info+"\n\nBLOCKED:\n"+cfg.issues.join("\n"));return null;}
 const direct=[],seen=new Map();for(const r of snap.rows){const x=await encode(r,cfg);if(seen.has(x.k)){const prev=seen.get(x.k).p;if(x.p.duplicateStatus!=="same_provider_id"||x.p.review||stable(x.p.raw)!==stable(prev.raw))throw Error("Repeated provider ID with differing data/status. Resolve before saving.");continue;}seen.set(x.k,x);direct.push(x);}
 const scope=p=>snap.brokers.includes(p.broker)&&p.date>=snap.start&&p.date<=snap.end;
 async function read(){const out=[],keys=new Set();for(const item of await api.read(snap.start,snap.end)){const x=decode(item,cfg);if(!x.k||keys.has(x.k)||await ledgerKey(x.p)!==x.k)throw Error("Invalid or duplicate stored transaction key.");keys.add(x.k);out.push(x);}return out;}
 let remote=await read(),scoped=remote.filter(x=>scope(x.p)),result=compare(direct,scoped);
 const label=snap.start+" to "+snap.end+" · "+snap.brokers.map(b=>brokerLabels[b]).join(", ")+" · all accounts";
 const text=r=>label+"\nDirect records: "+direct.length+" · SharePoint records: "+(direct.length-r.missing.length+r.extra.length)+"\nMissing: "+r.missing.length+" · Extra: "+r.extra.length+" · Different: "+r.changed.length+"\n"+(r.match?"MATCH — record contents and totals agree.":"NOT MATCHED")+"\n\nDirect totals:\n"+summaryText(r.sa)+"\n\nSharePoint totals:\n"+summaryText(r.sb);
 statusSink(text(result));if(action==="compare")return result;
 if(result.changed.length||result.extra.length)throw Error("Existing differing or extra records require review. No overwrite performed.");
 const missing=new Set(result.missing),pending=direct.filter(x=>missing.has(x.k));if(!pending.length){statusSink("0 new records inserted.\n"+text(result));return result;}
 if(!confirm("Save "+pending.length+" financial transaction records to "+api.list.displayName+"?\n"+label+"\nOriginal transaction details, provider account identifiers and account labels are included. Confirm this private list's permissions. Existing records will not be overwritten."))return;
 for(const x of pending){await api.insert(x.f);inserted++;if(inserted%10===0)statusSink("Inserted "+inserted+" of "+pending.length+"; verifying after completion…");}
 remote=await read();result=compare(direct,remote.filter(x=>scope(x.p)));statusSink("Inserted "+inserted+" records.\n"+text(result));return result;
 });}catch(e){statusSink("Stopped: "+e.message+"\nConfirmed inserts: "+inserted+". Re-read before retrying.");return null;}finally{running=false;for(const id of ["tl-schema","tl-save","tl-compare"])$(id).disabled=false;}}
const cache=new Map();
async function load(start,end,force=false){
 const k=start+"/"+end;if(!force&&cache.has(k))return cache.get(k);
 return MarketSharePoint.transactions(async api=>{const cfg=schemaMap(api.columns);if(cfg.issues.length)throw Error(cfg.issues.join("; "));const rows=[],seen=new Set();for(const item of await api.read(start,end)){const x=decode(item,cfg);if(!x.k||seen.has(x.k)||await ledgerKey(x.p)!==x.k)throw Error("Invalid or duplicate stored key");seen.add(x.k);rows.push(x.p);}const result={rows,loadedAt:new Date().toISOString()};cache.set(k,result);return result;});
}
window.MarketTransactionLedger={load,save:async(snap,sink)=>{const result=await run("save",snap,sink);cache.clear();return result;},compare:(snap,sink)=>run("compare",snap,sink),clear:()=>cache.clear()};
$("tl-schema").onclick=()=>run("schema");$("tl-save").onclick=()=>run("save");$("tl-compare").onclick=()=>run("compare");
})();