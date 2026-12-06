/* Research email: explicit, reviewed Outlook drafts only. No send operation. */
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
function open(opts){
 const mail=window.MarketMail;if(!mail){alert("Email module unavailable; refresh the application.");return;}
 const account=mail.account();if(!account){alert("Connect to Microsoft in the SharePoint tab before sharing research.");return;}
 const render=opts.render; if(typeof render!=="function")return;
 const entries=(opts.entries||[]).map(x=>({...x})),history=(opts.history||[]).map(x=>({...x}));
 const d=document.createElement("dialog");d.className="ai-edit-dialog";
 d.innerHTML='<h3>Share investment research</h3><p data-account class="ai-note"></p><label>To <input data-to autocomplete="off" placeholder="Email addresses, separated by semicolons"></label><div class="ai-actions"><select data-saved aria-label="Saved recipients"><option value="">Saved recipients on this device</option></select><button type="button" data-forget>Forget selected</button></div><label><input type="checkbox" data-remember style="width:auto"> Remember these recipients on this device</label><label>Subject<input data-subject maxlength="255"></label><label><input type="checkbox" data-sources checked style="width:auto"> Include separate source references</label><label data-history-row><input type="checkbox" data-history style="width:auto"> Include previous research revisions</label><label data-private-row><input type="checkbox" data-private style="width:auto"> Include entries flagged as private / position context</label><p class="ai-note">No holdings or account data is attached automatically. Research text may itself contain private figures or links. Review and edit the exact content below. Inline source links remain in the text.</p><label>Email content (Markdown; editable)<textarea data-body rows="12" style="width:100%"></textarea></label><details open><summary>Formatted email preview</summary><div data-preview class="ai-rich" style="max-height:36vh;overflow:auto;border:1px solid #aab7c5;padding:10px"></div></details><label><input type="checkbox" data-review style="width:auto"> I reviewed the recipients and exact content, including any private information.</label><p class="ai-note">Microsoft Mail.ReadWrite permission permits reading and modifying mailbox content; this application uses it only to create drafts. No Mail.Send permission is requested.</p><p data-status role="status" aria-live="polite"></p><div class="ai-actions"><button type="button" data-connect>Authorize Outlook drafts</button><button type="button" data-create disabled>Create Outlook draft</button><a data-link hidden target="_blank" rel="noopener noreferrer">Open Outlook draft</a><button type="button" data-close>Cancel</button></div>';
 document.body.append(d);const q=k=>d.querySelector("[data-"+k+"]"),status=m=>q("status").textContent=m;
 q("account").textContent="Draft mailbox: "+account; q("subject").value=String(opts.subject||"Investment research").slice(0,255);
 q("history-row").hidden=!history.length; q("private-row").hidden=![...entries,...history].some(x=>x.private);
 let ready=false,busy=false,created=false,generated="";
 const controls=()=>{q("create").disabled=!ready||busy||created||!q("review").checked;q("connect").disabled=busy||created;q("close").disabled=busy;};
 function refreshRecipients(){const select=q("saved");select.replaceChildren(new Option("Saved recipients on this device",""));for(const v of saved())select.add(new Option(v,v));}
 refreshRecipients();q("saved").onchange=()=>{if(q("saved").value){q("to").value=[q("to").value.trim(),q("saved").value].filter(Boolean).join("; ");q("review").checked=false;controls();}};
 q("forget").onclick=()=>{if(!q("saved").value)return;try{localStorage.setItem(STORAGE,JSON.stringify(saved().filter(x=>x!==q("saved").value)));refreshRecipients();}catch{status("Could not update saved recipients.");}};
 function preview(){q("preview").innerHTML=render(q("body").value);q("review").checked=false;controls();}
 function rebuild(){const selected=[...entries,...(q("history").checked?history:[])].filter(x=>!x.private||q("private").checked);generated=selected.map(x=>[x.label?"## "+String(x.label).replace(/[\r\n]+/g," "):"",x.content||"",q("sources").checked&&x.source?"### Sources / references\n"+x.source:""].filter(Boolean).join("\n\n")).join("\n\n---\n\n");q("body").value=generated;preview();}
 for(const name of ["sources","history","private"])q(name).onchange=()=>{if(q("body").value!==generated&&!confirm("Replace your edited email text with the selected research?")){q(name).checked=!q(name).checked;return;}rebuild();};
 q("body").oninput=preview;for(const name of ["to","subject"])q(name).oninput=()=>{q("review").checked=false;controls();};q("review").onchange=controls;
 q("connect").onclick=async()=>{if(busy||created)return;busy=true;controls();status("Authorizing Outlook drafts…");try{await mail.authorize(true);ready=true;status("Outlook draft access authorized.");}catch(e){status("Authorization failed: "+e.message);}finally{busy=false;controls();}};
 q("create").onclick=async()=>{
  if(!ready||busy||created||!q("review").checked)return;
  let to,subject,html;try{to=recipients(q("to").value);subject=q("subject").value.trim();if(!subject||!q("body").value.trim())throw Error("Enter a subject and email content.");html='<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#222">'+render(q("body").value).replace(/<table>/g,'<table style="border-collapse:collapse;width:100%">').replace(/<th>/g,'<th style="border:1px solid #bbb;padding:6px;text-align:left;background:#eee">').replace(/<td>/g,'<td style="border:1px solid #bbb;padding:6px">')+'</div>';if(html.length>1000000)throw Error("Email is too large; shorten the selected research.");}catch(e){status(e.message);return;}
  busy=true;controls();status("Creating an unsent Outlook draft…");try{const result=await mail.draft(subject,to,html,account);created=true;const url=outlookLink(result.webLink);q("link").href=url||"https://outlook.office.com/mail/drafts";q("link").textContent=url?"Open Outlook draft":"Open Outlook Drafts";q("link").hidden=false;q("close").textContent="Close";status("Draft created successfully. Nothing has been sent. Review and send manually in Outlook.");if(q("remember").checked){try{localStorage.setItem(STORAGE,JSON.stringify([...new Set([...saved(),...to])].slice(0,30)));}catch{status("Draft created; recipients could not be remembered on this device.");}}}catch(e){status(e.message+" If needed, authorize again; check Drafts before retrying.");}finally{busy=false;controls();}
 };
 q("close").onclick=()=>{if(!busy)d.close();};d.addEventListener("cancel",e=>{if(busy)e.preventDefault();});d.addEventListener("close",()=>d.remove());
 rebuild();d.showModal();busy=true;controls();status("Checking Outlook draft permission…");mail.authorize(false).then(()=>{ready=true;status("Outlook draft access ready.");}).catch(()=>status("Select Authorize Outlook drafts to grant or renew mail permission.")).finally(()=>{busy=false;controls();});
}
window.marketResearchEmail={open};
})();