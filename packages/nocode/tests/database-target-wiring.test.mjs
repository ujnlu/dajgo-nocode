// 三个数据库目标写好了，两条流水线一次都没调用过它。
//
// `assets/manus-web-dev/scripts/database-target.mjs` 从一开始就有 `local-sqlite` /
// `mysql` / `supabase-postgres` 三档、`resolveDatabaseTarget()` 和拒绝默认的那套判据。
// 而在 `new-sKills/scripts/database-request.mjs` 接线之前，`no-code/dajgo-nocode/**` 与
// `new-sKills/**`（非 dist）里 grep 不到一处 `resolveDatabaseTarget` /
// `installDatabaseProvider` 的调用：真正决定库的是 `stages.mjs` 里的两个字面量
// （`--database-tool auto` + `--runtime auto`），于是不管需求写了什么，产物永远是 SQLite。
//
// 这支测试把接上的那条路每一段都跑一遍真的代码：
//   1. 请求文本 → `databaseFlagsFor`（纯函数，中英文各一条）
//   2. flag → `bootstrap-selection` 自己那张映射表（判据从它的源码里取，不是背下来的）
//   3. 目标 → `resolveDatabaseTarget`（既有的权威，不是这里重写的）
//   4. 目标 → `installDatabaseProvider`（真的写盘，真的读 manifest）
//
// 第 4 段没有连着第 1 段跑一次完整 `forge scaffold`：那中间隔着 pack 解析、需求编译、
// 组件闭包和依赖安装，一趟 18-49 秒，三趟就是这支测试文件比整个 nocode 套件里最慢的一支
// 还慢一个量级；而它们中间那一段（`createViteApp` 把 selection 的 `database` /
// `databaseCapabilities` 交给 `resolveDatabaseTarget` 再交给 `installDatabaseProvider`）
// 本来就在 `create-vite-app.mjs` 里、且早已被 forge 自己的套件覆盖。这里补的是它两头
// 缺的那两段，加上一条源码判据钉住 `stages.mjs` 真的把派生出来的值交了出去。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scratchDir } from './paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// Resolved through the skill's own helpers, never as `../../..`. `tests` ships inside the
// package, where forge lives at `vendor/dajgo-forge` and the corpus inside that -- a
// relative walk out of the checkout is a suite that is green here and red in the shape
// the recipient has, which is the failure mode `build.mjs` records paying for once.
const { assetPaths, forgeRoot } = await import('../scripts/lib/assets.mjs');
const assetsRoot = (await assetPaths()).root;
const forgeScripts = path.join(await forgeRoot(), 'scripts');

const {
  databaseFlagsFor, databaseRequest, databaseTargetRecord, providerForDatabaseTool,
  resolveRequestedTarget, PROVIDER_ENVIRONMENT,
} = await import(path.join(forgeScripts, 'database-request.mjs'));
const { databaseIntentEvidence, resolveDatabaseTarget } = await import(
  path.join(assetsRoot, 'scripts/database-target.mjs')
);
const { installDatabaseProvider } = await import(
  path.join(assetsRoot, 'scripts/compile-database-provider.mjs')
);

// 中文与英文各一条。仓库已经为「家族正则只认中文」付过一次学费：英文需求静默落回默认档，
// 门从来没有开过口。`database-target.mjs` 自己的正则中英都写了，这里的也必须。
const PROMPTS = {
  'zh-none': '做一个社区养老院的管理后台：老人档案、护理计划、健康记录、家属探视预约。',
  'en-none': 'Build an internal console for a community care home: residents, care plans, '
    + 'health records and family visit bookings.',
  'zh-mysql': '做一个社区养老院的管理后台：老人档案、护理计划、健康记录。数据用 MySQL 存储。',
  'en-mysql': 'Build an internal console for a community care home. Use MySQL as the database.',
  'zh-supabase': '做一个社区养老院的管理后台：老人档案、护理计划。数据存 Supabase，按行级安全隔离。',
  'en-supabase': 'Build an internal console for a community care home. Store the data in '
    + 'Supabase with full row level security.',
};

// `bootstrap-selection` 的工具名 → 它写进 selection 的那一格。判据从它自己的源码里取，
// 而不是在这里抄一份：抄下来的映射表在它改动的那天开始说谎，而这支测试正是那天唯一
// 会开口的东西。
const bootstrapSource = await readFile(path.join(assetsRoot, 'scripts/bootstrap-selection.mjs'), 'utf8');

test('请求里没提数据库时，交给 bootstrap 的两个参数与接线前逐字相同', () => {
  for (const key of ['zh-none', 'en-none']) {
    const flags = databaseFlagsFor({ prompt: PROMPTS[key] });
    // 接线前 `stages.mjs` 那两行是：
    //   '--database-tool', String(flag?.('database-tool') ?? 'auto'),
    //   '--runtime',       String(flag?.('runtime') ?? 'auto'),
    // 没有旗标时它们就是这两个字符串。这条断言是这次改动对全部存量的承诺。
    assert.deepEqual(
      { databaseTool: flags.databaseTool, runtime: flags.runtime },
      { databaseTool: 'auto', runtime: 'auto' },
      `${key}: 没提数据库的请求改变了交给 bootstrap 的参数`,
    );
    assert.equal(flags.source, 'default');
    assert.equal(flags.request, null);
    assert.equal(databaseRequest(PROMPTS[key]), null);
  }
});

test('没提数据库时解析出的目标，与接线前 bootstrap 写的那一档逐字节相同', async () => {
  // 接线前这条路是：bootstrap 写 `database: {provider:'local-sqlite', localOnly:true,
  // schemaMode:'create'}` 与 `databaseIntent: {mode:'local-runtime'}`，`create-vite-app`
  // 把它们交给 `resolveDatabaseTarget`。参照值就在这里按那三行重算一遍。
  assert.match(
    bootstrapSource,
    /selection\.database = \{ provider: 'local-sqlite', localOnly: true, schemaMode: 'create' \};/u,
    'bootstrap 写 local 档的那行变了，下面这个参照值不再代表接线前的行为',
  );
  assert.match(bootstrapSource, /selection\.databaseIntent = \{ mode: 'local-runtime' \};/u);

  for (const key of ['zh-none', 'en-none']) {
    const prompt = PROMPTS[key];
    const legacy = resolveDatabaseTarget({
      template: 'web-db-user',
      requested: { provider: 'local-sqlite', localOnly: true, schemaMode: 'create' },
      capabilities: { schemaVersion: 1 },
      contractDigest: 'digest',
      intentEvidence: databaseIntentEvidence(prompt, { mode: 'local-runtime' }),
    });
    const flags = databaseFlagsFor({ prompt });
    const wired = await resolveRequestedTarget({
      prompt, databaseTool: flags.databaseTool, contractDigest: 'digest',
    });
    assert.deepEqual(wired, legacy, `${key}: 默认档的目标变了`);
    assert.equal(wired.provider, 'local-sqlite');
    assert.equal(wired.intentSource, 'local-runtime');
  }
});

test('三种请求解析出三个不同的目标，中英文一致', async () => {
  const expected = {
    none: 'local-sqlite', mysql: 'mysql', supabase: 'supabase-postgres',
  };
  const seen = new Set();
  for (const [key, prompt] of Object.entries(PROMPTS)) {
    const [locale, kind] = key.split('-');
    const flags = databaseFlagsFor({ prompt });
    const target = await resolveRequestedTarget({
      prompt, databaseTool: flags.databaseTool, contractDigest: 'digest',
    });
    assert.equal(target.provider, expected[kind], `${key} (${locale}) 解析成了 ${target.provider}`);
    seen.add(target.provider);
    if (kind !== 'none') {
      assert.equal(flags.source, 'user-prompt', `${key}: 依据没有记成请求本身`);
      assert.ok(flags.request.sentence.length > 0, `${key}: 没有留下命中的那句话`);
    }
  }
  assert.equal(seen.size, 3, '三种请求没有解析出三个不同的目标');
});

test('每个目标带着它自己的方言、迁移执行者与运行时授权方', async () => {
  const rows = await Promise.all(['zh-none', 'zh-mysql', 'en-supabase'].map(async key => {
    const prompt = PROMPTS[key];
    const flags = databaseFlagsFor({ prompt });
    return resolveRequestedTarget({ prompt, databaseTool: flags.databaseTool, contractDigest: 'd' });
  }));
  assert.deepEqual(rows.map(row => row.dialect), ['sqlite', 'mysql', 'postgres']);
  assert.deepEqual(rows.map(row => row.migrationExecutor),
    ['local', 'cloud-execute-sql', 'cloud-supabase-execute-sql']);
  // Supabase 那一档的运行时授权方是库自己 —— 「完整 RLS」这三个字在目标上就有形状。
  assert.deepEqual(rows.map(row => row.runtimeAuthority), ['server', 'server', 'supabase-rls']);
});

test('命令行显式指定的目标压过请求文本', () => {
  const flags = databaseFlagsFor({
    prompt: PROMPTS['zh-supabase'], databaseTool: 'execute_sql',
  });
  assert.equal(flags.databaseTool, 'execute_sql');
  assert.equal(flags.source, 'flag');
  assert.equal(providerForDatabaseTool(flags.databaseTool), 'mysql');
});

test('请求同时点名两个库时拒绝，而不是挑一个', () => {
  const both = '数据用 MySQL 存，或者 Supabase 也行，你定。';
  assert.ok(databaseRequest(both).ambiguous, '没认出来这是两个');
  assert.throws(() => databaseFlagsFor({ prompt: both }), error => {
    assert.equal(error.code, 'DATABASE_REQUEST_AMBIGUOUS');
    assert.match(error.message, /--database-tool/u, '拒绝时没给出可执行的下一步');
    return true;
  });
});

test('被否定、被免责的提及不是需求', () => {
  for (const prompt of [
    '不要用 MySQL，本地存储就够了。',
    'Do not use Supabase for this; a local file is fine.',
    '参考实现里用了 Supabase，不作为需求验收项。',
    'The reference build ran on Postgres, but that is out of scope here.',
  ]) {
    assert.equal(databaseRequest(prompt), null, `误把这句读成了需求：${prompt}`);
    assert.equal(databaseFlagsFor({ prompt }).databaseTool, 'auto');
  }
});

// ---------------------------------------------------------------------------
// 装的是不是那一个 —— 真的调 `installDatabaseProvider`，真的读它写下的 manifest。
// ---------------------------------------------------------------------------

const providerAdaptersRoot = path.join(assetsRoot, 'ProviderAdapters');
const plan = {
  contractDigest: 'digest',
  entities: [], policies: [], stateMachines: [], actions: [], workflows: [], queries: [],
};

async function generatedApp() {
  const root = await scratchDir('database-target-wiring-');
  await mkdir(path.join(root, 'server'), { recursive: true });
  await writeFile(
    path.join(root, 'server/routers.ts'),
    "import { router } from './_core/trpc';\n\nexport const appRouter = router({\n});\n",
  );
  await writeFile(
    path.join(root, 'package.json'),
    `${JSON.stringify({ name: 'app', scripts: {}, dependencies: {} }, null, 2)}\n`,
  );
  await writeFile(path.join(root, '.gitignore'), 'node_modules\n');
  return root;
}

test('scaffold 按目标装适配器：三个请求装出三份不同的 provider manifest', async t => {
  const installed = {};
  for (const key of ['zh-none', 'zh-mysql', 'zh-supabase']) {
    const prompt = PROMPTS[key];
    const flags = databaseFlagsFor({ prompt });
    const target = await resolveRequestedTarget({
      prompt, databaseTool: flags.databaseTool, contractDigest: plan.contractDigest,
    });
    const root = await generatedApp();
    await installDatabaseProvider({
      outputRoot: root, providerAdaptersRoot, target, plan, fixturePlan: null,
    });
    const manifest = JSON.parse(
      await readFile(path.join(root, '.manus/provider-manifest.json'), 'utf8'),
    );
    installed[key] = { manifest, root };
    assert.equal(manifest.provider, target.provider,
      `${key}: 装完的 manifest 说 ${manifest.provider}，目标说 ${target.provider}`);
    assert.equal(manifest.runtimeAuthority, target.runtimeAuthority);
    assert.equal(manifest.installed, true);
  }
  assert.equal(new Set(Object.values(installed).map(row => row.manifest.provider)).size, 3);

  // Supabase 那一档真的落了它自己的两个产物 —— 客户端模块与要应用到库上的 SQL。
  const supabase = installed['zh-supabase'].root;
  await assert.doesNotReject(readFile(path.join(supabase, 'client/src/lib/manus-supabase.ts')));
  await assert.doesNotReject(readFile(path.join(supabase, '.manus/platform-database.sql')));
  assert.equal(installed['zh-supabase'].manifest.provisioningRequired, true);

  // MySQL 那一档今天还落在 local-sqlite 的分支上（B 车道在做真的适配器）。这不是本车道
  // 的缺口，但**不能假绿**：`nocode verify` 的 database-target 门读的正是这一点，读的是
  // 运行时门面认不认这个驱动，不是 manifest 上那句 `provider: "mysql"`。
  const mysqlFacade = await readFile(
    path.join(installed['zh-mysql'].root, 'server/manus-domain/database.ts'), 'utf8',
  ).catch(() => '');
  if (!/DATABASE_PROVIDER/u.test(mysqlFacade)) {
    t.diagnostic('mysql 适配器尚未落地：门面里没有 DATABASE_PROVIDER 分支，verify 的 '
      + 'database-target 门会把它判 fail —— 这是它存在的理由。');
  }
});

test('run root 的记录带着依据：命中的那句话、digest、要配的环境变量', async () => {
  const prompt = PROMPTS['en-supabase'];
  const flags = databaseFlagsFor({ prompt });
  const target = await resolveRequestedTarget({
    prompt, databaseTool: flags.databaseTool, contractDigest: 'digest',
  });
  const record = await databaseTargetRecord({ prompt, flags, target, installed: null });
  assert.equal(record.provider, 'supabase-postgres');
  assert.equal(record.source, 'user-prompt');
  assert.equal(record.promptPath, 'forge/user-prompt.md');
  assert.equal(record.promptDigest,
    databaseIntentEvidence(prompt, { mode: 'local-runtime' }).promptDigest,
    'digest 不是从请求本身算出来的，verify 那一端对不上');
  assert.match(record.evidence.sentence, /Supabase/u);
  assert.equal(record.evidence.matched, 'Supabase');
  assert.deepEqual(record.environment, PROVIDER_ENVIRONMENT['supabase-postgres']);
  assert.ok(record.environment.required.includes('DATABASE_URL'));

  // 默认档也写记录 —— 一个只在异常时出现的文件，没有人会去读它。
  const plain = await databaseTargetRecord({
    prompt: PROMPTS['zh-none'],
    flags: databaseFlagsFor({ prompt: PROMPTS['zh-none'] }),
    target: await resolveRequestedTarget({ prompt: PROMPTS['zh-none'], databaseTool: 'auto' }),
  });
  assert.equal(plain.provider, 'local-sqlite');
  assert.equal(plain.source, 'default');
  assert.deepEqual(plain.environment.required, []);
});

// ---------------------------------------------------------------------------
// 接线本身。上面每一段都是真的代码，而「scaffold 真的把派生出来的值交了出去」这一句，
// 只能在 `stages.mjs` 的源码上钉 —— 跑到那一行要一趟完整 scaffold。
// ---------------------------------------------------------------------------

test('forge scaffold 把派生出来的两个值交给 bootstrap，而不是两个字面量', async () => {
  const stages = await readFile(path.join(forgeScripts, 'stages.mjs'), 'utf8');
  assert.match(stages, /databaseFlagsFor\(\{[\s\S]{0,200}prompt: requestPrompt,/u,
    'scaffold 没有把请求原文交给意图判定');
  assert.match(stages, /'--database-tool', databaseFlags\.databaseTool,/u,
    '交给 bootstrap 的仍然是旗标或字面量，不是从请求派生出来的值');
  assert.match(stages, /'--runtime', databaseFlags\.runtime,/u);
  assert.doesNotMatch(stages, /'--database-tool', String\(flag\?\.\('database-tool'\) \?\? 'auto'\)/u,
    '接线前那行字面量还在');
  assert.match(stages, /writeDatabaseTargetRecord\(root, \{/u,
    'run root 上没有落 database-target.json');
});

test('nocode verify 与交付说明都读得到这个目标', async () => {
  const verify = await readFile(path.join(here, '../scripts/verify.mjs'), 'utf8');
  assert.match(verify, /export async function databaseTargetGate\(root, appRoot\)/u);
  // 判据读运行时门面，不读 manifest 上那句自我声明。
  assert.match(verify, /server\/manus-domain\/database\.ts/u);
  assert.match(verify, /DATABASE_PROVIDER/u);
  assert.match(verify, /^ {4}databaseTarget,$/mu,
    '门没有进 applicable，fail 也不会拦下交付');

  const handover = await readFile(path.join(here, '../scripts/handover.mjs'), 'utf8');
  assert.match(handover, /function databaseSection\(record, target\)/u);
  assert.match(handover, /databaseSection\(databaseRecord, databaseTarget\)/u,
    '交付说明里没有印这一节');
});

test('database-target 门恒产出一行，非 SQLite 时读的是运行时门面而不是 manifest', async () => {
  const { databaseTargetGate } = await import(path.join(here, '../scripts/verify.mjs'));
  const { OWN_GATES } = await import('../scripts/lib/observation-evidence.mjs');
  // 恒产出的门必须登记，否则 `completeRows` 判整份报告不完整，而 `verify` 自己是绿的。
  assert.ok(OWN_GATES.includes('database-target'), 'database-target 没有登记在 OWN_GATES 上');
  const root = await scratchDir('database-target-gate-');
  const appRoot = path.join(root, 'generated-app');
  await mkdir(path.join(appRoot, '.manus'), { recursive: true });
  await mkdir(path.join(appRoot, 'server/manus-domain'), { recursive: true });

  // 默认档：一行 pass，没有环境变量要配。
  await writeFile(path.join(root, 'database-target.json'), JSON.stringify({
    schemaVersion: 1, provider: 'local-sqlite', source: 'default',
    environment: PROVIDER_ENVIRONMENT['local-sqlite'],
  }));
  const plain = await databaseTargetGate(root, appRoot);
  assert.equal(plain.status, 'pass');
  assert.equal(plain.provider, 'local-sqlite');
  assert.equal(plain.gate, 'database-target');
  // 记录都没有的老 root 也一样是这一行，不是 null —— 少一行就是整份报告读成不完整。
  const bare = await scratchDir('database-target-bare-');
  assert.equal((await databaseTargetGate(bare, path.join(bare, 'generated-app'))).status, 'pass');

  // MySQL 档、门面认不出这个驱动：产品会静默跑在 SQLite 上，这是 fail。
  await writeFile(path.join(root, 'database-target.json'), JSON.stringify({
    schemaVersion: 1,
    provider: 'mysql',
    source: 'user-prompt',
    evidence: { sentence: '数据用 MySQL 存储', matched: 'MySQL' },
    environment: PROVIDER_ENVIRONMENT.mysql,
  }));
  // manifest 说 mysql —— 只读声明的判据会在这里假绿。
  await writeFile(path.join(appRoot, '.manus/provider-manifest.json'),
    JSON.stringify({ provider: 'mysql', installed: true }));
  await writeFile(path.join(appRoot, 'server/manus-domain/database.ts'),
    "import { DatabaseSync } from 'node:sqlite';\nexport const domainDatabase = new DatabaseSync('.data/app.sqlite');\n");
  const blind = await databaseTargetGate(root, appRoot);
  assert.equal(blind.status, 'fail', 'manifest 说 mysql 而门面只有 sqlite，门却放行了');
  assert.equal(blind.provider, 'mysql');
  assert.match(blind.detail, /MySQL/u, '拒绝里没有印出请求原句');

  // 门面认了驱动，但这台机器上没设必需的环境变量：warn，不拦，交付说明里印出来。
  await writeFile(path.join(appRoot, 'server/manus-domain/database.ts'),
    "const provider = process.env.DATABASE_PROVIDER ?? 'local-sqlite';\n"
    + "export const domainDatabase = provider === 'mysql' ? mysqlBackend() : sqliteBackend();\n");
  const previous = process.env.DATABASE_PROVIDER;
  delete process.env.DATABASE_PROVIDER;
  try {
    const unset = await databaseTargetGate(root, appRoot);
    assert.equal(unset.status, 'warn');
    assert.match(unset.detail, /DATABASE_PROVIDER/u);
    process.env.DATABASE_PROVIDER = 'mysql';
    const set = await databaseTargetGate(root, appRoot);
    assert.equal(set.status, 'pass');
  } finally {
    if (previous === undefined) delete process.env.DATABASE_PROVIDER;
    else process.env.DATABASE_PROVIDER = previous;
  }
});
