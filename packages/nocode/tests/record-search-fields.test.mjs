import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { recordSearchFields } from '../template-fragment/structures/record-search-fields.ts';

test('record identifiers and long text remain searchable beyond the display summary', () => {
  const fields = [
    { name: 'name', type: 'text' }, { name: 'status', type: 'select' },
    { name: 'birth', type: 'date' }, { name: 'death', type: 'date' },
    { name: 'description', type: 'longtext' }, { name: 'locationCode', type: 'text' },
  ];
  const searchable = recordSearchFields(fields);
  assert.ok(searchable.includes('locationCode'));
  assert.ok(searchable.includes('description'));
  assert.deepEqual(recordSearchFields([...fields].reverse()).sort(), [...searchable].sort());
});

test('search cannot restore omitted private fields or match hidden relation and media values', () => {
  const projected = [
    { name: 'name', type: 'text' }, { name: 'owner', type: 'text', relationEntity: 'Person' },
    ...['relation', 'file', 'attachment', 'document', 'image', 'photo', 'picture', 'video', 'movie', 'richtext', 'password']
      .map(type => ({ name: type, type })),
  ];
  assert.deepEqual(recordSearchFields(projected), ['name']);
  assert.deepEqual(recordSearchFields([]), []);
});

test('global search uses the authorized projection and skips empty field scopes', () => {
  const source = readFileSync(new URL('../template-fragment/structures/record-search.tsx', import.meta.url), 'utf8');
  assert.match(source, /const fields = readableEntityFields\(entity.name, permissions\[entity.name\].readableFields\)/u);
  assert.match(source, /const searchable = recordSearchFields\(fields\)/u);
  assert.match(source, /if \(searchable.length === 0\) continue;/u);
  assert.match(source, /fields: searchable,/u);
  assert.doesNotMatch(source, /summaryFieldsFor/u);
});
