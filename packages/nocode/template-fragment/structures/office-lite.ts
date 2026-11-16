// 不依赖任何库的 .docx / .pptx 文字抽取:给数据助手的附件用。
//
// 两种格式都是 zip 里装 XML(和 .xlsx 一样),`xlsx-lite.ts` 已经会读 zip,这里只认段落和文本段:
// - Word:`word/document.xml`,`<w:p>` 是段落,`<w:t>` 是文字,`<w:tab/>` 是制表,表格单元格之间用制表分开。
// - PowerPoint:`ppt/slides/slideN.xml` 按编号排,`<a:p>` 是段落,`<a:t>` 是文字;每页前面写「Slide N」。
//
// 不做的事:图片、批注、页眉页脚、公式、修订痕迹(读的是接受后的正文)。要的是模型能读到
// 文档说了什么,不是还原版式。

import { readCentralDirectory, readEntry, unescapeXml } from './xlsx-lite';

export type ExtractedDocument = { text: string; parts: number };

/** 一段 XML 里的段落 → 每段一行;`open` 是段落标签名,`text` 是文字标签名。 */
function paragraphs(xml: string, open: string, text: string, tab?: string): string[] {
  const lines: string[] = [];
  const paragraph = new RegExp(`<${open}(?:\\s[^>]*)?>([\\s\\S]*?)</${open}>`, 'gu');
  const run = new RegExp(`<${text}(?:\\s[^>]*)?>([\\s\\S]*?)</${text}>${tab ? `|<${tab}\\s*/>` : ''}`, 'gu');
  for (const [, body] of xml.matchAll(paragraph)) {
    const pieces: string[] = [];
    for (const match of body.matchAll(run)) pieces.push(match[1] === undefined ? '\t' : unescapeXml(match[1]));
    const line = pieces.join('').replace(/[ \t]+$/u, '');
    if (line.trim()) lines.push(line);
  }
  return lines;
}

export async function extractDocxText(bytes: Uint8Array): Promise<ExtractedDocument> {
  const entries = readCentralDirectory(bytes);
  const document = entries.find(entry => entry.name === 'word/document.xml');
  if (!document) throw new Error('document.xml missing: not a .docx');
  const xml = await readEntry(bytes, document);
  // 表格:每个单元格结束加一个制表,让一行里的列还分得开。
  const withCells = xml.replace(/<\/w:tc>/gu, '<w:tab/></w:tc>');
  const lines = paragraphs(withCells, 'w:p', 'w:t', 'w:tab');
  return { text: lines.join('\n'), parts: lines.length };
}

export async function extractPptxText(bytes: Uint8Array): Promise<ExtractedDocument> {
  const entries = readCentralDirectory(bytes)
    .map(entry => ({ entry, number: Number(/^ppt\/slides\/slide(\d+)\.xml$/u.exec(entry.name)?.[1] ?? NaN) }))
    .filter(item => !Number.isNaN(item.number))
    .sort((a, b) => a.number - b.number);
  if (!entries.length) throw new Error('no slides found: not a .pptx');
  const blocks: string[] = [];
  for (const { entry, number } of entries) {
    const lines = paragraphs(await readEntry(bytes, entry), 'a:p', 'a:t');
    blocks.push([`Slide ${number}`, ...lines].join('\n'));
  }
  return { text: blocks.join('\n\n'), parts: entries.length };
}
