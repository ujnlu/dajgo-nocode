import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { readIndex } from '../scripts/lib/assets.mjs';
import { isUniversalKnowledge } from '../scripts/universal-knowledge.mjs';
import { bundleFromPackDefinition } from '../scripts/precompute.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const packsDir = path.join(here, '..', 'precomputed', 'packs');

// The fallback bundle is reached two ways, and for most of its life only one of them
// was considered: a pack with no index rows, where an empty `knowledge` is simply the
// truth. The other way -- the staleness branch, which rebuilds a pack from its own
// `app-definition.json` when that file outruns the derived index -- reached the same
// function and silently took the empty literal with it. Fifty-eight packs shipped
// with 1,705 authored facts dropped. The parameter is the fix; this is the sign check
// on it, because a bundle that carries prose it was not given would be the other bug.
test('the fallback bundle carries the prose it is handed, and invents none', () => {
  const definition = { app: { name: 'Demo', entities: [{ name: 'Lead', label: '线索', fields: [] }] } };
  const rows = [
    { industryPack: 'tob/demo', section: 'industryKnowledge.processes', text: '按平台分层跟进' },
    { industryPack: 'tob/demo', section: 'designGuidance.industryAntiPatterns', text: '不要用空 KPI 卡片开场' },
  ];

  const carried = bundleFromPackDefinition('tob/demo', definition, null, null, rows);
  assert.deepEqual(
    carried.knowledge,
    rows.map(row => ({ section: row.section, text: row.text })),
    'rows handed to the fallback must reach the bundle, section and text both',
  );

  const bare = bundleFromPackDefinition('tob/demo', definition, null, null);
  assert.deepEqual(bare.knowledge, [], 'a pack with no rows to carry must carry none');
});

// The corpus-level invariant, and the one whose absence let the loss ship. Every
// earlier check compared a bundle against its own build path, so a path that dropped
// a collection wholesale still agreed with itself. This compares the shipped bundles
// against the index they are built from, which is the only place the two can disagree.
test('every shipped pack carries the knowledge its index row count promises', async () => {
  // Counted after the universal filter, because the bundles are built after it too. A
  // sentence hoisted into `renderInvariant` is not missing from a pack, it is stated
  // once instead of 74 times -- and a count that ignored that would fail on every pack
  // while the defect it exists for (a whole collection dropped) stayed invisible.
  const indexed = new Map();
  for (const row of await readIndex('manus-knowledge-index.jsonl')) {
    if (!row.industryPack) continue;
    if (isUniversalKnowledge(row.section, row.text)) continue;
    indexed.set(row.industryPack, (indexed.get(row.industryPack) ?? 0) + 1);
  }

  const short = [];
  const files = (await readdir(packsDir)).filter(name => name.endsWith('.json'));
  for (const name of files) {
    const bundle = JSON.parse(await readFile(path.join(packsDir, name), 'utf8'));
    const promised = indexed.get(bundle.pack) ?? 0;
    const carried = (bundle.knowledge ?? []).length;
    if (carried < promised) short.push(`${bundle.pack}: index ${promised}, bundle ${carried}`);
  }

  assert.equal(
    short.length, 0,
    `packs shipping less prose than the index carries for them:\n  ${short.slice(0, 8).join('\n  ')}`,
  );
  assert.ok(files.length > 400, 'the invariant is only worth its runtime over the whole corpus');
});

// The index-count invariant above cannot see the second way prose goes missing: two
// packs carry no index rows at all, so `index 0, bundle 0` reads as agreement when it
// is really a total loss. This asserts against the authored file instead, which is the
// only statement of what was written. Both mechanisms are covered only by both checks.
test('no pack ships empty prose while its own knowledge.json holds some', async () => {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { packs: packsRoot } = await assetPaths();

  const silent = [];
  for (const name of (await readdir(packsDir)).filter(file => file.endsWith('.json'))) {
    const bundle = JSON.parse(await readFile(path.join(packsDir, name), 'utf8'));
    if ((bundle.knowledge ?? []).length > 0) continue;
    const authored = await readFile(path.join(packsRoot, bundle.pack, 'knowledge.json'), 'utf8')
      .then(text => JSON.parse(text))
      .catch(() => null);
    if (!authored) continue;
    const written = ['industryKnowledge', 'designGuidance', 'acceptanceCriteria'].reduce(
      (total, group) => total + Object.values(authored[group] ?? {})
        .reduce((count, entries) => count + (Array.isArray(entries) ? entries.length : 0), 0),
      0,
    );
    if (written > 0) silent.push(`${bundle.pack}: authored ${written}, shipped 0`);
  }

  assert.equal(
    silent.length, 0,
    `authored prose that never reaches a brief:\n  ${silent.slice(0, 8).join('\n  ')}`,
  );
});
