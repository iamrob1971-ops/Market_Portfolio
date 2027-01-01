/* Dashboard YTD dividend summaries from private SharePoint ledger. */
(()=>{let rows=null,loading=false,loadedYear=null,archive=null,archiveLoading=false,archiveError="",archiveLoadedAt=null;const year=()=>new Date().getFullYear();const canon=v=>String(v||"").toLowerCase().replace(/[^a-z]/g,"").replace("charlesschwab","schwab").replace("interactivebrokers","ibkr");function totals(scope){
 if(!rows||loadedYear!==year())return {value:null,partial:false};
 const inventory=state.accounts||[],selected=new Set(scope.map(a=>a.id)),brokers=new Set(scope.map(a=>canon(a.broker)));
 const exact=new Map(),masked=new Map(),historyMasks=new Map();
 function add(map,k,v){if(!map.has(k))map.set(k,new Set());map.get(k).add(v);}
 function last4(s){return String(s||"").match(/(?:^|[•*xX])\s*(\d{4})$/)?.[1]||null;}
 for(const a of inventory){const b=canon(a.broker);for(const id of [a.id,a.connected?.providerAccountId,a.connected?.providerKey,String(a.id).replace(/^snaptrade:/,"")].filter(Boolean))add(exact,b+"|"+id,a.id);
 if(b==="schwab"&&a.connected?.provider==="schwab"){const m=last4(a.connected.maskedAccountNumber||a.connected.providerKey);if(m)add(masked,b+"|"+m,a.id);}}
 for(const r of rows){const b=canon(r.broker);if(b==="schwab"){const m=last4(r.accountLabel);if(m)add(historyMasks,b+"|"+m,r.accountId);}}
 let value=0,partial=false,matched=0,unattributed=0,unattributedCount=0;
 for(const original of rows){const r=window.marketTransactionPreview?.reportingRow(original)||original,b=canon(r.broker);if((r.category!=="DIVIDEND"&&!window.marketTransactionPreview?.securityDistributionKind(r))||!brokers.has(b))continue;
 let ids=exact.get(b+"|"+r.accountId);
 if((!ids||ids.size!==1)&&b==="schwab"){const m=last4(r.accountLabel),k=b+"|"+m;if(m&&historyMasks.get(k)?.size===1&&masked.get(k)?.size===1)ids=masked.get(k);}
 if(!ids||ids.size!==1){partial=true;continue;}if(!selected.has([...ids][0]))continue;
 if(!r.includeInReporting){if(r.review)partial=true;continue;}const n=window.marketDividendHistory.usdValue(r);if(n==null){partial=true;continue;}value+=n;matched++;if(!r.symbol&&window.marketAttribution?.isDistribution(r)){unattributed+=n;unattributedCount++;partial=true;}}
 return {value:matched||!partial?value:null,partial,unattributed,unattributedCount};
}
// Same account identity rules as the existing dashboard income totals. Scope by account + instrument, never ticker alone.
function securityKey(h){const c=String(h.currency||"USD").toUpperCase(),t=String(h.symbol||"").trim().toUpperCase();return JSON.stringify([c==="NOK"?t.replace(/\.(OL|XOSE)$/,""):t,c]);}
function indexFor(period="ytd"){
 const source=period==="all"?archive:loadedYear===year()?rows:null;
 if(!source)return null;
 const inventory=state.accounts||[],exact=new Map(),masked=new Map(),historyMasks=new Map(),byKey=new Map(),uncertain=new Set(),unassigned=new Set();
 const add=(m,k,v)=>{if(!m.has(k))m.set(k,new Set());m.get(k).add(v)};
 const last4=s=>String(s||"").match(/(?:^|[•*xX])\s*(\d{4})$/)?.[1]||null;
 for(const a of inventory){const b=canon(a.broker);for(const id of [a.id,a.connected?.providerAccountId,a.connected?.providerKey,String(a.id).replace(/^snaptrade:/,"")].filter(Boolean))add(exact,b+"|"+id,a.id);if(b==="schwab"&&a.connected?.provider==="schwab"){const m=last4(a.connected.maskedAccountNumber||a.connected.providerKey);if(m)add(masked,b+"|"+m,a.id);}}
 for(const r of source){if(canon(r.broker)==="schwab"){const m=last4(r.accountLabel);if(m)add(historyMasks,"schwab|"+m,r.accountId);}}
 const seen=new Set();
 for(const original of source){const r=window.marketTransactionPreview?.reportingRow(original)||original,kind=window.marketTransactionPreview?.securityDistributionKind(r),unknown=!r.symbol&&/DIVIDEND|DISTRIBUTION|CAPITAL.?GAIN/i.test(r.category||r.type||"");if(!kind&&!unknown)continue;const b=canon(r.broker);let ids=exact.get(b+"|"+r.accountId);if((!ids||ids.size!==1)&&b==="schwab"){const m=last4(r.accountLabel),k=b+"|"+m;if(m&&historyMasks.get(k)?.size===1&&masked.get(k)?.size===1)ids=masked.get(k);}
  if(!ids||ids.size!==1){uncertain.add(b);continue}const id=[...ids][0];if(unknown){if(r.includeInReporting||r.review)unassigned.add(id);continue;}const k=JSON.stringify([id,securityKey(r)]),entry=byKey.get(k)||{value:0,partial:false,count:0};
  if(r.key&&seen.has(r.key))continue;if(r.key)seen.add(r.key);
  if(!r.includeInReporting){if(r.review)entry.partial=true;byKey.set(k,entry);continue}
  const n=window.marketDividendHistory.usdValue(r);if(n==null)entry.partial=true;else{entry.value+=n;entry.count++}byKey.set(k,entry);
 }
 return {byKey,uncertain,unassigned};
}
function securityTotals(positions,period="ytd"){
 const index=indexFor(period),results=new Map(),groups=new Map();if(!index)return results;
 for(const h of positions){if(h.kind==="option"||h.kind==="money")continue;const k=JSON.stringify([h.accountId,securityKey(h)]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(h)}
 for(const [k,hs] of groups){const entry=index.byKey.get(k)||{value:0,partial:false,count:0},broker=canon(state.accounts.find(a=>a.id===hs[0].accountId)?.broker),partial=entry.partial||index.uncertain.has(broker)||index.unassigned.has(hs[0].accountId);
  // Multiple imported lots are one account/security dividend stream. Show it only once.
  const sorted=hs.slice().sort((a,b)=>String(a.id).localeCompare(String(b.id)));results.set(sorted[0].id,{value:entry.count||!partial?entry.value:null,partial,count:entry.count,unassigned:index.unassigned.has(hs[0].accountId),shared:hs.length>1});for(const h of sorted.slice(1))results.set(h.id,{value:null,duplicate:true});
 }
 return results;
}
function periodStatus(period){if(period==="all")return archiveLoading?"Loading recorded dividend history…":archive?"All recorded distributions · coverage not verified.":archiveError||"Connect to SharePoint and load recorded history.";return loadedYear===year()&&rows?"YTD recorded distributions · coverage not verified.":"Connect to SharePoint to load YTD distributions.";}
async function loadArchive(force=false){if(archiveLoading||(!force&&archive)||!window.MarketSharePoint?.isConnected())return;archiveLoading=true;archiveError="";if(window.marketPortfolioLocalReady)render();try{const d=new Date(),end=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");const result=await window.MarketTransactionLedger.loadAll(force);archive=result.rows.filter(r=>r.date<=end);archiveLoadedAt=new Date().toISOString();}catch(e){archiveError="Recorded history unavailable: "+e.message;}finally{archiveLoading=false;if(window.marketPortfolioLocalReady)render()}}
async function refresh(attempt=0){if(loading||!window.MarketSharePoint?.isConnected())return;loading=true;try{const d=new Date(),end=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");const result=await window.MarketTransactionLedger.load(year()+"-01-01",end,true);rows=result.rows;loadedYear=year();if(archive)void loadArchive(true);if(window.marketPortfolioLocalReady)render();}catch(e){console.warn("Dashboard dividend history",e.message);if(attempt<3)setTimeout(()=>refresh(attempt+1),2000*(attempt+1));}finally{loading=false;}}
window.marketDashboardIncome={totals,refresh,securityTotals,periodStatus,loadArchive,performanceRows:()=>archive,performanceInfo:()=>({loadedAt:archiveLoadedAt,loading:archiveLoading,error:archiveError}),performanceStatus:()=>archiveLoading?'Loading recorded trade history…':archive?null:archiveError||'Load recorded trade history to calculate performance.'};window.addEventListener("market-sp-connected",()=>{setTimeout(refresh,2500);if(state.holdingsProfiles?.period==="all"||performanceEnabled())setTimeout(loadArchive,5000)});window.addEventListener("market-sp-disconnected",()=>{rows=null;archive=null;archiveLoadedAt=null;archiveError="";if(window.marketPortfolioLocalReady)render()});})();
