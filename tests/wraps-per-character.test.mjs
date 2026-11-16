import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const COLLECTOR = new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url);

// A delivered restaurant front-end rendered its role switcher's options as a static list
// down the right edge of every page, one character per line: 管 / 理 / 员. Reported as
// 样式真难看. `inspectWorkspaceLayout` has tested exactly this pathology since it was
// written and could not see it twice over — it runs inside `[data-view-id]` and the
// switcher is in the app shell, and it only inspects `h2, h3, h4, th, dt`.
test('per-character wrapping is checked on the whole page, not only inside a view', async () => {
  const source = await readFile(COLLECTOR, 'utf8');

  // The view-scoped check is still there and still scoped: this is an addition, not a move.
  assert.match(source, /verticalizedTextBlockCount/u);
  assert.match(source, /business-content-wraps-per-character/u);

  // And the page-level one runs over the document, in the audit that already sees the shell.
  const pageLevel = source.slice(
    source.indexOf('const controlLayoutFailures = [];'),
    source.indexOf(':input-prefix-overlap'),
  );
  assert.match(pageLevel, /document\.querySelectorAll\('body \*'\)/u, 'the shell is in scope');
  assert.match(pageLevel, /:wraps-per-character/u);
  // Leaf elements only — a wrapper inherits its child's shape and would double-report.
  assert.match(pageLevel, /candidate\.children\.length > 0\) continue/u);
  // Deliberate vertical text is a decision and says so in CSS.
  assert.match(pageLevel, /writingMode/u);
  // The same thresholds the view-scoped check uses, so one pathology has one definition.
  assert.match(pageLevel, /text\.length < 2/u);
  assert.match(pageLevel, /rect\.width >= 112/u);
  assert.match(pageLevel, /rect\.height \/ lineHeight < 3/u);
  // And it reports through `describe`, so the finding carries its `data-loc`.
  assert.match(pageLevel, /describe\(candidate\)/u);
});

// It is a blocker, not a note: the whole point is that this shipped.
test('a control layout failure fails the viewport', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  assert.match(source, /\|\| viewport\.controlLayoutFailures\.length > 0/u);
});

// The floor used to be four characters, which is longer than 管理员 -- this very file's
// own recorded incident, three characters once whitespace is stripped -- and a second,
// separately traced case never reached it either: `ViewNav`'s own overflow toggle reads
// "更多1" at a single-digit hidden count (three characters stripped), which is the common
// shape once a navigation is even one entry past `LARGE_NAVIGATION`. A generated Turkish
// dealer-management app shipped this exact button wrapped 更 / 1 / 多 across three lines,
// unreadable, and both checks -- the view-scoped one and the page-wide one -- let it
// through because three is less than four. Below two characters wrapping cannot mean
// anything (there is no second line to put a character on); the width and line-count
// checks are what actually decide above that, so the floor belongs at two, not four.
test('a three-character control label is not exempt from either check', async () => {
  const source = await readFile(COLLECTOR, 'utf8');

  const viewScoped = source.slice(
    source.indexOf('const verticalizedTextBlockCount ='),
    source.indexOf('const collapsedGridChildCount ='),
  );
  assert.match(viewScoped, /text\.length < 2/u, 'the view-scoped check no longer excludes 管理员-length text');

  const pageLevel = source.slice(
    source.indexOf('const controlLayoutFailures = [];'),
    source.indexOf(':input-prefix-overlap'),
  );
  assert.match(pageLevel, /text\.length < 2/u, 'nor does the page-wide check exclude 更多1-length text');
});
