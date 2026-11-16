// `extend` accepted `workflows` but not the `integrations` a `notify` step names, so a workflow
// that sends anything could be added in place while the thing it sends through could only
// arrive by `redomain`. Measured on an SMS panel: 16 requirement outcomes stayed `blocked`
// (`integration.sms` undeclared) with the workflow already compiled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateExtension } from '../scripts/extend-contract.mjs';

const contract = () => ({ app: {
  entities: [{ name: 'Sms', label: '短信', fields: [{ name: 'body', type: 'longText' }] }],
  views: [], integrations: [{ id: 'mail', kind: 'smtp', label: 'Mail' }],
} });
const said = fn => { try { fn(); return ''; } catch (error) { return [...(error.problems ?? []), error.message].join(' | '); } };

test('an integrations-only payload is something to add', () => {
  assert.doesNotThrow(() => validateExtension(contract(), {
    integrations: [{ id: 'sms', kind: 'sms', label: 'HTTP SMS', config: { endpointEnv: 'SMS_API_URL' } }],
  }));
});

test('an unknown kind, a missing id and an existing id are refused, not written', () => {
  assert.match(said(() => validateExtension(contract(), { integrations: [{ id: 'push', kind: 'carrier-pigeon' }] })), /needs a `kind` in/u);
  assert.match(said(() => validateExtension(contract(), { integrations: [{ kind: 'sms' }] })), /need an `id`/u);
  assert.match(said(() => validateExtension(contract(), { integrations: [{ id: 'mail', kind: 'smtp' }] })), /already exists/u);
});

test('the empty-payload refusal names integrations', () => {
  assert.match(said(() => validateExtension(contract(), {})), /nothing to add: .*integration/u);
});
