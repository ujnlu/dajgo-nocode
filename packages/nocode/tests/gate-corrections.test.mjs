// 两道门的修正,加一类没人管的作者笔误。
//
// 这份测试钉住三件互相独立的事,而三件事共一个主题:**一道门说错话的代价,和它说对话的
// 价值一样大**。
//
// ## 一、数值范围 `where` 的假警报(修的是一条会拦住正确声明的话)
//
// R15 Lane D 用真 Chromium 证过:四条明细 8000/1200/6000/900,`rollup.where {field:'amount',
// gte:5000}` 渲染成 `2`。声明是对的,像素是对的,而 `derive` 的 `integrityByDeclaration` 说它
// 「既没有 `notIn` 也没有 `equals`,读出来是不过滤」。
//
// 判据的来处是运行时那一份,不是印象:`rollup-fields.ts` 的 `rollupWhere` 逐个读
// `gt`/`gte`/`lt`/`lte`(有限数才算)、`in`(非空数组才算)、`notIn`、`equals`,最后一行是
// `Object.keys(clause).length > 1` —— 一个字段名加**零个**判据才是「什么也没说」。所以
// 「读出来是不过滤」这句话只对 `{field}` 单独出现时成立,而假警报把它说给了五种判据里的三种。
//
// 假阴性同样要钉住:`gte: NaN` 和 `in: []` 在运行时是**被丢掉的**(`NaN` 比大小恒为 false,
// 会让整列静默变 0;`in: []` 不可能是作者想说的「这个合计恒为 0」),所以它们必须照旧报出来。
// 一道门把真的漏报和把假的报出来,是同一个缺陷的两面。
//
// ## 二、歧义页面升成 gate 级阻塞(补的是一道本该拒绝的门)
//
// R15 Lane C 实测:一个页面有多个候选实体时,六条只读结构的 tie-breaker(也带金额列 /
// 没有状态机 / 日期列最多 / 关系入度最高 / 关系出度最高 / 声明顺序第一)**没一条过 50%**
// (最高 47.6%)。结构本身答不了这个问题。
//
// 而答错的代价不是一个空页面:一个日历绑到 `交易` 而不是 `计划账单`,渲染出来是一整个填满的、
// 完全像样的月历,静默地关于错的记录 —— 没有任何一道门看得见,读的人也分不出来。所以一个
// 40% 准确的绑定**严格坏于**这个洞,而这个洞必须回到撰写轮。
//
// 判据不重写:`entityForDeclaredKind` 从 `prd-draft.mjs` 导进来。同一个谓词第二份实现会在
// 「`dateRange` 算不算日期」这种事上分岔,而这个仓库已经为「同一件事两份表达」翻过四次船。
//
// ## 三、结构上可判的作者笔误(报成 finding,不拒绝)
//
// R15 Lane E 报了两类没人管的:16 个选项在转移图里是孤立点(既进不去也出不来)、3 个转移
// 引用了不存在的状态(笔误)。两类都只读结构 —— 选项集合与转移端点的**集合差**,一个字段名
// 都不读。
import test from 'node:test';
import assert from 'node:assert/strict';

import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const findingsFor = (payload, options) =>
  derivePrecheck('/nonexistent-root', JSON.stringify(payload), options);

const findingFor = async (payload, code, options) =>
  (await findingsFor(payload, options)).find(entry => entry.code === code) ?? null;

// ── 一、数值范围 `where` 的假警报 ───────────────────────────────────────────────

const WHERE_CODE = 'NOCODE_ROLLUP_WHERE_INERT';

// 一份把五种判据各写一遍的域。三条对的(`gte` / `in` / `notIn`)加两条真的读不懂的
// (`{field}` 光秃秃、`gte: NaN`)—— 报出来的必须**恰好**是后两条。
const EVERY_WHERE = Object.freeze({
  entities: [
    {
      name: 'Order',
      fields: [
        { name: 'title', type: 'text' },
        {
          name: 'bigCount',
          type: 'number',
          rollup: {
            entity: 'Line', via: 'order', aggregate: 'count',
            where: { field: 'amount', gte: 5000 },
          },
        },
        {
          name: 'inSet',
          type: 'number',
          rollup: {
            entity: 'Line', via: 'order', aggregate: 'count',
            where: { field: 'state', in: ['open', 'paid'] },
          },
        },
        {
          name: 'validTotal',
          type: 'currency',
          rollup: {
            entity: 'Line', via: 'order', aggregate: 'sum', field: 'amount',
            where: { field: 'state', notIn: ['void'] },
          },
        },
        {
          name: 'bare',
          type: 'number',
          rollup: {
            entity: 'Line', via: 'order', aggregate: 'count',
            where: { field: 'amount' },
          },
        },
        {
          name: 'notANumber',
          type: 'number',
          rollup: {
            entity: 'Line', via: 'order', aggregate: 'count',
            where: { field: 'amount', gte: Number.NaN },
          },
        },
      ],
    },
    {
      name: 'Line',
      fields: [
        { name: 'order', type: 'relation', relationEntity: 'Order' },
        { name: 'amount', type: 'currency' },
        {
          name: 'state',
          type: 'status',
          options: [
            { value: 'open', category: 'pending' },
            { value: 'paid', category: 'positive' },
            { value: 'void', category: 'negative' },
          ],
          transitions: [{ from: 'open', to: 'paid' }, { from: 'open', to: 'void' }],
        },
      ],
    },
  ],
});

test('数值范围 `gte` 的 where 不再被报成「不过滤」', async () => {
  const finding = await findingFor(EVERY_WHERE, WHERE_CODE);
  assert.ok(finding, '两条真的读不懂的声明还在,所以这道门该出声');
  const inert = finding.declarations.map(entry => entry.at);
  // 这三条是**对的**,运行时逐条读得懂,浏览器里有像素。
  assert.ok(!inert.includes('Order.bigCount.rollup.where'),
    'gte:5000 在运行时读得懂,渲染成 2 —— 报它「不过滤」会拦住一个正确的声明');
  assert.ok(!inert.includes('Order.inSet.rollup.where'),
    'in:[...] 同样读得懂,和 gte 一起被同一句话冤枉');
  assert.ok(!inert.includes('Order.validTotal.rollup.where'), 'notIn 本来就没问题');
});

test('真的读不懂的两条照旧报出来,一条不漏', async () => {
  // 假阴性和假阳性是同一个缺陷的两面。`{field}` 光秃秃什么也没说;`gte: NaN` 在运行时
  // 被丢掉,而如果它被当成一个真的界,那一列会静默变成 0。
  const finding = await findingFor(EVERY_WHERE, WHERE_CODE);
  assert.deepEqual(
    finding.declarations.map(entry => entry.at).sort(),
    ['Order.bare.rollup.where', 'Order.notANumber.rollup.where'],
  );
  // 报出来要说得出**为什么**,而理由只由结构词构成:键名和它读到了什么。
  const bare = finding.declarations.find(entry => entry.at === 'Order.bare.rollup.where');
  assert.match(bare.because, /gt.*gte.*lt.*lte|判据/u);
});

test('五种判据全对的域,这道门一个字都不说', async () => {
  const clean = {
    entities: [
      {
        name: 'P',
        fields: [{
          name: 'total',
          type: 'currency',
          rollup: {
            entity: 'C', via: 'p', aggregate: 'sum', field: 'amt',
            where: { field: 'amt', gte: 1, lte: 9 },
          },
        }],
      },
      {
        name: 'C',
        fields: [
          { name: 'p', type: 'relation', relationEntity: 'P' },
          { name: 'amt', type: 'currency' },
        ],
      },
    ],
  };
  assert.equal(await findingFor(clean, WHERE_CODE), null);
});

test('where 指向子实体上不存在的列,仍然是一条读不懂的声明', async () => {
  // 这一条和范围判据无关,而它是同一道门原本就答对的那一半 —— 修范围的时候不许把它弄丢。
  const finding = await findingFor({
    entities: [
      {
        name: 'P',
        fields: [{
          name: 'n',
          type: 'number',
          rollup: {
            entity: 'C', via: 'p', aggregate: 'count',
            where: { field: 'nosuch', gte: 5 },
          },
        }],
      },
      { name: 'C', fields: [{ name: 'p', type: 'relation', relationEntity: 'P' }] },
    ],
  }, WHERE_CODE);
  assert.ok(finding, '子实体上没有那一列,这条 where 在运行时永远匹配不上');
  assert.match(finding.declarations[0].because, /nosuch/u);
});

test('把名字全部打乱,报出来的条数逐位不变', async () => {
  // 只读结构这条纪律:判据读的是键名(`gte` / `in` / `notIn`)与列名的**对齐**,
  // 不读列名本身的含义。
  const scrambled = JSON.parse(JSON.stringify(EVERY_WHERE)
    .replace(/Order/gu, 'q7x').replace(/Line/gu, 'z1k')
    .replace(/amount/gu, 'f0b').replace(/state/gu, 'f0c'));
  const original = await findingFor(EVERY_WHERE, WHERE_CODE);
  const shuffled = await findingFor(scrambled, WHERE_CODE);
  assert.equal(shuffled.declarations.length, original.declarations.length,
    '换掉名字后报出来的条数变了,说明它在读名字');
});

// ── 二、歧义页面是拒绝,不是软 finding ──────────────────────────────────────────

const AMBIGUOUS_CODE = 'NOCODE_PAGE_SUBJECT_AMBIGUOUS';

// 一个日历视图,两个带日期列的实体。结构答不出它是关于哪一个的 —— 而绑错的那个渲染出来是
// 一整个填满的、完全像样的月历。
const AMBIGUOUS_CALENDAR = Object.freeze({
  entities: [
    { name: 'Bill', fields: [{ name: 'dueOn', type: 'date' }] },
    { name: 'Txn', fields: [{ name: 'paidOn', type: 'date' }] },
  ],
  views: [{ id: 'calendar', type: 'CalendarView' }],
});

test('候选实体多于一个的日历页面被拒绝,并点名到页面加候选列表', async () => {
  const finding = await findingFor(AMBIGUOUS_CALENDAR, AMBIGUOUS_CODE);
  assert.ok(finding, '结构答不出这个页面是关于哪个实体的,门必须出声');
  assert.equal(finding.severity, 'block',
    '六条 tie-breaker 最高 47.6%,一个 40% 准确的绑定严格坏于这个洞');

  // 「有歧义」没法动手,「calendar 这个日历页面,候选是 Bill 和 Txn」可以。
  assert.equal(finding.pages.length, 1);
  assert.equal(finding.pages[0].view, 'calendar');
  assert.equal(finding.pages[0].kind, 'CalendarView');
  assert.deepEqual(finding.pages[0].candidates, ['Bill', 'Txn']);

  // 拒绝要说得出放行的那个开关叫什么,否则读的人只能去翻源码 —— 和
  // `--allow-unstated-polarity` / `--allow-field-loss` 同一个形状。
  assert.match(finding.fix, /--allow-ambiguous-page-subject/u);
});

test('放行开关加上之后,同一份域通过', async () => {
  const finding = await findingFor(AMBIGUOUS_CALENDAR, AMBIGUOUS_CODE,
    { allowAmbiguousPageSubject: true });
  // 放行不是消音:承认过的省略是一个决定,而一个决定要留下痕迹。
  assert.ok(finding, '放行开关不该让缺口消失 —— 它让缺口不再拦路');
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.acknowledged, true);
});

test('视图自己声明了 entity 的页面不算歧义', async () => {
  // 作者已经答过这个问题了。一道对答过的问题再问一遍的门,是纯摩擦。
  assert.equal(await findingFor({
    ...AMBIGUOUS_CALENDAR,
    views: [{ id: 'calendar', type: 'CalendarView', entity: 'Bill' }],
  }, AMBIGUOUS_CODE), null);
});

test('只有一个候选实体时结构答得出来,不拒绝', async () => {
  assert.equal(await findingFor({
    entities: [
      { name: 'Bill', fields: [{ name: 'dueOn', type: 'date' }] },
      { name: 'Note', fields: [{ name: 'body', type: 'text' }] },
    ],
    views: [{ id: 'calendar', type: 'CalendarView' }],
  }, AMBIGUOUS_CODE), null);
});

test('看板也走同一条:两个带状态机的实体是歧义', async () => {
  const finding = await findingFor({
    entities: [
      {
        name: 'A',
        fields: [{
          name: 's', type: 'status',
          options: [{ value: 'x', category: 'pending' }, { value: 'y', category: 'positive' }],
          transitions: [{ from: 'x', to: 'y' }],
        }],
      },
      {
        name: 'B',
        fields: [{
          name: 's', type: 'status',
          options: [{ value: 'x', category: 'pending' }, { value: 'y', category: 'positive' }],
          transitions: [{ from: 'x', to: 'y' }],
        }],
      },
    ],
    views: [{ id: 'board', type: 'KanbanBoard' }],
  }, AMBIGUOUS_CODE);
  assert.ok(finding, 'KanbanBoard 的结构要求同样可能被两个实体满足');
  assert.equal(finding.severity, 'block');
  assert.deepEqual(finding.pages[0].candidates, ['A', 'B']);
});

test('EntityList 不声明任何结构要求,所以永远不是歧义', async () => {
  // 判据是 `entityForDeclaredKind`,它对没有结构要求的种类返回 null。
  // 一道对每一个列表页都出声的门等于没有门。
  assert.equal(await findingFor({
    ...AMBIGUOUS_CALENDAR,
    views: [{ id: 'list', type: 'EntityList' }],
  }, AMBIGUOUS_CODE), null);
});

test('歧义判据把名字打乱后逐位不变', async () => {
  const original = await findingFor(AMBIGUOUS_CALENDAR, AMBIGUOUS_CODE);
  const shuffled = await findingFor({
    entities: [
      { name: 'q7x', fields: [{ name: 'f0a', type: 'date' }] },
      { name: 'z1k', fields: [{ name: 'f0b', type: 'date' }] },
    ],
    views: [{ id: 'v9', type: 'CalendarView' }],
  }, AMBIGUOUS_CODE);
  assert.equal(shuffled.severity, original.severity);
  assert.equal(shuffled.pages[0].candidates.length, original.pages[0].candidates.length);
});

// ── 三、结构上可判的作者笔误 ────────────────────────────────────────────────────

const MACHINE_CODE = 'NOCODE_TRANSITION_GRAPH_DEFECT';

test('孤立选项与引用不存在状态的转移各自报出来', async () => {
  const finding = await findingFor({
    entities: [{
      name: 'Ticket',
      fields: [{
        name: 'status',
        type: 'status',
        options: [
          { value: 'open', category: 'pending' },
          { value: 'done', category: 'positive' },
          // 既进不去也出不来 —— 一个选项在转移图里的孤立点。渲染器把它画进下拉框,
          // 而没有任何一条边能把一条记录送到那里。
          { value: 'stranded', category: 'neutral' },
        ],
        transitions: [
          { from: 'open', to: 'done' },
          // `dnoe` 是 `done` 的笔误:一条指向不存在状态的边。
          { from: 'done', to: 'dnoe' },
        ],
      }],
    }],
  }, MACHINE_CODE);
  assert.ok(finding, '两类结构上可判的笔误都在这份域里');
  assert.equal(finding.severity, 'warn', '这一条是 finding,不是拒绝');

  assert.deepEqual(finding.orphanOptions, ['Ticket.status: stranded']);
  assert.deepEqual(finding.unknownStates, ['Ticket.status: dnoe']);
});

test('一张接得上的转移图不被打扰', async () => {
  assert.equal(await findingFor({
    entities: [{
      name: 'T',
      fields: [{
        name: 's',
        type: 'status',
        options: [{ value: 'a', category: 'pending' }, { value: 'b', category: 'positive' }],
        transitions: [{ from: 'a', to: 'b' }],
      }],
    }],
  }, MACHINE_CODE), null);
});

test('没有 transitions 的枚举列不算孤立点', async () => {
  // 一个下拉框的取值本来就不在任何图里 —— 城市、型号、部门。判据的前提是作者
  // **亲手声明过**这一列有生命周期。
  assert.equal(await findingFor({
    entities: [{
      name: 'T',
      fields: [{
        name: 'city',
        type: 'select',
        options: [{ value: 'a' }, { value: 'b' }, { value: 'c' }],
      }],
    }],
  }, MACHINE_CODE), null);
});

test('笔误判据把名字打乱后逐位不变', async () => {
  const shuffled = await findingFor({
    entities: [{
      name: 'q7x',
      fields: [{
        name: 'f0b',
        type: 'status',
        options: [{ value: 'v1' }, { value: 'v2' }, { value: 'v9' }],
        transitions: [{ from: 'v1', to: 'v2' }, { from: 'v2', to: 'v404' }],
      }],
    }],
  }, MACHINE_CODE);
  assert.equal(shuffled.orphanOptions.length, 1);
  assert.equal(shuffled.unknownStates.length, 1);
});
