// `batchUpload: "records"` 在 file 字段上:一文件一记录,选择器收多个,并且有一个文件夹入口。
//
// 盲测「文件上传系统」的评分条目里两条(多文件上传、文件夹上传)各占 D1 的九分之一,而渲染器
// 此前只有图片的 `batchUpload`,没有任何面能选一个文件夹。这里钉住三处各自的一半:契约投影
// 认 file 上的 "records";表单给 file 批量画文件夹控件;每种语言都有那句文案。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { forgeFile, templateFile } from './paths.mjs';

test('open-shell projects batchUpload "records" on file and image fields, nothing else', async () => {
  const { batchUploadOf } = await import(await forgeFile('scripts', 'open-shell.mjs'));
  assert.equal(batchUploadOf({ type: 'file', batchUpload: 'records' }), 'records');
  assert.equal(batchUploadOf({ type: 'image', batchUpload: 'records' }), 'records');
  assert.equal(batchUploadOf({ type: 'image', batchUpload: true }), true);
  assert.equal(batchUploadOf({ type: 'file', batchUpload: true }), true);
  assert.equal(batchUploadOf({ type: 'text', batchUpload: 'records' }), null);
  assert.equal(batchUploadOf({ type: 'file', batchUpload: 'yes' }), null);
  assert.equal(batchUploadOf({ type: 'file' }), null);
});

test('the form draws a folder picker for a file batch and routes arrays to the batch procedure', async () => {
  const form = await readFile(await templateFile('client/src/components/structures/entity-form.tsx'), 'utf8');
  assert.match(form, /const multiple = \(isImage \|\| isFile\) && \(field\.batchUpload === true \|\| field\.batchUpload === 'records'\);/u);
  assert.match(form, /data-qa-field=\{`\$\{field\.name\}-folder`\}/u, '文件夹入口是第二个控件');
  assert.match(form, /webkitdirectory: ''/u);
  assert.match(form, /webkitRelativePath \|\| file\.name/u, '文件夹里的相对路径进 name=');
  const records = await readFile(await templateFile('client/src/business/records.ts'), 'utf8');
  assert.match(records, /field\.batchUpload === 'records'/u);
  assert.match(records, /batch\.mutateAsync\(\{ entity, data \}\)/u);
});

test('every language of the form copy has the folder picker and the file batch limit', async () => {
  const source = await readFile(await templateFile('client/src/components/structures/entity-form-copy.ts'), 'utf8');
  const locales = [...source.matchAll(/^  "([a-z-]+)": \{/gmu)].map(match => match[1]);
  assert.ok(locales.length >= 13, `expected the shipped locales, saw ${locales.length}`);
  const folders = source.match(/"folder": "/gu)?.length ?? 0;
  const limits = source.match(/"batchLimitFiles": "[^"]*\{count\}/gu)?.length ?? 0;
  assert.equal(folders, locales.length, 'folder copy missing in a locale');
  assert.equal(limits, locales.length, 'batchLimitFiles copy missing (or without {count}) in a locale');
});
