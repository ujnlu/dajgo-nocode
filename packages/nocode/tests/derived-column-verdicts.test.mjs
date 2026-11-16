// 派生列是**读时算**的：库里那一格是 null 是设计，屏幕上有值。两道判据都不知道，各自误报
// 一次；这里两条复现 + 两条守门。
//
// 复现来源（诊断轮 R9 的两份 findings）：
//
//   * 内部管理后台：`judge --business` 报
//     `{ rule:"emptyColumns", severity:"major", summary:"17 declared columns are empty on
//     every seeded record" }`，17/17 全是 `derived`（rollup 或 formula），而同一轮的实拍里
//     项目累计花费印着 ¥72,727,272.00、剩余数量印着 9,089、归档版本数印着 1。它是那道门唯一
//     的 major，而它的建议文案会把作者引向给派生列填静态种子值 —— 那才是真缺陷。
//   * 数字纪念馆：`verify` 唯一 fail 是 `fixtures`，
//     `MemorialDeceased | one value copied into two fields — fullName 与 slug 在 6/6 条记录
//     上是同一个字符串`。`slug` 由 pack 的 workflow 声明式派生自 `fullName`
//     （`{{ $record.fullName | slug }}`），而 `slugify()` 刻意不音译 CJK，所以中文人名的派生
//     结果**必然**逐字节等于源列。播种计划一写就撞闸门。
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreBusiness } from '../scripts/lib/business-score.mjs';
import { fixtureQualityProblems } from '../scripts/fixture-quality.mjs';
import {
  derivationOf, derivedColumns, isDerivedColumn, workflowWrittenColumns,
} from '../scripts/lib/derived-columns.mjs';

const NAV_DETAIL = 'admin 4/4，operator 4/4';

// `fixture-integrity.mjs` 逐字印的那句话。判据要从这句话里认出列名，所以形状是契约的一部分。
const emptyColumnNote = (entity, column, label, type) => ({
  entity,
  what: 'column no record fills',
  detail: `\`${column}\` (labelled "${label}", typed \`${type}\`) has no value on any of the `
    + '6 seeded record(s), and `expense-list` declares it as a column — so it renders a heading '
    + 'with an empty cell on every row.',
});

const verdictWith = (notes = []) => ({
  status: 'ok',
  results: [
    { gate: 'typecheck', status: 'pass' },
    { gate: 'build', status: 'pass' },
    { gate: 'navigation-access', status: 'pass', detail: NAV_DETAIL },
    { gate: 'surface-kind', status: 'pass', detail: '请求没有点名任何页面形态' },
    { gate: 'fixtures', status: 'report', notes },
    { gate: 'row-visibility', status: 'pass', detail: '' },
  ],
});

// 那 17 列的形状，逐条照契约抄下来的：一半 rollup、一半 formula，一个普通列都没有。
const DERIVED_CONTRACT = {
  entities: [
    {
      name: 'ExpenseCategory',
      fields: [
        { name: 'name', label: '分类', type: 'text' },
        { name: 'headcountBasis', label: '人数基数', type: 'number' },
        { name: 'categoryTotal', label: '项目累计花费', type: 'currency', derived: true },
        { name: 'perCapitaCost', label: '人均费用', type: 'currency', derived: true },
      ],
    },
    {
      name: 'InventoryCategory',
      fields: [
        { name: 'name', label: '分类', type: 'text' },
        { name: 'remainingStock', label: '剩余数量', type: 'number', derived: true },
      ],
    },
  ],
};

test('读时算出来的列在库里没有值不是「空列」', () => {
  const notes = [
    emptyColumnNote('ExpenseCategory', 'categoryTotal', '项目累计花费', 'currency'),
    emptyColumnNote('ExpenseCategory', 'perCapitaCost', '人均费用', 'currency'),
    emptyColumnNote('InventoryCategory', 'remainingStock', '剩余数量', 'number'),
  ];
  // 三条就过 `emptyColumnMajor` 阈值，也就是那唯一一条 major 的形状。
  const blind = scoreBusiness(verdictWith(notes));
  assert.ok(blind.findings.some(finding => finding.rule === 'emptyColumns'),
    '没有契约可读时，判据只能按笔记数 —— 这是修复前的行为，钉住它以免豁免变成静默 no-op');

  const scored = scoreBusiness(verdictWith(notes), { contract: DERIVED_CONTRACT });
  assert.deepEqual(scored.findings.filter(finding => finding.rule === 'emptyColumns'), [],
    '17/17 全是服务端读时算的列，屏幕上都有值 —— 它们缺席种子是设计');
  assert.equal(scored.score, 100);
  // 报出来而不是悄悄扣掉：读的人要看得见判据看了什么、放过了什么、为什么。
  assert.equal(scored.unscored.derivedColumnsNotSeeded, 3);
});

test('派生列被放过，普通列的空列照样是 major', () => {
  // 守门：判据不许把「派生」读成「这一列不用看」。同一份契约里三个普通列真的空着。
  const contract = {
    entities: [{
      name: 'Department',
      fields: [
        { name: 'name', label: '部门', type: 'text' },
        { name: 'city', label: '城市', type: 'text' },
        { name: 'manager', label: '负责人', type: 'text' },
        { name: 'note', label: '说明', type: 'longText' },
        { name: 'budgetTotal', label: '预算合计', type: 'currency', rollup: { entity: 'Line', aggregate: 'sum' } },
      ],
    }],
  };
  const notes = [
    emptyColumnNote('Department', 'city', '城市', 'text'),
    emptyColumnNote('Department', 'manager', '负责人', 'text'),
    emptyColumnNote('Department', 'note', '说明', 'longText'),
    emptyColumnNote('Department', 'budgetTotal', '预算合计', 'currency'),
  ];
  const scored = scoreBusiness(verdictWith(notes), { contract });
  const finding = scored.findings.find(item => item.rule === 'emptyColumns');
  assert.ok(finding, '三个普通列每行都空，这仍然是一个每行都空的表头');
  assert.equal(finding.severity, 'major');
  assert.equal(finding.empty, 3, '数的是普通列，派生的那一列不在里面');
  assert.equal(scored.unscored.derivedColumnsNotSeeded, 1);
});

// --- 缺陷 B：声明式派生列在 CJK 下必然等于源列 ------------------------------------

const MEMORIAL_FIELDS = new Map([['MemorialDeceased', [
  { name: 'fullName', label: '姓名', type: 'text' },
  // 编译后的契约上，workflow 盖章的那一列带的是 `generatedOnCreate`
  // （`open-shell.mjs` 的 `createGeneratedFields` 从 `workflows[].steps[].values` 读出来）。
  { name: 'slug', label: 'Slug', type: 'text', generatedOnCreate: true },
  { name: 'graveNumber', label: '墓位编号', type: 'text' },
]]]);

const memorialPlan = () => [{
  entity: 'MemorialDeceased',
  mode: 'initial-data',
  identityField: 'fullName',
  records: [
    { fullName: '郑家怡', slug: '郑家怡', graveNumber: 'A-01' },
    { fullName: '李文渊', slug: '李文渊', graveNumber: 'A-02' },
  ],
}];

test('声明式派生列与源列同串不是「一个值被抄进两列」', async () => {
  const { problems } = await fixtureQualityProblems(memorialPlan(), MEMORIAL_FIELDS);
  assert.deepEqual(problems.filter(item => item.what === 'one value copied into two fields'), [],
    'slug 是 fullName 的声明式派生，而 slugify 刻意不音译 CJK —— 中文人名的派生结果必然等于源列');
});

test('两个普通列真的重复时仍然报', async () => {
  // 守门：豁免的是「B 列由 A 列声明式派生」这一对，不是所有相等。
  const fields = new Map([['MemorialDeceased', [
    { name: 'fullName', label: '姓名', type: 'text' },
    { name: 'graveNumber', label: '墓位编号', type: 'text' },
  ]]]);
  const plan = [{
    entity: 'MemorialDeceased',
    mode: 'initial-data',
    identityField: 'fullName',
    records: [
      { fullName: '郑家怡', graveNumber: '郑家怡' },
      { fullName: '李文渊', graveNumber: '李文渊' },
    ],
  }];
  const { problems } = await fixtureQualityProblems(plan, fields);
  const copied = problems.filter(item => item.what === 'one value copied into two fields');
  assert.equal(copied.length, 1, '两个操作员填的列拿到同一个串，仍然是一个业务事实被抄了两遍');
  assert.match(copied[0].detail, /graveNumber/u);
});

// --- 一处定义 --------------------------------------------------------------------

test('「怎么算派生列」在这个包里只有一处定义', () => {
  // 编译后的契约只留下 `derived`；未编译的载荷带着 `rollup`/`formula`/`valueTemplate`；
  // workflow 盖章的那一列在两侧分别是 `generatedOnCreate` 与 `steps[].values`。
  // 一处定义要认得全部五种拼法，否则两道判据早晚会对同一列给出相反的答案。
  assert.equal(derivationOf({ name: 'a', rollup: { entity: 'Line' } }), 'rollup');
  assert.equal(derivationOf({ name: 'b', formula: 'amount - spent' }), 'formula');
  assert.equal(derivationOf({ name: 'c', valueTemplate: '{{ $record.fullName | slug }}' }), 'valueTemplate');
  assert.equal(derivationOf({ name: 'd', derived: true }), 'derived');
  assert.equal(derivationOf({ name: 'e', generatedOnCreate: true }), 'generatedOnCreate');
  assert.equal(derivationOf({ name: 'f', type: 'text' }), null);
  assert.equal(isDerivedColumn({ name: 'g', type: 'number' }), false);

  // 未编译的载荷这一侧：`app.workflows[].steps[].values` 就是那句声明。
  const app = {
    app: {
      entities: [{ name: 'MemorialDeceased', fields: [{ name: 'fullName' }, { name: 'slug' }] }],
      workflows: [{
        trigger: { type: 'record_created', entity: 'MemorialDeceased' },
        steps: [{ type: 'update_record', values: { slug: '{{ $record.fullName | slug }}' } }],
      }],
    },
  };
  assert.deepEqual([...workflowWrittenColumns(app.app).get('MemorialDeceased')], ['slug']);
  const columns = derivedColumns(app);
  assert.equal(columns.get('MemorialDeceased').get('slug'), 'workflowStep');
  assert.equal(columns.get('MemorialDeceased').has('fullName'), false);

  // 关掉的 workflow 不写任何列 —— 它不执行。
  const off = { ...app.app, workflows: [{ ...app.app.workflows[0], enabled: false }] };
  assert.equal(workflowWrittenColumns(off).size, 0);
});
