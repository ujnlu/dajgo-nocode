import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const COLLECTOR = new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url);

// One control, eighteen minutes, one fact per round. Measured on a restaurant front-end:
//
//   61min  missing create entry
//   62min  unexpected create fields:store,mealPeriod
//   65min  create-not-persisted -- no create request reached /api/trpc
//   71min  create-result-not-visible
//   78min  create-not-persisted -- the server accepted the create
//
// Some of that chain is genuinely sequential: with no entry there is no form, and with
// no form there are no fields. Two links were not. `missing` and `unexpected` come off
// one read of one form and were reported `else if`, and the submit probe was withheld
// until the field projection was perfect — so a form with one undeclared extra field
// cost a round to hear about the field and another to hear that the submit never
// reached the server.
test('both field facts are reported from the one read that produced them', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  for (const capability of ['create', 'update']) {
    const missing = `failures.push(\`\${expected.viewId}:missing ${capability} fields:\${missing.join(',')}\`);`;
    const unexpected = `failures.push(\`\${expected.viewId}:unexpected ${capability} fields:\${unexpected.join(',')}\`);`;
    assert.ok(source.includes(missing), `${capability}: missing-field report is gone`);
    assert.ok(source.includes(unexpected), `${capability}: unexpected-field report is gone`);
    // The line before the second report decides whether the two can arrive together.
    const before = source.slice(0, source.indexOf(unexpected));
    const opener = before.slice(before.lastIndexOf('\n', before.length - 2) + 1).trim();
    assert.ok(
      opener.startsWith('if ('),
      `${capability}: the second fact is still behind an else — ${opener.slice(0, 40)}`,
    );
  }
});

// The probe needs a form it can fill, which is what `missing` decides. An undeclared
// extra field does not stop a submit.
test('the submit probe waits for a fillable form, not a perfect one', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  assert.match(source, /if \(missing\.length === 0 && expected\.verifyPersistence\) \{/u);
  assert.doesNotMatch(source, /else if \(expected\.verifyPersistence\)/u);
});

// And the reason it matters twice: the create entry control is only ever recorded as
// verified inside that probe. While the probe was gated off, the same control was
// reported as an unverified business action on every single round — the restaurant run
// carried `restaurant-reserve:create:提交订座申请` through all twelve of them.
test('the entry control is verified inside the probe, so a withheld probe invents a finding', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  const probe = source.slice(
    source.indexOf('if (missing.length === 0 && expected.verifyPersistence) {'),
    source.indexOf('if (expected.update &&'),
  );
  assert.match(probe, /verifiedBusinessActionTargets\.push\(\.\.\.entryTargets\)/u);
  assert.match(probe, /verifiedBusinessActionLabels\.push\(\.\.\.entryLabels\)/u);
});

// A create failure must not cost the update audit: they are separate capabilities on one
// view, and the loop reports both or it is back to one fact per round.
test('the update audit runs whatever the create audit found', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  const createStart = source.indexOf('if (expected.create) {');
  const updateStart = source.indexOf('if (expected.update &&', createStart);
  assert.ok(updateStart > createStart, 'the update branch is gone');
  const between = source.slice(createStart, updateStart);
  assert.doesNotMatch(between, /\n {8}continue;/u, 'a create failure skips the update audit');
});
