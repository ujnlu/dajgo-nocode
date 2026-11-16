import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { appearanceKnobShapes } from '../packages/shared/scripts/binding-shapes.mjs';

const COMPONENTS_ROOT = new URL('../packages/shared/BusinessComponents/', import.meta.url);
const SHARED_CARD = new URL('core/shared/batchB.tsx', COMPONENTS_ROOT);

// 图2, traced to its source. A memorial for grieving families rendered
// Nome / Nascimento / Falecimento / Jazigo / Situação as five label-value rows -- not
// because a batch designed it that way, but because the View declared five columns,
// declaredFieldsBinding passed them to the card as `declared`, and the shared card that
// 35 core components extend printed every one as a <dt>/<dd> pair with no way to ask
// for anything else. The appearance knobs could restyle that list; nothing could
// replace it. Whether a surface prints the record's columns is a decision, so it is
// now declarable.

test('the shared card takes a facts presentation and defaults to the list it always rendered', async () => {
  const source = await readFile(SHARED_CARD, 'utf8');

  assert.match(source, /const factsPresentation = appearance\?\.factsPresentation \?\? "list";/u);
  assert.match(
    source,
    /declaredFacts\.length === 0 \|\| factsPresentation === "none" \? null :/u,
    'the default has to stay the list, or every operational app changes shape silently',
  );
});

// The markers are the contract, not the layout. Browser QA fails a View that
// "did not render declared field <name>" and again if it is not bound to a value, so
// list and inline both have to keep carrying them.
test('the markers survive every presentation that renders', async () => {
  const source = await readFile(SHARED_CARD, 'utf8');
  const factsBlock = /data-region="declared-fields"[\s\S]*?<\/dl>/u.exec(source)?.[0] ?? '';

  assert.match(factsBlock, /data-field-name=\{fact\.name\}/u);
  assert.match(factsBlock, /data-field-value=\{fact\.value\}/u);
  assert.match(factsBlock, /data-facts-presentation=\{factsPresentation\}/u);
  assert.match(
    factsBlock,
    /factsPresentation === "inline"[\s\S]*?flex flex-wrap/u,
    'inline compacts the same rows; it does not drop them',
  );
});

// One edit to the contract publishes to all 35 cards, because appearanceShape is read
// off BusinessAppearance rather than transcribed per component.
test('the knob reaches every component card through the contract, not a transcription', async () => {
  const knobs = await appearanceKnobShapes(new URL('.', COMPONENTS_ROOT).pathname);

  assert.deepEqual(knobs.factsPresentation, {
    optional: true,
    type: '"list" | "inline" | "none"',
  });
  assert.ok(
    !Object.hasOwn(knobs, 'variant') && !Object.hasOwn(knobs, 'classNames'),
    'those two stay per component; the rest are published once',
  );
});

// A closed set is only usable if a batch can read the values. An expansion over
// SHAPE_MAX_CHARS collapses back to an opaque type, which is how `radius: "soft"` got
// written against the theme's vocabulary instead of this one.
test('the published union stays inside the shape budget', async () => {
  const knobs = await appearanceKnobShapes(new URL('.', COMPONENTS_ROOT).pathname);

  for (const [name, shape] of Object.entries(knobs)) {
    assert.ok(shape.type.length <= 400, `${name} expansion would be dropped as opaque`);
    assert.doesNotMatch(shape.type, /BusinessAppearance</u, `${name} did not expand`);
  }
});

// `none` is not "hide the data". Browser QA still requires every declared field to be
// visible and bound; the knob moves the facts into the surface's own composition, and a
// surface that then renders nothing fails QA exactly as it should.
test('the contract says what none costs, because the gate still applies', async () => {
  const contract = await readFile(new URL('contracts/appearance.ts', COMPONENTS_ROOT), 'utf8');

  assert.match(contract, /readonly factsPresentation\?: "list" \| "inline" \| "none";/u);
  assert.match(contract, /browser QA still requires every declared field to be\s+\*?\s*visible and bound/u);
  assert.match(contract, /it does not drop them/u);
});

// A knob nobody is told about is the same as no knob: the batch that built 图2 could not
// have known this block existed, let alone that it was a choice.
test('the always-read guidance names the knob and what it costs', async () => {
  const guidance = await readFile(
    new URL('../references/interaction-integrity.md', import.meta.url),
    'utf8',
  );

  assert.match(guidance, /`appearance\.factsPresentation`/u);
  assert.match(guidance, /one label\/value row per declared column by default/u);
  assert.match(guidance, /hands those facts to the composition you pass as children/u);
  assert.match(
    guidance,
    /`none` moves the fields, it does not drop them/u,
    'otherwise the knob reads as a way to hide data and the run meets browser QA instead',
  );
});
