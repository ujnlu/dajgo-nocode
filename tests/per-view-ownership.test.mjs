// Which files an incremental browser pass is allowed to treat as one View's own.
//
// `perViewOwnership` keys the forge layout off `client/src/pages/views/*.tsx`. That
// directory holds a module per View and also whatever the author factored out of them —
// forge runs converge on a `views/shared.tsx` holding the EntityPage every page renders
// through. Keyed by filename alone, that file became a family owning a "view" called
// `shared`: editing the component all fourteen pages share scoped the rerun to a route
// that does not exist and merged cached PASS evidence for the fourteen that were never
// re-audited. Not a slow incremental run — a green verdict for pages nothing looked at.

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  familyOwnership,
  incrementalBrowserQaDecision,
} from '../packages/shared/scripts/browser-qa-incremental.mjs';

const VIEWS = ['dashboard', 'expenses', 'inventory', 'budgets', 'contracts', 'accounts', 'audit', 'employees'];
const CONTEXT = { policyVersion: 'v', collectorDigest: 'c', targetUrl: 'u', collectionPlanDigest: 'p' };

async function app() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'forge-ownership-'));
  await mkdir(path.join(root, 'client/src/pages/views'), { recursive: true });
  for (const view of VIEWS) {
    await writeFile(path.join(root, `client/src/pages/views/${view}.tsx`), 'export default function V(){return null}\n');
  }
  // The file every page renders through, sitting in the same directory.
  await writeFile(path.join(root, 'client/src/pages/views/shared.tsx'), 'export function EntityPage(){}\n');
  await writeFile(path.join(root, 'client/src/App.tsx'), 'export default function App(){}\n');
  return root;
}

async function decideAfter(root, mutate) {
  const base = await familyOwnership(root, VIEWS);
  const ledger = { ...CONTEXT, sharedDigest: base.sharedDigest, familyDigests: base.familyDigests };
  await mutate();
  return incrementalBrowserQaDecision({
    cachedObservation: { desktop: {}, mobile: {} },
    ledger,
    currentOwnership: await familyOwnership(root, VIEWS),
    currentContext: CONTEXT,
    knownViewIds: VIEWS,
  });
}

test('only declared Views own a file; a helper beside them does not', async () => {
  const root = await app();
  const ownership = await familyOwnership(root, VIEWS);

  assert.deepEqual(Object.keys(ownership.familyDigests).sort(), [...VIEWS].sort());
  // The bug, named: `shared` is not a route, and a scope naming it re-audits nothing.
  assert.ok(!Object.hasOwn(ownership.familyDigests, 'shared'), 'shared.tsx must not own a family');
  await rm(root, { recursive: true, force: true });
});

test('editing one View reruns that View', async () => {
  const root = await app();
  const decision = await decideAfter(root, () =>
    writeFile(path.join(root, 'client/src/pages/views/expenses.tsx'), 'export default function V(){return <div/>}\n'));

  assert.deepEqual(decision, { mode: 'affected-only', scopeViewIds: ['expenses'] });
  await rm(root, { recursive: true, force: true });
});

test('editing the module every View renders through widens to full', async () => {
  const root = await app();
  const decision = await decideAfter(root, () =>
    writeFile(path.join(root, 'client/src/pages/views/shared.tsx'), 'export function EntityPage(){ /* changed */ }\n'));

  // Before the fix this returned {mode:'affected-only', scopeViewIds:['shared']} and the
  // other eight views kept their cached PASS.
  assert.equal(decision.mode, 'full');
  assert.equal(decision.reason, 'shared-authority-changed');
  await rm(root, { recursive: true, force: true });
});

test('a new helper in the views directory is shared authority, not a new View', async () => {
  const root = await app();
  const decision = await decideAfter(root, () =>
    writeFile(path.join(root, 'client/src/pages/views/helpers.tsx'), 'export const fmt = () => 1;\n'));

  assert.equal(decision.mode, 'full');
  assert.equal(decision.reason, 'shared-authority-changed');
  await rm(root, { recursive: true, force: true });
});

test('without the contract\'s View list there is no ownership at all', async () => {
  const root = await app();
  // Guessing which module is a View from its filename is what produced the defect. No
  // list means no ownership, which widens to a full collection.
  assert.equal(await familyOwnership(root, []), null);
  assert.equal(await familyOwnership(root), null);
  await rm(root, { recursive: true, force: true });
});
