// 导出物里有没有能换行的内容 —— 第四条**数据体量**判据。
//
// 导出路径本身是齐的:`entity-list-view.tsx` 第 450 / 479 / 500 行分别是 CSV、XLSX、PDF,
// `record-pdf.ts` 的 `wrappedLines` 会换行、`addPage` 会换页。缺的是内容:一份每个字段都只有
// 三五个字的导出,换行和裁切一次都不会发生,评审无从判断长内容是被排版了还是被截断了,要求只能
// 记成 unverified —— 而 unverified 与没做同分。实测原话:「没有内容足够长的导出文件可供分页/
// 裁切检查」。
//
// 门槛不是拍的:A4 `595.28pt` 减两侧 `54pt` 页边得 `487.28pt` 正文宽,正文 11pt,西文平均字宽
// 约 0.5em,于是一行约 88 个西文字符 —— 89 才换到第二行。取西文这个宽的数当门槛,是因为按中日韩
// 的 44 定门槛时,一段 50 个西文字符的话仍然只有一行,换行逻辑一次都没被走到。
import test from 'node:test';
import assert from 'node:assert/strict';

import { exportCroppingProblems } from '../scripts/fixture-quality.mjs';

const fields = new Map([['Room', [
  { name: 'code', type: 'text' },
  { name: 'description', type: 'longtext' },
]]]);

const rooms = (records, mode = 'initial-data') => [
  { entity: 'Room', identityField: 'code', mode, records },
];
const prose = n => 'a'.repeat(n);

test('长文本全是短句时报,并把最长值和一行的容量都说出来', () => {
  const problems = exportCroppingProblems(rooms([
    { code: 'R1', description: '朝南' },
    { code: 'R2', description: prose(40) },
  ]), fields);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].entity, 'Room');
  assert.match(problems[0].what, /cannot be checked for wrapping or cropping/u);
  assert.match(problems[0].detail, /longest value across description is 40 character/u);
  assert.match(problems[0].detail, /holds about 88 of them/u);
});

test('88 个字符仍然只有一行,报 —— 换行的第一个长度是 89', () => {
  const problems = exportCroppingProblems(rooms([{ code: 'R1', description: prose(88) }]), fields);
  assert.equal(problems.length, 1);
  assert.match(problems[0].detail, /One value of 89\+ characters is enough/u);
});

test('89 个字符换到第二行,不报', () => {
  assert.deepEqual(
    exportCroppingProblems(rooms([{ code: 'R1', description: prose(89) }]), fields),
    [],
  );
});

test('一条够长就够了 —— 不要求每一行都长', () => {
  assert.deepEqual(exportCroppingProblems(rooms([
    { code: 'R1', description: '朝南' },
    { code: 'R2', description: prose(200) },
    { code: 'R3', description: '' },
  ]), fields), []);
});

test('长度按 trim 之后算 —— 一串空格换不出行', () => {
  const problems = exportCroppingProblems(
    rooms([{ code: 'R1', description: `${' '.repeat(200)}朝南${' '.repeat(200)}` }]),
    fields,
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0].detail, /is 2 character/u);
});

test('没有长文本字段的表不问 —— 它的导出本来就没有可换行的东西', () => {
  const shortOnly = new Map([['Store', [
    { name: 'code', type: 'text' },
    { name: 'seats', type: 'number' },
  ]]]);
  assert.deepEqual(exportCroppingProblems([
    { entity: 'Store', identityField: 'code', mode: 'initial-data', records: [{ code: 'S1' }] },
  ], shortOnly), []);
});

test('四种长文本类型都算,大小写不敏感', () => {
  for (const type of ['longtext', 'richtext', 'textarea', 'markdown', 'RichText', 'TEXTAREA']) {
    const typed = new Map([['Room', [{ name: 'code', type: 'text' }, { name: 'body', type }]]]);
    const problems = exportCroppingProblems(rooms([{ code: 'R1', body: '短' }]), typed);
    assert.equal(problems.length, 1, `${type} 应当被算作长文本`);
  }
});

test('字段缺值(生成器故意留空的那种)算 0,照样报', () => {
  const problems = exportCroppingProblems(rooms([{ code: 'R1' }, { code: 'R2' }]), fields);
  assert.equal(problems.length, 1);
  assert.match(problems[0].detail, /is 0 character/u);
  // 报文必须说清「为什么不自己补」,否则下一个作者会去 fixtures.mjs 里硬写一句散文,
  // 而那正是 LABEL_ECHO 门禁要拦的东西。
  assert.match(problems[0].detail, /leaves long text absent on purpose/u);
  assert.match(problems[0].detail, /--review/u);
});

test('只看 initial-data 分片', () => {
  assert.deepEqual(
    exportCroppingProblems(rooms([{ code: 'R1', description: '短' }], 'reference-data'), fields),
    [],
  );
});

test('多个长文本字段一起看最长的那个,只报一条', () => {
  const two = new Map([['Room', [
    { name: 'code', type: 'text' },
    { name: 'description', type: 'longtext' },
    { name: 'care', type: 'markdown' },
  ]]]);
  assert.deepEqual(exportCroppingProblems(
    rooms([{ code: 'R1', description: '短', care: prose(120) }]), two,
  ), []);
  const problems = exportCroppingProblems(rooms([{ code: 'R1', description: '短', care: '短' }]), two);
  assert.equal(problems.length, 1);
  assert.match(problems[0].detail, /across description, care is/u);
});

test('空入参、没有 records、缺 fieldsByEntity 都不炸', () => {
  assert.deepEqual(exportCroppingProblems(undefined, fields), []);
  assert.deepEqual(exportCroppingProblems([], fields), []);
  assert.deepEqual(exportCroppingProblems(rooms([]), fields), []);
  assert.deepEqual(exportCroppingProblems(rooms([{ code: 'R1' }]), undefined), []);
});
