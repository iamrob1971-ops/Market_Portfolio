/* Contextual security news, without leaving the holdings or alerts screen. */
(()=>{
"use strict";
const news=window.marketNews,service=window.marketNewsService;
if(!news||!service)return;
let counts=new Map(),active=null;
const style=document.createElement("style");
style.textContent=`
.market-news-icon{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;position:relative;width:23px;height:23px;min-width:23px;flex:0 0 23px;margin:0;padding:2px;border:1px solid transparent;border-radius:4px;background:transparent;color:#54759b;cursor:pointer;vertical-align:middle}
.market-news-icon svg{width:17px;height:17px;flex-shrink:0}.market-news-icon:hover{border-color:currentColor}.market-news-icon:focus-visible{outline:2px solid currentColor;outline-offset:1px}
.market-news-icon.news-fresh{color:#168449;background:#e3f6e9;border-color:#b4dfc5}.market-news-icon.news-fresh:after{content:"";position:absolute;right:1px;top:1px;width:5px;height:5px;border-radius:50%;background:currentColor}
#dashboard.dashboard-dark .market-news-icon,#holdings.holdings-dark .market-news-icon{color:#a9b9ce;background:transparent;border-color:transparent}
#dashboard.dashboard-dark .market-news-icon.news-fresh,#holdings.holdings-dark .market-news-icon.news-fresh{color:#82e4a7;background:#193b32;border-color:#38674e}
.holding-ticker-layout:has(.market-news-icon){grid-template-columns:76px 23px 75px;width:182px}
#dashboard .dashboard-holdings-table .holding-ticker-layout:has(.market-news-icon){grid-template-columns:54px 20px 66px;width:144px}
#dashboard .dashboard-holdings-table .holding-list .holding-ticker-layout:has(.market-news-icon),.holding-list .holding-identity .holding-ticker-layout:has(.market-news-icon){display:flex;flex-wrap:wrap;width:auto}
.security-news-dialog{width:min(760px,calc(100vw - 24px));max-height:90vh;box-sizing:border-box;border:1px solid #c5d0dc;border-radius:12px;padding:18px;background:#fff;color:#182a3e;overflow:auto}
.security-news-dialog::backdrop{background:#0008}.security-news-dialog .sn-head,.security-news-dialog .sn-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.security-news-dialog .sn-head h2{margin:0}
.security-news-dialog label{display:block;margin:8px 0}.security-news-dialog textarea{box-sizing:border-box;width:100%;resize:vertical}.security-news-dialog .sn-options{display:flex;gap:12px;flex-wrap:wrap}.security-news-dialog .sn-options label{flex:1;min-width:130px}.security-news-dialog .sn-actions{justify-content:flex-start}
.security-news-dialog .sn-article{border-top:1px solid #dbe3ec;padding:12px 0}.security-news-dialog .sn-article h3{margin:0 0 5px;font-size:16px}.security-news-dialog .sn-article p{margin:6px 0;white-space:pre-wrap;overflow-wrap:anywhere}.security-news-dialog .sn-article a{color:#2458bd;overflow-wrap:anywhere}.security-news-dialog .sn-meta{font-size:12px;color:#566b83}
.security-news-dialog .sn-label{font-size:12px;font-weight:600;color:#50657b}.security-news-dialog .sn-label.sn-direct{color:#167545}.security-news-dialog button{cursor:pointer}
`;document.head.append(style);
function title(symbol,count){return count?count+" recent dated article"+(count===1?"":"s")+" matching "+symbol+" · Open news":"Search news for "+symbol+" (no search on open)";}
function button(raw){
 const symbol=news.normalizeSymbol(raw);if(!symbol)return "";
 const count=counts.get(symbol)||0,label=title(symbol,count);
 return '<button type="button" class="market-news-icon'+(count?' news-fresh':'')+'" data-security-news="'+esc(symbol)+'" title="'+esc(label)+'" aria-label="'+esc(label)+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h14v16H5a2 2 0 0 1-2-2V7m2-3v14M8 8h8M8 12h8M8 16h4"/></svg></button>';
}
function holdingButton(h){
 if(!h||h.kind==="money")return "";
 return button(h.kind==="option"?h.option?.underlying:holdingQuoteKey(h));
}
function refreshButtons(){
 try{counts=news.recentCounts();}catch{return;}
 document.querySelectorAll("[data-security-news]").forEach(b=>{const symbol=b.dataset.securityNews,count=counts.get(symbol)||0,label=title(symbol,count);b.classList.toggle("news-fresh",!!count);b.title=label;b.setAttribute("aria-label",label);});
}
function makeButton(label,action,cls="btn secondary"){
 const b=document.createElement("button");b.type="button";b.className=cls;b.textContent=label;
 b.onclick=async()=>{b.disabled=true;try{await action();}catch(e){if(active)active.status.textContent=e.message;}finally{b.disabled=false;}};return b;
}
function render(dialog){
 if(!dialog.isConnected||!active||active.dialog!==dialog)return;
 const {symbol,host,view,last,status}=active;
 const cached=news.forTicker(symbol,false,true),results=view.value==="latest"&&last?last.map(r=>r.id?news.get(r.id)||r:r):view.value==="pinned"?cached.filter(r=>r.pinned):cached;
 host.replaceChildren();
 const n=document.createElement("p");n.className="sn-meta";n.textContent=results.length+(view.value==="latest"?" returned results":view.value==="pinned"?" pinned related articles":" cached related or previously searched articles (up to 90 days + pinned)")+". A matching headline or mention is not proof it caused the price move.";host.append(n);
 const storage=news.status();if(storage.problem){const p=document.createElement("p");p.className="sn-meta";p.textContent=storage.problem;host.append(p);}
 for(const r of results.slice(0,30)){
  const card=document.createElement("article");card.className="sn-article";
  const h=document.createElement("h3"),link=document.createElement("a");link.href=r.url;link.target="_blank";link.rel="noopener noreferrer";link.textContent=r.title;h.append(link);
  const meta=document.createElement("p");meta.className="sn-meta";meta.textContent=r.domain+" · "+(r.publishedAt?new Date(r.publishedAt).toLocaleString():"Publication date unavailable")+(r.lastRetrievedAt?" · Retrieved "+new Date(r.lastRetrievedAt).toLocaleString():"");
  const match=news.matches(r).find(x=>x.symbol===symbol),label=document.createElement("div");label.className="sn-label"+(match?.kind==="direct"?" sn-direct":"");label.textContent=match?.kind==="direct"?"Direct text match · "+match.evidence:match?.kind==="mention"?"Related mention · "+match.evidence:"Unverified search result — verify company and exchange";
  const excerpt=document.createElement("p");excerpt.textContent=r.content||"No excerpt returned.";card.append(h,meta,label,excerpt);
  const bar=document.createElement("div");bar.className="sn-actions";
  if(r.id){bar.append(makeButton(r.pinned?"Unpin":"Pin to SharePoint",()=>news.pin(r.id)));if(r.pending){const p=document.createElement("small");p.textContent=r.conflict?"Pin conflict":"Pin sync pending";bar.append(p);if(r.conflict)bar.append(makeButton("Use SharePoint status",()=>news.resolveCloud(r.id)));}}
  else{const p=document.createElement("small");p.textContent="Not saved to local archive";bar.append(p);}
  card.append(bar);host.append(card);
 }
 if(!results.length){const p=document.createElement("p");p.textContent="No matching cached articles. Select Search latest news to retrieve sources.";host.append(p);}
 if(results.length>30){const p=document.createElement("p");p.className="sn-meta";p.textContent="Showing 30 articles; open Market Intelligence for the full archive.";host.append(p);}
}
function open(raw){
 const symbol=news.normalizeSymbol(raw);if(!symbol)return;
 if(active?.dialog?.open)active.dialog.close();
 const dialog=document.createElement("dialog");dialog.className="security-news-dialog";dialog.innerHTML='<div class="sn-head"><h2 data-news-heading></h2><button type="button" class="btn secondary" data-news-close>Close ×</button></div><p class="sn-meta">Only the visible public query is sent to Tavily. No request is made by opening this panel. Basic search normally uses one credit; advanced two. Identical requests may be cached by Azure.</p><form data-news-form><label>Editable security news query<textarea required maxlength="400" rows="2" data-news-query></textarea></label><div class="sn-options"><label>Time range<select data-news-range><option value="day">Last day</option><option value="week" selected>Last week</option><option value="month">Last month</option></select></label><label>Search depth<select data-news-depth><option value="basic" selected>Basic · 1 credit</option><option value="advanced">Advanced · 2 credits</option></select></label></div><div class="sn-actions"><button class="btn" type="submit" data-news-search>Search latest news</button><button class="btn secondary" type="button" data-news-auth>Azure sign-in</button><button class="btn secondary" type="button" data-news-library>Open Market Intelligence</button></div></form><p class="sn-meta" data-news-status role="status"></p><label>Articles<select data-news-view><option value="cached">Cached news</option><option value="latest" disabled>Latest search</option><option value="pinned">Pinned only</option></select></label><div data-news-results></div>';
 document.body.append(dialog);
 const el=name=>dialog.querySelector("[data-news-"+name+"]"),info=news.securityInfo(symbol);
 el("heading").textContent=symbol+(info.name?" · "+info.name:"")+" — News";
 el("query").value=service.queryForSecurity(raw);
 active={dialog,symbol,host:el("results"),view:el("view"),status:el("status"),last:null};
 const session=active;
 el("close").onclick=()=>dialog.close();el("auth").onclick=()=>service.login();
 el("library").onclick=()=>{dialog.close();window.marketIntelligence?.openSecurity(symbol);};
 el("view").onchange=()=>render(dialog);
 el("form").onsubmit=async e=>{
  e.preventDefault();const search=el("search");if(search.disabled)return;search.disabled=true;session.status.textContent="Retrieving public news…";
  try{const d=await service.search({query:el("query").value,range:el("range").value,depth:el("depth").value,scope:"security",targetSymbol:symbol});session.last=d.results;session.status.textContent=service.summary(d);if(active===session){el("view").querySelector('option[value="latest"]').disabled=false;el("view").value="latest";render(dialog);}}
  catch(e){session.status.textContent=e.message+" · previous articles retained.";}finally{search.disabled=false;}
 };
 dialog.addEventListener("close",()=>{if(active===session)active=null;dialog.remove();},{once:true});dialog.showModal();render(dialog);
}
document.addEventListener("click",e=>{const b=e.target.closest("[data-security-news]");if(b){e.preventDefault();open(b.dataset.securityNews);}});
window.addEventListener("market-news-changed",()=>{refreshButtons();if(active)render(active.dialog);});
news.init.then(()=>{refreshButtons();if(active)render(active.dialog);}).catch(()=>{});
window.marketSecurityNews={button,holdingButton,open,refreshButtons};
})();
