let previewResizeObserver = null;
let previewZoomMode = "width";
let previewZoom = 1;
let previewControlsReady = false;
const A4_WIDTH_PX = 210 * 96 / 25.4;
const A4_HEIGHT_PX = 297 * 96 / 25.4;
const PREVIEW_CHROME_KEY = "resume-preview-chrome-collapsed-v2";
function computedFitPageScale() {
  const viewport = getElementById("paperViewport");
  if (!viewport) return 1;
  const width = Number(viewport.clientWidth) || A4_WIDTH_PX + 48;
  const height = Number(viewport.clientHeight) || A4_HEIGHT_PX + 52;
  const availableWidth = Math.max(220, width - 48);
  const availableHeight = Math.max(300, height - 52);
  return Math.max(.50, Math.min(1, availableWidth / A4_WIDTH_PX, availableHeight / A4_HEIGHT_PX));
}
function computedFitWidthScale() {
  const viewport = getElementById("paperViewport");
  if (!viewport) return 1;
  const width = Number(viewport.clientWidth) || A4_WIDTH_PX + 48;
  const availableWidth = Math.max(260, width - 44);
  return Math.max(.58, Math.min(1.08, availableWidth / A4_WIDTH_PX));
}
function applyPreviewZoom(scale = previewZoom, mode = previewZoomMode) {
  const sheet = getElementById("resumeSheet");
  if (!sheet) return;
  previewZoom = Math.max(.5, Math.min(1.35, Number(scale) || 1));
  previewZoomMode = mode;
  if (sheet.style?.setProperty) sheet.style.setProperty("--preview-scale", previewZoom.toFixed(3));
  else sheet.dataset.previewScale = previewZoom.toFixed(3);
  const value = getElementById("zoomValue");
  if (value) value.textContent = `${Math.round(previewZoom * 100)}%`;
  const fit = getElementById("zoomFit");
  const widthFit = getElementById("zoomWidth");
  if (fit) fit.classList.toggle("active", previewZoomMode === "fit");
  if (widthFit) widthFit.classList.toggle("active", previewZoomMode === "width");
}
function fitPreviewZoom() { applyPreviewZoom(computedFitPageScale(), "fit"); }
function fitPreviewWidth() { applyPreviewZoom(computedFitWidthScale(), "width"); }
function refitPreview() {
  if (previewZoomMode === "fit") fitPreviewZoom();
  else if (previewZoomMode === "width") fitPreviewWidth();
}
function setPreviewChromeCollapsed(collapsed, persistChoice = true) {
  const panel = getElementById("previewPanel");
  const button = getElementById("previewChromeToggle");
  if (!panel) return;
  panel.classList.toggle("preview-chrome-collapsed", Boolean(collapsed));
  if (button) {
    button.textContent = collapsed ? "展开工具" : "收起工具";
    button.setAttribute("aria-expanded", String(!collapsed));
  }
  if (persistChoice) {
    try { localStorage.setItem(PREVIEW_CHROME_KEY, collapsed ? "1" : "0"); } catch {}
  }
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(refitPreview);
  else refitPreview();
}
function initializePreviewControls() {
  if (previewControlsReady) return;
  previewControlsReady = true;
  const zoomOut = getElementById("zoomOut"), zoomIn = getElementById("zoomIn"), zoomFit = getElementById("zoomFit"), zoomWidth = getElementById("zoomWidth"), zoom100 = getElementById("zoom100"), zoomValue = getElementById("zoomValue");
  zoomOut?.addEventListener("click", () => applyPreviewZoom(previewZoom - .1, "manual"));
  zoomIn?.addEventListener("click", () => applyPreviewZoom(previewZoom + .1, "manual"));
  zoomFit?.addEventListener("click", fitPreviewZoom);
  zoomWidth?.addEventListener("click", fitPreviewWidth);
  zoomValue?.addEventListener("click", fitPreviewWidth);
  zoom100?.addEventListener("click", () => applyPreviewZoom(1, "manual"));
  const viewport = getElementById("paperViewport");
  viewport?.addEventListener("wheel", (event) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    applyPreviewZoom(previewZoom + (event.deltaY < 0 ? .08 : -.08), "manual");
  }, {passive:false});
  const chromeToggle = getElementById("previewChromeToggle");
  let collapsed = false;
  try {
    const saved = localStorage.getItem(PREVIEW_CHROME_KEY);
    if (saved === "0") collapsed = false;
    else if (saved === "1") collapsed = true;
  } catch {}
  setPreviewChromeCollapsed(collapsed, false);
  chromeToggle?.addEventListener("click", () => setPreviewChromeCollapsed(!getElementById("previewPanel")?.classList.contains("preview-chrome-collapsed")));
  fitPreviewWidth();
}
import { renderResumeEditor } from "./resume-editor.js";
import { currentResume, ensureResumeSchema, hasResumeContent, syncManualFactsFromResume } from "./resume-data.js";
import {
  resumeState,
  factCategoryLabels,
  selectedFacts,
  outputText,
  suggestionsByFactId,
  DEFAULT_SECTION_ORDER,
} from "./state.js";
import { getElementById, escape } from "./ui.js";
import { metrics, reorderByJobRelevance } from "./job-match.js";
import { persist } from "./storage.js";
import { applyCanvasLayout } from "./canvas-editor.js";
import { applyTemplatePreset, syncTemplateSelect } from "./template-library.js";
function previewText(text) {
  if (!resumeState.privacy) return String(text);
  let result = String(text);
  for (const value of [resumeState.profile.phone, resumeState.profile.email])
    if (value) result = result.split(value).join("[联系方式已隐藏]");
  return result
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[邮箱已隐藏]")
    .replace(/(?:\+?86[\s-]?)?1[3-9](?:[\s-]?\d){9}(?!\d)/g, "[手机号已隐藏]");
}
function syncFields() {
  getElementById("companyInput").value = resumeState.company;
  getElementById("roleInput").value = resumeState.role;
  getElementById("jdInput").value = resumeState.jd;
  getElementById("privacyToggle").checked = resumeState.privacy;
  syncTemplateSelect(getElementById("templateSelect"), resumeState.template);
}
function renderMetrics(resumeMetrics) {
  getElementById("structureScore").textContent =
    resumeMetrics.structure === null ? "—" : `${resumeMetrics.structure} / 100`;
  getElementById("matchScore").textContent =
    resumeMetrics.coverage === null ? "—" : `${resumeMetrics.coverage}%`;
  getElementById("keywordScore").textContent =
    `${resumeMetrics.hit.length} / ${resumeMetrics.keys.length}`;
  getElementById("keywordList").innerHTML = resumeMetrics.keys
    .map(
      (keyword) =>
        `<span class="${resumeMetrics.hit.includes(keyword) ? "hit" : "missing"}">${escape(keyword)} ${resumeMetrics.hit.includes(keyword) ? "✓" : "待补证据"}</span>`,
    )
    .join("");
  const review = resumeMetrics.evaluation;
  if (!review) return;
  const overall = getElementById("aiOverallScore");
  if (overall) overall.textContent = hasResumeContent() ? String(review.total) : "—";
  const scope = getElementById("aiScoreScope");
  if (scope) scope.textContent = review.hasTarget ? "综合质量分：已计入目标岗位相关性。" : "通用版基础质量分：填写 JD 后加入岗位相关性。";
  const updateDimension = (key, elementKey) => {
    const dimension = review.dimensions[key];
    const value = getElementById(`score${elementKey}Value`);
    const bar = getElementById(`score${elementKey}Bar`);
    if (!dimension.available && key === "relevance") {
      if (value) value.textContent = "待填写 JD";
      if (bar) bar.style.width = "0%";
      return;
    }
    if (value) value.textContent = `${dimension.score} / ${dimension.max}`;
    if (bar) bar.style.width = `${Math.round(dimension.score / dimension.max * 100)}%`;
  };
  updateDimension("completeness","Completeness");
  updateDimension("evidence","Evidence");
  updateDimension("readability","Readability");
  updateDimension("trust","Trust");
  updateDimension("relevance","Relevance");
  const note = getElementById("aiScoreNote");
  if (note) note.textContent = review.note;
}
function renderEmptyResume(resumePreviewElement) {
  resumePreviewElement.innerHTML =
    '<div class="paper-empty"><span class="paper-icon">▤</span><h3>这里，将是你的下一份简历。</h3><p>上传或粘贴经历后，实时预览会出现在这里。<br>从空白开始，只写属于你的事实。</p><button class="button primary" data-import>导入我的简历 →</button></div>';
}
function directEdit(path, value, role = "body", extraClass = "") {
  return `<span class="resume-direct-edit ${extraClass}" data-edit-path="${escape(path)}" data-edit-role="${escape(role)}" contenteditable="true" spellcheck="false" role="textbox">${safeText(value)}</span>`;
}
function directSectionTitle(key, title) {
  return `<span class="resume-direct-edit section-title-edit" data-edit-section-title="${escape(key)}" data-edit-role="heading" contenteditable="true" spellcheck="false" role="textbox">${safeText(title)}</span>`;
}
function joinedEditable(fields, basePath, role = "entryHeading") {
  return fields.map(([key,value]) => value ? directEdit(`${basePath}.${key}`,value,role) : "").filter(Boolean).join('<span class="editable-separator" aria-hidden="true"> | </span>');
}
function buildResumeHeader(resume) {
  const profile = resume.basicInfo;
  const contacts = [
    ...(resumeState.privacy ? [] : [["basicInfo.phone",profile.phone],["basicInfo.email",profile.email]]),
    ["basicInfo.location",profile.location],["basicInfo.website",profile.website]
  ].filter(([,value]) => value);
  const photo = profile.photo ? `<div class="resume-photo"><img src="${escape(profile.photo)}" alt="个人证件照"></div>` : `<div class="resume-photo placeholder" aria-label="未上传照片"><span>照片</span></div>`;
  return `${resumeState.demo ? '<div class="demo-banner">虚构演示资料 · 不用于真实投递</div>' : ""}<header class="resume-header"><div class="resume-identity"><h3>${directEdit("basicInfo.name",profile.name || "请补充姓名","name")}</h3><address>${contacts.map(([path,value]) => directEdit(path,value,"body","contact-edit")).join("")}</address></div>${photo}</header>`;
}
function resumeSection(title, className, body, key = "") {
  return `<section class="resume-section ${className}"${key ? ` data-section-key="${escape(key)}"` : ""}><h4>${key ? directSectionTitle(key,title) : `<span>${title}</span>`}</h4>${body || '<div class="resume-section-empty">暂无内容</div>'}</section>`;
}
function safeText(value) { return escape(previewText(value)); }
function datesHtml(entry, basePath) {
  const parts = [];
  if (entry.startDate) parts.push(directEdit(`${basePath}.startDate`,entry.startDate,"body","date-edit"));
  if (entry.endDate) parts.push(directEdit(`${basePath}.endDate`,entry.endDate,"body","date-edit"));
  return `<time>${parts.join('<span class="date-separator" aria-hidden="true">—</span>')}</time>`;
}
function buildExperienceSection(title, className, entries, fields, sectionKey) {
  return resumeSection(title,className,entries.map((entry,index) => {
    const base = `${sectionKey}.${index}`;
    return `<div class="resume-entry"><div class="resume-entry-title"><b>${joinedEditable(fields.map(field => [field,entry[field]]),base)}</b>${datesHtml(entry,base)}</div>${entry.bullets.length ? `<ul class="resume-bullets">${entry.bullets.map((bullet,bulletIndex) => `<li>${directEdit(`${base}.bullets.${bulletIndex}`,bullet,"body","bullet-edit")}</li>`).join("")}</ul>` : ""}</div>`;
  }).join(""),sectionKey === "internships" ? "internship" : "project",sectionKey);
}
const SKILL_GROUP_LABELS = {skills:"技能",certificates:"证书",languages:"语言",awards:"荣誉"};
function buildSkillGroups(skillsCertificates) {
  return Object.entries(SKILL_GROUP_LABELS).map(([group,label]) => {
    const values = (skillsCertificates[group] || []).filter(Boolean);
    if (!values.length) return "";
    return `<div class="skill-category" data-skill-category="${group}"><span class="skill-category-label">${label}</span><div class="skill-category-values">${values.map((value,index) => `<p>${directEdit(`skillsCertificates.${group}.${index}`,value,"body")}</p>`).join("")}</div></div>`;
  }).filter(Boolean).join("");
}
function customSectionById(key) { return (resumeState.customSections || []).find(section => section.id === key); }
function displaySectionTitle(key) {
  const defaults = {education:"教育经历",internships:"实习经历",projects:"项目经历",skillsCertificates:"技能、证书及其他",summary:"个人总结"};
  return customSectionById(key)?.title || resumeState.sectionTitles?.[key] || defaults[key] || "自定义板块";
}
function activeSectionOrder() {
  const customIds = (resumeState.customSections || []).map(section => section.id);
  const allowed = new Set([...DEFAULT_SECTION_ORDER,...customIds]);
  const order = Array.isArray(resumeState.sectionOrder) ? resumeState.sectionOrder.filter(key => allowed.has(key)) : [];
  for (const key of DEFAULT_SECTION_ORDER) if (!order.includes(key)) order.push(key);
  for (const key of customIds) if (!order.includes(key)) order.push(key);
  const hidden = new Set(Array.isArray(resumeState.hiddenSections) ? resumeState.hiddenSections : []);
  return order.filter(key => !hidden.has(key));
}
function buildCustomSection(key) {
  const section = customSectionById(key);
  if (!section) return "";
  const sectionIndex = (resumeState.customSections || []).findIndex(item => item.id === key);
  const body = (section.items || []).map((entry,itemIndex) => {
    const base = `customSections.${sectionIndex}.items.${itemIndex}`;
    const title = joinedEditable([["heading",entry.heading],["subheading",entry.subheading]],base);
    return `<div class="resume-entry"><div class="resume-entry-title"><b>${title}</b>${datesHtml(entry,base)}</div>${entry.bullets?.length ? `<ul class="resume-bullets">${entry.bullets.map((bullet,bulletIndex) => `<li>${directEdit(`${base}.bullets.${bulletIndex}`,bullet,"body","bullet-edit")}</li>`).join("")}</ul>` : ""}</div>`;
  }).join("");
  return resumeSection(displaySectionTitle(key),`section-custom section-${escape(key)}`,body,key);
}
function buildResumeHtml() {
  const resume = currentResume();
  const sectionBuilders = {
    education: () => resumeSection(displaySectionTitle("education"),"section-education",resume.education.map((entry,index) => {
      const base = `education.${index}`;
      return `<div class="resume-entry education-entry"><div class="education-header"><b>${joinedEditable([["school",entry.school],["major",entry.major],["degree",entry.degree]],base)}</b>${datesHtml(entry,base)}</div>${entry.description ? `<p>${directEdit(`${base}.description`,entry.description,"body","multiline-edit")}</p>` : ""}</div>`;
    }).join(""),"education"),
    internships: () => buildExperienceSection(displaySectionTitle("internships"),"section-internship",resume.internships,["company","position"],"internships"),
    projects: () => buildExperienceSection(displaySectionTitle("projects"),"section-project",resume.projects,["name","role"],"projects"),
    skillsCertificates: () => resumeSection(displaySectionTitle("skillsCertificates"),"section-skills",buildSkillGroups(resume.skillsCertificates),"skillsCertificates"),
    summary: () => resumeSection(displaySectionTitle("summary"),"section-summary",resume.summary ? `<div class="resume-summary">${directEdit("summary",resume.summary,"body","multiline-edit")}</div>` : "","summary"),
  };
  return [buildResumeHeader(resume),...activeSectionOrder().map(key => sectionBuilders[key] ? sectionBuilders[key]() : buildCustomSection(key)).filter(Boolean)].join("");
}
function applyPageDensity(resumePreviewElement) {
  resumePreviewElement.classList.remove("compact", "dense");
  const contentHeight = Math.max(resumePreviewElement.scrollHeight,resumePreviewElement.getBoundingClientRect().height / (previewZoom || 1));
  const pages = Math.max(1,Math.ceil((contentHeight - 2) / A4_HEIGHT_PX));
  resumePreviewElement.dataset.pages = String(pages);
  resumePreviewElement.dataset.overflow = "false";
  getElementById("compactResume").hidden = pages <= 1;
  getElementById("pageStatus").textContent = pages === 1 ? "A4 · 1 页" : `A4 · ${pages} 页`;
  getElementById("pageStatus").classList.toggle("warning", pages > 2);
}
function renderPreview() {
  renderMetrics(metrics());
  const resumePreviewElement = getElementById("resumeSheet");
  initializePreviewControls();
  resumePreviewElement.classList.remove("compact", "dense");
  applyTemplatePreset(resumePreviewElement, resumeState.template);
  if (!hasResumeContent()) {
    renderEmptyResume(resumePreviewElement);
    applyCanvasLayout();
    getElementById("pageStatus").textContent = "A4 预览";
    getElementById("pageStatus").classList.remove("warning");
    return;
  }
  resumePreviewElement.innerHTML = buildResumeHtml();
  applyCanvasLayout();
  if (typeof ResizeObserver === "function" && !previewResizeObserver) {
    previewResizeObserver = new ResizeObserver(() => {
      refitPreview();
    });
    previewResizeObserver.observe(getElementById("paperViewport"));
  }
  refitPreview();
  if (typeof requestAnimationFrame === "function")
    requestAnimationFrame(() => applyPageDensity(resumePreviewElement));
  else applyPageDensity(resumePreviewElement);
}
function render() {
  const hasMasterResume = hasResumeContent();
  getElementById("vaultTitle").textContent = hasMasterResume
    ? `${resumeState.profile.name || "你的"} · 主简历`
    : "先建立一份主简历";
  getElementById("vaultMeta").textContent = hasMasterResume
    ? (resumeState.facts.length ? `${resumeState.facts.length} 条来源记录 · 后续岗位版本直接复用${resumeState.demo ? " · 虚构演示" : ""}` : "资料已自动保存 · 后续岗位版本无需重复填写")
    : "手动填写为主；文件解析作为可选导入方式";
  getElementById("factCount").textContent = resumeState.facts.length;
  getElementById("targetSummary").textContent =
    [resumeState.company, resumeState.role].filter(Boolean).join(" · ") ||
    "填写 JD，查看关键词覆盖";
  const modeBadge = getElementById("modeBadge");
  modeBadge.textContent = resumeState.demo
    ? "虚构演示"
    : modeBadge.dataset.aiAvailable === "true"
      ? `本机 AI · ${modeBadge.dataset.aiModel || "已连接"}`
      : modeBadge.dataset.aiAvailable === "false"
        ? "AI 未连接 · 规则模式"
        : "正在检测 AI";
  getElementById("factList").innerHTML = resumeState.facts.length
    ? resumeState.facts
        .map(
          (fact, factIndex) =>
            `<label class="evidence-card ${resumeState.selected.includes(fact.id) ? "selected" : ""}"><span class="evidence-index">${String(factIndex + 1).padStart(2, "0")}</span><span class="evidence-body"><b>${escape(fact.title)}</b><small>${escape(fact.raw)}</small><em>${escape(fact.id)} · ${factCategoryLabels[fact.kind] || "其他"} · 来自原文</em></span><input type="checkbox" data-fact="${escape(fact.id)}" aria-label="选用 ${escape(fact.title)}" ${resumeState.selected.includes(fact.id) ? "checked" : ""}></label>`,
        )
        .join("")
    : '<div class="empty-card">底库是空的。上传后先核对原文，再选择要展示的经历。</div>';
  getElementById("suggestionList").innerHTML = resumeState.facts.length
    ? selectedFacts()
        .map((fact) => {
          const proposal =
            suggestionsByFactId[fact.id] || reorderByJobRelevance(fact);
          suggestionsByFactId[fact.id] = proposal;
          const accepted = resumeState.edits[fact.id] === proposal;
          const visiblyDifferent = proposal.replace(/\s+/g,"") !== fact.raw.replace(/\s+/g,"");
          if (!visiblyDifferent) return `<article class="suggestion-card no-safe-rewrite"><div class="suggestion-heading"><b>${escape(fact.title)}</b><span>需要补充事实</span></div><div class="safe-rewrite-note"><b>这条内容暂不自动改写</b><p>原文较短或缺少可拆分的行动、方法、结果。继续自动润色容易产生无依据内容，请补充真实细节后再试。</p></div><div class="suggestion-actions"><button class="text-button" data-edit="${escape(fact.id)}">补充 / 自己编辑</button>${resumeState.edits[fact.id] ? `<button class="text-button" data-revert="${escape(fact.id)}">恢复原文</button>` : ""}</div></article>`;
          return `<article class="suggestion-card"><div class="suggestion-heading"><b>${escape(fact.title)}</b><span>${accepted ? "已接受" : "待确认候选"}</span></div><div class="comparison"><div><span class="comparison-label">原始事实 · ${escape(fact.id)}</span><p>${escape(fact.raw)}</p></div><div><span class="comparison-label after">${accepted ? "当前表述" : "候选表述 · 原文保护"}</span><p>${escape(proposal)}</p></div></div><div class="suggestion-actions"><button class="mini-button accept-button" data-accept="${escape(fact.id)}" ${accepted ? "disabled" : ""}>${accepted ? "✓ 已接受" : "接受修改"}</button><button class="mini-button" data-regenerate="${escape(fact.id)}">换个结构</button><button class="text-button" data-edit="${escape(fact.id)}">自己编辑</button>${resumeState.edits[fact.id] ? `<button class="text-button" data-revert="${escape(fact.id)}">恢复原文</button>` : ""}</div></article>`;
        })
        .join("") ||
      '<div class="empty-card">当前没有选中经历。请在事实底库选择。</div>'
    : '<div class="empty-card"><span>✦</span><h3>从你的经历开始</h3><p>上传简历后，我会在这里展示原文与整理建议。<br>你确认，右侧预览才会变化。</p><button class="mini-button" data-import>上传 / 粘贴资料</button></div>';
  renderResumeEditor();
  renderPreview();
}
function textResume() {
  const resume = currentResume();
  const basic = resume.basicInfo;
  const blocks = [resumeState.demo ? "虚构演示资料，不用于真实投递" : "", basic.name, ...(resumeState.privacy ? [] : [basic.phone,basic.email]), basic.location, basic.website].filter(Boolean);
  const sectionText = {
    education: () => [displaySectionTitle("education"),...resume.education.map(entry => [entry.school,entry.major,entry.degree,entry.startDate,entry.endDate,entry.description].filter(Boolean).join(" | "))],
    internships: () => [displaySectionTitle("internships"),...resume.internships.map(entry => [entry.company,entry.position,entry.startDate,entry.endDate,...entry.bullets].filter(Boolean).join("\n"))],
    projects: () => [displaySectionTitle("projects"),...resume.projects.map(entry => [entry.name,entry.role,entry.startDate,entry.endDate,...entry.bullets].filter(Boolean).join("\n"))],
    skillsCertificates: () => [displaySectionTitle("skillsCertificates"),...Object.entries(SKILL_GROUP_LABELS).flatMap(([key,label]) => (resume.skillsCertificates[key] || []).length ? [`${label}：${resume.skillsCertificates[key].join("；")}`] : [])],
    summary: () => [displaySectionTitle("summary"),resume.summary],
  };
  for (const key of activeSectionOrder()) {
    const custom = customSectionById(key);
    if (custom) blocks.push(displaySectionTitle(key),...(custom.items || []).map(entry => [entry.heading,entry.subheading,entry.startDate,entry.endDate,...(entry.bullets || [])].filter(Boolean).join("\n")));
    else blocks.push(...(sectionText[key]?.() || []).filter(Boolean));
  }
  return previewText(blocks.filter(Boolean).join("\n\n"));
}

export function commitState(renderView = render) {
  ensureResumeSchema();
  syncManualFactsFromResume();
  renderView();
  persist();
}
export { previewText, syncFields, renderPreview, render, textResume, initializePreviewControls, fitPreviewZoom, fitPreviewWidth };
