// 银行对账单(.ofx / .qif)是没有签名的文本;浏览器给它们的 MIME 是空串或通用二进制。
// 原来 UNSIGNED_TEXT 只认 txt/md/csv/json/xml/kml,于是「支持文件上传(OFX/CSV)」的 OFX 一半
// 在产品自己的解析器看到它之前就被 `upload.unrecognizedText` 拒掉了。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sharedFile } from './paths.mjs';

const field = { name: 'arquivo', label: 'Extrato', sourceType: 'file', validation: {} };
const dataUrl = (name, mime, content) => {
  const bytes = Buffer.from(content, 'utf8');
  return `data:${mime};name=${encodeURIComponent(name)};sha256=${createHash('sha256').update(bytes).digest('hex')};base64,${bytes.toString('base64')}`;
};
const OFX = 'OFXHEADER:100\n<OFX><STMTTRN><DTPOSTED>20260829<TRNAMT>-89.90<MEMO>TARIFA</STMTTRN></OFX>';

test('.ofx / .qif 以空 MIME、通用二进制或注册过的 MIME 上传都被接受;别的无签名扩展名照旧拒绝', async () => {
  const { uploadValueProblem } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/upload-values.ts'));
  for (const mime of ['', 'application/octet-stream', 'application/x-ofx', 'text/plain']) {
    assert.equal(uploadValueProblem(field, dataUrl('extrato.ofx', mime, OFX)), null, `ofx with mime "${mime}"`);
  }
  assert.equal(uploadValueProblem(field, dataUrl('contas.qif', '', '!Type:Bank\nD09/01/2026\nT-45.90\n^')), null);
  assert.equal(uploadValueProblem(field, dataUrl('extrato.csv', 'text/csv', 'data;valor\n2026-09-01;10')), null, 'csv still accepted');
  assert.notEqual(uploadValueProblem(field, dataUrl('extrato.bin', '', OFX)), null, 'an unknown text extension is still refused');
  assert.notEqual(uploadValueProblem(field, dataUrl('extrato.ofx', 'image/png', OFX)), null, 'a wrong MIME on an ofx is still refused');
});
