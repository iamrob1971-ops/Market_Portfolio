/* Shared monthly income visualization. Uses existing reporting totals; no data fetch or persistence. */
(()=>{
"use strict";
const preferences=new Map(),selected=new Map();
const money=n=>Number(n).toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2});
const add=(p,t,v)=>{const e=document.createElement(t);if(v!=null)e.textContent=v;p.append(e);return e;};
function chartData(months){
 const values=months.map(m=>Number(m.total));
 if(values.some(n=>!Number.isFinite(n)))throw Error("Monthly chart requires finite reported totals");
 const hi=Math.max(0,...values),lo=Math.min(0,...values),span=hi-lo||1;
 return {hi,lo,span,baseline:hi/span,values};
}
function mount(root,{mode,months,table,detail,caption,extra=""}){
 if(!root||!table)return;
 const controls=add(root,"div");controls.className="actions";root.insertBefore(controls,table);
 const tableBtn=add(controls,"button","Table"),chartBtn=add(controls,"button","Chart");
 for(const b of [tableBtn,chartBtn])b.type="button";
 const panel=add(root,"div");root.insertBefore(panel,table.nextSibling);
 const explain=add(panel,"p",caption);explain.className="muted";
 const scroll=add(panel,"div");scroll.style.cssText="overflow-x:auto;padding:4px 0 10px";
 const bars=add(scroll,"div");bars.style.cssText="display:grid;grid-template-columns:repeat("+Math.max(1,months.length)+",minmax(78px,1fr));min-width:"+Math.max(0,months.length*78)+"px;gap:6px;align-items:stretch";
 const data=chartData(months),height=180;
 const buttons=[];
 const breakdown=add(panel,"div");breakdown.style.cssText="border:1px solid rgba(127,127,127,.35);border-radius:8px;padding:12px;margin-top:6px";
 breakdown.setAttribute("aria-live","polite");
 function choose(m){
  selected.set(mode,m.key);
  for(const [b,item] of buttons){const active=item.key===m.key;b.setAttribute("aria-pressed",String(active));b.style.borderColor=active?"#3987d7":"transparent";b.style.background=active?"rgba(57,135,215,.10)":"transparent";}
  breakdown.replaceChildren();add(breakdown,"h3",m.label+" · "+money(m.total));detail(breakdown,m);
 }
 for(const m of months){
  const b=add(bars,"button");b.type="button";b.style.cssText="display:flex;flex-direction:column;align-items:stretch;padding:6px 3px;background:transparent;border:1px solid transparent;border-radius:6px;color:inherit;cursor:pointer;min-width:0;text-align:center";
  b.setAttribute("aria-label",m.label+", "+money(m.total)+". Show income breakdown");b.title=m.label+" · "+money(m.total);
  const amount=add(b,"strong",money(m.total));amount.style.cssText="font-size:11px;white-space:nowrap;font-variant-numeric:tabular-nums";
  const plot=add(b,"span");plot.style.cssText="display:block;position:relative;height:"+height+"px;margin:8px 0";
  const line=add(plot,"span");line.style.cssText="position:absolute;left:0;right:0;top:"+(data.baseline*100)+"%;border-top:1px solid rgba(127,127,127,.55)";
  const fill=add(plot,"span");const fraction=Math.abs(m.total)/data.span;
  fill.style.cssText="position:absolute;left:17%;right:17%;height:"+Math.max(m.total===0?0:1,fraction*height)+"px;top:"+(m.total>=0?data.baseline*height-fraction*height:data.baseline*height)+"px;background:"+(m.total<0?"#ba5151":mode==="projected"?"#4e9b83":"#347bc1")+";border-radius:4px 4px 0 0";
  add(b,"span",m.short).style.fontSize="12px";b.onclick=()=>choose(m);buttons.push([b,m]);
 }
 if(extra)add(panel,"p",extra).className="muted";
 if(months.length)choose(months.find(m=>m.key===selected.get(mode))||[...months].reverse().find(m=>m.total!==0)||months[0]);else add(breakdown,"p","No months available in this selection.");
 function view(chart){preferences.set(mode,chart);panel.hidden=!chart;panel.style.display=chart?"":"none";table.hidden=chart;table.style.display=chart?"none":"";for(const [b,on] of [[tableBtn,!chart],[chartBtn,chart]]){b.className=on?"btn":"btn secondary";b.setAttribute("aria-pressed",String(on));}}
 tableBtn.onclick=()=>view(false);chartBtn.onclick=()=>view(true);view(preferences.get(mode)===true);
}
window.marketMonthlyIncomeChart={mount,chartData};
})();