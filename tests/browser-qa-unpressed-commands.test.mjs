import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  businessActionControlLabels,
  businessActionTargetKey,
  businessActionTargetsFromControl,
  claimedMutationCapabilities,
  preferredEntryIndex,
  UNREPORTED_COMMAND_ANCESTOR_SELECTOR,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

const collector = await readFile(
  new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
  'utf8',
);

// A command the report names and no probe presses is a permanent blocker: the pass says
// `<view>:<capability>:<label> is unverified` on every round, the repair loop has nothing
// to repair because the product is correct, and the run ends on a page that works.
//
// Two of them came out of one delivered ToC coffee product, and they are two different
// halves of the same disagreement -- the audit that *names* commands and the probes that
// *press* them were not looking at the same controls.

// --- half one: the probe pressed a control the report does not name ----------------
//
// A Calendar draws two ways to edit. The day cell carries a pencil icon inside the
// record's own `[data-record-id]` wrapper, and the agenda row under the grid carries a
// named `编辑` outside it. The report names the second, because a control inside a record
// is that record's own affordance rather than something the product does.
//
// The update probe took `UPDATE_ENTRY_SELECTOR` in DOM order and pressed the first. Its
// accessible name lives only in `aria-label`, so the receipt read empty and nothing was
// recorded either way -- no verification and no failure. `visit-processing:update:编辑`
// stayed unverified for the life of the product while a probe was pressing an edit button
// on that exact page every round.
const CALENDAR_ENTRIES = [
  ...Array.from({ length: 12 }, () => ({ reportable: false, label: '编辑SV-0001' })),
  ...Array.from({ length: 12 }, () => ({ reportable: true, label: '编辑' })),
];

test('the update probe presses the entry the report would name', () => {
  assert.equal(preferredEntryIndex(CALENDAR_ENTRIES), 12);
});

// The fallback, and the reason it is a fallback rather than a skip. On a table every edit
// button sits in its row and so is unreportable by the same rule -- correctly -- and the
// probe still has to press one of them. This case is byte-identical to the `.first()` it
// replaced.
test('a surface whose entries are all record-scoped still gets its first one pressed', () => {
  assert.equal(preferredEntryIndex(Array.from({ length: 4 }, () => ({ reportable: false, label: '编辑' }))), 0);
  assert.equal(preferredEntryIndex([]), 0);
  assert.equal(preferredEntryIndex(undefined), 0);
  // A reportable control with no name at all is not something the report can name either.
  assert.equal(preferredEntryIndex([{ reportable: true, label: '' }, { reportable: true, label: '编辑' }]), 1);
});

// The exclusions are one list now, passed into the audit's `evaluate` instead of spelled
// inside it, so the probes that press controls can ask the question the report asks rather
// than a similar one. That divergence is what the blocker above was made of.
test('the report and the probes read one list of exclusions', () => {
  for (const marker of [
    'data-record-id',
    'data-result-selector-option',
    'data-view-target',
    'data-navigation-toggle',
    'data-business-utility',
  ]) {
    assert.match(UNREPORTED_COMMAND_ANCESTOR_SELECTOR, new RegExp(`\\[${marker}\\]`, 'u'));
  }
  assert.match(
    collector,
    /!item\.closest\(unreportedAncestor\)/u,
    'the navigation audit takes the list as an argument',
  );
  assert.match(
    collector,
    /\}, UNREPORTED_COMMAND_ANCESTOR_SELECTOR\);/u,
    'and it is that constant that is passed in',
  );
  assert.match(
    collector,
    /const updateEntry = updateEntries\.nth\(preferredEntryIndex\(/u,
    'and the update probe chooses its entry with it',
  );
});

// The hole underneath it. An icon-only control has no text, so the identity read returned
// nothing: the probe pressed a button, the form opened, and the pass wrote neither a
// receipt nor a finding. A defect with no name survives a whole run.
test('an icon-only control still yields an identity', () => {
  assert.deepEqual(
    businessActionControlLabels({ businessLabel: null, text: '', accessibleLabel: '编辑SV-0001' }),
    ['编辑SV-0001'],
  );
  assert.deepEqual(
    businessActionTargetsFromControl({
      text: '',
      accessibleLabel: '编辑SV-0001',
      capability: 'update',
      viewId: 'visit-processing',
    }),
    ['visit-processing:update:编辑SV-0001'],
  );
});

// And it cannot displace a name that was already there. Every receipt this already wrote is
// written identically -- the accessible name is a floor, not a preference, because a
// control whose text and `aria-label` differ is named to the reader by its text.
test('the accessible name never outranks the label a control already had', () => {
  assert.deepEqual(
    businessActionControlLabels({ businessLabel: '', text: '编辑', accessibleLabel: '编辑 · 咖啡豆1号' }),
    ['编辑'],
  );
  assert.deepEqual(
    businessActionControlLabels({ businessLabel: '新建', text: '新建 · 烘焙批次', accessibleLabel: 'x' }),
    ['新建'],
  );
  assert.deepEqual(businessActionControlLabels({ businessLabel: null, text: null }), []);
});

// --- half two: a command no probe was ever going to reach --------------------------
//
// `mutationViews` is derived from the contract's model of a page: one View, one entity,
// that entity's declared actions. A detail page over `CoffeeBean` that renders the roast
// batches belonging to that bean draws `新建 · 烘焙批次` -- a create for a *second*
// entity. The View declares no actions of its own, so it never enters `mutationViews` at
// all, and the only audit that can clear a create target never visits it.
test('a View outside the mutation model claims nothing', () => {
  const mutationViews = [
    { viewId: 'roast-board', create: true, update: true },
    { viewId: 'order-processing', create: false, update: true },
  ];
  assert.deepEqual(claimedMutationCapabilities(mutationViews, 'bean-detail'), []);
  assert.deepEqual(claimedMutationCapabilities(mutationViews, 'roast-board'), ['create', 'update']);
  assert.deepEqual(claimedMutationCapabilities(mutationViews, 'order-processing'), ['update']);
  assert.deepEqual(claimedMutationCapabilities(undefined, 'bean-detail'), []);
});

// What the navigation loop then does with that, and the three things it must not do.
test('the unclaimed-command probe opens forms and nothing else', () => {
  const probe = /async function inspectUnclaimedFormCommands\([\s\S]*?\n\}\n/u.exec(collector)?.[0] ?? '';
  assert.notEqual(probe, '', 'the probe is one readable block');

  // Never a control that could write. `record-form-dialog` marks its own submit
  // `data-business-action={mode}`, so an open create form offers a control matching every
  // other test here that posts to the server when pressed.
  assert.match(probe, /getAttribute\('type'\) !== 'submit'/u);
  assert.match(probe, /!element\.closest\('form, \[data-view="EntityForm"\]'\)/u);
  // Never a capability another audit already promised to press.
  assert.match(probe, /!options\.claimed\.includes\(capability\)/u);
  assert.match(probe, /capability === 'create' \|\| capability === 'update'/u);
  // Never a control the report would not name in the first place.
  assert.match(probe, /!element\.closest\(options\.unreportedAncestor\)/u);
  // Every visible target is exercised, and each visit puts the page back. A fixed cap
  // would leave later real commands permanently unverified.
  assert.doesNotMatch(probe, /UNCLAIMED_FORM_COMMAND_LIMIT|pressed\.size\s*>?=/u);
  assert.match(probe, /page\.keyboard\.press\('Escape'\)/u);
  assert.match(probe, /if \(page\.url\(\) !== before\)/u);
  // Fails open: a command that opens no form records no receipt and pushes no failure of
  // its own, because `unverifiedBusinessActionTargets` already names that exact control
  // and words it better. This probe can only add receipts, which is what makes it safe to
  // run against every product in the corpus.
  assert.doesNotMatch(probe, /failures\.push/u);
});

test('the navigation loop runs it last and carries its receipts out', () => {
  assert.match(
    collector,
    /const unclaimedAudit = await inspectUnclaimedFormCommands\(/u,
    'the loop calls it',
  );
  const loop = collector.slice(collector.indexOf('const transitionAudit = await inspectStateTransitionControls('));
  assert.ok(
    loop.indexOf('inspectUnclaimedFormCommands') < loop.indexOf('} catch (error) {'),
    'after the transition audit and inside the destination block -- it is the only step here that opens something',
  );
  for (const carried of [
    'verifiedBusinessActionLabels.push(...unclaimedAudit.verifiedBusinessActionLabels);',
    'verifiedBusinessActionTargets.push(...unclaimedAudit.verifiedBusinessActionTargets);',
    'primaryTaskFlows.push(...unclaimedAudit.primaryTaskFlows);',
  ]) {
    assert.ok(collector.includes(carried), carried);
  }
  assert.match(
    collector,
    /primaryTaskFlows\.push\(\.\.\.\(navigationAudit\.primaryTaskFlows \?\? \[\]\)\);/u,
    'and the pass collects them beside the mutation audit\'s',
  );
});

// The receipt itself is the same shape the mutation audit writes for a form it opened and
// did not submit, and it is keyed to the target the report holds the product to.
test('the receipt clears the exact target the report named', () => {
  const target = businessActionTargetKey({
    viewId: 'bean-detail',
    capability: 'create',
    label: '新建 · 烘焙批次',
  });
  assert.equal(target, 'bean-detail:create:新建 · 烘焙批次');
  assert.deepEqual(
    businessActionTargetsFromControl({
      text: '新建 · 烘焙批次',
      capability: 'create',
      viewId: 'bean-detail',
    }),
    [target],
  );
});
