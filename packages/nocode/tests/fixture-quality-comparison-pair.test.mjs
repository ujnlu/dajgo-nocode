// 「一值两列」对对比列对(previous/new)不报 —— 与 forge 的 comparisonPair 同一条规则,两端都接。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { forgeFile } from './paths.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('fixture-quality asks forge comparisonPair before reporting a shared value', async () => {
  const source = await readFile(path.join(ROOT, 'scripts', 'fixture-quality.mjs'), 'utf8');
  assert.match(source, /rules\.comparisonPair\(a, b\)\) continue;/u);
  const forge = await readFile(await forgeFile('scripts', 'fixture-integrity.mjs'), 'utf8');
  assert.match(forge, /if \(comparisonPair\(fieldA, fieldB\)\) continue;/u, 'forge 那一端也要接,否则 verify 与 scaffold 对同一份记录说两种话');
});
