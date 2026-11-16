#!/usr/bin/env node
// Package the forge skill as an unzip-and-run install.
//
// Forge owns its SKILL.md, its scripts, its template and its precomputed
// projections. Everything else it needs -- the 230 components, the 416 packs, and
// the seven shared scripts it imports -- belongs to the skill next door, so the
// package carries a copy of exactly the closure and nothing else.
//
// The closure is computed, not listed. `manus-app-workflow.mjs` alone pulls in
// dozens of modules, and a hand-maintained list would be wrong by the next commit.
//
// The layout itself is in `package-tree.mjs`, because dajgo-nocode vendors this same
// tree and used to get it by copying `dist/dajgo-forge` -- which made its archive a
// function of when forge was last packaged rather than of forge's sources. What stays
// here is what only forge's own build decides: run forge's tests, refresh forge's
// precomputed cache, then assemble.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SHARED_INDEXES, assembleForgePackage, forgeIdentity, treeSize,
} from './package-tree.mjs';

const skillRoot = path.dirname(fileURLToPath(import.meta.url));
const sharedRoot = path.resolve(skillRoot, '../shared');
const distRoot = path.join(skillRoot, 'dist');
const packageRoot = path.join(distRoot, 'dajgo-forge');

execFileSync(process.execPath, ['--test', 'tests/forge.test.mjs'], {
  cwd: skillRoot,
  stdio: 'inherit',
});
// The precomputed projections are the package's cache, its prompt-cache prefix and
// its 28x matcher speedup. Building the archive from a stale one would ship a menu
// that disagrees with the components beside it.
execFileSync(process.execPath, ['forge.mjs', 'precompute'], { cwd: skillRoot, stdio: 'inherit' });

rmSync(distRoot, { force: true, recursive: true });
const { closure, precomputedGzipSaved } = assembleForgePackage(skillRoot, sharedRoot, packageRoot);
const sharedTarget = path.join(packageRoot, 'assets/manus-web-dev');

const identity = forgeIdentity(
  skillRoot,
  packageRoot,
  { sharedScriptImportClosure: closure.length, sharedIndexes: SHARED_INDEXES.length },
  buffer => createHash('sha256').update(buffer).digest('hex').slice(0, 16),
);
writeFileSync(path.join(packageRoot, 'package-identity.json'), `${JSON.stringify(identity, null, 2)}\n`);

execFileSync('zip', ['-q', '-r', '-X', 'dajgo-forge.zip', 'dajgo-forge'], { cwd: distRoot, stdio: 'inherit' });
const archive = path.join(distRoot, 'dajgo-forge.zip');
writeFileSync(
  `${archive}.sha256`,
  `${createHash('sha256').update(readFileSync(archive)).digest('hex')}  dajgo-forge.zip\n`,
);
process.stdout.write(`${JSON.stringify({
  archive,
  archiveBytes: statSync(archive).size,
  unpackedBytes: treeSize(packageRoot),
  sharedScripts: `all ${readdirSync(path.join(sharedTarget, 'scripts')).length} (import closure is ${closure.length}; the rest are copied at scaffold time)`,
  sharedIndexes: `${SHARED_INDEXES.length} of ${readdirSync(path.join(sharedRoot, 'indexes')).length}`,
  precomputedGzipSaved,
}, null, 2)}\n`);
