// A create form that is a page, not a dialog.
//
// `mutationViews` derived "this View creates records" from `actions: ['create']` only.
// That is how a list with a create dialog declares it; a View whose *type* is `EntityForm`
// with `mode: 'create'` declares the same thing more directly and carries no actions array
// at all, so three standalone submission pages of a generated coffee brand — 提交订单,
// 提交会员订阅, 提交到店预约 — were filtered out of the audit entirely. Each rendered a
// working form and a `data-business-capability="create"` submit; the run reported all
// three as `unverifiedBusinessActionTargets` because nothing ever pressed them.
//
// The three assertions below are the three separate things that had to be true before the
// pass could exercise one: it has to be recognised as a create surface, it has to expect
// the fields that page actually renders (the lifecycle state is seeded, not asked), and the
// record it creates has to be looked for on the page that projects it rather than only
// inside the form page.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  loadContractExpectations,
  seededLifecycleField,
  viewDeclaresCreate,
} from '../../shared/scripts/browser-qa-collector.mjs';

const ORDER_ENTITY = {
  name: 'Order',
  label: '订单',
  primaryField: 'orderNo',
  fields: [
    { name: 'orderNo', label: '订单号', type: 'text', required: true },
    { name: 'recipient', label: '收货人', type: 'text', required: true },
    // A `status` field with options and no transitions is a category, not a lifecycle.
    // The form must still ask for it.
    { name: 'payState', label: '支付状态', type: 'status', options: [{ value: '未支付' }, { value: '已支付' }] },
    {
      name: 'state',
      label: '订单状态',
      type: 'status',
      options: [{ value: '待付款' }, { value: '已付款' }],
      transitions: [{ from: ['待付款'], to: '已付款', label: '确认付款' }],
    },
  ],
};

const SUBMISSION_FORM = {
  id: 'order-submission-form',
  type: 'EntityForm',
  title: '提交订单',
  entity: 'Order',
  mode: 'create',
  fields: ['orderNo', 'recipient', 'payState', 'state'],
};

const ORDER_LIST = {
  id: 'order-list',
  type: 'EntityList',
  title: '订单',
  entity: 'Order',
  columns: ['orderNo', 'recipient', 'state'],
  actions: ['create', 'update'],
};

test('an EntityForm page declares create without an actions array', () => {
  assert.equal(viewDeclaresCreate(SUBMISSION_FORM), true);
  // No `mode` at all still means create: that is the default the renderer applies.
  assert.equal(viewDeclaresCreate({ ...SUBMISSION_FORM, mode: undefined }), true);
  // An edit form is not a create surface, and must not be exercised as one.
  assert.equal(viewDeclaresCreate({ ...SUBMISSION_FORM, mode: 'update' }), false);
  // The declaration that already worked keeps working.
  assert.equal(viewDeclaresCreate(ORDER_LIST), true);
  assert.equal(viewDeclaresCreate({ ...ORDER_LIST, actions: ['update'] }), false);
  assert.equal(viewDeclaresCreate(null), false);
});

test('the lifecycle state is seeded by every create surface, not only by a form page', () => {
  // The page opens the record in its first state rather than asking for it.
  assert.equal(seededLifecycleField({ view: SUBMISSION_FORM, entity: ORDER_ENTITY }), 'state');
  // So does the create dialog over a list, and it did not: it offered a new 事件报告 the
  // whole eight-state machine including 已关闭 — a report that arrives already closed, whose
  // next transition then matches nothing. `record-form-dialog.tsx` drops it now, so this
  // expectation has to agree or the surface reports `missing create fields:state` for a
  // control it is right not to draw.
  assert.equal(seededLifecycleField({ view: ORDER_LIST, entity: ORDER_ENTITY }), 'state');
  // An update form seeds nothing — the record already has a state.
  assert.equal(seededLifecycleField({ view: { ...SUBMISSION_FORM, mode: 'update' }, entity: ORDER_ENTITY }), null);
  // Transitions are what make a state field a lifecycle. Without them it is a category
  // the form must still ask for, so nothing is dropped.
  assert.equal(
    seededLifecycleField({
      view: SUBMISSION_FORM,
      entity: { ...ORDER_ENTITY, fields: ORDER_ENTITY.fields.filter(field => field.name !== 'state') },
    }),
    null,
  );
  // A View pinned to a field that declares no transitions drops nothing either.
  assert.equal(
    seededLifecycleField({ view: { ...SUBMISSION_FORM, stateField: 'payState' }, entity: ORDER_ENTITY }),
    null,
  );
});

test('a navigated submission form becomes a mutation view with the fields the page renders', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'standalone-create-'));
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      name: 'Coffee',
      locale: 'zh-CN',
      entities: [ORDER_ENTITY],
      roles: { defaultRole: 'admin', roles: { admin: { label: '管理员', access: '*' } } },
      views: [SUBMISSION_FORM, ORDER_LIST],
      navigation: [
        { label: '提交订单', view: 'order-submission-form', roles: ['admin'] },
        { label: '订单', view: 'order-list', roles: ['admin'] },
      ],
    },
  }));

  const expectations = await loadContractExpectations(appRoot);
  const submission = expectations.mutationViews.find(item => item.viewId === 'order-submission-form');
  assert.ok(submission, 'the submission form must reach the mutation audit at all');
  assert.equal(submission.create, true);
  // Exactly the controls the page renders. `state` is seeded, and demanding it would
  // report `missing create fields:state` against a form that is right.
  assert.deepEqual(submission.fields, ['orderNo', 'recipient', 'payState', 'state'],
    '`fields` is the update projection and keeps the state control that moves the record');
  assert.deepEqual(submission.createFields, ['orderNo', 'recipient', 'payState'],
    'the create projection is the one that drops it');
  // The list is audited the same way: its update form still carries the lifecycle control,
  // its create dialog does not ask for it.
  const list = expectations.mutationViews.find(item => item.viewId === 'order-list');
  assert.ok(list);
  assert.equal(list.create, true);
  assert.ok(list.fields.includes('state'), 'the update form still moves the record');
  assert.ok(!list.createFields.includes('state'), 'the create dialog opens it in its first state');
  // Where the created record is read back: the form page cannot show it, the list can.
  assert.ok(submission.projectionViewIds.includes('order-list'));
});

test('every visible unclaimed form command is exercised when every unverified command blocks release', async () => {
  const source = await readFile(
    new URL('../../shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  const audit = source.slice(
    source.indexOf('async function inspectUnclaimedFormCommands'),
    source.indexOf('async function inspectContractMutationSurfaces'),
  );
  assert.ok(audit.length > 100, 'unclaimed command audit source was not found');
  assert.doesNotMatch(audit, /UNCLAIMED_FORM_COMMAND_LIMIT|pressed\.size\s*>?=/u,
    'a fixed limit leaves the next real dashboard command unverified by construction');
});
