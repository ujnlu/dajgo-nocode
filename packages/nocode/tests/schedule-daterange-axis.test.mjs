// `prdSchedule` 的时间轴谓词只认 `date`，而 `dateRange` 在语料里是**真实的规划日期类型**。
//
// 起因不是推测，是 R15 Lane C 那次全语料标定里剩下的**唯一一个错答案**：出厂包
// `project-management` 自己写了 `task-calendar`，`type: "CalendarView"`、`entity: "Task"`，
// 而 `Task` 唯一的日期列是 `plannedDate: dateRange`。同一个包里 `Milestone` 带三个 `date`
// 列（`startDate`/`endDate`/`targetDate`）。于是一个只认 `date` 的谓词把这个包读成
// 「日历是关于 Milestone 的」——**谓词窄了，不是规则错了**。
//
// 两个谓词要一起改，否则第二个把第一个的修复吃掉：
//   * `prd-draft.mjs` 的 `KIND_REQUIREMENT.CalendarView` 在 R15 已经认 `daterange`，
//     所以「这一页是关于哪个实体的」这一问答对了；
//   * `prd-payload.mjs` 的 `DATE_TYPES`（`prdViewKind` 读它）与 `prdSchedule`（发轴）
//     还只认 `date`，于是同一个实体在这一侧既拿不到 `Calendar` 种类、也拿不到 `schedule`。
//
// 下面按这个顺序钉：语料前提 → 种类 → 轴 → 优先级 → 反向守卫 → 名字无关 → 端到端，
// 最后一条钉的是这次放宽**推到前台的那个已知缺口**，理由写在它自己头上。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { prdSchedule, prdViewKind } from '../scripts/prd-payload.mjs';
import { pageSurfaces } from '../scripts/prd-draft.mjs';
import { forgeFile, readPack, sharedFile } from './paths.mjs';

const TASK = {
  name: 'Task',
  label: '排期日历',
  prdKind: 'domain-entity',
  fields: [
    { name: 'title', label: '任务名称', type: 'text' },
    { name: 'plannedDate', label: '计划区间', type: 'dateRange' },
    { name: 'budget', label: '预算', type: 'currency' },
  ],
};

// 语料里那一个包，逐字。这条测试的前提就是它，所以它自己也要被读一遍而不是被记住。
test('出厂包 project-management 的日历确实挂在一个 dateRange 上（这条标定的前提）', async () => {
  const definition = await readPack(path.join(
    await sharedFile('IndustryPacks'), 'tob', 'project-management', 'app-definition.json',
  ));
  const calendar = (definition.app?.views ?? []).find(view => view.type === 'CalendarView');
  assert.ok(calendar, 'project-management 不再写 CalendarView —— 这条标定的前提要跟着改');
  assert.equal(calendar.entity, 'Task');
  const task = (definition.app?.entities ?? []).find(entity => entity.name === 'Task');
  const dated = (task?.fields ?? [])
    .filter(field => /date/iu.test(String(field.type ?? '')))
    .map(field => [field.name, field.type]);
  assert.deepEqual(dated, [['plannedDate', 'dateRange']],
    'Task 的日期列变了 —— 这个包正是「唯一的日期列是 dateRange」那个样本');
  // 同一个包里的 Milestone 才是那个被误选的实体：它带三个 `date` 列，所以在只认 `date` 的
  // 谓词下它是唯一候选。这一句把「为什么会答错」也钉在语料上，而不是留在注释里。
  const milestone = (definition.app?.entities ?? []).find(entity => entity.name === 'Milestone');
  assert.equal(
    (milestone?.fields ?? []).filter(field => String(field.type).toLowerCase() === 'date').length,
    3,
    'Milestone 不再是那个「三个 date 列」的干扰项 —— 这条标定的反例要跟着重挑',
  );
});

test('只有 dateRange 的实体也是一个日历主体 —— prdViewKind 必须认它', () => {
  assert.equal(prdViewKind('排期日历', TASK, { hasMachine: false }), 'Calendar',
    '一个只有 dateRange 的实体被判成 List —— 于是「排期日历」这一页落成普通列表，'
    + '而同一个包里三个 date 列的 Milestone 反倒成了那个日历');
});

test('dateRange 是唯一日期列时，schedule 必须发得出来', () => {
  const schedule = prdSchedule(TASK);
  assert.ok(schedule, 'dateRange 是规划日期，只认 date 会让这个日历页拿到 null，'
    + '于是 ViewRenderer 的 `view.schedule && kind === "Calendar"` 永远为假');
  assert.equal(schedule.dateField, 'plannedDate');
  assert.equal(schedule.amountField, 'budget');
});

test('date 列存在时优先它 —— dateRange 是兜底，不是抢位', () => {
  // 一个实体同时有两种：语料里 2 个（`event-planning` 的 `Event` 就是 eventDate:dateRange
  // + startDate:date）。`date` 是那个已经量到 100% 的轴，声明顺序里 dateRange 在前也不该抢它。
  const schedule = prdSchedule({
    name: 'Event',
    fields: [
      { name: 'name', type: 'text' },
      { name: 'eventDate', type: 'dateRange' },
      { name: 'startDate', type: 'date' },
    ],
  });
  assert.equal(schedule.dateField, 'startDate',
    'dateRange 抢了 date 的位 —— 那把一个已经答对的轴换成了一个更弱的');
});

test('一个日期列都没有仍然闭嘴 —— 反向守卫没被放宽掉', () => {
  assert.equal(prdSchedule({
    name: 'Note',
    fields: [{ name: 'name', type: 'text' }, { name: 'body', type: 'longText' }],
  }), null, '没有日期列却发了 schedule —— dateField 指向不存在的列，整页静默画空');
  // `datetime`/`time`/`timestamp` 照旧不当轴：它们是审计戳和钟点读数，
  // 而 `occurrences` 按天分桶 —— 拿它们当轴是键错了的格子，不是少了一个格子。
  for (const type of ['datetime', 'time', 'timestamp']) {
    assert.equal(prdSchedule({
      name: 'Log', fields: [{ name: 'name', type: 'text' }, { name: 'at', type }],
    }), null, `${type} 被当成规划日期了 —— 这条放宽只放 dateRange 一种`);
  }
});

test('打乱字段名后逐位不变 —— 判据只读 type', () => {
  assert.deepEqual(
    prdSchedule({
      name: 'q7x',
      fields: [
        { name: 'f0b', type: 'text' },
        { name: 'z3k', type: 'dateRange' },
        { name: 'w9m', type: 'currency' },
      ],
    }),
    { dateField: 'z3k', amountField: 'w9m' },
    '换了名字答案就变了 —— 那说明某处读了字段名',
  );
  assert.equal(prdViewKind('排期日历', {
    name: 'q7x',
    prdKind: 'domain-entity',
    fields: [{ name: 'f0b', type: 'text' }, { name: 'z3k', type: 'dateRange' }],
  }, { hasMachine: false }), 'Calendar');
});

test('端到端：请求点名日历、实体只有 dateRange，草稿必须发出带轴的 CalendarView', () => {
  const request = [
    '## 核心对象与关系',
    '',
    '### 排期日历 · `Task`',
    '',
    '| 字段 | 类型 |',
    '| --- | --- |',
    '| 任务名称 | 文本 |',
    '| 计划区间 | 日期区间 |',
    '| 预算 | 金额 |',
  ].join('\n');
  const { views } = pageSurfaces(request, [TASK], [], {}, 'toc');
  const calendar = views.find(view => view.type === 'CalendarView');
  assert.ok(calendar, '一个只有 dateRange 的实体，日历页在草稿里根本没被发出来');
  assert.equal(calendar.schedule?.dateField, 'plannedDate',
    'CalendarView 发出来了但没带轴 —— ViewRenderer 挂不上 TemporalCalendarView');
  assert.equal(calendar.schedule?.amountField, 'budget');
});

// 放宽这个谓词把一件本来看不见的事推到了前台，所以它写成断言而不是写成注释：
//
// `dateRange` 的存储值是 ISO 8601 区间**标量** `2026-08-15/2026-08-19` ——
// `fixtures.mjs` 的 `valueForField` 写这个形状、`entity-form.tsx` 的两个 date input 拼这个
// 形状、`record-fields.tsx` 按这个形状格式化。而 `TemporalCalendarView` 用
// `@shared/recurrence` 的 `occurrences` 分桶，`occurrences` 用 `dayKey` 读那一格，
// 而 `dayKey` 曾经只接 `YYYY-MM-DD` 或 `new Date()` 认得的东西 ——
// `new Date('2026-08-15/2026-08-19')` 是 `Invalid Date`，于是整月的格子都是空的，
// 而记录就在隔壁列表页上、日期明明白白地显示着。
//
// **这条断言本来是反向的**：它守的是那个缺口当时的样子，并写明「谁去补那一行，就把它翻成
// 正向断言」。`recurrence.ts:37` 那个 guard 已经补上（认区间的起点作为播种格），所以现在
// 它翻过来了 —— 这正是那条反向断言存在的目的，它没有白留。
//
// 锚点取**起点**：区间确实占满它跨越的每一天，但 `dayKey` 回答的是「这条记录播在哪一格」，
// 而 `occurrences` 从那个种子往外长；答成终点会把每一条都按区间自身的长度往后推。
test('dateRange 轴：dayKey 认区间标量的起点，格子里真的有内容', async () => {
  const { dayKey, occurrences } = await import(
    await forgeFile('templates/web-db-user/shared/recurrence.ts'));
  assert.equal(dayKey('2026-08-15/2026-08-19'), '2026-08-15',
    '区间标量必须播在它的起点上，否则 TemporalCalendarView 画一整月空格子');
  assert.deepEqual(
    occurrences(
      { plannedDate: '2026-08-15/2026-08-19' },
      { dateField: 'plannedDate' }, '2026-08-01', '2026-08-31',
    ),
    ['2026-08-15'],
    'occurrences 要能把区间分到桶里 —— 这是「日历挂上了但一条都不显示」的那一步',
  );
  // 复发规则也要能从区间的起点往外长，否则「每月的这个区间」只会出现一次。
  assert.deepEqual(
    occurrences(
      { plannedDate: '2026-08-15/2026-08-19', freq: 'month' },
      { dateField: 'plannedDate', frequencyField: 'freq', rules: { month: { unit: 'month' } } },
      '2026-08-01', '2026-10-31',
    ),
    ['2026-08-15', '2026-09-15', '2026-10-15'],
  );
  // 半写形态**不许**落到宽松分支。`new Date('2026-08-15/')` 不报错，它答 `2026-08-14` ——
  // 早一天，而且是静默的，记录会落在它自己两个端点都没提到的那一格上。
  assert.equal(dayKey('2026-08-15/'), null,
    '区间形状但不是完整区间的字符串必须解析为无，不能让 new Date 去猜');
  // 而单端的 `date` 值照旧读得出来，所以这条 guard 没有把这条轴整体收窄。
  assert.deepEqual(
    occurrences(
      { plannedDate: '2026-08-15' },
      { dateField: 'plannedDate' }, '2026-08-01', '2026-08-31',
    ),
    ['2026-08-15'],
  );
});
