import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { scratchDir } from './paths.mjs';
import path from 'node:path';
import { acceptanceLockPath, withAcceptanceLock } from '../scripts/lib/acceptance-lock.mjs';

test('acceptance writers serialize and release even when the first test fails', async t => {
  const root = await scratchDir('nocode-lock-');
  t.after(() => rm(root, { recursive: true, force: true }));
  let entered;
  const ready = new Promise(resolve => { entered = resolve; });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const events = [];
  const first = withAcceptanceLock(root, 'smoke', async () => {
    events.push('smoke'); entered(); await gate; throw new Error('test failed');
  });
  const failed = assert.rejects(first, /test failed/);
  await ready;
  let sawWait;
  const waiting = new Promise(resolve => { sawWait = resolve; });
  const second = withAcceptanceLock(root, 'evidence', async () => events.push('evidence'), {
    onWait: sawWait, pollMs: 5,
  });
  await waiting;
  assert.deepEqual(events, ['smoke']);
  release(); await failed; await second;
  assert.deepEqual(events, ['smoke', 'evidence']);
  await assert.rejects(readFile(await acceptanceLockPath(root)), { code: 'ENOENT' });
});

test('two app roots serving the same data directory share the acceptance lock', async t => {
  const root = await scratchDir('nocode-shared-lock-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const apps = ['a', 'b'].map(x => path.join(root, x, 'generated-app'));
  const shared = path.join(root, 'shared');
  await mkdir(shared);
  for (const app of apps) {
    await mkdir(app, { recursive: true });
    await mkdir(path.join(app, '../forge'), { recursive: true });
    await writeFile(path.join(app, '../forge/preview.json'), JSON.stringify({ appRoot: app, dataDir: shared }));
  }
  assert.equal(await acceptanceLockPath(apps[0]), await acceptanceLockPath(apps[1]));
});

test('a bounded lock wait refuses instead of overlapping mutations', async t => {
  const root = await scratchDir('nocode-lock-timeout-');
  t.after(() => rm(root, { recursive: true, force: true }));
  await withAcceptanceLock(root, 'smoke', async () => {
    await assert.rejects(withAcceptanceLock(root, 'evidence', () => assert.fail('must not enter'), {
      timeoutMs: 10, pollMs: 2,
    }), /NOCODE_ACCEPTANCE_BUSY/);
  });
});

test('default SQLite data and an explicitly shared preview resolve to the same lock', async t => {
  const root = await scratchDir('nocode-default-shared-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const a = path.join(root, 'a/generated-app');
  const b = path.join(root, 'b/generated-app');
  await mkdir(a, { recursive: true });
  await mkdir(b, { recursive: true });
  await mkdir(path.join(b, '../forge'), { recursive: true });
  await writeFile(path.join(b, '../forge/preview.json'), JSON.stringify({ appRoot: b, dataDir: path.join(a, '.data') }));
  assert.equal(await acceptanceLockPath(a), await acceptanceLockPath(b));
});
