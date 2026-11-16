import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';

export const STATIC_GATES = Object.freeze(['typecheck', 'build', 'markers', 'library', 'coverage', 'data', 'routes', 'inert', 'absence', 'template-copy', 'photographs', 'contract', 'contract-defects', 'mutation-readiness', 'projection', 'fields', 'actions', 'authorship', 'locale', 'styles', 'fixtures', 'shell', 'inventory']);
export const COMPILER_GATES = Object.freeze(['typecheck', 'build']);
export function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export function completeRows(rows, gates) {
  return Array.isArray(rows) && rows.length === gates.length
    && new Set(rows.map(row => row?.gate)).size === gates.length
    && rows.every(row => row && gates.includes(row.gate) && !row.unchanged
      && ['pass', 'fail', 'blocked', 'warn', 'skip', 'report'].includes(row.status));
}
export function sealRows(rows, gates) {
  return completeRows(rows, gates) ? { version: 2, complete: true, gates: [...gates], digest: digest(rows) } : null;
}
export function validRows(rows, seal, gates) {
  return Boolean(seal?.version === 2 && seal.complete === true && completeRows(rows, gates)
    && digest(seal.gates) === digest(gates) && seal.digest === digest(rows));
}

// Content, not git metadata or a package's claimed build. Missing optional inputs are
// distinct from empty files; every other read error invalidates the entire identity.
export async function contentIdentity(roots, { optional = false } = {}) {
  try {
    const hash = createHash('sha256');
    async function visit(file, ancestors = new Set()) {
      hash.update(JSON.stringify(file));
      let info;
      try { info = await lstat(file); } catch (error) {
        if (optional && error.code === 'ENOENT') { hash.update('absent'); return; }
        throw error;
      }
      if (info.isSymbolicLink()) {
        // Inside a dependency tree a broken or looping link is a fact about the tree, not a
        // failure to read the inputs: the shared `node_modules` under the assets root is
        // touched by every sibling worktree, and one stray link there (`node_modules/
        // node_modules -> ..` from a peer's `ln -sf`, a package removed under a half-finished
        // install) made the whole checker identity `null` -- and a `null` identity blocks
        // every verify and every `judge --business` on the machine with 「refresh verify
        // before scoring」, measured twice in one afternoon. Outside `node_modules` the
        // reading stays closed: a missing `client`, a dangling templates root, a broken
        // link beside authored files are inputs that could not be read, and hashing them as
        // "absent" is the false green `score-evidence-integrity` pins against.
        const inDependencyTree = file.split(path.sep).includes('node_modules');
        let target;
        try { target = await realpath(file); } catch (error) {
          if (inDependencyTree && (error?.code === 'ENOENT' || error?.code === 'ELOOP')) { hash.update(`dangling:${file}`); return; }
          throw error;
        }
        if (ancestors.has(target)) {
          if (inDependencyTree) { hash.update(`cyclic:${target}`); return; }
          throw new Error('Cyclic input');
        }
        return visit(target, new Set([...ancestors, target]));
      }
      if (info.isDirectory()) {
        hash.update('directory');
        for (const name of (await readdir(file)).sort()) await visit(path.join(file, name), ancestors);
      } else if (info.isFile()) { hash.update('file'); hash.update(createHash('sha256').update(await readFile(file)).digest('hex')); }
      else throw new Error('Unsupported input');
    }
    for (const root of roots) await visit(root);
    return hash.digest('hex');
  } catch { return null; }
}
