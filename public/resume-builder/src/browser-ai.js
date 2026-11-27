import { IS_LOCAL_RUNTIME } from "./runtime-config.js";
const WEBLLM_URL = 'https://esm.run/@mlc-ai/web-llm@0.2.82';
const PRIMARY_MODEL = 'Qwen3-1.7B-q4f16_1-MLC';
const FALLBACK_MODEL = 'Qwen3-0.6B-q4f16_1-MLC';
let enginePromise = null;
let activeModel = null;

function emitProgress(detail) {
  try { window.dispatchEvent(new CustomEvent('resume-ai-progress',{detail})); } catch {}
}

export function browserAIAvailable() {
  return (IS_LOCAL_RUNTIME || globalThis.RESUME_RUNTIME_CONFIG?.enableBrowserAI === true) && typeof navigator !== 'undefined' && !!navigator.gpu;
}

async function loadEngine(modelId = PRIMARY_MODEL) {
  if (enginePromise && activeModel === modelId) return enginePromise;
  activeModel = modelId;
  enginePromise = (async () => {
    if (!IS_LOCAL_RUNTIME && globalThis.RESUME_RUNTIME_CONFIG?.enableBrowserAI !== true) throw Error('在线版 AI 尚未配置，可继续编辑和导出简历。');
    if (!browserAIAvailable()) throw Error('当前浏览器/显卡未启用 WebGPU，无法运行免费浏览器 AI。');
    emitProgress({stage:'loading',progress:0,text:'正在载入免费浏览器 AI…首次使用需要下载模型。',model:modelId});
    const webllm = await import(WEBLLM_URL);
    const engine = await webllm.CreateMLCEngine(modelId,{
      initProgressCallback(report) {
        emitProgress({stage:'loading',progress:Number(report.progress || 0),text:report.text || '正在下载/加载模型…',model:modelId});
      }
    });
    emitProgress({stage:'ready',progress:1,text:'浏览器 AI 已就绪',model:modelId});
    return engine;
  })().catch(error => {
    enginePromise = null;
    emitProgress({stage:'error',progress:0,text:error?.message || '浏览器 AI 加载失败',model:modelId});
    throw error;
  });
  return enginePromise;
}

export async function ensureBrowserAI() {
  try { return await loadEngine(PRIMARY_MODEL); }
  catch (primaryError) {
    if (activeModel === FALLBACK_MODEL) throw primaryError;
    emitProgress({stage:'loading',progress:0,text:'主模型加载失败，尝试轻量模型…',model:FALLBACK_MODEL});
    return loadEngine(FALLBACK_MODEL);
  }
}

function stripThinking(text='') {
  return String(text).replace(/<think>[\s\S]*?<\/think>\s*/gi,'').trim();
}
function extractJson(text='') {
  const cleaned = stripThinking(text).replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'').trim();
  try { return JSON.parse(cleaned); } catch {}
  const firstObj = cleaned.indexOf('{');
  const firstArr = cleaned.indexOf('[');
  const start = firstObj < 0 ? firstArr : firstArr < 0 ? firstObj : Math.min(firstObj,firstArr);
  if (start < 0) throw Error('AI 没有返回可解析的 JSON。');
  const open = cleaned[start], close = open === '{' ? '}' : ']';
  let depth=0, quoted=false, escaped=false;
  for (let i=start;i<cleaned.length;i++) {
    const ch=cleaned[i];
    if (quoted) {
      if (escaped) escaped=false;
      else if (ch==='\\') escaped=true;
      else if (ch==='"') quoted=false;
      continue;
    }
    if (ch==='"') {quoted=true; continue;}
    if (ch===open) depth++;
    if (ch===close) depth--;
    if (depth===0) return JSON.parse(cleaned.slice(start,i+1));
  }
  throw Error('AI JSON 输出不完整。');
}

async function complete(system, user, maxTokens=1600) {
  const engine = await ensureBrowserAI();
  const response = await engine.chat.completions.create({
    messages:[
      {role:'system',content:system + '\n不要输出思考过程，不要 Markdown，只输出要求的最终内容。'},
      {role:'user',content:user}
    ],
    temperature:0.12,
    top_p:0.8,
    max_tokens:maxTokens,
    stream:false,
    extra_body:{enable_thinking:false}
  });
  const content = response?.choices?.[0]?.message?.content || '';
  if (!content.trim()) throw Error('浏览器 AI 返回为空。');
  return {content,model:activeModel};
}

function numbers(text=''){ return new Set(String(text).match(/\d+(?:[.,]\d+)*/g)||[]); }
function english(text=''){ return new Set((String(text).match(/(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9+#./_-]{1,30}(?![A-Za-z0-9])/g)||[]).map(x=>x.toLowerCase())); }
function validateRewrite(source,candidate){
  if (!candidate?.trim()) return false;
  if (/(?:^|\n)\s*[STAR]\s*[:：]/i.test(candidate)) return false;
  const sn=numbers(source), cn=numbers(candidate); for(const x of cn) if(!sn.has(x)) return false;
  const se=english(source), ce=english(candidate); for(const x of ce) if(!se.has(x)) return false;
  const attrs=['协助','参与','配合','支持','负责','主导'].filter(x=>source.includes(x));
  if (attrs.length && !attrs.some(x=>candidate.includes(x))) return false;
  return true;
}
function cleanSuggestions(entries,suggestions){
  const sources=new Map(entries.map(x=>[x.id,x.text])); const out=[]; const seen=new Set();
  for(const item of Array.isArray(suggestions)?suggestions:[]){
    if(!item?.id || seen.has(item.id) || !sources.has(item.id)) continue;
    const candidate=String(item.candidate||'').trim();
    if(!validateRewrite(sources.get(item.id),candidate)) continue;
    seen.add(item.id); out.push({id:item.id,candidate,reason:String(item.reason||'').slice(0,300)});
  }
  return out;
}

const RULES = `你是中文求职简历助手。必须严格依据用户提供的简历事实，不得虚构公司、职责、工具、技能、数字、成果、学历、证书。岗位JD中简历没有证据的要求只能标记为“暂无证据”，绝不能写进候选简历。经历改写必须保留责任边界；如果原文是“参与/协助/配合/支持”，不得升级为“负责/主导”。原文中的数字与英文工具名只能保留，不能新增。STAR只作为内部组织方法，不向用户显示S/T/A/R标签。`;

export async function browserAnalyzeJob(payload){
  const input={role:payload.role||'',company:payload.company||'',jobDescription:String(payload.jobDescription||'').slice(0,9000),resumeText:String(payload.resumeText||'').slice(0,12000),entries:(payload.entries||[]).slice(0,30)};
  const {content,model}=await complete(RULES + `\n请只返回JSON对象：{"summary":"...","matchedRequirements":["..."],"missingEvidence":["..."],"suggestions":[{"id":"原始id","candidate":"候选表达","reason":"理由"}]}。matchedRequirements只写有简历证据的要求，missingEvidence只写JD中简历暂无证据的要求。`,JSON.stringify(input),1800);
  const result=extractJson(content);
  return {model:`${model} · 浏览器免费模型`,mode:'browser_webllm_job_analysis',result:{
    summary:String(result.summary||'已完成岗位分析。').slice(0,1200),
    matchedRequirements:(Array.isArray(result.matchedRequirements)?result.matchedRequirements:[]).map(String).slice(0,30),
    missingEvidence:(Array.isArray(result.missingEvidence)?result.missingEvidence:[]).map(String).slice(0,30),
    suggestions:cleanSuggestions(input.entries,result.suggestions)
  }};
}

export async function browserAskResume(payload){
  const input={instruction:String(payload.instruction||'').slice(0,2000),jobDescription:String(payload.jobDescription||'').slice(0,7000),resumeText:String(payload.resumeText||'').slice(0,12000),entries:(payload.entries||[]).slice(0,30)};
  const {content,model}=await complete(RULES + `\n回答用户如何修改简历。只返回JSON对象：{"answer":"简洁具体的中文建议","suggestions":[{"id":"原始id","candidate":"候选表达","reason":"理由"}]}。如果缺少事实，answer中明确指出需要用户补充，不得自行补写。`,JSON.stringify(input),1600);
  const result=extractJson(content);
  return {model:`${model} · 浏览器免费模型`,mode:'browser_webllm_resume_chat',result:{answer:String(result.answer||'已整理修改建议。').slice(0,2400),suggestions:cleanSuggestions(input.entries,result.suggestions)}};
}

export async function browserStarRewrite(payload){
  const entries=(payload.entries||[]).slice(0,30).map(x=>({id:String(x.id),text:String(x.text||'').slice(0,3000)}));
  const input={entries,jobDescription:String(payload.jobDescription||'').slice(0,5000)};
  const {content,model}=await complete(RULES + `\n对entries逐条进行STAR式简历表达优化，但最终只给自然简历句子。只返回JSON对象：{"suggestions":[{"id":"原始id","candidate":"候选表达","reason":"简短理由"}]}。尽量优化“动作—方法—结果”的顺序；没有结果数据时不要编造结果。`,JSON.stringify(input),1900);
  const result=extractJson(content);
  const suggestions=cleanSuggestions(entries,result.suggestions);
  if(!suggestions.length) throw Error('浏览器 AI 候选未通过事实约束，请补充更完整的经历后重试。');
  return {model:`${model} · 浏览器免费模型`,mode:'browser_webllm_star',suggestions};
}

function canonical(text=''){return String(text).replace(/[\s，。；、,:;.!！?？•●▪\-*|｜]/g,'').toLowerCase();}
function groundedValue(value, source){
  const v=String(value||'').trim(); if(!v) return '';
  const cv=canonical(v), cs=canonical(source); return cv && cs.includes(cv) ? v : '';
}
function asArray(value){return Array.isArray(value)?value:[];}

export async function browserStructureResume(sourceText){
  const source=String(sourceText||'').slice(0,16000);
  if(!source.trim()) throw Error('没有可供 AI 结构化的简历文字。');
  const schemaHint={
    basicInfo:{name:'',phone:'',email:'',location:'',website:'',photo:''},
    education:[{school:'',major:'',degree:'',startDate:'',endDate:'',description:''}],
    internships:[{company:'',position:'',startDate:'',endDate:'',bullets:['']}],
    projects:[{name:'',role:'',startDate:'',endDate:'',bullets:['']}],
    skillsCertificates:{skills:[''],certificates:[''],languages:[''],awards:['']},
    summary:''
  };
  const {content,model}=await complete(`你是中文简历信息抽取器。只能从原文逐字抽取，不润色、不改写、不推断、不补全。无法确定就留空。把工作/实习放 internships，把科研/校园/社会实践/志愿/课程/竞赛项目放 projects。技能、证书、语言、荣誉分别放对应数组。必须只返回一个JSON对象，键结构与示例完全一致：${JSON.stringify(schemaHint)}`,source,2600);
  const raw=extractJson(content);
  const bi=raw.basicInfo||{};
  const resume={basicInfo:{name:groundedValue(bi.name,source),phone:groundedValue(bi.phone,source),email:groundedValue(bi.email,source),location:groundedValue(bi.location,source),website:groundedValue(bi.website,source),photo:''},education:[],internships:[],projects:[],skillsCertificates:{skills:[],certificates:[],languages:[],awards:[]},summary:groundedValue(raw.summary,source)};
  for(const item of asArray(raw.education).slice(0,20)){
    const entry={}; for(const key of ['school','major','degree','startDate','endDate','description']) entry[key]=groundedValue(item?.[key],source);
    if(Object.values(entry).some(Boolean)) resume.education.push(entry);
  }
  for(const [key,fields] of [['internships',['company','position']],['projects',['name','role']]]){
    for(const item of asArray(raw[key]).slice(0,30)){
      const entry={startDate:groundedValue(item?.startDate,source),endDate:groundedValue(item?.endDate,source),bullets:asArray(item?.bullets).map(x=>groundedValue(x,source)).filter(Boolean).slice(0,12)};
      for(const f of fields) entry[f]=groundedValue(item?.[f],source);
      if(fields.some(f=>entry[f]) || entry.bullets.length) resume[key].push(entry);
    }
  }
  for(const key of ['skills','certificates','languages','awards']) resume.skillsCertificates[key]=asArray(raw.skillsCertificates?.[key]).map(x=>groundedValue(x,source)).filter(Boolean).slice(0,60);
  return {resume,model:`${model} · 浏览器免费模型`,warnings:['浏览器 AI 仅保留能在原文中逐字找到的字段；请核对分组与日期。'],mode:'browser_webllm_extract'};
}

export function browserAIStatus(){return {available:browserAIAvailable(),loaded:!!enginePromise,model:activeModel||PRIMARY_MODEL};}
