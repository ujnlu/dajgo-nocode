import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

// 一个契约用 `create_record` / `update_record` 声明视图动作，出货的产品上一个写控件都没有。
//
// 实测（本仓库自己跑的一轮）：两个 View、角色授权 create/update/delete 齐全、服务端四个动词
// 全部实现、每一行都带 `_canUpdate: true`、`verify` 25 道门全绿 —— 页面上没有「新建」，没有
// 「编辑」，点开一行只有「关闭」。
//
// 成因是同一个渲染器内部的两套词表：`action-utils.ts` 的 `CRUD_VERB_ACTION_TYPES` 两种拼法都
// 认（它得把自定义命令和 CRUD 动词分开），而二十个调用点问的是 `view.actions.includes('update')`
// —— 只认裸动词。forge 的 `view-actions.mjs` 给空列表填的是裸动词，所以由它兜底的产品一直正常，
// 自己声明了 actions 的契约才会中招，而载荷契约的官方拼法恰恰是 `_record`（见 payload-help.mjs，
// 以及 contract-defects.mjs 把两者当同一族）。
//
// 下游也报不出来：`__hasCreate` 用 /create|add|submit/ 正则匹配，浏览器 QA 读的是原始 id，
// 两边看到的都是一个页面上并不存在的 create。
const STRUCTURES = new URL('../template-fragment/structures/', import.meta.url);
// 纯函数单独一个文件（`view-actions.ts`），因为 `action-utils.ts` 在模块顶层就去够 `@/contract`。
// 不加 `.catch`：导不进来必须报红，一个吞掉导入错误的测试只会把「没测到」印成「没问题」。
const { viewAllows } = await import(new URL('view-actions.ts', STRUCTURES).pathname);

test('两种拼法是同一个动词', () => {
  assert.equal(viewAllows({ actions: ['update'] }, 'update'), true);
  assert.equal(viewAllows({ actions: ['update_record'] }, 'update'), true);
  assert.equal(viewAllows({ actions: ['create_record', 'update_record'] }, 'create'), true);
  assert.equal(viewAllows({ actions: ['create', 'update', 'delete'] }, 'delete'), true);
});

test('没声明就是没声明 —— 这是「只读页面」的表达方式，不能被放宽', () => {
  assert.equal(viewAllows({ actions: [] }, 'create'), false);
  assert.equal(viewAllows({ actions: ['update_record'] }, 'delete'), false);
  assert.equal(viewAllows({}, 'update'), false);
  assert.equal(viewAllows(null, 'update'), false);
});

test('自定义命令 id 不会被误读成 CRUD 动词', () => {
  // 整条匹配，不是子串匹配：`confirm-reservation` 里没有这三个动词，
  // 而一个叫 `update-pricing-sheet` 的命令也不该让页面长出一个「编辑」。
  assert.equal(viewAllows({ actions: ['confirm-reservation', 'seat-guest'] }, 'update'), false);
  assert.equal(viewAllows({ actions: ['update-pricing-sheet'] }, 'update'), false);
  assert.equal(viewAllows({ actions: ['recreate-invoice'] }, 'create'), false);
});

test('没有一个渲染面还在直接问裸动词', async () => {
  // 这条钉的是「二十个调用点」那一半：helper 存在但某个面没用它，就是那个面继续瞎。
  const files = (await readdir(STRUCTURES)).filter(name => name.endsWith('.tsx') || name.endsWith('.ts'));
  const offenders = [];
  for (const name of files) {
    const source = await readFile(new URL(name, STRUCTURES), 'utf8');
    const code = source.replace(/^\s*\/\/[^\n]*$/gmu, '').replace(/\/\*[\s\S]*?\*\//gu, '');
    if (/actions\s*(\?\?\s*\[\])?\s*\.?\s*\)?\s*\.includes\('(create|update|delete)'\)/u.test(code)) {
      offenders.push(name);
    }
  }
  assert.deepEqual(offenders, [], `这些面还在只认裸动词: ${offenders.join(', ')}`);
});
