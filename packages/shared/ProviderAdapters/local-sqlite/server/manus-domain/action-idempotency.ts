import { domainDatabase } from './database';
import { DomainRepositoryError } from './error';

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_action_idempotency (
    idempotency_key TEXT PRIMARY KEY,
    fingerprint TEXT NOT NULL,
    status TEXT NOT NULL,
    result TEXT,
    created_at INTEGER NOT NULL
  );
`);

export function runIdempotentAction<T>(key: string, fingerprint: string, work: () => T): T {
  const existing = domainDatabase.prepare(
    'SELECT fingerprint, status, result FROM manus_action_idempotency WHERE idempotency_key = ?',
  ).get(key) as { fingerprint: string; status: string; result: string | null } | undefined;
  if (existing) {
    if (existing.fingerprint !== fingerprint) {
      throw new DomainRepositoryError('CONFLICT', 'idempotency key conflict');
    }
    if (existing.status === 'succeeded' && existing.result) return JSON.parse(existing.result) as T;
    throw new DomainRepositoryError('CONFLICT', 'idempotent action is already in progress');
  }
  domainDatabase.prepare(
    'INSERT INTO manus_action_idempotency (idempotency_key, fingerprint, status, result, created_at) VALUES (?, ?, ?, NULL, ?)',
  ).run(key, fingerprint, 'pending', Date.now());
  const result = work();
  domainDatabase.prepare(
    'UPDATE manus_action_idempotency SET status = ?, result = ? WHERE idempotency_key = ?',
  ).run('succeeded', JSON.stringify(result), key);
  return result;
}
