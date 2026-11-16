// The two defects a delivered app shipped with every gate green, and the pass's own
// hand in the second one.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  hasStructuralDensityAudit,
  inlineCreateFormFailure,
  pinnedCreateFormFailure,
  renderedNonValueFailure,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

test('a rendered non-value fails, however it was produced', () => {
  // The delivered case: /expense/ matched `expenseDate`, and Intl turned a date into ¥NaN.
  const nan = renderedNonValueFailure({ viewId: 'expenses', samples: [{ text: '¥NaN' }] });
  assert.match(nan, /expenses:renders-a-non-value:NaN/u);
  // The message names the rule, not just the symptom: the type is the authority.
  assert.match(nan, /declared `type` from `entityFields\(entity\)`/u);
  assert.match(nan, /expenseDate` matches \/expense\//u);

  for (const text of ['Invalid Date', '[object Object]', 'undefined', '交付日期 NULL']) {
    assert.ok(
      renderedNonValueFailure({ viewId: 'v', samples: [{ text }] }),
      `${text} is not a value a reader should ever see`,
    );
  }

  // Bounded to whole tokens: a product may legitimately say these things.
  for (const text of ['NaNometer 3000', 'undefinedBehaviourLog', '销售额 ¥1,280', '2026-08-03']) {
    assert.equal(renderedNonValueFailure({ viewId: 'v', samples: [{ text }] }), null, text);
  }

  // It reads every sample, not just the first.
  assert.ok(renderedNonValueFailure({
    viewId: 'v',
    samples: [{ text: 'A4打印纸' }, { text: '¥82' }, { text: '¥NaN' }],
  }));
});

test('a create form pinned over its own list fails; a dedicated create page does not', () => {
  const pinned = pinnedCreateFormFailure({
    viewId: 'inventory', hasRecordTable: true, createFormVisibleOnLoad: true, entryControls: 0,
  });
  assert.match(pinned, /inventory:create-form-pinned-over-its-own-list/u);
  // And it points at the placement the other check requires, so the run is not left
  // choosing between two failures.
  assert.match(pinned, /put it in a Dialog, Sheet or Drawer/u);

  // A page whose only job is creating one record.
  assert.equal(pinnedCreateFormFailure({
    viewId: 'new-request', hasRecordTable: false, createFormVisibleOnLoad: true,
  }), null);
  // A list with the form behind its entry control — the shape this check exists to restore.
  assert.equal(pinnedCreateFormFailure({
    viewId: 'expenses', hasRecordTable: true, createFormVisibleOnLoad: false, entryControls: 1,
  }), null);
});

test('a create form that opens inside a list page fails; one that opens over it does not', () => {
  // The reported shape, in the words it was reported in: 新建要弹出组件，非得给我塞到当前
  // 页面里. The entry control is there, the form appears, every gate passes -- and the
  // records the reader came for are pushed down the page by eight blank fields.
  const inline = inlineCreateFormFailure({
    viewId: 'orders', hasRecordTable: true, formInOverlay: false,
  });
  assert.match(inline, /orders:create-form-not-in-an-overlay/u);
  // The message has to name the components that satisfy it, or the fix is a guess.
  assert.match(inline, /`Dialog`\/`DialogContent`, `Sheet`\/`SheetContent` or `Drawer`\/`DrawerContent`/u);
  assert.match(inline, /role="dialog"/u);
  // And that passing does not get harder: the probe is unchanged.
  assert.match(inline, /clicks the entry and waits for a visible form/u);

  // A Dialog, a Sheet, a Drawer -- anything whose content carries role="dialog".
  assert.equal(inlineCreateFormFailure({
    viewId: 'orders', hasRecordTable: true, formInOverlay: true,
  }), null);
  // A page whose only job is creating one record has no list to cover.
  assert.equal(inlineCreateFormFailure({
    viewId: 'new-order', hasRecordTable: false, formInOverlay: false,
  }), null);
});

test('the static gate reports the same defect before a browser opens', async () => {
  const { pageProjectionProblems } = await import('../packages/forge/scripts/page-projection.mjs');
  const view = { id: 'orders', type: 'EntityList', __hasCreate: true, __projectedColumns: [], __mutationFields: [] };
  // The fixtures are fragments about form placement; a list also owes a
  // `data-empty-state` region, which has its own test in `page-projection-gate.test.mjs`.
  const ask = source => pageProjectionProblems({
    view,
    entity: { fields: [] },
    form: null,
    source: `${source}<div data-empty-state>暂无订单</div>`,
    file: 'orders.tsx',
  }).map(problem => problem.check);

  const inline = '<table><tbody /></table>'
    + '<button data-business-action="create">新建</button>'
    + '{showForm ? <EntityForm mode="create" data-mode="create" /> : null}';
  assert.deepEqual(ask(inline), ['create form not in an overlay']);

  // With the overlay, nothing to say. One-directional, like every check in that file:
  // a page that opens a Dialog and puts the form elsewhere is the browser pass's.
  const overlay = '<table><tbody /></table>'
    + '<button data-business-action="create">新建</button>'
    + '<Dialog open={open}><DialogContent><EntityForm mode="create" data-mode="create" /></DialogContent></Dialog>';
  assert.deepEqual(ask(overlay), []);

  // A dedicated create page is not a list View and keeps its form on the route.
  assert.deepEqual(
    pageProjectionProblems({
      view: { ...view, type: 'EntityForm' }, entity: { fields: [] }, form: null, source: inline, file: 'new.tsx',
    }).map(problem => problem.check),
    [],
  );
});

test('the submit is clicked with actionability, and the dialog is settled first', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  // focus()+Enter performs no scroll and no actionability check, which is how a submit
  // below the fold of a 390px dialog reported as "no create request reached /api/trpc".
  assert.match(collector, /await submitControl\.click\(\{ timeout: 4_000 \}\)/u);
  // The fallback survives, for a control a click genuinely cannot reach.
  assert.match(collector, /await page\.keyboard\.press\('Enter'\);/u);
  // The result is looked for against the View, not through a modal still covering it.
  const submitAt = collector.indexOf('await submitControl.click(');
  const dismissAt = collector.indexOf('await dismissOpenDialog(page);');
  const lookAt = collector.indexOf('const created = page.getByText(sentinel');
  assert.ok(submitAt > 0 && dismissAt > submitAt && lookAt > dismissAt);
});

test('the scaffold formats by declared type and never invents a number', async () => {
  const source = await readFile(
    new URL('../packages/forge/templates/web-db-user/client/src/components/structures/record-fields.tsx', import.meta.url),
    'utf8',
  );
  // The invariant: an unparseable value renders as itself.
  assert.match(source, /if \(!Number\.isFinite\(numeric\)\) return String\(value\);/u);
  assert.match(source, /export function recordValueFormatter\(/u);
  // RecordFields itself routes through the type rather than the old bare emptyValue.
  // Matched key by key rather than as one literal line: the call carries a third,
  // conditional `currency` key now (a column whose money is not the product's money), so a
  // single-line pattern was asserting the formatting of the call, not the fact that the
  // declared type is what reaches the formatter.
  assert.match(source, /formatFieldValue\(record\[field\.name\], \{[\s\S]*?type: field\.type,[\s\S]*?emptyValue,/u);
  // And the reason is on the file, so the next author does not rediscover it.
  assert.match(source, /column \*name\*/u);
});

test('a datetime that arrives as a number renders as a date, not as its epoch', async () => {
  // Not a per-product defect: `recordFromRow` returns `createdAt: Number(row.created_at)`
  // and `updatedAt` the same way, so every record in every generated product carries two
  // datetime values that are JavaScript numbers, and an entity declaring its own
  // `createdAt` field has that field overwritten by one on the way out. The formatter
  // parsed `String(value)` first, and `new Date("1787984554114")` is Invalid Date — the
  // string parser takes ISO or RFC 2822 and a bare digit run is neither — so it fell
  // through to the raw-value return. A delivered memorial printed 1787984554114 under a
  // column headed 「日期」.
  const source = await readFile(
    new URL('../packages/forge/templates/web-db-user/client/src/components/structures/record-fields.tsx', import.meta.url),
    'utf8',
  );
  const branch = source.slice(source.indexOf("normalized === 'date'"));
  assert.match(branch, /typeof value === 'number'[\s\S]{0,120}new Date\(value\)/u,
    'a numeric datetime must be read as epoch milliseconds');
  // The number branch has to be chosen *before* the string parse, or it never runs.
  const numeric = branch.indexOf('new Date(value)');
  const stringly = branch.indexOf('new Date(String(value))');
  assert.ok(numeric > -1 && stringly > numeric,
    'String(value) must be the fallback, not the first attempt');
  // And it must not date a bare year to 1970, which is the same rendering lie as ¥NaN.
  assert.match(branch, /Math\.abs\(value\) >= 10000/u);
});

// A screenshot of an Arabic/Chinese-mixed product showed 是/否 was not this file's own
// bug -- ViewNav.tsx's overflow copy was -- but grepping the same class of defect across
// `components/structures` found it written the other way: these three files shipped
// unconditional Chinese regardless of `CONTRACT.locale`, the mirror image of ViewNav's
// unconditional-English fallback. Source-text checks, matching this file's own established
// pattern for asserting on the template rather than executing it (no JSX/TS transform in
// this test runner).
test('boolean fields format by the product\'s own locale, not always Chinese', async () => {
  const source = await readFile(
    new URL('../packages/forge/templates/web-db-user/client/src/components/structures/record-fields.tsx', import.meta.url),
    'utf8',
  );
  assert.match(source, /locale = CONTRACT\.locale \?\? 'zh-CN'/u,
    'the default locale reads the product\'s own contract, not a literal zh-CN');
  // The shape moved on and this assertion did not, which is its own small lesson: it
  // pinned the `zh`-else-English ternary that shipped first, and went red when the branch
  // became the table `structures/copy.ts` prefers -- an improvement, read as a regression.
  // So it now asserts what must stay true rather than how it was written: the words are
  // chosen by the product's own language, both ends of the original defect are covered
  // (Chinese present, English present), and nothing is returned unconditionally.
  const boolean = source.slice(
    source.indexOf("if (typeof value === 'boolean')"),
    source.indexOf("if (typeof value === 'object')"),
  );
  assert.ok(boolean.length > 0, 'the boolean branch must still be findable');
  assert.match(boolean, /String\(locale\)/u,
    'the words must be keyed off the product locale, not a literal');
  assert.match(boolean, /['"]?zh['"]?\s*:\s*\[\s*'是'\s*,\s*'否'\s*\]/u);
  assert.match(boolean, /['"]?en['"]?\s*:\s*\[\s*'Yes'\s*,\s*'No'\s*\]/u);
  // The fallback is English rather than the first key, so an unlisted language is not
  // handed whichever entry happens to sort first.
  assert.match(boolean, /\?\?\s*words\.en/u);
  // The defect itself: a boolean returned as a bare Chinese literal regardless of locale.
  assert.doesNotMatch(boolean, /return\s+value\s*\?\s*'是'/u,
    'a boolean must not be answered with an unconditional Chinese literal');
});

test('a relation picker with no options fills in the product\'s own language', async () => {
  const source = await readFile(
    new URL('../packages/forge/templates/web-db-user/client/src/components/structures/entity-form.tsx', import.meta.url),
    'utf8',
  );
  assert.match(source, /CONTRACT\.locale/u);
  // There used to be one disabled placeholder here, and one string to check: `options
  // required`. An empty relation now resolves to a reason -- the actor *is* the record
  // (bound), the role may not choose one (denied), or the target entity is genuinely
  // empty -- and the two that still render a message each need their own copy. Asserting
  // the old single literal would pass while one of the two new branches shipped
  // unconditional Chinese, which is the bug this test exists to catch, so it checks both.
  assert.match(source, /isChinese\s*\?\s*`当前角色无权选择.*?`\s*:\s*`Your role cannot choose/su,
    'the non-Chinese fallback for a relation the role may not choose');
  assert.match(source, /isChinese\s*\n?\s*\?\s*`还没有可选的.*?`\s*:\s*`No \$\{field\.relationEntity\} records yet/su,
    'the non-Chinese fallback for a relation whose target entity is empty');
});

test('a refused transition names itself in the product\'s own language', async () => {
  const source = await readFile(
    new URL('../packages/forge/templates/web-db-user/client/src/components/structures/lifecycle-stepper.tsx', import.meta.url),
    'utf8',
  );
  assert.match(source, /CONTRACT\.locale/u);
  assert.match(source, /Not permitted for this role/u);
});

// Worse than the three structures fixes above: these two ship unconditional English
// regardless of locale, so even a Chinese product's own error screen and 404 page were
// not in the product's language. Neither file is in `authored-locale.mjs`'s scan scope
// (`NotFound.tsx` is explicitly `TEMPLATE_OWNED`; `ErrorBoundary.tsx` sits under
// `components/`, never walked at all) -- nothing else was ever going to catch it.
test('the error boundary speaks the product\'s own language, not always English', async () => {
  const source = await readFile(
    new URL('../packages/forge/templates/web-db-user/client/src/components/ErrorBoundary.tsx', import.meta.url),
    'utf8',
  );
  assert.match(source, /CONTRACT\.locale/u);
  assert.match(source, /发生了意外错误/u);
  assert.match(source, /重新加载页面/u);
});

test('the 404 page speaks the product\'s own language, not always English', async () => {
  const source = await readFile(
    new URL('../packages/forge/templates/web-db-user/client/src/pages/NotFound.tsx', import.meta.url),
    'utf8',
  );
  assert.match(source, /CONTRACT\.locale/u);
  assert.match(source, /页面未找到/u);
  assert.match(source, /返回首页/u);
});

test('text inside a native disclosure is not reported as a pointer-styled inert control', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  const pointerProbe = collector.slice(
    collector.indexOf('const pointerInertControls'),
    collector.indexOf('const headingElements'),
  );
  assert.match(pointerProbe, /!element\.closest\('summary, label'\)/u,
    'a question span inherits its summary cursor but activates the native disclosure');
});

test('glyph density does not grade calendars, maps, and charts as empty prose pages', async () => {
  assert.equal(hasStructuralDensityAudit({ viewId: 'departures', taskTopology: 'calendar' }), true);
  assert.equal(hasStructuralDensityAudit({ viewId: 'schedule' }, { temporalViews: [{ viewId: 'schedule' }] }), true);
  assert.equal(hasStructuralDensityAudit({ viewId: 'locations' }, { geographicMapViewIds: ['locations'] }), true);
  assert.equal(hasStructuralDensityAudit({ viewId: 'trends' }, { chartViewIds: ['trends'] }), true);
  assert.equal(hasStructuralDensityAudit({ viewId: 'questions' }, {}), false);
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  const collection = collector.slice(
    collector.indexOf('const structurallyMeasuredElsewhere'),
    collector.indexOf('// Desktop only:', collector.indexOf('const structurallyMeasuredElsewhere')),
  );
  assert.match(collection, /hasStructuralDensityAudit\(destination, expectations\)/u);
  assert.match(collection, /if \(!structurallyMeasuredElsewhere\)/u);
});
