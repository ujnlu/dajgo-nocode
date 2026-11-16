import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  mutationControlMode,
  mutationFileAttachment,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

// Two failures from one recorded run, both of them the template failing its own product.

// EntityForm renders a declared image field as <input type="file">, exactly as its brief
// describes. The create audit classified every non-select, non-checkbox control as
// `fill`, and Playwright refuses one: `Input of type "file" cannot be filled`. Any
// product with a declared image field and a create form failed, and nothing the product
// could write would change that.
test('a file input is attached, not filled', () => {
  assert.equal(mutationControlMode({ tagName: 'input', role: '', inputType: 'file' }), 'attach');
  assert.equal(mutationControlMode({ tagName: 'input', role: '', inputType: 'text' }), 'fill');
  assert.equal(mutationControlMode({ tagName: 'input', role: '', inputType: 'checkbox' }), 'check');
  assert.equal(mutationControlMode({ tagName: 'select', role: '', inputType: '' }), 'native-select');
  assert.equal(mutationControlMode({ tagName: 'input', role: 'combobox', inputType: '' }), 'combobox');
});

// EntityForm stores `files?.[0]?.name` as the value, so the attachment has to be a real
// named file or the create carries an empty string for a required field.
test('the attachment is a real named image', () => {
  const attachment = mutationFileAttachment();

  assert.match(attachment.name, /\.png$/u);
  assert.equal(attachment.mimeType, 'image/png');
  assert.ok(attachment.buffer.length > 0, 'an empty buffer is not a file anyone uploaded');
  assert.equal(attachment.buffer.subarray(1, 4).toString('ascii'), 'PNG', 'and it has to be a PNG');
});

test('the fill loop routes attach before it reaches fill', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  const attachAt = collector.indexOf("controlMode === 'attach'");
  const fillAt = collector.indexOf('await control.fill(boundedMutationSentinel(');

  assert.ok(attachAt > 0 && fillAt > 0);
  assert.ok(attachAt < fillAt, 'a file control must be routed before the fill fallback');
  assert.match(collector, /await control\.setInputFiles\(mutationFileAttachment\(\)\)/u);
});

// The collector opens a collapsed navigation through data-navigation-toggle="true" and
// nothing else. The requirement that permits collapsing said "collapse behind a control
// that opens" without naming it, so a run built a plain aria-expanded button: every
// destination behind it read as unreachable, and data-navigation-total, rendered inside
// the same drawer, read as absent.
test('the requirement that permits collapsing names the marker that opens it', async () => {
  const workflow = await readFile(
    new URL('../packages/shared/scripts/manus-app-workflow.mjs', import.meta.url),
    'utf8',
  );

  assert.match(workflow, /collapse behind a control carrying data-navigation-toggle/u);
  assert.match(workflow, /through that marker and no other/u);
  assert.doesNotMatch(
    workflow,
    /collapse behind a control that opens,/u,
    'the wording that named no marker is what caused the failure',
  );
});

test('both navigation failures name the marker too', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );

  assert.match(collector, /put data-navigation-toggle="true" on the control that opens it/u);
  assert.match(collector, /no visible element carries data-navigation-total with that number/u);
  assert.match(collector, /A count rendered only inside an open drawer is absent while the drawer is closed/u);
});

// The record-interaction probe held a contradiction. `missing-detail-outcome` gated on
// `after.url === before.url`, so a click that navigated satisfied it. One line above,
// `rewrote-search` compared a positional array of visible search inputs across the same
// boundary -- and the detail page a correct click lands on has no list search box, so the
// array differed and the correct behaviour was reported as having rewritten the search.
// Navigate and fail one; stay and fail the other.
test('a record click that navigates is not a rewritten search', async () => {
  const { rewroteSearch } = await import('../packages/shared/scripts/browser-qa-collector.mjs');

  assert.equal(
    rewroteSearch(
      { url: '/home', searches: [{ key: 'q', value: '' }] },
      { url: '/memorial', searches: [] },
    ),
    false,
    'this is the behaviour the contract asks a record click for',
  );
});

test('writing the record into the search box on the same page still fails', async () => {
  const { rewroteSearch } = await import('../packages/shared/scripts/browser-qa-collector.mjs');

  assert.equal(
    rewroteSearch(
      { url: '/home', searches: [{ key: 'q', value: '' }] },
      { url: '/home', searches: [{ key: 'q', value: 'João Batista' }] },
    ),
    true,
    'filtering the list to the clicked row is the defect this check exists for',
  );
  assert.equal(
    rewroteSearch(
      { url: '/home', searches: [{ key: 'q', value: 'x' }] },
      { url: '/home', searches: [{ key: 'q', value: 'x' }] },
    ),
    false,
  );
});

// Keying by position made an input appearing or disappearing look like a value change.
test('a search input appearing beside the first one is not a value change', async () => {
  const { rewroteSearch } = await import('../packages/shared/scripts/browser-qa-collector.mjs');

  assert.equal(
    rewroteSearch(
      { url: '/home', searches: [{ key: 'q', value: '' }] },
      { url: '/home', searches: [{ key: 'q', value: '' }, { key: 'filter', value: '' }] },
    ),
    false,
  );
});

test('both probes emit the keyed shape the predicate reads', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );

  assert.equal(
    (collector.match(/key: element\.getAttribute\('name'\)/gu) ?? []).length,
    2,
    'the before and after probes must produce the same shape',
  );
  assert.match(collector, /if \(rewroteSearch\(before, after\)\)/u);
  assert.match(collector, /it does not filter the list to itself/u, 'and the failure says what it means');
});
