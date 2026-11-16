import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { sharedFile } from './paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

test('activity cursors round-trip exact equal-timestamp positions', async () => {
  const module = await import(await sharedFile(
    'ProviderAdapters/local-sqlite/server/manus-domain/activity-feed.ts'));
  const value = { at: 1234, id: 'audit-z' };
  assert.deepEqual(module.decodeActivityCursor(module.encodeActivityCursor(value)), value);
  assert.equal(module.decodeActivityCursor('bad'), null);
});

test('client feed is bounded, incremental, deduplicated and visibility-aware', async () => {
  const source = await readFile(
    path.resolve(HERE, '../template-fragment/structures/activity-feed.tsx'), 'utf8');
  assert.match(source, /ACTIVITY_POLL_MS = 15_000/u);
  assert.match(source, /ACTIVITY_MAX_EVENTS = 500/u);
  assert.match(source, /cursor \? 100 : 30/u);
  assert.match(source, /new Map\(current\.map/u);
  assert.match(source, /\.slice\(0, max\)/u);
  assert.match(source, /document\.visibilityState === 'visible'/u);
  assert.match(source, /addEventListener\('online'/u);
  assert.match(source, /addEventListener\('offline'/u);
  assert.match(source, /已保留现有记录/u);
});

test('server feed fills the visible page inside one non-blocking read transaction', async () => {
  const source = await readFile(
    await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/repository.ts'), 'utf8');
  const activity = source.slice(source.indexOf('  activity('), source.indexOf('\n  create(', source.indexOf('  activity(')));
  assert.match(activity, /return inReadTransaction\(\(\) =>/u);
  assert.match(activity, /while \(events\.length < limit\)/u);
  assert.doesNotMatch(activity, /LIMIT \? OFFSET \?/u);
  assert.match(activity, /scanCursor/u);
});
