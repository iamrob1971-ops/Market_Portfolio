/* Dashboard YTD dividend summaries from private SharePoint ledger. */
(()=>{let rows=null,loading=false,loadedYear=null;const year=()=>new Date().getFullYear();const canon=v=>String(v||"").toLowerCase().replace(/[^a-z]/g,"").replace("charlesschwab","schwab").replace("interactivebrokers","ibkr");function totals(scope){
 if(!rows||loadedYear!==year())return {value:null,partial:false};
 const inventory=state.accounts||[],selected=new Set(scope.map(a=>a.id)),brokers=new Set(scope.map(a=>canon(a.broker)));
 const exact=new Map(),masked=new Map(),historyMasks=new Map();
 function add(map,k,v){if(!map.has(k))map.set(k,new Set());map.get(k).add(v);}
 function last4(s){return String(s||"").match(/(?:^|[•*xX])\s*(\d{4})$/)?.[1]||null;}
 for(const a of inventory){const b=canon(a.broker);for(const id of [a.id,a.connected?.providerAccountId,a.connected?.providerKey,String(a.id).replace(/^snaptrade:/,"")].filter(Boolean))add(exact,b+"|"+id,a.id);
 if(b==="schwab"&&a.connected?.provider==="schwab"){const m=last4(a.connected.maskedAccountNumber||a.connected.providerKey);if(m)add(masked,b+"|"+m,a.id);}}
 for(const r of rows){const b=canon(r.broker);if(b==="schwab"){const m=last4(r.accountLabel);if(m)add(historyMasks,b+"|"+m,r.accountId);}}
 let value=0,partial=false,matched=0;
 for(const r of rows){const b=canon(r.broker);if(r.category!=="DIVIDEND"||!brokers.has(b))continue;
 let ids=exact.get(b+"|"+r.accountId);
 if((!ids||ids.size!==1)&&b==="schwab"){const m=last4(r.accountLabel),k=b+"|"+m;if(m&&historyMasks.get(k)?.size===1&&masked.get(k)?.size===1)ids=masked.get(k);}
 if(!ids||ids.size!==1){partial=true;continue;}if(!selected.has([...ids][0]))continue;
 if(!r.includeInReporting){if(r.review)partial=true;continue;}const n=window.marketDividendHistory.usdValue(r);if(n==null){partial=true;continue;}value+=n;matched++;}
 return {value:matched||!partial?value:null,partial};
}
async function refresh(attempt=0){if(loading||!window.MarketSharePoint?.isConnected())return;loading=true;try{const d=new Date(),end=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");const result=await window.MarketTransactionLedger.load(year()+"-01-01",end,true);rows=result.rows;loadedYear=year();renderDashboardFilters();}catch(e){console.warn("Dashboard dividend history",e.message);if(attempt<3)setTimeout(()=>refresh(attempt+1),2000*(attempt+1));}finally{loading=false;}}
window.marketDashboardIncome={totals,refresh};window.addEventListener("market-sp-connected",()=>setTimeout(refresh,2500));window.addEventListener("market-sp-disconnected",()=>{rows=null;renderDashboardFilters()});})();