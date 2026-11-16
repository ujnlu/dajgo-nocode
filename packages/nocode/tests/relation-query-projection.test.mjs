// 关系字段的 `relationQuery`:选择器只提供那条声明查询返回的行(开放的时段、在售的商品),
// 而不是目标实体的每一行。投影只在查询真的声明过时带上它。
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { forgeFile } from './paths.mjs';
const { projectContract } = await import(pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')));

const app = (relationQuery, queries) => ({ app: {
  entities: [
    { name: 'TrialSlot', fields: [{ name: 'label', type: 'text' }, { name: 'status', type: 'status', options: [{ value: 'available' }, { value: 'booked' }] }] },
    { name: 'TrialBooking', fields: [{ name: 'childName', type: 'text' }, { name: 'slot', type: 'relation', relationEntity: 'TrialSlot', ...(relationQuery ? { relationQuery } : {}) }] } ],
  queries,
  views: [{ id: 'book', type: 'EntityForm', entity: 'TrialBooking' }],
  roles: { roles: { admin: { access: '*' } } } } });

test('a relationQuery naming a declared query survives projection beside relationEntity', () => {
  const contract = projectContract(app('open-slots', [{ id: 'open-slots', source: 'TrialSlot', where: 'record.status == "available"' }]));
  const slot = contract.entities.find(e => e.name === 'TrialBooking').fields.find(f => f.name === 'slot');
  assert.equal(slot.relationEntity, 'TrialSlot');
  assert.equal(slot.relationQuery, 'open-slots');
});

test('a relationQuery naming no declared query is dropped rather than shipped to a picker that would list nothing', () => {
  const contract = projectContract(app('open-slots', []));
  const slot = contract.entities.find(e => e.name === 'TrialBooking').fields.find(f => f.name === 'slot');
  assert.equal(slot.relationEntity, 'TrialSlot');
  assert.equal(slot.relationQuery, undefined);
  const plain = projectContract(app(undefined, [])).entities.find(e => e.name === 'TrialBooking').fields.find(f => f.name === 'slot');
  assert.equal(plain.relationQuery, undefined);
});
