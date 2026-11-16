import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const router = await readFile(path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/router.ts'), 'utf8');
const repository = await readFile(path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts'), 'utf8');

test('production sessions use an HttpOnly Secure cookie and do not return the ticket', () => {
  assert.match(router, /HttpOnly; Secure; SameSite=Lax/u);
  assert.match(router, /NODE_ENV === 'production' \? '' : session/u);
  assert.match(router, /manus_eval_session=/u);
});

test('sign out revokes the server ticket and expires the cookie', () => {
  assert.match(router, /evalSignOut:[\s\S]+evalSessionValue\(ctx\.req,[^\n]+\)[\s\S]+revokeEvalSession\(value\)/u);
  assert.match(router, /revokeEvalSession\(value\)/u);
  assert.match(router, /manus_eval_session=;[^'\n]+Max-Age=0/u);
});

test('changing an account immediately revokes every previously issued ticket', () => {
  const helper = repository.match(/function revokeChangedAccountSessions[\s\S]+?\n\}/u)?.[0] ?? '';
  assert.match(helper, /accountSubjectEntityNames/u);
  assert.match(helper, /revokeEvalSessionsForSubject/u);
  assert.doesNotMatch(helper, /accountRecordActive/u);
  // Both write paths hand over the previous row, so only credential columns retire the ticket.
  assert.equal((repository.match(/revokeChangedAccountSessions\(entity, stored, current\)/gu) ?? []).length, 2);
});
