import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readdir, readFile } from 'node:fs/promises';

// Which field the fixture plan calls the lifecycle, and how many states it expects there.
//
// The plan used to answer by *name*: a declared `stateField`, or a field literally called
// `status`. Shipped packs mostly declare `stateField`, so the rule held there and the gap
// stayed invisible. A `forge derive`-authored contract declares none and names the field
// for its subject. A real Coffee contract carried seven lifecycle fields — `listingState`,
// `payState`, `state` — every one of them `type: 'status'`, not one of them named `status`.
// The plan resolved all seven to null and returned `expectedStates: []`.
//
// Empty is not an error downstream, it is a smaller number: the planner walks
// `expectedStates` to size a partition and falls back to three when it is empty, so a
// five-state roasting board was seeded with three records and shipped with two columns
// permanently empty — measured in a browser, 5 `[data-kanban-column]`, 3 records, "已入库 0"
// and "已报废 0". The state-coverage check in `ingest.mjs` compares against the same empty
// list, so nothing reported it.
//
// The rule the rest of the platform already uses is by *type*: `extend-contract.mjs`
// builds `CONTRACT.stateMachines` from `STATE_FIELD_TYPES`, and the board draws one column
// per state of the machine it finds. This file pins the plan to that rule.

const upstream = async () => {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { scripts } = await assetPaths();
  return import(path.join(scripts, 'generation-governance.mjs'));
};

test('a lifecycle field is found by type, not by being named "status"', async () => {
  const { createFixturePlan, stateFieldOf, STATE_FIELD_TYPES } = await upstream();

  // The shape `forge derive` actually writes: no `stateField`, no field called `status`.
  const definition = {
    app: {
      entities: [{
        name: 'RoastBatch',
        primaryField: 'batchNo',
        fields: [
          { name: 'batchNo', type: 'text' },
          { name: 'state', type: 'status', options: ['计划中', '烘焙中', '已冷却', '已入库', '已报废'] },
        ],
      }],
      views: [{ id: 'roast-board', type: 'Board', entity: 'RoastBatch' }],
    },
  };

  assert.equal(stateFieldOf(definition.app.entities[0]), 'state');
  assert.ok(STATE_FIELD_TYPES.has('status') && STATE_FIELD_TYPES.has('state') && STATE_FIELD_TYPES.has('lifecycle'));

  const entry = createFixturePlan(definition).entities.find(item => item.entity === 'RoastBatch');
  assert.ok(entry, 'the board\'s entity is planned');
  assert.equal(entry.stateField, 'state', 'the plan names the field the board partitions on');
  assert.equal(entry.expectedStates.length, 5, 'one expected state per option, so the board can fill five columns');

  // The regression this file exists for, stated as the number it was: three.
  assert.notEqual(entry.expectedStates.length, 0, 'an empty list is what silently sized the partition to three');
});

test('an explicit stateField still wins, and a lifecycle-free entity still resolves to null', async () => {
  const { stateFieldOf } = await upstream();
  assert.equal(
    stateFieldOf({ stateField: 'phase', fields: [{ name: 'state', type: 'status', options: ['a'] }, { name: 'phase', type: 'status', options: ['x'] }] }),
    'phase',
    'a declared stateField outranks the first typed field',
  );
  assert.equal(stateFieldOf({ fields: [{ name: 'title', type: 'text' }] }), null);
  assert.equal(stateFieldOf({}), null);
  assert.equal(stateFieldOf(undefined), null);
});

test('every shipped pack entity with a typed lifecycle field gets its states planned', async () => {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { createFixturePlan, STATE_FIELD_TYPES } = await upstream();
  const { packs } = await assetPaths();

  // The mirror, and the part that keeps the two rules from drifting again: for every
  // entity the *contract* validator would build a state machine for, the plan has to name
  // the same field. Resolved here from `STATE_FIELD_TYPES` directly, the way
  // `extend-contract.mjs` does, rather than by calling the plan's own resolver — a mirror
  // that asks one function to agree with itself holds in the broken case too. Under the
  // name-based rule 19 shipped pack entities land in `missed`.
  const contractRule = entity => entity.stateField
    ?? (entity.fields ?? []).find(field => STATE_FIELD_TYPES.has(field.type))?.name
    ?? null;
  const missed = [];
  const groups = (await readdir(packs, { withFileTypes: true })).filter(item => item.isDirectory());
  for (const group of groups) {
    const packDirs = (await readdir(path.join(packs, group.name), { withFileTypes: true }))
      .filter(item => item.isDirectory());
    for (const pack of packDirs) {
      let definition;
      try {
        definition = JSON.parse(await readFile(path.join(packs, group.name, pack.name, 'app-definition.json'), 'utf8'));
      } catch { continue; }
      const planned = new Map(createFixturePlan(definition).entities.map(entry => [entry.entity, entry]));
      for (const entity of definition.app?.entities ?? []) {
        const resolved = contractRule(entity);
        if (!resolved) continue;
        const entry = planned.get(entity.name);
        if (!entry) continue;
        const options = (entity.fields ?? []).find(field => field.name === resolved)?.options ?? [];
        if (options.length === 0) continue;
        if (entry.stateField !== resolved || entry.expectedStates.length !== options.length) {
          missed.push(`${group.name}/${pack.name}:${entity.name}.${resolved} planned ${entry.stateField ?? 'null'}/${entry.expectedStates.length} of ${options.length}`);
        }
      }
    }
  }
  assert.deepEqual(missed, [], 'the plan names the same lifecycle field the contract validator does');
});

test('a View that names the state field outranks the first typed field on the entity', async () => {
  const { createFixturePlan, stateFieldOf } = await upstream();

  // The shape that made this necessary, from the same Coffee contract: two typed fields,
  // no `stateField` on the entity, and the Views that render it both naming the second.
  // `payState` is first in the field list and carries no transitions, so the compiled
  // machine for it has `lifecycle: false` and `lifecycleOf` can never return it — the
  // board partitions on `state` and nothing else.
  const definition = {
    app: {
      entities: [{
        name: 'Order',
        primaryField: 'orderNo',
        fields: [
          { name: 'orderNo', type: 'text' },
          { name: 'payState', type: 'status', options: ['待付款', '已付款', '已退款'] },
          {
            name: 'state',
            type: 'status',
            options: ['待确认', '已确认', '备货中', '已发货', '已送达', '已完成', '已取消'],
            transitions: [
              { from: '待确认', to: '已确认' }, { from: '已确认', to: '备货中' },
              { from: '备货中', to: '已发货' }, { from: '已发货', to: '已送达' },
              { from: '已送达', to: '已完成' }, { from: '待确认', to: '已取消' },
            ],
          },
        ],
      }],
      views: [
        { id: 'my-orders', type: 'EntityList', entity: 'Order', stateField: 'state' },
        { id: 'order-processing', type: 'EntityList', entity: 'Order', stateField: 'state' },
      ],
    },
  };

  const entity = definition.app.entities[0];
  assert.equal(stateFieldOf(entity, 'state'), 'state', 'the View names the field');

  const entry = createFixturePlan(definition).entities.find(item => item.entity === 'Order');
  assert.equal(entry.stateField, 'state', 'the plan seeds the field the Views partition on');
  assert.equal(entry.expectedStates.length, 7, 'seven states, not payState\'s three');
  assert.notEqual(entry.stateField, 'payState', 'the first typed field is not the lifecycle here');
});

test('with no View to ask, transitions decide between typed fields, and position decides last', async () => {
  const { stateFieldOf } = await upstream();
  const twoTyped = {
    fields: [
      { name: 'payState', type: 'status', options: ['a', 'b'] },
      { name: 'state', type: 'status', options: ['x', 'y'], transitions: [{ from: 'x', to: 'y' }] },
    ],
  };
  // A machine with no transitions is `lifecycle: false`, which is the one thing the
  // renderer will not partition on — so it is the one thing the plan should not pick.
  assert.equal(stateFieldOf(twoTyped), 'state');

  // Nothing to separate them: first typed field, the behaviour every shipped pack has.
  assert.equal(
    stateFieldOf({ fields: [{ name: 'phase', type: 'status', options: ['a'] }, { name: 'state', type: 'status', options: ['x'] }] }),
    'phase',
  );
  // A View name no field answers to is ignored rather than planned for.
  assert.equal(stateFieldOf(twoTyped, 'noSuchField'), 'state');
});

test('a View may only name a field the renderer would find a machine for', async () => {
  const { stateFieldOf, createFixturePlan } = await upstream();
  // `lifecycleOf` is an AND: `candidate.lifecycle && candidate.field === stateField`.
  // The field a View names has to satisfy both halves, and `payState` -- a status field
  // with options and no transitions -- satisfies only the second. The live Coffee app's
  // own compiled contract carries exactly this pair: `Order.payState lifecycle=false
  // states=3`, `Order.state lifecycle=true states=7`. Obeying the View here plans a
  // partition on the field the Board is guaranteed to get null for.
  const definition = {
    app: {
      name: 'Coffee', locale: 'zh-CN', roles: [{ id: 'staff', label: '店员' }],
      entities: [{
        name: 'Order', label: '订单',
        fields: [
          { name: 'orderNo', type: 'text', label: '订单号' },
          { name: 'payState', type: 'status', label: '支付状态', options: ['未支付', '已支付', '已退款'] },
          {
            name: 'state', type: 'status', label: '订单状态',
            options: ['待确认', '已确认', '备货中', '已发货', '已完成', '已取消'],
            transitions: [
              { from: '待确认', to: '已确认' }, { from: '已确认', to: '备货中' },
              { from: '备货中', to: '已发货' }, { from: '已发货', to: '已完成' },
              { from: '待确认', to: '已取消' },
            ],
          },
        ],
      }],
      // The only View that names anything names the wrong half.
      views: [{ id: 'pay-desk', type: 'EntityList', entity: 'Order', stateField: 'payState' }],
    },
  };

  assert.equal(
    stateFieldOf(definition.app.entities[0], 'payState'), 'state',
    'a transition-less field named by a View is not a lifecycle; fall back to the one that is',
  );

  const entry = createFixturePlan(definition).entities.find(item => item.entity === 'Order');
  assert.equal(entry.stateField, 'state');
  assert.equal(entry.expectedStates.length, 6, 'the six states of the real machine, not payState\'s three');
});

test('among Views that disagree, the one naming a real lifecycle is the one obeyed', async () => {
  const { stateFieldOf } = await upstream();
  const order = {
    fields: [
      { name: 'payState', type: 'status', options: ['未支付', '已支付'] },
      { name: 'state', type: 'status', options: ['待确认', '已完成'], transitions: [{ from: '待确认', to: '已完成' }] },
    ],
  };
  // Document order used to settle this on its own, which is fine only while both
  // candidates are answerable. Ask for the answerable one regardless of position.
  assert.equal(stateFieldOf(order, ['payState', 'state']), 'state');
  assert.equal(stateFieldOf(order, ['state', 'payState']), 'state');
  // And a field carrying transitions is a lifecycle even when its type is not a state
  // type -- that is the `||` in the machine builder, so it is the `||` here too.
  assert.equal(
    stateFieldOf({ fields: [{ name: 'stage', type: 'select', options: ['a', 'b'], transitions: [{ from: 'a', to: 'b' }] }] }),
    'stage',
  );
});

test('a declared stateField is honoured, but not past a field the renderer can render', async () => {
  const { stateFieldOf } = await upstream();
  // `lifecycleOf` never reads `entity.stateField` -- it matches compiled machines, and a
  // machine is a lifecycle only if its field carries transitions. So a declaration
  // pointing at a transition-less field is in exactly the position a View naming one is:
  // it names nothing any surface will group by.
  const declaredAtDeadEnd = {
    stateField: 'payState',
    fields: [
      { name: 'payState', type: 'status', options: ['未支付', '已支付'] },
      { name: 'state', type: 'status', options: ['待确认', '已完成'], transitions: [{ from: '待确认', to: '已完成' }] },
    ],
  };
  assert.equal(stateFieldOf(declaredAtDeadEnd), 'state');
  assert.equal(stateFieldOf(declaredAtDeadEnd, 'payState'), 'state', 'a View agreeing with it changes nothing');

  // Pointed at a real lifecycle it decides, including over an earlier one.
  assert.equal(
    stateFieldOf({
      stateField: 'phase',
      fields: [
        { name: 'state', type: 'status', options: ['a', 'b'], transitions: [{ from: 'a', to: 'b' }] },
        { name: 'phase', type: 'status', options: ['x', 'y'], transitions: [{ from: 'x', to: 'y' }] },
      ],
    }),
    'phase',
  );

  // And where nothing carries transitions there is no renderable choice to prefer, so the
  // declaration still decides -- this is the shape most shipped packs are in.
  assert.equal(
    stateFieldOf({ stateField: 'phase', fields: [{ name: 'state', type: 'status', options: ['a'] }, { name: 'phase', type: 'status', options: ['x'] }] }),
    'phase',
  );
});
