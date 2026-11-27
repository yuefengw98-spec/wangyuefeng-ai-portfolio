export function emptyResume() {
  return { basicInfo: {name:"", phone:"", email:"", location:"", website:"", photo:""}, education:[], internships:[], projects:[], skillsCertificates:{skills:[],certificates:[],languages:[],awards:[]}, summary:"" };
}
const dateToken = /(?:19|20)\d{2}(?:[.\/-]\d{1,2}|年(?:\d{1,2}月)?)?|至今|现在|present|current/gi;
export function splitDates(text) {
  const dates = text.match(dateToken) || [];
  return { startDate:dates[0] || "", endDate:dates[1] || "" };
}
export function normalizeDate(raw) {
  if (/^(至今|现在|present|current)$/i.test(raw)) return "present";
  const match = raw.match(/^((?:19|20)\d{2})(?:[.\/-]|年)(\d{1,2})月?$/);
  if (match && +match[2] >= 1 && +match[2] <= 12) return `${match[1]}-${match[2].padStart(2,"0")}`;
  return /^(?:19|20)\d{2}年?$/.test(raw) ? raw.slice(0,4) : null;
}
export function isToolList(text) { return /^(?:Excel|Word|PowerPoint|Python|SQL|Photoshop|Premiere|SPSS|Stata|RAG|Codex|Prompt|JavaScript)(?:\s*[,，、|｜/+]\s*(?:Excel|Word|PowerPoint|Python|SQL|Photoshop|Premiere|SPSS|Stata|RAG|Codex|Prompt|JavaScript))*[。.]?$/i.test(text.trim()); }
export function isStandaloneNoise(text) {
  const value = text.trim().replace(/^[•●▪\-*]\s*/, "");
  return !value || /^[\d\s.,%％+\-—–~～|｜]+$/.test(value) || /^(?:https?:\/\/|www\.)\S+$/i.test(value) || /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(value) || /^(?:\+?86[\s-]?)?1[3-9](?:[\s-]?\d){9}$/.test(value) || (!!value.match(dateToken) && !value.replace(dateToken, "").replace(/[\s年月至到\-—–~～|｜]/g,""));
}
export function validateResume(resume) {
  if (!resume || typeof resume !== "object") throw Error("简历结构无效。");
  for (const key of Object.keys(emptyResume())) if (!Object.hasOwn(resume,key)) throw Error(`缺少简历字段：${key}`);
  if (Object.keys(resume).some(key => !Object.hasOwn(emptyResume(),key))) throw Error("简历包含不支持的一级模块。");
  for (const key of Object.keys(emptyResume().basicInfo)) if (typeof resume.basicInfo?.[key] !== "string") throw Error("个人信息格式无效。");
  if (resume.basicInfo.photo && !/^(?:data:image\/(?:jpeg|png|webp);base64,|\.\/assets\/demo-profile\.svg$)/.test(resume.basicInfo.photo)) throw Error("照片格式无效。");
  for (const [key, fields] of [["education",["school","major","degree","startDate","endDate","description"]],["internships",["company","position","startDate","endDate"]],["projects",["name","role","startDate","endDate"]]]) {
    if (!Array.isArray(resume[key]) || resume[key].length > 200) throw Error("经历列表格式无效。");
    for (const entry of resume[key]) {
      if (fields.some(field => typeof entry[field] !== "string" || entry[field].length > 60000)) throw Error("经历字段格式无效。");
      if (key !== "education" && (!Array.isArray(entry.bullets) || entry.bullets.some(bullet => typeof bullet !== "string" || isStandaloneNoise(bullet)))) throw Error("经历描述含有孤立日期、数字或联系方式。");
      if (key === "projects" && entry.name && (isStandaloneNoise(entry.name) || isToolList(entry.name))) throw Error("项目名称无效。");
    }
  }
  for (const key of ["skills","certificates","languages","awards"]) if (!Array.isArray(resume.skillsCertificates?.[key]) || resume.skillsCertificates[key].some(value => typeof value !== "string" || value.length > 60000)) throw Error("技能与证书格式无效。");
  if (typeof resume.summary !== "string" || resume.summary.length > 1200) throw Error("个人总结格式无效。");
  return resume;
}
