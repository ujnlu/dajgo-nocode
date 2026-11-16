import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// 一张宽表在手机上到底变成了什么。
//
// brief 从写下来那天起就用散文说过「Dense tables become prioritized rows or cards」和「In
// neither does a core field or action require horizontal scroll to reach」,而交付的产品
// 一次次照旧发出那张宽表。一份行政合同产品的验收记的是:「移动端应将合同与资产宽表改为关键
// 字段卡片或冻结操作列,减少横向滚动」。散文显然不是这件事的工具,组件才是。
//
// 这里钉的不是长相,是**两种读法说的是同一件事**:卡片如果画了字段却丢了 `data-field-value`,
// 桌面视口下每一条字段级检查都过、390px 下全挂 —— 而那条发现会被读成移动端布局缺陷,不会被
// 读成少了个属性。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const STRUCTURES = path.join(HERE, '../templates/web-db-user/client/src/components/structures');
const { recordTableReadings, recordCellProps, recordCellFallback } =
  await import(path.join(STRUCTURES, 'record-table-plan.ts'));

const COLUMNS = [
  { field: 'code', label: '合同编号' },
  { field: 'party', label: '相对方' },
  { field: 'amount', label: '金额', numeric: true },
  { field: 'signedAt', label: '签署日期' },
  { field: 'owner', label: '负责人' },
];

// 卡片画的是**全部**声明列,不是前三列。
//
// 「前三列」是这个组件写下来时的做法,而它正是一份交付被扣分的那件事,用的还是要害那个词:
// 「the 390px patient table **silently** removes core name/date/doctor columns」—— 390px 下
// 那一行只剩标识和操作,姓名、出生日期、就诊日期、医生全没了。没有截断提示,没有展开控件。
//
// 挑不出哪三列才是重要的:顺序是契约自己带着的事实,优先级不是,而一个自己发明优先级的渲染器
// 恰好会在「第四列才是人要看的那一列」的产品上出错。卡片有纵向的地方 —— 那正是它是卡片而不是
// 行的原因。渲染器自己的 `record-table.tsx`(nocode 那份)从两份独立评审里得到的是同一个结论。
test('两种读法画同一批列,窄读法不再丢列', () => {
  const { wide, narrow } = recordTableReadings(COLUMNS);
  assert.deepEqual(wide.map(cell => cell.field), COLUMNS.map(column => column.field));
  assert.deepEqual(narrow.map(cell => cell.field), COLUMNS.map(column => column.field),
    '390px 下少画一列,就是那份交付被判的那件事');
  assert.deepEqual(narrow, wide, '同一顺序、同一批属性,一列不少');
});

test('两种读法给同一个字段盖同一个标记', () => {
  const { wide, narrow } = recordTableReadings(COLUMNS);
  for (const cell of narrow) {
    const same = wide.find(candidate => candidate.field === cell.field);
    assert.deepEqual(recordCellProps(cell.field), recordCellProps(same.field));
    assert.deepEqual(cell, same, '标签和 numeric 也不许在两种读法里分家');
  }
});

// 没有第二个参数可以传了。传了也不许再截断 —— 一个还认得懂「留几列」的组件,是同一个缺陷
// 换个开关继续存在。
test('再没有一个能把列截掉的开关', () => {
  assert.equal(recordTableReadings.length, 1, '多出来的形参就是那个开关');
  for (const stray of [0, 1, 3, -1, Number.NaN]) {
    assert.equal(recordTableReadings(COLUMNS, stray).narrow.length, COLUMNS.length,
      `第二个实参 ${String(stray)} 不许再改变画几列`);
  }
  assert.deepEqual(recordTableReadings([]).narrow, []);
});

test('缺值是破折号,而 0 和 false 是值', () => {
  for (const absent of [null, undefined, '']) assert.equal(recordCellFallback(absent), '—');
  for (const present of [0, false, '0']) {
    assert.equal(recordCellFallback(present), null, `${JSON.stringify(present)} 是值,不是空`);
  }
});

test('组件的两半都从这个计划画,没有第二条私自的列表', async () => {
  // 断言的是接线本身:哪一天有人在 tsx 里改回 `columns.map`,两种读法就又能各说各话了。
  const source = await readFile(path.join(STRUCTURES, 'record-table.tsx'), 'utf8');
  assert.match(source, /recordTableReadings\(columns\)/u);
  assert.doesNotMatch(source, /mobileColumns/u, '那个开关连同它的 prop 一起走了');
  assert.doesNotMatch(source, /columns\.slice\(/u, '窄读法必须来自计划,不是就地再切一刀');
  // `md:hidden` 的卡片和 `hidden md:block` 的表格 —— 手机上没有那一行可以横着滚。
  assert.match(source, /className="hidden md:block"/u);
  assert.match(source, /className="space-y-2 md:hidden"/u);
});
