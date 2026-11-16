// 一条自定义命令把记录推进单向门时,和迁移按钮问同一句确认。
//
// 实测一份彩票产品:「处理结果」是 run_workflow 命令,set_state → Processado(无出边),迁移按钮
// 走 `confirmIrreversibleTransition`,命令按钮一按就走 —— 同一扇门两种问法;请求写的是「处理前
// 弹出与系统统一风格的确认框」。四个画命令的面都要接,少接一个就是「列表页有、详情页没有」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = file => readFile(path.join(ROOT, 'template-fragment/structures', file), 'utf8');

test('the helper reads the command\'s own state effects against the contract machines', async () => {
  const utils = await read('action-utils.ts');
  assert.match(utils, /export async function confirmIrreversibleCommand\(/u);
  assert.match(utils, /if \(!machine \|\| !transitionIsIrreversible\(machine, effect\.to\)\) continue;/u);
  assert.match(utils, /return confirmIrreversibleTransition\(machine, effect\.to,/u, '和迁移按钮同一句话');
});

test('every surface that draws a custom command asks first', async () => {
  const sites = [
    ['entity-list-view.tsx', /confirmIrreversibleCommand\(entity, customAction, record\)\) run\(record, customAction\.id\)/u],
    ['entity-view-adapters.tsx', /confirmIrreversibleCommand\(entity, customAction, record\)\) run\(record, customAction\.id\)/u],
    ['entity-detail-view.tsx', /confirmIrreversibleCommand\(entity, customAction, selected\)\) run\(selected, customAction\.id\)/u],
    ['record-detail-dialog.tsx', /confirmIrreversibleCommand\(entity, action, current\)\) run\(current, action\.id\)/u],
  ];
  for (const [file, pattern] of sites) assert.match(await read(file), pattern, file);
});
