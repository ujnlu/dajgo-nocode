import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { deriveDomain } from '../packages/forge/scripts/derive-domain.mjs';
import { validateExtension } from '../packages/forge/scripts/extend-contract.mjs';
import { createContractLayerProjections } from '../packages/shared/scripts/contract-layer-projections.mjs';
import { compileDomainPlan } from '../packages/shared/scripts/domain-plan.mjs';
function payload(policy = 'log_and_continue', type = 'create_record') {
  return { name: 'Movement register', entities: ['StockLot', 'StockMovement'].map(name => ({ name, label: name, primaryField: 'name',
    fields: [{ name: 'name', label: 'Name', type: 'text', required: true }] })),
    workflows: [{ id: 'movement', label: 'Movement', enabled: true, trigger: { type: 'record_created', entity: 'StockLot' },
      steps: [{ id: 'insert', type, entity: 'StockMovement', values: { name: '$record.name' }, onInsertError: policy }] }] };
}
test('derive and domain compilation retain the opt-in in executable steps and definitions', async () => {
  const root = await mkdtemp('/tmp/optional-insert-contract-');
  const result = await deriveDomain(root, payload(), { prompt: 'Inventory movement register' });
  const contract = JSON.parse(await readFile(`${result.packDir}/app-definition.json`, 'utf8'));
  const plan = compileDomainPlan(createContractLayerProjections(contract).domain);
  const workflow = plan.workflows.find(w => w.id === 'movement');
  assert.equal(workflow.steps[0].onInsertError, 'log_and_continue');
  assert.equal(workflow.definition.steps[0].onInsertError, 'log_and_continue');
  assert.throws(() => validateExtension(contract, { workflows: payload().workflows }), /already|existing|重复|存在|redefin/i);
});
test('derive rejects unknown policy and wrong step type before generating executable workflows', async () => {
  for (const input of [payload('ignore'), payload('log_and_continue', 'update_record')]) {
    const root = await mkdtemp('/tmp/optional-insert-invalid-');
    await assert.rejects(deriveDomain(root, input, { prompt: 'Inventory movement register' }), /onInsertError/);
  }
});
