import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  authoredRouterWithViewPaths,
  materializeAuthoredFamilySlices,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

const TEMPLATE_ROUTER = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/templates/web-db-user/client/src/App.tsx',
);

const PLAN = {
  authoring: 'ai-authored',
  families: [{ id: 'memorial', implementationPath: 'client/src/pages/families/Memorial.tsx' }],
  assignments: [
    { familyId: 'memorial', viewId: 'memorial-directory' },
    { familyId: 'memorial', viewId: 'memorial-detail' },
  ],
};

async function scaffold() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'shell-route-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        views: [{ id: 'memorial-directory' }, { id: 'memorial-detail' }],
        navigation: [
          { view: 'memorial-directory', label: '纪念馆' },
          { view: 'memorial-detail', label: '详情' },
        ],
      },
    }),
  );
  await writeFile(path.join(root, 'client/src/App.tsx'), await readFile(TEMPLATE_ROUTER, 'utf8'));
  await materializeAuthoredFamilySlices(root, PLAN);
  return root;
}

// Browser QA clicks every navigation destination and reads new URL(page.url()).pathname
// before and after. The scaffold shipped href="#viewId": a hash never changes a
// pathname, so every authored app failed "<view> URL did not change" on every
// destination and "reused the route path from <first>" on all but the first -- for
// building exactly what the scaffold handed it.
test('the route contract reaches the batch that writes the navigation', async () => {
  const shell = await readFile(path.join(await scaffold(), 'client/src/pages/Home.tsx'), 'utf8');

  // The shell no longer renders destinations, so the rule that used to be enforced by
  // emitting them is stated instead -- including the anchor that fails it, because
  // href="#viewId" never changes a pathname and is the shape a batch reaches for.
  assert.doesNotMatch(shell, /<a\b/u, 'the shell renders no destinations');
  assert.match(shell, /setLocation\(viewPath\(item\.viewId\)\)/u);
  assert.match(shell, /in-page anchor \(href="#viewId"\) fails every destination/u);
  assert.match(
    shell,
    /const viewPath = \(viewId: string\) => '\/' \+ encodeURIComponent\(viewId\)/u,
    'the path convention must match the compiled path and the QA declaredPath',
  );
});

// The QA check is `endPath !== startPath` against declaredPath `/${viewId}`. This
// pins the produced path to that exact shape rather than to a convention that could
// drift away from the collector.
test('the pushed path is the one browser QA declares', () => {
  const viewPath = viewId => `/${encodeURIComponent(viewId)}`;

  for (const viewId of ['memorial-directory', 'orders', 'a-b-c']) {
    assert.equal(viewPath(viewId), `/${viewId}`);
  }
});

// Pushing a path the router does not know renders NotFound on reload: a QA pass
// bought with a broken deep link.
test('every View path is registered against the shell', async () => {
  const router = await readFile(path.join(await scaffold(), 'client/src/App.tsx'), 'utf8');

  assert.match(router, /<Route path=\{"\/memorial-directory"\} component=\{Home\} \/>/u);
  assert.match(router, /<Route path=\{"\/memorial-detail"\} component=\{Home\} \/>/u);
  assert.ok(
    router.indexOf('/memorial-detail') < router.indexOf('component={NotFound}'),
    'view routes must precede the fallback or wouter never reaches them',
  );
});

test('registering routes twice does not duplicate them', async () => {
  const source = await readFile(TEMPLATE_ROUTER, 'utf8');
  const once = authoredRouterWithViewPaths(source, ['orders']);

  assert.equal(authoredRouterWithViewPaths(once, ['orders']), null);
});

// The registration is a string insertion against the template's own 404 route. If the
// template moves that line, routes stop being registered and the only symptom is a
// deep link that 404s after a QA run that passed.
test('the template still carries the anchor the registration inserts against', async () => {
  const source = await readFile(TEMPLATE_ROUTER, 'utf8');

  assert.ok(
    source.includes('      <Route path={"/404"} component={NotFound} />'),
    'template router changed; authoredRouterWithViewPaths needs a new anchor',
  );
  assert.notEqual(authoredRouterWithViewPaths(source, ['orders']), null);
});

async function scaffoldFor(audience) {
  const root = await mkdtemp(path.join(os.tmpdir(), `stub-${audience}-`));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        audience,
        views: [{ id: 'orders', type: 'EntityList', entity: 'Order', columns: ['name', 'status'] }],
        navigation: [{ view: 'orders', label: '订单' }],
      },
    }),
  );
  await writeFile(path.join(root, 'client/src/App.tsx'), await readFile(TEMPLATE_ROUTER, 'utf8'));
  await materializeAuthoredFamilySlices(root, {
    authoring: 'ai-authored',
    families: [
      { id: 'ops', renderKey: 'family:ops', implementationPath: 'client/src/pages/families/Ops.tsx' },
    ],
    assignments: [{ familyId: 'ops', viewId: 'orders' }],
  });
  return readFile(path.join(root, 'client/src/pages/families/Ops.tsx'), 'utf8');
}

// The collector locates every View with [data-view-id] and fails "did not render its
// declared View identity" when it is absent. The stub stamped data-page-family and
// data-visual-contract but not this one, so the marker existed only in prose.
test('the stub stamps the identity browser QA looks a View up by', async () => {
  const slice = await scaffoldFor('toc');

  assert.match(slice, /data-view-id="orders"/u);
  assert.match(slice, /data-visual-contract="layout:orders responsive:orders"/u);
});

// data-domain-signature is read only when the audience is not toc, and its value is a
// pure function of the View contract -- so it is computed here rather than asked for.
test('a toB stub carries the domain signature the collector will compare', async () => {
  const { domainSignature } = await import(
    '../packages/shared/scripts/browser-qa-collector.mjs'
  );
  const expected = domainSignature({
    id: 'orders',
    type: 'EntityList',
    entity: 'Order',
    columns: ['name', 'status'],
  });

  assert.match(await scaffoldFor('tob'), new RegExp(`data-domain-signature="${expected}"`, 'u'));
});

test('a toC stub carries no domain signature, because nothing reads one', async () => {
  const slice = await scaffoldFor('toc');

  assert.doesNotMatch(slice, /data-domain-signature=/u, 'nothing reads it for a toc audience');
  assert.doesNotMatch(
    slice.slice(0, slice.indexOf('export default')),
    /data-domain-signature/u,
    'and the comment must not ask a toc batch to keep a marker no gate reads',
  );
});

test('the stub comment names every marker it stamps', async () => {
  const tob = await scaffoldFor('tob');

  for (const marker of ['data-visual-contract', 'data-view-id', 'data-domain-signature']) {
    assert.ok(
      tob.slice(0, tob.indexOf('export default')).includes(marker),
      `${marker} is stamped but never explained, so a rewrite drops it`,
    );
  }
});
