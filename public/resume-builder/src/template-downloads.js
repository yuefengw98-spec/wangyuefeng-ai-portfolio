import { escape } from "./ui.js";

function safeFileName(value) {
  return String(value || "简历模板").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 60);
}

function baseStyles(definition) {
  const accent = definition.sectionStyle.accent;
  const soft = definition.sectionStyle.soft;
  const sidebar = definition.layout === "sidebar-left";
  const timeline = definition.layout === "timeline";
  const campus = definition.layout === "campus";
  const band = definition.layout === "header-band";
  return `
    @page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;background:#eef1f5;color:#20242a;font-family:"Microsoft YaHei",Arial,sans-serif}
    .page{width:210mm;min-height:297mm;margin:0 auto;background:#fff;padding:${sidebar ? "0" : definition.page.margin};font-size:10.5pt;line-height:1.45;position:relative;overflow:hidden}
    .layout{${sidebar ? `display:grid;grid-template-columns:31% 69%;min-height:297mm;background:linear-gradient(90deg,${accent} 0 31%,#fff 31% 100%)` : "display:block"}}
    header{${sidebar ? "grid-column:1;padding:13mm 6mm 5mm;color:#fff" : `padding:${band ? "10mm 10mm 7mm" : "2mm 0 5mm"};${band ? `margin:-${definition.page.margin} -${definition.page.margin} 7mm;background:${accent};color:#fff` : `border-bottom:2px solid ${accent}`}`}}
    h1,h2,h3{font-family:"SimHei","Microsoft YaHei",sans-serif;font-weight:400;color:#111}h1{margin:0 0 2mm;font-size:25pt;letter-spacing:.8px}header p{margin:1mm 0;font-size:9pt}.photo{width:25mm;height:35mm;border-radius:1.2mm;background:${soft};border:1px solid #d7e2ec;box-shadow:0 1.4mm 3.2mm rgba(44,79,115,.12);margin:0 0 6mm}
    main{${sidebar ? "grid-column:2;padding:9mm 10mm 10mm" : ""}}aside{${sidebar ? "grid-column:1;padding:0 6mm 10mm;color:#fff" : "display:none"}}
    section{margin:0 0 5mm}h2{font-size:11.5pt;margin:0 0 2.2mm;color:#111;display:flex;align-items:center;gap:2mm;border-bottom:1px solid ${accent};padding-bottom:1mm}
    h2:before{content:"";width:2.3mm;height:2.3mm;background:${accent};border-radius:${timeline || campus ? "50%" : "1px"}}h3{font-size:10.5pt;margin:0 0 .8mm}p{margin:.7mm 0}.entry{margin:0 0 3.2mm;${timeline ? `border-left:2px solid ${accent};padding-left:4mm` : ""}}.meta{display:flex;justify-content:space-between;color:#5d6673;font-size:9pt}.skills span{display:inline-block;margin:0 2mm 1.5mm 0;padding:1mm 2mm;background:${soft};color:${accent};border-radius:99px}
    aside h2{color:#fff;border-color:rgba(255,255,255,.45)}aside h2:before{background:#fff}aside .skills span{background:rgba(255,255,255,.14);color:#fff}.hint{position:absolute;right:8mm;bottom:5mm;color:#8b94a0;font-size:7.5pt}
    ${campus ? `.page:before{content:"";position:absolute;left:-20mm;top:-15mm;width:75mm;height:38mm;border-radius:50%;background:${soft};opacity:.85}header{text-align:center;border:0;position:relative}h2{border:0;background:${soft};padding:1.2mm 3mm;border-radius:99px}` : ""}
    @media print{body{background:#fff}.page{margin:0;box-shadow:none}.hint{display:none}}
  `;
}

function sampleBody(definition) {
  const header = `<header><div class="photo"></div><h1>你的姓名</h1><p>目标岗位 · 所在城市</p><p>138 0000 0000 · name@example.com</p></header>`;
  const main = `<main><section><h2>教育经历</h2><div class="entry"><div class="meta"><h3>示例大学 · 专业名称</h3><span>20XX.09 — 20XX.06</span></div><p>学历 / 主修课程 / 校园经历，请替换为你的真实信息。</p></div></section><section><h2>实习经历</h2><div class="entry"><div class="meta"><h3>公司名称 · 职位名称</h3><span>20XX.06 — 20XX.09</span></div><p>• 描述真实负责的任务、采取的行动与可核验的结果。</p><p>• 不确定的数字、工具和成果请不要填写。</p></div></section><section><h2>项目经历</h2><div class="entry"><div class="meta"><h3>项目名称 · 项目角色</h3><span>20XX.03 — 20XX.06</span></div><p>• 说明项目背景、你的职责和最终交付。</p></div></section>${definition.layout === "sidebar-left" ? "" : `<section><h2>技能与证书</h2><div class="skills"><span>专业技能</span><span>语言能力</span><span>资格证书</span></div></section>`}</main>`;
  const aside = definition.layout === "sidebar-left" ? `<aside><section><h2>个人总结</h2><p>用 2–3 句话概括与目标岗位有关的真实优势。</p></section><section><h2>技能与证书</h2><div class="skills"><span>专业技能</span><span>语言能力</span><span>资格证书</span></div></section></aside>` : "";
  return `<div class="layout">${header}${aside}${main}</div><span class="hint">模板内容为占位示例，请替换为真实经历</span>`;
}

function documentHtml(definition, body, word = false) {
  const namespaces = word ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"' : "";
  return `<!doctype html><html${namespaces}><head><meta charset="utf-8"><title>${escape(definition.name)}</title><style>${baseStyles(definition)}</style></head><body><article class="page" data-template="${escape(definition.id)}">${body}</article></body></html>`;
}

function saveBlob(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export function downloadWordTemplate(definition) {
  saveBlob(`${safeFileName(definition.name)}-可编辑模板.doc`, `\ufeff${documentHtml(definition, sampleBody(definition), true)}`, "application/msword;charset=utf-8");
}

export function printPdfTemplate(definition) {
  const popup = window.open("", "_blank");
  if (!popup) throw Error("浏览器拦截了打印窗口，请允许弹窗后重试。");
  popup.document.open();
  popup.document.write(documentHtml(definition, sampleBody(definition)));
  popup.document.close();
  setTimeout(() => popup.print(), 220);
}

export function downloadCurrentResumeWord(definition, sheet, personName = "我的简历") {
  const clone = sheet.cloneNode(true);
  clone.querySelectorAll("[contenteditable]").forEach(node => node.removeAttribute("contenteditable"));
  clone.querySelectorAll(".demo-banner").forEach(node => node.remove());
  saveBlob(`${safeFileName(personName)}-${safeFileName(definition.name)}.doc`, `\ufeff${documentHtml(definition, clone.innerHTML, true)}`, "application/msword;charset=utf-8");
}
