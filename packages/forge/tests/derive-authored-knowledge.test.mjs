import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeAuthoredKnowledge } from '../scripts/derive-domain.mjs';
import { UNIVERSAL_KNOWLEDGE } from '../scripts/universal-knowledge.mjs';

const ENTITIES = ['BanquetBooking', 'MenuCourse'];

test('a derived pack states the prose it was written, section by section', () => {
  const result = normalizeAuthoredKnowledge({
    industryKnowledge: {
      processes: ['宴会预订从询价进入排期，确认后锁定厅房与菜单，变更需重新核对档期。'],
      privacy: [{ text: '客户联系方式与到店记录仅对承接该场次的运营角色可见。' }],
    },
    acceptanceCriteria: { criticalFlows: ['询价到确认的整条链路必须能真实走通，并在改期时保留原始档期。'] },
  }, ENTITIES, 'banquet-operations');

  assert.equal(result.count, 3);
  assert.equal(result.knowledge.industryKnowledge.processes.length, 1);
  assert.equal(result.knowledge.acceptanceCriteria.criticalFlows.length, 1);
  assert.match(result.knowledge.industryKnowledge.privacy[0].id, /^banquet-operations-privacy-1$/u);
  assert.match(result.knowledge.industryKnowledge.privacy[0].text, /承接该场次/u);
});

// Absence is a state this codebase reads. A pack with nothing worth saying says nothing,
// rather than being padded with sentences true of every product — which is exactly the
// shape the 3,823-fact hoist was undoing.
test('no knowledge is absent, not empty scaffolding', () => {
  assert.equal(normalizeAuthoredKnowledge(undefined, ENTITIES, 'x'), null);
  assert.equal(normalizeAuthoredKnowledge(null, ENTITIES, 'x'), null);
  assert.equal(normalizeAuthoredKnowledge({ industryKnowledge: { processes: [] } }, ENTITIES, 'x'), null);
});

// The failure borrowing from a neighbouring pack would have caused, arriving by the
// other route: prose about an entity this product does not hold.
test('a fact about an entity the contract never declared is refused', () => {
  assert.throws(
    () => normalizeAuthoredKnowledge({
      industryKnowledge: { processes: ['ColdChainHandoff 必须在装车前完成温度记录。'] },
    }, ENTITIES, 'banquet-operations'),
    error => {
      assert.match(error.message, /DERIVE_INVALID/u);
      assert.match(error.message, /ColdChainHandoff/u, 'the refusal has to name the token it found');
      assert.match(error.message, /BanquetBooking/u, 'and what the contract does declare');
      return true;
    },
  );

  // The same sentence about a declared entity is fine — the rule is the contract, not the
  // shape of the word.
  assert.equal(
    normalizeAuthoredKnowledge({
      industryKnowledge: { processes: ['BanquetBooking 必须在开席前完成菜单确认。'] },
    }, ENTITIES, 'x').count,
    1,
  );
});

// And the duplication the hoist just removed from 381 packs is refused at the source
// rather than allowed back in one derived pack at a time.
test('a rule every brief already carries is refused as industry knowledge', () => {
  const [key] = [...UNIVERSAL_KNOWLEDGE];
  const [section, text] = key.split(' :: ');
  const [group, name] = section.split('.');

  assert.throws(
    () => normalizeAuthoredKnowledge({ [group]: { [name]: [text] } }, ENTITIES, 'x'),
    error => {
      assert.match(error.message, /DERIVE_INVALID/u);
      assert.match(error.message, /renderInvariant/u, 'the refusal has to say where the rule already lives');
      return true;
    },
  );
});

test('a section this schema does not have is named rather than silently dropped', () => {
  assert.throws(
    () => normalizeAuthoredKnowledge({ industryKnowledge: { vibes: ['…'] } }, ENTITIES, 'x'),
    /DERIVE_INVALID: `knowledge\.industryKnowledge\.vibes` is not a section/u,
  );
  assert.throws(
    () => normalizeAuthoredKnowledge({ industryKnowledge: { processes: 'one sentence' } }, ENTITIES, 'x'),
    /is a list of sentences/u,
  );
  assert.throws(
    () => normalizeAuthoredKnowledge([], ENTITIES, 'x'),
    /`knowledge` is an object of section groups, not a list/u,
  );
});
