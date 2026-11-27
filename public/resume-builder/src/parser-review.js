import { requestLocalParse } from "./parser-client.js";

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[character]);
const uid = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const STATUS_LABELS = {correct:"正确",incorrect:"错误",missing:"缺失",over_detected:"多识别",needs_review:"需要人工确认"};
const SECTIONS = [
  {id:"basicInfo",label:"Basic Info / 基本信息",path:"basicInfo",fields:["name","phone","email","location","website","photo"],singleton:true},
  {id:"education",label:"Education / 教育",path:"education",fields:["school","major","degree","startDate","endDate","description"]},
  {id:"experience",label:"Experience / 实习工作",path:"internships",fields:["company","position","startDate","endDate","bullets"]},
  {id:"projects",label:"Projects / 项目",path:"projects",fields:["name","role","startDate","endDate","bullets"]},
  {id:"research",label:"Research / 科研",path:"projects",fields:["name","role","startDate","endDate","bullets"],manual:true},
  {id:"campus",label:"Campus / 校园",path:"projects",fields:["name","role","startDate","endDate","bullets"],manual:true},
  {id:"volunteer",label:"Volunteer / 志愿",path:"projects",fields:["name","role","startDate","endDate","bullets"],manual:true},
  {id:"awards",label:"Awards / 荣誉",path:"skillsCertificates.awards",fields:["value"]},
  {id:"certificates",label:"Certificates / 证书",path:"skillsCertificates.certificates",fields:["value"]},
  {id:"skills",label:"Skills / 技能",path:"skillsCertificates.skills",fields:["value"]},
  {id:"languages",label:"Languages / 语言",path:"skillsCertificates.languages",fields:["value"]},
  {id:"summary",label:"Summary / 总结",path:"summary",fields:["value"],singleton:true},
  {id:"customSections",label:"Custom Sections / 自定义",path:"customSections",fields:["title","content"],manual:true},
];

function getPath(value,path) {
  return path.split(".").filter(Boolean).reduce((current,key)=>current?.[Number.isInteger(Number(key)) ? Number(key) : key],value);
}

function groundedValue(value) {
  if (Array.isArray(value)) return value.map(item=>item?.value ?? item).filter(Boolean).join("\n");
  if (value && typeof value === "object" && "value" in value) return value.value ?? "";
  return value ?? "";
}

function groundedEvidence(value) {
  if (Array.isArray(value)) return {sourceBlockIds:[...new Set(value.flatMap(item=>item?.sourceBlockIds || []))],quote:value.map(item=>item?.quote).filter(Boolean).join("\n")};
  return {sourceBlockIds:value?.sourceBlockIds || [],quote:value?.quote || "",confidence:value?.confidence,needsReview:value?.needsReview};
}

function parsedItems(result, section) {
  if (section.manual) return [];
  const source=getPath(result.resume,section.path);
  const items=section.singleton ? [source] : (Array.isArray(source) ? source : []);
  return items.filter(Boolean).map((item,index)=>({
    id:uid(), status:"needs_review", selected:false,
    parsedItemPath:section.singleton ? section.path : `${section.path}.${index}`,
    fields:Object.fromEntries(section.fields.map(field=>{
      const raw=section.fields.length===1 && field==="value" ? item : item?.[field];
      const evidence=groundedEvidence(raw);
      return [field,{status:"needs_review",expectedValue:groundedValue(raw),parsedPath:section.fields.length===1 && field==="value" ? (section.singleton ? section.path : `${section.path}.${index}`) : `${section.singleton ? section.path : `${section.path}.${index}`}.${field}`,expectedSourceBlockIds:evidence.sourceBlockIds,parsedValue:groundedValue(raw),quote:evidence.quote,confidence:evidence.confidence,parserNeedsReview:evidence.needsReview}];
    }))
  }));
}

function initialTruth(result,fileId,file) {
  return {
    format:"resume-builder-ground-truth-v2",schemaVersion:result.schemaVersion || 2,fileId,
    authorizationConfirmed:false,sourceType:file.name.toLowerCase().endsWith(".docx") ? "docx" : "text_pdf",
    createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),dataLoss:false,
    sections:Object.fromEntries(SECTIONS.map(section=>[section.id,{present:parsedItems(result,section).length>0,items:parsedItems(result,section)}])),
  };
}

function downloadJson(value,name) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
  const link=document.createElement("a");link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

async function hashFile(file) {
  const buffer=await file.arrayBuffer();
  const digest=await crypto.subtle.digest("SHA-256",buffer);
  return [...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("").slice(0,12);
}

function parsedSectionHtml(result,section) {
  const source=getPath(result.resume,section.path);
  if (section.manual) return `<div class="review-empty">该语义类型当前共用 Projects 容器。请根据原文在右栏新增并标注，不改变 V5.8 parser。</div>`;
  const items=section.singleton ? [source] : (Array.isArray(source) ? source : []);
  if (!items.length) return `<div class="review-empty">解析结果中没有该板块。</div>`;
  return items.map((item,index)=>`<section class="parsed-item"><strong>${section.singleton ? section.label : `Item ${index+1}`}</strong>${section.fields.map(field=>{
    const raw=section.fields.length===1 && field==="value" ? item : item?.[field];
    const evidence=groundedEvidence(raw);
    return `<div class="parsed-field"><b>${escapeHtml(field)}</b><span>${escapeHtml(groundedValue(raw)||"（空）")}</span><small>evidence: ${escapeHtml(evidence.sourceBlockIds.join(", ")||"—")} · confidence ${evidence.confidence ?? "—"}${evidence.needsReview ? " · needsReview" : ""}</small></div>`;
  }).join("")}</section>`).join("");
}

function fieldEditorHtml(field,annotation) {
  return `<div class="truth-field" data-field="${escapeHtml(field)}"><div class="truth-field-head"><b>${escapeHtml(field)}</b><select data-field-status>${Object.entries(STATUS_LABELS).map(([value,label])=>`<option value="${value}" ${annotation.status===value?"selected":""}>${label}</option>`).join("")}</select></div><small>解析值：${escapeHtml(annotation.parsedValue||"（空）")}</small><textarea data-expected rows="2" placeholder="人工确认的正确答案">${escapeHtml(annotation.expectedValue||"")}</textarea><input data-evidence value="${escapeHtml((annotation.expectedSourceBlockIds||[]).join(","))}" placeholder="正确证据 block IDs，逗号分隔"><label class="severe-check"><input type="checkbox" data-severe ${annotation.severeHallucination?"checked":""}> 严重事实幻觉</label></div>`;
}

function truthSectionHtml(truth,section) {
  const value=truth.sections[section.id] || {present:false,items:[]};
  return `<div class="truth-toolbar"><label><input type="checkbox" data-present ${value.present?"checked":""}> 原文存在该板块</label><button data-item-action="add">＋新增 item</button><button data-item-action="merge">合并选中</button></div><div class="truth-items">${value.items.length ? value.items.map((item,index)=>`<section class="truth-item" data-item-index="${index}"><header><label><input type="checkbox" data-select-item ${item.selected?"checked":""}> Item ${index+1}</label><select data-item-status>${Object.entries(STATUS_LABELS).map(([status,label])=>`<option value="${status}" ${item.status===status?"selected":""}>${label}</option>`).join("")}</select><div><button data-item-action="split">拆分</button><button data-item-action="delete" class="danger">删除</button></div></header>${Object.entries(item.fields||{}).map(([field,annotation])=>fieldEditorHtml(field,annotation)).join("")}</section>`).join("") : `<div class="review-empty">暂无 item。点击“新增 item”录入正确答案。</div>`}</div>`;
}

function newItem(section) {
  return {id:uid(),status:"missing",selected:false,parsedItemPath:null,fields:Object.fromEntries(section.fields.map(field=>[field,{status:"missing",expectedValue:"",parsedPath:null,expectedSourceBlockIds:[],parsedValue:""}]))};
}

export function initializeParserReview() {
  if (location.pathname !== "/dev/parser-review") return false;
  if (!["127.0.0.1","localhost"].includes(location.hostname)) { location.replace("/#home"); return false; }
  document.getElementById("homePage").hidden=true;document.getElementById("workspacePage").hidden=true;
  const root=document.createElement("main");root.className="parser-review-page";
  root.innerHTML=`<header><div><span>DEVELOPMENT ONLY · V5.9 VALIDATION</span><h1>真实简历解析人工复核</h1><p>左看原件，中看 V5.8 解析，右侧制作 Ground Truth。文件仅发送到本机 127.0.0.1。</p></div><a href="/#home">返回首页</a></header><section class="review-controls"><label class="file-button">选择简历<input type="file" data-file accept=".pdf,.docx,.txt,.md"></label><button data-run>开始本机解析</button><label class="file-button secondary">导入 Ground Truth<input type="file" data-import accept=".json"></label><button data-export disabled>下载 ground-truth.json</button><label class="authorization"><input type="checkbox" data-authorized> 已获得样本授权</label><span data-status>等待选择文件</span></section><nav class="review-section-tabs" data-tabs></nav><section class="review-grid review-grid-three"><article class="review-source"><header><h2>原始文件 / Blocks</h2><button data-source-mode>切换视图</button></header><div data-preview class="source-preview">尚无数据</div><pre data-source hidden>尚无数据</pre></article><article class="review-parsed"><h2>V5.8 解析结果</h2><div data-parsed>尚无数据</div></article><article class="review-truth"><h2>Ground Truth</h2><div data-truth>尚无数据</div></article></section>`;
  document.body.prepend(root);
  let result=null,truth=null,currentSection=SECTIONS[0],file=null,previewUrl=null;
  const status=root.querySelector("[data-status]");
  const renderTabs=()=>{root.querySelector("[data-tabs]").innerHTML=SECTIONS.map(section=>`<button data-section="${section.id}" class="${currentSection.id===section.id?"active":""}">${section.label}</button>`).join("");};
  const renderSection=()=>{renderTabs();if(!result||!truth)return;root.querySelector("[data-parsed]").innerHTML=parsedSectionHtml(result,currentSection);root.querySelector("[data-truth]").innerHTML=truthSectionHtml(truth,currentSection);};
  const syncTruth=()=>{
    if(!truth)return;const value=truth.sections[currentSection.id];const panel=root.querySelector("[data-truth]");value.present=panel.querySelector("[data-present]")?.checked ?? value.present;
    [...panel.querySelectorAll("[data-item-index]")].forEach(itemElement=>{const item=value.items[Number(itemElement.dataset.itemIndex)];item.selected=itemElement.querySelector("[data-select-item]").checked;item.status=itemElement.querySelector("[data-item-status]").value;[...itemElement.querySelectorAll("[data-field]")].forEach(fieldElement=>{const annotation=item.fields[fieldElement.dataset.field];annotation.status=fieldElement.querySelector("[data-field-status]").value;annotation.expectedValue=fieldElement.querySelector("[data-expected]").value;annotation.expectedSourceBlockIds=fieldElement.querySelector("[data-evidence]").value.split(",").map(value=>value.trim()).filter(Boolean);annotation.severeHallucination=fieldElement.querySelector("[data-severe]").checked;});});truth.updatedAt=new Date().toISOString();
  };
  root.querySelector("[data-run]").addEventListener("click",async event=>{
    file=root.querySelector("[data-file]").files[0];if(!file){status.textContent="请先选择文件";return;}event.currentTarget.disabled=true;status.textContent="正在解析…";
    try{
      const fileId=await hashFile(file);result=await requestLocalParse(file,"local-qwen",progress=>{status.textContent=`${progress.message} · ${progress.progress ?? 0}%`;});truth=initialTruth(result,fileId,file);root.querySelector("[data-authorized]").checked=false;
      root.querySelector("[data-source]").textContent=(result.blocks||[]).map(block=>`[${block.id}] p${block.page||"?"} ${block.text}`).join("\n");
      const preview=root.querySelector("[data-preview]");if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=URL.createObjectURL(file);preview.innerHTML=file.type==="application/pdf"||file.name.toLowerCase().endsWith(".pdf")?`<iframe title="原始 PDF" src="${previewUrl}"></iframe>`:`<div class="docx-notice"><strong>${escapeHtml(file.name.split(".").pop().toUpperCase())} 原件</strong><p>浏览器不能原样嵌入该格式，请使用 Blocks 视图逐段核对。</p></div>`;
      root.querySelector("[data-export]").disabled=false;currentSection=SECTIONS[0];renderSection();status.textContent=`完成 · 文件 ID ${fileId} · 解析器预评级 ${result.acceptanceLevel||"—"}`;
    }catch(error){status.textContent=`失败：${error.message}`;}finally{event.currentTarget.disabled=false;}
  });
  root.querySelector("[data-tabs]").addEventListener("click",event=>{const id=event.target.dataset.section;if(!id)return;syncTruth();currentSection=SECTIONS.find(section=>section.id===id);renderSection();});
  root.querySelector("[data-source-mode]").addEventListener("click",()=>{const preview=root.querySelector("[data-preview]");const blocks=root.querySelector("[data-source]");preview.hidden=!preview.hidden;blocks.hidden=!blocks.hidden;});
  root.querySelector("[data-authorized]").addEventListener("change",event=>{if(truth)truth.authorizationConfirmed=event.target.checked;});
  root.querySelector("[data-truth]").addEventListener("click",event=>{
    const action=event.target.dataset.itemAction;if(!action||!truth)return;syncTruth();const value=truth.sections[currentSection.id];const itemElement=event.target.closest("[data-item-index]");const index=itemElement?Number(itemElement.dataset.itemIndex):-1;
    if(action==="add"){value.items.push(newItem(currentSection));value.present=true;}
    if(action==="delete"&&index>=0)value.items.splice(index,1);
    if(action==="split"&&index>=0){const clone=structuredClone(value.items[index]);clone.id=uid();clone.status="needs_review";clone.selected=false;value.items.splice(index+1,0,clone);}
    if(action==="merge"){
      const selected=value.items.filter(item=>item.selected);if(selected.length<2){status.textContent="请至少选中两个 item 再合并";return;}
      const merged=newItem(currentSection);merged.status="needs_review";for(const field of currentSection.fields){merged.fields[field].expectedValue=selected.map(item=>item.fields[field]?.expectedValue).filter(Boolean).join("\n");merged.fields[field].expectedSourceBlockIds=[...new Set(selected.flatMap(item=>item.fields[field]?.expectedSourceBlockIds||[]))];merged.fields[field].status="needs_review";}value.items=value.items.filter(item=>!item.selected);value.items.push(merged);
    }
    renderSection();
  });
  root.querySelector("[data-import]").addEventListener("change",async event=>{try{const imported=JSON.parse(await event.target.files[0].text());if(imported.format!=="resume-builder-ground-truth-v2")throw Error("仅支持 ground-truth v2");truth=imported;root.querySelector("[data-authorized]").checked=Boolean(truth.authorizationConfirmed);renderSection();status.textContent=`已导入 ${truth.fileId||"未知"} 的 Ground Truth`;}catch(error){status.textContent=`导入失败：${error.message}`;}});
  root.querySelector("[data-export]").addEventListener("click",()=>{syncTruth();truth.authorizationConfirmed=root.querySelector("[data-authorized]").checked;downloadJson(truth,`${truth.fileId}-ground-truth.json`);status.textContent="Ground Truth 已下载，请放入 tests/private-ground-truth/";});
  renderTabs();
  return true;
}
