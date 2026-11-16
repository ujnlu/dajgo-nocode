import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcilePlannedActual } from '../scripts/fixtures.mjs';

test('actual amount does not exceed its planned counterpart', () => {
  const fields = [{ name: 'plannedAmount' }, { name: 'actualAmount' }];
  const row = reconcilePlannedActual({ plannedAmount: 100, actualAmount: 130 }, fields);
  assert.equal(row.actualAmount, 100);
});

test('negative variance is preserved and derived actual values are not seeded over', () => {
  const fields = [{ name: 'budget' }, { name: 'actual', rollup: { aggregate: 'sum' } }];
  assert.equal(reconcilePlannedActual({ budget: 100, actual: 130 }, fields).actual, 130);
  assert.equal(reconcilePlannedActual({ plannedAmount: 100, actualAmount: 80 }, [
    { name: 'plannedAmount' }, { name: 'actualAmount' },
  ]).actualAmount, 80);
});
