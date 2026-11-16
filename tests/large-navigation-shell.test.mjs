import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { materializeAuthoredFamilySlices } from '../packages/shared/scripts/manus-app-workflow.mjs';
import {
  LARGE_NAVIGATION_THRESHOLD,
  largeNavigationFailures,
} from '../packages/shared/scripts/navigation-shape.mjs';

// A recorded run (skillBuild 1.64.0+ba8b7920820c) died in a loop here: complete-release
// reported "Large navigation requires grouped search, accessible coverage counts, and
// selection reset behavior", context-brief returned the same fingerprint with
// nextCommand null, and the retry reproduced it. The compiled shell had emitted all
// three since it was written; the authored shell emitted a flat link row, so there was
// nothing in the scaffold to repair from. The scaffold must now hand the batch a shell
// the gate already accepts.

const FAMILIES = [
  { id: 'family-home', implementationPath: 'client/src/pages/families/family-home.tsx' },
  { id: 'family-ops', implementationPath: 'client/src/pages/families/family-ops.tsx' },
];

function assignments(count) {
  return Array.from({ length: count }, (_unused, index) => ({
    viewId: `view-${index + 1}`,
    familyId: index % 2 === 0 ? 'family-home' : 'family-ops',
  }));
}

const VIEW_TYPES = ['Dashboard', 'EntityList', 'KanbanBoard', 'CalendarView', 'ChartView', 'EntityForm'];

async function scaffoldShell(viewCount) {
  const items = assignments(viewCount);
  const root = await mkdtemp(path.join(tmpdir(), 'large-nav-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        name: 'Ops',
        audience: 'tob',
        views: items.map((item, index) => ({
          id: item.viewId,
          type: VIEW_TYPES[index % VIEW_TYPES.length],
          entity: 'Record',
        })),
        navigation: items.map(item => ({ view: item.viewId, label: `模块 ${item.viewId}` })),
        entities: [{ name: 'Record', fields: [{ name: 'title' }] }],
      },
    }),
  );
  await materializeAuthoredFamilySlices(root, {
    authoring: 'ai-authored',
    families: FAMILIES,
    assignments: items,
  });
  const shell = await readFile(path.join(root, 'client/src/pages/Home.tsx'), 'utf8');
  return { root, shell, count: viewCount };
}

test('a large navigation is handed to the batch as a requirement, not as a directory', async () => {
  const { root, shell, count } = await scaffoldShell(LARGE_NAVIGATION_THRESHOLD + 4);
  try {
    // The scaffold used to pre-satisfy this gate by shipping a module directory --
    // search box, grouped sections, "N of M features" -- to every audience, which is
    // an operator affordance a consumer product should never open with. The gate now
    // reports against the batch's own chrome; what the shell owes it is the material
    // and a requirement that names all three parts.
    assert.equal(largeNavigationFailures(shell, count, { shellPath: 'Home.tsx' }).length, 1);
    assert.match(shell, new RegExp(`more than ${LARGE_NAVIGATION_THRESHOLD} destinations`, 'u'));
    // The sentence names what the input must carry now: asking for a search input and
    // naming only one of its two markers is what sent a run into the repair loop.
    assert.match(shell, /search input carrying data-search-target/u);
    assert.match(shell, /grouped sections, an aria-live count carrying data-navigation-total/u);
    assert.match(shell, /clears the query/u);
    assert.match(shell, /const NAVIGATION = /u, 'and the destinations themselves, grouped');
    assert.match(shell, /"group":/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('a small navigation keeps the flat row and imports no React state', async () => {
  const { root, shell, count } = await scaffoldShell(4);
  try {
    assert.deepEqual(largeNavigationFailures(shell, count), [], 'the gate does not apply below the threshold');
    assert.doesNotMatch(shell, /useState/u, 'an unused React import would fail the batch lint');
    assert.doesNotMatch(shell, /data-navigation-total/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('the failure names which requirement is missing, and a file to open', () => {
  const [failure] = largeNavigationFailures('<nav><a href="/a">a</a></nav>', 20, {
    shellPath: 'client/src/pages/Home.tsx',
  });
  assert.match(failure, /20 destinations/u);
  assert.match(failure, /search input/u);
  assert.match(failure, /grouped destinations/u);
  assert.match(failure, /coverage count/u);
  assert.match(failure, /client\/src\/pages\/Home\.tsx/u);
});

test('a shell missing only one requirement is told only about that one', () => {
  const almost = `
    <input type="search" aria-label="搜索业务模块" />
    <p aria-live="polite" data-navigation-total={12}>共 {12} 个功能</p>
    <nav><a data-view-target="x">x</a></nav>
  `;
  const [failure] = largeNavigationFailures(almost, 20);
  assert.match(failure, /grouped destinations/u);
  assert.doesNotMatch(failure, /search input/u);
  assert.doesNotMatch(failure, /coverage count/u);
});

test('the threshold itself is not off by one', () => {
  assert.deepEqual(largeNavigationFailures('<nav/>', LARGE_NAVIGATION_THRESHOLD), []);
  assert.equal(largeNavigationFailures('<nav/>', LARGE_NAVIGATION_THRESHOLD + 1).length, 1);
});

// The gate names the missing part only after a run has already failed it. A consumer-facing
// product restyles the scaffolded business chrome away -- the recorded 数字纪念馆 release
// rebuilt its header and lost the count element -- so the rule the restyle has to respect
// belongs in the always-read guidance too, ahead of the failure.
test('the always-read guidance names the three parts a restyle must keep', async () => {
  const guidance = await readFile(new URL('../references/interaction-integrity.md', import.meta.url), 'utf8');

  assert.match(guidance, /Above 12 contracted leaves the scaffolded directory is the accepted shape/u);
  assert.match(guidance, /restyling it must keep all three of its parts/u);
  assert.match(guidance, /`data-navigation-total` beside its visible total/u);
  assert.match(guidance, /Selecting a destination clears the query/u);
});

// Visual authority draws the line: the model decides what the product looks like, the
// industry pack informs what it means. A count from the business contract deciding that
// navigation must be a search box, grouped sections and an aria-live total is the
// contract deciding a design -- so it holds where the pack directs appearance and steps
// aside where the model does, the same way the active-surface layout rule does.
//
// Nothing is lost by stepping aside: browser QA clicks every declared destination and
// fails `has no reachable navigation control`, `URL did not change` and `did not render
// its declared View identity`, whatever shape the navigation takes.
test('the directory is a requirement under contract authority and a recommendation under model authority', async () => {
  const verifier = await readFile(
    new URL('../packages/shared/scripts/verify-generated-app.mjs', import.meta.url),
    'utf8',
  );
  const call = verifier.indexOf('...largeNavigationFailures(');
  const guard = verifier.lastIndexOf('visualAuthorityIsModel(executionProfile)', call);

  assert.ok(call > 0, 'the gate must still exist');
  assert.ok(guard > 0 && call - guard < 800, 'it must sit behind the visual-authority guard');
  assert.match(
    verifier.slice(guard - 120, call),
    /!consumerFacing && !visualAuthorityIsModel\(executionProfile\)/u,
  );
});

test('the guidance says which authority makes it binding', async () => {
  const guidance = await readFile(new URL('../references/interaction-integrity.md', import.meta.url), 'utf8');

  assert.match(guidance, /a recommendation rather than a requirement/u);
  assert.match(guidance, /A count from the contract does not decide what navigation looks like/u);
  assert.match(guidance, /`visualAuthority: contract` restores it as a requirement/u);
});

// A recorded run died in this loop: the scaffold asked for a navigation search input and
// named only one of the two markers it needs, the gate then failed on the other one
// without naming either, and the nearest guidance line describes result selectors --
// data-result-selector-group / data-result-selector-option, a different contract for tabs
// and filters. Four repair rounds tried aria-controls, data-result-region,
// data-result-selector and data-result-selector-group before the run was killed.
test('the requirement that asks for a search input names what the input must carry', async () => {
  const workflow = await readFile(
    new URL('../packages/shared/scripts/manus-app-workflow.mjs', import.meta.url),
    'utf8',
  );

  assert.match(workflow, /needs a search input carrying data-search-target/u);
  assert.match(workflow, /the same literal as data-search-results/u);
});

test('the failure names the pair it reads, and says which contract it is not', async () => {
  const verifier = await readFile(
    new URL('../packages/shared/scripts/verify-generated-app.mjs', import.meta.url),
    'utf8',
  );

  assert.match(verifier, /add data-search-target="<name>" to this input and data-search-results="<name>"/u);
  assert.match(
    verifier,
    /not the data-result-selector-group \/ data-result-selector-option contract/u,
    'the wrong markers are one grep away, so the failure has to rule them out',
  );
  assert.match(verifier, /no element carries data-search-results="\$\{searchTarget\}"/u);
  assert.match(verifier, /The two literals must match exactly/u);
});
