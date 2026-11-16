// What the renderer drew last time, so a template change can be told from a product change.
//
// The visual pass already has one recorded artefact — `tests/fixtures/visual-observation-list.json`,
// a real page's observation replayed by the suite — and it is a baseline for the *scorer*:
// change a threshold in `visual-score.mjs` and the fixture says what moved. Nothing was
// recorded for the other half. `visual-probe.mjs` and every file under
// `template-fragment/structures/` decide what the page actually renders, and a change there
// was answered by `tsc` and the static gates alone.
//
// That asymmetry is the whole reason this exists. nocode's per-view files are three-line
// pass-throughs to one shared `ViewRenderer`, which is what makes skipping browser QA per
// product defensible — and it is exactly what makes a renderer regression land in every
// product at once. A per-product pass is optional here; a per-renderer one is not.
//
// A baseline is per-view-per-viewport, and it is a *score plus the dimensions that scored*,
// not a screenshot. Pixels move for reasons nobody should have to adjudicate — a font
// version, a scrollbar, an antialiasing change. A dimension appearing where there was none
// is a fact about the markup.
//
// What this cannot do, said out loud: the reference app exercises the Views it has. A
// renderer change that only affects a Board, a Calendar or an image field is invisible to a
// four-List reference, and the answer is to widen the reference app rather than to trust the
// green. `coverage` in the baseline records which kinds were actually measured.

/** The comparable shape of one judge run: no timings, no paths, no screenshots. */
export function baselineOf(verdict) {
  return {
    schemaVersion: 1,
    score: verdict?.score ?? null,
    byDimension: { ...(verdict?.byDimension ?? {}) },
    coverage: {
      measured: verdict?.coverage?.measured ?? 0,
      expected: verdict?.coverage?.expected ?? 0,
      kinds: [...new Set((verdict?.views ?? []).map(view => view.kind).filter(Boolean))].sort(),
    },
    views: (verdict?.views ?? [])
      .map(view => ({
        key: `${view.viewId}:${view.viewport}`,
        score: view.score ?? null,
        dimensions: [...new Set((view.findings ?? []).map(finding => finding.dimension))].sort(),
      }))
      .sort((left, right) => left.key.localeCompare(right.key)),
  };
}

// A score is noisy at the margin — a row of seed data more or less moves `whitespace` — so a
// drop is reported and only a *large* drop is a regression. A dimension that was not there
// before is a regression at any size: it is a class of defect the renderer did not have.
export const SCORE_TOLERANCE = 5;

/**
 * `{ status, regressions, improvements, unmeasured }` comparing a fresh run to a recorded
 * baseline. `status` is `'ok'`, `'regressed'`, or `'shape-changed'` when the two runs did not
 * measure the same pages — in which case nothing is compared, because a comparison across
 * different page sets is a number with no meaning.
 */
export function compareToBaseline(current, baseline) {
  const now = baselineOf(current);
  const was = baseline ?? null;
  if (!was) return { status: 'no-baseline', regressions: [], improvements: [], unmeasured: [] };
  const wasByKey = new Map((was.views ?? []).map(view => [view.key, view]));
  const nowByKey = new Map(now.views.map(view => [view.key, view]));
  const missing = [...wasByKey.keys()].filter(key => !nowByKey.has(key));
  const added = [...nowByKey.keys()].filter(key => !wasByKey.has(key));
  if (missing.length > 0 || added.length > 0) {
    return {
      status: 'shape-changed',
      regressions: [],
      improvements: [],
      unmeasured: missing,
      added,
      detail: `基线记录了 ${wasByKey.size} 个 页面×视口，本次测了 ${nowByKey.size} 个`
        + `（少 ${missing.length}，多 ${added.length}）。页面集合不同，分数没有可比性——`
        + '要么用同一个参考应用重跑，要么 --record 重记基线。',
    };
  }
  const regressions = [];
  const improvements = [];
  for (const [key, view] of nowByKey) {
    const before = wasByKey.get(key);
    const appeared = view.dimensions.filter(name => !before.dimensions.includes(name));
    const cleared = before.dimensions.filter(name => !view.dimensions.includes(name));
    const delta = (view.score ?? 0) - (before.score ?? 0);
    if (appeared.length > 0) {
      regressions.push({ key, kind: 'new-dimension', dimensions: appeared, score: view.score, was: before.score });
    } else if (delta <= -SCORE_TOLERANCE) {
      regressions.push({ key, kind: 'score-drop', score: view.score, was: before.score, delta });
    }
    if (cleared.length > 0 || delta >= SCORE_TOLERANCE) {
      improvements.push({ key, ...(cleared.length ? { cleared } : {}), ...(delta ? { delta } : {}) });
    }
  }
  return {
    status: regressions.length > 0 ? 'regressed' : 'ok',
    regressions,
    improvements,
    unmeasured: [],
    appScore: { now: now.score, was: was.score },
  };
}
