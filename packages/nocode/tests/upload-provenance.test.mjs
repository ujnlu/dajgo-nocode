// 存下来的文件能不能被复核。
//
// 一份合同控制台的验收要的是「保存可校验 MIME/哈希的原始合同文件」。MIME 那一半早就在
// (`classifyUpload` 连魔数一起验),哈希这一半此前完全没有:上传是内联 data URL,字节和
// 记录一起走,没有对象存储可问「读回来的还是当初写进去的那一个吗」。
//
// 判断层是纯字符串函数,所以规则是跑出来的,不是正则扫源码看出来的。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

// 走 `templateFile()` 而不是写死相对路径:装好的技能里 forge 在 `vendor/dajgo-forge/` 下,
// 一个 `../../../new-sKills` 在那里指向不存在的地方,而这个文件是随技能一起打包的。
import { pathToFileURL } from 'node:url';
import { templateFile } from './paths.mjs';

const { fileDigestOf, filePayloadOf, withFileDigest } = await import(pathToFileURL(
  await templateFile('client', 'src', 'components', 'structures', 'upload-signature.ts'),
).href);

const payload = Buffer.from('合同正文').toString('base64');
const url = `data:application/pdf;name=%E5%90%88%E5%90%8C.pdf;base64,${payload}`;

test('指纹挂在值上，文件仍然打得开——它只是一个普通的 data-URL 参数', () => {
  const digest = createHash('sha256').update('x').digest('hex');
  const stored = withFileDigest(url, digest);
  assert.ok(stored.startsWith('data:application/pdf;'));
  assert.ok(stored.includes(';base64,'), 'base64 段必须还在,否则浏览器打不开');
  assert.equal(filePayloadOf(stored), payload, '负载一个字节都不能动');
  assert.equal(fileDigestOf(stored), digest);
});

test('名字和指纹并存，互不吃掉对方', () => {
  const digest = createHash('sha256').update('y').digest('hex');
  const stored = withFileDigest(url, digest);
  assert.match(stored, /;name=%E5%90%88%E5%90%8C\.pdf/u);
  assert.equal(fileDigestOf(stored), digest);
});

test('算不出指纹时原样返回——不写一个假的', () => {
  assert.equal(withFileDigest(url, ''), url);
  assert.equal(withFileDigest(url, 'not-a-digest'), url);
  assert.equal(withFileDigest(url, 'AB'.repeat(32)), url, '十六进制要小写定长,大写不收');
  assert.equal(fileDigestOf(url), null, '没有指纹就是 null,不是空串');
});

test('存下来的值真的能被独立复核一遍', () => {
  const bytes = Buffer.from('这是合同的字节');
  const real = createHash('sha256').update(bytes).digest('hex');
  const stored = withFileDigest(`data:application/pdf;base64,${bytes.toString('base64')}`, real);
  // 复核方拿到的只有这个字符串：把负载解出来重算，应当对得上。
  const recomputed = createHash('sha256')
    .update(Buffer.from(filePayloadOf(stored), 'base64'))
    .digest('hex');
  assert.equal(recomputed, fileDigestOf(stored));
});

test('不是 data URL 的值（签名链接）不假装有指纹', () => {
  assert.equal(fileDigestOf('https://example.com/a.pdf?sig=1'), null);
  assert.equal(filePayloadOf('https://example.com/a.pdf?sig=1'), null);
});
