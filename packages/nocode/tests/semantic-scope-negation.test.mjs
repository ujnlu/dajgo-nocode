import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

// A PRD that states its own boundary («暂不开发 X», «no need for Y») is not describing a
// capability to be found in the contract — it is describing one that must be absent. The
// ledger used to read those clauses as unmet demands, so the more precisely a PRD scoped
// itself the more unproved rows it produced. These tests pin both directions: a declared
// exclusion may not be counted as a gap, and a real affirmative gap may not be excused.

const contract = {
  app: {
    entities: [{
      name: 'Contract',
      label: '合同',
      fields: [
        { name: 'archivedAt', label: '归档时间', type: 'datetime' },
        { name: 'expiresOn', label: '到期日', type: 'date' },
      ],
    }],
    views: [{
      id: 'contract-file-version',
      type: 'EntityList',
      entity: 'Contract',
      columns: ['archivedAt', 'expiresOn'],
    }],
  },
};

test('a negated scope clause is not mined for field names', () => {
  // The reported failure: «暂不开发复杂» was extracted as an explicit field phrase and
  // then reported as unmapped, because phrase mining never checked clause polarity.
  const requirement = [{
    id: 'scope-filter',
    source: 'user',
    text: '附加功能配置：合同归档后支持到期自动飞书提醒，当前合同量级较小，暂不开发复杂筛选分类功能，后续按需迭代',
    contractKeys: ['view:contract-file-version', 'entity:Contract',
      'field:Contract.archivedAt', 'field:Contract.expiresOn'],
  }];
  const row = buildSemanticProofLedger(requirement, contract, {}).requirements[0];
  assert.doesNotMatch(row.reason ?? '', /暂不开发复杂/u,
    'a negated clause must never be treated as a declared field name');
  assert.equal(row.state, 'proved');
});

test('a wholly out-of-scope sentence is proved as an honored exclusion', () => {
  const requirement = [{
    id: 'scope-workflow',
    source: 'user',
    text: '自动化配置：暂不落地复杂自动化工作流',
    contractKeys: ['entity:Contract'],
  }];
  const row = buildSemanticProofLedger(requirement, contract, {}).requirements[0];
  assert.equal(row.state, 'proved');
  assert.match(row.reason, /scope/iu);
  assert.deepEqual(row.scopeExclusions, ['自动化配置：暂不落地复杂自动化工作流']);
});

test('an excluded capability is not demanded of the contract', () => {
  // «无需» in front of a capability word must not raise a blocked capability row.
  const requirement = [{
    id: 'scope-ocr',
    source: 'user',
    text: '当前无需 OCR 图片识别功能',
    contractKeys: ['entity:Contract'],
  }];
  const row = buildSemanticProofLedger(requirement, contract, {}).requirements[0];
  assert.notEqual(row.state, 'blocked');
});

test('a declared exclusion that the contract contradicts is not silently proved', () => {
  const requirement = [{
    id: 'scope-contradicted',
    source: 'user',
    text: '暂不提供 OCR 识别能力',
    contractKeys: ['entity:Contract'],
  }];
  const withOcr = structuredClone(contract);
  withOcr.app.capabilities = ['ocr'];
  const row = buildSemanticProofLedger(requirement, withOcr, {}).requirements[0];
  assert.equal(row.state, 'needs-ai');
  assert.match(row.reason, /excluded|contradict/iu);
});

test('an affirmative clause beside an exclusion is still held to the contract', () => {
  // Conservative direction: the exclusion may not launder the rest of the sentence.
  const requirement = [{
    id: 'mixed',
    source: 'user',
    text: '列表展示风险等级，暂不开发复杂筛选分类功能',
    contractKeys: ['entity:Case', 'view:cases'],
  }];
  const definition = {
    app: {
      entities: [{ name: 'Case', fields: [{ name: 'title', label: '标题', type: 'text' }] }],
      views: [{ id: 'cases', type: 'EntityList', entity: 'Case', columns: ['title'] }],
    },
  };
  const row = buildSemanticProofLedger(requirement, definition, {}).requirements[0];
  assert.equal(row.state, 'needs-ai');
  assert.match(row.reason, /风险等级/u);
});

test('a prohibition the runtime must enforce is not read as an exclusion', () => {
  // «不得超过/不可交付» negates a runtime verb, not a build verb: it is an invariant to
  // enforce. It must keep demanding executable evidence instead of being waived, and it
  // must never be recorded as a scope exclusion.
  const definition = { app: {
    entities: [{ name: 'Claim', fields: [{ name: 'amount', type: 'currency' }] }],
    views: [{ id: 'claims', type: 'EntityList', entity: 'Claim' }],
  } };
  for (const text of ['退款不得超过原始金额', '未经审批不可交付']) {
    const requirement = [{ id: 'guard', source: 'user', text, contractKeys: ['entity:Claim'] }];
    const row = buildSemanticProofLedger(requirement, definition, {}).requirements[0];
    assert.equal(row.state, 'needs-ai', `${text} must stay unproved`);
    assert.equal(row.scopeExclusions, undefined, `${text} is not a scope exclusion`);
  }
});

test('English scope boundaries and English prohibitions are told apart', () => {
  const definition = { app: {
    entities: [{ name: 'Doc', fields: [{ name: 'title', type: 'text' }] }],
    views: [{ id: 'docs', type: 'EntityList', entity: 'Doc', columns: ['title'] }],
  } };
  const excluded = buildSemanticProofLedger([{
    id: 'en-scope', source: 'user',
    text: 'Bulk export is out of scope for this phase.',
    contractKeys: ['entity:Doc'],
  }], definition, {}).requirements[0];
  assert.equal(excluded.state, 'proved');

  const guard = buildSemanticProofLedger([{
    id: 'en-guard', source: 'user',
    text: 'A refund must not exceed the original amount.',
    contractKeys: ['entity:Doc'],
  }], definition, {}).requirements[0];
  assert.equal(guard.scopeExclusions, undefined,
    'a runtime prohibition is not a delivery-scope exclusion');
});
