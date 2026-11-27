import { serviceFetch, IS_LOCAL_RUNTIME, BACKEND_ENABLED } from "./runtime-config.js";
import { initializeOptimization } from "./resume-optimize.js";
import { initializeDiagnostics } from "./diagnostics.js";
import { initializeDiagnosticPackage } from "./diagnostic-package.js";
import { initializeParserReview } from "./parser-review.js";
import { hasResumeContent } from "./resume-data.js";
import { cropProfilePhoto } from "./photo.js";
import { initializeResumeEditor } from "./resume-editor.js";
import { currentUser, showAuth, showPage, initializeAccountPages } from "./auth.js";
import { restoreWorkspace, persist, RESUME_STORAGE_KEY } from "./storage.js";
import {
  resumeState,
  resetSuggestions,
  suggestionsByFactId,
  replaceResumeState,
  blank,
  emptyProfile,
  savedVersions,
  outputText,
  selectedFacts,
  replaceSavedVersions,
  factCategoryLabels,
  isValidSnapshot,
  guardedEdit,
  setSelectedFacts,
} from "./state.js";
import {
  commitState,
  syncFields,
  renderPreview,
  render,
  textResume,
  fitPreviewZoom,
  fitPreviewWidth,
} from "./resume-render.js";
import { metrics, reorderByJobRelevance } from "./job-match.js";
import { initializeCanvasEditor } from "./canvas-editor.js";
import { isValidTemplateId } from "./template-library.js";
import { getTemplateDefinition } from "./template-definitions.js";
import { downloadCurrentResumeWord, downloadWordTemplate, printPdfTemplate } from "./template-downloads.js";
import { analyzeJobAI, askResumeAI } from "./resume-ai.js";
import { ensureBrowserAI } from "./browser-ai.js";
import {
  getElementById,
  toast,
  requestConfirm,
  runUserAction,
  download,
  confirmPendingAction,
} from "./ui.js";
import {
  openImport,
  fillDemo,
  importText,
  stagedSourceText,
  stagedResumeParse,
  clearImportFields,
  readFile,
  stageText,
  originalPdfUrl,
  setPhotoPreview,
  cancelActiveParse,
  retryLastParse,
} from "./resume-import.js";
import {
  openWorkspaceListDialog,
  saveVersion,
  openSavedVersion,
  requestDeleteVersion,
  updateVersionStatus,
} from "./versions.js";
const workspaceRestoreStatus = restoreWorkspace();
initializeDiagnostics();
initializeParserReview();
if (!isValidTemplateId(resumeState.template)) resumeState.template = "classic";
initializeOptimization({commitState});
initializeResumeEditor({commitState,renderPreview,openPhoto:() => getElementById("photoFile").click()});
initializeCanvasEditor({renderPreview,fitPreviewZoom,commitState});
initializeDiagnosticPackage({toast,download});

const copyResumeButton = document.getElementById("copyResume");
function reportDiagnosticEvent(kind,status,operation,message="",durationMs=null) {
  serviceFetch("/v1/diagnostics/events",{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,status,operation,message,durationMs})}).catch(()=>{});
}
if (copyResumeButton && !document.getElementById("exportWord")) {
  const exportWordButton = document.createElement("button");
  exportWordButton.type = "button";
  exportWordButton.id = "exportWord";
  exportWordButton.className = "mini-button";
  exportWordButton.textContent = "导出 Word";
  copyResumeButton.after(exportWordButton);
}

const importUploadRow = document.querySelector("#importDialog .upload-row");
if (importUploadRow && !document.getElementById("localModelStatus")) {
  const statusPanel = document.createElement("div");
  statusPanel.id = "localModelStatus";
  statusPanel.className = "local-model-status";
  statusPanel.innerHTML = '<div><b>解析能力检测</b><span id="localModelStatusText">正在检查…</span></div><button type="button" id="configureCloudAI">配置云端</button><button type="button" id="retryParserModel">安装提示</button><button type="button" id="refreshModelStatus">重新检测</button>';
  importUploadRow.after(statusPanel);
}

let modelStatusPolls = 0;
function humanModelState(model, fallbackReady = false) {
  if (!model) return fallbackReady ? "已安装" : "未检测";
  return ({ready:"已就绪",installed:"已安装，等待准备",not_installed:"未安装",preparing:"正在准备",unavailable:"暂时不可用",unknown:"正在检测"})[model.state] || model.message || "未检测";
}
async function refreshModelStatus() {
  if(!BACKEND_ENABLED){
    const text=document.getElementById('localModelStatusText');
    if(text)text.textContent='在线编辑与导出可用；AI 服务尚未配置。';
    const badge=document.getElementById('modeBadge');
    if(badge){badge.dataset.aiAvailable='false';badge.textContent='在线编辑';}
    return;
  }
  const text = document.getElementById("localModelStatusText");
  if (!text) return;
  text.textContent = "正在检查本机解析服务与模型…";
  try {
    const response = await serviceFetch("/v1/health", {credentials:"omit",signal:AbortSignal.timeout(4000)});
    if (!response.ok) throw Error("服务未响应");
    const status = await response.json();
    let warm = status.modelWarmup || {};
    try {
      const warmResponse = await serviceFetch("/v1/models/warmup",{method:"POST",credentials:"omit",signal:AbortSignal.timeout(4000)});
      if (warmResponse.ok) warm = (await warmResponse.json()).models || warm;
    } catch {}
    const parser = `${status.parserModel} ${humanModelState(warm.parser,status.qwen?.available)}${status.qwen?.available ? "" : "（仍可基础提取）"}`;
    const assistant = `${status.assistantModel} ${humanModelState(warm.assistant,status.assistantQwen?.available)}`;
    const cloud = status.cloud?.configured ? `${status.cloud.model} 已配置（调用待验证）` : "未配置";
    text.textContent = `本机解析：${parser}；云端解析：${cloud}；STAR / 岗位分析：${assistant}`;
    text.closest(".local-model-status")?.classList.toggle("parser-missing", !status.qwen?.available);
    const badge = document.getElementById("modeBadge");
    if (badge) {
      badge.dataset.aiAvailable = String(Boolean(status.assistantQwen?.available));
      badge.dataset.aiModel = status.assistantModel || "";
      badge.textContent = status.assistantQwen?.available ? `本机 AI · ${status.assistantModel}` : "AI 未连接 · 规则模式";
    }
    const preparing = [warm.parser,warm.assistant].some(item => item?.state === "preparing" || item?.state === "unknown" || item?.state === "installed");
    if (preparing && modelStatusPolls < 4) { modelStatusPolls += 1; setTimeout(refreshModelStatus,1500); }
    else modelStatusPolls = 0;
  } catch {
    text.textContent = "本机服务未启动；仍可使用浏览器基础提取和手动建档。";
    text.closest(".local-model-status")?.classList.add("parser-missing");
    const badge = document.getElementById("modeBadge");
    if (badge) { badge.dataset.aiAvailable = "false"; badge.dataset.aiModel = ""; badge.textContent = "AI 未连接 · 规则模式"; }
  }
}
document.getElementById("refreshModelStatus")?.addEventListener("click", refreshModelStatus);
document.getElementById("configureCloudAI")?.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText("CONFIGURE_CLOUD_AI.cmd"); } catch {}
  toast("请双击项目目录中的 CONFIGURE_CLOUD_AI.cmd，API Key 只写入本机配置文件。文件名已复制。");
});
document.getElementById("retryParserModel")?.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText("ollama pull qwen3:1.7b"); } catch {}
  toast("请双击项目目录中的 INSTALL_FAST_PARSER_MODEL.cmd；已复制手动命令 ollama pull qwen3:1.7b。");
});
document.getElementById("ocrInstallHelp")?.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText("INSTALL_OCR_OPTIONAL.cmd"); } catch {}
  toast("请查看项目目录中的 INSTALL_OCR_OPTIONAL.cmd。它只显示安装与启用步骤，不会自动下载 OCR 模型。文件名已复制。");
});
document.getElementById("ocrRetry")?.addEventListener("click", () => getElementById("resumeFile").click());
document.getElementById("manualResume")?.addEventListener("click", () => {
  document.getElementById("scanRecovery").hidden = true;
  document.getElementById("uploadStatus").textContent = "已切换为手动建档；填写下方资料或粘贴可复制原文。";
  document.getElementById("profileName")?.focus();
});
void refreshModelStatus();

window.addEventListener("resume-ai-progress", (event) => {
  const detail = event.detail || {};
  const badge = document.getElementById("modeBadge");
  const response = document.getElementById("agentResponse");
  if (badge) {
    if (detail.stage === "ready") { badge.dataset.aiAvailable = "true"; badge.dataset.aiModel = "浏览器 AI"; badge.textContent = "浏览器 AI"; }
    else if (detail.stage === "loading") badge.textContent = `AI ${Math.round((detail.progress || 0) * 100)}%`;
    else if (detail.stage === "error") { badge.dataset.aiAvailable = "false"; badge.textContent = "AI 未连接 · 规则模式"; }
  }
  if (response && detail.stage === "loading") {
    response.textContent = `首次启用免费浏览器 AI：${detail.text || "正在下载模型…"}${detail.progress ? ` (${Math.round(detail.progress * 100)}%)` : ""}`;
  }
});

function showStartupDataNotice() {
  const messages = [];
  const port = window.location.port || "80";
  if (IS_LOCAL_RUNTIME && port !== "4173") {
    messages.push(`当前运行端口为 ${port}。浏览器本地简历按端口隔离；如果你之前在 4173 编辑过简历，请关闭旧版窗口后重新运行本版本，以恢复原数据。`);
  }
  if (workspaceRestoreStatus?.found && !workspaceRestoreStatus?.restored) {
    messages.push("检测到本地简历数据，但当前版本没有安全载入。请先不要清空资料；可使用备份恢复，或把当前页面截图发给我继续修复。 ");
  }
  if (!messages.length) return;
  const banner = document.createElement("div");
  banner.className = "startup-data-warning";
  banner.innerHTML = `<strong>本地数据提示</strong><span>${messages.join(" ")}</span><button type="button" aria-label="关闭提示">×</button>`;
  banner.querySelector("button")?.addEventListener("click", () => banner.remove());
  document.body.append(banner);
}
showStartupDataNotice();
const aiEngineButton = document.getElementById("aiEngineButton");
if (aiEngineButton) aiEngineButton.addEventListener("click", async () => {
  aiEngineButton.disabled = true;
  try {
    await ensureBrowserAI();
    aiEngineButton.textContent = "浏览器 AI 已就绪";
    toast("免费浏览器 AI 已就绪，可以测试 STAR、岗位分析和智能体辅助修改。");
  } catch (error) {
    aiEngineButton.textContent = "AI 加载失败 · 重试";
    toast(error.message || "浏览器 AI 加载失败。请确认 Edge/Chrome 已开启硬件加速并可访问模型下载站点。");
  } finally { aiEngineButton.disabled = false; }
});
let editingFactId = null;
function setSelected(selectedFactIds) {
  setSelectedFacts(selectedFactIds);
  commitState();
  return {
    selected_ids: [...resumeState.selected],
  };
}
function normalizeVisibleText(value) {
  return String(value || "").replace(/\s+/g, "").trim();
}
function storeVisibleSuggestion(id, candidate, variant = 0) {
  const fact = resumeState.facts.find(item => item.id === id);
  if (!fact) return false;
  const source = outputText(fact);
  let next = String(candidate || "").trim();
  if (!next || normalizeVisibleText(next) === normalizeVisibleText(source)) {
    next = reorderByJobRelevance({...fact,raw:source},variant);
  }
  if (!next || normalizeVisibleText(next) === normalizeVisibleText(source)) return false;
  suggestionsByFactId[id] = next;
  return true;
}
function seedImmediateSuggestions(facts) {
  let changed = 0;
  for (const fact of facts) if (storeVisibleSuggestion(fact.id,suggestionsByFactId[fact.id])) changed += 1;
  return changed;
}
let activeAssistantController = null;
let lastAssistantAction = null;
function setAgentBusy(busy, message = "") {
  const panel = document.querySelector(".ai-agent-assist");
  const button = getElementById("sendPrompt");
  panel?.classList.toggle("is-thinking",busy);
  panel?.setAttribute("aria-busy",String(busy));
  if (button) { button.disabled = busy; button.textContent = busy ? "处理中…" : "发送 ↑"; }
  const analyzeButton = getElementById("analyzeButton");
  if (analyzeButton) analyzeButton.disabled = busy;
  const cancelButton = getElementById("cancelAgentTask");
  const retryButton = getElementById("retryAgentTask");
  if (cancelButton) cancelButton.hidden = !busy;
  if (retryButton) retryButton.hidden = busy || !lastAssistantAction;
  if (message) getElementById("agentResponse").textContent = message;
}
function assistantProgress(status) {
  const progress = Number.isFinite(Number(status?.progress)) ? ` ${Math.round(Number(status.progress))}%` : "";
  setAgentBusy(true, `${status?.message || "AI 正在处理"}${progress}。安全候选已保留，你可以继续浏览。`);
}
async function analyze(
  jobDescription,
  company = resumeState.company,
  role = resumeState.role,
) {
  if (activeAssistantController) return toast("已有 AI 任务正在运行，可先取消或等待完成。");
  if (
    typeof jobDescription !== "string" ||
    jobDescription.length > 20000 ||
    typeof company !== "string" ||
    company.length > 80 ||
    typeof role !== "string" ||
    role.length > 80
  ) throw Error("岗位输入无效或过长。");
  if (!jobDescription.trim() && !role.trim()) throw Error("请填写目标岗位或粘贴岗位描述。");
  resumeState.jd = jobDescription;
  resumeState.company = company.trim();
  resumeState.role = role.trim();
  resetSuggestions({});
  syncFields();
  commitState();
  const resumeMetrics = metrics();
  const entries = (selectedFacts().length ? selectedFacts() : resumeState.facts)
    .filter(fact => ["experience","project"].includes(fact.kind))
    .map(fact => ({id:fact.id,text:outputText(fact)}));
  const immediateCount = seedImmediateSuggestions(entries.map(entry => resumeState.facts.find(fact => fact.id === entry.id)).filter(Boolean));
  render();
  activeAssistantController = new AbortController();
  lastAssistantAction = () => analyze(jobDescription, company, role);
  setAgentBusy(true,`已先生成 ${immediateCount} 条可核对的结构候选；AI 正在对照岗位继续优化…`);
  try {
    const response = await analyzeJobAI({role:resumeState.role,company:resumeState.company,jobDescription:resumeState.jd,resumeText:textResume(),entries},{signal:activeAssistantController.signal,onProgress:assistantProgress});
    const result = response.result || {};
    for (const suggestion of result.suggestions || []) if (suggestion.id && suggestion.candidate) storeVisibleSuggestion(suggestion.id,suggestion.candidate);
    const matched = (result.matchedRequirements || []).slice(0,4);
    const missing = (result.missingEvidence || []).slice(0,4);
    getElementById("agentResponse").textContent = [
      result.summary || "已完成岗位分析。",
      matched.length ? `已有证据：${matched.join("；")}` : "",
      missing.length ? `简历暂无证据：${missing.join("；")}` : "",
      `模型：${response.model || "本机模型"}。候选修改不会自动应用。`,
    ].filter(Boolean).join("\n");
    render();
    return {keyword_count:resumeMetrics.keys.length,hit_count:resumeMetrics.hit.length,coverage:resumeMetrics.coverage,mode:response.mode || "grounded_ai",model:response.model};
  } catch (error) {
    if (error?.name === "AbortError") {
      getElementById("agentResponse").textContent = "已取消本次 AI 分析；即时安全候选仍保留，主简历没有被改动。";
      return {mode:"cancelled"};
    }
    getElementById("agentResponse").textContent = resumeMetrics.keys.length
      ? `AI 模型暂不可用，已回退本地规则：识别 ${resumeMetrics.keys.length} 个预设关键词，当前命中 ${resumeMetrics.hit.length} 个。未命中的要求不会补写进简历。`
      : "AI 模型暂不可用，当前使用规则自查。你仍可以逐条编辑简历。";
    render();
    return {keyword_count:resumeMetrics.keys.length,hit_count:resumeMetrics.hit.length,coverage:resumeMetrics.coverage,mode:"local_rules",fallback_reason:error.message};
  } finally { activeAssistantController = null; setAgentBusy(false); }
}
function accept(factId) {
  const fact = resumeState.facts.find((fact) => fact.id === factId);
  if (!fact || !resumeState.selected.includes(factId))
    throw Error("请选择底库中的经历后再接受修改。");
  const text = guardedEdit(
    fact,
    suggestionsByFactId[factId] || reorderByJobRelevance(fact),
  );
  resumeState.edits[factId] = text;
  commitState();
  return {
    fact_id: factId,
    accepted: true,
    source_preserved: true,
  };
}
function stabilizeWorkspaceLayout() {
  const editorPanel = document.querySelector(".agent-panel");
  const previewPanel = document.getElementById("previewPanel");
  const previewChrome = previewPanel?.querySelector(".preview-chrome");
  const paperViewport = document.getElementById("paperViewport");
  if (editorPanel) editorPanel.scrollTop = 0;
  if (previewPanel) previewPanel.scrollTop = 0;
  if (previewPanel && document.fullscreenElement !== previewPanel) {
    previewPanel.classList.remove("canvas-fullscreen-fallback", "canvas-is-fullscreen");
    document.body.classList.remove("canvas-fullscreen-open");
  }
  if (paperViewport) paperViewport.scrollTop = 0;

  const verify = () => {
    if (!previewPanel || !paperViewport) return;
    const p = previewPanel.getBoundingClientRect();
    const v = paperViewport.getBoundingClientRect();
    const c = previewChrome?.getBoundingClientRect();
    const escapedHorizontally = v.left < p.left - 2 || v.right > p.right + 2;
    const coveredToolbar = c && v.top < c.bottom - 2;
    if (escapedHorizontally || coveredToolbar) {
      previewPanel.classList.remove("canvas-fullscreen-fallback", "canvas-is-fullscreen");
      document.body.classList.remove("canvas-fullscreen-open");
      previewPanel.classList.add("preview-layout-recovered");
    }
    fitPreviewWidth();
  };

  requestAnimationFrame(() => requestAnimationFrame(verify));
  setTimeout(verify, 180);
}

function enter(demo = false) {
  if (!currentUser()) return showAuth("login");
  showPage("workspacePage");
  history.replaceState(null, "", "#workspace");
  stabilizeWorkspaceLayout();
  if (demo && !resumeState.facts.length) { openImport(); fillDemo(); }
}
initializeAccountPages({ enter, openImport, fillDemo, openWorkspaceListDialog });
document.querySelectorAll("[data-home-template-use]").forEach(button => button.addEventListener("click", () => {
  const templateId = button.dataset.homeTemplateUse;
  if (!isValidTemplateId(templateId)) return;
  resumeState.template = templateId;
  commitState(renderPreview);
  enter();
}));
document.querySelectorAll("[data-home-template-word]").forEach(button => button.addEventListener("click", () => {
  const definition = getTemplateDefinition(button.dataset.homeTemplateWord);
  downloadWordTemplate(definition);
  toast(`已下载 ${definition.name} Word / WPS 可编辑模板。`);
}));
document.querySelectorAll("[data-home-template-pdf]").forEach(button => button.addEventListener("click", () => {
  printPdfTemplate(getTemplateDefinition(button.dataset.homeTemplatePdf));
}));
getElementById("openImport").addEventListener("click", openImport);
getElementById("newResume").addEventListener("click", () =>
  requestConfirm(
    "新建主简历",
    "会清空当前未保存的编辑内容；已保存的岗位版本不会删除。新建后直接手动填写，不强制解析文件。",
    () => {
      replaceResumeState(blank());
      resetSuggestions({});
      syncFields();
      commitState();
      getElementById("targetDetails").open = false;
      setTimeout(() => document.querySelector('[data-resume-field="basicInfo.name"]')?.focus(), 0);
      toast("已创建空白主简历。先填写一次基础资料，后续岗位版本直接复用。 ");
    },
  ),
);
getElementById("loadDemo").addEventListener("click", () => {
  if (getElementById("sourceText").value.trim())
    requestConfirm(
      "替换导入区文字？",
      "虚构演示会替换导入窗口中尚未确认的资料，不会立刻改动底库。",
      fillDemo,
    );
  else fillDemo();
});
document
  .querySelectorAll("[data-close]")
  .forEach((button) =>
    button.addEventListener("click", () => {
      if (button.dataset.close === "importDialog") void cancelActiveParse();
      getElementById(button.dataset.close).close();
    }),
  );
getElementById("confirmAction").addEventListener("click", confirmPendingAction);
getElementById("confirmImport").addEventListener("click", () =>
  runUserAction(() => {
    if (!getElementById("confirmSource").checked)
      throw Error("请先核对原文并勾选确认。");
    const profile = emptyProfile();
    for (const profileField of Object.keys(profile))
      profile[profileField] = getElementById(
        `profile${profileField[0].toUpperCase() + profileField.slice(1)}`,
      ).value.trim();
    const text = getElementById("sourceText").value;
    const result = importText(
      text,
      profile,
      /虚构演示/.test(text) || /虚构演示/.test(profile.name),
      stagedSourceText === text ? stagedResumeParse : null,
      true,
    );
    getElementById("importDialog").close();
    toast(
      `已导入 ${result.fact_count} 条原文经历与技能。教育和基本信息已分离，内容仍需本人核实。`,
    );
  }),
);
getElementById("chooseFile").addEventListener("click", () =>
  getElementById("resumeFile").click(),
);
getElementById("cancelParse")?.addEventListener("click", () => void cancelActiveParse());
getElementById("retryParse")?.addEventListener("click", async () => {
  getElementById("retryParse").disabled = true;
  try {
    await retryLastParse();
    const profile = emptyProfile();
    for (const profileField of Object.keys(profile))
      profile[profileField] = getElementById(`profile${profileField[0].toUpperCase() + profileField.slice(1)}`).value.trim();
    const text = getElementById("sourceText").value;
    const result = importText(text, profile, false, stagedSourceText === text ? stagedResumeParse : null, true);
    getElementById("importDialog").close();
    toast(`重试完成，已填入 ${result.fact_count} 条经历与技能。`);
  } catch (error) {
    toast(error.message || "重试失败，请重新选择文件。");
  } finally {
    getElementById("retryParse").disabled = false;
  }
});
getElementById("choosePhoto").addEventListener("click", () =>
  getElementById("photoFile").click(),
);
getElementById("photoFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const photo = await cropProfilePhoto(file);
    getElementById("profilePhoto").value = photo;
    setPhotoPreview(photo);
    resumeState.profile.photo = photo;
    commitState();
    toast("证件照已更新。");
  } catch (error) {
    toast(error.message || "照片处理失败。");
  } finally {
    event.target.value = "";
  }
});
getElementById("removePhoto").addEventListener("click", () => {
  getElementById("profilePhoto").value = "";
  setPhotoPreview("");
  resumeState.profile.photo = "";
  commitState();
});
getElementById("resumeFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  // 文件导入走“解析后直接填入工作台”的主流程。界面仍保留首版导入窗口，
  // 但用户不需要再次勾选确认；解析结果进入事实底库后可继续逐条修改。
  const existingPhoto = resumeState.demo ? "" : resumeState.profile.photo || "";
  clearImportFields();
  if (existingPhoto) {
    getElementById("profilePhoto").value = existingPhoto;
    setPhotoPreview(existingPhoto);
  }
  getElementById("chooseFile").disabled = true;
  getElementById("confirmImport").disabled = true;
  getElementById("loadDemo").disabled = true;
  getElementById("uploadStatus").textContent = "正在解析简历…";
  try {
    await readFile(file);
    const profile = emptyProfile();
    for (const profileField of Object.keys(profile))
      profile[profileField] = getElementById(
        `profile${profileField[0].toUpperCase() + profileField.slice(1)}`,
      ).value.trim();
    const text = getElementById("sourceText").value;
    const result = importText(
      text,
      profile,
      false,
      stagedSourceText === text ? stagedResumeParse : null,
      true,
    );
    getElementById("importDialog").close();
    toast(`解析完成，已填入 ${result.fact_count} 条经历与技能，可直接修改。`);
  } catch (error) {
    await cancelActiveParse();
    getElementById("uploadStatus").textContent = error.message;
    const scanRecovery = getElementById("scanRecovery");
    if (scanRecovery) scanRecovery.hidden = !/(扫描件|OCR|文字层)/i.test(error.message || "");
    toast(error.message);
  } finally {
    getElementById("chooseFile").disabled = false;
    getElementById("confirmImport").disabled = false;
    getElementById("loadDemo").disabled = false;
    event.target.value = "";
  }
});
getElementById("analyzeButton").addEventListener("click", () =>
  runUserAction(() =>
    analyze(
      getElementById("jdInput").value,
      getElementById("companyInput").value,
      getElementById("roleInput").value,
    ),
  ),
);
for (const inputId of ["companyInput", "roleInput", "jdInput"])
  getElementById(inputId).addEventListener("input", () => {
    resumeState.company = getElementById("companyInput").value;
    resumeState.role = getElementById("roleInput").value;
    resumeState.jd = getElementById("jdInput").value;
    resetSuggestions({});
    commitState();
  });
getElementById("privacyToggle").addEventListener("change", () => {
  resumeState.privacy = getElementById("privacyToggle").checked;
  commitState(renderPreview);
});
getElementById("templateSelect").addEventListener("change", () => {
  const nextTemplate = getElementById("templateSelect").value;
  if (!isValidTemplateId(nextTemplate)) return;
  resumeState.template = nextTemplate;
  commitState(renderPreview);
});
async function promptAction(text) {
  if (activeAssistantController) return toast("已有 AI 任务正在运行，可先取消或等待完成。");
  if (!text.trim()) { toast("请先输入想整理的内容。"); return; }
  if (!hasResumeContent()) { getElementById("agentResponse").textContent = "请先建立主简历，再告诉我想怎么改。"; return; }
  if (/小红书/.test(text) && !resumeState.role) {
    getElementById("companyInput").value = "小红书";
    getElementById("roleInput").value = "内容运营";
    resumeState.company = "小红书"; resumeState.role = "内容运营"; syncFields();
  }
  const entries = (selectedFacts().length ? selectedFacts() : resumeState.facts)
    .filter(fact => ["experience","project"].includes(fact.kind))
    .map(fact => ({id:fact.id,text:outputText(fact)}));
  const workingFacts = entries.map(entry => resumeState.facts.find(fact => fact.id === entry.id)).filter(Boolean);
  const immediateCount = seedImmediateSuggestions(workingFacts);
  render();
  activeAssistantController = new AbortController();
  lastAssistantAction = () => promptAction(text);
  setAgentBusy(true,`已先生成 ${immediateCount} 条可见候选；AI 正在逐项检查事实和表达，请继续浏览或编辑。`);
  try {
    const response = await askResumeAI({instruction:text,jobDescription:resumeState.jd,resumeText:textResume(),entries},{signal:activeAssistantController.signal,onProgress:assistantProgress});
    const result = response.result || {};
    for (const suggestion of result.suggestions || []) if (suggestion.id && suggestion.candidate) storeVisibleSuggestion(suggestion.id,suggestion.candidate);
    getElementById("agentResponse").textContent = `${result.answer || "已整理修改建议。"}\n模型：${response.model || "本机模型"}。具体候选会在“AI 智能体辅助修改”中展示，由你确认后再应用。`;
    render();
  } catch (error) {
    if (error?.name === "AbortError") {
      getElementById("agentResponse").textContent = "已取消本次 AI 修改；即时安全候选仍保留，主简历没有被改动。";
      return;
    }
    if (/检查/.test(text)) {
      const resumeMetrics = metrics(), missing = ["姓名","教育背景","选中的经历","联系方式","结构化经历分组"].filter((_,i)=>!resumeMetrics.checks[i]);
      getElementById("agentResponse").textContent = `AI 模型暂不可用，规则自查：${missing.length ? "建议补充 " + missing.join("、") : "基本字段齐全"}。职责、数字和成果仍需本人核实。`;
    } else {
      getElementById("agentResponse").textContent = `AI 模型暂不可用，已保留你的修改指令。当前可以继续使用结构化编辑与本地规则。`;
    }
  } finally { activeAssistantController = null; getElementById("agentPrompt").value = ""; setAgentBusy(false); }
}
getElementById("cancelAgentTask")?.addEventListener("click", () => activeAssistantController?.abort());
getElementById("retryAgentTask")?.addEventListener("click", () => {
  if (!activeAssistantController && lastAssistantAction) void lastAssistantAction();
});
getElementById("sendPrompt").addEventListener("click", () =>
  promptAction(getElementById("agentPrompt").value),
);
document
  .querySelectorAll("[data-prompt]")
  .forEach((button) =>
    button.addEventListener("click", () => promptAction(button.dataset.prompt)),
  );
getElementById("agentPrompt").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    promptAction(getElementById("agentPrompt").value);
  }
});
document.addEventListener("change", (event) => {
  const factId = event.target.dataset.fact;
  if (factId)
    runUserAction(() => {
      const selectedFactIds = event.target.checked
        ? [...resumeState.selected, factId]
        : resumeState.selected.filter(
            (selectedFactId) => selectedFactId !== factId,
          );
      try {
        setSelected(selectedFactIds);
      } catch (error) {
        event.target.checked = resumeState.selected.includes(factId);
        throw error;
      }
    });
  const versionId = event.target.dataset.status;
  if (versionId) {
    updateVersionStatus(versionId, event.target.value);
  }
});
document.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const buttonData = button.dataset;
  if ("import" in buttonData) openImport();
  if (buttonData.accept) runUserAction(() => accept(buttonData.accept));
  if (buttonData.regenerate) {
    const fact = resumeState.facts.find(
      (fact) => fact.id === buttonData.regenerate,
    );
    if (fact) {
      suggestionsByFactId[fact.id] =
        suggestionsByFactId[fact.id] === reorderByJobRelevance(fact)
          ? reorderByJobRelevance(fact, 1)
          : reorderByJobRelevance(fact);
      render();
      toast("已切换原文句子顺序；未新增职责或结果。");
    }
  }
  if (buttonData.revert) {
    delete resumeState.edits[buttonData.revert];
    suggestionsByFactId[buttonData.revert] = resumeState.facts.find(
      (fact) => fact.id === buttonData.revert,
    )?.raw;
    commitState();
  }
  if (buttonData.edit) {
    const fact = resumeState.facts.find((fact) => fact.id === buttonData.edit);
    if (fact) {
      editingFactId = fact.id;
      getElementById("editSource").textContent = fact.raw;
      getElementById("editText").value = outputText(fact);
      getElementById("confirmEdit").checked = false;
      getElementById("editDialog").showModal();
    }
  }
  if (buttonData.nav === "matching") {
    getElementById("targetDetails").open = true;
    getElementById("targetDetails").scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
    getElementById("roleInput").focus();
  } else if (buttonData.nav) openWorkspaceListDialog(buttonData.nav);
  if (buttonData.load) {
    openSavedVersion(buttonData.load);
  }
  if (buttonData.delete) {
    requestDeleteVersion(buttonData.delete);
  }
});
getElementById("confirmEditButton").addEventListener("click", () =>
  runUserAction(() => {
    const fact = resumeState.facts.find((fact) => fact.id === editingFactId);
    if (!fact) throw Error("原文条目已变化，请重新打开。");
    if (!getElementById("confirmEdit").checked)
      throw Error("请确认修改与实际经历一致。");
    resumeState.edits[fact.id] = guardedEdit(
      fact,
      getElementById("editText").value,
    );
    suggestionsByFactId[fact.id] = resumeState.edits[fact.id];
    commitState();
    getElementById("editDialog").close();
    toast("已更新当前版本；主简历原文未改变。");
  }),
);
getElementById("saveVersion").addEventListener("click", saveVersion);
getElementById("copyResume").addEventListener("click", async () => {
  if (!hasResumeContent()) {
    toast("请先填写主简历内容。");
    return;
  }
  try {
    await navigator.clipboard.writeText(textResume());
    toast("已复制当前预览文字（遵循隐私开关）。");
  } catch {
    toast("浏览器不允许复制，可使用 PDF 导出。");
  }
});
getElementById("exportPdf").addEventListener("click", () => {
  if (!hasResumeContent()) {
    toast("请先填写主简历内容。");
    return;
  }
  const pages = Number(getElementById("resumeSheet").dataset.pages || 1);
  toast(`将按 A4 导出约 ${pages} 页。请在打印窗口选择“另存为 PDF”并关闭页眉页脚。`);
  reportDiagnosticEvent("export","started","pdf-print",`${resumeState.template} · ${pages} page(s)`);
  window.print();
});
getElementById("exportWord")?.addEventListener("click", () => {
  if (!hasResumeContent()) {
    toast("请先填写主简历内容，或从首页直接下载空白 Word 模板。");
    return;
  }
  const started=performance.now();
  try {
    downloadCurrentResumeWord(
      getTemplateDefinition(resumeState.template),
      getElementById("resumeSheet"),
      resumeState.profile.name || "我的简历",
    );
    reportDiagnosticEvent("export","done","word",resumeState.template,Math.round(performance.now()-started));
    toast("已导出可在 Microsoft Word / WPS 中继续编辑的文件。");
  } catch(error) {
    reportDiagnosticEvent("error","error","word",error.message || "Word export failed",Math.round(performance.now()-started));
    throw error;
  }
});
getElementById("exportBackup").addEventListener("click", () => {
  if (!hasResumeContent() && !savedVersions.length) {
    toast("还没有资料可备份。");
    return;
  }
  requestConfirm(
    "导出完整备份",
    "备份包含主简历原文、全部岗位版本及未遮盖的联系方式。请仅保存到你信任的设备。",
    () =>
      download(
        "Resume Builder-本机完整备份.json",
        JSON.stringify(
          {
            format: "lvzheng-v1",
            state: resumeState,
            versions: savedVersions,
          },
          null,
          2,
        ),
        "application/json",
      ),
  );
});
getElementById("restoreBackup").addEventListener("click", () =>
  getElementById("backupFile").click(),
);
getElementById("backupFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 8 * 1024 * 1024) throw Error("备份超过 8 MB，无法恢复。");
    const backup = JSON.parse(await file.text());
    if (
      backup.format !== "lvzheng-v1" ||
      !isValidSnapshot(backup.state) ||
      !Array.isArray(backup.versions) ||
      backup.versions.length > 20 ||
      backup.versions.some(
        (savedVersion) =>
          !isValidSnapshot(savedVersion.snapshot) ||
          typeof savedVersion.id !== "string" ||
          typeof savedVersion.name !== "string" ||
          !Number.isFinite(Date.parse(savedVersion.created)) ||
          !["待投递", "已投递", "面试中", "已录用", "未通过"].includes(
            savedVersion.status,
          ),
      )
    )
      throw Error("不是有效的 Resume Builder 备份，当前资料未改变。");
    requestConfirm(
      "恢复此备份？",
      "会替换本浏览器中的当前底库及全部版本。请确认备份属于你或已经获授权使用。",
      () => {
        replaceResumeState(backup.state);
        replaceSavedVersions(backup.versions);
        resetSuggestions({});
        clearImportFields();
        syncFields();
        commitState();
        toast("已从备份恢复。");
      },
    );
  } catch (error) {
    toast(error.message || "备份无法读取。");
  } finally {
    event.target.value = "";
  }
});
getElementById("clearData").addEventListener("click", () =>
  requestConfirm(
    "清空本机全部资料？",
    "会删除本浏览器中的主简历与全部保存版本，无法撤销。请先导出完整备份。",
    () => {
      replaceResumeState(blank());
      replaceSavedVersions([]);
      resetSuggestions({});
      clearImportFields();
      localStorage.removeItem(RESUME_STORAGE_KEY);
      syncFields();
      render();
      toast("已删除本浏览器的底库和保存版本；下载到电脑的文件不受影响。");
    },
  ),
);
syncFields();
render();
getElementById("reparseText").addEventListener("click", () =>
  runUserAction(() => stageText(getElementById("sourceText").value)),
);
getElementById("chooseEngine").addEventListener("click", () => {
  getElementById("engineDialog").showModal();
  void refreshModelStatus();
});
getElementById("sourceText").addEventListener("blur", () => {
  if (
    getElementById("sourceText").value.trim() &&
    getElementById("sourceText").value !== stagedSourceText
  )
    runUserAction(() => stageText(getElementById("sourceText").value));
});
getElementById("showSourceDocument").addEventListener("click", () => {
  const title = getElementById("sourceDialogTitle");
  if (title) title.textContent = "提取原文";
  getElementById("sourceContent").textContent = resumeState.raw;
  getElementById("sourceDialog").dataset.path = "";
  getElementById("sourceDialog").showModal();
});
getElementById("viewOriginal").addEventListener("click", () => {
  if (originalPdfUrl)
    window.open(originalPdfUrl, "_blank", "noopener,noreferrer");
});
getElementById("parsedEntries").addEventListener("change", (event) => {
  const factId = event.target.dataset.stageKind;
  const fact = stagedResumeParse?.facts.find((fact) => fact.id === factId);
  if (fact && Object.hasOwn(factCategoryLabels, event.target.value)) {
    fact.kind = event.target.value;
    getElementById("confirmSource").checked = false;
  }
});
getElementById("parseEngine").addEventListener("change", async () => {
  const selectedEngine = getElementById("parseEngine").value;
  if (selectedEngine === "browser") {
    getElementById("engineStatus").textContent =
      "默认不上传服务器：PDF / Word 文字在浏览器中解析。";
    return;
  }
  if (selectedEngine === "browser-ai") {
    getElementById("engineStatus").textContent =
      "浏览器内运行模型，首次需要下载较大的模型文件；简历文字不发送到第三方服务器。";
    return;
  }
  getElementById("engineStatus").textContent =
    "正在检查本机解析网关与可用模型…";
  try {
    const response = await serviceFetch("/v1/health", {
      credentials: "omit",
      signal: AbortSignal.timeout(4000),
    });
    const status = await response.json();
    if (selectedEngine === "cloud") {
      getElementById("engineStatus").textContent = status.cloud?.configured
        ? `已配置 ${status.cloud.model}。文件先在本机提取文字并遮蔽手机号、邮箱；确认后才发送至硅基流动。实际调用仍需联网验证。`
        : "云端解析尚未配置。请运行 CONFIGURE_CLOUD_AI.cmd；未配置时不会上传任何内容。";
    } else if (selectedEngine === "auto") {
      getElementById("engineStatus").textContent = status.cloud?.configured
        ? `自动模式将优先建议 ${status.cloud.model}，每次上传前仍会请求云端授权；失败会保留基础提取。`
        : `云端未配置；将使用本机 ${status.parserModel}（${status.qwen.available ? "已安装，推理速度待实测" : "未安装"}），失败会保留基础提取。`;
    } else {
      getElementById("engineStatus").textContent =
        `本机文档解析：可用；结构化模型：${status.qwen.available ? "已安装，正在准备或可直接使用" : "暂时不可用，可继续基础提取"}；扫描件识别：${status.ocr === "not_enabled" ? "未启用" : status.ocr === "dependency_missing" ? "未安装" : "待验证"}。不发送第三方。`;
    }
  } catch {
    getElementById("engineStatus").textContent =
      "未连接本机解析服务。可以切回浏览器模式继续；不会自动上传到其他服务。";
  }
});
window.addEventListener("resize", () => {
  if (!document.getElementById("workspacePage")?.hidden) stabilizeWorkspaceLayout();
});

// The homepage is the default entry, even when a local draft exists.
if (location.hash === "#workspace") enter();
if (document.modelContext?.registerTool) {
  const controller = new AbortController();
  const register = (
    name,
    description,
    inputSchema,
    execute,
    readOnly = false,
  ) => {
    try {
      void Promise.resolve(
        document.modelContext.registerTool(
          {
            name,
            description,
            inputSchema,
            annotations: {
              readOnlyHint: readOnly,
              untrustedContentHint: false,
            },
            execute: async (args) => {
              try {
                return {
                  ok: true,
                  ...execute(args || {}),
                };
              } catch (error) {
                return {
                  ok: false,
                  error: error.message,
                };
              }
            },
          },
          {
            signal: controller.signal,
          },
        ),
      ).catch(() => console.warn("Optional WebMCP registration unavailable."));
    } catch {
      console.warn("Optional WebMCP registration unavailable.");
    }
  };
  register(
    "start_resume_workspace",
    "Navigate from the product homepage into the resume workspace; does not import or erase data.",
    {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    () => {
      enter();
      return {
        page: "workspace",
      };
    },
  );
  register(
    "import_resume_text",
    "Replace current master resume with user-confirmed text; saved versions remain. Requires explicit authorization and confirmation.",
    {
      type: "object",
      properties: {
        text: {
          type: "string",
          maxLength: 60000,
        },
        confirmed: {
          type: "boolean",
        },
        name: {
          type: "string",
          maxLength: 80,
        },
      },
      required: ["text", "confirmed"],
    },
    (toolArguments) => {
      if (toolArguments.confirmed !== true)
        throw Error("User confirmation is required.");
      if (
        toolArguments.name !== undefined &&
        (typeof toolArguments.name !== "string" ||
          toolArguments.name.length > 80)
      )
        throw Error("Invalid name.");
      return importText(toolArguments.text, {
        ...emptyProfile(),
        name: toolArguments.name || "",
      });
    },
  );
  register(
    "analyze_job_description",
    "Analyze JD keyword coverage using local rules; does not generate unsupported personal facts.",
    {
      type: "object",
      properties: {
        jd: {
          type: "string",
          maxLength: 20000,
        },
        company: {
          type: "string",
          maxLength: 80,
        },
        role: {
          type: "string",
          maxLength: 80,
        },
      },
      required: ["jd"],
    },
    (toolArguments) =>
      analyze(
        toolArguments.jd,
        toolArguments.company || "",
        toolArguments.role || "",
      ),
  );
  register(
    "set_resume_evidence",
    "Select up to 200 valid source fact IDs for the current resume version.",
    {
      type: "object",
      properties: {
        ids: {
          type: "array",
          items: {
            type: "string",
          },
          maxItems: 200,
        },
      },
      required: ["ids"],
    },
    (toolArguments) => setSelected(toolArguments.ids),
  );
  register(
    "accept_resume_suggestion",
    "Accept a conservative sentence-order suggestion for a selected source fact.",
    {
      type: "object",
      properties: {
        fact_id: {
          type: "string",
        },
      },
      required: ["fact_id"],
    },
    (toolArguments) => accept(toolArguments.fact_id),
  );
  register(
    "read_resume_state",
    "Read non-sensitive counters and selected source IDs, not raw text or contact details.",
    {
      type: "object",
      properties: {},
    },
    () => ({
      fact_count: resumeState.facts.length,
      selected_ids: [...resumeState.selected],
      version_count: savedVersions.length,
      mode: "local_rules",
      demo: resumeState.demo,
    }),
    true,
  );
  window.addEventListener("pagehide", () => controller.abort(), {
    once: true,
  });
}
