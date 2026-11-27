/* Pure, local resume parsing. Source statements are never supplemented by a JD. */
(function (globalObject, createParser) {
  const parserApi = createParser();
  if (typeof module === "object" && module.exports)
    module.exports = parserApi;
  else globalObject.ResumeParser = parserApi;
})(typeof window !== "undefined" ? window : this, function () {
  "use strict";

  const sectionAliases = {
    education: [
      "教育背景",
      "教育经历",
      "教育信息",
      "学习经历",
      "教育",
      "学历",
      "education",
      "academic background",
    ],
    experience: [
      "核心实践",
      "工作经历",
      "实习经历",
      "实践经历",
      "校园经历",
      "社会实践",
      "实践经验",
      "工作经验",
      "实习经验",
      "工作与实践经历",
      "职业经历",
      "experience",
      "work experience",
      "professional experience",
      "internship experience",
    ],
    project: [
      "AI与数据项目",
      "AI项目",
      "项目经历",
      "科研经历",
      "项目经验",
      "科研项目",
      "学术经历",
      "研究经历",
      "项目与科研经历",
      "研究项目",
      "个人项目",
      "projects",
      "project experience",
      "research experience",
    ],
    skill: [
      "核心技能",
      "技能",
      "专业技能",
      "技能特长",
      "个人技能",
      "技能与工具",
      "相关技能",
      "skills",
      "technical skills",
    ],
    honor: [
      "精选荣誉",
      "荣誉奖励",
      "获奖经历",
      "荣誉与成果",
      "荣誉",
      "奖项荣誉",
      "获奖情况",
      "个人荣誉",
      "awards",
      "honors",
      "honors and awards",
    ],
    unclassified: [
      "个人优势",
      "个人简介",
      "自我评价",
      "个人总结",
      "个人概述",
      "其他经历",
      "summary",
      "profile",
    ],
  };
  const compact = (text) =>
    String(text)
      .replace(/[\s\u200b-\u200d\ufeff]/g, "")
      .replace(/[：:|｜·•—\-]+$/g, "")
      .toLowerCase();
  const sectionCategoryByAlias = new Map(
    Object.entries(sectionAliases).flatMap(([sectionCategory, names]) =>
      names.map((sectionAlias) => [compact(sectionAlias), sectionCategory]),
    ),
  );
  const median = (values) => {
    const sortedValues = [...values].sort(
      (firstValue, secondValue) => firstValue - secondValue,
    );
    return sortedValues.length
      ? sortedValues[Math.floor(sortedValues.length / 2)]
      : 10;
  };
  const phonePattern = /(?:\+?86[\s-]?)?1[3-9](?:[\s-]?\d){9}(?!\d)/;
  const emailPattern = /[a-z0-9._%+-]+\s*@\s*[a-z0-9.-]+\.[a-z]{2,}/i;
  const datePattern =
    /(?:19|20)\d{2}(?:[.\/-]\d{1,2}|年(?:\d{1,2}月)?)?(?:\s*(?:[-—–~～]|至|到){1,2}\s*(?:(?:19|20)\d{2}(?:[.\/-]\d{1,2}|年(?:\d{1,2}月)?)?|至今|现在|今|present|current))?/i;
  const isDateOnly = (text) =>
    !!text.match(datePattern) &&
    text.replace(datePattern, "").replace(/[\s|｜()（）]/g, "") === "";
  function normalizeLine(text) {
    return String(text)
      .normalize("NFC")
      .replace(/[\u200b-\u200d\ufeff]/g, "")
      .replace(/\u00a0/g, " ")
      .replace(/(?<=[\p{Script=Han}])[ \t]+(?=[\p{Script=Han}])/gu, "")
      .replace(/[ \t]+([，。；：、])/g, "$1")
      .trim();
  }
  function sectionOf(line) {
    const exact = sectionCategoryByAlias.get(compact(line));
    if (exact)
      return {
        kind: exact,
        body: "",
      };
    const match = line.match(/^([^:：]{2,28})[:：]\s*(.*)$/);
    const sectionCategory =
      match && sectionCategoryByAlias.get(compact(match[1]));
    return sectionCategory
      ? {
          kind: sectionCategory,
          body: match[2],
        }
      : null;
  }
  function joinItems(items) {
    const sorted = [...items].sort(
      (firstTextItem, secondTextItem) => firstTextItem.x - secondTextItem.x,
    );
    let text = "",
      previous = null;
    for (const item of sorted) {
      const itemText = item.str;
      if (!itemText.trim()) continue;
      if (previous) {
        const horizontalGap = item.x - (previous.x + previous.width),
          minimumTextHeight = Math.min(
            item.height || 10,
            previous.height || 10,
          );
        if (horizontalGap > Math.max(22, minimumTextHeight * 2.8))
          text += " | ";
        else if (
          horizontalGap > Math.max(0.8, minimumTextHeight * 0.16) &&
          !text.endsWith(" ") &&
          !itemText.startsWith(" ")
        )
          text += " ";
      }
      text += itemText;
      previous = item;
    }
    return normalizeLine(text);
  }
  function layoutPage(pdfItems, pageWidth = 595) {
    const positionedTextItems = pdfItems
      .filter(
        (textItem) =>
          typeof textItem.str === "string" &&
          textItem.str.trim() &&
          Array.isArray(textItem.transform),
      )
      .map((textItem) => ({
        str: textItem.str,
        x: textItem.transform[4],
        y: textItem.transform[5],
        width: Math.abs(textItem.width || 0),
        height: Math.abs(textItem.height || textItem.transform[0] || 10),
      }));
    const textRows = [];
    for (const item of positionedTextItems.sort(
      (firstTextItem, secondTextItem) =>
        secondTextItem.y - firstTextItem.y ||
        firstTextItem.x - secondTextItem.x,
    )) {
      const tolerance = Math.max(1.5, Math.min(3, item.height * 0.22));
      let row = textRows
        .slice(-3)
        .find((textRow) => Math.abs(textRow.y - item.y) <= tolerance);
      if (!row) {
        row = {
          y: item.y,
          items: [],
        };
        textRows.push(row);
      }
      row.items.push(item);
    }
    textRows.sort((firstRow, secondRow) => secondRow.y - firstRow.y);
    for (const row of textRows)
      row.items.sort(
        (firstTextItem, secondTextItem) => firstTextItem.x - secondTextItem.x,
      );
    // Only choose a gutter when both sides contain sustained body text, not just right-aligned dates.
    let columnGutterX = null,
      bestGutterScore = 0;
    for (
      let candidateGutterX = pageWidth * 0.2;
      candidateGutterX <= pageWidth * 0.75;
      candidateGutterX += 8
    ) {
      let crossingRowCount = 0,
        leftBodyRowCount = 0,
        rightBodyRowCount = 0,
        supportedRowCount = 0;
      for (const row of textRows) {
        if (
          row.items.some(
            (textItem) =>
              textItem.x < candidateGutterX - 3 &&
              textItem.x + textItem.width > candidateGutterX + 3,
          )
        ) {
          crossingRowCount++;
          continue;
        }
        const leftItems = row.items.filter(
            (textItem) => textItem.x + textItem.width <= candidateGutterX,
          ),
          rightItems = row.items.filter(
            (textItem) => textItem.x >= candidateGutterX,
          );
        const leftText = joinItems(leftItems),
          rightText = joinItems(rightItems);
        const hasLeftBodyText = leftText.length >= 5 && !isDateOnly(leftText),
          hasRightBodyText = rightText.length >= 8 && !isDateOnly(rightText);
        if (hasLeftBodyText) leftBodyRowCount++;
        if (hasRightBodyText) rightBodyRowCount++;
        if (
          hasLeftBodyText &&
          hasRightBodyText &&
          rightItems[0].x - (leftItems.at(-1).x + leftItems.at(-1).width) > 18
        )
          supportedRowCount++;
      }
      const score = supportedRowCount - crossingRowCount * 2;
      if (
        supportedRowCount >= 4 &&
        leftBodyRowCount >= 5 &&
        rightBodyRowCount >= 5 &&
        crossingRowCount <= textRows.length * 0.12 &&
        score > bestGutterScore
      ) {
        bestGutterScore = score;
        columnGutterX = candidateGutterX;
      }
    }
    let orderedTextRows = [];
    if (columnGutterX !== null) {
      let leftColumnRows = [],
        rightColumnRows = [];
      const flush = () => {
        orderedTextRows.push(...leftColumnRows, ...rightColumnRows);
        leftColumnRows = [];
        rightColumnRows = [];
      };
      for (const row of textRows) {
        if (
          row.items.some(
            (textItem) =>
              textItem.x < columnGutterX - 3 &&
              textItem.x + textItem.width > columnGutterX + 3,
          )
        ) {
          flush();
          orderedTextRows.push(row);
          continue;
        }
        const leftItems = row.items.filter(
            (textItem) => textItem.x < columnGutterX,
          ),
          rightItems = row.items.filter(
            (textItem) => textItem.x >= columnGutterX,
          );
        if (leftItems.length)
          leftColumnRows.push({
            ...row,
            items: leftItems,
          });
        if (rightItems.length)
          rightColumnRows.push({
            ...row,
            items: rightItems,
          });
      }
      flush();
    } else orderedTextRows = textRows;
    const parsedTextLines = orderedTextRows
      .map((row) => ({
        text: joinItems(row.items),
        y: row.y,
        x: Math.min(...row.items.map((textItem) => textItem.x)),
        height: median(row.items.map((textItem) => textItem.height)),
        width: Math.max(...row.items.map(item => item.x + item.width)) - Math.min(...row.items.map(item => item.x)),
        segments: row.items.map(item => ({text:item.str,x:item.x,width:item.width,fontName:item.fontName})),
        column: columnGutterX === null ? 0 : (Math.min(...row.items.map(item => item.x)) >= columnGutterX ? 1 : 0),
      }))
      .filter((textRow) => textRow.text);
    return {
      text: parsedTextLines.map((textRow) => textRow.text).join("\n"),
      lines: parsedTextLines,
      columnCount: columnGutterX === null ? 1 : 2,
    };
  }
  function checkText(text) {
    const nonWhitespaceCharacters = [...String(text)].filter(
      (character) => !/[\s]/.test(character),
    );
    const damagedCharacterCount = nonWhitespaceCharacters.filter(
      (character) => /[\uFFFD\u0000-\u0008\uE000-\uF8FF]/.test(character),
    ).length;
    const readableCharacterCount = nonWhitespaceCharacters.filter(
      (character) => /[\p{L}\p{N}]/u.test(character),
    ).length;
    if (nonWhitespaceCharacters.length < 10 || readableCharacterCount < 10)
      return {
        ok: false,
        reason:
          "没有读到可用文字。扫描图片或缺少文字层的 PDF 暂不能识别，请粘贴原文。",
      };
    if (
      damagedCharacterCount >
        Math.max(2, nonWhitespaceCharacters.length * 0.015) ||
      readableCharacterCount / nonWhitespaceCharacters.length < 0.45
    )
      return {
        ok: false,
        reason:
          "文字层存在乱码或缺失，不能可靠建立简历。请查看原 PDF，重新导出可复制文字的 PDF / Word，或粘贴原文。",
      };
    return {
      ok: true,
    };
  }
  function parseResume(text) {
    if (typeof text !== "string" || text.length > 60000)
      throw Error("原文无效或超过 60,000 字。");
    const quality = checkText(text);
    if (!quality.ok) throw Error(quality.reason);
    const lines = text.replace(/\r/g, "").split("\n").map(normalizeLine);
    const profile = {
      name: "",
      location: "",
      phone: "",
      email: "",
      education: "",
      graduation: "",
      portfolio: "",
    };
    let role = "",
      currentCategory = "unclassified",
      currentEntryLines = [],
      parsedFacts = [],
      educationBlocks = [],
      warnings = [],
      seenSection = false;
    const firstSectionIndex = lines.findIndex(
      (line) => sectionOf(line) && sectionOf(line).kind !== "unclassified",
    );
    const headerLines = lines.slice(
      0,
      firstSectionIndex >= 0 ? firstSectionIndex : 12,
    );
    const phoneMatch = headerLines.join("\n").match(phonePattern),
      emailMatch = headerLines.join("\n").match(emailPattern);
    if (phoneMatch)
      profile.phone = phoneMatch[0]
        .replace(/[\s-]/g, "")
        .replace(/^\+?86(?=1\d{10}$)/, "");
    if (emailMatch) profile.email = emailMatch[0].replace(/\s/g, "");
    const labeledNameMatch = headerLines
      .map((line) =>
        line.match(
          /^(?:姓名|name)\s*[:：]\s*([\p{Script=Han}·]{2,12}|[A-Za-z][A-Za-z .'-]{1,50})$/iu,
        ),
      )
      .find(Boolean);
    if (labeledNameMatch) profile.name = labeledNameMatch[1];
    else {
      const candidateName = headerLines
        .slice(0, 4)
        .find(
          (line) =>
            /^[\p{Script=Han}·]{2,5}$/u.test(line) &&
            !sectionOf(line) &&
            !/(简历|简介|求职|个人|信息|联系|本科|硕士|博士|城市|运营|产品|技能|大学|学院|实习|项目|研究|北京|上海|广州|深圳|杭州|成都|武汉|南京|天津|重庆)/.test(
              line,
            ),
        );
      if (candidateName) profile.name = candidateName;
    }
    const locationMatch = headerLines
      .map(
        (line) =>
          line.match(
            /(?:现居|所在地|所在城市|城市|居住地)[:：]\s*([^|｜\s，,]{2,20})/,
          ) ||
          ((phonePattern.test(line) || emailPattern.test(line)) &&
            line.match(/^([^|｜，,]{2,12})\s*[|｜]/)),
      )
      .find(Boolean);
    if (locationMatch) profile.location = locationMatch[1].trim();
    const targetRoleMatch = headerLines
      .map((line) =>
        line.match(
          /^(?:求职方向|求职意向|目标岗位|应聘岗位|目标职位)\s*[:：]\s*(.+)$/,
        ),
      )
      .find(Boolean);
    if (targetRoleMatch) role = targetRoleMatch[1].slice(0, 80);
    const portfolioMatch = headerLines
      .map((line) =>
        line.match(/^(?:作品集|个人网站|portfolio|website)\s*[:：]\s*(\S+)/i),
      )
      .find(Boolean);
    if (portfolioMatch) profile.portfolio = portfolioMatch[1];
    const metaLine = (line) =>
      (profile.name && line === profile.name) ||
      /^(?:姓名|name|求职方向|求职意向|目标岗位|应聘岗位|目标职位|作品集|个人网站|portfolio|website)\s*[:：]/i.test(
        line,
      ) ||
      ((phonePattern.test(line) || emailPattern.test(line)) &&
        line.length < 220);
    const flush = () => {
      if (!currentEntryLines.length) return;
      const entrySourceText = currentEntryLines.join("\n").trim();
      currentEntryLines = [];
      if (!entrySourceText) return;
      if (currentCategory === "education") {
        educationBlocks.push(entrySourceText);
        return;
      }
      const firstEntryLine = entrySourceText
        .split("\n")[0]
        .replace(/^[•·●▪\-*]\s*/, "");
      const titlePrefixMatch = firstEntryLine.match(/^([^：:]{2,65})[:：]/);
      const title = titlePrefixMatch
        ? titlePrefixMatch[1]
        : firstEntryLine.length <= 100
          ? firstEntryLine
          : "经历片段";
      parsedFacts.push({
        id: `FACT${String(parsedFacts.length + 1).padStart(3, "0")}`,
        kind: currentCategory,
        title,
        raw: entrySourceText,
        source: "原简历资料 · 待本人确认",
      });
    };
    for (let index = 0; index < lines.length; index++) {
      let line = lines[index];
      if (!line) {
        if (currentCategory === "unclassified") flush();
        continue;
      }
      const section = sectionOf(line);
      if (section) {
        flush();
        currentCategory = section.kind;
        seenSection = true;
        line = section.body;
        if (!line) continue;
      }
      if (!seenSection && metaLine(line)) continue;
      // Never keep an obvious internship/company header under education because a heading was omitted.
      const hasOrganization =
        /公司|集团|事业部|事业群|节目中心|信息中心|宣传处|体育局|研究院|工作室|团队/.test(
          line,
        );
      const hasRoleDescription =
        /实习生|实习|运营|助理|编辑|工程师|项目负责人|项目实习生/.test(line);
      if (
        currentCategory === "education" &&
        hasOrganization &&
        hasRoleDescription &&
        !/^[•·●▪\-*]/.test(line)
      ) {
        flush();
        currentCategory = "experience";
        warnings.push(
          "存在缺失标题，已将含机构与实习职责的段落归入实践经历，请核对。",
        );
      }
      const isBulletLine = /^[•·●▪\-*]\s*/.test(line);
      const isExperienceHeader =
        currentCategory === "experience" &&
        !isBulletLine &&
        line.length <= 140 &&
        hasRoleDescription &&
        !/[，。；]/.test(line) &&
        (hasOrganization || line.length <= 65 || datePattern.test(line));
      const isInlineProjectHeader =
        currentCategory === "project" &&
        !isBulletLine &&
        /^([^：:]{2,65})[:：]/.test(line);
      const isSkillHeader =
        currentCategory === "skill" &&
        !isBulletLine &&
        /^[^：:]{2,25}[:：]/.test(line);
      if (
        currentEntryLines.length &&
        (isExperienceHeader || isInlineProjectHeader || isSkillHeader)
      ) {
        flush();
      }
      if (currentEntryLines.join("\n").length + line.length > 4800) flush();
      currentEntryLines.push(line);
    }
    flush();
    const educationLines = educationBlocks
      .join("\n")
      .split("\n")
      .filter(Boolean);
    const schoolIndex = educationLines.findIndex(
      (line) =>
        /大学|学院|学校|university|college|bachelor|master|本科|硕士|博士/i.test(
          line,
        ) && !/^核心课程/.test(line),
    );
    let educationDetails = "";
    if (schoolIndex >= 0) {
      const schoolLine = educationLines[schoolIndex],
        educationDateMatch =
          schoolLine.match(datePattern) ||
          educationLines.find((line) => isDateOnly(line))?.match(datePattern);
      profile.education = schoolLine
        .replace(datePattern, "")
        .replace(/[|｜\s]+$/g, "")
        .trim();
      if (educationDateMatch) profile.graduation = educationDateMatch[0];
      educationDetails = educationLines
        .filter(
          (line, educationLineIndex) =>
            educationLineIndex !== schoolIndex && !isDateOnly(line),
        )
        .join("\n");
    } else if (educationLines.length) {
      educationDetails = educationLines.join("\n");
      warnings.push("教育内容未识别到明确学校，已保留原文，请补充学校字段。");
    }
    if (!parsedFacts.length)
      throw Error("未识别到经历或技能，请补充正文；已提取的原文仍可核对。");
    if (parsedFacts.length > 200)
      throw Error("经历条目超过 200 条，请合并相关内容再导入。");
    if (!profile.name) warnings.push("姓名未可靠识别，请手动填写。");
    return {
      profile,
      role,
      facts: parsedFacts,
      education: profile.education,
      educationDetails,
      warnings: [...new Set(warnings)],
      normalizedText: lines.join("\n"),
    };
  }
  return {
    layoutPage,
    parseResume,
    checkText,
    normalizeLine,
    sectionOf,
  };
});
