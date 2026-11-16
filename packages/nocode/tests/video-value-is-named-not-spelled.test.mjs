import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fragment = (name) =>
  readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

// The photograph defect (`image-field-drawn.test.mjs`) one type over, and it outlived
// that fix because `video` is neither a file nor a link: `FieldValue` computes `href`
// only for those two, so a `video` value walked past every branch and ended at the plain
// text return that spells it.
//
// `RecordVideo` embeds a player and is wired to the two detail surfaces —
// `entity-detail-view.tsx` and `record-detail-dialog.tsx` — and those are the only two
// callers it ever got. Every caller that renders through `FieldValue` (the card summary
// row, the board card, the agenda row) printed the address instead. Measured on a
// delivered personal-brand site whose music page *is* that column: `judge --url` scored
// `rawValue/major` on all four viewports, evidence
// `https://www.youtube.com/watch?v=…`; the same run scored 100 with no findings once the
// branch existed.
//
// A name, not a player: an embed per card is a network request and a 16:9 block per row,
// and the record's own detail surface is one click away and already embeds.
test('FieldValue names a video field instead of printing its URL', async () => {
  const source = await fragment('field-render.tsx');
  const body = source.slice(source.indexOf('export function FieldValue'));
  assert.ok(body.length > 0, 'FieldValue is no longer exported from field-render.tsx');

  const videoBranch = body.indexOf('isVideoField(field.type)');
  assert.ok(videoBranch > 0, 'FieldValue does not ask whether the field is a video');

  // The two returns the video must win against — the same pair the image branch is
  // pinned in front of, for the same reason.
  for (const [label, marker] of [
    ['the file/link anchor', 'const href ='],
    ['the plain text span', body.match(/<span dir="auto"[^>]*>\{text\}<\/span>/u)?.[0] ?? 'missing-plain-text-return'],
  ]) {
    const at = body.indexOf(marker);
    assert.ok(at > 0, `${label} is no longer in FieldValue`);
    assert.ok(videoBranch < at, `a video field reaches ${label} before it is named`);
  }

  const branch = body.slice(videoBranch, videoBranch + 900);
  assert.match(branch, /WATCH_VIDEO/u, 'the video branch does not render the localized name');
  assert.match(branch, /safeHref\(value\)/u,
    'the video branch does not pass the value through safeHref, so a javascript: value would render');
  assert.doesNotMatch(branch.replace(/title=\{String\(value\)\}/u, ''), /\{text\}|\{value\}/u,
    'the video branch prints the value as its visible text, which is the address');
});

// The copy is a real translation table, not one English string. Every other reading in
// this file goes through `pick`, and a hard-coded label is the one thing that makes a
// non-English product read as half-translated.
test('the video reading is localized like every other reading in this file', async () => {
  const source = await fragment('field-render.tsx');
  const at = source.indexOf('const WATCH_VIDEO = pick({');
  assert.ok(at > 0, 'WATCH_VIDEO is not declared through pick()');
  const table = source.slice(at, source.indexOf('});', at));
  for (const tag of ['zh', 'en', 'pt', 'ar', 'ja', 'tr']) {
    assert.match(table, new RegExp(`(?:^|[\\s,{])'?${tag}'?:`, 'u'),
      `WATCH_VIDEO has no ${tag} reading`);
  }
});
