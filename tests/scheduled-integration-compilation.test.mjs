import test from 'node:test';
import assert from 'node:assert/strict';
import { compileDomainPlan } from '../packages/shared/scripts/domain-plan.mjs';

test('schedule settings and receipt mappings survive compilation without literal credentials', () => {
  const window = { settingsEntity: 'Preferences', daysField: 'lead', timezoneField: 'timezone' };
  const recurrence = { frequencyField: 'frequency', rules: { monthly: { unit: 'month' } } };
  const contract = { app: { entities: [], integrations: [{ id: 'mail', kind: 'smtp', config: {
    password: 'must-not-be-compiled', passwordEnv: 'MAIL_PASSWORD', requireConfigured: true,
    settingsEntity: 'Preferences', settingsFields: { password: 'appPassword', host: 'host' },
    receipt: { entity: 'Delivery', fields: { status: 'result', error: 'reason' }, sentValue: 'Delivered' },
  } }], reminders: [{ id: 'due', entity: 'Invoice', dateField: 'due', integration: 'mail', title: 'Due',
    window, recurrence, completion: { field: 'paidAt', period: 'month' },
    threshold: { entity: 'Expense', via: 'invoice', amountField: 'amount', expectedField: 'budget', title: 'Over budget', body: '{{actual}}' },
  }] } };
  const plan = compileDomainPlan(contract);
  assert.equal(plan.integrations[0].config.password, undefined);
  assert.equal(plan.integrations[0].config.settingsFields.password, 'appPassword');
  assert.equal(plan.integrations[0].config.requireConfigured, true);
  assert.equal(plan.integrations[0].config.receipt.entity, 'Delivery');
  assert.deepEqual(plan.reminders[0].window, window);
  assert.deepEqual(plan.reminders[0].recurrence, recurrence);
  assert.equal(plan.reminders[0].completion.period, 'month');
  assert.equal(plan.reminders[0].threshold.via, 'invoice');
});
