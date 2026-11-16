// 出厂预置的能力包:三处声明不许漂开,预置了就不许再装一次。
//
// 量出来的那一次:一份声明了 `documents` 的产品(NightPOS,POS 小票),`scaffold` 现场
// `pnpm add pdf-lib @pdf-lib/fontkit`,`capability-plan.json` 旁边的回执自己记着
// `installMs: 53127` —— scaffold 全程 1m04s 的八成。而这两个包对**每一个**走 derive 的
// 产品都可能要:请求里写了小票/单据/标签/打印,derive 就会写出 `app.documents`。
//
// 所以它们改成随模板出厂,而这件事有三处声明必须同时成立:
//
//   ① `capability-plan.mjs` 的 `TEMPLATE_SHIPPED_PACKAGES` —— 跳过安装的判据
//   ② `templates/web-db-user/package.json` 的 `dependencies` —— 包真的在
//   ③ 它旁边的两份锁文件 —— `pnpm install --frozen-lockfile` 与 `npm ci` 都得装得出来
//
// 少任何一处的失败形状都是「看起来是对的」那一类:①有②无,产品在 typecheck 上背
// `TS2307: Cannot find module 'pdf-lib'`,报的还不是那个产品的问题;②有③无,`npm ci`
// 对清单与锁的分歧的答复是拒绝**整个**安装,而交付说明把它印成第二条启动路径。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  PACKAGE_BY_CAPABILITY,
  TEMPLATE_SHIPPED_PACKAGES,
  applyCapabilityPlan,
} from '../scripts/lib/capability-plan.mjs';
import { templateFile, scratchDir } from './paths.mjs';

const split = spec => {
  const at = spec.lastIndexOf('@');
  return { name: spec.slice(0, at), version: spec.slice(at + 1) };
};

test('预置的每个说明符都是某条能力真的要的那一个', () => {
  const wanted = new Set(Object.values(PACKAGE_BY_CAPABILITY).flat());
  assert.ok(TEMPLATE_SHIPPED_PACKAGES.length > 0, '预置集合空了,这条改动就没有发生');
  for (const spec of TEMPLATE_SHIPPED_PACKAGES) {
    assert.ok(wanted.has(spec),
      `${spec} 不在 PACKAGE_BY_CAPABILITY 里 —— 逐字不同的说明符挡不住任何一次安装,`
      + '产品会把同一个包再装一遍,而这次改动的全部意义就是不装那一遍');
  }
});

test('模板清单声明了预置的每一个包,版本逐字相同', async () => {
  const manifest = JSON.parse(await readFile(await templateFile('package.json'), 'utf8'));
  const declared = { ...manifest.dependencies, ...manifest.devDependencies };
  for (const spec of TEMPLATE_SHIPPED_PACKAGES) {
    const { name, version } = split(spec);
    assert.equal(declared[name], version,
      `模板没有声明 ${spec}(拿到 ${JSON.stringify(declared[name])})—— `
      + '跳过安装的判据会因此落空,或者更糟:判据成立而包不在,产品挂 TS2307');
  }
});

test('两份锁文件都能把预置的包装出来', async () => {
  const pnpmLock = await readFile(await templateFile('pnpm-lock.yaml'), 'utf8');
  const npmLock = JSON.parse(await readFile(await templateFile('package-lock.json'), 'utf8'));
  for (const spec of TEMPLATE_SHIPPED_PACKAGES) {
    const { name, version } = split(spec);
    // pnpm 的扁平仓段落里,一个包一条 `  <name>@<version>:` —— 作用域包(`@` 开头)
    // 在 YAML 里必须带引号,所以两种写法都认。
    assert.ok(pnpmLock.includes(`\n  ${name}@${version}:\n`)
      || pnpmLock.includes(`\n  '${name}@${version}':\n`),
      `pnpm-lock.yaml 里没有 ${spec} —— 重新生成:在模板目录跑 \`pnpm install --lockfile-only\``);
    const entry = npmLock.packages?.[`node_modules/${name}`];
    assert.equal(entry?.version, version,
      `package-lock.json 里没有 ${spec} —— 重新生成:\`node new-sKills/scripts/npm-lockfile.mjs\``);
  }
});

test('模板已经带着的包不再现装一次,回执是 not-required 而不是 completed', async () => {
  const appRoot = await scratchDir('nocode-preinstalled-');
  const manifest = JSON.parse(await readFile(await templateFile('package.json'), 'utf8'));
  await writeFile(path.join(appRoot, 'package.json'), JSON.stringify(manifest, null, 2));
  let calls = 0;
  const result = await applyCapabilityPlan(appRoot, {
    capabilities: ['document.pdf'],
    packages: [...PACKAGE_BY_CAPABILITY['document.pdf']],
    languagePacks: [],
  }, { runForge: async () => { calls += 1; return { code: 0, stdout: '', stderr: '' }; } });

  assert.equal(result.status, 'ok');
  assert.equal(calls, 0, '一个包都不缺的时候不该调用安装器 —— 那一次调用就是量到的 53 秒');
  assert.equal(result.install, 'not-required');
  assert.equal(result.installMs, 0);
  // 声明一个不删:`scaffold` 拿 `packages` 逐个 stat 到 node_modules 去核对,那道读盘
  // 判据是这个仓库付过一整轮诊断才换来的,不能因为「我们知道它在」就把它从声明里拿走。
  assert.deepEqual(result.packages, [...PACKAGE_BY_CAPABILITY['document.pdf']].sort());
  assert.deepEqual(result.preinstalled, [...PACKAGE_BY_CAPABILITY['document.pdf']].sort());
  const report = JSON.parse(await readFile(path.join(appRoot, '.manus/capability-plan.json'), 'utf8'));
  assert.deepEqual(report.capabilities, ['document.pdf']);
});

test('没预置的那些照旧现装,而且只装它们', async () => {
  const appRoot = await scratchDir('nocode-partly-preinstalled-');
  const manifest = JSON.parse(await readFile(await templateFile('package.json'), 'utf8'));
  await writeFile(path.join(appRoot, 'package.json'), JSON.stringify(manifest, null, 2));
  const calls = [];
  const result = await applyCapabilityPlan(appRoot, {
    capabilities: ['document.pdf', 'import.xlsx'],
    packages: [...PACKAGE_BY_CAPABILITY['document.pdf'], ...PACKAGE_BY_CAPABILITY['import.xlsx']],
    languagePacks: [],
  }, { runForge: async args => { calls.push(args); return { code: 0, stdout: '', stderr: '' }; } });

  assert.equal(result.status, 'ok');
  assert.equal(result.install, 'completed');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ['install', appRoot, '--package',
    'xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz']);
  assert.deepEqual(result.installed, ['xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz']);
});

test('一个用旧模板 scaffold 出来的 run root 照旧现装', async () => {
  // 判据读的是**这个应用的清单**,不是这个仓库现在的模板:旧 run root 里 `pdf-lib` 就是
  // 不在 `package.json` 里,把它当成已装等于让 typecheck 去发现这件事。
  const appRoot = await scratchDir('nocode-old-run-root-');
  await writeFile(path.join(appRoot, 'package.json'),
    JSON.stringify({ name: 'old', dependencies: { react: '^19.2.1' } }, null, 2));
  const calls = [];
  const result = await applyCapabilityPlan(appRoot, {
    capabilities: ['document.pdf'],
    packages: [...PACKAGE_BY_CAPABILITY['document.pdf']],
    languagePacks: [],
  }, { runForge: async args => { calls.push(args); return { code: 0, stdout: '', stderr: '' }; } });

  assert.equal(result.install, 'completed');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].at(-1).split(',').sort(), [...PACKAGE_BY_CAPABILITY['document.pdf']].sort());
});

test('--skip-install 不再把模板的声明重写一遍', async () => {
  // 重写同值时无害,值一变就是清单与两份锁文件对不上 —— `npm ci` 对这种分歧的答复是
  // 拒绝整个安装,而报出来的只有一个包名。
  const appRoot = await scratchDir('nocode-skip-preinstalled-');
  const manifest = JSON.parse(await readFile(await templateFile('package.json'), 'utf8'));
  manifest.dependencies['pdf-lib'] = '1.17.1';
  await mkdir(appRoot, { recursive: true });
  await writeFile(path.join(appRoot, 'package.json'), JSON.stringify(manifest, null, 2));
  const before = await readFile(path.join(appRoot, 'package.json'), 'utf8');
  const result = await applyCapabilityPlan(appRoot, {
    capabilities: ['document.pdf'],
    packages: [...PACKAGE_BY_CAPABILITY['document.pdf']],
    languagePacks: [],
  }, { skipInstall: true, runForge: async () => { throw new Error('不该被调用'); } });

  assert.equal(result.install, 'not-required');
  assert.equal(await readFile(path.join(appRoot, 'package.json'), 'utf8'), before,
    'package.json 被改写了 —— 预置的包不该再被写进清单一次');
});
