import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

// `data-record-id` is what every audit reads to count the records on a page (U10 was a
// month calendar counted as empty). The primary structures carry it; these four draw
// records too and carried nothing, so a period grid, a related-records panel, a reminder
// list and the activity feed each read as empty to the collector. `catalog-views.tsx` is
// not here because it delegates to `EntityListView`, which already marks; `record-agenda`
// keeps `markIds` off by default on purpose -- the calendar grid beside it already marks
// the same records, and marking twice counts twice.
const root = new URL('../', import.meta.url);
const stripComments = source => source
  .replace(/\/\*[\s\S]*?\*\//gu, ' ')
  .replace(/^\s*\/\/.*$/gmu, ' ');
const read = async file => stripComments(await readFile(new URL(`template-fragment/structures/${file}`, root), 'utf8'));

test('every record-drawing secondary structure marks its rows', async () => {
  for (const [file, expected] of [
    ['periodic-grid.tsx', /<tr[^>]*data-record-id=\{row\.id\}/u],
    ['related-records.tsx', /data-record-id=\{String\(row\.id\)\}/u],
    ['reminder-inbox.tsx', /'data-record-id': message\.payload\.recordId/u],
    ['activity-feed.tsx', /data-record-id=\{event\.recordId\}/u],
  ]) {
    assert.match(await read(file), expected, `${file} draws records and has to mark them`);
  }
  assert.equal((await read('related-records.tsx')).match(/data-record-id=/gu).length, 2, 'both related-records layouts mark');
});
