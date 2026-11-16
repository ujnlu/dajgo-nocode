// 带着 `effect` 的规则不是散文 —— 那条判据比运行时旧了一整代，照它做会把一条规则实现两遍。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { forgeRoot } from '../scripts/lib/assets.mjs';

async function source() {
  return readFile(path.join(await forgeRoot(), 'scripts', 'derive-domain.mjs'), 'utf8');
}

test('只有没有可执行那半的规则才进 validation-rule-is-prose', async () => {
  const text = await source();
  const at = text.indexOf('const validations = Object.entries');
  assert.ok(at > 0, '判据还在原来的位置');
  const line = text.slice(at, text.indexOf('\n', text.indexOf('rule?.type', at)) + 1);
  assert.match(line, /!executableEffect\(rule\)/u, '过滤掉带 effect 的那些');
});

test('可执行的那几种形状逐个都认', async () => {
  const text = await source();
  const fn = text.slice(text.indexOf('const EXECUTABLE_EFFECT_KEYS'), text.indexOf('const validations'));
  // 三种从两种长起来,又长到七种。漏一种的后果不是漏报而是**假警告**:一条写对了那种形状的
  // 规则被 `validation-rule-is-prose` 报成「服务端不执行」,作者于是去改一条本来就对的规则。
  // 实测在 `effect.unique` 上发生过一次。
  for (const shape of ['refuse', 'unique', 'total', 'related',
    'requireParentState', 'freezeAfter', 'noOverlap']) {
    assert.ok(fn.includes(`effect.${shape}`) || fn.includes(`'${shape}'`),
      `effect.${shape} 要算可执行 —— record-invariants.ts 读的就是它`);
  }
});

test('文案不再说「服务端会接受违反它们的写入」这句对带 effect 的规则不成立的话', async () => {
  const text = await source();
  const at = text.indexOf("rule: 'validation-rule-is-prose'");
  const block = text.slice(at, at + 4000);
  assert.match(block, /carry only a .{0,2}condition/u, '要说清这一批是「只有 condition」的那些');
  assert.match(block, /record-invariants\.ts/u, '要指出带 effect 的那些由谁执行');
});
