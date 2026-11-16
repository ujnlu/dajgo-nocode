import { forgeFile } from './paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { occurrences, dayKey, completedThisPeriod } = await import(await forgeFile('templates/web-db-user/shared/recurrence.ts'));
const spec={dateField:'due',frequencyField:'frequency',rules:{monthly:{unit:'month'},biweekly:{unit:'day',interval:14},annual:{unit:'year'},secondWednesday:{unit:'weekday',weekday:3,ordinal:2}}};
test('month-end recurrences clamp and recover the original day',()=>{
 assert.deepEqual(occurrences({due:'2026-01-31',frequency:'monthly'},spec,'2026-02-01','2026-03-31'),['2026-02-28','2026-03-31']);
});
test('biweekly occurrences keep their anchor across daylight saving',()=>{
 assert.deepEqual(occurrences({due:'2026-03-01',frequency:'biweekly'},spec,'2026-03-01','2026-03-31'),['2026-03-01','2026-03-15','2026-03-29']);
});
test('ordinal weekdays, annual leap days and no-date once rows',()=>{
 assert.deepEqual(occurrences({frequency:'secondWednesday'},spec,'2026-09-01','2026-10-31'),['2026-09-09','2026-10-14']);
 assert.deepEqual(occurrences({due:'2024-02-29',frequency:'annual'},spec,'2025-01-01','2025-12-31'),['2025-02-28']);
 assert.deepEqual(occurrences({},spec,'2026-09-01','2026-09-30'),[]);
 assert.equal(dayKey('2026-02-30'),null);
 for (const value of [null, undefined, '', false]) assert.equal(dayKey(value),null);
});
test('monthly completion uses the configured timezone',()=>{
 assert.equal(completedThisPeriod('2026-08-31T23:50:00Z',Date.parse('2026-09-01T00:10:00Z'),'UTC'),false);
 assert.equal(completedThisPeriod('2026-08-31T23:50:00Z',Date.parse('2026-09-01T00:10:00Z'),'Asia/Shanghai'),true);
});
