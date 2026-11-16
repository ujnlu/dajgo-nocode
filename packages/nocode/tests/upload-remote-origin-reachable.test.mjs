// 播得进去的图片,写也必须写得进去 —— 反过来也一样。
//
// `validation.remoteOrigins` 是放行一个 HTTPS 图片地址的**唯一**条件,而它在整个语料里一处
// 生成器都不 emit(529 个源码文件里只有 1 处命中,在 md 里;生成物 `industry/*.json` 零命中)。
// 于是这条能力事实上不可达。同一时刻,fixture 播种器绕过 `uploadValueProblem` 直接往
// `mainPhoto` / `qrCodeUrl` 播了 20 个 unsplash / api.qrserver.com 的 HTTPS URL,全部写入
// 成功、`verify` 也过 —— 而**同一个字符串**经 mutation 一律 400。
//
// 「静态门全绿、真人一写就 400」就是这两件事凑出来的:一条声明得出、播得进去、写不进去的值。
//
// 哪一边是对的?播种那一边:一张目录里既有的照片、一张产品自己生成的二维码,都不是用户上传的
// 字节,要求它带 base64、SHA-256 和文件名扩展名是把两件不同的事按同一套规矩办。而校验那一边
// 的**存在**是对的 —— 用户真上传的字节必须逐项过。所以修的是那道门的可达性:一个不可达的
// 放行条件等于没有放行条件,而这里两边必须同真同假。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const { uploadValueProblem } = await import(pathToFileURL(path.join(DOMAIN, 'upload-values.ts')).href);

const image = extra => ({ name: 'mainPhoto', label: '主照片', sourceType: 'image', logicalType: 'image', ...extra });
const file = extra => ({ name: 'contract', label: '合同', sourceType: 'file', logicalType: 'file', ...extra });

// 一张真的 PNG,带上这套校验要求的每一样东西 —— 用户上传那一路的对照组。
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('the rest of a tiny png'),
]);
const upload = (bytes, name, mime) => `data:${mime};name=${encodeURIComponent(name)}`
  + `;sha256=${createHash('sha256').update(bytes).digest('hex')};base64,${bytes.toString('base64')}`;

const SEEDED = 'https://images.unsplash.com/photo-1560472354?auto=format&fit=crop&w=800&q=60';
const GENERATED_QR = 'https://api.qrserver.com/v1/create-qr-code/?data=https%3A%2F%2Fexample.test%2Fp%2Fa';

test('播种器播得进去的那种 HTTPS 图片地址,mutation 也收 —— 两边同真同假', () => {
  // 这是这条修复的核心。播种走 SQL 直写、不过这道门;mutation 过。同一个字符串在两条路上
  // 给相反的答案,产品于是「看起来有图、一编辑就 400」。
  assert.equal(uploadValueProblem(image(), SEEDED), null, '目录里既有的照片');
  assert.equal(uploadValueProblem(image(), GENERATED_QR), null, '产品自己生成的二维码');
});

test('声明了 remoteOrigins 的那条路照旧 —— 已有能力不许失效', () => {
  const declared = image({ validation: { remoteOrigins: ['https://images.example.test'] } });
  assert.equal(uploadValueProblem(declared, 'https://images.example.test/a.png'), null);
  // 声明是**收紧**,不是放宽:点了名之后,别的 origin 就不再放行了 —— 否则一份认真写了白名单
  // 的契约反而比不写的更宽,而那让这个字段彻底没有意义。
  assert.ok(uploadValueProblem(declared, SEEDED), '点了名之后别的 origin 该被拒');
});

test('放宽只到 https 图片这一格,不许溢出', () => {
  // http、带凭据、非图片字段 —— 这三样一样都不能跟着放开。
  assert.ok(uploadValueProblem(image(), 'http://images.unsplash.com/photo-1'), 'http 明文');
  assert.ok(uploadValueProblem(image(), 'https://user:pw@images.unsplash.com/photo-1'), '地址里带凭据');
  assert.ok(uploadValueProblem(image(), 'javascript:alert(1)'), '不是 http(s) 的 scheme');
  assert.ok(uploadValueProblem(image(), 'data:text/html;base64,PGh0bWw+'), '披着 data URL 的 HTML');
  // `file` 字段不跟着放开:一份合同、一张体检报告的内容必须是这台服务器收到的字节,
  // 而不是一个它去取的地址。
  assert.ok(uploadValueProblem(file(), 'https://files.example.test/contract.pdf'), 'file 字段不放行远程地址');
});

test('用户真上传的字节,逐项照旧过 —— 这道门的存在是对的', () => {
  assert.equal(uploadValueProblem(image(), upload(PNG, 'photo.png', 'image/png')), null);
  // 扩展名和文件头对不上。
  assert.ok(uploadValueProblem(image(), upload(PNG, 'photo.jpg', 'image/png')));
  // 可执行文件头。
  assert.ok(uploadValueProblem(image(), upload(Buffer.from('MZ executable'), 'photo.png', 'image/png')));
  // 哈希不匹配。
  const tampered = upload(PNG, 'photo.png', 'image/png').replace(/sha256=[0-9a-f]{64}/u, `sha256=${'0'.repeat(64)}`);
  assert.ok(uploadValueProblem(image(), tampered));
  // 写坏的 data URL 还是坏的 —— 放宽的是「地址」,不是「坏字节」。
  assert.ok(uploadValueProblem(image(), 'data:image/png;base64,!!!not base64!!!'));
  assert.ok(uploadValueProblem(image(), '既不是地址也不是 data URL'));
});

test('空值和非字符串照旧', () => {
  for (const empty of [null, undefined, '']) assert.equal(uploadValueProblem(image(), empty), null);
  assert.ok(uploadValueProblem(image(), { url: SEEDED }));
});
