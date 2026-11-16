#!/usr/bin/env node
// Regenerate `templates/web-db-user/package-lock.json` from the pnpm lockfile beside it.
//
// Why this exists rather than `npm install --package-lock-only`.
//
// The template is a pnpm project, and the app a delivery hands over is the tree
// `pnpm-lock.yaml` resolved -- the one every gate in this repo has actually run against.
// A reviewer's first command is not `pnpm install`, it is `npm ci`, and without a
// `package-lock.json` that command cannot run at all: an acceptance review of a delivered
// console led its engineering section with 「先修正依赖锁定使标准 npm ci 可用」, and the
// error it had seen was ERESOLVE -- `@builder.io/vite-plugin-jsx-loc` declares
// `peer vite@^4 || ^5` against the template's vite 7, which pnpm tolerates by default and
// npm refuses. (`overrides` in `package.json` is the other half of that fix.)
//
// So the lockfile has to exist. What it must NOT be is a fresh resolution: measured on
// this template, a plain `npm install --package-lock-only` moved **70 of 88 direct
// dependencies** to newer versions inside the same `^` ranges -- React 19.2.1 -> 19.2.8,
// tailwind 4.1.14 -> 4.3.3, tRPC 11.6 -> 11.18, every Radix primitive. That file would
// make `npm ci` succeed and hand the reviewer an application nobody has ever run. A
// lockfile that installs a different product is worse than no lockfile, because the
// failure it produces arrives later and looks like the product's.
//
// This pins the direct dependencies to the versions pnpm already resolved, then restores
// the ranges into `packages[""]` so the file stays a legitimate lockfile against the
// unmodified `package.json`. Transitive versions are npm's own resolution inside the same
// ranges the tested tree used; `npm-lockfile-parity.test.mjs` is what keeps the direct
// surface honest as dependencies move.
//
// Run it after any change to the template's dependencies:
//   node new-sKills/scripts/npm-lockfile.mjs
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATE_ROOT = path.resolve(here, '../templates/web-db-user');

/**
 * What `pnpm-lock.yaml` resolved for the root importer, as `{ name: version }`.
 *
 * Parsed rather than read through a YAML library: this repo ships no YAML dependency, the
 * shape being read is two levels of fixed indentation under `importers: .:`, and the
 * alternative is a dependency added to a build tool to read one map. `version` carries
 * pnpm's peer suffix (`1.2.3(react@19.2.1)`), which is not part of the version.
 */
export function pnpmDirectVersions(lockfile) {
  const importers = lockfile.split(/\nimporters:\n/u)[1];
  if (!importers) return {};
  // Stop at the next top-level key: everything after `packages:` is the flat store.
  const rootSection = importers.split(/\n[a-z]/u)[0];
  const versions = {};
  let name = null;
  for (const line of rootSection.split('\n')) {
    const declared = /^ {6}(\S+?):\s*$/u.exec(line);
    if (declared) {
      name = declared[1].replace(/^['"]|['"]$/gu, '');
      continue;
    }
    const resolved = /^ {8}version:\s*(\S+)/u.exec(line);
    if (resolved && name) {
      versions[name] = resolved[1].split('(')[0];
      name = null;
    }
  }
  return versions;
}

function run(command, argv, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, argv, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.stdout.resume();
    child.on('error', reject);
    child.on('close', code => (code === 0
      ? resolve()
      : reject(new Error(`${command} ${argv.join(' ')} failed (${code}): ${stderr.slice(-800)}`))));
  });
}

export async function buildNpmLockfile({ templateRoot = TEMPLATE_ROOT } = {}) {
  const manifestSource = await readFile(path.join(templateRoot, 'package.json'), 'utf8');
  const manifest = JSON.parse(manifestSource);
  const pnpmVersions = pnpmDirectVersions(
    await readFile(path.join(templateRoot, 'pnpm-lock.yaml'), 'utf8'),
  );

  // The manifest npm resolves against: every declared dependency pinned to the version the
  // tested tree holds. A dependency pnpm has no entry for keeps its range -- that is a
  // lockfile that needs regenerating, not a reason to refuse.
  const pinned = JSON.parse(manifestSource);
  const unpinned = [];
  for (const section of ['dependencies', 'devDependencies']) {
    for (const name of Object.keys(pinned[section] ?? {})) {
      if (pnpmVersions[name]) pinned[section][name] = pnpmVersions[name];
      else unpinned.push(name);
    }
  }
  // npm writes the manifest's own name into the lockfile, and the template's is a
  // placeholder the scaffold substitutes. `npm ci` does not compare names (verified), but a
  // lockfile carrying `{{project_name}}` reads as a mistake to everyone who opens it.
  pinned.name = 'dajgo-generated-app';

  const workspace = await mkdtemp(path.join(tmpdir(), 'dajgo-npm-lock-'));
  try {
    await writeFile(path.join(workspace, 'package.json'), JSON.stringify(pinned, null, 2));
    await run('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], workspace);
    const lockfile = JSON.parse(await readFile(path.join(workspace, 'package-lock.json'), 'utf8'));
    // Back to the ranges. `packages[""]` is the lockfile's copy of the manifest, and `npm
    // ci` refuses when it disagrees with `package.json` -- which it would, on all 88 of
    // them, if the pins were left in.
    const root = lockfile.packages[''];
    for (const section of ['dependencies', 'devDependencies']) {
      if (manifest[section]) root[section] = manifest[section];
    }
    if (manifest.overrides) root.overrides = manifest.overrides;
    root.name = manifest.name;
    lockfile.name = manifest.name;
    return { lockfile, unpinned, pinned: Object.keys(pnpmVersions).length };
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { lockfile, unpinned, pinned } = await buildNpmLockfile();
  const target = path.join(TEMPLATE_ROOT, 'package-lock.json');
  await writeFile(target, `${JSON.stringify(lockfile, null, 2)}\n`);
  console.log(`wrote ${path.relative(process.cwd(), target)} (${pinned} versions read from pnpm-lock.yaml)`);
  if (unpinned.length > 0) {
    console.log(`no pnpm entry, left on its range: ${unpinned.join(', ')}`);
  }
}
