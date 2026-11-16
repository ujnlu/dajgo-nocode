// 种子里评审/授权写下的值要在播种时活下来。
//
// round-9 实测的两条同源缺陷：
// 1. `buildPlannedFixtures` 对每条种子重放 `record_created` 工作流本意是替掉
//    `路径标识演示 1` 那类占位串，但 `Object.assign` 无条件覆盖 —— 12 行错峰的
//    `openedAt` 被 `{{ $now }}`（每行同一个 DEMO_EPOCH）盖成清一色「2026-01-01 00:00」，
//    而 reviewed 校验器明明白白收下了那些 ISO 值。
// 2. `--apply --reviewed` 的选项校验把 multiSelect 数组 `String()` 成「有线网络,布线」
//    再对表 —— 两个各自合法的值合起来反而不合法，单元素数组恰好又能过，
//    于是评审过的多选种子只能降成单选。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoFile } from './paths.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(root, '../..');
const read = async file => readFile(await repoFile(file), 'utf8');

const SEEDER = 'assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts';
const FIXTURES = 'no-code/dajgo-nocode/scripts/fixtures.mjs';

test('工作流重放只填空值与占位，不盖计划里的决定', async () => {
  const source = await read(SEEDER);
  assert.match(source, /function seedValueReplaceable/u, '守卫不在了');
  assert.match(
    source,
    /if \(!seedValueReplaceable\(current(?:, declared\.get\(field\))?\)\) continue;/u,
    '重放循环没有先问「这一格能不能盖」—— 评审值会被 DEMO_EPOCH 盖平',
  );
  // 判据本身的行为：从源码提取正则，对四类值求值。
  const literal = source.match(/const SEED_PLACEHOLDER = \/(.+)\/u;/u);
  assert.ok(literal, '占位判据的正则不在了');
  const placeholder = new RegExp(literal[1], 'u');
  assert.ok(placeholder.test('路径标识演示 1'), '造数器文本占位要命中');
  assert.ok(placeholder.test('待补充：此处为示例数据占位，请替换为真实内容。'), '「待补充」占位要命中');
  assert.ok(!placeholder.test('2026-08-03T08:00:00.000Z'), '评审写的 ISO 日期不是占位');
  assert.ok(!placeholder.test('三楼办公区多个网口无法上网'), '评审写的业务描述不是占位');
});

test('恒产出的自有门要注册进 observationEvidence 的 OWN_GATES', async () => {
  // completeRows 要求 expected 与 rows 精确等长：少注册一个恒产出门（round-9 实测
  // visual-theme），judge --business 对每个产品恒拒评，--fresh 也解不开；反过来把
  // **条件**门注册进去同样会炸（没产出行时 expected 反而多一行）。所以这里只钉
  // 实证过恒产出的那一个；机制本身的脆性（条件门两个方向都无路）记在 round-9 积压。
  const evidence = await read('no-code/dajgo-nocode/scripts/lib/observation-evidence.mjs');
  const own = evidence.match(/const OWN_GATES = \[([^\]]+)\]/u)?.[1] ?? '';
  assert.ok(own.includes("'visual-theme'"), 'visual-theme 的注册又丢了 —— business 判会恒拒评');
});

test('reviewed 校验器对 multiSelect 数组逐元素对表', async () => {
  const source = await read(FIXTURES);
  assert.match(
    source,
    /Array\.isArray\(value\) && \/\^\(\?:multiselect\|multiselection\|tags\|checkboxes\)\$\/u\.test\(type\)/u,
    '多值类型没有数组分支 —— 多选种子又会被拼成逗号串对表',
  );
  assert.match(source, /strayOptions/u, '逐元素越界收集不在了');
});
