// 「声明够不够」——旅程覆盖判据,连同它的每一条反例。
//
// R18 之前仓库里的每一道门检查的都是声明**自不自洽**。这一道问的是别的:请求 §7 逐条列出的
// 页面,payload 的 `views[]` 里有没有。`light-web-b-plus-c-03` 的实测账:一个公共纪念馆,
// 10 个视图、`EntityDetail` 零个,`D1.1`–`D1.10` 十条全 0,而在这道门之前**每一道门都是绿的**。
//
// 这份测试钉三件事:
//
//   1. **接口形状。** Lane B 并行消费 `coreJourneys` / `journeyCoverage` 的返回值,
//      一个字段都不许改名 —— 所以形状是断言,不是约定。
//   2. **每条判据的反例。** 一条只会「认」的判据是不可信的;这里逐条证明它在不该认的时候
//      不认(没有 §7 就不认、没写形状词就不认、导航行不是页面、示例路径不能单独把一行翻成
//      keyed、歧义主体填 null)。
//   3. **门能被放行。** `--allow-uncovered-journey` 把 block 降成 warn 而**不**把发现关掉。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { scratchDir } from './paths.mjs';

import {
  JOURNEY_ESCAPE_FLAG, JOURNEY_GAP_CODE, coreJourneys, journeyCoverage, journeyGapFinding,
  viewShape,
} from '../scripts/lib/journey-coverage.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

// 主靶的最小复刻:一个按 slug 寻址的公共详情页 + 一份只有列表的 payload。
// 逐字取自 `/tmp/nocode-eval-r13/cases/light-web-b-plus-c-03/prompt.md` 第 84–93 行。
const MEMORIAL_PRD = `# Memorial Digital

## 7. 页面与信息架构
**页面列表**
- 首页（公共）
- 个人纪念馆页（公共，每个逝者一个独立 URL）
- 逝者列表/表单页
- 照片管理页

**导航结构**
- 后台侧边可折叠菜单，包含仪表盘、逝者、照片、评论、记忆入口。
`;

const MEMORIAL_PAYLOAD = {
  entities: [
    { name: 'Entity1', label: '逝者', fields: [{ name: 'field1', label: '全名', type: 'text' }] },
    { name: 'Entity2', label: '照片', fields: [{ name: 'field1', label: '图片', type: 'image' }] },
  ],
  // 出厂语料的键是 `type` 不是 `kind`;无 `type` 的视图 forge 自己当 EntityList 编译。
  views: [
    { id: 'entity1-list', title: '逝者信息', entity: 'Entity1' },
    { id: 'entity2-list', title: '照片管理页', entity: 'Entity2' },
  ],
};

test('主靶:按 slug 寻址的公共详情页被读出来,并判成 uncovered', () => {
  const journeys = coreJourneys(MEMORIAL_PRD, MEMORIAL_PAYLOAD);
  const memorial = journeys.find(journey => journey.action.startsWith('个人纪念馆页'));
  assert.ok(memorial, '§7 那一行必须被读成一条旅程');
  // R18-PLAN 点名的五个值,逐个钉住。
  assert.equal(memorial.shape, 'detail');
  assert.equal(memorial.keyed, true, '「每个逝者一个独立 URL」就是按外部键寻址');
  assert.equal(memorial.subject, 'Entity1', '主体是 payload 里的实体 name,不是 label');
  assert.equal(memorial.evidence.quote.includes('每个逝者一个独立 URL'), true, '出处要逐字');

  const { covered, uncovered } = journeyCoverage(journeys, MEMORIAL_PAYLOAD);
  assert.equal(uncovered.length, 1, '11 条全 list 的 views 盖不住一个 detail');
  assert.equal(uncovered[0].journey.action, memorial.action);
  assert.equal(covered.some(entry => entry.journey === memorial), false);
});

test('接口形状:Lane B 靠它吃饭,一个字段都不许改名', () => {
  const journeys = coreJourneys(MEMORIAL_PRD, MEMORIAL_PAYLOAD);
  assert.ok(journeys.length > 0);
  for (const journey of journeys) {
    // `coreJourneys` 的六个键,一个不多一个不少。
    assert.deepEqual(
      Object.keys(journey).sort(),
      ['action', 'evidence', 'keyed', 'role', 'shape', 'subject'],
    );
    assert.deepEqual(Object.keys(journey.evidence).sort(), ['line', 'quote', 'section']);
    assert.equal(typeof journey.action, 'string');
    assert.equal(typeof journey.keyed, 'boolean');
    assert.equal(typeof journey.evidence.line, 'number');
    assert.equal(typeof journey.evidence.section, 'string');
    assert.equal(typeof journey.evidence.quote, 'string');
    // `subject` / `role` 认不出是 `null`,**不是** undefined、不是空串 —— 下游要拿它做判断。
    assert.ok(journey.subject === null || typeof journey.subject === 'string');
    assert.ok(journey.role === null || typeof journey.role === 'string');
    assert.ok(['list', 'detail', 'form', 'board', 'calendar', 'dashboard'].includes(journey.shape));
  }

  const coverage = journeyCoverage(journeys, MEMORIAL_PAYLOAD);
  assert.deepEqual(Object.keys(coverage).sort(), ['covered', 'uncovered']);
  for (const entry of coverage.covered) {
    assert.deepEqual(Object.keys(entry).sort(), ['journey', 'viewName', 'why']);
    assert.equal(typeof entry.viewName, 'string');
  }
  for (const entry of coverage.uncovered) {
    assert.deepEqual(Object.keys(entry).sort(), ['journey', 'suggestedView', 'why']);
    // `suggestedView` 是 payload `views[]` 的形状 —— Lane B 直接消费它。
    assert.equal(typeof entry.suggestedView.id, 'string');
    assert.equal(entry.suggestedView.type, 'EntityDetail');
    assert.equal(entry.suggestedView.entity, 'Entity1');
    // 键是 `type`,**不是** `kind`(写 `kind` 会被静默忽略)。
    assert.equal('kind' in entry.suggestedView, false);
    // keyed 的详情页留一个空位而**不猜**字段名 —— 那一列叫什么只有作者知道。
    assert.equal(entry.suggestedView.routeParam, null);
  }
});

// ——— 反例:判据在不该认的时候不认 ———

test('反例:没有 §7 页面清单的请求,一条旅程都不认', () => {
  // `complex-saas-01` 的 §7 逐字是这一句 —— 它明说页面由 Builder 自主设计。
  const prd = `## 7. 页面与信息架构\n本维度未由用户明确约束，由 Builder 在不改变已确认目标、`
    + `角色、对象、流程和规则的前提下自主设计；不作为需求验收项。\n`;
  assert.deepEqual(coreJourneys(prd, MEMORIAL_PAYLOAD), []);
  // 空请求同样不认 —— 出厂 pack 不带 PRD,这条保证门不会去judge它们。
  assert.deepEqual(coreJourneys('', MEMORIAL_PAYLOAD), []);
  assert.deepEqual(coreJourneys(null, MEMORIAL_PAYLOAD), []);
});

test('反例:作者没写形状词的那一行不认 —— 不按业务词猜', () => {
  // 「首页（公共）」没有任何形状词。它是一条真实的 §7 行,而判据对它保持沉默:
  // 猜它是 dashboard 还是 list 都是猜。
  const prd = '## 7. 页面与信息架构\n- 首页（公共）\n- 关于我们\n- 联系方式\n';
  assert.deepEqual(coreJourneys(prd, MEMORIAL_PAYLOAD), []);
});

test('反例:§7 的「导航结构」那一段不是页面清单', () => {
  const journeys = coreJourneys(MEMORIAL_PRD, MEMORIAL_PAYLOAD);
  // 那一行含「仪表盘」,按行内容读会长出一条假的 dashboard 旅程。
  assert.equal(
    journeys.some(journey => journey.action.includes('侧边可折叠菜单')),
    false,
    '导航入口不是一个页面',
  );
  assert.equal(journeys.some(journey => journey.shape === 'dashboard'), false);
});

test('反例:一条示例路径不能把整份 §7 的每一行都翻成 keyed', () => {
  const prd = `## 4. 端到端核心流程\n3. 点击进入某一逝者的个人纪念馆页面（形如 `
    + '`/memorial/joao-batista-da-silva`）。\n'
    + '\n## 7. 页面与信息架构\n- 照片管理页\n- 评论管理页\n';
  const journeys = coreJourneys(prd, MEMORIAL_PAYLOAD);
  assert.equal(journeys.length, 2);
  // 两行都是列表页,示例路径在 §4 —— 它不能让「照片管理页」变成按键寻址的详情页。
  assert.deepEqual(journeys.map(journey => journey.shape), ['list', 'list']);
  assert.deepEqual(journeys.map(journey => journey.keyed), [false, false]);
});

test('反例:主体歧义时 subject 填 null —— 结构答不了「这一页是谁的详情页」', () => {
  // 两个互不为子串的 label 同时命中标题。R17 量到只读结构的 tie-breaker 最高 47.6%,
  // 所以这里宁可不认。
  const payload = {
    entities: [{ name: 'Order', label: '订单' }, { name: 'Invoice', label: '发票' }],
    views: [],
  };
  const journeys = coreJourneys('## 7. 页面与信息架构\n- 订单与发票详情页\n', payload);
  assert.equal(journeys.length, 1);
  assert.equal(journeys[0].subject, null, '两个实体都命中 ⇒ 不认');
  // 而 subject 为 null 的旅程仍然能问「有没有这个形状的页面」——它只是不点名是谁的。
  assert.equal(journeyCoverage(journeys, payload).uncovered.length, 1);
});

test('反例:同一个词的不同长度不是歧义 —— 最长命中赢', () => {
  const payload = {
    entities: [{ name: 'Exam', label: '考试' }, { name: 'ExamSession', label: '考试场次' }],
    views: [{ id: 'c', type: 'CalendarView', entity: 'ExamSession' }],
  };
  const journeys = coreJourneys('## 7. 页面与信息架构\n- 考试场次日历\n', payload);
  assert.equal(journeys[0].subject, 'ExamSession', '`考试` 是 `考试场次` 的前缀,不是第二个候选');
  assert.equal(journeyCoverage(journeys, payload).uncovered.length, 0);
});

test('反例:已经有 EntityDetail 的 payload 不报 —— 门只报真缺的', () => {
  const payload = {
    ...MEMORIAL_PAYLOAD,
    views: [
      ...MEMORIAL_PAYLOAD.views,
      { id: 'entity1-detail', type: 'EntityDetail', entity: 'Entity1' },
    ],
  };
  const coverage = journeyCoverage(coreJourneys(MEMORIAL_PRD, payload), payload);
  assert.equal(coverage.uncovered.length, 0);
  assert.equal(journeyGapFinding(coverage), null, '没有缺口就没有 finding');
});

test('反例:detail 之外的形状不升 block —— 误报率不够低的判据只 warn', () => {
  // 出厂语料实测:标题写「看板」而交付成 EntityList 的一致率只有 93.9%(275/293),
  // 417 包对抗测里 13 个包因此被报 —— 所以 `board` 缺口只 warn。
  const payload = { entities: [{ name: 'Task', label: '任务' }], views: [] };
  const coverage = journeyCoverage(
    coreJourneys('## 7. 页面与信息架构\n- 任务看板\n', payload), payload,
  );
  assert.equal(coverage.uncovered.length, 1);
  assert.equal(coverage.uncovered[0].journey.shape, 'board');
  assert.equal(journeyGapFinding(coverage).severity, 'warn');
});

test('viewShape:键是 `type` 不是 `kind`,缺 `type` 跟随 forge 的默认值', () => {
  assert.equal(viewShape({ type: 'EntityDetail' }), 'detail');
  assert.equal(viewShape({ type: 'EntityList' }), 'list');
  assert.equal(viewShape({ type: 'KanbanBoard' }), 'board');
  assert.equal(viewShape({ type: 'CalendarView' }), 'calendar');
  // 无 `type`:forge 自己当 EntityList 编译,这里跟随同一个权威。
  assert.equal(viewShape({ id: 'x' }), 'list');
  // `kind` 是被静默忽略的那个键 —— 写它等于没写 `type`。
  assert.equal(viewShape({ kind: 'calendar' }), 'list');
  // 认不出的 `type` 返回 null 而不是猜一个(出厂语料 108 种 type,89.7% 的包带至少一个)。
  assert.equal(viewShape({ type: 'AIRecordSummaryView' }), null);
});

// ——— 门:落在 derive、能被放行 ———

const rootWith = async prd => {
  // `scratchDir` 而不是 `mkdtemp` —— `scratch-hygiene.test.mjs` 把这条钉成断言:
  // 自己开的临时目录会留在 /tmp 里。
  const root = await scratchDir('nocode-journey-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), prd, 'utf8');
  return root;
};

test('门落在 derive:一个缺公共详情页的域被拒,拒绝信息点名旅程与开关', async () => {
  const root = await rootWith(MEMORIAL_PRD);
  const findings = await derivePrecheck(root, JSON.stringify(MEMORIAL_PAYLOAD));
  const finding = findings.find(entry => entry.code === JOURNEY_GAP_CODE);
  assert.ok(finding, '门必须出声');
  assert.equal(finding.severity, 'block', '缺公共详情页 ⇒ block(detail 误报率 0/417)');
  // 点名到具体旅程,不是一句「有 1 处缺口」。行号取自 finding 自己报的那一条 ——
  // 写死一个数字会让这份 fixture 多一行空行就假红,而要钉的是「拒绝信息里有行号」。
  const line = finding.journeys[0].evidence.line;
  assert.equal(typeof line, 'number');
  assert.equal(finding.detail.includes(`第 ${line} 行`), true, '要点名行号');
  assert.equal(finding.detail.includes('个人纪念馆页'), true, '要点名那一页');
  // 点名开关全名,并给出可执行的 fix。
  assert.equal(finding.fix.includes(JOURNEY_ESCAPE_FLAG), true);
  assert.equal(finding.journeys[0].suggestedView.type, 'EntityDetail');
});

test('门能被放行:开关把 block 降成 warn,而**不**把发现关掉', async () => {
  const root = await rootWith(MEMORIAL_PRD);
  const findings = await derivePrecheck(
    root, JSON.stringify(MEMORIAL_PAYLOAD), { allowUncoveredJourney: true },
  );
  const finding = findings.find(entry => entry.code === JOURNEY_GAP_CODE);
  assert.ok(finding, '开关放行的是拒绝,不是报告 —— 缺口照样逐条打出来');
  assert.equal(finding.severity, 'warn');
  assert.equal(findings.some(entry => entry.severity === 'block'), false);
  // 放行之后 `suggestedView` 仍然在,Lane B 照样能消费。
  assert.equal(finding.journeys[0].suggestedView.entity, 'Entity1');
});

test('逃逸开关在 nocode.mjs 两处都登记了 —— R16 Lane B 漏的是转发那一半', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../nocode.mjs', import.meta.url), 'utf8');
  // 1) 参数解析。
  assert.equal(
    source.includes(`rest.includes('${JOURNEY_ESCAPE_FLAG}')`), true,
    '参数解析处必须读这个开关',
  );
  // 2) 转发白名单 —— 这个开关属于 nocode,不能原样递给 `forge derive`。
  assert.equal(
    source.includes(`token !== '${JOURNEY_ESCAPE_FLAG}'`), true,
    '转发白名单处必须把它摘掉',
  );
  // 3) 真的传下去了。
  assert.equal(source.includes('allowUncoveredJourney'), true);
});
