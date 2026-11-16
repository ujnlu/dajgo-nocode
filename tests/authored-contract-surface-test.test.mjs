import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUTHORED_CONTRACT_TEST_PATH,
  authoredContractSurfaceTest,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

const APP = {
  app: {
    name: 'Memorial Digital',
    views: [
      { id: 'digital-memorial-portal-home', type: 'EntityList', title: '纪念馆检索' },
      { id: 'digital-memorial-portal-comments', type: 'CommentsView', title: '悼念留言墙' },
    ],
    navigation: [
      { view: 'digital-memorial-portal-home', label: '纪念馆检索' },
      { view: 'digital-memorial-portal-comments', label: '悼念留言' },
    ],
  },
};

// Implementation coverage requires each View and navigation destination on the test
// surface too. A recorded authored run had 18 keys missing on `test` alone, with no
// writable path to fix it.
test('every View and navigation destination appears in the generated test', () => {
  const source = authoredContractSurfaceTest(APP);

  for (const view of APP.app.views) assert.ok(source.includes(view.id), view.id);
  for (const item of APP.app.navigation) assert.ok(source.includes(item.label), item.label);
});

test('the generated test depends on no authored file', () => {
  const source = authoredContractSurfaceTest(APP);

  assert.doesNotMatch(source, /@\/pages\//u);
  assert.doesNotMatch(source, /from '\.\//u);
  // Source-reading tests are rejected as interaction bait by the interaction gate.
  assert.doesNotMatch(source, /readFile|node:fs/u);
});

test('it lands where vitest collects it and the coverage scan reads it as a test', () => {
  assert.match(AUTHORED_CONTRACT_TEST_PATH, /^client\/src\/.*\.test\.tsx$/u);
});

test('an app with no views still produces a parseable module', () => {
  const source = authoredContractSurfaceTest({ app: { name: 'Empty' } });

  assert.match(source, /describe\("Empty contract surface"/u);
  assert.match(source, /const declaredViews: ReadonlyArray<[^>]+> =\s*\[\]/u);
});

// The identity markers are a contract browser QA reads, not decoration: a recorded
// run failed `missing-active-role-projection` on both viewports because the authored
// shell rendered none of them.
test('the shell hands over the identity contract instead of rendering it', async () => {
  const { mkdtemp, mkdir, writeFile, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const nodePath = await import('node:path');
  const { materializeAuthoredFamilySlices } = await import(
    '../packages/shared/scripts/manus-app-workflow.mjs'
  );

  const root = await mkdtemp(nodePath.join(tmpdir(), 'dajgo-shell-'));
  await mkdir(nodePath.join(root, 'industry'), { recursive: true });
  await mkdir(nodePath.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(
    nodePath.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        ...APP.app,
        locale: 'zh-CN',
        roles: [
          { id: 'visitor', label: '公众访客' },
          { id: 'admin', label: '管理员' },
        ],
      },
    }),
  );
  const created = await materializeAuthoredFamilySlices(root, {
    authoring: 'ai-authored',
    families: [
      {
        id: 'family-home',
        renderKey: 'family:home',
        implementationPath: 'client/src/pages/families/family-home.tsx',
      },
    ],
    assignments: [{ familyId: 'family-home', viewId: 'digital-memorial-portal-home' }],
  });

  assert.ok(created.includes('client/src/pages/Home.tsx'));
  const shell = await readFile(nodePath.join(root, 'client/src/pages/Home.tsx'), 'utf8');
  // Browser QA reads these markers as the identity contract, and the mechanics behind
  // the switch -- the sessionStorage key and its shape -- are not something a batch can
  // infer. Both are stated; neither is rendered, because where a persona control sits
  // on a public memorial page is a product decision, not this generator's.
  assert.match(shell, /const ROLES = \[\{"id":"visitor"/u);
  assert.match(shell, /const PERSONA_TENANT = "demo"/u);
  assert.match(shell, /data-role-switcher="true" on it/u);
  assert.match(shell, /data-role-option=\{role\.id\} on each option/u);
  assert.match(shell, /data-active-role on an ancestor/u);
  assert.match(shell, /'manus-test-persona'/u);
  assert.doesNotMatch(shell, /<select\b/u, 'the control itself is the batch\'s to design');
  // The mount points survive.
  assert.match(shell, /<FamilyHome \/>/u);
});

test('a single-role app gets no persona chrome it cannot use', async () => {
  const { mkdtemp, mkdir, writeFile, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const nodePath = await import('node:path');
  const { materializeAuthoredFamilySlices } = await import(
    '../packages/shared/scripts/manus-app-workflow.mjs'
  );

  const root = await mkdtemp(nodePath.join(tmpdir(), 'dajgo-shell-'));
  await mkdir(nodePath.join(root, 'industry'), { recursive: true });
  await mkdir(nodePath.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(
    nodePath.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({ app: { ...APP.app, roles: [{ id: 'visitor', label: '访客' }] } }),
  );
  await materializeAuthoredFamilySlices(root, {
    authoring: 'ai-authored',
    families: [
      {
        id: 'family-home',
        renderKey: 'family:home',
        implementationPath: 'client/src/pages/families/family-home.tsx',
      },
    ],
    assignments: [],
  });

  const shell = await readFile(nodePath.join(root, 'client/src/pages/Home.tsx'), 'utf8');
  assert.doesNotMatch(shell, /data-role-switcher/u);
  assert.match(shell, /<FamilyHome \/>/u);
});

// The new typecheck stage caught this in the generator itself: an inlined `roles: []`
// infers as never[], so `.includes(role.id)` failed tsc in every generated app.
test('the generated test annotates its inlined contract instead of inferring it', () => {
  const source = authoredContractSurfaceTest({
    app: {
      name: 'Empty roles',
      views: [{ id: 'a-view', type: 'EntityList', title: 'A' }],
      navigation: [{ view: 'a-view', label: 'A' }],
      roles: [],
      entities: [],
    },
  });

  assert.match(source, /const declaredNavigationRoles: ReadonlyArray<\{ viewId: string; roles: readonly string\[\] \}>/u);
  assert.match(source, /const declaredRoles: ReadonlyArray<\{ id: string; label: string \}>/u);
});

// Recorded run: an app with every View implemented still failed implementation
// coverage (navigation labels missing on client) and the leaf-navigation interaction
// rule, because the scaffolded shell mounted the slices and navigated to none of them.
test('the scaffolded shell renders the contract navigation it is graded on', async () => {
  const { mkdtemp, mkdir, writeFile, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const nodePath = await import('node:path');
  const { materializeAuthoredFamilySlices } = await import(
    '../packages/shared/scripts/manus-app-workflow.mjs'
  );

  const root = await mkdtemp(nodePath.join(tmpdir(), 'dajgo-nav-'));
  await mkdir(nodePath.join(root, 'industry'), { recursive: true });
  await mkdir(nodePath.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(
    nodePath.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        name: 'Memorial',
        views: [{ id: 'digital-memorial-portal-comments', type: 'CommentsView', title: '留言' }],
        navigation: [
          { view: 'digital-memorial-portal-comments', label: '悼念留言墙' },
          { view: 'digital-memorial-portal-home', label: '纪念馆检索' },
        ],
        roles: [],
      },
    }),
  );
  await materializeAuthoredFamilySlices(root, {
    authoring: 'ai-authored',
    families: [
      {
        id: 'family-comments',
        renderKey: 'family:comments',
        implementationPath: 'client/src/pages/families/family-comments.tsx',
      },
    ],
    assignments: [
      { familyId: 'family-comments', viewId: 'digital-memorial-portal-comments' },
    ],
  });

  const shell = await readFile(nodePath.join(root, 'client/src/pages/Home.tsx'), 'utf8');
  // The coverage scan reads the label text; the interaction gate reads the attribute.
  assert.match(shell, /悼念留言墙/u);
  assert.match(shell, /纪念馆检索/u);
  assert.match(shell, /data-view-target=\{item\.viewId\}/u);
  assert.match(shell, /<FamilyComments \/>/u);
});
