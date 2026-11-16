// 一个上传能被相信的三件事:它说自己是什么(MIME)、它叫什么(扩展名)、以及它实际上是什么
// (头几个字节)。校验只做过大小 —— 一份交付的纪念门户被验收要求把三者一起验:
// 「对上传内容同时验证 MIME、文件签名和扩展名，并保持现有大小拒绝反馈」。
//
// 断言跑在真实字节上,不是跑在组件源码的正则上。规则住在 `upload-signature.ts` 就是为了这个。
import assert from 'node:assert/strict';
import test from 'node:test';

import { classifyUpload, extensionOf } from
  '../templates/web-db-user/client/src/components/structures/upload-signature.ts';

const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const asImage = { isImage: true, imageMimes: IMAGE_MIMES };
const asFile = { isImage: false, imageMimes: IMAGE_MIMES };

const head = (...bytes) => new Uint8Array([...bytes, ...Array(16 - bytes.length).fill(0)]);
const PNG = head(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = head(0xff, 0xd8, 0xff, 0xe0);
const GIF = head(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
const PDF = head(0x25, 0x50, 0x44, 0x46, 0x2d);
const ZIP = head(0x50, 0x4b, 0x03, 0x04);
// `RIFF` then four length bytes then `WEBP` — the marker is at offset 8, not adjacent.
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0, 0, 0, 0,
]);
// An MS-DOS executable. This is the file the review is about.
const EXE = head(0x4d, 0x5a, 0x90, 0x00);

test('an image field takes the three formats its picker offers', () => {
  assert.deepEqual(classifyUpload(PNG, 'photo.png', 'image/png', asImage), { ok: true });
  assert.deepEqual(classifyUpload(JPEG, 'photo.jpg', 'image/jpeg', asImage), { ok: true });
  assert.deepEqual(classifyUpload(JPEG, 'photo.jpeg', 'image/jpeg', asImage), { ok: true });
  assert.deepEqual(classifyUpload(WEBP, 'photo.webp', 'image/webp', asImage), { ok: true });
});

// The incident. Both claims say PNG and neither is evidence; the first two bytes are `MZ`.
test('an executable renamed as an image is refused however it announces itself', () => {
  assert.deepEqual(
    classifyUpload(EXE, 'photo.png', 'image/png', asImage),
    { ok: false, reason: 'not-an-image' },
  );
});

// A real image, in a format the control does not offer. Refused for what it is, not for
// what it is called — renaming it to `.png` changes nothing.
test('an image the picker does not accept is still refused', () => {
  assert.deepEqual(
    classifyUpload(GIF, 'photo.gif', 'image/gif', asImage),
    { ok: false, reason: 'not-an-image' },
  );
  assert.deepEqual(
    classifyUpload(GIF, 'photo.png', 'image/png', asImage),
    { ok: false, reason: 'not-an-image' },
  );
});

test('a real PNG carrying the wrong extension is a file pretending', () => {
  assert.deepEqual(
    classifyUpload(PNG, 'photo.jpg', 'image/png', asImage),
    { ok: false, reason: 'disagrees', actual: 'PNG', claimed: '.jpg' },
  );
});

test('a real PNG announcing the wrong MIME is the same pretence', () => {
  assert.deepEqual(
    classifyUpload(PNG, 'photo.png', 'image/jpeg', asImage),
    { ok: false, reason: 'disagrees', actual: 'PNG', claimed: 'image/jpeg' },
  );
});

// A `file` column is not an image column: a PDF is an ordinary attachment there and the
// image table has nothing to say about it.
test('a file field takes what an image field will not, and still checks agreement', () => {
  assert.deepEqual(classifyUpload(PDF, 'contract.pdf', 'application/pdf', asFile), { ok: true });
  assert.deepEqual(
    classifyUpload(PDF, 'contract.docx', 'application/pdf', asFile),
    { ok: false, reason: 'disagrees', actual: 'PDF', claimed: '.docx' },
  );
  assert.deepEqual(
    classifyUpload(PDF, 'contract.pdf', 'application/pdf', asImage),
    { ok: false, reason: 'not-an-image' },
    'the same bytes, refused on an image field',
  );
});

// Every Office document is a zip, and the browser reports the Office MIME for it. Checking
// the MIME against `application/zip` would refuse every .docx ever uploaded, which is why
// that family declares no MIME to check.
test('an Office document is a zip, and is not refused for saying otherwise', () => {
  const office = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  assert.deepEqual(classifyUpload(ZIP, 'template.docx', office, asFile), { ok: true });
  assert.deepEqual(classifyUpload(ZIP, 'export.xlsx', '', asFile), { ok: true });
  assert.deepEqual(classifyUpload(ZIP, 'bundle.zip', 'application/zip', asFile), { ok: true });
  assert.deepEqual(
    classifyUpload(ZIP, 'notes.pdf', 'application/pdf', asFile),
    { ok: false, reason: 'disagrees', actual: 'ZIP', claimed: '.pdf' },
  );
});

// The floor. CSV, plain text and JSON have no magic number, and refusing what this table
// cannot name would refuse the ordinary attachment a `file` column exists for.
test('a format with no signature to read is allowed through on a file field', () => {
  const csv = new Uint8Array([...Buffer.from('name,total\nA,1\n', 'utf8'), 0, 0]);
  assert.deepEqual(classifyUpload(csv, 'rows.csv', 'text/csv', asFile), { ok: true });
  assert.deepEqual(classifyUpload(csv, 'rows.txt', 'text/plain', asFile), { ok: true });
  assert.deepEqual(
    classifyUpload(csv, 'rows.csv', 'text/csv', asImage),
    { ok: false, reason: 'not-an-image' },
    'the same unknown bytes are a refusal where the table is complete',
  );
});

// A file with no extension at all states one claim fewer, and one claim fewer is not a
// disagreement — the signature still has to be an accepted image on an image field.
test('a missing extension or MIME is not a mismatch', () => {
  assert.deepEqual(classifyUpload(PNG, 'photo', 'image/png', asImage), { ok: true });
  assert.deepEqual(classifyUpload(PNG, 'photo.png', '', asImage), { ok: true });
  assert.deepEqual(classifyUpload(PNG, 'photo', '', asImage), { ok: true });
  assert.equal(extensionOf('photo'), '');
  assert.equal(extensionOf('.gitignore'), '', 'a dotfile is a name, not an extension');
  assert.equal(extensionOf('archive.tar.gz'), 'gz');
  assert.equal(extensionOf('PHOTO.PNG'), 'png');
});
