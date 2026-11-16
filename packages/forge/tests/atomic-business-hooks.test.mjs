import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FILE = path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts');

test('afterCreate executes before the create transaction commits', async () => {
  const source = await readFile(FILE, 'utf8');
  const create = source.slice(source.indexOf('  create(entityName:'), source.indexOf('\n  update(', source.indexOf('  create(entityName:')));
  const begin = create.indexOf('const inserted = inTransaction(() => {');
  const hook = create.indexOf('businessRules.afterCreate?.');
  const closes = create.indexOf('\n    });', begin);
  assert.ok(begin >= 0 && hook > begin && hook < closes, 'afterCreate must be inside inTransaction');
});

test('afterTransition and account-session revocation execute inside the transition transaction', async () => {
  const source = await readFile(FILE, 'utf8');
  const transition = source.slice(source.indexOf('  transition('), source.indexOf('\n  runAction(', source.indexOf('  transition(')));
  const begin = transition.indexOf('inTransaction(() => {');
  const hook = transition.indexOf('businessRules.afterTransition?.');
  const revoke = transition.indexOf('revokeChangedAccountSessions');
  const closes = transition.indexOf('\n    });', begin);
  assert.ok(begin >= 0 && hook > begin && hook < closes);
  assert.ok(revoke > hook && revoke < closes);
});

test('account changes made by an action revoke already-issued sessions inside that action transaction', async () => {
  const source = await readFile(FILE, 'utf8');
  const action = source.slice(source.indexOf('  runAction('), source.indexOf('\n  remove(', source.indexOf('  runAction(')));
  const mutation = action.indexOf('persistActionUpdate(');
  const revoke = action.lastIndexOf('revokeChangedAccountSessions');
  const result = action.indexOf('return {', revoke);
  assert.ok(mutation >= 0 && revoke > mutation && result > revoke,
    'session revocation must happen after action writes and before the idempotent result commits');
  assert.match(action, /if \(current\.version !== expectedVersion\)/u,
    'a notification-only action must not log the account out');
});

test('beforeRemove runs inside the remove transaction, after authorization and before the referential check', async () => {
  const source = await readFile(FILE, 'utf8');
  const remove = source.slice(source.indexOf('  removeRecord('), source.indexOf('\n  trash(', source.indexOf('  removeRecord(')));
  const begin = remove.indexOf('inTransaction(() => {');
  const authorized = remove.indexOf('mutationAuthorized(');
  const hook = remove.indexOf('businessRules.beforeRemove?.');
  const referrers = remove.indexOf('referencingRows(entityName, current)');
  const closes = remove.indexOf('\n    });', begin);
  assert.ok(begin >= 0 && authorized > begin && hook > authorized && referrers > hook && referrers < closes,
    'beforeRemove must run after the permission checks and before the referential check, in the same transaction');
  const rules = await readFile(path.join(path.dirname(FILE), 'business-rules.ts'), 'utf8');
  assert.match(rules, /beforeRemove\?\(record: StoredDomainRecord, context: BusinessRuleContext\): void;/u,
    'the seam must declare the hook, or a product rule that writes it is silently never called');
});
