import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { unexpectedProjectionFields } from '../packages/shared/scripts/browser-qa-collector.mjs';

// A recorded run burned its whole repair budget on one pair of failures that cannot both
// be satisfied:
//
//   admin-deceased did not render declared field fullname, gravenumber, birthdate
//   admin-deceased has unexpected visible fields: Nome, Jazigo, Nascimento, Ações
//
// The same columns, reported as missing and as surplus at once. The audit recognises a
// declared column by data-field-name or data-column and otherwise falls back to matching
// the header text against the contract's label -- and EntityList stamped the marker on
// its card path but not on its table path, so a table whose headers the product had
// relabelled into its own language matched nothing. Every edit that answered one half
// re-triggered the other.
const ENTITY_LIST = new URL(
  '../packages/shared/BusinessComponents/core/EntityList/index.tsx',
  import.meta.url,
);

test('the table path marks declared columns, the way the card path always did', async () => {
  const source = await readFile(ENTITY_LIST, 'utf8');

  assert.match(source, /<TableHead key=\{key\} data-column=\{key\}>/u);
  // Since the merge below, the cell markers on both paths come from one helper rather
  // than from a literal on each, which is the point: there is no second copy to miss.
  assert.match(source, /'data-column': key,/u);
});

// The heading over a row-actions column is written in the product's language, so
// excluding it by matching English and Chinese words leaves every other locale reporting
// its own word for "Actions" as a business field the View was not supposed to show.
test('the actions column is excluded by structure, not by its wording', async () => {
  const list = await readFile(ENTITY_LIST, 'utf8');
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );

  assert.match(list, /<TableHead data-column-role="actions">/u);
  assert.match(collector, /!field\.hasAttribute\('data-column-role'\)/u);
});

// The marker is the field's name; the header text stays the product's to write. This is
// the fingerprint the browser produces from the marked table, verified against the real
// predicate rather than against a description of it.
test('a relabelled header no longer reads as a surplus field', () => {
  const destination = {
    viewId: 'admin-deceased',
    exactFieldProjection: true,
    fieldNames: ['fullName', 'graveNumber', 'birthDate'],
    fieldTokens: [['fullname'], ['gravenumber'], ['birthdate']],
  };
  const marked = {
    semanticFieldNames: ['fullName', 'graveNumber', 'birthDate'],
    visibleColumnLabels: [],
  };
  const unmarked = {
    semanticFieldNames: [],
    visibleColumnLabels: ['Nome', 'Jazigo', 'Nascimento', 'Ações'],
  };

  assert.deepEqual(unexpectedProjectionFields(destination, marked), []);
  assert.deepEqual(
    unexpectedProjectionFields(destination, unmarked),
    ['Nome', 'Jazigo', 'Nascimento', 'Ações'],
    'this is the state the recorded run was stuck in',
  );
});

test('a field the View never declared is still a surplus field', () => {
  const destination = {
    viewId: 'admin-deceased',
    exactFieldProjection: true,
    fieldNames: ['fullName'],
    fieldTokens: [['fullname']],
  };

  assert.deepEqual(
    unexpectedProjectionFields(destination, {
      semanticFieldNames: ['fullName', 'internalNotes'],
      visibleColumnLabels: [],
    }),
    ['internalNotes'],
    'marking a column cannot become a way to show anything at all',
  );
});

// Cards and rows carried overlapping but different marker subsets, so the same product
// passed as cards and failed as a table over columns it rendered either way. One source,
// two layouts: the marker set cannot drift between them again.
test('both list layouts read one marker source', async () => {
  const source = await readFile(ENTITY_LIST, 'utf8');

  assert.match(source, /const fieldMarkers = \(key: string, value: unknown\) => \(\{/u);
  assert.match(source, /const recordMarkers = \(record: BusinessRecord\) => \(\{/u);
  assert.equal(
    (source.match(/\{\.\.\.fieldMarkers\(key, record\.values\[key\]\)\}/gu) ?? []).length,
    2,
    'the card cell and the table cell must both spread it',
  );
  assert.equal(
    (source.match(/\{\.\.\.recordMarkers\(record\)\}/gu) ?? []).length,
    2,
    'the card and the row must both spread it',
  );
  assert.doesNotMatch(
    source.slice(source.indexOf('const renderCards')),
    /data-field-value=\{String\(record\.values\[key\]/u,
    'a hand-written marker beside the helper is how the two drifted apart',
  );
});

// The audit reads an activation through data-selected-record-id or data-record-detail and
// nothing else. This list said data-selected, which nothing reads, so every product that
// answered a row click by highlighting the row failed `missing-detail-outcome` with no
// component in the library able to satisfy it.
test('selection is expressed in the attribute the audit reads', async () => {
  const source = await readFile(ENTITY_LIST, 'utf8');

  // Against the resolved selection, not the prop: a list that only honoured the prop
  // could not make its own click observable, which is the failure below.
  assert.match(source, /'data-selected-record-id': record\.id === activeSelectedRecordId \? record\.id : undefined/u);
  assert.match(source, /'data-selected': record\.id === activeSelectedRecordId \|\| undefined/u, 'the styling hook stays');
});

test('the other selection surfaces emit it too', async () => {
  for (const component of ['CatalogView', 'MapView']) {
    const source = await readFile(
      new URL(`../packages/shared/BusinessComponents/core/${component}/index.tsx`, import.meta.url),
      'utf8',
    );
    assert.match(source, /data-selected-record-id=/u, `${component} can be selected and says so to nobody`);
  }
});

// Browser QA collects at 390x844 and after a write reloads to check the record appears.
// The scaffold stated every other thing it checks and never these two, so a run learned
// the viewport and the invalidation from the failures.
test('the scaffold states the two requirements it used to leave to the failure', async () => {
  const workflow = await readFile(
    new URL('../packages/shared/scripts/manus-app-workflow.mjs', import.meta.url),
    'utf8',
  );

  assert.match(workflow, /keep every destination reachable at 390x844/u);
  assert.match(workflow, /has no reachable navigation control/u);
  assert.match(workflow, /invalidate the queries the affected Views read/u);
  assert.match(workflow, /the server accepting a write is not the result/u);
});

// Thirteen spellings of one question across seven files, two of which read different
// places. A contract may carry its audience at either level; one function knows that.
test('one predicate answers whether a product is consumer facing', async () => {
  const { consumerFacing, contractAudience } = await import(
    '../packages/shared/scripts/contract-runtime.mjs'
  );

  assert.equal(consumerFacing({ app: { audience: 'toc' } }), true);
  assert.equal(consumerFacing({ audience: 'toc' }), true, 'the top level is where half the callers looked');
  assert.equal(consumerFacing({ app: { audience: 'tob' } }), false);
  assert.equal(consumerFacing(undefined), false);
  assert.equal(contractAudience({ audience: 'tob', app: { audience: 'toc' } }), 'toc', 'app wins, as it always did');
});

// A record click has to leave something on the page. EntityList and CatalogView took the
// selected id as a prop and held none of their own, so a slice that wired onSelect to
// nothing rendered a click that changed nothing: the audit found no URL change, no
// opened surface and no [data-selected-record-id] for that record, and reported
// `missing-detail-outcome` -- nine times in one recorded run, from inside components
// that could not satisfy it however the surface around them was written.
test('a clickable list holds its own selection when nobody else does', async () => {
  for (const component of ['EntityList', 'CatalogView']) {
    const source = await readFile(
      new URL(`../packages/shared/BusinessComponents/core/${component}/index.tsx`, import.meta.url),
      'utf8',
    );

    assert.match(
      source,
      /const \[ownSelectedRecordId, setOwnSelectedRecordId\] = useState<string \| null>\(null\);/u,
      `${component} still depends on its caller to make a click observable`,
    );
    assert.match(
      source,
      /const activeSelectedRecordId = selectedRecordId \?\? ownSelectedRecordId \?\? undefined;/u,
      `${component} must stay controlled when the caller does pass a selection`,
    );
    assert.doesNotMatch(
      source,
      /onClick=\{\(\) => onSelect\(record\)\}/u,
      `${component} has a click path that selects nothing`,
    );
    assert.match(source, /setOwnSelectedRecordId\(record\.id\); onSelect\(record\);/u, component);
  }
});

test('every click path in the list marks the record, cards and rows alike', async () => {
  const source = await readFile(
    new URL('../packages/shared/BusinessComponents/core/EntityList/index.tsx', import.meta.url),
    'utf8',
  );

  assert.equal(
    (source.match(/setOwnSelectedRecordId\(record\.id\)/gu) ?? []).length,
    2,
    'the card button and the row button must both mark it',
  );
});
