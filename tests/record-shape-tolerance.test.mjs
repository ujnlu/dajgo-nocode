import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

import { assertedRecordShapes } from '../packages/shared/scripts/mutation-wiring.mjs';

// A record built by the compiled runtime always has its `values` bag; a record built by
// an authored page has whatever survived the compiler, and `as BusinessRecord[]` is the
// ordinary repair for a shape mismatch it reports. One of those reached EntityList and
// the first `record.values[titleField]` read replaced the whole preview with
// `TypeError: Cannot read properties of undefined (reading 'fullName')` -- a render
// throw is total, so a defect in one list is the product.
// Type stripping runs the component helper itself (Node >= 22.18).

const COMPONENTS = new URL('../packages/shared/BusinessComponents/', import.meta.url);
const MODELS = new URL('core/shared/models.ts', COMPONENTS);
const models = await import(MODELS.href);

test('a record that lost its values bag renders its own fields', () => {
  const flat = [{ id: 'memorial-1', fullName: '张三', bornAt: '1940-02-03' }];

  const [projected] = models.coreRecords(flat);

  assert.equal(projected.id, 'memorial-1');
  assert.equal(projected.values.fullName, '张三');
  assert.equal(models.recordTitle(flat[0], 'fullName'), '张三');
});

test('server metadata never becomes a visible field', () => {
  const [projected] = models.coreRecords([
    { id: 'm-1', version: 4, createdAt: 'x', updatedAt: 'y', _ownerId: 'o', _tenantId: 't', fullName: '李四' },
  ]);

  assert.deepEqual(Object.keys(projected.values), ['fullName']);
});

// The runtime's own `toBusinessRecords` decides what a row's values are; two lists of
// metadata keys that drift show the same row with different columns depending on which
// side built it.
test('the projection drops exactly what the compiled runtime drops', async () => {
  const compiler = await readFile(
    new URL('../packages/shared/scripts/compile-contract-app.mjs', import.meta.url),
    'utf8',
  );
  const source = await readFile(MODELS, 'utf8');
  const runtimeKeys = /!\[([^\]]+)\]\.includes\(key\)/u.exec(compiler)?.[1] ?? '';
  const projectionKeys = /RECORD_METADATA_KEYS = new Set\(\[([^\]]+)\]/u.exec(source)?.[1] ?? '';
  const names = text => [...text.matchAll(/['"]([^'"]+)['"]/gu)].map(match => match[1]).sort();

  assert.ok(runtimeKeys, 'toBusinessRecords no longer states which keys it excludes');
  assert.deepEqual(names(projectionKeys), names(runtimeKeys));
});

// A well-formed list must come back untouched: the compiled path renders every list in
// the product, and a fresh array each render would re-key rows and drop memoization.
test('a well-formed list is returned as it arrived', () => {
  const records = [{ id: 'a', values: { fullName: '王五' } }];

  assert.equal(models.coreRecords(records), records);
  assert.equal(models.coreRecordValues(records[0]), records[0].values);
});

test('a record whose values is not a bag keeps the broken key out of the fields', () => {
  const [projected] = models.coreRecords([{ id: 'a', values: undefined, fullName: '赵六' }]);

  assert.deepEqual(Object.keys(projected.values), ['fullName']);
});

test('EntityList projects its records before any values read', async () => {
  const source = await readFile(new URL('core/EntityList/index.tsx', COMPONENTS), 'utf8');

  assert.match(source, /coreRecords\(records\)\.filter\(/u);
  assert.doesNotMatch(source, /(?<!coreRecords\()\brecords\.filter\(/u);
});

// batchB is the surface 34 components render through, so its four reads are the ones a
// per-component fix would have had to repeat 34 times.
test('the shared card surface reads values through the projection', async () => {
  const source = await readFile(new URL('core/shared/batchB.tsx', COMPONENTS), 'utf8');

  assert.doesNotMatch(source, /record\.values\[/u);
  assert.match(source, /import \{ coreRecordValues \} from "\.\/models";/u);
});

test('a list that never arrived renders empty instead of throwing', () => {
  assert.deepEqual(models.coreRecords(undefined), []);
  assert.deepEqual(models.coreRecords(null), []);
});

// The sweep is the point: one component left reading an unprojected `records` is one
// authored page away from the same blank preview.
test('every component that reads a record projects its list first', async () => {
  const roots = ['core', 'enterprise', 'presentation', 'operations'];
  const unprojected = [];
  for (const root of roots) {
    const directory = new URL(`${root}/`, COMPONENTS);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = new URL(`${entry.name}/index.tsx`, directory);
      const source = await readFile(file, 'utf8').catch(() => null);
      if (source === null) continue;
      const readsValues = /\b\w+\.values[[.]/u.test(source);
      const projects = /coreRecords\(|coreRecordValues\(/u.test(source);
      if (readsValues && !projects) unprojected.push(`${root}/${entry.name}`);
    }
  }

  assert.deepEqual(unprojected, []);
});

test('an asserted record shape is reported with the assertion that made it', () => {
  assert.deepEqual(assertedRecordShapes('const rows = (data ?? []) as BusinessRecord[];'), ['as BusinessRecord[]']);
  assert.deepEqual(assertedRecordShapes('const one = raw as unknown as BusinessRecord;'), ['as unknown as BusinessRecord']);
  assert.deepEqual(assertedRecordShapes('<EntityList records={rows as any} />'), ['records={rows as any}']);
});

// The compiled surfaces are read by the same scan, and a gate that fails them names a
// defect no authored file can repair -- the freeze forbids editing them at all.
test('the compiled runtime and a built record assert nothing', async () => {
  const compiler = await readFile(
    new URL('../packages/shared/scripts/compile-contract-app.mjs', import.meta.url),
    'utf8',
  );

  assert.deepEqual(assertedRecordShapes(compiler), []);
  assert.deepEqual(
    assertedRecordShapes('const records = useMemo<BusinessRecord[]>(() => toBusinessRecords(query.data ?? []), [query.data]);'),
    [],
  );
});

test('the release scan reports an asserted record shape and the brief forbids one', async () => {
  const verifier = await readFile(
    new URL('../packages/shared/scripts/verify-generated-app.mjs', import.meta.url),
    'utf8',
  );
  const workflow = await readFile(
    new URL('../packages/shared/scripts/manus-app-workflow.mjs', import.meta.url),
    'utf8',
  );

  assert.match(verifier, /for \(const assertion of assertedRecordShapes\(source\)\) \{[\s\S]*?violations\.push\(/u);
  assert.equal((workflow.match(/asserted record shape/gu) ?? []).length, 2);
});
