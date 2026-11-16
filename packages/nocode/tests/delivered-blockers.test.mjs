// 交付声明不许盖住 `judge` 自己刚报出来的 blocker。
//
// 出处见 `scripts/lib/delivered-block.mjs` 的头注：一份交付的伊拉克医检实验室，
// `technician-workbench` 桌面端 75 分、`whitespace` 严重度 `blocker`，同一份结果里印着
// 「This product is deliverable. Hand it over.」和「Stop here」。运行照做了。
//
// 这一批的断言分两半，缺一不可：blocker 在场时**新分支真的被执行**（这是抽函数的全部理由——
// 留在 `nocode.mjs` 里它只有跑一整趟带浏览器的 judge 才会被碰到），以及 blocker 不在场时
// 那两句话**一个字都没变**——本仓不需要一次「顺手改文案」的回归。
import assert from 'node:assert/strict';
import test from 'node:test';

import { deliveredBlock } from '../scripts/lib/delivered-block.mjs';

// 转录里那条，原样。
const WHITESPACE_BLOCKER = {
  dimension: 'whitespace',
  severity: 'blocker',
  message: 'bottom 63% of the first screen carries nothing',
  evidence: 'last inked row 17 of 48',
  fix: 'the page ends a third of the way down: either the surface should grow into the space '
    + 'or a second region belongs under it',
  viewId: 'technician-workbench',
  viewport: 'desktop',
};
const TABLET_MAJOR = { ...WHITESPACE_BLOCKER, severity: 'major', viewport: 'tablet' };

test('一条 blocker 在场时,交付声明念出它,而不是说「没什么要回答的了」', () => {
  const block = deliveredBlock({ closesNow: true }, [WHITESPACE_BLOCKER, TABLET_MAJOR]);
  assert.equal(block.status, 'now', '序列确实闭合了——这条修的是措辞,不是判定');
  assert.equal(block.blockers.length, 1, 'major 不是 blocker,不该被一起算进去');
  assert.deepEqual(block.blockers[0], {
    viewId: 'technician-workbench',
    viewport: 'desktop',
    dimension: 'whitespace',
    message: 'bottom 63% of the first screen carries nothing',
    fix: WHITESPACE_BLOCKER.fix,
  }, '页面和视口要在里面:一条不说在哪一页的 blocker 没法被回答');

  // 那两句把矛盾往错方向收口的话不能再出现。「nothing above one is a defect」在一条
  // **低于**阈值的发现旁边是假的,而 `stop` 正是运行据以停下的那句。
  assert.equal(block.stop, undefined, 'blocker 在场时不许再印「Stop here」');
  assert.doesNotMatch(JSON.stringify(block), /Hand it over\./u);
  assert.doesNotMatch(JSON.stringify(block), /nothing above one is a defect/u);
  assert.match(block.detail, /1 blocker-severity finding/u);
  assert.ok(block.ifSomethingIsWrong, '要留着往上游回答的那条路');
});

test('没有 blocker 时,原来那两句一个字没变', () => {
  const block = deliveredBlock({ closesNow: true }, [TABLET_MAJOR]);
  assert.equal(block.detail, 'This product is deliverable. Hand it over.');
  assert.match(block.stop, /^Stop here unless the person who asked for it has said what is still wrong\./u);
  assert.match(block.stop, /nothing above one is a defect\.$/u);
  assert.equal(block.blockers, undefined);

  // 第二圈也一样:措辞不同,判定相同。
  const second = deliveredBlock({ closedBefore: true }, []);
  assert.equal(second.status, 'already');
  assert.match(second.detail, /already deliverable before this run/u);
});

test('序列没闭合就没有交付声明——这条键的缺席本身是一句话', () => {
  assert.equal(deliveredBlock({ closesNow: false, closedBefore: false }, []), null);
  assert.equal(deliveredBlock(null, []), null);
  assert.equal(deliveredBlock(undefined, undefined), null);
});

test('findings 缺席或不是数组时不炸——judge 的形状不是这条的判据', () => {
  assert.equal(deliveredBlock({ closesNow: true }).detail,
    'This product is deliverable. Hand it over.');
  assert.equal(deliveredBlock({ closesNow: true }, null).blockers, undefined);
  assert.equal(deliveredBlock({ closesNow: true }, [null, undefined]).blockers, undefined);
});

// 转录里那份 smoke 判决的形状，原样：删和建它撤销了,改的那条撤销不了。
const DIRTY_SMOKE = {
  status: 'ok',
  seedReplay: {
    status: 'replayed',
    restored: ['Budget/initial-budget-1'],
    notReplayable: [{ entity: 'Expense', id: 'initial-expense-1' }],
  },
  qaRecordsRemoved: { removed: ['HouseholdMember/0cffd3b7'] },
  seedRecovery: {
    stop: 'nocode preview — stop it first; the seeder only runs at server start',
    remove: ['/app/generated-app/.data/app.sqlite'],
    start: 'nocode preview <root>',
  },
};

test('上一趟 smoke 把库弄脏了,交付声明念出它,而不是说「交出去吧」', () => {
  const block = deliveredBlock({ closesNow: true }, [TABLET_MAJOR], DIRTY_SMOKE);
  assert.equal(block.status, 'now', '序列确实闭合了——这条修的也是措辞,不是判定');
  assert.equal(block.stop, undefined,
    '「已经没有什么要回答的了」在还有东西要回答的时候必须缺席');
  assert.doesNotMatch(block.detail, /Hand it over\./u);
  assert.match(block.detail, /`smoke` left values in the database/u);

  // 要能照着做:哪几行放不回去、怎么清、清完做什么。
  assert.deepEqual(block.seedResidue.notReplayable, [{ entity: 'Expense', id: 'initial-expense-1' }]);
  assert.equal(block.seedResidue.recovery, DIRTY_SMOKE.seedRecovery);
  assert.match(block.seedResidue.thenRerun, /nocode smoke <root> --url <url>/u,
    '清除方式必须是它产生的方式,否则这个键一旦点亮就再也灭不掉');
  assert.match(block.seedResidue.detail, /QA-<Entity>-<timestamp>/u,
    '读的人要认得出页面上那个字符串');
});

test('blocker 和脏数据同时在场时,两条都念,不是二选一', () => {
  const block = deliveredBlock({ closesNow: true }, [WHITESPACE_BLOCKER], DIRTY_SMOKE);
  assert.equal(block.blockers.length, 1);
  assert.ok(block.seedResidue);
  assert.match(block.detail, /blocker-severity finding\(s\)/u);
  assert.match(block.detail, /smoke` left values in the database/u);
  assert.match(block.detail, /; and /u, '两条要读成一句话,不是两段各说各的');
});

test('smoke 干净、没跑过、或报告读不出来,都不点亮这一段', () => {
  const clean = { ...DIRTY_SMOKE, seedRecovery: undefined };
  for (const [label, smoke] of [
    ['干净的 smoke', clean],
    ['没跑过', null],
    ['报告读不出来', undefined],
    ['形状完全不对', { status: 'blocked' }],
  ]) {
    const block = deliveredBlock({ closesNow: true }, [], smoke);
    assert.equal(block.seedResidue, undefined, `${label}:不该有 seedResidue`);
    assert.equal(block.detail, 'This product is deliverable. Hand it over.', `${label}:原话不变`);
    assert.ok(block.stop, `${label}:stop 还在`);
  }
});

test('调用方真的接上了这个函数——不是只有测试在调它', async () => {
  // memory: warn-branch-never-executed。上面四条测的是函数;这条测的是 `nocode.mjs` 里
  // 那个把它印出来的调用方,和它读的那个键名。
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../nocode.mjs', import.meta.url), 'utf8');
  assert.match(source, /deliveredBlock \} = await import\('\.\/scripts\/lib\/delivered-block\.mjs'\)/u);
  // 调用方现在是 `smoke` 自己:序列在它这里闭合,它的 result 就是脏数据那条读的判决。
  // 从前挂在 `judge --url` 上、读上一趟 smoke 的报告 —— 那让每趟运行都得先付两份自评报告。
  const smokeBranch = source.slice(source.indexOf("if (command === 'smoke')"), source.indexOf("if (command === 'judge')"));
  assert.match(smokeBranch, /deliveredBlock\(state, \[\], result\)/u,
    'smoke 的判决要被传进去,否则脏数据那条分支永远不会执行');
  assert.match(smokeBranch, /deliveryState\(ledger, \{ command: 'smoke' \}\)/u,
    '闭合的判断要以 smoke 为收尾问流水账');
  assert.doesNotMatch(source, /This product is deliverable\. Hand it over\./u,
    '这句话只能有一份,否则两份会各自漂移');
});
