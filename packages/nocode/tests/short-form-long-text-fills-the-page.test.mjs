// 字段很少的表单里,长文本输入要撑起页面:一个「描述转换工具」的独立表单页(课程名 + 课程描述)
// 用四行的 textarea 把首屏下半留成空白,judge --url 在桌面与平板各记一条 major,而那段描述正是要人
// 大段粘贴的输入。字段 ≤3 给 10 行;字段多的表单仍是 4 行,对话框不会因此变高。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { templateFile } from './paths.mjs';

test('a long-text control scales with how few fields the form has', async () => {
  const source = await readFile(await templateFile('client/src/components/structures/entity-form.tsx'), 'utf8');
  // 判据是「同一个 <Textarea> 上,rows 与 min-h 由同一个条件一起给」——不是那一行当时的
  // 逐字拼写。原先是一条把两个属性、它们的顺序、中间的换行和 className 的三元写法一起钉死的
  // 正则,于是 2026-09 给这个控件补 `aria-invalid` / `aria-describedby`(提交被拦下时错误要
  // 落在字段上)就把它判红了,而 rows 和 min-h 两样都没动。属性列表里没有 `>`,所以整段开标签
  // 一次取到,再分别问那两件事。
  const tag = /<Textarea\b[^>]*>/u.exec(source)?.[0] ?? '';
  assert.ok(tag, '长文本控件不见了');
  assert.match(tag, /rows=\{fields\.length <= 3 \? 10 : 4\}/u, '行数要跟着这张表单有几个字段走');
  const className = /className=\{([\s\S]*?)\}\s/u.exec(tag)?.[1] ?? '';
  assert.match(className, /fields\.length <= 3/u, 'min-h 要和 rows 同一个条件');
  assert.match(className, /min-h-64/u, 'rows 与 min-h 一起给:ui 组件的高度类会盖过 rows');
  assert.doesNotMatch(source, /<Textarea[^>]*rows=\{4\}/u, '不再有一刀切的四行');
});
