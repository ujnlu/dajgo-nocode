// The home page's trend axis, run rather than read.
//
// The suite exists because the defect it covers passed every gate the product had. A
// real run (`lane-prd-3-tob-content-studio`, 2026-08-28) drew a 218px slab of colour
// over the number 7, and measuring the rendered SVG gave the reason: seven data points
// at y=117,117,117,117,117,117,8 on a plot with no Y axis, no tooltip and no markers —
// so nothing on screen said what the flat line was flat *at* — and a bucket list of
// 08-23…08-28 followed by 09-01, in which a four-day gap was drawn with the same
// 107.83px step as the one-day gaps beside it.
//
// The fixtures below are that run's own `industry/fixture-plan.json` values.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const CAN_LOAD_TS = process.features.typescript === 'strip';
const mod = CAN_LOAD_TS ? await import('../template-fragment/structures/trend-series.ts') : {};
const skip = CAN_LOAD_TS ? false : `node ${process.versions.node} cannot load .ts without a flag`;

const counted = (...dates) => dates.map(at => ({ at, value: 1 }));

test('the readonly computed series is copied for Recharts mutable data prop', async () => {
  const source = await readFile(
    new URL('../template-fragment/structures/dashboard-summary.tsx', import.meta.url),
    'utf8',
  );
  assert.match(source, /<BarChart data=\{buckets \? \[\.\.\.buckets\] : \[\]\}/u);
});

// `ContentTask.planPublishDate`, exactly as the run seeded it, plus the two rows the
// browser pass created on 09-01 — which is where the phantom four-day gap came from.
const RUN7 = counted(
  '2026-08-22', '2026-08-23', '2026-08-24', '2026-08-25',
  '2026-08-26', '2026-08-27', '2026-08-28', '2026-09-01', '2026-09-01',
);

test('a gap in the dates is drawn as a gap, not closed up', { skip }, () => {
  const series = mod.trendSeries(RUN7);
  assert.ok(series, 'nine dated records over eleven days is a trend');
  // The old bucketer emitted one entry per *populated* day: 8 buckets for an 11-day span.
  assert.equal(series.buckets.length, 11, 'one bucket per calendar day across the span');
  assert.deepEqual(
    series.buckets.map(bucket => bucket.label),
    ['08-22', '08-23', '08-24', '08-25', '08-26', '08-27', '08-28', '08-29', '08-30', '08-31', '09-01'],
  );
  // The three empty days carry a measured zero. That is the whole difference between
  // this axis and the one that shipped.
  assert.deepEqual(
    series.buckets.map(bucket => bucket.value),
    [1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 2],
  );
});

test('every plotted value is reachable: the total is the sum of what is drawn', { skip }, () => {
  const series = mod.trendSeries(RUN7);
  const total = series.buckets.reduce((sum, bucket) => sum + bucket.value, 0);
  assert.equal(total, RUN7.length, 'no record is summed into a headline the axis omits');
});

test('a count is integral, so the axis may not offer half a record', { skip }, () => {
  assert.equal(mod.trendSeries(RUN7).integral, true);
  // A money measure is not, and the axis must keep its decimals.
  const money = [
    { at: '2026-01-01', value: 8500.5 },
    { at: '2026-01-02', value: 120.25 },
  ];
  assert.equal(mod.trendSeries(money).integral, false);
});

test('the step is the finest one whose contiguous buckets fit the card', { skip }, () => {
  const day = mod.trendSeries(counted('2026-08-22', '2026-08-28'));
  assert.equal(day.step, 'day');
  assert.equal(day.buckets.length, 7);

  // 40 days cannot be drawn day by day within the cap, so it rolls up to weeks — and
  // the weeks are still contiguous.
  const week = mod.trendSeries(counted('2026-01-05', '2026-02-13'));
  assert.equal(week.step, 'week');
  assert.ok(week.buckets.length <= mod.MAX_TREND_BUCKETS);
  assert.deepEqual(week.buckets.map(b => b.value).filter(Boolean), [1, 1]);

  // Three quarters: the old code kept the last seven *populated* days and labelled them
  // `MM-DD`, dropping the year and everything before them.
  const month = mod.trendSeries(counted('2026-01-15', '2026-05-02', '2026-09-30'));
  assert.equal(month.step, 'month');
  assert.deepEqual(month.buckets.map(b => b.label), [
    '2026-01', '2026-02', '2026-03', '2026-04', '2026-05',
    '2026-06', '2026-07', '2026-08', '2026-09',
  ]);
  assert.deepEqual(month.buckets.map(b => b.value), [1, 0, 0, 0, 1, 0, 0, 0, 1]);

  const year = mod.trendSeries(counted('2019-03-01', '2024-11-02'));
  assert.equal(year.step, 'year');
  assert.deepEqual(year.buckets.map(b => b.label), ['2019', '2020', '2021', '2022', '2023', '2024']);
});

test('a span too long even for years keeps a contiguous axis, windowed', { skip }, () => {
  const series = mod.trendSeries(counted('1980-01-01', '2026-01-01'));
  assert.equal(series.step, 'year');
  assert.equal(series.buckets.length, mod.MAX_TREND_BUCKETS);
  // Consecutive, not the two populated years pulled together.
  const labels = series.buckets.map(b => Number(b.label));
  labels.forEach((year, index) => index && assert.equal(year, labels[index - 1] + 1));
});

test('one instant is refused rather than drawn flat', { skip }, () => {
  // A fixture-seeded product writes every row in the same second. The refusal is what
  // keeps a card headed 「走势」 off a single column.
  assert.equal(mod.trendSeries(counted('2026-08-22', '2026-08-22', '2026-08-22')), null);
  assert.equal(mod.trendSeries([]), null);
  assert.equal(mod.trendSeries(counted(null, undefined, '', 'not a date')), null);
  // The floor is two distinct days, asked before any roll-up: two days inside one month
  // must not be refused just because the step would have merged them.
  assert.ok(mod.trendSeries(counted('2026-08-01', '2026-08-02')));
});

test('a calendar day is a day, not an instant read in the local zone', { skip }, () => {
  // Parsed through a local getter west of Greenwich, `2026-08-23` moves to the 22nd and
  // lands in a bucket the axis does not label it under.
  const series = mod.trendSeries(counted('2026-08-23', '2026-08-24'));
  assert.deepEqual(series.buckets.map(b => b.label), ['08-23', '08-24']);
});

test('unparseable dates are dropped, never bucketed as epoch', { skip }, () => {
  const series = mod.trendSeries([
    ...counted('2026-08-22', '2026-08-23'),
    { at: 'tbd', value: 1 },
    { at: null, value: 1 },
  ]);
  assert.deepEqual(series.buckets.map(b => b.label), ['08-22', '08-23']);
  assert.equal(series.buckets.reduce((sum, b) => sum + b.value, 0), 2);
});

test('the axis formatter is locale-aware rather than a translation', { skip }, () => {
  assert.match(mod.compactNumberFor('zh-CN')(1_284_500), /万/u);
  assert.match(mod.compactNumberFor('en')(1_284_500), /M/u);
  // An unparseable locale throws RangeError rather than falling back; a chart with no Y
  // axis is a worse outcome than one with unformatted numbers.
  assert.equal(mod.compactNumberFor('!!not-a-locale')(1234), '1234');
});
