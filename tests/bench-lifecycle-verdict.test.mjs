// What a lifecycle flow is allowed to call a pass, and how it waits before deciding.
//
// Both halves were false-green machinery rather than checks.
//
//   * `moved` was `observed.length > 0 && stuck.length === 0` -- *some* watched column
//     was legible and none of the legible ones was unchanged. A command bound to two
//     `set_state` steps writes two columns, and a surface rendering one of them passed
//     the flow while the other was never read on either side of the click. The receipt
//     carried `unverifiedFields`, and the summary counts `status`, not the receipt.
//   * the click was followed by a flat `waitForTimeout(1400)` and then a `page.off`
//     that a thrown click skipped entirely -- so a slow mutation was read before it
//     landed, and a timed-out click leaked its response listener into the next flow,
//     which then reported refusals for a command it never pressed.
//
// The verdict is a pure function now, so the first half is tested as the claim it makes
// rather than through a browser. The second half is a control-flow property of a
// function that needs a page, so it is asserted against the source that implements it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { lifecycleVerdict } from '../bench/flows.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FLOWS = readFileSync(path.join(REPO, 'bench/flows.mjs'), 'utf8');

test('a column the surface never echoed is not a column that moved', () => {
  // The exact shape that passed: `fulfilment` moved and is legible, `billing` is a
  // second `set_state` on the same command and renders nowhere.
  const partial = lifecycleVerdict({
    watched: ['fulfilment', 'billing'],
    before: { fulfilment: 'Packing', billing: null },
    after: { fulfilment: 'Shipped', billing: null },
  });
  assert.equal(partial.status, 'fail',
    'half a command confirmed is not a command confirmed');
  assert.deepEqual(partial.unverified, ['billing']);
  assert.match(partial.why, /billing is not echoed on this surface/u);
  // And the reason has to survive alongside a real stuck column rather than replacing it.
  const both = lifecycleVerdict({
    watched: ['fulfilment', 'billing', 'approval'],
    before: { fulfilment: 'Packing', billing: 'Unbilled', approval: null },
    after: { fulfilment: 'Shipped', billing: 'Unbilled', approval: null },
  });
  assert.equal(both.status, 'fail');
  assert.match(both.why, /billing still reads "Unbilled"/u);
  assert.match(both.why, /approval is not echoed/u);
});

test('a fully confirmed move is still a pass', () => {
  // The fix must not turn the working case red: every watched column legible, every one
  // of them different after the click.
  const clean = lifecycleVerdict({
    watched: ['fulfilment', 'billing'],
    before: { fulfilment: 'Packing', billing: 'Unbilled' },
    after: { fulfilment: 'Shipped', billing: 'Invoiced' },
  });
  assert.equal(clean.status, 'pass');
  assert.deepEqual(clean.unverified, []);
  assert.equal(clean.why, null);
  // A column readable on only one side of the click is still observed -- a state that
  // appears where nothing rendered before is a move, not an unverifiable field.
  const appeared = lifecycleVerdict({
    watched: ['fulfilment'],
    before: { fulfilment: null },
    after: { fulfilment: 'Shipped' },
  });
  assert.equal(appeared.status, 'pass');
});

test('nothing echoed at all keeps failing, and keeps saying why', () => {
  const blind = lifecycleVerdict({
    watched: ['fulfilment'],
    before: { fulfilment: null },
    after: { fulfilment: null },
  });
  assert.equal(blind.status, 'fail');
  assert.match(blind.why, /not echoed on this surface/u);
});

test('a refusal outranks the state reading, and no lifecycle is n/a', () => {
  const refused = lifecycleVerdict({
    watched: ['fulfilment'],
    before: { fulfilment: 'Packing' },
    after: { fulfilment: 'Shipped' },
    refusals: ['400 /api/trpc/manusDomain.action'],
  });
  assert.equal(refused.status, 'fail',
    'a command the server refused is broken even when some other write moved the column');
  const none = lifecycleVerdict({ watched: [], before: {}, after: {} });
  assert.equal(none.status, 'n/a');
  assert.match(none.why, /no state field/u);
});

test('a click that never happened is a failure, not a stuck column', () => {
  // The old code caught nothing: a thrown click aborted the flow mid-way. Reporting it
  // as `fulfilment still reads "Packing"` would blame the product for a driver problem.
  const broken = lifecycleVerdict({
    watched: ['fulfilment'],
    before: { fulfilment: 'Packing' },
    after: { fulfilment: 'Packing' },
    error: 'locator.click: Timeout 8000ms exceeded',
  });
  assert.equal(broken.status, 'fail');
  assert.match(broken.why, /could not be clicked: locator\.click/u);
});

test('the flow awaits the mutation and always detaches its listener', () => {
  // Control flow, so this is read off the implementation. The three properties that
  // failed: the wait was a constant, the response listener had no `finally`, and the
  // subscription was created after the click that could resolve before it existed.
  const flow = FLOWS.slice(FLOWS.indexOf('async function lifecycleFlow('),
    FLOWS.indexOf('async function relationFlow('));
  assert.doesNotMatch(flow, /waitForTimeout\(1400\)/u,
    'the flat 1400ms guess is what read slow mutations too early');
  assert.match(flow, /waitForResponse\(response => MUTATION_CALL\.test\(response\.url\(\)\)/u,
    'the receipt is the mutation response itself');
  assert.ok(flow.indexOf('waitForResponse(') < flow.indexOf(".first().click("),
    'subscribed before the click, or a fast mutation resolves before anything is listening');
  assert.match(flow, /\} finally \{\s*page\.off\('response', onResponse\);\s*\}/u,
    'a click that throws must still detach the listener, or the next flow inherits it');
  // And one spelling of the procedure set, shared by the refusal check and the receipt.
  assert.equal((FLOWS.match(/manusDomain\\\.\(action\|transition\|update\)/gu) ?? []).length, 1,
    'two spellings of the mutation set is two chances for them to disagree');
});

test('the browser walk never chooses a disabled lifecycle explanation as its command', () => {
  const flow = FLOWS.slice(FLOWS.indexOf('async function lifecycleFlow('),
    FLOWS.indexOf('async function relationFlow('));
  assert.match(flow, /el\.matches\(':disabled'\)/u);
  assert.match(flow, /el\.getAttribute\('aria-disabled'\) === 'true'/u);
});
