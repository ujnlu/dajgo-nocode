import test from 'node:test';
import assert from 'node:assert/strict';
import { routedPageFile } from '../scripts/page-projection.mjs';

// A route is a line in `App.tsx`, and this gate used to build the page path from the
// View id instead of reading it. A measured run authored `pages/PlateSearchConsole.tsx`,
// pointed `<Route path="/plate-search">` at it, and then reverted
// `pages/views/plate-search.tsx` to the generated pass-through to clear the four
// findings raised against the authored page. Every check then read a file the product no
// longer renders: the gate went green over a page that had none of the guards.
const SHELL = `
import PlateSearchConsole from '@/pages/PlateSearchConsole';
import ResidentVehiclesView from '@/pages/views/resident-vehicles';
import LegacyView from '@/pages/views/legacy';
function Router() {
  return (
    <Switch>
      <Route path="/plate-search" component={PlateSearchConsole} />
      <Route path="/resident-vehicles" component={ResidentVehiclesView} />
      <Route path="/report/reserve"><LegacyView /></Route>
    </Switch>
  );
}
`;

const FILES = {
  'client/src/App.tsx': SHELL,
  'client/src/pages/PlateSearchConsole.tsx': 'authored',
  'client/src/pages/views/plate-search.tsx': 'generated pass-through nothing imports',
  'client/src/pages/views/resident-vehicles.tsx': 'generated pass-through',
  'client/src/pages/views/legacy.tsx': 'generated pass-through',
};
const read = async relative => FILES[relative] ?? null;

test('a rerouted View is read at the file its route actually renders', async () => {
  assert.equal(
    await routedPageFile('.', { id: 'plate-search', path: '/plate-search' }, { readSource: read }),
    'client/src/pages/PlateSearchConsole.tsx',
    'the authored page is the one the product opens; the pass-through is dead code',
  );
});

test('a View nobody rerouted still resolves to its own page file', async () => {
  assert.equal(
    await routedPageFile('.', { id: 'resident-vehicles', path: '/resident-vehicles' }, { readSource: read }),
    'client/src/pages/views/resident-vehicles.tsx',
  );
});

// `<Route path="/x"><Component /></Route>` is the other spelling the shell writes, and a
// resolution that only matched `component={...}` would fall back to the page file for it
// — silently right today and silently wrong the moment a run reroutes one of these.
test('the child-element route spelling resolves too', async () => {
  assert.equal(
    await routedPageFile('.', { id: 'report-reserve', path: '/report/reserve' }, { readSource: read }),
    'client/src/pages/views/legacy.tsx',
  );
});

// Every unresolvable shape falls back to where this looked before, because a gate that
// reads nothing is worse than one that reads the conventional file.
test('an unreadable shell, an unrouted View and a missing import all fall back', async () => {
  const view = { id: 'plate-search', path: '/plate-search' };
  assert.equal(
    await routedPageFile('.', view, { readSource: async () => null }),
    'client/src/pages/views/plate-search.tsx',
  );
  assert.equal(
    await routedPageFile('.', { id: 'unrouted', path: '/unrouted' }, { readSource: read }),
    'client/src/pages/views/unrouted.tsx',
  );
  assert.equal(
    await routedPageFile('.', view, {
      readSource: async relative => (relative === 'client/src/App.tsx'
        ? '<Route path="/plate-search" component={Missing} />'
        : null),
    }),
    'client/src/pages/views/plate-search.tsx',
  );
});

// The reroute has to be invisible to a *commented-out* route, or a shell that documents
// an old wiring in a comment reports against a file nothing renders.
test('a commented-out route does not reroute the page', async () => {
  assert.equal(
    await routedPageFile('.', { id: 'plate-search', path: '/plate-search' }, {
      readSource: async relative => (relative === 'client/src/App.tsx'
        ? `import PlateSearchConsole from '@/pages/PlateSearchConsole';\n`
          + `// <Route path="/plate-search" component={PlateSearchConsole} />`
        : FILES[relative] ?? null),
    }),
    'client/src/pages/views/plate-search.tsx',
  );
});
