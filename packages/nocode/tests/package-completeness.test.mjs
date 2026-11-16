// 包里必须带上它自己的测试，且 build 必须跑完整套。
//
// 一份外部评审拆开 ZIP 后写道：文档多次引用 `tests/nocode.test.mjs`，但包里一个测试文件
// 都没有，「接收者无法复验声明」。实测确认：`build.mjs` 的自有文件清单是手写数组，`tests`
// 不在里面，而 9 处文档让读者去跑它——每一条都是读者执行不了的指令。
//
// 第二件事同源：这条 build 的测试闸门只跑 `tests/nocode.test.mjs` 一个文件，199 条，
// 而全套是 66 个文件 701 条、5 秒。用三分之一的测试给整个包放行，另外三分之二在打包时
// 从来没跑过。
//
// 这条测试盯的是接线：清单里有 `tests`，闸门用的是展开成多文件的写法。
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const build = async () => readFile(path.join(ROOT, 'build.mjs'), 'utf8');

test('自有文件清单把 tests 打进包', async () => {
  const source = await build();
  const list = source.match(/for \(const own of \[([^\]]*)\]\)/u);
  assert.ok(list, '找不到自有文件清单');
  const names = [...list[1].matchAll(/'([^']+)'/gu)].map(m => m[1]);
  assert.ok(names.includes('tests'), `tests 不在清单里：${names.join(', ')}`);
  // 文档引用的那个文件本身也必须真的存在于被复制的目录里，否则清单对了、指令还是空的。
  await readFile(path.join(ROOT, 'tests/nocode.test.mjs'), 'utf8');
});

test('build 的测试闸门跑整个 tests 目录，不是其中一个文件', async () => {
  const source = await build();
  // 找整个 execFileSync(process.execPath, [...]) 调用，而不是钉死 '--test' 后面紧跟的
  // 就是那个 glob——报告器参数（--test-reporter=... 等）会插在两者之间，钉死相邻位置
  // 只是把测试和某一种参数顺序焊死，跟这条测试真正要盯的事（闸门指向多文件 glob）无关。
  const call = source.match(/execFileSync\(process\.execPath, \[([^\]]*)\]/u);
  assert.ok(call, '找不到 build 的测试闸门');
  const args = [...call[1].matchAll(/'([^']+)'/gu)].map(m => m[1]);
  const gate = args.find(a => a.startsWith('tests/'));
  assert.ok(gate, `找不到指向 tests 目录的参数：${args.join(', ')}`);
  assert.notEqual(
    gate, 'tests/nocode.test.mjs',
    '闸门只跑一个文件，等于用三分之一的测试给整个包放行',
  );
  assert.match(gate, /\*/u, '闸门必须是展开成多文件的写法');
  // `node --test tests/` 在 Node 24 上把目录当成单个测试文件、当场失败——所以这里钉的
  // 是「带通配符」而不是「以 tests 开头」。
  assert.ok(gate.startsWith('tests/'), '闸门要指向 tests 目录');
});

test('文档不再引用打不进包的路径，也不写会过期的测试条数', async () => {
  const docs = ['references/visual-foundation.md', 'references/corpus-sweep.md',
    'references/renderer-maintenance.md'];
  for (const relative of docs) {
    const text = await readFile(path.join(ROOT, relative), 'utf8');
    for (const line of text.split('\n').filter(l => l.includes('node --test'))) {
      assert.doesNotMatch(
        line, /#\s*\d+\s*tests/u,
        `${relative} 又把测试条数写进了命令行注释：${line.trim()}`,
      );
    }
  }
});

test('没有测试文件按开发检出的相对路径找 forge 或语料', async () => {
  // 第一份带上测试的安装包：706 条里红 33 条，全部是这一类路径——`ROOT/../../new-sKills/…`
  // 和 `ROOT/../../assets/…` 在仓库里对，在装好的技能里全错，而那些文件一个不少地在包里，
  // 只是在 `vendor/dajgo-forge/` 下面。tests/paths.mjs 走的是命令自己用的那两个解析器。
  //
  // 两种写法，不是一种。这条闸门原先只认字面斜杠形 `'../../new-sKills/…'`，于是
  // `path.join(ROOT, '..', '..', 'new-sKills', 'precomputed', 'packs')` 从它底下走了过去：
  // 2026-08-30 一条新写的语料标定测试正是这个分段形，仓库里绿、装好的包里
  // `ENOENT /tmp/new-sKills/precomputed/packs`。闸门绿着，缺陷进了归档。
  const dir = path.join(ROOT, 'tests');
  const offenders = [];
  for (const name of (await readdir(dir)).filter(file => file.endsWith('.mjs'))) {
    const text = await readFile(path.join(dir, name), 'utf8');
    for (const [index, line] of text.split('\n').entries()) {
      const code = line.replace(/^\s*\/\/.*/u, '');
      if (/(\.\.\/)+(new-sKills|assets)(?:\/|['"])/u.test(code)
        // 连续两个 `'..'` 分段——爬两级就出了技能根，后面接什么都一样错。
        //
        // 先前这一条写成「`'..'` 之后某处出现 `'new-sKills'`」，于是又被绕过一次：一个
        // `const repo = file => readFile(path.join(ROOT, '..', '..', file))` 助手把攀爬留在
        // 自己身上、把 `'new-sKills/scripts/…'` 交给调用方当参数，两边单看都不命中。攀爬本身
        // 才是缺陷，所以钉攀爬。全树标定：代码行 0 命中。
        || /['"]\.\.['"]\s*,\s*['"]\.\.['"]/u.test(code)) {
        offenders.push(`${name}:${index + 1}`);
      }
    }
  }
  assert.deepEqual(offenders, [],
    `这些行在装好的技能里解析不到：${offenders.join(', ')}——改用 tests/paths.mjs`);
});

test('没有测试文件把语料当成一个目录来遍历', async () => {
  // 第二类失败，和上面那类无关：根解析对了，形状还是错的。打包时
  // `package-tree.mjs` 的 `bundlePackShards()` 把 416 个分片合成一条
  // `precomputed/packs.jsonl.gz` 并**删掉** `precomputed/packs/`，所以任何
  // `readdir(packsDir())` 在接收方那里都读不到东西——三条报 ENOENT，一条写了
  // `.catch(() => [])` 于是扫 0 个包报绿，把「语料读不到」印成「语料上没问题」。
  // `allPacks()` 两种形状都认，认不出就抛。
  const dir = path.join(ROOT, 'tests');
  const offenders = [];
  for (const name of (await readdir(dir)).filter(file => file.endsWith('.mjs') && file !== 'paths.mjs')) {
    const text = await readFile(path.join(dir, name), 'utf8');
    for (const [index, line] of text.split('\n').entries()) {
      const code = line.replace(/^\s*\/\/.*/u, '');
      if (/\bpacksDir\b/u.test(code)) offenders.push(`${name}:${index + 1}`);
    }
  }
  assert.deepEqual(offenders, [],
    `这些行按目录遍历语料，装好的包里没有那个目录：${offenders.join(', ')}——改用 allPacks()`);
});

test('自有文件清单覆盖仓库顶层的每一项,不是只覆盖有人想起来的那几项', async () => {
  // 上面那条钉的是「`tests` 在清单里」——一个具体的漏项被发现之后补的一条具体断言。
  // 清单本身还是手写数组,所以下一个新增的顶层目录会用同样的方式静默漏掉:build 不报错,
  // 打出来的包少一块,只有接收方会发现。references/ 已经这样漏过一次。
  //
  // 这条钉的是那个性质本身:顶层的每一项要么在清单里,要么在下面这份「有意不打包」的
  // 名单里。两份名单都写死,所以新增一个顶层目录时,build 的测试闸门会当场要求作者
  // 表态——打进去,还是明说不打——而不是让沉默替他决定。
  const NOT_PACKAGED = new Set([
    'dist',            // 产物自己,打进包里会套娃
    'node_modules',    // 这个包没有依赖,但检出里可能有
    '.git', '.gitignore', '.DS_Store',
    // 流水线跑起来才出现的工作目录:`nocode` 每跑一条命令往 forge/nocode-flow.log 追一行,
    // scaffoldFrontend 也把 user-prompt.md / frontend-manifest.json 落在各自的 forge/ 下。
    // 是运行产物不是源码——打进包里等于把本机某一次跑的日志发给接收方。
    'forge',
    // 同一类的另一处:`.manus/` 是每次跑落下的回执与台账（judge-business-report.json、
    // waived-findings.json、browser-observation.json、nocode-advice-said.json……）。
    // 内容里带时间戳、本机绝对路径和 `"dirty": true`,是某一次运行的现场而不是源码。
    '.manus',
  ]);
  // Installed roots also contain these two outputs created by build itself. They
  // are not source inputs to copy recursively back into the next package.
  const GENERATED = new Set(['vendor', 'package-identity.json']);
  const source = await build();
  assert.match(source, /const vendorTarget = path.join\(packageRoot, 'vendor\/dajgo-forge'\)/u);
  assert.match(source, /writeFileSync\(path.join\(packageRoot, 'package-identity.json'\)/u);
  const list = source.match(/for \(const own of \[([^\]]*)\]\)/u);
  assert.ok(list, '找不到自有文件清单');
  const packaged = new Set([...list[1].matchAll(/'([^']+)'/gu)].map(m => m[1]));
  const missing = (await readdir(ROOT))
    .filter(name => !packaged.has(name) && !NOT_PACKAGED.has(name) && !GENERATED.has(name));
  assert.deepEqual(missing, [],
    `顶层有 ${missing.join(', ')} 既不在打包清单里,也不在有意不打包的名单里——`
    + '要么加进 build.mjs 的清单,要么加进这条测试的 NOT_PACKAGED 并写明理由');
});
