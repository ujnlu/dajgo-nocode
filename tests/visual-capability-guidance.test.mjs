import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// The recipe grew from three enums to a per-view surface map, and the instructions that
// tell the model what it may change are what decides whether any of it gets used. Both
// said "tone, density and headerLayout" long enough to be wrong, which is the same
// failure as an unmounted chrome: a capability nobody is told about is not a capability.

const read = url => readFile(new URL(url, import.meta.url), 'utf8');

test('the always-loaded Skill names the per-view surface map', async () => {
  const skill = await read('../SKILL.md');

  assert.match(skill, /surfaces\[viewId\]/u);
  assert.match(skill, /region\.className/u);
  assert.match(skill, /app-chrome\.tsx/u, 'the header is the batch\'s too');
  // The bounded recipe is gone: nothing may tell the model to pick from it again.
  assert.doesNotMatch(skill, /`tone`, `density`, and `headerLayout`/u);
  assert.doesNotMatch(skill, /bounded tone/u);
});

test('the implementation brief tells the batch the same thing', async () => {
  const workflow = await read('../packages/shared/scripts/manus-app-workflow.mjs');
  const rules = /rules: \[([\s\S]*?)\],\n    \},\n  \};/u.exec(workflow)?.[1] ?? '';

  assert.match(rules, /surfaces\[viewId\]/u, 'the brief still describes the old three-key recipe');
  assert.match(rules, /export a surfaces map/u, 'the takeover is unreachable if unmentioned');
});

test('the chrome file the model opens explains its own reach', async () => {
  const createApp = await read('../packages/shared/scripts/create-vite-app.mjs');

  assert.match(createApp, /surfaces\[viewId\]/u);
  assert.match(createApp, /export a surfaces map from this file, keyed by view id/u);
  assert.match(createApp, /useViewRecords/u, 'a replacement with no bindings is not a replacement');
});

// Statements that outlive the rule they describe are how the model kept picking three
// enum values after `surfaces` existed. These three said the opposite of what the
// pipeline now does.
test('nothing in the Skill contradicts what the batch may write', async () => {
  const skill = await read('../SKILL.md');

  assert.doesNotMatch(skill, /hand-rolled markup for a mapped View is not a delivery option/u);
  assert.doesNotMatch(skill, /both gates/u, 'the indexed-controls gate is gone; one gate remains');
  assert.doesNotMatch(skill, /INDEXED_CONTROLS_REQUIRED/u);
  assert.doesNotMatch(skill, /the only place a compiled app's visual range lives/u);
});
