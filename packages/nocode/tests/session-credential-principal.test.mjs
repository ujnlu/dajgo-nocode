import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

const moduleUrl = pathToFileURL(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/eval-session.ts'));
const session = await import(moduleUrl.href);
const actor = { id: 'persona-admin', role: 'admin' };
const credential = { provider: 'eval', identifier: 'alice@example.test', version: 1 };
const mint = (value = credential) => session.mintEvalSession(actor, { now: 1000, credential: value });
test.beforeEach(() => session.resetEvalSessions());

test('credential principal is independent of the shared role actor and absent from JWT and actor', () => {
  assert.equal(typeof session.resolveEvalCredential, 'function');
  const a = mint();
  const b = mint({ ...credential, identifier: 'bob@example.test' });
  assert.deepEqual(session.resolveEvalCredential(a, { now: 1001 }), credential);
  assert.equal(session.resolveEvalCredential(b, { now: 1001 }).identifier, 'bob@example.test');
  assert.deepEqual(session.resolveEvalSession(a, { now: 1001 }), actor);
  const payload = JSON.parse(Buffer.from(a.split('.')[1], 'base64url'));
  assert.deepEqual(Object.keys(payload).sort(), ['aud', 'exp', 'iat', 'jti', 'role', 'sub']);
  assert.ok(!JSON.stringify(payload).includes(credential.identifier));
});

test('mint normalizes and copies metadata and resolution returns a defensive copy', () => {
  const input = { ...credential, identifier: ' Alice@Example.Test ' };
  const a = mint(input);
  input.identifier = 'bob@example.test'; input.version = 7;
  const output = session.resolveEvalCredential(a, { now: 1001 });
  assert.deepEqual(output, credential);
  output.identifier = 'mallory@example.test'; output.version = 9;
  assert.deepEqual(session.resolveEvalCredential(a, { now: 1002 }), credential);
});

test('invalid credential metadata cannot be minted', () => {
  for (const invalid of [null, {}, { ...credential, provider: 'oauth' }, { ...credential, identifier: ' ' },
    { ...credential, version: 0 }, { ...credential, version: 1.5 }, { ...credential, version: NaN }]) {
    assert.throws(() => mint(invalid), /credential/i);
  }
});

test('legacy sessions authenticate but cannot gain a principal from resolver JSON', () => {
  const a = session.mintEvalSession(actor, { now: 1000 });
  assert.deepEqual(session.resolveEvalSession(a, { now: 1001, currentVersion: () => null }), actor);
  assert.equal(session.resolveEvalCredential(a, { now: 1001, credential }), null);
});

test('credential revocation removes both sessions for only that account', () => {
  const a = mint(); const a2 = mint();
  const b = mint({ ...credential, identifier: 'bob@example.test' });
  session.revokeEvalSessionsForCredential('eval', ' Alice@Example.Test ');
  for (const raw of [a, a2]) {
    assert.equal(session.resolveEvalSession(raw, { now: 1001 }), null);
    assert.equal(session.resolveEvalCredential(raw, { now: 1001 }), null);
  }
  assert.deepEqual(session.resolveEvalSession(b, { now: 1001 }), actor);
  assert.equal(session.resolveEvalCredential(b, { now: 1001 }).identifier, 'bob@example.test');
});

test('current version callback is defensive and every resolver rejects changed, missing or errored versions', () => {
  const a = mint();
  assert.deepEqual(session.resolveEvalCredential(a, { now: 1001, currentVersion: principal => {
    principal.identifier = 'other'; principal.version = 999; return 1;
  } }), credential);
  for (const resolver of ['resolveEvalSession', 'resolveEvalCredential', 'lockedEvalSession']) {
    for (const currentVersion of [() => 2, () => undefined, () => null, () => '1', () => 0, () => { throw Error('unavailable'); }]) {
      const raw = mint();
      assert.equal(session[resolver](raw, { now: 2000, idleMs: 1000, retainOnIdle: true, currentVersion }), null);
      assert.equal(session.resolveEvalSession(raw, { now: 2001 }), null, 'failed version checks revoke stored sessions');
    }
  }
});

test('credential resolution shares TTL, activity and logout checks', () => {
  for (const options of [{ now: 43201000 }, { now: 1001, actorActive: () => false }]) {
    assert.equal(session.resolveEvalCredential(mint(), options), null);
  }
  const raw = mint(); session.revokeEvalSession(raw);
  assert.equal(session.resolveEvalCredential(raw, { now: 1001 }), null);
});

test('idle touch and retained PIN recovery semantics stay shared', () => {
  const raw = mint();
  const options = { idleMs: 1000, retainOnIdle: true, touch: false };
  assert.deepEqual(session.resolveEvalCredential(raw, { ...options, now: 1500 }), credential);
  assert.equal(session.resolveEvalCredential(raw, { ...options, now: 2000 }), null);
  assert.deepEqual(session.lockedEvalSession(raw, { ...options, now: 2000, currentVersion: () => 1 }), actor);
  assert.deepEqual(session.evalSessionRecovery(raw, { ...options, now: 2000 }), { mode: 'local', state: 'locked' });
  assert.deepEqual(session.evalSessionRecovery(raw, { ...options, now: 2001, currentVersion: () => 2 }), { mode: 'local', state: 'expired' });
  const touched = mint();
  assert.deepEqual(session.resolveEvalCredential(touched, { now: 1500, idleMs: 1000 }), credential);
  assert.deepEqual(session.resolveEvalSession(touched, { now: 2200, idleMs: 1000 }), actor);
  assert.equal(session.resolveEvalCredential(touched, { now: 3200, idleMs: 1000 }), null);
});

test('suffix tampering cannot replace principal and JWT tampering fails in every resolver', () => {
  const raw = mint(); const ticket = raw.split(':')[0];
  assert.deepEqual(session.resolveEvalCredential(`${ticket}:owner`, { now: 1001 }), credential);
  const parts = ticket.split('.');
  parts[1] = Buffer.from(JSON.stringify({ credential: { ...credential, identifier: 'bob@example.test' } })).toString('base64url');
  for (const resolver of ['resolveEvalSession', 'resolveEvalCredential', 'lockedEvalSession']) {
    assert.equal(session[resolver](parts.join('.'), { now: 2000, idleMs: 1000 }), null);
  }
});

test('module reload invalidates old tokens even with the same process signing configuration', async () => {
  const raw = mint();
  const reloaded = await import(`${moduleUrl.href}?credential-reload=${Date.now()}`);
  assert.equal(reloaded.resolveEvalSession(raw, { now: 1001 }), null);
  assert.equal(reloaded.resolveEvalCredential(raw, { now: 1001 }), null);
});
