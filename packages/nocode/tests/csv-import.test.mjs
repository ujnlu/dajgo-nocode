// 「批量费用导入只是『上传附件』」—— 一份交付的行政运营控制台验收评审。页面上确实有 CSV/Excel
// 和图片两个控件，但那只是两个 `file` 字段：没有解析、没有列映射、没有行级校验、没有回执。
// 渲染器知道实体声明了哪些字段，所以这一整套是可泛化的，这个文件跑的就是那套判断。
//
// 这一层单独存在的理由和 `trend-series.ts`、`month-window.ts` 一样：藏在这里的正好是正则扫
// 源码看不见的东西 —— 一个多算一列的解析器、一个把空读成 0 的校验、一个把 `1.16` 读成
// 2001 年的日期。所以规则是跑出来的。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  booleanCell, dateCell, dateTimeCell, detectDelimiter, guessMapping, importableRows,
  numericCell, parseDelimited, planImport,
} from '../template-fragment/structures/csv-import.ts';

test('引号里的分隔符和换行属于这个单元格,不是列边界也不是行尾', () => {
  const { header, rows } = parseDelimited('名称,备注,金额\r\n"甲,乙","第一行\n第二行",12\r\n');
  assert.deepEqual(header, ['名称', '备注', '金额']);
  assert.deepEqual(rows, [['甲,乙', '第一行\n第二行', '12']]);
});

test('引号里的两个引号是一个引号', () => {
  const { rows } = parseDelimited('名称\n"他说""好"""\n');
  assert.deepEqual(rows, [['他说"好"']]);
});

test('BOM 去掉,空行丢掉,末尾没有换行也照样收最后一行', () => {
  const { header, rows } = parseDelimited('﻿名称,金额\n甲,1\n\n\n乙,2');
  assert.deepEqual(header, ['名称', '金额']);
  assert.deepEqual(rows, [['甲', '1'], ['乙', '2']]);
});

test('分隔符是数出来的,不是按 locale 推的', () => {
  // 一个 zh-CN 的人完全可能收到同事从 de-DE Excel 导出的分号文件。
  assert.equal(detectDelimiter('名称;金额;备注\n甲;1;x'), ';');
  assert.equal(detectDelimiter('名称,金额,备注\n甲,1,x'), ',');
  assert.equal(detectDelimiter('名称\t金额\t备注\n甲\t1\tx'), '\t');
  // 表头里引号包住的逗号不算列边界,数之前就得按引号规则切出表头那一行。
  assert.equal(detectDelimiter('"甲,乙";金额\nx;1'), ';');
});

const FIELDS = [
  { name: 'itemName', label: '名称', type: 'text', required: true },
  { name: 'quantity', label: '数量', type: 'number' },
  { name: 'unitPrice', label: '单价', type: 'currency' },
  { name: 'purchaseDate', label: '购买日期', type: 'date' },
  { name: 'accepted', label: '是否验收', type: 'boolean' },
  { name: 'status', label: '状态', type: 'status', options: ['待处理', '已完成'] },
  { name: 'supplier', label: '供应商', type: 'relation' },
];

test('列名按 label、name、归一化、包含的顺序认,一个字段只被认领一次', () => {
  const mapping = guessMapping(['名称', 'quantity', '单价（元）', '未知列'], FIELDS);
  assert.equal(mapping['名称'], 'itemName');
  assert.equal(mapping.quantity, 'quantity');
  // 「单价（元）」归一化后包含「单价」。
  assert.equal(mapping['单价（元）'], 'unitPrice');
  // 猜不到就交给人选,猜错比不猜坏 —— 这一步的产物要写进数据库。
  assert.equal(mapping['未知列'], null);
});

test('两列都像同一个字段时,第二列不会静默盖掉第一列', () => {
  const mapping = guessMapping(['单价', '单价（含税）'], FIELDS);
  assert.equal(mapping['单价'], 'unitPrice');
  assert.equal(mapping['单价（含税）'], null, '一个字段只认领一次,否则预览会显示两列都已映射');
});

test('空不是 0,千分位和货币符号读得掉', () => {
  assert.equal(numericCell(''), null);
  assert.equal(numericCell('  '), null);
  assert.equal(numericCell('-'), null);
  assert.equal(numericCell('0'), 0, '零在费用台账上是个有意义的值');
  assert.equal(numericCell('1,980.00'), 1980);
  assert.equal(numericCell('¥1,731.71'), 1731.71);
  assert.equal(numericCell('张三'), null);
});

test('日期不走 new Date —— `1.16` 不是 2001 年', () => {
  assert.equal(dateCell('2026-01-27'), '2026-01-27');
  assert.equal(dateCell('2026/1/27'), '2026-01-27');
  assert.equal(dateCell('2026年1月27日'), '2026-01-27');
  assert.equal(dateCell('1.16'), null);
  assert.equal(dateCell('2026-13-01'), null);
  assert.equal(dateCell('下周一'), null);
});

test('布尔里含糊的写法宁可报问题', () => {
  assert.equal(booleanCell('是'), true);
  assert.equal(booleanCell('否'), false);
  assert.equal(booleanCell('√'), true);
  assert.equal(booleanCell('×'), false);
  // `x` 在中文表格里是否、在英文表格里是勾。两种相反的意思,认哪种都会把整列读反。
  assert.equal(booleanCell('x'), null);
  assert.equal(booleanCell('大概吧'), null);
});

const HEADER = ['名称', '数量', '单价', '购买日期', '是否验收', '状态', '供应商'];
const mappingFor = () => guessMapping(HEADER, FIELDS);
const CHOICES = { supplier: [{ id: 'sup-1', label: '京东' }] };

test('校验发生在写之前,而且逐行点名', () => {
  const planned = planImport({
    header: HEADER,
    rows: [
      ['A4 纸', '10', '¥55.80', '2026/1/27', '是', '待处理', '京东'],
      ['', '十', '1,980.00', '1.16', '大概吧', '进行中', '天猫'],
    ],
    mapping: mappingFor(),
    fields: FIELDS,
    relationChoices: CHOICES,
  });
  assert.equal(planned[0].problems.length, 0);
  assert.deepEqual(planned[0].values, {
    itemName: 'A4 纸', quantity: 10, unitPrice: 55.8,
    purchaseDate: '2026-01-27', accepted: true, status: '待处理', supplier: 'sup-1',
  });

  // 第二行每一种都错一遍,而且行号对得回源文件（表头是第 1 行）。
  assert.equal(planned[1].line, 3);
  const why = Object.fromEntries(planned[1].problems.map(problem => [problem.field, problem.why]));
  assert.equal(why['名称'], 'required');
  assert.equal(why['数量'], 'not-a-number');
  assert.equal(why['购买日期'], 'not-a-date');
  assert.equal(why['是否验收'], 'not-a-boolean');
  // 闭集就是闭集:写进去会多出一个没人能移出去的状态。
  assert.equal(why['状态'], 'not-an-option');
  assert.equal(why['供应商'], 'no-such-record');

  assert.deepEqual(importableRows(planned).map(row => row.line), [2]);
});

test('行号数的是记录,不是文本行 —— 人是打开 Excel 去找的', () => {
  // 第 2 条记录的备注跨两个文本行。它在文本编辑器里占第 3、4 行,在 Excel 里是第 3 行,
  // 于是第 3 条记录在 Excel 里是第 4 行 —— 报第 4 行才对得上人真正会打开的那个东西。
  const { header, rows } = parseDelimited('名称,备注\n甲,一行\n乙,"上\n下"\n丙,末行\n');
  const planned = planImport({
    header, rows, mapping: { 名称: 'itemName', 备注: null }, fields: FIELDS,
  });
  assert.deepEqual(planned.map(row => row.line), [2, 3, 4]);
  assert.deepEqual(planned.map(row => row.values.itemName), ['甲', '乙', '丙']);
});

test('必填字段整列没映射上,是每一行的问题,因为修法在映射那一步', () => {
  const planned = planImport({
    header: ['数量'],
    rows: [['1'], ['2']],
    mapping: { 数量: 'quantity' },
    fields: FIELDS,
  });
  assert.equal(planned.length, 2);
  for (const row of planned) {
    assert.ok(row.problems.some(problem => problem.why === 'unmapped-required'
      && problem.field === '名称'));
  }
  assert.deepEqual(importableRows(planned), []);
});

test('没映射的列不写进记录,空的非必填格也不写', () => {
  const planned = planImport({
    header: ['名称', '未知列', '数量'],
    rows: [['A4 纸', '随便什么', '']],
    mapping: { 名称: 'itemName', 未知列: null, 数量: 'quantity' },
    fields: FIELDS,
  });
  assert.deepEqual(planned[0].values, { itemName: 'A4 纸' });
  assert.deepEqual(planned[0].problems, [], '非必填的空格不是问题,是没填');
});


// 产品自己导出的表格，导不回它自己。
//
// 一份交付的韩语安防控制台被记下 major:管理员上传 8 行 vehicles-masked.csv，「최근 활동」
// 一列是 ISO 时刻，8 行**全部**判「날짜가 아님 (2026-01-27 형식)」，0 行可导入。而那个形状
// 不是谁写错了 —— `fixtures.mjs` 给每个 datetime 字段写的就是 `toISOString()`，
// `csv-export.ts` 导出写的是 `String(value)`。所以这是这个渲染器自己的往返断裂:
// 导出 → 导入，一行都不剩。
//
// 断言走的是这条真实往返，不是「dateCell 现在认 ISO 了」—— 后者在导出格式变一次之后就
// 不再说明任何事情。
test('导出写的是什么形状,导入就得认什么形状 —— 种子值原样导回去,一行都不能丢', () => {
  // `fixtures.mjs` 的 datetime 分支:本地分量拼好再 toISOString()。
  const seeded = new Date(2026, 0, 27, 9, 15, 0, 0).toISOString();
  // `csv-export.ts` 的单元格:String(value)，没有别的加工。
  const exported = String(seeded);

  const fields = [
    { name: 'plate', label: '차량 번호', type: 'text', required: true },
    { name: 'lastSeen', label: '최근 활동', type: 'datetime' },
  ];
  const planned = planImport({
    header: ['차량 번호', '최근 활동'],
    rows: [['서울 34나 7890', exported]],
    mapping: { '차량 번호': 'plate', '최근 활동': 'lastSeen' },
    fields,
  });
  assert.deepEqual(planned[0].problems, [], '产品自己导出的值不该被自己判成非日期');
  assert.equal(importableRows(planned).length, 1);
  // 而且是同一个时刻回来的,不是被截成一天。
  assert.equal(planned[0].values.lastSeen, seeded);
});

test('datetime 保留时刻,date 只取那一天 —— 两个类型不是同一种的详略两版', () => {
  assert.equal(dateCell('2026-01-27T09:15:00.000Z'), '2026-01-27');
  assert.equal(dateTimeCell('2026-01-27T09:15:00.000Z'), '2026-01-27T09:15:00.000Z');
  // 人在表格里敲的写法,没带时区,按本地读 —— 和种子生成器同一条规则。
  assert.equal(
    dateTimeCell('2026/1/27 9:15'),
    new Date(2026, 0, 27, 9, 15, 0, 0).toISOString(),
  );
  assert.equal(dateTimeCell('2026年1月27日 09:15'), dateTimeCell('2026-01-27 09:15'));
  // 写了时区就按写的读。
  assert.equal(dateTimeCell('2026-01-27T09:15+09:00'), '2026-01-27T00:15:00.000Z');
  assert.equal(dateTimeCell('2026-01-27T09:15:00+0900'), '2026-01-27T00:15:00.000Z');
  // 只写了日子的,不替人编一个钟点。
  assert.equal(dateTimeCell('2026-01-27'), '2026-01-27');
});

test('放宽的只是形状,不是校验 —— 认不出的、不存在的时刻仍然退回这一行', () => {
  for (const bad of ['1.16', 'not a date', '2026-13-01', '', '2026-01-27T25:00:00Z']) {
    assert.equal(dateTimeCell(bad), null, `${bad} 不该被收下`);
  }
  // `new Date(2026, 1, 31)` 会滚到 3 月 3 日 —— 把一个不存在的日子静默改成一个存在的日子,
  // 比退回这一行更坏。
  assert.equal(dateTimeCell('2026-02-31 09:15'), null);
  // `1.16` 在 V8 上是 2001-01-16。这条是这个文件本来就有的那一条,换个入口再钉一次。
  assert.equal(dateCell('1.16'), null);
});

test('timestamp 也走日期校验,不再原样落库', () => {
  const fields = [{ name: 'at', label: '시각', type: 'timestamp' }];
  const good = planImport({
    header: ['시각'], rows: [['2026-01-27T09:15:00Z']],
    mapping: { '시각': 'at' }, fields,
  });
  assert.deepEqual(good[0].problems, []);
  assert.equal(good[0].values.at, '2026-01-27T09:15:00.000Z');
  const bad = planImport({
    header: ['시각'], rows: [['어제쯤']], mapping: { '시각': 'at' }, fields,
  });
  assert.equal(bad[0].problems.length, 1, '声明成 timestamp 的列此前落到最后那句原样存进去');
});

// 回执上的数字来自哪里。
//
// 「成功写入 300 条」原本是提交循环自己的计数器：`create` 没有 throw 就加一。那正是
// silent-200 家族写成一句成功提示的样子 —— 服务端答 200 却没落库（规则提前 return、
// 投影把字段丢了、响应成帧之后事务回滚），计数器停在 300，表里是 0，而读的人被**告知**
// 成功了。一份行政费用控制台的导入就是按这个形状判的 blocker。
import { importUnderDelivered, reconcileImport } from '../template-fragment/structures/csv-import.ts';

test('回执上的条数是复核读回来的，不是提交循环数出来的', () => {
  const receipt = reconcileImport({ created: 300, refused: [], skipped: 0, before: 10, after: 310 });
  assert.equal(receipt.landed, 300);
  assert.equal(importUnderDelivered(receipt), false, '两个数字一致时不该报差异');
});

test('服务端答应了却没落库：两个数字都留在回执上，不合并成一个', () => {
  const receipt = reconcileImport({ created: 300, refused: [], skipped: 0, before: 10, after: 10 });
  assert.equal(receipt.created, 300, 'created 不被复核结果改写——不一致本身要能看见');
  assert.equal(receipt.landed, 0);
  assert.ok(importUnderDelivered(receipt));
});

test('没有复核通道时报 null，不报 0——缺证据不等于零条', () => {
  const receipt = reconcileImport({ created: 5, refused: [], skipped: 0, before: null, after: null });
  assert.equal(receipt.landed, null);
  assert.equal(importUnderDelivered(receipt), false, 'null 不该被读成「一条都没落」');
});

test('别人同时写入把差额抬高时不报缺斤少两', () => {
  const receipt = reconcileImport({ created: 3, refused: [], skipped: 0, before: 0, after: 5 });
  assert.equal(receipt.landed, 5);
  assert.equal(importUnderDelivered(receipt), false, '多出来的是并发写入，不是这次导入的缺陷');
});


test('产品语言里的是/否词也认:韩语 예/아니오、日语 はい/いいえ、葡语 sim/não', () => {
  // 对话框自己的报错印着「예/아니오 값이 아님」,而这两个词此前正是它不认的。
  assert.equal(booleanCell('예'), true);
  assert.equal(booleanCell('아니오'), false);
  assert.equal(booleanCell('はい'), true);
  assert.equal(booleanCell('não'), false);
  assert.equal(booleanCell('Evet'), true);
  assert.equal(booleanCell('x'), null, '英文表格里 x 两种意思,仍然不猜');
});

test('multiSelect 一格多值按成员逐个对表,而不是把整格当一个值', () => {
  const field = { name: 'kinds', label: '해당 분류', type: 'multiSelect', options: ['입주민', '직원', '공사'] };
  const rows = planImport({ header: ['kinds'], rows: [['직원,입주민'], ['직원'], ['직원,방문']], mapping: { kinds: 'kinds' }, fields: [field], relationChoices: {} });
  assert.deepEqual(rows[0].values.kinds, ['직원', '입주민']);
  assert.deepEqual(rows[1].values.kinds, ['직원']);
  assert.equal(rows[2].problems[0]?.why, 'not-an-option', '一个成员不在闭集里,这一行不导');
});
