import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ADAPTER = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain';

const actor = {
  id: 'account:Customer:customer-1',
  role: 'customer',
  subjectEntity: 'Customer',
  subjectId: 'customer-1',
};

test('revoking a subject invalidates every ticket issued for that account', async () => {
  const {
    mintEvalSession,
    resolveEvalSession,
    revokeEvalSessionsForSubject,
    resetEvalSessions,
  } = await import(`${ADAPTER}/eval-session.ts`);
  resetEvalSessions();
  const first = mintEvalSession(actor);
  const second = mintEvalSession(actor);
  revokeEvalSessionsForSubject('Customer', 'customer-1');
  assert.equal(resolveEvalSession(first), null);
  assert.equal(resolveEvalSession(second), null);
});

test('idle expiry is renewed by activity and eventually rejects replay', async () => {
  const { mintEvalSession, resolveEvalSession, resetEvalSessions } =
    await import(`${ADAPTER}/eval-session.ts`);
  resetEvalSessions();
  const ticket = mintEvalSession(actor, { now: 1_000 });
  assert.equal(
    resolveEvalSession(ticket, { idleMs: 120_000, now: 60_000 })?.id,
    actor.id,
    'an authenticated request inside the window refreshes activity',
  );
  assert.equal(
    resolveEvalSession(ticket, { idleMs: 120_000, now: 170_000 })?.id,
    actor.id,
    'the renewed window is measured from the last successful request',
  );
  assert.equal(
    resolveEvalSession(ticket, { idleMs: 120_000, now: 291_001 }),
    null,
    'a replay outside the renewed window is no identity',
  );
});

test('a ticket whose backing account is inactive is rejected immediately', async () => {
  const { mintEvalSession, resolveEvalSession, resetEvalSessions } =
    await import(`${ADAPTER}/eval-session.ts`);
  resetEvalSessions();
  const ticket = mintEvalSession(actor);
  assert.equal(resolveEvalSession(ticket, { actorActive: () => false }), null);
  assert.equal(resolveEvalSession(ticket), null, 'the refused ticket is deleted, not merely ignored once');
});

test('account activity follows the backing subject row rather than the cached role', async () => {
  const { accountActorActive } = await import(`${ADAPTER}/account-sign-in.ts`);
  const plan = {
    policies: [{ kind: 'role', id: 'customer', definition: { subject: { entity: 'Customer' } } }],
    entities: [{
      name: 'Customer', label: '客户', primaryField: 'email', stateField: 'status',
      fields: [
        { name: 'email', label: '邮箱', sourceType: 'email' },
        { name: 'password', label: '密码', sourceType: 'text' },
        { name: 'status', label: '状态', sourceType: 'status' },
      ],
    }],
  };
  const rows = status => [{ id: 'customer-1', email: 'a@example.com', password: 'secret', status }];
  assert.equal(accountActorActive(plan, actor, () => rows('active')), true);
  assert.equal(accountActorActive(plan, actor, () => rows('inactive')), false);
  assert.equal(accountActorActive(plan, actor, () => []), false);
});

test('router rechecks backing activity and repository revokes tickets after account writes', async () => {
  const router = await readFile(new URL(`${ADAPTER}/router.ts`, import.meta.url), 'utf8');
  const repository = await readFile(new URL(`${ADAPTER}/repository.ts`, import.meta.url), 'utf8');
  assert.match(router, /resolveEvalSession\([\s\S]*actorActive:/u);
  assert.match(repository, /revokeEvalSessionsForSubject/u);
});
