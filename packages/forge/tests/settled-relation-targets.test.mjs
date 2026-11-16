import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import { fixtureRequest, applyFixtures } from '../scripts/fixtures.mjs';

// An entity settled in an earlier round is correctly absent from the request's
// `entities` -- nobody is being asked to write its records. Its *relationships* were
// still shown, and `coverageProblems` still demanded a link into it. So the author was
// asked for a value it had never been shown.
//
// Measured: a field-service contract whose `Technician` is an operational resource --
// seeded at scaffold time by `populateOperationalResourceFixtures`, therefore settled --
// and whose `WorkOrder.technician` points at it. Ten relation cells came back empty and
// `fixtures --apply` returned FIXTURES_INVALID. The request never named
// `technician-01..04`, and no amount of re-reading it would have.
//
// The disclosure is the fix: `settledRecordIds` says what the settled records are called.

const CONTRACT = 'industry/final-app-definition.json';
const PLAN = 'industry/fixture-plan.json';
const RESPONSE = 'industry/planning-response.json';

// `Technician` reaches operational-resource status through a `ResourceUtilizationView`.
// In the measured run that view sat three levels inside a command centre; the walker
// recurses, so a top-level one takes the same branch and reads. `SparePart` is here to
// be linked to nothing, which is what makes the narrowing assertion mean anything.
const definition = {
  app: {
    name: 'field-service',
    entities: [
      {
        name: 'Technician',
        label: '技师',
        primaryField: 'name',
        stateField: 'status',
        fields: [
          { name: 'name', type: 'text', label: '姓名' },
          { name: 'region', type: 'text', label: '区域' },
          { name: 'status', type: 'status', label: '状态', options: ['available', 'dispatched'] },
        ],
      },
      {
        name: 'WorkOrder',
        label: '工单',
        primaryField: 'orderNo',
        fields: [
          { name: 'orderNo', type: 'text', label: '工单号' },
          { name: 'summary', type: 'text', label: '故障描述' },
          { name: 'technician', type: 'relation', label: '技师', relation: { entity: 'Technician' } },
        ],
      },
      {
        name: 'SparePart',
        label: '备件',
        primaryField: 'sku',
        fields: [
          { name: 'sku', type: 'text', label: '编号' },
          { name: 'onHand', type: 'number', label: '库存' },
        ],
      },
    ],
    relationships: [
      { sourceEntity: 'WorkOrder', targetEntity: 'Technician', sourceField: 'technician', type: 'many-to-one' },
    ],
    views: [
      { id: 'technician-utilization', type: 'ResourceUtilizationView', entity: 'Technician', subjectField: 'name' },
      { id: 'work-orders', type: 'EntityList', entity: 'WorkOrder' },
      { id: 'spare-parts', type: 'EntityList', entity: 'SparePart' },
    ],
    roles: { defaultRole: 'staff', roles: { staff: { access: '*' } } },
  },
};

async function appRoot({ settleTechnician = true } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-settled-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, CONTRACT), JSON.stringify(definition), 'utf8');

  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { scripts } = await assetPaths();
  const { createFixturePlan, populateOperationalResourceFixtures } =
    await import(path.join(scripts, 'generation-governance.mjs'));
  const plan = settleTechnician
    ? populateOperationalResourceFixtures(createFixturePlan(definition), definition)
    : createFixturePlan(definition);
  await writeFile(path.join(root, PLAN), JSON.stringify(plan), 'utf8');
  return { root, plan };
}

// What an author writes back, with the one value under test left to the caller. The two
// rows differ in more than their identity because the plan validator refuses a record
// set that varies the identity alone -- a real response has to satisfy both gates.
const responseFor = (request, technicianIds) => ({
  schemaVersion: 1,
  mode: 'ai-authored-data',
  fixtures: {
    entities: [
      {
        entity: 'WorkOrder',
        identityField: 'orderNo',
        mode: 'initial-data',
        records: [
          { orderNo: 'WO-0001', summary: '空调不制冷', technician: technicianIds[0] },
          { orderNo: 'WO-0002', summary: '外机异响', technician: technicianIds[1 % technicianIds.length] },
        ],
      },
      {
        entity: 'SparePart',
        identityField: 'sku',
        mode: 'initial-data',
        records: [{ sku: 'SP-0001', onHand: 12 }, { sku: 'SP-0002', onHand: 4 }],
      },
    ],
    relationships: request.relationships.map(relation => ({
      ...relation,
      coverage: [
        { sourceRecordId: 'WO-0001', targetRecordId: technicianIds[0] },
        { sourceRecordId: 'WO-0002', targetRecordId: technicianIds[1 % technicianIds.length] },
      ],
    })),
  },
});

test('an entity settled at scaffold time really is absent from the request it is linked into', async () => {
  const { root, plan } = await appRoot();

  // The premise the rest of the file rests on: without it this would assert nothing.
  const settled = plan.entities.find(entry => entry.entity === 'Technician');
  assert.equal(settled.mode, 'initial-data', 'Technician is pre-seeded, not pending');
  assert.ok(settled.records.length > 0, 'and the seeds are on disk');

  const request = await fixtureRequest(root);
  assert.equal(request.status, 'authoring-required', request.detail ?? '');
  assert.ok(!request.entities.some(entry => entry.entity === 'Technician'),
    'nobody is asked to write Technician records');
  assert.ok(request.relationships.some(relation => relation.targetEntity === 'Technician'),
    'yet the relationship into it is still shown, and coverage still demanded');
});

test('the request discloses the identity values of a settled relation target', async () => {
  const { root, plan } = await appRoot();
  const request = await fixtureRequest(root);

  const disclosed = request.settledRecordIds?.Technician;
  assert.ok(disclosed, 'the settled target is disclosed');
  assert.equal(disclosed.identityField, 'name');

  const onDisk = plan.entities.find(entry => entry.entity === 'Technician')
    .records.map(record => record.name);
  assert.deepEqual(disclosed.recordIds, onDisk,
    'and what it discloses is exactly what is seeded, not a paraphrase');

  // The rule is what carries the disclosure to a reader that skims. Without it the key
  // is one more unexplained field in a large request.
  assert.ok(request.rules.some(rule => rule.includes('settledRecordIds')),
    'the rules name the key');
});

test('a response built from the disclosure applies; one that invents an id does not', async () => {
  const { root } = await appRoot();
  const request = await fixtureRequest(root);
  const disclosed = request.settledRecordIds.Technician.recordIds;
  assert.ok(disclosed.length >= 2, 'the seeds give the author more than one to choose from');

  // The measured failure, reproduced: a plausible name nobody was ever shown.
  await writeFile(path.join(root, RESPONSE), JSON.stringify(responseFor(request, ['张三', '李四'])), 'utf8');
  const invented = await applyFixtures(root);
  assert.equal(invented.code, 'FIXTURES_INVALID',
    'an invented target is refused -- which is why the disclosure has to exist');
  assert.ok(invented.problems.some(problem => problem.includes('is not a Technician record')),
    JSON.stringify(invented.problems));

  await writeFile(path.join(root, RESPONSE), JSON.stringify(responseFor(request, disclosed)), 'utf8');
  const applied = await applyFixtures(root);
  assert.equal(applied.status, 'ok', JSON.stringify(applied));
});

test('narrowing the request past the settled target drops its disclosure', async () => {
  const { root } = await appRoot();

  // The disclosure follows the *shown relationships*, so narrowing to either end of the
  // link keeps it -- WorkOrder still needs a technician to point at.
  const atSource = await fixtureRequest(root, { only: ['WorkOrder'] });
  assert.ok(atSource.settledRecordIds?.Technician, 'the link is shown, so the target is disclosed');

  // Narrowed to an entity in no relationship at all, nothing is shown and nothing is
  // disclosed. A settled entity is not dumped into every request that mentions nothing.
  const elsewhere = await fixtureRequest(root, { only: ['SparePart'] });
  assert.equal(elsewhere.relationships, undefined, 'no relationship is shown');
  assert.equal(elsewhere.settledRecordIds, undefined, 'and nothing is disclosed');
});

test('nothing is disclosed when no entity is settled', async () => {
  const { root } = await appRoot({ settleTechnician: false });
  const request = await fixtureRequest(root);
  assert.ok(request.entities.some(entry => entry.entity === 'Technician'),
    'Technician is being authored here, so its values are the author’s to choose');
  assert.equal(request.settledRecordIds, undefined);
  assert.ok(!request.rules.some(rule => rule.includes('settledRecordIds')),
    'and the rule that explains the key is absent with it');
});

// `Dashboard` contains `board`, and the operational-resource test used a bare
// `/Kanban|Board/`. Every Dashboard View therefore read as a board topology, and paired
// with the resource-name test it pre-seeded any entity whose name contains Room / Asset /
// Resource with `generation-governance.mjs`'s own placeholder values — bypassing the real
// fixture generator on a page that is not a board.
//
// Measured on a derived pet-boarding product before the fix: `RoomType` shipped
// `roomtype-01` / `寄养房型 1 · 房型说明` / `capacity: 10`, while `CareService` — identical
// shape, no matching name — went through the normal path and got 照护服务1号 with real
// values. Which generator seeded an entity was decided by whether its name contains "Room".
test('a Dashboard is not a Kanban board, however its name is spelled', async () => {
  const { createFixturePlan, populateOperationalResourceFixtures } =
    await import('../../shared/scripts/generation-governance.mjs');
  const definition = {
    app: {
      entities: [
        { name: 'RoomType', label: '寄养房型', fields: [{ name: 'name', label: '房型名称', type: 'text' }] },
        { name: 'CareService', label: '照护服务', fields: [{ name: 'name', label: '服务名称', type: 'text' }] },
      ],
      views: [
        { id: 'home', type: 'Dashboard', entity: 'RoomType', entities: ['RoomType', 'CareService'] },
        { id: 'roomtype-list', type: 'EntityList', entity: 'RoomType' },
      ],
    },
  };
  const plan = populateOperationalResourceFixtures(createFixturePlan(definition), definition);
  const byName = new Map(plan.entities.map(entry => [entry.entity, entry]));
  assert.equal(byName.get('RoomType').mode, 'pending',
    'a Dashboard over RoomType must leave it to the real fixture generator');
  assert.equal(byName.get('CareService').mode, 'pending');

  // The other half of the rule, which must keep working: a real board over a resource
  // entity is exactly what the placeholder path is for.
  const board = {
    ...definition,
    app: {
      ...definition.app,
      views: [{ id: 'beds', type: 'KanbanBoard', entity: 'RoomType', entities: ['RoomType'] }],
    },
  };
  const boardPlan = populateOperationalResourceFixtures(createFixturePlan(board), board);
  assert.equal(boardPlan.entities.find(entry => entry.entity === 'RoomType').mode, 'initial-data',
    'a KanbanBoard over a resource entity still pre-seeds');
});
