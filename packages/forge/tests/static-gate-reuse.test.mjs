// The static gates as a cached function of the tree.
//
// A measured 50-minute run computed the full static half 26 times and about half were
// over an unchanged tree — `verify --static && verify` chained computes it twice back to
// back, and the recommended static-then-browser rhythm recomputes at the browser step
// what passed seconds earlier. ~13s of tsc and vite build each time. The gates read the
// tree and nothing else, so an unchanged key is the same answer.

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { recordStatic, reusableStatic } from '../scripts/gate-baseline.mjs';
import { compilerVerifyKey, staticVerifyKey } from '../scripts/stages.mjs';

async function appRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-static-reuse-'));
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await mkdir(path.join(root, 'server'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'client/src/App.tsx'), 'export default () => null;\n');
  await writeFile(path.join(root, 'server/index.ts'), 'export {};\n');
  await writeFile(path.join(root, 'industry/final-app-definition.json'), '{}');
  await writeFile(path.join(root, 'package.json'), '{"name":"app"}');
  return root;
}

test('the key follows every input class the gates read', async () => {
  const root = await appRoot();
  const first = await staticVerifyKey(root);
  assert.equal(await staticVerifyKey(root), first, 'stable over an unchanged tree');

  // An authored page.
  await writeFile(path.join(root, 'client/src/App.tsx'), 'export default () => <div/>;\n');
  const afterEdit = await staticVerifyKey(root);
  assert.notEqual(afterEdit, first);

  // The shipped contract — `extend`, `drop` and `restore` all write here.
  await writeFile(path.join(root, 'industry/final-app-definition.json'), '{"entities":[]}');
  const afterContract = await staticVerifyKey(root);
  assert.notEqual(afterContract, afterEdit);

  // The dependency manifest, which lives outside the source roots — `forge install`
  // edits it, and a key that missed it would reuse a build verdict across a new
  // dependency.
  await writeFile(path.join(root, 'package.json'), '{"name":"app","dependencies":{}}');
  assert.notEqual(await staticVerifyKey(root), afterContract);
});

test('recorded results come back only for the exact key', async () => {
  const root = await appRoot();
  const key = await staticVerifyKey(root);
  const results = [
    { gate: 'typecheck', status: 'pass' },
    { gate: 'build', status: 'fail', detail: 'one error' },
  ];
  await recordStatic(root, key, results);
  // Failures are reused too, deliberately: if nothing changed, the failure is still
  // there, and answering instantly beats 13 seconds of rediscovery.
  assert.deepEqual(await reusableStatic(root, key), results);
  assert.equal(await reusableStatic(root, 'a-different-key'), null);
  assert.equal(await reusableStatic(root, null), null);

  // The cache shares .manus/gate-baseline.json with the regression baseline; writing
  // one half must not evict the other.
  const stored = JSON.parse(await readFile(path.join(root, '.manus/gate-baseline.json'), 'utf8'));
  assert.ok(stored.static.key, 'the static cache is in the shared file');
  await recordStatic(root, 'newer-key', [{ gate: 'typecheck', status: 'pass' }]);
  assert.equal(await reusableStatic(root, key), null, 'a newer record replaces the old key');
});

test('the run ledgers under .manus never enter the key', async () => {
  const root = await appRoot();
  const before = await staticVerifyKey(root);
  // Everything a verify run writes as a side effect. If any of these fed the key, the
  // cache could never hit twice in a row.
  await mkdir(path.join(root, '.manus'), { recursive: true });
  for (const ledger of ['gate-baseline.json', 'browser-observation.json', 'forge-repair-rounds.json', 'forge-advice-said.json']) {
    await writeFile(path.join(root, `.manus/${ledger}`), JSON.stringify({ at: ledger.length }));
  }
  assert.equal(await staticVerifyKey(root), before);
  // The one .manus file that IS an input: the attachment summary the data gate reads.
  await writeFile(path.join(root, '.manus/tabular-data-summary.json'), '{"files":[]}');
  assert.notEqual(await staticVerifyKey(root), before);
});

// 两个编译器有自己的键,因为它们读的东西比另外 23 道门窄。
//
// `tsc --noEmit` 编译 `tsconfig.json` 的 include,`vite build` 打包 `vite.config.ts` 的
// root,两者都够不到 `industry/` —— 在生成应用里 grep 过,`client/` 和 `server/` 里提到那个
// 目录的地方全是注释和一个运行期路径常量。而 `fixtures --apply` 每次都写 `industry/`。
// 实测(18 视图应用):只动 `industry/` 时 8.09s → 0.74s,只动 `client/src` 时仍是 8.50s。
//
// 这些断言的方向是**安全的那一侧**:新键必须比它接手的那个键盖得更宽,只少了那一个有证据
// 够不到的目录。拆缓存键的代价只会以假绿的形式支付。
test('the compiler key follows every input tsc or vite build reads', async () => {
  const root = await appRoot();
  await mkdir(path.join(root, 'shared'), { recursive: true });
  await writeFile(path.join(root, 'shared/types.ts'), 'export type A = 1;\n');
  await writeFile(path.join(root, 'client/index.html'), '<html lang="zh-CN"></html>\n');
  await writeFile(path.join(root, 'tsconfig.json'), '{"include":["client/src/**/*"]}');
  await writeFile(path.join(root, 'vite.config.ts'), 'export default {};\n');

  // 这四个是旧键从来没盖过的,而两个编译器都读它们。
  for (const [file, edited] of [
    ['shared/types.ts', 'export type A = 2;\n'],
    ['client/index.html', '<html lang="en" dir="rtl"></html>\n'],
    ['tsconfig.json', '{"include":["client/src/**/*","shared/**/*"]}'],
    ['vite.config.ts', 'export default { build: {} };\n'],
    ['client/src/App.tsx', 'export default () => <span/>;\n'],
    ['server/index.ts', 'export const x = 1;\n'],
    ['package.json', '{"name":"app","dependencies":{"react":"19"}}'],
  ]) {
    const before = await compilerVerifyKey(root);
    await writeFile(path.join(root, file), edited);
    assert.notEqual(await compilerVerifyKey(root), before, `${file} must invalidate the compiler key`);
  }
});

test('an industry-only write moves the static key and not the compiler key', async () => {
  const root = await appRoot();
  const compilerBefore = await compilerVerifyKey(root);
  const staticBefore = await staticVerifyKey(root);
  // 正是 `fixtures --apply` 在多数运行里做的那件事。
  await writeFile(path.join(root, 'industry/fixture-plan.json'), '{"entities":[]}');
  assert.equal(await compilerVerifyKey(root), compilerBefore, 'no compiler input changed');
  assert.notEqual(await staticVerifyKey(root), staticBefore, 'the contract gates must still rerun');
});

test('the two caches live in one file under their own names and do not evict each other', async () => {
  const root = await appRoot();
  const compilerKey = await compilerVerifyKey(root);
  const staticKey = await staticVerifyKey(root);
  const compiled = [{ gate: 'typecheck', status: 'pass' }, { gate: 'build', status: 'pass' }];
  await recordStatic(root, compilerKey, compiled, 'compiler');
  await recordStatic(root, staticKey, [...compiled, { gate: 'markers', status: 'pass' }]);
  assert.deepEqual(await reusableStatic(root, compilerKey, 'compiler'), compiled);
  assert.equal((await reusableStatic(root, staticKey)).length, 3);
  // 槽位之间不串:用 compiler 的键去问 static 那格必须落空。
  assert.equal(await reusableStatic(root, compilerKey), null);
});

test('a baseline written before the split has no compiler slot and recomputes', async () => {
  const root = await appRoot();
  // 老运行留下的文件:只有 `static`。没有迁移,也不该有假命中。
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await writeFile(path.join(root, '.manus/gate-baseline.json'), JSON.stringify({
    schemaVersion: 1,
    static: { key: await staticVerifyKey(root), results: [{ gate: 'typecheck', status: 'pass' }] },
  }));
  assert.equal(await reusableStatic(root, await compilerVerifyKey(root), 'compiler'), null);
});

// 内层的输入必须是外层的子集,否则外层先决定、把内层吞掉。
//
// 这条是实测出来的,不是推出来的:折叠之前,改 `shared/types.ts` 后 `verify --static` 用
// 0.13s 答完并复用了全部 25 道门 —— 外层键从来不盖 `shared/`,于是它命中,连编译器那一格
// 都没轮到。缓存的代价只会以假绿支付,而这就是一次。
test('every compiler input also moves the full static key', async () => {
  const root = await appRoot();
  await mkdir(path.join(root, 'shared'), { recursive: true });
  for (const [file, first] of [
    ['shared/types.ts', 'export type A = 1;\n'],
    ['client/index.html', '<html lang="zh-CN"></html>\n'],
    ['tsconfig.json', '{"include":["client/src/**/*"]}'],
    ['vite.config.ts', 'export default {};\n'],
  ]) {
    await writeFile(path.join(root, file), first);
    const staticBefore = await staticVerifyKey(root);
    const compilerBefore = await compilerVerifyKey(root);
    await writeFile(path.join(root, file), `${first}// edited\n`);
    assert.notEqual(await compilerVerifyKey(root), compilerBefore, `${file} moves the compiler key`);
    assert.notEqual(await staticVerifyKey(root), staticBefore, `${file} must move the static key too`);
  }
});
