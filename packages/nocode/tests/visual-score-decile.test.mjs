import assert from 'node:assert/strict';
import test from 'node:test';

import { scoreApp } from '../scripts/lib/visual-score.mjs';

// A page that renders cleanly. Copied from the shape `visual-probe.mjs` records, kept to the
// fields `scoreView` reads, so these tests exercise the real scorer rather than a stub of it.
const clean = () => ({
  outcome: 'rendered',
  viewport: { width: 1440, height: 900 },
  document: { scrollWidth: 1440, clientWidth: 1440 },
  rows: [{ top: 0, bottom: 820, ink: 0.62 }],
  content: { top: 0, bottom: 860, width: 1180 },
  headings: [{ level: 1, text: 'Orders' }, { level: 2, text: 'This week' }],
  actions: [{ text: 'New order', area: 3400, primary: true }],
  text: [{ size: 15, ratio: 8.1, area: 900 }],
  records: 12,
  emptyState: false,
  pageErrors: [],
});

const entry = (viewId, observation, viewport = 'desktop') => ({ viewId, viewport, observation });

// Distinct headings keep `signatureShares` from calling a population of identical pages
// repetitive, which would move every score at once and hide what these tests are measuring.
const distinct = index => {
  const observation = clean();
  observation.headings = [{ level: 1, text: `View ${index}` }, { level: 2, text: `Section ${index}` }];
  return observation;
};

const broken = index => {
  const observation = distinct(index);
  // Four majors on one page: enough to put it well below the population without reaching
  // any `DISQUALIFYING` dimension, which is the case the score has to answer on its own.
  observation.document = { scrollWidth: 1900, clientWidth: 1440 };
  observation.rows = [{ top: 0, bottom: 120, ink: 0.04 }];
  observation.content = { top: 0, bottom: 900, width: 1180 };
  observation.actions = [];
  observation.text = [{ size: 10, ratio: 2.4, area: 900 }];
  return observation;
};

test('the headline is the worst decile and the old mean rides beside it', () => {
  const entries = [
    ...Array.from({ length: 18 }, (unused, index) => entry(`ok-${index}`, distinct(index))),
    entry('bad-a', broken(90)),
    entry('bad-b', broken(91)),
  ];
  const verdict = scoreApp(entries);

  assert.equal(typeof verdict.meanScore, 'number');
  assert.ok(verdict.score < verdict.meanScore,
    `the decile must sit below the mean (score ${verdict.score}, mean ${verdict.meanScore})`);

  // 20 views, so the decile is the two worst — exactly the two broken pages, and the
  // headline is their average rather than a number 18 clean pages voted on.
  const perView = new Map();
  for (const view of verdict.views.filter(view => view.score !== null)) {
    const previous = perView.get(view.viewId);
    if (previous === undefined || view.score < previous) perView.set(view.viewId, view.score);
  }
  const sorted = [...perView.values()].sort((left, right) => left - right);
  assert.equal(verdict.score, Math.round((sorted[0] + sorted[1]) / 2));
});

test('a product whose pages are all fine is not punished by the decile', () => {
  // The decile is not a pessimism knob: with nothing wrong, the worst tenth is as good as
  // the rest and the headline stays where the mean was.
  const entries = Array.from({ length: 12 }, (unused, index) => entry(`ok-${index}`, distinct(index)));
  const verdict = scoreApp(entries);
  assert.equal(verdict.score, verdict.meanScore);
});

test('one view reports that view, never nothing', () => {
  const verdict = scoreApp([entry('only', broken(1))]);
  const [view] = verdict.views;
  assert.equal(verdict.score, view.score);
  assert.equal(verdict.meanScore, view.score);
});

test('weakViews points at the pages, and stays out of the door', () => {
  const entries = [
    ...Array.from({ length: 9 }, (unused, index) => entry(`ok-${index}`, distinct(index))),
    entry('bad', broken(50)),
  ];
  const verdict = scoreApp(entries);

  // Calibration, pinned so a later change has to re-measure rather than re-guess: on the 40
  // delivered runs this population stands in for, every observed `blocker` was `fill` — a
  // dimension `DISQUALIFYING` deliberately excludes — and `major >= 5` fired on 23 of them.
  // Neither is a door. `weakViews` is a pointer, so it must never reach `disqualifying`.
  assert.ok(Array.isArray(verdict.weakViews));
  for (const item of verdict.weakViews) {
    assert.ok(item.score < 70, 'weakViews only carries pages below the reporting threshold');
    assert.ok(!verdict.disqualifying.some(row => row.viewId === item.viewId
      && row.dimension === 'weakView'), 'weakViews must not open a door of its own');
  }
});

test('an unmeasured page changes neither number', () => {
  const loading = distinct(3);
  loading.busy = true;
  const entries = [entry('ok', distinct(1)), entry('loading', loading)];
  const verdict = scoreApp(entries);
  const measured = verdict.views.find(view => view.viewId === 'ok');
  assert.equal(verdict.score, measured.score);
  assert.equal(verdict.meanScore, measured.score);
  assert.equal(verdict.measured, 1);
});
