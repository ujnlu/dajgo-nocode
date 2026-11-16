// Two measurements borrowed from static-product-ui's quality core (rules 8/9/10/13 and
// rule 15), graded here. Same shape as visual-judge.test.mjs: the captured observation
// stays silent, and each mutation wakes exactly the dimension it belongs to.
//
// The fixture predates both fields, which is the first thing to hold: an observation
// recorded before `access` / `cjkNearVertical` existed must score as it did before.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

import { scoreView, disqualifyingFindings } from '../scripts/lib/visual-score.mjs';
import { probeSource } from '../scripts/lib/visual-probe.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const baseline = JSON.parse(await readFile(path.join(here, 'fixtures/visual-observation-list.json'), 'utf8'));
const VIEW = { viewId: 'appointment-list', viewport: 'desktop', appContext: { viewType: 'EntityList' } };
const clone = () => structuredClone(baseline);
const dimensionsOf = result => [...new Set(result.findings.map(finding => finding.dimension))].sort();
const score = (observation, options = {}) => scoreView(observation, { ...VIEW, ...options });

test('an observation without the two new fields scores exactly as before', () => {
  assert.deepEqual(score(clone()).findings, []);
  assert.deepEqual(score(clone(), { viewport: 'mobile' }).findings, []);
});

test('empty access lists and an empty CJK list say nothing', () => {
  const observation = clone();
  observation.access = { unnamed: [], unreachable: [], deadLinks: [], compositesWithoutTabStop: [] };
  observation.cjkNearVertical = [];
  assert.deepEqual(score(observation).findings, []);
});

const MUTATIONS = [
  {
    name: 'a link that goes nowhere',
    severity: 'major',
    apply: observation => { observation.access = { deadLinks: [{ element: 'a "更多"', href: '#' }] }; },
    expect: ['access'],
  },
  {
    name: 'an icon-only button with no name',
    severity: 'minor',
    apply: observation => { observation.access = { unnamed: [{ element: 'button', tag: 'button', role: null }] }; },
    expect: ['access'],
  },
  {
    name: 'a control at tabindex -1',
    severity: 'minor',
    apply: observation => { observation.access = { unreachable: [{ element: 'div "筛选"', tag: 'div', role: 'button', tabIndex: -1 }] }; },
    expect: ['access'],
  },
  {
    name: 'a tablist nothing can tab into',
    severity: 'minor',
    apply: observation => { observation.access = { compositesWithoutTabStop: [{ element: 'div', role: 'tablist', items: 3 }] }; },
    expect: ['access'],
  },
  {
    name: 'a CJK column stacked two glyphs per line',
    severity: 'major',
    apply: observation => {
      observation.cjkNearVertical = [{ element: 'td', field: 'status', width: 38, lines: 4, glyphs: 6, sample: '待处理中的订单' }];
    },
    expect: ['legibility'],
  },
];

for (const mutation of MUTATIONS) {
  test(`mutation: ${mutation.name} → ${mutation.expect.join('+')} (${mutation.severity})`, () => {
    const observation = clone();
    mutation.apply(observation);
    const result = score(observation);
    assert.deepEqual(dimensionsOf(result), mutation.expect,
      `woke ${dimensionsOf(result).join(', ')} — only ${mutation.expect.join(', ')} may speak`);
    assert.equal(result.findings.length, 1, 'one broken thing is one finding');
    assert.equal(result.findings[0].severity, mutation.severity);
    assert.ok(result.findings[0].fix.length > 20, 'a finding names its fix');
    assert.ok(result.findings[0].evidence.length > 0, 'a finding names the element');
    // Neither dimension may disqualify: the shared renderer is calibrated clean on both,
    // and a hand-authored page failing them is a page to improve, not a product to refuse.
    assert.deepEqual(disqualifyingFindings(result.findings), []);
  });
}

// The probe is a source string; the judge above only ever sees what it returns, so the
// contract between the two halves is asserted on the text — the way the colour test does.
test('the probe records both measurements under the names the judge reads', () => {
  const source = probeSource();
  for (const key of ['access,', 'cjkNearVertical,', 'unnamed', 'unreachable', 'deadLinks', 'compositesWithoutTabStop']) {
    assert.ok(source.includes(key), `probe no longer returns ${key}`);
  }
  // Rule 15's three thresholds, verbatim from the source it was borrowed from.
  assert.ok(source.includes('fontSize * 3.2'), 'the 3.2em width floor');
  assert.ok(source.includes('lines < 3'), 'the three-line floor');
  assert.ok(source.includes('glyphs / lines > 1.6'), 'the 1.6 glyphs-per-line ceiling');
  // The roving exemption: a menuitem at tabindex -1 is the pattern, not the defect.
  assert.ok(source.includes("'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab'"), 'roving roles exempt');
});
