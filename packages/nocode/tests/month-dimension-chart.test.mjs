// 维度就是月份列时，图表不该被页面的月份窗口切成一个点，且要按时间排序。
//
// 两个缺陷同源，都出在「`text` 月份列是一条时间轴，但 `spec.date` 是 false」这件事上：
//
// 1. `usePanelRecords` 把记录收窄到当前月份。维度是别的列（部门、类别）时这是对的——图表
//    和上面的指标块说的是同一个月。维度**就是**那一列时，收窄之后只剩一个分组：12 行 12 个
//    月的账画出来是一个点，而它正是为「总花费…趋势」声明的。
// 2. 非日期维度按值倒序排。月份按值排出来的轴是 2026年3月 · 2026年2月 · 2026年6月 ·
//    2025年12月——每个点都对，形状没有意义。
//
// 实测（内部行政管理系统）：库里 12 行、12 个不同月份，改之前 1 个点，改之后 12 个点且
// 坐标轴升序。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FRAGMENT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '../template-fragment/structures');
const read = name => readFile(path.join(FRAGMENT, name), 'utf8');

test('维度即时间列时，声明图表读未收窄的记录', async () => {
  const source = await read('chart-view.tsx');
  assert.match(source, /const scopedOnItsOwnDimension=/u);
  // 两个条件缺一不可：它得是这个实体的时间列，而且那一列得真是月份。
  assert.match(source, /timelineFieldOf\(entity,panel\.unscopedRecords\)\?\.name===dimension/u);
  assert.match(source, /isPeriodColumn\(panel\.unscopedRecords,dimension\)/u);
  // 别的维度照旧走收窄的那一份 —— 和旁边的指标块保持一致。
  assert.match(source, /const records=scopedOnItsOwnDimension\?panel\.unscopedRecords:panel\.records;/u);
  assert.match(source, /records=\{records\}/u);
});

test('`usePanelRecords` 交出未收窄的那一份，只此一个读者', async () => {
  const source = await read('dashboard-summary.tsx');
  assert.match(source, /unscopedRecords: narrowed,/u);
});

test('月份维度按时间升序，不按值倒序', async () => {
  const source = await read('chart-series.ts');
  assert.match(source, /const asMonths = entries\.map/u);
  assert.match(source, /\.sort\(\(a, b\) => \(a\.at as number\) - \(b\.at as number\)\)/u);
  // 全部能解析成月份才排；混合维度仍旧「大的在前」。
  assert.match(source, /asMonths\.length > 1 && asMonths\.every\(row => row\.at !== null\)/u);
  assert.match(source, /return entries\.sort\(\(a, b\) => b\.value - a\.value\);/u);
});

test('两处的月份字面量必须一模一样 —— 这是刻意复制的那一份', async () => {
  const series = await read('chart-series.ts');
  const window = await read('month-window.ts');
  const pattern = /const A_MONTH_LITERAL = (\/.*\/u);/u;
  const inSeries = pattern.exec(series)?.[1];
  const inWindow = pattern.exec(window)?.[1];
  assert.ok(inSeries, 'chart-series.ts 里应当有一份');
  assert.equal(inSeries, inWindow,
    'chart-series.ts 不导入任何东西（它是纯算术），所以这份字面量是抄的；抄的两端必须逐字相同');
});
