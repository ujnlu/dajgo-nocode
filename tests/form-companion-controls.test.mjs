// 一个声明字段自己渲染出来的第二个控件，不是一个多出来的字段。
//
// `fieldKeys` 把表单里每个 `data-qa-field` 和每个 `input[name]` 都读进来，而渲染器有两条
// 约定会为**一个**声明字段放进第二个键：图片字段的相机入口 `<field>-camera`，以及 multiSelect
// 复选框组里每一项的 `<field>[]`（组本身已经带着 `data-qa-field={field.name}`）。
//
// `unexpectedFormFields` 原先是一次裸的集合差，于是这两条约定一律被记成「表单渲染了未声明的
// 字段」。渲染器门上一个咖啡站产品同时中了三处：`heroImage-camera,detailImage-camera`、
// `avatar-camera`、`coverImage-camera,tags[]` —— 判据在要求产品删掉渲染器有意放的控件。
//
// 相机那个控件带着自己的论证（`capture` 写在同一个 input 上会替换掉相册，所以必须是第二个
// 控件）；它上线了，而判据这一端从没被告知。与同一轮里 `delete-not-sent` 那条一模一样的
// 「豁免只写了一端」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FIELD_COMPANION_SUFFIXES, unexpectedFormFields } from '../packages/shared/scripts/browser-qa-collector.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('声明字段的伴生控件不算多余字段', () => {
  assert.deepEqual(
    unexpectedFormFields(['avatar', 'tags'], ['avatar', 'avatar-camera', 'tags', 'tags[]']),
    []);
  assert.deepEqual(
    unexpectedFormFields(['heroImage', 'detailImage'],
      ['heroImage', 'heroImage-camera', 'detailImage', 'detailImage-camera']),
    []);
});

test('主人没被声明时，伴生控件仍然是多余的', () => {
  // 判据没有被放松成「凡是带这两个后缀的都放过」：`stray` 不是声明字段，
  // 那么表单里出现 `stray-camera` 就仍然是一个没人声明过的控件。
  assert.deepEqual(
    unexpectedFormFields(['avatar'], ['avatar', 'stray-camera', 'other[]']),
    ['stray-camera', 'other[]']);
});

test('真正多余的字段照旧要报，缺失判定不受影响', () => {
  assert.deepEqual(unexpectedFormFields(['a'], ['a', 'b']), ['b']);
  assert.deepEqual(unexpectedFormFields([], ['a-camera']), ['a-camera'],
    '一个声明都没有时不许把任何东西读成伴生控件');
});

// 后缀表是判据与渲染器之间的约定。渲染器改了拼法而这张表没跟着改，
// 判据会立刻回到「要求产品删掉自己有意放的控件」那一天。
test('后缀表与渲染器里的两处拼法不许漂移', async () => {
  const form = await readFile(
    path.join(root, 'packages/forge/templates/web-db-user/client/src/components/structures/entity-form.tsx'),
    'utf8');
  assert.ok(form.includes('data-qa-field={`${field.name}-camera`}'),
    '渲染器里的相机控件仍按 `<field>-camera` 命名');
  assert.ok(form.includes('name={`${field.name}[]`}'),
    '渲染器里的复选框成员仍按 `<field>[]` 命名');
  assert.deepEqual([...FIELD_COMPANION_SUFFIXES].sort(), ['-camera', '[]'].sort(),
    '渲染器新增一条伴生约定时，这张表要一起改');
});
