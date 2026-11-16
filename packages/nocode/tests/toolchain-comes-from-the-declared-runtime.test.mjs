// 工具链只能来自声明的那棵树——这条棘轮防的是「悄悄换一个 parser」再长回来。
//
// 起因是一次量不准：同一份代码、同一条命令，跳过数在 169 和 119 之间摆动。查下去不是并发、
// 不是缓存，是 22 个测试文件各自在环境里**捡**工具链，捡法有三种：
//
//   1. 扫 `/tmp` 的每个子目录，谁那儿有 `node_modules/typescript` 就用谁的（10 个文件）——
//      捡到的可能是另一个会话三周前 scaffold 出来忘了删的残骸；
//   2. `createRequire(import.meta.url)`，沿目录树往上走到本包并不拥有的 node_modules（6 个）；
//   3. `loadTypeScript(process.cwd())`，取决于你从哪个目录敲的 node（6 个）。
//
// 那 50 条差额不是「有时候被验证了」，是**用别人的工具链**验证的：版本未知、来源未知，在不
// 在全看运气。更要命的是它让「跳过数」这个债务天花板变成随机数——量不准就管不住。
//
// `loadTypeScript()` 的注释早把原则写死了（「不 fallback 到本进程的 require」），违反它的从来
// 不是它自己，是调用方。所以这条判据盯的是调用方，而且盯的是一个可机械判定的形状：
// **`NOCODE_TSX_RUNTIME` 只有 `paths.mjs` 读得到**。其余文件想拿工具链，只能走那几个 helper。
//
// 实测过这条门会响：把 typescript 植进上游 node_modules、再植进 /tmp，改前两臂差 2 条红、
// 跳过数摆动；改后三臂都是 30 pass / 0 fail / 110 skipped。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TESTS = path.dirname(fileURLToPath(import.meta.url));
const OWNER = 'paths.mjs';

// 注释里出现这些字样是合法的——上面这段就写了好几次。判据看代码，所以先把行注释剥掉。
const codeOf = source => source
  .split('\n')
  .map(line => line.replace(/^\s*\/\/.*$/u, ''))
  .join('\n');

const sources = async () => {
  const names = (await readdir(TESTS)).filter(name => name.endsWith('.mjs') && name !== OWNER);
  return Promise.all(names.map(async name => ({
    name, code: codeOf(await readFile(path.join(TESTS, name), 'utf8')),
  })));
};

// 拼出来而不是写死，否则这条判据会把自己算成违例。
const ENV = 'NOCODE_TSX_RUNTIME';

test(`只有 ${OWNER} 读 ${ENV} —— 其余文件走 helper`, async () => {
  const offenders = (await sources())
    .filter(file => file.code.includes(`process.env.${ENV}`))
    .map(file => file.name);
  assert.deepEqual(offenders, [],
    `这些文件自己读了 ${ENV}：${offenders.join('、')}。`
    + `改用 ${OWNER} 的 tsxRuntimeRoot() / tsxRuntimeTypeScript() / tsxRuntimeRequire()，`
    + '否则「声明了却装不全要抛、没声明要跳过」这条会各写各的，迟早又漏一处退化成环境解析。');
});

// 三种捡法各写一条，报错要说清捡到的是什么，而不是只说「不许这么写」。
const AMBIENT = [
  {
    pattern: /createRequire\(\s*import\.meta\.url\s*\)/u,
    detail: '沿目录树往上走，会解析到本包并不拥有的 node_modules',
  },
  {
    pattern: /(?:loadTypeScript|createRequire)\([^)]*process\.cwd\(\)/u,
    detail: '以 process.cwd() 为解析基准，结论取决于你从哪个目录敲的 node',
  },
  // 下面两条分开写，是因为观察到的写法有两种：直接 readdir 一个 tmpdir，和把 os.tmpdir()
  // 与 '/tmp' 并成一个 Set 再遍历。合成一条正则会把 tsx-ast 自己那个写夹具用的 `tmpdir()`
  // 助手一起判掉——它在 /tmp 里造目录，不是在 /tmp 里翻别人的目录。
  {
    pattern: /readdir\w*\(\s*(?:os\.)?tmpdir\(\)/u,
    detail: '遍历 /tmp 找装好的依赖，捡到的可能是别的会话留下的残骸',
  },
  {
    pattern: /\[\s*(?:os\.)?tmpdir\(\)\s*,\s*['"]\/tmp['"]/u,
    detail: '遍历 /tmp 找装好的依赖，捡到的可能是别的会话留下的残骸',
  },
  {
    pattern: /node_modules['"]?\s*[,/]\s*['"]?typescript/u,
    detail: '按路径去猜 parser 装在哪儿，而不是问声明的那棵树要',
  },
];

// 只能缩不能涨的豁免表。这两个脚本解析的是 `xlsx` 而不是工具链，带 `XLSX_TEST_MODULE` 显式
// 口子，而且紧跟着断言 `xlsx.version === '0.20.3'`——捡错了会当场响，不会静默换一个版本。
//
// 顺带记一笔：查这条豁免时发现这两个文件**没有任何东西引用或执行**，不是 `.test.mjs`、没被
// import、也没被 spawn。留着不删（可能有人手动跑），但它们不该被算成覆盖率。
const AMBIENT_ALLOWED = new Map([
  ['xlsx-export-integration.mjs', '解析 xlsx 而非工具链；有显式覆盖口子且版本被断言钉死'],
  ['xlsx-sheetjs-readback.mjs', '同上'],
]);

test('测试不从环境里捡工具链', async () => {
  const files = await sources();
  const offenders = [];
  const hits = new Set();
  for (const file of files) {
    for (const { pattern, detail } of AMBIENT) {
      if (!pattern.test(file.code)) continue;
      hits.add(file.name);
      if (!AMBIENT_ALLOWED.has(file.name)) offenders.push(`${file.name}：${detail}`);
    }
  }
  // 棘轮那一半：豁免项自己干净了就必须从表里删掉，否则下一次退化会被这条旧豁免挡住。
  const stale = [...AMBIENT_ALLOWED.keys()].filter(name => !hits.has(name));
  assert.deepEqual(stale, [],
    `这些豁免已经用不上了，从 AMBIENT_ALLOWED 里删掉：${stale.join('、')}`);
  assert.deepEqual(offenders, [],
    `${offenders.join('\n  ')}\n`
    + `  工具链只有一个来源：NOCODE_TSX_RUNTIME，由 ${OWNER} 解析。取不到就跳过——`
    + '用别人的工具链跑出来的绿，和不跑，是同一件事。');
});
