// 临时目录必须走会自清理的那个入口。
//
// 这条不是洁癖。清理那天 /tmp 里有 **28,272 个**测试临时目录、共 **2.2G**，全是
// `mkdtemp(path.join(tmpdir(), 'x-'))` 一次不回收攒出来的——单个只有几十 KB，所以在磁盘满
// 之前谁都不会注意到。实测：改之前跑一次 `npm test` 留下 42 个目录，改之后 0 个。
//
// 钉源码而不是钉行为，是因为行为要跑完整套才看得见，而这条规矩在写下那一行的时候就该生效。
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const TESTS = path.dirname(fileURLToPath(import.meta.url));

test('测试文件不自己开临时目录，一律走 scratchDir', async () => {
  const offenders = [];
  for (const file of await readdir(TESTS)) {
    if (!file.endsWith('.test.mjs')) continue;
    // 这条规矩自己要写出它禁止的那两个词才能检查它们。
    if (file === 'scratch-hygiene.test.mjs') continue;
    const source = await readFile(path.join(TESTS, file), 'utf8');
    // 裸 mkdtemp：自己建、自己不管、进程退出就留在 /tmp 里。
    if (/\bmkdtemp\(/u.test(source)) offenders.push(`${file}: 直接调用了 mkdtemp`);
    // 另一种写法，同样不回收：拿 pid 拼一个固定路径。
    if (/tmpdir\(\),\s*`[^`]*\$\{process\.pid\}/u.test(source)) {
      offenders.push(`${file}: 用 process.pid 拼了一个固定的 /tmp 路径`);
    }
  }
  assert.deepEqual(offenders, [],
    `这些会在 /tmp 里留下目录，改用 paths.mjs 的 scratchDir(前缀)：\n  ${offenders.join('\n  ')}`);
});

test('scratchDir 建出来的目录登记在待清理表里', async () => {
  // 断言机制本身：注册 + 进程退出时清扫，而不是「源码里出现过 rm 字样」。
  const source = await readFile(path.join(TESTS, 'paths.mjs'), 'utf8');
  assert.match(source, /scratchDirs\.push\(dir\)/u, '建完要登记，否则清扫器看不见它');
  assert.match(source, /process\.on\('exit'/u,
    '用退出钩子而不是 after()：node --test 每个文件一个进程，而 after() 在中途抛错时不一定跑得到');
  assert.match(source, /rmSync\(target, \{ recursive: true, force: true \}\)/u);
});
