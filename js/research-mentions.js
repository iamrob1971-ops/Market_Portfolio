/* Directional links between current permanent ticker notes; no research text duplicated. */
(function(){
"use strict";
const norm=x=>{const s=String(x||"").trim().toUpperCase();return /^(DOFG|ENH|ODL|VAR)\.(OL|XOSE)$/.test(s)?s.split(".")[0]:s;};
const valid=s=>/^[A-Z0-9][A-Z0-9.^-]{0,23}$/.test(s);
const list=(source,values)=>[...new Set(values.map(norm))].filter(s=>valid(s)&&s!==source).sort().slice(0,50);
const key=s=>"mention:"+s+":"+(/^(DOFG|ENH|ODL|VAR)$/.test(s)?"XOSE:NOK":"US:USD");
const records=()=>state.researchMentions??={};
const pending=()=>state.researchMentionPending??={};
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const out=s=>records()[norm(s)]||[];
const incoming=s=>Object.keys(records()).filter(k=>out(k).includes(norm(s))).sort();
let running=null,remote=new Map(),conflicts=new Set(),feedback="",retry=null,attempt=0;
const notify=()=>window.dispatchEvent(new Event("market-research-mentions"));
function stage(source,values,revision=null){
 source=norm(source);if(!valid(source))throw Error("Invalid source ticker.");
 const next=list(source,values),previous=records()[source],old=pending()[source];
 if(equal(next,previous||[]))return ()=>{};
 records()[source]=next;pending()[source]={values:next,base:old?old.base:(remote.get(source)?.values??previous??null),revision:revision||old?.revision||null};
 return ()=>{if(previous===undefined)delete records()[source];else records()[source]=previous;if(old===undefined)delete pending()[source];else pending()[source]=old;};
}
function decode(items){
 const map=new Map();
 for(const item of items){const f=item.fields||{};if(f.ConfigType!=="ResearchMentions")continue;
 const data=JSON.parse(f.ConfigData),s=data.source;
 if(!valid(s)||f.ConfigKey!==key(s)||Number(f.SchemaVersion)!==1||!Array.isArray(data.targets)||!equal(data.targets,list(s,data.targets))||map.has(s))throw Error("Invalid research mention record.");
 map.set(s,{values:data.targets,id:item.id,etag:item.eTag||item["@odata.etag"],revision:Number(f.Revision)||1});
 }return map;
}
function decision(p,r){if(r&&equal(p.values,r.values))return "confirmed";if(r&&p.base!==null&&equal(p.base,r.values))return "write";if(!r&&p.base===null)return "write";return "conflict";}
function eligible(s,p){return !p.revision||window.marketMentionRevisionConfirmed?.(s,p.revision)===true;}
function sync(){
 if(running)return running;if(!window.marketPortfolioLocalReady||!window.MarketSharePoint?.isConnected())return Promise.resolve();
 if(retry){clearTimeout(retry);retry=null;}
 running=(async()=>{try{
 await MarketSharePoint.configurations(async api=>{
 const current=decode(await api.read());remote=current;conflicts=new Set();
 for(const [s,p] of Object.entries(pending())){
 if(!eligible(s,p))continue;
 const r=current.get(s),action=decision(p,r);if(action==="conflict"){conflicts.add(s);continue;}if(action==="confirmed")continue;
 const [,Ticker,Exchange,Currency]=key(s).split(":");
 const fields={Title:key(s),ConfigKey:key(s),ConfigType:"ResearchMentions",ConfigData:JSON.stringify({source:s,targets:p.values}),SchemaVersion:1,Revision:(r?.revision||0)+1,LastSyncedAt:new Date().toISOString(),Description:"Permanent ticker research mentions",...(api.dividendMetadata?{Ticker,Exchange,Currency}:{})};
 if(r)await api.patch(r.id,r.etag,fields);else await api.insert(fields);
 }
 remote=decode(await api.read());
 for(const [s,r] of remote)if(!pending()[s])records()[s]=r.values;
 for(const [s,p] of Object.entries(pending()))if(eligible(s,p)&&remote.has(s)&&equal(remote.get(s).values,p.values))delete pending()[s];
 for(const s of Object.keys(records()))if(!pending()[s]&&!remote.has(s))delete records()[s];
 });
 await save();attempt=0;feedback=Object.keys(pending()).length?"Mention changes pending ("+Object.keys(pending()).length+")"+(conflicts.size?" · conflict: review choices below":" · waiting for note or cloud confirmation"):"Mentions synchronized";
 }catch(e){feedback="Mentions retained locally · "+e.message;if(attempt<5&&window.MarketSharePoint?.isConnected()){retry=setTimeout(()=>{retry=null;void sync();},Math.min(2000*2**attempt++,30000));}}
 finally{running=null;notify();}
 })();return running;
}
async function change(s,values,revision){if(running)await running;const undo=stage(s,values,revision);try{await save();notify();void sync();}catch(e){undo();throw e;}}
function candidates(){return [...new Set([...(state.holdings||[]).map(h=>norm(h.symbol)),...(state.focusGroups||[]).flatMap(g=>(g.symbols||[]).map(norm)),...(state.aiThreads||[]).filter(t=>t.topicType==="security").map(t=>norm(t.topicKey))])].filter(valid).sort();}
function detected(s,content){const tokens=new Set((String(content).match(/[A-Z0-9][A-Z0-9.^-]{0,23}/g)||[]).map(t=>norm(t.replace(/[.-]+$/,""))));const ambiguous=new Set(["A","I","IT","ON","ALL","AI","CAT","ARE","FOR","NOW","SO","OR","AT","BE","BY","LOW","HIGH","USD","NOK","ETF","NAV","CEO","EPS","PE","US"]);return list(s,[...candidates(),...out(s)].filter(t=>tokens.has(t)&&(!ambiguous.has(t)||out(s).includes(t))));}
function review(s,content,mode){
 const old=out(s),found=detected(s,content),missing=old.filter(t=>!found.includes(t)),added=found.filter(t=>!old.includes(t));
 if(!added.length&&!missing.length)return Promise.resolve(old);
 return new Promise(resolve=>{
 const d=document.createElement("dialog");d.className="ai-edit-dialog";const h=document.createElement("h3");h.textContent="Review "+s+" research mentions";d.append(h);
 const p=document.createElement("p");p.textContent="Ticker matches are suggestions only; company names or ambiguous symbols may not be detected.";d.append(p);
 const checks=[];for(const t of [...old,...added]){const row=document.createElement("label");row.style.display="block";const cb=document.createElement("input");cb.type="checkbox";cb.style.width="auto";cb.checked=old.includes(t)&&(!(mode==="replace"||mode==="restore")||!missing.includes(t));row.append(cb,document.createTextNode(" "+t+" · "+(missing.includes(t)?"not detected in current text":added.includes(t)?"new candidate":"existing mention")));d.append(row);checks.push([t,cb]);}
 const b=document.createElement("button");b.type="button";b.textContent="Save note with selected mentions";b.className="btn";d.append(b);const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Cancel save";cancel.className="btn secondary";d.append(cancel);
 let result=null;b.onclick=()=>{result=checks.filter(x=>x[1].checked).map(x=>x[0]);d.close();};cancel.onclick=()=>d.close();d.addEventListener("close",()=>{d.remove();resolve(result);},{once:true});document.body.append(d);d.showModal();
 });
}
function mount(host,s,{navigate,hasNote,back}){
 const draw=()=>{host.replaceChildren();const row=(label,values,editable)=>{const r=document.createElement("div");r.className="ai-actions";const caption=document.createElement("small");caption.textContent=label;r.append(caption);for(const t of values){const b=document.createElement("button");b.type="button";b.className="btn secondary mention-pill";b.textContent=t;b.title="Open "+t+" permanent ticker note";b.onclick=()=>navigate(t);r.append(b);if(editable&&hasNote()){const x=document.createElement("button");x.type="button";x.textContent="×";x.title="Remove "+s+" → "+t+" mention only";x.onclick=async()=>{if(!confirm("Remove this outgoing mention? Original research is preserved."))return;try{await change(s,out(s).filter(v=>v!==t),window.marketMentionCurrentRevision?.(s));}catch(e){alert(e.message);}};r.append(x);}}host.append(r);return r;};
 if(back){const b=document.createElement("button");b.type="button";b.className="btn secondary";b.textContent="← Back to "+back;b.onclick=()=>navigate(back,true);host.append(b);}
 row("Mentioned in:",incoming(s),false);const r=row("Mentions:",out(s),true);
 if(hasNote()){const input=document.createElement("input");input.placeholder="Ticker";input.maxLength=24;input.setAttribute("aria-label","Ticker to mention");input.style.width="100px";const add=document.createElement("button");add.type="button";add.className="btn secondary";add.textContent="+ Add mention";add.title="Link another ticker to this saved note without copying research.";add.onclick=async()=>{const t=norm(input.value);if(!valid(t)||t===s||out(s).includes(t)||out(s).length>=50)return alert("Enter a different, valid ticker not already linked.");try{await change(s,[...out(s),t],window.marketMentionCurrentRevision?.(s));}catch(e){alert(e.message);}};r.append(input,add);}
 const p=document.createElement("small");p.textContent=feedback;host.append(p);
 if(conflicts.has(s)){for(const keep of [true,false]){const b=document.createElement("button");b.type="button";b.textContent=keep?"Keep local mentions":"Use SharePoint mentions";b.onclick=async()=>{if(!confirm("Resolve this mention conflict?"))return;const p=pending()[s],r=remote.get(s);if(!p)return;if(keep)p.base=r?.values??null;else{records()[s]=r?.values||[];delete pending()[s];}await save();void sync();};host.append(b);}}
 };draw();window.addEventListener("market-research-mentions",draw);return ()=>window.removeEventListener("market-research-mentions",draw);
}
function icons(){for(const b of document.querySelectorAll("[data-row-note]")){const s=norm(b.dataset.rowNote),n=incoming(s).length;let icon=b.nextElementSibling;if(!icon?.matches("[data-mention-icon]")){if(!n)continue;icon=document.createElement("button");icon.type="button";icon.className="holding-note-icon";icon.dataset.mentionIcon=s;icon.textContent="↗";icon.onclick=()=>b.click();b.after(icon);}icon.hidden=!n;icon.style.display=n?"":"none";icon.title=s+" mentioned in "+incoming(s).join(", ");icon.setAttribute("aria-label",icon.title);}}
window.addEventListener("market-research-mentions",icons);window.addEventListener("market-ticker-note-sync",()=>{icons();if(Object.keys(pending()).length)void sync();});window.addEventListener("market-sp-connected",()=>void sync());window.addEventListener("market-sp-disconnected",()=>{if(retry)clearTimeout(retry);retry=null;remote.clear();});
window.marketResearchMentions={out,incoming,stage,review,mount,sync,localReady(){icons();void sync();},icons};
let scheduled=false;new MutationObserver(()=>{if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;icons();});}).observe(document.body,{childList:true,subtree:true});
})();