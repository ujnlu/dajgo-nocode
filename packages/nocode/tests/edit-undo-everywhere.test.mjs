// 同一个编辑，在列表页能撤销、在看板页不能——这比两边都不能更糟。
//
// `reportSaveWithUndo` 写在 `command-outcome.ts` 里回应的是一条交付评分:
// 「用户控制与退出 2/4 —— 弹窗可取消，但修改后无撤销」。它写完之后接上的只有两个面:
// `EntityListView` 和 `DashboardView`,而且是两段一字不差的重复代码。另外五个面
// (Board / Calendar / Timeline / Detail / 设置表单) 全是裸的 `await update(...)`。
// 读者在列表页学会「保存后可以撤销」,到看板页去找,那里永远不会有。
//
// 现在七个面共用 `saveEditWithUndo`。这个测试钉的是「没有第八个面绕过去」——
// 加一个新 archetype 时,漏接这一条不会有任何静态检查报错,只会安静地少一个控件。

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const STRUCTURES = path.join(here, '..', 'template-fragment', 'structures');

async function structureSources() {
  const names = (await readdir(STRUCTURES)).filter(name => name.endsWith('.tsx'));
  return Promise.all(names.map(async name => ({
    name, source: await readFile(path.join(STRUCTURES, name), 'utf8'),
  })));
}

test('every surface that saves an edit routes it through the undo', async () => {
  const files = await structureSources();
  // 裸调用的形状:`await update(` 或 `= update(`,而不是把 `update` 当参数传给 helper。
  // helper 自己那一行 (`update(record, values)` 在 saveEditWithUndo 里) 不在这批文件里,
  // 它在 command-outcome.ts。
  const offenders = [];
  for (const { name, source } of files) {
    source.split('\n').forEach((line, index) => {
      if (!/(?:await|=)\s+update\(/u.test(line)) return;
      // 行内编辑走的是底层的 `reportSaveWithUndo`:它是 fire-and-forget,不能 await,
      // 否则一次失败就是一条没人接的 rejection。同一个撤销,不同的调用形状。
      const nearby = source.split('\n').slice(index, index + 3).join('\n');
      if (/reportSaveWithUndo/u.test(nearby)) return;
      offenders.push(`${name}:${index + 1}  ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, [],
    `这些编辑保存绕过了 saveEditWithUndo:\n${offenders.join('\n')}`);
});

test('the seven surfaces that draw an edit dialog all import the helper', async () => {
  const files = await structureSources();
  const drawsEditDialog = files.filter(({ source }) =>
    /mode="update"/u.test(source) || /saveEditWithUndo/u.test(source));
  assert.ok(drawsEditDialog.length >= 4,
    `expected the edit surfaces to be found, got ${drawsEditDialog.length}`);
  for (const { name, source } of drawsEditDialog) {
    assert.match(source, /saveEditWithUndo|reportSaveWithUndo/u,
      `${name} 画了编辑对话框却没接撤销`);
  }
});

test('the helper captures the previous values before the save, not after', async () => {
  // 这是它不能被折进 `useUpdateRecord` 的原因,也是唯一一处写错了会静默失效的地方:
  // 保存之后再读 record,读到的已经是刚写进去的值,撤销就变成把新值再写一遍。
  const source = await readFile(path.join(STRUCTURES, 'command-outcome.ts'), 'utf8');
  const body = /export async function saveEditWithUndo[\s\S]*?\n\}/u.exec(source)?.[0];
  assert.ok(body, 'saveEditWithUndo 不见了');
  assert.ok(body.indexOf('const previous = { ...record }') < body.indexOf('update(record, values)'),
    'previous 必须在这次保存发出之前捕获');
  // 失败要把异常还给调用方:对话框只在成功路径上关闭,否则一次被拒的保存会把人输入的内容
  // 连同对话框一起丢掉。
  assert.match(body, /await saving/u, '必须 await,否则调用方无法只在成功时关闭对话框');
});
