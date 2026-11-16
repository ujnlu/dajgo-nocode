import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageGuards, rendersRendererSurface } from '../scripts/capability-coverage.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

// "The generic surface, plus a header of my own" is the most ordinary thing an author
// wants, and it was the one shape this flow punished: a page rendering `<EntityListView>`
// is not `<ViewRenderer>`, so every `projection` finding was reinstated against it —
// `missing empty state`, `missing create entry`, `missing create fields` — all of them
// about markup that very component draws. The repair on offer was to hand-roll what the
// page was already rendering.
const WRAPPED = `export default function View() {
  const view = viewById('role-management');
  return (
    <div>
      <p>角色决定这个人能打开哪些页面。</p>
      <EntityListView view={view} />
    </div>
  );
}`;

test('a surface wrapped in the page’s own markup is still the renderer’s markup', () => {
  assert.equal(rendersRendererSurface(WRAPPED), true);
  assert.equal(pageGuards(WRAPPED).refusesRead, true, 'EntityListView gates its own body');
});

// Position matters for a *gate* and not for "whose markup is this" — but it is still a
// return. An element named in an import, a comment or an uncalled helper renders nothing,
// which is the distinction `rendersThroughRenderer` already paid for once.
test('a surface that is only mentioned renders nothing and counts for nothing', () => {
  const mentioned = [
    "import { EntityListView } from '@/components/structures/entity-list-view';\n"
      + 'export default function View() { return <div />; }',
    'export default function View() { /* was <EntityListView view={view} /> */ return <div />; }',
  ];
  for (const source of mentioned) {
    assert.equal(rendersRendererSurface(source), false);
    assert.equal(pageGuards(source).refusesRead, false);
  }
});

// Read access is per surface and is read off the components rather than assumed.
// `GalleryView`/`AttachmentsView` carry no `ReadGate` of their own and are `EntityListView`
// in another layout, so they inherit it; `FormView` skips it deliberately (a create-only
// submission surface is the ordinary shape of a public form) and `ToCLandingView` has none
// because a landing page is the shop window.
test('only the surfaces that actually gate reads are credited with gating reads', () => {
  const gated = ['EntityListView', 'EntityDetailView', 'BoardView', 'CalendarView',
    'TimelineView', 'ChartView', 'GalleryView', 'AttachmentsView', 'DashboardView'];
  for (const name of gated) {
    const source = `export default function View() { return (<div><${name} view={v} /></div>); }`;
    assert.equal(pageGuards(source).refusesRead, true, name);
    assert.equal(rendersRendererSurface(source), true, name);
  }
  for (const name of ['FormView', 'ToCLandingView']) {
    const source = `export default function View() { return (<div><${name} view={v} /></div>); }`;
    assert.equal(pageGuards(source).refusesRead, false, `${name} deliberately does not gate reads`);
    assert.equal(rendersRendererSurface(source), true, `${name} still draws the renderer's markup`);
  }
});

// The half that must not be folded in with the others. `ViewRenderer` refuses an
// unreachable route before it dispatches; not one of the surfaces does. Folding this into
// the same answer would have skipped such a page in `pageGuardGaps` entirely and waived the
// route gate in silence — the shape of false green this file exists to close.
test('no surface provides route access, and the page still owes it', () => {
  for (const name of ['EntityListView', 'DashboardView', 'FormView']) {
    const source = `export default function View() { return <${name} view={v} />; }`;
    assert.equal(pageGuards(source).refusesRoute, false, name);
  }
});

// The waiver asks the wide question, `pageGuardGaps` the narrow one. One predicate for both
// is how the route gate would go quiet.
test('the waiver and the guard report ask different predicates', async () => {
  const source = await readFile(path.join(here, '..', 'scripts/verify.mjs'), 'utf8');
  assert.match(source, /if \(!rendersRendererSurface\(source\)\) authored\.add\(file\)/u,
    'the waiver reinstates only what the renderer does not draw');
  assert.doesNotMatch(source, /rendersThroughRenderer\(/u,
    'the narrow predicate is the guard report’s, and it asks it through pageGuardGaps');
});
