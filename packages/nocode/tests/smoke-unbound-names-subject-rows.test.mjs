// `persona-unbound` 先数一下 subject 实体有几行,再说「登录没生效」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { subjectSeedRows } from '../scripts/smoke.mjs';
import { databaseFile } from '../scripts/lib/seed-replay.mjs';

test('subjectSeedRows counts the subject entity rows in the product database, and is null without one', async () => {
  const appRoot = await scratchDir('nocode-smoke-subject-rows-');
  assert.equal(await subjectSeedRows(appRoot, 'Employee'), null, 'no database yet');
  const file = databaseFile(appRoot);
  await mkdir(path.dirname(file), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE manus_records (entity TEXT, id TEXT, version INTEGER, data TEXT)');
  db.prepare('INSERT INTO manus_records VALUES (?, ?, 1, ?)').run('Department', 'initial-department-1', '{}');
  db.close();
  assert.equal(await subjectSeedRows(appRoot, 'Employee'), 0, 'the table exists and holds no Employee');
  assert.equal(await subjectSeedRows(appRoot, 'Department'), 1);
  assert.equal(await subjectSeedRows(appRoot, null), null);
});
