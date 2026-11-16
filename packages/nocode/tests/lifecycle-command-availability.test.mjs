import assert from 'node:assert/strict';
import test from 'node:test';

// A declared command is offered on a record only when the state change it performs is
// a transition that record can actually take.
//
// Measured on a generated furniture catalogue. `Product` declares two commands,
// `publish-product` (-> Published) and `archive-product` (-> Archived), and
// `customActionsFor` returned both for every record whatever its state. The first
// record in the catalogue was already `Published`. Browser QA opened it, clicked the
// first command offered -- Publish -- and the server answered
// `400 Invalid action state transition`, because `repository.ts` looks the target up in
// the machine and refuses an edge it does not declare.
//
// The server was right and the button was wrong. They disagreed because only the server
// could see what the command does: the compiled contract shipped `{id, label, entity,
// type}` and dropped the workflow's `set_state`, so the client had no fact to gate on.
// `stateEffects` carries it now, and this is the predicate that reads it -- deliberately
// an exact mirror of the server's own check, so a command that renders is a command that
// runs.
//
// Imported as source: the fragment holds no JSX and imports only types, so node runs it
// with no build step and these are assertions about the shipped behaviour rather than
// regexes over its text.
const load = () => import('../template-fragment/structures/command-availability.ts');

const MACHINE = {
  entity: 'Product',
  field: 'publishState',
  fieldLabel: 'Publish state',
  lifecycle: true,
  states: ['Draft', 'Published', 'Archived'],
  transitions: [
    { from: ['Draft'], to: 'Published', label: 'Publish' },
    { from: ['Published'], to: 'Archived', label: 'Archive' },
    { from: ['Archived'], to: 'Published', label: 'Restore' },
  ],
};
// A taxonomy declared on the same entity: states, no transitions. It is not the
// lifecycle and must not be mistaken for it.
const CATEGORY = {
  entity: 'Product', field: 'category', fieldLabel: 'Category', lifecycle: false,
  states: ['Sofa', 'Chair'], transitions: [],
};
const MACHINES = [CATEGORY, MACHINE];

const PUBLISH = { id: 'publish-product', label: 'Publish', entity: 'Product', type: 'run_workflow', stateEffects: [{ field: 'publishState', to: 'Published' }] };
const ARCHIVE = { id: 'archive-product', label: 'Archive', entity: 'Product', type: 'run_workflow', stateEffects: [{ field: 'publishState', to: 'Archived' }] };
const EXPORT = { id: 'export-catalogue', label: 'Export', entity: 'Product', type: 'custom' };

// 服务端逐行盖的名单，卡片那条路上此前到不了。
//
// `customActionsFor` 只在拿到记录时按 `_actions` 筛，而卡片布局是
// `customActionsFor(entity, undefined, permissions.actions)` 先备好声明、再把每一行交给
// 这个函数 —— 于是表格行按行级名单收窄、卡片按实体级授权放行，同一个产品的两种布局对同一条
// 命令给出不同答案。审批门、`ownerOnly`、走不到的生命周期目标都是服务端逐行判的，答案只在
// `_actions` 里。
test('带 `_actions` 的行只留名单里的命令', async () => {
  const { availableCommands } = await load();
  const record = { id: 'p3', publishState: 'Draft', category: 'Table', _actions: ['publish-product'] };
  assert.deepEqual(
    availableCommands([PUBLISH, EXPORT], record, MACHINES).map(action => action.id),
    ['publish-product'],
    '实体级授权放行的命令，被这一行自己的名单收掉');
});

test('空名单是「这一行一条都不许」，缺席才是「没有这个答案」', async () => {
  const { availableCommands } = await load();
  const base = { id: 'p3', publishState: 'Draft', category: 'Table' };
  assert.deepEqual(availableCommands([EXPORT], { ...base, _actions: [] }, MACHINES), []);
  // 乐观更新和刚建出来还没回读的行没有这个戳，那不是「一条都不许」。
  assert.deepEqual(
    availableCommands([EXPORT], base, MACHINES).map(action => action.id), ['export-catalogue']);
});

test('a Draft product offers Publish and not Archive', async () => {
  const { availableCommands } = await load();
  const record = { id: 'p3', publishState: 'Draft', category: 'Table' };
  assert.deepEqual(
    availableCommands([PUBLISH, ARCHIVE], record, MACHINES).map(action => action.id),
    ['publish-product'],
    'Draft -> Published is declared; Draft -> Archived is not',
  );
});

test('a Published product offers Archive and not Publish', async () => {
  // The exact record browser QA clicked. `initial-product-1` was `Published`, Publish
  // was the first command on the dialog, and the click produced the 400.
  const { availableCommands } = await load();
  const record = { id: 'initial-product-1', publishState: 'Published', category: 'Sofa' };
  const offered = availableCommands([PUBLISH, ARCHIVE], record, MACHINES).map(action => action.id);
  assert.ok(!offered.includes('publish-product'),
    'a record already in the target state has no edge to it, and the server says so with a 400');
  assert.deepEqual(offered, ['archive-product']);
});

test('an Archived product offers the Restore edge back to Published', async () => {
  // Not a special case, the point: availability follows the declared edges, so a
  // lifecycle that loops is walked rather than treated as terminal.
  const { availableCommands } = await load();
  const record = { id: 'p2', publishState: 'Archived', category: 'Chair' };
  assert.deepEqual(
    availableCommands([PUBLISH, ARCHIVE], record, MACHINES).map(action => action.id),
    ['publish-product'],
  );
});

test('a command that moves no state stays on every record', async () => {
  // Gating is about lifecycle legality, not about hiding commands. An export, a
  // notification, a workflow that only navigates -- none of them has an edge to be
  // illegal on, and dropping them would be a second, opposite defect.
  const { availableCommands } = await load();
  for (const state of ['Draft', 'Published', 'Archived']) {
    assert.deepEqual(
      availableCommands([EXPORT], { id: 'p', publishState: state }, MACHINES).map(a => a.id),
      ['export-catalogue'],
      `still offered on ${state}`,
    );
  }
});

test('a command is offered while the record is still loading', async () => {
  // `record-detail-dialog.tsx` opens on the snapshot it has and re-fetches; a null
  // record for that window must not blank the command row and then repopulate it.
  const { availableCommands } = await load();
  assert.deepEqual(
    availableCommands([PUBLISH, ARCHIVE], null, MACHINES).map(action => action.id),
    ['publish-product', 'archive-product'],
    'nothing to evaluate against yet, so nothing is decided',
  );
});

test('a target the client cannot evaluate is left to the server', async () => {
  // The rule is "hide what the client can prove illegal", not "hide what it cannot
  // read". A command naming a field with no state machine is a contract defect --
  // `unreachableCommandTargets` reports it statically -- and hiding it here would make
  // that defect invisible in the product instead of loud.
  const { availableCommands } = await load();
  const orphan = { id: 'rename', label: 'Rename', entity: 'Product', type: 'update_status', stateEffects: [{ field: 'title', to: 'x' }] };
  assert.deepEqual(
    availableCommands([orphan], { id: 'p', publishState: 'Draft' }, MACHINES).map(a => a.id),
    ['rename'],
  );
});

test('a wildcard `from` is an edge out of every state', async () => {
  // `from: ['*']` is how a pack writes "cancellable at any point", and it is what the
  // server matches on. A client rule that compared states literally would hide the one
  // command a record in an unusual state most needs.
  const { availableCommands } = await load();
  const machine = {
    ...MACHINE,
    transitions: [...MACHINE.transitions, { from: ['*'], to: 'Withdrawn', label: 'Withdraw' }],
    states: [...MACHINE.states, 'Withdrawn'],
  };
  const withdraw = { id: 'withdraw', label: 'Withdraw', entity: 'Product', type: 'run_workflow', stateEffects: [{ field: 'publishState', to: 'Withdrawn' }] };
  for (const state of ['Draft', 'Published', 'Archived']) {
    assert.deepEqual(
      availableCommands([withdraw], { id: 'p', publishState: state }, [CATEGORY, machine]).map(a => a.id),
      ['withdraw'],
      `withdrawable from ${state}`,
    );
  }
  // ...and still not from the state it targets.
  assert.deepEqual(
    availableCommands([withdraw], { id: 'p', publishState: 'Withdrawn' }, [CATEGORY, machine]),
    [],
  );
});

test('the lifecycle machine is the one with transitions, not the first declared', async () => {
  // `category` is declared before `publishState` on the real entity, and both compile to
  // machines. `lifecycleMachineFor` is the single rule that picks between them; the
  // contract's `stateField` inference and the client's `stateMachineFor` both follow it,
  // which is what stops the three from disagreeing about which column is the lifecycle.
  const { lifecycleMachineFor } = await load();
  assert.equal(lifecycleMachineFor(MACHINES, 'Product')?.field, 'publishState');
  // Asked for one by name, that is the one returned.
  assert.equal(lifecycleMachineFor(MACHINES, 'Product', 'category')?.field, 'category');
  // An entity with only a taxonomy has no lifecycle, and still reports the machine it
  // has, so a badge can be drawn from it.
  assert.equal(lifecycleMachineFor([CATEGORY], 'Product')?.field, 'category');
  assert.equal(lifecycleMachineFor([], 'Product'), null);
});

test("the entity's declared stateField outranks the transitions inference", async () => {
  // Two lifecycles on one entity. `fulfilment` is declared first and carries
  // transitions, so "the machine with transitions" picks it -- and the contract says the
  // entity's state field is `billing`. An inference that overrules the author's own
  // declaration cannot be overridden: the badge, the stepper and the command gate would
  // all drive the wrong column, and nothing in the pack could say otherwise.
  //
  // `stateFieldOf` in forge already read `entity.stateField` first. This is the client
  // reading it the same way, which is the whole point of the two rules being one rule.
  const { lifecycleMachineFor, availableCommands } = await load();
  const fulfilment = {
    entity: 'Order', field: 'fulfilment', fieldLabel: 'Fulfilment', lifecycle: true,
    states: ['Packing', 'Shipped'],
    transitions: [{ from: ['Packing'], to: 'Shipped', label: 'Ship' }],
  };
  const billing = {
    entity: 'Order', field: 'billing', fieldLabel: 'Billing', lifecycle: true,
    states: ['Unbilled', 'Invoiced'],
    transitions: [{ from: ['Unbilled'], to: 'Invoiced', label: 'Invoice' }],
  };
  const machines = [fulfilment, billing];
  const entities = [{ name: 'Order', label: 'Order', stateField: 'billing', fields: [] }];

  assert.equal(lifecycleMachineFor(machines, 'Order', undefined, entities)?.field, 'billing',
    'the declared field wins over the one that merely has transitions');
  // Told nothing, it still has to answer, and the transitions rule is the fallback.
  assert.equal(lifecycleMachineFor(machines, 'Order')?.field, 'fulfilment');
  // A declaration naming a field with no machine falls back rather than returning null:
  // that is a contract defect for the static gate to name, not a reason to draw nothing.
  assert.equal(
    lifecycleMachineFor(machines, 'Order', undefined, [{ name: 'Order', stateField: 'ghost', fields: [] }])?.field,
    'fulfilment',
  );

  // And it reaches the gate: an effect that omits `field` is resolved against the
  // declared lifecycle, so this command is read as `billing -> Invoiced`.
  const invoice = { id: 'invoice', label: 'Invoice', entity: 'Order', type: 'run_workflow', stateEffects: [{ field: null, to: 'Invoiced' }] };
  const record = { id: 'o1', fulfilment: 'Packing', billing: 'Invoiced' };
  assert.deepEqual(
    availableCommands([invoice], record, machines, entities).map(action => action.id),
    [],
    'already Invoiced on the declared lifecycle, so there is no edge and no button',
  );
  assert.deepEqual(
    availableCommands([invoice], { ...record, billing: 'Unbilled' }, machines, entities).map(action => action.id),
    ['invoice'],
  );
});

test('a command is offered only when every state change it declares is legal', async () => {
  // A command can be bound to two workflows, or to one whose steps `set_state` twice.
  // The server runs them in order and throws on the first illegal edge, so a command
  // whose *second* move is illegal 400s exactly like the one this fix started from --
  // and a client reading one effect and stopping would draw its button anyway.
  const { availableCommands } = await load();
  const fulfilment = {
    entity: 'Order', field: 'fulfilment', fieldLabel: 'Fulfilment', lifecycle: true,
    states: ['Packing', 'Shipped'],
    transitions: [{ from: ['Packing'], to: 'Shipped', label: 'Ship' }],
  };
  const billing = {
    entity: 'Order', field: 'billing', fieldLabel: 'Billing', lifecycle: true,
    states: ['Unbilled', 'Invoiced'],
    transitions: [{ from: ['Unbilled'], to: 'Invoiced', label: 'Invoice' }],
  };
  const machines = [fulfilment, billing];
  const shipAndBill = {
    id: 'ship-order', label: 'Ship', entity: 'Order', type: 'run_workflow',
    stateEffects: [
      { field: 'fulfilment', to: 'Shipped' },
      { field: 'billing', to: 'Invoiced' },
    ],
  };
  assert.deepEqual(
    availableCommands([shipAndBill], { id: 'o1', fulfilment: 'Packing', billing: 'Unbilled' }, machines).map(a => a.id),
    ['ship-order'],
    'both edges exist from here',
  );
  // The half-legal record: the first move is fine, the second is a no-op the server
  // refuses. Reading only `stateEffects[0]` is what put a button here.
  assert.deepEqual(
    availableCommands([shipAndBill], { id: 'o2', fulfilment: 'Packing', billing: 'Invoiced' }, machines),
    [],
    'the second move has no edge, so the command cannot run and is not offered',
  );
  // ...and the mirror image, so this is not passing by reading the last effect either.
  assert.deepEqual(
    availableCommands([shipAndBill], { id: 'o3', fulfilment: 'Shipped', billing: 'Unbilled' }, machines),
    [],
    'the first move has no edge',
  );
  // An unreadable second effect still leaves the command to the server, the same way a
  // single unreadable one does.
  const withOrphan = {
    ...shipAndBill,
    stateEffects: [{ field: 'fulfilment', to: 'Shipped' }, { field: 'title', to: 'x' }],
  };
  assert.deepEqual(
    availableCommands([withOrphan], { id: 'o4', fulfilment: 'Packing', billing: 'Unbilled' }, machines).map(a => a.id),
    ['ship-order'],
  );
});

// The other half of "one control per thing you can do": a command that survived the
// availability filter above may still be a duplicate of the lifecycle stepper drawn on
// the same surface.
//
// Measured on the same catalogue after the availability fix landed. Every state offered
// its one legal move twice:
//
//   Published  -> [Archive, Archive]
//   Draft      -> [Publish, Publish]
//   Archived   -> [Restore, Publish]
//
// once as a stepper pill and once as a custom command bound to a workflow whose only step
// was that transition. Both worked, both were legal, and `unreachableCommandTargets` had
// nothing to report -- the defect is entirely in there being two of them.
//
// `[Restore, Publish]` is why the test is the effect and not the label: one edge
// (`Archived -> Published`), two words for it.
const STATE_ONLY = action => ({ ...action, stateOnly: true });

test('a command that is only a transition the stepper already drew is not drawn twice', async () => {
  const { withoutDrawnTransitions } = await load();
  // `Archived`: the stepper draws `Restore` for `-> Published`, and the custom command
  // bound to `wf-publish-product` moves to the same state under a different name.
  const drawn = [{ to: 'Published', label: 'Restore', allowed: true }];
  assert.deepEqual(
    withoutDrawnTransitions([STATE_ONLY(PUBLISH)], drawn, MACHINE),
    [],
    'different label, same edge -- the pill is already this command',
  );
  // `Draft`: the honestly-named pair, and the one a label comparison would have caught.
  assert.deepEqual(
    withoutDrawnTransitions(
      [STATE_ONLY(PUBLISH)], [{ to: 'Published', label: 'Publish', allowed: true }], MACHINE,
    ),
    [],
  );
  // A command reaching somewhere the stepper does not go keeps its button, on the same
  // record and in the same call as one that is dropped.
  assert.deepEqual(
    withoutDrawnTransitions(
      [STATE_ONLY(PUBLISH), STATE_ONLY(ARCHIVE)],
      [{ to: 'Published', label: 'Publish', allowed: true }],
      MACHINE,
    ).map(action => action.id),
    ['archive-product'],
    'Archive is not among the drawn transitions, so it is the only way to archive',
  );
});

test('a command that does more than move state is never a duplicate of a pill', async () => {
  const { withoutDrawnTransitions } = await load();
  // `wf-accept-quote` in the real pack: `[set_state state -> Accepted, create_record
  // CustomOrder]`. Its state move matches the pill exactly, and it is not the pill --
  // dropping it deletes the only control in the product that makes the order, silently.
  const accept = {
    id: 'accept-quote', label: 'Accept', entity: 'Product', type: 'run_workflow',
    stateEffects: [{ field: 'publishState', to: 'Published' }],
  };
  const drawn = [{ to: 'Published', label: 'Publish', allowed: true }];
  assert.deepEqual(
    withoutDrawnTransitions([accept], drawn, MACHINE).map(action => action.id),
    ['accept-quote'],
    'no `stateOnly`, so the workflow does something the pill does not',
  );
  // Same command, same label as the pill, still kept: this does not read labels.
  assert.deepEqual(
    withoutDrawnTransitions([{ ...accept, label: 'Publish' }], drawn, MACHINE).length,
    1,
  );
  // A command that moves a second column as well. The pill moves one; taking it would
  // leave `billing` where it was, so the two are not the same click.
  const publishAndBill = STATE_ONLY({
    ...PUBLISH,
    stateEffects: [
      { field: 'publishState', to: 'Published' },
      { field: 'billing', to: 'Invoiced' },
    ],
  });
  assert.deepEqual(
    withoutDrawnTransitions([publishAndBill], drawn, MACHINE).map(action => action.id),
    ['publish-product'],
    'the second effect is on a column this stepper does not drive',
  );
  // And a command that moves no state at all is untouched, as it is by every rule here.
  assert.deepEqual(
    withoutDrawnTransitions([EXPORT], drawn, MACHINE).map(action => action.id),
    ['export-catalogue'],
  );
});

test('nothing is hidden behind a control the reader cannot use', async () => {
  const { withoutDrawnTransitions } = await load();
  // A stepper this role may look at and not drive. `useTransitions` still returns the
  // edges, marked `allowed: false`, and `LifecycleStepper` renders them unclickable.
  // The two go through different server checks -- `manusDomain.transition` enforces the
  // role's transition permissions and `manusDomain.action` does not -- so a role that may
  // run the command and not the transition would have been left with neither.
  assert.deepEqual(
    withoutDrawnTransitions(
      [STATE_ONLY(PUBLISH)], [{ to: 'Published', label: 'Publish', allowed: false }], MACHINE,
    ).map(action => action.id),
    ['publish-product'],
  );
  // The surface drew no stepper: a dialog withholding it from a read-only role, or an
  // entity whose machine has no states. `[]` in, everything out.
  assert.deepEqual(
    withoutDrawnTransitions([STATE_ONLY(PUBLISH)], [], MACHINE).map(action => action.id),
    ['publish-product'],
  );
  // No machine to compare against -- the caller found none, so it drew no pills either.
  assert.deepEqual(
    withoutDrawnTransitions(
      [STATE_ONLY(PUBLISH)], [{ to: 'Published', label: 'Publish', allowed: true }], null,
    ).map(action => action.id),
    ['publish-product'],
  );
  // A pill on a different column. `category` is the taxonomy beside the lifecycle, and a
  // stepper over it reaching `Published` would be a coincidence of state names.
  assert.deepEqual(
    withoutDrawnTransitions(
      [STATE_ONLY(PUBLISH)], [{ to: 'Published', label: 'Publish', allowed: true }], CATEGORY,
    ).map(action => action.id),
    ['publish-product'],
  );
});

// Two moves on one column are a walk, not two independent checks.
//
// `availableCommands` above judged every effect against the record as it arrived, which
// is right only while no two effects touch the same field. `repository.ts` writes the
// record between steps -- `current = persistActionUpdate(...)` -- and looks the next
// transition up from what it just wrote, so a second move on the same column starts
// where the first one ended. Judging it from the original state is wrong in both
// directions at once, and an independent review reproduced both against the shipped
// code:
//
//   Draft -> Review -> Published   the server completes it; the client hid the button,
//                                  because `Draft -> Published` is not an edge
//   Draft -> Review, Draft -> Rejected
//                                  the client drew the button, because both edges leave
//                                  `Draft`; the server ran the first, then refused
//                                  `Review -> Rejected` with the same 400 this whole
//                                  fix began from
//
// So the state is carried, per field, across the list.
const CHAIN_MACHINE = {
  entity: 'Doc', field: 'state', fieldLabel: 'State', lifecycle: true,
  states: ['Draft', 'Review', 'Published', 'Rejected'],
  transitions: [
    { from: ['Draft'], to: 'Review', label: 'Submit' },
    { from: ['Review'], to: 'Published', label: 'Publish' },
    { from: ['Draft'], to: 'Rejected', label: 'Reject' },
  ],
};

test('two moves on one column are walked in order, not judged from the start', async () => {
  const { availableCommands } = await load();
  const chain = {
    id: 'submit-and-publish', label: 'Submit and publish', entity: 'Doc', type: 'run_workflow',
    stateEffects: [{ field: 'state', to: 'Review' }, { field: 'state', to: 'Published' }],
  };
  assert.deepEqual(
    availableCommands([chain], { id: 'd1', state: 'Draft' }, [CHAIN_MACHINE]).map(a => a.id),
    ['submit-and-publish'],
    'Draft -> Review -> Published: the server completes this, so the button belongs on the page',
  );
  // The same command one state later: `Review -> Review` is the refusal
  // `String(current[field]) === step.to` produces, so the first step already fails.
  assert.deepEqual(
    availableCommands([chain], { id: 'd2', state: 'Review' }, [CHAIN_MACHINE]),
    [],
    'the first move has no edge out of Review',
  );
});

test('a second move the first one makes illegal is not offered', async () => {
  const { availableCommands } = await load();
  // Both edges leave `Draft`, and only the first of them ever runs from there. Judged
  // against the arriving record this reads as two legal moves; walked, the second is
  // `Review -> Rejected`, which the machine does not declare.
  const fork = {
    id: 'triage', label: 'Triage', entity: 'Doc', type: 'run_workflow',
    stateEffects: [{ field: 'state', to: 'Review' }, { field: 'state', to: 'Rejected' }],
  };
  assert.deepEqual(
    availableCommands([fork], { id: 'd3', state: 'Draft' }, [CHAIN_MACHINE]),
    [],
    'the server runs Draft -> Review and then answers 400 on Review -> Rejected',
  );
  // Repeating one move is the same defect in its smallest form: the second step finds
  // the record already there, and `current === to` is a refusal.
  const twice = {
    id: 'publish-twice', label: 'Publish twice', entity: 'Doc', type: 'run_workflow',
    stateEffects: [{ field: 'state', to: 'Review' }, { field: 'state', to: 'Review' }],
  };
  assert.deepEqual(
    availableCommands([twice], { id: 'd4', state: 'Draft' }, [CHAIN_MACHINE]),
    [],
    'a command that moves to where it has just moved cannot run',
  );
});

test('the walk is per column, so a second machine starts from the record', async () => {
  const { availableCommands } = await load();
  // Carrying one simulated value across every field would be the opposite mistake.
  const billing = {
    entity: 'Doc', field: 'billing', fieldLabel: 'Billing', lifecycle: true,
    states: ['Unbilled', 'Invoiced'],
    transitions: [{ from: ['Unbilled'], to: 'Invoiced', label: 'Invoice' }],
  };
  const both = {
    id: 'submit-publish-bill', label: 'Do it all', entity: 'Doc', type: 'run_workflow',
    stateEffects: [
      { field: 'state', to: 'Review' },
      { field: 'billing', to: 'Invoiced' },
      { field: 'state', to: 'Published' },
    ],
  };
  assert.deepEqual(
    availableCommands([both], { id: 'd5', state: 'Draft', billing: 'Unbilled' }, [CHAIN_MACHINE, billing])
      .map(a => a.id),
    ['submit-publish-bill'],
    'the interleaved billing move does not reset the state walk',
  );
  assert.deepEqual(
    availableCommands([both], { id: 'd6', state: 'Draft', billing: 'Invoiced' }, [CHAIN_MACHINE, billing]),
    [],
    'and the billing column is still judged from the record it arrives on',
  );
});

test('a command that walks two states is never a duplicate of one pill', async () => {
  const { withoutDrawnTransitions } = await load();
  // `withoutDrawnTransitions` compared *every* effect against the drawn set, so a
  // command walking `Draft -> Review -> Published` on a surface that drew both pills
  // matched both and vanished -- removing the only control that performs the walk in
  // one click. One pill is one edge; only a command that is exactly one edge can be it.
  const walk = {
    id: 'submit-and-publish', label: 'Submit and publish', entity: 'Doc', type: 'run_workflow',
    stateOnly: true,
    stateEffects: [{ field: 'state', to: 'Review' }, { field: 'state', to: 'Published' }],
  };
  const drawn = [{ to: 'Review', allowed: true }, { to: 'Published', allowed: true }];
  assert.deepEqual(
    withoutDrawnTransitions([walk], drawn, CHAIN_MACHINE).map(a => a.id),
    ['submit-and-publish'],
    'two clicks on the stepper are not the same control as one command',
  );
});

// `recordTransitions` — the steps a *board card* offers, computed without a hook.
//
// Both halves of the `state-transition:<view>:missing-control` failure this was written
// for. The freediving lane failed it at `mobile` and the content studio at `desktop`,
// and the cause was the same in both: `BoardView` was the one collection surface in the
// fragment with neither an inline stepper nor a `RecordDetailDialog` behind its rows, so
// the only way to move a card between the columns the board itself draws was to drag it.
// Native HTML5 drag-and-drop does not fire on touch, which is exactly why one lane failed
// at mobile and passed at desktop over the same records.
//
// A hook could not answer this. `useTransitions` in `@/business` computes the same list
// and is a hook, so it can be called once per surface and never once per card — a board
// has one card per record. This is that body with the grant list passed in.
test('a board card offers the steps its own record can take, and only those', async () => {
  const { recordTransitions } = await load();
  const draft = recordTransitions(MACHINE, { publishState: 'Draft' }, true);
  assert.deepEqual(draft.map(step => step.to), ['Published'],
    'a Draft record reaches Published and nothing else');
  const archived = recordTransitions(MACHINE, { publishState: 'Archived' }, true);
  assert.deepEqual(archived.map(step => step.to), ['Published']);
  // The negative that matters: a board draws every state as a column, and a card that
  // offered the machine's whole edge list would offer moves the server refuses with the
  // same 400 the file above this test exists to prevent.
  assert.equal(draft.some(step => step.to === 'Archived'), false,
    'Draft -> Archived is not a declared edge and must not be drawn from a Draft card');
});

test('a refused step is drawn and marked, never dropped', async () => {
  const { recordTransitions } = await load();
  // The grant names the transition by label, which is how 648 of the corpus's 691
  // transition grants name it; `to` alone is a stricter rule wearing the same name.
  const granted = recordTransitions(MACHINE, { publishState: 'Draft' }, ['Publish']);
  assert.deepEqual(granted.map(step => [step.to, step.allowed]), [['Published', true]]);
  const refused = recordTransitions(MACHINE, { publishState: 'Draft' }, ['SomethingElse']);
  assert.equal(refused.length, 1,
    'a lifecycle whose refused steps vanish reads as a shorter lifecycle');
  assert.equal(refused[0].allowed, false);
});

test('recordTransitions reads a wildcard `from` and refuses a self-edge', async () => {
  const { recordTransitions } = await load();
  const machine = {
    ...MACHINE,
    transitions: [...MACHINE.transitions, { from: ['*'], to: 'Archived', label: 'Void' }],
  };
  // `*` is the wildcard `repository.ts` and `transitionIsLegal` both honour. `useTransitions`
  // reads `from.includes(current)` alone, so a machine declaring one had every wildcard step
  // withheld from the card while the server accepted it.
  assert.deepEqual(recordTransitions(machine, { publishState: 'Draft' }, true).map(step => step.to),
    ['Published', 'Archived']);
  // Already there. The server refuses `current === to` and a card that offers it is the
  // 400 this file opens with.
  assert.deepEqual(recordTransitions(machine, { publishState: 'Archived' }, true).map(step => step.to),
    ['Published'], 'Archived -> Archived is a self-edge and is not a step');
});

test('recordTransitions says nothing when there is nothing to say', async () => {
  const { recordTransitions } = await load();
  assert.deepEqual(recordTransitions(MACHINE, null, true), []);
  assert.deepEqual(recordTransitions(null, { publishState: 'Draft' }, true), []);
  // A taxonomy is not a lifecycle. `TAXONOMY` declares states and no transitions, and a
  // board over it draws columns nobody can move between — correctly.
  assert.deepEqual(recordTransitions(CATEGORY, { category: 'Sofa' }, true), []);
  // A record whose state has not loaded, or is not a string.
  assert.deepEqual(recordTransitions(MACHINE, { publishState: null }, true), []);
});

// The helper above is only worth having if the board calls it. `recordTransitions` passed
// every assertion in this file while `BoardView` still drew nothing but 编辑 and a custom
// command — a green unit test over a function nothing renders is the shape of the two run7
// failures, not evidence against them.
test('BoardView draws each card’s transitions with the markers the browser pass reads', async () => {
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const source = await readFile(
    path.join(root, 'template-fragment/structures/entity-view-adapters.tsx'), 'utf8');
  // The board's `renderItem` and nothing else: this file holds four surfaces and an
  // assertion over the whole of it would pass on a Calendar's dialog.
  const board = source.slice(source.indexOf('export function BoardView'),
    source.indexOf('export function CalendarView'));
  assert.ok(board.length > 0, 'BoardView must still be in this file');
  assert.match(board, /recordTransitions\(machine, record, permissions\.transitions\)/u,
    'the card computes the steps for its own record, not the machine’s whole edge list');
  // Both markers, because the collector reads either. `data-business-action="transition"`
  // is what `ActionButton action="transition"` emits.
  assert.match(board, /action="transition"/u);
  assert.match(board, /data-transition-to=\{step\.to\}/u);
  // Inside the card. The collector scopes its search to `[data-record-id]`, so a control
  // in a portal dialog — which is how List, Calendar, Timeline and Dashboard reach a
  // transition — is not one this check can see, and a board is the surface whose whole
  // subject is the lifecycle anyway.
  const card = board.slice(board.indexOf('data-record-id={record.id}'));
  assert.ok(card.indexOf('data-transition-to') > -1
    && card.indexOf('data-transition-to') < card.indexOf('</div>\n          );'),
    'the transition control must sit inside the card, not beside the board');
  // Not offered twice under two names. The content-studio board drew 归档任务, a command
  // whose whole workflow is one edge, next to a lifecycle that now offers 废弃任务 to the
  // same state.
  assert.match(board, /withoutDrawnTransitions\(\s*recordCommands,/u,
    'custom commands are drawn minus the pills this card already is');
  // 反向那一半：字面和某个命令完全相同、又走同一条边的药丸，让位给命令。一份交付出去的合同
  // 审批看板每张卡上都是「业务方提交 · 编辑」再加一个「业务方提交」——两个控件一个词，而药丸
  // 只改状态、会把工作流剩下那半跳过。
  assert.match(board, /withoutSupersededTransitions\(\s*\n?\s*recordTransitions\(machine, record, permissions\.transitions\),\s*\n?\s*recordCommands,/u,
    'a pill an identically-named command supersedes is not drawn beside it');
  // Dragging stays. It is a faster way to do the same thing for whoever has a pointer;
  // it was never the only way it could be.
  assert.match(board, /onMove=\{permissions\.canUpdate/u);
});

test('an action declares its own availability, and that is the only gate a stateless command has', async () => {
  // `showWhen: { field, values }` is on ten corpus actions and, until this, was read by
  // nothing: `open-shell.mjs` dropped it from the projected contract and no surface asked
  // for it. Six of the ten are `update_status` commands whose `stateEffects` already hide
  // them where the move would be illegal, which is why the omission stayed invisible.
  //
  // The other four have no state effect at all. `operations-backoffice` declares
  // 转销售订单 — `create_related`, `Quote -> SalesOrder` — available only on an accepted
  // quote, and it rendered on every quote in the product.
  const { availableCommands, showWhenMatches } = await import(
    '../template-fragment/structures/command-availability.ts'
  );
  const convert = {
    id: 'convert-order',
    label: '转销售订单',
    entity: 'Quote',
    type: 'create_related',
    showWhen: { field: 'status', values: ['已接受'] },
  };

  assert.equal(showWhenMatches(convert.showWhen, { status: '已接受' }), true);
  assert.equal(showWhenMatches(convert.showWhen, { status: '草稿' }), false);
  // Absent means available. This narrows a command; it never invents a condition the
  // contract did not write.
  assert.equal(showWhenMatches(undefined, { status: '草稿' }), true);
  assert.equal(showWhenMatches({ field: 'status', values: [] }, { status: '草稿' }), true);
  // A field the record does not carry is not a match: the declaration is about a value,
  // and a record with no such value is not in the set.
  assert.equal(showWhenMatches(convert.showWhen, { other: '已接受' }), false);

  // And it reaches the filter the surfaces actually call, ahead of the state walk — a
  // command that moves no state passes every check below it.
  assert.deepEqual(
    availableCommands([convert], { status: '已接受' }, [], []).map(action => action.id),
    ['convert-order'],
  );
  assert.deepEqual(availableCommands([convert], { status: '草稿' }, [], []), []);
});

// 只写字段的命令,在写不出任何变化的记录上收起来。
//
// 上面那一整套判据只认 `set_state`。一个用 `update_record` 翻布尔位的命令带不出 `stateEffects`,
// 于是 `availableCommands` 一律放行 —— 交付的账单产品里,每一行同时画着「标记已付」和
// 「取消已付」,不论这条账单当前是不是已付,点了还看不出变化。验收把它记了三遍。
//
// 缺的不是读 `showWhen` 的能力(那个早就有),而是没有任何生成器会写 showWhen:语料 613 个
// 动作里只有 10 个带,全出自手写包,derive 产出的产品一个都没有。所以判据必须从命令自己
// 做的事里推出来,而不是等契约声明。
const MARK_PAID = {
  id: 'mark-paid', label: '标记已付', entity: 'Bill', type: 'run_workflow',
  writeEffects: [{ field: 'isPaid', to: true }],
};
const UNMARK_PAID = {
  id: 'unmark-paid', label: '取消已付', entity: 'Bill', type: 'run_workflow',
  writeEffects: [{ field: 'isPaid', to: false }],
};

test('两个互斥的写字段命令,一条记录上只留下会改东西的那一个', async () => {
  const { availableCommands } = await load();
  const unpaid = { id: 'b1', isPaid: false };
  const paid = { id: 'b2', isPaid: true };
  assert.deepEqual(
    availableCommands([MARK_PAID, UNMARK_PAID], unpaid, MACHINES).map(a => a.id),
    ['mark-paid'], '未付的账单不该提供「取消已付」——它什么都不会改');
  assert.deepEqual(
    availableCommands([MARK_PAID, UNMARK_PAID], paid, MACHINES).map(a => a.id),
    ['unmark-paid'], '已付的账单不该提供「标记已付」');
});

test('写多个字段时,只要有一个还会改,命令就留着', async () => {
  const { availableCommands } = await load();
  const both = {
    id: 'settle', label: '结清', entity: 'Bill', type: 'run_workflow',
    writeEffects: [{ field: 'isPaid', to: true }, { field: 'channel', to: 'bank' }],
  };
  const half = { id: 'b3', isPaid: true, channel: 'cash' };
  assert.deepEqual(availableCommands([both], half, MACHINES).map(a => a.id), ['settle'],
    '已付但渠道不同,这条命令仍然会改一样东西');
  assert.deepEqual(
    availableCommands([both], { id: 'b4', isPaid: true, channel: 'bank' }, MACHINES).map(a => a.id),
    [], '两样都已经是目标值,这一次点击什么都不会发生');
});

test('null 与字段根本不存在算同一件事', async () => {
  const { availableCommands } = await load();
  const clear = {
    id: 'clear-note', label: '清除备注', entity: 'Bill', type: 'run_workflow',
    writeEffects: [{ field: 'note', to: null }],
  };
  assert.deepEqual(availableCommands([clear], { id: 'b5' }, MACHINES).map(a => a.id), [],
    '契约写 null 而记录里干脆没有这个键,是同一个状态');
  assert.deepEqual(availableCommands([clear], { id: 'b6', note: 'x' }, MACHINES).map(a => a.id),
    ['clear-note'], '有备注可清,命令留着');
});

test('没有 writeEffects 的命令一律放行,收窄不发明条件', async () => {
  const { availableCommands } = await load();
  // 含 `$now` 或混了 `create_record` 的命令根本拿不到这个键 —— 见 `actionWriteEffects`。
  assert.deepEqual(availableCommands([EXPORT], { id: 'b7', isPaid: true }, MACHINES).map(a => a.id),
    ['export-catalogue'], '证不出来就照常画,这是这个文件一直以来的立场');
  assert.deepEqual(
    availableCommands([{ ...MARK_PAID, writeEffects: [] }], { id: 'b8', isPaid: true }, MACHINES)
      .map(a => a.id),
    ['mark-paid'], '空的效果表不是「无操作」的证据');
});
