// 空栏在宽板上让出宽度。
//
// 实测 `1440-control-task.png`:一块六栏的板,三栏是空的,而每一栏都按 `min-w-48`(12rem)
// 平分画布 —— 6×192 + 5×16 = 1232px,1440 视口去掉导轨与页面内边距只剩约 1160px,于是
// **第六栏「失败」被裁在屏幕右边界外**,读者只有拖动才知道它存在。同一轮 `nocode judge`
// 在这份产物上报了 22 条 `emptyLane`,空栏占带上宽度 47–50%。
//
// 让出宽度**不是**把空栏收掉:一栏是活儿待在的地方,拖放的落点是栏本身,而「这一阶段现在
// 是空的」是流水线要说的话。栏头、计数、边框、`data-empty-state` 一样不少,只是不再和
// 有活儿的栏平分画布。
//
// 这份测试两头都钉:该让的让,不该让的一格都不许动。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const SOURCE = path.join(
  import.meta.dirname, '..',
  'templates/web-db-user/client/src/components/structures/kanban-board.tsx',
);
const source = await readFile(SOURCE, 'utf8');

test('只有四栏以上那一档带 empty 让宽类,两三栏的板一个字没有', () => {
  const fit = /const BOARD_FIT = \{([\s\S]*?)\n\} as const;/u.exec(source);
  assert.ok(fit, 'BOARD_FIT 还在这个文件里吗');
  const lanes = fit[1];
  const emptyOf = name => new RegExp(`${name}:\\s*\\{[\\s\\S]*?empty:\\s*'([^']*)'`, 'u').exec(lanes)?.[1];
  assert.equal(emptyOf('narrow'), '', '两栏的板不会溢出,空栏占满宽不碍事');
  assert.equal(emptyOf('medium'), '', '三栏同上');
  const wide = emptyOf('wide');
  assert.ok(wide && wide.length > 0, '四栏以上才是被裁掉一栏的那一档');
  // 三件事一起才成立:地板降下来、不再参与等分、基准宽给定。少一件宽度就流不走。
  assert.match(wide, /\bxl:min-w-40\b/u, '地板要真的降下来,否则 min-w-48 仍然生效');
  assert.match(wide, /\bxl:flex-none\b/u, 'flex-1 不撤掉,让出来的宽度会被它自己吃回去');
  assert.match(wide, /\bxl:basis-40\b/u);
  // 断点必须和它要盖掉的那条一致 —— `wide.column` 是 `xl:` 的,让宽类写成别的前缀就永远不生效。
  const wideColumn = /wide:\s*\{[\s\S]*?column:\s*'([^']*)'/u.exec(lanes)?.[1] ?? '';
  assert.match(wideColumn, /\bxl:min-w-48\b/u);
  for (const token of wide.split(/\s+/u).filter(Boolean)) {
    assert.match(token, /^xl:/u, `${token} 的断点要和它盖掉的 xl:min-w-48 对齐`);
  }
});

test('让宽的判据是「这一栏空而整块板不空」,不是「这一栏空」', () => {
  const guard = /const yieldsWidth = ([^;]+);/u.exec(source);
  assert.ok(guard, '判据没了');
  const rule = guard[1];
  assert.match(rule, /inColumn\.length === 0/u, '这一栏是空的');
  // 整块板一条记录都没有时,每一栏都空 —— 全部收窄只会把一块空板画成一排更瘦的空板,
  // 没有任何一栏能受益于让出来的宽度。这一条不是装饰,去掉它空板就会被画错。
  assert.match(rule, /items\.length > 0/u, '整块板还得真有活儿,否则让给谁');
});

test('让宽只加类,不动栏本身的结构 —— 栏头、计数、落点、空态标记一样不少', () => {
  // 让宽是 `className` 上的一个条件项,而不是一个「空栏就别画了」的分支。
  assert.match(source, /yieldsWidth \? fit\.empty : ''/u, '只在类名上生效');
  assert.doesNotMatch(source, /yieldsWidth\s*(&&|\?)[^;]*return null/u, '空栏不许被撤掉');
  assert.match(source, /data-empty-state/u, '「这一栏是空的」要留成可读的结构');
  assert.match(source, /data-kanban-column=\{column\.id\}/u, '拖放落点仍然是栏');
});
