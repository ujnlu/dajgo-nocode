import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { fixtureIntegrityGate, providerStripsField } from '../packages/forge/scripts/fixture-integrity.mjs';

// A delivered 预订管理 rendered three reservation cards, each reading `联系电话  –`.
//
// Nothing was wrong with the page and nothing was wrong with the plan: the plan carried a
// phone number for every reservation, and `buildPlannedFixtures` dropped it on the way
// into the database, because a demo does not open holding invented personal contact
// details. That rule is right. What was missing is that the View went on declaring the
// column, so the product shipped a column that can never hold a value — and every gate
// read the plan, saw the numbers, and passed.

const CONTRACT = {
  app: {
    entities: [{
      name: 'Reservation',
      label: '预约',
      primaryField: 'code',
      fields: [
        { name: 'code', label: '预约编号', type: 'text' },
        { name: 'guest', label: '客人姓名', type: 'text' },
        { name: 'phone', label: '联系电话', type: 'phone' },
        { name: 'note', label: '备注', type: 'text', sensitive: true },
      ],
    }],
    views: [{
      id: 'reservation-management',
      type: 'EntityList',
      entity: 'Reservation',
      columns: ['code', 'guest', 'phone'],
    }],
  },
};

async function app({ projection = null } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-dead-column-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(CONTRACT));
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{
      entity: 'Reservation',
      identityField: 'code',
      mode: 'initial-data',
      records: [
        { code: 'YD-0823-001', guest: '周女士', phone: '13800000001' },
        { code: 'YD-0823-002', guest: '陈先生', phone: '13800000002' },
      ],
    }],
  }));
  if (projection) {
    await writeFile(path.join(root, 'industry/surface-projection.json'), JSON.stringify(projection));
  }
  return root;
}

test('the strip rule is the provider\'s, read off the same two facts', () => {
  assert.equal(providerStripsField({ name: 'phone', type: 'phone' }), true);
  assert.equal(providerStripsField({ name: 'email', type: 'email' }), true);
  assert.equal(providerStripsField({ name: 'note', type: 'text', sensitive: true }), true);
  assert.equal(providerStripsField({ name: 'guest', type: 'text' }), false);
});

test('a surface that foregrounds a stripped field is reported with the surface', async () => {
  const result = await fixtureIntegrityGate(await app());

  assert.equal(result.status, 'fail');
  const dead = result.problems.filter(problem => problem.what === 'column the provider never fills');
  assert.equal(dead.length, 1, 'the sensitive field is not foregrounded, so it is not reported');
  assert.equal(dead[0].entity, 'Reservation');
  assert.match(dead[0].detail, /`phone` is typed `phone`/u);
  assert.match(dead[0].detail, /`reservation-management` foregrounds it/u, 'names the surface to repair');
  assert.match(dead[0].detail, /surface-projection\.json/u, 'and the file the repair goes in');
});

test('narrowing the surface clears it, which is the repair the message names', async () => {
  const result = await fixtureIntegrityGate(await app({
    projection: { surfaces: { 'reservation-management': { columns: ['code', 'guest'] } } },
  }));

  assert.deepEqual(
    result.problems?.filter(problem => problem.what === 'column the provider never fills') ?? [],
    [],
  );
});

// The rule exists so a demo does not fabricate contact details. An entity that ships no
// records at all has no column of dashes to report.
test('an empty-state entity is not reported', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-dead-column-empty-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(CONTRACT));
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{ entity: 'Reservation', mode: 'empty-state', reason: '预约由访客提交' }],
  }));

  const result = await fixtureIntegrityGate(root);
  assert.equal(result.status, 'pass');
});
