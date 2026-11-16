import test from 'node:test';
import assert from 'node:assert/strict';
import {aggregateChartSeries} from '../template-fragment/structures/chart-series.ts';
// 跨度超过 400 天才按月;这三条跨两年,月键照旧、数字时间戳照旧、按时间排序照旧。
test('date trend counts numeric server timestamps and sorts chronologically rather than by volume',()=>{assert.deepEqual(aggregateChartSeries([{date:Date.parse('2026-09-03')},{date:'2024-08-05'},{date:'2026-09-04'}],{dimension:'date',date:true}),[{key:'2024-08',value:1},{key:'2026-09',value:2}]);});
// 一份「每日完成数量」的图,数据落在最近 30 天里,原来画成两根柱子(2026-08、2026-09)。
// 跨度 ≤ 62 天按天,≤ 400 天按周(周一为键),再长按月。
test('a date axis whose records span a month buckets by day, a year by week',()=>{
  assert.deepEqual(aggregateChartSeries([{date:'2026-09-03'},{date:'2026-08-05'},{date:'2026-09-03'}],{dimension:'date',date:true}),[{key:'2026-08-05',value:1},{key:'2026-09-03',value:2}]);
  assert.deepEqual(aggregateChartSeries([{date:'2026-09-03'},{date:'2026-01-07'},{date:'2026-09-06'}],{dimension:'date',date:true}),[{key:'2026-01-05',value:1},{key:'2026-08-31',value:2}]);
  assert.deepEqual(aggregateChartSeries([{date:'2026-09-03',mood:4},{date:'2026-09-03',mood:2},{date:'2026-09-04',mood:5}],{dimension:'date',date:true,measure:'mood',aggregate:'average'}),[{key:'2026-09-03',value:3},{key:'2026-09-04',value:5}]);
});
test('severity/type totals reconcile with rows and declared empty categories remain zero',()=>{assert.deepEqual(aggregateChartSeries([{severity:'high'},{severity:'high'},{severity:'low'}],{dimension:'severity',states:['low','high','critical']}),[{key:'low',value:1},{key:'high',value:2},{key:'critical',value:0}]);});
