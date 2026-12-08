/* Shared research editor. Markdown remains the canonical stored representation.
   Imported HTML is converted to text/Markdown in an inert template, never executed. */
(()=>{
"use strict";
const drop=new Set(["SCRIPT","STYLE","IFRAME","OBJECT","EMBED","SVG","MATH","FORM","INPUT","BUTTON","TEXTAREA","SELECT","VIDEO","AUDIO","IMG","LINK","META","BASE","NOSCRIPT","TEMPLATE"]);
const safeURL=s=>{try{const u=new URL(s);return /^(https?):$/.test(u.protocol)?u.href:"";}catch{return ""}};
function htmlToMarkdown(html){
 const template=document.createElement("template");template.innerHTML=String(html);
 const root=template.content.querySelector("main#report")||template.content.querySelector("main")||template.content.querySelector("article")||template.content;
 const escapeText=s=>String(s).replace(/\\/g,"\\\\").replace(/([*_\x60\[\]])/g,"\\$1");
 const children=n=>Array.from(n.childNodes).map(convert).join("");
 function convert(n){
  if(n.nodeType===3)return escapeText(n.textContent.replace(/\u00a0/g," "));
  if(n.nodeType!==1)return "";
  const tag=n.tagName.toUpperCase();if(drop.has(tag)||n.hasAttribute("hidden")||n.getAttribute("aria-hidden")==="true")return "";
  if(tag==="BR")return "\n";if(tag==="HR")return "\n\n---\n\n";
  if(tag==="TABLE"){
   const rows=Array.from(n.rows).map(r=>Array.from(r.cells).map(c=>children(c).trim().replace(/\s*\n\s*/g," ").replace(/\|/g,"\\|")));
   if(!rows.length)return "";
   // Keep all cells in their original order. Spans use empty continuation cells.
   const grid=[];for(let i=0;i<n.rows.length;i++){grid[i]??=[];let col=0;for(const cell of Array.from(n.rows[i].cells)){while(grid[i][col]!==undefined)col++;const w=Math.min(100,Math.max(1,cell.colSpan||1)),hh=Math.min(100,Math.max(1,cell.rowSpan||1));grid[i][col]=children(cell).trim().replace(/\s*\n\s*/g," ").replace(/\|/g,"\\|");for(let y=i;y<Math.min(n.rows.length,i+hh);y++){grid[y]??=[];for(let x=col;x<col+w;x++)if(y!==i||x!==col)grid[y][x]="";}col+=w;}}
   const width=Math.max(...grid.map(r=>r.length));const line=r=>"| "+Array.from({length:width},(_,i)=>r[i]??"").join(" | ")+" |";
   return "\n\n"+[line(grid[0]),line(Array(width).fill("---")),...grid.slice(1).map(line)].join("\n")+"\n\n";
  }
  const t=children(n);
  if(/^H[1-6]$/.test(tag))return "\n\n"+"#".repeat(Number(tag[1]))+" "+t.trim()+"\n\n";
  if(tag==="B"||tag==="STRONG")return t.trim()?"**"+t.trim()+"**":"";
  if(tag==="I"||tag==="EM")return t.trim()?"*"+t.trim()+"*":"";
  if(tag==="A"){const url=safeURL(n.getAttribute("href"));return url?"["+t.trim()+"]("+url.replace(/\)/g,"%29")+")":t;}
  if(tag==="LI")return (n.parentElement?.tagName==="OL"?String(Array.from(n.parentElement.children).indexOf(n)+1)+". ":"- ")+t.trim().replace(/\n+/g," ")+"\n";
  if(tag==="UL"||tag==="OL")return "\n\n"+t.trim()+"\n\n";
  if(["P","DIV","SECTION","ARTICLE","MAIN","BLOCKQUOTE","PRE"].includes(tag))return "\n\n"+t.trim()+"\n\n";
  return t;
 }
 return children(root).replace(/\r/g,"").replace(/[ \t]+\n/g,"\n").replace(/\n{3,}/g,"\n\n").trim();
}
function unwrap(raw){let s=String(raw??"").replace(/\r\n/g,"\n").trim();const fence=s.match(/^~~~(?:markdown|md)?[ \t]*\n([\s\S]*?)\n~~~$/i)||s.match(/^\x60{3}(?:markdown|md)?[ \t]*\n([\s\S]*?)\n\x60{3}$/i);return fence?fence[1].trim():s;}
function looksMarkdown(s){return /(?:^|\n)\s*(?:#{1,6}\s|\|.*\||[-*+]\s|\d+\.\s)|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\//.test(s);}
function importContent(plain,html,prefer="auto"){
 const text=unwrap(plain);
 if(prefer!=="html"&&text&&looksMarkdown(text))return {content:text,format:"Markdown"};
 if(html){const md=htmlToMarkdown(html);if(md)return {content:md,format:"Formatted HTML converted to Markdown"};}
 return {content:text,format:"Plain text / Markdown"};
}
function attach(textarea,render,{limit=200000,files=true}={}){
 const native=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value"),wrapper=document.createElement("div"),toolbar=document.createElement("div"),editor=document.createElement("div"),status=document.createElement("p");wrapper.className="research-rich-editor";toolbar.className="ai-actions";editor.className="ai-rich ai-editable";editor.contentEditable="true";editor.setAttribute("role","textbox");editor.setAttribute("aria-multiline","true");editor.setAttribute("aria-label","Formatted research editor");editor.style.cssText="min-height:240px;max-height:55vh;overflow:auto;white-space:normal";status.className="ai-note";status.setAttribute("role","status");
 textarea.before(wrapper);wrapper.append(toolbar,editor,status);let raw=false,source=native.get.call(textarea),dirty=false;
 function message(s){status.textContent=s;}
 function show(){editor.innerHTML=render(source);dirty=false;}
 function set(value){source=String(value??"");native.set.call(textarea,source);show();}
 function get(){if(raw)return native.get.call(textarea);if(dirty){source=htmlToMarkdown(editor.innerHTML);native.set.call(textarea,source);dirty=false;}return source;}
 // Existing app callers continue using textarea.value, including JSON validation.
 Object.defineProperty(textarea,"value",{configurable:true,get,set});
 function toggle(wantRaw){if(wantRaw===raw)return;source=get();raw=wantRaw;native.set.call(textarea,source);textarea.hidden=!raw;textarea.style.display=raw?"":"none";editor.hidden=raw;editor.style.display=raw?"none":"";rawBtn.textContent=raw?"Formatted view":"Markdown / JSON";if(!raw)show();}
 function button(label,fn){const b=document.createElement("button");b.type="button";b.className="btn secondary";b.textContent=label;b.onclick=fn;toolbar.append(b);return b;}
 for(const [label,cmd,arg] of [["B","bold"],["I","italic"],["Heading","formatBlock","h3"],["Bullets","insertUnorderedList"],["Numbered","insertOrderedList"],["Undo","undo"],["Redo","redo"]]){
  const b=button(label,()=>{if(raw)toggle(false);editor.focus();document.execCommand(cmd,false,arg||null);dirty=true;});b.onmousedown=e=>e.preventDefault();
 }
 const rawBtn=button("Markdown / JSON",()=>toggle(!raw));
 const pasteBtn=button("Paste formatted",async()=>{try{const items=await navigator.clipboard.read();let html="",plain="";for(const item of items){if(item.types.includes("text/html"))html=await (await item.getType("text/html")).text();if(item.types.includes("text/plain"))plain=await (await item.getType("text/plain")).text();if(html||plain)break;}apply(importContent(plain,html),true);}catch(e){message("Clipboard access unavailable. Click the editor and press Ctrl+V.");}});
 function apply(result,replaceAll=false){if(!result.content.trim())return message("No research content found.");const old=get();if(replaceAll&&old.trim()&&!confirm("Replace the editor content? Saved research remains unchanged."))return;const next=replaceAll?result.content:old.trim()?old+"\n\n"+result.content:result.content;if(next.length>limit)return message("Import exceeds "+limit.toLocaleString()+" stored characters. Split the report; nothing was replaced.");set(next);if(raw)toggle(false);message(result.format+" \u00b7 "+next.length.toLocaleString()+" characters. Review before saving.");}
 function paste(ev){if(!ev.clipboardData)return;ev.preventDefault();const plain=ev.clipboardData.getData("text/plain"),html=ev.clipboardData.getData("text/html");if(raw){const result=importContent(plain,html);const start=textarea.selectionStart,end=textarea.selectionEnd,old=get();const next=old.slice(0,start)+result.content+old.slice(end);if(next.length>limit)return message("Import exceeds the stored character limit.");set(next);textarea.setSelectionRange(start+result.content.length,start+result.content.length);return;}const result=importContent(plain,html);if(!result.content)return;const original=get();if(!original.trim()){apply(result,true);return;} // Insert at cursor; preserve tables and links in the converted content.
 if(original.length+result.content.length>limit)return message("Import exceeds the stored character limit.");
 editor.focus();document.execCommand("insertHTML",false,render(result.content));dirty=true;message(result.format+" pasted. Review before saving.");
 }
 editor.addEventListener("paste",paste);textarea.addEventListener("paste",paste);
 editor.addEventListener("input",()=>{dirty=true;});textarea.addEventListener("input",()=>{if(raw)source=native.get.call(textarea);});
 if(files){const file=document.createElement("input");file.type="file";file.accept=".html,.htm,.md,.txt,.json,text/html,text/plain,application/json";file.hidden=true;wrapper.append(file);button("Import HTML / Markdown",()=>file.click());file.onchange=async()=>{const f=file.files[0];file.value="";if(!f)return;try{if(f.size>1000000)throw Error("File exceeds 1 MB.");const t=await f.text(),isHTML=/\.html?$/i.test(f.name)||f.type==="text/html";apply(isHTML?importContent("",t,"html"):importContent(t,""),true);}catch(e){message(e.message);}};}
 set(source);textarea.hidden=true;textarea.style.display="none";
 return {get,set,focus:()=>editor.focus(),importFile:async f=>{if(f.size>1000000)throw Error("File exceeds 1 MB.");const t=await f.text(),isHTML=/\.html?$/i.test(f.name)||f.type==="text/html";apply(isHTML?importContent("",t,"html"):importContent(t,""),true);}};
}
window.marketResearchRich={attach,htmlToMarkdown,importContent,unwrap};
})();