/* Daily reported-equity observations and aggregate checkpoint synchronization. */
(()=>{
"use strict";
const C="Market_Checkpoints", E=esc,M=money, $=id=>document.getElementById(id);
const dateFmt=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
function dateKey(v=new Date()){const d=new Date(v);if(!Number.isFinite(+d))return null;const p=Object.fromEntries(dateFmt.formatToParts(d).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day}
function shift(k,n){const d=new Date(k+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const weekday=k=>new Date(k+"T12:00:00Z").getUTCDay();
function weekKey(k){return k?shift(monday(k),4):null}
function monday(k){return shift(k,-((weekday(k)+6)%7))}
function nth(y,m,d,n){const k=y+"-"+String(m).padStart(2,"0")+"-01";return shift(k,(d-weekday(k)+7)%7+7*(n-1))}
function last(y,m,d){const k=new Date(Date.UTC(y,m,0,12)).toISOString().slice(0,10);return shift(k,-((weekday(k)-d+7)%7))}
function observed(k){return weekday(k)===6?shift(k,-1):weekday(k)===0?shift(k,1):k}
function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),v=h+l-7*m+114;return y+"-"+String(Math.floor(v/31)).padStart(2,"0")+"-"+String(v%31+1).padStart(2,"0")}
function trading(k){const w=weekday(k),y=Number(k.slice(0,4));if(!w||w===6)return false;const ny=y+"-01-01";const holidays=[weekday(ny)===0?shift(ny,1):ny,nth(y,1,1,3),nth(y,2,1,3),shift(easter(y),-2),last(y,5,1),observed(y+"-07-04"),nth(y,9,1,1),nth(y,11,4,4),observed(y+"-12-25")];if(y>=2022)holidays.push(observed(y+"-06-19"));return !holidays.includes(k)}
const val=s=>s.reportedValue??s.total, ts=s=>Date.parse(s.capturedAt||s.date);
function eligible(s){return s&&val(s)!=null&&Number.isFinite(Number(val(s)))&&Number.isFinite(ts(s))}
function dailyPoints(rows){const map=new Map();for(const s of rows.filter(eligible).sort((a,b)=>ts(a)-ts(b))){const k=dateKey(s.capturedAt||s.date),old=map.get(k);if(!old||(s.type==="daily"&&old.type!=="daily"))map.set(k,s)}return [...map.values()].sort((a,b)=>ts(a)-ts(b))}
function periodData(rows,mode,today){
 const all=dailyPoints(rows).filter(s=>dateKey(s.capturedAt||s.date)<=today);
 let start,end=today;
 if(mode==="week"){start=monday(today);end=shift(start,4)}
 else if(mode==="month"){start=today.slice(0,7)+"-01"}
 else if(mode==="5"){start=today;let n=0;while(n<5){if(trading(start))n++;if(n<5)start=shift(start,-1)}}
 else if(mode==="30"){start=shift(today,-29)}
 else return {points:rows.filter(eligible).sort((a,b)=>ts(a)-ts(b)).slice(-24),baseline:null,start:null,end:today};
 const points=all.filter(s=>{const k=dateKey(s.capturedAt||s.date);return k>=start&&k<=end&&(mode!=="week"&&mode!=="5"||trading(k))});
 const prev=all.filter(s=>dateKey(s.capturedAt||s.date)<start).at(-1);
 const baseline=prev&&dateKey(prev.capturedAt||prev.date)>=shift(start,-7)?prev:null;
 return {points,baseline,start,end}
}
let mode="week",selectedId=null,notice="",syncRunning=false,syncAgain=false;
const fmtDate=s=>new Date(ts(s)).toLocaleString("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
const signed=n=>(n>0?"+":n<0?"−":"")+M(Math.abs(n));
const delta=(a,b)=>{const n=Number(val(b))-Number(val(a));return signed(n)+(Number(val(a))>0?" ("+(n>0?"+":"")+(100*n/Number(val(a))).toFixed(2)+"%)":"")};
function renderTrend(){
 const host=$("dashboardCheckpointTrend");if(!host)return;
 if(state.dashboardPrivacyHidden){host.innerHTML='<span class="trend-caption">Checkpoint values hidden · ****</span>';return}
 const today=dateKey(),rows=(state.snapshots||[]).filter(s=>s.filter===filter),p=periodData(rows,mode,today),points=p.points,first=points[0],lastPoint=points.at(-1),base=p.baseline||first;
 const pending=(state.checkpointPending||[]).length,cloud=filter==="mine"?((notice||"Checkpoint history · SharePoint when connected")+(pending?" · "+pending+" pending":"")):"Other owner scopes are local only";
 const latest=rows.filter(eligible).sort((a,b)=>ts(a)-ts(b)).at(-1);
 let html='<div class="row" style="gap:5px;flex-wrap:wrap"><strong style="font-size:12px">Last reported trend</strong>'+[["week","This week"],["month","This month"],["5","5 trading days"],["30","30 days"],["all","History"]].map(([k,n])=>'<button type="button" class="btn secondary" style="padding:3px 7px;font-size:10px" data-cp-period="'+k+'" aria-pressed="'+(mode===k)+'" '+(mode===k?'style-unused=""':'')+'>'+E(n)+'</button>').join("")+'</div>';
 if(p.start)html+='<div class="trend-caption">'+E(p.start+" – "+p.end+(mode==="week"?" · week ending Friday":""))+'</div>';
 if(latest)html+='<div class="trend-caption">Latest saved: '+E(M(val(latest))+" · "+fmtDate(latest))+'</div>';
 if(!first){host.innerHTML=html+'<div class="trend-caption">No recorded observations in this period. Refresh All to record today.</div><div class="trend-caption">'+E(cloud)+'</div>';return}
 const chartPoints=p.baseline?[p.baseline,...points]:points,selected=chartPoints.find(s=>s.id===selectedId)||lastPoint,values=chartPoints.map(s=>Number(val(s))),min=Math.min(...values),max=Math.max(...values),span=max-min;
 const rough=Math.max(span/4,Math.abs(max)*0.000001,1),power=10**Math.floor(Math.log10(rough)),step=([1,2,2.5,5,10].find(v=>v*power>=rough)||10)*power;
 const bottom=Math.floor(min/step)*step-step*(min%step===0?1:0),top=Math.max(bottom+step*2,Math.ceil(max/step)*step+step*(max%step===0?1:0)),ticks=Array.from({length:Math.round((top-bottom)/step)+1},(_,i)=>top-i*step),yScale=v=>10+80*(top-v)/(top-bottom);
 const axisFormat=v=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(v);
 const dateOrdinal=k=>Date.parse(k+"T12:00:00Z")/86400000;
 const xStart=p.start?dateOrdinal(p.baseline?dateKey(p.baseline.capturedAt||p.baseline.date):p.start):0;
 const xEnd=p.start?dateOrdinal(p.end):Math.max(1,chartPoints.length-1);
 const xy=chartPoints.map((s,i)=>[8+284*((p.start?dateOrdinal(dateKey(s.capturedAt||s.date)):i)-xStart)/Math.max(1,xEnd-xStart),yScale(Number(val(s)))]);
 const line=xy.map(([x,y],i)=>(i?"L":"M")+x.toFixed(2)+","+y.toFixed(2)).join(" ");
 html+='<div class="row" style="gap:12px;flex-wrap:wrap"><span class="trend-caption">'+(p.baseline?'Prior-period reference':'First recorded')+'<br><strong class="trend-value">'+E(M(val(base)))+'</strong></span><span class="trend-caption">Latest in period<br><strong class="trend-value">'+E(M(val(lastPoint)))+'</strong></span><span class="trend-caption">Value change<br><strong class="trend-value" style="color:'+(Number(val(lastPoint))>=Number(val(base))?"#23965b":"#d45b5b")+'">'+E(base===lastPoint?"—":delta(base,lastPoint))+'</strong></span></div>';
 html+='<svg viewBox="0 0 380 100" style="height:104px" role="group" aria-label="Reported checkpoint observations, USD value scale on right">' + ticks.map(v=>'<g aria-hidden="true"><line x1="8" x2="292" y1="'+yScale(v)+'" y2="'+yScale(v)+'" stroke="currentColor" stroke-opacity=".15"/><text x="300" y="'+(yScale(v)+3)+'" fill="currentColor" opacity=".75" font-size="10">'+E(axisFormat(v))+'</text></g>').join("") + '<path d="'+line+'" fill="none" stroke="var(--dash-accent)" stroke-width="2"/>'+chartPoints.map((s,i)=>'<g tabindex="0" role="button" data-cp-point="'+E(s.id)+'" aria-label="'+E(fmtDate(s)+" "+M(val(s)))+'" style="cursor:pointer"><title>'+E(fmtDate(s)+" · "+M(val(s)))+'</title><circle cx="'+xy[i][0]+'" cy="'+xy[i][1]+'" r="8" fill="transparent"/><circle pointer-events="none" cx="'+xy[i][0]+'" cy="'+xy[i][1]+'" r="'+(s.id===selected.id?4:2.8)+'" fill="var(--dash-accent)"/></g>').join("")+'</svg>';
 if(mode==="week"){const days=Array.from({length:5},(_,i)=>shift(p.start,i));html+='<div style="display:flex;justify-content:space-between;gap:3px">'+days.map((k,i)=>{const s=points.find(x=>dateKey(x.capturedAt||x.date)===k);return '<span class="trend-caption" style="text-align:center">'+["Mon","Tue","Wed","Thu","Fri"][i]+'<br>'+(s?'<button type="button" class="btn secondary" style="padding:2px 5px;font-size:10px" data-cp-point="'+E(s.id)+'">●</button>':!trading(k)?"Holiday":k>today?"Pending":"Missing")+'</span>'}).join("")+'</div>'}
 html+='<div id="cpPointDetail" class="trend-caption" aria-live="polite"></div><div class="trend-caption">'+points.length+' recorded observation(s) · '+(p.baseline?"Prior observation used as baseline. ":"No recent prior baseline; change from first recorded. ")+'Value change, not investment return.</div><div class="trend-caption">'+E(cloud)+'</div>';
 host.innerHTML=html;detail(selected,chartPoints);
 function detail(s,list){const box=$("cpPointDetail");if(!box)return;const i=list.indexOf(s),prior=list[i-1];box.innerHTML='<strong>'+E(fmtDate(s)+" · "+M(val(s)))+'</strong>'+(s.estimatedValue!=null?' · Estimated '+E(M(s.estimatedValue)):'')+(prior?' · '+E(delta(prior,s))+' vs prior observation':'')+' · '+E(s.type||"manual")}
 for(const b of host.querySelectorAll("[data-cp-period]"))b.onclick=()=>{mode=b.dataset.cpPeriod;selectedId=null;renderTrend()};
 // Also bind periods in empty state below via delegation.
 for(const b of host.querySelectorAll("[data-cp-point]")){const s=chartPoints.find(x=>x.id===b.dataset.cpPoint);if(!s)continue;const show=()=>{selectedId=s.id;detail(s,chartPoints)};b.addEventListener("mouseenter",show);b.addEventListener("focus",show);b.addEventListener("click",show);b.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();show()}})}
}
document.addEventListener("click",e=>{const b=e.target.closest?.("[data-cp-period]");if(b&&b.dataset.cpPeriod!==mode){mode=b.dataset.cpPeriod;selectedId=null;renderTrend()}});
function refreshTrend(){if(!db||!window.marketPortfolioLocalReady)return;const status=$("cpSyncStatus");if(status)status.textContent=(notice||"Checkpoint sync ready.")+" Pending: "+(state.checkpointPending||[]).length;if(dashboardBroker||$("dashboardAccountFilter")?.value)return;renderDashboardCheckpointTrend()}
function mark(s){if(s.filter!=="mine")return;state.checkpointPending=[...new Set([...(state.checkpointPending||[]),s.id])]}
function startRefresh(){return {scope:filter,original:state,started:Date.now(),accounts:accounts().filter(a=>["snaptrade","schwab"].includes(a.connected?.provider)).map(a=>({id:a.id,syncedAt:a.connected.syncedAt}))}}
async function finishRefresh(ctx){
 if(!ctx||state!==ctx.original||filter!==ctx.scope)return;
 const today=dateKey();if(!trading(today)){notice="No automatic checkpoint on US market weekends / standard holidays.";refreshTrend();return}
 if((state.snapshots||[]).some(s=>s.filter===filter&&s.type==="daily"&&dateKey(s.capturedAt||s.date)===today)){void sync();return}
 const current=accounts().filter(a=>["snaptrade","schwab"].includes(a.connected?.provider));
 if(!current.length||ctx.accounts.some(a=>!current.some(b=>b.id===a.id))||current.some(a=>{const t=Date.parse(a.connected.syncedAt);return !Number.isFinite(t)||t<ctx.started||a.connected.reportedEquity==null||!Number.isFinite(Number(a.connected.reportedEquity))||ctx.accounts.some(b=>b.id===a.id&&b.syncedAt===a.connected.syncedAt)})){
  notice="Daily checkpoint skipped: linked brokerage snapshots did not all refresh. Retry Refresh All.";refreshTrend();return
 }
 const s=checkpointRecord("daily");s.id="daily:"+encodeURIComponent(filter)+":"+today;s.dateKey=today;s.weekKey=weekKey(today);s.monthKey=today.slice(0,7);
 if(!eligible(s))return;
 state.snapshots.push(s);mark(s);
 try{await save();notice="Daily checkpoint saved locally.";refreshTrend();void sync()}catch(e){state.snapshots=state.snapshots.filter(x=>x.id!==s.id);state.checkpointPending=(state.checkpointPending||[]).filter(x=>x!==s.id);notice="Daily checkpoint save failed: "+e.message;refreshTrend()}
}
function fromCloud(f){const t=Date.parse(f.CapturedAt),n=v=>v==null||v===""||!Number.isFinite(Number(v))?null:Number(v);if(f.PortfolioGroup!=="mine"||f.CurrencyCode!=="USD"||f.IsDeleted||!Number.isFinite(t)||n(f.ReportedValue)==null||typeof f.CheckpointId!=="string")return null;return {id:f.CheckpointId,date:new Date(t).toISOString(),capturedAt:new Date(t).toISOString(),type:f.CheckpointType==="daily"?"daily":f.CheckpointType==="monthly"?"monthly":"manual",dateKey:f.DateKey||dateKey(t),weekKey:f.WeekKey||weekKey(dateKey(t)),monthKey:f.MonthKey,filter:"mine",total:n(f.ReportedValue),reportedValue:n(f.ReportedValue),estimatedValue:n(f.EstimatedValue),marketAdjustment:n(f.MarketAdjustment),cash:n(f.CashValue),estimatedPnl:n(f.UnrealizedPnL),income:n(f.EstimatedAnnualDividends),coveragePercent:n(f.CoveragePercent)}}
function same(a,b){return ts(a)===ts(b)&&Number(val(a))===Number(val(b))&&(a.estimatedValue??null)===(b.estimatedValue??null)}
async function sync(){
 if(!window.marketPortfolioLocalReady||!db)return;
 if(!window.MarketSharePoint?.isConnected()){notice=(state.checkpointPending||[]).length+" checkpoint(s) pending — connect to SharePoint.";refreshTrend();return}
 if(syncRunning){syncAgain=true;return}
 syncRunning=true;const original=state;
 try{await MarketSharePoint.run(async api=>{
  const remote=await api.read(C),map=new Map();for(const row of remote){const f=row.fields||{};if(typeof f.CheckpointId!=="string")continue;if(map.has(f.CheckpointId))throw Error("Duplicate checkpoint ID in SharePoint");map.set(f.CheckpointId,f)}
  if(state!==original)throw Error("Local data restored during checkpoint sync");
  const known=new Set(state.syncedCheckpointIds||[]),initialKnown=new Set(known),pending=new Set(state.checkpointPending||[]),initialPending=new Set(pending),conflicts=[];
  // Manual removals remain local; never re-upload a known remote deletion.
  for(const id of pending){
   const s=state.snapshots.find(x=>x.id===id&&x.filter==="mine");if(!s){pending.delete(id);continue}
   const f=map.get(id);
   if(f?.IsDeleted||(!f&&known.has(id))){pending.delete(id);conflicts.push(id+" deleted remotely");continue}
   if(f){const cloud=fromCloud(f);if(!cloud||!same(s,cloud)){conflicts.push(id+" differs from SharePoint");continue}known.add(id);pending.delete(id);continue}
   await api.insert(C,window.marketCheckpointFields(s));known.add(id);pending.delete(id);map.set(id,window.marketCheckpointFields(s));
   if(state!==original)throw Error("Local data restored during checkpoint upload");
  }
  // Merge missing cloud summaries; no existing local or remote record overwritten.
  let retrieved=0;
  for(const [id,f] of map){const s=fromCloud(f);if(!s)continue;known.add(id);if(!initialKnown.has(id)&&!state.snapshots.some(x=>x.id===id)){state.snapshots.push(s);retrieved++}}
  state.syncedCheckpointIds=[...known];
  state.checkpointPending=[...new Set((state.checkpointPending||[]).filter(id=>(!initialPending.has(id)||pending.has(id))&&state.snapshots.some(x=>x.id===id)))];
  await save();notice=conflicts.length?"Checkpoint sync: "+conflicts.length+" conflict(s); local and cloud retained. Review manual sync.": "SharePoint checkpoint sync complete"+(retrieved?" · "+retrieved+" retrieved":"")+".";
 })}catch(e){notice="Checkpoint sync pending: "+e.message}finally{syncRunning=false;refreshTrend();if(syncAgain){syncAgain=false;void sync()}}
}
const syncPanel=document.createElement("div");syncPanel.className="card";syncPanel.innerHTML='<h2>Automatic checkpoint synchronization</h2><p class="muted">New My Portfolio checkpoint summaries upload when connected. Existing local history can still be uploaded using Manual record synchronization. No account-level details are uploaded.</p><p class="muted" id="cpSyncStatus" role="status">Waiting for local data.</p><button class="btn secondary" type="button" id="cpSyncRetry">Sync checkpoints now</button>';
$("sharepoint-connection")?.append(syncPanel);$("cpSyncRetry").onclick=()=>void sync();
window.marketCheckpointPerformance={dateKey,weekKey,trading,periodData,renderTrend,startRefresh,finishRefresh,mark,sync};
window.addEventListener("market-sp-connected",()=>void sync());
window.addEventListener("market-sp-disconnected",()=>{notice="SharePoint disconnected; new checkpoints saved locally.";refreshTrend()});
window.addEventListener("market-portfolio-restored",()=>void sync());
})();
