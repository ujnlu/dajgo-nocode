// 出厂结构件里不能有死控件。
//
// 33fd598c 给日历加了年视图,十二个月份格是 `<button>` 却没有 onClick —— `inert` 门对**每一个**
// 产品都红了(结构件随 scaffold 复制进每个产品),而这个仓库里没有一条测试在产品之外扫过它们。
// 这条测试用 inert 门自己的扫描器(`inertControlsIn`)过一遍 template-fragment/structures,
// 让一个死控件在这里红,而不是在下一个盲测产品的 verify 里红。
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { forgeFile } from './paths.mjs';

const STRUCTURES = fileURLToPath(new URL('../template-fragment/structures/', import.meta.url));

test('every shipped structure passes the inert gate the products are held to', async () => {
  const { inertControlsIn } = await import(await forgeFile('scripts', 'inert-controls.mjs'));
  const files = (await readdir(STRUCTURES)).filter(name => name.endsWith('.tsx'));
  assert.ok(files.length > 10, `structures dir looks wrong: ${files.length} tsx files`);
  const dead = [];
  for (const name of files) {
    const source = await readFile(path.join(STRUCTURES, name), 'utf8');
    for (const problem of inertControlsIn(source, name)) dead.push(`${name}:${problem.line} <${problem.element}>`);
  }
  assert.deepEqual(dead, [], `dead controls in shipped structures:\n${dead.join('\n')}`);
});

test('the calendar year grid opens the month a person presses', async () => {
  const source = await readFile(path.join(STRUCTURES, 'temporal-calendar-view.tsx'), 'utf8');
  const at = source.indexOf('data-calendar-month={key}');
  assert.ok(at > 0, 'year grid month button gone');
  // 按行切,不按第一个 `>` 切 —— 那正是扫描器踩过的坑。
  const button = source.slice(at, source.indexOf('\n', at));
  assert.match(button, /onClick=\{\(\)=>\{setMonthChosen\(key\);setMode\('month'\);\}\}/u, '月份格按下去要切到那个月');
});
