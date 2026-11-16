// 一条只在开发检出里成立的路径，在装好的技能里是一条红。
//
// `paths.mjs` 的头注释记着第一次：带上测试的第一份安装包，706 条里红 33 条，全部是
// `ROOT/../../new-sKills/…` 这一类写法。那一批修完了，而新写的测试照老样子写了回来 ——
// 2026-09-06 的安装态自检 **30 条红、13 个文件、同一个成因**。仓库里 0 红，包里 30 红：
// 源码树上的绿对这一类缺陷完全不敏感，所以只能由一条针对**写法**的检查来挡。
//
// 判据是缺陷自己的签名，两个条件缺一不可：
//
//   ① 文件里出现 `new-sKills/…` 或 `assets/manus-web-dev/…` 这样的仓库相对字面量；
//   ② 文件把根往上走出了这个技能的目录（`../../..`）。
//
// 只有 ① 不算：`repoFile()` 就是拿着这种字面量去解析的，那正是**正确**的写法。
// 只有 ② 也不算：一个不读这两棵树的测试往上走无所谓。两个同时出现才是「按仓库根拼路径」，
// 而包里根本没有 `new-sKills/` 这个名字 —— forge 在 `vendor/dajgo-forge/` 之下。
//
// 标定：写下这条检查时，13 个含仓库前缀的测试里 12 个已走 `paths.mjs`，
// 唯一的例外自己写了正确的解析器并在注释里论证过 —— 所以「有没有 import paths.mjs」
// 是个会误报的判据，被换成了上面这个。清理完那一轮的残留死变量后，命中数为 0。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PREFIX = /['"`](new-sKills\/|assets\/manus-web-dev\/)/u;
const ESCAPES_SKILL = /(\.\.\/\.\.\/\.\.|new URL\(\s*['"`]\.\.\/\.\.\/\.\.\/)/u;

// 注释里出现这两样是好事 —— 上面这段自己就是。只看代码。
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//gu, '')
    .split('\n').map(line => line.replace(/(?<!:)\/\/.*$/u, '')).join('\n');
}

test('没有测试按仓库根去拼 forge 或共享语料的路径', async () => {
  // 这个文件自己排除在外，而且只有它：下面那条反例测试必须把坏写法作为**数据**写出来，
  // 否则「判据认得出坏写法」就无从证明。任何别的豁免都不该加 —— 一条挡不住东西的检查
  // 比没有检查更糟，它教会读者忽略自己。
  const SELF = path.basename(fileURLToPath(import.meta.url));
  const names = (await readdir(HERE))
    .filter(name => name.endsWith('.test.mjs') && name !== SELF);
  assert.ok(names.length > 100, `只扫到 ${names.length} 个测试文件，扫描本身出错了`);
  const offenders = [];
  for (const name of names) {
    const source = withoutComments(await readFile(path.join(HERE, name), 'utf8'));
    if (REPO_PREFIX.test(source) && ESCAPES_SKILL.test(source)) offenders.push(name);
  }
  assert.deepEqual(offenders, [],
    '这些文件按仓库根拼路径：在开发检出里对，装好之后 ENOENT。'
    + '改用 tests/paths.mjs 的 repoFile()／forgeFile()／templateFile()／sharedFile()。');
});

// 这条检查唯一的失败方式是自己扫了个空 —— 上面已经有下界断言，这里证明它真的会响。
test('判据认得出坏写法，不是一条恒绿的检查', () => {
  const bad = "const repo = new URL('../../../', import.meta.url);\n"
    + "const s = await readFile(new URL('new-sKills/scripts/x.mjs', repo));";
  assert.ok(REPO_PREFIX.test(bad) && ESCAPES_SKILL.test(bad));
  const good = "const s = await readFile(await repoFile('new-sKills/scripts/x.mjs'));";
  assert.ok(REPO_PREFIX.test(good) && !ESCAPES_SKILL.test(good), '正确写法不许被判成坏写法');
});
