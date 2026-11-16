// The file library's anchor must offer the download, not only the tab.
//
// `field-render.tsx` states the rule on its own file anchor and argues it: a stored file
// is a `data:` URL, and a data URL opened in a tab is a tab full of base64 rather than the
// document somebody asked for. `record-cards.tsx` draws the *same* value on the one
// surface whose whole subject is files — the `files` layout an AttachmentsView resolves to
// — and it was the end that never got the attribute. One rule, written at one end only.
//
// Measured on a delivered MPU console (complex-saas-03, 2026-09-06): seven seeded PDFs,
// seven `a[href^="data:"]`, `download` null on all seven; the acceptance review filed
// 「0 个下载锚点、0 个预览按钮」 and the document-lifecycle criteria capped there.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = name => readFileSync(path.join(HERE, '..', 'template-fragment', 'structures', name), 'utf8');
const DOWNLOAD_FOR_STORED_FILES = /\{\s*\.\.\.\(href\.startsWith\('data:'\)\s*\?\s*\{\s*download:\s*fileNameOf\(href\)\s*\}\s*:\s*\{\}\)\}/u;

test('both surfaces that draw a stored file offer to save it', () => {
  for (const name of ['field-render.tsx', 'record-cards.tsx']) {
    assert.match(read(name), DOWNLOAD_FOR_STORED_FILES, `${name} draws a file anchor with no download for data: URLs`);
  }
});

test('the file library sets it only for a stored file', () => {
  // A cross-origin http URL ignores `download` anyway, and a `url`-typed column is a link
  // to visit rather than a file to keep — an unconditional attribute would say otherwise.
  // (`field-render.tsx` also carries two unconditional ones, on branches already guarded
  // by `/^data:audio\//` and `/^data:video\//`; those are stored files by construction.)
  const source = read('record-cards.tsx');
  assert.ok(!/\bdownload=\{fileNameOf\(href\)\}/u.test(source), 'record-cards.tsx sets download unconditionally');
});
