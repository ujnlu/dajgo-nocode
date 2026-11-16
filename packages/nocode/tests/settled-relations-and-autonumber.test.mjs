import assert from 'node:assert/strict';
import test from 'node:test';

// Two defects measured on the same run of a 13-entity field-service product, both in the
// generated record set rather than in any page.

test('a relation into a settled entity is filled from what forge disclosed', async () => {
  // Scaffold pre-seeds operational resources into the fixture plan, so forge marks them
  // settled and leaves them out of the request's `entities`. The pool was built only from
  // what this pass generates, so `WorkOrder.technician` had nothing to point at: 10 of 60
  // relation cells blank, both technician relationships `coverage: []`, `--apply` stopped
  // on FIXTURES_INVALID, and all twelve authored entities stayed pending.
  const { settledRelationPool, valueForField } = await import('../scripts/fixtures.mjs');

  const request = {
    entities: [{ entity: 'WorkOrder' }],
    settledRecordIds: {
      Technician: { identityField: 'name', recordIds: ['technician-01', 'technician-02'] },
    },
  };
  const pool = settledRelationPool(request, null);
  assert.deepEqual(pool.get('Technician'), ['technician-01', 'technician-02']);

  // And the pool is what the generator actually reads: the assertion is the filled cell,
  // not the Map.
  const field = { name: 'technician', type: 'relation', relationEntity: 'Technician', ownerEntity: 'WorkOrder' };
  const filled = [0, 1, 2].map(index => valueForField(field, index, true, pool, 'WO-0001'));
  assert.ok(filled.every(value => request.settledRecordIds.Technician.recordIds.includes(value)),
    `every cell holds a real technician (${JSON.stringify(filled)})`);
  assert.ok(new Set(filled).size > 1, 'and the rows are not all the same technician');
});

test('the pool falls back to the plan on disk when forge discloses nothing', async () => {
  // The disclosure is a forge-side change. A vendored `dist/dajgo-forge` predating it
  // emits no `settledRecordIds`, and the same fact is on disk one directory away.
  const { settledRelationPool } = await import('../scripts/fixtures.mjs');

  const plan = {
    entities: [
      { entity: 'Technician', mode: 'initial-data', identityField: 'name',
        records: [{ name: 'technician-01' }, { name: 'technician-02' }, { name: 'technician-01' }] },
      { entity: 'WorkOrder', mode: 'pending', identityField: 'orderNo', records: [] },
      { entity: 'SparePart', mode: 'initial-data', identityField: 'sku', records: [{ sku: null }, { sku: '' }] },
    ],
  };
  const pool = settledRelationPool({ entities: [] }, plan);
  assert.deepEqual(pool.get('Technician'), ['technician-01', 'technician-02'],
    'seeded from the plan, deduplicated');
  assert.ok(!pool.has('WorkOrder'), 'a pending entity is this pass’s job, not a settled source');
  assert.ok(!pool.has('SparePart'), 'and an entity whose identities are all blank is no source at all');

  // A disclosure that arrives is the one that wins; the disk read is the fallback, not a
  // merge, so a stale plan cannot contradict what forge just said.
  const disclosed = settledRelationPool(
    { settledRecordIds: { Technician: { identityField: 'name', recordIds: ['tech-A'] } } },
    plan,
  );
  assert.deepEqual(disclosed.get('Technician'), ['tech-A']);
  assert.equal(disclosed.size, 1);
});

test('an autonumber column gets a sequence, not a sentence', async () => {
  // Measured on the same run: `ServiceTicket.ticketNo` (type `autonumber`) rendered
  // `服务请求1号·ticketNo` as the first column of every list, because the vocabulary
  // answered before anything looked at the type. Sequential codes are the entire point of
  // the type, and the vocabulary's own code table (`GBJD-021`) is not sequential.
  const { valueForField } = await import('../scripts/fixtures.mjs');
  const pool = new Map();
  const value = (field, index) => valueForField(
    { ownerEntity: 'ServiceTicket', ownerLabel: '服务请求', language: 'zh', ...field },
    index, true, pool, '服务请求1号',
  );

  for (const type of ['autonumber', 'sequence', 'serial']) {
    const produced = [0, 1, 2].map(index => value({ name: 'ticketNo', label: '工单号', type }, index));
    assert.deepEqual(produced, ['ST-0001', 'ST-0002', 'ST-0003'], `${type} counts`);
  }

  // The prefix comes off the entity name, so two entities in one product do not collide —
  // and the identity of a relation pool is exactly these strings.
  assert.equal(value({ name: 'n', type: 'autonumber', ownerEntity: 'WorkOrder' }, 0), 'WO-0001');
  assert.equal(
    valueForField({ name: 'n', type: 'autonumber', ownerEntity: 'ServiceVisit' }, 3, true, pool, 'x'),
    'SV-0004',
  );
  // A single-word entity has no initials to take, so the first three letters stand in.
  assert.equal(
    valueForField({ name: 'n', type: 'autonumber', ownerEntity: 'Invoice' }, 0, true, pool, 'x'),
    'INV-0001',
  );
});
