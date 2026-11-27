import { serviceFetch, IS_LOCAL_RUNTIME, BACKEND_ENABLED } from "./runtime-config.js";
import { browserAnalyzeJob, browserAskResume, browserStarRewrite, browserAIStatus } from './browser-ai.js';

function cancelledError(){ return new DOMException('已取消，本次结果未写入。','AbortError'); }
function timedSignal(signal, timeout) {
  const own = AbortSignal.timeout(timeout);
  return signal && AbortSignal.any ? AbortSignal.any([signal,own]) : (signal || own);
}
async function postLocal(path, body, timeout = 200000, signal = null) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const combined = signal && AbortSignal.any ? AbortSignal.any([signal,controller.signal]) : controller.signal;
  try {
    const response = await serviceFetch(path,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:combined});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.detail || '本机 AI 服务未连接。');
    return data;
  } catch (error) {
    if (signal?.aborted) throw cancelledError();
    throw error;
  } finally { clearTimeout(timer); }
}
async function localHealth(){
  try { const r=await serviceFetch('/v1/assistant/health',{credentials:'omit',signal:AbortSignal.timeout(1800)}); return r.ok ? r.json() : {available:false}; }
  catch { return {available:false}; }
}
export async function cancelAssistantJob(jobId){
  if (!jobId) return;
  try { await serviceFetch(`/v1/assistant/jobs/${encodeURIComponent(jobId)}`,{method:'DELETE',credentials:'omit',signal:AbortSignal.timeout(4000)}); } catch {}
}
async function pollAssistantJob(jobId, options = {}) {
  const started = Date.now();
  while (Date.now() - started < (options.timeout || 180000)) {
    if (options.signal?.aborted) { await cancelAssistantJob(jobId); throw cancelledError(); }
    try {
      await new Promise((resolve,reject) => {
        const timer=setTimeout(resolve,650);
        options.signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(cancelledError());},{once:true});
      });
    } catch(error) {
      if(options.signal?.aborted) { await cancelAssistantJob(jobId); throw cancelledError(); }
      throw error;
    }
    let response;
    try {
      response=await serviceFetch(`/v1/assistant/jobs/${encodeURIComponent(jobId)}`,{credentials:'omit',signal:timedSignal(options.signal,5000)});
    } catch(error) {
      if(options.signal?.aborted) throw cancelledError();
      options.onProgress?.({stage:'reconnecting',progress:5,message:'AI 仍在运行，正在重新获取进度'});
      continue;
    }
    const status=await response.json().catch(()=>({}));
    if(!response.ok) throw Error(status.detail || '无法读取 AI 任务进度。');
    options.onProgress?.(status);
    if(status.stage==='done') return status.result;
    if(status.stage==='cancelled') throw cancelledError();
    if(status.stage==='error') throw Error(status.error || status.message || 'AI 任务失败。');
  }
  await cancelAssistantJob(jobId);
  throw Error('AI 响应超时，已停止等待；安全的即时候选仍然保留。');
}
export async function requestAssistantJob(kind,payload,options={}) {
  let response;
  try {
    response=await serviceFetch(`/v1/assistant/jobs`,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,payload}),signal:timedSignal(options.signal,12000)});
  } catch(error) {
    if(options.signal?.aborted) throw cancelledError();
    throw error;
  }
  if(response.status===404 || response.status===405) throw Error('AI 任务接口不可用。');
  const created=await response.json().catch(()=>({}));
  if(!response.ok || !created.jobId) throw Error(created.detail || '无法创建 AI 任务。');
  options.onJob?.(created.jobId);
  options.onProgress?.(created);
  return pollAssistantJob(created.jobId,options);
}
export async function analyzeJobAI(payload,options={}){
  try { return await requestAssistantJob('job-analysis',payload,options); }
  catch (localError) {
    if(options.signal?.aborted || localError?.name==='AbortError') throw localError;
    try { return await postLocal('/v1/assistant/job-analysis',payload,200000,options.signal); }
    catch (directError) { if(options.signal?.aborted || directError?.name==='AbortError') throw directError; }
    try { return await browserAnalyzeJob(payload); }
    catch (browserError) { throw Error(`AI 暂不可用：${browserError.message || localError.message}`); }
  }
}
export async function askResumeAI(payload,options={}){
  try { return await requestAssistantJob('chat',payload,options); }
  catch (localError) {
    if(options.signal?.aborted || localError?.name==='AbortError') throw localError;
    try { return await postLocal('/v1/assistant/chat',payload,200000,options.signal); }
    catch (directError) { if(options.signal?.aborted || directError?.name==='AbortError') throw directError; }
    try { return await browserAskResume(payload); }
    catch (browserError) { throw Error(`AI 暂不可用：${browserError.message || localError.message}`); }
  }
}
export async function starRewriteAI(payload,options={}){
  try { return await requestAssistantJob('star',payload,options); }
  catch (localError) {
    if(options.signal?.aborted || localError?.name==='AbortError') throw localError;
    try { return await postLocal('/v1/assistant/star',payload,200000,options.signal); }
    catch (directError) { if(options.signal?.aborted || directError?.name==='AbortError') throw directError; }
    try { return await browserStarRewrite(payload); }
    catch (browserError) { throw Error(`STAR AI 暂不可用：${browserError.message || localError.message}`); }
  }
}
export async function assistantHealth(){
  const local=await localHealth();
  if(local.available) return {...local,provider:'ollama'};
  const browser=browserAIStatus();
  return browser.available ? {available:true,model:browser.model,provider:'browser-webllm',loaded:browser.loaded} : {available:false,model:null,provider:'none'};
}
