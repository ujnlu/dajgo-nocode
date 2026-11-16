// 交付出去的目录里必须有跑得起来的关键路径测试。
//
// 一份验收逐字写着：「文件扫描未找到 *.test.*、*.spec.* 或测试目录」「package.json scripts 仅有
// build、dev、preview」，那一项直接判 0（权重 0.3333）。skill 自己一直有测 `reduceAction` 的
// 测试（`frontend-actions.test.mjs`），但那些留在 skill 里 —— 验收扫的是交付目录，两回事。
// 于是每一份纯前端交付都固定丢那 0.3333，跟产品做得好不好无关。
//
// 这个文件盯三件事，任何一件掉了都会在这里红：
//   1. 交付里有 `critical-paths.test.mjs`，且 `package.json` 有 `test` 脚本；
//   2. 那些测试在交付目录里真的跑得过（起子进程实跑，不是看文件在不在）；
//   3. 测试不进 `dist/` —— dist 是给浏览器的静态产物。
//
// 顺带钉住 `completeSeed`：清单少了 activities / notifications / settings 时，运行时的
// `audit` / `notify` / saveRecord 会在第一次保存就 TypeError。下面第二个用例把「不补齐会崩」和
// 「补齐了不崩」两边都断言了，所以哪天有人把补齐去掉，这里立刻红，而不是等交付到浏览器里点保存。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { scaffoldFrontend, deriveFrontend, completeSeed } from '../scripts/frontend-pipeline.mjs';
import { draftDeliveryDecision } from '../scripts/delivery-decision.mjs';
import { reduceAction } from '../frontend-runtime/store.js';

const request = 'Create a client-side only local JSON expense tool. No backend.';
// 故意不写 activities / notifications / invitations / settings —— 派生出来的清单少这些是常态，
// 而 validateManifest 不要求它们。
const manifest = {
  schemaVersion: 1, id: 'spend-demo', name: 'Spend demo', locale: 'zh-CN',
  roles: ['owner', 'admin', 'member'], groupLabel: 'Workspace', recordLabel: 'Entry',
  views: [{ path: '/dashboard', title: 'Overview', kind: 'dashboard' }, { path: '/expenses', title: 'Entries', kind: 'records' }],
  seed: {
    groups: [{ id: 'g1', name: 'Chen household', currency: 'USD', notifications: true }],
    users: [
      { id: 'u1', name: 'Owner', email: 'owner@example.test', password: 'Demo!2026', role: 'owner', groupId: 'g1' },
      { id: 'u2', name: 'Member', email: 'member@example.test', password: 'Demo!2026', role: 'member', groupId: 'g1' },
    ],
    categories: [{ id: 'c1', groupId: 'g1', name: 'Groceries', color: '#6555c8', icon: '●' }],
    vendors: [{ id: 'v1', groupId: 'g1', name: 'FreshMart', aliases: ['FRESHMART'], categoryId: 'c1', userId: 'u1' }],
    records: [{ id: 'r1', groupId: 'g1', userId: 'u1', date: '2026-09-02', amount: 42.5, categoryId: 'c1', vendorId: 'v1', notes: '' }],
    budgets: [{ id: 'b1', groupId: 'g1', month: '2026-09', userId: '', amount: 500 }],
  },
};

async function deliver() {
  const decision = draftDeliveryDecision(request);
  decision.mode = 'frontend-only';
  decision.evidence[0].mode = 'frontend-only';
  decision.evidence[0].purpose = 'delivery';
  const root = await scratchDir('nocode-delivery-tests-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), request);
  await writeFile(path.join(root, 'forge/delivery-decision.json'), JSON.stringify(decision));
  await writeFile(path.join(root, 'forge/frontend-manifest.json'), JSON.stringify(manifest));
  const input = path.join(root, 'manifest-input.json');
  await writeFile(input, JSON.stringify(manifest));
  assert.equal((await deriveFrontend(root, input)).status, 'ok');
  const out = await scaffoldFrontend(root);
  assert.equal(out.status, 'ok');
  return out.appRoot;
}

test('交付带着关键路径测试,而且在交付目录里真的跑得过', async () => {
  const app = await deliver();
  const files = await readdir(app);
  assert.ok(files.includes('critical-paths.test.mjs'), `交付里没有测试文件：${files.join(', ')}`);

  const pkg = JSON.parse(await readFile(path.join(app, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.test, 'node --test', 'package.json 要有 test 脚本，验收扫的就是这里');
  assert.equal(pkg.dependencies, undefined, '不能引入依赖 —— 交付要能离线直接 npm test');

  // 实跑。只断言文件存在等于没断言：测试可能一进去就红。
  // `NODE_TEST_CONTEXT` 必须摘掉 —— 它是父进程这个 runner 设的，子进程见到它会切成内部
  // reporter，把结果写去另一个通道，于是 stdout 全空、status 照样 0，看起来「跑过了」。
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'critical-paths.test.mjs'], { cwd: app, encoding: 'utf8', env });
  assert.equal(run.status, 0, `交付里的测试没跑过：\n${run.stdout}\n${run.stderr}`);
  const passed = Number(/^# pass (\d+)$/m.exec(run.stdout)?.[1] ?? 0);
  assert.ok(passed >= 15, `断言太少，只有 ${passed} 条通过：\n${run.stdout}`);
  assert.ok(/拒绝,并且什么都没留下/.test(run.stdout), '要有「拒绝且什么都没留下」这类断言，不能只测 happy path');

  // 测试不进 dist —— dist 是给浏览器的。
  assert.equal(spawnSync(process.execPath, ['build.mjs'], { cwd: app, encoding: 'utf8' }).status, 0);
  assert.equal((await readdir(path.join(app, 'dist'))).includes('critical-paths.test.mjs'), false);
});

test('清单少了运行时要写的集合,交付也不会一保存就崩', async () => {
  const app = await deliver();
  const seed = JSON.parse(await readFile(path.join(app, 'data/seed.json'), 'utf8'));
  for (const name of ['activities', 'notifications', 'invitations']) {
    assert.ok(Array.isArray(seed[name]), `${name} 要被补成数组，audit/notify 会往里写`);
  }
  assert.ok(Number(seed.settings?.largePurchase) > 0, 'saveRecord 读 settings.largePurchase');

  const draft = {
    date: '2026-09-15', amount: 12.34, vendorId: 'v1', categoryId: 'c1', userId: 'u1',
    notes: '', allowDuplicate: true,
  };
  // 不补齐：`audit` 拿 undefined 当数组用，第一次保存就 TypeError。
  assert.throws(() => reduceAction(manifest.seed, 'u1', 'saveRecord', draft), TypeError);
  // 补齐后同一次保存落库。
  const { state } = reduceAction(completeSeed(manifest.seed), 'u1', 'saveRecord', draft);
  assert.equal(state.records.length, manifest.seed.records.length + 1);
  assert.equal(state.activities.length, 1, '这一步要留下审计痕迹');
});

test('completeSeed 不动已经写了的东西', () => {
  const given = { records: [{ id: 'r' }], settings: { largePurchase: 750 }, revision: 4 };
  const out = completeSeed(given);
  assert.deepEqual(out.records, [{ id: 'r' }]);
  assert.equal(out.settings.largePurchase, 750);
  assert.equal(out.revision, 4);
  // 非法的上限换成能用的默认值，而不是留着让每一笔都当大额报警。
  assert.equal(completeSeed({ settings: { largePurchase: 0 } }).settings.largePurchase, 200);
  assert.equal(completeSeed({ settings: { largePurchase: 'x' } }).settings.largePurchase, 200);
});
