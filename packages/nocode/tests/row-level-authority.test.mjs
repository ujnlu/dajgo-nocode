import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sharedFile, templateFile } from './paths.mjs';

// 「成员…仍能编辑、删除所有人的费用，没有落实"仅管理自己的费用"」 — an acceptance review of a
// generated household expense product.
//
// The contract said it: `member` held `Expense.update = "record.spender == user.id"`, and
// the server evaluated it per row all along (`planPermissionAllowed` →
// `recordPermissionExpressionMatches`). The page could not. `manusDomain.actor` answers
// `permissions[entity]`, so a row scope arrived at the client as one boolean for the whole
// entity, and every surface that draws 编辑/删除 drew them on every row — offering an
// authority the product does not grant, which reads worse than a missing control.
//
// The repair spans three files that no compiler here checks together: the server stamps
// `_canUpdate` / `_canDelete` on each row, `recordCan` reads those two names, and each
// surface asks it. A rename on one side of that seam is silent and permissive — the
// fallback is "absent means yes" — so the names are asserted across the seam rather than
// left to a `tsc` this package cannot run.

const STRUCTURES = path.join(import.meta.dirname, '../template-fragment/structures');
const REPOSITORY = await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/repository.ts');
const RECORDS = await templateFile('client/src/business/records.ts');

const read = file => readFile(file, 'utf8');

test('the server stamps the row authority on the way out', async () => {
  const source = await read(REPOSITORY);
  // Through `allowed()`, which is the same function the mutations go through: a second
  // evaluator of the expression language would be a second answer to one question.
  // Computed once and stamped, rather than inlined into the spread: `publicRecord` also
  // reads both answers to decide whether this actor is a *reader* of the record, which is
  // what the `restricted` mask below them turns on. Two calls to `allowed` for one question
  // on the hot path is the drift this pins against — the stamp and the mask must be the
  // same answer.
  assert.match(source, /const canUpdate = allowed\(actor, entityName, 'update', record\)/u);
  assert.match(source, /const canDelete = allowed\(actor, entityName, 'delete', record\)/u);
  assert.match(source, /_canUpdate: canUpdate/u);
  assert.match(source, /_canDelete: canDelete/u);
  // The mask reads the same two answers plus `create`: whoever may write this entity works
  // it and needs the phone number whole.
  assert.match(source, /if \(!canUpdate && !canDelete && !allowed\(actor, entityName, 'create'\)\)/u);
  assert.match(source, /field\.restricted !== true/u);
  // Every way a record leaves the repository goes through it. `update` and `transition`
  // return `this.get(...)`, which is why they are not listed separately.
  for (const call of [
    'publicRecord(record, entityName, actor, true)',
    'publicRecord(created, entityName, actor, true)',
    'publicRecord(current, entityName, actor)',
  ]) {
    assert.ok(source.includes(call), `no call site: ${call}`);
  }
});

test('the client reads the same two names, and no others', async () => {
  const source = await read(RECORDS);
  assert.match(source, /export function recordCan\(/u);
  assert.match(source, /record\?\._canUpdate/u);
  assert.match(source, /record\?\._canDelete/u);
  // Absent means yes. A record from a server that does not stamp them, an optimistic row,
  // a fixture in a test — none of those may lose a control they are entitled to, and the
  // entity-level check is still the outer gate at every call site, so this cannot widen
  // anything on its own.
  assert.match(source, /return stamped \?\? true;/u);
});

// Every surface that draws a row-scoped verb, and the expression that gates it. Listed
// rather than inferred: a new surface is a deliberate addition to this list, which is the
// point at which somebody has to decide whether it needs the row's answer.
const GUARDED = [
  ['entity-list-view.tsx', [`canUpdate && recordCan(record, 'update')`, `canDelete && recordCan(record, 'delete')`]],
  ['record-cards.tsx', [`canUpdate && recordCan(record, 'update')`, `canDelete && recordCan(record, 'delete')`]],
  ['entity-detail-view.tsx', [`canUpdate && recordCan(selected, 'update')`, `canDelete && recordCan(selected, 'delete')`]],
  ['entity-view-adapters.tsx', [`removable && recordCan(record, 'delete')`, `recordCan(record, 'update')`]],
];

test('every surface that draws edit or delete asks the row', async () => {
  for (const [file, expressions] of GUARDED) {
    const source = await read(path.join(STRUCTURES, file));
    assert.match(source, /recordCan,/u, `${file} does not import recordCan`);
    for (const expression of expressions) {
      assert.ok(source.includes(expression), `${file} is missing: ${expression}`);
    }
  }
});

// The board's drag is an update of the card it landed on, and it used to be gated on the
// entity answer alone — a role scoped to its own rows could move somebody else's record
// from column to column and watch the server refuse it.
test('a board move asks the record it landed on', async () => {
  const source = await read(path.join(STRUCTURES, 'entity-view-adapters.tsx'));
  // `reportFailure` 收的是一个可重放的 thunk 而不是已经发出的 Promise —— 写失败要给得出
  // 一个「重试」按钮(见 `command-outcome.ts`)。这条测试守的仍然是它前面那半句:落到哪一列
  // 就问哪一条记录。
  assert.match(source, /if \(record && recordCan\(record, 'update'\)\) reportFailure\(\(\) => transition\(record, toColumn\)\)/u);
});

// The same seam for the other two authorities. `actions` and `transitions` are separate
// grants from the four CRUD verbs, and both are record-dependent on the server:
// `recordTransitionAllowed` narrows by a transition's own `ownerOnly` and by this role's
// read scope, and `recordActionAllowed` delegates to it for a command that performs a
// transition. The client had neither fact — `permissions.transitions` and
// `permissions.actions` answer per entity — so an owner-only step was drawn on every row
// and refused on the ones that were not the reader's.
test('the row carries which transitions and commands it allows', async () => {
  const source = await read(REPOSITORY);
  assert.match(source, /function rowTransitions\(/u);
  assert.match(source, /function rowActions\(/u);
  // Delegated, not re-decided: the same two functions the mutation paths call.
  assert.match(source, /\.filter\(item => recordTransitionAllowed\(domainPlan, entityName, item, actor, record\)\)/u);
  assert.match(source, /\.filter\(item => recordActionAllowed\(domainPlan, entityName, item\.id, actor, record\)\s*&&/u);
  // …and one more predicate beside it, for the two refusals `recordActionAllowed` cannot
  // make: it answers `true` outright for `access: '*'`, which is right for a grant and
  // wrong for a record that is closed or that this actor may not approve. Measured on a
  // running product: an admin's own candidate listed the approval command in `_actions`
  // while the server refused the press.
  assert.match(source, /&&\s*actionOfferable\(entityName, actor, record, item\.id\)\)/u);
  assert.match(source, /function actionOfferable\(/u);
  assert.match(source, /\.\.\.\(transitions === undefined \? \{\} : \{ _transitions: transitions \}\)/u);
  assert.match(source, /\.\.\.\(actions === undefined \? \{\} : \{ _actions: actions \}\)/u);
  // Once per row, not twice: this runs for every record of every list.
  assert.equal((source.match(/rowTransitions\(entityName, actor, record\)/gu) ?? []).length, 1);
  assert.equal((source.match(/rowActions\(entityName, actor, record\)/gu) ?? []).length, 1);
  // And the inputs stay on the server. Handing the client `_ownerId` and letting it
  // re-derive `ownerOnly` would be a second implementation of the rule.
  assert.match(source, /_ownerId: _discardedOwnerId/u);
});

test('the two helpers that already hold a record read the row answer', async () => {
  const records = await read(RECORDS);
  assert.match(records, /const stamped = record\._transitions;/u);
  // 模板在 70e07a8d 把兜底改名成 `granted`（同一份授权，先算好再用）；断言的是「行上盖了就读行」，不是那个变量名。
  assert.match(records, /Array\.isArray\(stamped\) \? stamped as readonly string\[\] : (?:permissions\.transitions|granted)/u);

  const actions = await read(path.join(STRUCTURES, 'action-utils.ts'));
  assert.match(actions, /_actions\?: readonly string\[\]/u);
  assert.match(actions, /const grant = Array\.isArray\(stamped\) \? stamped : allowed;/u);
  // The call sites are untouched, which is the point of putting it here: every surface
  // that draws a command already passes the record it would run against.
  assert.match(actions, /grant === true \|\| grant\.includes\(action\.id\)/u);
});

// An entity may declare more than one state field, and taking `stateMachines.find(… entity
// === entityName)` is a resolved defect with a gate of its own
// (`action-state-machine-resolution.test.mjs`) — the first draft of `rowTransitions` walked
// straight into it. There is no machine to pick here: this reports what the row allows, so
// it reports it across every machine the entity declares.
test('the row answer covers every state machine the entity declares', async () => {
  const source = await read(REPOSITORY);
  assert.match(source, /const machines = domainPlan\.stateMachines\.filter\(item => item\.entity === entityName\);/u);
  assert.match(source, /return machines\.flatMap\(machine => \{/u);
  assert.doesNotMatch(source, /rowTransitions[\s\S]{0,400}stateMachines\.find\(/u);
});
