// 「收据就在那里，判据在读到它之前就 return 了」。
//
// R9 复评在**运行期数据**里抓到的硬证据（`.manus/semantic-proof.json`）：
//
//   prompt-e3c10321fe38 | invariant | needs-ai | reason: business sentence has no executable invariant
//       evidence keys: ['structural','runtime'] | runtime: ['counterexample-refused','success-persisted']
//   prompt-5e031fdc86cf | invariant | needs-ai | reason: business sentence has no executable invariant
//       evidence keys: ['structural','runtime'] | runtime: ['counterexample-refused','success-persisted','atomic']
//
// 同一条记录上，`runtime` 里躺着两条收据（拒绝反例 + 成功落库），`reason` 却写着
// 「这句业务话没有可执行的不变量」。收据没丢，是判定函数**算出来之后不看**：
//
//   if (family === 'invariant') {
//     const hasRefusal = receipts.includes('counterexample-refused');   // 算了
//     const hasSuccess = receipts.includes('success-persisted');        // 算了
//     if (executable.length === 0) return result('needs-ai', '…no executable invariant');
//     return hasRefusal && hasSuccess ? …                               // 永不到达
//   }
//
// 而 `executable` 只数契约 `rules[]` 里的**声明式**规则（`effect.refuse` / `unique` /
// `set` / `transition` …）。一个把不变量写在 `server/manus-domain/business-rules.ts` 钩子里
// 的产品，契约 `rules` 是 null ⇒ `executable` 恒为 0 ⇒ 恒命中那条 early return。
// 于是死锁闭合：`repair` 说「写 TS 钩子」→ 钩子写了、测试 8/8 绿、收据也绑上了 →
// 判定函数只认契约 `rules[]` → 永远 needs-ai → `judge --business` 判 disqualified。
//
// 正确写法就在同一个文件里隔 14 行 —— `workflow` 家族用的是
// `executable.length > 0 || receipts.includes('success-persisted')`。
// 这不是「不知道该怎么写」，是同一文件里两个家族写法不一致。
//
// 下面三条：前两条钉住「收据真存在就认」（invariant + transaction 两支），
// 第三条是守门测试，钉住「真的没收据时仍然报 needsAi」——修法不许把阀门调松。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildSemanticProofLedger, requirementScopeDigest, semanticEvidenceIdentity,
  semanticProofSummary,
} from '../scripts/lib/semantic-proof.mjs';

// 一份**没有声明式 rules** 的契约 —— 不变量写在 business-rules.ts 的钩子里，
// 契约侧 `rules` 就是 null。这正是 R9 那个产品的形状。
function hookOnlyDefinition() {
  return {
    app: {
      locale: 'zh-CN',
      entities: [
        {
          name: 'DepartmentBudget',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'budgetAmount', type: 'decimal' },
            { name: 'actualSpend', type: 'decimal' },
          ],
        },
        {
          name: 'ContractRecord',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'counterparty', type: 'string' },
            { name: 'amount', type: 'decimal' },
          ],
        },
      ],
      views: [
        { id: 'budget-variance', kind: 'List', entity: 'DepartmentBudget', actions: ['create', 'update', 'delete'] },
        { id: 'contract-list', kind: 'List', entity: 'ContractRecord', actions: ['create', 'update', 'delete'] },
      ],
      // 判据要读的那个 `rules[]` 不存在 —— 规则在服务端钩子里。
      rules: null,
      roles: { admin: { access: '*' } },
    },
  };
}

const invariantRequirement = {
  id: 'prompt-invariant-hook',
  source: 'user',
  text: '同一部门同一月份的预算记录必须唯一，重复录入必须拒绝',
  contractKeys: ['entity:DepartmentBudget', 'view:budget-variance'],
};

const transactionRequirement = {
  id: 'prompt-transaction-hook',
  source: 'user',
  text: '合同归档与版本落库必须在同一事务里完成，任一步失败要整体回滚',
  contractKeys: ['entity:ContractRecord', 'view:contract-list'],
};

const requirements = [invariantRequirement, transactionRequirement];

// 收据账本：两条需求各自跑过自己的测试并绑上了收据。`scopes` 用写入端同一个函数造，
// 否则 `boundEvidence` 会先按「过期」把它作废，测的就不是本条缺陷了。
function ledgerFor(definition, runtime) {
  return buildSemanticProofLedger(requirements, definition, {
    schemaVersion: 2,
    ...semanticEvidenceIdentity(requirements, definition),
    runtime,
    scopes: Object.fromEntries(requirements.map(requirement =>
      [requirement.id, requirementScopeDigest(requirement, definition)])),
  });
}

test('invariant：契约没有声明式 rules，但收据上拒绝与成功两条都在 —— 不许报「没有可执行的不变量」', () => {
  const definition = hookOnlyDefinition();
  const ledger = ledgerFor(definition, {
    'prompt-invariant-hook': ['counterexample-refused', 'success-persisted'],
    'prompt-transaction-hook': ['counterexample-refused', 'success-persisted', 'atomic'],
  });
  const row = ledger.requirements.find(item => item.id === 'prompt-invariant-hook');

  assert.equal(row.family, 'invariant', `前提不成立：这句话要被判成 invariant，拿到 ${row.family}`);
  // 前提复核：收据确实在这一行上（R9 的证据就是「evidence 在、reason 说不在」）。
  assert.deepEqual([...row.evidence.runtime].sort(),
    ['counterexample-refused', 'success-persisted'],
    '前提不成立：这一行本来就该带着两条收据');

  assert.doesNotMatch(row.reason, /has no executable invariant/u,
    `收据就在同一行的 evidence.runtime 里，判词却说没有可执行的不变量：${JSON.stringify(row.evidence.runtime)}`);
  assert.equal(row.state, 'proved',
    `拒绝反例 + 成功落库两条收据都在，应当 proved，拿到 ${row.state}：${row.reason}`);
  assert.notEqual(row.requiresHook, true,
    'requiresHook 会让 repair 再去要一遍已经写好的钩子 —— 这就是那个死锁');
});

test('transaction：契约没有声明式 rules，但 atomic 收据在 —— 同样不许当作没写钩子', () => {
  const definition = hookOnlyDefinition();
  const ledger = ledgerFor(definition, {
    'prompt-invariant-hook': ['counterexample-refused', 'success-persisted'],
    'prompt-transaction-hook': ['counterexample-refused', 'success-persisted', 'atomic'],
  });
  const row = ledger.requirements.find(item => item.id === 'prompt-transaction-hook');

  assert.equal(row.family, 'transaction', `前提不成立：这句话要被判成 transaction，拿到 ${row.family}`);
  assert.ok(row.evidence.runtime.includes('atomic'), '前提不成立：这一行本来就该带 atomic 收据');
  assert.equal(row.state, 'proved',
    `原子性收据在，应当 proved，拿到 ${row.state}：${row.reason}`);

  assert.equal(semanticProofSummary(ledger).needsAi, 0,
    '两条需求的收据都在，不该有任何 needsAi —— 这就是 R9 实测的 needsAi=4 那条虚高');
});

// 守门测试：阀门不许调松。
//
// 上面两条是「收据真存在就认」；这一条是「没收据就是没收据」。同一份契约、同一批需求，
// 唯一的差别是账本里没有这两条需求的收据 —— 那时判据必须继续拦，而且拦的话要说清缺什么。
test('守门：真的没有收据时，invariant 与 transaction 仍然必须报 needsAi', () => {
  const definition = hookOnlyDefinition();
  const ledger = ledgerFor(definition, {});

  for (const requirement of requirements) {
    const row = ledger.requirements.find(item => item.id === requirement.id);
    assert.deepEqual(row.evidence.runtime, [], '前提不成立：这一行本来就不该有收据');
    assert.equal(row.state, 'needs-ai',
      `没有任何运行期收据的 ${row.family} 必须继续被拦住，拿到 ${row.state}：${row.reason}`);
    assert.equal(row.requiresHook, true,
      '没收据的时候才该要求作者去写可执行的钩子');
  }

  assert.equal(semanticProofSummary(ledger).needsAi, 2,
    '没收据的两条都要算进 needsAi —— 修法不许为了让判据过关而放行未实现');
});

// 半张收据也不算。invariant 要「拒绝反例」和「成功落库」两面都在，
// 只写了 happy path 的测试不能把一条不变量证成立。
test('守门：invariant 只有一半收据（缺拒绝反例）仍然报 needsAi', () => {
  const definition = hookOnlyDefinition();
  const ledger = ledgerFor(definition, {
    'prompt-invariant-hook': ['success-persisted'],
    'prompt-transaction-hook': ['success-persisted'],
  });

  const invariant = ledger.requirements.find(item => item.id === 'prompt-invariant-hook');
  assert.equal(invariant.state, 'needs-ai',
    `只有成功落库、没有拒绝反例，不算证明了不变量，拿到 ${invariant.state}：${invariant.reason}`);

  // transaction 缺的是 atomic：一条「同一事务」的需求，没有原子性收据就是没证。
  const transaction = ledger.requirements.find(item => item.id === 'prompt-transaction-hook');
  assert.equal(transaction.state, 'needs-ai',
    `没有 atomic 收据的事务需求必须继续被拦，拿到 ${transaction.state}：${transaction.reason}`);
});

// ---------------------------------------------------------------------------
// 第二件事：redomain 把整个收据账本丢掉 —— 这条测试**记录诊断**，不断言修复。
//
// 上一轮把「redomain 静默作废收据」改成了按需求级别绑定（`boundEvidence` + `scopes`），
// 而复评实测 redomain 仍然把整个账本丢掉、只留归档。我在 /tmp 下拿真函数复现了原因：
//
//   restartCost({movedTo: archive}, {appRoot})
//     → authoredTestsRestored.files = ['tests/requirement-proof.test.mjs']   ← 测试回来了
//     → generated-app/.manus/semantic-evidence.json                MISSING   ← 账本没回来
//     → generated-app.interrupted-1/.manus/semantic-evidence.json  PRESENT   ← 只在归档里
//     → 回执里没有任何一个键提到 evidence
//
// 所以上一轮那个修复**只改了读的那一侧**：`boundEvidence` 学会了按需求作废，但它根本没被
// 调用到 —— `.manus/semantic-evidence.json` 在归档改名的那一刻就不在新 app 里了，
// `semanticProofReport` 读到 null，`buildSemanticProofLedger` 收到 `{}`。
// 恢复端 `restart-artifacts.mjs` 的 `restoreTestArtifacts` 明确跳过点开头的目录
// （`if (name.startsWith('.')) continue`），并在 `why` 里写明「no runtime state or receipts
// were carried」—— 收据不被搬运是那个函数写定的意图，不是漏网。
//
// 后果与本 lane 的主缺陷**同一句错误文案**：下面这条断言把它钉住 —— 账本没了的时候，
// 判据给的是 needs-ai + 「没有可执行的不变量」，而且 `staleEvidence` 标记是 false，
// 也就是连「收据过期了，重跑 evidence」这句都没说。使用者看到的还是「你没写测试」。
//
// 修复点在 `scripts/lib/restart-artifacts.mjs` / `scripts/scaffold.mjs`（把收据账本按需求
// 级别带回来，或至少在回执里点名它已作废、要重跑 `nocode evidence`），两个文件都不在本
// lane 的文件清单内，所以这里只钉住现状，避免下一轮再次误判「已修」。
test('诊断留痕：账本整份丢失时，判据给的是和主缺陷同一句错误文案，且不说自己过期了', () => {
  const definition = hookOnlyDefinition();
  // redomain 之后 `semanticProofReport` 读到的就是这个：文件不在，evidence 是空对象。
  const ledger = buildSemanticProofLedger(requirements, definition, {});
  const row = ledger.requirements.find(item => item.id === 'prompt-invariant-hook');

  assert.equal(row.state, 'needs-ai');
  // 这两条是**现状记录**：账本丢了，判词却和「从来没写过测试」共用同一句话，
  // 而且没有 staleEvidence 标记去告诉使用者该重跑 evidence。
  assert.match(row.reason, /has no executable invariant/u,
    '如果这条开始失败，说明账本丢失已经能被区分出来了 —— 那是好事，更新这条诊断');
  assert.notEqual(row.staleEvidence, true,
    '如果 staleEvidence 变成 true，说明恢复/告知的那一侧被接上了 —— 更新这条诊断');
});
