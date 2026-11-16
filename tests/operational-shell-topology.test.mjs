import assert from 'node:assert/strict';
import test from 'node:test';

import { compileContractApp } from '../packages/shared/scripts/compile-contract-app.mjs';
import {
  appShellSource,
  extractAppChrome,
  extractOperationalShell,
} from '../packages/shared/scripts/create-vite-app.mjs';

// The public shell's header left the frozen file so a batch could recompose the first
// thing anyone sees. The operational shell has no `<header>` to leave: its navigation is
// an `<aside>` rail inside a two-column grid, so extractAppChrome found nothing and
// every compiled ToB app shipped the same 17rem left rail, hash-frozen. What made them
// identical was never the rail's contents -- a family could already restyle those -- it
// was the wrapper deciding there is a left rail at all.

function compiled(audience, { viewCount = 3, roles = 2, template = 'web-db-user' } = {}) {
  const appDefinition = {
    audience,
    app: {
      name: 'Memorial',
      locale: 'en-US',
      entities: [{ name: 'Record', label: 'Record', fields: [{ name: 'title', label: 'Title', type: 'text' }] }],
      views: Array.from({ length: viewCount }, (unused, index) => ({
        id: `view-${index}`,
        type: 'EntityList',
        entity: 'Record',
        title: `View ${index}`,
        columns: ['title'],
      })),
      navigation: Array.from({ length: viewCount }, (unused, index) => ({
        view: `view-${index}`,
        label: `View ${index}`,
      })),
      roles: Array.from({ length: roles }, (unused, index) => ({ id: `role-${index}`, label: `Role ${index}` })),
    },
  };
  const files = compileContractApp({
    template,
    appDefinition,
    components: ['EntityList', 'EntityForm'],
    projectTitle: 'Memorial',
    audience,
    generationLocale: { locale: 'en-US', direction: 'ltr' },
  });
  return extractAppChrome(files['client/src/pages/Home.tsx']).source;
}

test('the operational topology leaves the frozen shell', () => {
  const home = compiled('tob');
  const lifted = extractOperationalShell(home);

  assert.ok(lifted.shell, 'the wrapper was not recognised, so nothing was handed over');
  assert.match(lifted.source, /<AppShell nav=\{<aside/u);
  assert.match(lifted.source, /import \{ AppShell \} from '@\/views\/families\/app-chrome';/u);
  assert.doesNotMatch(
    lifted.source,
    /lg:grid-cols-\[17rem/u,
    'the topology cannot stay behind in the file the batch may not write',
  );
});

// nav and main keep every binding, handler and marker they closed over, because they
// are passed as elements built in the shell's own scope rather than rebuilt from props.
test('both regions survive the move byte for byte', () => {
  const home = compiled('tob');
  const lifted = extractOperationalShell(home);
  const nav = /<aside[\s\S]*?<\/aside>/u.exec(home)[0];

  assert.ok(lifted.source.includes(nav), 'the rail was rewritten rather than moved');
  assert.match(lifted.source, /data-app-navigation="operational-rail"/u);
  assert.match(lifted.source, /data-view-target/u);
  assert.match(lifted.source, /data-role-switcher/u);
  assert.match(lifted.source, /data-view-id/u);
});

// Passing the chrome out as props would need the exact set of bindings its JSX closes
// over, and that set changes with navigation size, role count and form presence. This
// pins the property that makes the wrapper approach safe instead: nothing is enumerated.
test('the handover needs no binding list, so shape changes cannot break it', () => {
  for (const options of [
    { viewCount: 3, roles: 1 },
    { viewCount: 3, roles: 4 },
    { viewCount: 16, roles: 2 },
    { viewCount: 20, roles: 3 },
  ]) {
    const lifted = extractOperationalShell(compiled('tob', options));
    assert.ok(lifted.shell, `views=${options.viewCount} roles=${options.roles} was not handed over`);
    assert.match(lifted.source, /<AppShell nav=\{<aside/u);
    assert.match(lifted.source, /main=\{<main/u);
  }
});

// A frozen topology is worse than an open one, and a broken build is worse than both.
test('an unrecognised shell keeps the topology the compiler wrote', () => {
  for (const [label, home] of [
    ['public', compiled('toc')],
    ['static', compiled('toc', { template: 'web-static' })],
  ]) {
    const lifted = extractOperationalShell(home);
    assert.equal(lifted.shell, null, `${label} should not be rewritten by this path`);
    assert.equal(lifted.source, home, `${label} source must be untouched`);
  }
});

test('a wrapper holding anything but the two regions is left alone', () => {
  const extra = `
    <div className="grid min-h-screen lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside data-app-navigation="operational-rail">rail</aside>
      <div data-something-else="true">not a region</div>
      <main data-view-id="x">surface</main>
    </div>`;

  assert.deepEqual(extractOperationalShell(extra), { source: extra, shell: null });
});

// Self-closing divs inside the regions must not unbalance the scan; an off-by-one there
// would cut the wrapper in the wrong place and ship source that cannot parse.
test('self-closing elements do not unbalance the wrapper scan', () => {
  const source = `
    <div className="grid min-h-screen lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside data-app-navigation="operational-rail"><div className="spacer" /></aside>
      <main data-view-id="x"><div className="rule" /><div>body</div></main>
    </div>`;
  const lifted = extractOperationalShell(source);

  assert.ok(lifted.shell);
  assert.match(lifted.source, /<AppShell nav=\{<aside[\s\S]*?<\/aside>\} main=\{<main[\s\S]*?<\/main>\} \/>/u);
  assert.ok(!lifted.source.includes('</div>\n    </div>'), 'a stray closing tag was left behind');
});

test('the generated component defaults to the topology it replaced', () => {
  const lifted = extractOperationalShell(compiled('tob'));
  const shellFile = appShellSource(lifted.shell);

  assert.match(shellFile, /export function AppShell\(\{ nav, main \}: \{ nav: ReactNode; main: ReactNode \}\)/u);
  assert.match(shellFile, /lg:grid-cols-\[17rem_minmax\(0,1fr\)\]/u, 'the default must be what shipped before');
  assert.match(shellFile, /\{nav\}\s*\{main\}/u);
  assert.match(shellFile, /what they must not be is\s+dropped/u, 'the one rule has to travel with the file');
});

// The operational shell nests its rail and its surface in a grid wrapper; the public and
// static ones hold the chrome and the surface directly in the root, stacked, with no
// wrapper to lift. Both are a topology the product should decide, so both are handed
// over -- the second one's default is that there was no wrapper to begin with.
test('every shell hands over its topology, whatever shape it is in', async () => {
  const { extractAppChrome, extractShellTopology } = await import(
    '../packages/shared/scripts/create-vite-app.mjs'
  );
  const shapes = [
    ['tob', 'web-db-user', 'tob', 'EntityList', 'grid'],
    ['public', 'web-db-user', 'toc', 'EntityList', 'fragment'],
    ['static', 'web-static', 'toc', 'PageSection', 'fragment'],
  ];

  for (const [label, template, audience, component, expected] of shapes) {
    const appDefinition = {
      audience,
      app: {
        name: 'Memorial',
        locale: 'en-US',
        entities: [{ name: 'Record', label: 'Record', fields: [{ name: 'title', label: 'Title', type: 'text' }] }],
        views: [{ id: 'directory', type: 'EntityList', entity: 'Record', title: 'Directory', columns: ['title'] }],
        navigation: [{ view: 'directory', label: 'Directory' }],
        roles: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
        sections: [{ viewId: 'directory', type: 'hero', title: 'Hero' }],
      },
    };
    const home = compileContractApp({
      template,
      appDefinition,
      components: [component],
      projectTitle: 'Memorial',
      audience,
      generationLocale: { locale: 'en-US', direction: 'ltr' },
    })['client/src/pages/Home.tsx'];
    const lifted = extractShellTopology(extractAppChrome(home).source);

    assert.ok(lifted.shell, `${label} kept its topology frozen`);
    assert.equal(lifted.shell === '<>' ? 'fragment' : 'grid', expected, label);
    assert.match(lifted.source, /<AppShell nav=\{/u, label);
    assert.match(lifted.source, /main=\{<main/u, label);
    assert.match(lifted.source, /data-view-id/u, `${label} must keep the marker QA finds Views by`);
  }
});

// The root keeps its own open tag on the stacked shells: data-active-role is bound to
// the shell's own state and browser QA reads it off the page, so the arrangement moves
// and the markers stay where they were.
test('a stacked shell moves its arrangement and keeps its markers', async () => {
  const { extractShellTopology } = await import(
    '../packages/shared/scripts/create-vite-app.mjs'
  );
  const source = `
export default function Home() {
  return (
    <div data-active-role={actor.role} className="min-h-screen" data-visual-contract="layout:x">
      {/* app-chrome props=app runtime= */}
      <AppChromeHeader app={app} />
      <main data-view-id="x">surface</main>
    </div>
  );
}`;
  const lifted = extractShellTopology(source);

  assert.equal(lifted.shell, '<>');
  assert.match(lifted.source, /<div data-active-role=\{actor\.role\} className="min-h-screen" data-visual-contract="layout:x">/u);
  assert.match(lifted.source, /<AppShell nav=\{<AppChromeHeader app=\{app\} \/>\} main=\{<main data-view-id="x">surface<\/main>\} \/>/u);
});

test('a stacked root holding anything else keeps its arrangement', async () => {
  const { extractShellTopology } = await import(
    '../packages/shared/scripts/create-vite-app.mjs'
  );
  const source = `
export default function Home() {
  return (
    <div className="min-h-screen">
      <AppChromeHeader app={app} />
      <aside>something the rewrite does not understand</aside>
      <main data-view-id="x">surface</main>
    </div>
  );
}`;

  assert.equal(extractShellTopology(source).shell, null);
});

test('the fragment default is emitted as a fragment, not a stray div', async () => {
  const { appShellSource } = await import('../packages/shared/scripts/create-vite-app.mjs');
  const file = appShellSource('<>');

  assert.match(file, /return \(\s*<>\s*\{nav\}\s*\{main\}\s*<\/>\s*\);/u);
  assert.doesNotMatch(file, /<\/div>/u, 'a closing tag with no opener would not parse');
});
