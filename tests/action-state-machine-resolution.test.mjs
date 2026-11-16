import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Which column a field-less `set_state` moves, decided once for the whole product.
//
// A workflow step may omit `field`, and then three readers have to agree about what it
// meant. Forge's `stateFieldOf` resolves it when compiling the contract and the static
// gate checks it there; the generated server resolved it separately, with
// `domainPlan.stateMachines.find(machine => machine.entity === name)` -- the *first*
// machine in declaration order. On the catalogue that started this, `Product` declares
// `category` (a taxonomy: options, no transitions) before `publishState`, so the button
// was gated on the lifecycle and the mutation was applied to the taxonomy. The rule was
// split down the middle, and the half nobody read was the one that writes.
//
// `resolveActionStateMachine` is that rule, in the server, matching forge exactly:
// an explicitly named field wins, then the entity's own declared `stateField`, then a
// machine that actually carries transitions, then whatever there is.
//
// Imported as source. The fragment has one type-only import, so node runs it with no
// build step and these are assertions about the shipped function rather than regexes
// over its text.
const ADAPTER = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain',
);
const load = () => import(path.join(ADAPTER, 'state-machine-resolution.ts'));

// The real shape: a taxonomy declared first, the lifecycle second.
const TAXONOMY = { entity: 'Product', field: 'category', states: ['Sofa', 'Chair'], transitions: [] };
const LIFECYCLE = {
  entity: 'Product',
  field: 'publishState',
  states: ['Draft', 'Published', 'Archived'],
  transitions: [
    { from: ['Draft'], to: 'Published', label: 'Publish' },
    { from: ['Published'], to: 'Archived', label: 'Archive' },
  ],
};

test('a set_state step naming no field lands on the lifecycle, not the first machine', async () => {
  const { resolveActionStateMachine } = await load();
  const plan = {
    entities: [{ name: 'Product', stateField: null, fields: [] }],
    stateMachines: [TAXONOMY, LIFECYCLE],
  };
  // `step.field` is `undefined` on a step that omits it, and `repository.ts` passes it
  // straight through -- so `undefined` is the input this has to get right.
  assert.equal(resolveActionStateMachine(plan, 'Product', undefined)?.field, 'publishState',
    'declaration order picked `category`, and the write went to the wrong column');
  assert.equal(resolveActionStateMachine(plan, 'Product')?.field, 'publishState');
});

test('a named field is the field, taxonomy or not', async () => {
  // A step that says `category` means `category`. Resolution decides what an omission
  // meant; it never overrules a step that spoke.
  const { resolveActionStateMachine } = await load();
  const plan = {
    entities: [{ name: 'Product', stateField: null, fields: [] }],
    stateMachines: [TAXONOMY, LIFECYCLE],
  };
  assert.equal(resolveActionStateMachine(plan, 'Product', 'category')?.field, 'category');
  // A named field with no machine behind it resolves to nothing, and `repository.ts`
  // answers `400 No state machine for action` rather than writing to some other column.
  assert.equal(resolveActionStateMachine(plan, 'Product', 'title'), null);
});

test("the entity's declared stateField outranks the transitions inference", async () => {
  // Two real lifecycles, and the plan names one of them. An inference that outranks the
  // author's declaration cannot be overridden from the pack -- the server would keep
  // writing to the other column no matter what the definition said.
  const { resolveActionStateMachine } = await load();
  const fulfilment = {
    entity: 'Order', field: 'fulfilment', states: ['Packing', 'Shipped'],
    transitions: [{ from: ['Packing'], to: 'Shipped', label: 'Ship' }],
  };
  const billing = {
    entity: 'Order', field: 'billing', states: ['Unbilled', 'Invoiced'],
    transitions: [{ from: ['Unbilled'], to: 'Invoiced', label: 'Invoice' }],
  };
  const machines = [fulfilment, billing];
  assert.equal(
    resolveActionStateMachine({ entities: [{ name: 'Order', stateField: 'billing' }], stateMachines: machines }, 'Order')?.field,
    'billing',
  );
  // Nothing declared: the transitions rule is the fallback, and it is the first machine
  // that has any.
  assert.equal(
    resolveActionStateMachine({ entities: [{ name: 'Order' }], stateMachines: machines }, 'Order')?.field,
    'fulfilment',
  );
  // A declaration naming a field with no machine falls back rather than refusing --
  // forge's static gate is where that defect gets named.
  assert.equal(
    resolveActionStateMachine({ entities: [{ name: 'Order', stateField: 'ghost' }], stateMachines: machines }, 'Order')?.field,
    'fulfilment',
  );
  assert.equal(resolveActionStateMachine({ entities: [], stateMachines: [] }, 'Order'), null);
});

test('the server resolves through this rule and not by declaration order', async () => {
  // The behaviour above is only the product's behaviour if `repository.ts` calls it.
  // Both action paths -- a workflow's `set_state` step and an action's own
  // `statusField`/`statusValue` -- used to reach for the plan's list directly.
  //
  // The two paths are now one function. `applyStateMove` was extracted when a third caller
  // arrived — a satisfied `approval_gate` applying its policy's `approvedState` — and three
  // copies of "find the edge, refuse what the machine does not declare, evaluate the
  // constraints" is how three callers end up with three answers to "may this move happen".
  // So this checks the same thing in the shape it now has: one resolver call, and every
  // path reaching it through that function rather than around it.
  const repository = await readFile(path.join(ADAPTER, 'repository.ts'), 'utf8');
  assert.match(repository, /import \{ resolveActionStateMachine \} from '\.\/state-machine-resolution';/u);
  // Only the calls that *drive a move*. A `field => resolveActionStateMachine(...)` arrow is
  // this same rule handed to a reader — `actionStateMovesReachable` asking "where does this
  // record stand" — and it is the resolver being used as the one rule, not a fourth copy of
  // it. Counting those made this assertion fail the moment reachability started reading the
  // lifecycle, which is the opposite of what it is for.
  const resolverCalls = repository.match(/(?<!=>\s)resolveActionStateMachine\(domainPlan, entityName, ([^)]*)\)/gu) ?? [];
  assert.deepEqual(resolverCalls, [
    'resolveActionStateMachine(domainPlan, entityName, policy.stateField)',
    'resolveActionStateMachine(domainPlan, entityName, field)',
  ], 'the state move resolves the machine once, and the approval gate reads its own column');
  assert.match(repository, /function applyStateMove\([\s\S]*?resolveActionStateMachine\(domainPlan, entityName, field\)/u,
    'the one resolver call that drives a move is inside applyStateMove');
  assert.match(repository, /applyStateMove\(entityName, id, current, step\.field, step\.to, actor\)/u,
    'the set_state path');
  assert.match(repository, /applyStateMove\(\s*entityName,\s*id,\s*current,\s*declaredStatus\.statusField,\s*declaredStatus\.statusValue,/u,
    'the statusField/statusValue path');
  const byDeclarationOrder = repository.match(
    /domainPlan\.stateMachines\.find\(\s*(?:\([^)]*\)|\w+)\s*=>[^;]*?entity === entityName[^;]*?\)/gsu,
  ) ?? [];
  assert.deepEqual(byDeclarationOrder, [],
    'no action path may take the first machine on the entity again');
});

test('the resolver agrees with forge on every shape the compiler can produce', async () => {
  // The two rules are only one rule if they answer the same on every input, so this
  // asks both. `stateFieldOf` reads an entity's fields; `resolveActionStateMachine`
  // reads a plan's machines.
  //
  // Through the real compiler, because a hand-built plan is not the plan that ships and
  // this test passed for months while the product disagreed with itself. `compileEntity`
  // emitted `stateField` only where the contract declared one, and `compileStateMachines`
  // sorts machines by id -- so the resolver's fall-through to "the first machine carrying
  // transitions" read alphabetical order where forge reads declaration order. Building
  // the plan's machines here in the order the fields were written hid exactly that.
  const { resolveActionStateMachine } = await load();
  const { stateFieldOf } = await import('../packages/forge/scripts/lib/contract-commands.mjs');
  const { compileDomainPlan } = await import('../packages/shared/scripts/domain-plan.mjs');
  const taxonomy = { name: 'category', label: 'Category', type: 'status', options: ['Sofa'] };
  const lifecycle = {
    name: 'publishState', label: 'Publish state', type: 'status', options: ['Draft', 'Published'],
    transitions: [{ from: 'Draft', to: 'Published', label: 'Publish' }],
  };
  const second = {
    name: 'billing', label: 'Billing', type: 'status', options: ['Unbilled', 'Invoiced'],
    transitions: [{ from: 'Unbilled', to: 'Invoiced', label: 'Invoice' }],
  };
  // Two lifecycles whose declaration order is the reverse of their alphabetical order:
  // the shape the sort silently inverted. `zFlow` is what an author reading the contract
  // sees driven, and it is what the server drove only once the plan carried the answer.
  const zFlow = {
    name: 'zFlow', label: 'Z flow', type: 'status', options: ['Draft', 'Done'],
    transitions: [{ from: 'Draft', to: 'Done', label: 'Finish' }],
  };
  const aFlow = {
    name: 'aFlow', label: 'A flow', type: 'status', options: ['Open', 'Shut'],
    transitions: [{ from: 'Open', to: 'Shut', label: 'Shut' }],
  };
  const shapes = [
    { fields: [taxonomy, lifecycle] },
    { fields: [lifecycle, taxonomy] },
    { fields: [taxonomy] },
    { fields: [lifecycle, second] },
    { fields: [zFlow, aFlow] },
    { fields: [aFlow, zFlow] },
    { stateField: 'aFlow', fields: [zFlow, aFlow] },
    { stateField: 'billing', fields: [lifecycle, second] },
    { stateField: 'category', fields: [taxonomy, lifecycle] },
    { fields: [] },
  ];
  for (const shape of shapes) {
    const entity = { name: 'Product', label: 'Product', primaryField: 'id', ...shape };
    const plan = compileDomainPlan({ app: { name: 'catalogue', entities: [entity] } });
    assert.equal(
      resolveActionStateMachine(plan, 'Product')?.field ?? null,
      stateFieldOf(entity) ?? null,
      `the two readers disagree on ${JSON.stringify(shape)}`,
    );
  }

  // And the shapes where the entity alone cannot answer, which is why the two came apart
  // again after this test was written. Every shape above is settled by the entity's own
  // fields, so both readers could reach it from an entity and this test never handed
  // either one an app. Two columns *both* carrying transitions and no `stateField` is the
  // shape neither shape-rule separates: it falls through to declaration order, and the
  // contract's own workflow says which column is the lifecycle in as many words. The
  // compiler reads that naming; forge, seeing only an entity, could not -- so a bill
  // console whose `cadence` (a frequency enum with transitions) is declared before
  // `paymentState` compiled to a plan resolving `paymentState` and a `contract.ts` naming
  // `cadence`. The client drew one column and the server drove the other, and no assertion
  // here could see it because no shape here had a workflow.
  //
  // So the app goes to both readers, and these are the shapes that need it.
  const namedShapes = [
    // The measured one: a workflow step naming the second of two machines.
    { fields: [zFlow, aFlow], workflows: [{ id: 'wf-shut', trigger: { type: 'action', entity: 'Product', actionId: 'shut' },
      steps: [{ type: 'set_state', field: 'aFlow', to: 'Shut' }] }] },
    // The other declaration route the compiler reads: an action's own `statusField`.
    { fields: [zFlow, aFlow], actions: [{ id: 'shut', entity: 'Product', statusField: 'aFlow', statusValue: 'Shut' }] },
    // A step carrying its own `entity` rather than inheriting the trigger's.
    { fields: [zFlow, aFlow], workflows: [{ id: 'wf-shut', trigger: { type: 'record_created', entity: 'Other' },
      steps: [{ type: 'set_state', entity: 'Product', field: 'aFlow', to: 'Shut' }] }] },
    // An explicit `stateField` outranks the naming: the author answered directly.
    { stateField: 'zFlow', fields: [zFlow, aFlow], workflows: [{ id: 'wf-shut', trigger: { type: 'action', entity: 'Product', actionId: 'shut' },
      steps: [{ type: 'set_state', field: 'aFlow', to: 'Shut' }] }] },
    // A step naming a column that is not state-ish cannot make it the lifecycle.
    { fields: [{ name: 'note', label: 'Note', type: 'text' }, zFlow, aFlow],
      workflows: [{ id: 'wf-note', trigger: { type: 'action', entity: 'Product', actionId: 'note' },
        steps: [{ type: 'set_state', field: 'note', to: 'x' }] }] },
    // A step naming no field at all leaves the inference exactly where it was.
    { fields: [zFlow, aFlow], workflows: [{ id: 'wf-bare', trigger: { type: 'action', entity: 'Product', actionId: 'bare' },
      steps: [{ type: 'set_state', to: 'Shut' }] }] },
    // A step naming a *different* entity's column changes nothing here.
    { fields: [zFlow, aFlow], workflows: [{ id: 'wf-other', trigger: { type: 'action', entity: 'Other', actionId: 'other' },
      steps: [{ type: 'set_state', field: 'aFlow', to: 'Shut' }] }] },
    // A taxonomy named by a step is still not a lifecycle when a real machine is declared:
    // `category` carries no transitions, so it is not among the candidates a naming picks
    // from -- the naming breaks ties between machines, it does not create one.
    { fields: [taxonomy, lifecycle], workflows: [{ id: 'wf-cat', trigger: { type: 'action', entity: 'Product', actionId: 'cat' },
      steps: [{ type: 'set_state', field: 'category', to: 'Sofa' }] }] },
  ];
  for (const { fields, stateField, ...appExtras } of namedShapes) {
    const entity = { name: 'Product', label: 'Product', primaryField: 'id', fields,
      ...(stateField ? { stateField } : {}) };
    const app = { name: 'catalogue', entities: [entity], ...appExtras };
    const plan = compileDomainPlan({ app });
    assert.equal(
      resolveActionStateMachine(plan, 'Product')?.field ?? null,
      stateFieldOf(entity, app) ?? null,
      `the two readers disagree on ${JSON.stringify({ fields: fields.map(field => field.name), stateField, ...appExtras })}`,
    );
  }
  // The measured drift itself, asserted as a value and not only as an agreement: two
  // readers can agree on the wrong column. `aFlow` is what the contract's workflow names,
  // so it is what both must say -- `zFlow` is declaration order, which is the bug.
  const drifted = { name: 'Product', label: 'Product', primaryField: 'id', fields: [zFlow, aFlow] };
  const driftedApp = { name: 'catalogue', entities: [drifted],
    workflows: [{ id: 'wf-shut', trigger: { type: 'action', entity: 'Product', actionId: 'shut' },
      steps: [{ type: 'set_state', field: 'aFlow', to: 'Shut' }] }] };
  assert.equal(stateFieldOf(drifted, driftedApp), 'aFlow',
    'the column the contract names, not the one declared first');
  assert.equal(
    resolveActionStateMachine(compileDomainPlan({ app: driftedApp }), 'Product')?.field, 'aFlow');
});

test('the compiled plan says which field is the lifecycle, inferred or declared', async () => {
  // The resolver can only agree with forge because the plan carries the answer -- a
  // property of the compiler, so it is asserted of the compiler and not only through the
  // reader that happens to consume it today. `compileStateMachines` sorts by id, and
  // nothing else in the plan preserves the order the fields were declared in, so an
  // entity that does not say which column is its lifecycle leaves the server no way to
  // recover it.
  const { compileDomainPlan } = await import('../packages/shared/scripts/domain-plan.mjs');
  const compile = entity => compileDomainPlan({
    app: { name: 'catalogue', entities: [{ name: 'Order', label: 'Order', primaryField: 'id', ...entity }] },
  }).entities[0];
  const flows = [
    { name: 'zFlow', label: 'Z', type: 'status', options: ['Draft', 'Done'],
      transitions: [{ from: 'Draft', to: 'Done', label: 'Finish' }] },
    { name: 'aFlow', label: 'A', type: 'status', options: ['Open', 'Shut'],
      transitions: [{ from: 'Open', to: 'Shut', label: 'Shut' }] },
  ];
  assert.equal(compile({ fields: flows }).stateField, 'zFlow',
    'declared first, so it is the lifecycle -- whatever the machines sort to');
  assert.equal(compile({ stateField: 'aFlow', fields: flows }).stateField, 'aFlow',
    'and an author who says so is still obeyed');
  // A taxonomy is not a lifecycle, however early it is written.
  assert.equal(compile({
    fields: [{ name: 'category', label: 'Category', type: 'status', options: ['Sofa'] }, flows[0]],
  }).stateField, 'zFlow');
  // Nothing to infer stays absent rather than becoming a guess.
  assert.equal(compile({ fields: [{ name: 'ref', label: 'Ref', type: 'text' }] }).stateField, undefined);

  // What the create-time default may and may not be invented from.
  //
  // This asserted `default === undefined` on the inferred lifecycle, guarding a real
  // thing: the compiler must not *invent* a value for a column, because the create-time
  // default is a value the author chose and a guess there silently changes what every new
  // record holds. The guard was right; the property it tested was the wrong one, and
  // measurement turned it around. `rowTransitions` computes `from = String(record[field]
  // ?? '')`, so a lifecycle with no default seeds as `null`, `''` matches no edge's
  // `from`, and every move on that machine is filtered out -- on a generated bill console
  // all 10 status columns compiled `default: undefined` and the three seeded rows stood at
  // no state at all. Withholding the value is what changed what new records hold, into a
  // state the machine does not declare.
  //
  // So the sharper property, and it pins both sides. A column carrying transitions is a
  // machine, and a machine's first state is `options[0]` -- the author's own first option,
  // read out of the contract, not invented. A taxonomy (options, no transitions) is not a
  // machine, has no first state to stand at, and still gets nothing: that is the half that
  // keeps this from becoming "default everything", which is the invention the original
  // assertion existed to refuse.
  const compiledFields = entity => compileDomainPlan({
    app: { name: 'catalogue', entities: [{ name: 'Order', label: 'Order', primaryField: 'id', ...entity }] },
  }).entities[0].fields;
  const taxonomy = { name: 'category', label: 'Category', type: 'status', options: ['Sofa', 'Chair'] };
  const inferred = compiledFields({ fields: [...flows, taxonomy] });
  const byName = name => inferred.find(field => field.name === name);
  assert.equal(byName('zFlow').default, 'Draft',
    'the inferred lifecycle starts at the first state its own contract declares');
  assert.equal(byName('aFlow').default, 'Open',
    'and so does every other machine on the row -- `stateField` names one column, not all of them');
  assert.equal(byName('category').default, undefined,
    'a taxonomy has no first state to stand at, so nothing is invented for it');
  // An author who chose a default keeps it: the value comes from the contract either way,
  // and the declared one outranks `options[0]`.
  assert.equal(
    compiledFields({ fields: [{ ...flows[0], default: 'Done' }] }).find(field => field.name === 'zFlow').default,
    'Done',
    'a declared default is the author\'s answer and is not overwritten by the first option',
  );
  // Nothing to read it from stays absent rather than becoming a guess. `options[0]` is the
  // only source, so a machine with no `options` gets nothing -- and `compileStateMachines`
  // refuses transitions whose states are not declared options, which is what makes that
  // shape unreachable through the compiler rather than merely unhandled here. So the
  // reachable version of "nothing to read": `options: []`, no transitions to dangle.
  assert.equal(
    compiledFields({ fields: [{ name: 'bare', label: 'Bare', type: 'status', options: [] }] })
      .find(field => field.name === 'bare').default,
    undefined,
  );
});
