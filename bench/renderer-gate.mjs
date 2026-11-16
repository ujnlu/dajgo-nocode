#!/usr/bin/env node
// 共享渲染器的浏览器回归门。
//
// dajgo-nocode 的整个成本模型建立在一句话上：每个 app 都画在同一个 `ViewRenderer`
// 上，所以浏览器 QA 不必每个 app 跑一次。这句话只有配一个**在模板变更时跑**的浏览器
// 回归门才成立 —— 否则它不是「前移了验证」，只是「取消了验证」。
//
// 这个门就是那一半。它不测量任何 bench/ 已经会测的东西：
//   计时     → bench/run.mjs（hrtime.bigint，逐阶段落盘）
//   四维判据 → bench/rubric.mjs
//   业务流程 → bench/verdict.mjs
// 它只做这三件那些文件确实没有的事：
//
//   1. **指纹渲染器面**。门的触发条件是「模板变了」，不是「又生成了一个 app」。
//      指纹一致就直接返回，让这个门便宜到可以每次改动都跑。
//   2. **对比基线，而不是罗列 findings**。渲染器有已知且已归属的欠账
//      （`references/renderer-backlog.md`）。一个每轮都把它们重报一遍的门，
//      读的人第二次就开始跳过它 —— 能力覆盖那道门就是这么废掉的。
//      门要回答的是**你这次改动新引入了什么**。
//   3. **缺证据判 blocked，不判 pass**。这是 rubric.mjs 顶部那条规则，一字不改地
//      搬过来：`forge verify --force-browser` 会在复用记录时返回
//      `{"status":"ok","results":[]}`，而同一个 app 的观测文件写着 failed。
//      没有观测文件 = 什么都没验，不是通过。
//
// 用法:
//   node bench/renderer-gate.mjs                  # 指纹没变就直接返回
//   node bench/renderer-gate.mjs --force          # 无论指纹是否变化都跑
//   node bench/renderer-gate.mjs --lanes toc-coffee-brand
//   node bench/renderer-gate.mjs --accept         # 用本轮结果重写基线（仅在全绿时允许）
//
// 退出码: 0 通过 / 1 有新发现 / 2 blocked（缺证据、泳道没跑完）
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const SKILL = path.join(REPO, 'packages/nocode');
const BASELINE = path.join(HERE, 'renderer-baseline.json');
const LANES = ['toc-coffee-brand', 'tob-coldchain-ops', 'mixed-furniture-catalogue'];

// 渲染器面 = 「改了它，某个已生成的 app 下次 scaffold 画出来的东西就不同」的文件集合。
// 三个来源，各有理由：
//   template-fragment/**        每个页面的实际 DOM 都来自这里
//   scripts/render-app.mjs      外壳、导航、路由表由它写
//   scripts/render-capabilities.mjs  哪种结构画哪些动词，即页面上有没有那个按钮
//   scripts/compose.mjs         把 composition 决定确定性地施加到类名上
// 刻意**不含** forge 的 vendored dist：那是另一个技能的回归面，在这里指纹它只会让
// 每次 forge 重新打包都把这道门点亮一次，而门点亮而无信息正是它失效的方式。
// 共享面：改这里的任何一个字节，每一个生成出来的 app 都跟着变。
//
// 前四项是画面那一半。第五项是同样共享、但一直没被指纹盖住的那一半 —— `repository.ts`
// 被 scaffold 逐字复制进每个 app，它决定的是「按下去之后发生什么」：创建有没有产生它声明的
// 那条记录、状态列能不能跳过机器、单号有没有分配。这三条都是 2026-08-31 从一份验收评审里
// 反查出来的真缺陷，而且**每一条都是浏览器看得见的**，却一条都不会点亮这道门 —— 同伴会话把
// 它们改回去，指纹一声不响。
//
// 按这道门自己的前提，它就该在这儿：「浏览器 QA 不必每个 app 跑一次」这句话赌的是整条共享
// 栈的行为，不只是那份 JSX。代价是改服务端运行时也要跑一次泳道；那正是应该跑的时候。
//
// 没放进来的：`scripts/fixtures.mjs`。它决定页面上有什么值，但那是确定性的、有单元测试的，
// 而且每一趟 `verify` 的 fixtures 门都在读它的产物 —— 拿浏览器泳道去复查一份可以离线断言的
// 东西，只会把这道门变贵而不变准。
const RENDERER_SURFACE = [
  { kind: 'dir', at: 'template-fragment' },
  { kind: 'file', at: 'scripts/render-app.mjs' },
  { kind: 'file', at: 'scripts/render-capabilities.mjs' },
  { kind: 'file', at: 'scripts/compose.mjs' },
  {
    kind: 'file',
    root: 'repo',
    at: 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts',
  },
];

const sha256 = value => createHash('sha256').update(value).digest('hex');

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value && !value.startsWith('--') ? value : true;
}

async function walk(root) {
  const out = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

// 指纹是「路径 + 内容」的排序摘要，不是 mtime：一次 checkout 会把 mtime 全刷新，
// 而内容没变的 checkout 不该点亮这道门。
export async function rendererDigest(skillRoot = SKILL, repoRoot = REPO) {
  const files = [];
  for (const item of RENDERER_SURFACE) {
    const at = path.join(item.root === 'repo' ? repoRoot : skillRoot, item.at);
    if (!existsSync(at)) throw new Error(`renderer surface missing: ${path.relative(skillRoot, at)}`);
    if (item.kind === 'dir') files.push(...await walk(at));
    else files.push(at);
  }
  const rows = [];
  for (const file of files.sort()) {
    // 相对仓库根，而不是相对技能根：共享服务端那一项在技能根之外，`path.relative` 会给出
    // 一串 `../..`，于是同一份内容在两个检出里指纹不同。
    rows.push(`${path.relative(repoRoot, file)} ${sha256(await readFile(file))}`);
  }
  return { digest: sha256(rows.join('\n')), fileCount: rows.length };
}

// ---------------------------------------------------------------------------
// 归一化：把一条 finding 变成一个跨运行稳定的 key。
//
// 校准语料不是想象出来的：collector 里 40 条 `*.push(` 模板字面量，加上
// /tmp/dajgo-bench/coffee-fixed 那次真实观测的 7 条 routeStateFailures。两种形状：
//   a) `viewId:slug` 或 `slug:参数`      —— 冒号分隔
//   b) `viewId 一句英文` 或 `一句英文 — 一大段解释`
// 规则只有三条，都针对「同一个缺陷在下一轮换了个数字」这一件事：
//   1. 破折号后面是解释（字符数、百分比、命中的 View 列表），丢掉；
//   2. 数字串换成 #（`invalid-chart-values:3` 与 `:7` 是同一条缺陷，不是两条）；
//   3. 括号列表换成 (…)。
// 刻意**不**做的：不按前缀归并。`home 首屏无业务面` 与 `ops-overview 首屏无业务面`
// 是两条，修好一条另一条还在，合并会让门在半个修复上变绿。
export function normalizeFinding(text) {
  const head = String(text).split(' — ')[0].split(' — ')[0];
  return head
    .replace(/\([^)]*\)/gu, '(…)')
    .replace(/\d+/gu, '#')
    .trim();
}

// 观测里哪些数组是「失败」，哪些是「已验证」。显式列举而不是按名字猜：
// 一个叫 verifiedReadRefusals 的桶有 13 条，按 `Failures|Findings` 猜也不会命中它，
// 但按「非空即坏」猜会把它当成 13 条缺陷。
const FAILURE_BUCKETS = [
  'serverErrors', 'consoleErrors', 'hiddenCriticalControls', 'duplicateSemanticSections',
  'chartFailures', 'controlLayoutFailures', 'inertActionFailures', 'searchBindingFailures',
  'disclosureFailures', 'identityFailures', 'readAccessFindings', 'visualFloorFindings',
  'mapFailures', 'formProjectionFailures', 'pageHierarchyFailures', 'periodFailures',
  'unnamedInteractiveControls', 'undersizedTouchTargets', 'visibleInertControls',
  'pointerInertControls', 'unverifiedBusinessActionLabels', 'unverifiedBusinessActionTargets',
  'routeStateFailures',
];
// 明确已知的非失败桶。列出来是为了让下面那条「未知桶」的规则有意义 ——
// collector 新增一个失败桶而这里不知道，必须报出来，而不是静静地不看它。
const KNOWN_NON_FAILURE = new Set([
  'verifiedReadRefusals', 'verifiedNavigationViewIds', 'verifiedBusinessActionLabels',
  'verifiedBusinessActionTargets', 'primaryTaskFlows', 'images',
]);

export function collectFindings(observation) {
  const findings = new Map();
  const unknownBuckets = new Set();
  const add = (viewport, bucket, raw) => {
    const key = `${viewport}::${bucket}::${normalizeFinding(raw)}`;
    const row = findings.get(key) ?? { key, viewport, bucket, count: 0, sample: String(raw).slice(0, 240) };
    row.count += 1;
    findings.set(key, row);
  };
  for (const viewport of ['desktop', 'mobile']) {
    const evidence = observation?.[viewport];
    if (!evidence || typeof evidence !== 'object') continue;
    for (const [bucket, value] of Object.entries(evidence)) {
      if (bucket === 'horizontalOverflow' && value === true) add(viewport, bucket, 'horizontal overflow');
      if (!Array.isArray(value)) continue;
      if (FAILURE_BUCKETS.includes(bucket)) {
        for (const item of value) add(viewport, bucket, typeof item === 'string' ? item : JSON.stringify(item));
        continue;
      }
      if (bucket === 'primaryTaskFlows') {
        for (const flow of value) {
          if (flow?.status && flow.status !== 'passed') add(viewport, 'primaryTaskFlows', `${flow.id}:${flow.status}`);
        }
        continue;
      }
      if (!KNOWN_NON_FAILURE.has(bucket)) unknownBuckets.add(bucket);
    }
  }
  return { findings: [...findings.values()].sort((a, b) => a.key.localeCompare(b.key)), unknownBuckets: [...unknownBuckets] };
}

// ---------------------------------------------------------------------------
async function runLane(label, outRoot) {
  const out = path.join(outRoot, label);
  const argv = [
    path.join(HERE, 'run.mjs'),
    '--label', label,
    '--prd', path.join(HERE, 'prds', `${label}.md`),
    '--payload', path.join(HERE, 'payloads', `${label}.json`),
    '--browser',
    '--out', out,
  ];
  const started = process.hrtime.bigint();
  const exit = await new Promise(resolve => {
    const child = spawn(process.execPath, argv, { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    child.stdout.on('data', d => chunks.push(d));
    child.stderr.on('data', d => chunks.push(d));
    child.on('close', code => {
      writeFile(path.join(outRoot, `${label}.gate.log`), Buffer.concat(chunks)).catch(() => {});
      resolve(code);
    });
  });
  const wallMs = Math.round(Number(process.hrtime.bigint() - started) / 1e6);

  const observationPath = path.join(out, 'app/generated-app/.manus/browser-observation.json');
  let observation = null;
  try { observation = JSON.parse(await readFile(observationPath, 'utf8')); } catch { /* absent */ }
  let bench = null;
  try { bench = JSON.parse(await readFile(path.join(out, 'bench.json'), 'utf8')); } catch { /* absent */ }

  if (!observation) {
    return {
      label, status: 'blocked', wallMs, exit,
      why: bench?.status !== 'ok'
        ? `管线在 ${bench?.failedStage ?? '未知阶段'} 就停了，浏览器 QA 没有运行`
        : '没有 browser-observation.json —— 浏览器 QA 没有写下观测，什么都没验',
      findings: [],
    };
  }
  const { findings, unknownBuckets } = collectFindings(observation);
  return {
    label,
    status: 'measured',
    wallMs,
    exit,
    observationStatus: observation.status,
    collectionMode: observation.collection?.mode ?? null,
    capturedAt: observation.provenance?.capturedAt ?? null,
    staticGates: (bench?.verify?.gates ?? []).filter(g => g.status === 'fail').map(g => g.gate),
    unknownBuckets,
    findings,
  };
}

function diffLane(baselineLane, lane) {
  const before = new Map((baselineLane?.findings ?? []).map(f => [f.key, f]));
  const after = new Map(lane.findings.map(f => [f.key, f]));
  return {
    introduced: [...after.values()].filter(f => !before.has(f.key)),
    resolved: [...before.values()].filter(f => !after.has(f.key)),
    unchanged: [...after.values()].filter(f => before.has(f.key)),
  };
}

async function main() {
  const force = Boolean(arg('--force'));
  const accept = Boolean(arg('--accept'));
  const outRoot = path.resolve(arg('--out') ?? '/tmp/dajgo-renderer-gate');
  if (outRoot === REPO || outRoot.startsWith(`${REPO}${path.sep}`)) {
    throw new Error(`--out 必须在仓库之外（${outRoot} 在 ${REPO} 内）：仓库内的生成应用与仓库共享 Tailwind 的扫描根。`);
  }
  const lanes = String(arg('--lanes') ?? LANES.join(',')).split(',').map(s => s.trim()).filter(Boolean);

  const current = await rendererDigest();
  let baseline = null;
  try { baseline = JSON.parse(await readFile(BASELINE, 'utf8')); } catch { /* 首次运行 */ }

  if (baseline && baseline.rendererDigest === current.digest && !force && !accept) {
    console.log(JSON.stringify({
      status: 'pass',
      why: '渲染器面与基线指纹一致，本轮没有需要浏览器复验的改动',
      rendererDigest: current.digest.slice(0, 12),
      fileCount: current.fileCount,
      baselineCapturedAt: baseline.capturedAt,
    }, null, 2));
    return 0;
  }

  await mkdir(outRoot, { recursive: true });
  // 串行，不并行。三条泳道同时开浏览器是这台机器上唯一一次内核 OOM 掉 chrome 的场合，
  // 而 OOM 的症状（Target page closed + 231 字节观测）会被读成产品缺陷。
  // 并行属于 bench/orchestrate.mjs，它为此专门采样 loadavg；这道门要的是可归因。
  const results = [];
  for (const label of lanes) {
    await rm(path.join(outRoot, label), { recursive: true, force: true });
    results.push(await runLane(label, outRoot));
  }

  const blocked = results.filter(r => r.status === 'blocked');
  const unknown = results.flatMap(r => (r.unknownBuckets ?? []).map(b => `${r.label}:${b}`));
  const diffs = Object.fromEntries(results
    .filter(r => r.status === 'measured')
    .map(r => [r.label, diffLane(baseline?.lanes?.[r.label], r)]));
  const introduced = Object.values(diffs).flatMap(d => d.introduced);
  const resolved = Object.values(diffs).flatMap(d => d.resolved);

  // 首次运行没有基线，`diffLane` 会把每一条现存发现都算成「新引入」—— 那不是回归，
  // 是还没有可比的东西。报成 fail 会让第一个跑这道门的人以为自己弄坏了什么，
  // 而这正是一道门被学会跳过的方式。
  const status = blocked.length > 0
    ? 'blocked'
    : !baseline
      ? 'bootstrap'
      : introduced.length > 0 ? 'fail' : 'pass';
  const report = {
    status,
    ...(status === 'bootstrap'
      ? {
        why: '还没有 bench/renderer-baseline.json。下面这些是渲染器在这三条泳道上的**现状**，'
          + '不是回归。读一遍，确认每一条都是已知且可接受的欠账，再用 `--accept` 把它记成基线；'
          + '此后这道门只报相对它新增的东西。',
      }
      : {}),
    rendererDigest: current.digest,
    rendererFileCount: current.fileCount,
    baselineDigest: baseline?.rendererDigest ?? null,
    rendererChanged: baseline ? baseline.rendererDigest !== current.digest : null,
    lanes: results.map(r => ({
      label: r.label,
      status: r.status,
      wallMs: r.wallMs,
      observationStatus: r.observationStatus ?? null,
      collectionMode: r.collectionMode ?? null,
      failedStaticGates: r.staticGates ?? [],
      findingCount: r.findings.length,
      introduced: diffs[r.label]?.introduced.length ?? 0,
      resolved: diffs[r.label]?.resolved.length ?? 0,
      why: r.why,
    })),
    // 一个 collector 新增的失败桶如果这里不认识，必须说出来：沉默地不看它，
    // 和它永远为空，在报告里长得一模一样。
    unknownBuckets: unknown,
    introduced: introduced.map(f => ({ key: f.key, sample: f.sample })),
    resolved: resolved.map(f => ({ key: f.key, sample: f.sample })),
    out: outRoot,
  };
  await writeFile(path.join(outRoot, 'renderer-gate.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));

  if (accept) {
    if (status === 'blocked') {
      console.error('\n拒绝写基线：本轮有泳道 blocked。一份从缺证据的运行里写出来的基线，会把「没验过」记录成「已知良好」。');
      return 2;
    }
    await writeFile(BASELINE, `${JSON.stringify({
      schemaVersion: 1,
      rendererDigest: current.digest,
      rendererFileCount: current.fileCount,
      capturedAt: new Date().toISOString(),
      node: process.version,
      lanes: Object.fromEntries(results.map(r => [r.label, {
        observationStatus: r.observationStatus,
        collectionMode: r.collectionMode,
        capturedAt: r.capturedAt,
        findings: r.findings,
      }])),
    }, null, 2)}\n`);
    console.log(`\n基线已写入 ${path.relative(REPO, BASELINE)}`);
  }
  return status === 'blocked' ? 2 : status === 'fail' ? 1 : status === 'bootstrap' && !accept ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then(code => process.exit(code)).catch(error => {
    console.error(String(error?.stack ?? error));
    process.exit(2);
  });
}
