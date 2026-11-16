// A `file` column that is meant to hold a font must be able to hold one.
//
// `upload-values.ts` decides by file signature, and its own comment already argues the
// shape of this defect for audio: five image formats, one video, three documents,
// zero audio -- "not a decision, a missing cell". Fonts were the next empty cell.
// Measured on QrCard (frappe-light-b-plus-c-01, 2026-09-06): the request asks for
// an `assets/fonts` folder and custom font upload, the contract declares
// `CompanyTheme.customFont: file`, and a real FreeSerif.ttf came back as
// "unrecognised file signature or text format" -- with typecheck, build and every
// static gate green.
//
// Asserted over the real magic numbers rather than over the table's text, so a future
// edit that keeps the row but breaks the predicate still fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { sharedFile } from './paths.mjs';

// `tests/paths.mjs`，不是 `../../..`：后者只在开发检出里解析得到，装好的技能里这个文件
// 不在那个相对位置上（`package-completeness` 的路径检查钉的就是这条）。
const SOURCE = readFileSync(await sharedFile(
  'ProviderAdapters', 'local-sqlite', 'server', 'manus-domain', 'upload-values.ts',
), 'utf8');

/** The row's own predicate, lifted out of the table so the test evaluates the real thing. */
function predicateFor(label) {
  const at = SOURCE.indexOf("label: '" + label + "'");
  assert.ok(at > 0, 'no signature row for ' + label);
  const from = SOURCE.indexOf('matches:', at);
  const body = SOURCE.slice(from + 'matches:'.length, SOURCE.indexOf('},', from)).trim();
  return new Function('Buffer', 'return (' + body + ');')(Buffer);
}

const HEADS = {
  TTF: [Buffer.from([0x00, 0x01, 0x00, 0x00, 0x00, 0x0c]), Buffer.from('true  '), Buffer.from('ttcf  ')],
  OTF: [Buffer.from('OTTO  ')],
  WOFF: [Buffer.from('wOFF  ')],
  WOFF2: [Buffer.from('wOF2  ')],
};

test('every font container the web accepts has a signature row', () => {
  for (const [label, heads] of Object.entries(HEADS)) {
    const matches = predicateFor(label);
    for (const head of heads) assert.equal(matches(head), true, label + ' head ' + head.subarray(0, 4).toString('latin1'));
  }
});

test('a font predicate does not accept a document, an image or an executable', () => {
  const decoys = [
    Buffer.from('%PDF-1.4'),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]),
    Buffer.from('PKabcd'),
  ];
  for (const label of Object.keys(HEADS)) {
    const matches = predicateFor(label);
    for (const decoy of decoys) assert.equal(matches(decoy), false, label + ' accepted ' + decoy.subarray(0, 4).toString('latin1'));
  }
});

test('the rows carry the extensions and MIME types a browser sends', () => {
  for (const [label, extension] of [['TTF', "'ttf'"], ['OTF', "'otf'"], ['WOFF', "'woff'"], ['WOFF2', "'woff2'"]]) {
    const at = SOURCE.indexOf("label: '" + label + "'");
    const row = SOURCE.slice(at, SOURCE.indexOf('matches:', at));
    assert.ok(row.includes(extension), label + ' row is missing extension ' + extension);
    assert.match(row, /mimes: \[[^\]]*font\//u, label + ' row names no font/* MIME');
  }
});
