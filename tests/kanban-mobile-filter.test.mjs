import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(
  new URL('../packages/forge/templates/web-db-user/client/src/components/structures/kanban-board.tsx', import.meta.url),
  'utf8',
);

test('the narrow-board state control declares itself as a result selector', () => {
  assert.match(source, /data-result-selector-option=\{column\.id\}/u);
});

test('the narrow-board state control uses the product control radius', () => {
  const start = source.indexOf('data-kanban-filter-option');
  const slice = source.slice(start, start + 500);
  assert.match(slice, /min-h-11 rounded-md border/u);
  assert.doesNotMatch(slice, /rounded-full/u);
});

test('every board card exposes the same record identity contract as tables and calendars', () => {
  assert.match(source, /data-record-id=\{keyOf\(item\)\}/u);
});
