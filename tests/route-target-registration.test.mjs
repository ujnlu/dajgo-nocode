import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  authoredRouterWithViewPaths,
  materializeAuthoredFamilySlices,
} from '../packages/shared/scripts/manus-app-workflow.mjs';
import {
  navigationTargets,
  patternMatchesTarget,
  unregisteredRouteTargets,
} from '../packages/shared/scripts/route-targets.mjs';

const TEMPLATE_ROUTER = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/templates/web-db-user/client/src/App.tsx',
);

// The recorded 数字纪念馆 release. The directory rendered one card per memorial, each
// carrying "Visitar memorial" against /memorial/<slug>; the router knew /<viewId> and
// nothing else, so the product's primary journey opened the 404 page on the first
// click. Everything else was green: browser QA clicks data-view-target controls and a
// record card is not one, and the dynamic-route check needs a declared :param route
// before it fires.
const DIRECTORY_SLICE = `
export default function MemorialDirectory({ memorials }: { memorials: Memorial[] }) {
  return (
    <section data-view-id="memorial-directory">
      {memorials.map(memorial => (
        <a key={memorial.id} href={\`/memorial/\${memorial.slug}\`}>Visitar memorial</a>
      ))}
    </section>
  );
}
`;

const ROUTER = `
      <Route path={"/memorial-directory"} component={Home} />
      <Route path={"/memorial-detail"} component={Home} />
      <Route path={"/"} component={Home} />
      <Route path={"/404"} component={NotFound} />
`;

test('a card link the router does not know is a release blocker', () => {
  const [failure] = unregisteredRouteTargets([
    { relativePath: 'client/src/App.tsx', source: ROUTER },
    { relativePath: 'client/src/pages/families/Memorial.tsx', source: DIRECTORY_SLICE },
  ]);

  assert.match(
    failure,
    /Unregistered in-app route \/memorial\/\$\{memorial\.slug\}/u,
    'the reported path is the source text, so the repair can search for it',
  );
  assert.match(failure, /client\/src\/pages\/families\/Memorial\.tsx/u, 'the repair needs a file');
  assert.match(failure, /404 page/u, 'the failure must name the symptom the run reproduced');
  assert.match(failure, /reloading on it/u, 'a deep link is broken twice over');
  assert.match(failure, /client\/src\/App\.tsx/u, 'and the file the route belongs in');
});

test('declaring the route the link needs clears the failure', () => {
  assert.deepEqual(
    unregisteredRouteTargets([
      {
        relativePath: 'client/src/App.tsx',
        source: `${ROUTER}      <Route path={"/memorial/:slug"} component={MemorialDetail} />\n`,
      },
      { relativePath: 'client/src/pages/families/Memorial.tsx', source: DIRECTORY_SLICE },
    ]),
    [],
  );
});

// A literal slug and an interpolated one are the same claim about the router, and the
// recorded run shipped both -- the card built the href, the "voltar" link hard-coded one.
test('a hard-coded record path is caught the same way', () => {
  const failures = unregisteredRouteTargets([
    { relativePath: 'client/src/App.tsx', source: ROUTER },
    {
      relativePath: 'client/src/pages/families/Memorial.tsx',
      source: '<a href="/memorial/joao-batista-da-silva">Voltar</a>',
    },
  ]);

  assert.equal(failures.length, 1);
  assert.match(failures[0], /\/memorial\/joao-batista-da-silva/u);
});

test('setLocation is read as well as href, because both change the pathname', () => {
  const failures = unregisteredRouteTargets([
    { relativePath: 'client/src/App.tsx', source: ROUTER },
    {
      relativePath: 'client/src/pages/families/Memorial.tsx',
      source: "onClick={() => setLocation('/memorial/' + memorial.slug)}\nrouter.push(`/tributes/${id}`)",
    },
  ]);

  assert.deepEqual(failures.map(failure => failure.match(/route (\S+) in/u)[1]), [
    '/memorial/',
    '/tributes/${id}',
  ]);
});

// The gate has to survive the shell the scaffold itself writes, or every authored run
// starts by failing on code no batch chose.
test('the scaffolded shell and router pass the gate they are checked by', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'route-targets-'));
  try {
    await mkdir(path.join(root, 'industry'), { recursive: true });
    await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
    await writeFile(
      path.join(root, 'industry/final-app-definition.json'),
      JSON.stringify({
        app: {
          views: [{ id: 'memorial-directory' }, { id: 'memorial-detail' }],
          navigation: [
            { view: 'memorial-directory', label: 'Buscar memoriais' },
            { view: 'memorial-detail', label: 'Memorial' },
          ],
        },
      }),
    );
    await writeFile(path.join(root, 'client/src/App.tsx'), await readFile(TEMPLATE_ROUTER, 'utf8'));
    await materializeAuthoredFamilySlices(root, {
      authoring: 'ai-authored',
      families: [{ id: 'memorial', implementationPath: 'client/src/pages/families/Memorial.tsx' }],
      assignments: [
        { familyId: 'memorial', viewId: 'memorial-directory' },
        { familyId: 'memorial', viewId: 'memorial-detail' },
      ],
    });
    const shell = await readFile(path.join(root, 'client/src/pages/Home.tsx'), 'utf8');
    const router = authoredRouterWithViewPaths(
      await readFile(path.join(root, 'client/src/App.tsx'), 'utf8'),
      ['memorial-directory', 'memorial-detail'],
    );

    assert.deepEqual(
      unregisteredRouteTargets([
        { relativePath: 'client/src/App.tsx', source: router },
        { relativePath: 'client/src/pages/Home.tsx', source: shell },
      ]),
      [],
      'navigation pushes viewPath(viewId), which is exactly what the router registers',
    );
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('a product with no router is not a product with broken routes', () => {
  assert.deepEqual(
    unregisteredRouteTargets([
      { relativePath: 'client/src/pages/Home.tsx', source: '<a href="/sobre">Sobre</a>' },
    ]),
    [],
  );
});

// Anything the host serves is a missing file when it 404s, not a missing route, and
// pointing the repair at App.tsx would send it to the wrong file.
test('host-served paths, hashes and external links are not route claims', () => {
  assert.deepEqual(
    navigationTargets(`
      <a href="/">Início</a>
      <a href="#conteudo">Pular</a>
      <a href="https://example.gov.br/edital">Edital</a>
      <a href="mailto:memorial@example.gov.br">E-mail</a>
      <a href="/assets/mapa.pdf">Mapa</a>
      <a href="/api/memorials">JSON</a>
      <a href="/images/hero.jpg">Foto</a>
      <a href="/memorial-detail?slug=x">Memorial</a>
    `),
    ['/memorial-detail'],
    'only the one path the router is meant to answer for survives',
  );
});

test('wouter pattern shapes are matched the way wouter matches them', () => {
  assert.ok(patternMatchesTarget('/memorial/:slug', '/memorial/joao-batista-da-silva'));
  assert.ok(patternMatchesTarget('/memorial/:slug', '/memorial/${}'));
  assert.ok(patternMatchesTarget('/admin/*', '/admin/memoriais/novo'), 'a catch-all covers depth');
  assert.ok(patternMatchesTarget('/memorial/:slug?', '/memorial'), 'an optional segment may be absent');
  assert.ok(!patternMatchesTarget('/memorial', '/memorial/joao'), 'a leaf route is not a prefix');
  assert.ok(!patternMatchesTarget('/memorial/:slug', '/tributes/joao'));
  assert.ok(!patternMatchesTarget('/', '/memorial'), 'the index route answers for one path');
});

// The gate names the broken link only after a run has already shipped it. The rule that
// stops it being written belongs in the always-read guidance too, ahead of the failure.
test('the always-read guidance says a link must match a declared route', async () => {
  const guidance = await readFile(
    new URL('../references/interaction-integrity.md', import.meta.url),
    'utf8',
  );

  assert.match(guidance, /An in-app link is a claim about the router/u);
  assert.match(guidance, /must be matched by a declared `<Route path>`/u);
  assert.match(
    guidance,
    /the scaffold registers one route per contracted View, `\/<viewId>`, and nothing else/u,
    'the batch has to know which paths already exist before it invents one',
  );
  assert.match(guidance, /open the record inside its View/u, 'and the repair that needs no new route');
});
