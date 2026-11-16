// A datetime cell showed seconds, on every product, in every table.
//
// `formatFieldValue`'s datetime branch was `parsed.toLocaleString(locale)`, whose defaults
// include seconds — so a delivered barbershop console rendered twelve appointments as
// 「2026/9/7 09:00:00」, a column of rows each ending in a `:00` that no business in this
// catalogue schedules to. Seconds are a machine's precision on a surface whose values are
// appointment times, submission times and due dates.
//
// The fix has to remove the seconds and change nothing else, which is harder than it
// sounds and is what the second test here guards.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = path.dirname(fileURLToPath(import.meta.url));
const template = file => readFileSync(path.join(here, '../templates/web-db-user/client/src', file), 'utf8');

test('a datetime is drawn without seconds, and a date is left alone', () => {
  const source = template('components/structures/record-fields.tsx');
  const branch = /if \(normalized === 'date' \|\| normalized === 'datetime'[\s\S]*?\n  \}/u.exec(source)?.[0] ?? '';
  assert.ok(branch, 'the date branch no longer exists to check');
  assert.match(branch, /normalized === 'date' \? parsed\.toLocaleDateString\(locale\) : dateTimeFormat\(locale\)\.format\(parsed\)/u,
    'the datetime half goes through the seconds-less formatter and the date half is untouched');
  assert.doesNotMatch(branch, /parsed\.toLocaleString\(locale\)/u,
    'the bare toLocaleString is what put the seconds there');

  // Built from what the locale resolved, not from components named here. See the next test.
  const builder = /function dateTimeFormat\([\s\S]*?\n\}/u.exec(source)?.[0] ?? '';
  assert.ok(builder, 'dateTimeFormat no longer exists to check');
  assert.match(builder, /\.resolvedOptions\(\)/u, 'the locale has to be asked what it resolved');
  assert.doesNotMatch(builder, /dateStyle|timeStyle/u,
    'dateStyle: short truncates the year to two digits in en-US and ko-KR');
  // One formatter per locale: this runs once per datetime cell and a table is hundreds.
  assert.match(builder, /DATE_TIME_FORMATS\.(get|set)\(locale/u, 'the formatter is cached per locale');
});

test('rebuilding from resolvedOptions removes the seconds and nothing else', () => {
  // The premise the fix rests on, asserted against `Intl` itself rather than against a
  // copy of the source: naming the components instead would change more than the seconds —
  // `hour: 'numeric'` drops zh-CN / pt-BR / de-DE / tr-TR / fr-FR's leading zero,
  // `hour: '2-digit'` adds one to en-US / ja-JP / es-ES. If a future ICU makes this
  // untrue, this test is where it surfaces, rather than in a screenshot.
  const when = new Date('2026-09-07T09:05:00');
  const locales = ['zh-CN', 'en-US', 'pt-BR', 'ko-KR', 'tr-TR', 'ar-SA', 'ja-JP', 'de-DE', 'fr-FR', 'es-ES'];
  for (const locale of locales) {
    const resolved = new Intl.DateTimeFormat(locale, {
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).resolvedOptions();
    const withoutSeconds = new Intl.DateTimeFormat(locale, {
      year: resolved.year, month: resolved.month, day: resolved.day,
      hour: resolved.hour, minute: resolved.minute, hour12: resolved.hour12,
    }).format(when);
    // The previous output with its seconds group deleted — western and eastern-arabic digits.
    const previous = when.toLocaleString(locale)
      .replace(/(\d{1,2}:\d{2}):\d{2}/u, '$1')
      .replace(/([٠-٩]{1,2}:[٠-٩]{2}):[٠-٩]{2}/u, '$1');
    assert.equal(withoutSeconds, previous, `${locale} changed something other than the seconds`);
    assert.doesNotMatch(withoutSeconds, /:\d{2}:\d{2}/u, `${locale} still carries seconds`);
  }
});
