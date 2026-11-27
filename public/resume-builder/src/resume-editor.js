import { resumeState, guardedEdit, DEFAULT_SECTION_ORDER } from "./state.js";
import { ensureResumeSchema } from "./resume-data.js";
import { escape, toast, runUserAction } from "./ui.js";

const labels = {name:"姓名",phone:"手机号",email:"邮箱",location:"所在地",website:"个人主页",school:"学校",major:"专业",degree:"学历",startDate:"开始时间",endDate:"结束时间",description:"教育说明",company:"公司 / 机构",position:"岗位",role:"角色",bullets:"经历描述",skills:"技能",certificates:"证书",languages:"语言",awards:"荣誉",summary:"个人总结",heading:"条目标题",subheading:"补充信息"};
const DATE_START_YEAR = 1990;
const DATE_END_YEAR = new Date().getFullYear() + 6;
const collapsedEditorSections = new Set();
let draggingSectionKey = "";

const SECTION_META = {
  education: {title:"教育经历", description:"学校、专业、学历、主修课程、GPA、交换经历等"},
  internships: {title:"实习经历", description:"企业实习、兼职、正式工作、行业实践等；没有可直接移除"},
  projects: {title:"项目经历", description:"可填写科研经历、课程项目、校园经历、社会实践、志愿服务、创业项目、竞赛项目等"},
  skillsCertificates: {title:"技能、证书及其他", description:"专业技能、软件工具、语言能力、资格证书、奖项荣誉等"},
  summary: {title:"个人总结", description:"可选的 2—3 句职业概述，也可改名为“自我评价”等"},
};
const SKILL_EDITOR_META = {
  skills:{title:"技能",hint:"软件、工具、方法或专业能力，每行一项"},
  certificates:{title:"证书",hint:"资格证书、等级证书或培训认证，每行一项"},
  languages:{title:"语言",hint:"语种及熟练程度，每行一项"},
  awards:{title:"荣誉",hint:"奖项、竞赛名次或荣誉称号，每行一项"},
};
function customSectionById(key) { return (resumeState.customSections || []).find(section => section.id === key); }
function allSectionKeys() { return [...DEFAULT_SECTION_ORDER,...(resumeState.customSections || []).map(section => section.id)]; }
function sectionTitle(key) { return customSectionById(key)?.title || resumeState.sectionTitles?.[key] || SECTION_META[key]?.title || "自定义板块"; }
function sectionDescription(key) { return customSectionById(key)?.description || SECTION_META[key]?.description || "自定义内容板块"; }
function ensureSectionSettings() {
  if (!Array.isArray(resumeState.customSections)) resumeState.customSections = [];
  if (!resumeState.sectionTitles || typeof resumeState.sectionTitles !== "object") resumeState.sectionTitles = {};
  const allowed = new Set(allSectionKeys());
  const order = Array.isArray(resumeState.sectionOrder) ? resumeState.sectionOrder : [];
  resumeState.sectionOrder = [...new Set(order.filter(key => allowed.has(key)))];
  for (const key of DEFAULT_SECTION_ORDER) if (!resumeState.sectionOrder.includes(key)) resumeState.sectionOrder.push(key);
  for (const section of resumeState.customSections) if (!resumeState.sectionOrder.includes(section.id)) resumeState.sectionOrder.push(section.id);
  if (!Array.isArray(resumeState.hiddenSections)) resumeState.hiddenSections = [];
  resumeState.hiddenSections = [...new Set(resumeState.hiddenSections.filter(key => allowed.has(key)))];
}
function sectionVisible(key) { ensureSectionSettings(); return !resumeState.hiddenSections.includes(key); }
function sectionIndex(key) { return resumeState.sectionOrder.filter(sectionVisible).indexOf(key); }
function moveButtons(key, compact = false) {
  const position = resumeState.sectionOrder.indexOf(key);
  const cls = compact ? "module-order-button compact" : "icon-text-button";
  return `<button type="button" class="${cls}" data-move-module="${key}" data-move-direction="up" ${position <= 0 ? "disabled" : ""} title="上移板块">↑</button><button type="button" class="${cls}" data-move-module="${key}" data-move-direction="down" ${position >= resumeState.sectionOrder.length - 1 ? "disabled" : ""} title="下移板块">↓</button>`;
}
function sectionManagerRow(key) {
  const active = sectionVisible(key), isCustom = !!customSectionById(key);
  return `<div class="module-manager-row ${active ? "active" : "inactive"}" data-manager-section="${key}" draggable="true"><button type="button" class="module-drag-handle" data-drag-handle="${key}" aria-label="拖动调整${escape(sectionTitle(key))}顺序" title="按住拖动调整顺序">⋮⋮</button><button type="button" class="module-toggle" data-toggle-resume-section="${key}" aria-pressed="${active}"><span class="module-choice-icon">${active ? "✓" : "+"}</span></button><button type="button" class="module-manager-info" data-jump-module="${key}" ${active ? '' : 'disabled'}><b>${escape(sectionTitle(key))}</b><small>${escape(sectionDescription(key))}</small></button><div class="module-manager-actions">${moveButtons(key,true)}<button type="button" class="module-small-button" data-edit-module-title="${key}" title="修改右侧简历中的板块标题">编辑名称</button>${isCustom ? `<button type="button" class="module-small-button danger" data-delete-custom-section="${key}">删除</button>` : `<button type="button" class="module-small-button ${active ? "danger" : ""}" data-toggle-resume-section="${key}">${active ? "移除" : "添加"}</button>`}</div></div>`;
}
function sectionManager() {
  ensureSectionSettings();
  const rows = resumeState.sectionOrder.map(sectionManagerRow).join("");
  return `<div class="resume-module-manager"><div class="module-manager-copy"><div><b>简历结构</b><p>拖动排序、自由增删，也可以把板块名称改成更适合你的表达。</p></div><div class="module-manager-top-actions"><button type="button" class="module-utility-button" data-collapse-all>全部收起</button><button type="button" class="module-utility-button" data-expand-all>全部展开</button><button type="button" class="module-add-custom" data-add-custom-section>＋ 自定义板块</button></div></div><div class="module-manager-list">${rows}</div><p class="module-manager-tip"><b>拖动左侧手柄可以直接换顺序。</b> 移除板块不会删除已填写内容。项目经历可承载科研、课程项目、校园经历、社会实践、志愿服务、创业与竞赛项目等。</p></div>`;
}
function moduleToolbar(key) {
  ensureSectionSettings();
  const isCustom = !!customSectionById(key);
  const collapsed = collapsedEditorSections.has(key);
  const collapseLabel = collapsed ? "展开板块" : "收起板块";
  const removeLabel = isCustom ? "删除自定义板块" : "移除板块";
  return `<div class="schema-module-actions" aria-label="${escape(sectionTitle(key))}操作"><button type="button" class="icon-text-button module-collapse-button" data-collapse-module="${key}" title="${collapseLabel}" aria-label="${collapseLabel}">${collapsed ? "＋" : "−"}</button>${moveButtons(key)}<button type="button" class="icon-text-button edit-label-button" data-edit-module-title="${key}" title="编辑名称" aria-label="编辑名称">✎</button>${isCustom ? `<button type="button" class="icon-text-button module-remove-button" data-delete-custom-section="${key}" title="${removeLabel}" aria-label="${removeLabel}">×</button>` : `<button type="button" class="icon-text-button module-remove-button" data-remove-module="${key}" title="${removeLabel}" aria-label="${removeLabel}">×</button>`}</div>`;
}

function fieldEvidence(path) {
  const direct = resumeState.evidence?.[path];
  if (direct) return direct;
  const children = Object.entries(resumeState.evidence || {}).filter(([key]) => key.startsWith(path + ".")).map(([,value]) => value);
  if (!children.length) return null;
  return {value:children.map(field => field.originalValue ?? field.value),originalValue:children.map(field => field.originalValue ?? field.value),quote:children.map(field => field.quote).join("\n"),sourceBlockIds:[...new Set(children.flatMap(field => field.sourceBlockIds || []))],confidence:Math.min(...children.map(field => field.confidence ?? 1))};
}

function field(path, value, multiline = false) {
  const key = path.split(".").at(-1), evidence = fieldEvidence(path);
  const review = evidence && evidence.confidence < .9;
  const input = multiline ? `<textarea data-resume-field="${path}" rows="3" placeholder="未填写时不会显示">${escape(value)}</textarea>` : `<input data-resume-field="${path}" value="${escape(value)}" maxlength="1000" placeholder="可留空">`;
  return `<label class="schema-field ${review ? "needs-review" : ""}"><span>${labels[key] || "项目名称"}${review ? '<small>请核对</small>' : ""}${evidence ? `<button type="button" class="text-button" data-source-path="${path}">来源</button>` : ""}</span>${input}</label>`;
}

function parseDateValue(value = "") {
  const raw = String(value).trim();
  if (/^(至今|现在|present|current)$/i.test(raw)) return {year:"",month:"",present:true};
  const match = raw.match(/((?:19|20)\d{2})(?:[.\/-](\d{1,2}))?/);
  return {year:match?.[1] || "",month:match?.[2]?.padStart(2,"0") || "",present:false};
}
function yearOptions(selected) {
  let html = '<option value="">年份</option>';
  for (let year = DATE_END_YEAR; year >= DATE_START_YEAR; year--) html += `<option value="${year}" ${String(year) === selected ? "selected" : ""}>${year}</option>`;
  return html;
}
function monthOptions(selected) {
  let html = '<option value="">月份</option>';
  for (let month = 1; month <= 12; month++) {
    const value = String(month).padStart(2,"0");
    html += `<option value="${value}" ${value === selected ? "selected" : ""}>${month}月</option>`;
  }
  return html;
}
function dateField(path, value, allowPresent = false) {
  const key = path.split(".").at(-1), evidence = fieldEvidence(path);
  const review = evidence && evidence.confidence < .9;
  const date = parseDateValue(value);
  return `<label class="schema-field schema-date-field ${review ? "needs-review" : ""}"><span>${labels[key]}${review ? '<small>请核对</small>' : ""}${evidence ? `<button type="button" class="text-button" data-source-path="${path}">来源</button>` : ""}</span><div class="date-picker-row" data-date-path="${path}"><select data-date-year="${path}" aria-label="${labels[key]}年份">${yearOptions(date.year)}</select><select data-date-month="${path}" aria-label="${labels[key]}月份" ${date.present ? "disabled" : ""}>${monthOptions(date.month)}</select>${allowPresent ? `<button type="button" class="date-choice ${date.present ? "active" : ""}" data-present-date="${path}">至今</button>` : ""}<button type="button" class="date-clear" data-clear-date="${path}">清空</button></div></label>`;
}

function entryCard(section, index, fields, entry) {
  return `<div class="schema-entry" data-entry="${section}.${index}"><div class="schema-entry-toolbar"><span>${section === "education" ? "教育经历" : section === "internships" ? "实习经历" : "项目经历"} ${index + 1}</span><button type="button" class="text-button danger-text" data-delete-section="${section}" data-delete-index="${index}">删除</button></div><div class="schema-grid">${fields.map(name => {
    const path = `${section}.${index}.${name}`;
    if (name === "startDate") return dateField(path,entry[name],false);
    if (name === "endDate") return dateField(path,entry[name],true);
    return field(path,Array.isArray(entry[name]) ? entry[name].join("\n") : entry[name],["bullets","description"].includes(name));
  }).join("")}</div></div>`;
}

function customEntryCard(section, sectionArrayIndex, item, itemIndex) {
  const base = `customSections.${sectionArrayIndex}.items.${itemIndex}`;
  return `<div class="schema-entry custom-entry" data-custom-entry="${section.id}.${itemIndex}"><div class="schema-entry-toolbar"><span>${escape(section.title)} ${itemIndex + 1}</span><button type="button" class="text-button danger-text" data-delete-custom-item="${section.id}" data-delete-index="${itemIndex}">删除</button></div><div class="schema-grid">${field(`${base}.heading`,item.heading)}${field(`${base}.subheading`,item.subheading)}${dateField(`${base}.startDate`,item.startDate,false)}${dateField(`${base}.endDate`,item.endDate,true)}${field(`${base}.bullets`,(item.bullets || []).join("\n"),true)}</div></div>`;
}

export function renderResumeEditor() {
  const resume = ensureResumeSchema();
  ensureSectionSettings();
  const editor = document.getElementById("resumeEditor");
  let html = `${sectionManager()}<section class="schema-module-card personal-module"><div class="schema-module-head"><div><span class="module-number">固定</span><div><h3>个人信息</h3><p>姓名与联系方式固定保留；首次建档后可直接复用。</p></div></div></div><div class="schema-grid">${Object.entries(resume.basicInfo).filter(([key]) => key !== "photo").map(([key,value]) => field(`basicInfo.${key}`,value)).join("")}</div><button type="button" class="mini-button" id="editorPhoto">上传 / 更换证件照</button></section>`;
  for (const key of resumeState.sectionOrder) {
    if (!sectionVisible(key)) continue;
    const title = sectionTitle(key);
    const description = sectionDescription(key);
    const number = String(sectionIndex(key) + 1).padStart(2,"0");
    const collapsed = collapsedEditorSections.has(key);
    html += `<section class="schema-module-card ${collapsed ? "is-collapsed" : ""}" data-module-card="${key}"><div class="schema-module-head"><div><span class="module-number">${number}</span><div><h3>${escape(title)}</h3><p>${escape(description)}</p></div></div>${moduleToolbar(key)}</div><div class="schema-module-body" ${collapsed ? "hidden" : ""}>`;
    if (["education","internships","projects"].includes(key)) {
      const fields = key === "education" ? ["school","major","degree","startDate","endDate","description"] : key === "internships" ? ["company","position","startDate","endDate","bullets"] : ["name","role","startDate","endDate","bullets"];
      const addLabel = key === "education" ? "教育经历" : key === "internships" ? "实习 / 工作经历" : "项目 / 实践经历";
      html += `<div class="module-add-row"><button type="button" class="mini-button" data-add-section="${key}">＋ 添加${addLabel}</button></div>`;
      html += resume[key].length ? resume[key].map((entry,index) => entryCard(key,index,fields,entry)).join("") : `<div class="schema-empty-row">当前没有${escape(title)}。需要时点击上方添加。</div>`;
    } else if (key === "skillsCertificates") {
      html += `<div class="skill-editor-groups">${Object.entries(SKILL_EDITOR_META).map(([fieldKey,meta]) => `<section class="skill-editor-group" data-skill-editor-group="${fieldKey}"><div class="skill-editor-group-head"><b>${meta.title}</b><small>${meta.hint}</small></div>${field(`skillsCertificates.${fieldKey}`,(resume.skillsCertificates[fieldKey] || []).join("\n"),true)}</section>`).join("")}</div>`;
    } else if (key === "summary") {
      html += field("summary",resume.summary,true);
    } else {
      const custom = customSectionById(key);
      const customIndex = resumeState.customSections.findIndex(section => section.id === key);
      if (custom) {
        html += `<div class="custom-section-hint">适合补充作品经历、出版成果、培训经历、协会任职、兴趣特长等个性化内容。</div><div class="module-add-row"><button type="button" class="mini-button" data-add-custom-item="${key}">＋ 添加条目</button></div>`;
        html += custom.items.length ? custom.items.map((item,index) => customEntryCard(custom,customIndex,item,index)).join("") : `<div class="schema-empty-row">当前没有内容，点击“添加条目”开始填写。</div>`;
      }
    }
    html += `</div></section>`;
  }
  editor.innerHTML = html;
}

function getField(path) {
  const parts = path.split("."), key = parts.pop();
  let parent = parts[0] === "customSections" ? resumeState : ensureResumeSchema();
  for (const part of parts) {
    if (parent == null) throw Error(`无法定位字段：${path}`);
    parent = parent[part];
  }
  if (parent == null) throw Error(`无法定位字段：${path}`);
  return {parent,key};
}
export function setResumeFieldValue(path,value) {
  const {parent,key} = getField(path);
  if (Array.isArray(parent) && /^\d+$/.test(String(key))) parent[Number(key)] = value;
  else parent[key] = value;
  const [section,index] = path.split(".");
  if (["internships","projects"].includes(section) && /^\d+$/.test(String(index))) {
    const related = resumeState.facts.filter(fact => fact.schemaSection === section && (fact.schemaIndex === Number(index) || fact.schemaIndices?.includes(Number(index))));
    for (const fact of related) delete resumeState.edits[fact.id];
  }
  if (section === "basicInfo") resumeState.profile[key === "website" ? "portfolio" : key] = value;
  if (path === "summary") resumeState.profile.summary = value;
  if (section === "education" && +index === 0) {
    const education = ensureResumeSchema().education[0] || {};
    resumeState.profile.education = [education.school,education.major,education.degree].filter(Boolean).join(" | ");
    resumeState.profile.graduation = [education.startDate,education.endDate].filter(Boolean).join("—");
    resumeState.educationDetails = education.description || "";
  }
}
export function setResumeSectionTitle(key,value) {
  const title = String(value || "").trim().slice(0,40);
  const custom = customSectionById(key);
  if (custom) { custom.title = title || "自定义板块"; return; }
  if (!DEFAULT_SECTION_ORDER.includes(key)) return;
  resumeState.sectionTitles ||= {};
  if (title) resumeState.sectionTitles[key] = title;
  else delete resumeState.sectionTitles[key];
}
function composeDate(editor,path) {
  const year = editor.querySelector(`[data-date-year="${path}"]`)?.value || "";
  const month = editor.querySelector(`[data-date-month="${path}"]`)?.value || "";
  return year ? (month ? `${year}.${month}` : year) : "";
}
function shiftEvidenceAfterDelete(section, deletedIndex) {
  if (!resumeState.evidence) return;
  const next = {};
  for (const [path,value] of Object.entries(resumeState.evidence)) {
    const match = path.match(new RegExp(`^${section}\\.(\\d+)(.*)$`));
    if (!match) { next[path] = value; continue; }
    const index = Number(match[1]);
    if (index === deletedIndex) continue;
    next[`${section}.${index > deletedIndex ? index - 1 : index}${match[2]}`] = value;
  }
  resumeState.evidence = next;
}
function deleteEntry(section,index) {
  const resume = ensureResumeSchema();
  if (!Array.isArray(resume[section]) || !resume[section][index]) return;
  const removedFactIds = resumeState.facts.filter(fact => fact.schemaSection === section && (fact.schemaIndex === index || fact.schemaIndices?.includes(index))).map(fact => fact.id);
  resume[section].splice(index,1);
  if (removedFactIds.length) {
    resumeState.facts = resumeState.facts.filter(fact => !removedFactIds.includes(fact.id));
    resumeState.selected = resumeState.selected.filter(id => !removedFactIds.includes(id));
    for (const id of removedFactIds) delete resumeState.edits[id];
  }
  for (const fact of resumeState.facts) if (fact.schemaSection === section) {
    if (Number.isInteger(fact.schemaIndex) && fact.schemaIndex > index) fact.schemaIndex -= 1;
    if (Array.isArray(fact.schemaIndices)) fact.schemaIndices = fact.schemaIndices.filter(i => i !== index).map(i => i > index ? i - 1 : i);
  }
  shiftEvidenceAfterDelete(section,index);
}

export function initializeResumeEditor({commitState,renderPreview,openPhoto}) {
  const editor = document.getElementById("resumeEditor");
  editor.addEventListener("input", event => {
    const path = event.target.dataset.resumeField;
    if (!path) return;
    runUserAction(() => {
      const {parent,key} = getField(path);
      let value = event.target.value;
      if (key === "summary" && value.length > 1200) throw Error("个人总结最多 1,200 字。");
      const [section,index] = path.split(".");
      const fact = resumeState.facts.find(fact => fact.schemaSection === section && fact.schemaIndex === +index);
      if (key === "bullets" && fact && fact.origin !== "manual") {
        const updated = [fact.raw.split("\n")[0],value].join("\n");
        if (value.trim()) guardedEdit(fact,updated);
        resumeState.edits[fact.id] = updated;
      }
      const skillFact = section === "skillsCertificates" ? resumeState.facts.find(fact => fact.schemaSection === `skillsCertificates.${key}`) : null;
      if (skillFact && value.trim()) guardedEdit(skillFact,value);
      parent[key] = Array.isArray(parent[key]) ? value.split("\n").map(line => line.trim()).filter(Boolean) : value;
      if (section === "basicInfo") resumeState.profile[key === "website" ? "portfolio" : key] = value;
      if (path === "summary") resumeState.profile.summary = value;
      if (section === "education" && +index === 0) {
        resumeState.profile.education = [parent.school,parent.major,parent.degree].filter(Boolean).join(" | ");
        resumeState.profile.graduation = [parent.startDate,parent.endDate].filter(Boolean).join("—");
        resumeState.educationDetails = parent.description;
      }
      if (section === "skillsCertificates" && skillFact) resumeState.edits[skillFact.id] = value;
      commitState(renderPreview);
    });
  });
  editor.addEventListener("change", event => {
    const datePath = event.target.dataset.dateYear || event.target.dataset.dateMonth;
    if (!datePath) return;
    runUserAction(() => {
      setResumeFieldValue(datePath,composeDate(editor,datePath));
      commitState(renderPreview);
    });
  });
  editor.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.id === "editorPhoto") openPhoto();
    if (button.hasAttribute("data-collapse-all")) {
      for (const key of resumeState.sectionOrder.filter(sectionVisible)) collapsedEditorSections.add(key);
      renderResumeEditor();
      return;
    }
    if (button.hasAttribute("data-expand-all")) {
      collapsedEditorSections.clear();
      renderResumeEditor();
      return;
    }
    const collapseModule = button.dataset.collapseModule;
    if (collapseModule) {
      if (collapsedEditorSections.has(collapseModule)) collapsedEditorSections.delete(collapseModule);
      else collapsedEditorSections.add(collapseModule);
      renderResumeEditor();
      return;
    }
    const jumpModule = button.dataset.jumpModule;
    if (jumpModule) {
      collapsedEditorSections.delete(jumpModule);
      renderResumeEditor();
      requestAnimationFrame(() => editor.querySelector(`[data-module-card="${jumpModule}"]`)?.scrollIntoView({behavior:"smooth",block:"start"}));
      return;
    }
    if (button.hasAttribute("data-add-custom-section")) {
      const title = window.prompt("请输入自定义板块名称，例如：作品经历、出版成果、培训经历", "自定义板块");
      if (!title?.trim()) return;
      ensureSectionSettings();
      const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,6)}`;
      resumeState.customSections.push({id,title:title.trim().slice(0,40),description:"自定义内容板块，可继续编辑名称并添加多条内容",items:[]});
      resumeState.sectionOrder.push(id);
      commitState();
      toast(`已添加“${title.trim().slice(0,40)}”。`);
      return;
    }
    const editModuleTitle = button.dataset.editModuleTitle;
    if (editModuleTitle) {
      ensureSectionSettings();
      const current = sectionTitle(editModuleTitle);
      const next = window.prompt("编辑板块名称", current);
      if (!next?.trim() || next.trim() === current) return;
      const custom = customSectionById(editModuleTitle);
      if (custom) custom.title = next.trim().slice(0,40);
      else resumeState.sectionTitles[editModuleTitle] = next.trim().slice(0,40);
      commitState();
      toast("板块名称已更新。右侧简历同步修改。");
      return;
    }
    const deleteCustom = button.dataset.deleteCustomSection;
    if (deleteCustom) {
      const custom = customSectionById(deleteCustom);
      if (!custom) return;
      if (window.confirm(`删除自定义板块“${custom.title}”？该板块内已填写内容也会删除。`)) {
        resumeState.customSections = resumeState.customSections.filter(section => section.id !== deleteCustom);
        resumeState.sectionOrder = resumeState.sectionOrder.filter(key => key !== deleteCustom);
        resumeState.hiddenSections = resumeState.hiddenSections.filter(key => key !== deleteCustom);
        commitState();
        toast("自定义板块已删除。");
      }
      return;
    }
    const addCustomItem = button.dataset.addCustomItem;
    if (addCustomItem) {
      const custom = customSectionById(addCustomItem);
      if (!custom) return;
      custom.items.push({heading:"",subheading:"",startDate:"",endDate:"",bullets:[]});
      commitState();
      return;
    }
    const deleteCustomItem = button.dataset.deleteCustomItem;
    if (deleteCustomItem) {
      const custom = customSectionById(deleteCustomItem);
      const index = Number(button.dataset.deleteIndex);
      if (custom?.items[index] && window.confirm("删除这一条内容？")) {
        custom.items.splice(index,1);
        commitState();
      }
      return;
    }
    const toggleSection = button.dataset.toggleResumeSection;
    if (toggleSection) {
      ensureSectionSettings();
      const hidden = new Set(resumeState.hiddenSections);
      if (hidden.has(toggleSection)) hidden.delete(toggleSection);
      else hidden.add(toggleSection);
      resumeState.hiddenSections = [...hidden];
      commitState();
      toast(hidden.has(toggleSection) ? `已从当前简历移除“${sectionTitle(toggleSection)}”。` : `已添加“${sectionTitle(toggleSection)}”。`);
      return;
    }
    const removeModule = button.dataset.removeModule;
    if (removeModule) {
      ensureSectionSettings();
      if (!resumeState.hiddenSections.includes(removeModule)) resumeState.hiddenSections.push(removeModule);
      commitState();
      toast(`已从当前简历移除“${sectionTitle(removeModule)}”，已填写内容仍保留。`);
      return;
    }
    const moveModule = button.dataset.moveModule;
    if (moveModule) {
      ensureSectionSettings();
      const index = resumeState.sectionOrder.indexOf(moveModule);
      const target = button.dataset.moveDirection === "up" ? index - 1 : index + 1;
      if (index >= 0 && target >= 0 && target < resumeState.sectionOrder.length) {
        [resumeState.sectionOrder[index], resumeState.sectionOrder[target]] = [resumeState.sectionOrder[target], resumeState.sectionOrder[index]];
        commitState();
      }
      return;
    }
    const section = button.dataset.addSection;
    if (section) {
      const entry = section === "education" ? {school:"",major:"",degree:"",startDate:"",endDate:"",description:""} : section === "internships" ? {company:"",position:"",startDate:"",endDate:"",bullets:[]} : {name:"",role:"",startDate:"",endDate:"",bullets:[]};
      ensureResumeSchema()[section].push(entry);
      commitState();
      setTimeout(() => editor.querySelector(`[data-entry="${section}.${ensureResumeSchema()[section].length - 1}"] input, [data-entry="${section}.${ensureResumeSchema()[section].length - 1}"] textarea`)?.focus(),0);
      return;
    }
    if (button.dataset.deleteSection) {
      const sectionName = button.dataset.deleteSection;
      const index = Number(button.dataset.deleteIndex);
      if (window.confirm("删除这一条经历？删除后当前简历中不再显示该条内容。")) {
        deleteEntry(sectionName,index);
        commitState();
        toast("已删除该条经历。");
      }
      return;
    }
    if (button.dataset.presentDate) {
      setResumeFieldValue(button.dataset.presentDate,"至今");
      commitState();
      return;
    }
    if (button.dataset.clearDate) {
      setResumeFieldValue(button.dataset.clearDate,"");
      commitState();
      return;
    }
    if (button.dataset.sourcePath) showSource(button.dataset.sourcePath);
  });
  editor.addEventListener("dragstart", event => {
    const row = event.target.closest?.("[data-manager-section]");
    if (!row) return;
    draggingSectionKey = row.dataset.managerSection || "";
    row.classList.add("is-dragging");
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", draggingSectionKey);
    }
  });
  editor.addEventListener("dragover", event => {
    const row = event.target.closest?.("[data-manager-section]");
    if (!row || !draggingSectionKey || row.dataset.managerSection === draggingSectionKey) return;
    event.preventDefault();
    editor.querySelectorAll(".module-manager-row.drag-target-before,.module-manager-row.drag-target-after").forEach(item => item.classList.remove("drag-target-before","drag-target-after"));
    const rect = row.getBoundingClientRect();
    row.classList.add(event.clientY < rect.top + rect.height / 2 ? "drag-target-before" : "drag-target-after");
  });
  editor.addEventListener("drop", event => {
    const row = event.target.closest?.("[data-manager-section]");
    if (!row || !draggingSectionKey) return;
    event.preventDefault();
    ensureSectionSettings();
    const targetKey = row.dataset.managerSection;
    const from = resumeState.sectionOrder.indexOf(draggingSectionKey);
    let to = resumeState.sectionOrder.indexOf(targetKey);
    if (from < 0 || to < 0 || draggingSectionKey === targetKey) return;
    const rect = row.getBoundingClientRect();
    const after = event.clientY >= rect.top + rect.height / 2;
    const [moved] = resumeState.sectionOrder.splice(from,1);
    to = resumeState.sectionOrder.indexOf(targetKey);
    resumeState.sectionOrder.splice(after ? to + 1 : to,0,moved);
    draggingSectionKey = "";
    commitState();
    toast("板块顺序已更新。右侧简历同步调整。");
  });
  editor.addEventListener("dragend", () => {
    draggingSectionKey = "";
    editor.querySelectorAll(".module-manager-row").forEach(row => row.classList.remove("is-dragging","drag-target-before","drag-target-after"));
  });
  document.getElementById("restoreSourceField").addEventListener("click", () => runUserAction(() => {
    const path = document.getElementById("sourceDialog").dataset.path;
    const evidence = fieldEvidence(path);
    if (!evidence) return;
    const {parent,key} = getField(path);
    parent[key] = evidence.originalValue ?? evidence.value;
    document.getElementById("sourceDialog").close();
    commitState();
    toast("已恢复解析时的原始值。");
  }));
}
function showSource(path) {
  const evidence = fieldEvidence(path);
  const title = document.getElementById("sourceDialogTitle");
  if (title) title.textContent = "字段来源";
  const blocks = resumeState.document?.pages.flatMap(page => page.blocks) || [];
  const ids = evidence?.sourceBlockIds || [];
  document.getElementById("sourceContent").textContent = `${evidence?.quote || ""}\n\n${ids.map(id => {
    const block = blocks.find(block => block.id === id);
    return block ? `${id} · 第 ${block.page || 1} 页 · ${block.sourceMethod}\n${block.text}` : id;
  }).join("\n\n")}`;
  document.getElementById("sourceDialog").dataset.path = path;
  document.getElementById("sourceDialog").showModal();
}
