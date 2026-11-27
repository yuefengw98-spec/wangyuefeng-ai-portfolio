import { serviceFetch, IS_LOCAL_RUNTIME, BACKEND_ENABLED } from "./runtime-config.js";
import { resumeState, selectedFacts, outputText, guardedEdit } from "./state.js";
import { toast, escape } from "./ui.js";
import { starRewriteAI } from "./resume-ai.js";
import { reorderByJobRelevance } from "./job-match.js";

export function faithfulCandidate(source, candidate) {
  if (typeof candidate !== "string" || !candidate.trim() || /(?:^|\n)\s*[STAR]\s*[:：]/.test(candidate)) throw Error("优化结果格式无效。");
  const canonical = text => text.replace(/[\s，。；、,:;.!！?？•●▪\-*]/g,"");
  const sourceLines = source.split("\n").map(canonical).filter(Boolean);
  for (const line of candidate.split("\n").map(canonical).filter(Boolean)) {
    const original = sourceLines.find(original => original.includes(line));
    if (!original) throw Error("优化结果包含原文没有的表述，未应用。");
    const attribution = original.match(/^(协助|参与|配合|支持|负责)/)?.[0];
    if (attribution && !line.startsWith(attribution)) throw Error("优化不能改变原文的职责归属。");
  }
  return candidate.trim();
}

export function groundedRewriteCandidate(source, candidate) {
  if (typeof candidate !== "string" || !candidate.trim() || /(?:^|\n)\s*[STAR]\s*[:：]/i.test(candidate)) throw Error("STAR 候选格式无效。");
  const nums = text => new Set(text.match(/\d+(?:[.,]\d+)*/g) || []);
  const sourceNums = nums(source);
  for (const number of nums(candidate)) if (!sourceNums.has(number)) throw Error("STAR 候选加入了原文没有的数字。");
  const tokens = text => new Set((text.match(/(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9+#./_-]{1,30}(?![A-Za-z0-9])/g) || []).map(x => x.toLowerCase()));
  const sourceTokens = tokens(source);
  for (const token of tokens(candidate)) if (!sourceTokens.has(token)) throw Error("STAR 候选加入了原文没有的英文工具或术语。");
  const attribution = ["协助","参与","配合","支持","负责","主导"].filter(word => source.includes(word));
  if (attribution.length && !attribution.some(word => candidate.includes(word))) throw Error("STAR 候选改变了职责归属。");
  return candidate.trim();
}
export function compactOriginalText(text) {
  const lines = text.split("\n").map(line => line.trim()).filter(Boolean);
  return [...new Set(lines)].join("\n");
}
export function initializeOptimization({commitState}) {
  let candidates = [];
  let activeController = null;
  const content = document.getElementById("optimizationContent");
  const dialog = document.getElementById("optimizationDialog");
  function localCandidate(fact,index = 0) {
    const source = outputText(fact);
    const structured = reorderByJobRelevance({...fact,raw:source},index % 2);
    return {id:fact.id,source,text:guardedEdit(fact,structured || compactOriginalText(source)),reason:"已先按原文分句并整理为易扫描结构；未新增事实。"};
  }
  function drawCandidates(note,loading = false) {
    const applyButton = document.getElementById("applyOptimization");
    if (applyButton) { applyButton.disabled = loading; applyButton.textContent = loading ? "AI 优化中…" : "确认应用"; }
    const cancelButton = document.getElementById("cancelOptimization");
    if (cancelButton) cancelButton.hidden = !loading;
    content.innerHTML = `<div class="optimization-status ${loading ? "is-running" : "is-ready"}"><span></span><div><b>${loading ? "正在继续调用 AI 优化" : "候选已就绪"}</b><p>${escape(note)}</p></div></div>` + candidates.map((entry,index) => `<article class="version-card optimization-entry"><h3><span>${String(index + 1).padStart(2,"0")}</span>${escape(resumeState.facts.find(fact => fact.id === entry.id)?.title || "经历")}</h3><div class="optimization-compare"><div><p>原文</p><pre class="source-quote">${escape(entry.source)}</pre></div><div><p>候选 · 已调整</p><pre class="source-quote">${escape(entry.text)}</pre></div></div>${entry.reason ? `<p class="dialog-note">${escape(entry.reason)}</p>` : ""}</article>`).join("");
  }
  async function propose(mode) {
    if (activeController) return toast("已有优化任务正在运行，可先取消或等待完成。");
    const facts = selectedFacts().filter(fact => ["experience","project"].includes(fact.kind));
    if (!facts.length) return toast("请先导入并选择经历。");
    const button = document.getElementById(mode === "compact" ? "compactResume" : "starOptimize");
    button.disabled = true;
    const oldLabel = button.textContent;
    button.textContent = mode === "star" ? "正在优化…" : "正在整理…";
    candidates = facts.map(localCandidate);
    drawCandidates(mode === "star" ? "基础结构候选已经生成，可以立即查看；本机 AI 正在继续逐项优化表达。" : "已先去除重复空行并整理结构；精简是可选操作，不会强制压成一页。",mode === "star");
    if (!dialog.open) dialog.showModal();
    await new Promise(resolve => requestAnimationFrame(() => resolve()));
    try {
      let result;
      if (mode === "star") {
        activeController = new AbortController();
        const payload = await starRewriteAI({entries:facts.map(fact => ({id:fact.id,text:outputText(fact)})),jobDescription:resumeState.jd},{
          signal:activeController.signal,
          onProgress:(status)=>{
            const title=content.querySelector(".optimization-status b");
            const note=content.querySelector(".optimization-status p");
            if(title) title.textContent=`AI 优化中 · ${Math.round(Number(status.progress || 0))}%`;
            if(note) note.textContent=status.message || "正在检查事实并优化表达";
          },
        });
        result = {mode:payload.mode || "grounded_star_rewrite", model:payload.model, entries:(payload.suggestions || []).map(item => ({id:item.id,text:item.candidate,reason:item.reason}))};
      } else {
        try {
          const response = await serviceFetch("/v1/resume/optimize",{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode,entries:facts.map(fact => ({id:fact.id,text:outputText(fact)})),jobDescription:resumeState.jd}),signal:AbortSignal.timeout(200000)});
          const payload = await response.json();
          if (!response.ok) throw Error(payload.detail || "本机精简服务未连接。");
          result = payload;
        } catch {
          result = {mode:"local_cleanup",entries:facts.map(fact => ({id:fact.id,text:compactOriginalText(outputText(fact))}))};
        }
      }
      const returned = new Map(result.entries.map(entry => [entry.id,entry]));
      candidates = facts.map((fact,index) => {
        const fallback = localCandidate(fact,index);
        const entry = returned.get(fact.id);
        if (!entry) return fallback;
        const source = outputText(fact);
        let checked = String(result.mode).includes("star") ? groundedRewriteCandidate(source,entry.text) : faithfulCandidate(source,entry.text);
        if (checked.replace(/\s+/g,"") === source.replace(/\s+/g,"")) checked = fallback.text;
        return {id:fact.id,source,text:guardedEdit(fact,checked),reason:entry.reason || fallback.reason};
      });
      drawCandidates(result.mode === "local_cleanup" ? "当前使用安全的本地结构整理；可逐条确认，不会强制压缩页数。" : `本机 AI 已完成${result.model ? ` · ${result.model}` : ""}。只生成候选，不自动覆盖；请逐条核对事实。`,false);
    } catch(error) {
      drawCandidates(error?.name === "AbortError"
        ? "已取消本次 AI 优化。立即生成的安全结构候选仍保留，主简历没有被改动。"
        : `AI 本轮未完成（${error.message}）。已保留立即生成的安全结构候选，仍可查看和应用。`,false);
    } finally { activeController = null; button.disabled = false; button.textContent = oldLabel; }
  }
  document.getElementById("starOptimize").addEventListener("click",() => propose("star"));
  document.getElementById("compactResume").addEventListener("click",() => propose("compact"));
  document.getElementById("cancelOptimization")?.addEventListener("click",()=>activeController?.abort());
  dialog.addEventListener("close",()=>activeController?.abort());
  document.getElementById("applyOptimization").addEventListener("click",() => {
    if (candidates.some(entry => {
      const fact = resumeState.facts.find(fact => fact.id === entry.id);
      return !fact || outputText(fact) !== entry.source;
    })) return toast("经历已发生变化，请重新生成候选。");
    for (const entry of candidates) resumeState.edits[entry.id] = entry.text;
    commitState();
    dialog.close();
    toast("已应用候选，原始事实保持不变。");
  });
}
