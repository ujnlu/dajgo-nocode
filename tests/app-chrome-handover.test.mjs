import assert from 'node:assert/strict';
import test from 'node:test';

import {
  APP_CHROME_MANIFEST_PROPS,
  APP_CHROME_MANIFEST_RUNTIME,
  compileContractApp,
} from '../packages/shared/scripts/compile-contract-app.mjs';
import {
  appChromeSource,
  extractAppChrome,
} from '../packages/shared/scripts/create-vite-app.mjs';

// The header leaves the frozen shell so a batch can recompose the first thing anyone
// sees. The old gate required all seven liftable bindings to be present in the shell --
// but formPermission, formOpen and navigateToView exist only where the app declares a
// form, so a public product without one kept a frozen header. It failed silently: no
// app-chrome.tsx written, nothing in the lease, no diagnostic. 61 of the 198 ToC packs
// declare no EntityForm -- portfolios, landing pages, directories.
//
// Inferring the list at the consumer end does not work: `app.navigation` reads as the
// local `navigation`, `viewId =>` reads as a binding, and the form-less variant closes
// over a runtime import rather than a local. Two attempts produced a dangling reference
// and a header that stayed frozen; a typecheck caught both. The header declares what it
// needs, beside the header.

function publicHome({ withForm = false, roles = 2 } = {}) {
  const appDefinition = {
    audience: 'toc',
    app: {
      name: 'Memorial',
      locale: 'en-US',
      entities: [{ name: 'Record', label: 'Record', fields: [{ name: 'title', label: 'Title', type: 'text' }] }],
      views: [
        { id: 'directory', type: 'EntityList', entity: 'Record', title: 'Directory', columns: ['title'] },
        ...(withForm ? [{ id: 'submit', type: 'EntityForm', entity: 'Record', title: 'Submit', fields: ['title'] }] : []),
      ],
      navigation: [
        { view: 'directory', label: 'Directory' },
        ...(withForm ? [{ view: 'submit', label: 'Submit' }] : []),
      ],
      roles: Array.from({ length: roles }, (unused, index) => ({ id: `role-${index}`, label: `Role ${index}` })),
      sections: [{ viewId: 'directory', type: 'hero', title: 'Hero' }],
    },
  };
  return compileContractApp({
    template: 'web-db-user',
    appDefinition,
    components: withForm ? ['EntityList', 'EntityForm'] : ['EntityList'],
    projectTitle: 'Memorial',
    audience: 'toc',
    generationLocale: { locale: 'en-US', direction: 'ltr' },
  })['client/src/pages/Home.tsx'];
}

test('a public product without a form hands over its header too', () => {
  const lifted = extractAppChrome(publicHome({ withForm: false }));

  assert.ok(lifted.header, 'this is the 61-of-198 case that used to stay frozen');
  assert.deepEqual(lifted.props, ['app', 'actor', 'switchTestPersona', 'nextTestPersona']);
  assert.deepEqual(
    lifted.runtimeNames,
    ['navigatePublicView'],
    'without a form the header calls the runtime helper, which is an import and not a prop',
  );
  assert.match(lifted.source, /<AppChromeHeader app=\{app\}/u);
  assert.doesNotMatch(lifted.source, /formOpen=\{/u, 'a binding this shell never declared');
});

test('a public product with a form keeps the bindings it does declare', () => {
  const lifted = extractAppChrome(publicHome({ withForm: true }));

  assert.ok(lifted.header);
  assert.ok(lifted.props.includes('formOpen') && lifted.props.includes('navigateToView'));
  assert.deepEqual(lifted.runtimeNames, [], 'a form navigates through the local binding');
});

test('the manifest is a pure function of the shell it describes', () => {
  assert.deepEqual(APP_CHROME_MANIFEST_PROPS(false, true), [
    'app',
    'actor',
    'switchTestPersona',
    'nextTestPersona',
  ]);
  assert.deepEqual(APP_CHROME_MANIFEST_PROPS(true, true), [
    'app',
    'actor',
    'switchTestPersona',
    'nextTestPersona',
    'formPermission',
    'formOpen',
    'navigateToView',
  ]);
  assert.deepEqual(APP_CHROME_MANIFEST_PROPS(false, false), ['app'], 'no personas, no persona bindings');
  assert.deepEqual(APP_CHROME_MANIFEST_RUNTIME(false), ['navigatePublicView']);
  assert.deepEqual(APP_CHROME_MANIFEST_RUNTIME(true), []);
});

test('the compiled shell actually carries the manifest it is read by', () => {
  for (const withForm of [false, true]) {
    assert.match(
      publicHome({ withForm }),
      /\{\/\* app-chrome props=[^*]*runtime=[^*]*\*\/\}\s*<header/u,
      `the ${withForm ? 'form' : 'form-less'} shell must state what its header uses`,
    );
  }
});

// A frozen header is worse than an open one; a header lifted with a binding nobody can
// type is worse than both, because it only surfaces at build time.
test('a header with no manifest keeps its shell', () => {
  const source = '<div><header className="x">{whatever}</header></div>';

  assert.deepEqual(extractAppChrome(source), { source, header: null });
});

test('a manifest naming a binding with no published type keeps its shell', () => {
  const source =
    '{/* app-chrome props=app inventedBinding runtime= */}\n<header className="x">brand</header>';

  assert.equal(extractAppChrome(source).header, null);
});

test('the generated file types exactly the props it was handed, and imports the rest', () => {
  const lifted = extractAppChrome(publicHome({ withForm: false }));
  const file = appChromeSource(lifted.header, lifted.props, lifted.runtimeNames);

  assert.match(file, /import \{ appContract, navigatePublicView \} from '@\/runtime\/public-home-runtime';/u);
  assert.match(file, /app: typeof appContract\.app;/u);
  assert.match(file, /nextTestPersona: \(\) => void;/u);
  assert.doesNotMatch(file, /formOpen/u, 'typing a prop the shell never passes would not compile');
  assert.match(file, /data-view-target/u, 'the markers browser QA reads travel with the header');
});
