import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

// Content-addressed package identity (adopted from the dajgo-app-builder
// archive review, SOURCES.md): a per-file tree hash plus entrypoint hashes so
// a failing installed run can be tied to an exact package before any repair
// or reinstall. Stale-install debugging without this burned 109 model
// requests in one recorded session.
const IDENTITY_FILE = 'package-identity.json';

function walkFiles(root, relative = '', exclude = new Set()) {
  const entries = [];
  for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true }).sort(
    (a, b) => a.name.localeCompare(b.name),
  )) {
    const relativePath = relative ? `${relative}/${entry.name}` : entry.name;
    if (exclude.has(relativePath) || entry.name === IDENTITY_FILE) continue;
    if (entry.isDirectory()) {
      entries.push(...walkFiles(root, relativePath, exclude));
    } else if (entry.isFile()) {
      entries.push(relativePath);
    }
  }
  return entries;
}

function fileSha256(target) {
  return createHash('sha256').update(readFileSync(target)).digest('hex');
}

export function computePackageIdentity(packageRoot, { skill, exclude = [], entrypoints = [] } = {}) {
  const excluded = new Set(exclude);
  const files = walkFiles(packageRoot, '', excluded);
  const tree = createHash('sha256');
  for (const file of files) {
    tree.update(`${file}\n${fileSha256(path.join(packageRoot, file))}\n`);
  }
  const entrypointHashes = {};
  for (const entrypoint of entrypoints) {
    entrypointHashes[entrypoint] = fileSha256(path.join(packageRoot, entrypoint));
  }
  const identity = {
    schemaVersion: 1,
    skill,
    content: {
      algorithm: 'sha256-file-list-v1',
      excluded: [...excluded, IDENTITY_FILE].sort(),
      fileCount: files.length,
      treeSha256: tree.digest('hex'),
    },
    entrypoints: entrypointHashes,
  };
  const lockPath = path.join(packageRoot, 'assets/manus-web-dev/package-lock.json');
  try {
    identity.runtimeDependenciesSha256 = fileSha256(lockPath);
  } catch {
    // A package without the runtime lockfile still has a valid identity.
  }
  return identity;
}

