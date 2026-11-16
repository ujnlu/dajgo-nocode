// A stored document is read on a detail surface, not only saved from it.
//
// `field-render.tsx` had three readings for a `file` column — an inline `<audio>`, an
// inline `<video>`, and a download anchor for everything else — so a contract PDF or a
// `.csv` price list, the documents a business product is about, landed on the anchor and
// the reader who opened a record to read the document was handed a save dialog.
//
// `RecordDocument` frames a PDF and opens a text file in place, and it is wired the way
// `RecordVideo` is: to the two detail surfaces and nowhere else. The relation picture
// (`relation-image-two-call-sites`) is the precedent for pinning both call sites — a
// helper wired to the dialog and not the page made the same data answer two ways.
//
// The classification and the decode are asserted directly through `document-preview.ts`;
// the wiring is asserted on the source with comments stripped, so a sentence that names
// `RecordDocument` cannot stand in for a call to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  cappedText, decodeDataUrlText, documentPreviewOf, TEXT_PREVIEW_LIMIT,
} from '../template-fragment/structures/document-preview.ts';

const AT = '../template-fragment/structures/';
const stripComments = source => source
  .replace(/\{\/\*[\s\S]*?\*\/\}/gu, ' ')
  .replace(/\/\*[\s\S]*?\*\//gu, ' ')
  .replace(/^\s*\/\/.*$/gmu, ' ');
const read = async file => stripComments(await readFile(new URL(AT + file, import.meta.url), 'utf8'));

const pdfData = 'data:application/pdf;name=%E5%90%88%E5%90%8C.pdf;base64,JVBERi0xLjQK';
const b64 = text => Buffer.from(text, 'utf8').toString('base64');

test('documentPreviewOf: a PDF is framed whether stored or linked, and only a PDF', () => {
  assert.deepEqual(documentPreviewOf(pdfData, '合同.pdf'), { kind: 'pdf' });
  assert.deepEqual(documentPreviewOf('https://files.example.com/a/b/合同.pdf?sig=1', '合同.pdf'), { kind: 'pdf' });
  // A stored file is trusted on its MIME type: a `.pdf` name on an octet-stream is not one.
  assert.equal(documentPreviewOf('data:application/octet-stream;name=x.pdf;base64,AAAA', 'x.pdf'), null);
  assert.equal(documentPreviewOf('https://files.example.com/report.docx', 'report.docx'), null);
  assert.equal(documentPreviewOf('data:application/zip;base64,AAAA', 'file.zip'), null);
  // Only the two schemes a stored file or a link can have; a relative path is not framed.
  assert.equal(documentPreviewOf('/uploads/x.pdf', 'x.pdf'), null);
});

test('documentPreviewOf: a text file is decoded when stored and deferred when linked', () => {
  const stored = documentPreviewOf(`data:text/plain;name=note.txt;base64,${b64('第一行\nsecond line')}`, 'note.txt');
  assert.deepEqual(stored, { kind: 'text', inline: { text: '第一行\nsecond line', truncated: false } });
  // The picker copies whatever type the browser reported; a `.md` arrives as an
  // octet-stream on more than one platform and is still text by its name.
  const markdown = documentPreviewOf(`data:application/octet-stream;name=README.md;base64,${b64('# 标题')}`, 'README.md');
  assert.deepEqual(markdown, { kind: 'text', inline: { text: '# 标题', truncated: false } });
  const csv = documentPreviewOf(`data:text/csv;name=prices.csv;base64,${b64('sku,price\nA,1')}`, 'prices.csv');
  assert.equal(csv?.kind, 'text');
  for (const name of ['notes.txt', 'README.md', 'prices.csv']) {
    assert.deepEqual(documentPreviewOf(`https://files.example.com/${name}`, name), { kind: 'text', inline: null });
  }
  // A malformed payload is the plain anchor it always was, not a preview of garbage.
  assert.equal(documentPreviewOf('data:text/plain;name=x.txt;base64,%%%not-base64%%%', 'x.txt'), null);
});

test('decodeDataUrlText: the cap is applied and said, on both encodings', () => {
  const long = 'é'.repeat(TEXT_PREVIEW_LIMIT + 50);
  const cut = decodeDataUrlText(`data:text/plain;base64,${b64(long)}`);
  assert.equal(cut?.truncated, true);
  assert.ok(cut.text.length <= TEXT_PREVIEW_LIMIT);
  assert.doesNotMatch(cut.text, /�$/u, 'a torn multi-byte tail is dropped, not printed');
  const exact = decodeDataUrlText(`data:text/plain;base64,${b64('x'.repeat(TEXT_PREVIEW_LIMIT))}`);
  assert.deepEqual(exact, { text: 'x'.repeat(TEXT_PREVIEW_LIMIT), truncated: false });
  assert.deepEqual(decodeDataUrlText('data:text/plain;charset=utf-8,a%20b'), { text: 'a b', truncated: false });
  assert.deepEqual(cappedText('y'.repeat(TEXT_PREVIEW_LIMIT + 1)), { text: 'y'.repeat(TEXT_PREVIEW_LIMIT), truncated: true });
});

test('RecordDocument frames a PDF with a named iframe and keeps the download anchor beneath it', async () => {
  const source = await read('field-render.tsx');
  const at = source.indexOf('export function RecordDocument(');
  assert.ok(at > 0, 'field-render.tsx no longer exports RecordDocument');
  const body = source.slice(at, source.indexOf('function DocumentText('));
  assert.match(body, /documentPreviewOf\(href, fileNameOf\(href\)\)/u, 'the classification is not the shared helper');
  assert.match(body, /safeHref\(value\)/u, 'the value does not pass through safeHref before it becomes a frame src');
  const frame = /<iframe\b[^>]*>/u.exec(body)?.[0];
  assert.ok(frame, 'a PDF is not drawn in an iframe');
  assert.match(frame, /\btitle=\{field\.label\}/u, 'the frame carries no title, which the browser audit reads as an unnamed element');
  assert.match(frame, /\baria-label=\{field\.label\}/u, 'the frame carries no aria-label');
  assert.match(frame, /\bsrc=\{href\}/u);
  // The anchor underneath is the same `FieldValue` anchor: download, title and width cap
  // are decided once, there.
  const pdfBranch = body.slice(body.indexOf("data-document-preview=\"pdf\""), body.indexOf("data-document-preview=\"text\""));
  assert.match(pdfBranch, /<FieldValue field=\{field\} value=\{value\} \/>/u, 'the PDF branch dropped the download anchor');
  // And a file it cannot show is handed back to that anchor unchanged.
  assert.match(body, /preview === null\)\s*\{\s*return <FieldValue field=\{field\} value=\{value\}/u);
});

test('a text file opens in a disclosure whose copy is picked like every other reading here', async () => {
  const raw = await readFile(new URL(AT + 'field-render.tsx', import.meta.url), 'utf8');
  const source = stripComments(raw);
  const text = source.slice(source.indexOf('function DocumentText('), source.indexOf('export function fileNameParts('));
  assert.match(text, /<details\b/u);
  assert.match(text, /<summary\b[^>]*>\s*\{DOCUMENT_CONTENTS\}/u, 'the disclosure is not labelled through the copy table');
  assert.match(text, /body\.truncated && <p[^>]*>\{DOCUMENT_TRUNCATED\}/u, 'a cut preview is not said');
  assert.match(text, /\{DOCUMENT_PREVIEW_UNAVAILABLE\}/u, 'a refused fetch is left as an empty box');
  assert.match(text, /cappedText\(text\)/u, 'a fetched file is not capped');
  // The same languages as the reading beside them, so no product reads half of this
  // block in English.
  const languagesOf = name => {
    const at = raw.indexOf(`const ${name} = pick({`);
    assert.ok(at > 0, `${name} is not declared through pick()`);
    const table = raw.slice(at, raw.indexOf('});', at));
    return [...table.matchAll(/(?:^|[\s{])'?([\w-]+)'?:\s*'/gmu)].map(m => m[1]).sort();
  };
  const videoKeys = languagesOf('WATCH_VIDEO');
  assert.ok(videoKeys.length >= 12, 'WATCH_VIDEO no longer reads as a full translation table');
  for (const name of ['DOCUMENT_CONTENTS', 'DOCUMENT_LOADING', 'DOCUMENT_TRUNCATED', 'DOCUMENT_PREVIEW_UNAVAILABLE']) {
    assert.deepEqual(languagesOf(name), videoKeys, `${name} does not carry the same languages as WATCH_VIDEO`);
  }
});

test('both detail surfaces route a file column through RecordDocument; no other surface does', async () => {
  for (const file of ['entity-detail-view.tsx', 'record-detail-dialog.tsx']) {
    const source = await read(file);
    const importBlock = /import \{[^}]*\} from '\.\/field-render';/u.exec(source)?.[0] ?? '';
    assert.match(importBlock, /\bRecordDocument\b/u, `${file} does not import RecordDocument from field-render`);
    assert.match(importBlock, /\bisFileField\b/u, `${file} does not import isFileField`);
    const at = source.indexOf('renderValue={(field, value) => {');
    assert.ok(at > 0, `${file} no longer hands RecordFields a renderValue`);
    const renderValue = source.slice(at, source.indexOf('return <FieldValue field={field} value={value} />;', at));
    assert.match(renderValue, /if \(isFileField\(field\.type\)\) \{\s*return <RecordDocument field=\{field\} value=\{value\} \/>;/u,
      `${file}: a file column does not reach RecordDocument inside renderValue`);
    // Pinned in front of the relation-picture branch, which ends at FieldValue as well.
    assert.ok(renderValue.indexOf('<RecordDocument') < renderValue.indexOf('relationImage(field, value)'),
      `${file}: RecordDocument is behind the relation-picture branch`);
  }
  // A frame per row or card is a document fetch per row; the card, board, agenda, table
  // and dashboard surfaces keep the anchor.
  for (const file of ['record-cards.tsx', 'entity-list-view.tsx', 'record-agenda.tsx', 'dashboard-view.tsx', 'record-table.tsx', 'dashboard-summary.tsx']) {
    const source = await read(file);
    assert.doesNotMatch(source, /\bRecordDocument\b/u, `${file} embeds documents on a non-detail surface`);
    assert.doesNotMatch(source, /<iframe\b/u, `${file} draws an iframe`);
  }
  // `FieldValue` itself never frames: the surfaces that render through it are exactly the
  // ones that must not.
  const render = await read('field-render.tsx');
  const fieldValue = render.slice(render.indexOf('export function FieldValue('), render.indexOf('export function RecordDocument('));
  assert.doesNotMatch(fieldValue, /<iframe\b|documentPreviewOf/u, 'FieldValue frames a document, so every card and cell would');
});

test('a linked file carries download beside target=_blank and noopener; a url column does not', async () => {
  const source = await read('field-render.tsx');
  const anchor = source.slice(source.indexOf('if (href !== null) {'), source.indexOf('const geometry ='));
  assert.match(anchor, /\{\.\.\.\(href\.startsWith\('data:'\) \? \{ download: fileNameOf\(href\) \} : \{\}\)\}/u,
    'the stored-file download is no longer pinned as file-library-download.test.mjs expects');
  assert.match(anchor, /\{\.\.\.\(isFileField\(field\.type\) && \/\^https\?:\\\/\\\/\/iu\.test\(href\) \? \{ download: fileNameOf\(href\) \} : \{\}\)\}/u,
    'a linked file has no download attribute');
  assert.match(anchor, /target="_blank"\s+rel="noreferrer noopener"/u, 'the anchor lost target=_blank or noopener');
  assert.doesNotMatch(anchor, /\bdownload=\{fileNameOf\(href\)\}/u, 'download is set unconditionally, which would make a url column a save dialog');
});
