// Run with node --test tests/portfolio-research-context.test.js.
// Synthetic accounts only; exercise the actual dashboard math and both export entry points.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.join(__dirname,"..");
const index=fs.readFileSync(path.join(root,"index.html"),"utf8");
const ai=fs.readFileSync(path.join(root,"js/ai-research.js"),"utf8");
const builder=fs.readFileSync(path.join(root,"js/portfolio-research-context.js"),"utf8");
function section(src,start,end){
 const a=src.indexOf(start),b=src.indexOf(end,a+start.length);
 assert.ok(a>=0&&b>a,"Missing application source section: "+start);
 return src.slice(a,b);
}
const when="2026-12-29T15:00:00Z";
function fixture(){
 const accs=[
  {id:"private-ira-id",name:"Traditional IRA • 1234",broker:"Fidelity",type:"Traditional IRA",ownerId:"owner-private",connected:{provider:"snaptrade",reportedEquity:950,reportedCash:500,reconstructedPositionValue:1050,positionsAsOf:when,asOf:when,syncedAt:when,providerAccountId:"SECRET-PROVIDER-ID",maskedAccountNumber:"999999999"}},
  {id:"private-tax-id",name:"Joint Brokerage - 5678",broker:"Fidelity",type:"J",ownerId:"owner-private",connected:{provider:"snaptrade",reportedEquity:210,reportedCash:10,syncedAt:when}},
  {id:"private-roth-id",name:"Roth Cash",broker:"Schwab",type:"ROTH",ownerId:"owner-private",connected:{provider:"schwab",reportedEquity:100,reportedCash:100,syncedAt:when}},
  {id:"private-child-id",name:"Child Custodial",broker:"Fidelity",type:"Custodial",ownerId:"owner-child",connected:{provider:"snaptrade",reportedEquity:300,reportedCash:300}},
  {id:"private-unknown-id",name:"Unverified",broker:"IBKR",type:"Other",ownerId:"owner-private",connected:{provider:"snaptrade",reportedEquity:null,reportedCash:null,providerDataMayBeCached:true}},
  {id:"private-manual-id",name:"Manual savings",broker:"Manual",type:"Brokerage",ownerId:"owner-private"}
 ];
 const hs=[
  {id:"h1",accountId:accs[0].id,symbol:"ABC",quantity:10,price:60,marketValue:600,basis:500,kind:"security",currency:"USD",quoteAsOf:when},
  {id:"h2",accountId:accs[0].id,symbol:"MMF",quantity:500,price:1,marketValue:500,basis:500,kind:"money",currency:"USD"},
  {id:"h3",accountId:accs[0].id,symbol:"ABC270101P00060000",quantity:-1,price:.5,marketValue:-50,basis:-75,kind:"option",currency:"USD",option:{underlying:"ABC",right:"Put",expiration:"2027-01-01",strike:60,multiplier:100}},
  {id:"h4",accountId:accs[1].id,symbol:"ABC",quantity:2,price:100,marketValue:200,basis:150,kind:"security",currency:"USD"},
  {id:"h5",accountId:accs[3].id,symbol:"PRIVATE_CHILD_TICKER",quantity:3,price:100,basis:250,kind:"security",currency:"USD"},
  {id:"h6",accountId:accs[4].id,symbol:"COSH",quantity:5,price:100,basis:null,marketValue:500,kind:"security",currency:"NOK",fx:{currency:"NOK",usdPerUnit:.1},source:"supplemental"}
 ];
 const controls={aiCoverage:{value:"all"},dashboardAccountFilter:{value:""}};
 const context=vm.createContext({window:{},state:{owners:[{id:"owner-private",name:"Primary",primary:true},{id:"owner-child",name:"Kids",primary:false}],accounts:accs,holdings:hs,cash:[{accountId:accs[5].id,amount:125}],dividends:[],pendingAdjustments:[],marketQuotes:{}},filter:"mine",dashboardBroker:"",current:{topicType:"portfolio",topicKey:"MY_PORTFOLIO"},document:{getElementById:id=>controls[id]},$:id=>controls[id]});
 vm.runInContext(section(index,"const allAccounts=()=>","function holdingAmount(")+section(index,"function marketQuoteAgeOK(","function selectOptions(")+section(index,"function dashboardBrokerKey(","\n"),context);
 vm.runInContext(builder,context);
 vm.runInContext(section(ai,'const BROKER_PREFIX=',"function researchTopicLabel(")+section(ai,"function brokerHoldingsContext(","window.marketBrokerNoteStatus")+section(ai,"function scopedAccounts(","function researchContext(")+section(ai,"function externalPositionContext(","function externalResearchMessages("),context);
 return {context,accs,controls};
}
function parse(txt){
 const [overview,positions]=txt.split("### Account overview\n")[1].split("### Account-linked holdings\n");
 return {accounts:JSON.parse(overview.slice(overview.indexOf("\n[")+1)),positions:JSON.parse(positions)};
}
test("fixed brokerage includes configured labels, account type, owner, correct cash, signed options, and no other owner",()=>{
 const {context}=fixture();
 const txt=vm.runInContext('brokerHoldingsContext({owner:"mine",broker:"fidelity"})',context);
 const {accounts,positions}=parse(txt);
 assert.equal(accounts.length,2);
 const ira=accounts.find(x=>x.accountType==="Traditional IRA"),tax=accounts.find(x=>x.accountType==="J");
 assert.equal(ira.accountLabel,"Traditional IRA • 1234");
 assert.equal(ira.ownerGroup,"Primary");
 assert.equal(ira.accountValueUSD,950);
 assert.equal(ira.estimatedAvailableCashUSD,400);
 assert.equal(ira.positionsAsOf,when);
 assert.equal(ira.weightOfAccountScopePct,81.9);
 assert.equal(tax.classification,"Unclassified — verify original account type");
 assert.equal(positions.filter(x=>x.ticker==="ABC").length,2);
 assert.equal(positions.find(x=>x.ticker==="MMF").marketValueUSD,400);
 const opt=positions.find(x=>x.instrumentType==="Option");
 assert.equal(opt.quantity,-1);
 assert.equal(opt.quantityUnit,"contracts");
 assert.equal(opt.option.contractMultiplier,100);
 assert.equal(opt.marketValueUSD,-50);
 assert.equal(opt.unrealizedPnLUSD,25);
 for(const secret of ["private-ira-id","SECRET-PROVIDER-ID","999999999","owner-private","Child Custodial","PRIVATE_CHILD_TICKER","Roth Cash"])assert.ok(!txt.includes(secret),secret);
});
test("all brokerages includes cash-only accounts, manual cash, cached and unknown metadata, native FX",()=>{
 const {context}=fixture();
 const txt=vm.runInContext('externalPositionContext()',context);
 const {accounts,positions}=parse(txt);
 assert.equal(accounts.length,5);
 const roth=accounts.find(x=>x.accountLabel==="Roth Cash");
 assert.equal(roth.includedPositionCount,0);
 assert.equal(roth.estimatedAvailableCashUSD,100);
 assert.equal(roth.classification,"Roth IRA");
 const unknown=accounts.find(x=>x.accountLabel==="Unverified");
 assert.equal(unknown.accountValueUSD,null);
 assert.equal(unknown.estimatedAvailableCashUSD,null);
 assert.equal(unknown.cashEstimatePartial,true);
 assert.equal(unknown.providerDataMayBeCached,true);
 assert.ok(accounts.every(x=>x.weightOfAccountScopePct===null));
 assert.equal(accounts.find(x=>x.accountLabel==="Manual savings").accountValueUSD,125);
 const foreign=positions.find(x=>x.ticker==="COSH");
 assert.equal(foreign.currency,"NOK");
 assert.equal(foreign.price,100);
 assert.equal(foreign.marketValueUSD,50);
 assert.equal(foreign.basisUSD,null);
 assert.equal(foreign.supplemental,true);
 assert.ok(!txt.includes("Child Custodial"));
});
test("external portfolio follows dashboard account selection unless scope fixed",()=>{
 const {context,controls,accs}=fixture();
 controls.aiCoverage.value="dashboard";controls.dashboardAccountFilter.value=accs[1].id;context.dashboardBroker="fidelity";
 let out=parse(vm.runInContext("externalPositionContext()",context));
 assert.deepEqual(out.accounts.map(a=>a.accountLabel),["Joint Brokerage - 5678"]);
 context.current={topicType:"portfolio",topicKey:"BROKER_SCOPE:mine:fidelity"};
 out=parse(vm.runInContext("externalPositionContext()",context));
 assert.equal(out.accounts.length,2);
 context.current={topicType:"portfolio",topicKey:"BROKER_SCOPE:all:fidelity"};
 out=parse(vm.runInContext("externalPositionContext()",context));
 assert.equal(out.accounts.length,3);
});
test("security-only and market-only export remain unchanged in their privacy scope",()=>{
 const {context}=fixture();
 context.current={topicType:"security",topicKey:"ABC"};
 const txt=vm.runInContext("externalPositionContext()",context);
 assert.ok(txt.includes("Selected security across selected-owner accounts"));
 assert.ok(!txt.includes("Traditional IRA"));
 assert.ok(!txt.includes("Account overview"));
 context.current={topicType:"market",topicKey:"GENERAL"};
 assert.equal(vm.runInContext("externalPositionContext()",context),"");
});
test("both launch paths still gate private context behind opt-in and public direct requests remain public",()=>{
 assert.ok(ai.includes('if(includeHoldings)holdingsContext=brokerHoldingsContext(fixed)'));
 assert.ok(ai.includes('const context=$("aiIncludePositions").checked?externalPositionContext():""'));
 assert.ok(ai.includes('No private holdings data attached.'));
 assert.ok(index.indexOf("js/portfolio-research-context.js?v=")<index.indexOf("js/ai-research.js?v="));
});
