// A datetime cell printed `1788665674404`.
//
// The number guard in `formatFieldValue`'s date branch already reads epoch milliseconds
// when the value *is* a number. This one arrived as a string of digits: a business-rules
// hook had written `String(record.sentAt ?? '') || now` into `json_set`, and
// `new Date("1788665674404")` is NaN, so the value fell to `String(value)` and a chat feed
// printed the epoch under 「Enviado em」. Any coercion between the store and the formatter
// produces the same shape -- a CSV import of an epoch column, a template literal.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(here, '../templates/web-db-user/client/src/components/structures/record-fields.tsx'), 'utf8');
const branch = /if \(normalized === 'date' \|\| normalized === 'datetime'[\s\S]*?\n  \}/u.exec(source)?.[0] ?? '';

test('the date branch reads a 12-14 digit string as epoch milliseconds before falling back to Date.parse', () => {
  assert.ok(branch, 'the date branch no longer exists to check');
  const guard = /typeof value === 'string' && (\/\^\\d\{12,14\}\$\/u)\.test\(value\.trim\(\)\) \? Number\(value\) : null/u.exec(branch);
  assert.ok(guard, 'the digit-string guard is missing from the date branch');
  assert.match(branch, /digits !== null \? new Date\(digits\) : new Date\(String\(value\)\)/u,
    'the digit string has to become a Date by number, not by Date.parse');
});

test('the guard accepts an epoch string and refuses every calendar spelling and a bare year', () => {
  const pattern = new RegExp(/\/\^\\d\{12,14\}\$\/u/u.exec(branch) ? '^\\d{12,14}$' : '(?!)', 'u');
  assert.ok(pattern.test('1788665674404'));
  assert.equal(new Date(Number('1788665674404')).getUTCFullYear(), 2026);
  for (const spelling of ['2026-09-06', '2026-09-06T03:39:00.000Z', '2026', '20260906', '09/06/2026']) {
    assert.ok(!pattern.test(spelling), `${spelling} must keep going through Date.parse`);
  }
});
