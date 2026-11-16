// 超过上限的照片要先缩再传,而不是被顶回去 —— 以及相机是第二个控件,不是第一个控件上的属性。
//
// 这条上限原先是一道闸:`file.size > MAX_UPLOAD_BYTES` 直接回一句「文件超过 4 MB」。而一张
// 手机直出的照片常年 3–8 MB,于是任何一个带 `image` 列的生成产品,只要用户拿手机拍一张传上去
// 就在这里被拒,而他手上没有任何缩图的办法。实测:一张 37.4 MB 的 JPEG 从「被拒绝」变成
// 「缩到 2.5 MB 的 WebP 并入库」,页面同时说明它缩过。
//
// `capture` 写在同一个 input 上会**替换**掉相册 —— 手机端直接开摄像头,再也选不到已有照片。
// 所以两条来路各一个入口。判据读的是这两件事的机制,不是它们的输出:一份源码里如果 size 判断
// 又跑到 shrink 前面去,或者 `capture` 又搬回主 input 上,这里就红。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { forgeFile } from './paths.mjs';

const form = readFileSync(await forgeFile('templates/web-db-user/client/src/components/structures/entity-form.tsx'), 'utf8');
const copy = readFileSync(await forgeFile('templates/web-db-user/client/src/components/structures/entity-form-copy.ts'), 'utf8');

test('an oversized image is shrunk before the size verdict, not refused by it', () => {
  const shrink = form.indexOf('shrinkImage(original)');
  const verdict = form.indexOf('await uploadProblem(file, isImage)');
  assert.ok(shrink > 0, '没有缩图这条路 —— 超限的照片又变回一句拒绝');
  assert.ok(verdict > shrink,
    '缩图必须发生在 uploadProblem 之前:判在前面就等于闸还在,缩了也没人看');
  assert.match(form, /if \(isImage && original\.size > MAX_UPLOAD_BYTES\)/u,
    '只对图片缩:一份 PDF、一份扫描件没有「缩一缩」这回事');
  assert.match(form, /setProblem\(shrank \?/u,
    '缩过要说一声 —— 悄悄换掉用户挑的那张图,和悄悄拒绝一样都是页面知道而人不知道');
  // 画布重编码出来的是新格式,文件名必须跟着换扩展名,否则名字说 png、字节说 jpeg,
  // 会被 classifyUpload 的魔数校验判成「类型不符」,缩图反而成了新的拒绝理由。
  assert.match(form, /`\$\{base\}\.\$\{extension\}`/u, '缩完要改扩展名,否则魔数校验判类型不符');
});

test('the camera is a second control, and only on image fields', () => {
  const main = form.slice(form.indexOf('data-qa-field={field.name}'), form.indexOf('data-qa-field={`${field.name}-camera`}'));
  assert.doesNotMatch(main, /capture=/u,
    'capture 写在主 input 上会替换掉相册,手机端再也选不到已有照片');
  assert.match(form, /isImage && \(\s*<label/u, '相机入口只给图片字段');
  assert.match(form, /capture="environment"/u, '第二个控件要真的开后置摄像头');
});

test('every locale carries the three new upload strings', () => {
  const blocks = copy.match(/"limits": "[^"]*"/gu) ?? [];
  assert.ok(blocks.length >= 12, `语言块只找到 ${blocks.length} 个,判据本身可能已经失效`);
  for (const key of ['camera', 'gallery', 'shrunk']) {
    const found = (copy.match(new RegExp(`"${key}":`, 'gu')) ?? []).length;
    assert.equal(found, blocks.length,
      `${key} 只写了 ${found} 处而语言有 ${blocks.length} 种 —— 缺的那几种会静默落回英文`);
  }
  assert.match(copy, /shrunk: \(size: number\)/u, 'shrunk 没有导出给组件,写了也读不到');
});
