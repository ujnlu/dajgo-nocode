import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ADAPTER = path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain');
let uploadValueProblem;

test.before(async () => {
  register('./adapter-resolver.mjs', import.meta.url);
  ({ uploadValueProblem } = await import(path.join(ADAPTER, 'upload-values.ts')));
});

const field = (sourceType, label = '附件') => ({ name: 'upload', label, sourceType, logicalType: 'string', nullable: true });
const value = (mime, name, bytes, digest = null) => `data:${mime};name=${encodeURIComponent(name)}`
  + `${digest ? `;sha256=${digest}` : ''};base64,${Buffer.from(bytes).toString('base64')}`;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const PDF = Buffer.from('%PDF-1.7\nhello');
const EXE = Buffer.from([0x4d, 0x5a, 0x90, 0x00, ...Buffer.alloc(20)]);

test('an executable renamed to PNG is refused by server validation', () => {
  assert.match(uploadValueProblem(field('image', '照片'), value('image/png', 'photo.png', EXE)), /文件头|signature/iu);
});

test('a valid PDF with a matching digest passes server validation', () => {
  assert.equal(uploadValueProblem(field('file'), value('application/pdf', 'contract.pdf', PDF, sha256(PDF))), null);
});

test('a bad digest and an oversized upload are refused before storage', () => {
  assert.match(uploadValueProblem(field('file'), value('application/pdf', 'contract.pdf', PDF, '0'.repeat(64))), /哈希|digest/iu);
  const tooLarge = Buffer.alloc(4 * 1024 * 1024 + 1, 0x61);
  assert.match(uploadValueProblem(field('file'), value('text/plain', 'large.txt', tooLarge)), /4MB|too large/iu);
});

test('known formats require a declared MIME and filename extension', () => {
  const digest = sha256(PDF);
  assert.match(uploadValueProblem(field('file'), value('', 'contract.pdf', PDF, digest)), /MIME/iu);
  assert.match(uploadValueProblem(field('file'), value('application/pdf', '', PDF, digest)), /扩展名|filename/iu);
});

test('malformed encoded filenames return a validation problem instead of throwing', () => {
  const malformed = `data:application/pdf;name=%E0%A4%A;sha256=${sha256(PDF)};base64,${PDF.toString('base64')}`;
  assert.doesNotThrow(() => uploadValueProblem(field('file'), malformed));
  assert.match(uploadValueProblem(field('file'), malformed), /data URL|文件名/iu);
});

test('unsigned ordinary files are limited to recognized text formats', () => {
  const text = Buffer.from('hello');
  assert.equal(uploadValueProblem(field('file'), value('text/plain', 'notes.txt', text, sha256(text))), null);
  assert.match(uploadValueProblem(field('file'), value('application/octet-stream', 'payload.bin', text, sha256(text))), /文件头|format|格式/iu);
});

// A declared origin list *narrows* an image field; it is not the only way to permit an
// address. It used to be: absence meant "refuse every address", and since no generator
// emits the declaration, that made every remote image unwritable — while the fixture
// seeder reached the same column through SQL. Products then rendered photographs they
// returned 400 on every re-save of. So the property under test is the allow-list being
// authoritative *where a contract writes one*, not absence being a denial.
test('a declared origin list confines an image field to exactly those HTTPS origins', () => {
  const image = { ...field('image'), validation: { remoteOrigins: ['https://images.example.test'] } };
  assert.equal(uploadValueProblem(image, 'https://images.example.test/generated/qr.png?data=record-1'), null);
  for (const url of [
    'http://images.example.test/qr.png',
    'https://images.example.test.attacker.test/qr.png',
    'https://images.example.test@attacker.test/qr.png',
    'https://user:password@images.example.test/qr.png',
    'https://images.example.test:8443/qr.png',
    'javascript:alert(1)',
    // An origin nobody named. This is the assertion that earns the declaration its keep:
    // naming hosts must exclude the rest, or a contract that carefully writes a list ends
    // up strictly wider than one that writes none.
    'https://images.unsplash.com/photo-1560472354',
  ]) assert.ok(uploadValueProblem(image, url), url);
  // A file field follows the same list once the contract writes one for it, and stays bytes-only
  // without it (the case below, `a file field refuses an https address until…`, pins the rest).
  assert.equal(uploadValueProblem({ ...image, sourceType: 'file' }, 'https://images.example.test/qr.png'), null);
  assert.ok(uploadValueProblem({ ...field('file'), sourceType: 'file' }, 'https://images.example.test/qr.png'));
  assert.ok(uploadValueProblem(image, value('image/png', 'photo.png', EXE, sha256(EXE))));
  assert.ok(uploadValueProblem({ ...image, validation: { remoteOrigins: ['https://images.example.test/path'] } }, 'https://images.example.test/qr.png'));
});

test('an undeclared image field takes any credential-free HTTPS address and nothing else', () => {
  const image = field('image', '主照片');
  // Catalogue photographs and self-generated QR codes are addresses, not uploaded bytes;
  // the seeder and the product's own derive step both write them.
  assert.equal(uploadValueProblem(image, 'https://images.unsplash.com/photo-1560472354?w=800'), null);
  assert.equal(uploadValueProblem(image, 'https://api.qrserver.com/v1/create-qr-code/?data=record-1'), null);
  // The default permits one square only: `image`, `https:`, no credentials.
  for (const url of [
    'http://images.unsplash.com/photo-1560472354',
    'https://user:password@images.unsplash.com/photo-1',
    'https://:password@images.unsplash.com/photo-1',
    'javascript:alert(1)',
    'ftp://images.unsplash.com/photo-1',
  ]) assert.ok(uploadValueProblem(image, url), url);
  // A `file` field holds the bytes this server received, never an address it would fetch.
  assert.ok(uploadValueProblem(field('file', '合同'), 'https://files.example.test/contract.pdf'));
  // Widening reached addresses, not bad bytes: every data-URL check still applies.
  assert.ok(uploadValueProblem(image, value('image/png', 'photo.png', EXE, sha256(EXE))));
  assert.ok(uploadValueProblem(image, 'data:image/png;base64,!!!not base64!!!'));
  assert.ok(uploadValueProblem(image, '既不是地址也不是 data URL'));
  assert.ok(uploadValueProblem(image, { url: 'https://images.unsplash.com/photo-1' }));
});

test('MP4 attachments require an MP4 file type, matching claims and digest', () => {
  const mp4 = Buffer.from([0, 0, 0, 24, ...Buffer.from('ftypisom'), 0, 0, 0, 0, ...Buffer.from('isommp42')]);
  const upload = (mime, name, bytes = mp4) => value(mime, name, bytes, sha256(bytes));
  assert.equal(uploadValueProblem(field('file'), upload('video/mp4', 'training.mp4')), null);
  assert.match(uploadValueProblem(field('image'), upload('video/mp4', 'training.mp4')), /图片/u);
  assert.match(uploadValueProblem(field('file'), upload('image/png', 'training.png')), /扩展名|MIME/u);
  const disguised = Buffer.from(mp4);
  disguised.write('avif', 8);
  assert.match(uploadValueProblem(field('file'), upload('video/mp4', 'training.mp4', disguised)), /格式/u);
});

// A `file` column links documents it does not host only when the contract says so: the
// legacy-attachment import (「从既有观测中提取照片、视频、文档附件」) arrives as addresses on the
// old host, and refusing every address left that column empty on every imported row.
test('a file field refuses an https address until the contract names remote origins, then accepts exactly those', () => {
  assert.match(uploadValueProblem(field('file'), 'https://archives.example.test/crue-1937.pdf'), /data URL/iu);
  const declared = { ...field('file'), validation: { remoteOrigins: ['https://archives.example.test'] } };
  assert.equal(uploadValueProblem(declared, 'https://archives.example.test/crue-1937.pdf'), null);
  assert.match(uploadValueProblem(declared, 'https://elsewhere.example.test/crue-1937.pdf'), /https|地址/iu);
  assert.match(uploadValueProblem(declared, 'http://archives.example.test/crue-1937.pdf'), /https|地址/iu);
  assert.match(uploadValueProblem(declared, 'https://user:pw@archives.example.test/crue-1937.pdf'), /https|地址/iu);
  const any = { ...field('file'), validation: { remoteOrigins: ['*'] } };
  assert.equal(uploadValueProblem(any, 'https://any-host.example.test/doc.pdf'), null);
  assert.match(uploadValueProblem(any, 'http://any-host.example.test/doc.pdf'), /https|地址/iu);
  // bytes still work exactly as before on a declared field
  assert.equal(uploadValueProblem(declared, value('application/pdf', 'contract.pdf', PDF, sha256(PDF))), null);
});
