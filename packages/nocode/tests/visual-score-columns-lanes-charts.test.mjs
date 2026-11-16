// 四条判据,每一条都拿一份真实的干净观测破坏一处。
//
// 这四条补的是同一个盲点:既有的度量全都在数**墨**——某一格有没有东西、某一行占了多少宽度——
// 而一份真交付的产物在这些数上全部合格,同时:
//
//   `/report/sales`  订单数 15 / 35 / 55 / 75 / 95 / 115,排名 17 / 37 / 57 / 77 / 97 / 117
//   `/member/list`   性别一列六条记录全是「男」;四条泳道里两条 0 条记录,右半屏是空的
//   `/report/sales`  4 个类目 2 根柱子的柱状图占了 352px 高
//
// judge 给这份产物 91 分、7 条 finding,维度只有 whitespace 与 blankColumn。上面这些一句话
// 没说,因为「这一列说了什么」「这条泳道横向占了多少」「这张图画了几个记号」这三个观测量
// 采集那侧根本没有。
//
// 判定这侧是纯函数,所以每条判据都能做变异测试:取一份真实的、零 finding 的观测,只破坏一处,
// 断言**只有那一个维度开口、其余全部沉默**。`visual-score.mjs` 的文件头注要求的就是这个。
// 三份观测都录自宴策通那份真产物(1440x900,hotel-admin),不是编的:
//   visual-observation-board.json    /banquet/chance  三条泳道都有记录 —— 零 finding 的干净基线
//   visual-observation-chart.json    /report/analyse  六个桶全部画出来的柱状图 —— 同上
//   visual-observation-counted.json  /report/sales    上面那三条缺陷所在的那一页本身
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  scoreView, disqualifyingFindings, numericCell, uniformColumns, countedColumns, laneBands,
  THRESHOLDS,
} from '../scripts/lib/visual-score.mjs';
import { probeSource } from '../scripts/lib/visual-probe.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const load = async name => JSON.parse(await readFile(path.join(here, 'fixtures', name), 'utf8'));
const BOARD = await load('visual-observation-board.json');
const CHART = await load('visual-observation-chart.json');
const COUNTED = await load('visual-observation-counted.json');

// 每次从字符串重新解析,免得一个用例的破坏漏进下一个用例。
const board = () => JSON.parse(JSON.stringify(BOARD));
const chart = () => JSON.parse(JSON.stringify(CHART));

const dimensionsOf = (observation, { viewport = 'desktop', viewType = 'KanbanBoard' } = {}) =>
  scoreView(observation, { viewId: 'x', viewport, appContext: { viewType } })
    .findings.map(item => item.dimension).sort();
const evidenceOf = (observation, dimension, options) =>
  scoreView(observation, { viewId: 'x', viewport: options?.viewport ?? 'desktop',
    appContext: { viewType: options?.viewType ?? 'KanbanBoard' } })
    .findings.find(item => item.dimension === dimension);

// 一列若干个值,套进基线里第一列的位置。总数跟着值走 —— 判据只看**整列**,采样过的列不算。
const withColumn = (observation, { field = 'gender', label = '性别', values }) => {
  const next = observation;
  next.columns = [
    ...(next.columns ?? []).filter(column => column.field !== field),
    { field, label, total: values.length, filled: values.filter(value => value !== '').length, values },
  ];
  return next;
};

// --- 基线本身必须是干净的 ---------------------------------------------------------
// 一条在自己的夹具上就开口的判据不叫标定过。

test('两份基线观测都是零 finding —— 变异测试的前提', () => {
  assert.deepEqual(dimensionsOf(board()), []);
  assert.deepEqual(dimensionsOf(chart(), { viewType: 'ChartView' }), []);
});

// --- uniformColumn ------------------------------------------------------------------

test('整列同值:只有 uniformColumn 开口,证据里印出列名和那个值', () => {
  // `/member/list` 上真实的那一列:六条记录的性别全是「男」。
  const observation = withColumn(board(), { values: ['男', '男', '男', '男', '男', '男'] });
  assert.deepEqual(dimensionsOf(observation), ['uniformColumn']);
  const found = evidenceOf(observation, 'uniformColumn');
  assert.equal(found.severity, 'minor');
  assert.match(found.evidence, /性别/u, '列名要印出来');
  assert.match(found.evidence, /"男"/u, '值本身也要印出来,读的人不用再去开页面');
  assert.match(found.evidence, /6\/6/u);
});

test('取值不同的同一列什么都不报', () => {
  // 同一张卡上的 `单位` 列,同样六行,六个不同的值。
  assert.deepEqual(dimensionsOf(withColumn(board(), {
    field: 'unit', label: '单位',
    values: ['宏图科技', '中远物流', '新程电子', '海通置业', '远大医疗', '金桥装饰'],
  })), []);
});

test('布尔列豁免 —— 一个只有两个取值的列落在一边是常态,不是缺陷', () => {
  // 豁免的依据是 `record-fields.tsx` 那张 15 个语言的表:布尔字段渲染出来只可能是这三十个词
  // 里的一个。这是一个**闭集**,不是猜的词表。
  for (const word of ['是', '否', 'Yes', 'No', 'Não', 'Hayır', '아니오', 'いいえ', 'Нет', 'لا']) {
    assert.deepEqual(dimensionsOf(withColumn(board(), {
      field: 'voided', label: '已作废', values: [word, word, word, word, word],
    })), [], `${word} 是布尔`);
  }
  // 大小写不该让豁免失效。
  assert.deepEqual(dimensionsOf(withColumn(board(), {
    field: 'vip', label: 'VIP', values: ['no', 'no', 'no', 'no'],
  })), []);
  // 而「男」不在那张表上 —— 性别不是布尔,同值就是同值。
  assert.deepEqual(dimensionsOf(withColumn(board(), { values: ['男', '男', '男', '男'] })),
    ['uniformColumn']);
});

test('三行不报,列里有空格不报', () => {
  assert.deepEqual(dimensionsOf(withColumn(board(), { values: ['男', '男', '男'] })), [],
    `三条看不出是不是巧合;判据的地板是 ${THRESHOLDS.uniformColumnRows}`);
  // 半空的列是 `blankColumn` 那一族的事,「四个非空格全一样」是比这条判据弱的另一句话。
  assert.deepEqual(dimensionsOf(withColumn(board(), {
    values: ['男', '男', '', '男', '—', '男'],
  })), []);
});

test('uniformColumns 只看列,不看它在哪个视图上', () => {
  assert.deepEqual(
    uniformColumns({ columns: [{ field: 'a', label: 'A', total: 4, filled: 4, values: ['x', 'x', 'x', 'x'] }] }),
    [{ field: 'a', label: 'A', value: 'x', rows: 4 }]);
  assert.deepEqual(uniformColumns({}), []);
});

test('采样过的列两条判据都放过 —— 「每一行」不能是一句关于一百行里四十行的话', () => {
  // 探针每列最多记 40 格,`total` 记的是真实行数。两者不等就是被采样过了。
  const sampled = { field: 'a', label: 'A', total: 100, filled: 100, values: Array(40).fill('x') };
  assert.deepEqual(uniformColumns({ columns: [sampled] }), []);
  assert.deepEqual(countedColumns({ columns: [{ field: 'b', label: 'B', total: 100,
    values: Array.from({ length: 40 }, (_, index) => String(index * 20 + 10)) }] }), []);
});

// --- countedColumn --------------------------------------------------------------------
//
// 判据照抄 `new-sKills/tests/counted-numeric-column.test.mjs`:是**恒定步长**,不是「区间窄」。
// 那份测试两头都钉过,这里把同样的两头再钉一遍,因为这一侧读的是渲染出来的字符串而不是
// 计划文件里的数字 —— 中间多了一个解析器,而解析器是能把两头都弄错的地方。

test('等差数列:只有 countedColumn 开口,证据里印出值和步长', () => {
  // `/report/sales` 上真实的那两列。
  const observation = withColumn(board(), {
    field: 'orderCount', label: '订单数', values: ['15', '35', '55', '75', '95', '115'],
  });
  assert.deepEqual(dimensionsOf(observation), ['countedColumn']);
  const found = evidenceOf(observation, 'countedColumn');
  assert.equal(found.severity, 'major');
  assert.match(found.evidence, /订单数/u);
  assert.match(found.evidence, /15 \/ 35 \/ 55 \/ 75 \/ 95 \/ 115/u);
  assert.match(found.evidence, /step 20/u);
  assert.match(found.fix, /fixtures --review/u, '给出下一步');
});

test('真实的窄区间不算缺陷 —— 判据是等差,不是区间窄', () => {
  // 一家咖啡馆:六个价格挤在 22–39,区间比上面那条窄得多,但步长不恒定。
  assert.deepEqual(dimensionsOf(withColumn(board(), {
    field: 'price', label: '价格', values: ['¥28.00', '¥32.00', '¥22.00', '¥39.00', '¥26.00', '¥35.00'],
  })), []);
  // 同样六个值,若被排成等差就该报 —— 顺序无关,排序后看步长。
  assert.deepEqual(dimensionsOf(withColumn(board(), {
    field: 'price', label: '价格', values: ['¥22.00', '¥25.00', '¥28.00', '¥31.00', '¥34.00', '¥37.00'],
  })), ['countedColumn']);
  // 页面上的顺序被打乱也照样认得出来:`/control/task` 的看板把 排序 列按泳道摊开,
  // DOM 里的次序是 10 / 70 / 30 / 90 / 50 / 110。
  assert.deepEqual(dimensionsOf(withColumn(board(), {
    field: 'sortOrder', label: '排序', values: ['10', '70', '30', '90', '50', '110'],
  })), ['countedColumn']);
});

test('三行不报,空值不报,步长为零归 uniformColumn 管', () => {
  assert.deepEqual(dimensionsOf(withColumn(board(), {
    field: 'orderCount', label: '订单数', values: ['15', '35', '55'],
  })), [], '三条看不出是不是计数');
  assert.deepEqual(dimensionsOf(withColumn(board(), {
    field: 'orderCount', label: '订单数', values: ['15', '35', '', '75', '95'],
  })), [], '有空值时这条判据说不了话');
  assert.deepEqual(dimensionsOf(withColumn(board(), {
    field: 'orderCount', label: '订单数', values: ['12', '12', '12', '12', '12'],
  })), ['uniformColumn'], '步长为零是整列同值,不是计数');
});

test('非数值列不看 —— 日期是等差也不报', () => {
  // `/control/task` 的创建日期真的是 2026/8/18 起每两天一条,而这条判据读不出日期里的数,
  // 于是它沉默。少报一条比编一条便宜,这一条在报告里点了名。
  assert.deepEqual(dimensionsOf(withColumn(board(), {
    field: 'createdOn', label: '创建日期',
    values: ['2026/8/18', '2026/8/20', '2026/8/22', '2026/8/24', '2026/8/26'],
  })), []);
});

test('解析器认渲染出来的钱和百分比,认不出来的整列放过', () => {
  assert.equal(numericCell('15'), 15);
  assert.equal(numericCell('¥3,580.00'), 3580);
  assert.equal(numericCell('-12.5'), -12.5);
  assert.equal(numericCell('5%'), 5);
  assert.equal(numericCell('3.580,00'), 3580, '最后一个分隔符后面不是三位数就是小数点');
  assert.equal(numericCell('1,234'), 1234, '后面正好三位数就是千分位');
  assert.equal(numericCell('1 234,50'), 1234.5, '窄空格也是千分位');
  for (const value of ['1.8万', 'abc', '', '—', '2026/8/18', 'T-1042']) {
    assert.equal(numericCell(value), null, JSON.stringify(value));
  }
  // 一格解析不出来,整列就退出这条判据。
  assert.deepEqual(countedColumns({ columns: [
    { field: 'a', total: 5, values: ['10', '30', '50', '70', '1.8万'] },
  ] }), []);
  // 千分位和货币符号不该挡住等差:¥11,430 / ¥22,860 / ¥34,290 / ¥45,720 步长 11430。
  assert.equal(countedColumns({ columns: [
    { field: 'a', label: 'A', total: 4, values: ['¥11,430.00', '¥22,860.00', '¥34,290.00', '¥45,720.00'] },
  ] }).length, 1);
});

test('小数的等差不被浮点误差挡掉', () => {
  assert.equal(countedColumns({ columns: [
    { field: 'a', label: 'A', total: 4, values: ['0.1', '0.2', '0.3', '0.4'] },
  ] }).length, 1);
});

// --- emptyLane ------------------------------------------------------------------------

test('看板半屏是空的:只有 emptyLane 开口', () => {
  // `/member/list` 上真实的那条带:草稿 3 / 生效 0 / 停用 3 / 已归档 0,四条各 272px。
  const observation = board();
  observation.lanes = [
    { id: 'draft', label: '草稿', band: 0, width: 272, left: 280, top: 234, records: 3, emptyState: false, overflowScroll: false },
    { id: 'active', label: '生效', band: 0, width: 272, left: 568, top: 234, records: 0, emptyState: true, overflowScroll: false },
    { id: 'inactive', label: '停用', band: 0, width: 272, left: 856, top: 234, records: 3, emptyState: false, overflowScroll: false },
    { id: 'archived', label: '已归档', band: 0, width: 272, left: 1144, top: 234, records: 0, emptyState: true, overflowScroll: false },
  ];
  assert.deepEqual(dimensionsOf(observation), ['emptyLane']);
  const found = evidenceOf(observation, 'emptyLane');
  assert.equal(found.severity, 'minor');
  assert.match(found.message, /2 of 4/u);
  assert.match(found.message, /50%/u);
  assert.match(found.evidence, /生效, 已归档 empty/u, '空的是哪几条要点名');
  assert.match(found.evidence, /草稿 3/u, '有记录的那几条也要,读的人才知道对比');
});

test('三条泳道空一条正好是地板,空的那条再窄一点就沉默', () => {
  const withWidths = (emptyWidth, fullWidth) => {
    const observation = board();
    observation.lanes = [
      { id: 'a', label: '生效中', band: 0, width: fullWidth, left: 280, top: 234, records: 2 },
      { id: 'b', label: '已赢单', band: 0, width: fullWidth, left: 280 + fullWidth + 16, top: 234, records: 2 },
      { id: 'c', label: '已流失', band: 0, width: emptyWidth, left: 280 + 2 * (fullWidth + 16), top: 234, records: 0 },
    ];
    return dimensionsOf(observation);
  };
  assert.deepEqual(withWidths(368, 368), ['emptyLane'], '1/3 正好到地板');
  assert.deepEqual(withWidths(300, 400), [], `${(300 / 1100).toFixed(2)} 没到 ${THRESHOLDS.emptyLaneShare.toFixed(2)}`);
});

test('一条都没有的看板归 emptyState,不归这条', () => {
  const observation = board();
  observation.lanes = [
    { id: 'a', label: '草稿', band: 0, width: 272, left: 280, top: 234, records: 0 },
    { id: 'b', label: '生效', band: 0, width: 272, left: 568, top: 234, records: 0 },
  ];
  assert.ok(!dimensionsOf(observation).includes('emptyLane'));
});

test('横向滚动的带只按屏幕上那一段算', () => {
  // `/control/task`:六条泳道,带宽 1512px 大于 1440px 的窗口。整条带里空的占 3/6;
  // 屏幕上看得见的是 5 条整的加半条 —— 空的仍占 47%,截图上就是两个虚线空框加半个。
  const scrolling = () => {
    const observation = board();
    observation.lanes = ['已停用', '已启用', '已指派', '进行中', '已完成', '失败'].map((label, index) => ({
      id: `s${index}`, label, band: 0, width: 192, left: 280 + index * 208, top: 262,
      records: index % 2 === 0 ? 2 : 0, overflowScroll: true,
    }));
    return observation;
  };
  assert.deepEqual(dimensionsOf(scrolling()), ['emptyLane']);
  // 反过来:空的那些全在屏幕外,读者一条都没看见 —— 那不是留白,那是还没滚到的泳道。
  const offscreen = board();
  offscreen.lanes = [
    { id: 'a', label: '草稿', band: 0, width: 500, left: 280, top: 234, records: 3, overflowScroll: true },
    { id: 'b', label: '生效', band: 0, width: 500, left: 796, top: 234, records: 2, overflowScroll: true },
    { id: 'c', label: '停用', band: 0, width: 500, left: 1500, top: 234, records: 0, overflowScroll: true },
    { id: 'd', label: '已归档', band: 0, width: 500, left: 2016, top: 234, records: 0, overflowScroll: true },
  ];
  assert.deepEqual(dimensionsOf(offscreen), []);
});

test('手机上泳道是竖着堆的,那是 whitespace 的问题不是这条的', () => {
  const stacked = board();
  stacked.viewport = { width: 390, height: 844 };
  stacked.lanes = [
    { id: 'a', label: '草稿', band: 0, width: 358, left: 16, top: 396, records: 3 },
    { id: 'b', label: '生效', band: 0, width: 358, left: 16, top: 800, records: 0 },
    { id: 'c', label: '停用', band: 0, width: 358, left: 16, top: 1100, records: 3 },
    { id: 'd', label: '已归档', band: 0, width: 358, left: 16, top: 1400, records: 0 },
  ];
  assert.equal(laneBands(stacked).size, 0, '同一个 left、不同的 top:这是一摞,不是一条带');
  assert.ok(!dimensionsOf(stacked, { viewport: 'mobile' }).includes('emptyLane'));
});

// --- chartDeadSpace ---------------------------------------------------------------------

test('352px 画两根柱子:只有 chartDeadSpace 开口', () => {
  // `/report/sales` 上真实的那张图:「总有效订单 按 状态」,四个类目,草稿与停用有值,
  // 生效与已归档是 0,绘图区 1110x352。
  const observation = chart();
  observation.charts = [{
    caption: '总有效订单 按 状态', title: '总有效订单 按 状态', kind: 'bar',
    plotHeight: 352, plotWidth: 1110, buckets: 4, marks: 2,
  }];
  assert.deepEqual(dimensionsOf(observation, { viewType: 'ChartView' }), ['chartDeadSpace']);
  const found = evidenceOf(observation, 'chartDeadSpace', { viewType: 'ChartView' });
  assert.equal(found.severity, 'minor');
  assert.match(found.message, /352px/u);
  assert.match(found.evidence, /2 of 4 bar/u, '画了几个、一共几个类目,两个数都要');
  assert.match(found.evidence, /1110x352/u);
});

test('画满的图不报,矮的图不报', () => {
  const at = (marks, buckets, plotHeight) => {
    const observation = chart();
    observation.charts = [{ caption: 'c', title: 'c', kind: 'bar', plotHeight, plotWidth: 1110, buckets, marks }];
    return dimensionsOf(observation, { viewType: 'ChartView' });
  };
  assert.deepEqual(at(6, 6, 352), [], '六个桶六根柱子,352px 是它该占的');
  assert.deepEqual(at(3, 4, 352), [], `三根超过 ${THRESHOLDS.chartMarks} 的上限`);
  // 手机上 `chart-view.tsx` 把绘图区压到 `min-h-[16rem]` = 256px。同样两根柱子,
  // 那个高度是它自己定的下限,不是浪费。
  assert.deepEqual(at(2, 4, 256), [], `256px 没到 ${THRESHOLDS.chartPlotHeight}px 的门槛`);
  assert.deepEqual(at(2, 4, 300), ['chartDeadSpace'], '300px 正好到门槛');
});

test('一个记号都没数到时沉默 —— 那是量到了动画的中间帧,不是缺陷', () => {
  // 采集那侧按 `<path>` 在不在数,恰恰是为了不被 recharts 那 1.5 秒的入场动画骗到。
  // 万一还是数出 0(比如换了一个图表库),这里宁可不说话。
  const observation = chart();
  observation.charts = [{ caption: 'c', title: 'c', kind: 'bar', plotHeight: 352, plotWidth: 1110, buckets: 6, marks: 0 }];
  assert.deepEqual(dimensionsOf(observation, { viewType: 'ChartView' }), []);
  // 认不出是什么图的也沉默。
  observation.charts = [{ caption: 'c', title: 'c', kind: null, plotHeight: 352, plotWidth: 1110, buckets: 0, marks: 0 }];
  assert.deepEqual(dimensionsOf(observation, { viewType: 'ChartView' }), []);
});

// --- 这四条不进 DISQUALIFYING ---------------------------------------------------------

test('新维度一个都不判死 —— 它们说的是「这一页说得不好」,不是「这一页不能用」', () => {
  const observation = withColumn(board(), {
    field: 'orderCount', label: '订单数', values: ['15', '35', '55', '75', '95', '115'],
  });
  observation.lanes = [
    { id: 'a', label: '草稿', band: 0, width: 272, left: 280, top: 234, records: 3 },
    { id: 'b', label: '生效', band: 0, width: 272, left: 568, top: 234, records: 0 },
    { id: 'c', label: '停用', band: 0, width: 272, left: 856, top: 234, records: 3 },
    { id: 'd', label: '已归档', band: 0, width: 272, left: 1144, top: 234, records: 0 },
  ];
  observation.charts = [{ caption: 'c', title: 'c', kind: 'bar', plotHeight: 352, plotWidth: 1110, buckets: 4, marks: 2 }];
  const result = scoreView(observation, { viewId: 'x', viewport: 'desktop', appContext: { viewType: 'KanbanBoard' } });
  assert.deepEqual(result.findings.map(item => item.dimension).sort(),
    ['chartDeadSpace', 'countedColumn', 'emptyLane']);
  assert.deepEqual(disqualifyingFindings(result.findings), []);
  // major 10 + minor 3 + minor 3 = 16
  assert.equal(result.score, 84);
});


// --- 真页面本身 -----------------------------------------------------------------------

test('简报点名的那一页,原样回放:两条判据开口,内容和截图对得上', () => {
  // `/report/sales`「销售排行榜」,录于生成侧修好之前。截图 `1440-report-sales.png` 上:
  // 订单数 15 / 35 / 55 / 75 / 95 / 115,排名 17 / 37 / 57 / 77 / 97 / 117,
  // 一张 4 个类目 2 根柱子的图占了表格上方 352px。改这一版之前 judge 对这一页一句话没说。
  const result = scoreView(JSON.parse(JSON.stringify(COUNTED)),
    { viewId: 'report-sales', viewport: 'desktop', appContext: { viewType: 'ChartView' } });
  assert.deepEqual(result.findings.map(item => item.dimension).sort(),
    ['chartDeadSpace', 'countedColumn']);
  const counted = result.findings.find(item => item.dimension === 'countedColumn');
  assert.match(counted.message, /2 numeric column\(s\)/u, '订单数和排名,两列都要点出来');
  assert.match(counted.evidence, /订单数: 15 \/ 35 \/ 55 \/ 75 \/ 95 \/ 115 — constant step 20/u);
  assert.match(counted.evidence, /排名: 17 \/ 37 \/ 57 \/ 77 \/ 97 \/ 117 — constant step 20/u);
  // 同一页上的 销售金额 是真值,不该被连坐。
  assert.doesNotMatch(counted.evidence, /销售金额/u);
  assert.match(result.findings.find(item => item.dimension === 'chartDeadSpace').evidence,
    /总有效订单 按 状态: 2 of 4 bar/u);
});

// --- 采集那一侧的合同 -------------------------------------------------------------------
//
// 探针是一段送进浏览器的源码,判定这侧只看得见它返回的东西,所以两半之间的约定只能钉在
// 文本上 —— 颜色那条判据和可访问性那条判据都是这么钉的。

test('探针把三个新观测量按判定侧读的名字带回来', () => {
  const source = probeSource();
  for (const key of ['lanes,', 'charts,', 'COLUMN_VALUE_SAMPLE']) {
    assert.ok(source.includes(key), `探针不再返回 ${key}`);
  }
  assert.match(source, /\[data-kanban-column\]/u, '泳道靠这个标记找');
  assert.match(source, /\[data-chart-panel\]/u, '图表靠这个标记找');
  assert.match(source, /valueTextOf/u, '单元格的值要把自己那个手机端标签减掉');
  // 减标签这一步不能少:表格里 `<td data-field-value>` 套着一个 `lg:hidden` 的
  // `<span data-field-name>订单数</span>`,连着读出来是「订单数15」,两条列判据全哑。
  assert.match(source, /entry\.values\.push\(text/u, 'values 要装的是减完标签的文本');
});

test('图表按画出来的形状数,不按量出来的高度数', () => {
  const source = probeSource();
  // 高度会随 recharts 那 1.5 秒的入场动画变,同一份页面连跑三遍会给出三个不同的答案。
  assert.match(source, /\['bar', 'g\.recharts-bar-rectangle', 'path'\]/u);
  assert.doesNotMatch(source, /marks = [^\n]*getBoundingClientRect/u,
    '数记号不许再看 bbox 的高度');
  // 而形状挂载得比页面 settle 晚一两帧,所以这一段是等过的 —— 探针为此才是 async。
  assert.ok(source.startsWith('(async () => {'), '探针整段是一个 async IIFE');
  assert.match(source, /requestAnimationFrame\(tick\)/u);
});
