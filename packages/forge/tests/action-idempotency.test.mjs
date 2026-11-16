import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

process.env.VITEST = '1';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ADAPTER = path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain');
let runIdempotentAction;

test.before(async () => {
  register('./adapter-resolver.mjs', import.meta.url);
  ({ runIdempotentAction } = await import(path.join(ADAPTER, 'action-idempotency.ts')));
});

test('an exact action replay returns one stored result and executes work once', () => {
  let executions = 0;
  const first = runIdempotentAction('key-1', 'same', () => ({ value: ++executions }));
  const second = runIdempotentAction('key-1', 'same', () => ({ value: ++executions }));
  assert.deepEqual(second, first);
  assert.equal(executions, 1);
});

test('reusing a key for a different action is refused', () => {
  runIdempotentAction('key-2', 'cancel-sale', () => ({ ok: true }));
  assert.throws(() => runIdempotentAction('key-2', 'approve-sale', () => ({ ok: true })),
    /idempotency key conflict/u);
});

test('router and client carry one idempotency key per invocation', async () => {
  const [router, records] = await Promise.all([
    import('node:fs/promises').then(({ readFile }) => readFile(path.join(ADAPTER, 'router.ts'), 'utf8')),
    import('node:fs/promises').then(({ readFile }) => readFile(path.join(ROOT, 'packages/forge/templates/web-db-user/client/src/business/records.ts'), 'utf8')),
  ]);
  assert.match(router, /idempotencyKey: z\.string\(\)\.uuid\(\)/u);
  assert.match(router, /domainRepository\.transition\([\s\S]{0,300}input\.idempotencyKey/u);
  assert.match(records, /operationWithStableKey/u);
  assert.match(records, /idempotencyKey/u);
});

test('repository transitions use the same persistent idempotency ledger as actions', async () => {
  const repository = await import('node:fs/promises').then(({ readFile }) =>
    readFile(path.join(ADAPTER, 'repository.ts'), 'utf8'));
  const transition = repository.slice(repository.indexOf('  transition('), repository.indexOf('\n  runAction(', repository.indexOf('  transition(')));
  assert.match(transition, /runIdempotentAction/u);
  assert.match(transition, /idempotencyKey/u);
  assert.match(transition, /idempotencyKey: string = randomUUID\(\)/u,
    'the router passes a validated string; the default UUID must not narrow the parameter type');
  assert.match(transition, /actor: actor\.id/u);
});
