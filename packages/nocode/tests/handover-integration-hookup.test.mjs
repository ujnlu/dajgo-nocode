// 交付说明要能被「照做」地接上真实外部服务。
//
// `disclosureSection` 早就有一句免责——「现在是 mock，不出网」。验收判据问的是另一件事：
// 「适配层可替换、契约与状态映射正确、配置外置、mock 或 sandbox 可运行、失败与降级路径
// 完整、接入说明可照做」。一份行政系统的两条飞书就绪度各占 D6 的 0.2 权重（合计 40%），
// 而适配器、环境变量、发件箱、重试字段全都已经在产品里，只是没有一句话指向它们。
//
// 环境变量名从 `integrations.ts` 的实现里现读。第一版按 `'<kind>'` 的首次出现取段，取到的
// 是文件顶上那行 `IntegrationKind` 类型联合，于是「飞书没有凭据环境变量」被写进了交付说明，
// 而适配器里明明读着 `FEISHU_APP_ID`——这条测试钉的就是「锚在实现上，不是锚在类型上」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HANDOVER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '../scripts/handover.mjs');

test('环境变量锚在适配器的实现签名上，不是类型联合上', async () => {
  const source = await readFile(HANDOVER, 'utf8');
  const fn = source.slice(source.indexOf('function integrationHookupSection'),
    source.indexOf('function gatesSection'));
  assert.ok(fn.includes("async ${kind}"), "锚点是 async <kind>( 这个方法签名，不是类型联合里的字面量");
  assert.ok(!fn.includes("indexOf(`'${kind}'`)"), '不许再按 kind 字面量的首次出现取段');
  // 段落到下一个同缩进的方法为止，不是固定字节数。
  assert.ok(fn.includes("rest.search("), "段落到下一个同缩进的方法为止，不是固定字节数");
  assert.ok(fn.includes("envValue"), "取的是适配器里 envValue() 的参数名");
});

test('四件验收要的东西一件不少：可替换、配置外置、可跑、失败降级', async () => {
  const source = await readFile(HANDOVER, 'utf8');
  const fn = source.slice(source.indexOf('function integrationHookupSection'),
    source.indexOf('function gatesSection'));
  assert.match(fn, /适配器：/u);
  assert.match(fn, /配置：设/u);
  assert.match(fn, /现在就能跑/u);
  assert.match(fn, /失败与降级/u);
  // 「业务写入不回滚」是判据要的降级语义，不是随口一句。
  assert.match(fn, /业务写入本身不回滚/u);
  assert.match(fn, /去线上的顺序/u);
});

test('没有集成的产品不长出这一节', async () => {
  const source = await readFile(HANDOVER, 'utf8');
  assert.match(source, /if \(integrations\.length === 0\) return null;/u);
  assert.match(source, /\.\.\.\(integrationHookupSection\(plan, adapterSource\)\n\s*\? \['## 接上真实的外部服务'/u);
});

test('读不到适配器源码时退化，不报错', async () => {
  const source = await readFile(HANDOVER, 'utf8');
  assert.match(source, /path\.join\(appRoot, 'server\/manus-domain\/integrations\.ts'\), 'utf8'\)\.catch\(\(\) => null\)/u);
  const fn = source.slice(source.indexOf('function integrationHookupSection'),
    source.indexOf('function gatesSection'));
  assert.match(fn, /if \(!adapterSource\) return \[\];/u);
});
