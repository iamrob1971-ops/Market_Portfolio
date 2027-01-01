// Exercise actual annual UI controller with a minimal DOM mock; no brokerage or SharePoint reads/writes.
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),engine=require("../js/annual-performance");
const read=f=>fs.readFileSync(path.join(__dirname,"..","js",f),"utf8");
function fixture({connected=false,historyLoaded=true}={}){
 const nodes=new Map(),buttons=[],events={},old={id:"old-income"},loads=[];let signIns=0;
 class El{
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.hidden=false;this.attrs={};this.classes=new Set();this.classList={contains:k=>this.classes.has(k),toggle:(k,on)=>on?this.classes.add(k):this.classes.delete(k)};this._text="";this.value="";}
  append(...xs){for(const x of xs){if(x.parent)x.parent.children=x.parent.children.filter(y=>y!==x);x.parent=this;this.children.push(x);if(x.id)nodes.set(x.id,x);}}
  prepend(x){this.append(x);this.children.unshift(this.children.pop());}
  get firstChild(){return this.children[0]||null;}
  set textContent(v){this._text=String(v);this.children=[];}
  get textContent(){return this._text+this.children.map(c=>c.textContent||"").join(" ");}
  replaceChildren(...xs){this.children=[];this._text="";this.append(...xs);}
  setAttribute(k,v){this.attrs[k]=String(v);}
  querySelectorAll(s){return s==="[data-annual-view]"?buttons:[];}
  set innerHTML(s){for(const m of s.matchAll(/id="([^"]+)"/g)){const e=new El("div");e.id=m[1];nodes.set(e.id,e);this.append(e);}for(const m of s.matchAll(/data-annual-view="([^"]+)"[^>]*>([^<]+)</g)){const e=new El("button");e.dataset.annualView=m[1];e.textContent=m[2];buttons.push(e);this.append(e);}}
 }
 class Opt extends El{constructor(text,value){super("option");this.textContent=text;this.value=String(value);}}
 const doc={getElementById:id=>nodes.get(id)||null,createElement:tag=>new El(tag),addEventListener:()=>{}},ctx=vm.createContext({document:doc,window:{},console});
 // The ledger classifier and historical engine initialize without the actual UI.
 vm.runInContext(read("transaction-preview.js"),ctx);vm.runInContext(read("holding-performance.js"),ctx);
 const host=new El("section");host.id="income";host.classes.add("show");nodes.set(host.id,host);const original=new El("div");original.id=old.id;host.append(original);
 const account={id:"a",broker:"Fidelity",name:"Test account",connected:{provider:"snaptrade",providerAccountId:"a",positionCount:1,asOf:"2027-06-30T20:00:00Z"}};
 const state={accounts:[account],holdings:[{id:"holding",accountId:"a",symbol:"XYZ",kind:"security",currency:"USD",quantity:100,basis:1000,value:1500,source:"snaptrade"}],yearEndPositions:{2026:{year:2026,confirmed:true,referenceDate:"2026-12-31",accounts:[["a","Fidelity","Test account",null,2400]],records:[["a","XYZ","security","USD",100,1000,1400,14,1,"2026-12-31T21:00:00Z","test","a"],["a","SOLD","security","USD",100,800,1000,10,1,"2026-12-31T21:00:00Z","test","b"]]}}};
 const rows=[{key:"sale",broker:"fidelity",accountId:"a",symbol:"SOLD",date:"2027-02-01",type:"SELL",category:"SELL",currency:"USD",amount:1200,includeInReporting:true,raw:{quantity:100,price:12}},{key:"div",broker:"fidelity",accountId:"a",symbol:"XYZ",date:"2027-02-01",category:"DIVIDEND",type:"DIVIDEND",currency:"USD",amount:50,includeInReporting:true,raw:{}}];
 class FixedDate extends Date{constructor(...args){super(...(args.length?args:["2027-06-30T20:00:00Z"]));}}
 Object.assign(ctx,{state,Date:FixedDate,filter:"mine",Option:Opt,accounts:()=>state.accounts,basisUSD:h=>h.basis,estimatedValue:h=>h.value,label:a=>a.broker+" · "+a.name,money:v=>"$"+v.toFixed(2),pct:v=>v.toFixed(2)+"%",num:v=>String(v),esc:v=>String(v).replace(/"/g,"&quot;"),toast:()=>{}});
 const connect=new El("button");connect.id="marketSpConnect";connect.onclick=async()=>{signIns++;connected=true;events["market-sp-connected"]?.();};nodes.set(connect.id,connect);
 Object.assign(ctx.window,{marketAnnualEngine:engine,marketPortfolioLocalReady:true,marketYearEnd:{valid:()=>true},marketConfigSync:{yearEndConflict:()=>false},marketDashboardIncome:{performanceRows:()=>historyLoaded?rows:null,loadArchive:async(force=false)=>{loads.push(force);historyLoaded=true;},performanceInfo:()=>({loadedAt:"2027-06-30T20:00:00Z"})},MarketSharePoint:{isConnected:()=>connected},addEventListener:(n,f)=>events[n]=f});
 vm.runInContext(read("annual-performance-ui.js"),ctx);
 return {state,nodes,buttons,loads,signIns:()=>signIns,disconnect:()=>{connected=false;events["market-sp-disconnected"]?.();},api:ctx.window.marketAnnualPerformance,get:id=>nodes.get(id),click:v=>buttons.find(b=>b.dataset.annualView===v).onclick(),txt:()=>nodes.get("annual-output").textContent};
}
test("summary, realized closed positions, shared filters, existing income view, privacy and columns",()=>{
 const f=fixture();
 assert.match(f.txt(),/\$350\.00/);assert.match(f.txt(),/\$400\.00/);
 f.click("realized");assert.match(f.txt(),/SOLD/);assert.match(f.txt(),/\$400\.00/);assert.match(f.txt(),/Closed \/ flat/);
 f.get("annual-security").onchange({target:{value:JSON.stringify(["XYZ","USD"])}});assert.doesNotMatch(f.txt(),/SOLD/);assert.match(f.txt(),/No recorded sales/);
 f.get("annual-security").onchange({target:{value:""}});assert.match(f.txt(),/SOLD/);
 f.click("income");assert.equal(f.get("annual-existing-income").hidden,false);assert.equal(f.get("old-income").parent.id,"annual-existing-income");
 f.click("summary");assert.equal(f.get("annual-existing-income").hidden,true);
 f.state.dashboardPrivacyHidden=true;f.api.beginRender();f.api.draw();assert.doesNotMatch(f.txt(),/\$350\.00/);assert.match(f.txt(),/\*\*\*\*/);
 f.state.dashboardPrivacyHidden=false;
 const r=f.api.report();const map=f.api.positionResults(f.state.holdings,r);assert.equal(f.api.metric(map.get("holding"),"economicYtd"),150);assert.equal(f.api.metric(map.get("holding"),"realizedYtd"),0);
 const g={ticker:"XYZ",currency:"USD",representative:f.state.holdings[0]};assert.equal(f.api.metric(f.api.combined(g,f.state.accounts,r),"economicYtd"),150);
});

test("annual refresh uses the real SharePoint API and never reauthenticates an active session",()=>{
 const f=fixture({connected:true,historyLoaded:false});
 assert.deepEqual(f.loads,[false]);assert.equal(f.get("annual-connect").hidden,true);assert.equal(f.get("annual-refresh").hidden,false);
 assert.match(f.get("annual-status").textContent,/Microsoft SharePoint connected/);
 f.get("annual-refresh").onclick();assert.deepEqual(f.loads,[false,true]);assert.equal(f.signIns(),0);
 f.disconnect();assert.equal(f.get("annual-connect").hidden,false);assert.equal(f.get("annual-refresh").hidden,true);
});
test("disconnected annual view reuses existing Microsoft sign-in and loads history after connection",async()=>{
 const f=fixture({historyLoaded:false});assert.deepEqual(f.loads,[]);assert.equal(f.get("annual-connect").hidden,false);
 await f.get("annual-connect").onclick();assert.equal(f.signIns(),1);assert.deepEqual(f.loads,[false]);assert.equal(f.get("annual-connect").hidden,true);assert.equal(f.get("annual-refresh").hidden,false);
 f.get("annual-refresh").onclick();assert.deepEqual(f.loads,[false,true]);
});
