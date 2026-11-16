// 一个实体两台状态机、没说哪台是生命周期 —— derive 就该说。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const machine = (name, values) => ({ name, label: name, type: 'status', options: values.map(value => ({ value, category: 'info' })),
  transitions: [{ from: values[0], to: values[1], label: 'go' }] });
const payload = (extra) => JSON.stringify({
  name: 'Rx', audience: 'tob', locale: 'de-DE',
  entities: [{ name: 'Order', label: 'Auftrag', primaryField: 'code', ...extra, fields: [
    { name: 'code', label: 'Code', type: 'text' }, machine('paymentStatus', ['offen', 'bezahlt']), machine('status', ['WARTEND', 'ZUGEWIESEN']),
  ] }],
  roles: [{ id: 'admin', label: 'Admin', permissions: { Order: ['*'] } }],
  views: [{ id: 'orders', type: 'EntityList', entity: 'Order' }], navigation: [{ view: 'orders' }],
});
async function rootWith() { const root = await scratchDir('lifecycle-precheck-'); await mkdir(path.join(root, 'forge'), { recursive: true }); await writeFile(path.join(root, 'forge/user-prompt.md'), '# Rx\n处方订单状态与支付状态\n'); return root; }

test('two machines and no stateField is warned, naming both machines', async () => {
  const root = await rootWith();
  try {
    const hit = (await derivePrecheck(root, payload({}))).find(f => f.code === 'NOCODE_LIFECYCLE_AMBIGUOUS');
    assert.ok(hit); assert.deepEqual(hit.machines, ['paymentStatus', 'status']); assert.equal(hit.severity, 'warn');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('declaring stateField silences it', async () => {
  const root = await rootWith();
  try {
    assert.ok(!(await derivePrecheck(root, payload({ stateField: 'status' }))).some(f => f.code === 'NOCODE_LIFECYCLE_AMBIGUOUS'));
  } finally { await rm(root, { recursive: true, force: true }); }
});
