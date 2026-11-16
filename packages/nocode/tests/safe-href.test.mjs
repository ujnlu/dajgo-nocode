import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { safeHref } from '../template-fragment/structures/safe-href.ts';

// A `url` field's value is somebody's input and it reached `<a href={value}>` unfiltered,
// so `javascript:alert(document.cookie)` stored in a link column was a stored XSS vector
// that fires on click. The rule lives in a React-free module precisely so this asserts the
// real function rather than grepping the renderer for a call to it.
test('safeHref admits destinations and refuses instructions', () => {
  for (const ok of [
    'https://example.com/a',
    'http://example.com',
    'mailto:a@b.c',
    'tel:+8613800000000',
    // Inline file storage. Safe here because every `data:` anchor also carries `download`.
    'data:text/plain;name=x.txt;base64,aGk=',
    '/local/path',
    'files/report.pdf',
    '?q=1',
    '#section',
  ]) assert.equal(safeHref(ok), ok, `${JSON.stringify(ok)} is a destination`);

  const control = String.fromCharCode(1);
  const tab = String.fromCharCode(9);
  const newline = String.fromCharCode(10);
  for (const bad of [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    // Browsers strip these before parsing the scheme; a `startsWith` check does not.
    `${control}javascript:alert(1)`,
    `java${tab}script:alert(1)`,
    `java${newline}script:alert(1)`,
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    '',
    '   ',
  ]) assert.equal(safeHref(bad), null, `${JSON.stringify(bad)} is not a destination`);
});

// The value comes back byte-for-byte when it is admitted. Returning the stripped form
// would silently rewrite a legitimate URL whose path contains an encoded space.
test('an admitted value is returned unchanged', () => {
  const spaced = 'https://example.com/a%20b?q=1#f';
  assert.equal(safeHref(spaced), spaced);
});

// The two anchors the renderer draws from record data both go through it. A third one
// added later without it is the bug back, so the call sites are checked too — on the
// stripped source, because this file's own comments quote the defect they describe.
test('every record-derived anchor goes through safeHref', async () => {
  for (const file of ['field-render.tsx', 'record-cards.tsx']) {
    const raw = await readFile(
      new URL(`../template-fragment/structures/${file}`, import.meta.url), 'utf8');
    const code = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
    assert.match(code, /safeHref\(/u, `${file} must filter its href`);
    assert.doesNotMatch(code, /href=\{value\}/u, `${file} must not pass a raw value as href`);
    assert.doesNotMatch(code, /href=\{record\[/u, `${file} must not pass a raw record value as href`);
  }
});
