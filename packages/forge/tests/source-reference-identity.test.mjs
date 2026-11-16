import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  fixtureRecords,
  identityRepair,
  planProblems,
  sourceReferenceIdentities,
  sourceReferenceProblem,
} from '../scripts/ingest.mjs';

// 一条记录在每一个界面上的名字，是它来自哪个表格的第几行。
//
// 交付出去的设备台账：列表、卡片、仪表盘「最近更新」和关系单元格上，12 条记录全部叫
// `computer monitor inventory 第1行`。而那份 CSV 自己有一列 `设备型号（详细介绍）`，
// 12 行 12 个不同值，`forge data` 的列摘要给它打着 unique —— 记录的名字一直在数据里。

// 身份列是 `设备类型`（只有两个值），所以每一行都落到 mapped identity 上。
const rows = [
  ['显示器', 'BenQ MA270U'], ['显示器', 'BenQ PD2706UA'], ['显示器', 'BenQ RD280UA'],
  ['笔记本电脑', 'MacBookPro-M4 16G 1T'], ['笔记本电脑', 'MacBookPro-M4 16G 512G'],
  ['笔记本电脑', 'ThinkPad X1 Carbon Aura'],
].map(([kind, model], index) => ({
  id: `computer monitor inventory 第${index + 1}行`,
  data: { 设备类型: kind, 设备型号: model },
  // 表头也算一行，所以 source.row 从 2 开始 —— 它和展示序号 `第1行` 差着一个。
  source: { file: 'inventory/computer monitor inventory.csv', row: index + 2 },
}));
const entry = { entity: 'ComputerInventory', identityField: '设备类型' };

test('an identity that points at a row is refused however the ordinal is spelled', () => {
  const hits = sourceReferenceIdentities(entry, rows);
  assert.equal(hits.length, rows.length, '6 行全部被 mapped identity 顶替，6 行都该报');
  assert.equal(hits[0].id, 'computer monitor inventory 第1行');
});

test('the off-by-one is why the old rule missed it', () => {
  // 旧规则要求 id 里出现 `source.row` 那个数字。`第1行` 对应的 row 是 2，不含 "2"。
  const first = rows[0];
  assert.ok(!first.id.includes('.csv'), '没有后缀，文件名那一条不中');
  assert.ok(!first.id.includes(String(first.source.row)), '展示序号和 source.row 差一，行号那一条也不中');
});

test('the entity name is a pointer too, not only the file name', () => {
  const named = rows.map((record, index) => ({
    ...record,
    id: `ComputerInventory row ${index + 1}`,
    source: { file: 'inventory/设备台账.csv', row: index + 2 },
  }));
  assert.equal(sourceReferenceIdentities(entry, named).length, rows.length);
});

test('a real identity is not a pointer, even on the fallback rows', () => {
  const real = rows.map(record => ({ ...record, id: record.data.设备型号 }));
  assert.deepEqual(sourceReferenceIdentities(entry, real), []);
  // 也不能把带数字的真名字当成行指针。
  const modelled = rows.map((record, index) => ({
    ...record,
    id: `BenQ MA${270 + index}U`,
    source: { file: 'inventory/BenQ.csv', row: index + 2 },
  }));
  assert.deepEqual(sourceReferenceIdentities(entry, modelled), []);
});

test('the fallback only fires where the identity column actually repeats', () => {
  // 这是 `fixtureRecords` 的既有约定，也是上面那批行为什么全部落到 id 上的原因。
  const seeded = fixtureRecords(entry, rows);
  assert.deepEqual(seeded.map(record => record.设备类型), rows.map(record => record.id));
  const distinct = rows.map((record, index) => ({
    ...record,
    data: { ...record.data, 设备类型: `类型${index}` },
  }));
  assert.deepEqual(fixtureRecords(entry, distinct).map(record => record.设备类型),
    distinct.map(record => record.data.设备类型), '不重复的身份列要原样留住');
});

test('the refusal says both names: the one on every surface, and the one inside', () => {
  // 收到的原话：「按理你应该显示点击链接跳转进去的内容啊」。两个名字并排，才认得出是什么毛病。
  const records = fixtureRecords(entry, rows);
  const said = sourceReferenceProblem(entry, records, sourceReferenceIdentities(entry, rows));
  assert.match(said, /"computer monitor inventory 第1行"/u, '没说列表上印的是什么');
  assert.match(said, /"BenQ MA270U"/u, '没说点进去写的是什么');
  assert.match(said, /one record, two names/u);
  // 而且要点名那一列，而不是只说「加宽 identityColumns」。
  assert.match(said, /`设备型号`/u);
  assert.match(said, /Do not synthesize a row-number column/u);
});

test('with no unique column to point at, it says so instead of inventing one', () => {
  // 每一行的每一列都重复：没有「点进去的名字」可说，那句话就不该出现。
  const flat = rows.map((record, index) => ({
    ...record,
    data: { 设备类型: '显示器', 设备型号: '同一型号' },
    id: `computer monitor inventory 第${index + 1}行`,
  }));
  const records = fixtureRecords(entry, flat);
  const said = sourceReferenceProblem(entry, records, sourceReferenceIdentities(entry, flat));
  assert.doesNotMatch(said, /one record, two names/u);
  assert.match(said, /Build `identityColumns` out of values the business has/u);
});

// 拦住只是把「做对」变成作者的一次往返，而同一个仓里今天刚证明过：一道门只要「绕过去」比
// 「照做」便宜，买到的就是绕过去那一版。这批行自己带着答案时，就机械地用它。

test('the one column that reads as a name takes over, instead of the file pointer', () => {
  const repair = identityRepair(entry, rows);
  assert.equal(repair, '设备型号');
  const records = fixtureRecords(entry, rows, repair);
  assert.deepEqual(records.map(record => record.设备类型), rows.map(record => record.data.设备型号));
  // 而且没有一条还叫「表名 + 第N行」。
  assert.ok(!records.some(record => /第\d+行/u.test(String(record.设备类型))));
});

test('a sensitive column is never what a record is called', () => {
  // 邮箱带字母、每行不同，光看形状它和型号一样够格 —— 分开它们的只有 `sensitive` 这个标记。
  const withEmail = rows.map((record, index) => ({
    ...record,
    data: { ...record.data, 邮箱: `owner${index}@pioneer.test` },
  }));
  assert.equal(identityRepair(entry, withEmail, new Set(['邮箱'])), '设备型号');
  // 不标 sensitive 的话就是两个候选，哪一列是名字属于业务判断 —— 退回拒绝。
  assert.equal(identityRepair(entry, withEmail), null);
  // 而纯数字的手机号根本不用靠这个标记：它先被「度量不是名字」那一条挡掉。
  const withPhone = rows.map((record, index) => ({
    ...record,
    data: { ...record.data, 手机号: `1380000000${index}` },
  }));
  assert.equal(identityRepair(entry, withPhone), '设备型号');
});

test('a measure is not a name: a column of bare numbers does not qualify', () => {
  const numeric = rows.map((record, index) => ({
    ...record,
    data: { 设备类型: record.data.设备类型, 库存数量: String(index + 1) },
  }));
  assert.equal(identityRepair(entry, numeric), null, '数量每行不同，但它是度量不是名字');
});

test('a column with a hole in it does not qualify either', () => {
  const holed = rows.map((record, index) => ({
    ...record,
    data: { ...record.data, 设备型号: index === 0 ? '' : record.data.设备型号 },
  }));
  assert.equal(identityRepair(entry, holed), null, '有一行没值，就不是每条记录都有的名字');
});

test('with nothing to repair with, the pointer still stands and is still refused', () => {
  const flat = rows.map((record, index) => ({
    ...record,
    data: { 设备类型: '显示器', 设备型号: '同一型号' },
    id: `computer monitor inventory 第${index + 1}行`,
  }));
  assert.equal(identityRepair(entry, flat), null);
  const records = fixtureRecords(entry, flat, identityRepair(entry, flat));
  assert.deepEqual(records.map(record => record.设备类型), flat.map(record => record.id));
  assert.equal(sourceReferenceIdentities(entry, flat).length, flat.length);
});

// 两个整合缺陷，单测一个都看不见，驱动真的导入阶段第一下就都出来了：
//   * 修复接在 `applyIngest` 上，而 dry-run 闸门跑在它前面、自己调 `fixtureRecords` ——
//     身份列重复的行在那里就被判成「重复值」拦掉，修复一次都没轮到；
//   * `byPath` 住在 `dryRunProblems` 里，照抄到 `applyIngest` 就是一句 `ReferenceError`，
//     而且只在真有行落到顶替上时才抛。
test('both gates hand fixtureRecords the same repair', async () => {
  const source = await readFile(
    path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'scripts/ingest.mjs'),
    'utf8',
  );
  const calls = source.split('\n')
    .filter(line => line.includes('fixtureRecords(entry, rows') && !line.includes('export function'));
  assert.equal(calls.length, 2, '两处调用：dry-run 一处，apply 一处');
  for (const line of calls) {
    assert.match(line, /identityRepair|repairColumn/u,
      '有一处没传顶替列 —— 那一处会用 mapped identity 判，等于修复没接上');
  }
  // 敏感列的口径也必须是同一个函数，不是两处各写一遍。
  assert.equal((source.match(/sensitiveColumns\(/gu) ?? []).length, 3,
    '一处定义 + 两处调用；数目变了就是有人又抄了一份');
});

// 同一份档案的下一轮，用新包跑的：这次的逃法是往每个 CSV 里合成一列
// `MONTHLYEXPENSE2025-0001` —— 文件名去掉连字符、转大写、缀一个序号。读起来像业务编号，
// 于是 `startsWith(stem)` 不成立，24 个 CSV 的记录在首页上全叫这个。
test('a file name in disguise is still a file name', () => {
  const entry = { entity: 'MonthlyExpense', identityField: 'recordIdentity' };
  const rows = [1, 2, 3].map(index => ({
    id: `MONTHLYEXPENSE2025-000${index}`,
    data: { recordIdentity: '重复' },
    source: { file: 'monthly-expense-2025.csv', row: index + 1 },
  }));
  assert.equal(sourceReferenceIdentities(entry, rows).length, 3);
  // 另一个文件，同样的拼法。
  const other = rows.map((record, index) => ({
    ...record,
    id: `BEVERAGESTATISTICS-000${index + 1}`,
    source: { file: 'beverage-statistics.csv', row: index + 2 },
  }));
  assert.equal(sourceReferenceIdentities(entry, other).length, 3);
  // 真业务编号不受牵连：词干不是文件名。
  const real = rows.map((record, index) => ({ ...record, id: `INV-2025-000${index + 1}` }));
  assert.deepEqual(sourceReferenceIdentities(entry, real), []);
});

// `primaryFieldRepeats` 编译成计划里的 `identityRepeats`，而在这次修复之前，
// **只有** `validateFixturePlan` 读它 —— 导入这一侧三个函数都不认识，于是声明了
// 「同一箱水每月都买」的实体照样被顶替、再被拒，声明等于没写。
test('an entity whose identity the business repeats keeps its own value on import', () => {
  const entry = { entity: 'ExpenseRecord', identityField: 'name', identityRepeats: true };
  const rows = ['农夫山泉19L桶装水', '农夫山泉19L桶装水', '维他柠檬茶'].map((name, index) => ({
    id: `beverages.csv · ${index + 1}`,
    data: { name, month: `2025-${index + 1}` },
    source: { file: 'beverages.csv', row: index + 2 },
  }));
  assert.deepEqual(fixtureRecords(entry, rows).map(record => record.name),
    rows.map(record => record.data.name), '重复的名字要留住，不能换成来源指针');
  assert.deepEqual(sourceReferenceIdentities(entry, rows), [], '没有行落到顶替上，就没有指针可报');
  const duplicates = planProblems(entry, { fields: [{ name: 'name' }, { name: 'month' }] },
    fixtureRecords(entry, rows)).filter(problem => problem.includes('repeat'));
  assert.deepEqual(duplicates, [], '计划校验免除它，这里也必须免除 —— 否则两处对同一份计划判决相反');
});

test('without that declaration the old behaviour is unchanged', () => {
  const entry = { entity: 'ExpenseRecord', identityField: 'name' };
  const rows = ['同一件', '同一件'].map((name, index) => ({
    id: `beverages.csv · ${index + 1}`,
    data: { name },
    source: { file: 'beverages.csv', row: index + 2 },
  }));
  assert.deepEqual(fixtureRecords(entry, rows).map(record => record.name), rows.map(record => record.id));
});
