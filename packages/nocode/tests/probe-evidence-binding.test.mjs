// A probe row is the same ledger row with a different witness — so it has to be bound the
// same way, and it has to die the same way.
//
// The failure this pins is the one a shortcut would produce: receipts written by a probe
// that outlive the contract they were observed against, turning `disqualified` into a green
// that nothing checked. `boundEvidence` already drops a row whose own contract projection
// moved; these tests prove a probe row goes through that same door rather than around it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';

import { scratchDir } from './paths.mjs';
import { recordProbeEvidence, recordSemanticEvidenceBatch, semanticProofReport } from '../scripts/lib/semantic-proof.mjs';

function definitionWith({ ticketFieldType = 'string' } = {}) {
  return {
    app: {
      locale: 'en-US',
      entities: [
        {
          name: 'Ticket',
          primaryField: 'code',
          fields: [
            { name: 'code', type: 'string' },
            { name: 'plate', type: ticketFieldType },
          ],
        },
        { name: 'Audit', primaryField: 'id', fields: [{ name: 'id', type: 'string' }] },
      ],
      views: [
        { id: 'TicketList', kind: 'List', entity: 'Ticket', actions: ['create', 'update'] },
        { id: 'AuditList', kind: 'List', entity: 'Audit' },
      ],
      roles: {
        defaultRole: 'agent',
        roles: {
          admin: { label: 'Admin', entities: { Ticket: { read: true, update: true }, Audit: { read: true } } },
          agent: { label: 'Agent', entities: { Ticket: { read: true } } },
          guest: { label: 'Guest', entities: {} },
        },
      },
    },
  };
}

const requirements = [
  // 中文措辞是刻意的：`FAMILY_PATTERNS` 的 authorization 一行目前只认中文词
  // （`授权|权限|仅管理员|读取权限|脱敏|字段级|无权|readFields`），英文同义句会落回
  // `completeness` 并被「结构键都编译了」直接判 proved。用英文写这条 fixture，测的就不是
  // 授权家族了 —— 这一点本身是个待修的缺口，记在 `docs/verification/justice-loop`。
  { id: 'prompt-door', text: '工单的读取权限仅管理员和坐席拥有，其他角色无权读取', source: 'user', contractKeys: ['entity:Ticket', 'role:admin'] },
  { id: 'prompt-audit', text: '审计日志的读取权限授权给管理员', source: 'user', contractKeys: ['entity:Audit', 'role:admin'] },
];

async function appRootWith(definition) {
  const root = await scratchDir('nocode-probe-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await writeFile(path.join(root, 'industry/requirement-coverage.json'),
    JSON.stringify({ schemaVersion: 1, requirements }), 'utf8');
  await writeFile(path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify(definition), 'utf8');
  await writeFile(path.join(root, '.manus/capability-plan.json'), JSON.stringify({}), 'utf8');
  return root;
}

const evidenceOf = async root =>
  JSON.parse(await readFile(path.join(root, '.manus/semantic-evidence.json'), 'utf8'));

test('a probe row is written with the same identity, scope and receipt vocabulary as a test row', async () => {
  const root = await appRootWith(definitionWith());
  const written = await recordProbeEvidence(root, [
    { requirementId: 'prompt-door', receipts: ['allowed', 'denied'] },
  ], { url: 'http://127.0.0.1:5173' });

  assert.equal(written.requirementsBound, 1);
  const stored = await evidenceOf(root);
  assert.equal(stored.schemaVersion, 2);
  assert.deepEqual(stored.runtime['prompt-door'], ['allowed', 'denied']);
  assert.equal(stored.probes['prompt-door'].url, 'http://127.0.0.1:5173');
  assert.equal(stored.probes['prompt-door'].appRoot, path.resolve(root));
  assert.equal(typeof stored.scopes['prompt-door'], 'string');
  // No test file was claimed for a row no test produced.
  assert.equal(stored.tests['prompt-door'], undefined);
});

test('a receipt outside the closed vocabulary is refused, not written', async () => {
  const root = await appRootWith(definitionWith());
  const written = await recordProbeEvidence(root, [
    { requirementId: 'prompt-door', receipts: ['probably-fine', 'looks-ok'] },
  ], { url: 'http://local' });
  assert.equal(written.requirementsBound, 0);
  assert.equal(written.evidencePath, null);
});

test('a receipt for a requirement this app does not have is refused', async () => {
  const root = await appRootWith(definitionWith());
  const written = await recordProbeEvidence(root, [
    { requirementId: 'prompt-invented', receipts: ['allowed', 'denied'] },
  ], { url: 'http://local' });
  assert.equal(written.requirementsBound, 0);
});

test('the ledger reads a probe row as runtime evidence and stops asking for AI', async () => {
  const root = await appRootWith(definitionWith());
  const before = await semanticProofReport(root);
  const doorBefore = before.ledger.requirements.find(row => row.id === 'prompt-door');
  assert.equal(doorBefore.state, 'needs-ai', 'the row has to start out unproved');

  await recordProbeEvidence(root, [
    { requirementId: 'prompt-door', receipts: ['allowed', 'denied'] },
  ], { url: 'http://local' });

  const after = await semanticProofReport(root);
  const doorAfter = after.ledger.requirements.find(row => row.id === 'prompt-door');
  assert.equal(doorAfter.state, 'proved');
  assert.match(doorAfter.reason, /allow\/deny/u);
  // And only that row: the probe spoke for one requirement, not for the ledger.
  assert.equal(after.ledger.requirements.find(row => row.id === 'prompt-audit').state, 'needs-ai');
});

test('a probe row dies when the contract it was observed against moves under it', async () => {
  const root = await appRootWith(definitionWith());
  await recordProbeEvidence(root, [
    { requirementId: 'prompt-door', receipts: ['allowed', 'denied'] },
  ], { url: 'http://local' });
  assert.equal(
    (await semanticProofReport(root)).ledger.requirements.find(row => row.id === 'prompt-door').state,
    'proved',
  );

  // Retype the field this requirement's own entity carries. Same shape as the `redomain`
  // that `evidence-survives-redomain` measured — and here it *must* invalidate, because the
  // projection this row was observed against is exactly what changed.
  await writeFile(path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify(definitionWith({ ticketFieldType: 'decimal' })), 'utf8');

  const after = await semanticProofReport(root);
  assert.equal(after.ledger.requirements.find(row => row.id === 'prompt-door').state, 'needs-ai',
    'a probe receipt must not outlive the contract projection it was taken against');
});

test('a probe row copied to another app root does not travel with it', async () => {
  // The binding is the run, so the file alone is not the receipt. A `.manus` directory
  // copied between run roots is a real shape here — `copied-run-root-absolute-paths`.
  const source = await appRootWith(definitionWith());
  await recordProbeEvidence(source, [
    { requirementId: 'prompt-door', receipts: ['allowed', 'denied'] },
  ], { url: 'http://local' });

  const elsewhere = await appRootWith(definitionWith());
  await writeFile(path.join(elsewhere, '.manus/semantic-evidence.json'),
    JSON.stringify(await evidenceOf(source)), 'utf8');

  const after = await semanticProofReport(elsewhere);
  assert.equal(after.ledger.requirements.find(row => row.id === 'prompt-door').state, 'needs-ai');
});


// 清单写入器曾把 `probes` 整张表丢掉，却留着它绑的收据：行还在 `runtime` 里看着像入账了，
// 而 `verifiedStoredEvidence`（要么有测试摘要、要么有探针绑定）在下一次读取时就把它扔掉 ——
// 一条谁也不会再数的收据，且没有任何一处报错。韩国空间租赁产品实测：浏览器轮次为
// 「响应式设计，PC与移动端适配」入账了 `projected`，一次 `evidence --manifest` 让它变成孤儿，
// `judge --business` 继续 disqualified，而证据就在文件里。
test('清单写入器保留探针绑定：一次 --manifest 之后，探针入账的那一行仍然被数', async () => {
  const root = await appRootWith(definitionWith());
  await recordProbeEvidence(root, [
    { requirementId: 'prompt-door', receipts: ['allowed', 'denied'] },
  ], { url: 'http://local' });

  const testPath = path.join(root, 'server/manus-domain/acceptance.test.ts');
  await mkdir(path.dirname(testPath), { recursive: true });
  await writeFile(testPath, 'export const ok = true;\n', 'utf8');
  await recordSemanticEvidenceBatch(root, [
    { requirementId: 'prompt-audit', testFile: 'server/manus-domain/acceptance.test.ts', receipts: ['allowed', 'denied'] },
  ], { runTest: async () => {} });

  const stored = await evidenceOf(root);
  assert.deepEqual(stored.runtime['prompt-door'], ['allowed', 'denied'], '收据留在文件里');
  assert.ok(stored.probes?.['prompt-door'], '绑定也要留下，否则收据是孤儿');
  const after = await semanticProofReport(root);
  assert.equal(after.ledger.requirements.find(row => row.id === 'prompt-door').state, 'proved',
    '探针入账的那一行不该因为别人写了一次清单就作废');
});
