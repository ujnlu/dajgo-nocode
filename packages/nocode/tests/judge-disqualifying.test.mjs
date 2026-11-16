// 一个页面 404、抛异常、把 `undefined` 印在读者面前，或者在 390px 横向滚动——
// 这四件事发生时，`judge` 的平均分说什么都不算数。
//
// 出处是这套评分自己的算术。`scoreApp` 取所有页面分数的平均，所以一份 60 页的产品里
// 有一页把记录渲染成 `undefined`，报出来的仍然是 97。`deliveredBlock` 已经拦过一次:
// 只要还有 blocker 就不说「交出去吧」——但它只在流水账显示 `scaffold → verify → judge`
// 闭合时才开口，单跑一趟 `judge` 依旧打印高分、把 blocker 埋在 `findings[]` 里、退出 0。
//
// 这里钉的是分界线本身，不是「有没有 blocker」：`fill` 和 `whitespace` 的 severe 档同样是
// blocker，同样是真缺陷，但它们说的是「这页太空」，答法是补内容——把它们变成硬失败，就是
// 逼着下一趟运行去裁图凑密度（本仓付过这个学费）。它们继续走 `deliveredBlock` 那条
// 「带着它们一起交」的路。四个功能性维度走不通那条路，所以在这里分开。

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

import { scoreView, scoreApp, disqualifyingFindings } from '../scripts/lib/visual-score.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const baseline = JSON.parse(await readFile(path.join(here, 'fixtures/visual-observation-list.json'), 'utf8'));
const clone = () => structuredClone(baseline);
const VIEW = { viewId: 'appointment-list', viewport: 'desktop', appContext: { viewType: 'EntityList' } };
const entry = (viewId, viewport, observation) => ({ viewId, viewport, viewType: 'EntityList', observation });

test('a View that threw while rendering is a finding, not a silently-scored fallback', () => {
  // `judge` has always attached `pageErrors` and nothing ever read them: the page scored
  // on whatever the error boundary left behind.
  const observation = clone();
  observation.pageErrors = ["Cannot read properties of undefined (reading 'map')"];
  const result = scoreView(observation, VIEW);
  assert.deepEqual([...new Set(result.findings.map(item => item.dimension))], ['pageError']);
  assert.equal(result.findings[0].severity, 'blocker');
  assert.match(result.findings[0].message, /threw while rendering/u);
  // 归属可能滞后一页，读者必须被告知，否则会去查错页面。
  assert.match(result.findings[0].fix, /next View measured|the one before it/u);
});

test('an empty pageErrors array says nothing', () => {
  const observation = clone();
  observation.pageErrors = [];
  assert.deepEqual(scoreView(observation, VIEW).findings, []);
});

test('the four functional dimensions disqualify; the two density ones do not', () => {
  const blockers = [
    { dimension: 'routing', severity: 'blocker' },
    { dimension: 'rawValue', severity: 'blocker' },
    { dimension: 'pageError', severity: 'blocker' },
    { dimension: 'overflow', severity: 'blocker' },
    { dimension: 'fill', severity: 'blocker' },
    { dimension: 'whitespace', severity: 'blocker' },
  ];
  assert.deepEqual(
    disqualifyingFindings(blockers).map(item => item.dimension),
    ['routing', 'rawValue', 'pageError', 'overflow'],
  );
});

test('severity carries the viewport claim: desktop overflow is major and does not disqualify', () => {
  // `overflow` 在移动端是 blocker、桌面端是 major，这条分级早就在 `scoreView` 里。
  // 这里确认分界线读的是那个分级，而不是又写了一份自己的视口规则。
  const broken = () => {
    const observation = clone();
    observation.document.scrollWidth = observation.document.clientWidth + 320;
    observation.overflowing = [{ element: 'table', right: observation.document.clientWidth + 320 }];
    return observation;
  };
  const desktop = scoreView(broken(), VIEW);
  const mobile = scoreView(broken(), { ...VIEW, viewport: 'mobile' });
  assert.equal(disqualifyingFindings(desktop.findings).length, 0);
  assert.equal(disqualifyingFindings(mobile.findings).length, 1);
});

test('a clean product reports an empty list, not an absent key', () => {
  // 空数组而不是 undefined：读者（和退出码）要能问「有没有」而不必先问「这个键在不在」。
  const verdict = scoreApp([entry('appointment-list', 'desktop', clone())]);
  assert.deepEqual(verdict.disqualifying, []);
  assert.equal(verdict.score, 100);
});

test('one broken page is not absorbed by the good ones it is averaged with', () => {
  // 这就是那个盲区的算术：29 个满分页 + 1 个把 `undefined` 印出来的页，平均分仍然好看。
  const broken = clone();
  broken.pageErrors = ['TypeError: rows is not iterable'];
  const entries = [
    ...Array.from({ length: 29 }, (unused, index) => entry(`view-${index}`, 'desktop', clone())),
    entry('broken-view', 'desktop', broken),
  ];
  const verdict = scoreApp(entries);
  // 稀释以前是整个盲区：29 个好页把坏页拉平，`score` 读起来和没坏一样，只有 `disqualifying`
  // 说话。现在 `score` 取的是最差十分位，`meanScore` 保留旧的算术平均——两个数并排放着，
  // 断言的是**它们的关系**，不是某个绝对数字：这批同构页面还会互相触发 `repetition`，
  // 把两个数一起压低，而关系不受影响。
  const worst = Math.min(...verdict.views.filter(view => view.score !== null).map(view => view.score));
  assert.ok(verdict.score < verdict.meanScore,
    `the decile has to move where the mean does not (score ${verdict.score}, mean ${verdict.meanScore})`);
  assert.ok(verdict.meanScore - worst > verdict.score - worst,
    'the mean must still show the dilution the decile no longer has');
  // 三十页里坏一页，十分位取三页，所以坏页仍然只占其中一格 —— 分数会动，但不会等于坏页自己。
  // 一页崩掉这件事由 `disqualifying` 兜底，不指望分数替它把门关上。
  assert.equal(verdict.disqualifying.length, 1);
  assert.equal(verdict.disqualifying[0].viewId, 'broken-view');
  assert.equal(verdict.disqualifying[0].dimension, 'pageError');
  // 每条都要带着「去哪、做什么」，和其他 finding 同一条规矩。
  assert.ok(verdict.disqualifying[0].fix);
});

test('a 404 route disqualifies even though it is never scored', () => {
  // `routing` 的 finding 来自 `scoreView` 的提前返回分支：那一页不进平均分。
  // 不进平均分和「不算数」是两回事，这里钉的就是这个区别。
  const missing = clone();
  missing.outcome = 'not-found';
  const verdict = scoreApp([
    entry('appointment-list', 'desktop', clone()),
    entry('ghost-view', 'desktop', missing),
  ]);
  assert.equal(verdict.measured, 1);
  assert.equal(verdict.disqualifying.length, 1);
  assert.equal(verdict.disqualifying[0].dimension, 'routing');
});

test('a refused page is reported but does not disqualify', () => {
  // access-denied 是 major，且是导航/授权的缺陷不是页面的——`scoreView` 早就这么分了。
  const denied = clone();
  denied.outcome = 'access-denied';
  const verdict = scoreApp([entry('locked-view', 'desktop', denied)]);
  assert.equal(verdict.findings.length, 1);
  assert.deepEqual(verdict.disqualifying, []);
});

test('a sparse page stays deliverable-with-caveats rather than becoming a failure', () => {
  // 密度类 blocker 的完整路径：报出来、扣分、但不进 `disqualifying`，
  // 于是 `deliveredBlock` 那条「带着它们一起交」仍然可达。
  const sparse = clone();
  sparse.ink.surfaceRowProfile = sparse.ink.surfaceRowProfile.map((unused, index) =>
    (index < sparse.ink.surfaceRowProfile.length * 0.1 ? 1 : 0));
  const verdict = scoreApp([entry('sparse-view', 'desktop', sparse)]);
  const dimensions = new Set(verdict.findings.map(item => item.dimension));
  assert.ok(dimensions.has('fill') || dimensions.has('whitespace'),
    `expected a density finding, got: ${[...dimensions].join(', ')}`);
  assert.deepEqual(verdict.disqualifying, []);
});

// —— 打印出去的那一块 ——
// 和 `deliveredBlock` 抽出来的理由一样：格式化这一步留在 `nocode.mjs` 的判支里，
// 就只有跑一整趟带浏览器的 `judge` 才会被执行一次。
test('the not-deliverable block is silent on a clean run and names the way out on a broken one', async () => {
  const { notDeliverableBlock, deliveredBlock } = await import('../scripts/lib/delivered-block.mjs');
  assert.equal(notDeliverableBlock([]), null);
  assert.equal(notDeliverableBlock(), null);
  assert.equal(notDeliverableBlock(null), null);

  const block = notDeliverableBlock([{ viewId: 'ghost-view', viewport: 'desktop', dimension: 'routing' }]);
  assert.equal(block.count, 1);
  assert.match(block.thenRerun, /nocode extend/u);
  // 「这一趟记为失败」必须说出来，否则读者会以为序列已经闭合。
  assert.match(block.thenRerun, /recorded as a failure|stays open/u);
  // 且不许出现「交出去吧」——两块在同一份结果里不能都成立。
  assert.doesNotMatch(JSON.stringify(block), /deliverable\. Hand it over/u);

  // 密度类 blocker 走的仍然是另一条路：序列闭合、念出来、不失败。
  const sparse = deliveredBlock({ closesNow: true }, [{
    severity: 'blocker', dimension: 'whitespace', viewId: 'sparse-view', viewport: 'desktop',
    message: 'bottom 63% of the first screen carries nothing', fix: 'grow the surface',
  }]);
  assert.equal(sparse.blockers.length, 1);
  assert.equal(notDeliverableBlock([]), null);
});

// —— 崩溃页 ——
// 这一条是本次改动里唯一一条单元测试全绿、真跑却完全不点亮的判据，所以它的测试要钉的是
// **机制**，不是输出。第一版读的是 `page.on('pageerror')` 收集来的 `pageErrors`：模板自带
// `ErrorBoundary`，React 把渲染期异常送进它、不让异常到达 window,于是那个数组在这套模板下
// 对渲染崩溃结构性地永远为空——这也是它被采集了很久却从没有人读、也没人发现的原因。
// 实测（一个 View 里故意抛）：页面加载 483ms → 8274ms、fill 掉到 0.32、hierarchy 变了、
// 那一页仍然打 90 分，`pageErrors` 一条没有。
//
// 所以真正的信号是错误边界自己画出来的那块屏，判据改读 `[data-error-boundary]`。
// 这个属性跨两个包：nocode 的 probe 选它，forge 的模板画它。一端改名另一端会静默失效,
// 下面两条把两端一起钉住。
test('the probe tells a crashed page from a product page', async () => {
  const { probeSource } = await import('../scripts/lib/visual-probe.mjs');
  const source = probeSource();
  assert.match(source, /\[data-error-boundary\]/u);
  // 崩溃屏替换掉整条路由，所以它必须排在另外两个判定之前:路由此前决定的东西已经不在屏上了。
  assert.ok(source.indexOf('[data-error-boundary]') < source.indexOf('[data-route-denied]'),
    'the crashed check has to come before the router ones');
});

test('the template still draws the attribute the probe looks for', async () => {
  const { templateFile } = await import('./paths.mjs');
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(
    await templateFile('client/src/components/ErrorBoundary.tsx'), 'utf8');
  assert.match(source, /data-error-boundary/u,
    'ErrorBoundary lost the marker `visual-probe.mjs` selects it by');
});

test('a crashed page is a blocker, disqualifies, and is never scored', () => {
  const crashed = clone();
  crashed.outcome = 'crashed';
  const result = scoreView(crashed, VIEW);
  // 不打分:那块屏上的每个数字量的都是错误屏,不是这个 View。
  assert.equal(result.score, null);
  assert.equal(result.unmeasured, 'crashed');
  assert.equal(result.findings[0].dimension, 'pageError');
  assert.equal(result.findings[0].severity, 'blocker');
  // 「React 捕获了它,所以没有任何 uncaught error 被记下来」——读者必须知道去哪找堆栈,
  // 否则他会去翻一份永远是空的日志。
  assert.match(result.findings[0].fix, /React caught this|stack on the page/u);
  assert.equal(disqualifyingFindings(result.findings).length, 1);
});

test('the crashed page leaves the average instead of voting in it', () => {
  // 这就是盲区的算术在真产物上的样子:实测一份 13 页的产品,崩溃页原本以 90 分进平均、
  // 整体报 98;现在它退出平均(整体仍报 98),但 `disqualifying` 非空、退出码非零。
  // 分数不动而结论翻转,正是「严重问题不该被优点抵消」要的形状。
  const crashed = clone();
  crashed.outcome = 'crashed';
  const verdict = scoreApp([
    entry('good-view', 'desktop', clone()),
    entry('owner-contacts', 'desktop', crashed),
  ]);
  assert.equal(verdict.score, 100);
  assert.equal(verdict.measured, 1);
  assert.deepEqual(verdict.unmeasured, [{ viewId: 'owner-contacts', viewport: 'desktop', why: 'crashed' }]);
  assert.equal(verdict.disqualifying.length, 1);
});

// —— 报表页不是记录集合 ————————————————————————————————————————————————
//
// 一个 `systemResource: 'report'` 的 View 渲染的是期间表：每月一行，跨实体求和。它按构造
// 就不带 `[data-record-id]`、也不带 `[data-empty-state]` —— 两者都没有东西可标。而它在契约
// 里只能写成 `type: 'EntityList'`（`payload-help` 只给了 `systemResource` + `reportId`，
// `type` 仍是必填），于是 `isCollectionView` 把它读成记录列表。实测一份西语 POS：报表页
// 渲染了 12 个月的真实汇总，被判了 4 条 `emptyState` major，一个视口一条。
//
// `trash` 不在豁免里，而且必须不在：回收站列的是真记录，`TrashView` 自己画空态，
// 那条规则对它是对的。
test('a report surface is not held to the record-collection rules', () => {
  const observation = {
    surface: { width: 1440, height: 900, inkedRows: 40, lastInkedRow: 40 },
    records: { count: 0, fieldMarkers: 0, emptyStateVisible: false },
    controls: [], headings: [{ level: 1, text: 'Reporte mensual' }],
    typography: [{ px: 14, weight: 400, runs: 20 }, { px: 24, weight: 700, runs: 1 }],
  };
  const asList = scoreView(observation, {
    viewId: 'reporte-mensual', viewport: 'desktop', appContext: { viewType: 'EntityList' },
  });
  assert.ok(
    asList.findings.some(f => f.dimension === 'emptyState'),
    '没有豁免时这条规则必须开火，否则下面那半个断言什么都没证明',
  );

  const asReport = scoreView(observation, {
    viewId: 'reporte-mensual',
    viewport: 'desktop',
    appContext: { viewType: 'EntityList', systemResource: 'report' },
  });
  assert.deepEqual(
    asReport.findings.filter(f => f.dimension === 'emptyState'), [],
    '报表页没有记录可标，也没有空态可画 —— 这条规则的前提对它不成立',
  );

  // 回收站列的是记录，规则对它照旧。
  const asTrash = scoreView(observation, {
    viewId: 'trash', viewport: 'desktop',
    appContext: { viewType: 'EntityList', systemResource: 'trash' },
  });
  assert.ok(
    asTrash.findings.some(f => f.dimension === 'emptyState'),
    '回收站空了就该画空态，豁免不能扩到它头上',
  );
});
