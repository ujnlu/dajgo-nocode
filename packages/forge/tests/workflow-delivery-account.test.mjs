import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Execute the generic adapter against an isolated, explicitly declared account model.
// The HTTP transport is replaced before any delivery; no request leaves this process.
register('./adapter-resolver.mjs', import.meta.url);
process.env.APP_DATA_DIR ||= await mkdtemp(path.join(tmpdir(), 'workflow-account-'));
const adapter = process.env.WORKFLOW_DELIVERY_TEST_ADAPTER
  || '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan } = await import(adapter + 'plan.ts');
const field = (name, sourceType = 'text', extra = {}) => ({ name, label: name, sourceType, logicalType: sourceType === 'number' ? 'number' : 'string', nullable: true, ...extra });
const senderPolicy = { kind: 'role', id: 'sender', definition: {
  subject: { entity: 'Account', roleField: 'role' },
  entities: { Task: { read: true, actions: ['send'] }, Recipient: { read: true } },
} };
const requires = [
  { field: 'status', operator: '==', value: 'delivered', message: 'Delivery state changed' },
  { field: 'balance', operator: '==', value: 0, message: 'Recipient has outstanding balance' },
];
const step = { type: 'notify', integration: 'local-http', requireConfigured: true,
  bindings: { balance: { via: 'recipient', field: 'balance' }, to: { via: 'recipient', field: 'email' } },
  requires, payload: { to: '$record.to' }, title: 'Result ready', body: 'Your result is ready' };
Object.assign(domainPlan, {
  entities: [
    { name: 'Account', label: 'Account', primaryField: 'email', stateField: 'status', fields: [field('email', 'email'), field('password'), field('role'), field('status')] },
    { name: 'Recipient', label: 'Recipient', primaryField: 'email', fields: [field('email', 'email'), field('balance', 'number')] },
    { name: 'Task', label: 'Task', primaryField: 'title', fields: [field('title'), field('status'), field('ownerKey'), field('recipient', 'relation', { relation: 'Recipient' })] },
  ],
  policies: [{ kind: 'role', id: 'operator', definition: { access: '*' } }, senderPolicy,
    { kind: 'role', id: 'viewer', definition: { subject: { entity: 'Account', roleField: 'role' }, entities: { Task: { read: true } } } }],
  actions: [{ id: 'send', entity: 'Task', definition: { type: 'run_workflow', workflowId: 'send' }, workflows: ['send'] }],
  workflows: [{ id: 'send', definition: { enabled: true }, steps: [step] }],
  stateMachines: [],
  integrations: [{ id: 'local-http', kind: 'webhook', config: { urlEnv: 'WORKFLOW_ACCOUNT_TEST_ENDPOINT' } }],
});
process.env.WORKFLOW_ACCOUNT_TEST_ENDPOINT = 'https://example.invalid/workflow-test';
const { domainRepository: r } = await import(adapter + 'repository.ts');
const { domainDatabase: db } = await import(adapter + 'database.ts');
const { resolveAccountSignIn } = await import(adapter + 'account-sign-in.ts');
const { deliverDueOutbox } = await import(adapter + 'integrations.ts');
const operator = { id: 'test-operator', role: 'operator' };
const originalFetch = globalThis.fetch;
let calls, responseStatus;
test.beforeEach(() => {
  db.exec('DELETE FROM manus_outbox; DELETE FROM manus_records; DELETE FROM manus_audit;');
  senderPolicy.definition.subject = { entity: 'Account', roleField: 'role' };
  step.requires = requires;
  senderPolicy.definition.entities.Task.read = true;
  calls = [];
  responseStatus = 200;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, process.env.WORKFLOW_ACCOUNT_TEST_ENDPOINT);
    calls.push(JSON.parse(options.body));
    return { ok: responseStatus === 200, status: responseStatus };
  };
});
test.after(() => { globalThis.fetch = originalFetch; db.close(); });
function fixture() {
  const account = r.create('Account', { email: 'sender@example.test', password: 'TestOnly123!', role: 'sender', status: 'active' }, operator);
  const actor = resolveAccountSignIn(domainPlan, 'sender@example.test', 'TestOnly123!', entity => r.rows(entity));
  assert.equal(actor?.role, 'sender');
  assert.equal(actor.subjectId, account.id);
  const recipient = r.create('Recipient', { email: 'recipient@example.test', balance: 0 }, operator);
  const task = r.create('Task', { title: 'Delivery', status: 'delivered', ownerKey: actor.subjectId, recipient: recipient.id }, operator);
  r.runAction('Task', task.id, 'send', task.version, actor);
  return { account, actor, recipient, task };
}
const row = () => db.prepare('SELECT * FROM manus_outbox').get();
async function firstFailure() {
  responseStatus = 503;
  const delivery = await deliverDueOutbox(domainPlan.integrations);
  assert.equal(delivery.sent, 0);
  assert.equal(delivery.retrying, 1);
  assert.equal(calls.length, 1);
  assert.equal(row().attempts, 1);
  responseStatus = 200;
}
async function assertRefused(pattern, previousCalls = 0) {
  const delivery = await deliverDueOutbox(domainPlan.integrations, Date.now() + 120000);
  assert.equal(delivery.sent, 0);
  assert.equal(delivery.retrying, 1);
  assert.equal(calls.length, previousCalls, 'an ineligible queued message reached the transport');
  assert.equal(row().status, 'pending');
  assert.match(row().last_error, pattern);
}

test('an active account with its current role sends once and internal policy data stays local', async () => {
  fixture();
  assert.equal((await deliverDueOutbox(domainPlan.integrations)).sent, 1);
  assert.equal(row().status, 'sent');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, 'recipient@example.test');
  assert.equal('__workflowDelivery' in calls[0], false);
  assert.equal('__requireConfigured' in calls[0], false);
  assert.equal((await deliverDueOutbox(domainPlan.integrations)).attempted, 0);
});
test('an unchanged eligible account can retry a transient transport failure', async () => {
  fixture(); await firstFailure();
  assert.equal((await deliverDueOutbox(domainPlan.integrations, Date.now() + 120000)).sent, 1);
  assert.equal(row().attempts, 2); assert.equal(calls.length, 2);
});
test('a disabled account cannot retry its queued notification', async () => {
  const f = fixture(); await firstFailure();
  r.update('Account', f.account.id, { status: 'disabled' }, f.account.version, operator);
  await assertRefused(/account.*(inactive|changed)/i, 1);
});
test('an account downgraded in roleField cannot retry using its saved role', async () => {
  const f = fixture(); await firstFailure();
  r.update('Account', f.account.id, { role: 'viewer' }, f.account.version, operator);
  await assertRefused(/account.*(inactive|changed)/i, 1);
});
test('a deleted account cannot retry its queued notification', async () => {
  const f = fixture(); await firstFailure();
  r.remove('Account', f.account.id, f.account.version, operator);
  await assertRefused(/account.*(inactive|changed)/i, 1);
});
test('removing the account role binding invalidates a queued account identity', async () => {
  fixture(); delete senderPolicy.definition.subject;
  await assertRefused(/account.*(inactive|changed)/i);
});
test('notifications without business preconditions still recheck the sending account', async () => {
  delete step.requires;
  const f = fixture(); await firstFailure();
  r.update('Account', f.account.id, { status: 'disabled' }, f.account.version, operator);
  await assertRefused(/account.*(inactive|changed)/i, 1);
});
test('source status and related balance are still rechecked', async () => {
  const f = fixture();
  const changed = r.update('Task', f.task.id, { status: 'draft' }, f.task.version, operator);
  await assertRefused(/state changed/);
  r.update('Task', changed.id, { status: 'delivered' }, changed.version, operator);
  r.update('Recipient', f.recipient.id, { balance: 10 }, f.recipient.version, operator);
  await assertRefused(/outstanding balance/);
});
test('changing the relation to an indebted recipient prevents delivery', async () => {
  const f = fixture();
  const other = r.create('Recipient', { email: 'other@example.test', balance: 20 }, operator);
  r.update('Task', f.task.id, { recipient: other.id }, f.task.version, operator);
  await assertRefused(/outstanding balance/);
});

test('losing read access to the source prevents delivery even with a retained action grant', async () => {
  const f = fixture();
  senderPolicy.definition.entities.Task.read = 'record.ownerKey == user.subjectId';
  r.update('Task', f.task.id, { ownerKey: 'another-account' }, f.task.version, operator);
  await assertRefused(/source.*permitted/i);
});

test('legacy workflow messages without saved authority are withheld for reissue', async () => {
  fixture();
  const pending = row();
  const payload = JSON.parse(pending.payload);
  delete payload.__workflowDelivery;
  db.prepare('UPDATE manus_outbox SET payload=? WHERE id=?').run(JSON.stringify(payload),pending.id);
  await assertRefused(/context.*missing/i);
});

async function assertContextRefused() {
  const delivery = await deliverDueOutbox(domainPlan.integrations, Date.now() + 120000);
  assert.deepEqual(calls, [], 'a changed recipient context reached the actual adapter with these transport parameters');
  assert.equal(delivery.sent, 0);
  assert.equal(delivery.retrying, 1);
  assert.equal(row().status, 'pending');
  assert.match(row().last_error, /context.*(changed|unavailable).*initiate.*again/i);
  assert.equal(JSON.parse(row().payload).to, 'recipient@example.test', 'must not silently rewrite the queued recipient');
}
test('changing to another readable zero-balance recipient does not send the old payload', async () => {
  const f = fixture();
  const other = r.create('Recipient', { email: 'replacement@example.test', balance: 0 }, operator);
  r.update('Task', f.task.id, { recipient: other.id }, f.task.version, operator);
  assert.equal(r.get('Recipient', other.id, f.actor).balance, 0);
  await assertContextRefused();
});
test('changing the same recipient email requires a new user action, which can send to the new address', async () => {
  const f = fixture();
  r.update('Recipient', f.recipient.id, { email: 'updated@example.test' }, f.recipient.version, operator);
  await assertContextRefused();
  r.runAction('Task', f.task.id, 'send', r.get('Task', f.task.id, f.actor).version, f.actor);
  const result = await deliverDueOutbox(domainPlan.integrations, Date.now() + 120000);
  assert.equal(result.sent, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, 'updated@example.test');
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM manus_outbox WHERE status='sent'").get().count, 1);
});
test('changing the related record is rejected even when both records have the same email and balance', async () => {
  const f = fixture();
  const other = r.create('Recipient', { email: f.recipient.email, balance: 0 }, operator);
  r.update('Task', f.task.id, { recipient: other.id }, f.task.version, operator);
  await assertContextRefused();
});
test('equivalent ID and business-reference spellings preserve the same recipient context', async () => {
  const f = fixture();
  r.update('Task', f.task.id, { recipient: f.recipient.email }, f.task.version, operator);
  assert.equal((await deliverDueOutbox(domainPlan.integrations)).sent, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, 'recipient@example.test');
});
test('an unrelated source edit does not invalidate the recipient context', async () => {
  const f = fixture();
  r.update('Task', f.task.id, { title: 'Internal note amended' }, f.task.version, operator);
  assert.equal((await deliverDueOutbox(domainPlan.integrations)).sent, 1);
  assert.equal(calls.length, 1);
});
test('an old workflow message without a binding snapshot requires a fresh action', async () => {
  fixture();
  const queued = row();
  const payload = JSON.parse(queued.payload);
  delete payload.__workflowDelivery.bindingContext;
  db.prepare('UPDATE manus_outbox SET payload=? WHERE id=?').run(JSON.stringify(payload), queued.id);
  await assertContextRefused();
});
