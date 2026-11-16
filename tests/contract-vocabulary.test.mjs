// The two ways the contract's internals reached the reader in a delivered product,
// both of which every existing gate called correct.
//
// 照片管理 opened with SUBMITTERNAME / SUBMITTERCITY / SUBMITTEDAT across its header
// row and `998c09d3-64a8-4eb5-b2df-d2060172bf80` down its 逝者 column. The projection
// gate passed it, because a `th` binds a field when it carries the name *or* the
// label, and the field gate passed it, because an id in the cell is a value.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  contractVocabularyFailures,
  looksLikeRecordId,
  normalizeVocabulary,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

const labels = { submitterName: '姓名', submitterCity: '城市', submittedAt: '提交时间', deceased: '逝者' };
const relations = ['deceased'];

test('a header printing the field name is named against the label the contract declares', () => {
  // Uppercased by `text-transform`, so the DOM text is still the camelCase name.
  const failures = contractVocabularyFailures({
    viewId: 'admin-photos', headers: ['submitterName', 'submitterCity', '说明'], labels, relations,
  });
  assert.equal(failures.length, 2);
  assert.match(failures[0], /column header reads "submitterName"/u);
  assert.match(failures[0], /declares the label "姓名"/u);
  // 说明 is a caption the author wrote; nothing in the contract contradicts it.
  assert.ok(!failures.some(failure => /说明/u.test(failure)));
});

test('a header already using the contract label is not a finding', () => {
  assert.deepEqual(
    contractVocabularyFailures({ viewId: 'admin-photos', headers: ['姓名', '城市', '提交时间'], labels, relations }),
    [],
  );
});

test('a relation column showing a stored id is named once, not once per row', () => {
  const failures = contractVocabularyFailures({
    viewId: 'admin-photos',
    cells: [
      { column: 'deceased', value: '998c09d3-64a8-4eb5-b2df-d2060172bf80' },
      { column: 'deceased', value: 'initial-memorialdeceased-2' },
      { column: 'deceased', value: 'João Batista da Silva' },
    ],
    labels,
    relations,
  });
  assert.equal(failures.length, 1);
  assert.match(failures[0], /the deceased column shows/u);
  assert.match(failures[0], /a stored record id/u);
});

test('a relation column showing the related record reads clean', () => {
  assert.deepEqual(
    contractVocabularyFailures({
      viewId: 'admin-photos',
      cells: [{ column: 'deceased', value: 'João Batista da Silva' }],
      labels,
      relations,
    }),
    [],
  );
});

test('only a non-relation column is exempt from the id check, never a real value', () => {
  // A grave number is dashed, alphanumeric and short. Accusing it of being an id is the
  // failure mode this predicate is written conservatively to avoid.
  assert.equal(looksLikeRecordId('QD-04 / L-128'), false);
  assert.equal(looksLikeRecordId('Maria Helena Ferreira'), false);
  assert.equal(looksLikeRecordId('2026-08-21'), false);
  assert.equal(looksLikeRecordId('998c09d3-64a8-4eb5-b2df-d2060172bf80'), true);
  assert.equal(looksLikeRecordId('initial-memorialdeceased-2'), true);
  // An id in a column the contract does not call a relation is left alone.
  assert.deepEqual(
    contractVocabularyFailures({
      viewId: 'v', cells: [{ column: 'graveNumber', value: 'initial-memorialdeceased-2' }], labels, relations,
    }),
    [],
  );
});

test('normalization sees through case, separators and full-width punctuation', () => {
  assert.equal(normalizeVocabulary('SUBMITTED_AT'), normalizeVocabulary('submittedAt'));
  assert.equal(normalizeVocabulary('提交时间：'), normalizeVocabulary('提交时间'));
  assert.notEqual(normalizeVocabulary('submittedAt'), normalizeVocabulary('提交时间'));
});
