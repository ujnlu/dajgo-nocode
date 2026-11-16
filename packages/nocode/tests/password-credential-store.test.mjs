import { sharedFile, scratchDir } from './paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const { CredentialStore } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/credential-store.ts'));
const { hashAccountPasscode, verifyAccountPasscode } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts'));
const codec = { hash: hashAccountPasscode, verify: verifyAccountPasscode };
const original = 'SyntheticOriginal!';
const replacement = ' SyntheticReplacement! ';
const accounts = [{ identifier: 'A@example.test' }, { identifier: 'B@example.test' }];
const actor = { id: 'same-role-actor' };
function create(db, pin) { return new CredentialStore(db, accounts, original, pin, codec); }
function snapshot(db) { return JSON.stringify(db.prepare('SELECT * FROM manus_credentials ORDER BY identifier').all()); }

test('password-only store normalizes identifiers, isolates same-role accounts, and persists without bootstrap reset', async () => {
  const filename = path.join(await scratchDir('password-store-'), 'credentials.sqlite');
  let db = new DatabaseSync(filename);
  let store = create(db);
  assert.equal(store.verifyPassword(' A@EXAMPLE.TEST ', original), true);
  assert.equal(store.verifyPin('a@example.test', ''), false);
  assert.equal(store.verify('a@example.test', original, ''), false);
  assert.equal(store.getCredentialVersion('A@example.test'), 1);
  store.changeOwnPassword(actor, ' A@EXAMPLE.TEST ', original, replacement);
  assert.equal(store.getCredentialVersion('a@example.test'), 2);
  assert.equal(store.getCredentialVersion('b@example.test'), 1);
  assert.equal(store.verifyPassword('b@example.test', original), true);
  assert.equal(store.verifyPassword('a@example.test', original), false);
  assert.equal(store.verifyPassword('a@example.test', replacement.trim()), false);
  assert.throws(() => store.changeOwnPassword(actor, 'a@example.test', original, 'AnotherPassword!'), /password|credential/i);
  db.close();
  db = new DatabaseSync(filename);
  store = create(db);
  assert.equal(store.verifyPassword('a@example.test', replacement), true);
  assert.equal(store.verifyPassword('a@example.test', original), false);
  assert.equal(store.getCredentialVersion('a@example.test'), 2);
  const audit = JSON.stringify(db.prepare('SELECT * FROM manus_security_audit').all());
  assert.equal(audit.includes(original), false);
  assert.equal(audit.includes(replacement), false);
  assert.equal(audit.includes('scrypt-v1'), false);
  assert.equal(snapshot(db).includes(replacement), false);
  assert.equal(store.getCredentialVersion('missing'), undefined);
  db.close();
});

test('invalid current/new passwords fail with no writes; exact 8 and 200 character limits work', () => {
  const db = new DatabaseSync(':memory:'); const store = create(db);
  const before = snapshot(db);
  for (const value of ['', 'short', 'x'.repeat(201), null, undefined, 123, {}, []]) {
    assert.throws(() => store.changeOwnPassword(actor, 'a@example.test', original, value), /password/i);
    assert.equal(store.verifyPassword('a@example.test', value), false);
    assert.throws(() => store.changeOwnPassword(actor, 'a@example.test', value, replacement), /password/i);
  }
  assert.throws(() => store.changeOwnPassword(actor, 'a@example.test', original, original), /different/i);
  assert.throws(() => store.changeOwnPassword(actor, 'missing', original, replacement), /account|credential/i);
  assert.equal(snapshot(db), before);
  assert.equal(db.prepare('SELECT count(*) AS n FROM manus_security_audit').get().n, 0);
  store.changeOwnPassword(actor, 'a@example.test', original, '12345678');
  store.changeOwnPassword(actor, 'a@example.test', '12345678', 'x'.repeat(200));
  assert.equal(store.verifyPassword('a@example.test', 'x'.repeat(200)), true);
  db.close();
});

test('legacy NOT NULL PIN table migrates without changing hashes and configuration gates PIN access', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE manus_credentials (identifier TEXT PRIMARY KEY, password_hash TEXT NOT NULL, pin_hash TEXT NOT NULL)');
  const passwordHash = codec.hash(original), pinHash = codec.hash('2468');
  db.prepare('INSERT INTO manus_credentials VALUES (?,?,?)').run('a@example.test', passwordHash, pinHash);
  const enabled = create(db, pinHash);
  assert.equal(db.prepare('SELECT password_hash FROM manus_credentials WHERE identifier=?').get('a@example.test').password_hash, passwordHash);
  assert.equal(db.prepare('SELECT pin_hash FROM manus_credentials WHERE identifier=?').get('a@example.test').pin_hash, pinHash);
  assert.equal(enabled.verify('a@example.test', original, '2468'), true);
  assert.equal(enabled.getCredentialVersion('a@example.test'), 1);
  enabled.change({ id: 'admin', role: 'admin' }, ['admin'], 'a@example.test', { pin: '1357' });
  assert.equal(enabled.getCredentialVersion('a@example.test'), 2);
  assert.equal(enabled.verifyPin('a@example.test', '1357'), true);
  const disabled = create(db);
  assert.equal(disabled.verifyPin('a@example.test', '1357'), false);
  assert.equal(disabled.verifyPassword('a@example.test', original), true);
  assert.throws(() => disabled.change({ id: 'admin', role: 'admin' }, ['admin'], 'a@example.test', { pin: '1111' }), /PIN.*disabled/i);
  assert.throws(() => disabled.change({ id: 'worker', role: 'worker' }, ['admin'], 'a@example.test', { password: replacement }), /forbidden/i);
  disabled.change({ id: 'admin', role: 'admin' }, ['admin'], 'a@example.test', { password: replacement });
  assert.equal(disabled.getCredentialVersion('a@example.test'), 3);
  assert.equal(disabled.verifyPin('a@example.test', '1357'), false);
  db.close();
});

test('legacy migration and bootstrap failure roll back schema within an existing transaction', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE manus_credentials (identifier TEXT PRIMARY KEY, password_hash TEXT NOT NULL, pin_hash TEXT NOT NULL);
    CREATE TABLE unrelated (value TEXT);
    CREATE TRIGGER fail_bootstrap BEFORE INSERT ON manus_credentials BEGIN SELECT RAISE(ABORT, 'bootstrap unavailable'); END;
    BEGIN; INSERT INTO unrelated VALUES ('preserved');`);
  assert.throws(() => create(db), /bootstrap unavailable/);
  assert.equal(db.prepare("SELECT name FROM pragma_table_info('manus_credentials') WHERE name='credential_version'").get(), undefined);
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='manus_security_audit'").get(), undefined);
  assert.equal(db.isTransaction, true);
  db.exec('COMMIT');
  assert.equal(db.prepare('SELECT value FROM unrelated').get().value, 'preserved');
  db.close();
});

test('hash-only password-only bootstrap and outer rollback retain caller transaction ownership', () => {
  const db = new DatabaseSync(':memory:');
  const store = new CredentialStore(db, accounts, { hash: codec.hash(original) }, undefined, codec);
  db.exec('BEGIN');
  store.changeOwnPassword(actor, 'a@example.test', original, replacement);
  assert.equal(db.isTransaction, true);
  assert.equal(store.verifyPassword('a@example.test', replacement), true);
  db.exec('ROLLBACK');
  assert.equal(store.verifyPassword('a@example.test', original), true);
  assert.equal(store.getCredentialVersion('a@example.test'), 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM manus_security_audit').get().n, 0);
  for (const invalidPin of ['', null, '1234']) assert.throws(() => create(db, invalidPin), /PIN configuration/);
  db.close();
});

for (const outer of [false, true]) {
  for (const manager of [false, true]) {
    test(`audit failure rolls back credential/version; outer=${outer}, manager=${manager}`, () => {
      const db = new DatabaseSync(':memory:'); const store = create(db);
      db.exec("CREATE TABLE unrelated (value TEXT); CREATE TRIGGER fail_audit BEFORE INSERT ON manus_security_audit BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END");
      if (outer) db.exec("BEGIN; INSERT INTO unrelated VALUES ('keep outer work')");
      const before = snapshot(db);
      assert.throws(() => manager
        ? store.change({ id: 'admin', role: 'admin' }, ['admin'], 'a@example.test', { password: replacement })
        : store.changeOwnPassword(actor, 'a@example.test', original, replacement), /audit unavailable/);
      assert.equal(snapshot(db), before);
      assert.equal(store.verifyPassword('a@example.test', original), true);
      assert.equal(db.isTransaction, outer);
      if (outer) { db.exec('COMMIT'); assert.equal(db.prepare('SELECT count(*) AS n FROM unrelated').get().n, 1); }
      db.close();
    });
  }
}

test('stale CAS refuses an intervening credential revision and rolls back all inner writes', () => {
  const db = new DatabaseSync(':memory:'); let store; let intervene = false;
  const interleavedCodec = { ...codec, hash(value) {
    if (intervene) { intervene = false; db.prepare('UPDATE manus_credentials SET credential_version=credential_version+1 WHERE identifier=?').run('a@example.test'); }
    return codec.hash(value);
  } };
  store = new CredentialStore(db, accounts, original, undefined, interleavedCodec);
  const before = snapshot(db); intervene = true;
  assert.throws(() => store.changeOwnPassword(actor, 'a@example.test', original, replacement), /conflict|changed/i);
  assert.equal(snapshot(db), before);
  assert.equal(db.prepare('SELECT count(*) AS n FROM manus_security_audit').get().n, 0);
  db.close();
});
