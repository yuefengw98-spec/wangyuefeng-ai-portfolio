import { pdfPortraitBlocks, docxPortraitBlocks } from "./document-images.js";
import {
  availableParserEngine,
  requestLocalParse,
  cancelLocalParse,
  retryLocalParse,
} from "./parser-client.js";
import { browserStructureResume } from "./browser-ai.js";
import { textDocument, documentText } from "./document-model.js";
import { extractResume } from "./resume-extractor.js";
import { mapStructuredResume, schemaToLegacy } from "./resume-schema-adapter.js";
import {
  emptyProfile,
  replaceResumeState,
  blank,
  resumeState,
  resetSuggestions,
  factCategoryLabels,
} from "./state.js";
import { syncFields, commitState } from "./resume-render.js";
import { getElementById, escape, runUserAction } from "./ui.js";
let originalPdfUrl = null;
let autoFilledProfileValues = {};
let stagedResumeParse = null;
let stagedSourceText = "";
let parseProgressStartedAt = 0;
let parseProgressTimer = null;
let activeParseController = null;
let activeParseJobId = null;
let lastParseEngine = null;

function formatElapsed(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}
function setParseProgress(progress = 0, message = "准备解析", stage = "running", progressMode = "determinate", elapsedSeconds = null) {
  const wrap = getElementById("parseProgress");
  const bar = getElementById("parseProgressBar");
  const percent = getElementById("parseProgressPercent");
  const label = getElementById("parseProgressLabel");
  const elapsed = getElementById("parseProgressElapsed");
  if (!wrap || !bar || !percent || !label || !elapsed) return;
  wrap.hidden = false;
  const value = Math.max(0, Math.min(100, Number(progress) || 0));
  wrap.dataset.progressMode = progressMode;
  wrap.dataset.progress = String(value);
  bar.style.width = progressMode === "indeterminate" ? "34%" : `${value}%`;
  percent.textContent = progressMode === "indeterminate" ? "进行中" : `${Math.round(value)}%`;
  label.textContent = message || "正在解析";
  elapsed.textContent = elapsedSeconds !== null ? `已用 ${formatElapsed(Number(elapsedSeconds) * 1000)}` : (parseProgressStartedAt ? `已用 ${formatElapsed(Date.now() - parseProgressStartedAt)}` : "");
  wrap.dataset.stage = stage || "running";
  const cancelButton = getElementById("cancelParse");
  const retryButton = getElementById("retryParse");
  if (cancelButton) cancelButton.hidden = !["queued", "running"].includes(stage);
  if (retryButton) retryButton.hidden = stage !== "error" && stage !== "cancelled";
}
function renderSectionProgress(sectionStatus, partialResume) {
  if (!sectionStatus) return;
  const labels = {basicInfo:"基本信息",education:"教育",internships:"工作/实习",projects:"项目/科研",skills_summary:"技能/总结",custom:"其他内容"};
  const states = {success:"完成",failed:"需复核",skipped:"无内容"};
  const summary = Object.entries(sectionStatus).map(([key,value]) => `${labels[key] || key}：${states[value.status] || value.status}`).join(" · ");
  const count = (partialResume?.education?.length || 0) + (partialResume?.internships?.length || 0) + (partialResume?.projects?.length || 0);
  const report = getElementById("parseReport");
  report.hidden = false;
  report.classList.remove("parse-error");
  report.textContent = `分板块实时结果：${summary}${count ? `；已形成 ${count} 条可核对经历` : ""}。尚未确认，不会覆盖主简历。`;
}
function startParseProgress(message = "正在准备解析") {
  parseProgressStartedAt = Date.now();
  clearInterval(parseProgressTimer);
  setParseProgress(2, message, "running");
  parseProgressTimer = setInterval(() => {
    const elapsed = getElementById("parseProgressElapsed");
    if (elapsed && parseProgressStartedAt) elapsed.textContent = `已用 ${formatElapsed(Date.now() - parseProgressStartedAt)}`;
  }, 1000);
}
function finishParseProgress(success = true, message = "解析完成") {
  clearInterval(parseProgressTimer); parseProgressTimer = null;
  const previous = Number(getElementById("parseProgress")?.dataset.progress || 0);
  setParseProgress(success ? 100 : previous, message, success ? "done" : "error");
}
async function cancelActiveParse() {
  if (!activeParseController && !activeParseJobId) return;
  activeParseController?.abort();
  await cancelLocalParse(activeParseJobId);
  activeParseController = null;
  setParseProgress(Number(getElementById("parseProgress")?.dataset.progress || 0), "已取消，当前主简历未改变。", "cancelled");
  getElementById("uploadStatus").textContent = "已取消解析，可以重试或重新选择文件。";
}
function resetParseProgress() {
  clearInterval(parseProgressTimer); parseProgressTimer = null; parseProgressStartedAt = 0;
  const wrap = getElementById("parseProgress");
  if (wrap) wrap.hidden = true;
}
function parseFacts(text) {
  return schemaToLegacy(extractResume(textDocument(text)));
}
function setPhotoPreview(dataUrl = "") {
  const image = getElementById("photoPreview");
  const placeholder = getElementById("photoPlaceholder");
  const removeButton = getElementById("removePhoto");
  if (dataUrl) {
    image.src = dataUrl;
    image.hidden = false;
    placeholder.hidden = true;
    removeButton.hidden = false;
  } else {
    image.removeAttribute("src");
    image.hidden = true;
    placeholder.hidden = false;
    removeButton.hidden = true;
  }
}
function importText(
  text,
  profile = emptyProfile(),
  demo = false,
  confirmedParse = null,
  manualProfile = false,
) {
  const parsedResume = confirmedParse || parseFacts(text);
  const profileOverrides = Object.fromEntries(
    Object.entries(profile).filter(
      ([profileField, profileValue]) =>
        Object.hasOwn(emptyProfile(), profileField) &&
        typeof profileValue === "string" &&
        (manualProfile || profileValue.trim()),
    ),
  );
  replaceResumeState({
    ...blank(),
    profile: {
      ...emptyProfile(),
      ...parsedResume.profile,
      ...profileOverrides,
    },
    facts: JSON.parse(JSON.stringify(parsedResume.facts)),
    raw: text,
    demo,
    role: parsedResume.role,
    educationDetails: parsedResume.educationDetails,
    resume: parsedResume.resume,
    document: parsedResume.document,
    evidence: parsedResume.evidence,
    parseMode: parsedResume.parseMode,
    originalResume: JSON.parse(JSON.stringify(parsedResume.resume)),
  });
  if (resumeState.resume && resumeState.profile.education && !resumeState.resume.education.length) {
    const education = extractResume(textDocument(`教育经历\n${resumeState.profile.education}\n${resumeState.profile.graduation}`)).resume.education;
    resumeState.resume.education = education;
  }
  resumeState.selected = resumeState.facts.map((fact) => fact.id);
  resetSuggestions({});
  syncFields();
  commitState();
  return {
    fact_count: resumeState.facts.length,
    selected_count: resumeState.selected.length,
    unclassified_count: resumeState.facts.filter(
      (fact) => fact.kind === "unclassified",
    ).length,
    warnings: parsedResume.warnings,
  };
}
function stageText(text, document = null) {
  const parsedResume = document ? schemaToLegacy(extractResume(document)) : parseFacts(text);
  stagedResumeParse = parsedResume;
  stagedSourceText = text;
  for (const [profileField, value] of Object.entries(parsedResume.profile)) {
    const field = getElementById(
      `profile${profileField[0].toUpperCase() + profileField.slice(1)}`,
    );
    if ((profileField === "photo" && value) || !field.value || field.value === autoFilledProfileValues[profileField]) {
      field.value = value;
      autoFilledProfileValues[profileField] = value;
    }
  }
  const categoryCountLabels = Object.entries(factCategoryLabels)
    .map(([kind, label]) => {
      const categoryFactCount = parsedResume.facts.filter(
        (fact) => fact.kind === kind,
      ).length;
      return categoryFactCount ? `${label} ${categoryFactCount} 条` : "";
    })
    .filter(Boolean);
  getElementById("parseReport").hidden = false;
  getElementById("parseReport").textContent =
    `已识别 ${parsedResume.facts.length} 条经历与技能${parsedResume.profile.education ? "，已分离教育背景" : ""}。${categoryCountLabels.join(" · ")}。${parsedResume.warnings.join(" ")} 可直接编辑，低置信度字段请核对。`;
  getElementById("parseReport").classList.remove("parse-error");
  getElementById("confirmSource").checked = false;
  renderStagedFacts();
  return parsedResume;
}
async function stageBrowserAIResume(text, document = null) {
  getElementById("parseReport").hidden = false;
  getElementById("parseReport").classList.remove("parse-error");
  getElementById("parseReport").textContent = "正在使用免费浏览器 AI 结构化简历。首次使用需要下载约 1 GB 模型，请保持页面打开…";
  setParseProgress(34, "文字提取完成，正在载入浏览器 AI");
  const onAIProgress = (event) => {
    const detail = event.detail || {};
    if (detail.stage === "loading") {
      const p = 34 + Math.round(Math.max(0, Math.min(1, Number(detail.progress || 0))) * 36);
      setParseProgress(p, detail.text || "正在下载 / 加载浏览器 AI");
    } else if (detail.stage === "ready") setParseProgress(72, "浏览器 AI 已就绪，正在结构化简历");
  };
  window.addEventListener("resume-ai-progress", onAIProgress);
  let ai;
  try {
    ai = await browserStructureResume(text);
  } finally {
    window.removeEventListener("resume-ai-progress", onAIProgress);
  }
  setParseProgress(92, "AI 结构化完成，正在写入候选字段");
  const parsed = {resume:ai.resume,evidence:{},document:document || textDocument(text),warnings:[...(ai.warnings || []),`模型：${ai.model}`],mode:ai.mode};
  stagedResumeParse = schemaToLegacy(parsed);
  stagedSourceText = text;
  for (const [key,value] of Object.entries(stagedResumeParse.profile)) {
    const field = getElementById(`profile${key[0].toUpperCase() + key.slice(1)}`);
    if (field && (!field.value || field.value === autoFilledProfileValues[key])) { field.value = value || ""; autoFilledProfileValues[key] = value || ""; }
  }
  getElementById("parseReport").textContent = `浏览器 AI 已完成结构化：${stagedResumeParse.facts.length} 条经历/技能。${parsed.warnings.join(" ")} 所有字段仍请人工核对。`;
  getElementById("confirmSource").checked = false;
  renderStagedFacts();
  return stagedResumeParse;
}

function renderStagedFacts() {
  getElementById("parsedEntries").innerHTML = stagedResumeParse
    ? `<h3>经历分组确认 <span>分类可修改，正文在原文区修正后重新识别</span></h3>${stagedResumeParse.facts
        .map(
          (fact) =>
            `<article class="parsed-entry"><div><b>${escape(fact.title)}</b><select data-stage-kind="${fact.id}" aria-label="${escape(fact.title)}分类">${Object.entries(
              factCategoryLabels,
            )
              .map(
                ([kind, label]) =>
                  `<option value="${kind}" ${fact.kind === kind ? "selected" : ""}>${label}</option>`,
              )
              .join("")}</select></div><p>${escape(fact.raw)}</p></article>`,
        )
        .join("")}`
    : "";
}
function stageLocalServiceResult(result, fileName = "resume") {
  if (!["1", "2"].includes(result.schemaVersion) || typeof result.sourceText !== "string") throw Error("解析服务返回格式无效。");
  const document = result.document || {version:1,pages:[{page:1,width:null,height:null,blocks:result.blocks}]};
  const parsed = result.resume ? mapStructuredResume(result) : extractResume(document);
  stagedResumeParse = schemaToLegacy(parsed);
  stagedSourceText = result.sourceText;
  getElementById("sourceText").value = result.sourceText;
  for (const [key,value] of Object.entries(stagedResumeParse.profile)) {
    getElementById(`profile${key[0].toUpperCase() + key.slice(1)}`).value = value;
    autoFilledProfileValues[key] = value;
  }
  getElementById("parseReport").hidden = false;
  getElementById("parseReport").textContent = parsed.warnings.join(" ");
  getElementById("uploadStatus").textContent = result.semanticFallback
    ? "AI 未完成，仅导入姓名和联系方式；经历未自动归类。"
    : result.semanticPartial
      ? "部分板块未完成；已导入通过原文校验的字段，请对照原 PDF 核对。"
      : "解析完成，可直接编辑。";
  return {characters:result.sourceText.length,format:fileName.split(".").pop(),facts:stagedResumeParse.facts.length,semanticFallback:Boolean(result.semanticFallback),semanticPartial:Boolean(result.semanticPartial)};
}
async function localServiceFile(file, engine, options = {}) {
  let result;
  try {
    result = await requestLocalParse(file, engine, ({progress,message,stage,progressMode,elapsedSeconds,sectionStatus,partialResume}) => {
      setParseProgress(progress, message, stage, progressMode, elapsedSeconds);
      renderSectionProgress(sectionStatus, partialResume);
      getElementById("uploadStatus").textContent = message;
    }, options);
  } catch (error) {
    setParseProgress(Number(getElementById("parseProgress")?.dataset.progress || 0), error.message || "解析失败", error?.name === "AbortError" ? "cancelled" : "error");
    throw error;
  }
  return stageLocalServiceResult(result, file.name);
}

async function retryLastParse() {
  if (!activeParseJobId || !lastParseEngine) throw Error("没有可重试的解析任务，请重新选择文件。");
  activeParseController = new AbortController();
  startParseProgress("正在重试解析任务");
  const result = await retryLocalParse(activeParseJobId, lastParseEngine, ({progress,message,stage,progressMode,elapsedSeconds,sectionStatus,partialResume}) => {
    setParseProgress(progress, message, stage, progressMode, elapsedSeconds);
    renderSectionProgress(sectionStatus, partialResume);
    getElementById("uploadStatus").textContent = message;
  }, {signal:activeParseController.signal,onJob:(jobId)=>{ activeParseJobId = jobId; }});
  const staged = stageLocalServiceResult(result);
  finishParseProgress(true, "重试完成，可以开始核对和编辑");
  activeParseController = null;
  return staged;
}

function openImport() {
  clearImportFields();
  if (resumeState.raw) {
    getElementById("sourceText").value = resumeState.raw;
    runUserAction(() => stageText(resumeState.raw));
  }
  for (const [profileField, profileValue] of Object.entries(
    resumeState.profile,
  ))
    getElementById(
      `profile${profileField[0].toUpperCase() + profileField.slice(1)}`,
    ).value = profileValue || "";
  setPhotoPreview(resumeState.profile.photo);
  getElementById("confirmSource").checked = false;
  getElementById("uploadStatus").textContent =
    "先核对候选字段与分组，确认前不会修改主简历。默认在浏览器解析。";
  getElementById("importDialog").showModal();
}
function fillDemo() {
  clearImportFields();
  const demoProfile = {
    ...emptyProfile(),
    name: "陈同学（虚构演示）",
    location: "示例城市",
    education: "示例大学 · 新闻传播专业 · 本科",
    graduation: "本科在读",
    photo: "./assets/demo-profile.svg",
    summary: "具备内容策划、采访写作与用户反馈整理经验，能够从真实需求出发完成内容生产与复盘，重视事实准确与团队协作。",
  };
  getElementById("sourceText").value =
    "项目经历\n校园公众号内容策划（虚构演示）\n参与校园公众号的选题、采访与推文制作，整理读者反馈，为后续选题提供参考。\n\n实践经历\n校园活动宣传协作（虚构演示）\n参与宣传物料制作，与活动团队协调发布时间，整理活动后的反馈。\n\n技能\n图文编辑、内容策划、采访资料整理。";
  stageText(getElementById("sourceText").value);
  for (const [profileField, profileValue] of Object.entries(demoProfile))
    getElementById(
      `profile${profileField[0].toUpperCase() + profileField.slice(1)}`,
    ).value = profileValue;
  getElementById("confirmSource").checked = false;
  getElementById("uploadStatus").textContent =
    "已填入虚构演示，请勾选确认后体验。不会自动混入真实底库。";
}
function clearImportFields() {
  resetParseProgress();
  for (const profileField of Object.keys(emptyProfile()))
    getElementById(
      `profile${profileField[0].toUpperCase() + profileField.slice(1)}`,
    ).value = "";
  autoFilledProfileValues = {};
  stagedResumeParse = null;
  stagedSourceText = "";
  getElementById("parsedEntries").innerHTML = "";
  getElementById("parseReport").hidden = true;
  const scanRecovery = getElementById("scanRecovery");
  if (scanRecovery) scanRecovery.hidden = true;
  getElementById("viewOriginal").hidden = true;
  if (originalPdfUrl) {
    URL.revokeObjectURL(originalPdfUrl);
    originalPdfUrl = null;
  }
  getElementById("sourceText").value = "";
  setPhotoPreview("");
  getElementById("confirmSource").checked = false;
  getElementById("resumeFile").value = "";
  getElementById("photoFile").value = "";
  getElementById("editText").value = "";
  getElementById("editSource").textContent = "";
  getElementById("agentPrompt").value = "";
  getElementById("agentResponse").textContent =
    "从空白开始，请导入属于你的真实资料。";
}
async function readFile(file) {
  if (!file) return;
  if (activeParseController) throw Error("已有解析任务正在运行，请先取消或等待完成。");
  if (file.size > 10 * 1024 * 1024)
    throw Error("文件超过 10 MB，请压缩或粘贴原文。");
  activeParseController = new AbortController();
  activeParseJobId = null;
  startParseProgress("正在读取文件");
  const fileExtension = file.name.split(".").pop().toLowerCase();
  let text = "", warning = "", document = null;
  let engine = getElementById("parseEngine").value;
  if (engine === "auto") {
    setParseProgress(4, "正在检查可用解析引擎");
    engine = await availableParserEngine();
  }
  if (["local-qwen","local-text","cloud"].includes(engine)) {
    lastParseEngine = engine;
    if (engine === "cloud") {
      const approved = window.confirm(
        "云端快速解析会把本机提取的简历文字发送至硅基流动。手机号和邮箱会先在本机遮蔽，但姓名、学校、公司和经历仍可能属于个人信息。是否继续？",
      );
      if (!approved) throw Error("已取消云端解析，文件没有上传。");
    }
    if (fileExtension === "pdf") {
      originalPdfUrl = URL.createObjectURL(file);
      getElementById("viewOriginal").hidden = false;
    }
    try {
      const result = await localServiceFile(file, engine, {
        signal: activeParseController.signal,
        onJob: (jobId) => { activeParseJobId = jobId; },
      });
      finishParseProgress(true, result?.semanticFallback
        ? "AI 未完成，仅保留确定信息"
        : result?.semanticPartial
          ? "部分板块未完成，请对照原 PDF 核对"
          : "解析完成，可以开始核对和编辑");
      return result;
    } finally {
      activeParseController = null;
    }
  }
  setParseProgress(10, `正在读取 ${fileExtension.toUpperCase()} 内容`);
  if (["txt", "md"].includes(fileExtension)) {
    if (file.arrayBuffer) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let encoding =
        bytes[0] === 255 && bytes[1] === 254
          ? "utf-16le"
          : bytes[0] === 254 && bytes[1] === 255
            ? "utf-16be"
            : "utf-8";
      try {
        text = new TextDecoder(encoding, {
          fatal: true,
        }).decode(bytes);
      } catch {
        text = new TextDecoder("gb18030").decode(bytes);
        warning = "已使用中文编码读取，请核对文字。";
      }
    } else text = await file.text();
  } else if (fileExtension === "docx") {
    const docxArchive = await JSZip.loadAsync(await file.arrayBuffer());
    const entry = docxArchive.file("word/document.xml");
    if (!entry) throw Error("不是有效的 DOCX，请另存为 Word 文档或粘贴原文。");
    if (entry._data?.uncompressedSize > 5 * 1024 * 1024)
      throw Error("文档内部内容过大，请粘贴精简后的原文。");
    const documentXml = await entry.async("string"),
      xmlDocument = new DOMParser().parseFromString(
        documentXml,
        "application/xml",
      );
    if (xmlDocument.querySelector("parsererror"))
      throw Error("Word 内容无法解析，请粘贴原文。");
    const blocks = [];
    const paragraphText = node => Array.from(node.getElementsByTagNameNS("*","t")).map(item => item.textContent).join("");
    function walk(container, row = null, column = null, depth = 0) {
      if (depth > 8) throw Error("嵌套表格过深。");
      for (const node of Array.from(container.childNodes).filter(node => node.nodeType === 1)) {
        if (node.localName === "p") {
          const text = paragraphText(node).trim();
          if (!text) continue;
          const styleNode = node.getElementsByTagNameNS("*","pStyle")[0];
          const style = styleNode?.getAttributeNS("http://schemas.openxmlformats.org/wordprocessingml/2006/main","val") || null;
          blocks.push({id:`p1-b${blocks.length+1}`,page:1,text,bbox:null,blockType:row === null ? "text" : "table",confidence:.95,sourceMethod:"docx_xml",readingOrder:blocks.length,tableRow:row,tableColumn:column,style});
        } else if (node.localName === "tbl") {
          const rows = Array.from(node.childNodes).filter(node => node.localName === "tr");
          rows.forEach((tr,rowIndex) => Array.from(tr.childNodes).filter(node => node.localName === "tc").forEach((cell,columnIndex) => walk(cell,rowIndex,columnIndex,depth+1)));
        } else walk(node,row,column,depth+1);
      }
    }
    const body = xmlDocument.getElementsByTagNameNS("*","body")[0];
    if (!body) throw Error("Word 文档缺少正文。");
    walk(body);
    blocks.push(...await docxPortraitBlocks(docxArchive,blocks.length));
    document = {version:1,pages:[{page:1,width:null,height:null,blocks}]};
    text = documentText(document);
    warning =
      "已读取 Word 正文和表格中的段落；页眉、文本框或修订内容请与原件核对。";
  } else if (fileExtension === "pdf") {
    originalPdfUrl = URL.createObjectURL(file);
    getElementById("viewOriginal").hidden = false;
    const pdfjs = await import("../vendor/pdf.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.mjs";
    let pdfDocument;
    try {
      pdfDocument = await pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        isEvalSupported: false,
        cMapUrl: "./vendor/cmaps/", cMapPacked: true,
        standardFontDataUrl: "./vendor/standard_fonts/",
        wasmUrl: "./vendor/wasm/",
      }).promise;
    } catch {
      throw Error("PDF 无法读取或有密码。请解锁后重试，或粘贴文字。");
    }
    try {
      if (pdfDocument.numPages > 20)
        throw Error("PDF 超过 20 页，请只保留简历页。");
      const pages = [];
      const modelPages = [];
      let columns = 1;
      for (
        let pageNumber = 1;
        pageNumber <= pdfDocument.numPages;
        pageNumber++
      ) {
        const page = await pdfDocument.getPage(pageNumber);
        const content = await page.getTextContent();
        const layout = ResumeParser.layoutPage(
          content.items,
          page.getViewport({
            scale: 1,
          }).width,
        );
        pages.push(layout.text);
        const viewport = page.getViewport({scale:1});
        modelPages.push({page:pageNumber,width:viewport.width,height:viewport.height,columnCount:layout.columnCount,blocks:layout.lines.map((line,index) => ({id:`p${pageNumber}-b${index + 1}`,page:pageNumber,text:line.text,x:line.x,y:viewport.height-line.y-line.height,width:line.width,height:line.height,bbox:[line.x,viewport.height-line.y-line.height,line.x+line.width,viewport.height-line.y],blockType:ResumeParser.sectionOf(line.text) ? "title" : "text",confidence:.9,sourceMethod:"pdfjs_layout",readingOrder:index,column:line.column}))});
        const modelPage = modelPages.at(-1);
        modelPage.blocks.push(...await pdfPortraitBlocks(page,pdfjs,pageNumber,modelPage.blocks.length));
        columns = Math.max(columns, layout.columnCount);
      }
      text = pages.join("\n\n");
      document = {version:1,pages:modelPages};
      warning = `已按位置重组 ${pdfDocument.numPages} 页 PDF 文字${columns === 2 ? "，检测到双栏候选，阅读顺序请重点核对" : ""}。扫描件需启用本地 OCR 服务。`;
    } finally {
      await pdfDocument.destroy();
    }
  } else
    throw Error(
      ["jpg", "jpeg", "png"].includes(fileExtension)
        ? "图片简历需要启用本机 PaddleOCR，请选择本机解析服务。当前浏览器模式不做 OCR。"
        : "暂不支持此文件类型，请用 PDF、DOCX、TXT 或 MD。",
    );
  if (text.length > 60000)
    throw Error("提取内容超过 60,000 字，请精简后粘贴。");
  getElementById("sourceText").value = text;
  setParseProgress(30, `文字提取完成，共 ${text.length.toLocaleString()} 字`);
  try {
    if (engine === "browser-ai" && text.replace(/\s/g,"").length < 40) throw Error("PDF 可提取文字过少，疑似扫描件。请安装 OCR，或换用可复制文字的 PDF / Word。");
    const parsedResume = engine === "browser-ai" ? await stageBrowserAIResume(text, document) : stageText(text, document);
    getElementById("uploadStatus").textContent = engine === "browser-ai"
      ? "免费浏览器 AI 解析完成，请核对字段与分组。"
      : (warning || "已识别文字，请核对自动填写的字段与分组。");
    finishParseProgress(true, "解析完成，可以开始核对和编辑");
    activeParseController = null;
    return {characters:text.length,format:fileExtension,facts:parsedResume.facts.length};
  } catch (error) {
    getElementById("parseReport").hidden = false;
    getElementById("parseReport").classList.add("parse-error");
    getElementById("parseReport").textContent = error.message;
    finishParseProgress(false, error.message || "解析失败");
    activeParseController = null;
    throw error;
  }
}
export {
  originalPdfUrl,
  autoFilledProfileValues,
  stagedResumeParse,
  stagedSourceText,
  parseFacts,
  importText,
  stageText,
  stageBrowserAIResume,
  renderStagedFacts,
  localServiceFile,
  cancelActiveParse,
  retryLastParse,
  openImport,
  fillDemo,
  clearImportFields,
  readFile,
};

export { setPhotoPreview };
