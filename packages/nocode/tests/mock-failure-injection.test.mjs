// 失败重试契约写完了，但交付出去的产品演示不了它。
//
// `integrations.ts` 里 `attempts` / `lastError` / 指数退避 / 走到 `failed` / 重新入队全是
// 真代码，`handover.mjs` 也把它们写进了交付说明。可是未配置凭据的产品一律解析成 `mock`，
// 而 `async mock() {}` 恒成功——于是这半个文件在**每一份**交付里都是死代码，评审能看到的
// 只有「发出去了」。101 题里这条以「集成 mock 恒成功，无沙箱不可用的错误路径」的措辞被
// 扣到 0.60（frappe-light-c-only-09），同族的还有两题。
//
// 修法是给沙箱一个故障开关，放在环境里而不是契约里：不设它的部署一个字都不变。
// `:n` 这一档是真正值得演示的那个——一行发件箱记录先失败、留下 `lastError`、压在
// `nextAttemptAt` 上、被重试、最后 `sent`，整条契约在一行里走完。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { sharedFile } from './paths.mjs';

const INTEGRATIONS = await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/integrations.ts');
const source = await readFile(INTEGRATIONS, 'utf8');

// 执行随产品交付的那一份判定，不在测试里重写一遍。
const envValue = source.match(/^function envValue\([\s\S]*?^\}/mu)?.[0];
const constant = source.match(/^const MOCK_FAILURE_ENV = .+;$/mu)?.[0];
const decide = source.match(/^export function mockFailureFor\([\s\S]*?^\}/mu)?.[0];
assert.ok(envValue && constant && decide, '必须定位到真实实现，不能退回测试自己的算法');

function harness(env) {
  return runInNewContext(
    `${stripTypeScriptTypes(`${envValue}\n${constant}\n${decide.replace(/^export /u, '')}`)}\nmockFailureFor`,
    { process: { env } }, { filename: INTEGRATIONS });
}

const OPS = { id: 'ops-webhook', kind: 'webhook' };

test('不设开关时行为不变：mock 照旧恒成功', () => {
  assert.equal(harness({})(OPS, 1), null);
  assert.equal(harness({ MANUS_INTEGRATION_MOCK_FAILURE: '' })(OPS, 1), null);
});

test('`*` 让每次投递都失败，理由里点名开关与次数', () => {
  const reason = harness({ MANUS_INTEGRATION_MOCK_FAILURE: '*' })(OPS, 3);
  assert.match(reason, /MANUS_INTEGRATION_MOCK_FAILURE/u);
  assert.match(reason, /attempt 3/u);
});

test('`*:2` 前两次失败、第三次放行——一行记录走完 pending→重试→sent', () => {
  const decide = harness({ MANUS_INTEGRATION_MOCK_FAILURE: '*:2' });
  assert.ok(decide(OPS, 1), '第 1 次必须失败');
  assert.ok(decide(OPS, 2), '第 2 次必须失败');
  assert.equal(decide(OPS, 3), null, '第 3 次必须放行，否则演示不出恢复');
});

test('按 id 或 kind 点名，点不中的集成不受影响', () => {
  const other = { id: 'billing-smtp', kind: 'smtp' };
  const byId = harness({ MANUS_INTEGRATION_MOCK_FAILURE: 'ops-webhook' });
  assert.ok(byId(OPS, 1));
  assert.equal(byId(other, 1), null);
  const byKind = harness({ MANUS_INTEGRATION_MOCK_FAILURE: 'smtp' });
  assert.equal(byKind(OPS, 1), null);
  assert.ok(byKind(other, 1));
});

test('逗号分隔的多条与坏值：坏值跳过，不让整个开关失效', () => {
  const decide = harness({ MANUS_INTEGRATION_MOCK_FAILURE: 'nope:abc,ops-webhook:1' });
  assert.ok(decide(OPS, 1));
  assert.equal(decide(OPS, 2), null);
  assert.equal(harness({ MANUS_INTEGRATION_MOCK_FAILURE: ',,' })(OPS, 1), null);
});

test('故障注入接在投递循环里，与其它发送前检查并列', () => {
  const loop = source.slice(source.indexOf('const attempts = row.attempts + 1;'));
  assert.match(loop, /if \(adapter === 'mock'\) \{\s*const injected = mockFailureFor\(declared, attempts\);/u,
    '必须用循环里那个 attempts，否则 `:n` 这一档无从判定');
  assert.match(loop, /if \(injected\) throw new Error\(injected\);/u,
    '走的必须是既有的 catch——退避、lastError、走到 failed 都在那里，不能另开一条路');
});

test('交付说明写出这个开关，否则读的人不知道它存在', async () => {
  const handover = await readFile(
    new URL('../scripts/handover.mjs', import.meta.url), 'utf8');
  const section = handover.slice(handover.indexOf('function integrationHookupSection'),
    handover.indexOf('function gatesSection'));
  assert.match(section, /MANUS_INTEGRATION_MOCK_FAILURE/u);
});
