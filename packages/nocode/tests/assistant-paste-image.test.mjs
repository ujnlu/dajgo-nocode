// Ctrl+V / Cmd+V 把剪贴板里的图片贴进输入框。
//
// 用户要的原话:「需要支持 ctrl+c ctrl+v 在输入框里复制黏贴图片」。回形针那条路一直在,
// 而截图的常态是剪贴板 —— 截完还要先存成文件再点回形针,是把两步变成四步。
//
// 这里钉的是三件在**运行时**才会炸、静态门一个字都不说的事:
//  1. 剪贴板给的 `File` 常常没有可用的文件名(Chrome 给 `image.png`,别处复制过来是空串),
//     而图片要过 `withFileName(dataUrl, file.name)` —— 名字缺扩展名,可存 data URL 就少一样,
//     只在提交时回 400。所以粘贴那条路必须自己补名字。
//  2. `FileList` 构造不出来,所以 `attachFiles` 的形参不能再写死成它。
//  3. 纯文本的粘贴必须原样工作 —— 无条件 `preventDefault` 会把输入框变成不能粘贴文字的框。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const PANEL = path.join(
  import.meta.dirname, '..',
  'template-fragment/structures/assistant-panel.tsx',
);
const panel = await readFile(PANEL, 'utf8');

test('输入框接了 onPaste,而它就是 namedForPaste + attachFiles 那一条', () => {
  assert.match(panel, /data-assistant-input="true"/u);
  const textarea = panel.slice(panel.indexOf('data-assistant-input="true"'), panel.indexOf('data-assistant-input="true"') + 900);
  assert.match(textarea, /onPaste=\{onPaste\}/u, '输入框上要真的挂上去,写了函数没接等于没写');
  assert.match(panel, /function onPaste\(event: ClipboardEvent<HTMLTextAreaElement>\)/u);
  assert.match(panel, /void attachFiles\(files\.map\(namedForPaste\)\)/u,
    '走的是同一条附件通路 —— 图片、表格、PDF 的处理不该有第二份');
});

test('只有剪贴板真带了文件才拦下来 —— 纯文本粘贴照旧', () => {
  const body = panel.slice(panel.indexOf('function onPaste('), panel.indexOf('async function attachFiles('));
  const guard = body.indexOf('files.length === 0');
  const prevent = body.indexOf('event.preventDefault()');
  assert.ok(guard > 0, '要先问剪贴板里有没有文件');
  assert.ok(prevent > guard, 'preventDefault 必须在「没有文件就退出」之后 —— 顺序反了就粘不了字');
  assert.match(body, /if \(!data\) return;/u, '没有 clipboardData 的浏览器不许抛');
});

test('没有扩展名的粘贴文件会被补一个,已经有名字的原样放行', () => {
  const body = panel.slice(panel.indexOf('function namedForPaste('), panel.indexOf('function onPaste('));
  assert.match(body, /if \(file\.name && hasExtension\) return file;/u, '拖进来的真文件不该被改名');
  assert.match(body, /\/\\\.\[A-Za-z0-9\]\{1,8\}\$\/u/u, '判据是「结尾有扩展名」,不是「名字非空」');
  assert.match(body, /new File\(\[file\], /u);
  assert.match(body, /COPY\.pastedImage/u, '名字要是产品语言里的词,不是写死的 image');
  assert.match(body, /index \+ 1/u, '一次贴两张的名字不能撞');
  // MIME 到扩展名:少一条就落到 `split('/')`,而 `image/svg+xml` 会得出 `svgxml`。
  for (const mime of ['image/png', 'image/jpeg', 'image/webp', 'image/gif']) {
    assert.ok(panel.includes(`'${mime}':`), `PASTE_EXTENSION 少了 ${mime}`);
  }
});

test('attachFiles 不再写死 FileList —— 剪贴板那条路传的是数组', () => {
  assert.match(panel, /async function attachFiles\(files: ArrayLike<File> \| null\)/u);
  // 选择器那条路照旧直接传 `FileList`,两条路共用同一个实现。
  assert.match(panel, /onChange=\{event => \{ void attachFiles\(event\.target\.files\); \}\}/u);
  assert.match(panel, /for \(const file of Array\.from\(files\)\)/u, 'ArrayLike 要能被 Array.from 吃下');
});

test('ClipboardEvent 是从 react 导入的类型,不是全局的那个', () => {
  // 全局 `ClipboardEvent` 的 `clipboardData` 与 React 合成事件的形状不同,写错在浏览器里
  // 表现为 `data.files` 恒为空 —— 贴了没反应,而且不报错。
  assert.match(panel, /import \{[^}]*type ClipboardEvent[^}]*\} from 'react';/u);
});
