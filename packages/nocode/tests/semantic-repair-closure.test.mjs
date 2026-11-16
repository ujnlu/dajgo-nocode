import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { scratchDir } from './paths.mjs';

import {
  MAX_SHAPE_ATTEMPTS, applySemanticRepair, prepareSemanticRepair, reserveAiRepairAttempt,
} from '../scripts/semantic-repair.mjs';
import { recordSemanticEvidence, semanticProofReport } from '../scripts/lib/semantic-proof.mjs';

test('two rounds that move nothing end the repair; submissions alone do not', async () => {
  const root = await scratchDir('nocode-repair-budget-');
  const statePath = path.join(root, 'state.json');
  // Batching a large product takes more than two submissions, so the counter that ends the
  // repair is stalled rounds -- not how many packets were answered.
  assert.equal(await reserveAiRepairAttempt(statePath, 0), 1);
  assert.equal(await reserveAiRepairAttempt(statePath, 1), 2);
  assert.equal(await reserveAiRepairAttempt(statePath, 2), 3, 'a third batch is allowed while progress holds');
  await writeFile(statePath, JSON.stringify({ schemaVersion: 1, attempts: 3, stalledRounds: 2 }));
  await assert.rejects(() => reserveAiRepairAttempt(statePath, 3), /no progress|two AI rounds/iu);
});

test('attempt reservation refuses stale packet counters instead of refunding a failed response', async () => {
  const root = await scratchDir('nocode-repair-stale-');
  const statePath = path.join(root, 'state.json');
  await writeFile(statePath, JSON.stringify({ schemaVersion: 1, attempts: 1 }));
  await assert.rejects(() => reserveAiRepairAttempt(statePath, 0), /stale repair packet/iu);
});

test('a deterministic repair is compiled and re-proved before any AI packet is returned', async () => {
  const root = await scratchDir('nocode-deterministic-repair-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/requirement-coverage.json'), JSON.stringify({ requirements: [{
    id: 'crud', source: 'user', text: '报价支持增删改查', contractKeys: ['entity:Quote'],
  }] }));
  const definition = { app: {
    entities: [{ name: 'Quote', label: '报价', fields: [{ name: 'title', type: 'text' }] }],
    views: [],
    roles: { roles: { sales: { entities: { Quote: {
      read: true, create: true, update: true, delete: true,
    } } } } },
  } };
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(definition));
  let rendered = 0;
  const result = await prepareSemanticRepair(root, {
    forge: async (_args, { input }) => {
      const patch = JSON.parse(input);
      definition.app.views.push(...patch.views);
      await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(definition));
      return { code: 0, stdout: JSON.stringify({ status: 'ok' }), stderr: '' };
    },
    render: async () => { rendered += 1; return { status: 'ok' }; },
  });
  assert.equal(rendered, 1);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.deterministicApplied.requirementIds, ['crud']);
  const receipt = JSON.parse(await readFile(
    path.join(root, '.manus/semantic-deterministic-repair.json'), 'utf8'));
  assert.equal(receipt.views[0].entity, 'Quote');
});

test('runtime receipts exist only after a passing test and are invalidated when that test changes', async () => {
  const root = await scratchDir('nocode-semantic-evidence-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'tests'), { recursive: true });
  const requirement = { id: 'guard', source: 'user', text: '只有余额为零才可交付',
    contractKeys: ['entity:Result', 'action:deliver'] };
  await writeFile(path.join(root, 'industry/requirement-coverage.json'),
    JSON.stringify({ requirements: [requirement] }));
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ app: {
    entities: [{ name: 'Result', fields: [{ name: 'balance', type: 'currency' }] }],
    actions: [{ id: 'deliver', entity: 'Result' }],
    rules: { validations: [{ entity: 'Result', action: 'deliver', effect: { refuse: 'record.balance !== 0' } }] },
  } }));
  const testFile = path.join(root, 'tests/guard.test.mjs');
  await writeFile(testFile, "import test from 'node:test'; test('guard', () => {});\n");
  await recordSemanticEvidence(root, {
    requirementId: 'guard', testFile: 'tests/guard.test.mjs',
    receipts: ['counterexample-refused', 'success-persisted'],
  }, { runTest: async () => ({ stdout: '', stderr: '' }) });
  assert.equal((await semanticProofReport(root)).ledger.requirements[0].state, 'proved');
  await writeFile(testFile, "import test from 'node:test'; test('changed', () => {});\n");
  assert.equal((await semanticProofReport(root)).ledger.requirements[0].state, 'needs-ai');
});

test('a failing executable test cannot write semantic evidence', async () => {
  const root = await scratchDir('nocode-semantic-evidence-fail-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'tests'), { recursive: true });
  await writeFile(path.join(root, 'industry/requirement-coverage.json'),
    JSON.stringify({ requirements: [{ id: 'r', source: 'user', text: '必须批准', contractKeys: [] }] }));
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ app: {} }));
  await writeFile(path.join(root, 'tests/r.test.mjs'), "throw new Error('fail');\n");
  await assert.rejects(() => recordSemanticEvidence(root, {
    requirementId: 'r', testFile: 'tests/r.test.mjs', receipts: ['success-persisted'],
  }, { runTest: async () => { throw new Error('test failed'); } }), /test failed/u);
  await assert.rejects(() => readFile(path.join(root, '.manus/semantic-evidence.json')),
    error => error?.code === 'ENOENT');
});

async function packetRoot(name, requirement) {
  const root = await scratchDir(name);
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await writeFile(path.join(root, '.manus/ai-repair-request.json'), JSON.stringify({
    schemaVersion: 1, status: 'needs-ai', attempts: 0,
    requirements: [{ id: 'r-1', contractKeys: ['entity:Quote'], ...requirement }],
    contract: { entities: [{ name: 'Quote' }] },
  }));
  return root;
}

const readState = async root =>
  JSON.parse(await readFile(path.join(root, '.manus/ai-repair-state.json'), 'utf8'));

// 命令要去的状态,机器到不了 —— 在 `extend` 之前拒,而不是等下一次 `verify`。
//
// 两臂只差目标状态一个字:`已入账` 有一条边到得了,`已退款` 没有。红臂正是一次实测里
// 真实发生的形状(2026-09-07,49 实体交付):补丁答 `compiled`,`verify` 由绿转红,
// `extend` 拒绝改已有字段的 transitions,最后付了一次 `redomain` 全量重建。
//
// 断言的是机制:拒绝走**形状**预算(`malformed response 1/4`),两轮 AI 一轮不动 —— 因为
// 一条到不了目标的命令编译不出任何东西,它不是一个答案。
async function paymentRoot(name) {
  const root = await scratchDir(name);
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ app: {
    entities: [{
      name: 'Payment', primaryField: 'paymentNo',
      fields: [
        { name: 'paymentNo', type: 'text', required: true },
        {
          name: 'status', type: 'status', required: true,
          options: [{ value: '待确认' }, { value: '已入账' }, { value: '已退款' }],
          transitions: [{ from: '待确认', to: '已入账', label: '确认收款入账' }],
        },
      ],
    }],
    views: [{ id: 'payment', type: 'EntityList', entity: 'Payment', actions: ['create'] }],
    actions: [], workflows: [], roles: { roles: {} },
  } }));
  await writeFile(path.join(root, '.manus/ai-repair-request.json'), JSON.stringify({
    schemaVersion: 1, status: 'needs-ai', attempts: 0,
    requirements: [{ id: 'r-1', contractKeys: ['entity:Payment'], requiresHook: false }],
    contract: { entities: [{ name: 'Payment' }] },
  }));
  return root;
}

const paymentPatch = to => ({
  requestIds: ['r-1'],
  contractPatch: {
    views: [{ id: 'payment', actions: ['confirm-payment'] }],
    actions: [{ id: 'confirm-payment', label: '确认收款', entity: 'Payment', type: 'run_workflow', workflowId: 'confirm-payment-flow' }],
    workflows: [{
      id: 'confirm-payment-flow', label: '确认收款', enabled: true,
      trigger: { type: 'record_command', entity: 'Payment', actionId: 'confirm-payment' },
      steps: [{ id: 'set-booked', type: 'set_state', field: 'status', to }],
    }],
  },
});

test('指向不可达状态的命令在 extend 之前被拒,且不消耗 AI 轮次', async () => {
  const root = await paymentRoot('nocode-repair-unreachable-');
  let reachedForge = false;
  await assert.rejects(
    () => applySemanticRepair(root, paymentPatch('已退款'), {
      forge: async () => { reachedForge = true; return { code: 0, stdout: '{"status":"ok"}', stderr: '' }; },
      render: async () => ({ status: 'ok' }),
    }),
    /已退款[\s\S]*malformed response 1\/4/u,
  );
  assert.equal(reachedForge, false, '补丁不该走到 forge extend —— 落地之后就只剩 redomain');
  const spent = await readState(root);
  assert.equal(Number(spent.attempts ?? 0), 0, '到不了目标的命令不是一个答案,不该烧掉一轮');
  assert.equal(spent.shapeAttempts, 1);
});

test('同一条命令指向机器到得了的状态时照常编译 —— 拦的是不可达,不是命令', async () => {
  const root = await paymentRoot('nocode-repair-reachable-');
  let reachedForge = false;
  const result = await applySemanticRepair(root, paymentPatch('已入账'), {
    forge: async () => { reachedForge = true; return { code: 0, stdout: '{"status":"ok"}', stderr: '' }; },
    render: async () => ({ status: 'ok' }),
  });
  assert.ok(reachedForge, '`待确认 → 已入账` 是声明过的边,这条补丁该编译');
  assert.equal(result.status, 'compiled');
});

test('a malformed response spends the shape budget and leaves both AI rounds intact', async () => {
  const root = await packetRoot('nocode-repair-shape-', { requiresHook: false });

  // The exact pair that ended a delivered laboratory run: an invented top-level key, then
  // a hook offered for a requirement whose packet row says `requiresHook: false`. Neither
  // carries a contract change, so neither is an AI round.
  await assert.rejects(() => applySemanticRepair(root, { requestIds: ['r-1'], attempts: 1 }),
    /unknown response key: attempts[\s\S]*malformed response 1\/4/u);
  await assert.rejects(
    () => applySemanticRepair(root, {
      requestIds: ['r-1'], hook: { target: 'beforeCreate', source: 'x' },
    }),
    /hook is not allowed for r-1[\s\S]*malformed response 2\/4/u);

  const spent = await readState(root);
  assert.equal(Number(spent.attempts ?? 0), 0, 'a refused shape must not spend an AI round');
  assert.equal(spent.shapeAttempts, 2);

  // And the packet is still in step, so the corrected answer goes straight back in --
  // no `stale repair packet attempt counter`, no second `nocode repair <root>` round trip.
  let compiled = false;
  // 一个**真的加了东西**的补丁。这里原本送的是 `contractPatch: {}` —— 空补丁如今在形状那一关
  // 就被拒（它带着 `{}` 走到 `forge extend`，回来 `nothing to add`，而调用方把那记成一次用掉
  // 的 AI 轮次）。这条断言要的是「包还对得上，改好的答案能直接送回去」，那件事没变，变的只是
  // 占位载荷得是一份合法答案。
  const result = await applySemanticRepair(root, {
    requestIds: ['r-1'],
    contractPatch: { views: [{ id: 'quote-list', type: 'EntityList', entity: 'Quote' }] },
  }, {
    forge: async () => {
      compiled = true;
      return { code: 0, stdout: JSON.stringify({ status: 'ok' }), stderr: '' };
    },
    render: async () => ({ status: 'ok' }),
  });
  assert.equal(result.status, 'compiled');
  assert.equal(result.attempts, 1);
  assert.ok(compiled, 'the corrected response must reach forge extend');
  assert.equal((await readState(root)).shapeAttempts, 2, 'a valid answer spends no shape budget');
});

test('the shape budget is bounded so a model cannot grind the validator into accepting one', async () => {
  const root = await packetRoot('nocode-repair-shape-cap-', { requiresHook: false });
  for (let attempt = 1; attempt <= MAX_SHAPE_ATTEMPTS; attempt++) {
    await assert.rejects(() => applySemanticRepair(root, { requestIds: ['r-1'], nope: attempt }),
      new RegExp(`malformed response ${attempt}/${MAX_SHAPE_ATTEMPTS}`, 'u'));
  }
  await assert.rejects(() => applySemanticRepair(root, { requestIds: ['r-1'], nope: 5 }),
    /refused 4 malformed responses[\s\S]*last refusal: .*unknown response key/u);
  assert.equal(Number((await readState(root)).attempts ?? 0), 0);
});

test('a patch forge refuses leaves the packet in step, so the corrected one goes straight back in', async () => {
  // 实测(2026-09-07):EXTEND_INVALID 之后纠正再交,得到的是 `stale repair packet attempt
  // counter`,只能再跑一次 `nocode repair <root>` 重建 packet —— 轮次记了账而 packet 没跟上。
  const root = await paymentRoot('nocode-repair-compile-failed-');
  const refused = await applySemanticRepair(root, paymentPatch('已入账'), {
    forge: async () => ({ code: 1, stdout: '', stderr: 'EXTEND_INVALID: view payment already exists — pass { id, actions }' }),
    render: async () => ({ status: 'ok' }),
  });
  assert.equal(refused.status, 'blocked');
  assert.equal(refused.code, 'NOCODE_AI_REPAIR_COMPILE_FAILED');
  assert.match(refused.next, /resubmit/u);
  const packet = JSON.parse(await readFile(path.join(root, '.manus/ai-repair-request.json'), 'utf8'));
  const state = await readState(root);
  assert.equal(packet.attempts, state.attempts, 'the packet on disk carries the reserved round');
  const compiled = await applySemanticRepair(root, paymentPatch('已入账'), {
    forge: async () => ({ code: 0, stdout: '{"status":"ok"}', stderr: '' }),
    render: async () => ({ status: 'ok' }),
  });
  assert.equal(compiled.status, 'compiled', 'no rebuild of the packet is needed between the two');
});
