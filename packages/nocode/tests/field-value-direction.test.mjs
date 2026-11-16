// 阿拉伯语值里的句点被画在了句首那一端。
//
// 文档级 `dir` 由 `CONTRACT.locale` 设置，纯阿拉伯语产品是对的；**混合语种产品没人管**——
// zh-CN 外壳装阿拉伯语患者姓名（PRD §8 明写要双语）跑出来整页 `dir="ltr"`。
//
// 浏览器实测（1440px，六条真实值）：纯阿拉伯语的「أحمد حسن」画得是对的，LTR 段落里的 RTL run
// 本来就自己内部逆排。错的是带尾随标点的两条：「زينب علي.」的句点落在词组最右端
// （末字符 x=497 > 首字符 x=493），也就是阿拉伯语读者眼里的句首。
//
// 关键在**放在哪一层**：`dir` 加在行内 span 上只改双向重排，加在 `<td>` 上会连 `text-align`
// 一起改，把阿拉伯语值在一列里右对齐、和中文值参差。同一次 A/B 量到：两条标点值从「右」翻到
// 「左」，另外四条不动，六行的起墨 x 前后都是 449，中文列一个像素没动。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name => readFile(
  path.join(ROOT, 'template-fragment/structures', name), 'utf8',
);

test('字段值自己决定书写方向', async () => {
  const source = await structure('field-render.tsx');
  // 样式增加 tone 不影响双向文字；检查承载 text 的出口，不钉 className 的实现。
  const plain = /return\s+<span\b([\s\S]*?)>\{text\}<\/span>;/u.exec(
    source.slice(source.indexOf('if (impossibleValue(field, value))')));
  assert.ok(plain, '必须找到真实的纯文本出口');
  assert.match(plain[1], /\bdir="auto"/u, '值的终点出口没有带 dir="auto"');
  assert.match(plain[1], /\bclassName\b/u, '调用方样式不能丢失');
  const anomaly = /<span\b([^>]*data-impossible-value[^>]*)>/u.exec(source);
  assert.ok(anomaly, '异常数字出口也必须有覆盖');
  assert.match(anomaly[1], /\bdir="auto"/u, '异常数字仍然需要自己的书写方向');
});

test('方向标记留在行内 span 上，没有爬到单元格上', async () => {
  // 爬上去就不是修双向顺序了，是改整列的对齐。
  const table = await structure('record-table.tsx');
  assert.doesNotMatch(table, /<TableCell[^>]*\sdir=/u, 'dir 爬到了 <TableCell> 上');
  assert.doesNotMatch(table, /<TableHead[^>]*\sdir=/u, 'dir 爬到了 <TableHead> 上');
});
