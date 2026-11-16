import assert from 'node:assert/strict';
import test from 'node:test';
import { recordDate } from '../template-fragment/structures/record-date.ts';

test('server timestamps and imported ISO dates remain visible on date surfaces', () => {
  const instant = Date.parse('2026-09-03T12:34:56.000Z');
  for (const value of [instant, String(instant), '2026-09-03T12:34:56.000Z']) {
    assert.equal(recordDate(value)?.getTime(), instant);
  }
  assert.equal(recordDate(0)?.getTime(), 0);
  assert.equal(recordDate('2026-09-03')?.toISOString(), '2026-09-03T00:00:00.000Z');
  for (const value of [null, undefined, '', 'invalid', Infinity]) assert.equal(recordDate(value), null);
});
