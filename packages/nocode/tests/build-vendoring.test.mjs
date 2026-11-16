// 打包时 vendor 的那份 forge 从哪儿来。
//
// 曾经是 `new-sKills/dist/dajgo-forge` —— forge 上一次自己打包的产物。于是这个归档是
// 「forge 上次打包是什么时候」的函数，而不是「forge 源码现在是什么」的函数，且失败方向
// 最坏：forge 打包之后改的模板在这里直接缺席，而这条 build 照常成功并打印体积。真实抓到
// 过一次（`ViewLink` 的 `aria-current="page"`，归档比它晚 52 分钟却没有它）。移除中转的
// 那一刻实测：forge 源码与它的 dist 之间有 6 个文件不同。
//
// 这条测试盯的是接线，不是文案：两条 build 必须组装同一棵树（同一个函数），而这条不许再
// 出现 forge 的 dist 路径。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { forgeRoot } from '../scripts/lib/assets.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('vendor 的 forge 由源码组装，不再经过 forge 的 dist', async () => {
  const build = await readFile(path.join(ROOT, 'build.mjs'), 'utf8');
  assert.ok(
    /assembleForgePackage\(forgeRoot, sharedRoot, vendorTarget\)/u.test(build),
    'vendor 必须调用 package-tree 的组装函数，指向 forge 的源码根',
  );
  assert.doesNotMatch(
    build.replace(/^\/\/.*$/gmu, ''),
    /dist\/dajgo-forge/u,
    '注释之外不许再出现 forge 的 dist 路径——中转就是这条测试要挡住的东西',
  );
});

test('两条 build 用的是同一个组装函数', async () => {
  const forge = await forgeRoot();
  // forge 的打包产物不带它自己的 `build.mjs`，所以这条断言在装好的技能里没有对照物可读。
  // 报成跳过而不是失败：一套在接收方那里必然红一条的测试，教会读者的第一件事是忽略它。
  const theirs = await readFile(path.join(forge, 'build.mjs'), 'utf8').catch(() => null);
  if (theirs === null) {
    console.log(`# skip: dajgo-forge at ${forge} 是打包形状，不带 build.mjs 可比`);
    return;
  }
  const mine = await readFile(path.join(ROOT, 'build.mjs'), 'utf8');
  for (const [name, source] of [['forge', theirs], ['nocode', mine]]) {
    assert.match(source, /assembleForgePackage/u, `${name} 的 build 必须走同一个组装函数`);
    assert.match(source, /package-tree\.mjs/u, `${name} 的 build 必须从 package-tree.mjs 取它`);
  }
  // 两条 build 各自决定的部分必须留在各自那边：forge 跑自己的测试和 precompute，
  // nocode 不替它跑——那会把别人在途的半成品重算进 forge 的源码树。
  assert.match(theirs, /forge\.mjs', 'precompute'/u, 'forge 的 build 自己刷新它的缓存');
  assert.doesNotMatch(mine, /forge\.mjs', 'precompute'/u, 'nocode 的 build 不替 forge 跑 precompute');
});

test('未提交的 forge 改动会挡住 vendor 打包，除非显式放行', async () => {
  const build = await readFile(path.join(ROOT, 'build.mjs'), 'utf8');
  // 直接从源码打包意味着归档里就是磁盘上的东西，提交与否都一样。这个仓库有多个会话同时
  // 写，且真的把别人的半成品冻进过归档一次（dist 从 34MB 掉到 9.8MB）。
  assert.match(build, /NOCODE_BUILD_DIRTY_FORGE/u);
  assert.match(build, /--allow-dirty-forge/u);
  // 拦截必须在跑测试之前：一条先花几分钟跑完测试再拒绝的 build，操作者会学会跳过它。
  // 钉的是「在测试闸门之前」，不是某一个测试文件名——闸门从单文件改成整个目录时，这条
  // 断言按字面匹配失效了，而它要表达的顺序一点没变。
  const gate = build.indexOf("execFileSync(process.execPath, ['--test'");
  assert.notEqual(gate, -1, '找不到 build 的测试闸门');
  assert.ok(build.indexOf('NOCODE_BUILD_DIRTY_FORGE') < gate, '脏树检查要排在测试之前');
  // 而且必须是退出，不是打印一行警告了事——旧的陈旧性检查是 warn，因为那时 dist 本身
  // 还是一份有人有意做的快照；现在默认打包的是活的工作树。
  const guard = build.slice(build.indexOf('if (vendor && !allowDirtyForge) {'));
  assert.match(guard.slice(0, guard.indexOf('execFileSync(process.execPath')), /process\.exit\(1\)/u);
});

test('自有树的未提交改动会被点名，但不拦住打包', async () => {
  const build = await readFile(path.join(ROOT, 'build.mjs'), 'utf8');
  // forge 的树守得住、自己的树守不住，是这个 build 真实有过的形状：2026-08-30 打完包做
  // 安装态验收的十分钟里，另一个会话写了 8 个 `template-fragment/structures/*`，那一刻重打包
  // 会把半写的渲染器封进归档，而唯一拦住它的是测试当时恰好是红的。
  assert.match(build, /NOCODE_BUILD_UNCOMMITTED/u);
  const block = build.slice(build.indexOf('NOCODE_BUILD_UNCOMMITTED'));
  const gate = build.indexOf("execFileSync(process.execPath, ['--test'");
  assert.ok(build.indexOf('NOCODE_BUILD_UNCOMMITTED') < gate,
    '来源清单要在测试之前打印：跑完五秒测试才说「顺便，这些不是你的」已经晚了');
  // 而且必须**不**退出。与 forge 那道闸门的不对称是有意的：forge 的源码从来不是你要打的东西，
  // 那里的未提交改动永远是别人没写完；这棵树就是你要打的东西，未提交的通常正是你自己的修复，
  // 拦住等于要求每次打包前先提交。
  assert.doesNotMatch(block.slice(0, block.indexOf('execFileSync(process.execPath')),
    /process\.exit\(/u, '自有树是警告不是拒绝');
  // 逐条列出文件，不是只报个数：数字说不出哪一条不是你的，而分辨这件事正是它存在的理由。
  assert.match(block, /mine\.map\(/u);
});

test('包身份覆盖完整内容树，而不是只散列四个入口文件', async () => {
  const build = await readFile(path.join(ROOT, 'build.mjs'), 'utf8');
  assert.match(build, /content:\s*\{\s*treeSha256:/u);
  assert.match(build, /treeDigest\(packageRoot\)/u);
});
