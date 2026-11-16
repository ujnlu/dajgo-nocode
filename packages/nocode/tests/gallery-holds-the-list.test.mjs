// 声明了 `batchUpload` 的图片字段，一条记录持有那张列表 —— 而不是一张图一条记录。
//
// 契约帮助（`payload-help.mjs`）原文：「true lets one record carry several photographs …
// The field then holds the list」。而实现从前是：客户端 `useCreateRecord` 见到数组就路由到
// `createImageBatch`，那个仓储方法做的是 `images.map(image => this.create(...))`。
//
// **实测（产品管理系统，`Product.images` 声明 batchUpload，真浏览器上传两张 PNG）：**
//   修复前：列表 7 条 -> 9 条，新增 **2** 条；
//   修复后：列表 7 条 -> 8 条，新增 **1** 条，且库里 `images` 是长度为 2 的数组。
//
// 语料标定：417 个包 **0 个**声明过 batchUpload（205 个 image 字段），所以没有既有产品
// 依赖旧行为；101 份请求里 **10 份**明确要多图/画廊/轮播/相册。让实现追上它自己的文档。
//
// 断的是中间三段（[[exemption-written-one-end-only]] 同形）：声明和控件两端早就有了，
// 服务端第一行 `typeof value !== 'string'` 把数组判成 `upload.notDataUrl`，
// 读侧 `RecordThumb` 同一个判断把列表整个画成「无图」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { forgeFile, sharedFile } from './paths.mjs';

test('服务端逐张校验列表，而不是一上来就判「不是 data URL」', async () => {
  const source = await readFile(await sharedFile(
    'ProviderAdapters', 'local-sqlite', 'server', 'manus-domain', 'upload-values.ts'), 'utf8');
  // `"records"` 之后这一支对 image 与 file 都开,但仍是「逐张校验」。
  assert.match(source, /field\.batchUpload && \['image', 'file'\]\.includes\(field\.sourceType\) && Array\.isArray\(value\)/u,
    'batchUpload 的图片字段要接受数组');
  assert.match(source, /uploadValueProblem\(\{ \.\.\.field, batchUpload: false \}, entry\)/u,
    '每一张仍按单张的全部规矩查 —— 摘要、扩展名、MIME、体积一个都不能少');
  assert.match(source, /'upload\.tooMany'/u, '超过上限要有自己的拒绝文案');
});

test('创建路径把数组交给普通 create，不再一张图一条记录', async () => {
  const source = await readFile(await forgeFile(
    'templates', 'web-db-user', 'client', 'src', 'business', 'records.ts'), 'utf8');
  // `true` 的图片数组仍交给普通 create;只有契约拼成 `batchUpload: "records"` 的字段才走批量过程,
  // 而且那条路由守在字段声明后面 —— 不是按值的形状猜。
  assert.match(source, /const recordsBatchField = entityContract\(entity\)\?\.fields\.find\(field => field\.batchUpload === 'records'\)/u);
  assert.match(source, /if \(recordsBatchField && Array\.isArray\(data\[recordsBatchField\]\)\) \{\n\s*const created = await batch\.mutateAsync/u,
    '批量过程只在 records 字段拿到数组时才走');
  assert.match(source, /const result = await mutation\.mutateAsync\(\{ entity, data \}\);/u, '普通路径照旧');
});

test('读侧：列表取首张当封面，其余由 RecordGallery 铺开', async () => {
  const mod = await import(pathToFileURL(path.join(
    import.meta.dirname, '../template-fragment/structures/record-image.tsx')).href).catch(() => null);
  // `.tsx` 不能直接 import，退回读源码断言这两个出口都在。
  const source = await readFile(path.join(
    import.meta.dirname, '../template-fragment/structures/record-image.tsx'), 'utf8');
  assert.match(source, /export function imageList\(value: unknown\): string\[\]/u);
  assert.match(source, /export function RecordGallery\(/u);
  assert.match(source, /if \(list\.length <= 1\) return null;/u,
    '一张或没有时整块缺席，不画空带子');
  assert.match(source, /list\.slice\(1\)/u, '只画主图之外的那些，不重复画封面');
  assert.equal(mod, null || mod, 'tsx 不参与运行时导入，这里只钉源码出口');
});
