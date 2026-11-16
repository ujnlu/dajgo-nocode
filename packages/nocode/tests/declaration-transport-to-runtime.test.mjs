import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { sharedFile } from './paths.mjs';

// 声明**到得了运行时**，不只是「求值器算得对」。
//
// R15 Lane D 实测：`rollup`/`formula` 的求值器一直是对的，`rollup-fields.ts` 连
// `where.gte` 的数值范围都过了；`lookupField` 的求值器（`lookupValuesFor`）也是对的，
// `rollup-range-and-lookup.test.mjs` 有 20 条绿的在证明它。全都绿，而产品上那一格是 `—`。
//
// 断的是**中间那一段**：`domain-plan.mjs` 的 `compileField` 是一个白名单，它逐键抄
// `rollup`、`formula`、`currency`、`min`、`max`，然后在 `derived` 那一行把
// `field.derived || field.rollup || field.formula || field.valueTemplate` 折成
// `derived: true` —— 独独没有抄 `lookupField` 自己。于是一个声明齐全的字段到了
// `plan.ts` 里只剩 `{ derived: true }`，`lookupsOf()` 读不到 spec，返回 `[]`，
// 那一列永远算不出来，永远显示 `—`。
//
// 手写 pack 跑完整管道实测（工单 `设备巡检` 引用费率表 `RT-0001`，`rate = 12.5`）：
//   修之前：`查得费率` = `—`（六行全是 `—`）
//   修之后：`查得费率` = `12.5 / 7.25 / 33 / 21`（正是被引用那几行的 `rate`）
// 一行白名单的差别，而 `费率引用 RT-0001` 就在同一张详情面上、同一屏里显示着。
//
// `compileField` 那段注释自己写着这件事：「`compileField` is an allowlist, so a `rollup`
// that did not pass through here reached the pack, the brief and every gate, and then
// vanished on its way to the runtime — which is the silent half of the failure this key
// exists to end.」`rollup` 那次被人补上了，`lookupField` 这次没有。
//
// 所以这里断言的不是求值，是**过境**：每一个服务端会去读的声明键，都必须能从
// `compileField` 里出来。求值器的测试再多也照不到这一段——它们全都是直接把 spec 喂给函数，
// 而产品里没有人手动喂 spec。
const planSource = await readFile(await sharedFile('scripts/domain-plan.mjs'), 'utf8');
const rollupSource = await readFile(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/rollup-fields.ts'), 'utf8');
const { lookupsOf, rollupsOf } = await import(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/rollup-fields.ts'));

// 服务端逐字段去找的那些键。列表不是手抄的：`lookupsOf`/`rollupsOf` 自己读哪个键，
// 就是这里要求过境的哪个键。
const RUNTIME_READ_KEYS = ['rollup', 'formula', 'lookupField'];

test('服务端会读的每一个字段级声明键，compileField 都得抄过去', () => {
  const start = planSource.indexOf('function compileField');
  assert.notEqual(start, -1, 'compileField 没找到，这条测试自己坏了');
  // 到下一个顶层 `function` 为止 —— 不要写死字符数。那个函数实测 6804 字符，先前写 4000 的
  // 版本把已经在白名单上的 `rollup`/`formula` 也一起误报成缺失。一条把对的说成错的测试比
  // 没有测试更糟：它教会读者忽略它。
  const end = planSource.indexOf('\nfunction ', start + 10);
  const compileField = planSource.slice(start, end === -1 ? undefined : end);

  const missing = RUNTIME_READ_KEYS.filter(key => !compileField.includes(`field.${key}`));
  assert.deepEqual(missing, [],
    `这些键服务端会读，但 compileField 没有把它们抄进 plan —— 声明到不了运行时，`
    + `那一列会永久显示 "—"：${missing.join(', ')}`);
});

// 上面那条读的是源码，会被改名绕开。这一条读的是行为：把一个只声明了 `lookupField`
// 的字段送进 `lookupsOf`，它必须认出来。两条一起，才既盯住过境、也盯住取用。
test('lookupsOf 认得齐全的 lookupField 声明', () => {
  const found = lookupsOf({ fields: [
    { name: 'ratePulled', derived: true, lookupField: { entity: 'RateTable', via: 'rateRef', field: 'rate' } },
  ] });
  assert.equal(found.length, 1);
  assert.deepEqual(found[0], {
    name: 'ratePulled',
    spec: { entity: 'RateTable', via: 'rateRef', field: 'rate' },
  });
});

// 折成 `derived: true` 之后剩下的那个形状 —— 也就是修之前 plan.ts 里真实的那一行。
// 它必须**读不出** lookup，否则上面的红/绿对比就不成立，这条测试也就没有意义。
test('只剩 derived: true 的字段读不出任何 lookup —— 这正是那一格显示 — 的原因', () => {
  assert.deepEqual(lookupsOf({ fields: [
    { name: 'ratePulled', derived: true, logicalType: 'number', sourceType: 'number' },
  ] }), []);
  assert.deepEqual(rollupsOf({ fields: [
    { name: 'lineTotal', derived: true, logicalType: 'number', sourceType: 'number' },
  ] }), []);
});

// `rollup` 与 `formula` 是同一个白名单上已经过境的两个键。它们在这里是**对照组**：
// 如果哪天有人把整段白名单重写了，这两条会和上面那条一起红，读的人就知道是白名单坏了，
// 不是 lookupField 一个键的事。
test('对照组：rollup 与 formula 确实已经在白名单上', () => {
  for (const key of ['rollup', 'formula']) {
    assert.match(planSource, new RegExp(`field\\.${key}\\b`),
      `${key} 不在 compileField 里 —— 白名单被重写过，整条过境链都要重新核`);
  }
});

// `where` 的数值范围是 R12 报「做了」而 R15 实测**真的做了**的那一项：
// `设备巡检` 的 `大额明细笔数`（`gte: 5000`）在浏览器里渲染成 `2`，
// 而它的四条明细是 8000 / 1200 / 6000 / 900 —— 恰好两条达标。
// derive 的 integrityByDeclaration 却报「既没有 notIn 也没有 equals，读出来是不过滤」，
// 那句话是**假警报**：范围判据在 `rollupWhere` 里，plan 里也带着。
test('rollupWhere 带数值范围判据 —— derive 报的「不过滤」是假警报', () => {
  for (const op of ['gte', 'gt', 'lte', 'lt']) {
    assert.match(rollupSource, new RegExp(`\\b${op}\\b`),
      `rollup 的 where 读不出 ${op}，「只算金额大于 X 的」表达不了`);
  }
});
