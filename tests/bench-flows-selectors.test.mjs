// The selectors `bench/flows.mjs` walks records and refusals with, pinned to the
// markers the template actually emits.
//
// Both of these were restated from memory in bench/flows.mjs and both had drifted, in
// the direction that costs the most — an acceptance run that reports failures it never
// walked, and would report the same thing about a product that works:
//
//   * `update` and `lifecycle` looked for `[data-action="select"]`. `record-table.tsx`
//     and `record-cards.tsx` moved that marker to `data-record-detail-target` on
//     purpose (it is also the first entry in `UPDATE_ENTRY_SELECTOR`, so leaving it on
//     the row made the update probe click a read-only detail dialog). Measured on a
//     generated coffee storefront: 4 of 15 flows reported "no record entry" against an
//     app whose records open under a human click.
//   * `refusal` looked for `[data-read-denied]`, which is `ReadGate`'s entity-level
//     marker. A View a role may not open at all renders `RouteDenied`, whose marker is
//     `data-route-denied` — so an app refusing exactly as its PRD asked was recorded as
//     "the surface is empty rather than refused".
//
// So these tests do not check that a constant equals a string. They check that the
// constant covers the markers the *template source* emits, which is the coupling that
// actually broke, and they read the template rather than restating it a third time.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FRAGMENT = path.join(REPO, 'packages/nocode/template-fragment');
const COLLECTOR = path.join(REPO, 'packages/shared/scripts/browser-qa-collector.mjs');
const FLOWS = path.join(REPO, 'bench/flows.mjs');

const read = file => readFileSync(file, 'utf8');

// A `data-*` attribute the source *renders*, not one it merely mentions in prose. JSX
// writes it bare (`data-record-detail-target="true"`); a comment writes it inside
// backticks or brackets. Requiring the `=` and refusing a preceding backtick is what
// separates the two — this file's own first cut counted the explanatory comments in
// record-table.tsx as emissions and passed while the app emitted nothing.
function emittedMarkers(source, name) {
  const pattern = new RegExp(`(.?)${name}=`, 'gu');
  return [...source.matchAll(pattern)].filter(match => match[1] !== '`' && match[1] !== '[').length;
}

test('the record-entry marker the template emits is one flows.mjs looks for', async () => {
  const { RECORD_ENTRY_SELECTOR } = await import(COLLECTOR);
  const table = read(path.join(FRAGMENT, 'structures/record-table.tsx'));
  const cards = read(path.join(FRAGMENT, 'structures/record-cards.tsx'));

  // The claim under test: both list structures render a record-open control, and the
  // selector covers whatever they render it as.
  assert.ok(
    emittedMarkers(table, 'data-record-detail-target') > 0,
    'record-table.tsx renders no data-record-detail-target — the marker moved again, so RECORD_ENTRY_SELECTOR must move with it',
  );
  assert.ok(
    emittedMarkers(cards, 'data-record-detail-target') > 0,
    'record-cards.tsx renders no data-record-detail-target — the marker moved again, so RECORD_ENTRY_SELECTOR must move with it',
  );
  assert.match(RECORD_ENTRY_SELECTOR, /\[data-record-detail-target\]/u);
});

test('flows.mjs walks records with the collector selector, not a restated one', () => {
  const flows = read(FLOWS);
  // Only the four markers that actually drifted. The other literals in this file
  // (`[data-role-switcher]`, `[data-record-id]`, `[data-business-action="create"]`)
  // name controls whose marker has never moved, and forbidding every literal would be a
  // rule nobody could follow.
  const OWNED_BY_THE_COLLECTOR = ['data-action="select"', 'data-action="select-entry"', 'data-record-detail-target', 'data-read-denied', 'data-route-denied'];
  const restated = OWNED_BY_THE_COLLECTOR.filter(marker => flows.includes(`page.locator('[${marker}`) || flows.includes(`page.locator(\`[${marker}`));
  assert.deepEqual(restated, [], `flows.mjs restates a collector-owned selector instead of importing it: ${restated.join(', ')}`);
  assert.match(flows, /const entry = page\.locator\(RECORD_ENTRY_SELECTOR\)/u);
});

test('the refusal selector covers both refusal surfaces the product renders', async () => {
  const { READ_REFUSAL_SELECTOR } = await import(COLLECTOR);
  const renderer = read(path.join(FRAGMENT, 'view-renderer/ViewRenderer.tsx'));
  const actor = read(path.join(REPO, 'packages/forge/templates/web-db-user/client/src/business/actor.tsx'));

  assert.ok(
    emittedMarkers(renderer, 'data-route-denied') > 0,
    'ViewRenderer.tsx renders no data-route-denied — a denied route now refuses some other way',
  );
  assert.ok(
    emittedMarkers(actor, 'data-read-denied') > 0,
    'actor.tsx ReadGate renders no data-read-denied — a denied entity read now refuses some other way',
  );
  assert.match(READ_REFUSAL_SELECTOR, /\[data-route-denied\]/u);
  assert.match(READ_REFUSAL_SELECTOR, /\[data-read-denied\]/u);

  // A whole-page refusal names no entity, so scoping the selector to one — which is what
  // flows.mjs did — cannot match it by construction.
  const flows = read(FLOWS);
  assert.doesNotMatch(flows, /data-read-denied="\$\{/u, 'flows.mjs scopes the refusal marker to an entity again');
});

test('mixed create planning chooses the reachable EntityForm, not a role-restricted Board', () => {
  const flows = read(FLOWS);
  const mixed = JSON.parse(read(path.join(REPO, 'bench/payloads/mixed-furniture-catalogue.json')));
  const form = mixed.views.find(view => view.id === 'request-quote');
  const board = mixed.views.find(view => view.id === 'quote-pipeline');
  const formRoles = mixed.navigation.find(entry => entry.view === form.id)?.roles ?? [];
  const boardRoles = mixed.navigation.find(entry => entry.view === board.id)?.roles ?? [];

  // The exact real contract shape that made the old planner lie: the public form is
  // reachable by both create-only roles, while the Board over the same entity is not.
  assert.equal(form.type, 'EntityForm');
  assert.equal(board.type, 'Board');
  assert.ok(formRoles.includes('visitor') && formRoles.includes('customer'));
  assert.ok(!boardRoles.includes('visitor') && !boardRoles.includes('customer'));

  // Both halves are required. Adding EntityForm without reachability still picks an
  // earlier forbidden Board in contracts that order it first; adding reachability while
  // retaining LIST_TYPES still never considers the form.
  assert.match(flows, /const CREATE_TYPES = new Set\(\[\.\.\.LIST_TYPES, 'EntityForm'\]\)/u);
  assert.match(flows, /if \(!reachableBy\(contract, roleId, view\)\) return false;/u);
  assert.match(flows, /const createView = createViews\.find\(view => canDo\(contract, role\.id, view, 'create'\)\)/u);
});

test('a standalone create page uses its success status as the submit receipt', () => {
  const flows = read(FLOWS);
  // Dialog forms detach after a successful save. A standalone EntityForm is the page
  // and stays mounted by design; it renders role=status only after its awaited server
  // mutation resolves. The harness must distinguish those two receipts.
  assert.match(flows, /node\.closest\('\[role="dialog"\]'\) === null/u);
  assert.match(flows, /form\.locator\('\[role="status"\], \[role="alert"\]'\)/u);
  assert.match(flows, /if \(submitted\.standalone\) \{[\s\S]*?submitReceipt: submitted\.statusText/u);
});

// A relation the person does not choose is the third thing a create form can render, and
// it was invisible to this harness. `fillControl` looks up `[data-qa-field]`; the bound
// identity and the unavailable note both deliberately carry no such attribute, because
// they are not controls and `fillForm` must not try to type into them. So the flow that
// exists to check relations walked past the only relation on the form and reported
// `this entity's create form carries no relation control` -- a quiet `n/a` over exactly
// the surface under repair.
test('the relation markers the form emits are ones flows.mjs reads', async () => {
  const form = read(path.join(
    REPO, 'packages/forge/templates/web-db-user/client/src/components/structures/entity-form.tsx'));
  const flows = read(FLOWS);

  for (const marker of ['data-relation-bound', 'data-relation-unavailable', 'data-relation-reason']) {
    assert.ok(emittedMarkers(form, marker) > 0, `EntityForm should render ${marker}`);
    assert.ok(flows.includes(marker), `flows.mjs should read ${marker}`);
  }

  // The bound identity must not look like a control. `data-qa-field` is what `fillForm`
  // and the collector's field audit select on, and typing into a read-only div is a
  // timeout, not a failure anyone can act on.
  const bound = form.slice(form.indexOf('data-relation-bound'));
  const line = bound.slice(0, bound.indexOf('>'));
  assert.ok(!line.includes('data-qa-field'), 'a bound relation is not a fillable control');

  // And the two reasons have to stay distinguishable, because one is a permission
  // boundary (a defect) and the other is an empty table (a data precondition). Scoring
  // them alike is what made a furniture app's honest empty state read as a security bug.
  for (const reason of ['denied', 'empty']) {
    assert.ok(flows.includes(`'${reason}'`), `flows.mjs should tell ${reason} apart`);
  }
});
