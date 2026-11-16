import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureModeConstraint, validateFixturePlan } from '../packages/shared/scripts/generation-governance.mjs';

const definition = { audience: 'tob', app: {
  entities: ['Delivery', 'MailSettings', 'Account'].map(name => ({ name, primaryField: 'name', fields: [{ name: 'name', type: 'text' }, { name: 'balance', type: 'number' }] })),
  views: ['Delivery', 'MailSettings', 'Account'].map(entity => ({ id: entity, entity, type: 'EntityList' })),
  integrations: [{ id: 'mail', kind: 'smtp', config: { receipt: { entity: 'Delivery' }, settingsEntity: 'MailSettings' } }],
} };
const plan = () => ({ mode: 'ai-authored-data', relationships: [], entities: [
  { entity: 'Delivery', identityField: 'name', mode: 'empty-state', records: [], reason: 'Only actual adapter receipts belong here.' },
  { entity: 'MailSettings', identityField: 'name', mode: 'initial-data', records: [{ name: 'Mail configuration' }] },
  { entity: 'Account', identityField: 'name', mode: 'initial-data', records: [{ name: 'Checking', balance: 50 }, { name: 'Savings', balance: 300 }] },
] });
test('integration receipts remain empty and configuration has one unambiguous record', () => {
  assert.equal(fixtureModeConstraint(definition, definition.app.entities[0]).mode, 'empty-state');
  assert.doesNotThrow(() => validateFixturePlan(plan(), definition));
  const duplicate = plan(); duplicate.entities[1].records.push({ name: 'Other configuration' });
  assert.throws(() => validateFixturePlan(duplicate, definition), /exactly one settings record/);
  const ordinary = plan(); ordinary.entities[2].records.pop();
  assert.throws(() => validateFixturePlan(ordinary, definition), /at least two initial records/);
});
