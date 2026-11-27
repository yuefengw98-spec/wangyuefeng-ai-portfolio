import { resumeState } from "./state.js";
import { persist } from "./storage.js";
import { getElementById, toast } from "./ui.js";
import { setResumeFieldValue, setResumeSectionTitle } from "./resume-editor.js";

const DEFAULT_CANVAS_LAYOUT = Object.freeze({
  margin: 13,
  bodySize: 10.5,
  lineHeight: 1.42,
  sectionGap: 3.7,
  headingSize: 12,
  photoSize: 25,
  nameSize: 23,
  cjkBodyFont: "simsun",
  cjkHeadingFont: "simhei",
  latinFont: "times",
  headingStyleVersion: 1,
  sectionOffsets: {
    education: 0,
    internship: 0,
    project: 0,
    skills: 0,
    summary: 0,
  },
  textOverrides: {},
  inlineFormats: {},
});

const FONT_STACKS = Object.freeze({
  cjkBody: {
    simsun: '"SimSun","Songti SC","Noto Serif CJK SC"',
    simhei: '"SimHei","Heiti SC","Noto Sans CJK SC"',
    yahei: '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC"',
    kaiti: '"KaiTi","STKaiti","Kaiti SC"',
    fangsong: '"FangSong","STFangsong","FangSong_GB2312"',
  },
  cjkHeading: {
    simhei: '"SimHei","Heiti SC","Noto Sans CJK SC"',
    simsun: '"SimSun","Songti SC","Noto Serif CJK SC"',
    yahei: '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC"',
    kaiti: '"KaiTi","STKaiti","Kaiti SC"',
    fangsong: '"FangSong","STFangsong","FangSong_GB2312"',
  },
  latin: {
    times: '"Times New Roman","TeX Gyre Termes","Liberation Serif"',
    arial: 'Arial,"Helvetica Neue",Helvetica',
    calibri: 'Calibri,Carlito,Arial',
    georgia: 'Georgia,"Times New Roman"',
  },
});

const SECTION_LABELS = {
  education: "教育经历",
  internship: "实习经历",
  project: "项目经历",
  skills: "技能、证书及其他",
  summary: "个人总结",
};

let canvasReady = false;
let canvasMode = false;
let selectedSection = "";
let selectedTextKey = "";
let selectedTextRole = "";
let selectedTextLabel = "";
let activeTextRange = null;
let rerender = null;
let refit = null;
let commitStateFn = null;
let directEditDirty = false;

function queueRefit() {
  if (!refit) return;
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(refit);
  else refit();
}
function hasClass(element, name) {
  if (!element) return false;
  if (element.classList?.contains) return element.classList.contains(name);
  return element.classes instanceof Set ? element.classes.has(name) : false;
}
function cloneDefaults() { return JSON.parse(JSON.stringify(DEFAULT_CANVAS_LAYOUT)); }

export function ensureCanvasLayout() {
  const existing = resumeState.canvasLayout && typeof resumeState.canvasLayout === "object" ? resumeState.canvasLayout : {};
  const needsHeadingMigration = existing.headingStyleVersion !== 1;
  const next = {
    ...cloneDefaults(),
    ...existing,
    sectionOffsets: {
      ...DEFAULT_CANVAS_LAYOUT.sectionOffsets,
      ...(existing.sectionOffsets || {}),
    },
    textOverrides: {
      ...(existing.textOverrides || {}),
    },
    inlineFormats: {
      ...(existing.inlineFormats || {}),
    },
  };
  for (const [key, fallback] of Object.entries(DEFAULT_CANVAS_LAYOUT)) {
    if (["sectionOffsets","textOverrides","inlineFormats"].includes(key) || typeof fallback === "string") continue;
    const value = Number(next[key]);
    next[key] = Number.isFinite(value) ? value : fallback;
  }
  next.cjkBodyFont = FONT_STACKS.cjkBody[next.cjkBodyFont] ? next.cjkBodyFont : DEFAULT_CANVAS_LAYOUT.cjkBodyFont;
  next.cjkHeadingFont = FONT_STACKS.cjkHeading[next.cjkHeadingFont] ? next.cjkHeadingFont : DEFAULT_CANVAS_LAYOUT.cjkHeadingFont;
  next.latinFont = FONT_STACKS.latin[next.latinFont] ? next.latinFont : DEFAULT_CANVAS_LAYOUT.latinFont;
  if (needsHeadingMigration) {
    next.cjkHeadingFont = "simhei";
    const titleKey = /^(?:field:basicInfo\.name|section-title:|field:(?:education|internships|projects)\.\d+\.(?:school|major|degree|company|position|name|role)$)/;
    for (const [key, override] of Object.entries(next.textOverrides)) {
      if (!titleKey.test(key) || !override || typeof override !== "object") continue;
      next.textOverrides[key] = {...override,cjkFont:"simhei",fontWeight:400};
    }
    next.headingStyleVersion = 1;
  }
  resumeState.canvasLayout = next;
  return next;
}

function sectionKeyFromElement(element) {
  if (!element) return "";
  if (element.classList.contains("section-education")) return "education";
  if (element.classList.contains("section-internship")) return "internship";
  if (element.classList.contains("section-project")) return "project";
  if (element.classList.contains("section-skills")) return "skills";
  if (element.classList.contains("section-summary")) return "summary";
  return element.dataset?.canvasSection || "";
}
function setCssNumber(sheet, name, value, unit = "") {
  const rendered = `${Number(value)}${unit}`;
  if (sheet.style?.setProperty) sheet.style.setProperty(name, rendered);
  else {
    sheet.dataset ||= {};
    sheet.dataset[name.replace(/^--/, "").replace(/-([a-z])/g, (_,letter) => letter.toUpperCase())] = rendered;
  }
}
function shortText(element, fallback = "当前文字") {
  const text = String(element?.textContent || "").replace(/\s+/g," ").trim();
  if (!text) return fallback;
  return text.length > 15 ? `${text.slice(0,15)}…` : text;
}
function markTarget(element, key, role, label) {
  if (!element) return;
  element.dataset.formatKey = key;
  element.dataset.formatRole = role;
  element.dataset.formatLabel = label || shortText(element);
  element.classList.add("canvas-format-target");
}
function decorateTextTargets(sheet) {
  if (!sheet?.querySelectorAll) return;
  const directTargets = [...sheet.querySelectorAll(".resume-direct-edit[data-edit-path],.resume-direct-edit[data-edit-section-title]")];
  directTargets.forEach((node,index) => {
    const key = node.dataset.editPath ? `field:${node.dataset.editPath}` : `section-title:${node.dataset.editSectionTitle || index}`;
    const role = node.dataset.editRole || "body";
    markTarget(node,key,role,shortText(node,role === "heading" ? "板块标题" : "当前文字"));
  });
  const name = sheet.querySelector(".resume-header h3");
  if (name && !name.querySelector("[data-format-key]")) markTarget(name, "header:name", "name", "姓名");
  const contacts = sheet.querySelector(".resume-header address");
  if (contacts && !contacts.querySelector("[data-format-key]")) markTarget(contacts, "header:contact", "body", "联系方式");
  const sections = [...sheet.querySelectorAll(".resume-section")];
  sections.forEach((section, sectionIndex) => {
    const sectionKey = sectionKeyFromElement(section) || section.dataset.sectionKey || `section-${sectionIndex}`;
    const heading = section.querySelector(":scope > h4");
    if (heading && !heading.querySelector("[data-format-key]")) markTarget(heading, `${sectionKey}:section-title`, "heading", `${shortText(heading,"板块")} · 标题`);
  });
}
function getOverride(key) {
  return ensureCanvasLayout().textOverrides?.[key] || null;
}
function applySingleOverride(element, override) {
  if (!element?.style) return;
  element.style.removeProperty("font-size");
  element.style.removeProperty("line-height");
  element.style.removeProperty("font-weight");
  element.style.removeProperty("font-family");
  if (!override) return;
  if (override.fontSize) element.style.setProperty("font-size", `${Number(override.fontSize)}pt`, "important");
  if (override.lineHeight) element.style.setProperty("line-height", String(Number(override.lineHeight)), "important");
  if (override.fontWeight) element.style.setProperty("font-weight", String(override.fontWeight), "important");
  const cjk = FONT_STACKS.cjkBody[override.cjkFont] || FONT_STACKS.cjkHeading[override.cjkFont];
  const latin = FONT_STACKS.latin[override.latinFont];
  if (cjk || latin) element.style.setProperty("font-family", `${latin || '"Times New Roman"'},${cjk || '"SimSun"'},sans-serif`, "important");
}
function inlineStyleSignature(style) {
  return JSON.stringify(Object.fromEntries(Object.entries(style || {}).sort(([a],[b]) => a.localeCompare(b))));
}
function applyInlineFormatsToTarget(target, ranges, layout) {
  if (!target || target.matches?.(":focus") || !Array.isArray(ranges) || !ranges.length) return;
  const text = String(target.textContent || "");
  if (!text) return;
  const characterStyles = Array.from({length:text.length},() => ({}));
  for (const range of ranges) {
    const start = Math.max(0,Math.min(text.length,Number(range.start) || 0));
    const end = Math.max(start,Math.min(text.length,Number(range.end) || 0));
    const style = range.style && typeof range.style === "object" ? range.style : {};
    for (let index=start; index<end; index+=1) Object.assign(characterStyles[index],style);
  }
  const fragment = document.createDocumentFragment();
  let runStart = 0;
  while (runStart < text.length) {
    const signature = inlineStyleSignature(characterStyles[runStart]);
    let runEnd = runStart + 1;
    while (runEnd < text.length && inlineStyleSignature(characterStyles[runEnd]) === signature) runEnd += 1;
    const value = text.slice(runStart,runEnd);
    const style = characterStyles[runStart];
    if (!Object.keys(style).length) fragment.append(document.createTextNode(value));
    else {
      const span = document.createElement("span");
      span.dataset.inlineFormat = "1";
      span.textContent = value;
      if (style.fontSize) span.style.fontSize = `${Number(style.fontSize)}pt`;
      if (style.lineHeight) span.style.lineHeight = String(Number(style.lineHeight));
      if (style.fontWeight) span.style.fontWeight = String(style.fontWeight);
      const cjk = FONT_STACKS.cjkBody[style.cjkFont] || FONT_STACKS.cjkHeading[style.cjkFont] || FONT_STACKS.cjkBody[layout.cjkBodyFont];
      const latin = FONT_STACKS.latin[style.latinFont] || FONT_STACKS.latin[layout.latinFont];
      if (style.cjkFont || style.latinFont) span.style.fontFamily = `${latin},${cjk},sans-serif`;
      fragment.append(span);
    }
    runStart = runEnd;
  }
  target.replaceChildren(fragment);
}
function applyInlineFormats(sheet) {
  const layout = ensureCanvasLayout();
  for (const target of sheet.querySelectorAll?.("[data-format-key]") || []) {
    const ranges = layout.inlineFormats?.[target.dataset.formatKey];
    if (ranges?.length) applyInlineFormatsToTarget(target,ranges,layout);
  }
}
function applyTextOverrides(sheet) {
  const layout = ensureCanvasLayout();
  decorateTextTargets(sheet);
  const targets = [...sheet.querySelectorAll("[data-format-key]")];
  for (const target of targets) {
    applySingleOverride(target, layout.textOverrides?.[target.dataset.formatKey]);
    target.classList.toggle("canvas-text-selected", canvasMode && selectedTextKey === target.dataset.formatKey);
  }
  applyInlineFormats(sheet);
}

export function applyCanvasLayout() {
  const sheet = getElementById("resumeSheet");
  if (!sheet) return;
  const layout = ensureCanvasLayout();
  sheet.classList.add("canvas-custom-layout");
  setCssNumber(sheet, "--canvas-margin", layout.margin, "mm");
  setCssNumber(sheet, "--canvas-body-size", layout.bodySize, "pt");
  setCssNumber(sheet, "--canvas-line-height", layout.lineHeight);
  setCssNumber(sheet, "--canvas-section-gap", layout.sectionGap, "mm");
  setCssNumber(sheet, "--canvas-heading-size", layout.headingSize, "pt");
  setCssNumber(sheet, "--canvas-photo-width", layout.photoSize, "mm");
  setCssNumber(sheet, "--canvas-photo-height", layout.photoSize * 1.4, "mm");
  setCssNumber(sheet, "--canvas-name-size", layout.nameSize, "pt");
  sheet.style?.setProperty?.("--canvas-cjk-body-font", FONT_STACKS.cjkBody[layout.cjkBodyFont]);
  sheet.style?.setProperty?.("--canvas-cjk-heading-font", FONT_STACKS.cjkHeading[layout.cjkHeadingFont]);
  sheet.style?.setProperty?.("--canvas-latin-font", FONT_STACKS.latin[layout.latinFont]);
  const sections = typeof sheet.querySelectorAll === "function" ? sheet.querySelectorAll(".resume-section") : [];
  for (const section of sections) {
    const key = sectionKeyFromElement(section);
    if (key) {
      section.dataset.canvasSection = key;
      section.style?.setProperty?.("--canvas-section-offset", `${Number(layout.sectionOffsets[key] || 0)}mm`);
      section.classList?.toggle?.("canvas-section-selected", canvasMode && !selectedTextKey && selectedSection === key);
    }
  }
  sheet.classList.toggle("canvas-edit-mode", canvasMode);
  applyTextOverrides(sheet);
  syncControls();
}

function numberFromComputed(element, property, fallback) {
  if (!element || typeof getComputedStyle !== "function") return fallback;
  const value = parseFloat(getComputedStyle(element)[property]);
  return Number.isFinite(value) ? value : fallback;
}
function selectedTarget() {
  if (!selectedTextKey) return null;
  const sheet = getElementById("resumeSheet");
  if (!sheet?.querySelectorAll) return null;
  return [...sheet.querySelectorAll("[data-format-key]")].find(node => node.dataset.formatKey === selectedTextKey) || null;
}
function textOffsetWithin(root,node,offset) {
  try {
    const probe = document.createRange();
    probe.selectNodeContents(root);
    probe.setEnd(node,offset);
    return probe.toString().length;
  } catch { return 0; }
}
function captureTextSelection() {
  const selection = window.getSelection?.();
  if (!selection?.rangeCount || selection.isCollapsed) return false;
  const range = selection.getRangeAt(0);
  const startElement = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement;
  const endElement = range.endContainer.nodeType === Node.ELEMENT_NODE ? range.endContainer : range.endContainer.parentElement;
  const editable = startElement?.closest?.(".resume-direct-edit[contenteditable=true]");
  if (!editable || !editable.contains(endElement)) return false;
  const key = editable.dataset.formatKey || (editable.dataset.editPath ? `field:${editable.dataset.editPath}` : `section-title:${editable.dataset.editSectionTitle || ""}`);
  const start = textOffsetWithin(editable,range.startContainer,range.startOffset);
  const end = textOffsetWithin(editable,range.endContainer,range.endOffset);
  if (!key || end <= start) return false;
  activeTextRange = {key,start,end};
  selectedTextKey = key;
  selectedTextRole = editable.dataset.formatRole || editable.dataset.editRole || "body";
  selectedTextLabel = `已选 ${end-start} 个字`;
  syncControls();
  return true;
}
function selectedInlineStyle() {
  if (!activeTextRange || activeTextRange.key !== selectedTextKey) return {};
  const ranges = ensureCanvasLayout().inlineFormats?.[selectedTextKey] || [];
  return ranges.filter(range => Number(range.start) <= activeTextRange.start && Number(range.end) >= activeTextRange.end).reduce((style,range) => ({...style,...(range.style || {})}),{});
}
function fallbackForRole(role) {
  const layout = ensureCanvasLayout();
  if (role === "name") return { cjkFont: layout.cjkHeadingFont, latinFont: layout.latinFont, fontSize: layout.nameSize, lineHeight: 1.15, fontWeight: 400 };
  if (role === "heading") return { cjkFont: layout.cjkHeadingFont, latinFont: layout.latinFont, fontSize: layout.headingSize, lineHeight: 1.25, fontWeight: 400 };
  if (role === "entryHeading") return { cjkFont: layout.cjkHeadingFont, latinFont: layout.latinFont, fontSize: 10.3, lineHeight: 1.35, fontWeight: 400 };
  return { cjkFont: layout.cjkBodyFont, latinFont: layout.latinFont, fontSize: layout.bodySize, lineHeight: layout.lineHeight, fontWeight: 400 };
}
function currentFormatState() {
  const layout = ensureCanvasLayout();
  if (!selectedTextKey) return { cjkFont: layout.cjkBodyFont, latinFont: layout.latinFont, fontSize: layout.bodySize, lineHeight: layout.lineHeight, fontWeight: 400 };
  const fallback = fallbackForRole(selectedTextRole);
  const override = {...(layout.textOverrides?.[selectedTextKey] || {}),...selectedInlineStyle()};
  const target = selectedTarget();
  return {
    cjkFont: override.cjkFont || fallback.cjkFont,
    latinFont: override.latinFont || fallback.latinFont,
    fontSize: override.fontSize || numberFromComputed(target,"fontSize",fallback.fontSize) * 72 / 96,
    lineHeight: override.lineHeight || (() => {
      if (!target || typeof getComputedStyle !== "function") return fallback.lineHeight;
      const style = getComputedStyle(target), fs = parseFloat(style.fontSize), lh = parseFloat(style.lineHeight);
      return Number.isFinite(fs) && Number.isFinite(lh) && fs ? lh / fs : fallback.lineHeight;
    })(),
    fontWeight: override.fontWeight || fallback.fontWeight,
  };
}
function setControl(id, value) {
  const input = getElementById(id);
  if (input && document.activeElement !== input && value !== undefined && value !== null) input.value = String(Math.round(Number(value)*100)/100);
}
function setSelect(id, value) {
  const select = getElementById(id);
  if (select && document.activeElement !== select && value) select.value = String(value);
}
function syncControls() {
  const layout = ensureCanvasLayout();
  const fmt = currentFormatState();
  setControl("canvasBodySize", fmt.fontSize);
  setControl("canvasLineHeight", fmt.lineHeight);
  setSelect("canvasCjkBodyFont", fmt.cjkFont);
  setSelect("canvasLatinFont", fmt.latinFont);
  setControl("canvasMargin", layout.margin);
  setControl("canvasSectionGap", layout.sectionGap);
  setControl("canvasHeadingSize", layout.headingSize);
  setControl("canvasPhotoSize", layout.photoSize);
  setControl("canvasNameSize", layout.nameSize);
  setSelect("canvasCjkHeadingFont", layout.cjkHeadingFont);
  const offset = selectedSection ? layout.sectionOffsets[selectedSection] || 0 : 0;
  setControl("canvasSectionOffset", offset);
  const offsetInput = getElementById("canvasSectionOffset");
  if (offsetInput) offsetInput.disabled = !selectedSection;
  const sectionLabel = getElementById("canvasSelectedLabel");
  if (sectionLabel) sectionLabel.textContent = selectedSection ? `${SECTION_LABELS[selectedSection] || "当前模块"}上方留白` : "点击画布中的模块";
  const selectedLabel = getElementById("canvasSelectedTextLabel");
  if (selectedLabel) selectedLabel.textContent = selectedTextKey ? (selectedTextLabel || "当前文字") : "全文样式";
  const clearButton = getElementById("canvasClearText");
  if (clearButton) clearButton.disabled = !selectedTextKey || (!layout.textOverrides?.[selectedTextKey] && !layout.inlineFormats?.[selectedTextKey]?.length);
  const bold = getElementById("canvasBold");
  if (bold) {
    const pressed = Number(fmt.fontWeight) >= 600;
    bold.classList.toggle("active", pressed);
    bold.setAttribute("aria-pressed", String(pressed));
    bold.disabled = !selectedTextKey;
    bold.title = activeTextRange?.key === selectedTextKey ? "加粗 / 取消加粗选中文字" : selectedTextKey ? "加粗 / 取消加粗当前字段" : "先点击右侧简历中的文字";
  }
  const toggle = getElementById("canvasEditToggle");
  if (toggle) {
    toggle.classList.toggle("active", canvasMode);
    toggle.textContent = canvasMode ? "收起格式" : "格式";
  }
}
function persistLayout(render = false) {
  persist();
  applyCanvasLayout();
  if (render && rerender) rerender();
}
function updateGlobalKey(key, value) {
  const layout = ensureCanvasLayout();
  layout[key] = Number(value);
  persistLayout(false);
  if (rerender) rerender();
}
function updateSelectedFormat(key, value) {
  const layout = ensureCanvasLayout();
  if (!selectedTextKey) {
    if (key === "cjkFont") layout.cjkBodyFont = value;
    else if (key === "latinFont") layout.latinFont = value;
    else if (key === "fontSize") layout.bodySize = Number(value);
    else if (key === "lineHeight") layout.lineHeight = Number(value);
    persistLayout(false);
    if (rerender) rerender();
    return;
  }
  if (activeTextRange?.key === selectedTextKey && activeTextRange.end > activeTextRange.start) {
    const ranges = Array.isArray(layout.inlineFormats[selectedTextKey]) ? layout.inlineFormats[selectedTextKey] : [];
    let range = ranges.find(item => Number(item.start) === activeTextRange.start && Number(item.end) === activeTextRange.end);
    if (!range) {
      range = {start:activeTextRange.start,end:activeTextRange.end,style:{}};
      ranges.push(range);
    }
    range.style ||= {};
    range.style[key] = ["fontSize","lineHeight","fontWeight"].includes(key) ? Number(value) : value;
    layout.inlineFormats[selectedTextKey] = ranges.slice(-120);
    persist();
    applyCanvasLayout();
    return;
  }
  const current = layout.textOverrides[selectedTextKey] || {};
  current[key] = ["fontSize","lineHeight","fontWeight"].includes(key) ? Number(value) : value;
  layout.textOverrides[selectedTextKey] = current;
  persistLayout(false);
  if (rerender) rerender();
}
function toggleCanvasMode() {
  canvasMode = !canvasMode;
  const panel = getElementById("canvasTuning");
  const previewPanel = getElementById("previewPanel");
  if (panel) panel.hidden = !canvasMode;
  previewPanel?.classList?.toggle?.("canvas-format-open", canvasMode);
  if (!canvasMode) {
    selectedSection = "";
    selectedTextKey = "";
    selectedTextRole = "";
    selectedTextLabel = "";
    activeTextRange = null;
  }
  applyCanvasLayout();
  queueRefit();
}
async function toggleFullscreen() {
  const panel = getElementById("previewPanel");
  if (!panel) return;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (panel.requestFullscreen) await panel.requestFullscreen();
    else {
      panel.classList.toggle("canvas-fullscreen-fallback");
      document.body.classList.toggle("canvas-fullscreen-open", hasClass(panel, "canvas-fullscreen-fallback"));
      syncFullscreenButton(); queueRefit();
    }
  } catch {
    panel.classList.toggle("canvas-fullscreen-fallback");
    document.body.classList.toggle("canvas-fullscreen-open", hasClass(panel, "canvas-fullscreen-fallback"));
    syncFullscreenButton(); queueRefit();
  }
}
function syncFullscreenButton() {
  const button = getElementById("canvasFullscreen"), panel = getElementById("previewPanel");
  if (!button || !panel) return;
  const full = document.fullscreenElement === panel || hasClass(panel, "canvas-fullscreen-fallback");
  button.textContent = full ? "退出全屏" : "全屏";
  panel.classList.toggle("canvas-is-fullscreen", full);
}
function clearCurrentTextFormat() {
  if (!selectedTextKey) return;
  const layout = ensureCanvasLayout();
  if (activeTextRange?.key === selectedTextKey && layout.inlineFormats?.[selectedTextKey]?.length) {
    layout.inlineFormats[selectedTextKey] = layout.inlineFormats[selectedTextKey].filter(range => Number(range.end) <= activeTextRange.start || Number(range.start) >= activeTextRange.end);
    if (!layout.inlineFormats[selectedTextKey].length) delete layout.inlineFormats[selectedTextKey];
    persist();
    applyCanvasLayout();
    toast("已清除选中文字的单独格式。");
    return;
  }
  if (layout.textOverrides?.[selectedTextKey]) delete layout.textOverrides[selectedTextKey];
  if (layout.inlineFormats?.[selectedTextKey]) delete layout.inlineFormats[selectedTextKey];
  persist();
  applyCanvasLayout();
  if (rerender) rerender();
  toast("已恢复当前文字的默认格式。");
}
function resetLayout() {
  resumeState.canvasLayout = cloneDefaults();
  selectedSection = ""; selectedTextKey = ""; selectedTextRole = ""; selectedTextLabel = "";
  activeTextRange = null;
  persist();
  if (rerender) rerender();
  applyCanvasLayout();
  toast("画布排版已恢复默认值。");
}

export function initializeCanvasEditor({ renderPreview, fitPreviewZoom, commitState } = {}) {
  rerender = renderPreview || rerender;
  refit = fitPreviewZoom || refit;
  commitStateFn = commitState || commitStateFn;
  if (canvasReady) { applyCanvasLayout(); return; }
  canvasReady = true;
  const previewPanelAtInit = getElementById("previewPanel");
  if (previewPanelAtInit && document.fullscreenElement !== previewPanelAtInit) {
    previewPanelAtInit.classList.remove("canvas-fullscreen-fallback", "canvas-is-fullscreen");
    document.body.classList.remove("canvas-fullscreen-open");
  }
  ensureCanvasLayout();
  getElementById("canvasEditToggle")?.addEventListener("click", toggleCanvasMode);
  getElementById("canvasFullscreen")?.addEventListener("click", toggleFullscreen);
  getElementById("canvasReset")?.addEventListener("click", resetLayout);
  getElementById("canvasClearText")?.addEventListener("click", clearCurrentTextFormat);

  for (const [id,key] of Object.entries({canvasMargin:"margin",canvasSectionGap:"sectionGap",canvasHeadingSize:"headingSize",canvasPhotoSize:"photoSize",canvasNameSize:"nameSize"})) {
    getElementById(id)?.addEventListener("input", event => updateGlobalKey(key,event.target.value));
  }
  getElementById("canvasCjkHeadingFont")?.addEventListener("change", event => {
    ensureCanvasLayout().cjkHeadingFont = event.target.value; persistLayout(false); if (rerender) rerender();
  });
  getElementById("canvasCjkBodyFont")?.addEventListener("change", event => updateSelectedFormat("cjkFont",event.target.value));
  getElementById("canvasLatinFont")?.addEventListener("change", event => updateSelectedFormat("latinFont",event.target.value));
  getElementById("canvasBodySize")?.addEventListener("input", event => updateSelectedFormat("fontSize",event.target.value));
  getElementById("canvasLineHeight")?.addEventListener("input", event => updateSelectedFormat("lineHeight",event.target.value));
  getElementById("canvasBold")?.addEventListener("click", () => {
    const current = currentFormatState();
    updateSelectedFormat("fontWeight", Number(current.fontWeight) >= 600 ? 400 : 700);
  });
  getElementById("canvasSectionOffset")?.addEventListener("input", event => {
    if (!selectedSection) return;
    ensureCanvasLayout().sectionOffsets[selectedSection] = Number(event.target.value);
    persist(); if (rerender) rerender();
  });

  const sheet = getElementById("resumeSheet");
  sheet?.addEventListener("click", event => {
    const target = event.target.closest?.("[data-format-key]");
    const section = event.target.closest?.(".resume-section");
    selectedSection = section ? sectionKeyFromElement(section) || section.dataset?.sectionKey || "" : "";
    if (target) {
      selectedTextKey = target.dataset.formatKey || "";
      selectedTextRole = target.dataset.formatRole || target.dataset.editRole || "body";
      selectedTextLabel = target.dataset.formatLabel || shortText(target);
      if (!window.getSelection?.()?.isCollapsed) captureTextSelection();
      else activeTextRange = null;
      if (canvasMode) applyCanvasLayout();
    } else if (canvasMode) {
      selectedTextKey = ""; selectedTextRole = ""; selectedTextLabel = "";
      applyCanvasLayout();
    }
    if (canvasMode && !event.target.closest?.("[contenteditable=true]")) { event.preventDefault(); event.stopPropagation(); }
  });
  sheet?.addEventListener("focusin", event => {
    const editable = event.target.closest?.(".resume-direct-edit[contenteditable=true]");
    if (!editable) return;
    const target = editable.closest?.("[data-format-key]") || editable;
    selectedTextKey = target.dataset.formatKey || (editable.dataset.editPath ? `field:${editable.dataset.editPath}` : `section-title:${editable.dataset.editSectionTitle || ""}`);
    selectedTextRole = target.dataset.formatRole || editable.dataset.editRole || "body";
    selectedTextLabel = target.dataset.formatLabel || shortText(editable);
    if (window.getSelection?.()?.isCollapsed) activeTextRange = null;
    editable.classList.add("resume-direct-edit-active");
    syncControls();
  });
  sheet?.addEventListener("input", event => {
    const editable = event.target.closest?.(".resume-direct-edit[contenteditable=true]");
    if (!editable) return;
    directEditDirty = true;
    const value = String(editable.innerText || editable.textContent || "").replace(/\u00a0/g," ").trim();
    const editKey = editable.dataset.formatKey || (editable.dataset.editPath ? `field:${editable.dataset.editPath}` : `section-title:${editable.dataset.editSectionTitle || ""}`);
    if (editKey && ensureCanvasLayout().inlineFormats?.[editKey]) delete ensureCanvasLayout().inlineFormats[editKey];
    activeTextRange = null;
    try {
      if (editable.dataset.editPath) setResumeFieldValue(editable.dataset.editPath,value);
      else if (editable.dataset.editSectionTitle) setResumeSectionTitle(editable.dataset.editSectionTitle,value);
      persist();
    } catch (error) { console.warn("direct edit update failed",error); }
  });
  sheet?.addEventListener("keydown", event => {
    const editable = event.target.closest?.(".resume-direct-edit[contenteditable=true]");
    if (!editable) return;
    const multiline = editable.classList.contains("multiline-edit");
    if (event.key === "Enter" && !multiline) { event.preventDefault(); editable.blur(); return; }
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); editable.blur(); }
  });
  sheet?.addEventListener("mouseup", () => { if (captureTextSelection()) applyCanvasLayout(); });
  sheet?.addEventListener("keyup", event => { if (event.shiftKey && captureTextSelection()) applyCanvasLayout(); });
  sheet?.addEventListener("paste", event => {
    const editable = event.target.closest?.(".resume-direct-edit[contenteditable=true]");
    if (!editable) return;
    event.preventDefault();
    const text = event.clipboardData?.getData("text/plain") || "";
    const safe = editable.classList.contains("multiline-edit") ? text : text.replace(/[\r\n]+/g," ");
    if (document.execCommand) document.execCommand("insertText",false,safe);
    else {
      const selection = window.getSelection?.();
      if (selection?.rangeCount) { const range = selection.getRangeAt(0); range.deleteContents(); range.insertNode(document.createTextNode(safe)); range.collapse(false); selection.removeAllRanges(); selection.addRange(range); }
    }
  });
  sheet?.addEventListener("focusout", event => {
    const editable = event.target.closest?.(".resume-direct-edit[contenteditable=true]");
    if (!editable) return;
    editable.classList.remove("resume-direct-edit-active");
    if (!directEditDirty) return;
    directEditDirty = false;
    try {
      if (commitStateFn) commitStateFn();
      else { persist(); if (rerender) rerender(); }
    } catch (error) {
      toast(error?.message || "保存修改失败，请重试。");
      if (rerender) rerender();
    }
  });
  document.addEventListener("fullscreenchange", () => { syncFullscreenButton(); queueRefit(); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      const panel = getElementById("previewPanel");
      if (hasClass(panel,"canvas-fullscreen-fallback")) {
        panel.classList.remove("canvas-fullscreen-fallback","canvas-is-fullscreen");
        document.body.classList.remove("canvas-fullscreen-open");
        syncFullscreenButton();
      }
    }
  });
  applyCanvasLayout();
}
