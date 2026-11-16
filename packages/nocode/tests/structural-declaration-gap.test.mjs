// 结构上蕴含、声明里没有的那几样能力。
//
// R13 的 A/B 双跑量出这条断口:五道题里四道的授权 pack 各只带 **1 个或 2 个**声明键
// (`category|colorField|compactFields|formula|rollup|lookupField`),而 61 个字段的那道题
// 只带 1 个。R12-B 在 416 个出厂 pack 上量到同一件事:360 对「子实体持有指向父的关系 +
// 自带金额列」的结构分布在 142 个 pack 里,只有 6 个 pack 在父上声明了合计。
// 结构遍地都是,声明没人写 —— 而每一个没写的地方,渲染器都退回一个猜测器。
//
// 这份测试钉住两件事:判据在真实语料上出声,以及判据**只读结构**。第二件是这一轮的全部纪律:
// 仓库里已经有 11 个读字段名的猜测器,这里不能长出第 12 个。
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { globSync } from 'node:fs';

import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import {
  declarationGaps, relationEdges,
} from '../scripts/lib/structural-declaration.mjs';

const CODE = 'NOCODE_DECLARATION_STRUCTURAL_GAP';

const fired = async payload =>
  (await derivePrecheck('/nonexistent-root', JSON.stringify(payload)))
    .find(entry => entry.code === CODE) ?? null;

// R13 冻结的那道题:61 个字段、1 个声明键。只在盘上还有的时候跑 —— 语料是证据,不是依赖。
const AUTHORED = '/tmp/r13-B-light-web-b-plus-c-03/local-packs/tob/memorial-digital/app-definition.json';

test('R13 那份 61 字段 1 声明的授权域:门要逐条说出缺了什么', async t => {
  if (!existsSync(AUTHORED)) return t.skip(`语料不在盘上: ${AUTHORED}`);
  const document = JSON.parse(readFileSync(AUTHORED, 'utf8'));
  const payload = document.app ?? document;
  const finding = await fired(payload);

  assert.ok(finding, '这份 payload 结构上蕴含合计与时长派生列,门必须出声');
  // 子实体带四个 `number` 列并指向父,而父上一条 `rollup` 都没有 —— 父少一个合计。
  const rollup = finding.gaps.filter(gap => gap.declaration === 'rollup');
  assert.ok(rollup.length >= 1, `缺 rollup 的父实体要点名,实际 ${JSON.stringify(finding.gaps)}`);
  // 同一实体上两个 `date`,没有任何 `formula` 用到它们 —— 可能少一条工期。
  const formula = finding.gaps.filter(gap => gap.declaration === 'formula');
  assert.ok(formula.length >= 1, '一对日期列没有派生列要点名');
  // 报的是**哪个实体的哪个键**,不是一句「有缺陷」:读的人要能直接动手。
  for (const gap of finding.gaps) {
    assert.ok(gap.entity, '每条都要说是哪个实体');
    assert.ok(gap.declaration, '每条都要说缺哪个声明键');
    assert.ok(gap.because, '每条都要说结构上凭什么这么判');
  }
  assert.equal(finding.severity, 'warn');
});

test('顶层 relationships 与字段上的 relationEntity 是同一张关系图', () => {
  // 授权域两种写法都用:R13 那五份 pack 走顶层 `relationships`,416 个出厂 pack 走字段上的
  // `relationEntity`。只认一种就等于在一半语料上瞎。
  const viaField = relationEdges({
    entities: [
      { name: 'Child', fields: [{ name: 'parent', type: 'relation', relationEntity: 'Parent' }] },
      { name: 'Parent', fields: [] },
    ],
  });
  assert.deepEqual(viaField, [{ child: 'Child', via: 'parent', parent: 'Parent' }]);

  const viaTop = relationEdges({
    entities: [{ name: 'Child', fields: [] }, { name: 'Parent', fields: [] }],
    relationships: [
      { sourceEntity: 'Child', sourceField: 'parent', targetEntity: 'Parent', type: 'relation' },
    ],
  });
  assert.deepEqual(viaTop, [{ child: 'Child', via: 'parent', parent: 'Parent' }]);
});

test('父上已经声明了指向这条边的 rollup,就不再催', () => {
  const gaps = declarationGaps({
    entities: [
      {
        name: 'Line',
        fields: [
          { name: 'order', type: 'relation', relationEntity: 'Order' },
          { name: 'amount', type: 'currency' },
        ],
      },
      {
        name: 'Order',
        fields: [{ name: 'total', type: 'currency', rollup: { entity: 'Line', via: 'order' } }],
      },
    ],
  });
  assert.equal(gaps.filter(gap => gap.declaration === 'rollup').length, 0);
});

test('父上的 rollup 指向另一条边时,这条边照旧算缺', () => {
  // 「这个 pack 声明过 rollup」和「这条边上声明过 rollup」是两个问题。按边问,不按 pack 问 ——
  // R9 那次丢掉一个 major 正是因为一道门按契约整体问了一个本该按实体问的问题。
  const gaps = declarationGaps({
    entities: [
      {
        name: 'Line',
        fields: [
          { name: 'order', type: 'relation', relationEntity: 'Order' },
          { name: 'amount', type: 'currency' },
        ],
      },
      {
        name: 'Payment',
        fields: [
          { name: 'order', type: 'relation', relationEntity: 'Order' },
          { name: 'paid', type: 'currency' },
        ],
      },
      {
        name: 'Order',
        fields: [{ name: 'total', type: 'currency', rollup: { entity: 'Line', via: 'order' } }],
      },
    ],
  });
  const rollup = gaps.filter(gap => gap.declaration === 'rollup');
  assert.equal(rollup.length, 1, 'Payment 那条边仍然缺合计');
  assert.equal(rollup[0].from, 'Payment');
});

test('子实体没有数值列时,一条关系边不蕴含任何合计', () => {
  const gaps = declarationGaps({
    entities: [
      {
        name: 'Note',
        fields: [
          { name: 'subject', type: 'relation', relationEntity: 'Topic' },
          { name: 'body', type: 'longText' },
        ],
      },
      { name: 'Topic', fields: [{ name: 'title', type: 'text' }] },
    ],
  });
  assert.equal(gaps.filter(gap => gap.declaration === 'rollup').length, 0);
});

test('一个 date 不成一对,不报工期', () => {
  const gaps = declarationGaps({
    entities: [{ name: 'E', fields: [{ name: 'a', type: 'date' }, { name: 'b', type: 'text' }] }],
  });
  assert.equal(gaps.filter(gap => gap.declaration === 'formula').length, 0);
});

test('实体上已有任何 formula,就不再催这一对日期', () => {
  const gaps = declarationGaps({
    entities: [{
      name: 'E',
      fields: [
        { name: 'a', type: 'date' },
        { name: 'b', type: 'date' },
        { name: 'span', type: 'number', formula: 'b - a' },
      ],
    }],
  });
  assert.equal(gaps.filter(gap => gap.declaration === 'formula').length, 0);
});

test('带 transitions 的枚举列,选项不带 category 时报极性未声明', () => {
  // 门槛取「声明了 transitions」而不是「有 options」:一条带状态机的列是作者亲手说过它有生命
  // 周期的,那么它的每个取值落在生命周期的哪一头也只有作者知道。416 个 pack 上带 options 的列
  // 有 2486 个,带 transitions 又不带 category 的只有 16 个 —— 后者才是门,前者是整个语料。
  const gaps = declarationGaps({
    entities: [{
      name: 'E',
      fields: [{
        name: 's',
        type: 'status',
        options: [{ value: 'x' }, { value: 'y' }],
        transitions: [{ from: 'x', to: 'y' }],
      }],
    }],
  });
  const category = gaps.filter(gap => gap.declaration === 'category');
  assert.equal(category.length, 1);
  assert.equal(category[0].field, 's');
});

test('只有 options、没有 transitions 的列不出声', () => {
  const gaps = declarationGaps({
    entities: [{
      name: 'E',
      fields: [{ name: 's', type: 'select', options: [{ value: 'x' }, { value: 'y' }] }],
    }],
  });
  assert.equal(gaps.filter(gap => gap.declaration === 'category').length, 0);
});

test('看板按某列分组、该列既无 category 又无 colorField 时报取色未声明', () => {
  const gaps = declarationGaps({
    entities: [{
      name: 'E',
      fields: [{ name: 's', type: 'status', options: [{ value: 'x' }, { value: 'y' }] }],
    }],
    views: [{ id: 'v', type: 'KanbanBoard', entity: 'E', stateField: 's' }],
  });
  const color = gaps.filter(gap => gap.declaration === 'colorField');
  assert.equal(color.length, 1);
  assert.equal(color[0].view, 'v');
});

test('分组列的选项自带 category 时,列头取色已经有依据', () => {
  // `category` 本身就够渲染器取色,所以再要一个 `colorField` 是重复声明。这条门槛让两个键
  // 里补任意一个都算答过 —— 一道催两遍同一件事的门是噪声。
  const gaps = declarationGaps({
    entities: [{
      name: 'E',
      fields: [{
        name: 's',
        type: 'status',
        options: [{ value: 'x', category: 'positive' }, { value: 'y', category: 'negative' }],
      }],
    }],
    views: [{ id: 'v', type: 'KanbanBoard', entity: 'E', stateField: 's' }],
  });
  assert.equal(gaps.filter(gap => gap.declaration === 'colorField').length, 0);
});

// ── 判据只读结构 ────────────────────────────────────────────────────────────────
//
// R12-D 的先例:断言模块源文不含中文业务词、不做 name 字面比较、不对 `field.name` 做
// 正则或子串匹配。这几条是这一轮的红线,所以它们是断言,不是注释。
const SOURCE = readFileSync(
  new URL('../scripts/lib/structural-declaration.mjs', import.meta.url), 'utf8');

// 注释里会出现中文(整个仓库都这么写),所以只查**代码**:逐行去掉 `//` 之后的部分。
const CODE_ONLY = SOURCE
  .split('\n')
  .map(line => line.replace(/\/\/.*$/u, ''))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//gu, '');

test('判据里没有业务词表 —— 一个中文词都没有', () => {
  assert.doesNotMatch(CODE_ONLY, /[\u4e00-\u9fff]/u,
    '代码里出现中文就说明它在认业务词,而不是在读结构');
});

test('判据里没有金额类英文词表', () => {
  // 这一条是任务书逐字点名的那种走法。写下它们中的任何一个,判据就从结构退回猜词。
  for (const word of [
    'amount', 'total', 'sum', 'price', 'cost', 'fee', 'qty', 'quantity', 'count',
    'start', 'end', 'begin', 'finish', 'due', 'status', 'state', 'stage', 'name', 'title',
  ]) {
    assert.doesNotMatch(CODE_ONLY, new RegExp(`['\`"/]\\b${word}\\b`, 'iu'),
      `判据里出现了字段名词表: ${word}`);
  }
});

test('判据从不拿 field.name / entity.name 的字面值做匹配', () => {
  // `name` 只许当**标识**用(报出来给人看、跟 `rollup.via` 这类声明里的引用对齐),
  // 不许当**证据**用。所以:没有对 name 的正则,没有 includes/startsWith/endsWith,
  // 没有 toLowerCase 之后的比较。
  assert.doesNotMatch(CODE_ONLY, /\.name\s*\)?\s*\.(?:includes|startsWith|endsWith|match|search)\b/u);
  assert.doesNotMatch(CODE_ONLY, /\btest\(\s*\w*\.?name/u);
  assert.doesNotMatch(CODE_ONLY, /\.name\s*\)?\s*\.toLowerCase\(\)/u);
  assert.doesNotMatch(CODE_ONLY, /\blabel\b\s*\)?\s*\.(?:includes|match|test|toLowerCase)/u);
});

test('字段名换成随机串,判出来的结果一模一样', () => {
  // 上面三条查的是源文,这一条查的是行为 —— 源文可以绕过,行为不能。
  // 同一份结构,把每个字段名、实体名、标签都换成无意义的串,报出来的必须逐位相同。
  const domain = {
    entities: [
      {
        name: 'Invoice',
        label: '发票',
        fields: [
          { name: 'customer', label: '客户', type: 'relation', relationEntity: 'Customer' },
          { name: 'amount', label: '金额', type: 'currency' },
          { name: 'issuedOn', label: '开票日', type: 'date' },
          { name: 'paidOn', label: '付款日', type: 'date' },
        ],
      },
      { name: 'Customer', label: '客户', fields: [{ name: 'title', label: '名称', type: 'text' }] },
    ],
  };
  // 只换名字,不换任何一个 `type` / `options` / `relationEntity` 的**指向关系**。
  const rename = new Map([
    ['Invoice', 'q7x'], ['Customer', 'z1k'], ['customer', 'f0a'],
    ['amount', 'f0b'], ['issuedOn', 'f0c'], ['paidOn', 'f0d'], ['title', 'f0e'],
  ]);
  const swap = value => rename.get(value) ?? value;
  const scrambled = {
    entities: domain.entities.map(entity => ({
      name: swap(entity.name),
      label: 'aaa',
      fields: entity.fields.map(field => ({
        ...field,
        name: swap(field.name),
        label: 'bbb',
        ...(field.relationEntity ? { relationEntity: swap(field.relationEntity) } : {}),
      })),
    })),
  };
  const shape = gaps => gaps
    .map(gap => `${gap.declaration}:${gap.because}`)
    .sort();
  assert.deepEqual(shape(declarationGaps(scrambled)), shape(declarationGaps(domain)),
    '换掉名字后结论变了,说明判据在读名字');
  assert.ok(declarationGaps(domain).length > 0, '这份结构本来就该报,否则上面比的是两个空集');
});

test('一份什么结构都没有的 payload 不出声', async () => {
  assert.equal(await fired({ entities: [{ name: 'E', fields: [{ name: 'a', type: 'text' }] }] }), null);
});
