import { validateResume } from "./resume-schema.js";
import { isValidTemplateId } from "./template-library.js";
const emptyProfile = () => ({
  name: "",
  location: "",
  phone: "",
  email: "",
  education: "",
  graduation: "",
  portfolio: "",
  photo: "",
  summary: "",
});
const DEFAULT_SECTION_ORDER = ["education","internships","projects","skillsCertificates","summary"];
const blank = () => ({
  profile: emptyProfile(),
  facts: [],
  selected: [],
  edits: {},
  jd: "",
  company: "",
  role: "",
  template: "classic",
  privacy: false,
  privacyUiVersion: 2,
  demo: false,
  raw: "",
  educationDetails: "",
  parseVersion: 2,
  sectionOrder: [...DEFAULT_SECTION_ORDER],
  hiddenSections: [],
  sectionTitles: {},
  customSections: [],
});
let resumeState = blank();
let savedVersions = [];
let suggestionsByFactId = {};
const factCategoryLabels = {
  experience: "实习经历",
  project: "项目经历",
  honor: "荣誉 / 证书",
  skill: "技能",
  unclassified: "其他待归类",
};
const snapshot = () => JSON.parse(JSON.stringify(resumeState));
function selectedFacts() {
  return resumeState.facts.filter((fact) =>
    resumeState.selected.includes(fact.id),
  );
}
function outputText(fact) {
  return resumeState.edits[fact.id] || fact.raw;
}
export function replaceResumeState(nextState) {
  const customSections = Array.isArray(nextState.customSections)
    ? nextState.customSections.filter(section => section && typeof section.id === "string" && /^custom-[a-z0-9-]{4,40}$/i.test(section.id)).map(section => ({
        id: section.id,
        title: typeof section.title === "string" ? section.title.slice(0,40) : "自定义板块",
        description: typeof section.description === "string" ? section.description.slice(0,120) : "",
        items: Array.isArray(section.items) ? section.items.slice(0,30).map(item => ({
          heading: String(item?.heading || "").slice(0,200),
          subheading: String(item?.subheading || "").slice(0,200),
          startDate: String(item?.startDate || "").slice(0,30),
          endDate: String(item?.endDate || "").slice(0,30),
          bullets: Array.isArray(item?.bullets) ? item.bullets.map(v => String(v).slice(0,2000)).slice(0,30) : [],
        })) : [],
      }))
    : [];
  const allowedSections = new Set([...DEFAULT_SECTION_ORDER,...customSections.map(section => section.id)]);
  const sectionOrder = Array.isArray(nextState.sectionOrder)
    ? [...new Set(nextState.sectionOrder.filter(key => allowedSections.has(key)))]
    : [...DEFAULT_SECTION_ORDER];
  for (const key of DEFAULT_SECTION_ORDER) if (!sectionOrder.includes(key)) sectionOrder.push(key);
  for (const section of customSections) if (!sectionOrder.includes(section.id)) sectionOrder.push(section.id);
  const hiddenSections = Array.isArray(nextState.hiddenSections)
    ? [...new Set(nextState.hiddenSections.filter(key => allowedSections.has(key)))]
    : [];
  const sectionTitles = nextState.sectionTitles && typeof nextState.sectionTitles === "object"
    ? Object.fromEntries(Object.entries(nextState.sectionTitles).filter(([key,value]) => DEFAULT_SECTION_ORDER.includes(key) && typeof value === "string").map(([key,value]) => [key,value.slice(0,40)]))
    : {};
  resumeState = {...nextState,sectionOrder,hiddenSections,sectionTitles,customSections,profile:{...emptyProfile(),...nextState.profile}};
}
export function replaceSavedVersions(nextVersions) {
  savedVersions = nextVersions;
}
export function resetSuggestions(nextSuggestions = {}) {
  suggestionsByFactId = nextSuggestions;
}
function isValidProfile(profile) {
  return (
    !!profile &&
    typeof profile === "object" &&
    Object.keys(emptyProfile()).every((field) => {
      if (["photo","summary"].includes(field) && profile[field] === undefined) return true;
      if (typeof profile[field] !== "string") return false;
      if (field === "photo") return profile[field].length <= 900000;
      if (field === "summary") return profile[field].length <= 1200;
      return profile[field].length <= 1000;
    })
  );
}
function isValidFact(fact) {
  return (
    !!fact &&
    typeof fact.id === "string" &&
    /^FACT\d{3}$/.test(fact.id) &&
    typeof fact.raw === "string" &&
    fact.raw.length <= 60000 &&
    typeof fact.title === "string" &&
    fact.title.length <= 100 &&
    Object.hasOwn(factCategoryLabels, fact.kind)
  );
}
function isValidSelection(selection, facts) {
  return (
    Array.isArray(selection) &&
    selection.length <= 200 &&
    new Set(selection).size === selection.length &&
    selection.every((id) => facts.some((fact) => fact.id === id))
  );
}
function isValidCustomSection(section) {
  return !!section && typeof section === "object" && /^custom-[a-z0-9-]{4,40}$/i.test(section.id || "") &&
    typeof section.title === "string" && section.title.length <= 40 &&
    (section.description === undefined || (typeof section.description === "string" && section.description.length <= 120)) &&
    Array.isArray(section.items) && section.items.length <= 30 && section.items.every(item => item && typeof item === "object" &&
      ["heading","subheading","startDate","endDate"].every(key => typeof (item[key] ?? "") === "string" && String(item[key] ?? "").length <= 200) &&
      Array.isArray(item.bullets) && item.bullets.length <= 30 && item.bullets.every(text => typeof text === "string" && text.length <= 2000));
}
function isValidSnapshot(resumeSnapshot) {
  if (!resumeSnapshot || !isValidProfile(resumeSnapshot.profile)) return false;
  if (resumeSnapshot.resume) { try { validateResume(resumeSnapshot.resume); } catch { return false; } }
  const { facts, selected, edits } = resumeSnapshot;
  if (
    !Array.isArray(facts) ||
    facts.length > 200 ||
    !facts.every(isValidFact) ||
    new Set(facts.map((fact) => fact.id)).size !== facts.length
  )
    return false;
  if (!isValidSelection(selected, facts)) return false;
  if (
    !edits ||
    typeof edits !== "object" ||
    !Object.entries(edits).every(
      ([id, text]) =>
        facts.some((fact) => fact.id === id) &&
        typeof text === "string" &&
        text.length <= 5000,
    )
  )
    return false;
  return (
    typeof resumeSnapshot.raw === "string" &&
    resumeSnapshot.raw.length <= 60000 &&
    typeof resumeSnapshot.jd === "string" &&
    resumeSnapshot.jd.length <= 20000 &&
    typeof resumeSnapshot.role === "string" &&
    resumeSnapshot.role.length <= 80 &&
    typeof resumeSnapshot.company === "string" &&
    resumeSnapshot.company.length <= 80 &&
    (resumeSnapshot.educationDetails === undefined ||
      (typeof resumeSnapshot.educationDetails === "string" &&
        resumeSnapshot.educationDetails.length <= 60000)) &&
    isValidTemplateId(resumeSnapshot.template) &&
    typeof resumeSnapshot.privacy === "boolean" &&
    (resumeSnapshot.privacyUiVersion === undefined || resumeSnapshot.privacyUiVersion === 2) &&
    typeof resumeSnapshot.demo === "boolean" &&
    (resumeSnapshot.sectionTitles === undefined || (resumeSnapshot.sectionTitles && typeof resumeSnapshot.sectionTitles === "object" && Object.entries(resumeSnapshot.sectionTitles).every(([key,value]) => DEFAULT_SECTION_ORDER.includes(key) && typeof value === "string" && value.length <= 40))) &&
    (resumeSnapshot.customSections === undefined || (Array.isArray(resumeSnapshot.customSections) && resumeSnapshot.customSections.every(isValidCustomSection))) &&
    (resumeSnapshot.sectionOrder === undefined || (Array.isArray(resumeSnapshot.sectionOrder) && resumeSnapshot.sectionOrder.every(key => DEFAULT_SECTION_ORDER.includes(key) || (resumeSnapshot.customSections || []).some(section => section.id === key)))) &&
    (resumeSnapshot.hiddenSections === undefined || (Array.isArray(resumeSnapshot.hiddenSections) && resumeSnapshot.hiddenSections.every(key => DEFAULT_SECTION_ORDER.includes(key) || (resumeSnapshot.customSections || []).some(section => section.id === key))))
  );
}
function numbers(text) {
  return (
    String(text)
      .match(
        /\d+(?:[.,]\d+)*(?:\s*[-—~～至]\s*\d+(?:[.,]\d+)*)?\s*(?:%|％|万|亿|千|年|月|天|人|次|篇|项|个|元)?/g,
      )
      ?.map((quantityText) => quantityText.replace(/\s/g, "")) || []
  );
}
function guardedEdit(fact, text) {
  if (typeof text !== "string" || !text.trim() || text.length > 5000)
    throw Error("修改内容不能为空，且不能超过 5,000 字。");
  const originalQuantities = numbers(fact.raw);
  if (numbers(text).some((quantity) => !originalQuantities.includes(quantity)))
    throw Error("修改包含原文没有的数字或数量。请先核实并更新主简历原文。");
  return text.trim();
}
export {
  emptyProfile,
  blank,
  resumeState,
  savedVersions,
  suggestionsByFactId,
  factCategoryLabels,
  snapshot,
  selectedFacts,
  outputText,
};
export {
  isValidProfile,
  isValidFact,
  isValidSelection,
  isValidSnapshot,
  numbers,
  guardedEdit,
  DEFAULT_SECTION_ORDER,
};
export function setSelectedFacts(selectedFactIds) {
  if (!isValidSelection(selectedFactIds, resumeState.facts))
    throw Error("只能选择底库内的有效事实 ID，最多 200 条，且不能重复。");
  resumeState.selected = [...selectedFactIds];
}
