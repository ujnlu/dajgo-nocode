import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const listView = fileURLToPath(new URL('../template-fragment/structures/entity-list-view.tsx', import.meta.url));

// 一排工具按钮里的一句长文案,在 320px 上把整页顶宽。
//
// `CONTROL_BASE` 是 `whitespace-nowrap` 加 `shrink-0`(两者都有理由:标签不该断行,控件不该
// 被压到 44px 触控地板以下),所以按钮的宽度**就是**它文案的宽度。英文 "Export results PDF"
// 18 字符放得下,而同一张表里的法/德/西/土是 37/39/38/39 —— 实测该按钮 311px、父容器 288px,
// 整页 scrollWidth 327 > clientWidth 320。而 `overflow` 在移动视口是 blocker 且进
// DISQUALIFYING:一句文案就能让一个产品的视觉分被判死。
//
// 判据是**同一排里的一致性**,不是一个拍脑袋的字数上限:隔壁的 CSV / Excel 按钮本来就是
// 「Exporter en CSV」「Excel exportieren」这种短形,只有 PDF 那一句是整句话。
test('the PDF export label is as short as the CSV and Excel buttons beside it', async () => {
  const source = await readFile(listView, 'utf8');
  const tableAfter = key => {
    const at = source.indexOf(key);
    assert.ok(at > 0, `${key} 还在这个文件里`);
    const open = source.indexOf('pick({', at);
    return source.slice(open, source.indexOf('})', open) + 2);
  };
  const longest = table => Math.max(...[...table.matchAll(/["']?[a-zA-Z-]+["']?\s*:\s*["']([^"']*)["']/gu)]
    .map(row => row[1].length));

  const csv = longest(tableAfter('  export:'));
  const pdf = longest(source.slice(source.indexOf('data-document-capability="document.pdf"')));
  assert.ok(pdf <= csv + 8, `PDF 文案最长 ${pdf} 字符，隔壁 CSV 最长 ${csv} —— 同一排的按钮该是同一种形状`);
  assert.ok(pdf <= 24, `${pdf} 字符在 320px 上放不下`);
});

// 语言集合不许在改文案时缩水 —— `interface-copy` 门数的就是这个,少一种语言就是一次
// 静默的 locale 泄漏:产品里冒出一句英文,而每一道静态门都是绿的。
test('shortening the copy did not drop a language', async () => {
  const source = await readFile(listView, 'utf8');
  const langs = table => new Set([...table.matchAll(/["']?([a-zA-Z-]+)["']?\s*:\s*["']/gu)].map(row => row[1]));
  const at = source.indexOf('data-document-capability="document.pdf"');
  const open = source.indexOf('pick({', at);
  const pdf = langs(source.slice(open, source.indexOf('})', open) + 2));
  for (const required of ['zh', 'zh-TW', 'en', 'ja', 'ko', 'es', 'pt', 'it', 'tr', 'de', 'fr', 'ar']) {
    assert.ok(pdf.has(required), `缺少 ${required}`);
  }
});
