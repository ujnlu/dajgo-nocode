import assert from 'node:assert/strict';
import test from 'node:test';

// A record with no photo -- or one whose declared URL 404s at runtime -- renders a
// generative visual seeded from its own id instead of a blank/flat placeholder. The
// seed has to be reproducible across renders and rebuilds (no Math.random/Date.now) or
// a browser QA screenshot diff would flag its own fallback as a regression.

const COMPONENTS = new URL('../packages/shared/BusinessComponents/', import.meta.url);
const RECORD_VISUAL = new URL('core/shared/recordVisual.ts', COMPONENTS);
const recordVisual = await import(RECORD_VISUAL.href);

const CHART_TOKENS = new Set([
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
]);

test('the same record id always seeds the same visual', () => {
  const first = recordVisual.recordVisualSeed('memorial-1');
  const second = recordVisual.recordVisualSeed('memorial-1');

  assert.deepEqual(first, second);
});

test('every color in the seed is one of the app\'s own five chart tokens', () => {
  for (const id of ['a', 'memorial-1', 'course-42', '', '张三']) {
    const seed = recordVisual.recordVisualSeed(id);
    assert.ok(CHART_TOKENS.has(seed.primary), `${id}: primary ${seed.primary} is not a chart token`);
    assert.ok(CHART_TOKENS.has(seed.secondary), `${id}: secondary ${seed.secondary} is not a chart token`);
  }
});

// A record whose fallback and its own color read identically is one visual doing
// nothing to distinguish two different records.
test('primary and secondary are never the same token', () => {
  for (const id of ['a', 'b', 'c', 'memorial-1', 'memorial-2', 'memorial-3', 'course-1']) {
    const seed = recordVisual.recordVisualSeed(id);
    assert.notEqual(seed.primary, seed.secondary, `id ${id} produced matching colors`);
  }
});

test('different records usually look different', () => {
  const ids = Array.from({ length: 20 }, (_, index) => `record-${index}`);
  const pairs = new Set(ids.map(id => {
    const seed = recordVisual.recordVisualSeed(id);
    return `${seed.primary}:${seed.secondary}:${seed.angle}`;
  }));

  // Twenty ids hashing into a handful of colour pairs and a 360-degree angle should
  // produce far more than one distinct visual; a broken hash (e.g. one that ignores its
  // input) would collapse them all to a single value.
  assert.ok(pairs.size > 5, `only ${pairs.size} distinct visuals across 20 ids`);
});

test('the angle and accent geometry stay inside the ranges the SVG expects', () => {
  for (const id of ['a', 'memorial-1', 'course-42']) {
    const seed = recordVisual.recordVisualSeed(id);
    assert.ok(seed.angle >= 0 && seed.angle < 360, `angle ${seed.angle} out of range`);
    assert.ok(seed.accentX >= 20 && seed.accentX < 80, `accentX ${seed.accentX} out of range`);
    assert.ok(seed.accentY >= 20 && seed.accentY < 80, `accentY ${seed.accentY} out of range`);
    assert.ok(seed.accentR >= 16 && seed.accentR < 32, `accentR ${seed.accentR} out of range`);
  }
});

test('a missing id still produces a valid, deterministic seed rather than throwing', () => {
  assert.doesNotThrow(() => recordVisual.recordVisualSeed(undefined));
  assert.deepEqual(recordVisual.recordVisualSeed(undefined), recordVisual.recordVisualSeed(undefined));
});
