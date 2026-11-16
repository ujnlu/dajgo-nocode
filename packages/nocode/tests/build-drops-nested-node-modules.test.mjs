import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, symlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { forgeRoot, sharedAssetsRoot } from '../scripts/lib/assets.mjs';
import { scratchDir } from './paths.mjs';

// 一个符号链接环，曾经是这个归档的三分之二。
//
// 打包用 `cpSync(..., { dereference: true })` 复制 `node_modules` —— 理由是正当的：一个把
// `node_modules` 链到别处的检出（worktree 就是），不解引用就一个 playwright-core 都打不进去，
// 浏览器 QA 在安装态静默失效。但检出里可以同时存在反方向的链接：nocode 自己的
// `node_modules` 指向共享安装，而那个安装里又有一个 `node_modules/node_modules` 指回来。
// 两条都不是磁盘上的错误，`.gitignore` 两条都盖着，所以 `git status` 干净、build 自己的脏源
// 检查也看不见它们。
//
// 实测一份真实归档：playwright-core 被复制 **21 份**，解包 101.4MB 里 67.4MB 是重复，
// zip 34.4MB 里只有约 16MB 是内容。而 build 报告的 `unpackedBytes` 是 34MB —— 因为
// `treeSize` 和 `treeDigest` 一样跳过符号链接、量的是**源**目录，所以它不可能发现这件事。
// `package-tree.mjs` 是 forge 的**构建工具**，按 `FORGE_OWN` 的设计不进归档 —— 于是这四条
// 在安装态一律 ERR_MODULE_NOT_FOUND，一个装好的包里凭空多出 4 条红。它证的是打包这一步的
// 行为，装完之后本来也没有什么可证的，所以缺它时跳过而不是失败：跳过说的是「没量」，
// 失败说的是「量了，坏的」，这两句话在这里差得很远。`build-vendoring.test.mjs` 对同一个
// 形状已经这么做了。
const buildToolAt = async () => path.join(await forgeRoot(), 'package-tree.mjs');
const packagedShape = { skip: '安装态没有 package-tree.mjs：它是 forge 的构建工具，按设计不进归档' };
const onlyInCheckout = existsSync(path.join(await forgeRoot(), 'package-tree.mjs')) ? {} : packagedShape;

const nested = async () => {
  const root = await scratchDir('nocode-nested-nm-');
  const nm = path.join(root, 'node_modules');
  await mkdir(path.join(nm, 'playwright-core/lib'), { recursive: true });
  await writeFile(path.join(nm, 'playwright-core/package.json'), '{"name":"playwright-core"}');
  // 环被解引用之后在包里的样子：一层套一层的**真实**目录。
  await mkdir(path.join(nm, 'node_modules/node_modules/playwright-core'), { recursive: true });
  await writeFile(path.join(nm, 'node_modules/node_modules/playwright-core/package.json'), '{}');
  // 一个正当的传递依赖也长这样，同样该走 —— 解析器从引用它的文件**向上**找，包里这层
  // 永远读不到。
  await mkdir(path.join(nm, 'some-package/node_modules/dep'), { recursive: true });
  return { root, nm };
};

test('嵌套的 node_modules 被逐个点名，每个只报最外那层', onlyInCheckout, async () => {
  const { nm } = await nested();
  const { nestedNodeModules } = await import(path.join(await forgeRoot(), 'package-tree.mjs'));
  const found = nestedNodeModules(nm).map(entry => path.relative(nm, entry).split(path.sep).join('/'));
  assert.deepEqual(found.sort(), ['node_modules', 'some-package/node_modules'],
    '删掉最外那层就带走整棵子树，所以里面那层不必也不该单独出现');
  // 顶层那个 playwright-core 是要保住的那份 —— 它不在名单里。
  assert.ok(!found.some(entry => entry.startsWith('playwright-core')));
});

test('一棵没有嵌套的树上它什么都不报', onlyInCheckout, async () => {
  const root = await scratchDir('nocode-flat-nm-');
  await mkdir(path.join(root, 'playwright-core/lib'), { recursive: true });
  const { nestedNodeModules } = await import(path.join(await forgeRoot(), 'package-tree.mjs'));
  assert.deepEqual(nestedNodeModules(root), []);
});

// 这条原先钉的是「链接不被修剪」：链接不是一棵树，解开它是另一个操作。前半句对，后半句的
// 代价在 2026-09-07 量出来了：`dereference: true` 把指回上游的 `node_modules/node_modules`
// 原样写成链接，修剪只认目录，链接留进 dist；`zip -r` 不带 `-y` 会跟着它走进构建机自己的
// 树、撞上那个环、归档 21 层 —— 一个 `find -type d` 数出恰好一份 playwright-core 的 dist，
// 打出 21 份、18MB/31MB 的包。所以「另一个操作」现在就在这里：`packageSymlinks` 点名，
// 打包把它们删掉。`nestedNodeModules` 照旧不递归进链接，那一半没变。
test('残留的符号链接不被当成要递归的树，但会被 packageSymlinks 点名', onlyInCheckout, async () => {
  const root = await scratchDir('nocode-link-nm-');
  await mkdir(path.join(root, 'real'), { recursive: true });
  await symlink(path.join(root, 'real'), path.join(root, 'node_modules'));
  const { nestedNodeModules, packageSymlinks } = await import(path.join(await forgeRoot(), 'package-tree.mjs'));
  assert.deepEqual(nestedNodeModules(root), [], '链接不是一棵树，修剪目录的那只手不碰它');
  const links = packageSymlinks(root).map(entry => path.relative(root, entry));
  assert.deepEqual(links, ['node_modules'], '链接要被另一只手点名 —— 它只可能指向构建机');
});

test('packageSymlinks 不跟随链接，所以一个环不会让它走不完', onlyInCheckout, async () => {
  const root = await scratchDir('nocode-cycle-nm-');
  const nm = path.join(root, 'node_modules');
  await mkdir(path.join(nm, 'playwright-core'), { recursive: true });
  await symlink(nm, path.join(nm, 'node_modules'));            // 指回自己：真实检出里的形状
  await symlink('/nonexistent/elsewhere', path.join(nm, 'dangling'));
  const { packageSymlinks } = await import(path.join(await forgeRoot(), 'package-tree.mjs'));
  const links = packageSymlinks(root).map(entry => path.relative(root, entry)).sort();
  assert.deepEqual(links, ['node_modules/dangling', 'node_modules/node_modules']);
});

// 接线的另一半：点名之后真的删，且删在目录修剪之后、在同一个 if 里。
test('打包在修剪嵌套目录之后删掉每一条链接', onlyInCheckout, async () => {
  const source = await readFile(path.join(await forgeRoot(), 'package-tree.mjs'), 'utf8');
  const prune = source.indexOf('nestedNodeModules(path.join(sharedTarget');
  const unlink = source.indexOf('packageSymlinks(path.join(sharedTarget');
  assert.ok(prune > 0 && unlink > prune, '链接的删除在目录修剪之后');
  assert.match(source.slice(unlink, unlink + 200), /rmSync\(link, \{ force: true \}\)/u, '点名之后真的删');
});

// 最后一道门在 build.mjs：zip 读的那棵树里一条链接都不许有。这是钉机制 —— 不管上游的修剪
// 以后怎么改，zip 之前那一问不会被绕过。
test('build 在 zip 之前拒绝包里的任何符号链接', async () => {
  const source = await readFile(new URL('../build.mjs', import.meta.url), 'utf8');
  const gate = source.indexOf('NOCODE_BUILD_SYMLINK_IN_PACKAGE');
  const zip = source.indexOf("execFileSync('zip'");
  assert.ok(gate > 0 && zip > gate, '门在 zip 之前');
  assert.match(source.slice(0, zip), /isSymbolicLink\(\)/u, '门问的是 isSymbolicLink，不是目录数');
});

// 接线：包里的 node_modules 来自锁文件，不来自这台机器。
//
// 原先这条钉的是「复制那一行还在，修剪在它之后」。复制是问题本身：拷的是构建机 gitignore
// 目录里恰好有的东西，跟着链接走，两次把一个软链环打成 21 份。现在钉的是三件事：不再从
// checkout 的 node_modules 拷；用 `npm ci` 按 package-lock.json 装进目标；两道修剪仍在安装之后
// 当兜底。装不出来必须硬失败——静默回退成拷贝就是把机器状态依赖原样带回来。
test('打包用 npm ci 按锁文件装 node_modules，不再从 checkout 拷', onlyInCheckout, async () => {
  const source = await readFile(path.join(await forgeRoot(), 'package-tree.mjs'), 'utf8');
  assert.equal(source.indexOf("cpSync(path.join(sharedRoot, 'node_modules')"), -1, '从 checkout 拷 node_modules 那一行必须不在');
  const lock = source.indexOf("cpSync(path.join(sharedRoot, 'package-lock.json')");
  const ci = source.indexOf("execFileSync('npm', ['ci'");
  const prune = source.indexOf('nestedNodeModules(path.join(sharedTarget');
  const links = source.indexOf('packageSymlinks(path.join(sharedTarget');
  assert.ok(lock > 0 && ci > lock, '锁文件先拷进目标，npm ci 才有东西可读');
  assert.ok(prune > ci && links > ci, '两道修剪在安装之后，当兜底');
  assert.match(source.slice(ci, ci + 200), /--ignore-scripts/u, '构建不跑任何人的 postinstall');
  assert.match(source.slice(ci, prune), /FORGE_VENDOR_NPM_CI_FAILED/u, '装不出来要硬失败、点名');
  assert.doesNotMatch(source.slice(ci, prune), /cpSync\(path\.join\(sharedRoot/u, '失败路径上不许回退成从 checkout 拷');
});

// 锁文件本身：没有 integrity 的锁只钉版本号不钉字节，`npm ci` 装到什么取决于当时的 registry。
// 走 `sharedAssetsRoot()`：开发检出里是 assets/manus-web-dev，安装态是 vendored 那份 —— 两边
// 都有 package.json + package-lock.json，所以两种形状下这条都跑，不用相对路径去猜检出布局。
test('assets 的锁文件带 resolved 与 integrity，钉的是字节不是版本号', async () => {
  const root = await sharedAssetsRoot();
  const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
  const declared = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).dependencies['playwright-core'];
  const pw = lock.packages['node_modules/playwright-core'];
  assert.equal(pw.version, declared, '锁与声明同一个版本');
  assert.match(pw.resolved ?? '', /playwright-core-.*\.tgz$/u, '锁要有 resolved');
  assert.match(pw.integrity ?? '', /^sha512-/u, '锁要有 integrity');
});
