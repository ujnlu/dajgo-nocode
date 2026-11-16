// A detail page's definition list must constrain its value track: an unbreakable value (JSON,
// URL, a long SMS body) widened every dt/dd to 346px in a 320px viewport with `break-words` on.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const source = await readFile(path.join(HERE, '../templates/web-db-user/client/src/components/structures/record-fields.tsx'), 'utf8');

test('record-fields constrains both grid tracks with minmax(0,1fr) and lets values wrap anywhere', () => {
  assert.match(source, /grid-cols-\[minmax\(0,1fr\)\]/u, 'single-column track must be minmax(0,1fr), not the auto default');
  assert.match(source, /sm:grid-cols-\[fit-content\(12rem\)_minmax\(0,1fr\)\]/u, 'the value track above sm must be minmax(0,1fr), not 1fr');
  assert.match(source, /min-w-0 [^"]*break-words \[overflow-wrap:anywhere\]/u, 'the value cell must be allowed to shrink and to break inside a word');
});
