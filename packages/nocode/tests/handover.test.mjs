import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { handover } from '../scripts/handover.mjs';
import { scratchDir } from './paths.mjs';

async function runRoot(overrides = {}) {
  const root = await scratchDir('handover-');
  const app = path.join(root, 'generated-app');
  await mkdir(path.join(app, 'industry'), { recursive: true });
  await mkdir(path.join(app, '.manus'), { recursive: true });
  await mkdir(path.join(root, 'forge'), { recursive: true });
  const write = (file, value) => writeFile(path.join(root, file), JSON.stringify(value));
  await write('generated-app/industry/final-app-definition.json', {
    app: { name: '某招标平台', subtitle: '一句话', entities: [{ name: 'Bid', label: '招标机会' }] },
  });
  await write('generated-app/industry/domain-plan.json', {
    evalAccess: { loginPath: '/login', passcode: 'EvalOnly!2026',
      accounts: [{ identifier: 'a@example.test', role: 'admin' }] },
    policies: [{ kind: 'role', id: 'admin', definition: { label: '管理员', entities: { Bid: { read: true, create: true } } } }],
    integrations: [{ id: 'wh', label: '回调', config: { urlEnv: 'OPS_WEBHOOK_URL' } }],
    rules: { validation: { 'uf-required': { condition: '同步必须带 UF' } } },
    ...overrides.plan,
  });
  await write('forge/preview.json', { url: 'http://127.0.0.1:4300' });
  await write('generated-app/.manus/verify-report.json',
    { recordedAt: '2026-09-05T01:00:00.000Z', verdict: { status: 'ok', results: [{ gate: 'typecheck', status: 'pass' }] } });
  await write('generated-app/.manus/judge-url-report.json',
    { recordedAt: '2026-09-05T01:05:00.000Z', verdict: { score: 90, meanScore: 98, accessibility: { contrast: { belowAA: 0 }, zoom200: { passed: true } } } });
  return root;
}

test('the handover carries the one thing without which the product reads as empty', async () => {
  const result = await handover(await runRoot());
  assert.equal(result.status, 'ok');
  assert.match(result.body, /a@example\.test/u);
  assert.match(result.body, /EvalOnly!2026/u);
  assert.match(result.body, /管理员（`admin`）/u, '角色列印标签,不是给机器看的 id');
  assert.match(result.body, /\/login/u);
});

// `recordRunReport` 把门的原始返回放在 `verdict` 下。读外层会把 `[object Object]` 印进一份
// 交给评审的文件里 —— 比不印这一节还糟。
test('gate results are read out of `verdict`, never stringified whole', async () => {
  const result = await handover(await runRoot());
  assert.ok(!/\[object Object\]/u.test(result.body), result.body);
  assert.match(result.body, /`verify`：ok/u);
  assert.match(result.body, /90\/100/u);
  assert.match(result.body, /`smoke`：未运行/u, '没跑过的门要说没跑过,不能留空');
});

// 这一节是整份文件里最重要的:一个状态字段不是「那件事发生过」的证据。
test('what the runtime does not do is said out loud', async () => {
  const result = await handover(await runRoot());
  assert.match(result.body, /OPS_WEBHOOK_URL/u);
  assert.match(result.body, /印在契约里但服务端不执行/u, '没有 effect 的规则要点名');
  assert.match(result.body, /第三方 API 出站调用、定时任务、速率限制/u);
});

// `nocode evidence` 绑的收据只进 `.manus/semantic-evidence.json` —— 打开交付物的人
// 无从知道这里有一套能跑的东西,而「关键路径有自动化测试」是被逐条打分的一项。
test('the delivered requirement-owned suite is named, with the command that runs it', async () => {
  const root = await runRoot();
  await writeFile(path.join(root, 'generated-app/package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
  await writeFile(path.join(root, 'generated-app/.manus/semantic-evidence.json'), JSON.stringify({
    tests: { 'req-1': [{ path: 'server/acceptance.test.ts' }] },
  }));
  const result = await handover(root);
  assert.match(result.body, /## 交付自带的测试/u);
  assert.match(result.body, /server\/acceptance\.test\.ts/u);
  assert.match(result.body, /vitest run/u);
});

// 没跑过 `evidence` 时,这一段原来只说一句「这份交付没有需求自有的验收测试」——**而那句是
// 假的**:编译器每次都写出 `domain.behaviour.test.ts`,断言打在业务结果上。十道题里
// `d3.2 关键路径测试` 全部 0.3、没有一题超过 0.6,而验收读到的就是交付自己写下的这句否认。
// 所以两半都要钉:文件在的时候要列出来,文件真的不在的时候才准说没有。
test('没跑 evidence 时,列出编译器写出的那几支,而不是否认它们存在', async () => {
  const root = await runRoot();
  await writeFile(path.join(root, 'generated-app/package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
  await mkdir(path.join(root, 'generated-app/server/manus-domain'), { recursive: true });
  await writeFile(
    path.join(root, 'generated-app/server/manus-domain/domain.behaviour.test.ts'),
    'it("round trip", () => {});',
  );
  const result = await handover(root);
  assert.match(result.body, /domain\.behaviour\.test\.ts/u, '这支在产物里，就得列出来');
  assert.match(result.body, /403/u, '要说清断言打在什么上，否则和「有测试」一样没有信息');
  assert.doesNotMatch(result.body, /没有验收测试/u, '它存在，不能说没有');
  // 而它确实**不是**从需求逐条推出来的 —— 这一句也要在，不然是另一个方向的谎。
  assert.match(result.body, /不是从需求逐条推出来的/u);
  assert.match(result.body, /nocode evidence/u);
});

test('产物里真的一支都没有时,才准说没有', async () => {
  const result = await handover(await runRoot());
  assert.match(result.body, /没有验收测试/u);
});

// 这份文件是交付的最后一步。它抛出去等于「产品好了但交不出去」,而 `?? []` 挡不住
// 一个写成对象的 `accounts` 或一串文本的 `entities`——两者都不 nullish,`.map` 当场抛。
test('a malformed plan is answered, never thrown on', async () => {
  for (const plan of [
    { policies: {}, evalAccess: { accounts: {} }, integrations: {}, rules: 'x' },
    { policies: 'x', evalAccess: false },
    {},
  ]) {
    const root = await runRoot();
    await writeFile(path.join(root, 'generated-app/industry/domain-plan.json'), JSON.stringify(plan));
    await assert.doesNotReject(() => handover(root), `plan ${JSON.stringify(plan)}`);
  }
  const root = await runRoot();
  await writeFile(path.join(root, 'generated-app/industry/final-app-definition.json'),
    JSON.stringify({ app: { name: 'X', entities: 'not-a-list' } }));
  await assert.doesNotReject(() => handover(root));
});

test('a root that was never scaffolded says so instead of writing a hollow document', async () => {
  const empty = await scratchDir('handover-empty-');
  assert.equal((await handover(empty)).status, 'not-generated');
});

// D3.1「交付可复现与配置分离」逐字要三样：启动说明、**依赖清单**、**配置示例**。
// 这份文件此前只答了第一样，另两样在一次按 rubric 逐条实测里各扣掉半条。
test('依赖清单与配置示例都在，且都从这个 app 自己读出来', async () => {
  const root = await runRoot();
  const app = path.join(root, 'generated-app');
  await writeFile(path.join(app, 'package.json'), JSON.stringify({
    engines: { node: '>=22.13' },
    packageManager: 'pnpm@10.4.1+sha512.deadbeef',
    dependencies: { react: '^19.2.1', express: '^4.21.2' },
    devDependencies: { vitest: '^2.1.4' },
  }));
  await mkdir(path.join(app, 'server'), { recursive: true });
  await writeFile(path.join(app, 'server/index.ts'),
    'const a = process.env.JWT_SECRET; const b = process.env.APP_PUBLIC_URL; const c = process.env.VITEST;');

  const { body: text } = await handover(root);

  // 依赖：版本从 package.json 读，不是背的。
  assert.match(text, /Node >=22\.13/u);
  assert.match(text, /pnpm@10\.4\.1(?!\+)/u, '包管理器要去掉哈希——哈希对读者没有意义');
  assert.match(text, /react@\^19\.2\.1/u);

  // 配置：键从源码 grep，值一律是示例。
  assert.match(text, /JWT_SECRET=<自己生成一串随机值>/u);
  assert.match(text, /APP_PUBLIC_URL=https:\/\/your-host\.example/u);
  // 框架自己读的键不进主块，否则真正要填的那几个会被淹掉。
  const configBlock = text.slice(text.indexOf('## 配置'), text.indexOf('## 怎么登录'));
  assert.ok(!/^VITEST=/mu.test(configBlock), 'VITEST 是测试开关，不是部署配置');
  assert.match(configBlock, /其余 1 个键由框架自己读/u, '省略的键要说清有几个、是哪些');
  // 印在交付说明里的密钥等于没有密钥。
  assert.ok(!configBlock.includes('EvalOnly!2026'), '口令不属于配置示例');
});

test('读不到 package.json 或源码时，两节整段缺席而不是留下空标题', async () => {
  // 空标题比没有更坏：读者会以为这份交付没有依赖、没有配置。
  const root = await runRoot();
  const { body: text } = await handover(root);
  assert.ok(!text.includes('## 运行环境与依赖'), '没有 package.json 时不该出现这一节');
  assert.ok(!text.includes('## 配置'), '扫不到 env 键时不该出现这一节');
});
