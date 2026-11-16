#!/usr/bin/env node
// Package dajgo-nocode as a self-contained, unzip-and-run install.
//
// This vendors a full copy of dajgo-forge into vendor/dajgo-forge/ — dajgo-nocode
// still scaffolds through forge's compiler rather than re-deriving it (see
// scripts/lib/assets.mjs for why), but the earlier version of this build required a
// *second* skill (dajgo-forge) installed beside this one for that to work, which is not
// always possible: an install target may only accept one skill. Vendoring is the same
// move dajgo-forge itself makes with `assets/manus-web-dev` rather than requiring it
// installed separately — a bigger archive in exchange for nothing else to install.
//
// It is assembled from forge's **sources**, through the same `package-tree.mjs` forge's
// own build calls. It used to copy `new-sKills/dist/dajgo-forge` instead, and that made
// this archive a function of when forge was last packaged rather than of what forge's
// sources say — silently, in the direction that matters: a forge template edited after
// forge's last build was simply absent here, and this build succeeded and printed its
// size. Caught once for real (a `ViewLink` change adding `aria-current="page"`, missing
// from an archive built 52 minutes later), then guarded by a staleness warning, and the
// warning was about a middle step that did not need to exist.
//
// What the middle step *did* provide by accident is the reason for the check below.
// forge's dist is a snapshot somebody took deliberately; forge's source tree is whatever
// several concurrent sessions have in it right now. Reading it directly is the whole
// point, and it is also how another session's half-written state gets frozen into an
// archive — this repo has done exactly that once, a dist going from 34MB to 9.8MB
// because it captured a partial deletion. So an uncommitted change under new-sKills/ now
// stops the build by name rather than warning about a timestamp, and `--allow-dirty-forge`
// is the way to say it is your own work and you meant it.
//
// Pass --no-vendor to build the smaller, non-self-contained package instead (for a
// fast local dev loop, or a deploy target where dajgo-forge genuinely is shared
// across several tools as its own sibling skill).

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SKIP_BUDGET, normalizeSkipReason } from './tests/positive-samples.mjs';

const skillRoot = path.dirname(fileURLToPath(import.meta.url));
const distRoot = path.join(skillRoot, 'dist');
const packageRoot = path.join(distRoot, 'dajgo-nocode');
const vendor = !process.argv.includes('--no-vendor');
const allowDirtyForge = process.argv.includes('--allow-dirty-forge');
const forgeRoot = path.resolve(skillRoot, '../forge');
const sharedRoot = path.resolve(skillRoot, '../shared');

// 缩进不是内容。
//
// 语料是 1,250 个两空格缩进的 JSON：压平后 15.73MB -> 9.95MB，zip 里这一段从 3.72MB 降到
// 3.29MB。解析出来的对象一模一样，也没有任何运行时读这些文件的字节摘要
// （`precomputed/manifest.json` 里那个 digest 算的是渲染出来的文本，不是文件）。
//
// 写在这里而不是从 `package-tree.mjs` 导入：那个文件只在 `--vendor` 模式下才被动态导入，
// 而 `--no-vendor` 存在的全部理由就是「这份 checkout 里根本没有 forge」。静态导入会把那个模式
// 变成跑不起来——那一行的注释就是这么写的。
function minifyJsonTree(root) {
  let saved = 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) {
      saved += minifyJsonTree(target);
      continue;
    }
    if (!entry.name.endsWith('.json')) continue;
    const raw = readFileSync(target, 'utf8');
    let minified;
    try {
      minified = JSON.stringify(JSON.parse(raw));
    } catch {
      // JSONL、半写的文件、带注释的配置：原样留下。省下的那点字节不值得赌一个装不起来的包。
      continue;
    }
    if (minified.length >= raw.length) continue;
    writeFileSync(target, minified);
    saved += Buffer.byteLength(raw) - Buffer.byteLength(minified);
  }
  return saved;
}

function treeSize(root) {
  let total = 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    total += entry.isDirectory() ? treeSize(target) : statSync(target).size;
  }
  return total;
}

// A package identity that only hashes the CLI and three headline files cannot identify
// the code that actually made a decision in `smoke`, `doctor`, or a scoring helper. Hash
// every packaged byte (before the identity file itself exists) in sorted relative-path
// order, so an installed run can prove exactly which artifact it executed.
function treeDigest(root) {
  const hash = createHash('sha256');
  const visit = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name))) {
      const target = path.join(dir, entry.name);
      // A symlink is not packaged bytes: `zip -r` stores the link itself, and reading one
      // that points at a directory (a developer's `node_modules` link) throws EISDIR here.
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        visit(target);
        continue;
      }
      const relative = path.relative(root, target).split(path.sep).join('/');
      hash.update(relative).update('\0').update(readFileSync(target)).update('\0');
    }
  };
  visit(root);
  return hash.digest('hex');
}

if (vendor && !existsSync(path.join(forgeRoot, 'forge.mjs'))) {
  process.stderr.write(
    `NOCODE_BUILD_MISSING_FORGE: expected dajgo-forge's sources at ${forgeRoot} to assemble `
      + 'the vendored copy from, and they are not there.\n'
      + 'Fix: build from a checkout that carries both skills, or `node build.mjs --no-vendor` '
      + 'for the smaller package that expects dajgo-forge installed separately.\n',
  );
  process.exit(1);
}

// Whose work is in forge's source tree right now.
//
// Assembling from sources means the archive contains whatever is on disk, committed or
// not. That is correct for the packager's own finished work and wrong for the session
// editing three files in the next terminal, and the two are indistinguishable by
// timestamp — which is what the check this replaces tried to do. `git status` tells them
// apart exactly, so the build refuses and names the files instead of guessing.
//
// Not a warning: a warning about the old dist was survivable because the dist was still
// a deliberate snapshot. Here the default is to package the live tree, so a missed
// warning ships someone's half-written state.
if (vendor && !allowDirtyForge) {
  let dirty = [];
  try {
    const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: skillRoot })
      .toString().trim();
    dirty = execFileSync('git', ['status', '--porcelain', '--', forgeRoot, sharedRoot], { cwd: skillRoot })
      .toString().split('\n').filter(Boolean)
      // `XY path`, or `XY orig -> new` for a rename; the destination is what exists.
      .map(line => line.slice(3).split(' -> ').pop().replace(/^"|"$/gu, ''))
      .map(rel => path.resolve(repoRoot, rel))
      // `dist/` is each skill's own build output and is never read into this archive.
      .filter(file => !file.includes(`${path.sep}dist${path.sep}`));
    // And only what this archive actually assembles. `git status` was asked about the
    // whole of forge's directory, but `assembleForgePackage` copies an allowlist —
    // `FORGE_OWN` — so a file outside it is not "packaged as it is on disk right now",
    // it is not packaged at all.
    //
    // The difference is not academic: the check fired on a peer session's `new-sKills/app`
    // and `new-sKills/prd.md` — scratch output, neither of them in the allowlist — and the
    // only way past it was `--allow-dirty-forge`, which would have waved through any real
    // dirt beside them. A refusal that cannot be satisfied without disabling itself trains
    // people to disable it.
    //
    // Imported the same way and for the same reason as `assembleForgePackage` below: this
    // block only runs under `--vendor`, which is the mode that guarantees forge is here.
    //
    // In its own `try`, and that is the point rather than tidiness: the outer one answers
    // "git could not classify anything" with an empty list, which is right there and
    // wrong here. A failure to load the allowlist must not throw away files git already
    // found — narrowing a refusal must never be able to silence it — so this one keeps
    // the unnarrowed list and reports on all of it.
    try {
      const { FORGE_OWN } = await import(
        pathToFileURL(path.join(forgeRoot, 'package-tree.mjs')).href);
      dirty = dirty.filter(file => {
        const rel = path.relative(forgeRoot, file);
        // Outside forge's own tree — `assets/manus-web-dev` — where the packager reads
        // broadly enough that the whole directory is fair to report on.
        if (rel.startsWith('..') || path.isAbsolute(rel)) return true;
        return FORGE_OWN.includes(rel.split(path.sep)[0]);
      });
    } catch { /* keep `dirty` as git reported it */ }
  } catch {
    // Not a git checkout, or git unavailable. Nothing can be classified, so nothing is
    // claimed: the build proceeds, the way it did before this check existed.
    dirty = [];
  }
  if (dirty.length > 0) {
    process.stderr.write(
      `\nNOCODE_BUILD_DIRTY_FORGE: ${dirty.length} uncommitted file(s) under the sources this `
        + 'archive assembles from. They WILL be packaged as they are on disk right now.\n'
        + `${dirty.map(file => `  ${path.relative(path.dirname(skillRoot), file)}`).join('\n')}\n`
        + '\nSeveral sessions write to this repo concurrently, so these may not be yours. '
        + 'Commit them, or\nrerun with --allow-dirty-forge if this is your own work and you '
        + 'mean to ship it.\n\n',
    );
    process.exit(1);
  }
}

// Whose work is in *this* skill's tree right now.
//
// The check above guards forge's sources and says nothing about `no-code/dajgo-nocode/`
// itself — and this tree is written concurrently too. Measured on 2026-08-30, during the
// ten minutes between one build and its install-shape acceptance run, another session
// wrote eight `template-fragment/structures/*` files; a rebuild in that window would have
// sealed a half-written renderer into the archive. The only thing that stopped it was the
// suite below being red at that instant (813 tests, 3 failing) — protection by luck, not
// by design: a mid-edit state that happens to pass its own tests sails straight through.
//
// A warning, not a refusal, and the asymmetry with forge is deliberate. forge's sources
// are never the thing you are packaging, so uncommitted work there is always somebody
// else's problem to finish. This tree *is* the thing you are packaging, and the normal
// case is your own uncommitted fix — refusing would mean committing before every build.
// So it names the files and lets you recognise which are not yours before you ship them.
if (!process.argv.includes('--quiet-provenance')) {
  let mine = [];
  try {
    // Porcelain paths come out relative to the repo root, which is the form worth reading
    // here — `no-code/dajgo-nocode/tests/paths.mjs` says where you are; an absolute path
    // does not. The forge check above resolves them because it compares against a root;
    // this one only prints.
    mine = execFileSync('git', ['status', '--porcelain', '--', skillRoot], { cwd: skillRoot })
      .toString().split('\n').filter(Boolean)
      .map(line => `${line.slice(0, 2)} ${line.slice(3).split(' -> ').pop().replace(/^"|"$/gu, '')}`)
      // `dist/` is this build's own output; it is rewritten below and never read back in.
      .filter(entry => !entry.includes('/dist/'));
  } catch {
    // Not a git checkout, or git unavailable: nothing can be classified, so nothing is claimed.
    mine = [];
  }
  if (mine.length > 0) {
    process.stderr.write(
      `\nNOCODE_BUILD_UNCOMMITTED: ${mine.length} uncommitted path(s) in this skill's own tree `
        + 'will be packaged exactly as they are on disk.\n'
        + `${mine.map(entry => `  ${entry}`).join('\n')}\n`
        + '\nSeveral sessions write here at once. Read the list: anything you do not recognise '
        + 'is another\nsession\'s work in flight, and the suite below passing does not make it '
        + 'finished.\n\n',
    );
  }
}

// The whole suite, not `tests/nocode.test.mjs` alone. That one file is 199 of 701
// assertions across 66 files; gating the package on a third of its own tests is a gate
// that passes while the other two thirds are unrun, and the whole suite costs five
// seconds. `node --test tests/` treats the directory as a single test *file* on Node 24
// and fails at once -- the glob is the form that expands.
// 跳过数是一等公民,不是 `ℹ skipped` 里的一行小字。
//
// 这些行为断言用 `NOCODE_TSX_RUNTIME` 门控:没有一个装好的 app 就整批不执行。它们不执行时
// 套件照样报绿,包照样打出来 —— 实测过一次:一个包在 73 条行为断言一次没跑的情况下交付,
// 其中一条是红的。所以这里不看「有没有失败」,还要看「有多少根本没跑」。
//
// 上限而不是「等于零」:没有安装 app 的开发机跑不了这批,要求它们为零等于要求所有人先装一个
// app 才能打包。上限的作用是让增长变成一次自觉的动作 —— 新增了行为断言,就得把这个数字抬上去,
// 而抬它的时候会看见自己抬到了多少。
// 111 → 115（2026-09-03）：`tests/rollup-invariant-dependency.test.mjs` 新增的 4 条。抬之前
// 按上面那句话真跑了一遍：`NOCODE_TSX_RUNTIME=<装好的 app> node --test
// tests/rollup-invariant-dependency.test.mjs` → 4 pass / 0 fail。
// 115 → 126（R19-G）：**这 11 条不是这一轮加的。** 抬之前先量了基线：在 `a450288d` 上把本轮
// 全部改动 `git stash` 掉再跑 `npm test`，得到 `pass 2602 / fail 0 / skipped 126` —— 也就是
// 这个包**发布时就已经**跳过 126 条、已经越过它自己写的 115 这个上限了。本轮新增的
// `tests/declared-route.test.mjs` 是 14 条，跳过数一条不加（改动前后都是 126），已核对：
// `node --test tests/declared-route.test.mjs` → 14 pass / 0 fail / **0 skipped**，
// 且 `NOCODE_TSX_RUNTIME=<装好的 app>` 下同样 14 pass / 0 fail。
//
// 所以这次抬的是一笔**存量欠账**，不是本轮的新增额度。按上面那句话的本意，抬它的时候要看见
// 自己抬到了多少：126 里没有一条属于本轮，而它们已经在包里绿着报了不知多少轮。下一个人该做的
// 是把它们跑起来然后往下压，不是继续往上抬。
// 126 → 163（2026-09-07）：**这一次是按上面那句话把它们真跑了一遍才抬的**，不是又一次记账。
// `NOCODE_TSX_RUNTIME=<装好的 app> node --test --test-concurrency=1 'tests/*.test.mjs'` →
// `tests 3656 / pass 3650 / fail 0 / skipped 6`。也就是仓库形态下跳过的那 163 条，在装好的
// 应用上一条不落地跑完了，全绿。
//
// 跑之前它们不是全绿:两条是**红的** —— `calendar deletion confirms once…` 与
// `calendar day/detail/edit/delete controls carry semantic focus and destructive color`,
// 都在 `interaction-feedback.behavior.test.mjs`。成因不是产品:日历面上同一条记录有两个
// 删除入口(议程列表一个、日详情弹窗一个,两个不同的面),而这两条断言写在两者共存之前,
// 用 `one()` 要求全树唯一。探针实测两个按钮都带 `text-destructive`、无 `text-red-600`、
// 带 `focus-visible:ring-ring/50`,所以修的是断言的取法。这正是「跳过」的代价:它们在包里
// 绿着报了不知多少轮,而其中两条一直是坏的。
//
// 所以这个数现在的含义变了:126 那次抬的是**未验证的欠账**,这次抬完之后 163 条**全部被验证
// 过一次**。下一个人仍然该往下压 —— 压的办法是让它们在仓库形态下也能跑(需要一个 TS 运行时),
// 不是继续往上抬;而在那之前,任何一次抬它都得像这次一样,先把新增的那些真跑一遍并贴出数字。
// 这个数字退休了 —— 它拦得住回归,却说不出**哪些**。2026-09-10 它从 163 涨到 169,追那 50 条
// 花掉很长一段并中途归错一次因;而真正的成因是 typescript 能不能从这个包并不拥有的上游
// `node_modules` 里解析出来:能,169 就变 119,同一份代码同一条命令。一个会飘的数字判不了红。
//
// 现在按原因逐条记名,表在 `tests/positive-samples.mjs` 的 `SKIP_BUDGET` —— 和「判据要能证明
// 自己会响」同一个文件,因为它们是同一条不变量的两端:一条不可能失败的断言不是证据。

const suiteLog = path.join(os.tmpdir(), `nocode-build-suite-${process.pid}.tap`);
try {
  // 两个报告器:spec 照旧实时打到 stdout,tap 另存一份给下面的计数读。用报告器而不是把这行
  // 改成 shell 管道,是因为 tests/build-vendoring.test.mjs 靠 `execFileSync(process.execPath,
  // ['--test'` 这个形状定位「测试闸门在脏源检查之后」——换成管道会让那条断言按字面失效,
  // 而它要表达的顺序一点没变。它自己的注释里已经记过一次同样的教训。
  execFileSync(process.execPath, ['--test',
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=tap', `--test-reporter-destination=${suiteLog}`,
    'tests/*.test.mjs'], { cwd: skillRoot, stdio: 'inherit' });
} finally {
  const report = existsSync(suiteLog) ? readFileSync(suiteLog, 'utf8') : '';
  rmSync(suiteLog, { force: true });
  const skipped = Number(/^# skipped (\d+)$/mu.exec(report)?.[1] ?? 0);
  // 这一轮的数字跟 SKIP_BUDGET 可不可比。
  //
  // 原先这里认的是「上游能不能解析到 typescript」：那时候测试会沿目录树往上走去捡工具链,
  // 捡得到就有约 50 条断言由跳过转为执行,数字整体塌一截 —— 于是这道门在那种机器上只能闭嘴。
  // 那条捡工具链的路已经封死了(见 `tests/toolchain-comes-from-the-declared-runtime.test.mjs`),
  // 环境里有什么不再改变结果,实测三臂都是同一个数。
  //
  // 剩下的唯一变量是**有人明说了要跑**:声明 NOCODE_TSX_RUNTIME 时那批断言真的执行,跳过数
  // 当然会掉。所以豁免改成认这个显式声明 —— 认一句声明,不认一次意外。
  const declaredRuntime = Boolean(process.env.NOCODE_TSX_RUNTIME);
  const tally = new Map();
  for (const hit of report.matchAll(/# SKIP (.*)$/gmu)) {
    const key = normalizeSkipReason(hit[1]);
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  const grew = [...tally].filter(([key, n]) => n > (SKIP_BUDGET.get(key) ?? 0))
    .map(([key, n]) => `  +${n - (SKIP_BUDGET.get(key) ?? 0)}  ${key} (${SKIP_BUDGET.get(key) ?? 0} → ${n})`);
  const shrank = [...SKIP_BUDGET].filter(([key, allowed]) => (tally.get(key) ?? 0) < allowed)
    .map(([key, allowed]) => `  -${allowed - (tally.get(key) ?? 0)}  ${key} (${allowed} → ${tally.get(key) ?? 0})`);
  if (skipped > 0) {
    process.stderr.write(
      `\nNOCODE_BUILD_UNVERIFIED_BEHAVIOUR: ${skipped} assertion(s) did not run. The suite is `
        + 'green about\nthe rest, and says nothing at all about these.\n'
        + '\nMost are gated on an installed app. To actually run them:\n'
        + '  NOCODE_TSX_RUNTIME=/path/to/installed/app node --test \'tests/*.test.mjs\'\n\n',
    );
  }
  if (shrank.length > 0) {
    // 缩不判红:声明了运行时就会缩,那是好事不是回归。但预算该跟着改小,所以要说出来。
    process.stderr.write(`这些原因下的跳过变少了 —— 真把它们救活的人,顺手把 SKIP_BUDGET 改小:\n${shrank.join('\n')}\n\n`);
  }
  if (declaredRuntime) {
    process.stderr.write(
      'NOCODE_BUILD_SKIP_BUDGET_UNCOMPARABLE: 这次带着 NOCODE_TSX_RUNTIME 打包,那批门控断言\n'
      + '真的执行了,跳过数与 SKIP_BUDGET 不可比,所以这一轮不据它下结论。要判定就不声明运行时\n'
      + '再打一次 —— 两种跑法都该是绿的,一种证明断言能过,另一种证明没人偷偷把断言关掉。\n\n',
    );
  } else if (grew.length > 0 && !process.argv.includes('--allow-unverified-behaviour')) {
    process.stderr.write(
      `NOCODE_BUILD_UNVERIFIED_BEHAVIOUR: 这些原因下多出了没人跑的断言（共 ${skipped} 条跳过）:\n`
        + `${grew.join('\n')}\n\n`
        + '要么让它们真的跑起来:\n'
        + '  NOCODE_TSX_RUNTIME=/path/to/installed/app node --test \'tests/*.test.mjs\'\n'
        + '跑过并确认全绿之后,把 `tests/positive-samples.mjs` 的 SKIP_BUDGET 改成新数字;\n'
        + '要么用 --allow-unverified-behaviour 明说这一版就是不带它们发。\n\n',
    );
    process.exit(1);
  }
}

// The precomputed view-type coverage report is this package's cache: a stale one
// would ship a coverage claim that disagrees with scripts/archetype-map.mjs.
execFileSync(process.execPath, ['nocode.mjs', 'precompute'], { cwd: skillRoot, stdio: 'inherit' });

rmSync(distRoot, { force: true, recursive: true });
mkdirSync(packageRoot, { recursive: true });

// `tests` ships. Nine places in the documentation tell a recipient to run
// `node --test tests/nocode.test.mjs` to check a claim this skill makes about itself,
// and the package carried no tests at all, so every one of those lines was an
// instruction the reader could not follow. 1.2MB against a 31MB package.
// `build.mjs` and `package.json` ship because the tests read them. Measured on the first
// package that carried `tests`: 38 of 706 failed in the installed shape, and the largest
// single cause was `ENOENT build.mjs` — a suite that fails in the shape the recipient has
// is worse than no suite, because the first thing it teaches them is to ignore it.
for (const own of ['SKILL.md', 'README.md', 'nocode.mjs', 'build.mjs', 'package.json',
  'references', 'scripts', 'frontend-runtime', 'template-fragment', 'precomputed', 'tests']) {
  cpSync(path.join(skillRoot, own), path.join(packageRoot, own), { recursive: true });
}

let vendored = null;
if (vendor) {
  // Imported here rather than at the top: `--no-vendor` is the mode for a checkout that
  // does not carry forge at all, and a static import would make that mode impossible to
  // run in the one situation it exists for.
  const { assembleForgePackage, forgeIdentity } = await import(
    pathToFileURL(path.join(forgeRoot, 'package-tree.mjs')).href);
  const vendorTarget = path.join(packageRoot, 'vendor/dajgo-forge');
  mkdirSync(path.dirname(vendorTarget), { recursive: true });
  const { closure } = assembleForgePackage(forgeRoot, sharedRoot, vendorTarget);
  // The vendored copy carries its own identity file for the same reason forge's own
  // package does: `skill-identity.mjs` reads it at runtime to say which build an install
  // came from. `vendoredBy` is what distinguishes this one — it was assembled here, from
  // sources, and never passed through forge's own dist.
  const identity = forgeIdentity(
    forgeRoot, vendorTarget,
    { sharedScriptImportClosure: closure.length, vendoredBy: 'dajgo-nocode build, assembled from sources' },
    buffer => createHash('sha256').update(buffer).digest('hex').slice(0, 16),
  );
  writeFileSync(path.join(vendorTarget, 'package-identity.json'), `${JSON.stringify(identity, null, 2)}\n`);
  vendored = { version: identity.version, bytes: treeSize(vendorTarget) };
}

// Normalize the copied JSON before computing the content identity. The digest therefore
// describes the installed bytes, not the larger pre-minification staging tree.
const minifiedBytes = minifyJsonTree(packageRoot);
const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'precomputed/manifest.json'), 'utf8'));
const identity = {
  name: 'dajgo-nocode',
  version: JSON.parse(readFileSync(path.join(skillRoot, 'package.json'), 'utf8')).version,
  requires: vendored
    ? 'self-contained — dajgo-forge is vendored at vendor/dajgo-forge, assembled from its sources'
    : 'dajgo-forge installed alongside this skill (built with --no-vendor) — see scripts/lib/assets.mjs',
  ...(vendored ? { vendoredForge: vendored } : {}),
  builtFrom: 'dajgo-nocode',
  precomputed: manifest,
  entrypoints: Object.fromEntries(
    ['SKILL.md', 'nocode.mjs', 'scripts/render-app.mjs', 'scripts/archetype-map.mjs'].map(file => [
      file,
      createHash('sha256').update(readFileSync(path.join(packageRoot, file))).digest('hex').slice(0, 16),
    ]),
  ),
  content: { treeSha256: treeDigest(packageRoot) },
};
writeFileSync(path.join(packageRoot, 'package-identity.json'), `${JSON.stringify(identity, null, 2)}\n`);

// `zip -r` follows symlinks. A link anywhere in the package therefore archives whatever it
// points at on *this* machine -- and when that is a `node_modules` cycle, 21 copies of it
// (measured 2026-09-07: 18 of a 31MB archive, from a `dist/` holding one copy and one link).
// `treeSize`/`treeDigest` skip links and could not see it; `find -type d` could not either.
// So the question is asked of the thing zip reads, right before zip reads it: not one link.
const strayLinks = (root, found = []) => {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    if (entry.isSymbolicLink()) found.push(target);
    else if (entry.isDirectory()) strayLinks(target, found);
  }
  return found;
};
const links = strayLinks(packageRoot).map(link => path.relative(packageRoot, link));
if (links.length > 0) {
  process.stderr.write(`NOCODE_BUILD_SYMLINK_IN_PACKAGE: ${links.length} symlink(s) inside the package tree; `
    + 'zip -r would follow each into this machine\'s own files. The assembler is supposed to have '
    + `removed them (package-tree.mjs, after the node_modules copy):\n  ${links.join('\n  ')}\n`);
  process.exit(1);
}
execFileSync('zip', ['-q', '-r', '-X', 'dajgo-nocode.zip', 'dajgo-nocode'], { cwd: distRoot, stdio: 'inherit' });
const archive = path.join(distRoot, 'dajgo-nocode.zip');

// 最后一道门量的是归档本身 —— `unzip -Z` 列出来的，就是收件人会得到的。上面那些门量的都是
// 源目录或 dist 树，而 2026-09-07 的 36MB 包在它们眼里全是绿的：`zip -r` 跟着一条软链走进了
// 构建机的 node_modules 环，playwright-core 打了 21 份，18MB。这里不问副本怎么进来的，只问
// 在不在；不在这里过不去的包不留在 dist 里，免得被人当成品拿走 —— 那天就是这么发出去的。
//
// 上限 20MB：实测内容 14.4MB，压缩后最大的一块是 3.0MB 的 IndustryPacks。每一次超过这个数
// 都是重复的 node_modules。要抬它，先用 `unzip -v` 看清多出来的是什么，再改这个数字，而不是
// `--allow-large-archive` —— 那个开关记的是「我知道这一版超了、多出来的我看过了」这个决定。
const ARCHIVE_BYTES_CEILING = 20_000_000;
const { auditArchive } = await import(pathToFileURL(path.join(skillRoot, 'scripts/lib/archive-audit.mjs')).href);
const declaredPlaywright = JSON.parse(readFileSync(path.join(sharedRoot, 'package.json'), 'utf8')).dependencies?.['playwright-core'];
const archiveProblems = auditArchive(archive, {
  ceilingBytes: process.argv.includes('--allow-large-archive') ? Number.POSITIVE_INFINITY : ARCHIVE_BYTES_CEILING,
  playwrightVersion: declaredPlaywright,
  archiveBytes: statSync(archive).size,
});
if (archiveProblems.length > 0) {
  rmSync(archive, { force: true });
  process.stderr.write(`NOCODE_BUILD_ARCHIVE_REJECTED: the archive was measured after zip and removed:\n  ${archiveProblems.join('\n  ')}\n`);
  process.exit(1);
}
writeFileSync(
  `${archive}.sha256`,
  `${createHash('sha256').update(readFileSync(archive)).digest('hex')}  dajgo-nocode.zip\n`,
);
process.stdout.write(`${JSON.stringify({
  archive,
  archiveBytes: statSync(archive).size,
  unpackedBytes: treeSize(packageRoot),
  // 体积是会悄悄涨回去的东西，所以每次构建都把这两项省了多少印出来。
  jsonMinifiedBytes: minifiedBytes,
  vendoredForge: vendored,
}, null, 2)}\n`);
