#!/usr/bin/env node
// 第五维：把 bench/flows.mjs 的业务流程结论并进最终判据。
//
// 为什么需要这个文件：`bench/rubric.mjs` 的输入只有三个 ——
//   <run>/bench.json
//   <run>/app/generated-app/.manus/browser-observation.json
//   <shots>/shots.json
// `flows.json` **不在其中**。也就是说 `bench/flows.mjs` 走出来的
// create / update / lifecycle / relation / refusal 结论，目前不影响任何 verdict。
// 验收要求 CRUD / 权限 / 生命周期进判据，所以这一维必须补上。
//
// 与 rubric 的 `behaviour` 维**不重复**：behaviour 读的是 forge 自己的观测，
// 报的是 forge 派发器**自选**的流程；flows 报的是验收人**指定**的流程。
// rubric 顶部的注释已经写明这个区别：一次恰好只走了两个读、零个写的
// pass，和一次干净走完每个写的 pass，报的都是零 finding。
//
// 沿用 rubric 的三值规则，一字不改：pass / fail / blocked。
// **缺证据判 blocked，不判 pass。** `n/a` 不是安静的通过 —— 一个没给任何角色
// 授予 create 的合约没有可走的流程，说出这件事和成功走完它是两回事，
// flows.mjs 自己的注释就是这么写的。
//
// 用法: node verdict.mjs --run <lane> [--budget-ms 600000]
// 读 <run>/rubric.json 与 <run>/flows.json，写 <run>/verdict.json。
// 前置：先跑 bench/rubric.mjs（它写 rubric.json）。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const PASS = 'pass';
const FAIL = 'fail';
const BLOCKED = 'blocked';

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

// 三类覆盖，各自独立成条。合并成一个「有没有失败」会漏掉最危险的那种情况：
// 一份全是 n/a 的 flows.json —— 零失败，也零证据。
//
// 每条的形状都一样：这一类**是否本来就该有可走的流程**（applicable），
// 以及**是否真的走通了至少一条**（passed）。两者都要，因为
//   applicable && !passed  → 该验没验，blocked
//   !applicable            → 合约里没有这种东西，n/a，写明理由，不算失败
function coverage(flows, kinds, label, applicableWhen) {
  const rows = flows.filter(flow => kinds.includes(flow.flow));
  const passed = rows.filter(flow => flow.status === PASS);
  const failed = rows.filter(flow => flow.status === FAIL);
  const na = rows.filter(flow => flow.status === 'n/a');
  const applicable = applicableWhen(rows);
  return {
    label,
    total: rows.length,
    pass: passed.length,
    fail: failed.length,
    na: na.length,
    applicable,
    status: failed.length > 0 ? FAIL
      : passed.length > 0 ? PASS
        : applicable ? BLOCKED : 'n/a',
    why: failed.length > 0
      ? failed.map(f => `${f.flow}/${f.role ?? '?'}${f.view ? `/${f.view}` : ''}: ${f.why ?? 'failed'}`).join(' | ')
      : passed.length > 0 ? null
        : applicable
          ? `${label} 有可走的流程但一条都没走通（${na.length} 条 n/a）：`
            + na.map(f => f.why ?? 'n/a').slice(0, 3).join(' | ')
          : `合约里没有 ${label} 可走的面，记 n/a`,
  };
}

function flowsDimension(flows) {
  if (!flows) {
    return {
      status: BLOCKED,
      why: '没有 flows.json。CRUD / 权限 / 生命周期一条都没走过，所以没有业务行为证据 —— '
        + '按 rubric 的同一条规则，判 blocked 而不是 pass。',
    };
  }
  const rows = flows.flows ?? [];
  if (rows.length === 0) {
    return { status: BLOCKED, why: 'flows.json 里没有任何流程记录' };
  }

  // `n/a` 本身携带理由，用它来判「这一类本来该不该有」。
  // 一条 n/a 说「合约没给任何角色 create 权限」，那 create 就是 !applicable；
  // 一条 n/a 说「找不到控件」，那 create 是 applicable 却没走通 —— blocked。
  // 不去解析 why 的自然语言：只要这一类**出现过任何一行**（哪怕 n/a），
  // 就说明规划器认为它值得一走，即 applicable。规划器不规划它不认识的面。
  const anyRow = rows_ => rows_.length > 0;

  const crud = [
    coverage(rows, ['create'], 'create', anyRow),
    coverage(rows, ['update'], 'update', anyRow),
  ];
  const permission = coverage(rows, ['refusal'], 'refusal（越权直达被拒视图）', anyRow);
  const lifecycle = coverage(rows, ['lifecycle'], 'lifecycle（状态迁移）', anyRow);
  const relation = coverage(rows, ['relation'], 'relation（关系选项与回显）', anyRow);
  const roleSwitch = coverage(rows, ['role-switch'], 'role-switch', anyRow);
  const reach = coverage(rows, ['create-reach'], 'create-reach（授权但不可达）', anyRow);

  const parts = [...crud, permission, lifecycle, relation, roleSwitch, reach];
  const failed = parts.filter(p => p.status === FAIL);
  const blocked = parts.filter(p => p.status === BLOCKED);

  const summary = flows.summary ?? {};
  const reasons = [];
  if (failed.length > 0) reasons.push(...failed.map(p => `${p.label}: ${p.why}`));
  if (blocked.length > 0) reasons.push(...blocked.map(p => `${p.label}: ${p.why}`));
  // 全 n/a 的整体兜底：即便逐类都判成 n/a，一次零 pass 的运行也不是绿灯。
  if (failed.length === 0 && blocked.length === 0 && (summary.pass ?? 0) === 0) {
    return {
      status: BLOCKED,
      why: '每一类流程都判成 n/a，整轮零个 pass。一次什么都没走的运行，'
        + '和一次干净走完每条流程的运行，报的都是零失败 —— 这两者不能读起来一样。',
      parts,
      summary,
    };
  }
  return {
    status: failed.length > 0 ? FAIL : blocked.length > 0 ? BLOCKED : PASS,
    summary,
    parts,
    consoleErrors: (flows.consoleErrors ?? []).slice(0, 5),
    reasons,
  };
}

async function main() {
  const runDir = path.resolve(arg('--run') ?? '');
  if (!runDir) {
    console.error('用法: node verdict.mjs --run <lane> [--budget-ms 600000]');
    console.error('前置：先跑 node bench/rubric.mjs --run <lane>（它写 rubric.json）');
    process.exit(2);
  }
  const rubric = await readJson(path.join(runDir, 'rubric.json'));
  const flows = await readJson(path.join(runDir, 'flows.json'));

  const dimensions = { ...(rubric?.dimensions ?? {}), flows: flowsDimension(flows) };
  if (!rubric) {
    // rubric.json 缺席不是「四维通过」，是四维全部无证据。
    for (const name of ['time', 'build', 'behaviour', 'visual']) {
      dimensions[name] = { status: BLOCKED, why: '没有 rubric.json —— 先跑 bench/rubric.mjs' };
    }
  }

  const failed = Object.entries(dimensions).filter(([, d]) => d.status === FAIL).map(([k]) => k);
  const blocked = Object.entries(dimensions).filter(([, d]) => d.status === BLOCKED).map(([k]) => k);
  const verdict = {
    schemaVersion: 1,
    label: rubric?.label ?? path.basename(runDir),
    run: runDir,
    budgetMs: rubric?.budgetMs ?? Number(arg('--budget-ms') ?? 600_000),
    // 不加权、不平均。五维全要 —— rubric 顶部记的 toc-oos 就是论据：
    // 三维绿，产品没人能用。取平均会让它以 75% 出厂。
    status: failed.length > 0 ? FAIL : blocked.length > 0 ? BLOCKED : PASS,
    failed,
    blocked,
    dimensions,
  };
  await writeFile(path.join(runDir, 'verdict.json'), `${JSON.stringify(verdict, null, 2)}\n`);
  console.log(JSON.stringify({
    label: verdict.label,
    status: verdict.status,
    dimensions: Object.fromEntries(Object.entries(dimensions).map(([k, d]) => [k, d.status])),
    reasons: Object.entries(dimensions)
      .flatMap(([name, d]) => (d.reasons ?? (d.why ? [d.why] : [])).map(r => `${name}: ${r}`)),
    out: path.join(runDir, 'verdict.json'),
  }, null, 2));
  process.exit(verdict.status === PASS ? 0 : 1);
}

main().catch(error => {
  console.error(String(error?.stack ?? error));
  process.exit(2);
});
