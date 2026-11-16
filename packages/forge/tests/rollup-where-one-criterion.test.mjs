// 两道门对同一份 `rollup.where` 不许说相反的话。
//
// R16 之前它们说的就是相反的话,而**假的那句更显眼**:
//
// - `derive-domain.mjs` 的 `integrityByDeclaration` 只认 `notIn`/`equals`,于是对
//   `{field:'amount', gte:5000}` 报「既没有 `notIn` 也没有 `equals`,读出来是「不过滤」」。
//   这句话出现在 `derive` **自己的回执**里 —— 作者先看到的就是它。
// - `derive-precheck.mjs` 的 `NOCODE_ROLLUP_WHERE_INERT` 在 R16 按运行时对齐过,
//   对同一份声明说「通过」。
//
// R15 Lane D 用真 Chromium 证过哪一句是真的:四条明细 8000/1200/6000/900,
// `{field:'amount', gte:5000}` 渲染成 `2`。声明是对的,像素是对的,那句话是假的。
//
// R16 修好了 nocode 一侧却把判据抄了第二份;R17 把两侧收到
// `packages/forge/scripts/lib/rollup-where-clauses.mjs` 一份上。这个文件钉住的是**那件事本身**:
// 不是「两处各自答对了」,而是「两处的答案来自同一个函数」—— 一份长得一样的第二份实现会在
// 下一次改动时重新分岔,而这个仓库为这个形状已经翻过四次船。
//
// 三条真阳性必须**继续**报:`gte: NaN`(和 NaN 比大小恒 false,整列静默变 0)、
// `in: []`(空集合是读不懂的声明,不是「什么都不算」)、以及只有一个 `field` 没有判据。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { deriveDomain } from '../scripts/derive-domain.mjs';
import { whereClausesRead } from '../scripts/lib/rollup-where-clauses.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '../../..');

const payloadWith = where => ({
  name: '经销商销售',
  locale: 'zh-CN',
  entities: [
    {
      name: 'Sale',
      label: '销售单',
      fields: [
        { name: 'code', label: '单号', type: 'text' },
        {
          name: 'state', label: '状态', type: 'status',
          options: [{ value: '待处理' }, { value: '已提交' }],
        },
        {
          name: 'total', label: '总额', type: 'currency', derived: true,
          rollup: {
            entity: 'SaleItem', via: 'sale', aggregate: 'sum', field: 'amount', where,
          },
        },
      ],
    },
    {
      name: 'SaleItem',
      label: '销售条目',
      fields: [
        { name: 'label', label: '条目', type: 'text' },
        { name: 'sale', label: '销售单', type: 'relation', relationEntity: 'Sale' },
        { name: 'amount', label: '金额', type: 'currency' },
        {
          name: 'itemState', label: '条目状态', type: 'status',
          options: [{ value: '有效' }, { value: '已取消' }],
        },
      ],
    },
  ],
});

async function echoFor(where) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-where-'));
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/brief.json'), JSON.stringify({
    domain: { generationLocale: { locale: 'zh-CN', languageSource: 'named' } },
  }));
  const result = await deriveDomain(root, payloadWith(where), {
    prompt: '经销商销售单与销售条目管理',
  });
  const found = JSON.stringify(result)
    .match(/"integrityByDeclaration":(\{.*?"decide":"[^"]*"\})/su);
  return found ? JSON.parse(found[1]) : null;
}

// 运行时真的接受的五种写法。每一条都曾经被 derive 的回执报成缺陷。
const ACCEPTED = [
  ['gte 一个有限数', { field: 'amount', gte: 5000 }],
  ['gt 一个有限数', { field: 'amount', gt: 0 }],
  ['lte 一个有限数', { field: 'amount', lte: 100 }],
  ['lt 一个有限数', { field: 'amount', lt: 100 }],
  ['in 一个非空数组', { field: 'itemState', in: ['有效'] }],
  ['notIn 一个数组', { field: 'itemState', notIn: ['已取消'] }],
  ['equals', { field: 'itemState', equals: '有效' }],
];

// 运行时真的丢掉的三种。丢掉的后果是那一列静默退回「每一行都算」。
const REJECTED = [
  ['gte: NaN —— 和 NaN 比大小恒 false,整列静默变 0', { field: 'amount', gte: Number.NaN }],
  ['in: [] —— 空集合是读不懂的声明,不是「什么都不算」', { field: 'itemState', in: [] }],
  ['只有一个 field,一个判据都没有', { field: 'itemState' }],
];

for (const [name, where] of ACCEPTED) {
  test(`运行时接受的写法不被 derive 冤枉:${name}`, async () => {
    const echo = await echoFor(where);
    assert.ok(echo, '写了 where 就该有回执');
    assert.equal(echo.dropped, undefined,
      `运行时接受这条声明,derive 的回执不许说它没落地 —— `
      + `R15 用真 Chromium 证过 gte:5000 渲染成 2`);
    assert.ok(echo.landed?.length > 0, '落地了就要回执出来');
  });
}

for (const [name, where] of REJECTED) {
  test(`运行时真的丢掉的照旧报:${name}`, async () => {
    const echo = await echoFor(where);
    assert.ok(echo?.dropped?.some(line => line.includes('rollup.where')),
      '这条声明在运行时被丢掉,那一列会静默退回「每一行都算」—— 必须继续报');
    assert.equal(echo.landed, undefined, '没落地就不该出现在 landed 里');
  });
}

test('判据逐行对齐运行时权威 rollup-fields.ts 的 rollupWhere()', async () => {
  // 权威是 TypeScript,裸 node 进程 import 不了,所以这里比的是那四行接受条件的**文本**
  // 还在不在。它被改动过时这条会红,而红的意义是「回去看共享模块要不要跟着改」。
  const authority = await readFile(path.join(
    REPO,
    'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/rollup-fields.ts',
  ), 'utf8');
  const rollupWhere = authority.slice(
    authority.indexOf('function rollupWhere('),
    authority.indexOf('const AGGREGATES'),
  );
  assert.ok(rollupWhere.includes("for (const bound of ['gt', 'gte', 'lt', 'lte'] as const)"),
    '四个数值界是同一批');
  assert.ok(rollupWhere.includes("typeof value === 'number' && Number.isFinite(value)"),
    'NaN 不算一个界 —— 共享模块的 Number.isFinite 就是照这一行写的');
  assert.ok(rollupWhere.includes('Array.isArray(inside) && inside.length > 0'),
    '空 in 不算一个判据');
  assert.ok(rollupWhere.includes('Array.isArray(notIn)'), 'notIn 只要是数组就算');
  assert.ok(rollupWhere.includes('equals !== undefined'), 'equals 只要不是 undefined 就算');
  assert.ok(rollupWhere.includes('Object.keys(clause).length > 1'),
    '一个字段名加零个判据才是「什么也没说」');
});

test('两道门读的是同一个函数,不是两份长得一样的代码', async () => {
  // 这是这个文件真正钉住的东西。两处各自答对了不够 —— 一份第二份实现会在下一次改动时
  // 重新分岔,而分岔的表现就是本轮修的这个缺陷:同一份 where,两句相反的话。
  const shared = path.resolve(REPO, 'packages/forge/scripts/lib/rollup-where-clauses.mjs');
  const derive = await readFile(path.resolve(REPO, 'packages/forge/scripts/derive-domain.mjs'), 'utf8');
  const precheck = await readFile(path.resolve(
    REPO, 'packages/nocode/scripts/derive-precheck.mjs'), 'utf8');

  assert.ok(derive.includes("from './lib/rollup-where-clauses.mjs'"),
    'derive 一侧必须 import 共享判据');
  assert.ok(precheck.includes("'scripts/lib/rollup-where-clauses.mjs'"),
    'nocode 一侧必须经 forgeRoot() 解析到同一份共享判据');

  // 两侧都不许自己留一份 `Number.isFinite` 的边界判断 —— 那正是第二份实现的样子。
  for (const [name, source] of [['derive-domain.mjs', derive], ['derive-precheck.mjs', precheck]]) {
    assert.ok(!/typeof value === 'number' && Number\.isFinite\(value\)/u.test(source),
      `${name} 不许自己再抄一份数值界判断,那一份必须只在共享模块里`);
  }

  // 共享模块自己就是那唯一一份。
  const sharedSource = await readFile(shared, 'utf8');
  assert.ok(sharedSource.includes("typeof value === 'number' && Number.isFinite(value)"),
    '共享模块是这条规则在 .mjs 一侧的唯一落点');

  // 两处互指:下一个改这条规则的人从任意一侧都能找到另一侧。
  assert.ok(sharedSource.includes('rollup-fields.ts'), '共享模块要指回运行时权威');
  assert.ok(sharedSource.includes('derive-precheck.mjs') && sharedSource.includes('derive-domain.mjs'),
    '共享模块要点出它的两个读者');
  assert.ok(derive.includes('rollup-where-clauses.mjs') && derive.includes('derive-precheck.mjs'),
    'derive 一侧的注释要指向共享模块与另一道门');
  assert.ok(precheck.includes('rollup-where-clauses.mjs') && precheck.includes('derive-domain.mjs'),
    'nocode 一侧的注释要指向共享模块与另一道门');
});

test('共享判据本身:接受与丢弃逐条', () => {
  assert.deepEqual(whereClausesRead({ field: 'amount', gte: 5000 }), ['gte']);
  assert.deepEqual(whereClausesRead({ field: 'amount', gte: Number.NaN }), []);
  assert.deepEqual(whereClausesRead({ field: 'amount', gte: Number.POSITIVE_INFINITY }), []);
  assert.deepEqual(whereClausesRead({ field: 's', in: ['a'] }), ['in']);
  assert.deepEqual(whereClausesRead({ field: 's', in: [] }), []);
  assert.deepEqual(whereClausesRead({ field: 's', notIn: [] }), ['notIn']);
  assert.deepEqual(whereClausesRead({ field: 's', equals: undefined }), []);
  assert.deepEqual(whereClausesRead({ field: 's', equals: null }), ['equals']);
  assert.deepEqual(whereClausesRead({ field: 's' }), []);
  assert.deepEqual(whereClausesRead({ gte: 1 }), [], '没有 field 就什么都没说');
  // 一句读不懂的 gte 不该把它旁边读得懂的 equals 一起丢掉 —— 运行时逐个判据各自读。
  assert.deepEqual(whereClausesRead({ field: 's', gte: Number.NaN, equals: 'x' }), ['equals']);
});
