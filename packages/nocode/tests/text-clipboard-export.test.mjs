// 第四种导出出口：把当前筛出来的行复制成一段能直接贴进聊天窗口的文本。
//
// 量到的地方：101 份请求里 3 份逐字点名剪贴板（Copa 贴纸相册「按组与编号组织、复制到
// 剪贴板」、Memorial Digital、PT COMEX 清关系统），而渲染器只有 CSV / Excel / PDF 三种
// 出口——三种都是文件，而这三份请求要的是一段文本。Copa 上一轮因此在四条判据上各得
// 0.3–0.6，并把它记成「逐字 UI 条目，不为它加剪贴板文本导出器」。
//
// 分段依据不需要新键：视图自己的 `columns` 里第一个闭集列。贴纸清单的 columns 是
// 编号·球员·组别·相册·状态，第一个闭集列就是「组别」——那正是请求写的「按组组织」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = file => readFile(path.join(ROOT, file), 'utf8');
const engine = await read('template-fragment/structures/text-clipboard-export.ts');
const list = await read('template-fragment/structures/entity-list-view.tsx');

test('分段列取投影里第一个闭集列，没有就整份平铺', () => {
  assert.match(engine, /const CLOSED_SET_TYPES = new Set\(\['relation', 'status', 'select', 'enum', 'multiselect'\]\)/u);
  assert.match(engine, /return fields\.find\(field => CLOSED_SET_TYPES\.has\(String\(field\.type \?\? ''\)\.toLowerCase\(\)\)\) \?\? null;/u);
  assert.match(engine, /if \(!grouping\) \{/u, '没有闭集列的列表不分段，整份平铺');
});

test('分组标题不再重复印在每一行上，且分段顺序按第一次出现', () => {
  assert.match(engine, /const body = fields\.filter\(field => field !== grouping\);/u);
  assert.doesNotMatch(engine, /\.sort\(/u, '列表已经排过一次，文本里的顺序要和屏幕上一样');
});

test('写不进剪贴板时不装作成功', () => {
  // 非安全上下文、被拒的权限、部分内嵌 webview 三种情况下 `navigator.clipboard` 不存在或直接 reject。
  assert.match(engine, /if \(!navigator\.clipboard\?\.writeText\) return false;/u);
  assert.match(engine, /catch \{\s*return false;/u);
  assert.match(list, /setClipboardFallback\(text\);/u, '写不进去要把文本摊出来让读者自己选中');
  assert.match(list, /data-clipboard-fallback=""/u);
  assert.match(list, /readOnly/u);
});

test('和 CSV 同一份行、同一套遮蔽与关系解析，同一道闸门', () => {
  // 两个出口对同一张表说两套话是最难发现的一类缺陷。
  assert.match(list, /records,\s*\n\s*value: \(field, record\) => \{/u);
  assert.match(list, /if \(isSecretField\(field as never\)\) return String\(maskedSecret\(raw\)\);/u);
  assert.match(list, /resolveRelation\(field as never, raw\)/u);
  const at = list.indexOf('data-export-capability="export.clipboard"');
  const button = list.slice(at - 300, at + 300);
  assert.ok(list.indexOf('records.length > 0 && !publicReadingSurface') < list.indexOf('data-export-capability="export.clipboard"'),
    '和 CSV 同一道闸门：有行、且不是公开阅读面');
  assert.match(button.slice(0, 400), /data-business-utility="true"/u,
    '界面控件，不是业务动作——少了这个标记浏览器 QA 会把它当成按了没反应的按钮');
});

test('十五种语言一个不少', () => {
  const langs = ['in', 'zh', "'zh-TW'", 'ru', 'en', 'pl', 'ar', 'ja', 'ko', 'es', 'pt', 'it', 'tr', 'de', 'fr'];
  for (const entry of ['copyText', 'copied', 'clipboardBlocked', 'copyCount']) {
    const block = list.slice(list.indexOf(`${entry}:`));
    const body = block.slice(0, block.indexOf('}),'));
    for (const lang of langs) assert.ok(body.includes(`${lang}:`), `${entry} 缺 ${lang}`);
  }
});
