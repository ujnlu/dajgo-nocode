import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// `text-overflow: ellipsis` is the single-line spelling of "shortened, and the browser
// says so". The multi-line one is `-webkit-line-clamp`, which draws the same ellipsis —
// and the probe read only the first, so every deliberately clamped paragraph was
// collected as `ellipsis: false` and scored `clipping/major`, once per viewport.
//
// This renderer clamps on purpose: `toc-landing-view.tsx` carries three `line-clamp-2` /
// `line-clamp-3` blurbs and `record-cards.tsx` more, so the false positive fired on every
// product whose copy is longer than its clamp — which is every product with copy. Measured
// on a delivered brand site: three `clipping/major` at tablet/mobile/compactMobile, all
// three on the landing blurb, `judge --url` 95; with the predicate widened, the same page
// scored 100 with no findings and nothing new appeared.
//
// The fix it printed made it worse than a no-op: "let the control size to its text"
// asks the author to delete the clamp, which is the design decision.
test('the clipping probe counts -webkit-line-clamp as an ellipsis', async () => {
  const source = await readFile(path.join(ROOT, 'scripts/lib/visual-probe.mjs'), 'utf8');
  const at = source.indexOf('ellipsis:');
  assert.ok(at > 0, 'the clipping probe no longer records an ellipsis flag');
  const predicate = source.slice(at, source.indexOf('\n', source.indexOf('> 0', at)));
  assert.match(predicate, /textOverflow === 'ellipsis'/u,
    'the single-line spelling is no longer recognised');
  assert.match(predicate, /webkitLineClamp|-webkit-line-clamp/u,
    'the multi-line spelling is not recognised, so every clamped paragraph is a hard clip');
});

// A real hard clip has neither property, and must still report: the widening above is
// only allowed to buy back the clamped case.
test('a hard clip with no ellipsis of either kind still reports', async () => {
  const { scoreView } = await import('../scripts/lib/visual-score.mjs');
  const hard = {
    element: 'button "提交"', axis: 'x', scroll: 200, client: 120, ellipsis: false,
  };
  const clamped = { ...hard, element: 'p "很长的一段介绍"', ellipsis: true };

  const at = { viewId: 'songs', viewport: 'mobile' };
  const withHard = scoreView({ clipped: [hard] }, at);
  const withClamped = scoreView({ clipped: [clamped] }, at);
  const names = report => (report.findings ?? []).map(f => f.dimension);
  assert.ok(names(withHard).includes('clipping'),
    'a genuinely clipped label no longer reports');
  assert.ok(!names(withClamped).includes('clipping'),
    'a clamped paragraph is still scored as a hard clip');
});
