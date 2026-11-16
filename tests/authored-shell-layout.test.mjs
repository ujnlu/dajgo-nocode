import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { materializeAuthoredFamilySlices } from '../packages/shared/scripts/manus-app-workflow.mjs';

// Two questions, one file. Under `contract` visual authority the authored shell must
// build the topology the pack declared -- it used to ignore app.layout entirely and
// always emit persona row / nav row / main. Under the default `model` authority the
// declared topology is the contract's opinion, not an instruction, so the shell stays
// a neutral skeleton and the model picks the shape itself.

const FAMILIES = [
  { id: 'family-home', implementationPath: 'client/src/pages/families/family-home.tsx' },
  { id: 'family-detail', implementationPath: 'client/src/pages/families/family-detail.tsx' },
];
const ASSIGNMENTS = [
  { viewId: 'portal-home', familyId: 'family-home' },
  { viewId: 'portal-detail', familyId: 'family-detail' },
];

async function scaffoldShell(layout, visualAuthority = 'contract') {
  const root = await mkdtemp(path.join(tmpdir(), 'authored-layout-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/execution-profile.json'),
    JSON.stringify({ schemaVersion: 2, level: 'standard', visualAuthority }),
  );
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        name: 'Memorial Digital',
        audience: 'toc',
        ...(layout ? { layout } : {}),
        views: ASSIGNMENTS.map(item => ({ id: item.viewId, type: 'EntityList', entity: 'Memorial' })),
        navigation: ASSIGNMENTS.map(item => ({ view: item.viewId, label: item.viewId })),
        entities: [{ name: 'Memorial', fields: [{ name: 'fullName' }] }],
      },
    }),
  );
  await materializeAuthoredFamilySlices(root, {
    authoring: 'ai-authored',
    families: FAMILIES,
    assignments: ASSIGNMENTS,
  });
  const shell = await readFile(path.join(root, 'client/src/pages/Home.tsx'), 'utf8');
  return { root, shell };
}

for (const layout of ['sidebar-left', 'sidebar-right', 'top-nav']) {
  test(`a declared ${layout} arrives as an instruction, not as a rail`, async () => {
    const { root, shell } = await scaffoldShell(layout);
    try {
      assert.match(shell, new RegExp(`the contract declares layout:${layout}`, 'u'));
      assert.doesNotMatch(shell, /<aside|<nav\b/u, 'the shell builds no chrome of its own');
      assert.doesNotMatch(shell, /className=/u, 'and paints no topology');
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
}

test('a contract declaring no layout says nothing about layout', async () => {
  const { root, shell } = await scaffoldShell(undefined);
  try {
    assert.doesNotMatch(shell, /<aside/u);
    assert.doesNotMatch(shell, /the contract declares layout/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

// The declared topology is the contract's opinion about how the product should open.
// Model authority is the default, and it does not get to impose one.
test('model visual authority ignores the declared topology and hands the shape over', async () => {
  const { root, shell } = await scaffoldShell('sidebar-right', 'model');
  try {
    assert.doesNotMatch(shell, /<aside/u);
    assert.doesNotMatch(shell, /lg:grid-cols-/u);
    assert.doesNotMatch(shell, /layout:sidebar-right/u);
    assert.match(shell, /how this product looks is your call/u);
    assert.match(shell, /no theme-token, component-adoption/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('model authority is what a profile-less app gets', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'authored-layout-default-'));
  try {
    await mkdir(path.join(root, 'industry'), { recursive: true });
    await writeFile(
      path.join(root, 'industry/final-app-definition.json'),
      JSON.stringify({
        app: {
          name: 'Memorial Digital',
          audience: 'toc',
          layout: 'sidebar-left',
          views: ASSIGNMENTS.map(item => ({ id: item.viewId, type: 'EntityList', entity: 'Memorial' })),
          navigation: ASSIGNMENTS.map(item => ({ view: item.viewId, label: item.viewId })),
          entities: [{ name: 'Memorial', fields: [{ name: 'fullName' }] }],
        },
      }),
    );
    await materializeAuthoredFamilySlices(root, {
      authoring: 'ai-authored',
      families: FAMILIES,
      assignments: ASSIGNMENTS,
    });
    const shell = await readFile(path.join(root, 'client/src/pages/Home.tsx'), 'utf8');
    assert.doesNotMatch(shell, /lg:grid-cols-/u, 'no execution profile still means the model owns the look');
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('the shell tells the batch the design is unbuilt, and which topology to honour', async () => {
  const { root, shell } = await scaffoldShell('sidebar-right');
  try {
    assert.match(shell, /the contract declares layout:sidebar-right/u);
    // The scaffolded stack used to read as the design, so it shipped as the design.
    assert.match(shell, /This shell is deliberately unbuilt/u);
    assert.match(shell, /every visual decision in it is yours/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
