import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forgeFile } from './paths.mjs';

// `verify` 的 inert 门扫的是生成应用里的结构件源码,而结构件全部来自这里的 template-fragment。
// 一处标签属性表达式里的 `>`(`rows.length>0?'a':'b'`)让扫描器把标签提前收口、看不到后面的
// onClick,于是**每一个带日历的产品** verify 都红在 inert 上 —— 实测一轮行政后台盲测,首次 verify
// 就是这一条。渲染器自己的源码先过一遍同一把尺子,合并前就知道。
const here = path.dirname(fileURLToPath(import.meta.url));
const structures = path.join(here, '..', 'template-fragment', 'structures');

test('no structure component ships a control the inert gate would call dead', async () => {
  const { inertControlsIn } = await import(await forgeFile('scripts', 'inert-controls.mjs'));
  const files = (await readdir(structures)).filter(name => name.endsWith('.tsx'));
  assert.ok(files.length > 20, `expected the structures directory, found ${files.length} tsx files`);
  const problems = [];
  for (const name of files) {
    const source = await readFile(path.join(structures, name), 'utf8');
    for (const problem of inertControlsIn(source, `template-fragment/structures/${name}`)) problems.push(problem);
  }
  assert.deepEqual(problems, [], problems.map(problem => `${problem.file}:${problem.line} ${problem.snippet ?? problem.element ?? ''}`).join('\n'));
});
