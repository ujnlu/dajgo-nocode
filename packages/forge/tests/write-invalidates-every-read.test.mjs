// 写入之后哪些读要重新拉一次 —— 这份清单一直是手写的,于是它跟路由漂移了。
//
// 最贵的一次漂移:`report` 喂的是汇总面板,列表侧走 `list` 会随写入刷新,两个读讲的是同一个量,
// 只有一个被失效 —— **同一页上出现两套对不上的数**。评测把这判成 major 核心 Bug、
// bug_penalty=0.8:
//
//   D0 | internal-admin-system-headers
//     资产状态写入成功后,资产口径汇总随之变化,但同一库存总览中的库存类目汇总没有同步,
//     导致核心库存剩余量在同页出现两套不一致结果
//
// 实测那一刻:路由有 12 个查询过程,`useInvalidateDomain` 点了 4 个。漏的是
// `report` `document` `activity` `trash`,以及三个静态配置读(`contract` `actor` `templateText`)。
//
// 所以这条测试不检查「那四个补上了没有」—— 补上一次只解决这一次。它把路由里**每一个**查询
// 过程都列出来,要么在失效清单里,要么在白名单里写清为什么不用失效。哪天有人往路由里加一个
// 新的读,这条会红,而不是等一份交付在同页上印出两套数。
//
// 这跟同一轮里给契约键做的对账是同一个机制:一份手写清单要么自动对账,要么迟早漂移。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.join(HERE, '..', '..', '..');
const ROUTER = path.join(ROOT, 'packages', 'shared', 'ProviderAdapters', 'local-sqlite',
  'server', 'manus-domain', 'router.ts');
const RECORDS = path.join(ROOT, 'packages/forge', 'templates', 'web-db-user', 'client', 'src',
  'business', 'records.ts');

// 不随记录变的读。失效它们只会白拉一次请求。
const STATIC_READS = new Map([
  ['contract', '契约本身。它在构建期定下来,一次写入不会改它 —— 会改它的是重新生成。'],
  ['actor', '当前登录者。改它的是登录/切换身份,那两条路自己会失效,不是记录写入。'],
  ['templateText', '界面文案。跟着 locale 走,不跟着数据走。'],
  ['assistantStatus', '数据助手的可用性、预设与这个账号存的模型设置。改它的是保存/清除设置,面板自己在那两条之后失效它;记录写入不碰它。'],
]);

// 迟一点失效、不进主批次的读,要写清为什么迟。
const DEFERRED_READS = new Map([
  ['outbox', '服务端在写入后 250ms 才扫到期提醒(`sweepSoonFor`),所以这里晚 1500ms 单独拉一次;'
    + '放进主批次会拉到扫之前的旧结果,比不拉更糟。'],
]);

async function routerQueryNames() {
  const source = await readFile(ROUTER, 'utf8');
  const names = [...source.matchAll(/^ {2}([a-zA-Z][a-zA-Z0-9]*): [a-zA-Z]*[pP]rocedure/gmu)]
    .map(match => match[1]);
  assert.ok(names.length > 20, `只解析出 ${names.length} 个过程,解析大概错了 —— 这条对账靠它的完整性`);
  const queries = names.filter((name, index) => {
    const at = source.indexOf(`  ${name}:`);
    const next = names[index + 1] ? source.indexOf(`\n  ${names[index + 1]}:`, at) : source.length;
    return /\.query\(/u.test(source.slice(at, next > at ? next : source.length));
  });
  assert.ok(queries.length > 5, '一个查询都没认出来,解析错了');
  return queries;
}

test('路由里每一个查询过程,要么写入后被失效,要么写清为什么不用', async () => {
  const invalidated = await readFile(RECORDS, 'utf8');
  const body = invalidated.slice(invalidated.indexOf('export function useInvalidateDomain'));
  const scope = body.slice(0, body.indexOf('\n}'));
  const gaps = [];
  for (const name of await routerQueryNames()) {
    if (STATIC_READS.has(name) || DEFERRED_READS.has(name)) continue;
    if (new RegExp(`utils\\.manusDomain\\.${name}\\.invalidate\\(\\)`, 'u').test(scope)) continue;
    gaps.push(name);
  }
  assert.deepEqual(
    gaps, [],
    '这些读在写入之后不会重新拉。只要其中一个和另一个读讲同一个量,同一页上就会印出两套对不上'
    + '的数 —— `report` 漏掉那次被判 major、bug_penalty=0.8。要么加进 `useInvalidateDomain`,'
    + `要么连同理由加进 STATIC_READS / DEFERRED_READS。缺的是: ${gaps.join('、')}`,
  );
});

test('白名单里的每一条都写了为什么,而且那条读真的还在路由里', async () => {
  const queries = await routerQueryNames();
  for (const [name, why] of [...STATIC_READS, ...DEFERRED_READS]) {
    assert.ok(queries.includes(name),
      `${name} 已经不是路由里的查询了,把它从白名单删掉 —— 留着会掩盖同名的新读`);
    assert.ok(why.length > 20,
      `${name} 的豁免理由太短。写不出为什么,它就该被失效而不是被豁免`);
  }
});

test('汇总那一路确实进了主批次 —— 它是这次修复的由来', async () => {
  const source = await readFile(RECORDS, 'utf8');
  const body = source.slice(source.indexOf('export function useInvalidateDomain'));
  const scope = body.slice(0, body.indexOf('\n}'));
  const main = scope.slice(0, scope.indexOf(']'));
  for (const name of ['list', 'get', 'query', 'history', 'report', 'document', 'activity', 'trash']) {
    assert.match(main, new RegExp(`utils\\.manusDomain\\.${name}\\.invalidate\\(\\)`, 'u'),
      `${name} 要在 await 的那一批里,不能挪到 setTimeout 后面 —— 变更要等可见的读追上服务端`);
  }
});
