// `extend` writes the authorities its own help documents, not four of the six.
//
// The scoping loop built each grant from an object literal naming `read`, `create`,
// `update` and `delete`. `payloadHelp('extend')` documents the grant as
// `{ read, create, update, delete, actions?, transitions? }` and its note spells out that
// those last two are "two more authorities beside the four CRUD verbs, neither implied by
// any of them or by each other". A caller who wrote what the help told them to write had
// both silently dropped -- and `regrants` counted the entities it had scoped, so the
// answer reported the grant as applied.
//
// Measured on a delivered Portuguese fitness console. `WorkoutPlan` declares
// draft -> active -> completed -> archived, the trainer held `update: true`, and `extend`
// was handed `transitions: true` on it. The result read `regrants: {trainer: 3,
// student: 1}`; the regenerated `plan.ts` carried neither key; every transition control
// rendered permanently disabled and `manusDomain.transition` answered
// `403 Role is not allowed to run transition Ativar plano on WorkoutPlan`. The run
// hand-patched the compiled plan, and the next `extend` call overwrote the patch.
//
// The last test here is the drift guard: it reads the key list out of the documented
// shape rather than repeating it, so the help and the code cannot disagree again without
// failing.

import assert from 'node:assert/strict';
import test from 'node:test';

import { scopedRoleGrants } from '../scripts/extend-contract.mjs';
import { payloadHelp } from '../scripts/payload-help.mjs';

const ENTITIES = new Set(['WorkoutPlan', 'StudentProfile']);

test('a granted lifecycle authority reaches the contract', () => {
  const scoped = scopedRoleGrants({
    WorkoutPlan: {
      read: true, create: true, update: true, delete: true, transitions: true, actions: true,
    },
  }, ENTITIES);

  assert.equal(scoped.WorkoutPlan.transitions, true, 'transitions was dropped');
  assert.equal(scoped.WorkoutPlan.actions, true, 'actions was dropped');
});

test('the array form survives, because it says which targets and a boolean would widen it', () => {
  const scoped = scopedRoleGrants({
    WorkoutPlan: { read: true, transitions: ['active', 'completed'] },
  }, ENTITIES);

  assert.deepEqual(scoped.WorkoutPlan.transitions, ['active', 'completed']);
});

test('a grant that says nothing about them still denies them', () => {
  const scoped = scopedRoleGrants({ StudentProfile: { read: true, update: true } }, ENTITIES);

  assert.equal('transitions' in scoped.StudentProfile, false);
  assert.equal('actions' in scoped.StudentProfile, false);
  // The four verbs stay booleans, which is what every reader downstream indexes.
  assert.deepEqual(scoped.StudentProfile, {
    read: true, create: false, update: true, delete: false,
  });
});

test('an entity the contract does not declare is skipped rather than invented', () => {
  const scoped = scopedRoleGrants({ Nowhere: { read: true, transitions: true } }, ENTITIES);

  assert.deepEqual(scoped, {});
});

test('every authority the help documents is one this writes', () => {
  const shape = payloadHelp('extend').shape;
  const grant = /roles\?: \{ <roleId>: \{ <Entity>: \{([^}]*)\}/u.exec(shape);
  assert.ok(grant, `the documented \`roles\` grant shape moved: ${shape}`);
  const documented = grant[1].split(',').map(key => key.trim().replace(/\?$/u, '')).filter(Boolean);
  assert.ok(documented.length >= 6, `expected six authorities, read ${documented.join(', ')}`);

  const written = scopedRoleGrants(
    { WorkoutPlan: Object.fromEntries(documented.map(key => [key, true])) },
    ENTITIES,
  ).WorkoutPlan;

  assert.deepEqual(
    Object.keys(written).sort(),
    [...documented].sort(),
    'the help and the scoping loop disagree about what a grant may say',
  );
});

// 行级范围是授权，`=== true` 把它读成了拒绝。
//
// `derive` 的四个动词记录在案可以是 `true`/`false`，也可以是一句归属表达式
// （`"record.ownerId == user.id"`），适配器的 `isScopedPermission` 逐行折它。这里每个不是
// `true` 的值都塌成 `false`，而这个循环是**替换**实体的整份授权、不是并进去，所以调用方为了
// 加一个 `actions` 必须把 `read` 一起重写一遍 —— 重写成那句表达式，角色就从「只看自己的」变成
// 「什么都看不到」。症状和这个文件里其他几条一样：`regrants` 把它算作已作用，回答显示已应用。
test('a row-scope expression survives as the grant it is, not as a refusal', () => {
  const scoped = scopedRoleGrants({
    WorkoutPlan: { read: 'record.ownerId == user.id', update: 'record.ownerId == user.id', actions: ['activate'] },
  }, ENTITIES);

  assert.equal(scoped.WorkoutPlan.read, 'record.ownerId == user.id');
  assert.equal(scoped.WorkoutPlan.update, 'record.ownerId == user.id');
  assert.deepEqual(scoped.WorkoutPlan.actions, ['activate']);
  // 没说的动词照旧是拒绝，空串和非字符串也是 —— 它们都不是运行时能求值的范围。
  assert.equal(scoped.WorkoutPlan.create, false);
  assert.equal(scopedRoleGrants({ WorkoutPlan: { read: '' } }, ENTITIES).WorkoutPlan.read, false);
  assert.equal(scopedRoleGrants({ WorkoutPlan: { read: 1 } }, ENTITIES).WorkoutPlan.read, false);
});
