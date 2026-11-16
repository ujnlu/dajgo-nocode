import test from 'node:test';
import assert from 'node:assert/strict';
import * as forms from '../template-fragment/structures/form-sections.ts';

test('an untouched visible checkbox persists false instead of an absent value', () => {
  const fields = forms.createFormFieldsFor([
    { name: 'name', label: 'Title', type: 'text' },
    { name: 'enabled', label: 'Enabled', type: 'boolean' },
    { name: 'reviewed', label: 'Reviewed', type: 'boolean', filledBy: 'reviewer' },
    { name: 'generated', label: 'Generated', type: 'boolean', generatedOnCreate: true },
  ]);
  const draft = { ...forms.uncheckedBooleansIn(fields), name: 'Untouched checkbox' };
  const persisted = JSON.parse(JSON.stringify(draft));
  assert.equal(persisted.enabled, false);
  assert.equal('reviewed' in persisted, false);
  assert.equal('generated' in persisted, false);
  assert.ok(fields.some(field => field.name === 'enabled'), 'the checkbox must remain available');
});

test('scoped true values and selected choices survive checkbox initialization', () => {
  const fields = [{ name: 'enabled', label: 'Enabled', type: 'boolean' },
    { name: 'kind', label: 'Kind', type: 'status', options: ['scheduled'] }];
  const draft = { ...forms.uncheckedBooleansIn(fields), ...forms.settledChoicesIn(fields), enabled: true };
  assert.deepEqual(draft, { enabled: true, kind: 'scheduled' });
  assert.deepEqual(forms.settledChoicesIn(fields), { kind: 'scheduled' });
});
