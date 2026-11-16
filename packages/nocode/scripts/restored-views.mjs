// What prompt-scope pruning took away and somebody asked back, remembered across the
// rescaffold that takes it away again.
//
// `forge scaffold` prunes the Views the request does not anchor, and `nocode restore`
// gives named ones back. A `--restart` — which is what `redomain` is — runs that pruning
// a second time over the same request, so it removes them a second time, and the restore
// is not in the payload, the contract or the local pack: it was a command somebody typed.
// Measured on the 59-module hotel console: `restore` brought back 15 Views (62 rendered),
// `redomain` rebuilt the app and rendered 46, and the run had to retype the same thirteen
// entity names to get back to where it was. **Forgetting that line is the failure mode
// worth the file** — the product then ships fifteen fewer pages with every gate green,
// because every gate downstream reads the pruned contract and none of them can see a page
// that is not in it.
//
// Written under the run root rather than the app: `--restart` archives the whole app, and
// a memory that moves with the thing it is meant to survive is not a memory.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const LEDGER = ['forge', 'restored-views.json'];

const ledgerPath = root => path.join(root, ...LEDGER);

/** The entity names restored in this root so far, in the order they were first asked for. */
export async function restoredEntities(root) {
  const text = await readFile(ledgerPath(root), 'utf8').catch(() => null);
  if (text === null) return [];
  try {
    const held = JSON.parse(text);
    return Array.isArray(held?.entities) ? held.entities.filter(name => typeof name === 'string') : [];
  } catch {
    // A ledger that cannot be read is a ledger with nothing in it. The alternative is a
    // scaffold that refuses because of a file whose only job is to save a round trip.
    return [];
  }
}

/** Add these names to the ledger, union rather than replace. Never throws. */
export async function rememberRestored(root, entities) {
  const names = (entities ?? []).filter(name => typeof name === 'string' && name.length > 0);
  if (names.length === 0) return null;
  const held = await restoredEntities(root);
  const all = [...new Set([...held, ...names])];
  const file = ledgerPath(root);
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify({ entities: all, at: new Date().toISOString() }, null, 2)}\n`);
  } catch {
    return null;
  }
  return all;
}

/** The entity names the freshly compiled contract declares, or `null` when it cannot be read. */
async function declaredEntities(appRoot) {
  const text = await readFile(
    path.join(appRoot, 'industry', 'final-app-definition.json'), 'utf8',
  ).catch(() => null);
  if (text === null) return null;
  try {
    const declared = JSON.parse(text)?.app?.entities;
    return Array.isArray(declared) ? declared.map(entity => entity?.name).filter(Boolean) : null;
  } catch {
    return null;
  }
}

/**
 * Ask `forge restore` for everything this root has restored before, on a contract that has
 * just been rebuilt. `null` when there is nothing remembered.
 *
 * Called between `forge scaffold` and `renderApp`, so the Views it gives back are drawn by
 * the same render pass that draws the rest — the restore command runs its own render only
 * because it arrives after one.
 *
 * **It never fails the scaffold.** An entity the new domain no longer declares is dropped
 * before the call (`forge restore` blocks the whole batch on one unknown name), and a
 * refusal is reported rather than thrown: the app that was just built is not wrong because
 * a convenience could not be replayed, and a run that reads `replayed` sees exactly what
 * happened either way.
 */
export async function replayRestored(root, appRoot, { onProgress, runForge, parseForgeJson } = {}) {
  const remembered = await restoredEntities(root);
  if (remembered.length === 0) return null;
  const declared = await declaredEntities(appRoot);
  const entities = declared === null ? remembered : remembered.filter(name => declared.includes(name));
  // Named, not counted: an entity that left the domain is a page the previous app had and
  // this one does not, which is a thing to know rather than a difference to absorb.
  const dropped = remembered.filter(name => !entities.includes(name));
  if (entities.length === 0) {
    return { status: 'nothing-to-replay', remembered, dropped };
  }
  onProgress?.(`restoring the ${entities.length} entit(ies) this root restored before`);
  const run = await runForge(['restore', root, ...entities]);
  const result = parseForgeJson(run.stdout);
  if (run.code !== 0 || !result || result.status !== 'ok') {
    return {
      status: result?.status ?? 'blocked',
      replayed: entities,
      dropped,
      detail: result?.detail ?? result?.problems ?? (run.stderr.slice(0, 600) || undefined),
      note: 'The app is built; these Views are not back in it. `nocode restore <root> '
        + `${entities.join(' ')}\` is the same call by hand.`,
    };
  }
  return {
    status: 'ok',
    replayed: entities,
    dropped,
    restored: result.restored,
    note: 'Pruning ran again on the rebuilt contract and took these Views a second time; '
      + 'they were asked back automatically, from `forge/restored-views.json`.',
  };
}
