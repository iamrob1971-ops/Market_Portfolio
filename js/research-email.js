/* Research email: reviewed direct send or Outlook draft; no automatic sending. */
(()=>{
"use strict";
const STORAGE="mpResearchEmailRecipientsV1";
const escape=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function recipients(raw){
 const values=[...new Set(String(raw).split(/[;,\n]+/).map(x=>x.trim().toLowerCase()).filter(Boolean))];
 if(!values.length||values.length>20||values.some(x=>x.length>254||!/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(x)))throw Error("Enter 1–20 valid email addresses separated by commas or semicolons.");
 return values;
}
function outlookLink(raw){try{const u=new URL(raw);return u.protocol==="https:"&&["outlook.office.com","outlook.office365.com","outlook.live.com","outlook.cloud.microsoft"].includes(u.hostname)?u.href:"";}catch{return "";}}
function saved(){try{return JSON.parse(localStorage.getItem(STORAGE)||"[]").filter(x=>typeof x==="string").slice(0,30)}catch{return []}}
function positionHtml(position){
 if(!position)return "";
 const format=(v,currency=false)=>v==null||!Number.isFinite(v)?"Unavailable":v.toLocaleString("en-US",currency?{style:"currency",currency:"USD"}:{maximumFractionDigits:6});
 const cell=(label,v)=>'<td style="padding:8px 12px;border:1px solid #cbd5e1"><div style="font-size:12px;color:#475569">'+label+'</div><strong>'+escape(v)+'</strong></td>';
 return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;background-color:#f1f5f9"><tr><td colspan="3" style="padding:10px 12px;font-weight:bold;color:#193c5c">My Position — '+escape(position.symbol)+'</td></tr><tr>'+cell("Shares",format(position.shares))+cell("Total cost basis (USD)",format(position.costBasis,true))+cell("Market value (USD)",format(position.marketValue,true))+'</tr><tr><td colspan="3" style="padding:8px 12px;font-size:12px;color:#475569">My Portfolio · all personal reporting accounts · latest locally saved brokerage values, not a live quote.</td></tr></table>';
}
function buildHtml(notes,heading,body,render,position=null){
 const cleanNotes=String(notes||"").trim(),title=String(heading||"").trim()||"Investment research";
 const section=cleanNotes?'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:18px"><tr><td bgcolor="#eaf3fc" style="background-color:#eaf3fc;border-left:4px solid #397ab5;padding:14px 16px;color:#233d57"><div style="font-weight:bold;color:#1e4e80;margin-bottom:8px">Email Notes</div><div>'+escape(cleanNotes).replace(/\r\n|\r|\n/g,"<br>")+'</div></td></tr></table>':"";
 const content=render(body).replace(/<table>/g,'<table style="border-collapse:collapse;width:100%">').replace(/<th>/g,'<th style="border:1px solid #bbb;padding:6px;text-align:left;background:#eee">').replace(/<td>/g,'<td style="border:1px solid #bbb;padding:6px">');
 return '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#222">'+section+'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td bgcolor="#193c5c" style="background-color:#193c5c;color:#ffffff;font-size:17px;font-weight:bold;padding:12px 16px">'+escape(title)+'</td></tr></table>'+positionHtml(position)+'<div style="padding:8px 0">'+content+'</div><div style="border-top:1px solid #dbe2ea;padding-top:10px;color:#64748b;font-size:12px">Shared from Market Portfolio · Investment Research Center</div></div>';
}
function open(opts){
 const mail=window.MarketMail;if(!mail){alert("Email module unavailable; refresh the application.");return;}
 const account=mail.account();if(!account){alert("Connect to Microsoft in the SharePoint tab before sharing research.");return;}
 const render=opts.render; if(typeof render!=="function")return;
 const entries=(opts.entries||[]).map(x=>({...x})),history=(opts.history||[]).map(x=>({...x}));
 const d=document.createElement("dialog");d.className="ai-edit-dialog";
 d.innerHTML='<h3>Share investment research</h3><p data-account class="ai-note"></p><label>To <input data-to autocomplete="off" placeholder="Email addresses, separated by semicolons"></label><div class="ai-actions"><select data-saved aria-label="Saved recipients"><option value="">Saved recipients on this device</option></select><button type="button" data-forget>Forget selected</button></div><label><input type="checkbox" data-remember style="width:auto"> Remember these recipients on this device</label><label>Subject<input data-subject maxlength="255"></label><label>Personal email notes (optional)<textarea data-notes rows="4" maxlength="12000" style="width:100%;background:#eaf3fc;color:#233d57;border:1px solid #a8c6e4" placeholder="Add your personal message here. Not saved to research history."></textarea></label><label>Research section heading<input data-heading maxlength="255"></label><label data-position-row hidden><input type="checkbox" data-position style="width:auto"> Include My Position (shares, total cost basis, market value)</label><div data-position-preview hidden style="margin:4px 0"></div><details><summary>Content options and research editor</summary><label><input type="checkbox" data-sources checked style="width:auto"> Include separate source references</label><label data-history-row><input type="checkbox" data-history style="width:auto"> Include previous research revisions</label><label data-private-row><input type="checkbox" data-private style="width:auto"> Include entries flagged as private / position context</label><p class="ai-note">No holdings or account data is attached automatically. Research text may itself contain private figures or links. Review and edit the exact content below. Inline source links remain in the text.</p><label>Email content (Markdown; editable)<textarea data-body rows="12" style="width:100%"></textarea></label></details><details><summary>Formatted email preview</summary><div data-preview class="ai-rich" style="max-height:36vh;overflow:auto;border:1px solid #aab7c5;padding:10px"></div></details><label><input type="checkbox" data-review style="width:auto"> I reviewed the recipients and exact content, including any private information.</label><p class="ai-note">Direct sending uses Mail.Send; draft creation uses Mail.ReadWrite. Each permission is requested only for its selected action. Review before sending. Personal email notes are not saved to SharePoint.</p><div data-status role="status" aria-live="polite" tabindex="-1"></div><div class="ai-actions"><button type="button" class="btn" data-send disabled>Send email</button><button type="button" data-create disabled>Create Outlook draft</button><a data-link hidden target="_blank" rel="noopener noreferrer">Open Outlook draft</a><button type="button" data-close>Cancel</button></div>';
 document.body.append(d);const q=k=>d.querySelector("[data-"+k+"]"),status=m=>q("status").textContent=m;
 q("account").textContent="From: "+account; q("subject").value=String(opts.subject||"Investment research").slice(0,255);q("heading").value=String(opts.heading||q("subject").value.replace(/\s*—\s*\d{4}-\d{2}-\d{2}$/,"").replace(/Investment research/i,"Investment Research Summary")).slice(0,255);
 q("history-row").hidden=!history.length; q("private-row").hidden=![...entries,...history].some(x=>x.private);
 let busy=false,created=false,generated="";
 const position=typeof opts.position==="function"?opts.position():null;
 q("position-row").hidden=!position;
 const controls=()=>{q("create").disabled=q("send").disabled=busy||created||!q("review").checked;q("close").disabled=busy;for(const field of d.querySelectorAll("input,textarea,select,[data-forget]"))field.disabled=busy||created;};
 function refreshRecipients(){const select=q("saved");select.replaceChildren(new Option("Saved recipients on this device",""));for(const v of saved())select.add(new Option(v,v));}
 refreshRecipients();q("saved").onchange=()=>{if(q("saved").value){q("to").value=[q("to").value.trim(),q("saved").value].filter(Boolean).join("; ");q("review").checked=false;controls();}};
 q("forget").onclick=()=>{if(!q("saved").value)return;try{localStorage.setItem(STORAGE,JSON.stringify(saved().filter(x=>x!==q("saved").value)));refreshRecipients();}catch{status("Could not update saved recipients.");}};
 function preview(){const included=q("position").checked?position:null;q("position-preview").hidden=!included;q("position-preview").innerHTML=positionHtml(included);q("preview").innerHTML=buildHtml(q("notes").value,q("heading").value,q("body").value,render,included);q("review").checked=false;controls();}
 function rebuild(){const selected=[...entries,...(q("history").checked?history:[])].filter(x=>!x.private||q("private").checked);generated=selected.map(x=>[x.label?"## "+String(x.label).replace(/[\r\n]+/g," "):"",x.content||"",q("sources").checked&&x.source?"### Sources / references\n"+x.source:""].filter(Boolean).join("\n\n")).join("\n\n---\n\n");q("body").value=generated;preview();}
 for(const name of ["sources","history","private"])q(name).onchange=()=>{if(q("body").value!==generated&&!confirm("Replace your edited email text with the selected research?")){q(name).checked=!q(name).checked;return;}rebuild();};
 q("position").onchange=preview;q("body").oninput=q("notes").oninput=q("heading").oninput=preview;for(const name of ["to","subject"])q(name).oninput=()=>{q("review").checked=false;controls();};q("review").onchange=controls;
 async function deliver(mode){
  if(busy||created||!q("review").checked)return;
  let to,subject,html;try{to=recipients(q("to").value);subject=q("subject").value.trim();if(!subject||!q("body").value.trim())throw Error("Enter a subject and research content.");html=buildHtml(q("notes").value,q("heading").value,q("body").value,render,q("position").checked?position:null);if(html.length>1000000)throw Error("Email is too large; shorten the selected research.");}catch(e){status(e.message);return;}
  if(mode==="send"&&!confirm("Send this email directly from "+account+" to:\n\n"+to.join("\n")+"\n\nSubject: "+subject+(q("position").checked?"\n\nIncludes your private position summary.":"")+"\n\nThis will send the reviewed message immediately."))return;
  busy=true;controls();status("Checking Microsoft "+(mode==="send"?"send":"draft")+" permission…");
  try{
   // Silent consent first; popup only on this explicitly requested mail action.
   try{await mail.authorize(false,mode);}catch(e){status("Microsoft authorization required. Approve the requested permission to continue.");await mail.authorize(true,mode);}
   status(mode==="send"?"Submitting email to Microsoft…":"Creating an unsent Outlook draft…");
   const result=await mail[mode](subject,to,html,account);
   created=true;q("close").textContent="Close";q("link").hidden=false;
   if(mode==="send"){q("link").href="https://outlook.office.com/mail/sentitems";q("link").textContent="Open Sent Items";status("Microsoft accepted the email for sending. A copy is requested in Sent Items; final delivery is not guaranteed.");}
   else{const url=outlookLink(result.webLink);q("link").href=url||"https://outlook.office.com/mail/drafts";q("link").textContent=url?"Open Outlook draft":"Open Outlook Drafts";status("Draft created successfully. Nothing has been sent.");}
   if(q("remember").checked){try{localStorage.setItem(STORAGE,JSON.stringify([...new Set([...saved(),...to])].slice(0,30)));}catch{status((mode==="send"?"Email accepted for sending":"Draft created")+"; recipients could not be remembered on this device.");}}
  }catch(e){status(e.message);q("status").scrollIntoView({block:"nearest"});}finally{busy=false;controls();}
  if(created){
   const box=q("status"),message=box.textContent;
   box.style.cssText="background:#e8f5ec;border:1px solid #a6d5b1;border-left:4px solid #21854c;border-radius:6px;padding:14px;margin:12px 0;color:#14532d";
   box.replaceChildren();const heading=document.createElement("strong");heading.textContent=mode==="send"?"✓ Email submitted successfully":"✓ Outlook draft created";const detail=document.createElement("p");detail.textContent=message;detail.style.margin="6px 0";const summary=document.createElement("p");summary.textContent="To: "+to.join("; ")+" · Subject: "+subject;summary.style.margin="6px 0 0";box.append(heading,detail,summary);box.scrollIntoView({block:"nearest"});box.focus({preventScroll:true});
   // A native acknowledgement stays visible even when the composer is scrolled.
   alert(mode==="send"?"Email submitted successfully. Microsoft accepted it for sending.\n\nTo: "+to.join("; ")+"\nSubject: "+subject:"Outlook draft created successfully. Nothing has been sent.");
  }
 }
 q("send").onclick=()=>deliver("send");q("create").onclick=()=>deliver("draft");
 q("close").onclick=()=>{if(!busy)d.close();};d.addEventListener("cancel",e=>{if(busy)e.preventDefault();});d.addEventListener("close",()=>d.remove());
 rebuild();d.showModal();controls();
}
window.marketResearchEmail={open};
})();