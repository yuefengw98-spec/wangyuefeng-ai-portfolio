import { resumeState, outputText } from "./state.js";
import { emptyResume, isStandaloneNoise } from "./resume-schema.js";
import { extractResume } from "./resume-extractor.js";
import { textDocument } from "./document-model.js";

export function ensureResumeSchema() {
  if (!resumeState.resume) {
    const parsed = resumeState.raw ? extractResume(textDocument(resumeState.raw)) : {resume:emptyResume(),evidence:{}};
    resumeState.resume = parsed.resume;
    resumeState.evidence ||= parsed.evidence;
    // 旧备份只有原文事实，首次恢复时建立字段映射，原 ID、选择和改写均保留。
    resumeState.resume.internships = []; resumeState.resume.projects = [];
    resumeState.resume.skillsCertificates = {skills:[],certificates:[],languages:[],awards:[]};
    for (const fact of resumeState.facts) {
      if (["skill","honor"].includes(fact.kind)) {
        const key = fact.kind === "skill" ? "skills" : "awards";
        resumeState.resume.skillsCertificates[key].push(...fact.raw.split("\n").filter(Boolean));
        fact.schemaSection = `skillsCertificates.${key}`;
        continue;
      }
      const key = fact.kind === "experience" ? "internships" : "projects";
      const title = key === "internships" ? "实习经历" : "项目经历";
      const entries = extractResume(textDocument(`${title}\n${fact.raw}`)).resume[key];
      if (!entries.length) entries.push(key === "internships" ? {company:"",position:fact.title,startDate:"",endDate:"",bullets:[fact.raw]} : {name:fact.title,role:"",startDate:"",endDate:"",bullets:[fact.raw]});
      fact.schemaSection = key;
      fact.schemaIndex = resumeState.resume[key].length;
      fact.schemaIndices = entries.map((entry,index) => fact.schemaIndex + index);
      resumeState.resume[key].push(...entries);
    }
    if (resumeState.profile.education) {
      const education = extractResume(textDocument(`教育经历\n${resumeState.profile.education}\n${resumeState.profile.graduation}`)).resume.education;
      if (education.length) {
        education[0].description = resumeState.educationDetails || education[0].description;
        resumeState.resume.education = education;
      }
    }
  }
  const profile = resumeState.profile;
  resumeState.resume.basicInfo = {name:profile.name,phone:profile.phone,email:profile.email,location:profile.location,website:profile.portfolio,photo:profile.photo};
  resumeState.resume.summary = profile.summary;
  return resumeState.resume;
}
export function currentResume() {
  const resume = JSON.parse(JSON.stringify(ensureResumeSchema()));
  for (const key of ["internships","projects"]) {
    resume[key] = resume[key].flatMap((entry,index) => {
      const fact = resumeState.facts.find(fact => fact.schemaSection === key && (fact.schemaIndex === index || fact.schemaIndices?.includes(index)));
      if (fact && !resumeState.selected.includes(fact.id)) return [];
      if (fact && resumeState.edits[fact.id]) {
        const lines = outputText(fact).split("\n").filter(Boolean);
        if (lines[0] === fact.raw.split("\n")[0]) lines.shift();
        entry.bullets = lines.filter(line => !isStandaloneNoise(line));
      }
      return [entry];
    });
  }
  for (const key of ["skills","certificates","languages","awards"]) {
    const facts = resumeState.facts.filter(fact => fact.schemaSection === `skillsCertificates.${key}`);
    if (facts.length) resume.skillsCertificates[key] = facts.filter(fact => resumeState.selected.includes(fact.id)).flatMap(fact => (resumeState.edits[fact.id] ?? fact.raw).split("\n").filter(Boolean));
  }
  const hidden = new Set(Array.isArray(resumeState.hiddenSections) ? resumeState.hiddenSections : []);
  if (hidden.has("education")) resume.education = [];
  if (hidden.has("internships")) resume.internships = [];
  if (hidden.has("projects")) resume.projects = [];
  if (hidden.has("skillsCertificates")) resume.skillsCertificates = {skills:[],certificates:[],languages:[],awards:[]};
  if (hidden.has("summary")) resume.summary = "";
  return resume;
}

export function hasResumeContent() {
  const resume = ensureResumeSchema();
  const basic = resume.basicInfo || {};
  if (Object.values(basic).some(value => typeof value === "string" && value.trim())) return true;
  if (resume.summary?.trim()) return true;
  if (resume.education?.some(entry => Object.values(entry).some(value => typeof value === "string" && value.trim()))) return true;
  if (resume.internships?.some(entry => [entry.company,entry.position,entry.startDate,entry.endDate,...(entry.bullets || [])].some(value => String(value || "").trim()))) return true;
  if (resume.projects?.some(entry => [entry.name,entry.role,entry.startDate,entry.endDate,...(entry.bullets || [])].some(value => String(value || "").trim()))) return true;
  if (resume.skillsCertificates && Object.values(resume.skillsCertificates).some(values => Array.isArray(values) && values.some(value => String(value || "").trim()))) return true;
  if ((resumeState.customSections || []).some(section => (section.items || []).some(item => [item.heading,item.subheading,item.startDate,item.endDate,...(item.bullets || [])].some(value => String(value || "").trim())))) return true;
  return false;
}

function nextFactId() {
  const used = new Set(resumeState.facts.map(fact => fact.id));
  for (let index = 1; index <= 999; index++) {
    const id = `FACT${String(index).padStart(3,"0")}`;
    if (!used.has(id)) return id;
  }
  throw Error("经历条目数量过多，无法继续建立主简历索引。");
}
function meaningfulEntry(entry, fields) {
  return fields.some(field => Array.isArray(entry[field]) ? entry[field].some(value => String(value || "").trim()) : String(entry[field] || "").trim());
}
export function syncManualFactsFromResume() {
  const resume = ensureResumeSchema();
  const selected = new Set(resumeState.selected);
  for (const [section,kind,titleFields] of [["internships","experience",["company","position"]],["projects","project",["name","role"]]]) {
    const entries = resume[section] || [];
    entries.forEach((entry,index) => {
      if (!meaningfulEntry(entry,[...titleFields,"startDate","endDate","bullets"])) return;
      const imported = resumeState.facts.find(fact => fact.origin !== "manual" && fact.schemaSection === section && (fact.schemaIndex === index || fact.schemaIndices?.includes(index)));
      if (imported) return;
      let fact = resumeState.facts.find(fact => fact.origin === "manual" && fact.schemaSection === section && fact.schemaIndex === index);
      const title = titleFields.map(field => entry[field]).filter(Boolean).join(" | ") || (section === "internships" ? `实习经历 ${index + 1}` : `项目经历 ${index + 1}`);
      const raw = [title,...(entry.bullets || [])].filter(Boolean).join("\n");
      if (!fact) {
        fact = {id:nextFactId(),raw,title,kind,schemaSection:section,schemaIndex:index,origin:"manual"};
        resumeState.facts.push(fact);
        selected.add(fact.id);
      } else {
        if (fact.raw !== raw) delete resumeState.edits[fact.id];
        fact.raw = raw;
        fact.title = title;
        fact.kind = kind;
      }
    });
    const validIndexes = new Set(entries.map((_,index) => index));
    const removed = resumeState.facts.filter(fact => fact.origin === "manual" && fact.schemaSection === section && !validIndexes.has(fact.schemaIndex));
    if (removed.length) {
      const ids = new Set(removed.map(fact => fact.id));
      resumeState.facts = resumeState.facts.filter(fact => !ids.has(fact.id));
      for (const id of ids) { selected.delete(id); delete resumeState.edits[id]; }
    }
  }
  resumeState.selected = [...selected].filter(id => resumeState.facts.some(fact => fact.id === id));
  return resumeState.facts;
}
