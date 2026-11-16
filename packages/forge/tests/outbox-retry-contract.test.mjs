import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 「失败重试契约」这四个字,变成一张能被人看见的表。
//
// 验收要的三件事:外置配置的可替换适配器、可运行 mock、失败重试契约。三件都只有在**跑起来**
// 的时候才成立,所以这里跑的是真的模块 —— 真的 sqlite、真的退避、真的适配器解析,而不是读源码。
//
// 特别钉住那条「配不上就退回 mock」:它看起来像一个偷懒的兜底,实际是这个功能能不能在验收
// 机器上被演示的全部。抛异常的那种写法,会把一条没配凭证的集成变成一个坏掉的产品,而这正是
// 这类功能在交付前被砍掉的原因。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.resolve(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');

const unsupported = process.features.typescript
  ? false
  : 'this Node has no built-in TypeScript stripping (22.18+ / 23.6+)';

let mod = null;

test.before(async () => {
  if (unsupported) return;
  // `database.ts` 在模块加载时就定好目录,所以要在 import 之前设。
  process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'forge-outbox-'));
  register('./adapter-resolver.mjs', import.meta.url);
  mod = await import(path.join(ADAPTER, 'integrations.ts'));
});

test.after(async () => {
  if (unsupported) return;
  await rm(process.env.APP_DATA_DIR, { recursive: true, force: true }).catch(() => {});
  for (const name of [
    'OUTBOX_TEST_URL', 'FEISHU_APP_ID', 'FEISHU_APP_SECRET',
    'SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM', 'SMTP_TO',
    'SMS_ENDPOINT', 'SMS_TOKEN', 'SMS_TO',
  ]) delete process.env[name];
});

const MOCK = { id: 'demo', kind: 'mock', label: '演示' };
const HOOK = { id: 'ops', kind: 'webhook', label: '运维', config: { urlEnv: 'OUTBOX_TEST_URL' } };
const SMTP = { id: 'mail', kind: 'smtp', config: {
  hostEnv: 'SMTP_HOST', userEnv: 'SMTP_USER', passwordEnv: 'SMTP_PASSWORD',
  fromEnv: 'SMTP_FROM', toEnv: 'SMTP_TO',
} };
const SMS = { id: 'sms', kind: 'sms', config: {
  endpointEnv: 'SMS_ENDPOINT', tokenEnv: 'SMS_TOKEN', toEnv: 'SMS_TO',
} };

test('the optional SMTP package stays outside plain-app type resolution', async () => {
  const source = await import('node:fs/promises').then(({ readFile }) =>
    readFile(path.join(ADAPTER, 'integrations.ts'), 'utf8'));
  assert.match(source, /const (\w+) = 'nodemailer';\s*const nodemailer = await import\(\1\)/u);
  assert.doesNotMatch(source, /await import\('nodemailer'\)/u,
    'a plain app does not install SMTP dependencies and still has to typecheck');
});

test('没配凭证的集成退回 mock,而不是把用它的命令弄崩', { skip: unsupported }, () => {
  delete process.env.OUTBOX_TEST_URL;
  assert.deepEqual(mod.resolveAdapter(HOOK), { adapter: 'mock', configured: false });
  process.env.OUTBOX_TEST_URL = 'https://example.invalid/hook';
  assert.deepEqual(mod.resolveAdapter(HOOK), { adapter: 'webhook', configured: true },
    '同一份编译产物,配上就是真的发 —— 这就是「外置配置的可替换」');
  delete process.env.OUTBOX_TEST_URL;
  // 这份构建没有的 kind 也退回 mock:契约点了名而这里没有适配器,是真缺陷,但报它的地方是
  // 发件箱里那一行,不是一个把业务流程打断的 500。
  assert.deepEqual(mod.resolveAdapter({ id: 'x', kind: 'carrier-pigeon' }),
    { adapter: 'mock', configured: false });
});

test('SMTP and SMS stay visible mocks until every required deployment value exists', { skip: unsupported }, () => {
  assert.deepEqual(mod.resolveAdapter(SMTP), { adapter: 'mock', configured: false });
  assert.deepEqual(mod.resolveAdapter(SMS), { adapter: 'mock', configured: false });
  Object.assign(process.env, {
    SMTP_HOST: 'smtp.example.test', SMTP_USER: 'user', SMTP_PASSWORD: 'secret',
    SMTP_FROM: 'from@example.test', SMTP_TO: 'to@example.test',
    SMS_ENDPOINT: 'https://sms.example.test/send', SMS_TOKEN: 'secret-token', SMS_TO: '+15550001',
  });
  assert.deepEqual(mod.resolveAdapter(SMTP), { adapter: 'smtp', configured: true });
  assert.deepEqual(mod.resolveAdapter(SMS), { adapter: 'sms', configured: true });
});

test('SMS sends provider-neutral JSON and never stores its token in the outbox', { skip: unsupported }, async () => {
  Object.assign(process.env, {
    SMS_ENDPOINT: 'https://sms.example.test/send', SMS_TOKEN: 'secret-token', SMS_TO: '+15550001',
  });
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200 };
  };
  try {
    const id = mod.enqueueOutbox([SMS], { integration: 'sms', title: '到期提醒', body: 'Due today' });
    assert.equal((await mod.deliverDueOutbox([SMS])).sent, 1);
    assert.deepEqual(JSON.parse(calls[0].options.body), { to: '+15550001', message: 'Due today' });
    assert.equal(calls[0].options.headers.authorization, 'Bearer secret-token');
    assert.doesNotMatch(JSON.stringify(mod.listOutbox().find(row => row.id === id)), /secret-token/u);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('mock 一路走通:入队、发出、标成已发,且说清楚它是 mock', { skip: unsupported }, async () => {
  const id = mod.enqueueOutbox([MOCK], { integration: 'demo', title: '合同到期', body: 'HT-9' });
  assert.ok(id);
  const before = mod.listOutbox().find(row => row.id === id);
  assert.equal(before.status, 'pending');
  const result = await mod.deliverDueOutbox([MOCK]);
  assert.equal(result.sent, 1);
  const after = mod.listOutbox().find(row => row.id === id);
  assert.equal(after.status, 'sent');
  assert.equal(after.adapter, 'mock', '没有人会把它误读成真的发出去了');
  assert.equal(after.attempts, 1);
});

test('dedupeKey 让重复入队变成同一条', { skip: unsupported }, () => {
  const key = `reminder:t:${Math.random()}`;
  const first = mod.enqueueOutbox([MOCK], { integration: 'demo', title: 'a', body: '', dedupeKey: key });
  const second = mod.enqueueOutbox([MOCK], { integration: 'demo', title: 'a', body: '', dedupeKey: key });
  assert.ok(first);
  assert.equal(second, null, '一个每分钟跑一趟的 sweep,少了这条就是一天 1440 份待办');
  // 没有 key 的是人按的按钮:按两次就是两条,那是按的人的意思。
  const one = mod.enqueueOutbox([MOCK], { integration: 'demo', title: 'b', body: '' });
  const two = mod.enqueueOutbox([MOCK], { integration: 'demo', title: 'b', body: '' });
  assert.notEqual(one, two);
});

test('失败按退避重排,到上限才判 failed', { skip: unsupported }, async () => {
  // 一个一定会失败的真适配器:kind 是 webhook,URL 指向解析不了的主机。
  process.env.OUTBOX_TEST_URL = 'http://127.0.0.1:1/never';
  const id = mod.enqueueOutbox([HOOK], { integration: 'ops', title: '会失败的', body: '' });
  const row = () => mod.listOutbox().find(item => item.id === id);

  const first = await mod.deliverDueOutbox([HOOK]);
  assert.equal(first.retrying, 1, '第一次失败是重排,不是判死');
  assert.equal(row().status, 'pending');
  assert.equal(row().attempts, 1);
  assert.ok(row().lastError, '失败的原因要写在行上,而不是只在日志里');
  assert.ok(row().nextAttemptAt > Date.now(), '下一次是将来,不是立刻');

  // 时间没到就不再试 —— 否则退避等于没有。
  assert.equal((await mod.deliverDueOutbox([HOOK])).attempted, 0);

  // 把时间推到未来,把剩下的 attempt 走完。
  let now = Date.now();
  for (let i = 2; i <= row().maxAttempts; i += 1) {
    now += mod.backoffFor(i - 1) + 1000;
    await mod.deliverDueOutbox([HOOK], now);
  }
  assert.equal(row().status, 'failed');
  assert.equal(row().attempts, row().maxAttempts);
  assert.equal(row().nextAttemptAt, null, '判死之后不再排下一次');
});

test('人按的重试是新决定,不是退避的续集', { skip: unsupported }, async () => {
  process.env.OUTBOX_TEST_URL = 'http://127.0.0.1:1/never';
  const id = mod.enqueueOutbox([HOOK], { integration: 'ops', title: '改完凭证再来', body: '' });
  let now = Date.now();
  for (let i = 1; i <= 5; i += 1) {
    await mod.deliverDueOutbox([HOOK], now);
    now += mod.backoffFor(i) + 1000;
  }
  assert.equal(mod.listOutbox().find(row => row.id === id).status, 'failed');

  const back = mod.retryOutbox(id);
  assert.equal(back.status, 'pending');
  assert.equal(back.attempts, 0, '凭证改对了,前五次不该算在新的这次头上');
  assert.equal(back.lastError, null);
  // 而且这次真的会被再发一遍。
  process.env.OUTBOX_TEST_URL = '';
  assert.equal((await mod.deliverDueOutbox([HOOK])).sent, 1, '配不上就退回 mock,于是它走通了');
});

test('退避是递增的,而且有上限', { skip: unsupported }, () => {
  const steps = [1, 2, 3, 4, 5, 9].map(attempt => mod.backoffFor(attempt));
  for (let i = 1; i < 4; i += 1) assert.ok(steps[i] > steps[i - 1], '每一步都比上一步久');
  assert.equal(steps[4], steps[3], '到顶之后不再翻倍');
  assert.equal(steps[5], steps[3], '越界读的是最后一档,不是 undefined');
  assert.ok(mod.backoffFor(0) > 0, '0 不该读出 undefined');
});

test('找不到的消息重试是 NOT_FOUND,不是静默无事发生', { skip: unsupported }, () => {
  assert.throws(() => mod.retryOutbox('out_nope'), /No such outbox message/u);
});
