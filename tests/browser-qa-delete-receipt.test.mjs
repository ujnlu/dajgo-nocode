import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  deferredDeleteTargets,
  deleteProbeEligible,
  deletionProjectionFailure,
  deletionProjectionCause,
  mutationResultFlowEvidence,
  performAndWaitForDomainResponse,
  recordDeleteControlSelectors,
  deleteRefusedByRule, deleteRefusedRowRemovedCause,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

const collectorSource = await readFile(
  new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
  'utf8',
);

const ELIGIBLE = {
  deleteDeclared: true,
  deleteRoles: ['manager'],
  mutationRole: 'manager',
  createdRecordId: 'rec_qa_1',
  verifyPersistence: true,
};

// The whole safety argument for pressing a destructive control at all. Before this the
// pass had no delete flow, so `<view>:delete:删除` could only ever be visible-and-
// unverified; the way to close that without deleting a seeded business fixture is to
// press it exclusively against a record this same round created.
test('the delete probe only runs against a record this round created', () => {
  assert.equal(deleteProbeEligible(ELIGIBLE), true);
  assert.equal(deleteProbeEligible({ ...ELIGIBLE, createdRecordId: null }), false);
  assert.equal(deleteProbeEligible({ ...ELIGIBLE, createdRecordId: '' }), false);
});

test('the delete probe needs the View to declare delete and the acting role to hold it', () => {
  assert.equal(deleteProbeEligible({ ...ELIGIBLE, deleteDeclared: false }), false);
  assert.equal(deleteProbeEligible({ ...ELIGIBLE, mutationRole: 'viewer' }), false);
  // Not `updateRoleCoversMutation`'s "empty means unrestricted": an empty grant list here
  // means nothing established that this role may delete, and the safe reading of an
  // unestablished delete grant is to leave the control alone.
  assert.equal(deleteProbeEligible({ ...ELIGIBLE, deleteRoles: [] }), false);
  assert.equal(deleteProbeEligible({ ...ELIGIBLE, deleteRoles: undefined }), false);
  // No persistence provider means no server to verify the removal against.
  assert.equal(deleteProbeEligible({ ...ELIGIBLE, verifyPersistence: false }), false);
});

// Every selector is pinned to one id, so no reachable widening turns this into a click on
// whichever row happened to be first.
test('every delete control selector is scoped to the created record id', () => {
  const selectors = recordDeleteControlSelectors('rec_qa_1');
  assert.ok(selectors.length > 0);
  for (const selector of selectors) {
    assert.ok(selector.includes('"rec_qa_1"'), selector);
    // 钉的是「这个选择器锁住了那一条记录」,不是「作用域靠祖先元素」。`record-agenda.tsx` 把
    // 动作包在自己的 `data-record-action-for` 容器里,于是同一个不变量既有后代式,也有
    // 同元素式；边界检查同时避免更长的记录 id 误匹配。
    assert.ok(
      /^\[data-record-(?:id|detail|action-for)="rec_qa_1"\](?:\s|(?=\[data-business-action="delete"\]))/u
        .test(selector),
      selector,
    );
    assert.ok(selector.includes('[data-business-action="delete"]'), selector);
  }
  // `data-record-detail` holds the id of the record the detail panel currently shows, so
  // matching its value is what makes "the panel is showing our record" a precondition.
  assert.ok(selectors.some(selector => selector.startsWith('[data-record-detail="rec_qa_1"]')));
  // An id carrying a quote would otherwise close the attribute selector early and rescope
  // the query to something this probe must never touch.
  assert.ok(recordDeleteControlSelectors('a"]').every(selector => selector.includes('a\\"]')));
});

// Three independent reads, and a receipt needs all three. A row that vanishes with no
// request behind it is an optimistic splice; a request that lands while the row stays is a
// query nothing invalidated. Either alone would sign off on a broken delete.
test('a delete receipt requires the request, the disappearance and the reload', () => {
  assert.equal(deletionProjectionFailure({
    removeAccepted: true, visibleAfterDelete: false, visibleAfterReload: false,
  }), null);
  assert.equal(deletionProjectionFailure({
    removeAccepted: false, visibleAfterDelete: false, visibleAfterReload: false,
  }), 'delete-not-sent');
  assert.equal(deletionProjectionFailure({
    removeAccepted: true, visibleAfterDelete: true, visibleAfterReload: false,
  }), 'delete-result-still-visible');
  assert.equal(deletionProjectionFailure({
    removeAccepted: true, visibleAfterDelete: false, visibleAfterReload: true,
  }), 'delete-not-persisted');
});

test('the delete cause names which of the three repairs the run needs', () => {
  assert.match(deletionProjectionCause([]), /no remove request reached/u);
  assert.match(deletionProjectionCause([]), /useRemoveRecord/u);
  assert.match(
    deletionProjectionCause([{ procedure: 'manusDomain.remove', status: 403 }]),
    /answered 403/u,
  );
  assert.match(
    deletionProjectionCause([{ procedure: 'manusDomain.remove', status: 200 }]),
    /invalidate or refetch/u,
  );
  // The create probe's own calls must not be read as a delete.
  assert.match(deletionProjectionCause([{ procedure: 'manusDomain.create', status: 200 }]), /no remove request/u);
});

test('the delete press subscribes before it acts and awaits a delayed remove response', async () => {
  let subscribed = false;
  let releaseResponse = null;
  const response = {
    url: () => 'http://localhost/api/trpc/manusDomain.remove?batch=1',
    status: () => 200,
  };
  const page = {
    waitForResponse(matches) {
      subscribed = true;
      assert.equal(matches(response), true, 'the waiter recognizes the remove procedure');
      return new Promise(resolve => { releaseResponse = () => resolve(response); });
    },
  };
  let performed = false;
  const pending = performAndWaitForDomainResponse(
    page,
    procedure => /(?:^|\.)remove\b/u.test(procedure),
    async () => {
      assert.equal(subscribed, true, 'a fast response cannot beat the subscription');
      performed = true;
    },
  );
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(performed, true);
  let settled = false;
  pending.then(() => { settled = true; });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(settled, false, 'the click alone is not the server receipt');
  releaseResponse();
  assert.equal(await pending, response);
});

// The receipt has to say what was actually observed. Sharing the create's sentence would
// have a delete receipt claim the pass saw the record it had just removed -- exactly the
// line a reader auditing a delete receipt reads first.
test('a delete receipt reports absence, not a persisted record', () => {
  const receipt = mutationResultFlowEvidence({
    viewId: 'task-detail',
    mode: 'delete-persisted',
    label: '删除',
    target: 'task-detail:delete:删除',
    recordId: 'rec_qa_1',
  });
  assert.equal(receipt.terminalKind, 'state');
  assert.equal(receipt.businessActionTarget, 'task-detail:delete:删除');
  assert.match(receipt.terminalResult, /gone after the contracted delete/u);
  assert.match(receipt.terminalResult, /still gone after reload/u);
  assert.doesNotMatch(receipt.terminalResult, /persisted server record/u);
  assert.ok(receipt.steps.includes('reload-absent:rec_qa_1'));
  // The two neighbouring modes keep their own terminals.
  assert.equal(mutationResultFlowEvidence({
    viewId: 'v', mode: 'create-persisted', label: 'x', target: 't', recordId: 'r',
  }).terminalKind, 'state');
  assert.equal(mutationResultFlowEvidence({
    viewId: 'v', mode: 'update-form', label: 'x', target: 't',
  }).terminalKind, 'form');
});

// run7's actual shape, as `mutationViews` builds it: the record is created on a list View
// and the unverified `delete:删除` target lives on a detail View that declares
// `update` + `delete` and no `create`. Before the deferred pass, a delete exercised inside
// the create branch could only key a receipt to `task-list` and `task-detail:delete:删除`
// stayed unverified however well the control worked.
const RUN7_MUTATION_VIEWS = [
  {
    viewId: 'task-list',
    entity: 'ContentTask',
    create: true,
    update: true,
    deleteDeclared: true,
    deleteRoles: ['editor'],
    verifyPersistence: true,
  },
  {
    viewId: 'task-detail',
    entity: 'ContentTask',
    create: false,
    update: true,
    deleteDeclared: true,
    deleteRoles: ['editor'],
    verifyPersistence: true,
  },
];
const RUN7_CREATED = new Map([['ContentTask', {
  recordId: 'rec_qa_1',
  sentinel: 'QA-ContentTask-1',
  createdInViewId: 'task-list',
  role: 'editor',
}]]);

test('the delete runs on the View that declares it, not the View that created the record', () => {
  const plans = deferredDeleteTargets({
    mutationViews: RUN7_MUTATION_VIEWS,
    createdRecordsByEntity: RUN7_CREATED,
  });
  assert.equal(plans.length, 2);
  assert.equal(plans[0].viewId, 'task-detail');
  assert.equal(plans[0].recordId, 'rec_qa_1');
  assert.equal(plans[0].sentinel, 'QA-ContentTask-1');
  assert.equal(plans[0].role, 'editor');
  // And the receipt that plan produces is keyed to `task-detail`, which is the target run7
  // reported unverified.
  const receipt = mutationResultFlowEvidence({
    viewId: plans[0].viewId,
    mode: 'delete-persisted',
    label: '删除',
    target: `${plans[0].viewId}:delete:删除`,
    recordId: plans[0].recordId,
  });
  assert.equal(receipt.businessActionTarget, 'task-detail:delete:删除');
});

test('a delete-declaring View with no record of its own entity is not planned', () => {
  // Counterexample: the create for this entity failed, so nothing exists to delete. The
  // honest outcome is the unverified target, not a probe reaching for a seeded fixture.
  assert.deepEqual(deferredDeleteTargets({
    mutationViews: RUN7_MUTATION_VIEWS,
    createdRecordsByEntity: new Map(),
  }), []);
  // Counterexample: the record that exists belongs to a different entity.
  assert.deepEqual(deferredDeleteTargets({
    mutationViews: RUN7_MUTATION_VIEWS,
    createdRecordsByEntity: new Map([['Invoice', { recordId: 'rec_other', sentinel: 'QA-Invoice-1' }]]),
  }), []);
  // Counterexample: the View never declared the action, so it draws no delete control.
  assert.deepEqual(deferredDeleteTargets({
    mutationViews: RUN7_MUTATION_VIEWS.map(view => ({ ...view, deleteDeclared: false })),
    createdRecordsByEntity: RUN7_CREATED,
  }), []);
  // Counterexample: no role reaching these Views holds the delete grant.
  assert.deepEqual(deferredDeleteTargets({
    mutationViews: RUN7_MUTATION_VIEWS.map(view => ({ ...view, deleteRoles: [] })),
    createdRecordsByEntity: RUN7_CREATED,
  }), []);
});

test('all eligible Views remain candidates until one draws a real delete control', () => {
  // Planning cannot know which configured View actually drew the shared renderer's
  // control. The browser loop tries these in order and claims the entity only after a
  // control is exercised, so an undrawable Dashboard cannot starve a Detail View.
  const plans = deferredDeleteTargets({
    mutationViews: [
      ...RUN7_MUTATION_VIEWS,
      { viewId: 'task-archive', entity: 'ContentTask', update: true, deleteDeclared: true, deleteRoles: ['editor'], verifyPersistence: true },
    ],
    createdRecordsByEntity: RUN7_CREATED,
  });
  assert.equal(plans.length, 3);
  assert.equal(plans[0].viewId, 'task-detail');
  assert.equal(plans[1].viewId, 'task-archive');
  assert.equal(plans[2].viewId, 'task-list');
});

test('multiple created records remain available for distinct delete-declaring Views', () => {
  const records = [
    RUN7_CREATED.get('ContentTask'),
    { recordId: 'rec_qa_2', sentinel: 'QA-ContentTask-2', createdInViewId: 'task-archive', role: 'editor' },
  ];
  const plans = deferredDeleteTargets({
    mutationViews: [
      ...RUN7_MUTATION_VIEWS,
      { viewId: 'task-archive', entity: 'ContentTask', update: true, deleteDeclared: true, deleteRoles: ['editor'], verifyPersistence: true },
    ],
    createdRecordsByEntity: new Map([['ContentTask', records]]),
  });
  assert.equal(plans.length, 3);
  assert.deepEqual(plans[0].records.map(record => record.recordId), ['rec_qa_1', 'rec_qa_2']);
});

test('an authorised administrator may delete a safe record created by another role', () => {
  const plans = deferredDeleteTargets({
    mutationViews: [{
      viewId: 'admin-detail', entity: 'ContentTask', update: true, deleteDeclared: true,
      deleteRoles: ['admin'], verifyPersistence: true,
    }],
    createdRecordsByEntity: new Map([['ContentTask', [{
      recordId: 'rec_editor', sentinel: 'QA-editor', createdInViewId: 'editor-list', role: 'editor',
    }]]]),
  });
  assert.equal(plans.length, 1);
  assert.equal(plans[0].recordId, 'rec_editor');
  assert.equal(plans[0].role, 'admin');
});

test('when only the creating View declares delete, it is still planned', () => {
  const plans = deferredDeleteTargets({
    mutationViews: [RUN7_MUTATION_VIEWS[0], { ...RUN7_MUTATION_VIEWS[1], deleteDeclared: false }],
    createdRecordsByEntity: RUN7_CREATED,
  });
  assert.equal(plans.length, 1);
  assert.equal(plans[0].viewId, 'task-list');
});

// Wiring, not just the predicates: the create branch must record the sentinel rather than
// delete on the spot, and the delete pass must run after the whole mutation loop.
test('the create branch defers the delete instead of running it inline', () => {
  const body = collectorSource.slice(
    collectorSource.indexOf('async function inspectContractMutationSurfaces'),
  );
  const createPersisted = body.indexOf("mode: 'create-persisted'");
  const remembers = body.indexOf('createdRecordsByEntity.set(');
  const deferredPass = body.indexOf('deferredDeleteTargets({');
  assert.ok(createPersisted > 0 && remembers > createPersisted);
  // Nothing presses a delete inside the create loop.
  assert.equal(body.slice(0, deferredPass).includes('exerciseRecordDelete('), false);
  // And the pass that does runs after it, off the plan.
  assert.ok(deferredPass > remembers);
  assert.ok(body.indexOf('exerciseRecordDelete(', deferredPass) > deferredPass);
  assert.match(body, /availableDeleteRecords\.get\(plan\.entity\)/u);
  assert.match(body, /availableDeleteRecords\.set\(plan\.entity, records\.filter/u);
  assert.match(body, /deleteFailure === DELETE_CONTROL_UNAVAILABLE/u);
  // The confirm dialog is answered for this click only; a page left auto-accepting would
  // silently arm every later probe in the pass.
  assert.match(collectorSource, /page\.on\('dialog', acceptConfirm\)/u);
  assert.match(collectorSource, /page\.off\('dialog', acceptConfirm\)/u);
  assert.match(collectorSource, /projectionDeadline = Date\.now\(\) \+ 2_000/u,
    'the delete response may precede React Query invalidation by a frame');
  // The receipt is pushed only after `deletionProjectionFailure` returned null.
  const probeBody = collectorSource.slice(collectorSource.indexOf('async function exerciseRecordDelete'));
  const failureCheck = probeBody.indexOf('if (failure) return');
  const receiptPush = probeBody.indexOf("mode: 'delete-persisted'");
  assert.ok(failureCheck > 0 && receiptPush > failureCheck);
});

// 服务端按产品自己的规则拒绝删除,是规则在工作,不是删除坏了。
//
// collector 原先把**任何**拒绝读成 `delete-not-sent`,于是一个正确拒绝删除被引用行的产品
// 被记成坏删除 —— 渲染器门上两个互不相干的产品同时中招（一个是 `商品档案`/`拣货任务`,
// 另一个是 `烘焙批次`）,而那句拒绝文案是设计好的、本地化过的业务规则。smoke 那一侧从
// `delete-refused-by-rule` 起就认这件事,这一侧一直没有 —— 豁免只写了一端。
test('规则拒绝(400/409/422)是规则在工作,授权拒绝(403)和 5xx 不是', () => {
  const call = status => [{ procedure: 'manusDomain.remove', status }];
  assert.equal(deleteRefusedByRule(call(409)), true);
  assert.equal(deleteRefusedByRule(call(400)), true);
  assert.equal(deleteRefusedByRule(call(422)), true);
  assert.equal(deleteRefusedByRule(call(403)), false, '授权拒绝仍是缺陷');
  assert.equal(deleteRefusedByRule(call(401)), false);
  assert.equal(deleteRefusedByRule(call(500)), false, '服务端坏了仍是缺陷');
  assert.equal(deleteRefusedByRule([]), false, '一个请求都没有不是「被规则拒绝」');
  assert.equal(deleteRefusedByRule(call(200)), false, '接受了就不是拒绝');
  // 一半规则一半授权:不许当成规则拒绝放过去。
  assert.equal(deleteRefusedByRule([
    { procedure: 'manusDomain.remove', status: 409 },
    { procedure: 'manusDomain.remove', status: 403 },
  ]), false);
});

test('规则拒绝时行留在页上才算对,行没了仍是缺陷', () => {
  assert.equal(deletionProjectionFailure({
    removeAccepted: false, refusedByRule: true, visibleAfterDelete: true, visibleAfterReload: true,
  }), null, '拒绝了、行还在 —— 规则在工作');
  assert.equal(deletionProjectionFailure({
    removeAccepted: false, refusedByRule: true, visibleAfterDelete: false, visibleAfterReload: false,
  }), 'delete-refused-but-row-removed', '拒绝了却把行删了 —— 刷新会回来,拒绝对读者不可见');
  // 没有这一档时的老行为一个字不变。
  assert.equal(deletionProjectionFailure({
    removeAccepted: false, visibleAfterDelete: true, visibleAfterReload: true,
  }), 'delete-not-sent');
});

test('新那一档的成因文案指向自己的修法,不复用另外三条', () => {
  const cause = deleteRefusedRowRemovedCause([{ procedure: 'manusDomain.remove', status: 409 }]);
  assert.match(cause, /409/u);
  assert.match(cause, /which is correct/u, '要说清拒绝本身是对的');
  assert.match(cause, /reload brings the record back/u);
  assert.ok(!/useRemoveRecord/u.test(cause), '这一档不是「没发请求」,别把读者指到那条修法上');
});
