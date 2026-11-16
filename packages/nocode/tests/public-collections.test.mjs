import assert from 'node:assert/strict';
import test from 'node:test';
import { selectCollection, recordHref } from '../template-fragment/structures/public-collections.ts';

test('collections rank real values and anniversary filters include only the current day', () => {
  const rows = [
    { id: 'a', visits: 2, at: '2020-09-03', createdAt: '2026-09-01' },
    { id: 'b', visits: 8, at: '2021-09-04', createdAt: '2026-09-02' },
    { id: 'c', visits: 5, at: '2019-09-03', createdAt: Date.parse('2026-09-03') },
  ];
  assert.deepEqual(selectCollection(rows, { sortField: 'visits', limit: 2 }).map(r => r.id), ['b', 'c']);
  assert.deepEqual(selectCollection(rows, { sortField: 'createdAt', anniversaryField: 'at' }, new Date(2026, 8, 3)).map(r => r.id), ['c', 'a']);
  assert.equal(rows[0].id, 'a');
});

test('record links preserve slugs and safely encode identifiers as one path segment', () => {
  assert.equal(recordHref('/people', {id:'42',slug:'joao-silva'}), '/people/joao-silva');
  assert.equal(recordHref('/people/', {id:'a/b'}), '/people/a%2Fb');
});
