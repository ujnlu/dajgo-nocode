#!/usr/bin/env node
// 3 个真实 PRD 并行跑完整基准，产出证据清单。
//
// 编排器**不测量任何东西自己能测的东西** —— 计时归 bench/run.mjs（它用
// hrtime.bigint，逐阶段落盘），判据归 bench/rubric.mjs + verdict.mjs。
// 这里只负责四件 bench/ 确实没有的事：
//   1. 并行（错开启动，避免三条泳道同相进 scaffold 这个 CPU 密集段）
//   2. 争用采样（没有并排的 loadavg，一次超时就无法归因到「产品慢」还是「机器忙」）
//   3. --keep 起的 preview 的强制拆除（残留 dev server 会在旧绝对路径重建
//      .manus-logs，下一轮在 8s 内撞 WORKSPACE_CONFLICT）
//   4. 证据清单（每个被判据读过的文件带 sha256）
//
// 端口从不硬编码：一律从 bench.json 的 previewUrl 读。模板服务器撞端口会自行
// 平移并把真实端口打进日志，父进程读日志而不是猜 —— 编排器沿用同一条纪律。
//
// 用法:
//   node orchestrate.mjs --repo <集成 worktree> [--out /tmp/dajgo-final-bench-<stamp>]
//                        [--budget-ms 600000] [--stagger-ms 20000] [--max-routes 16]
//                        [--plan-dir /tmp/dajgo-final-benchmark-plan]
//                        [--lanes prd-1-toc-freediving,prd-2-tob-settlement,prd-3-tob-content-studio]
//                        [--no-browser]   ← 只在先摸静态基线时用；正式轮必须开浏览器
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { createLedger, guardLedger, teardownRoot } from './harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// 素材有两个来源，label 的含义随来源变：
//   --plan-dir D  → D/<label>.md 与 D/payloads/<label>.json   ← 本轮新 PRD，正式跑这个
//   （不给）      → <repo>/bench/prds/<label>.md 与 <repo>/bench/payloads/<label>.json
// 新 PRD 停在 /tmp，**不进仓库**：它们是这一轮的输入，不是模板的资产，
// 拷进 bench/ 会让下一个人分不清哪三份才是当轮跑的。
const PLAN_LANES = ['prd-1-toc-freediving', 'prd-2-tob-settlement', 'prd-3-tob-content-studio'];
const BENCH_LANES = ['toc-coffee-brand', 'tob-coldchain-ops', 'mixed-furniture-catalogue'];

function materialFor(label, { repo, planDir }) {
  return planDir
    ? { prd: path.join(planDir, `${label}.md`), payload: path.join(planDir, 'payloads', `${label}.json`) }
    : { prd: path.join(repo, 'bench/prds', `${label}.md`), payload: path.join(repo, 'bench/payloads', `${label}.json`) };
}

// payload 由并行会话正在写。半截的 JSON 会让 derive 以一个跟原因无关的
// 错误挂掉，所以开跑前先确认它能 parse —— 一次读盘换掉一整轮的误诊。
async function payloadReadable(file) {
  try { JSON.parse(await readFile(file, 'utf8')); return null; }
  catch (error) { return String(error?.message ?? error).slice(0, 200); }
}

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

const now = () => process.hrtime.bigint();
const msSince = start => Number(now() - start) / 1e6;

// 一个子进程：计时、留全流、永不抛。退出信号单独留着 —— SIGKILL 是 OOM 的指纹，
// 而 OOM 表现出来跟产品缺陷同形（Target page closed + 极小的观测文件）。
function run(argv, { cwd, stdinFile = null, env = {}, timeoutMs = 0 } = {}) {
  return new Promise(async resolve => {
    const started = now();
    const child = spawn(process.execPath, argv, {
      cwd,
      env: { ...process.env, ...env },
      stdio: [stdinFile ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    if (stdinFile) child.stdin.end(await readFile(stdinFile));
    const out = [];
    const err = [];
    child.stdout.on('data', c => out.push(c));
    child.stderr.on('data', c => err.push(c));
    let timer = null;
    if (timeoutMs > 0) timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* 已退出 */ } }, timeoutMs);
    child.on('error', () => finish(-1, null));
    child.on('close', (code, signal) => finish(code, signal));
    function finish(code, signal) {
      if (timer) clearTimeout(timer);
      resolve({
        ms: Math.round(msSince(started)),
        exit: code,
        signal: signal ?? null,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        loadavg1: Number(os.loadavg()[0].toFixed(2)),
      });
    }
  });
}

// 子命令的 JSON 判词。forge / nocode / bench 都在 stdout 末尾写一行紧凑 JSON；
// 死在那之前的阶段留下的是散文。从后往前找第一行能 parse 的。
function verdictOf(text) {
  // Some helpers emit one pretty-printed JSON document. Parse the complete
  // stream first; otherwise a JSON-looking scalar inside an array (for
  // example the final route string) can be mistaken for the whole verdict.
  try { return JSON.parse(String(text).trim()); } catch { /* try compact tail lines */ }
  const lines = String(text).trim().split('\n').filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try { return JSON.parse(lines[i]); } catch { /* 不是那一行 */ }
  }
  return null;
}

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
}

async function sha256(file) {
  try {
    const hash = createHash('sha256');
    hash.update(await readFile(file));
    return hash.digest('hex');
  } catch { return null; }
}

// --- preview 拆除 -----------------------------------------------------------
// 靶子是**目录归属**，不是记录下来的端口。模板 dev server 撞端口会自行平移并把真实
// 端口打进日志，bench.json 里记的是平移前那个：run3 三条泳道分别朝 4313/4314/4315
// 补了 6 轮刀，`released=false` 报的全是真话——只是朝着没人监听的端口——而真正活着的
// 那个在 4324，cwd 指向它所属的泳道，50 分钟后仍在。
// 实现在 <repo>/bench/harness.mjs（有回归测试），这里只做委派：一份机制，一处测试。
async function teardown(appRoot, previewPid, previewUrl) {
  return teardownRoot(appRoot, { previewPid: previewPid ?? null, previewUrl: previewUrl ?? null });
}

// --- OOM 判别 ---------------------------------------------------------------
// 内核杀 chrome 与产品缺陷同形，所以失败时把四件证据一起落盘，
// 让归因基于字节而不是印象。判到 OOM 就标 infrastructure-failure，
// 不标产品 fail —— 把 OOM 记成缺陷会让人去修一个不存在的问题。
async function oomEvidence(appRoot, stageResult, minAvailMB) {
  const obs = path.join(appRoot, '.manus/browser-observation.json');
  let bytes = null;
  try { bytes = (await stat(obs)).size; } catch { /* 不存在 */ }
  const dmesg = await new Promise(resolve => {
    const child = spawn('dmesg', ['--time-format', 'iso'], { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks = [];
    child.stdout.on('data', c => chunks.push(c));
    child.on('error', () => resolve(null));
    child.on('close', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const hits = text.split('\n').filter(l => /oom-kill|Killed process|Out of memory/iu.test(l)).slice(-5);
      resolve(hits.length > 0 ? hits : null);
    });
  });
  const suspected = stageResult.signal === 'SIGKILL' || (bytes !== null && bytes < 2048) || Boolean(dmesg);
  return {
    suspected,
    observationBytes: bytes,
    exitSignal: stageResult.signal,
    dmesgTail: dmesg,
    minAvailableMB: minAvailMB,
    note: suspected
      ? 'OOM 迹象：内核杀 chrome 表现为 Target page closed + 极小的观测文件，与产品缺陷同形。'
        + '按基础设施故障处理，降并行度重跑，不要当成产品缺陷去修。'
      : null,
  };
}

// --- 一条泳道 ---------------------------------------------------------------
async function lane({ label, repo, planDir, outRoot, budgetMs, maxRoutes, browser, sampler }) {
  const out = path.join(outRoot, `lane-${label}`);
  const app = path.join(out, 'app');
  const appRoot = path.join(app, 'generated-app');
  const { prd, payload } = materialFor(label, { repo, planDir });
  const laneStart = now();
  const record = { label, out, prd, payload, steps: [], status: 'ok' };

  if (!existsSync(prd) || !existsSync(payload)) {
    record.status = 'blocked';
    record.why = `缺素材: ${existsSync(prd) ? '' : prd} ${existsSync(payload) ? '' : payload}`.trim();
    return record;
  }
  const broken = await payloadReadable(payload);
  if (broken) {
    // 多半是并行会话还没写完。当成 blocked，不当成产品失败。
    record.status = 'blocked';
    record.why = `payload 解析不了（可能仍在写入中）: ${payload} — ${broken}`;
    return record;
  }
  await mkdir(out, { recursive: true });
  const step = (name, result, extra = {}) => {
    record.steps.push({ name, ms: result.ms, exit: result.exit, signal: result.signal, loadavg1: result.loadavg1, ...extra });
    return result;
  };

  let bench = null;
  let torn = null;
  try {
    // ① 端到端管线。--keep 把 preview 留活给 ②③④ 用；bench/run.mjs 自己
    //    rm -rf 掉 --out 后重建，所以浏览器 QA 的增量缓存无键可命中 ——
    //    绝不复用 --out，否则第二轮会 10s 内「重放」出一组一模一样的时间。
    const argv = [path.join(repo, 'bench/run.mjs'), '--prd', prd, '--payload', payload,
      '--label', label, '--out', out, '--keep'];
    if (browser) argv.push('--browser');
    const r1 = step('run', await run(argv, { cwd: repo }));
    bench = await readJson(path.join(out, 'bench.json'));
    record.bench = bench
      ? { totalMs: bench.totalMs, status: bench.status, accepted: bench.accepted,
          acceptedWhy: bench.acceptedWhy, failedStage: bench.failedStage,
          previewUrl: bench.previewUrl, pack: bench.pack,
          stages: (bench.stages ?? []).map(s => ({ name: s.name, ms: s.ms, exit: s.exit })) }
      : null;
    if (r1.exit !== 0 && !bench) { record.status = 'failed'; record.why = 'bench/run.mjs 没写出 bench.json'; }

    const url = bench?.previewUrl ?? null;
    record.previewUrl = url;
    if (!url) {
      // 没有 URL 就没有任何浏览器证据可采。不是「跳过」，是这一轮的视觉与
      // 流程两维都无证据 —— verdict.mjs 会各判 blocked。
      record.why = record.why ?? 'bench.json 没有 previewUrl：管线从没把应用服务起来';
      record.status = record.status === 'ok' ? 'blocked' : record.status;
    } else {
      // ② 路由。一级页面（落地页 + 每实体唯一记录页）不受上限截断。
      const r2 = step('routes', await run([path.join(HERE, 'routes.mjs'), '--app', appRoot,
        '--max', String(maxRoutes), '--json'], { cwd: repo }));
      const routes = verdictOf(r2.stdout);
      record.routes = routes
        ? { total: routes.total, kept: routes.kept.length, dropped: routes.dropped,
            coverageWarning: routes.coverageWarning, byArchetype: routes.byArchetype }
        : null;

      if (routes?.kept?.length) {
        // ③ 三视口截图 390 / 768 / 1440
        const r3 = step('shots', await run([path.join(repo, 'bench/shots.mjs'), '--url', url,
          '--app', appRoot, '--out', path.join(out, 'shots'),
          '--routes', routes.kept.join(',')], { cwd: repo }));
        record.shots = verdictOf(r3.stdout);
      }
      // ④ 业务流程：CRUD / 权限 / 生命周期 / 关系 / 越权拒绝
      const r4 = step('flows', await run([path.join(repo, 'bench/flows.mjs'), '--url', url,
        '--app', appRoot, '--out', out], { cwd: repo }));
      record.flows = verdictOf(r4.stdout);
    }
  } finally {
    // ⑤ 无论前面成败都拆。这是 finally 不是顺序的下一步。
    torn = await teardown(app, bench?.previewPid, bench?.previewUrl);
    record.teardown = torn;
  }

  // 浏览器阶段异常时，把 OOM 四件证据落盘
  const browserStep = record.steps.find(s => ['run', 'shots', 'flows'].includes(s.name) && (s.exit !== 0 || s.signal));
  if (browserStep) {
    record.oom = await oomEvidence(appRoot, browserStep, sampler.minAvailableMB());
    if (record.oom.suspected) { record.status = 'infrastructure-failure'; }
  }

  // ⑥ 四维判据
  step('rubric', await run([path.join(repo, 'bench/rubric.mjs'), '--run', out,
    '--budget-ms', String(budgetMs)], { cwd: repo }));
  // ⑦ 并上第五维
  const r7 = step('verdict', await run([path.join(HERE, 'verdict.mjs'), '--run', out,
    '--budget-ms', String(budgetMs)], { cwd: repo }));
  record.verdict = verdictOf(r7.stdout);
  record.laneMs = Math.round(msSince(laneStart));
  return record;
}

// --- 争用采样 ---------------------------------------------------------------
// 每 5s 一条。一次超时如果没有并排的 loadavg 和可用内存，就无法区分
// 「产品慢」和「机器忙」，那条数据等于作废。
function startSampler(outRoot) {
  const samples = [];
  const t0 = now();
  const timer = setInterval(() => {
    samples.push({
      atMs: Math.round(msSince(t0)),
      load: os.loadavg().map(n => Number(n.toFixed(2))),
      availableMB: Math.round(os.freemem() / 1024 / 1024),
    });
  }, 5000);
  timer.unref?.();
  return {
    stop: async () => {
      clearInterval(timer);
      await writeFile(path.join(outRoot, 'contention.json'),
        `${JSON.stringify({ schemaVersion: 1, intervalMs: 5000, cpus: os.cpus().length, samples }, null, 2)}\n`);
      return samples;
    },
    minAvailableMB: () => (samples.length === 0 ? null : Math.min(...samples.map(s => s.availableMB))),
    peakLoad: () => (samples.length === 0 ? null : Math.max(...samples.map(s => s.load[0]))),
  };
}

// --- 证据清单 ---------------------------------------------------------------
// 规则：**每个被判据读过的文件都必须带 sha256**。判据读了而清单没记的文件，
// 等于结论没有出处。
const EVIDENCE = ['bench.json', 'rubric.json', 'verdict.json', 'flows.json',
  'shots/shots.json', 'app/generated-app/.manus/browser-observation.json',
  'brief.out', 'derive.out', 'scaffold.out', 'fixtures.out', 'verify.out'];

async function artifactsOf(laneOut) {
  const items = [];
  for (const rel of EVIDENCE) {
    const file = path.join(laneOut, rel);
    try {
      const info = await stat(file);
      items.push({ path: rel, bytes: info.size, sha256: await sha256(file) });
    } catch { items.push({ path: rel, bytes: null, sha256: null, missing: true }); }
  }
  try {
    for (const name of (await readdir(path.join(laneOut, 'shots'))).filter(f => f.endsWith('.png')).sort()) {
      const file = path.join(laneOut, 'shots', name);
      items.push({ path: `shots/${name}`, bytes: (await stat(file)).size, sha256: await sha256(file) });
    }
  } catch { /* 没有截图目录 */ }
  return items;
}

function sh(cmd, args, cwd) {
  return new Promise(resolve => {
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks = [];
    child.stdout.on('data', c => chunks.push(c));
    child.on('error', () => resolve(null));
    child.on('close', () => resolve(Buffer.concat(chunks).toString('utf8').trim()));
  });
}

async function main() {
  const repo = arg('--repo');
  if (!repo) {
    console.error('用法: node orchestrate.mjs --repo <集成 worktree 路径> [--out DIR]');
    console.error('  候选见 AUDIT.md §10；本脚本不替你选。');
    process.exit(2);
  }
  const repoRoot = path.resolve(repo);
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 19);
  const outRoot = path.resolve(arg('--out') ?? `/tmp/dajgo-final-bench-${stamp}`);
  if (outRoot.startsWith(`${repoRoot}${path.sep}`)) {
    // bench/run.mjs 自己也拒，这里提前拒：仓库内的生成应用与仓库共享
    // Tailwind 的源扫描根，同伴会话的写入会作为 console 错误抵达被测应用。
    throw new Error(`--out 必须在仓库之外（${outRoot} 在 ${repoRoot} 里）`);
  }
  const budgetMs = Number(arg('--budget-ms') ?? 600_000);
  const staggerMs = Number(arg('--stagger-ms') ?? 20_000);
  const maxRoutes = Number(arg('--max-routes') ?? 16);
  const browser = !process.argv.includes('--no-browser');
  const planDir = arg('--plan-dir') ? path.resolve(arg('--plan-dir')) : null;
  if (planDir && planDir.startsWith(`${repoRoot}${path.sep}`)) {
    throw new Error(`--plan-dir 必须在仓库之外（${planDir} 在仓库里）：本轮 PRD 不进仓库`);
  }
  const labels = (arg('--lanes') ?? (planDir ? PLAN_LANES : BENCH_LANES).join(','))
    .split(',').map(s => s.trim()).filter(Boolean);

  await mkdir(outRoot, { recursive: true });
  const suiteStart = now();
  const sampler = startSampler(outRoot);

  const diskBefore = await sh('df', ['-kP', outRoot]);
  // 清单在第一条泳道开跑之前就存在，并在**每条泳道落定时**写穿一次。
  // 旧写法把清单建在 Promise.all 之后：任何一条泳道挂住（这里没有一个子进程带超时），
  // 已经跑完的泳道就跟着一起丢。实测 /tmp/dajgo-final-bench-run5-{1,2,3} 各有一条跑完
  // 的泳道（bench.json / rubric.json / verdict.json 齐全），三个 run 根却都没有
  // manifest.json、SUITE.md、contention.json。
  const ledger = createLedger({
    file: path.join(outRoot, 'manifest.json'),
    base: {
      schemaVersion: 1,
      repo: {
        path: repoRoot,
        branch: await sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'], repoRoot),
        head: await sh('git', ['rev-parse', 'HEAD'], repoRoot),
        // 脏树必须自己说出来：在一棵脏树上跑出来的数字，如果清单不记，
        // 复现的人会从一个不同的树开始。
        dirty: (await sh('git', ['status', '--short'], repoRoot) ?? '').split('\n').filter(Boolean),
      },
      config: { budgetMs, lanes: labels.length, staggerMs, maxRoutes, browser, out: outRoot,
        planDir, material: planDir ? 'plan-dir（本轮新 PRD）' : 'repo bench/（旧 lane）' },
    },
  });
  // Ctrl-C 与 SIGTERM 是这类长跑实际结束的方式，也要留下已经挣到的那部分。
  guardLedger(ledger);

  await Promise.all(labels.map(async (label, index) => {
    // 错开启动：三条泳道同相进 scaffold（实测 8.5–43.6s，CPU 密集）
    // 是争用最坏的重叠方式。错开只改变编排，不改变任何被测对象。
    if (index > 0) await new Promise(r => setTimeout(r, index * staggerMs));
    let result;
    try {
      result = await lane({ label, repo: repoRoot, planDir, outRoot, budgetMs, maxRoutes, browser, sampler });
    } catch (error) {
      result = { label, status: 'harness-error', why: String(error?.stack ?? error).slice(0, 1000) };
    }
    // 证据清单按泳道结算，不攒到最后：一条泳道的 sha256 只依赖它自己的产物。
    return ledger.settle({
      ...result,
      prdSha256: await sha256(result.prd),
      payloadSha256: await sha256(result.payload),
      artifacts: result.out ? await artifactsOf(result.out) : [],
    });
  }));
  const samples = await sampler.stop();
  const diskAfter = await sh('df', ['-kP', outRoot]);
  const suiteMs = Math.round(msSince(suiteStart));
  const lanes = ledger.lanes;

  const statusOf = l => l.verdict?.status ?? l.status ?? 'unknown';
  // repo 与 config 已经在账本的 base 里（启动即落盘），这里只补收尾才知道的事实。
  const tail = {
    finishedAt: new Date().toISOString(),
    suiteMs,
    machine: {
      node: process.version,
      cpus: os.cpus().length,
      memTotalGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
      peakLoad1: sampler.peakLoad(),
      minAvailableMB: sampler.minAvailableMB(),
      contentionSamples: samples.length,
      diskBefore, diskAfter,
    },
    suite: {
      pass: lanes.filter(l => statusOf(l) === 'pass').length,
      fail: lanes.filter(l => statusOf(l) === 'fail').length,
      blocked: lanes.filter(l => statusOf(l) === 'blocked').length,
      other: lanes.filter(l => !['pass', 'fail', 'blocked'].includes(statusOf(l))).length,
    },
  };
  tail.suite.status = tail.suite.fail > 0 ? 'fail'
    : tail.suite.blocked + tail.suite.other > 0 ? 'blocked' : 'pass';
  // 唯一清掉 partial 的调用。走不到这里的清单，如实地是一份未跑完的清单。
  const manifest = ledger.finish(tail);

  // 人读的一页纸
  const md = ['# 基准结果', '',
    `- 仓库: \`${manifest.repo.branch}\` @ \`${(manifest.repo.head ?? '').slice(0, 8)}\``
      + (manifest.repo.dirty.length ? `（**脏树**，${manifest.repo.dirty.length} 个已改未提交文件）` : '（干净）'),
    `- 素材: ${planDir ? `本轮新 PRD @ \`${planDir}\`` : `仓库 bench/（旧 lane）`} — ${labels.join(', ')}`,
    `- 套件墙钟: ${(suiteMs / 1000).toFixed(1)}s；预算 ${budgetMs / 1000}s/泳道；并行 ${labels.length}，错开 ${staggerMs / 1000}s`,
    `- 争用峰值 load1 = ${tail.machine.peakLoad1}（${tail.machine.cpus} 核），最低可用内存 ${tail.machine.minAvailableMB}MB`,
    `- 结论: **${tail.suite.status}** — pass ${tail.suite.pass} / fail ${tail.suite.fail} / blocked ${tail.suite.blocked} / 其它 ${tail.suite.other}`,
    '', '| 泳道 | 判定 | time | build | behaviour | visual | flows | T_deliver | 最慢阶段 |', '|---|---|---|---|---|---|---|---|---|'];
  for (const l of lanes) {
    const d = l.verdict?.dimensions ?? {};
    const slow = (l.bench?.stages ?? []).reduce((w, s) => (s.ms > (w?.ms ?? -1) ? s : w), null);
    md.push(`| ${l.label} | **${statusOf(l)}** | ${d.time ?? '-'} | ${d.build ?? '-'} | ${d.behaviour ?? '-'} `
      + `| ${d.visual ?? '-'} | ${d.flows ?? '-'} | ${l.bench?.totalMs ? `${(l.bench.totalMs / 1000).toFixed(1)}s` : '-'} `
      + `| ${slow ? `${slow.name} ${(slow.ms / 1000).toFixed(1)}s` : '-'} |`);
  }
  md.push('');
  for (const l of lanes) {
    const reasons = l.verdict?.reasons ?? [];
    if (reasons.length === 0 && !l.oom?.suspected && !l.routes?.coverageWarning) continue;
    md.push(`## ${l.label}`, '');
    if (l.oom?.suspected) md.push(`> **基础设施故障（疑似 OOM）**：${l.oom.note}`, '',
      `> 观测文件 ${l.oom.observationBytes} 字节；退出信号 ${l.oom.exitSignal}；最低可用内存 ${l.oom.minAvailableMB}MB`, '');
    if (l.routes?.coverageWarning) md.push(`> 路由覆盖告警：${l.routes.coverageWarning}`, '');
    for (const r of reasons) md.push(`- ${r}`);
    md.push('');
  }
  md.push('---', '', '清单: `manifest.json`（每个被判据读过的文件带 sha256）', '争用采样: `contention.json`');
  await writeFile(path.join(outRoot, 'SUITE.md'), `${md.join('\n')}\n`);

  console.log(JSON.stringify({
    status: tail.suite.status,
    suiteS: Number((suiteMs / 1000).toFixed(1)),
    lanes: lanes.map(l => `${l.label}=${statusOf(l)}${l.bench?.totalMs ? `(${(l.bench.totalMs / 1000).toFixed(1)}s)` : ''}`),
    peakLoad1: tail.machine.peakLoad1,
    minAvailableMB: tail.machine.minAvailableMB,
    teardown: lanes.map(l => `${l.label}:port=${l.teardown?.port ?? '-'},released=${l.teardown?.portReleased ?? '-'}`),
    out: outRoot,
  }, null, 2));
  process.exit(tail.suite.status === 'pass' ? 0 : 1);
}

main().catch(error => {
  console.error(String(error?.stack ?? error));
  process.exit(2);
});
