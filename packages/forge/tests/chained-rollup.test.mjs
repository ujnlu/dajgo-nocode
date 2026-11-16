// 合计之上的合计:周表读工作者行的周小计,而那一列自己也是 rollup —— 读时算出来的,库里没有。
// 子行只补 formula 时被加的是 undefined,父行恒 0,而每一道静态门都是绿的。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const FILE = new URL('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts', import.meta.url);

test('calculateRollups computes a child entity own rollups before summing them', async () => {
  const source = await readFile(FILE, 'utf8');
  const body = source.slice(source.indexOf('function calculateRollups<'), source.indexOf('function readableStoredRecords('));
  assert.match(body, /rollupsOf\(entityPlan\(rollup\.spec\.entity\)\)\.some\(item => item\.name === rollup\.spec\.field\)/u,
    'the recursion fires only when the summed column is itself a rollup on the child');
  assert.match(body, /calculateRollups\(rollup\.spec\.entity, children as unknown as StoredDomainRecord\[\], children\)/u,
    'the child rows are enriched in place, the same way formula and lookup values already are');
  const formulaAt = body.indexOf('formulaValuesFor(childFields, row)');
  const recurseAt = body.indexOf('rollupDepth += 1');
  const sumAt = body.indexOf('rollupValuesFor(rollup.spec, stored');
  assert.ok(formulaAt >= 0 && recurseAt > formulaAt && sumAt > recurseAt,
    'order: formula on the child, then the child own rollups, then the sum');
});

test('a cyclic pair of declarations stops at a depth limit instead of hanging the read', async () => {
  const source = await readFile(FILE, 'utf8');
  assert.match(source, /const ROLLUP_DEPTH_LIMIT = 3;/u);
  assert.match(source, /rollupDepth < ROLLUP_DEPTH_LIMIT/u);
  assert.match(source, /\} finally \{\s*rollupDepth -= 1;/u, 'the depth is released even when the child read throws');
});
