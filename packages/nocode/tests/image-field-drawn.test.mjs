import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fragment = (name) =>
  readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

// A photograph is drawn, never spelled -- on every surface, not on the three that each
// found it separately.
//
// The defect this pins: an entity declaring more than one `image` field. `imageFieldOf`
// picks exactly one, the card leads with that one, `entity-list-view` excludes that one
// from the summary rows -- and the second and third arrive at `FieldValue`, which had no
// image branch and so returned `formatFieldValue`'s idea of a picture, which is its URL.
// Measured on a delivered fitness console whose `ProgressRecord` declares 正面/侧面/背面
// 照片: the gallery card drew one photograph and printed two `https://images.unsplash.com/
// photo-1494790108377-…` strings underneath it, as labelled rows of the same card.
//
// Asserted on the mechanism rather than on the symptom: what makes the picture appear is
// that the image branch is reached *before* the anchor and the text return, which is the
// same ordering bug `record-table.tsx` records in its own comment (`index === 0` was
// checked before `isImageField`, so the fix one branch down never ran).
test('FieldValue draws an image field instead of printing its URL', async () => {
  const source = await fragment('field-render.tsx');
  const body = source.slice(source.indexOf('export function FieldValue'));
  assert.ok(body.length > 0, 'FieldValue is no longer exported from field-render.tsx');

  const imageBranch = body.indexOf('isImageField(field.type)');
  assert.ok(imageBranch > 0, 'FieldValue does not ask whether the field is an image');

  const thumb = body.indexOf('<RecordThumb');
  assert.ok(thumb > imageBranch && thumb - imageBranch < 400,
    'the image branch does not render a RecordThumb');

  // The two returns the image must win against. `formatFieldValue` is computed above the
  // branch (the anchor label needs it); what matters is that neither return is reached.
  for (const [label, marker] of [
    ['the file/link anchor', 'const href ='],
    // `dir="auto"` 是值自己决定书写方向那条改动加上的（见 field-value-direction.test.mjs）。
    // 这里钉的仍然是「图片分支排在纯文本出口之前」，标记跟着源码走。
    ['the plain text span', body.match(/<span dir="auto"[^>]*>\{text\}<\/span>/u)?.[0] ?? 'missing-plain-text-return'],
  ]) {
    const at = body.indexOf(marker);
    assert.ok(at > 0, `${label} is no longer in FieldValue`);
    assert.ok(imageBranch < at, `an image field reaches ${label} before it is drawn`);
  }

  // An unreachable or absent photograph falls back to what the table already shows for
  // the same case. Falling back to `text` would restore the whole defect for every record
  // whose picture 404s.
  const fallback = body.slice(thumb, thumb + 400);
  assert.match(fallback, /fallback=\{<span[^>]*>—<\/span>\}/u,
    'the image fallback is not a muted dash');
  assert.doesNotMatch(fallback, /\{text\}/u,
    'the image fallback prints the value as text, which is the URL');
});

// The fix only reaches those surfaces while they still route ordinary values through
// `FieldValue`. Each of these draws a declared column as a `dd` beside its `dt`, which is
// the pairing browser QA reads a bound value from -- and each one drew a URL there.
test('the card, board and agenda rows render values through FieldValue', async () => {
  for (const [file, surface] of [
    ['record-cards.tsx', 'the gallery card summary row'],
    ['entity-view-adapters.tsx', 'the board card and agenda row'],
  ]) {
    const source = await fragment(file);
    assert.match(source, /<FieldValue field=\{field\} value=\{record\[field\.name\]\} \/>/u,
      `${surface} no longer renders its value through FieldValue`);
  }
});
