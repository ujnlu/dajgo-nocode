// `query.measures` 是一条死声明。
//
// 服务端一直是对的:`contract-runtime.ts` 的 `executeDeclaredQuery` 真按 `definition.measures`
// 算 sum/avg/min/max/count,`router.ts` 的 `runQuery` 真返回 `{ records, measures }`,客户端的
// `useDeclaredQuery` 也真拿得到那个包。断的是两处:
//
//   1. `projectContract`(open-shell.mjs)的白名单里没有 `queries`,`AppContract` 里也没有这个键。
//      于是浏览器里 `CONTRACT.queries` 不存在 —— 渲染层**在类型上就拿不到**声明的指标是什么。
//      (`fixtures.mjs` 自己那句注释是旁证:「`CONTRACT.queries` 是空的,所以这里直接读 definition」。)
//   2. `dashboard-summary.tsx` 的 `StatTile({ entity })` 只收 entity。数字靠 `headlineFieldOf`
//      ——「第一个 currency 列」——**猜**出来,而不是从 View 自己声明的 `query.measures` 读。
//
// 后果是卡片答错了自己标题承诺的指标:一个叫「预算与实际差异对比」的页面整页没有一个差异数字,
// 因为「差异」是 `measures` 里的一条声明,而瓦片只会去加第一个金额列。
//
// 这个文件钉的是「声明接回去」这条线的两端:契约投影带出 `queries[].measures`,渲染层读它。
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

// 一个声明了 measures 的查询,和一个把它当作自己指标的 View。字段名是这个测试自己造的,
// 不来自任何题目——判据是「声明的那一条被读到了」,不是「认识某个业务词」。
function app() {
  return {
    entities: [{
      name: 'Ledger',
      label: '台账',
      fields: [
        // 第一个金额列。`headlineFieldOf` 猜出来的就是这一列——而它不是声明的指标。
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
        { id: 'variance', label: '差异合计', aggregate: 'sum', field: 'varianceAmount' },
        { id: 'rows', label: '条目数', aggregate: 'count' },
      ],
    }],
    views: [{
      id: 'variance-board',
      type: 'Dashboard',
      entity: 'Ledger',
      title: '预算与实际差异对比',
      query: 'ledger-variance',
      columns: ['plannedAmount', 'actualAmount'],
    }],
    roles: { roles: { admin: { access: '*' } } },
  };
}

test('契约投影把 queries[].measures 带到客户端', () => {
  const contract = projectContract({ app: app() });
  assert.ok(Array.isArray(contract.queries),
    'CONTRACT.queries 不存在,渲染层在类型上就拿不到声明的指标是什么');
  const query = contract.queries.find(candidate => candidate.id === 'ledger-variance');
  assert.ok(query, '声明过的查询要能按 id 找回来——View 引用的就是这个 id');
  assert.equal(query.label, '差异对照');
  assert.deepEqual(query.measures, [
    { id: 'variance', label: '差异合计', aggregate: 'sum', field: 'varianceAmount' },
    { id: 'rows', label: '条目数', aggregate: 'count' },
  ], 'measures 要原样带过来:id 是服务端返回的那个包的键,label 是印在卡上的字');
});

test('AppContract 声明了 queries,否则 contract.ts 编译不过', async () => {
  const types = await readFile(await templateFile('client', 'src', 'business', 'types.ts'), 'utf8');
  assert.match(types, /readonly queries\?: readonly QueryContract\[\]/u,
    'AppContract 上要有 queries——白名单投影出来的键,类型不认就是 TS2353');
  assert.match(types, /export type QueryContract = \{/u,
    '查询的形状要有名字,渲染层才引得到');
  assert.match(types, /readonly measures\?: readonly \{/u);
});

test('没声明 measures 的查询不会凭空多出一个空数组', () => {
  const bare = app();
  delete bare.queries[0].measures;
  const contract = projectContract({ app: bare });
  const query = contract.queries.find(candidate => candidate.id === 'ledger-variance');
  assert.equal(query.measures, undefined,
    '缺席就是缺席:一个空的 measures 会让渲染层以为「声明了但一条都没有」,那是另一回事');
});

// 渲染层那一端。`.tsx` 进不了 node:test,所以判据写在源码上——和这个仓库其它渲染器规则
// 一样(见 dashboard-figures.test.mjs 的同一条理由)。
test('瓦片从 view.query 的声明读数字,而不是从列类型猜', async () => {
  const source = await structure('dashboard-summary.tsx');
  assert.match(source, /\.measures/u,
    '`.measures` 在整个客户端一次都没出现过——这条声明在渲染层是死的');
  assert.match(source, /export function SummaryTiles\(\{\s*entities,\s*query\s*\}/u,
    'SummaryTiles 只收 entities 的话,View 自己声明的 query 根本传不进来');
  assert.match(source, /declaredMeasuresFor|declaredMeasures/u,
    '要有一处把「这个 View 声明了哪些指标」答出来,而不是每张卡各猜一次');
});

test('声明了 measures 的 View 不再走猜列那条路', async () => {
  const source = await structure('dashboard-summary.tsx');
  const code = source.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  // 猜列那条路留着——向后兼容,没声明 measures 的旧视图要照旧可用。但它必须在声明缺席时才走。
  assert.match(code, /headlineFieldOf/u, '猜列那条路要留着:没声明 measures 的视图靠它');
  assert.match(source, /MeasureTile|DeclaredMeasureTile/u,
    '声明出来的指标要有自己的一张卡,而不是塞回那张猜列的卡里');
});

test('dashboard-view 把 View 自己的 query 交给瓦片', async () => {
  const source = await structure('dashboard-view.tsx');
  assert.match(source, /<SummaryTiles entities=\{entities\} query=\{view\.query\}/u,
    'View 手上就有 query,不传下去就等于渲染层没得选');
});
