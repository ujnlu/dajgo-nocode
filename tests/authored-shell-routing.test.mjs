import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { materializeAuthoredFamilySlices } from '../packages/shared/scripts/manus-app-workflow.mjs';

// The recorded digital-memorial-portal run shipped ten families stacked inside one
// <main>, with every View path registered against the same shell -- so the landing
// page was hero + detail + gallery + timeline + comments + three submit forms + two
// tribute walls, and every route rendered exactly that. Browser QA passed it: the
// pathname changed and each View's marker was on the page, which stacking satisfies.

const FAMILIES = [
  { id: 'family-home', implementationPath: 'client/src/pages/families/family-home.tsx' },
  { id: 'family-memorial', implementationPath: 'client/src/pages/families/family-memorial.tsx' },
  { id: 'family-photos', implementationPath: 'client/src/pages/families/family-photos.tsx' },
];
const ASSIGNMENTS = [
  { viewId: 'portal-home', familyId: 'family-home' },
  { viewId: 'portal-memorial', familyId: 'family-memorial' },
  { viewId: 'portal-photos', familyId: 'family-photos' },
];

async function scaffoldShell({ families = FAMILIES, assignments = ASSIGNMENTS } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'authored-shell-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        name: 'Memorial Digital',
        audience: 'toc',
        views: assignments.map(item => ({ id: item.viewId, type: 'EntityList', entity: 'Memorial' })),
        navigation: assignments.map(item => ({ view: item.viewId, label: item.viewId })),
        entities: [{ name: 'Memorial', fields: [{ name: 'fullName' }] }],
      },
    }),
  );
  const created = await materializeAuthoredFamilySlices(root, {
    authoring: 'ai-authored',
    families,
    assignments,
  });
  const shell = await readFile(path.join(root, 'client/src/pages/Home.tsx'), 'utf8');
  return { root, created, shell };
}

test('the authored shell renders one family per path, not all of them at once', async () => {
  const { root, shell } = await scaffoldShell();
  try {
    assert.match(shell, /const FAMILY_BY_VIEW: Record<string, string>/u);
    assert.match(shell, /"portal-memorial": "family-memorial"/u);
    assert.match(shell, /const DEFAULT_FAMILY = "family-home"/u, 'the first family owns /');

    for (const suffix of ['Home', 'Memorial', 'Photos']) {
      assert.match(
        shell,
        new RegExp(`activeFamily === "family-${suffix.toLowerCase()}" \\? <Family${suffix} /> : null`, 'u'),
        `family-${suffix.toLowerCase()} must render only on its own path`,
      );
    }
    // The defect this replaces: a bare mount renders that family on every route.
    assert.doesNotMatch(shell, /^\s*<FamilyMemorial \/>\s*$/mu);
    assert.match(shell, /const \[location\] = useLocation\(\);/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

// The shell used to arrive as finished chrome and therefore shipped as finished
// chrome. Nothing it emits may paint: no className, no nav, no persona control, no
// layout. What it still owes the batch is the material and the contract.
test('the scaffolded shell paints nothing', async () => {
  const { root, shell } = await scaffoldShell();
  try {
    assert.doesNotMatch(shell, /className=/u, 'the shell must not decide how anything looks');
    assert.doesNotMatch(shell, /<nav\b/u, 'navigation is the product\'s own information architecture');
    // The markers are named in the contract comment and rendered nowhere: the batch
    // decides what carries them.
    assert.doesNotMatch(shell, /data-role-switcher="true"/u);
    assert.doesNotMatch(shell, /<a\b|<button\b|<select\b|<label\b/u, 'the shell renders no controls');
    assert.match(shell, /const NAVIGATION = /u, 'the destinations still arrive as data');
    assert.match(shell, /const viewPath = /u);
    assert.match(shell, /data-view-target=\{item\.viewId\}/u, 'the contract names the marker the batch must render');
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

// One family owning several Views is a single page by construction; routing it would
// hide Views the family deliberately renders together.
test('a single-family shell keeps its plain mount', async () => {
  const families = [FAMILIES[0]];
  const assignments = [
    { viewId: 'portal-home', familyId: 'family-home' },
    { viewId: 'portal-memorial', familyId: 'family-home' },
  ];
  const { root, shell } = await scaffoldShell({ families, assignments });
  try {
    assert.doesNotMatch(shell, /FAMILY_BY_VIEW/u);
    assert.match(shell, /<FamilyHome \/>/u);
    assert.doesNotMatch(shell, /useLocation/u, 'an unrouted shell needs no router binding');
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('the shell guidance no longer tells the batch to mount every slice', async () => {
  const { root, shell } = await scaffoldShell();
  try {
    assert.doesNotMatch(shell, /keep every family slice mounted/u);
    assert.match(shell, /one branch per slice/u);
    assert.match(shell, /endless column/u, 'the rule must carry the reason it exists');
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
