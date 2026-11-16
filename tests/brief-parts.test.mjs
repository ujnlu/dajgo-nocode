import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BRIEF_PARTS,
  BRIEF_PART_MAX_BYTES,
  splitImplementationBrief,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

// A recorded run: the brief was 48911 bytes of a 49152 cap. The batch read it in one
// call, the harness truncated the middle, and componentApi's import statements were in
// the part that never arrived — so the batch invented an import path and all eight
// adoptions failed. The byte cap never said whether the brief could be read.

const BRIEF = {
  schemaVersion: 1,
  briefMode: 'implementation',
  phase: 'implementation-batch',
  executionContract: { readMode: 'exact-allowlist-unaudited' },
  audience: 'toc',
  app: { name: '数字纪念馆' },
  batch: { batchNumber: 1 },
  views: [{ id: 'view-a' }],
  entities: [{ name: 'MemorialPhoto' }],
  relationships: [],
  actions: [],
  stateMachines: [],
  roles: {},
  pageFamilies: { families: [] },
  componentIntegration: [],
  componentApi: [{ name: 'EntityList', importPath: '@/manus-business-components/core/EntityList' }],
  requiredAdoptions: [],
  firstWriteChecklist: [],
  authorableChrome: [],
  componentExpansion: {},
  runtimeApi: {},
  baseUiApi: { modules: [] },
  moduleInventory: {},
  visualContract: {},
  visualRefinementContract: {},
};

test('the split is a partition: every field lands in exactly one part', () => {
  const seen = BRIEF_PARTS.flatMap(part => part.keys);

  assert.equal(new Set(seen).size, seen.length, 'a field assigned to two parts is sent twice');
  const covered = new Set(seen);
  const missing = Object.keys(BRIEF).filter(key => !covered.has(key));
  assert.deepEqual(missing, [], `unpartitioned brief fields: ${missing.join(', ')}`);
});

test('a new brief field with no part is refused, not silently dropped', () => {
  assert.throws(
    () => splitImplementationBrief({ ...BRIEF, newContract: { rule: 'x' } }),
    error => {
      assert.match(error.message, /^IMPLEMENTATION_BRIEF_PART_MISSING/u);
      assert.match(error.message, /newContract/u);
      return true;
    },
  );
});

test('the component API travels in its own part, readable on its own', () => {
  const parts = splitImplementationBrief(BRIEF);
  const components = parts.find(part => part.part === 'components');

  // The exact field whose truncation caused the invented import path.
  assert.equal(components.body.componentApi[0].importPath, '@/manus-business-components/core/EntityList');
  assert.ok(components.bytes < BRIEF_PART_MAX_BYTES);
});

test('every part fits a single read, and empty parts are not emitted', () => {
  const parts = splitImplementationBrief(BRIEF);

  for (const part of parts) {
    assert.ok(part.bytes <= BRIEF_PART_MAX_BYTES, `${part.part} is ${part.bytes} bytes`);
    assert.ok(Object.keys(part.body).length > 0);
    assert.match(part.relativePath, /^\.manus\/brief\/[a-z]+\.json$/u);
  }
  assert.deepEqual(
    parts.map(part => part.part),
    ['contract', 'components', 'platform', 'visual'],
    'read order is the lease order',
  );
});
