import { serviceFetch, IS_LOCAL_RUNTIME, BACKEND_ENABLED } from "./runtime-config.js";
import { resumeState } from "./state.js";



function anonymousStructure() {
  const resume = resumeState.resume || {};
  const basics = resume.basicInfo || {};
  const grouped = resume.skillsCertificates || {};
  return {
    basicFieldPresence: Object.fromEntries(["name","phone","email","location","website","photo"].map(key => [key, Boolean(basics[key])])),
    sectionCounts: {
      education: resume.education?.length || 0,
      internships: resume.internships?.length || 0,
      projects: resume.projects?.length || 0,
      skills: grouped.skills?.length || 0,
      certificates: grouped.certificates?.length || 0,
      languages: grouped.languages?.length || 0,
      awards: grouped.awards?.length || 0,
      custom: resumeState.customSections?.length || 0,
    },
    hasSummary: Boolean(resume.summary),
    sourceCharacterBucket: resumeState.raw ? `${Math.floor(resumeState.raw.length / 500) * 500}-${Math.floor(resumeState.raw.length / 500) * 500 + 499}` : "0",
  };
}

function scrub(value) {
  if (Array.isArray(value)) return value.map(scrub);
  if (!value || typeof value !== "object") return value;
  const output = {};
  for (const [key, child] of Object.entries(value)) {
    if (/(sourceText|blocks|prompt|resume|phone|email|name|quote|raw|value|address|location|company|organization|employer)/i.test(key)) continue;
    output[key] = scrub(child);
  }
  return output;
}

export async function buildDiagnosticPackage(includeAnonymousStructure = false) {
  let health = {}, diagnostics = {};
  try { health = await serviceFetch(`/v1/health`, {credentials:"omit",signal:AbortSignal.timeout(5000)}).then(response => response.json()); } catch {}
  try { diagnostics = await serviceFetch(`/v1/diagnostics`, {credentials:"omit",signal:AbortSignal.timeout(5000)}).then(response => response.json()); } catch {}
  const manifest = {
    format: "resume-builder-diagnostic-v1", generatedAt: new Date().toISOString(),
    privacy: {containsResumeBody:false,containsContactDetails:false,containsFileName:false,anonymousStructureIncluded:Boolean(includeAnonymousStructure)},
    browser: {userAgent:navigator.userAgent,language:navigator.language,platform:navigator.platform},
    page: {origin:location.origin,appVersion:"5.9",parserEngineVersion:"5.8"},
    service: scrub({health,diagnostics}),
    structure: includeAnonymousStructure ? anonymousStructure() : undefined,
  };
  const serialized = JSON.stringify(manifest, null, 2);
  const forbidden = [resumeState.profile?.phone, resumeState.profile?.email, resumeState.profile?.name, resumeState.raw]
    .filter(value => typeof value === "string" && value.length >= 3);
  if (forbidden.some(value => serialized.includes(value))) throw Error("隐私检查未通过，诊断包已停止生成。");
  const zip = new JSZip();
  zip.file("diagnostic.json", serialized);
  zip.file("PRIVACY.txt", "默认不包含简历正文、姓名、手机号、邮箱、文件名或 AI 提示词。匿名结构只包含字段是否存在、板块数量和字数区间。\n");
  return zip.generateAsync({type:"blob",compression:"DEFLATE"});
}

export function initializeDiagnosticPackage({toast,download}) {
  const dialog = document.getElementById("betaFeedbackDialog");
  document.getElementById("betaFeedback")?.addEventListener("click", () => dialog?.showModal());
  document.getElementById("exportDiagnosticPackage")?.addEventListener("click", async event => {
    event.currentTarget.disabled = true;
    try {
      const blob = await buildDiagnosticPackage(Boolean(document.getElementById("includeAnonymousStructure")?.checked));
      download(blob, "diagnostic-package.zip");
      dialog?.close();
      toast("匿名诊断包已导出；默认不含简历正文和联系方式。");
    } catch (error) { toast(error.message || "诊断包生成失败。"); }
    finally { event.currentTarget.disabled = false; }
  });
}
