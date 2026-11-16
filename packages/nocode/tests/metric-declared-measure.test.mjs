// `metrics` 抢在 `query.measures` 前面,把上一轮那条修复整条绕开。
//
// 上一轮把 `query.measures` 接进了客户端:`projectContract` 带出 `CONTRACT.queries`,
// `dashboard-summary.tsx` 有了 `declaredMeasuresFor()` 和 `MeasureTile`,数字取服务端算好的
// 那一个。那条修复是对的——但它只挂在 `SummaryTiles` 这一支。
//
// `dashboard-view.tsx` 的分岔是这样写的:
//
//     view.metrics && view.metrics.length > 0
//       ? <MetricTiles metrics={view.metrics} />        // 声明了 metrics 走这条
//       : <SummaryTiles entities query={view.query} />  // 上一轮的修复在这条
//
// 而 `metrics` 恰恰是「这一页要哪几个数字」最自然、也是既有官方的写法(语料里 88 个 View
// 在用)。一个 View 只要写了 `metrics`,就永远走不到 `MeasureTile` 那一支。于是:
//
//   1. 作者在每条 metric 上写的 `measure`(指向 `queries[].measures[].id`)不在
//      `projectContract` 的白名单里,**静默丢掉**,一路绿灯到验收;
//   2. 没有 `field` 的 metric 于是落进 `MetricTile` 的 `aggregate === 'count' || !field`
//      分支,印出 `String(records.length)` —— 五张标题各异的卡印同一个行数;
//   3. 就算 `measure` 不丢,`MetricTile` 也不读 `measures`:它在客户端用 `records` 重算,
//      而 `usePanelRecords` 返回的 `measures` 就在它手上。
//
// 判据是「同时声明了两条路,屏上出的是哪一个」:payload 里给一个 Dashboard 同时写
// `query`(带 measures)和 `metrics`(每条指名一条 measure),声明的那个数字必须赢。
//
// 字段名、指标名、id 全是这个测试自己造的,不来自任何题目——判据是「声明的那一条被读到了」。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { forgeFile, templateFile } from './paths.mjs';

const { projectContract } = await import(pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')));

const structure = async name => readFile(
  path.join(path.dirname(path.dirname(new URL(import.meta.url).pathname)),
    'template-fragment/structures', name),
  'utf8',
);

// 一个 Dashboard,两条声明路同时在:`query` 指向一个写了 measures 的查询,
// `metrics` 每条指名其中一条 measure。这就是 lane 给的最小判据。
function app() {
  return {
    entities: [{
      name: 'Ledger',
      label: '台账',
      fields: [
        // 第一个金额列,`headlineFieldOf` 会猜到它——而它不是任何一条声明的指标。
        { name: 'plannedAmount', label: '计划额', type: 'currency' },
        { name: 'actualAmount', label: '实际额', type: 'currency' },
        { name: 'varianceAmount', label: '差异额', type: 'currency' },
      ],
    }],
    queries: [{
      id: 'ledger-variance',
      label: '差异对照',
      source: 'Ledger',
      measures: [
        { id: 'planned-total', label: '计划合计', aggregate: 'sum', field: 'plannedAmount' },
        { id: 'variance-total', label: '差异合计', aggregate: 'sum', field: 'varianceAmount' },
        { id: 'row-count', label: '条目数', aggregate: 'count' },
      ],
    }],
    views: [{
      id: 'variance-board',
      type: 'Dashboard',
      entity: 'Ledger',
      title: '预算与实际差异对比',
      query: 'ledger-variance',
      columns: ['plannedAmount', 'actualAmount'],
      // 作者写的就是这个形状:一条 metric = 一张卡,label 是自己的字,`measure` 说清这张卡
      // 要的是哪一条声明出来的数字。
      metrics: [
        {
          label: '计划总额合计', entity: 'Ledger', aggregate: 'sum',
          query: 'ledger-variance', measure: 'planned-total',
        },
        {
          label: '差异金额合计', entity: 'Ledger', aggregate: 'sum',
          query: 'ledger-variance', measure: 'variance-total',
        },
        {
          label: '条目数', entity: 'Ledger', aggregate: 'count',
          query: 'ledger-variance', measure: 'row-count',
        },
      ],
    }],
    roles: { roles: { admin: { access: '*' } } },
  };
}

function metricsOf(contract) {
  return contract.views.find(view => view.id === 'variance-board').metrics;
}

test('metric 指名的那条 measure 到得了客户端', () => {
  const metrics = metricsOf(projectContract({ app: app() }));
  assert.equal(metrics.length, 3);
  assert.deepEqual(metrics.map(metric => metric.measure),
    ['planned-total', 'variance-total', 'row-count'],
    '`measure` 不在白名单里就被静默丢掉,于是瓦片没有任何办法知道该读服务端返回包的哪个键'
    + '——而丢的这一步没有任何一处报错,一路绿灯到验收');
});

test('metric 指名 measure 时,声明的口径赢过被改写的 aggregate', () => {
  const metrics = metricsOf(projectContract({ app: app() }));
  const variance = metrics.find(metric => metric.measure === 'variance-total');
  assert.equal(variance.aggregate, 'sum',
    '作者写 sum、投影改写成 count,后果是一张写着「差异金额合计」的卡印出行数');
  assert.equal(variance.field, 'varianceAmount',
    '`field` 该从它指名的那条 measure 上补齐:格式化要靠它拿 currency,'
    + '而 `metrics[]` 上作者已经用 `measure` 说过是哪一条了');
});

test('measure 指向查询里不存在的 id 时丢掉,而不是让瓦片去读一个空键', () => {
  const bad = app();
  bad.views[0].metrics = [{
    label: '不存在的指标', entity: 'Ledger', aggregate: 'sum',
    query: 'ledger-variance', measure: 'no-such-measure',
  }];
  const [metric] = metricsOf(projectContract({ app: bad }));
  assert.equal(metric.measure, undefined,
    '读一个服务端不会返回的键只会拿到 undefined,那印出来是 `—`,而作者拿不到任何提示;'
    + '丢掉它,瓦片就退回它一直在走的那条兜底路');
});

test('没指名 measure 的旧 metric 一个键都不多长', () => {
  const legacy = app();
  legacy.views[0].metrics = [
    { label: '计划额合计', entity: 'Ledger', aggregate: 'sum', field: 'plannedAmount' },
  ];
  const [metric] = metricsOf(projectContract({ app: legacy }));
  assert.equal(metric.measure, undefined, '缺席就是缺席——向后兼容那一半');
  assert.equal(metric.field, 'plannedAmount', '它自己写的 field 不许被动');
  assert.equal(metric.aggregate, 'sum');
});

test('metric 没写 query 就不认 measure:没有查询就没有服务端算好的那个包', () => {
  const orphan = app();
  orphan.views[0].metrics = [
    { label: '差异金额合计', entity: 'Ledger', aggregate: 'sum', measure: 'variance-total' },
  ];
  const [metric] = metricsOf(projectContract({ app: orphan }));
  assert.equal(metric.measure, undefined,
    '`measures` 只在 `manusDomain.query` 的返回包里,`list` 那条路没有它');
});

test('AppContract 认识 metrics[].measure,否则 contract.ts 编译不过', async () => {
  const types = await readFile(await templateFile('client', 'src', 'business', 'types.ts'), 'utf8');
  const metrics = types.slice(types.indexOf('readonly metrics?:'), types.indexOf('readonly filterFields?:'));
  assert.match(metrics, /readonly measure\?: string/u,
    '投影出来的键类型不认就是 TS2353,而这个错只有真跑一次 scaffold 的 typecheck 才看得见');
});

// 渲染层那一端。`.tsx` 进不了 node:test,所以判据写在源码上——和这个仓库其它渲染器规则
// 一样(见 `declared-measures-wiring.test.mjs` 与 `dashboard-figures.test.mjs` 的同一条理由)。
test('MetricTile 指名了 measure 就读服务端那个数,不在客户端重算', async () => {
  const source = await structure('dashboard-summary.tsx');
  const code = source.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.match(code, /measures\[\s*metric\.measure\s*\]/u,
    '`usePanelRecords` 已经把 `measures` 递到 `MetricTile` 手上了,而它一次都没读——'
    + '同一个口径的第二份实现,用 `records` 重算');
  assert.match(code, /\bmeasures\b[\s\S]{0,200}?\}\s*=\s*usePanelRecords\(\s*metric\.entity/u,
    'MetricTile 得先把 `measures` 从 hook 里解出来');
});

test('没指名 measure 的 metric 照旧走 records 兜底', async () => {
  const code = (await structure('dashboard-summary.tsx'))
    .split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.match(code, /records\.reduce\(/u,
    '猜/算那条路要留着:416 个包里绝大多数 metric 一条 measure 都没指名,它们必须继续可用');
  assert.match(code, /measureAverage\(records/u,
    '兜底那条路的平均数仍按承载行算,不按页行数算');
});

test('分岔仍是 metrics 优先——metrics 是作者表达「这页要哪几个数」的既有写法', async () => {
  const source = await structure('dashboard-view.tsx');
  assert.match(source, /view\.metrics && view\.metrics\.length > 0/u,
    '反转优先级会把跨实体的 metric 静默丢掉(一条 metric 可以指向 View 自己不声明的实体),'
    + '也会丢掉作者写的标题和顺序。该修的是 MetricTile 读不读 measures,不是谁先谁后');
});
