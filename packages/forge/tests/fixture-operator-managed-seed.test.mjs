// A ToC product's back office got no seed records, and the pages said so.
//
// Recorded run (`prd-1-toc-freediving`): `TrialBooking` declares a five-state machine
// with five transitions; `visitor` has `read:false, create:true` over it and `advisor`
// has `read/update/actions/transitions: true`. `providerBlocksDemoFixtures` asked only
// whether the *public* role could read it, answered no, and refused the entity records.
// Both routed Views over it -- a KanbanBoard and a detail page -- then rendered the same
// empty state: byte-identical screenshots at 390, 768 and 1440, and `n/a` recorded for
// the update, lifecycle and refusal flows, because a board with no rows can exercise no
// transition.
//
// The rule under test is the discriminator between the two reasons a public role cannot
// read something: one visitor's private file, or a staff workspace. These assert the
// mechanism from both sides -- that the back office is now seeded, and that every rule
// about the record's *subject* still refuses.

import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scripts = path.join(
  fileURLToPath(new URL('../../..', import.meta.url)),
  'packages/shared/scripts',
);
const {
  fixtureModeConstraint,
  providerBlocksDemoFixtures,
  validateFixturePlan,
  createFixturePlan,
} = await import(path.join(scripts, 'generation-governance.mjs'));

const STATE_FIELD = {
  name: 'bookingState',
  label: '预约状态',
  type: 'status',
  required: true,
  options: [{ value: '待确认' }, { value: '已确认' }, { value: '已完成' }],
  transitions: [
    { from: '待确认', to: '已确认', label: '确认预约' },
    { from: '已确认', to: '已完成', label: '完成体验' },
  ],
};

// The run-7 contract, reduced to what the rule reads.
function contract({
  entityName = 'TrialBooking',
  entityLabel = '体验课预约',
  primaryField = 'applicantName',
  fields = null,
  staffGrant = { read: true, create: true, update: true, delete: false, actions: true, transitions: true },
  adminAccessAll = true,
} = {}) {
  return {
    audience: 'toc',
    app: {
      locale: 'zh-CN',
      entities: [
        {
          name: entityName,
          label: entityLabel,
          primaryField,
          stateField: 'bookingState',
          fields: fields ?? [
            { name: 'applicantName', label: '报名人姓名', type: 'text', required: true },
            { name: 'phone', label: '手机号', type: 'phone', required: true },
            STATE_FIELD,
          ],
        },
      ],
      views: [
        { id: 'booking-pipeline', type: 'KanbanBoard', entity: entityName, stateField: 'bookingState' },
        { id: 'booking-detail', type: 'EntityDetail', entity: entityName },
      ],
      navigation: [{ view: 'booking-pipeline' }, { view: 'booking-detail' }],
      roles: {
        defaultRole: 'visitor',
        roles: {
          visitor: { label: '访客', entities: { [entityName]: { read: false, create: true, update: false, delete: false } } },
          advisor: { label: '课程顾问', entities: { [entityName]: staffGrant } },
          ...(adminAccessAll ? { admin: { label: '管理员', access: '*' } } : {}),
        },
      },
    },
  };
}

const entityOf = definition => definition.app.entities[0];

test('a ToC entity a staff role reads and drives is seeded, not left empty', () => {
  const definition = contract();
  assert.equal(
    providerBlocksDemoFixtures(definition, entityOf(definition)),
    false,
    'the public role cannot read a back-office entity, and that alone is not evidence it holds private data',
  );
  const constraint = fixtureModeConstraint(definition, entityOf(definition));
  assert.equal(constraint?.mode, 'initial-data',
    'unblocking only permits records; a granted lifecycle requires them');
  assert.match(constraint.why, /transition/iu, 'the reason names the lifecycle, which is what is unverifiable without rows');
});

test('the granted lifecycle has to exist: `transitions: true` over a machineless entity grants nothing', () => {
  const definition = contract({
    fields: [
      { name: 'applicantName', label: '报名人姓名', type: 'text', required: true },
      { name: 'bookingState', label: '预约状态', type: 'status', options: [{ value: '待确认' }] },
    ],
  });
  assert.equal(providerBlocksDemoFixtures(definition, entityOf(definition)), true);
});

test('read without the lifecycle grant is still a private file', () => {
  const definition = contract({ staffGrant: { read: true, create: true, update: true, delete: false } });
  assert.equal(providerBlocksDemoFixtures(definition, entityOf(definition)), true,
    'a staff role reading a visitor\'s own submissions is the case the provider rule exists for');
});

test('an `access: "*"` admin is not by itself a back office', () => {
  // Nearly every app declares one, private entities included. Only an explicit
  // per-entity grant names this entity as somebody's workspace.
  const definition = contract({ staffGrant: { read: false, create: false, update: false, delete: false } });
  assert.equal(providerBlocksDemoFixtures(definition, entityOf(definition)), true);
  assert.equal(fixtureModeConstraint(definition, entityOf(definition))?.mode, 'empty-state');
});

test('a record about a named person stays refused however it is managed', () => {
  for (const [entityName, entityLabel] of [['CustomerFile', '客户档案'], ['PatientRecord', '患者记录']]) {
    const definition = contract({ entityName, entityLabel });
    assert.equal(
      providerBlocksDemoFixtures(definition, entityOf(definition)),
      true,
      `${entityName}: a staff lifecycle does not license inventing people`,
    );
    assert.equal(fixtureModeConstraint(definition, entityOf(definition))?.mode, 'empty-state');
  }
});

test('an entity identified by a field the provider strips stays refused', () => {
  const definition = contract({ primaryField: 'phone' });
  assert.equal(providerBlocksDemoFixtures(definition, entityOf(definition)), true,
    'the identity column would render blank on every row, which is worse than an empty page');
});

test('a tob product is unaffected: the provider rule still returns false on its first line', () => {
  const definition = { ...contract(), audience: 'tob' };
  assert.equal(providerBlocksDemoFixtures(definition, entityOf(definition)), false);
});

test('the plan validator refuses `empty-state` for a back-office entity', () => {
  const definition = contract();
  const plan = { ...createFixturePlan(definition), mode: 'ai-authored-data', pendingEntityNames: [] };
  plan.entities = plan.entities.map(entry => ({ ...entry, mode: 'empty-state', reason: '访客提交的记录', records: [] }));
  assert.throws(
    () => validateFixturePlan(plan, definition),
    error => {
      assert.match(error.message, /FIXTURE_PLAN_INVALID/u);
      assert.match(error.message, /TrialBooking/u);
      assert.match(error.message, /initial-data/u, 'the refusal has to name the mode to move to');
      return true;
    },
    'the gate that let this through was the missing third branch beside operational resources and public directories',
  );
});

test('the same plan with seeded records passes the validator', () => {
  const definition = contract();
  const plan = { ...createFixturePlan(definition), mode: 'ai-authored-data', pendingEntityNames: [] };
  plan.entities = plan.entities.map(entry => ({
    ...entry,
    mode: 'initial-data',
    // One record per declared state -- the board's columns -- and no phone number:
    // `providerStripsField` drops it on the way in whatever the plan carries.
    records: entry.expectedStates.map((state, index) => ({
      applicantName: `预约单 ${index + 1}`,
      bookingState: state,
    })),
  }));
  assert.doesNotThrow(() => validateFixturePlan(plan, definition));
});

// 读者把自己的数据交出来了，而这份数据对这个实体只字未提。
//
// 上面那三条拒绝讲的是同一件事：一个没有记录的界面演示不了，所以往里放记录。这话对一个
// 要被**演示**的产品是对的，对一个要被**填写**的产品是错的——导入发生过之后，导入没覆盖到
// 的实体就是没有记录，这时候补出来的行是这门生意在读关于自己的虚构事实。一份市政服务产品
// 就这样交付过一页「操作审计」，其中一行写着「飞书开放接口返回 429 频率限制，待办推送未
// 送达」：具体、可信、而且那个集成根本不存在。
//
// 实测（行政成本控制台）：请求原文写着「如果存在业务诉求，但是没有实际数据，就显示空内容」，
// 25 个文件的档案覆盖了 29 个实体里的 24 个，`fixtures --apply` 照样给另外五个播了种。那次
// 运行只能手改 `industry/fixture-plan.json`——而 `--apply` 自己的帮助文本写着改那里到不了
// 播种器——并且在**七次 redomain 之后每一次都要重改一遍**，因为重新 scaffold 会重排计划、
// 那五个实体又回到 `pending`。这个循环就是那次运行 15 分钟预算和 28 分钟实际之间的大部分差额。
test('导入过的产品里，附件没覆盖到的实体可以留空', () => {
  const definition = contract();
  const plan = { ...createFixturePlan(definition), mode: 'ai-authored-data', pendingEntityNames: [] };
  plan.entities = [
    // 导入器写下的凭证：这个产品确实被一份附件喂过。
    { entity: 'Imported', identityField: 'name', mode: 'initial-data', source: 'imported', records: [{ name: '一' }, { name: '二' }] },
    ...plan.entities.map(entry => ({ ...entry, mode: 'empty-state', reason: '附件里没有任何一份源文件对应这个实体', records: [] })),
  ];
  assert.doesNotThrow(() => validateFixturePlan(plan, definition));
});

// 判据自证，不靠信任：`source: 'imported'` 是 `ingest.mjs` 写的，没有导入过的计划里一个都没有，
// 所以这条豁免在没有附件的产品上根本不成立——那是绝大多数产品，它们的三条拒绝一字未动。
test('没有导入过的产品，这条豁免不成立', () => {
  const definition = contract();
  const plan = { ...createFixturePlan(definition), mode: 'ai-authored-data', pendingEntityNames: [] };
  plan.entities = plan.entities.map(entry => ({ ...entry, mode: 'empty-state', reason: '访客提交的记录', records: [] }));
  assert.throws(() => validateFixturePlan(plan, definition), /FIXTURE_PLAN_INVALID/u);
});

// 豁免的是「附件没覆盖到」，不是「附件存在」。被导入的那个实体自己要是空的，仍旧是缺陷。
test('被导入的实体自己留空仍然被拒', () => {
  const definition = contract();
  const plan = { ...createFixturePlan(definition), mode: 'ai-authored-data', pendingEntityNames: [] };
  plan.entities = [
    { entity: 'Imported', identityField: 'name', mode: 'initial-data', source: 'imported', records: [{ name: '一' }, { name: '二' }] },
    ...plan.entities.map(entry => ({ ...entry, mode: 'empty-state', source: 'imported', reason: '空的', records: [] })),
  ];
  assert.throws(() => validateFixturePlan(plan, definition), /FIXTURE_PLAN_INVALID/u);
});

// 留空仍然要给理由：豁免换掉的是那三条拒绝，不是「说清为什么这一页是空的」这条要求。
test('留空仍然要写理由', () => {
  const definition = contract();
  const plan = { ...createFixturePlan(definition), mode: 'ai-authored-data', pendingEntityNames: [] };
  plan.entities = [
    { entity: 'Imported', identityField: 'name', mode: 'initial-data', source: 'imported', records: [{ name: '一' }, { name: '二' }] },
    ...plan.entities.map(entry => ({ ...entry, mode: 'empty-state', records: [] })),
  ];
  assert.throws(() => validateFixturePlan(plan, definition), /reason/u);
});
