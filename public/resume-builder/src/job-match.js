import { resumeState, selectedFacts, outputText } from "./state.js";
import { currentResume, hasResumeContent } from "./resume-data.js";
import { jobKeywordLexicon } from "./job-keywords.js";
function keywords() {
  const jobSearchText = `${resumeState.jd} ${resumeState.role}`.toLowerCase();
  return jobKeywordLexicon.filter((keyword) => jobSearchText.includes(keyword.toLowerCase()));
}
function structuredResumeText() {
  const resume = currentResume();
  return [
    ...resume.education.flatMap(entry => [entry.school,entry.major,entry.degree,entry.description]),
    ...resume.internships.flatMap(entry => [entry.company,entry.position,...entry.bullets]),
    ...resume.projects.flatMap(entry => [entry.name,entry.role,...entry.bullets]),
    ...Object.values(resume.skillsCertificates).flat(),
    resume.summary,
  ].filter(Boolean).join("\n");
}
const actionPattern = /(负责|完成|主导|参与|策划|搭建|设计|开发|运营|执行|协调|推动|管理|分析|优化|撰写|制作|交付|调研|建立|组织|维护|实现|提升|降低|增长|获得|led|built|created|designed|developed|managed|analyzed|improved|delivered)/i;
const resultPattern = /(提升|增长|降低|减少|节省|达成|完成|实现|获得|入选|获奖|交付|上线|发布|转化|播放|阅读|用户|客户|结果|成果|improved|increased|reduced|saved|delivered|launched|result)/i;
const numberPattern = /(?:\d+(?:\.\d+)?\s*(?:%|万|千|百|人|次|篇|项|个|份|小时|天|月|年|w|k|m)?)|(?:第[一二三四五六七八九十]+)|(?:一等|二等|三等)/i;
const datePattern = /(?:19|20)\d{2}(?:[./年-]\d{1,2})?|至今|present/i;
function clampScore(value, max) { return Math.max(0, Math.min(max, Math.round(value))); }
function scoredRatio(items, pattern, max) {
  if (!items.length) return 0;
  return clampScore(items.filter(item => pattern.test(item)).length / items.length * max, max);
}
function evaluation(resume, jobKeywords, matchedKeywords) {
  const experienceEntries = [
    ...resume.internships.map(entry => ({heading:`${entry.company || ""}${entry.position || ""}`,dates:`${entry.startDate || ""}${entry.endDate || ""}`,bullets:entry.bullets || []})),
    ...resume.projects.map(entry => ({heading:`${entry.name || ""}${entry.role || ""}`,dates:`${entry.startDate || ""}${entry.endDate || ""}`,bullets:entry.bullets || []})),
  ].filter(entry => entry.heading || entry.bullets.length);
  const bullets = experienceEntries.flatMap(entry => entry.bullets).map(String).filter(Boolean);
  const educationReady = resume.education.some(entry => entry.school || entry.major || entry.degree);
  const skillsReady = Object.values(resume.skillsCertificates).flat().some(Boolean);
  const completeness = clampScore(
    (resume.basicInfo.name ? 4 : 0) +
    (resume.basicInfo.phone || resume.basicInfo.email ? 4 : 0) +
    (educationReady ? 5 : 0) +
    (experienceEntries.length ? 8 : 0) +
    (skillsReady ? 2 : 0) +
    (resume.summary ? 2 : 0), 25);
  const evidence = clampScore(
    (experienceEntries.some(entry => entry.heading.trim()) ? 5 : 0) +
    Math.min(6, bullets.length * 2) +
    scoredRatio(bullets, actionPattern, 5) +
    scoredRatio(bullets, resultPattern, 5) +
    scoredRatio(bullets, numberPattern, 4), 25);
  const datedEntries = [
    ...resume.education.map(entry => `${entry.startDate || ""}${entry.endDate || ""}`),
    ...experienceEntries.map(entry => entry.dates),
  ].filter(Boolean);
  const sensibleBullets = bullets.filter(item => item.length >= 12 && item.length <= 180).length;
  const readability = clampScore(
    ([educationReady, resume.internships.length > 0, resume.projects.length > 0, skillsReady, !!resume.summary].filter(Boolean).length / 5 * 6) +
    (datedEntries.length ? datedEntries.filter(item => datePattern.test(item)).length / datedEntries.length * 5 : 0) +
    (bullets.length ? sensibleBullets / bullets.length * 5 : 0) +
    ((resume.basicInfo.phone || resume.basicInfo.email) ? 2 : 0) +
    ((!resume.summary || resume.summary.length <= 220) ? 2 : 0), 20);
  const hasSourceEvidence = resumeState.facts.length > 0 || Boolean(resumeState.raw?.trim());
  const trust = clampScore(
    (hasSourceEvidence ? 5 : hasResumeContent() ? 3 : 0) +
    (resumeState.selected.length ? 3 : hasSourceEvidence ? 1 : 0) +
    (bullets.length && bullets.every(item => item.length <= 2000) ? 2 : 0), 10);
  const hasTarget = Boolean(resumeState.jd.trim() || resumeState.role.trim());
  const relevance = hasTarget
    ? clampScore(jobKeywords.length ? matchedKeywords.length / jobKeywords.length * 20 : 6, 20)
    : null;
  const base = completeness + evidence + readability + trust;
  const total = hasTarget ? clampScore(base + relevance, 100) : clampScore(base / 80 * 100, 100);
  return {
    total,
    hasTarget,
    dimensions: {
      completeness:{score:completeness,max:25},
      evidence:{score:evidence,max:25},
      readability:{score:readability,max:20},
      trust:{score:trust,max:10},
      relevance:{score:relevance,max:20,available:hasTarget},
    },
    note: hasTarget
      ? "已计入目标岗位关键词相关性；分数用于定位修改优先级，不代表筛选结果。"
      : "当前为通用版基础质量分；填写目标岗位或 JD 后，才会加入岗位相关性。",
  };
}
function metrics() {
  const text = (selectedFacts().length ? selectedFacts().map(outputText).join("\n") : structuredResumeText()).toLowerCase(),
    jobKeywords = keywords(),
    matchedKeywords = jobKeywords.filter((keyword) => text.includes(keyword.toLowerCase()));
  const resume = currentResume();
  const hasExperience = resume.internships.some(entry => entry.company || entry.position || entry.bullets.length) || resume.projects.some(entry => entry.name || entry.role || entry.bullets.length);
  const structureChecks = [
    !!resume.basicInfo.name,
    !!resume.education.some(entry => entry.school || entry.major || entry.degree),
    hasExperience,
    !!(resume.basicInfo.phone || resume.basicInfo.email),
    !!(resume.summary || Object.values(resume.skillsCertificates).flat().length || hasExperience),
  ];
  const resumeEvaluation = evaluation(resume,jobKeywords,matchedKeywords);
  return {
    keys: jobKeywords,
    hit: matchedKeywords,
    coverage: jobKeywords.length ? Math.round((matchedKeywords.length / jobKeywords.length) * 100) : null,
    structure: hasResumeContent() ? resumeEvaluation.total : null,
    checks: structureChecks,
    evaluation: resumeEvaluation,
  };
}
function reorderByJobRelevance(fact, variant = 0) {
  const jobKeywords = keywords();
  const lines = fact.raw.split("\n");
  let title = "", entryBodyLines = lines;
  if (lines.length > 1 && lines[0].length <= 100 && !/^[•·●▪\-*]/.test(lines[0])) {
    title = lines[0];
    entryBodyLines = lines.slice(1);
  }
  const sentences = entryBodyLines
    .flatMap(line => line.split(/[，,；;。]+/))
    .map(sentence => sentence.replace(/^[•·●▪\-*\s]+/, "").trim())
    .filter(Boolean);
  const score = sentence => jobKeywords.filter(keyword => sentence.toLowerCase().includes(keyword.toLowerCase())).length;
  const ordered = variant % 2 ? sentences : [...sentences].sort((a,b) => score(b)-score(a));
  if (!ordered.length) return fact.raw;
  // Keep every original clause verbatim while turning a dense paragraph into
  // scannable resume bullets. This guarantees a visible, conservative local
  // candidate without inventing a single fact.
  const body = variant % 2
    ? `${ordered.join("；")}。`
    : ordered.map((sentence,index) => `${sentence}${index === ordered.length - 1 ? "。" : "；"}`).join("\n");
  const candidate = [title,body].filter(Boolean).join("\n");
  return candidate.trim() || fact.raw;
}
export { keywords, metrics, reorderByJobRelevance };
