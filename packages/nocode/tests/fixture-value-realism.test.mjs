// 造数的值「形状对、语义假」—— 五种表现,一个病根。
//
// 类型侧每一道门都是绿的:数是数、列不空、每行都不一样、没有重复。而值本身违反的是**产品自己
// 已经声明过的约束** —— 表单标签写着「留空按到期日」而种子硬塞了一个斜坡;契约的
// `record-invariants` 写着「已付不得超过总额」而种子播出一批注定被自己拒绝的行;一个声明了
// `min: 0, max: 1000000` 的列被当成刻度走了 90909 的等差。
//
// 五条各自的出处(诊断轮实测):
//
// U12 `sortRank` 被播成 12,22,…102,与 `cadence` 无关,却是 `bills-by-due-order` 的主排序键。
//     那个字段的标签自己写着`月度排序位次（Evry 2nd.Wed 置前,留空按到期日）` —— **留空即得
//     PRD 顺序**,而造数在做额外的功去得到一个错答案。
// U22 主字段落成 `initial-product-1` / `initial-product-2` 这种 id 串,按名称检索 0 条。
// U23 种子 `paidTotal 2830 / totalAmount 1200`、`6110/4470` —— 多数单被支付守恒挡住不可编辑。
// U27 默认造数公差 454 / 90909 / 9090909,量级荒谬(4,995 人、单笔 ¥9,090,909)。后果不是
//     「不好看」,是让 `--review` 从可选优化变成必需步骤。
// U31 四个评测账号共用一个 PIN,审计留痕 12/12 全是同一串遮罩。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';
import {
  blankByDeclaredDefault, conservationCeilings, evalAccessPins, identityFor, numericScale,
  valueForField,
} from '../scripts/fixtures.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const invariants = await import(pathToFileURL(path.join(DOMAIN, 'record-invariants.ts')).href);

const seed = (field, count = 6, slot = 0) => Array.from(
  { length: count },
  (_, index) => valueForField(field, index, true, new Map(), '记录', slot),
);

// ---------------------------------------------------------------------------------------
// U12 —— 声明里说了「留空」有默认语义的列,造数硬塞值反而是错的。

// 实测那个字段,逐字。括号里的后半句是产品自己写下来的默认语义。
const SORT_RANK = {
  name: 'sortRank',
  type: 'number',
  label: '月度排序位次（Evry 2nd.Wed 置前，留空按到期日）',
};

test('U12 标签声明了留空的默认语义,这一列就该留空 —— 不是播一条斜坡', () => {
  assert.equal(
    blankByDeclaredDefault(SORT_RANK), true,
    '「留空按到期日」是产品自己写下的默认语义,判据要从标签读得出来',
  );
  assert.deepEqual(
    seed(SORT_RANK), [undefined, undefined, undefined, undefined, undefined, undefined],
    '从前是 10,20,30…(交付实测 12,22,…102),而它是某视图的主排序键',
  );
});

test('U12 留空之后,排序落到宣告的那条回退键 —— 顺序等于按到期日', () => {
  // `bills-by-due-order` 的 `sort` 是 `[sortRank asc, dueDay asc, name asc]`。造数把
  // sortRank 填满时它支配一切,复现的是插入顺序;留空时才轮到 dueDay。
  const bills = [
    { name: '房租', dueDay: 5 },
    { name: '网络费', dueDay: 2 },
    { name: '保险费', dueDay: 20 },
  ].map((bill, index) => ({ ...bill, sortRank: valueForField(SORT_RANK, index, true, new Map(), bill.name, 0) }));
  const key = value => (value === undefined || value === null ? Number.POSITIVE_INFINITY : value);
  const ordered = [...bills].sort(
    (a, b) => key(a.sortRank) - key(b.sortRank) || a.dueDay - b.dueDay || a.name.localeCompare(b.name),
  );
  assert.deepEqual(
    ordered.map(bill => bill.name), ['网络费', '房租', '保险费'],
    '留空时顺序必须等于按到期日:网络费(2) → 房租(5) → 保险费(20)',
  );
});

test('U12 没有宣告默认语义的列照旧有值 —— 这不是把所有数字列关掉', () => {
  const ordinary = { name: 'sortRank', type: 'number', label: '排序位次' };
  assert.equal(blankByDeclaredDefault(ordinary), false);
  assert.ok(seed(ordinary, 3).every(value => typeof value === 'number'));
  // 必填的列即使宣告了留空语义也得有值 —— 那条声明和这条声明冲突时,`required` 更硬。
  assert.equal(blankByDeclaredDefault({ ...SORT_RANK, required: true }), false);
});

test('U12 判据不认字段名,只认声明 —— 换个字段名同一句话仍然成立', () => {
  // 硬约束:不得写字段名白名单。同一句默认语义挂在任何名字上都要读得出来。
  assert.equal(blankByDeclaredDefault({ ...SORT_RANK, name: 'zzz' }), true);
  assert.equal(
    blankByDeclaredDefault({ name: 'sortRank', type: 'number', label: 'Monthly rank (leave blank to sort by due date)' }),
    true,
    '英文写法同理',
  );
});

// ---------------------------------------------------------------------------------------
// U22 —— 主字段落成 id 串,按名称检索 0 条。

test('U22 主字段不得落成 id 串 —— `initial-product-1` 检索不到任何东西', () => {
  const value = identityFor('产品', 0, true, 'zh', { name: 'productName', label: '商品名称', type: 'text' }, 'Product');
  assert.ok(typeof value === 'string' && value.trim() !== '');
  assert.doesNotMatch(
    value, /^initial-/u,
    '交付实测:`initial-product-1` / `initial-product-2`,按名称检索 0 条',
  );
  assert.doesNotMatch(value, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/u, 'kebab 形的 id 串不是一个商品名');
});

// ---------------------------------------------------------------------------------------
// U23 —— 金额列不满足契约自己声明的守恒不变量。

// 实测那条规则的形状,和 `record-invariants.ts` 读的是同一种写法。
const CONSERVATION = {
  entity: 'Sale',
  type: 'validation',
  effect: { refuse: 'record.paidTotal > record.totalAmount', message: '已付金额不得超过总额' },
};

const SALE_FIELDS = [
  { name: 'totalAmount', type: 'currency', label: '总额' },
  { name: 'paidTotal', type: 'currency', label: '已付金额' },
];

test('U23 契约声明了守恒,种子行必须全部满足它', () => {
  const ceilings = conservationCeilings(SALE_FIELDS, [CONSERVATION]);
  assert.equal(
    ceilings.get('paidTotal'), 'totalAmount',
    '`record.paidTotal > record.totalAmount` 说的就是 paidTotal 的上限是 totalAmount',
  );
  const plan = { policies: [{ kind: 'rule', definition: CONSERVATION }] };
  const entity = { name: 'Sale', fields: SALE_FIELDS };
  for (let index = 0; index < 8; index += 1) {
    const record = {};
    for (const [slot, field] of SALE_FIELDS.entries()) {
      const ceiling = ceilings.get(field.name);
      record[field.name] = valueForField(
        { ...field, ...(ceiling ? { conservationCeiling: ceiling } : {}) },
        index, true, new Map(), '销售单', slot,
      );
    }
    assert.equal(
      invariants.recordInvariantProblem(plan, entity, record), null,
      `第 ${index} 行违反了契约自己的不变量:${JSON.stringify(record)}`,
    );
  }
});

test('U23 `&&` 写法也读得出来 —— 那套机制本来就支持合取', () => {
  const conjunction = {
    entity: 'Sale',
    type: 'validation',
    effect: { refuse: 'record.paidTotal > record.totalAmount && record.paidTotal > 0' },
  };
  assert.equal(conservationCeilings(SALE_FIELDS, [conjunction]).get('paidTotal'), 'totalAmount');
});

test('U23 反向写法不当成上限 —— 读错方向比读不出来更糟', () => {
  const reversed = {
    entity: 'Sale',
    type: 'validation',
    effect: { refuse: 'record.totalAmount < record.paidTotal' },
  };
  // 同一句话的另一种写法,说的仍然是 paidTotal ≤ totalAmount。
  assert.equal(conservationCeilings(SALE_FIELDS, [reversed]).get('paidTotal'), 'totalAmount');
  // 而 `>=` 说的是「不得达到」,不是「不得超过」—— 上限要严格小于,不能贴等号。
  const strict = {
    entity: 'Sale',
    type: 'validation',
    effect: { refuse: 'record.paidTotal >= record.totalAmount' },
  };
  assert.equal(conservationCeilings(SALE_FIELDS, [strict]).get('paidTotal'), 'totalAmount');
});

// ---------------------------------------------------------------------------------------
// U27 —— 等差斜坡本身是个信号,量级要贴合列的语义。

test('U27 一个界不是一个刻度 —— 声明的上界不该变成公差', () => {
  // 实测三条:公差 455 / 90909 / 9090909,而它们正好是 span/11。
  for (const [min, max] of [[0, 5000], [0, 1000000], [0, 100000000]]) {
    const scale = numericScale({ type: 'number', name: 'headcount', label: '在职人数', min, max });
    assert.ok(scale, 'a declared bound is still read');
    // 读的是 `unit`(相邻两格差多少**值**),不是 `step`(格号上走几格)——「界不是刻度」
    // 说的是前者。`step` 只管让同一行的两列落在不同格上,是个无量纲的数。
    assert.ok(
      scale.unit <= Math.max(1, Math.round((max - min) / 100)),
      `公差 ${scale.unit} 仍然是把界当刻度走:${min}-${max}`,
    );
  }
});

test('U27 声明了大上界的人数列,量级要读得像人数', () => {
  const headcount = { name: 'headcount', type: 'number', label: '在职人数', min: 0, max: 5000 };
  const values = seed(headcount, 8);
  assert.ok(values.every(value => Number.isInteger(value) && value > 0));
  // 4,995 人是「贴着上限」而不是「一个真实的在职人数」。等差斜坡把每一行都推到荒谬量级。
  assert.ok(
    values.filter(value => value > 1000).length <= 1,
    `从前是 455,910,1365,1820,2275,2730,3185,3640 —— 得到的是 ${values.join(',')}`,
  );
});

test('U27 每批里稳定地有一条贴近上限 —— 不是随机,随机会让缺陷时隐时现', () => {
  const amount = { name: 'amount', type: 'currency', label: '金额', min: 0, max: 1000000 };
  const first = seed(amount, 8);
  const again = seed(amount, 8);
  assert.deepEqual(first, again, '同一份声明必须播出同一批值');
  const ceiling = Math.max(...first);
  assert.ok(
    ceiling >= 1000000 * 0.6 && ceiling <= 1000000,
    `每批要有一条贴近上限的值,判据才看得见「上限附近」这一类缺陷:${first.join(',')}`,
  );
  assert.equal(
    first.filter(value => value >= 1000000 * 0.6).length, 1,
    '贴近上限的**只有一条** —— 整批都贴上限就是从前那种荒谬量级',
  );
});

test('U27 窄刻度照旧走遍全刻度 —— 这条修法不碰 1-5 星、0-100%', () => {
  assert.deepEqual(
    numericScale({ type: 'number', label: '评分（1-5 星）' }),
    { min: 1, max: 5, unit: 1, rungs: 5, step: 7 },
  );
  const rating = { name: 'stars', type: 'number', label: '评分（1-5 星）' };
  assert.ok(seed(rating, 6).every(value => value >= 1 && value <= 5));
});

// ---------------------------------------------------------------------------------------
// U31 —— 四个评测账号共用一个 PIN。

test('U31 每个评测账号一个自己的 PIN —— 12/12 条留痕不该是同一串遮罩', () => {
  // `evalAccess.pinHash` 是一个标量,一份契约一个 PIN,所以四个账号必然同一串。判据要能
  // 从账号本身派生出**互不相同**的四位数,而且是稳定的(同一个账号每次同一个 PIN)。
  const { evalAccessPins: pinsOf } = { evalAccessPins };
  const accounts = ['owner@example.test', 'admin@example.test', 'doctor@example.test', 'tech@example.test'];
  const pins = pinsOf(accounts);
  assert.equal(new Set(accounts.map(account => pins.get(account))).size, accounts.length,
    '四个账号必须拿到四个不同的 PIN,否则审计留痕分不出是谁');
  for (const account of accounts) {
    assert.match(String(pins.get(account)), /^\d{4}$/u, 'PIN 是四位数字');
  }
  assert.deepEqual([...pinsOf(accounts)], [...pins], '同一份账号表必须给同一批 PIN');
});
