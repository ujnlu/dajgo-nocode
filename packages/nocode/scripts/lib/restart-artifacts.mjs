import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Only authored test trees, including binary input fixtures. Runtime state, receipts,
// dependencies, generated implementation and test output never belong in this recovery.
const TEST_ROOTS = ['tests', 'server/tests', 'client/tests', 'e2e'];
const EXCLUDED = new Set(['node_modules', 'test-results', 'playwright-report', 'coverage', 'dist', 'build']);
// A requirement-owned test is written wherever its subject lives, not only under the four
// trees above: `nocode evidence` accepts any `*.test.*` / `*.spec.*` inside the app, so a
// restart that carried only those trees dropped the acceptance suite it had just bound
// receipts to. A measured run lost `server/pioneer-prd.test.mjs` to `redomain` and found
// out one `verify` later. Anything already present in the fresh scaffold is a conflict
// rather than an overwrite, so carrying the compiler's own generated tests is harmless.
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const MAX_SWEEP_DEPTH = 8;

// An archive that is absent, or a directory that vanishes mid-walk, is nothing to recover
// rather than a failure -- the same reading `inspectArtifactPath` gives a missing path.
const readdirSafe = dir => readdir(dir).then(names => names.sort(), error => {
  if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return [];
  throw error;
});

export async function inspectArtifactPath(root, relative) {
  const parts = relative.split('/');
  if (path.isAbsolute(relative) || parts.some(part => !part || part === '.' || part === '..' || part.includes('\\'))) {
    return { kind: 'blocked', reason: 'path is not a relative artifact path' };
  }
  let candidate = path.resolve(root);
  for (let index = -1; index < parts.length; index++) {
    if (index >= 0) candidate = path.join(candidate, parts[index]);
    let stat;
    try { stat = await lstat(candidate); } catch (error) {
      if (error.code === 'ENOENT') return { kind: 'missing' };
      return { kind: 'blocked', reason: `cannot inspect path: ${error.code}` };
    }
    if (stat.isSymbolicLink()) return { kind: 'blocked', reason: 'symbolic links are not restored or followed' };
    if (index < parts.length - 1 && !stat.isDirectory()) {
      return { kind: 'blocked', reason: 'a parent path is not a directory' };
    }
    if (index === parts.length - 1) {
      return { kind: stat.isFile() ? 'file' : stat.isDirectory() ? 'directory' : 'blocked',
        ...(!stat.isFile() && !stat.isDirectory() ? { reason: 'not a regular file or directory' } : {}) };
    }
  }
}

export async function restoreTestArtifacts(appRoot, archive) {
  const report = { files: [], alreadyPresent: [], conflicts: [], skipped: [], validation: 'required' };
  const candidates = [];
  async function visit(relative) {
    const state = await inspectArtifactPath(archive, relative);
    if (state.kind === 'blocked') {
      report.skipped.push({ path: relative, reason: state.reason });
    } else if (state.kind === 'file') {
      candidates.push(relative);
    } else if (state.kind === 'directory') {
      for (const name of await readdirSafe(path.join(archive, relative))) {
        if (name.startsWith('.') || EXCLUDED.has(name)) continue;
        await visit(`${relative}/${name}`);
      }
    }
  }
  async function sweep(relative, depth) {
    if (depth > MAX_SWEEP_DEPTH) return;
    const state = await inspectArtifactPath(archive, relative);
    if (state.kind === 'file') {
      if (TEST_FILE.test(path.basename(relative))) candidates.push(relative);
    } else if (state.kind === 'directory') {
      for (const name of await readdirSafe(path.join(archive, relative))) {
        if (name.startsWith('.') || EXCLUDED.has(name)) continue;
        await sweep(`${relative}/${name}`, depth + 1);
      }
    }
  }
  for (const root of TEST_ROOTS) await visit(root);
  for (const name of await readdirSafe(archive)) {
    if (name.startsWith('.') || EXCLUDED.has(name)) continue;
    await sweep(name, 1);
  }
  for (const relative of [...new Set(candidates)]) {
    const target = await inspectArtifactPath(appRoot, relative);
    if (target.kind !== 'file' && target.kind !== 'missing') {
      report.conflicts.push({ path: relative, reason: target.reason ?? 'target is not a regular file' });
      continue;
    }
    const bytes = await readFile(path.join(archive, relative));
    if (target.kind === 'file') {
      if ((await readFile(path.join(appRoot, relative))).equals(bytes)) report.alreadyPresent.push(relative);
      else report.conflicts.push({ path: relative, reason: 'fresh scaffold has different contents; archive retained' });
      continue;
    }
    const destination = path.join(appRoot, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    try {
      await writeFile(destination, bytes, { flag: 'wx' });
      report.files.push(relative);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      report.conflicts.push({ path: relative, reason: 'target appeared during recovery; archive retained' });
    }
  }
  if (![report.files, report.alreadyPresent, report.conflicts, report.skipped].some(items => items.length)) return null;
  return {
    ...report,
    why: 'Test sources and fixtures were preserved without replacing fresh files. This is not '
      + 'a passing test result: review them against the current contract and re-run acceptance '
      + 'tests. Conflicting and skipped files remain in the archive; no runtime state or receipts were carried.',
  };
}
