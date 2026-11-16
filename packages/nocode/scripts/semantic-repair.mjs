import { mkdir, open, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildAiRepairRequest, validateAiRepairResponse } from './lib/ai-repair.mjs';
import { resolveAppRoot } from './lib/app-root.mjs';
import { forgeRoot } from './lib/assets.mjs';
import { runForge, parseForgeJson } from './lib/run-forge.mjs';
import { deterministicRepairs, semanticProofReport } from './lib/semantic-proof.mjs';
import { renderApp } from './render-app.mjs';

const readJson = file => readFile(file, 'utf8').then(JSON.parse).catch(() => null);

export const MAX_AI_ROUNDS = 2;
export const MAX_SHAPE_ATTEMPTS = 4;

async function withRepairState(statePath, mutate) {
  await mkdir(path.dirname(statePath), { recursive: true });
  const lockPath = `${statePath}.lock`;
  let lock;
  try {
    lock = await open(lockPath, 'wx');
  } catch (error) {
    if (error?.code === 'EEXIST') throw new Error('AI repair attempt is already being consumed');
    throw error;
  }
  try {
    const state = (await readJson(statePath)) ?? {};
    const { next, result } = mutate(state);
    await writeFile(statePath,
      `${JSON.stringify({ schemaVersion: 1, ...state, ...next }, null, 2)}\n`, 'utf8');
    return result;
  } finally {
    await lock.close();
    await unlink(lockPath).catch(() => {});
  }
}

// The ceiling counts rounds that went nowhere, not submissions. A large product cannot be
// repaired in one packet -- a measured 38-entity run needed eight batches for its 397 rows,
// against a flat limit of two -- and a batch that lowers the unresolved count is progress
// rather than another guess at the same question. Two consecutive rounds that move nothing
// still end it, which is what the limit was for.
export async function reserveAiRepairAttempt(statePath, packetAttempts) {
  return withRepairState(statePath, state => {
    const attempts = Number(state?.attempts ?? 0);
    if (attempts !== Number(packetAttempts ?? 0)) {
      throw new Error('stale repair packet attempt counter — the packet on disk is behind the '
        + 'round ledger; run `nocode repair <root>` (no stdin) to rebuild it, then resubmit');
    }
    if (Number(state?.stalledRounds ?? 0) >= MAX_AI_ROUNDS) {
      throw new Error('semantic repair is limited to two AI rounds that make no progress. '
        + 'That ceiling is an exit, not a failure: `semanticProof` is a report and release is '
        + '`verify` and `smoke` green, so run those, hand the product over, and disclose the '
        + 'unproved rows in the handover.');
    }
    return { next: { attempts: attempts + 1 }, result: attempts + 1 };
  });
}

async function recordRoundOutcome(statePath, progressed) {
  return withRepairState(statePath, state => {
    const stalled = progressed ? 0 : Number(state?.stalledRounds ?? 0) + 1;
    return { next: { stalledRounds: stalled }, result: stalled };
  });
}

// 补丁里的命令要去的状态,机器到不了 —— 在 `extend` 之前问一遍。
//
// 判据是 forge 自己的 `unreachableCommandTargets`,和 `verify` 的 `contract-defects` 门跑的是
// 同一份代码、同一批句子,只是早一个阶段。早这一步的价值不是省一次 `verify`,是省一次
// **全量重建**:那道门在 `verify` 报出来时,`extend` 明确拒绝改一个已有字段的 `transitions`
// (`extend only adds, it never amends a declared field`),于是唯一的修法是 `redomain` ——
// app 移开、正在跑的 preview 被杀、fixtures 重放。
//
// 实测(2026-09-07,49 实体 / 11 角色的智慧医养交付):补丁里的 `confirm-payment` 把
// `Payment.status` 推向「已入账」,而那个字段一条 transition 都没有。`repair` 答 `compiled`,
// 紧随的 `verify` 由绿转红,`extend` 被拒,最后付了一次 redomain,而那一轮的净收益是
// needs-ai 13 进 13 出。
//
// 根因已在 `ai-repair.mjs` 的 `compactContract` 修掉(压缩过的切片不再裁掉 `transitions`,
// 模型现在看得见哪条边合法)。这里是第二道网:看得见仍然可以写错,而写错的代价不该是一次重建。
//
// 合并的层要和判据读的层对齐:`{ app: { entities[].fields[].transitions, actions, workflows } }`。
// 磁盘上那份是打补丁**之前**的契约,正是服务端此刻认的那一份。
function mergeById(base, patch, key) {
  const rows = new Map((base ?? []).map(row => [String(row?.[key] ?? ''), row]));
  for (const row of patch ?? []) rows.set(String(row?.[key] ?? ''), row);
  return [...rows.values()];
}

function mergeEntities(base, patch) {
  const rows = new Map((base ?? []).map(entity => [String(entity?.name ?? entity?.id ?? ''), entity]));
  for (const amended of patch ?? []) {
    const name = String(amended?.name ?? amended?.id ?? '');
    const existing = rows.get(name);
    if (!existing) { rows.set(name, amended); continue; }
    // 字段按名合并:补丁若真的给某个字段补了 `transitions`,那条边此刻就算数,判据不该报它。
    rows.set(name, { ...existing, fields: mergeById(existing.fields, amended.fields, 'name') });
  }
  return [...rows.values()];
}

// 解析不到 forge 或读不到契约时**不报**,而不是猜一个:这道网宁可漏,也不能凭一次 import
// 失败去拒绝一个本来正确的补丁。`derive-precheck` 的同名调用是同一个约定。
async function unreachableAfterPatch(appRoot, patch) {
  try {
    const definition = await readJson(path.join(appRoot, 'industry/final-app-definition.json'));
    const app = definition?.app;
    if (!app) return [];
    const merged = { app: {
      ...app,
      entities: mergeEntities(app.entities, patch?.entities),
      actions: mergeById(app.actions, patch?.actions, 'id'),
      workflows: mergeById(app.workflows, patch?.workflows, 'id'),
    } };
    const root = await forgeRoot();
    const module = await import(`file://${path.join(root, 'scripts/contract-defects.mjs')}`);
    const check = module?.unreachableCommandTargets;
    if (typeof check !== 'function') return [];
    return check(merged) ?? [];
  } catch {
    return [];
  }
}

// A response the validator refuses is not an answer: it carries no semantic content to
// compile, so it must not spend one of the two AI rounds. A measured laboratory run lost
// both of them to `unknown response key: attempts` and a hook offered for a requirement
// that did not want one -- neither reached a contract -- and its three unproved rows became
// permanently unrepairable over two JSON keys, with `judge --business` disqualified for the
// rest of the delivery. The shape budget is separate and wider, and still bounded, so a
// model cannot grind the validator into accepting something.
export async function reserveShapeAttempt(statePath) {
  return withRepairState(statePath, state => {
    const shape = Number(state?.shapeAttempts ?? 0);
    if (shape >= MAX_SHAPE_ATTEMPTS) {
      throw new Error(`semantic repair refused ${MAX_SHAPE_ATTEMPTS} malformed responses; `
        + "re-read the packet's own `responseSchema` before answering again");
    }
    return { next: { shapeAttempts: shape + 1 }, result: shape + 1 };
  });
}

export async function prepareSemanticRepair(root, {
  forge = runForge,
  render = renderApp,
} = {}) {
  const appRoot = resolveAppRoot(root);
  const [proof, definition, state] = await Promise.all([
    semanticProofReport(appRoot),
    readJson(path.join(appRoot, 'industry/final-app-definition.json')),
    readJson(path.join(appRoot, '.manus/ai-repair-state.json')),
  ]);
  if (!proof || !definition) {
    return { status: 'blocked', code: 'NOCODE_SEMANTIC_PROOF_UNAVAILABLE',
      detail: 'requirement coverage and final app definition are required before semantic repair' };
  }
  const deterministic = deterministicRepairs(proof.ledger, definition);
  let currentProof = proof;
  let currentDefinition = definition;
  let deterministicApplied = null;
  if (deterministic.requirementIds.length > 0) {
    const run = await forge(['extend', path.resolve(root), '--stdin'], {
      input: JSON.stringify({ views: deterministic.views, navigation: deterministic.navigation }),
    });
    const extended = parseForgeJson(run.stdout);
    if (run.code !== 0 || extended?.status !== 'ok') {
      return { status: 'blocked', code: 'NOCODE_DETERMINISTIC_REPAIR_COMPILE_FAILED',
        stderr: run.stderr?.slice(0, 4000), forge: extended ?? run.stdout?.slice(0, 4000) };
    }
    await render(appRoot);
    deterministicApplied = { ...deterministic, extended };
    await writeFile(path.join(appRoot, '.manus/semantic-deterministic-repair.json'),
      `${JSON.stringify(deterministicApplied, null, 2)}\n`, 'utf8');
    currentProof = await semanticProofReport(appRoot);
    currentDefinition = await readJson(path.join(appRoot, 'industry/final-app-definition.json'));
    if (!currentProof || !currentDefinition) {
      return { status: 'blocked', code: 'NOCODE_DETERMINISTIC_REPAIR_PROOF_UNAVAILABLE',
        detail: 'deterministic repair compiled but its refreshed semantic proof is unreadable' };
    }
  }
  // 请求原文一直在盘上(`derive` 的 `domainEcho` 读的也是它),所以带上作者写下的那一章
  // 不新增任何读盘成本。见 `lib/ai-repair.mjs` 上 `statedRules` 参数的注释。
  const { statedRules, classifyRules } = await import('./lib/stated-rules.mjs');
  const request = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8').catch(() => '');
  const packet = buildAiRepairRequest(
    currentProof.ledger, currentDefinition, Number(state?.attempts ?? 0),
    classifyRules(statedRules(request)),
  );
  const packetPath = path.join(appRoot, '.manus/ai-repair-request.json');
  await mkdir(path.dirname(packetPath), { recursive: true });
  await writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`, 'utf8');
  return { ...packet, packetPath, ...(deterministicApplied ? { deterministicApplied } : {}) };
}

export async function applySemanticRepair(root, response, {
  forge = runForge,
  render = renderApp,
} = {}) {
  const appRoot = resolveAppRoot(root);
  const packetPath = path.join(appRoot, '.manus/ai-repair-request.json');
  const packet = await readJson(packetPath);
  if (!packet || packet.status !== 'needs-ai') {
    return { status: 'blocked', code: 'NOCODE_AI_REPAIR_PACKET_MISSING',
      detail: 'run `nocode repair <root>` first to create the bounded repair packet' };
  }
  const statePath = path.join(appRoot, '.manus/ai-repair-state.json');
  // Shape first, and on its own budget: an AI round is spent by an answer, never by a
  // key name. Refusing here leaves `packet.attempts` in step with the state file, so the
  // corrected response goes straight back in without re-running `nocode repair <root>`.
  let validated;
  try {
    validated = validateAiRepairResponse(packet, response);
    // 形状预算,不是 AI 轮次:一条到不了目标状态的命令编译不出任何有用的东西,所以它和
    // 一个拼错的键同类 —— 不是一个答案。走这条路,纠正后的回复可以直接再交一次。
    const unreachable = await unreachableAfterPatch(appRoot, validated.contractPatch);
    if (unreachable.length > 0) {
      throw new Error(`AI_REPAIR_RESPONSE_INVALID: ${unreachable.join(' ')} `
        + '把这条边补进那个字段的 `transitions`,或者让命令指向机器已经到得了的状态。'
        + '不要指望之后再修:`extend` 拒绝改已有字段的 transitions,补丁一旦落地就只剩 '
        + '`redomain` 全量重建。');
    }
  } catch (error) {
    let spent;
    try {
      spent = await reserveShapeAttempt(statePath);
    } catch (exhausted) {
      exhausted.message = `${exhausted.message} -- last refusal: ${error.message}`;
      throw exhausted;
    }
    error.message = `${error.message} (malformed response ${spent}/${MAX_SHAPE_ATTEMPTS}; `
      + `the ${MAX_AI_ROUNDS} AI rounds are untouched -- resubmit the corrected response)`;
    throw error;
  }
  const attempts = await reserveAiRepairAttempt(statePath, packet.attempts);
  if (validated.hook) {
    const pendingPath = path.join(appRoot, '.manus/ai-hook-repair.json');
    await writeFile(pendingPath, `${JSON.stringify(validated, null, 2)}\n`, 'utf8');
    return {
      status: 'needs-agent-hook',
      pendingPath,
      detail: 'The current AI agent must add this hook and its refusal/success tests; arbitrary '
        + 'model text is never injected into server code by the CLI.',
    };
  }
  const patchText = JSON.stringify(validated.contractPatch);
  const run = await forge(['extend', path.resolve(root), '--stdin'], { input: patchText });
  const extended = parseForgeJson(run.stdout);
  if (run.code !== 0 || extended?.status !== 'ok') {
    // A patch that will not compile moved nothing, and without counting it here a model
    // could submit uncompilable patches forever: `attempts` climbs, the ceiling never does.
    const stalledRounds = await recordRoundOutcome(statePath, false);
    // 轮次已经记了账，盘上的 packet 却还写着上一个 `attempts`：下一份纠正后的回复一交就是
    // `stale repair packet attempt counter`，模型只能再跑一次 `nocode repair <root>` 重建
    // packet。实测（2026-09-07）正是这条路：EXTEND_INVALID → 纠正 → stale → 重建 → 再交。
    // packet 本身没变，只有计数器要跟上，这里替它写回去。
    await writeFile(packetPath, `${JSON.stringify({ ...packet, attempts }, null, 2)}\n`, 'utf8');
    return { status: 'blocked', code: 'NOCODE_AI_REPAIR_COMPILE_FAILED',
      progress: { progressed: false, stalledRounds },
      stderr: run.stderr?.slice(0, 4000), forge: extended ?? run.stdout?.slice(0, 4000),
      next: 'correct the patch and resubmit with `nocode repair <root> --stdin`; the packet on '
        + 'disk has been kept in step, so no rebuild is needed. An existing view is amended with '
        + '`{ id, actions }` only.' };
  }
  const rendered = await render(appRoot);
  await writeFile(path.join(appRoot, '.manus/ai-repair-response.json'),
    `${JSON.stringify(validated, null, 2)}\n`, 'utf8');
  const after = await semanticProofReport(appRoot);
  const remaining = (after?.ledger?.requirements ?? []).filter(row => row.state === 'needs-ai').length;
  const before = Number(packet.unresolvedTotal ?? packet.requirements?.length ?? 0);
  const progressed = before > 0 && remaining < before;
  const stalledRounds = await recordRoundOutcome(statePath, progressed);
  return {
    status: 'compiled', attempts, extended, rendered,
    progress: { before, remaining, progressed, stalledRounds },
    // 停下来也是一个结果,而且是停在这里的那个结果。
    //
    // 这两句原来都指向 `verify --browser`,而这个技能自己的 `references/semantic-repair.md`
    // 用整整一段论证过那是个陷阱:一次实测把 30 分钟命令时间里的 26 分钟花在四趟
    // `verify --browser` 上,`smoke` 和两个 `judge` 一次没跑,而它的账本在第一趟之前就已经
    // `proved 17/17`。所以停滞那一臂原来是在把读者推进那个陷阱。
    //
    // `semanticProof` 是报告,不是发布闸门 —— SKILL.md 的判据是 `verify` 与 `smoke` 绿,
    // 而 `verify` 只**报告**这个账本、不因它转红(实测:needs-ai 13 的同一份产物 `verify ok`)。
    // 于是一轮没推动任何一行的 repair,正确的下一步是离开这个分支、跑发布闸门、把剩下的行
    // 写进交付说明,而不是再找一条更贵的路去证明它。
    //
    // 实测(2026-09-07):`08:54:48 verify ok` 时产品已可交付,之后 20 分钟全花在这个
    // report-only 的信号上,净收益 needs-ai 13 进 13 出,代价是一次 redomain 与两次 smoke 超时。
    next: progressed
      ? 'Run `nocode repair <root>` again for the next batch. A batch that lowers the count is '
        + 'the branch working; leave it as soon as one does not.'
      : `${remaining} row(s) did not move. **Leave the repair branch here.** \`semanticProof\` is a `
        + 'report, not a release gate: release is `verify` and `smoke` green, and `verify` reports '
        + 'this ledger without failing on it. Run those two, hand the product over, and disclose '
        + 'the remaining rows in the handover. Do **not** reach for `verify --browser` to chase '
        + 'them — it costs ~6.5 minutes a pass and blocks on renderer-owned findings no contract '
        + 'patch can reach.',
  };
}
