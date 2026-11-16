// `multiSelect` 编译得过很久了，缺的一直是两端的控件。
//
// `domain-plan.mjs` 把它映到 `enum`，`demo-fixtures.ts` 按数组播种，`CLOSED_OPTION_FIELD`
// 认它，`transition-input.tsx` 在状态迁移弹窗里已经渲染成 `<select multiple>`。而主表单的
// `options.length > 0` 分支**不看类型**，读侧的 `FieldValue` 也没有数组分支——所以一个写着
// 「故障类型（多选）」的请求，拿到的是一个只能选一个的下拉，和一列被 `String()` 拼成
// `有线网络,无线网络` 的文本。
//
// 这几条钉的是「两端都接上了」，不是「集合里有这个词」：断言读的是真实源码里那两个分支的存在
// 与形状，以及三处词表彼此一致——`exemption-written-one-end-only` 就是漏接另一端那次。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoFile } from './paths.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(root, '../..');

const read = async file => readFile(await repoFile(file), 'utf8');

test('编译器认 multiSelect，并把它当闭集列', async () => {
  const source = await read('assets/manus-web-dev/scripts/domain-plan.mjs');
  assert.match(source, /\['multiSelect', 'enum'\]/u, '类型映射不在了');
  assert.match(source, /CLOSED_OPTION_FIELD = \/\^\(\?:[^/]*multiSelect/u, '不再被当成闭集列');
});

test('主表单为多选画复选框组，而不是单选下拉', async () => {
  const form = await read('new-sKills/templates/web-db-user/client/src/components/structures/entity-form.tsx');
  assert.match(form, /const MULTI_SELECT = new Set\(\[/u, '表单没有多选词表');
  // 分支必须排在通用 `options.length > 0` 之前，否则永远轮不到它。
  const multi = form.indexOf('MULTI_SELECT.has(type) && options.length > 0');
  const single = form.indexOf('            ) : options.length > 0 ? (');
  assert.ok(multi > 0, '多选分支不存在');
  assert.ok(single > multi, '多选分支排在了单选之后，永远不会命中');
  assert.match(form, /role="group"/u, '复选框组缺少 group 语义');
  // 值按数组写回，且裸字符串要能被读成单选一项——旧记录就是那个形状。
  assert.match(form, /Array\.isArray\(value\)\s*\n?\s*\?\s*value\.map/u, '没有按数组读回已选值');
});

test('读侧把多值画成 chip，而不是拼成一行字符串', async () => {
  const render = await read('no-code/dajgo-nocode/template-fragment/structures/field-render.tsx');
  assert.match(render, /const MULTI_VALUE_TYPES = new Set\(\[/u, '读侧没有多值词表');
  assert.match(render, /export const isMultiValueField/u, '谓词没有导出');
  assert.match(render, /if \(isMultiValueField\(field\.type\)\) \{/u, 'FieldValue 里没有分支');
  // 空数组要落到破折号，和图片、视频两条分支同一条规矩：读者要分得清「没选」和「坏了」。
  const branch = render.slice(render.indexOf('if (isMultiValueField(field.type)) {'));
  assert.match(branch.slice(0, 700), /chosen\.length === 0/u, '空值没有回落到破折号');
  assert.match(branch.slice(0, 900), /optionLabels\?\.\[item\]/u, '没有按契约取词，会印存储 slug');
});

test('两端的词表一致 —— 一端加了词另一端没加就是漏接', async () => {
  const [form, render] = await Promise.all([
    read('new-sKills/templates/web-db-user/client/src/components/structures/entity-form.tsx'),
    read('no-code/dajgo-nocode/template-fragment/structures/field-render.tsx'),
  ]);
  const words = source => {
    const match = /new Set\((\[[^\]]*\])\)/u.exec(
      source.slice(source.indexOf(source.includes('MULTI_SELECT = new Set') ? 'MULTI_SELECT = new Set' : 'MULTI_VALUE_TYPES = new Set')),
    );
    return new Set(JSON.parse(match[1].replaceAll('\'', '"')));
  };
  assert.deepEqual([...words(form)].sort(), [...words(render)].sort(),
    '写侧与读侧的多选词表不一致：一列会在表单里是复选框、在表格里是拼接字符串，或者反过来');
});

test('载荷帮助说明了它 —— 没有文档等于这条能力不存在', async () => {
  const help = await read('new-sKills/scripts/payload-help.mjs');
  assert.match(help, /multiSelect: '`type: "multiSelect"`/u, '帮助里没有这一条');
  // 说清它和单值闭集的区别，否则作者仍然会写 `text` + `options`。
  assert.match(help, /多选|select all that apply/u);
});
