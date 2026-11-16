import { mkdir, open, readFile, realpath, unlink } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Scope the lock to the preview's data directory so two surfaces sharing a backend
// cannot restore each other's seed records while an acceptance test is writing them.
export async function acceptanceLockPath(appRoot) {
  const app = await realpath(appRoot);
  let directory = process.env.APP_DATA_DIR ? path.resolve(process.env.APP_DATA_DIR) : path.join(app, '.data');
  for (const root of [app, path.dirname(app)]) {
    const preview = await readFile(path.join(root, 'forge/preview.json'), 'utf8')
      .then(JSON.parse).catch(() => null);
    if (preview?.dataDir && typeof preview.appRoot === 'string'
      && await realpath(preview.appRoot).catch(() => null) === app) {
      directory = path.resolve(preview.dataDir);
      break;
    }
  }
  await mkdir(directory, { recursive: true });
  return path.join(await realpath(directory), '.nocode-acceptance.lock');
}

export async function withAcceptanceLock(appRoot, operation, task, {
  timeoutMs = 120_000, pollMs = 100, onWait,
} = {}) {
  const file = await acceptanceLockPath(appRoot);
  const started = Date.now();
  let handle;
  let notified = false;
  while (!handle) {
    try {
      handle = await open(file, 'wx', 0o600);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const owner = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
      if (Number.isSafeInteger(owner?.pid) && owner.pid > 0) {
        try { process.kill(owner.pid, 0); } catch (check) {
          if (check.code === 'ESRCH') {
            throw new Error(`NOCODE_ACCEPTANCE_LOCK_STALE: ${file} belongs to an exited process; remove this lock after confirming its test has stopped.`);
          }
        }
      }
      if (!notified) { onWait?.(`waiting for ${owner?.operation ?? 'another acceptance writer'}`); notified = true; }
      if (Date.now() - started >= timeoutMs) {
        throw new Error(`NOCODE_ACCEPTANCE_BUSY: ${operation} cannot overlap another acceptance writer; retry after it completes.`);
      }
      await delay(pollMs);
    }
  }
  try {
    await handle.writeFile(JSON.stringify({ pid: process.pid, operation, startedAt: new Date().toISOString() }));
    return await task();
  } finally {
    // Cleanup never speaks over the run. Both of these throw when the directory holding the
    // lock is gone — and it can be: the file lives under the app's own `.data/`, and a run
    // whose root is moved or replaced while it works (measured once: the whole run root
    // went to the trash mid-`smoke`) reaches this `finally` with nothing to unlink. What
    // came back then was `ENOENT: ... unlink .nocode-acceptance.lock` and no result at all —
    // ten flows' worth of evidence lost to the tidying-up, and the cause named nowhere.
    await handle.close().catch(() => {});
    await unlink(file).catch(() => {});
  }
}
