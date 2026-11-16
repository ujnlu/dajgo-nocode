// `batchUpload: "records"` 在 file 字段上:服务端对数组逐个按单文件的规矩查,上限按类型。
//
// 此前 upload-values 只对 `image` 且 `batchUpload === true` 放行数组;一个声明了文件批量的
// 上传台发出三个文件,第一行就撞 `upload.notDataUrl`。这里真跑适配器的校验函数,不读源码。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');
const unsupported = process.features.typescript ? false : 'this Node has no built-in TypeScript stripping';
let values = null;
test.before(async () => { if (unsupported) return; register('./adapter-resolver.mjs', import.meta.url); values = await import(path.join(ADAPTER, 'upload-values.ts')); });

import { createHash } from 'node:crypto';
const bytes = Buffer.from('hello world');
// 可存的 data URL 要三样:扩展名、SHA-256、字节 —— 与浏览器发出的完全一样。
const text = `data:text/plain;name=a.txt;sha256=${createHash('sha256').update(bytes).digest('hex')};base64,${bytes.toString('base64')}`;
const fileField = { name: 'doc', label: '文件', sourceType: 'file', logicalType: 'string', nullable: true, batchUpload: 'records' };

test('a file field declared batchUpload "records" accepts a list and checks every entry', { skip: unsupported }, () => {
  assert.equal(values.uploadValueProblem(fileField, [text, text]), null);
  const problem = values.uploadValueProblem(fileField, [text, 'not-a-data-url']);
  assert.ok(problem, 'a bad entry inside the list is still refused');
});

test('the file batch limit is wider than the image one, and both refuse past it', { skip: unsupported }, () => {
  assert.equal(values.batchLimitFor('file'), 12);
  assert.equal(values.batchLimitFor('image'), 8);
  assert.equal(values.uploadValueProblem(fileField, Array.from({ length: 12 }, () => text)), null);
  assert.ok(values.uploadValueProblem(fileField, Array.from({ length: 13 }, () => text)), '13 files is over the file limit');
});

test('a file field without batchUpload still refuses a list', { skip: unsupported }, () => {
  assert.ok(values.uploadValueProblem({ ...fileField, batchUpload: undefined }, [text]));
});
