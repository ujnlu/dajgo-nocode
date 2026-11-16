import test from 'node:test';
import assert from 'node:assert/strict';
import { restartCost } from '../scripts/scaffold.mjs';

// forge decides a page is somebody's work by the absence of its own placeholder marker.
// Every page this skill writes is a three-line pass-through to `ViewRenderer` and carries
// no marker, so `scaffold --restart` handed a measured 13-entity run a `restore` list of
// sixteen files — fourteen generated pass-throughs plus `App.tsx` and `index.css` — and
// told it to copy each one back by hand over a contract that had just been re-derived.
const PASS_THROUGH = `import { ViewRenderer } from '@/view-renderer/ViewRenderer';
export default function Page() { return <ViewRenderer viewId="client-list" />; }
`;
const BESPOKE = `import { ReadGate } from '@/business';
export default function Page() { return <ReadGate entity="Testimonial"><Hero /></ReadGate>; }
`;

const views = ['client-list', 'exercise-list', 'food-list', 'routine-list'];
const restarted = () => ({
  movedTo: '/run/app/generated-app.interrupted-1',
  authoredPages: [...views.map(id => `${id}.tsx`), 'landing.tsx'],
  restore: [
    ...views.map(id => ({ path: `client/src/pages/views/${id}.tsx`, what: 'an authored page' })),
    { path: 'client/src/pages/views/landing.tsx', what: 'an authored page' },
    { path: 'client/src/App.tsx', what: 'the shell and its routes' },
    { path: 'client/src/index.css', what: 'the chosen design, as implemented' },
    { path: 'industry/fixture-plan.json', what: 'the authored records' },
  ],
});
const sources = {
  'client/src/pages/views/landing.tsx': BESPOKE,
};
const read = file => Promise.resolve(sources[file] ?? PASS_THROUGH);

test('a restart does not ask for the pages this flow rewrites on every run', async () => {
  const cost = await restartCost(restarted(), { readSource: read });
  const kept = cost.restore.map(entry => entry.path);

  // The four pass-throughs and the shell are gone: the next `nocode scaffold` writes them.
  for (const id of views) assert.ok(!kept.includes(`client/src/pages/views/${id}.tsx`), id);
  assert.ok(!kept.includes('client/src/App.tsx'), 'the compiler owns the shell here');
  assert.equal(cost.regenerated.files.length, 5);

  // What survives is what genuinely does not regenerate: a page somebody replaced, the
  // stylesheet, and the reviewed records.
  assert.deepEqual(kept, [
    'client/src/pages/views/landing.tsx',
    'client/src/index.css',
    'industry/fixture-plan.json',
  ]);
  // And the reason the dropped ones are dangerous rather than merely redundant — forge's
  // own instruction says a page for a View the re-derived contract lost must be rewritten.
  assert.match(cost.regenerated.why, /Do not copy them back/u);
  assert.match(cost.RESTORE, /nocode fixtures/u);
});

test('a restart that costs nothing says so instead of listing files', async () => {
  const generatedOnly = restarted();
  generatedOnly.restore = generatedOnly.restore.filter(entry =>
    entry.path.startsWith('client/src/pages/views/') && entry.path !== 'client/src/pages/views/landing.tsx');
  const cost = await restartCost(generatedOnly, { readSource: read });
  assert.equal(cost.restore, undefined);
  assert.equal(cost.RESTORE, undefined);
  assert.match(cost.RESTART_COST, /nothing to copy back/u);
});

test('a restart forge found nothing in is passed through untouched', async () => {
  const bare = { movedTo: '/run/app/generated-app.interrupted-1', authoredPages: [] };
  assert.deepEqual(await restartCost(bare, { readSource: read }), bare);
  assert.equal(await restartCost(null), null);
});
