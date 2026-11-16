import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readIndexLines } from '../packages/shared/scripts/read-index.mjs';
import { industryPackAssetNames } from '../packages/shared/scripts/select-industry-pack.mjs';

// 182 knowledge facts across 55 packs shipped reading `undefined是已声明的业务流程,
// 应按其触发条件与步骤执行`: the pack generator interpolated `workflow.name` on
// workflow objects that carry `label`, and wrote the miss straight into the prose.
// Nothing caught it because nothing reads a fact's text on the way to a product --
// but `search-business-fragments.mjs --kinds knowledge` does surface these lines to
// the model, so a template miss is a garbage fact handed to generation.
const INDEXES_ROOT = fileURLToPath(new URL('../packages/shared/indexes/', import.meta.url));

test('no shipped index leaks an uninterpolated template value', async () => {
  const files = (await readdir(INDEXES_ROOT))
    .filter(name => name.endsWith('.jsonl.gz'))
    .map(name => name.replace(/\.gz$/u, ''));
  assert.ok(files.length > 0, 'expected shipped indexes to scan');
  const leaked = [];
  for (const file of files) {
    for (const entry of await readIndexLines(INDEXES_ROOT, file)) {
      for (const [key, value] of Object.entries(entry)) {
        if (typeof value !== 'string' || !/\bundefined\b|\[object Object\]|\bNaN\b/u.test(value)) continue;
        leaked.push(`${file} ${entry.id} .${key}: ${value.slice(0, 60)}`);
      }
    }
  }
  assert.deepEqual(leaked, [], `indexes leak template misses:\n${leaked.slice(0, 10).join('\n')}`);
});

// knowledge.json is the maintainer source the knowledge index is built from, not a
// runtime asset -- selecting it copied a dead ~33 KiB restatement of app-definition
// and visual-recommendation into every generated app, which nothing ever read.
test('knowledge.json is not a selected pack asset', () => {
  assert.deepEqual(Object.keys(industryPackAssetNames), ['pack', 'appDefinition', 'visualRecommendation']);
  assert.ok(
    !Object.values(industryPackAssetNames).includes('knowledge.json'),
    'knowledge.json must not be copied into generated apps',
  );
});

// The index is the shipped copy of these facts and each line carries a JSON pointer
// back into its pack. Pruning unfounded facts shifts every later element of the array
// they lived in, so a prune that forgets to repoint leaves the surviving lines quietly
// describing their neighbours.
test('every index line resolves to the fact it points at', async () => {
  const { readFile } = await import('node:fs/promises');
  const repoRoot = fileURLToPath(new URL('../', import.meta.url));
  const cache = new Map();
  const readPack = async file => {
    const sourceFile = file.replace(/^assets\/manus-web-dev\//u, 'packages/shared/');
    if (!cache.has(file)) cache.set(file, JSON.parse(await readFile(new URL(sourceFile, `file://${repoRoot}`), 'utf8')));
    return cache.get(file);
  };
  const at = (root, pointer) => pointer.split('/').slice(1).reduce((node, seg) => node?.[seg], root);
  const broken = [];
  let checked = 0;
  for (const entry of await readIndexLines(INDEXES_ROOT, 'manus-knowledge-index.jsonl')) {
    if (!entry.sourcePath || !entry.sourcePointer) continue;
    checked++;
    const fact = at(await readPack(entry.sourcePath), entry.sourcePointer);
    if (fact?.id !== entry.id.split('#knowledge:')[1] || fact?.text !== entry.text) {
      broken.push(`${entry.id} @ ${entry.sourcePointer} -> ${fact?.id ?? 'MISSING'}`);
    }
  }
  assert.ok(checked > 20_000, `expected the whole knowledge index, got ${checked} lines`);
  assert.deepEqual(broken, [], `index lines point at the wrong fact:\n${broken.slice(0, 10).join('\n')}`);
});
