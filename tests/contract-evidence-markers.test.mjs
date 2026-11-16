import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  offlineNetworkFailure,
  remoteAssetFailure,
  shouldCaptureConsoleMessage,
  unattributedNetworkConsoleError,
} from '../packages/shared/scripts/browser-qa-collector.mjs';
import { declaredFieldsBinding, entityListVariant } from '../packages/shared/scripts/compile-contract-app.mjs';
import { browserQaProblemRepairs } from '../packages/shared/scripts/manus-app-workflow.mjs';

// A recorded production run of the digital-memorial-portal pack failed complete-release
// on four findings the generated app could not repair, because each gate reads a DOM
// contract nothing in the template emitted:
//   consoleErrors: net::ERR_NAME_NOT_RESOLVED  -- the scaffold's own Google Fonts link
//   role-create-action-mismatch                -- a Portuguese submit label, no marker
//   did not render declared field submittername -- GalleryView/CommentsView drop columns
// The memories View (EntityList, identical columns) passed, which is what makes the
// declared-field finding a template contradiction rather than an authoring defect.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSET = relative => path.join(ROOT, 'packages/shared', relative);

test('an unreachable host is reported by name, not as an anonymous console line', () => {
  assert.equal(
    shouldCaptureConsoleMessage({
      type: 'error',
      text: 'Failed to load resource: net::ERR_NAME_NOT_RESOLVED',
    }),
    false,
  );
  assert.ok(unattributedNetworkConsoleError('Failed to load resource: net::ERR_NAME_NOT_RESOLVED'));
  assert.ok(offlineNetworkFailure('net::ERR_INTERNET_DISCONNECTED'));
});

test('the scaffold\'s own font hosts never block a release', () => {
  assert.equal(
    remoteAssetFailure({
      url: 'https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap',
      failureText: 'net::ERR_NAME_NOT_RESOLVED',
    }),
    null,
  );
  assert.equal(
    remoteAssetFailure({
      url: 'https://fonts.gstatic.com/s/inter/v13/font.woff2',
      failureText: 'net::ERR_NAME_NOT_RESOLVED',
    }),
    null,
  );
});

test('any other unreachable asset still fails, and now names itself', () => {
  const problem = remoteAssetFailure({
    url: 'https://cdn.example.com/hero.png',
    failureText: 'net::ERR_NAME_NOT_RESOLVED',
  });

  assert.match(problem, /cdn\.example\.com\/hero\.png/u);
  assert.match(problem, /serve this asset from the app/u);
});

test('a real application error is still captured', () => {
  assert.equal(
    shouldCaptureConsoleMessage({
      type: 'error',
      text: 'TypeError: Cannot read properties of undefined (reading \'fullName\')',
    }),
    true,
  );
  // A refused connection says something about the app, so it is not reclassified.
  assert.equal(offlineNetworkFailure('net::ERR_CONNECTION_REFUSED'), false);
  assert.equal(offlineNetworkFailure('net::ERR_ABORTED'), false);
});

test('the shared form stamps the capability the identity audit reads', async () => {
  const source = await readFile(ASSET('BusinessComponents/shared/BusinessForm.tsx'), 'utf8');

  // The audit's other route is a Chinese/English label vocabulary, which a localized
  // app cannot satisfy however clearly its button reads.
  assert.match(source, /data-business-capability=\{props\.variant\}/u);
});

test('a card projects the columns its View declared, with the audit\'s markers', async () => {
  const source = await readFile(ASSET('BusinessComponents/core/shared/batchB.tsx'), 'utf8');

  assert.match(source, /readonly declared\?: readonly BatchBDeclaredField\[\]/u);
  assert.match(source, /dt data-field-name=\{fact\.name\}/u);
  assert.match(source, /dd data-field-value=\{fact\.value\}/u);
});

test('the compiled renderer hands declared columns to card components', () => {
  const binding = declaredFieldsBinding(
    { columns: ['submitterName', 'submitterCity', 'submittedAt'] },
    'photoFieldsEntity',
  );

  assert.match(binding, /^, declared: \["submitterName","submitterCity","submittedAt"\]/u);
  // The label comes from the entity so the caption reads in the app's own language.
  assert.match(binding, /photoFieldsEntity\?\.fields \?\? \[\]/u);
  assert.match(binding, /\?\? name/u);
  // A View that declares nothing adds nothing.
  assert.equal(declaredFieldsBinding({}, 'undefined'), '');
  assert.equal(declaredFieldsBinding({ columns: [] }, 'undefined'), '');
});

test('every card view type packs use with columns receives the binding', async () => {
  const source = await readFile(ASSET('scripts/compile-contract-app.mjs'), 'utf8');

  for (const component of ['GalleryView', 'CommentsView', 'CatalogView', 'ComparisonView']) {
    const branch = source
      .split('\n')
      .find(line => line.includes(`<${component} records=`) && line.includes('fields={{'));
    assert.ok(branch, `${component} has no compiled branch`);
    assert.match(branch, /\$\{declaredFields\}/u, `${component} drops the declared columns`);
  }
});

test('the repair turn is told what each audit accepts as evidence', () => {
  const repairs = browserQaProblemRepairs([
    'desktop.routeStateFailures: digital-memorial-portal-photos did not render declared field submittername',
    'desktop.identityFailures: role-create-action-mismatch:visitor:view=digital-memorial-portal-submit-photo:expected=true:actual=false',
  ]);
  const byCode = Object.fromEntries(repairs.map(entry => [entry.code, entry.repair]));

  assert.match(byCode['declared-field-not-rendered'], /data-field-name/u);
  assert.match(byCode['declared-field-not-rendered'], /fields\.declared/u);
  assert.match(byCode['role-create-action-mismatch'], /data-business-capability="create"/u);
});

test('the memorial pack can show a tribute after one is created', async () => {
  const definition = JSON.parse(
    await readFile(ASSET('IndustryPacks/toc/digital-memorial-portal/app-definition.json'), 'utf8'),
  );
  const views = definition.app.views;
  const createdEntities = new Set(
    views
      .filter(view => (view.actions ?? []).some(action => /create|submit|add/iu.test(action)))
      .map(view => view.entity),
  );
  const readEntities = new Set(
    views.filter(view => view.type !== 'EntityForm').map(view => view.entity),
  );

  // create-result-not-visible is unfixable when nothing in the app reads the entity:
  // the audit looks for the new record in the Views that project it, and there were none.
  assert.deepEqual([...createdEntities].filter(entity => !readEntities.has(entity)), []);
  const wall = views.find(view => view.entity === 'MemorialTribute' && view.type === 'EntityList');
  assert.ok(wall, 'MemorialTribute has no read surface');
  assert.ok(definition.app.navigation.some(item => item.viewId === wall.id), 'the wall is unreachable');
});

// A pasted screenshot of a generated digital-memorial-portal app showed the memories
// board (this same pack) as plain text rows with dividers, with only the homepage
// carrying any visual treatment. The pack's own `digital-memorial-portal-memories`
// View already declares `variant: 'cards'` -- the compiler discarded it for every
// EntityList in every pack, always compiling `variant: 'table'` regardless of what
// was authored. `entityListVariant` is what compile-contract-app.mjs now calls
// instead of the literal 'table' it used to hardcode.
test('the memorial pack\'s declared card layout survives to compile time', async () => {
  const definition = JSON.parse(
    await readFile(ASSET('IndustryPacks/toc/digital-memorial-portal/app-definition.json'), 'utf8'),
  );
  const memories = definition.app.views.find(view => view.id === 'digital-memorial-portal-memories');
  assert.ok(memories, 'digital-memorial-portal-memories view is gone; update this test to the current id');
  assert.equal(memories.variant, 'cards', 'the pack no longer declares cards; this test no longer covers the regression');
  assert.equal(entityListVariant(memories), 'cards');

  const admin = definition.app.views.find(view => view.id === 'digital-memorial-portal-admin-memories');
  assert.ok(admin, 'digital-memorial-portal-admin-memories view is gone; update this test to the current id');
  assert.equal(entityListVariant(admin), 'table');
});

// Fixing `entityListVariant` alone still left `MemorialDeceased.mainPhoto` -- a real,
// authored image field -- unreachable: EntityList and EntityDetail had no `image` slot
// in their type contract at all, so a photo the entity actually declares could never
// reach the screen through either component. `buildEntityFieldMap` (emitted into every
// generated app; EntityList's `fields` prop resolves to its output) and the EntityDetail
// branch below both now detect an image field by the entity's own declared `type:
// "image"`, not by guessing a field name -- so this works for any pack, not just this
// one, and never fires for an entity that has no image field (per the user's explicit
// choice: no forced decoration on entities that were never meant to carry one).
test('EntityList and EntityDetail can find an entity\'s declared image field by type', async () => {
  const compiler = await readFile(ASSET('scripts/compile-contract-app.mjs'), 'utf8');
  const buildEntityFieldMap = /export function buildEntityFieldMap\([\s\S]*?\{([\s\S]*?)\n\}/u
    .exec(compiler)?.[1] ?? '';
  assert.match(buildEntityFieldMap, /image: entity\.fields\.find\(field => field\.type === 'image'\)\?\.name/u,
    'buildEntityFieldMap no longer detects an image field by type');

  const entityDetailBranch = /if \(view\.type === 'EntityDetail'\) \{([\s\S]*?)\n {2}\}/u
    .exec(compiler)?.[1] ?? '';
  assert.match(entityDetailBranch, /field\.type === 'image'/u,
    'the EntityDetail branch no longer binds an image field');
});

// The three real gaps found across the catalog: an entity field genuinely typed
// `image`, on a View compiled through EntityList or EntityDetail (neither of which
// could render it before this fix). Confirms the data these components will actually
// meet in production carries the `type: "image"` marker the compile-time detection
// above looks for.
test('the pack entities with a real, unrendered photo field declare it as type "image"', async () => {
  const packs = [
    ['toc/digital-memorial-portal', 'MemorialDeceased', 'mainPhoto'],
    ['toc/toc-education-platform', 'PublicCourse', 'cover'],
    ['toc/toc-velvet-beauty-booking', 'BeautyOffering', 'image'],
  ];
  for (const [packPath, entityName, fieldName] of packs) {
    const definition = JSON.parse(
      await readFile(ASSET(`IndustryPacks/${packPath}/app-definition.json`), 'utf8'),
    );
    const entity = definition.app.entities.find(item => item.name === entityName);
    assert.ok(entity, `${packPath}: entity ${entityName} is gone; update this test`);
    const field = entity.fields.find(item => item.name === fieldName);
    assert.ok(field, `${packPath}: field ${entityName}.${fieldName} is gone; update this test`);
    assert.equal(field.type, 'image', `${packPath}: ${entityName}.${fieldName} is no longer type "image"`);
  }
});

// A table row is a data-dense line, not a card -- adding a photo there was never the
// ask, and the pack-authoring convention this compiler already honors (variant `cards`
// for consumer "my submissions" views, `table` for operational desks) draws that same
// line. `RecordVisual` renders only inside `renderCards`.
test('EntityList only renders a photo in its cards layout, never its table rows', async () => {
  const source = await readFile(ASSET('BusinessComponents/core/EntityList/index.tsx'), 'utf8');
  const lines = source.split('\n');
  const rendersCardsStart = lines.findIndex(line => line.includes('const renderCards ='));
  const rendersCardsEnd = lines.findIndex((line, index) => index > rendersCardsStart && line.trim() === 'return (');
  assert.notEqual(rendersCardsStart, -1, 'renderCards is gone; update this test to the current structure');
  assert.notEqual(rendersCardsEnd, -1, 'could not find the end of renderCards');

  const occurrences = [...source.matchAll(/<RecordVisual\b/gu)].map(match =>
    source.slice(0, match.index).split('\n').length - 1,
  );
  assert.ok(occurrences.length > 0, 'RecordVisual is no longer rendered anywhere in EntityList');
  for (const line of occurrences) {
    assert.ok(
      line > rendersCardsStart && line < rendersCardsEnd,
      `RecordVisual at line ${line + 1} is outside renderCards (lines ${rendersCardsStart + 1}-${rendersCardsEnd + 1})`,
    );
  }
});

test('entityListVariant only ever returns a variant the component actually renders', () => {
  assert.equal(entityListVariant({ variant: 'cards' }), 'cards');
  assert.equal(entityListVariant({ variant: 'compact' }), 'compact');
  assert.equal(entityListVariant({ variant: 'table' }), 'table');
  // Undeclared, and the handful of stray values a few packs carry (queue, showcase)
  // that EntityListAppearance's `'table' | 'compact' | 'cards'` never declared --
  // both keep the table default rather than reaching the component unhandled.
  assert.equal(entityListVariant({}), 'table');
  assert.equal(entityListVariant({ variant: 'queue' }), 'table');
  assert.equal(entityListVariant({ variant: 'showcase' }), 'table');
});
