import { emptyResume, validateResume, isStandaloneNoise, normalizeDate } from "./resume-schema.js";
import { documentBlocks } from "./document-model.js";

export function mapStructuredResume(result) {
  const document = result.document || {version:1,pages:[{page:1,width:null,height:null,blocks:result.blocks || []}]};
  const blocks = new Map(documentBlocks(document).map(block => [block.id,block]));
  const evidence = {}, warnings = [...(result.warnings || [])];
  function read(field, path) {
    if (field == null) return "";
    if (typeof field !== "object" || typeof field.value !== "string") return "";
    const ids = field.sourceBlockIds || [];
    const source = ids.map(id => blocks.get(id)?.text || "").join("\n");
    const canonical = value => value.replace(/\s/g,"");
    const valid = ids.length && ids.every(id => blocks.has(id)) && typeof field.quote === "string" && canonical(source).includes(canonical(field.quote)) && canonical(field.quote).includes(canonical(field.value));
    const numbers = value => value.match(/\d+(?:[.,]\d+)*/g) || [];
    if (!valid || numbers(field.value).some(number => !numbers(field.quote).includes(number))) {
      warnings.push(`${path} 缺少有效原文证据，已留空。`); return "";
    }
    const confidence = Math.min(field.confidence ?? .85,...ids.map(id => blocks.get(id).confidence ?? blocks.get(id).ocrScore ?? .85));
    evidence[path] = {...field,value:field.value,originalValue:field.value,confidence,needsReview:confidence < .9};
    if (/Date$/.test(path)) { evidence[path].raw = field.value; evidence[path].normalized = normalizeDate(field.value); }
    return field.value;
  }
  const input = result.resume, resume = emptyResume();
  if (!input || typeof input !== "object") throw Error("结构化解析缺少简历字段。");
  const basics = input.basicInfo || input.basics || {};
  for (const key of ["name","phone","email","location","website"]) resume.basicInfo[key] = read(basics[key] || (key === "website" ? basics.portfolio : null),`basicInfo.${key}`);
  for (const item of (input.education || [])) {
    const index = resume.education.length;
    const prefix = `education.${index}.`;
    const before = new Set(Object.keys(evidence));
    const entry = {};
    for (const key of ["school","major","degree","startDate","endDate","description"]) entry[key] = read(item[key] || (key === "description" ? item.details : null),`${prefix}${key}`);
    if (entry.school || entry.major || entry.degree || entry.description) resume.education.push(entry);
    else for (const evidenceKey of Object.keys(evidence)) if (!before.has(evidenceKey) && evidenceKey.startsWith(prefix)) delete evidence[evidenceKey];
  }
  const internships = input.internships || (input.entries || []).filter(entry => entry.category === "experience");
  const projects = input.projects || (input.entries || []).filter(entry => ["project","campus","research","unclassified"].includes(entry.category));
  for (const [key, items] of [["internships",internships],["projects",projects]]) for (const item of items) {
    const index = resume[key].length;
    const prefix = `${key}.${index}.`;
    const before = new Set(Object.keys(evidence));
    const fields = key === "internships" ? ["company","position"] : ["name","role"];
    const entry = {startDate:"",endDate:"",bullets:[]};
    const aliases = {company:"organization",position:"role",name:"title"};
    for (const field of [...fields,"startDate","endDate"]) entry[field] = read(item[field] || item[aliases[field]],`${prefix}${field}`);
    const bullets = item.bullets || (item.description ? [item.description] : []);
    for (const bullet of bullets) {
      const bulletIndex = entry.bullets.length;
      const path = `${prefix}bullets.${bulletIndex}`;
      const value = read(bullet,path);
      if (value && !isStandaloneNoise(value)) entry.bullets.push(value);
      else delete evidence[path];
    }
    if (key === "projects" && isStandaloneNoise(entry.name)) {
      warnings.push("项目名称疑似数字或链接噪声，已清空名称并保留其它有效项目内容。");
      delete evidence[`${prefix}name`];
      entry.name = "";
    }
    if (entry[fields[0]] || entry[fields[1]] || entry.bullets.length) resume[key].push(entry);
    else for (const evidenceKey of Object.keys(evidence)) if (!before.has(evidenceKey) && evidenceKey.startsWith(prefix)) delete evidence[evidenceKey];
  }
  const skills = input.skillsCertificates || {};
  for (const key of ["skills","certificates","languages","awards"]) {
    for (const field of (skills[key] || [])) {
      const index = resume.skillsCertificates[key].length;
      const path = `skillsCertificates.${key}.${index}`;
      const value = read(field,path);
      if (value && !isStandaloneNoise(value)) resume.skillsCertificates[key].push(value);
      else delete evidence[path];
    }
  }
  for (const entry of input.entries || []) if (["skill","honor"].includes(entry.category)) {
    const key = entry.category === "skill" ? "skills" : "awards";
    const value = read(entry.description || entry.title,`skillsCertificates.${key}.${resume.skillsCertificates[key].length}`);
    if (value) resume.skillsCertificates[key].push(value);
  }
  const photo = [...blocks.values()].find(block => block.blockType === "image" && block.photo);
  if (photo) {resume.basicInfo.photo = photo.photo; evidence["basicInfo.photo"] = {value:photo.photo,originalValue:photo.photo,quote:"",sourceBlockIds:[photo.id],confidence:photo.confidence ?? .6,needsReview:true};}
  resume.summary = read(input.summary,"summary");
  return {resume:validateResume(resume), evidence,document,warnings,mode:"qwen_extract"};
}
export function entryText(entry, key) {
  const title = key === "internships" ? [entry.company,entry.position] : [entry.name,entry.role];
  const dates = [entry.startDate,entry.endDate].filter(Boolean).join("—");
  return [[...title.filter(Boolean),dates].filter(Boolean).join(" | "),...entry.bullets].filter(Boolean).join("\n");
}
export function schemaToLegacy(parsed) {
  const {resume} = parsed, firstEducation = resume.education[0];
  const profile = {name:resume.basicInfo.name,phone:resume.basicInfo.phone,email:resume.basicInfo.email,location:resume.basicInfo.location,portfolio:resume.basicInfo.website,photo:resume.basicInfo.photo,summary:resume.summary,education:firstEducation ? [firstEducation.school,firstEducation.major,firstEducation.degree].filter(Boolean).join(" | ") : "",graduation:firstEducation ? [firstEducation.startDate,firstEducation.endDate].filter(Boolean).join("—") : ""};
  const facts = [];
  function add(raw,kind,section,index,title) {
    facts.push({id:`FACT${String(facts.length + 1).padStart(3,"0")}`,raw,title:title.slice(0,100),kind,schemaSection:section,schemaIndex:index});
  }
  for (const key of ["internships","projects"]) resume[key].forEach((entry,index) => add(entryText(entry,key),key === "internships" ? "experience" : "project",key,index,(key === "internships" ? entry.company || entry.position : entry.name) || "经历"));
  for (const key of ["skills","certificates","languages","awards"]) if (resume.skillsCertificates[key].length) add(resume.skillsCertificates[key].join("\n"),key === "skills" || key === "languages" ? "skill" : "honor",`skillsCertificates.${key}`,0,"技能、证书及其他");
  if (facts.length > 200) throw Error("经历与技能分组超过 200 条，请精简后重试。");
  return {profile,facts,role:"",educationDetails:firstEducation?.description || "",warnings:parsed.warnings || [],resume,document:parsed.document,evidence:parsed.evidence,parseMode:parsed.mode};
}
