// `pendingEntityNames` 与 `entities[]` 说的不一样时,记录是准的。实测(2026-09-07,Masader):
// redomain 把 85 条已授权记录并回新计划,名单还是新计划的 5 个名字,这道门连红三次而每页都有行。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mutationReadiness } from '../scripts/mutation-readiness.mjs';

async function app(plan) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mutation-readiness-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: { entities: [{ name: 'Donor', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] }],
      views: [{ id: 'donors', type: 'EntityList', entity: 'Donor', columns: ['name'] }], navigation: [{ view: 'donors' }], roles: {} },
  }));
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(plan));
  return root;
}

test('名单上的实体已带 initial-data 记录时,不再算 pending', async () => {
  const root = await app({
    entities: [{ entity: 'Donor', mode: 'initial-data', identityField: 'name', records: [{ name: '甲' }] }],
    pendingEntityNames: ['Donor'],
  });
  const result = await mutationReadiness(root);
  assert.notEqual(result.status, 'fail', JSON.stringify(result));
});

test('名单上的实体在计划里仍是 pending、或根本没有条目时,照旧 fail', async () => {
  const still = await mutationReadiness(await app({
    entities: [{ entity: 'Donor', mode: 'pending', identityField: 'name', records: [] }],
    pendingEntityNames: ['Donor'],
  }));
  assert.equal(still.status, 'fail');
  assert.match(still.detail, /Donor/u);
  const unknown = await mutationReadiness(await app({ entities: [], pendingEntityNames: ['Donor'] }));
  assert.equal(unknown.status, 'fail');
});
