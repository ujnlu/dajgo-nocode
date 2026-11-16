// 一列声明了 `validation.pattern`,种子值就得长那个样子。
//
// 实测一份彩票产品:`Dezenas apostadas` 声明 `^(?:\d{2})(?:\s+\d{2})*$`,播种器写「To be provided」,
// 产品自己的行为测试拿这行去建记录 → `formato incorreto`,product-tests 门红,verify blocked。
// 投影契约不带 pattern,所以先从定义带过来,再按格式采样;采不出的模式回落到老路。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleFromPattern } from '../scripts/lib/pattern-sample.mjs';
import { withDroppedDeclarations, valueForField } from '../scripts/fixtures.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('a sample matches its own pattern, and varies by row', () => {
  for (const pattern of [
    '^(?:\\d{2})(?:\\s+\\d{2})*$', '^[A-Z]{3}-\\d{4}$', '^\\d{11}$', '^(?:AB|CD)-\\d{2,4}$',
    '^1[3-9]\\d{9}$', '^[a-z]+@[a-z]+\\.com$', '^\\d{2}(?: \\d{2}){2}$',
  ]) {
    const samples = [0, 1, 2, 3].map(index => sampleFromPattern(pattern, index));
    for (const sample of samples) assert.match(sample, new RegExp(pattern, 'u'), pattern);
    assert.ok(new Set(samples).size > 1, `${pattern} 四行不该全一样`);
  }
});

test('a pattern this sampler cannot read yields nothing rather than a wrong value', () => {
  for (const pattern of ['^(?<x>a)$', '^\\bword$', '^(a)\\1$', '^(?=a)a$', '']) {
    assert.equal(sampleFromPattern(pattern, 0), undefined, pattern);
  }
});

test('the seeder carries the pattern over from the definition and samples it', () => {
  const fields = new Map([['Aposta', [{ name: 'dezenas', label: 'Dezenas', type: 'text', required: true }]]]);
  const definition = { app: { entities: [{ name: 'Aposta', fields: [
    { name: 'dezenas', label: 'Dezenas', type: 'text', validation: { pattern: '^\\d{2}(?: \\d{2}){2}$' } },
  ] }] } };
  const [field] = withDroppedDeclarations(fields, definition).get('Aposta');
  assert.equal(field.validation.pattern, '^\\d{2}(?: \\d{2}){2}$');
  const value = valueForField(field, 0, false, new Map(), 'Aposta 1');
  assert.match(String(value), /^\d{2}(?: \d{2}){2}$/u, String(value));
});

test('the value branch samples text-like columns only', async () => {
  const source = await readFile(path.join(ROOT, 'scripts/fixtures.mjs'), 'utf8');
  // 主字段也一样:「Resultado No. 1」进不了一个有格式的列。
  assert.match(source, /const identityPattern = typeof identityField\?\.validation\?\.pattern === 'string'\s*\n\s*\? sampleFromPattern\(identityField\.validation\.pattern, i\)/u);
  assert.match(source, /if \(typeof field\?\.validation\?\.pattern === 'string' && PATTERN_SAMPLED_TYPES\.has\(type\)\)/u);
  assert.match(source, /const PATTERN_SAMPLED_TYPES = new Set\(\['text', 'string', 'email', 'phone', 'url', 'code', 'longtext'\]\);/u);
});
