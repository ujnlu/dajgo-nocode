import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { templateFile } from './paths.mjs';

// 编辑一条已有记录，必填的「到店时间」是空的，保存被浏览器拦下:`Please fill out this field.`
//
// `<input type="datetime-local">` 只收 `YYYY-MM-DDTHH:mm`。种子写进去的是
// `2026-09-07T09:00:00.000Z` —— 一个再普通不过的 ISO 时间戳 —— 控件**静默**丢弃它，渲染成空框。
// 浏览器实测:那条记录本来就有到店时间，表格里也印着，只有表单里没有，而且因为字段是必填的，
// 操作员不把它重打一遍就存不下去。`date` 和 `time` 同理。
//
// 只截取、不换算:这个渲染器别处都是原样打印存储的字符串，截出前面那段墙上时间能让表单和表格
// 说同一件事；在这里用 `new Date(...)` 会按读者的时区偏移，每次打开都和行里的值差几个小时。
const FORM = await templateFile('client/src/components/structures/entity-form.tsx');
// 纯函数单独一个 `.ts`：`entity-form.tsx` 是 `.tsx`，node 连解析都做不到。
const { controlValue } = await import(await templateFile('client/src/components/structures/date-control.ts'));

test('带时区的 ISO 时间戳能进 datetime-local', () => {
  assert.equal(controlValue('datetime-local', '2026-09-07T09:00:00.000Z'), '2026-09-07T09:00');
  assert.equal(controlValue('datetime-local', '2026-09-07T09:00:00+08:00'), '2026-09-07T09:00');
  assert.equal(controlValue('datetime-local', '2026-09-07 09:00'), '2026-09-07T09:00');
  assert.equal(controlValue('datetime-local', '2026-09-07T09:00'), '2026-09-07T09:00');
});

test('date 和 time 各取自己那一段', () => {
  assert.equal(controlValue('date', '2026-09-07T09:00:00.000Z'), '2026-09-07');
  assert.equal(controlValue('date', '2026-09-07'), '2026-09-07');
  assert.equal(controlValue('time', '2026-09-07T09:00:00.000Z'), '09:00');
  assert.equal(controlValue('time', '09:00'), '09:00');
});

test('读不出墙上时间就给空,不给一个控件会拒收的字符串', () => {
  // 空框是这里唯一诚实的答案:控件本来就会丢掉它，区别只是现在这件事是显式的。
  assert.equal(controlValue('datetime-local', '下周三'), '');
  assert.equal(controlValue('date', ''), '');
  assert.equal(controlValue('datetime-local', null), '');
  assert.equal(controlValue('datetime-local', undefined), '');
});

test('数字没有自己的墙上时间,走 Date 转成 UTC', () => {
  assert.equal(controlValue('datetime-local', Date.UTC(2026, 8, 7, 9, 0)), '2026-09-07T09:00');
  assert.equal(controlValue('datetime-local', Number.NaN), '');
});

test('其它控件一个字符都不改', () => {
  // 这条防的是把强制转换扩大到日期以外:文本、数字、密码走的还是 `String(value)`。
  assert.equal(controlValue('text', '2026-09-07T09:00:00.000Z'), '2026-09-07T09:00:00.000Z');
  assert.equal(controlValue('number', 12), '12');
  assert.equal(controlValue('password', 'abc'), 'abc');
});

test('表单真的经由它取值,而不是只导出了它', async () => {
  const source = await readFile(FORM, 'utf8');
  const code = source.replace(/^\s*\/\/[^\n]*$/gmu, '');
  assert.match(code, /value=\{controlValue\(inputType\(type, field\), value\)\}/u, '主输入框没走这一层');
  assert.doesNotMatch(code, /value=\{value === undefined \? '' : String\(value\)\}\s*\n\s*onChange=\{event => onChange\(\s*\n\s*field\.name,\s*\n\s*NUMERIC/u,
    '主输入框还在直接 String(value)');
});
