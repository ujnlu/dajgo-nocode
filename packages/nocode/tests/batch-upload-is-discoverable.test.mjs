// 多图上传这个能力,每一层都建好了,只有作者读的那一层没写。
//
// `field.batchUpload === true` 在 `entity-form.tsx` 里同时打开相册与相机两个 input 的
// `multiple`,把上限提到 8,并按文件数画缩略图;`domain-plan.mjs` 编译它;
// `open-shell.mjs` 的投影白名单把它送进 `contract.ts`。三层都在。
//
// 而 `nocode payload derive` —— 作者写载荷时唯一会读的那份契约 —— 一个字都没提它。
// 于是一份逐字写着「图片（多张）」「图片字段支持上传多张图片」的请求,交付出来的是
// 一个单文件 input:能力在,发现不了。这一族缺陷的判据不是「代码里有没有」,
// 而是「作者读得到读不到」。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { repoFile } from './paths.mjs';
const read = async rel => readFileSync(await repoFile(rel), 'utf8');

test('batchUpload 在作者读的那份契约里', async () => {
  const { payloadHelp } = await import(pathToFileURL(await repoFile('new-sKills/scripts/payload-help.mjs')).href);
  // 读的是 `derive` 那一份 —— 作者写领域载荷时跑的就是 `nocode payload derive`。
  const doc = payloadHelp('derive');
  assert.ok(doc, 'payload-help 必须能答出 derive 的那份契约');
  assert.ok(typeof doc.batchUpload === 'string' && doc.batchUpload.length > 80,
    'batchUpload 要有自己的条目 —— 能力建好了却没写进这里,就等于不存在');
  assert.match(doc.batchUpload, /image/u, '它只对 image 字段成立,条目要说出来');
});

test('三层实现都还在,文档指的不是一个空壳', async () => {
  // 文档写了而实现没了,比不写更糟:作者会照着写一个静默无效的键。三层各钉一条。
  assert.match(await read('new-sKills/templates/web-db-user/client/src/components/structures/entity-form.tsx'),
    /field\.batchUpload === true/u, '表单层:multiple 由这个键决定');
  assert.match(await read('new-sKills/scripts/open-shell.mjs'),
    /batchUploadOf\(field\)/u, '投影层:白名单里要放行它(两种拼法、image 与 file 都经 batchUploadOf)');
  assert.match(await read('assets/manus-web-dev/scripts/domain-plan.mjs'),
    /batchUpload/u, '编译层:载荷里的键要进 domain plan');
});
