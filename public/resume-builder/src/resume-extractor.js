import { documentBlocks } from "./document-model.js";
import { emptyResume, splitDates, normalizeDate, isStandaloneNoise, isToolList, validateResume } from "./resume-schema.js";

const datesPattern = /(?:19|20)\d{2}(?:[.\/-]\d{1,2}|年(?:\d{1,2}月)?)?(?:\s*(?:[-—–~～]|至|到){1,2}\s*(?:(?:19|20)\d{2}(?:[.\/-]\d{1,2}|年(?:\d{1,2}月)?)?|至今|现在|present|current))?/gi;
const trimSeparators = text => text.replace(/^[\s|｜·/]+|[\s|｜·/]+$/g, "").trim();
const skillLine = /^(?:技能|工具|语言|证书|资质|荣誉|奖励|获奖|skills|certificates|languages|awards)\s*[:：]/i;
const bilingualSection = text => {
  const value = text.trim().replace(/^\d{1,2}[ .、-]*/, "");
  if (/^(?:EDUCATION\s*[\/|｜]\s*)?(?:教育经历|教育背景)$/i.test(value)) return {kind:"education",body:""};
  if (/^(?:(?:INTERNSHIP|EXPERIENCE)\s*[\/|｜]\s*)?(?:实习经历|工作经历|实践经历)$/i.test(value)) return {kind:"experience",body:""};
  if (/^(?:PROJECTS?\s*[\/|｜]\s*)?(?:项目经历|科研经历|校园经历|志愿经历)$/i.test(value)) return {kind:"project",body:""};
  if (/^(?:SKILLS?\s*[\/|｜]\s*)?(?:技能|专业技能|技能、证书及其他|证书及其他)$/i.test(value)) return {kind:"skill",body:""};
  if (/^(?:SUMMARY|PROFILE)\s*[\/|｜]\s*(?:个人总结|自我评价|个人简介)$/i.test(value) || /^(?:个人总结|自我评价|个人简介)$/i.test(value)) return {kind:"summary",body:""};
  return null;
};
export function extractResume(document) {
  const resume = emptyResume(), evidence = {}, warnings = [];
  const sourceBlocks = documentBlocks(document);
  const blocks = sourceBlocks.flatMap(block => block.text.split(/\r?\n/).map(text => ({...block,text})));
  const tableRows = new Map();
  for (const block of blocks) {
    if (block.tableId == null || block.tableRow == null) continue;
    const key = `${block.page || 1}:${block.tableId}:${block.tableRow}`;
    if (!tableRows.has(key)) tableRows.set(key, []);
    tableRows.get(key).push(block);
  }
  for (const row of tableRows.values()) row.sort((a,b)=>(a.tableColumn ?? 0)-(b.tableColumn ?? 0));
  const consumedTableBlocks = new Set();
  const photo = sourceBlocks.find(block => block.blockType === "image" && block.photo);
  if (photo) { resume.basicInfo.photo = photo.photo; evidence["basicInfo.photo"] = {value:photo.photo,originalValue:photo.photo,quote:"",sourceBlockIds:[photo.id],confidence:photo.confidence ?? .6,needsReview:true}; }
  let section = "header", current = null, currentIndex = -1;
  function assign(target, key, value, block, path, confidence = .93) {
    if (!value) return;
    target[key] = value;
    evidence[`${path}.${key}`] = {value, originalValue:value, quote:block.text, sourceBlockIds:[block.id], confidence:Math.min(confidence,block.confidence ?? .8), needsReview:confidence < .9};
  }
  function assignDates(target, text, block, path) {
    const dates = splitDates(text);
    for (const key of ["startDate","endDate"]) if (dates[key]) {
      assign(target,key,dates[key],block,path);
      evidence[`${path}.${key}`].raw = dates[key];
      evidence[`${path}.${key}`].normalized = normalizeDate(dates[key]);
    }
  }
  function addSkill(text, block) {
    const cleaned = text.replace(/^[•●▪\-*]\s*/, "").trim();
    // Some PDF/DOCX layouts collapse two labelled rows into one text block, e.g.
    // “技能：Excel、Python 证书：CET-6”. Split by labels before categorising.
    const labelled = [...cleaned.matchAll(/(?:^|\s)((?:技能|工具|语言|证书|资质|荣誉|奖励|获奖|skills|certificates|languages|awards))\s*[:：]/ig)];
    if (labelled.length > 1) {
      for (let i=0;i<labelled.length;i++) {
        const start = labelled[i].index + labelled[i][0].indexOf(labelled[i][1]);
        const end = labelled[i+1]?.index ?? cleaned.length;
        addSkill(cleaned.slice(start,end).trim(), block);
      }
      return;
    }
    if (!labelled.length && /[|｜]/.test(cleaned)) {
      const parts = cleaned.split(/\s*[|｜]\s*/).map(item => item.trim()).filter(Boolean);
      if (parts.length > 1) { for (const part of parts) addSkill(part, block); return; }
    }
    const category = /证书|资质|certificate/i.test(cleaned) ? "certificates" : /语言|英语|CET|雅思|托福|language/i.test(cleaned) ? "languages" : /荣誉|奖|award|honor/i.test(cleaned) ? "awards" : "skills";
    const value = cleaned.replace(/^(?:技能|工具|语言|证书|资质|荣誉|奖励|获奖|skills|certificates|languages|awards)\s*[:：]\s*/i,"").trim();
    if (!value || isStandaloneNoise(value)) return;
    const index = resume.skillsCertificates[category].length;
    resume.skillsCertificates[category].push(value);
    evidence[`skillsCertificates.${category}.${index}`] = {value,originalValue:value,quote:block.text,sourceBlockIds:[block.id],confidence:Math.min(.93,block.confidence ?? .8)};
  }
  for (const block of blocks) {
    if (consumedTableBlocks.has(block.id)) continue;
    let text = block.text.trim();
    if (!text || block.blockType === "image") continue;
    if (block.tableId != null && block.tableRow != null) {
      const rowKey = `${block.page || 1}:${block.tableId}:${block.tableRow}`;
      const row = tableRows.get(rowKey) || [];
      const first = row[0];
      if (first?.id === block.id && row.length > 1 && section !== "header") {
        const values = row.map(item => item.text.trim()).filter(Boolean);
        const label = values[0] || "";
        const detail = values.slice(1).join(" | ");
        if (/^(?:工作内容|岗位职责|职责|项目内容|项目描述|主要工作|描述)$/i.test(label) && current && detail && !isStandaloneNoise(detail)) {
          const rowKeyName = section === "experience" ? "internships" : "projects";
          if (rowKeyName === "internships" || section === "project") {
            const index = current.bullets.length;
            current.bullets.push(detail);
            evidence[`${rowKeyName}.${currentIndex}.bullets.${index}`] = {value:detail,originalValue:detail,quote:values.join(" | "),sourceBlockIds:row.map(x=>x.id),confidence:.94};
            row.slice(1).forEach(item=>consumedTableBlocks.add(item.id));
            continue;
          }
        }
        if (section === "skill" && /^(?:技能|证书|语言|荣誉|奖励)$/i.test(label)) {
          const synthetic = {...block,text:`${label}：${detail}`,id:block.id};
          addSkill(synthetic.text, synthetic);
          row.slice(1).forEach(item=>consumedTableBlocks.add(item.id));
          continue;
        }
        if (["education","experience","project"].includes(section)) {
          text = values.join(" | ");
          row.slice(1).forEach(item=>consumedTableBlocks.add(item.id));
        }
      }
    }
    const originalText = text;
    const heading = ResumeParser.sectionOf(text) || bilingualSection(text);
    if (heading) {
      section = /个人总结|自我评价|个人简介|个人概述|个人优势|summary|profile/i.test(text) ? "summary" : /校园|志愿|比赛|竞赛/.test(text) ? "project" : heading.kind;
      current = null;
      if (!heading.body) continue;
      // Keep the original labelled line for skill/certificate rows; stripping the
      // section prefix first would turn “技能：... 证书：...” into one wrong category.
      if (section === "skill") { addSkill(originalText, block); continue; }
      text = heading.body;
    } else if (/^(?:证书|证书及其他|技能、证书及其他|语言能力|志愿经历|校园活动|比赛经历|竞赛经历)\s*[:：]?$/.test(text)) {
      section = /校园|志愿|比赛|竞赛/.test(text) ? "project" : "skill"; current = null; continue;
    }
    if (section === "header") {
      const tableLabel = /^(姓名|name|电话|手机号|手机|邮箱|email|城市|所在城市|所在地)$/i.exec(text);
      if (tableLabel && block.tableRow !== undefined && block.tableRow !== null && block.tableColumn !== undefined && block.tableColumn !== null) {
        const valueBlock = blocks.find(candidate => candidate.id !== block.id && candidate.tableRow === block.tableRow && candidate.tableColumn === block.tableColumn + 1 && candidate.text?.trim());
        if (valueBlock) {
          const key = /姓名|name/i.test(text) ? "name" : /电话|手机号|手机/i.test(text) ? "phone" : /邮箱|email/i.test(text) ? "email" : "location";
          assign(resume.basicInfo,key,valueBlock.text.trim(),valueBlock,"basicInfo",.96);
          continue;
        }
      }
      const phone = text.match(/(?:\+?86[\s-]?)?1[3-9](?:[\s-]?\d){9}(?!\d)/);
      const email = text.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
      const website = text.match(/(?:https?:\/\/|www\.)[^\s|｜]+/i) || text.match(/(?<=作品集[:：]\s*)[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?/i) || text.match(/(?<!@)\b[a-z0-9][a-z0-9.-]+\.(?:com|cn|net|org|io|dev|me|site|app|xyz)(?:\/[^\s|｜]*)?/i);
      if (phone) assign(resume.basicInfo,"phone",phone[0],block,"basicInfo");
      if (email) assign(resume.basicInfo,"email",email[0],block,"basicInfo");
      if (website) assign(resume.basicInfo,"website",website[0],block,"basicInfo");
      const name = text.match(/^(?:姓名|name)\s*[:：]\s*(.+)$/i);
      if (name) assign(resume.basicInfo,"name",name[1],block,"basicInfo");
      else if (!resume.basicInfo.name) {
        const inlineName = text.match(/^([\p{Script=Han}·]{2,5}|[A-Za-z][A-Za-z .'-]{1,32}\s+[\p{Script=Han}·]{1,5}|[A-Za-z][A-Za-z .'-]{1,40})(?=\s+(?:\+?86[\s-]?)?1[3-9]|\s+[^\s]+@)/u);
        const candidate = inlineName?.[1] || (/^[\p{Script=Han}·]{2,5}$/u.test(text) ? text : "");
        if (candidate && !/姓名|证件照|简历|求职|个人|信息|大学|学院|本科|硕士|博士|城市|北京|上海|广州|深圳|杭州|成都|武汉|运营|产品|技能/.test(candidate)) assign(resume.basicInfo,"name",candidate.trim(),block,"basicInfo",.85);
      }
      const location = text.match(/(?:现居|所在地|所在城市|城市|居住地)\s*[:：]\s*([^|｜，,]+)/);
      if (!location && (phone || email)) {
        const city = text.match(/(?:^|[|｜·\s])([\p{Script=Han}]{2,12}(?:市|省))(?=$|[|｜·\s])/u);
        if (city) assign(resume.basicInfo,"location",city[1],block,"basicInfo",.85);
      }
      if (location) assign(resume.basicInfo,"location",location[1].trim(),block,"basicInfo");
      if (/大学|学院|university|college/i.test(text)) section = "education";
      else continue;
    }
    if (section === "summary") {
      const previous = resume.summary;
      resume.summary = [previous,text].filter(Boolean).join("\n").slice(0,1200);
      const old = evidence.summary;
      evidence.summary = {value:resume.summary,originalValue:resume.summary,quote:[old?.quote,block.text].filter(Boolean).join("\n"),sourceBlockIds:[...(old?.sourceBlockIds || []),block.id],confidence:Math.min(.93,block.confidence ?? .8)};
      continue;
    }
    if (isToolList(text) && section !== "header") { addSkill(text,block); continue; }
    if (["skill","honor"].includes(section) || skillLine.test(text)) { addSkill(text,block); continue; }
    if (section === "education") {
      const school = text.match(/([^|｜\s]+(?:大学|学院|学校)|[^|｜]+\b(?:University|College))/i);
      if (school) {
        current = {school:"",major:"",degree:"",startDate:"",endDate:"",description:""};
        resume.education.push(current); currentIndex = resume.education.length - 1;
        assign(current,"school",school[1].trim(),block,`education.${currentIndex}`);
      }
      if (!current) { warnings.push("教育内容未找到明确学校，原文已保留。"); continue; }
      const path = `education.${currentIndex}`;
      assignDates(current,text,block,path);
      const degree = text.match(/本科|硕士|博士|学士|大专|专科|Bachelor(?:'s)?|Master(?:'s)?|PhD/i);
      if (degree) assign(current,"degree",degree[0],block,path);
      let rest = trimSeparators(text.replace(datesPattern,"").replace(current.school,"").replace(degree?.[0] || "","").replace(/^(?:专业)\s*[:：]/,"")).replace(/^[•●▪\-*]\s*/, "");
      if (rest && !isStandaloneNoise(rest)) {
        const segments = rest.split(/\s*[|｜]\s*/).map(trimSeparators).filter(Boolean);
        if (segments.length > 1 && /\b(?:University|College|Institute)\b/i.test(segments[0])) {
          current.school = `${current.school} ${segments.shift()}`.trim();
          if (evidence[`${path}.school`]) evidence[`${path}.school`].value = evidence[`${path}.school`].originalValue = current.school;
        }
        if (!current.major && segments.length && segments[0].length <= 45 && !/课程|绩点|GPA|排名|成绩|荣誉/i.test(segments[0])) {
          assign(current,"major",segments.shift(),block,path,.85);
          rest = segments.join(" | ");
        }
        if (rest && !isStandaloneNoise(rest)) assign(current,"description",[current.description,rest].filter(Boolean).join("\n"),block,path,.85);
      }
      continue;
    }
    if (isStandaloneNoise(text)) {
      if (current) assignDates(current,text,block,`${section === "experience" ? "internships" : "projects"}.${currentIndex}`);
      continue;
    }
    const isInternship = section === "experience";
    const key = isInternship ? "internships" : "projects";
    const dateMatches = [...text.matchAll(datesPattern)]; datesPattern.lastIndex = 0;
    const firstDate = dateMatches[0] || null;
    const hasDates = !!firstDate;
    const cleaned = trimSeparators(text.replace(datesPattern,"")); datesPattern.lastIndex = 0;
    const headingText = trimSeparators(firstDate ? text.slice(0, firstDate.index) : cleaned);
    const inlineTail = trimSeparators(firstDate ? text.slice(firstDate.index + firstDate[0].length) : "");
    const company = isInternship && (headingText.match(/^(.*?(?:有限公司|公司|集团|研究所|中心|事务所|报社|电视台|工作室|银行|宣传处|事业群|事业部|传媒|日报|晚报|新闻网|新华网|腾讯|字节跳动|小红书|网易传媒|路透社|Reuters))(?=[\s|｜/·]|$)(.*)$/i) || headingText.match(/^(.*(?:有限公司|公司|集团|研究所|中心|事务所|报社|电视台|工作室|银行|宣传处|事业群|事业部))\s*[|｜/·]?\s*(.{0,35}(?:实习生|实习|运营|编辑|总监|助理|工程师|分析师|Intern|Assistant).*)$/i));
    if (isInternship && current && !current.position && cleaned.length <= 35 && /实习|助理|运营|编辑|记者|分析师|工程师|经理|intern|assistant/i.test(cleaned) && !/负责|参与|完成|协助/.test(cleaned)) {
      assign(current,"position",cleaned,block,`internships.${currentIndex}`,.85);
      assignDates(current,text,block,`internships.${currentIndex}`); continue;
    }
    const nextBlock = blocks[blocks.indexOf(block) + 1];
    const projectHeadingBeforeBullet = !isInternship && cleaned.length <= 85 && /^[•●▪\-*]/.test(nextBlock?.text || "") && /[。；;]$/.test(current?.bullets.at(-1) || "");
    const looksLikeHeader = !/^[•●▪\-*]/.test(text) && text.length <= 220 && ((hasDates && headingText.length >= 2) || (!/[。；;]$/.test(text) && (!!company || projectHeadingBeforeBullet || block.style === "entry-heading" || (!isInternship && /[|｜]/.test(cleaned)) || !current)));
    if (looksLikeHeader) {
      current = isInternship ? {company:"",position:"",startDate:"",endDate:"",bullets:[]} : {name:"",role:"",startDate:"",endDate:"",bullets:[]};
      resume[key].push(current); currentIndex = resume[key].length - 1;
      const path = `${key}.${currentIndex}`;
      assignDates(current,text,block,path);
      const parts = (hasDates ? headingText : cleaned).split(/\s*[|｜]\s*|\s{2,}/).filter(Boolean);
      if (isInternship) {
        if (company) {
          let companyName = company[1].trim();
          let positionText = trimSeparators(company[2]);
          const bilingualAlias = positionText.match(/^([\p{Script=Han}·]{2,12})\s*[|｜]\s*(.+)$/u);
          if (/^[A-Za-z0-9 .&'’-]+$/.test(companyName) && bilingualAlias) {
            companyName = `${companyName} ${bilingualAlias[1]}`.trim();
            positionText = bilingualAlias[2].trim();
          }
          assign(current,"company",companyName,block,path);
          assign(current,"position",positionText,block,path);
        } else if (parts.length > 1) { assign(current,"company",parts[0],block,path,.8); assign(current,"position",parts.slice(1).join(" | "),block,path,.8); }
        else assign(current,"position",cleaned,block,path,.7);
      } else { assign(current,"name",parts[0] || headingText || cleaned,block,path,.85); if (parts[1]) assign(current,"role",parts[1],block,path,.85); }
      if (inlineTail && !isStandaloneNoise(inlineTail)) {
        const tailIndex = current.bullets.length;
        current.bullets.push(inlineTail.replace(/^[•●▪\-*]\s*/,""));
        evidence[`${key}.${currentIndex}.bullets.${tailIndex}`] = {value:current.bullets[tailIndex],originalValue:current.bullets[tailIndex],quote:block.text,sourceBlockIds:[block.id],confidence:Math.min(.85,block.confidence ?? .8),needsReview:true};
      }
    } else if (current) {
      const value = text.replace(/^[•●▪\-*]\s*/,"");
      const previousIndex = current.bullets.length - 1;
      const previousEvidence = evidence[`${key}.${currentIndex}.bullets.${previousIndex}`];
      const previousBlock = blocks.find(item => item.id === previousEvidence?.sourceBlockIds.at(-1));
      const isContinuation = !/^[•●▪\-*]/.test(text) && previousIndex >= 0 && block.bbox && previousBlock?.bbox && Math.abs(block.bbox[1]-previousBlock.bbox[3]) < 8 && !/[。；;]$/.test(current.bullets[previousIndex]);
      if (isContinuation) {
        current.bullets[previousIndex] += value;
        evidence[`${key}.${currentIndex}.bullets.${previousIndex}`] = {...previousEvidence,value:current.bullets[previousIndex],originalValue:current.bullets[previousIndex],quote:previousEvidence.quote + "\n" + block.text,sourceBlockIds:[...previousEvidence.sourceBlockIds,block.id]};
        continue;
      }
      const index = current.bullets.length;
      current.bullets.push(value);
      evidence[`${key}.${currentIndex}.bullets.${index}`] = {value,originalValue:value,quote:block.text,sourceBlockIds:[block.id],confidence:Math.min(.93,block.confidence ?? .8)};
    }
  }
  if (!resume.basicInfo.name) warnings.push("姓名未可靠识别，请核对。");
  return {resume:validateResume(resume),evidence,document,warnings,mode:"layout_rules"};
}
