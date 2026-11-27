import { serviceFetch, IS_LOCAL_RUNTIME, BACKEND_ENABLED } from "./runtime-config.js";
import { browserAIAvailable } from './browser-ai.js';



export async function availableParserEngine() {
  try {
    const response = await serviceFetch(`/v1/health`,{signal:AbortSignal.timeout(1200),credentials:'omit'});
    if (response.ok) {
      const status = await response.json();
      if (status.cloud?.configured) return 'cloud';
      if (status.qwen?.available) return 'local-qwen';
      return 'local-text';
    }
  } catch {}
  return 'browser';
}

function report(onProgress, progress, message, stage='running', progressMode='determinate', elapsedSeconds=null, details={}) {
  try { onProgress?.({progress, message, stage, progressMode, elapsedSeconds, ...details}); } catch {}
}

function timedSignal(signal, milliseconds) {
  const timeout = AbortSignal.timeout(milliseconds);
  return signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : (signal || timeout);
}

function cancelledError() {
  return new DOMException('已取消，当前主简历未改变。', 'AbortError');
}

async function legacyParse(file, engine, onProgress) {
  const body = new FormData();
  body.append('file',file);
  body.append('engine',engine === 'cloud' ? 'cloud' : engine === 'local-qwen' ? 'qwen' : 'text');
  report(onProgress, 8, '正在上传文件到本机解析服务');
  let response;
  try {
    response = await serviceFetch(`/v1/resume/parse`,{method:'POST',body,credentials:'omit',signal:AbortSignal.timeout(engine === 'cloud' ? 180000 : 340000)});
  } catch { throw Error('本机解析服务无法连接或超时，当前简历未改变。'); }
  const result = await response.json().catch(()=>({}));
  if (!response.ok) throw Error(result.detail || '本机解析失败。');
  report(onProgress, 100, '解析完成，可以开始核对和编辑','done');
  return result;
}

async function pollParseJob(jobId, engine, onProgress, {signal} = {}) {
  const started = Date.now();
  const hardTimeoutMs = engine === 'cloud' ? 180000 : 360000;
  while (Date.now() - started < hardTimeoutMs) {
    if (signal?.aborted) {
      await cancelLocalParse(jobId);
      throw cancelledError();
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 650);
      signal?.addEventListener('abort', () => { clearTimeout(timer); reject(cancelledError()); }, {once:true});
    });
    let response;
    try {
      response = await serviceFetch(`/v1/resume/parse-jobs/${encodeURIComponent(jobId)}`,{
        credentials:'omit',signal:timedSignal(signal, 5000)
      });
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw cancelledError();
      report(onProgress, 5, '解析服务仍在运行，正在重新获取进度');
      continue;
    }
    const status = await response.json().catch(()=>({}));
    if (!response.ok) throw Error(status.detail || '无法读取解析进度。');
    report(onProgress, status.progress, status.message || '正在解析', status.stage || 'running', status.progressMode || 'determinate', status.elapsedSeconds, {
      sectionStatus: status.sectionStatus || null,
      partialResume: status.partialResume || null,
      stageTimingsMs: status.stageTimingsMs || null,
    });
    if (status.stage === 'done') {
      if (!status.result) throw Error('解析已结束，但没有返回结果。');
      return status.result;
    }
    if (status.stage === 'cancelled') throw cancelledError();
    if (status.stage === 'error') throw Error(status.error || status.message || '解析失败。');
  }
  throw Error(engine === 'cloud'
    ? '云端解析超过 3 分钟，已停止等待；基础提取结果仍可手动使用。'
    : '本机模型解析超过 6 分钟，已停止等待；建议改用云端快速解析或基础版面提取。');
}

export async function cancelLocalParse(jobId) {
  if (!jobId) return;
  try { await serviceFetch(`/v1/resume/parse-jobs/${encodeURIComponent(jobId)}`,{method:'DELETE',credentials:'omit',signal:AbortSignal.timeout(4000)}); } catch {}
}

export async function retryLocalParse(jobId, engine, onProgress, options = {}) {
  const response = await serviceFetch(`/v1/resume/parse-jobs/${encodeURIComponent(jobId)}/retry`,{
    method:'POST',credentials:'omit',signal:timedSignal(options.signal,10000)
  });
  const created = await response.json().catch(()=>({}));
  if (!response.ok || !created.jobId) throw Error(created.detail || '无法重试解析任务。');
  options.onJob?.(created.jobId);
  report(onProgress, created.progress || 2, created.message || '重试任务已创建', created.stage || 'queued');
  return pollParseJob(created.jobId, engine, onProgress, options);
}

export async function requestLocalParse(file, engine, onProgress, options = {}) {
  const body = new FormData();
  body.append('file',file);
  body.append('engine',engine === 'cloud' ? 'cloud' : engine === 'local-qwen' ? 'qwen' : 'text');
  report(onProgress, 3, '正在创建解析任务','queued');
  let create;
  try {
    create = await serviceFetch(`/v1/resume/parse-jobs`,{
      method:'POST',body,credentials:'omit',signal:timedSignal(options.signal,30000)
    });
  } catch (error) {
    if (options.signal?.aborted || error?.name === 'AbortError') throw cancelledError();
    return legacyParse(file, engine, onProgress);
  }
  if (create.status === 404 || create.status === 405) return legacyParse(file, engine, onProgress);
  const created = await create.json().catch(()=>({}));
  if (!create.ok) throw Error(created.detail || '无法创建本机解析任务。');
  if (!created.jobId) return legacyParse(file, engine, onProgress);
  options.onJob?.(created.jobId);
  return pollParseJob(created.jobId, engine, onProgress, options);
}
