// 这一套测试有两半，两半都必须在。
//
// 上半是**检查没跑起来**的那条路径：parser 取不到、扫描撞上限。它写在最前面不是因为
// 它更重要，是因为它是唯一一条在本仓库里**一定跑得到**的路径 —— 仓库根目录没有
// node_modules、没有 typescript，AST 主路径在这里天然是缺席的。一个在这种环境下静默
// 返回 `findings: []` 的模块，会把「没检查」说成「没问题」，而这正是它要防的事。
// 而且按 memory: warn-branch-never-executed 的教训，报错分支要测**入口**：那次
// contract-defects 的 warn 分支第一次触发就 ReferenceError，八个单测一直是绿的，
// 因为它们只调了 checker，没调那个把 checker 的返回格式化出来的调用方。所以下面
// 既测 `auditTsxSources`，也测 `clickTargetGate` —— verify.mjs 里真正会跑的那个。
//
// 下半是 AST 主路径，需要一个真的 typescript。它从**被测应用自己的 node_modules** 里来
// （scripts/lib/tsx-ast.mjs 的设计如此），所以测试要么找到一个装好依赖的生成应用当宿主，
// 要么 skip。skip 是响的：测试名和 skip 信息都说清楚缺的是什么、怎么补，
// 不会让一次空跑读起来像一次通过（memory: absence-of-evidence-false-green）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  NON_SEMANTIC_CLICK_TARGET,
  PARSER_UNAVAILABLE,
  UNPARSABLE_SOURCE,
  SCAN_TRUNCATED,
  auditTsxSources,
  collectSourceFiles,
  loadTypeScript,
} from '../scripts/lib/tsx-ast.mjs';
import { clickTargetGate } from '../scripts/verify.mjs';
import { parserlessRoot, scratchDir, tsxRuntimeRoot } from './paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NOCODE = path.resolve(HERE, '..');

async function tmpdir() {
  const dir = await scratchDir('nocode-tsx-');
  test.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function writeFixture(dir, files) {
  for (const [relative, source] of Object.entries(files)) {
    const absolute = path.join(dir, relative);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, source);
  }
  return dir;
}


const HOST = tsxRuntimeRoot();
const NEEDS_HOST = HOST
  ? {}
  : {
    skip: '没有可用的 typescript 宿主：AST 主路径未运行。设 NOCODE_TSX_RUNTIME='
      + '<一个已 npm/pnpm install 的生成应用根目录> 再跑一次。不要在本仓库根目录装 typescript。',
  };

// ---------------------------------------------------------------------------
// 一、检查没跑起来时，它必须说出来
// ---------------------------------------------------------------------------

test('给定的根上没有 typescript 就返回 null —— 不沿目录树往上捡一棵', async () => {
  assert.equal(loadTypeScript(await parserlessRoot()), null);
});

test('parser 缺席时入口报 parser-unavailable，而不是一份空的干净报告', async () => {
  const dir = await writeFixture(await tmpdir(), {
    'src/nav.tsx': 'export const A = () => <div><button className="x">x</button></div>;\n',
  });
  const report = auditTsxSources({ roots: path.join(dir, 'src'), runtimeCwd: dir, projectRoot: dir });

  assert.equal(report.status, 'parser-unavailable');
  assert.equal(report.parser, null);
  assert.equal(report.scannedFiles, 0);
  // findings 是空的 —— 而这恰恰是不能当成通过的那种空。status 才是判据。
  assert.deepEqual(report.findings, []);
  assert.equal(report.warnings[0].code, PARSER_UNAVAILABLE);
  assert.match(report.warnings[0].expected, /不能读成通过/u);
});

test('撞上限时它跟 parser 缺席同时报，谁都不掩盖谁', async () => {
  const dir = await writeFixture(await tmpdir(), {
    'src/a.tsx': 'export const A = () => <div />;\n',
    'src/b.tsx': 'export const B = () => <div />;\n',
  });
  const report = auditTsxSources({ roots: path.join(dir, 'src'), runtimeCwd: dir, limit: 1 });

  assert.equal(report.status, 'parser-unavailable');
  assert.deepEqual(report.warnings.map(w => w.code), [PARSER_UNAVAILABLE, SCAN_TRUNCATED]);
});

// verify.mjs 里真正会跑的那个入口。上面三条测的是 checker，这条测的是把 checker 的返回
// 格式化成一行门结论的调用方 —— 上一次漏掉这层，报错分支第一次触发就整道门崩了。
test('gate 入口：parser 缺席判 fail 并说明它没跑，绝不判 pass', async () => {
  const dir = await writeFixture(await tmpdir(), {
    'client/src/nav.tsx': 'export const A = () => <div />;\n',
  });
  const gate = await clickTargetGate(dir);

  assert.equal(gate.gate, 'click-targets');
  assert.equal(gate.status, 'fail');
  assert.match(gate.detail, new RegExp(PARSER_UNAVAILABLE, 'u'));
  assert.ok(gate.problems.length > 0, 'fail 必须带上说明它为什么没跑起来的 problems');
});

test('gate 入口：没有 client/src 也不假装查过', async () => {
  const dir = await tmpdir();
  const gate = await clickTargetGate(dir);
  assert.equal(gate.status, 'fail');
  assert.match(gate.detail, /没有跑|no source/u);
});

// ---------------------------------------------------------------------------
// 二、文件收集
// ---------------------------------------------------------------------------

test('收集器跳过 node_modules / dist / 测试文件，只留 tsx 与 jsx', async () => {
  const dir = await writeFixture(await tmpdir(), {
    'src/a.tsx': '',
    'src/b.jsx': '',
    'src/c.ts': '',
    'src/d.test.tsx': '',
    'src/node_modules/e.tsx': '',
    'dist/f.tsx': '',
  });
  const { files, truncated } = collectSourceFiles(dir);
  assert.deepEqual(
    files.map(file => path.relative(dir, file).split(path.sep).join('/')),
    ['src/a.tsx', 'src/b.jsx'],
  );
  assert.equal(truncated, false);
});

test('正好等于上限不算撞上限', async () => {
  const dir = await writeFixture(await tmpdir(), { 'a.tsx': '', 'b.tsx': '' });
  assert.equal(collectSourceFiles(dir, { limit: 2 }).truncated, false);
  assert.equal(collectSourceFiles(dir, { limit: 1 }).truncated, true);
});

// ---------------------------------------------------------------------------
// 三、AST 主路径（需要一个真的 typescript）
// ---------------------------------------------------------------------------

// 记忆里那条盲点的最小复现：一个自定义包装组件，内部渲染一个真的 <button>、
// 没有任何 handler。静态门（inert-controls）跳过自定义组件，动态门
// （pointerInertControls）跳过真 button 标签，于是它同时躲过两道门。
const FAKE_NAV = `
function NavGroupHeader({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <button className="text-sm font-medium">{children}</button>
    </div>
  );
}
export function TopNav() {
  return <nav><NavGroupHeader>执行</NavGroupHeader></nav>;
}
`;

// 四个长得几乎一样、但都**不是**缺陷的写法。这些才是判据的成本：一道会在它们身上叫的门
// 没法上线。
const NEAR_MISSES = `
function RealToggle({ children, onToggle }: any) {
  return <button onClick={onToggle}>{children}</button>;
}
function SpreadButton({ children, ...rest }: any) {
  return <button {...rest}>{children}</button>;
}
function TriggerButton({ children }: any) {
  return <button className="x">{children}</button>;
}
function Wrapped({ children }: any) {
  return <div><button className="y">{children}</button></div>;
}
export function Bar() {
  return (
    <div>
      <RealToggle onToggle={() => {}}>展开</RealToggle>
      <SpreadButton onClick={() => {}}>保存</SpreadButton>
      <DialogTrigger asChild><TriggerButton>打开</TriggerButton></DialogTrigger>
      <Wrapped onClick={() => {}}>设置</Wrapped>
    </div>
  );
}
`;

test('AST：包着真 button 的死包装器被抓到', NEEDS_HOST, async () => {
  const dir = await writeFixture(await tmpdir(), { 'src/nav.tsx': FAKE_NAV });
  const report = auditTsxSources({ roots: path.join(dir, 'src'), runtimeCwd: HOST, projectRoot: dir });

  assert.equal(report.status, 'ok');
  assert.equal(report.scannedFiles, 1);
  assert.equal(report.findings.length, 1);
  const [finding] = report.findings;
  assert.equal(finding.code, NON_SEMANTIC_CLICK_TARGET);
  assert.equal(finding.tag, 'NavGroupHeader');
  assert.equal(finding.file, 'src/nav.tsx');
  assert.equal(finding.control.tag, 'button');
  assert.equal(finding.control.line, 5);
});

test('AST：四种近似写法一条都不报', NEEDS_HOST, async () => {
  const dir = await writeFixture(await tmpdir(), { 'src/bar.tsx': NEAR_MISSES });
  const report = auditTsxSources({ roots: path.join(dir, 'src'), runtimeCwd: HOST, projectRoot: dir });

  assert.equal(report.status, 'ok');
  assert.deepEqual(report.findings, []);
});

// 判据是跨文件的（定义在 atoms.tsx、调用点在 group.tsx，正则接不上这一步），但**不跨层**。
// 后半句是量出来的：允许沿组合树递归的版本在一个真实生成应用上把一个缺陷报成 5 条，
// 一路传到 `<App>`。句句属实，条条没用 —— 该改的地方只有直接持有那个 button 的调用点。
test('AST：跨文件接得上定义，但不沿组合树往上传染', NEEDS_HOST, async () => {
  const dir = await writeFixture(await tmpdir(), {
    'src/atoms.tsx': 'export function Pill({ label }: any) {\n'
      + '  return <span className="rounded-full"><button className="text-xs">{label}</button></span>;\n}\n',
    'src/group.tsx': 'import { Pill } from "./atoms";\n'
      + 'export function GroupHeader({ label }: any) {\n  return <div><Pill label={label} /></div>;\n}\n',
    'src/page.tsx': 'import { GroupHeader } from "./group";\n'
      + 'export function Page() {\n  return <header><GroupHeader label="执行" /></header>;\n}\n',
  });
  const report = auditTsxSources({ roots: path.join(dir, 'src'), runtimeCwd: HOST, projectRoot: dir });

  assert.equal(report.findings.length, 1, JSON.stringify(report.findings, null, 2));
  const [finding] = report.findings;
  assert.equal(finding.file, 'src/group.tsx', '报在渲染 <Pill> 的地方');
  assert.equal(finding.tag, 'Pill');
  assert.equal(finding.control.file, 'src/atoms.tsx', '而那个 button 在另一个文件里');
});

test('AST：同名组件定义在两个文件里就整个作废，宁可漏报也不接错', NEEDS_HOST, async () => {
  const dir = await writeFixture(await tmpdir(), {
    'src/one.tsx': 'export function Pill({ label }: any) {\n'
      + '  return <div><button className="a">{label}</button></div>;\n}\n',
    'src/two.tsx': 'export function Pill({ label, onPick }: any) {\n'
      + '  return <button onClick={onPick}>{label}</button>;\n}\n',
    'src/use.tsx': 'export function Use() { return <Pill label="x" />; }\n',
  });
  const report = auditTsxSources({ roots: path.join(dir, 'src'), runtimeCwd: HOST, projectRoot: dir });
  assert.deepEqual(report.findings, []);
});

test('AST：撞上限时状态是 truncated，不是 ok', NEEDS_HOST, async () => {
  const dir = await writeFixture(await tmpdir(), {
    'src/a.tsx': 'export const A = () => <div />;\n',
    'src/b.tsx': 'export const B = () => <div />;\n',
  });
  const report = auditTsxSources({ roots: path.join(dir, 'src'), runtimeCwd: HOST, limit: 1 });

  assert.equal(report.status, 'truncated');
  assert.equal(report.scannedFiles, 1);
  assert.equal(report.warnings[0].code, SCAN_TRUNCATED);
});

// 标定断言。这条判据的成本全在误报上：本仓库自己的 21 个共享片段是每个生成应用都会拷进去的
// 那一份，它们一旦被误判，每一个交付都会红。跑通一次不算标定，长期为零才算。
test('标定：本仓库的共享片段一条都不该报', NEEDS_HOST, () => {
  const report = auditTsxSources({
    roots: path.join(NOCODE, 'template-fragment'),
    runtimeCwd: HOST,
    projectRoot: NOCODE,
  });
  assert.equal(report.status, 'ok');
  assert.ok(report.scannedFiles >= 20, `扫到的片段太少（${report.scannedFiles}），这条标定就没有意义`);
  assert.deepEqual(report.findings, [], JSON.stringify(report.findings, null, 2));
});

test('解析不了的文件报成「没跑成」，不报成「没发现问题」', NEEDS_HOST, async () => {
  // 实测出来的洞：给 record-table.tsx 的空态分支加失败态时，一段 `{/* … */}` 写进了三元的
  // `? (` 里。JSX 注释本身是一个表达式容器，文件在下一行就停止解析；括号仍然配平，所以
  // fragment-syntax.mjs 的括号扫描无话可说，550 条单测全绿，而这道 AST 门**扫过**这个文件、
  // 返回零发现——`ts.createSourceFile` 是容错的，它照样给一棵树，只是树里没有那段 JSX。
  const dir = await writeFixture(await tmpdir(), {
    'src/broken.tsx': [
      'export function Broken({ failed }: { failed: boolean }) {',
      '  return <div>{failed ? <span /> : (',
      '    {/* 这一句就是那次真实的写法 */}',
      '    <b />',
      '  )}</div>;',
      '}',
    ].join('\n'),
  });
  const report = auditTsxSources({ roots: path.join(dir, 'src'), runtimeCwd: HOST, projectRoot: dir });
  assert.equal(report.status, 'unparsable');
  const warning = report.warnings.find(entry => entry.code === UNPARSABLE_SOURCE);
  assert.ok(warning, '必须带上 UNPARSABLE_SOURCE，调用方要靠它区分两种零发现');
  assert.match(warning.actual, /broken\.tsx:\d+ TS\d+/u, '要说清哪个文件哪一行、什么错');
});

test('能解析的文件仍然是 ok——只有红臂的门分不清「抓到了」和「永远在抓」', NEEDS_HOST, async () => {
  const dir = await writeFixture(await tmpdir(), {
    'src/fine.tsx': 'export const Fine = () => <div>ok</div>;\n',
  });
  const report = auditTsxSources({ roots: path.join(dir, 'src'), runtimeCwd: HOST, projectRoot: dir });
  assert.equal(report.status, 'ok');
  assert.equal(report.warnings.length, 0);
});

test('click-targets 这道门把「解析不了」报成 fail 而不是 pass', NEEDS_HOST, async () => {
  // 按 memory: warn-branch-never-executed，报错分支要从**入口**测：真正会跑的是 verify.mjs
  // 里那个把 warnings 格式化出来的调用方，不是 checker 本身。
  const app = await writeFixture(await tmpdir(), {
    'client/src/broken.tsx':
      'export const B = () => <div>{true ? <span /> : (\n  {/* x */}\n  <b />\n)}</div>;\n',
  });
  // 这道门从被测应用自己的 node_modules 取 parser，所以把宿主的借过来。
  await fs.promises.symlink(path.join(HOST, 'node_modules'), path.join(app, 'node_modules'));
  const gate = await clickTargetGate(app);
  assert.equal(gate.status, 'fail');
  assert.match(gate.detail, /NOCODE_TSX_UNPARSABLE_SOURCE/u);
  assert.match(gate.problems.join('\n'), /broken\.tsx/u);
});
