// What the renderer drew last time, so a template change can be told from a product change.
//
// nocode's per-view files are three-line pass-throughs to one shared `ViewRenderer`. That is
// what makes skipping browser QA per product defensible — and exactly what makes a renderer
// regression land in every product at once. The visual pass already records one artefact,
// `tests/fixtures/visual-observation-list.json`, and it is a baseline for the *scorer*: it
// replays a recorded observation so a threshold change is a unit test. Nothing was recorded
// for the half that decides what the page renders.
//
// The gap is not hypothetical. Measured on the reference app while this was being written:
// `<caption className="sr-only">` — correct markup, added because a delivered review recorded
// 「套餐表缺少 caption 或可访问名称」 — satisfies the clipping probe exactly (`overflow:hidden`
// plus a wider scroll width, because `sr-only` is a 1px box). The judge reported 12 clipping
// findings on a four-page product, 12 of 12 false, on every nocode product there will ever
// be. Removing that guard again is the regression this file's comparison was tested against:
// 12 `new-dimension` entries, app score 86 → 76, exit 1.
//
// Two design decisions worth stating because both were tempting the other way:
//
//   A score is compared with a tolerance and a *dimension* is not. Scores move for reasons
//   nobody should adjudicate — one seed row more or less moves `whitespace`. A dimension
//   appearing where there was none is a class of defect the renderer did not have before.
//
//   Only `ok` exits zero. A run that could not compare — no baseline on disk, or a different
//   set of pages than the one recorded — has not passed, and reporting it as a pass is the
//   same false green as a browser pass returning `ok` with an empty result list. This was
//   found by running the gate with the wrong `--viewports` and watching it exit 0.

import assert from 'node:assert/strict';
import test from 'node:test';
import { SCORE_TOLERANCE, baselineOf, compareToBaseline } from '../scripts/lib/renderer-baseline.mjs';

const verdict = (views, score = null) => ({
  score,
  byDimension: {},
  coverage: { measured: views.length, expected: views.length },
  views: views.map(([viewId, viewport, viewScore, dimensions = []]) => ({
    viewId, viewport, score: viewScore,
    findings: dimensions.map(dimension => ({ dimension })),
  })),
});

const ONE = [['barber-list', 'desktop', 90]];

test('a baseline is a score and the dimensions that scored, and nothing that moves on its own', () => {
  const recorded = baselineOf({
    ...verdict([['a', 'desktop', 90, ['whitespace', 'whitespace']]], 86),
    timings: { totalMs: 11061 },
    reportPath: '/tmp/somewhere.json',
  });
  assert.deepEqual(recorded.views, [{ key: 'a:desktop', score: 90, dimensions: ['whitespace'] }]);
  // Timings and paths are not comparable facts about a renderer.
  assert.equal(recorded.timings, undefined);
  assert.equal(recorded.reportPath, undefined);
});

test('a dimension that was not there before is a regression at any size', () => {
  const before = baselineOf(verdict(ONE));
  // Same score, new dimension — the shape the sr-only guard's removal produced.
  const after = compareToBaseline(verdict([['barber-list', 'desktop', 90, ['clipping']]]), before);
  assert.equal(after.status, 'regressed');
  assert.equal(after.regressions[0].kind, 'new-dimension');
  assert.deepEqual(after.regressions[0].dimensions, ['clipping']);
});

test('a score moves within tolerance without being a regression, and past it with', () => {
  const before = baselineOf(verdict(ONE));
  const within = compareToBaseline(verdict([['barber-list', 'desktop', 90 - (SCORE_TOLERANCE - 1)]]), before);
  assert.equal(within.status, 'ok', '一行种子数据的抖动不该报回归');
  const past = compareToBaseline(verdict([['barber-list', 'desktop', 90 - SCORE_TOLERANCE]]), before);
  assert.equal(past.status, 'regressed');
  assert.equal(past.regressions[0].kind, 'score-drop');
});

test('a clearing counts as an improvement, not as silence', () => {
  const before = baselineOf(verdict([['barber-list', 'desktop', 80, ['clipping']]]));
  const after = compareToBaseline(verdict([['barber-list', 'desktop', 90]]), before);
  assert.equal(after.status, 'ok');
  assert.deepEqual(after.improvements[0].cleared, ['clipping']);
});

test('two runs over different page sets are not compared at all', () => {
  const before = baselineOf(verdict([['a', 'desktop', 90], ['a', 'tablet', 90]]));
  const after = compareToBaseline(verdict([['a', 'desktop', 90]]), before);
  // Not `ok`: the tablet page was not measured, and calling that a pass is the false green
  // this whole comparison exists to avoid.
  assert.equal(after.status, 'shape-changed');
  assert.deepEqual(after.unmeasured, ['a:tablet']);
  assert.deepEqual(after.regressions, []);
});

test('a missing baseline is not a pass', () => {
  assert.equal(compareToBaseline(verdict(ONE), null).status, 'no-baseline');
});
