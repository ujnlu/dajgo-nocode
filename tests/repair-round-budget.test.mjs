import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  CATEGORY_NO_PROGRESS_LIMIT,
  categoriesFromProblems,
  categoryOfProblem,
  clearRepairRoundLedger,
  emptyRepairRoundLedger,
  readRepairRoundLedger,
  recordRepairRound,
  repairRoundVerdict,
  trackRepairRound,
} from '../packages/shared/scripts/repair-rounds.mjs';
import { createContextBrief } from '../packages/shared/scripts/context-brief.mjs';

// The rounds a recorded digital-memorial release actually produced. Its duplicate
// sections were reported six times under six different heading strings, so every round
// carried a new failure fingerprint and no existing stop rule could fire.
const RECORDED_ROUNDS = [
  [
    "desktop.consoleErrors: TypeError: Cannot read properties of undefined (reading 'fullName')",
    'desktop.formProjectionFailures: digital-memorial-portal-submit-photo:missing mutation surface',
    'desktop.identityFailures: missing-role-switcher:visitor,admin',
    'desktop.routeStateFailures: audit:contract-navigation:locator.click: Timeout 5000ms exceeded.',
  ],
  [
    'desktop.duplicateSemanticSections: Preservando histórias.Eternizando memórias.',
    'desktop.unverifiedBusinessActionLabels: Submit',
    'desktop.routeStateFailures: digital-memorial-portal-photos did not render declared field submittername',
  ],
  [
    'desktop.duplicateSemanticSections: Preservando histórias.Eternizando memórias.',
    'desktop.identityFailures: role-create-action-mismatch:visitor:view=digital-memorial-portal-submit-photo',
    'desktop.routeStateFailures: digital-memorial-portal-photos did not render declared field submittercity',
  ],
  [
    'desktop.duplicateSemanticSections: Memórias que atravessam gerações.',
    'desktop.formProjectionFailures: digital-memorial-portal-tributes:create-result-not-visible',
  ],
  [
    'desktop.duplicateSemanticSections: Encontre um memorial',
    'desktop.formProjectionFailures: digital-memorial-portal-tributes:create-not-persisted',
  ],
];

test('the category survives the wording that keeps changing', () => {
  assert.equal(
    categoryOfProblem('desktop.duplicateSemanticSections: Encontre um memorial'),
    'duplicateSemanticSections',
  );
  assert.equal(
    categoryOfProblem('mobile.formProjectionFailures: tributes:create-not-persisted'),
    'formProjectionFailures',
  );
  // A bare category with no viewport prefix still resolves; a blank problem does not.
  assert.equal(categoryOfProblem('consoleErrors'), 'consoleErrors');
  assert.equal(categoryOfProblem('   '), null);
});

test('desktop and mobile wordings of one category are one category', () => {
  const categories = categoriesFromProblems([
    'desktop.duplicateSemanticSections: Encontre um memorial',
    'mobile.duplicateSemanticSections: Encontre um memorial',
  ]);

  assert.deepEqual([...categories.keys()], ['duplicateSemanticSections']);
  assert.equal(categories.get('duplicateSemanticSections').length, 2);
});

test('the recorded run stops on its third round instead of its eighth', () => {
  let ledger = emptyRepairRoundLedger();
  const trippedOn = [];
  RECORDED_ROUNDS.forEach((problems, index) => {
    ledger = recordRepairRound(ledger, problems);
    if (repairRoundVerdict(ledger)) trippedOn.push(index + 1);
  });

  // routeStateFailures is present from the first round on, so the budget is spent
  // three rounds in -- five rounds and roughly eleven minutes before the recorded run
  // gave up on its own.
  assert.equal(trippedOn[0], 3);
  const stopped = RECORDED_ROUNDS.slice(0, 3).reduce(
    (current, problems) => recordRepairRound(current, problems),
    emptyRepairRoundLedger(),
  );
  assert.deepEqual(
    repairRoundVerdict(stopped).stuckCategories.map(entry => entry.category),
    ['routeStateFailures'],
  );
});

test('a stuck category hands back every wording it produced', () => {
  const verdict = repairRoundVerdict(recordedLedger());
  const duplicates = verdict.stuckCategories.find(
    entry => entry.category === 'duplicateSemanticSections',
  );

  assert.ok(duplicates, 'the stuck category must be named');
  // Three different heading strings for one unchanged cause: the evidence a reader
  // needs to stop renaming headings and look at what mounts them.
  assert.ok(duplicates.distinctMessages >= 3);
  assert.match(verdict.instruction, /rather than its cause/u);
});

function recordedLedger() {
  return RECORDED_ROUNDS.reduce(
    (ledger, problems) => recordRepairRound(ledger, problems),
    emptyRepairRoundLedger(),
  );
}

test('a category that clears stops counting and is reported as progress', () => {
  let ledger = emptyRepairRoundLedger();
  ledger = recordRepairRound(ledger, ['desktop.consoleErrors: boom']);
  ledger = recordRepairRound(ledger, ['desktop.consoleErrors: boom']);
  ledger = recordRepairRound(ledger, ['desktop.routeStateFailures: something else']);

  assert.equal(ledger.categories.consoleErrors, undefined);
  assert.deepEqual(ledger.resolved, ['consoleErrors']);
  assert.equal(repairRoundVerdict(ledger), null, 'progress must not trip the budget');
});

const wordings = (category, count, seed = 0) => Array.from(
  { length: count },
  (unused, index) => `desktop.${category}: failure ${seed + index}`,
);

test('a category that keeps getting smaller is never stopped', () => {
  // The shape the old rule could not tell from a stuck one: six failures down to one,
  // four rounds in a row, every round an edit that worked. Presence was the whole test,
  // so this run was stopped on its third round with failures left that the fourth
  // closed. Rounds are not the resource; standing still is.
  let ledger = emptyRepairRoundLedger();
  for (const remaining of [6, 4, 2, 1]) {
    ledger = recordRepairRound(ledger, wordings('routeStateFailures', remaining));
    assert.equal(repairRoundVerdict(ledger), null, `stopped at ${remaining} remaining`);
  }
  assert.equal(ledger.categories.routeStateFailures.rounds, 1, 'progress restarts the count');
  assert.equal(ledger.categories.routeStateFailures.lowest, 1);
});

test('a category is stopped where it flatlines, and resumes when it moves again', () => {
  let ledger = emptyRepairRoundLedger();
  ledger = recordRepairRound(ledger, wordings('duplicateSemanticSections', 6));
  ledger = recordRepairRound(ledger, wordings('duplicateSemanticSections', 4, 10));
  assert.equal(repairRoundVerdict(ledger), null, 'a round that shrank it is progress');

  // Three rounds at four, however the wordings churn, is the run telling on itself.
  ledger = recordRepairRound(ledger, wordings('duplicateSemanticSections', 4, 20));
  ledger = recordRepairRound(ledger, wordings('duplicateSemanticSections', 4, 30));
  const verdict = repairRoundVerdict(ledger);
  assert.equal(verdict.code, 'REPAIR_NOT_CONVERGING');
  assert.match(verdict.reason, /without getting smaller/u);
  assert.match(verdict.instruction, /not a spent budget/u);

  // And it is a verdict about the last rounds, not a spent allowance: one closed
  // failure and the same ledger reads clean again.
  ledger = recordRepairRound(ledger, wordings('duplicateSemanticSections', 3, 40));
  assert.equal(repairRoundVerdict(ledger), null);
});

test('a run whose total keeps falling outlives the total window', () => {
  let ledger = emptyRepairRoundLedger();
  // Eight rounds, two more than the window, each one closing a single failure across
  // rotating categories -- the case the total limit used to catch as a rotation dodge.
  const rotation = ['consoleErrors', 'routeStateFailures', 'identityFailures'];
  for (let remaining = 9; remaining >= 2; remaining -= 1) {
    ledger = recordRepairRound(ledger, wordings(rotation[remaining % rotation.length], remaining));
    assert.equal(repairRoundVerdict(ledger), null, `stopped with ${remaining} left`);
  }
  assert.equal(ledger.lowestTotal, 2);
});

test('a category returning later starts a fresh count', () => {
  let ledger = emptyRepairRoundLedger();
  ledger = recordRepairRound(ledger, ['desktop.consoleErrors: boom']);
  ledger = recordRepairRound(ledger, ['desktop.consoleErrors: boom']);
  ledger = recordRepairRound(ledger, ['desktop.routeStateFailures: other']);
  ledger = recordRepairRound(ledger, ['desktop.consoleErrors: boom']);

  assert.equal(ledger.categories.consoleErrors.rounds, 1);
});

test('categories taking turns still exhaust the total budget', () => {
  let ledger = emptyRepairRoundLedger();
  const rotation = [
    'consoleErrors', 'routeStateFailures', 'identityFailures',
    'consoleErrors', 'routeStateFailures', 'identityFailures',
  ];
  const tripped = [];
  rotation.forEach((category, index) => {
    ledger = recordRepairRound(ledger, [`desktop.${category}: round ${index}`]);
    if (repairRoundVerdict(ledger)) tripped.push(index + 1);
  });

  assert.equal(tripped.length > 0, true, 'rotation must not dodge the budget forever');
  assert.equal(tripped[0], 6);
  assert.equal(repairRoundVerdict(ledger).stuckCategories.length, 0);
  assert.match(repairRoundVerdict(ledger).reason, /6 repair rounds/u);
});

test('a passing release clears the budget for the next failure', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'repair-rounds-'));
  for (let round = 0; round < CATEGORY_NO_PROGRESS_LIMIT; round += 1) {
    await trackRepairRound({ appRoot: root, problems: ['desktop.consoleErrors: boom'] });
  }
  const exhausted = await trackRepairRound({
    appRoot: root,
    problems: ['desktop.consoleErrors: boom'],
  });
  assert.equal(exhausted.verdict.code, 'REPAIR_NOT_CONVERGING');

  await clearRepairRoundLedger(root);
  const cleared = await readRepairRoundLedger(root);

  assert.equal(cleared.rounds, 0);
  assert.equal(repairRoundVerdict(cleared), null);
  const persisted = JSON.parse(
    await readFile(path.join(root, '.manus/repair-rounds.json'), 'utf8'),
  );
  assert.equal(persisted.schemaVersion, 1);
});

test('a missing ledger reads as an empty budget rather than throwing', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'repair-rounds-missing-'));

  assert.deepEqual(await readRepairRoundLedger(root), emptyRepairRoundLedger());
});

test('an exhausted budget outranks the ordinary repair instruction in the brief', () => {
  const ledger = RECORDED_ROUNDS.slice(0, 3).reduce(
    (current, problems) => recordRepairRound(current, problems),
    emptyRepairRoundLedger(),
  );
  const brief = createContextBrief(
    { status: 'browser-qa-required', errors: [] },
    null,
    { status: 'failed', desktop: { routeStateFailures: ['still failing'] } },
    ledger,
  );

  assert.equal(brief.nextAction, 'stop-and-report-repair-residue');
  assert.equal(brief.repairBudget.code, 'REPAIR_NOT_CONVERGING');
  // The retry command is the thing a spent budget must not hand back.
  assert.equal(brief.nextCommand, null);
  assert.match(brief.repairInstruction, /Stop repeating this repair/u);
});

test('an unspent budget leaves the brief exactly as it was', () => {
  const brief = createContextBrief(
    { status: 'browser-qa-required', errors: [] },
    null,
    { status: 'failed', desktop: { routeStateFailures: ['first round'] } },
    recordRepairRound(emptyRepairRoundLedger(), ['desktop.routeStateFailures: first round']),
  );

  assert.equal(brief.repairBudget, undefined);
  assert.equal(brief.nextAction, 'repair-reported-slice-then-finalize');
  assert.match(brief.repairInstruction, /Aggregate all diagnostics/u);
});

// `horizontalOverflow` is a plain boolean (`viewport.horizontalOverflow`), unlike its
// array-shaped neighbours in `BROWSER_FAILURE_CATEGORIES` -- missing from that list, a
// round whose only failure was overflow produced an empty `diagnostics` array here (the
// repair loop's own input) even though `viewportFailed` (browser-qa-collector.mjs) had
// already failed the build on it, and `manus-app-workflow.mjs`'s `browserQaProblems` (a
// different function, reached only at finalization) already named it correctly. Found
// comparing against a sibling skill's own overflow/clipping checks.
test('a horizontal-overflow-only failure reaches the repair loop by name, not as an empty diagnostic', () => {
  const brief = createContextBrief(
    { status: 'browser-qa-required', errors: [] },
    null,
    { status: 'failed', desktop: { horizontalOverflow: true }, mobile: { horizontalOverflow: false } },
    emptyRepairRoundLedger(),
  );

  assert.ok(brief.diagnostics.length > 0, 'the overflow-only failure produced no diagnostic at all');
  assert.match(brief.diagnostics[0].message, /desktop\.horizontalOverflow/u);
  // The false-valued mobile flag must not be reported as a problem of its own.
  assert.ok(!brief.diagnostics.some(d => d.message.includes('mobile.horizontalOverflow')));
});
