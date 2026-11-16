// 手写签名板要两端都在：控件文件本身，和主表单里真实的挂载点。
//
// 这是 `multi-select-surfaces` 同一族的钉子：能力「在」不等于「接上了」——
// `upload-signature.ts` 校验在、表单在、而「手写」这条来路缺一块画布时，
// 一份写着「签字板绘制客户签名」的请求拿到的是一个文件选择器。
// 断言读真实源码里控件与挂载点的存在与形状，出口必须走 `accept()`（唯一的
// 上传校验入口），不允许第二条未经校验的写入路。
//
// 词表按 416 pack 语料标定过：11,073 个字段里命中 1 个（ServiceVisit.customerSignature
// 客户签名/file），零 `Firma`（德语公司名）误伤 —— 见判据文件头部的说明。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoFile } from './paths.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(root, '../..');
const read = async file => readFile(await repoFile(file), 'utf8');

const PAD = 'new-sKills/templates/web-db-user/client/src/components/structures/signature-pad.tsx';
const FORM = 'new-sKills/templates/web-db-user/client/src/components/structures/entity-form.tsx';

test('画板控件存在：canvas + 指针事件 + PNG File 出口', async () => {
  const source = await read(PAD);
  assert.match(source, /export function isSignatureField/u, '判据不是导出的纯函数');
  assert.match(source, /export function SignaturePad/u, '控件不在了');
  assert.match(source, /<canvas/u, '没有画布');
  assert.match(source, /onPointerDown/u, '没有指针按下');
  assert.match(source, /onPointerMove/u, '没有指针移动');
  assert.match(source, /toBlob\(/u, '不导出图片');
  assert.match(source, /image\/png/u, '导出的不是 PNG');
  assert.match(source, /new File\(/u, '出口不是 File —— 会绕开 accept() 的整条校验');
  assert.match(source, /touchAction: 'none'/u, '触屏会滚动页面而不是画线');
});

test('判据只认媒体类型上的签名词，德语公司名不命中', async () => {
  const source = await read(PAD);
  assert.match(source, /签名|signature/u, '签名词表不在了');
  assert.match(source, /\\bfirmas\?\\b/u, 'firma 不带词界会命中德语公司字段');
  assert.match(source, /logo/iu, '缺 logo 排除，图片字段「Firma Logo」会被画成签名板');
  assert.match(source, /SIGNABLE_TYPES/u, '缺类型门 —— 文本字段带「签名」也会长出画布');
});

test('主表单挂载了画板，且出口走同一个 accept()', async () => {
  const form = await read(FORM);
  assert.match(form, /from '\.\/signature-pad'/u, '表单没有引入画板');
  assert.match(form, /isSignatureField\(field\)/u, '挂载没有走判据');
  assert.match(form, /<SignaturePad/u, '画板没有渲染');
  assert.match(
    form,
    /onConfirm=\{file => \{ void accept\(\[file\]\); \}\}/u,
    '画板出口没有接回 accept() —— 校验、命名、指纹会整条丢失',
  );
  assert.match(form, /SIGNATURE_COPY/u, '画板文案没有跟 locale 判据');
});

// 笔迹先落，捕获后试 —— 顺序反了，签名板永远交不出签名。
//
// `setPointerCapture(pointerId)` 对一个运行时不认得的指针抛 `NotFoundError`。它原来排在
// `setStroked(true)` 之前，于是 `start` 整个中断：画布上什么都没有，「确认签名」停在
// disabled，页面不报任何错。实测于 light-web-hard-b-only-04（IT 工单台）同一页同一浏览器：
// Playwright 的 `page.mouse.down()`（CDP `Input.dispatchMouseEvent`）合成的指针不被认作活动
// 指针，修改前确认键 `enabled=false`，直接 `dispatchEvent(new PointerEvent('pointerdown'))`
// 为 true；修改后两条路都为 true。上一轮把这个差异记成了「无头环境画不出笔迹」的取证限制，
// 它不是取证限制：任何 id 不被认得的真实指针设备都会撞上同一条路。
//
// 断言写在**顺序**上，不写在「有没有 try」上：包一个 try 而仍然排在前面，笔迹照样丢。
test('setStroked 排在 setPointerCapture 之前，且捕获失败不中断这一笔', async () => {
  const source = await read(PAD);
  const start = /const start = \(event: ReactPointerEvent<HTMLCanvasElement>\) => \{[\s\S]*?\n  \};/u.exec(source)?.[0];
  assert.ok(start, '找不到 start 处理器');
  const stroked = start.indexOf('setStroked(true)');
  // 找**代码**里的那一处，不是注释里提到的那个词 —— 上面的说明正好也写着这个名字。
  const capture = start.indexOf('event.currentTarget.setPointerCapture');
  assert.ok(stroked > 0, 'start 里不再记下这一笔');
  assert.ok(capture > 0, '指针捕获整个没了 —— 笔画滑出画布就断');
  assert.ok(stroked < capture, 'setPointerCapture 排在 setStroked 前面：它一抛，这一笔就没了');
  assert.match(start.slice(stroked), /try \{\s*\n\s*event\.currentTarget\.setPointerCapture[\s\S]*?\} catch/u, '捕获没有被 try 包住');
});
