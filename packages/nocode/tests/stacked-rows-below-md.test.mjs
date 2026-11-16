// 窄视口默认堆叠；明确 mobileLayout="scroll" 时保留横向滚动。
//
// 这条测试取代了 `sticky-row-identity` 和 `sticky-row-actions`。那两条守的是上一个答案:
// 把标识列和操作列钉在两边,让中间的列横向滚过去。它是实测出来的,数字留在这里,因为它
// 解释了为什么当时那样做——390px 视口、8 列的药品表、本仓 chromium:
//
//   scrollLeft = 0    标识列「medicine-01」可见 107/107px,操作列可见 87/87px
//   scrollLeft = 228  标识列可见 **0px**,        操作列仍可见 87/87px
//
// 钉住之后三张表推到底标识列都是 108/108px。问题是这一切的前提——「窄视口上就是要横着推」
// ——被两份不同产品的验收各自独立否掉了:「390px 管理表格需内部横滚」,以及「为移动端表格
// 提供卡片/优先级模式,不要依赖超宽表格内部滚动」。所以横滚整个撤掉,钉列也就没有对象了。
//
// 改完实测(同一台机器,customer-management,4 列):390px 下滚动容器 scrollWidth === clientWidth
// === 356,body 溢出 0;1440px 下表格 974px,表头照常可见。
//
// **这个文件真正要守的是最后那条测试。** 其余几条是布局,读一眼截图就知道对不对;而字段名
// 的交接是看不见的:浏览器 QA 用 `[data-field-name]` 读 EntityList 的声明投影,并且
// `.filter(isVisible)` —— 表头一藏,标签不补,移动视口那一趟会把每个列表页的每一列都报成
// 「声明了没画」,而页面本身看起来完全正常。

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = await readFile(
  path.join(ROOT, 'template-fragment', 'structures', 'record-table.tsx'), 'utf8');

// 执行源码中的布局选择及 className 表达式，既检查 token，也检查它真的应用在哪个分支。
const body = source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
const constants = Object.fromEntries([...body.matchAll(/const (STACK_\w+) = '([^']+)'/gu)]
  .map(([, name, value]) => [name, value]));
const stackExpression = /const stack = ([^;]+);/u.exec(body)?.[1];
assert.ok(stackExpression, '必须找到真实布局选择');
const cn = (...values) => values.filter(Boolean).join(' ');
const evaluate = (expression, stack) => runInNewContext(expression, {
  ...constants, stack, cn, TABLE_HEAD_ROW: 'table-head', dense: false,
  isNumericField: () => false, NUMERIC_CELL_CLASS: 'numeric', field: { type: 'text' },
});
function expressionOf(pattern, label) {
  const expression = pattern.exec(body)?.[1];
  assert.ok(expression, `找不到 ${label} 的真实表达式`);
  return expression;
}
const scrollClass = expressionOf(/<div\b[^>]*data-responsive-table[^>]*className=\{([^}]+)\}/u, '滚动容器');
const tableClass = expressionOf(/<Table\s+className=\{([^}]+)\}/u, '表格');
const headClass = expressionOf(/<TableRow\s+className=\{([^}]+)\}/u, '表头行');
const labelClass = expressionOf(/<span\s+data-field-name=\{field\.name\}\s+className=\{([^}]+)\}/u, '字段标签');

test('默认和显式 stack 仅在 lg 以上横滚，显式 scroll 在窄屏也保留横滚', () => {
  for (const [mobileLayout, expectedStack] of [[undefined, true], ['stack', true], ['scroll', false]]) {
    const stack = runInNewContext(stackExpression, { mobileLayout });
    assert.equal(stack, expectedStack, `mobileLayout=${mobileLayout}`);
    assert.equal(evaluate(scrollClass, stack), stack ? 'lg:overflow-x-auto' : 'overflow-x-auto');
    // 钉的是「堆叠态不许有强制表宽,而且不许碰桌面」,不是「堆叠态那一支恰好是 undefined」。
    // 后者是当时的样子:那一支本来什么都不给,于是这里写死了 `undefined`,任何一条只在窄屏
    // 生效的表级规则都进不来 —— 而它需要进来一条。堆叠之后行是块、格是 flex,列宽不再表达
    // 任何东西,可自动表格算法仍在算它,把表撑得比滚动容器宽,每一行的值都被右边缘切掉
    // (实测 390 的订单明细:384 vs 356)。`max-lg:table-fixed` 把表宽钉回容器。
    const tableClasses = String(evaluate(tableClass, stack) ?? '').split(/\s+/u).filter(Boolean);
    if (stack) {
      assert.ok(!tableClasses.includes('min-w-max'), '堆叠模式不能给表格一个强制宽度');
      for (const cls of tableClasses) assert.match(cls, /^max-lg:/u, `${cls} 会影响桌面`);
    } else {
      assert.deepEqual(tableClasses, ['min-w-max']);
    }
  }
  assert.doesNotMatch(body, /max-(?:md|lg):sticky/u, '堆叠模式不能又把列钉住');
});

test('数据行仅在 stack 的 lg 以下摊开，桌面和 scroll 保留表格行', () => {
  assert.ok(constants.STACK_ROW, '必须读到行堆叠规则');
  assert.match(constants.STACK_ROW, /(?:^|\s)max-lg:block(?:\s|$)/u);
  for (const cls of constants.STACK_ROW.split(/\s+/u)) assert.match(cls, /^max-lg:/u, `${cls} 会影响桌面`);
  const expression = expressionOf(/data-record-id=\{record\.id\}[\s\S]*?className=\{([^}]+)\}/u, '数据行');
  assert.ok(evaluate(expression, true).includes(constants.STACK_ROW));
  assert.doesNotMatch(evaluate(expression, false), /max-lg:|(?:^|\s)block(?:\s|$)/u);
});

test('数据单元格仅在 stack 的 lg 以下呈现标签和值两端对齐', () => {
  assert.ok(constants.STACK_CELL, '必须读到单元格堆叠规则');
  assert.match(constants.STACK_CELL, /(?:^|\s)max-lg:flex(?:\s|$)/u);
  assert.match(constants.STACK_CELL, /(?:^|\s)max-lg:justify-between(?:\s|$)/u);
  for (const cls of constants.STACK_CELL.split(/\s+/u)) assert.match(cls, /^max-lg:/u, `${cls} 会影响桌面`);
  const expression = expressionOf(/data-field-value=\{field\.name\}[\s\S]*?className=\{([^}]+)\}/u, '数据单元格');
  assert.ok(evaluate(expression, true).includes(constants.STACK_CELL));
  assert.doesNotMatch(evaluate(expression, false), /max-lg:|(?:^|\s)flex(?:\s|$)/u);
});

test('stack 的表头和字段标签在 lg 交接；scroll 始终显示表头、隐藏重复标签', () => {
  assert.match(evaluate(headClass, true), /(?:^|\s)max-lg:hidden(?:\s|$)/u);
  const stackedLabel = evaluate(labelClass, true);
  assert.match(stackedLabel, /(?:^|\s)lg:hidden(?:\s|$)/u);
  assert.doesNotMatch(stackedLabel, /(?:^|\s)(?:hidden|max-lg:hidden)(?:\s|$)/u);
  assert.doesNotMatch(evaluate(headClass, false), /hidden/u);
  assert.equal(evaluate(labelClass, false), 'hidden');
  assert.match(body, /<TableHead\b[^>]*data-field-name=\{field\.name\}/u,
    '宽屏及 scroll 的可见字段名仍由表头承载');
});

test('每一列包括第一列都印出绑定字段名的标签', () => {
  const start = body.indexOf('columnFields.map((field, index) => (', body.indexOf('<TableBody>'));
  const end = body.indexOf('{showActionsColumn && (', start);
  assert.ok(start >= 0 && end > start, '必须找到完整列渲染区间');
  const cell = body.slice(start, end);
  const label = /<span data-field-name=\{field\.name\} className=\{[^}]+\}>\{field\.label\}<\/span>/u.exec(cell);
  assert.ok(label, '标签必须绑定字段名并显示声明文案');
  assert.ok(label.index < cell.indexOf('{index === 0 ?'), '第一列的专有渲染分支之前就要印标签');
  assert.doesNotMatch(cell.slice(0, label.index), /index\s*(?:>|!==|!=)\s*0/u,
    '第一列不能被标签条件排除');
});
