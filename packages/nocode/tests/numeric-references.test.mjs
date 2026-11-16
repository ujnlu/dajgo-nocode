// 「按数字读」的引用位指到了一列数不出来的东西上。
//
// 一份 NightPOS 排班日历把 `schedule.amountField` 指到 `startAt`(`datetime`):
// `Number(ISO 串)` 是 NaN,页面把它原样印出来,桌面视口 12 条记录印了 12 个字面的 `NaN`,
// `judge --url` 判 blocker(100 -> 75),而 typecheck / build / 契约门 / smoke 全绿
// (commit ba0babfc)。这道门问的就是那一句从来没有人问过的话:这个键指着的那一列,
// 声明成了一个量吗。
//
// 判据分两层,分开钉:`numericReferences` 是纯函数(给一份归一化的契约模型,拿回发现),
// 门本体只负责把两个文件读成那个模型。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allPacks, scratchDir } from './paths.mjs';
import {
  QUANTITY_TYPES, numericReferences, modelFromContract, modelFromDomainPlan, numericReferenceGate,
} from '../scripts/numeric-references.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const entities = [
  {
    name: 'Shift',
    label: '排班',
    fields: [
      { name: 'title', label: '班次', type: 'text' },
      { name: 'startAt', label: '开始时间', type: 'datetime' },
      { name: 'hours', label: '工时', type: 'number' },
      { name: 'payout', label: '工资', type: 'currency' },
      { name: 'serial', label: '单号', type: 'autonumber' },
      { name: 'staff', label: '员工', type: 'relation', relationEntity: 'Staff' },
    ],
  },
  { name: 'Staff', label: '员工', fields: [{ name: 'rate', label: '时薪', type: 'currency' }, { name: 'joinedAt', label: '入职', type: 'date' }] },
];

test('日历的 amountField 指到 datetime 上就是 fail —— 这道门的由来', () => {
  const { findings, examined } = numericReferences({
    entities,
    views: [{ id: 'roster', entities: ['Shift'], schedule: { dateField: 'startAt', amountField: 'startAt' } }],
  });
  assert.equal(examined, 1);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].site, 'schedule.amountField');
  assert.equal(findings[0].entity, 'Shift');
  assert.equal(findings[0].field, 'startAt');
  assert.equal(findings[0].type, 'datetime');
  assert.equal(findings[0].where, 'roster');
});

test('同一个键指到 number / currency 上一声不吭', () => {
  for (const amountField of ['hours', 'payout']) {
    const { findings, examined } = numericReferences({
      entities,
      views: [{ id: 'roster', entities: ['Shift'], schedule: { dateField: 'startAt', amountField } }],
    });
    assert.equal(examined, 1);
    assert.deepEqual(findings, [], `${amountField} 是一个量`);
  }
});

test('autonumber 不是量 —— 它排版上是数字,加起来是编造', () => {
  // `field-render.tsx` 的 `QUANTITY_TYPES` 收它,那一份管的是**对齐**;这一份管的是能不能
  // 当一个量来读。`measure-additivity.ts` 已经论证过把一列单据号加起来是什么。
  assert.ok(!QUANTITY_TYPES.includes('autonumber'));
  const { findings } = numericReferences({
    entities,
    views: [{ id: 'roster', entities: ['Shift'], metrics: [{ label: '总单号', entity: 'Shift', aggregate: 'sum', field: 'serial' }] }],
  });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].type, 'autonumber');
});

test('口径决定问不问:count 不读列,min/max 在日期上是真话,sum/average 不是', () => {
  const metric = (aggregate, field) => numericReferences({
    entities,
    views: [{ id: 'v', entities: ['Shift'], metrics: [{ label: 'x', entity: 'Shift', aggregate, field }] }],
  });
  // count 数的是行:`MetricTile` 的 count 分支读 `records.length`,压根不碰 `field`。
  assert.deepEqual(metric('count', 'startAt').findings, []);
  assert.equal(metric('count', 'startAt').examined, 0);
  // 「最早的一班是哪天」是一句真话。
  assert.deepEqual(metric('min', 'startAt').findings, []);
  assert.deepEqual(metric('max', 'startAt').findings, []);
  // 「把 12 个 datetime 加起来」不是。
  assert.equal(metric('sum', 'startAt').findings.length, 1);
  assert.equal(metric('average', 'startAt').findings.length, 1);
  // 服务端 `queries[].measures[]` 的拼法是 `avg`,同一件事两种拼法都要认。
  const query = numericReferences({
    entities,
    queries: [{ id: 'q', source: 'Shift', measures: [{ id: 'm', label: '均时', aggregate: 'avg', field: 'startAt' }] }],
  });
  assert.equal(query.findings.length, 1);
  assert.equal(query.findings[0].site, 'queries[].measures[].field');
});

test('图表的纵轴:声明了 aggregate 不是 count 就要问,没声明 aggregate 也要问', () => {
  const chart = aggregate => numericReferences({
    entities,
    views: [{ id: 'v', entities: ['Shift'], charts: [{ id: 'c', entity: 'Shift', xField: 'startAt', yField: 'startAt', ...(aggregate ? { aggregate } : {}) }] }],
  });
  assert.equal(chart('sum').findings.length, 1);
  // `chart-view.tsx` 的 `measure` 只在 `aggregate === 'count'` 时是 null;没声明就落到
  // 「拿声明的 y 列去求和」那条路,所以缺席不等于豁免。
  assert.equal(chart(null).findings.length, 1);
  assert.deepEqual(chart('count').findings, []);
});

test('rollup 与 reports 只住在 domain-plan 里,类型读 sourceType 不读 logicalType', () => {
  // `compileField` 把作者写的 `type` 放在 `sourceType` 上,`logicalType` 是存储形状 ——
  // 它把 currency 和 number 并成同一个词,拿它比就等于不比。
  const plan = {
    entities: [
      {
        name: 'Shift',
        label: '排班',
        fields: [
          { name: 'startAt', label: '开始时间', sourceType: 'datetime', logicalType: 'datetime' },
          { name: 'payout', label: '工资', sourceType: 'currency', logicalType: 'number' },
          { name: 'staff', label: '员工', sourceType: 'relation', logicalType: 'relation', relation: 'Staff' },
        ],
      },
      {
        name: 'Staff',
        label: '员工',
        fields: [
          { name: 'joinedAt', label: '入职', sourceType: 'date', logicalType: 'date' },
          { name: 'rate', label: '时薪', sourceType: 'currency', logicalType: 'number' },
          { name: 'paidTotal', label: '合计', sourceType: 'currency', logicalType: 'number',
            rollup: { entity: 'Shift', via: 'staff', aggregate: 'sum', field: 'startAt' } },
        ],
      },
    ],
    reports: [{ id: 'monthly', sources: [
      { key: 'a', entity: 'Shift', dateField: 'startAt', field: 'payout' },
      { key: 'b', entity: 'Shift', dateField: 'startAt', field: 'staff.joinedAt' },
    ] }],
  };
  const { findings } = numericReferences(modelFromDomainPlan(plan));
  assert.equal(findings.length, 2);
  const rollup = findings.find(row => row.site === 'rollup.field');
  assert.equal(rollup.where, 'Staff.paidTotal');
  assert.equal(rollup.entity, 'Shift');
  assert.equal(rollup.field, 'startAt');
  // 报表的字段是一条可以跨关系的路径(`period-report.ts` 的 `valueOf` 最多走四段),
  // 数出来的是最后一段那一列 —— `Shift.staff -> Staff.joinedAt`(date)。
  const report = findings.find(row => row.site === 'reports[].sources[].field');
  assert.equal(report.entity, 'Staff');
  assert.equal(report.field, 'joinedAt');
  assert.equal(report.path, 'staff.joinedAt');
  // 同一份 plan 里那条指到 currency 上的 source 一声不吭。
  assert.ok(!findings.some(row => row.field === 'payout'));
});

test('查不到那一列时不出声 —— 答不上来的门报的是自己的模型缺口', () => {
  const { findings, examined } = numericReferences({
    entities,
    views: [{ id: 'v', entities: ['Shift'], metrics: [{ label: 'x', entity: 'Shift', aggregate: 'sum', field: 'noSuchColumn' }] }],
  });
  assert.equal(examined, 1);
  assert.deepEqual(findings, []);
});

test('modelFromContract 读 contract.ts 的形状(type / relationEntity)', () => {
  const { findings } = numericReferences(modelFromContract({
    entities: [{ name: 'Shift', label: '排班', fields: [{ name: 'startAt', label: '开始时间', type: 'datetime' }] }],
    views: [{ id: 'v', entities: ['Shift'], periodicGrid: { rowEntity: 'Staff', contextEntity: 'Period', valueFields: ['startAt'] } }],
  }));
  // 每一格画的是 `<input type="number">`,行是 `view.entities[0]` 的记录。
  assert.equal(findings.length, 1);
  assert.equal(findings[0].site, 'periodicGrid.valueFields');
  assert.equal(findings[0].entityLabel, '排班');
  assert.equal(findings[0].fieldLabel, '开始时间');
});

// 门本体:读得出契约就答,读不出就说读不出 —— 不自己编一个「通过」。
test('门在一个真的目录上跑通,fail 的报文说清了实体.字段(类型)与视图 id', async () => {
  const root = await scratchDir('numeric-references-');
  try {
    await mkdir(path.join(root, 'client/src'), { recursive: true });
    const contract = {
      entities: [{ name: 'Shift', label: '排班', fields: [
        { name: 'startAt', label: '开始时间', type: 'datetime' },
        { name: 'hours', label: '工时', type: 'number' },
      ] }],
      views: [{ id: 'roster', title: '排班表', entities: ['Shift'], schedule: { dateField: 'startAt', amountField: 'startAt' } }],
    };
    const write = async payload => writeFile(
      path.join(root, 'client/src/contract.ts'),
      `export const CONTRACT: AppContract = ${JSON.stringify(payload, null, 2)} as const;\n`,
    );
    await write(contract);
    const failed = await numericReferenceGate(root);
    assert.equal(failed.gate, 'numeric-references');
    assert.equal(failed.status, 'fail');
    const said = failed.problems.join('\n');
    assert.match(said, /Shift\.startAt\(datetime\)/u, '报文要说清是哪个实体的哪一列、声明成了什么');
    assert.match(said, /roster/u, '以及哪个视图');
    assert.match(said, /排班 · 开始时间/u, '用产品自己的说法再说一遍');
    assert.match(failed.fix, /改指到真正的量|删掉/u, 'fix 要指出两条出路');
    assert.match(failed.detail, /domain-plan\.json/u, '这次没查 rollup / reports,要说出来');

    // 改指到真正的量,同一道门放行。
    await write({ ...contract, views: [{ ...contract.views[0], schedule: { dateField: 'startAt', amountField: 'hours' } }] });
    const passed = await numericReferenceGate(root);
    assert.equal(passed.status, 'pass');
    assert.match(passed.detail, /1 个按数字读的引用位/u);

    // 删掉这个键,也放行 —— 而且要说清一个引用位都没有,不是「查过了都对」。
    await write({ ...contract, views: [{ ...contract.views[0], schedule: { dateField: 'startAt' } }] });
    const empty = await numericReferenceGate(root);
    assert.equal(empty.status, 'pass');
    assert.match(empty.detail, /没有声明任何按数字读的引用位/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('读不出契约时报 fail 并说出为什么,不假装通过', async () => {
  const root = await scratchDir('numeric-references-');
  try {
    const row = await numericReferenceGate(root);
    assert.equal(row.status, 'fail');
    assert.match(row.detail, /读不出 client\/src\/contract\.ts/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// 标定写在文件头的注释里,这里把它钉住:注释里的数字与真的跑一遍必须一致,否则下一个人读到的
// 是一个已经过期的理由。「本仓库反复付过学费的形状」是一道从不开口的门 —— 73 个引用位真的
// 被解析、查表、比过类型,这一条就是它不空的证据。
test('417 个出厂包:检查 73 个引用位,命中 0', async () => {
  // `allPacks()` 而不是 `readdir(packsDir())`：装好的包里语料被合成一条
  // `precomputed/packs.jsonl.gz` 并删掉了目录，逐文件遍历在接收方那里要么 ENOENT，
  // 要么被一个 `.catch(() => [])` 变成「扫了 0 个包，绿」。见 `paths.mjs` 头注释。
  const packs = await allPacks();
  assert.equal(packs.length, 417);
  let examined = 0;
  const hits = [];
  for (const pack of packs) {
    const out = numericReferences({
      entities: pack.entities ?? [], views: pack.views ?? [],
      queries: pack.queries ?? [], reports: pack.reports ?? [],
    });
    examined += out.examined;
    const name = pack.id ?? pack.packId ?? pack.name ?? '(未命名包)';
    for (const finding of out.findings) hits.push(`${name} ${finding.entity}.${finding.field}(${finding.type})`);
  }
  assert.equal(examined, 73, '语料上被检查的引用位数变了 —— 文件头的标定要重跑');
  assert.deepEqual(hits, [], `出厂包上命中了:${hits.join('、')} —— 逐条判定是真缺陷还是门写错了,别放宽门`);
});
