// Collecting the same-directory import closure of a source file, by following the imports.
//
// This is the half of `tests/domain-modules.mjs` that is not about `manus-domain`: walk the
// `from './x'` edges, remember what was already visited, and hand back the rewritten text.
// It lives on its own because two loaders need it against two different directories --
// `domain-modules.mjs` against `server/manus-domain`, `records-module.mjs` against
// `client/src/business` -- and the alternative to sharing it was a hand-kept list.
//
// A list is what was here before, and it went stale the way hand-kept lists do: `records.ts`
// grew five sibling imports and the list grew none, so six tests failed with a message about
// the loader instead of about the thing they assert. The same defect has been paid for more
// than once in this repo (`compileField` transcribing 28 keys by hand and missing
// `lookupField`). Following the edges cannot go stale, because the edges *are* the answer.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Both quote styles: these directories are not uniformly formatted, and a regex that only
// knew single quotes is exactly how `localized-contract.ts`'s `"./contract-translation"`
// stayed invisible to a loader that thought it had followed every edge.
const SIBLING = /from (['"])\.\/([A-Za-z0-9-]+)\1/gu;

/**
 * Walks the `./sibling` imports of `entry` and returns every file reachable from it.
 *
 * @param options.dir directory the closure lives in
 * @param options.entry file name to start from, extension included
 * @param options.resolve `name` -> the file name to read for that specifier, or `undefined`
 *   to leave the specifier alone. An unresolved specifier is left verbatim so the caller can
 *   report it against the source directory instead of hitting ERR_MODULE_NOT_FOUND later.
 * @param options.supplied `name` -> true when the caller writes that file itself. Its
 *   specifier is still rewritten, but it is not read or walked -- which is how a module this
 *   runtime cannot parse (JSX, say) gets replaced by a stub without losing the edge to it.
 * @returns Map of file name -> source text with sibling specifiers carrying their extension
 */
export async function collectSiblingClosure({ dir, entry, resolve, supplied = () => false }) {
  const seen = new Map();
  const walk = async (name) => {
    if (seen.has(name)) return;
    const text = await readFile(path.join(dir, name), 'utf8');
    // Rewrite before recursing so the stored text is always the runnable one: Node's ESM
    // resolver wants the extension the app's bundler supplies.
    seen.set(name, text.replace(SIBLING, (match, _quote, sibling) => {
      const file = resolve(sibling);
      return file ? `from './${file}'` : match;
    }));
    for (const [, , sibling] of text.matchAll(SIBLING)) {
      if (supplied(sibling)) continue;
      const file = resolve(sibling);
      if (file) await walk(file);
    }
  };
  await walk(entry);
  return seen;
}
