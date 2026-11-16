// Three defects the browser pass carried into delivered products, each reported from
// the same run: a gate whose message said the two numbers were equal, one create that
// filled every free-text column of a row with the same token, and sentinel rows that
// outlived the pass that made them because the pass was killed before it cleaned up.

import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  distinctMutationFieldValue,
  mutationFieldValue,
  navigationCountProjectionFailure,
  navigationCountProjectionMatches,
} from '../packages/shared/scripts/browser-qa-collector.mjs';
import {
  pendingSnapshot,
  restoreDatabase,
  snapshotDatabase,
} from '../packages/forge/scripts/stages.mjs';

test('navigation count failure names the half that is wrong', () => {
  const attributeWrong = navigationCountProjectionFailure({
    declaredTotal: 13, countText: '13 个功能入口', expectedCount: 14,
  });
  assert.match(attributeWrong, /data-navigation-total is 13/u);
  assert.match(attributeWrong, /authorizes 14/u);

  // The reported failure: attribute correct, text without the digits. The old message
  // printed only declaredTotal, so it read "expected 14, received 14".
  const textWrong = navigationCountProjectionFailure({
    declaredTotal: 14, countText: '首页工作台费用与成本', expectedCount: 14,
  });
  assert.ok(textWrong, 'a count no reader can see is still a failure');
  assert.doesNotMatch(textWrong, /expected 14, received 14/u);
  assert.match(textWrong, /legible/u);

  assert.equal(navigationCountProjectionFailure({
    declaredTotal: 14, countText: '14 个功能入口', expectedCount: 14,
  }), null);
  assert.equal(navigationCountProjectionMatches({
    declaredTotal: 14, countText: '14 个功能入口', expectedCount: 14,
  }), true);
});

test('only the primary field carries the bare sentinel', () => {
  const sentinel = 'QA-ExpenseRecord-1787336105902';
  const of = (fieldName, fieldType = '') => mutationFieldValue({
    fieldName, primaryField: 'itemName', fieldType, sentinel,
  });

  assert.equal(of('itemName'), sentinel);

  const month = of('month');
  const category = of('category', 'text');
  // The delivered defect: 月份 and 费用分类 both read as the same token, so a form that
  // wrote one into the other projected identically to one that did not.
  assert.notEqual(month, category);
  assert.notEqual(month, sentinel);
  assert.ok(month.startsWith(sentinel), 'the row is still findable by the sentinel');
  assert.equal(month, distinctMutationFieldValue({ value: sentinel, discriminator: 'month' }));

  // Typed fields keep their typed values.
  assert.equal(of('expenseDate', 'date'), new Date().toISOString().slice(0, 10));
  assert.equal(of('quantity', 'number'), '2');
});

test('a snapshot a killed run left behind is restored by the next one', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'forge-stages-test-'));
  const dataDir = path.join(root, '.data');
  await mkdir(dataDir, { recursive: true });
  await writeFile(path.join(dataDir, 'app.sqlite'), 'seeded');

  const snapshot = await snapshotDatabase(root);
  assert.deepEqual(snapshot.saved, ['app.sqlite']);

  // The marker is on disk, because `finally` does not run when the process is killed.
  const marker = JSON.parse(await readFile(path.join(root, '.manus/qa-db-snapshot.json'), 'utf8'));
  assert.equal(marker.into, snapshot.into);

  // The pass writes its sentinel rows, then dies.
  await writeFile(path.join(dataDir, 'app.sqlite'), 'seeded + QA-ExpenseRecord-1787336105902');

  const pending = await pendingSnapshot(root);
  assert.deepEqual(pending.saved, ['app.sqlite']);
  await restoreDatabase(pending);
  assert.equal(await readFile(path.join(dataDir, 'app.sqlite'), 'utf8'), 'seeded');

  // Restoring clears the marker, so the next run does not restore a second time.
  assert.equal(await pendingSnapshot(root), null);

  await rm(root, { recursive: true, force: true });
});

test('a marker whose copies are gone is dropped, not acted on', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'forge-stages-test-'));
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await writeFile(path.join(root, '.manus/qa-db-snapshot.json'), JSON.stringify({
    into: path.join(os.tmpdir(), 'forge-qa-db-gone-with-the-reboot'),
    saved: ['app.sqlite'],
    dataDir: path.join(root, '.data'),
  }));

  assert.equal(await pendingSnapshot(root), null);
  await rm(root, { recursive: true, force: true });
});
