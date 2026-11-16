// `settle` 等的是「页面说自己画完了」的标记。登录门是产品能回答的第三种页面,它既没有
// `[data-view-id]` 也没有 `main`。实测(2026-09-07,38 实体酒店产物):`smoke` 的两道 D0 探针
// 都落在 `/sign-in`,各在这里等满 8s+2s —— 72s 一趟里 20s 是等一个不会来的视图。
// 这条钉的是机制的两端:等待方认得那个属性,而渲染方真的写它。只钉一端,另一端改了就静默失效。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const skillRoot = path.resolve(here, '..');

test('settle waits on the sign-in door marker, and the door renders it', async () => {
  const judge = await readFile(path.join(skillRoot, 'scripts/visual-judge.mjs'), 'utf8');
  const settle = judge.slice(judge.indexOf('export async function settle('));
  const wait = settle.match(/waitForSelector\(\s*'([^']+)',\s*\{ timeout: 8000 \},?\s*\)/u);
  assert.ok(wait, 'settle opens with the marker wait');
  const markers = wait[1].split(', ');
  for (const marker of ['[data-view-id]', '[data-empty-state]', '[data-eval-signin]', '[data-route-denied]']) {
    assert.ok(markers.includes(marker), `${marker} is one of the markers settle accepts`);
  }
  const door = await readFile(path.join(skillRoot, 'template-fragment/structures/eval-sign-in.tsx'), 'utf8');
  assert.match(door, /data-eval-signin="ready"/u, 'the rendered door carries the attribute the wait reads');
  assert.match(door, /data-eval-signin="unavailable"/u, 'so does its refusal state');
  // 路由级拒绝页的另一端:生成页面由 ViewRenderer 画,手写页面由 guard-pages 补回同一个属性。
  const renderer = await readFile(path.join(skillRoot, 'template-fragment/view-renderer/ViewRenderer.tsx'), 'utf8');
  assert.match(renderer, /data-route-denied="true"/u, 'the route refusal carries the attribute the wait reads');
  const guard = await readFile(path.join(skillRoot, 'scripts/guard-pages.mjs'), 'utf8');
  assert.match(guard, /data-route-denied="true"/u, 'and so does the guard a hand-written page gets');
});

test('smoke reports what each flow cost, beside the three phases', async () => {
  const source = await readFile(path.join(skillRoot, 'scripts/smoke.mjs'), 'utf8');
  assert.match(source, /const doorSteps = \{ prep: null, launch: null, signedOut: null, tamper: null, bank: null \}/u);
  assert.match(source, /phases,\s*\n\s*doorSteps,/u, 'doorSteps travels with phases');
  assert.match(source, /ms: Math\.round\(Number\(process\.hrtime\.bigint\(\) - flowFrom\) \/ 1e6\)/u, 'each recorded flow carries its own ms');
});
