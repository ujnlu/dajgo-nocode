import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

// 同一个七列月格有两个调用点,它们必须对「放不下的时候画什么」给出同一个答案。
//
// 此前它们给的是相反的答案,各自都有实测依据,谁都不知道对方存在:整页 `CalendarView`
// 窄了就横向滚动(对照组是「网格根本没有滚动容器」,而当时这页还没有议程),仪表盘的
// `MonthGridBand` 手机换议程(验收原话:「手机用议程列表替代七列日历」)。于是同一个产品
// 在两个页面上对同一个问题答得不一样,而第三次评测又记了一遍。理由写在
// `month-scope.tsx` 的 `CALENDAR_GRID_SHELL` 上;这里守的是「以后不许再分岔」。
const AT = 'template-fragment/structures/';
const CALLERS = [`${AT}month-grid.tsx`, `${AT}entity-view-adapters.tsx`];
const root = new URL('../', import.meta.url);
// 注释先剥掉再扫。
//
// 这不是洁癖:这条测试的第二条断言最初直接在源码全文里找 `@container`,而它上面那段解释
// 「为什么要有 @container」的注释里就写着这个词 —— 于是把声明删掉,断言照样绿。A/B 一翻
// 才看出来。凡是「某个标识出现在文件里」这种断言,注释都是它的假阳性来源。
const stripComments = source => source
  .replace(/\/\*[\s\S]*?\*\//gu, ' ')
  .replace(/^\s*\/\/.*$/gmu, ' ');
const read = async file => stripComments(await readFile(new URL(file, root), 'utf8'));

test('两个调用点都走同一个常量,没有人自己手写一套断点', async () => {
  for (const file of CALLERS) {
    const source = await read(file);
    const grids = [...source.matchAll(
      /className=\{(?:CALENDAR_MIN_WIDTH\}|cn\([^)]*CALENDAR_MIN_WIDTH)/gu)];
    assert.ok(grids.length > 0, `${file} 不再画月格了?那这条断言要跟着改`);
    for (const grid of grids) {
      // 往前找最近的那个容器 className。月格自己只声明宽度,决定画不画的是它外面那层。
      const before = source.slice(Math.max(0, grid.index - 320), grid.index);
      const shell = [...before.matchAll(/className=(?:"([^"]*)"|\{([^}]*)\})/gu)].at(-1);
      assert.ok(shell, `${file} 的月格外面没有容器`);
      assert.match(shell[2] ?? shell[1] ?? '', /CALENDAR_GRID_SHELL/u,
        `${file} 的月格容器没走共享规则 —— 两个调用点又要分岔了`);
    }
  }
});

test('容器查询必须有 @container 祖先,否则月格是彻底消失而不是回退', async () => {
  // 这是这条规则唯一会咬人的方式。`@3xl:` 量的是最近的 `@container` 祖先有多宽;一个都
  // 没有时它在任何宽度都不匹配,于是 `hidden` 永远生效 —— 桌面上也看不见月历,而 `hidden`
  // 本身不会报错,静态检查也不会说话。
  const shell = await read(`${AT}month-scope.tsx`);
  assert.match(shell, /export const CALENDAR_GRID_SHELL = '[^']*@\w+:block'/u,
    '规则得是一条容器查询,不是媒体断点 —— 两个调用点外面的壳子不一样宽');
  for (const file of CALLERS) {
    const source = await read(file);
    assert.match(source, /className=\{cn\([^)]*'@container'/u,
      `${file} 用了容器查询却没有 @container 祖先,月格会在所有宽度下消失`);
  }
});

test('议程和空态都在那个容器之外——手机上不会一无所有', async () => {
  const adapters = await read(`${AT}entity-view-adapters.tsx`);
  for (const [what, needle] of [['议程', '<RecordAgenda'], ['空态', '<EmptyState']]) {
    const at = adapters.indexOf(needle, adapters.indexOf('function CalendarView'));
    assert.ok(at > 0, `CalendarView 必须画${what}`);
    const enclosing = adapters.slice(Math.max(0, at - 300), at);
    assert.doesNotMatch(enclosing, /CALENDAR_GRID_SHELL/u,
      `${what}被塞进了只在放得下时显示的容器里,手机上会一无所有`);
  }
});
