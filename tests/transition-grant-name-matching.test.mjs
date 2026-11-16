import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { projectContract } from '../packages/forge/scripts/open-shell.mjs';

// A role's `transitions` grant may name a transition by its `id`, its `label`, its
// `action` or its `to` state, and `recordTransitionAllowed` accepts a match on any of the
// four. `useTransitions` compared the grant against `to` alone -- a different, stricter
// rule wearing the same name -- so the client refused transitions the endpoint allowed.
//
// Not hypothetical. Across the 416 packs, 691 role grants name a transition; 648 of them
// (47 packs) match some name other than `to`: 634 by `label`, 9 by `id`, 5 by `action`.
// `warehouse-wms-fulfillment` is the clearest: three roles are granted the transition ids
// `reserve-location` / `release-location` / `block-location`, whose targets are
// `reserved` / `free` / `blocked`, so every one of those nine grants missed and the
// lifecycle rendered as three permanently disabled buttons.

const REPO = path.join(import.meta.dirname, '..');
const RECORDS = path.join(REPO, 'packages/forge/templates/web-db-user/client/src/business/records.ts');
const PACK = path.join(
  REPO,
  'packages/shared/IndustryPacks/tob/warehouse-wms-fulfillment/app-definition.json',
);

// `records.ts` imports React and the tRPC client, so it cannot be imported here. The rule
// itself is a plain function of a transition; it is lifted out by name and run for real
// rather than matched as text, so what this asserts is the behaviour the client ships.
async function loadTransitionNames() {
  const source = await readFile(RECORDS, 'utf8');
  const matches = [...source.matchAll(
    /^(function transitionNames\(transition: TransitionContract\)[\s\S]*?^\})/gmu,
  )];
  assert.equal(matches.length, 1, 'expected exactly one transitionNames declaration');
  const dir = await mkdtemp(path.join(tmpdir(), 'transition-names-'));
  const file = path.join(dir, 'names.mts');
  await writeFile(file, [
    'type TransitionContract = {',
    '  readonly to: string; readonly label: string;',
    '  readonly id?: string; readonly action?: string;',
    '};',
    `export ${matches[0][1]}`,
  ].join('\n'));
  return (await import(file)).transitionNames;
}

test('a transition answers to all four of the names the endpoint matches', async () => {
  const transitionNames = await loadTransitionNames();
  assert.deepEqual(
    transitionNames({ id: 'reserve-location', label: '预留库位', action: 'reserve', to: 'reserved' }),
    ['reserve-location', '预留库位', 'reserve', 'reserved'],
    'the same four names, in the order recordTransitionAllowed lists them',
  );
  // Absent and empty names are dropped rather than matched: a grant of `''` must not
  // become a grant of everything, which is the one way widening the rule could loosen it.
  assert.deepEqual(transitionNames({ to: 'reserved', label: '' }), ['reserved']);
  assert.deepEqual(transitionNames({ to: 'reserved', label: 'Reserve', id: undefined }), ['Reserve', 'reserved']);
});

test('useTransitions decides a grant with those names and not with `to` alone', async () => {
  const source = await readFile(RECORDS, 'utf8');
  // The rule moved out of the hook into `availableTransitions` (70e07a8d), a pure function
  // a table can call per row; the hook is now the memoised wrapper around it. The grant
  // decision is asserted where it lives, and the hook is asserted to reach it -- a rule in
  // a function nothing calls would pass the first check and protect nobody.
  const rule = /export function availableTransitions\([\s\S]*?\n\}/u.exec(source);
  assert.ok(rule, 'availableTransitions must still be declared');
  assert.match(
    rule[0],
    /allowed: allowedTargets === true\s*\|\| transitionNames\(transition\)\.some\(name => allowedTargets\.includes\(name\)\)/u,
    'the helper has to be what the rule calls, not a function nothing reaches',
  );
  const body = /export function useTransitions\([\s\S]*?\n\}/u.exec(source);
  assert.ok(body, 'useTransitions must still be declared');
  assert.match(
    body[0],
    /availableTransitions\(entity, record, permissions\.transitions(?:, role)?\)/u,
    'the hook has to be what calls the rule, with the per-entity grant and not `to` alone',
  );
  assert.ok(
    !/allowedTargets\.includes\(transition\.to\)/u.test(body[0]),
    'the `to`-only rule is the defect; it must not survive beside its replacement',
  );
});

test('the client contract carries the names a pack actually grants by', async () => {
  const app = JSON.parse(await readFile(PACK, 'utf8')).app;
  const machine = projectContract({ app }).stateMachines
    .find(candidate => candidate.entity === 'StorageLocation' && candidate.field === 'occupancyStatus');
  assert.ok(machine, 'the pack declares a lifecycle on StorageLocation.occupancyStatus');
  const transitionNames = await loadTransitionNames();
  const grants = app.roles.roles.operator.entities.StorageLocation.transitions;
  assert.deepEqual(grants, ['reserve-location', 'release-location', 'block-location']);

  const granted = machine.transitions.filter(transition => grants.includes(transition.id));
  assert.equal(granted.length, grants.length,
    'projecting `to` and `label` alone is what left these grants unmatchable');
  for (const transition of granted) {
    assert.ok(
      !grants.includes(transition.to) && !grants.includes(transition.label),
      `the grant names neither ${transition.to} nor ${transition.label}; the old rule refused it`,
    );
    assert.ok(
      transitionNames(transition).some(name => grants.includes(name)),
      `the endpoint allows ${transition.id} for this role and the client now agrees`,
    );
  }
  // And the rule stays a rule: a transition this role was not granted is still refused.
  for (const transition of machine.transitions.filter(item => !grants.includes(item.id))) {
    assert.ok(
      !transitionNames(transition).some(name => grants.includes(name)),
      `${transition.to} is not granted to this role and must not become allowed`,
    );
  }
});
