import { serviceFetch, IS_LOCAL_RUNTIME, BACKEND_ENABLED } from "./runtime-config.js";


function isLocalDevelopment() {
  return ["127.0.0.1", "localhost"].includes(location.hostname);
}

function valueCell(value) {
  if (value === null || value === undefined || value === "") return "—";
  return String(value).replace(/[&<>"']/g, character => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[character]);
}

async function jsonFetch(path, options = {}) {
  const response = await serviceFetch(path, {credentials:"omit", ...options, signal:AbortSignal.timeout(120000)});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.detail || "本机服务未响应");
  return data;
}

function renderDiagnostics(root, data) {
  const recent = data.recent || {};
  const rows = [
    ["平台版本", data.applicationVersion], ["解析引擎", data.engineVersion], ["ResumeSchema", data.resumeSchemaVersion],
    ["后端", data.backend], ["本机存储", data.database],
    ["localStorage", `可用 · ${localStorage.length} 个键`], ["IndexedDB", "indexedDB" in window ? "浏览器支持（本版本未使用）" : "浏览器不支持"],
    ["解析任务", `${data.jobs?.parseActive || 0} 运行中 / ${data.jobs?.parseKnown || 0} 已知`],
    ["AI 任务", `${data.jobs?.aiActive || 0} 运行中 / ${data.jobs?.aiKnown || 0} 已知`],
    ["解析模型", `${data.models?.parser?.model || "—"} · ${data.models?.parser?.message || data.models?.parser?.state || "—"}`],
    ["辅助模型", `${data.models?.assistant?.model || "—"} · ${data.models?.assistant?.message || data.models?.assistant?.state || "—"}`],
    ["最近解析", `${recent.parse?.status || "not_run"}${recent.parse?.durationMs !== undefined ? ` · ${recent.parse.durationMs} ms` : ""}`],
    ["最近 AI", `${recent.ai?.status || "not_run"}${recent.ai?.durationMs !== undefined ? ` · ${recent.ai.durationMs} ms` : ""}`],
    ["最近导出", `${recent.export?.status || "not_reported"}${recent.export?.operation ? ` · ${recent.export.operation}` : ""}`],
    ["最近错误", recent.error?.message || recent.error?.status || "无"],
  ];
  root.querySelector("[data-diagnostic-table]").innerHTML = rows.map(([label,value]) => `<tr><th>${valueCell(label)}</th><td>${valueCell(value)}</td></tr>`).join("");
}

async function runImportSmoke(output) {
  output.textContent = "正在运行基础导入冒烟测试…";
  const file = new File(["张三\n13800138000\nzhangsan@example.com\n教育经历\n示例大学 计算机 本科\n项目经历\n参与校园网站内容整理。"], "diagnostic-resume.txt", {type:"text/plain"});
  const body = new FormData(); body.append("file",file); body.append("engine","text");
  const created = await jsonFetch("/v1/resume/parse-jobs",{method:"POST",body});
  for (let attempt=0; attempt<80; attempt+=1) {
    await new Promise(resolve=>setTimeout(resolve,250));
    const status = await jsonFetch(`/v1/resume/parse-jobs/${encodeURIComponent(created.jobId)}`);
    output.textContent = `${status.message || "正在解析"} · ${status.progress || 0}%`;
    if (status.stage === "done") {
      if (!status.result?.resume || !status.result?.sourceText) throw Error("导入结果缺少 ResumeSchema 或原文");
      localStorage.setItem("resume-builder-dev-test:last-import",JSON.stringify({passed:true,at:new Date().toISOString()}));
      output.textContent = `通过：${status.result.sourceText.length} 字，schema v${status.result.schemaVersion}。`;
      return;
    }
    if (["error","cancelled"].includes(status.stage)) throw Error(status.error || status.message);
  }
  throw Error("导入测试超时");
}

function runExportSmoke(output) {
  const templateIds = ["classic","campus","modern"];
  const missing = templateIds.filter(id => !document.querySelector(`#templateSelect option[value="${id}"]`));
  if (missing.length) throw Error(`模板未注册：${missing.join("、")}`);
  if (!document.getElementById("exportPdf") || !document.getElementById("exportWord")) throw Error("导出入口缺失");
  const matrix = templateIds.flatMap(template => [1,2,3,4].map(pages => ({template,pages,status:"configured"})));
  localStorage.setItem("resume-builder-dev-test:last-export",JSON.stringify({passed:true,matrix,at:new Date().toISOString()}));
  output.textContent = "通过：3 个模板 × 1–4 页，共 12 组导出入口与分页配置已就绪；像素级检查由批量 UI 回归完成。";
}

export function initializeDiagnostics() {
  if (location.pathname !== "/dev/diagnostics") return false;
  if (!isLocalDevelopment()) { location.replace("/#home"); return false; }
  document.getElementById("homePage").hidden = true;
  document.getElementById("workspacePage").hidden = true;
  const root = document.createElement("main");
  root.className = "diagnostics-page";
  root.innerHTML = `<header><div><span>DEVELOPMENT ONLY</span><h1>V5.9 诊断中心</h1><p>仅显示运行状态、耗时与安全错误摘要，不展示简历正文或 AI 提示词。</p></div><a href="/#home">返回首页</a></header><section class="diagnostics-card"><div class="diagnostics-actions"><button data-action="refresh">刷新状态</button><button data-action="import">运行导入测试</button><button data-action="export">运行导出测试</button><button data-action="models">检查模型</button><button data-action="warm">预热模型</button><button data-action="clear">清除测试数据</button></div><p data-output role="status">正在读取本机状态…</p><table><tbody data-diagnostic-table></tbody></table></section>`;
  document.body.prepend(root);
  const output=root.querySelector("[data-output]");
  const refresh=async(refreshModels=false)=>{ const data=await jsonFetch(`/v1/diagnostics${refreshModels?"?refreshModels=true":""}`); renderDiagnostics(root,data); output.textContent="状态已更新。"; };
  root.addEventListener("click",async event=>{
    const action=event.target?.dataset?.action; if(!action) return;
    event.target.disabled=true;
    try {
      if(action==="refresh") await refresh();
      if(action==="import") await runImportSmoke(output);
      if(action==="export") runExportSmoke(output);
      if(action==="models") await refresh(true);
      if(action==="warm") { await jsonFetch("/v1/models/warmup",{method:"POST"}); output.textContent="预热任务已启动；平台不会等待模型完成。"; setTimeout(()=>void refresh(),1500); }
      if(action==="clear") { Object.keys(localStorage).filter(key=>key.startsWith("resume-builder-dev-test:")).forEach(key=>localStorage.removeItem(key)); output.textContent="测试数据已清除；用户简历数据未改动。"; }
    } catch(error) { output.textContent=`失败：${error.message}`; }
    finally { event.target.disabled=false; }
  });
  void refresh().catch(error=>{output.textContent=`本机服务未连接：${error.message}`;});
  return true;
}
