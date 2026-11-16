// smoke 填表时,声明了 validation.pattern 的非主字段按模式取样,不再拿哨兵去撞契约的拒绝。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sampleFromPattern } from '../scripts/lib/pattern-sample.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('fillForm samples validation.pattern for non-primary fields, primary keeps the sentinel', async () => {
  const source = await readFile(path.join(ROOT, 'scripts', 'smoke.mjs'), 'utf8');
  assert.match(source, /import \{ sampleFromPattern \} from '\.\/lib\/pattern-sample\.mjs';/u);
  assert.match(source, /name !== primaryField && typeof field\?\.validation\?\.pattern === 'string'\s*\n\s*\? sampleFromPattern\(field\.validation\.pattern, 1\)/u);
  assert.match(source, /const value = patterned\s*\n\s*\?\? boundedTemporalValue/u);
});

test('the sampler yields values the contract patterns accept', () => {
  for (const pattern of ['^[0-9]{9,10}$', '^com\\.[a-z]+\\.[a-z]+$', '^[0-9]\\.[0-9]\\.[0-9]$', '^reports/[a-z0-9-]+-[0-9]{8}\\.md$']) {
    const value = sampleFromPattern(pattern, 1);
    assert.ok(typeof value === 'string' && new RegExp(pattern, 'u').test(value), `${pattern} → ${value}`);
  }
});

test('the update flow types into a free-text control without validation.pattern when one exists', async () => {
  const source = await readFile(path.join(ROOT, 'scripts', 'smoke.mjs'), 'utf8');
  assert.match(source, /const unpatterned = free\.filter\(entry => typeof fields\.get\(entry\.name\)\?\.validation\?\.pattern !== 'string'\);/u);
  assert.match(source, /\(unpatterned\.length > 0 \? unpatterned : free\)\.slice\(0, 1\)/u);
});
