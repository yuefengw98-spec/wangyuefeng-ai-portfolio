export function textDocument(text, sourceMethod = "text") {
  if (typeof text !== "string" || text.length > 60000) throw Error("原文无效或超过 60,000 字。");
  const quality = ResumeParser.checkText(text);
  if (!quality.ok) throw Error(quality.reason);
  return { version: 1, pages: [{ page: 1, width: null, height: null, blocks: text.split(/\r?\n/).filter(line => line.trim()).map((text, index) => ({
    id: `p1-b${index + 1}`, page: 1, text: text.trim(), bbox: null,
    blockType: ResumeParser.sectionOf(text.trim()) ? "title" : "text", confidence: 1, sourceMethod, readingOrder: index,
  })) }] };
}
export function documentBlocks(document) {
  if (!document || !Array.isArray(document.pages)) throw Error("文档版面数据无效。");
  const blocks = document.pages.flatMap(page => [...page.blocks].sort((a, b) => (a.readingOrder ?? 0) - (b.readingOrder ?? 0)));
  if (blocks.length > 12000 || blocks.some(block => typeof block.id !== "string" || typeof block.text !== "string")) throw Error("文档块格式无效。");
  if (new Set(blocks.map(block => block.id)).size !== blocks.length) throw Error("文档块 ID 重复。");
  return blocks;
}
export function documentText(document) { return documentBlocks(document).map(block => block.text).join("\n"); }
