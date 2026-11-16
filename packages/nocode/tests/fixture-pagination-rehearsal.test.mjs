// 分页翻不翻得动 —— 第三条**数据体量**判据,而且这一条的归因我判错过一次。
//
// 我先在 `new-sKills/templates/web-db-user` 里查 `pageSize`,看见它只在 `business/types.ts`
// 声明、`record-table.tsx` 既不分页也不切片,就断言「分页功能不存在」,并把这个结论写进了提交
// `31431b53`。那个目录里的 `record-table.tsx` 没有任何视图引用,是死件。nocode 真正渲染列表的
// 是 `template-fragment/structures/entity-list-view.tsx`:第 705 行
// `paginateRecords(..., view.pageSize ?? PAGE_SIZE)`,第 1517 行整套上一页/下一页导航,
// PDF / XLSX / CSV 三条导出也都在。
//
// 所以缺的确实是**行数**。分页那段 JSX 的条件是 `pagination.pages > 1`,`PAGE_SIZE = 20`,
// 于是 21 行才看得见第二页。评审拿 12 行的目录既翻不了页也演练不了大目录检索,要求只能记成
// unverified —— 而 unverified 直接算 0 分。实测原话:「只播了 1 个商品,无法演练大目录检索」,
// `frappe-complex-03` 的 D1.2 拿 0。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { paginationRehearsalProblems } from '../scripts/fixture-quality.mjs';
import { repoFile } from './paths.mjs';

const rows = n => Array.from({ length: n }, (_, index) => ({ code: `P-${index + 1}` }));
const catalogue = (n, mode = 'initial-data') => [
  { entity: 'Product', identityField: 'code', mode, records: rows(n) },
];

test('刚好一页(20 行)时报 —— 差一行就有第二页,而这一行是分页与大目录检索的全部门票', () => {
  const problems = paginationRehearsalProblems(catalogue(20));
  assert.equal(problems.length, 1);
  assert.equal(problems[0].entity, 'Product');
  assert.match(problems[0].what, /pagination and large-catalogue search cannot be rehearsed/u);
  // 报的是「还差几行」而不是「你必须有 21 行」:行数上限是词表供给,不是策略。
  assert.match(problems[0].detail, /1 more row\(s\)/u);
});

test('21 行时不报 —— 这是 pages > 1 的第一个值,分页导航真的画出来了', () => {
  assert.deepEqual(paginationRehearsalProblems(catalogue(21)), []);
});

test('远超一页时不报', () => {
  assert.deepEqual(paginationRehearsalProblems(catalogue(57)), []);
});

test('半页(10 行)是够得着的下界,报,并算准还差 11 行', () => {
  const problems = paginationRehearsalProblems(catalogue(10));
  assert.equal(problems.length, 1);
  assert.match(problems[0].detail, /11 more row\(s\)/u);
});

test('不到半页的小表不问 —— 一张 3 行的字典表离分页十万八千里,问它是噪音', () => {
  assert.deepEqual(paginationRehearsalProblems(catalogue(9)), []);
  assert.deepEqual(paginationRehearsalProblems(catalogue(3)), []);
  assert.deepEqual(paginationRehearsalProblems(catalogue(0)), []);
});

test('只看 initial-data 分片 —— 别的 mode 不是评审要翻的那批行', () => {
  assert.deepEqual(paginationRehearsalProblems(catalogue(12, 'reference-data')), []);
  assert.deepEqual(paginationRehearsalProblems(catalogue(12, 'review')), []);
});

test('报文里带上页长和答题去处,不然作者不知道 20 是哪来的、也不知道去哪补', () => {
  const [problem] = paginationRehearsalProblems(catalogue(15));
  assert.match(problem.detail, /page size of 20/u);
  assert.match(problem.detail, /entity-list-view\.tsx/u);
  assert.match(problem.detail, /--review/u);
  // 补行有上限这件事必须写在报文里:硬播重复行会被 validateFixturePlan 整批退回。
  assert.match(problem.detail, /repeats one record is refused/u);
});

test('多张表各报各的,互不吞掉', () => {
  const problems = paginationRehearsalProblems([
    { entity: 'Product', identityField: 'code', mode: 'initial-data', records: rows(12) },
    { entity: 'Store', identityField: 'code', mode: 'initial-data', records: rows(4) },
    { entity: 'Sale', identityField: 'code', mode: 'initial-data', records: rows(33) },
  ]);
  assert.deepEqual(problems.map(item => item.entity), ['Product']);
});

test('空入参和缺 records 的分片不炸', () => {
  assert.deepEqual(paginationRehearsalProblems(undefined), []);
  assert.deepEqual(paginationRehearsalProblems([]), []);
  assert.deepEqual(
    paginationRehearsalProblems([{ entity: 'Product', mode: 'initial-data' }]),
    [],
  );
});

// 判据里的 20 是从 `.tsx` 抄来的常量,而 `.mjs` 引不动 `.tsx`,所以只能靠这一条钉住:那边改了
// 页长、这边没跟,门禁就会拿一个不存在的页长去算「还差几行」,报出来的数字全是错的 —— 而且
// 一个断言都不会红。同一个约定见 `seedListedIn` ↔ `listedIn`。
test('页长与 entity-list-view.tsx 的 PAGE_SIZE 对得上 —— 两处必须一起改', async () => {
  const source = readFileSync(
    await repoFile('no-code/dajgo-nocode/template-fragment/structures/entity-list-view.tsx'),
    'utf8',
  );
  const declared = source.match(/^const PAGE_SIZE = (\d+);$/mu);
  assert.ok(declared, 'entity-list-view.tsx 里找不到 `const PAGE_SIZE = <数字>;`');
  // 从报文里把门禁自己用的页长读回来,而不是再抄一遍字面量。
  const [problem] = paginationRehearsalProblems(catalogue(15));
  assert.match(problem.detail, new RegExp(`page size of ${declared[1]}\\b`, 'u'));
  // 顺手确认分页导航的出现条件还是 pages > 1 —— 「21 行才有第二页」全靠这一条。
  assert.match(source, /pagination\.pages > 1/u);
});
