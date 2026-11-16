import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAiRepairRequest, validateAiRepairResponse } from '../scripts/lib/ai-repair.mjs';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

// 一族 needs-ai 行在 AI 修复轮里**没有可用的答案形状**,而它们从前照样占着 packet 的位置。
//
// `semantic-proof` 给它们的 reason 是 `request prose has no contract mapping` —— 请求的非功能
// 那一半(交付形态、响应式、视觉风格、后台布局),没有契约键能表达。下面第一条用测试把
// 「答不了」证出来,而不是断言它:同一个 packet 交任何一个补丁,都会被 `unrelated entity` 拒掉。
const ledger = rows => ({ requirements: rows });

const styleRow = {
  id: 'r-style', state: 'needs-ai', family: 'completeness', contractKeys: [], receiptOnly: true,
  text: '视觉风格要求优雅、现代、直觉、快速', reason: 'request prose has no contract mapping',
};
const keyedRow = {
  id: 'r-photos', state: 'needs-ai', family: 'completeness',
  contractKeys: ['entity:Photo', 'view:admin-photos'],
  text: '照片管理：多图上传、灯箱浏览、删除', reason: 'contract keys are missing: navigation:admin-photos',
};
const definition = {
  app: {
    entities: [{ name: 'Photo', primaryField: 'caption', fields: [{ name: 'caption', type: 'text' }] }],
    views: [{ id: 'admin-photos', type: 'EntityList', entity: 'Photo', actions: ['delete'] }],
    actions: [], workflows: [], roles: {},
  },
};

test('a row with no contract key has no answer shape at all — proved, not assumed', () => {
  // packet 只装这一行时,相关切片是空的,于是**每一个** contractPatch 都被拒。
  const packet = { contract: { entities: [], views: [], actions: [] }, requirements: [
    { id: 'r-style', contractKeys: [], requiresHook: false },
  ] };
  assert.throws(
    () => validateAiRepairResponse(packet, {
      requestIds: ['r-style'],
      contractPatch: { views: [{ id: 'style', type: 'EntityList', entity: 'Photo' }] },
    }),
    /unrelated entity/u,
    'contractPatch is closed for it',
  );
  assert.throws(
    () => validateAiRepairResponse(packet, {
      requestIds: ['r-style'],
      hook: { target: 'beforeCreate', source: 'x' },
      cases: [{ kind: 'refusal', requestId: 'r-style' }, { kind: 'success', requestId: 'r-style' }],
    }),
    /requiresHook/u,
    'and so is the hook path',
  );
});

test('the packet leaves those rows out and routes them at the receipt path', () => {
  const packet = buildAiRepairRequest(ledger([styleRow, keyedRow]), definition, 0);
  assert.equal(packet.status, 'needs-ai');
  assert.deepEqual(packet.requirements.map(row => row.id), ['r-photos'],
    'only the row an answer can be written for');
  assert.deepEqual(packet.receiptOnly.rows.map(row => row.id), ['r-style']);
  assert.match(packet.receiptOnly.decide, /nocode evidence/u, 'and it names the path that does work');
  assert.equal(packet.unresolvedTotal, 2,
    'left out of the packet is not counted as repaired — progress is still measured over both');
});

// The state that used to spend a whole AI round on nothing: every unresolved row is this kind.
test('a ledger of only unanswerable rows spends no round, and does not read as clean', () => {
  const packet = buildAiRepairRequest(ledger([styleRow]), definition, 0);
  assert.equal(packet.status, 'ok');
  assert.deepEqual(packet.requirements, []);
  assert.equal(packet.unresolvedTotal, 1, '`ok` here means "no AI round to spend", not "nothing left"');
  assert.match(packet.receiptOnly.why, /no answer shape|no `contractPatch`|answer shape/u);
});

test('an ordinary ledger is unchanged by the partition', () => {
  const packet = buildAiRepairRequest(ledger([keyedRow]), definition, 0);
  assert.equal(packet.status, 'needs-ai');
  assert.deepEqual(packet.requirements.map(row => row.id), ['r-photos']);
  assert.equal(packet.receiptOnly, undefined, 'no block where there is nothing to say');
});

// 两端一起钉:上面的用例自己往行里塞 `receiptOnly`,只证明了 packet 这一端会读它。写标记的
// 是 `semantic-proof`,漏了那一端,这整条路由在真实产物上一次都不会触发。
test('the ledger is the end that writes the flag', () => {
  const built = buildSemanticProofLedger([{
    id: 'r-style', source: 'user',
    // 换过一次例句。原句是「视觉风格要求优雅、现代、直觉、快速、令人愉悦」——那是**界面
    // 口味**,2026-09-09 起由 `describesPresentationOnly` 判成 `proved`(交付形态与风格不是
    // 一条可执行的业务需求),所以它不再是这一族的样本。这条测试要钉的机制没变:一条**确实
    // 没有契约落点**的散文,状态是 needs-ai、`receiptOnly` 为真、且买不到一轮 AI。
    text: '上线前需要完成一次内部安全评审',
    contractKeys: [],
  }], definition, {});
  const row = built.requirements[0];
  assert.equal(row.state, 'needs-ai');
  assert.equal(row.reason, 'request prose has no contract mapping');
  assert.equal(row.receiptOnly, true, 'the packet reads this key; nothing else writes it');
  assert.deepEqual(
    buildAiRepairRequest({ requirements: built.requirements }, definition, 0).requirements, [],
    'and end to end, a real ledger row of this kind buys no AI round',
  );
});

// 第二族:契约已经有可执行的一半,缺的只是运行时收据 —— 补丁改不出收据。
test('rows that lack only a runtime receipt are routed at the receipt path, not spent on an AI round', async () => {
  const { evidenceOnlyReason } = await import('../scripts/lib/ai-repair.mjs');
  const invariantRow = {
    id: 'r-invariant', state: 'needs-ai', family: 'invariant', contractKeys: ['entity:Photo', 'view:admin-photos'],
    text: '照片状态草稿→已发布→已下架', reason: 'executable invariant is missing refusal or success evidence',
  };
  const workflowRow = {
    id: 'r-workflow', state: 'needs-ai', family: 'workflow', contractKeys: ['entity:Photo'],
    text: '管理员可上传照片', reason: 'workflow prose is not backed by an executable action outcome: Photo.create',
  };
  const authRow = {
    id: 'r-auth', state: 'needs-ai', family: 'authorization', contractKeys: ['entity:Photo', 'role:admin'],
    text: '只有管理员可删除', reason: 'authorization declaration lacks allow/deny projection evidence',
  };
  for (const row of [invariantRow, workflowRow, authRow]) assert.ok(evidenceOnlyReason(row.reason), row.reason);
  assert.equal(evidenceOnlyReason(keyedRow.reason), false);
  const packet = buildAiRepairRequest(ledger([invariantRow, workflowRow, authRow, keyedRow]), definition, 0);
  assert.equal(packet.status, 'needs-ai');
  assert.deepEqual(packet.requirements.map(row => row.id), ['r-photos']);
  assert.deepEqual(packet.receiptOnly.rows.map(row => row.id).sort(), ['r-auth', 'r-invariant', 'r-workflow']);
  assert.match(packet.receiptOnly.why, /runtime receipt/u);
  assert.equal(packet.unresolvedTotal, 4);
  // 一份只有这类行的账本:不烧轮次,也不读成干净。
  const only = buildAiRepairRequest(ledger([invariantRow, workflowRow, authRow]), definition, 0);
  assert.equal(only.status, 'ok');
  assert.deepEqual(only.requirements, []);
  assert.equal(only.unresolvedTotal, 3);
});
