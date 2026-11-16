// `judge --business` 的头号 disqualify 理由，必须说出「哪几条」和「往哪走」。
//
// 实测那一份：49 实体的养老台账，`{"verdict":"disqualified","findings":[{"rule":
// "requestSemanticRepairNeeded","severity":"blocker","summary":"8 request-owned
// requirement(s) still need semantic repair","needsAi":8}]}` —— 一个数字，没有名单、
// 没有理由、没有下一步。同一份输出里 `unscored` 却用一整段解释了一族**不是问题**的列。
//
// 分流是读者自己推不出来的那一半：一部分行缺的是契约（`nocode repair` 的活），另一部分
// 缺的是运行时回执（只有 `nocode evidence` 能落，模型回合再多也落不出来）。理由串一直
// 写着是哪一类，只是没人读它。
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreBusiness } from '../scripts/lib/business-score.mjs';

const verdict = () => ({
  status: 'ok',
  results: [
    { gate: 'typecheck', status: 'pass' },
    { gate: 'build', status: 'pass' },
    { gate: 'surface-kind', status: 'pass', detail: '请求没有点名任何页面形态' },
    { gate: 'fixtures', status: 'pass', notes: [] },
  ],
});

// 两行契约缺口 + 两行回执缺口，外加一行已证明的（它不能出现在名单里）。
const ROWS = [
  { id: 'r-1', text: '护士只能看到自己负责楼层的长者档案', proofState: 'needs-ai',
    proofFamily: 'authorization',
    proofReason: 'authorization declaration lacks allow/deny projection evidence' },
  { id: 'r-2', text: '转院单提交后不可再修改床位', proofState: 'needs-ai',
    proofFamily: 'invariant',
    proofReason: 'executable invariant is missing refusal or success evidence' },
  { id: 'r-3', text: '支持导出月度护理报表', proofState: 'needs-ai',
    proofFamily: 'capability', proofReason: 'request prose has no contract mapping' },
  { id: 'r-4', text: '离院申请要走三级审批', proofState: 'needs-ai',
    proofFamily: 'workflow', proofReason: 'contract keys are missing: workflow:leave-approval' },
  { id: 'r-5', text: '首页显示在住人数', proofState: 'proved', proofFamily: 'capability',
    proofReason: 'compiled capability has runtime evidence' },
];

const blocker = result =>
  result.findings.find(finding => finding.rule === 'requestSemanticRepairNeeded');

test('blocker 点名那几条需求，并按家族计数', () => {
  const result = scoreBusiness(verdict(),
    { semanticProof: { proved: 1, repairable: 0, needsAi: 4, blocked: 0 }, requirementRows: ROWS });
  const finding = blocker(result);
  assert.ok(finding, '这条 blocker 必须还在');
  assert.equal(finding.needsAi, 4);
  assert.deepEqual(finding.unproven.map(row => row.id), ['r-1', 'r-2', 'r-3', 'r-4'],
    '已证明的那一行不能混进名单');
  assert.deepEqual(finding.byFamily,
    { authorization: 1, invariant: 1, capability: 1, workflow: 1 });
  assert.equal(result.verdict, 'disqualified');
});

test('缺契约的和缺回执的分开说，因为它们的下一步不是同一条命令', () => {
  const finding = blocker(scoreBusiness(verdict(),
    { semanticProof: { needsAi: 4 }, requirementRows: ROWS }));
  assert.match(finding.decide, /2 row\(s\) have no contract to point at/u);
  assert.match(finding.decide, /nocode repair <root> --stdin/u);
  assert.match(finding.decide, /2 row\(s\) are waiting on a runtime receipt/u);
  assert.match(finding.decide, /nocode evidence/u);
  assert.match(finding.decide, /AI output is never evidence/u,
    '花一轮模型去修回执缺口，是买来就扔掉的一轮');
  assert.match(finding.decide, /semantic-proof\.json/u, '完整名单在哪要说出来');
});

test('全是回执缺口时不提 repair，全是契约缺口时不提 evidence', () => {
  const receiptsOnly = blocker(scoreBusiness(verdict(),
    { semanticProof: { needsAi: 2 }, requirementRows: ROWS.slice(0, 2) }));
  assert.doesNotMatch(receiptsOnly.decide, /nocode repair/u);
  assert.match(receiptsOnly.decide, /nocode evidence/u);

  const contractOnly = blocker(scoreBusiness(verdict(),
    { semanticProof: { needsAi: 2 }, requirementRows: ROWS.slice(2, 4) }));
  assert.match(contractOnly.decide, /nocode repair/u);
  assert.doesNotMatch(contractOnly.decide, /nocode evidence/u);
});

test('拿不到行时 blocker 退回原样，而不是报一份空名单', () => {
  const finding = blocker(scoreBusiness(verdict(), { semanticProof: { needsAi: 8 } }));
  assert.equal(finding.needsAi, 8);
  assert.equal(finding.unproven, undefined);
  assert.equal(finding.decide, undefined);
});

// 需求原文可以很长，而工具结果是常驻上下文的：名单是给人认出「是哪一条」用的，
// 全文在 `nocode repair` 写的那个 packet 里。
test('名单里的原文是截断的，不是把整份请求贴回来', () => {
  const long = '啊'.repeat(400);
  const finding = blocker(scoreBusiness(verdict(), {
    semanticProof: { needsAi: 1 },
    requirementRows: [{ id: 'r-9', text: long, proofState: 'needs-ai',
      proofFamily: 'capability', proofReason: 'request prose has no contract mapping' }],
  }));
  assert.equal(finding.unproven[0].text.length, 140);
});
