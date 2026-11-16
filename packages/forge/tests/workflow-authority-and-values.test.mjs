// One rule for a state move, and a vocabulary a step can build a value with.
//
// Both defects were measured on delivered products, and both live on the *action* door:
// `manusDomain.transition` has always run the role's transition authority and
// `manusDomain.action` ran none of it, and a step's `values` could name a field but never
// compose one. The evidence for each is named beside the test that holds it.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  unresolvableWorkflowValues, unwritableWorkflowRecords,
} from '../scripts/contract-defects.mjs';
// The sibling imports under `manus-domain` are extensionless, which the app's bundler
// resolves and a test runner does not; `domain-modules.mjs` copies the closure with the
// specifiers rewritten. Shared rather than repeated -- three copies of a loader drift the
// same way three copies of a rule do.
import { loadDomainModules } from '../../../tests/domain-modules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DOMAIN = path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain');

const PLAN = {
  entities: [{ name: 'Vehicle', label: '차량', primaryField: 'plate', stateField: 'grade', fields: [] }],
  stateMachines: [{
    id: 'vehicle-grade',
    entity: 'Vehicle',
    field: 'grade',
    states: [{ value: '일반' }, { value: 'VIP' }],
    transitions: [{ from: ['일반'], to: 'VIP', label: 'VIP 지정' }],
  }],
  actions: [{
    id: 'designate-vip',
    entity: 'Vehicle',
    workflows: ['wf-designate-vip'],
    definition: { type: 'run_workflow', workflowId: 'wf-designate-vip' },
  }],
  workflows: [{
    id: 'wf-designate-vip',
    trigger: { type: 'record_command', entity: 'Vehicle', actionId: 'designate-vip' },
    definition: { enabled: true },
    steps: [{ id: 'set-vip', type: 'set_state', field: 'grade', to: 'VIP' }],
  }],
  policies: [
    // The delivered Korean security-desk console's own grant, verbatim in shape: the guard
    // may run commands on a vehicle and may not drive its lifecycle. The acceptance review
    // recorded them pressing VIP 지정 and moving 일반 -> VIP anyway.
    {
      kind: 'role',
      id: 'guard',
      definition: {
        entities: {
          Vehicle: {
            read: true, update: true, updateFields: ['memo'], actions: true, transitions: false,
          },
        },
      },
    },
    {
      kind: 'role',
      id: 'admin',
      definition: {
        entities: { Vehicle: { read: true, update: true, actions: true, transitions: true } },
      },
    },
  ],
};

test('a command may not drive a state edge the role holds no transition grant for', async () => {
  const { 'state-move-authority': authority } = await loadDomainModules(['state-move-authority']);
  const machine = PLAN.stateMachines[0];
  const record = { grade: '일반' };
  // The transition authority the endpoint applies, in one line: the role's own grant.
  const grantOf = role => PLAN.policies
    .find(policy => policy.id === role).definition.entities.Vehicle.transitions;
  const allowed = role => authority.actionStateMovesAllowed(
    PLAN, 'Vehicle', 'designate-vip', { id: 'u', role }, record,
    () => machine,
    transition => grantOf(role) === true
      || (Array.isArray(grantOf(role)) && grantOf(role).includes(transition.to)),
  );
  assert.equal(allowed('guard'), false, '`actions: true` must not confer `transitions: false`');
  assert.equal(allowed('admin'), true, 'a role granted the transition keeps the command');
});

test('the walk is judged from where the previous move left the record', async () => {
  const { 'state-move-authority': authority } = await loadDomainModules(['state-move-authority']);
  // Draft -> Review -> Published in one command. The second edge leaves `Review`, which the
  // record is only in because the first step put it there; judging both against the
  // arriving record would refuse the command the server completes.
  const machine = {
    field: 'state',
    transitions: [
      { from: ['Draft'], to: 'Review' },
      { from: ['Review'], to: 'Published' },
    ],
  };
  const plan = {
    ...PLAN,
    actions: [{ id: 'walk', entity: 'Doc', workflows: ['wf-walk'], definition: {} }],
    workflows: [{
      id: 'wf-walk',
      definition: { enabled: true },
      steps: [
        { type: 'set_state', field: 'state', to: 'Review' },
        { type: 'set_state', field: 'state', to: 'Published' },
      ],
    }],
  };
  const seen = [];
  const result = authority.actionStateMovesAllowed(
    plan, 'Doc', 'walk', { id: 'u', role: 'editor' }, { state: 'Draft' },
    () => machine,
    (transition, from) => { seen.push(`${from.state}->${transition.to}`); return true; },
  );
  assert.equal(result, true);
  assert.deepEqual(seen, ['Draft->Review', 'Review->Published'],
    'the second edge is judged from the state the first one wrote');
});

test('a refused edge anywhere in the walk refuses the whole command', async () => {
  const { 'state-move-authority': authority } = await loadDomainModules(['state-move-authority']);
  const machine = {
    field: 'state',
    transitions: [{ from: ['Draft'], to: 'Review' }, { from: ['Review'], to: 'Published' }],
  };
  const plan = {
    ...PLAN,
    actions: [{ id: 'walk', entity: 'Doc', workflows: ['wf-walk'], definition: {} }],
    workflows: [{
      id: 'wf-walk',
      definition: { enabled: true },
      steps: [
        { type: 'set_state', field: 'state', to: 'Review' },
        { type: 'set_state', field: 'state', to: 'Published' },
      ],
    }],
  };
  assert.equal(
    authority.actionStateMovesAllowed(
      plan, 'Doc', 'walk', { id: 'u', role: 'editor' }, { state: 'Draft' },
      () => machine,
      transition => transition.to !== 'Published',
    ),
    false,
    'holding the first edge is not holding the command',
  );
});

test('an action`s own statusValue is read only when no step moved anything', async () => {
  const { 'state-move-authority': authority } = await loadDomainModules(['state-move-authority']);
  const withSteps = authority.actionStateTargets(PLAN, 'Vehicle', 'designate-vip');
  assert.deepEqual(withSteps, [{ field: 'grade', to: 'VIP' }]);
  const declared = authority.actionStateTargets({
    ...PLAN,
    actions: [{ id: 'close', entity: 'Vehicle', workflows: [], definition: { statusValue: '폐차', statusField: 'grade' } }],
    workflows: [],
  }, 'Vehicle', 'close');
  assert.deepEqual(declared, [{ field: 'grade', to: '폐차' }], 'the `!movedState` fallback');
});

test('the write refuses it too, and refuses it before it writes', async () => {
  const repository = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');
  const move = repository.slice(repository.indexOf('function applyStateMove('));
  const body = move.slice(0, move.indexOf('\n}\n'));
  const guard = body.indexOf('recordTransitionAllowed(domainPlan, entityName, item, actor, current)');
  const write = body.indexOf('persistActionUpdate(');
  assert.notEqual(guard, -1, 'the action door reads the same authority the transition door reads');
  assert.notEqual(write, -1);
  assert.ok(guard < write, '权限判定必须排在写入之前');
  assert.match(body.slice(guard, write), /FORBIDDEN/u, '越权迁移是拒绝，不是静默放行');
  // Every edge to the target, not the first: two edges may share a `to` and differ in
  // `allowedRoles`, and `.find` on the machine would decide authority by declaration order.
  assert.match(body, /const edges = machine\.transitions\.filter\(/u);
});

test('the projection that draws the button applies the same bound', async () => {
  const { 'action-permissions': permissions } = await loadDomainModules(['action-permissions']);
  const projectionFor = role => permissions.actionPermissionsFor(
    PLAN, 'Vehicle', { id: `persona-${role}`, role },
    PLAN.policies.find(policy => policy.id === role).definition.entities.Vehicle.transitions === true
      ? true
      : [],
  );
  // The guard's `actions: true` may no longer advertise the command `applyStateMove` now
  // refuses, or the button would be drawn, pressed and 403'd — the drift this file exists
  // to close.
  assert.deepEqual(projectionFor('guard'), [], 'the state-moving command is withheld');
  // And `true` still means "every command on this entity", and still says so, for a grant
  // that agrees with itself — the shape the client already understands is unchanged.
  assert.equal(projectionFor('admin'), true);
  // A command that moves no state is untouched by any of this.
  const withExport = {
    ...PLAN,
    actions: [...PLAN.actions, { id: 'export', entity: 'Vehicle', workflows: [], definition: {} }],
  };
  assert.deepEqual(
    permissions.actionPermissionsFor(withExport, 'Vehicle', { id: 'g', role: 'guard' }, []),
    ['export'],
  );
});

// ---------------------------------------------------------------------------
// The value vocabulary.

test('a step can build a link identifier and an image address', async () => {
  const { 'workflow-values': values } = await loadDomainModules(['workflow-values']);
  const context = {
    actor: { id: 'admin', role: 'admin' },
    record: { fullName: 'João Batista da Silva', bill: '水电费' },
    now: Date.UTC(2026, 7, 30, 9, 12, 0),
  };
  // The request the delivered memorial portal could not answer: `/memorial/<name>`, and a
  // QR code that is an address rather than a UUID.
  //
  // Mechanically. Note what this asserts and what it does not: the template resolves, and
  // the result is a name rather than a UUID — which is what the incident behind this test
  // was about. It is still not a page. The delivered portal shipped exactly this string and
  // acceptance filed it as a blocker one review later: 「两张 QR 图片 URL 的 data 参数均为
  // r1-同名纪念，未包含公开页面 URL」. That half is `unresolvableWorkflowValues`'s to catch,
  // and it does now — see the test at the end of this file. The resolver's own job is
  // substitution, and substitution is all this checks.
  assert.equal(
    values.resolveWorkflowValue('{{ $record.fullName | slug }}', context),
    'joao-batista-da-silva',
  );
  assert.equal(
    values.resolveWorkflowValue(
      'https://api.qrserver.com/v1/create-qr-code/?size=300x300&data={{ $record.fullName | slug | urlencode }}',
      context,
    ),
    'https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=joao-batista-da-silva',
  );
  // The composite key a household budget product recorded as unsayable:
  // 「workflow 的值替换只支持 $record.<字段> / $now / $user.id，拼不出「账单+日期」的复合键」.
  assert.equal(
    values.resolveWorkflowValue('{{ $record.bill }}-{{ $now | date }}', context),
    '水电费-2026-08-30',
  );
});

test('every value written before the holes existed resolves to the byte it always did', async () => {
  const { 'workflow-values': values } = await loadDomainModules(['workflow-values']);
  const now = 1756531200000;
  const context = { actor: { id: 'u1', role: 'staff', tenantId: 't1' }, record: { plate: '12가3456' }, now };
  // `$now` stays a number: it is what a datetime column stores, and a template always
  // returns a string, so the two cannot be the same path.
  assert.equal(values.resolveWorkflowValue('$now', context), now);
  assert.equal(typeof values.resolveWorkflowValue('$now', context), 'number');
  assert.equal(values.resolveWorkflowValue('$user.id', context), 'u1');
  assert.equal(values.resolveWorkflowValue('$user.role', context), 'staff');
  assert.equal(values.resolveWorkflowValue('$tenant.id', context), 't1');
  assert.equal(values.resolveWorkflowValue('$record.plate', context), '12가3456');
  assert.equal(values.resolveWorkflowValue('$record.absent', context), null);
  assert.equal(values.resolveWorkflowValue('단건', context), '단건');
  assert.equal(values.resolveWorkflowValue(1, context), 1);
  assert.equal(values.resolveWorkflowValue(true, context), true);
  assert.equal(values.resolveWorkflowValue(null, context), null);
});

test('a slug keeps a script that has no ASCII to fold to', async () => {
  const { 'workflow-values': values } = await loadDomainModules(['workflow-values']);
  // Transliterating somebody's name into ASCII is a worse answer than the language they
  // wrote it in; the browser percent-encodes what a path needs.
  assert.equal(values.slugify('João Batista da Silva'), 'joao-batista-da-silva');
  assert.equal(values.slugify('林嘉宁 的纪念馆'), '林嘉宁-的纪念馆');
  assert.equal(values.slugify('  --Hello,  World!--  '), 'hello-world');
  assert.equal(values.slugify(''), '');
});

test('an unknown hole writes nothing rather than its own syntax', async () => {
  const { 'workflow-values': values } = await loadDomainModules(['workflow-values']);
  const context = { actor: { id: 'u', role: 'r' }, record: {}, now: 0 };
  assert.equal(values.resolveWorkflowValue('{{ $order.total }}', context), '');
  // A field reading `{{ $order.total }}` on a page is worse than a field reading nothing,
  // and the static gate names it instead.
  assert.deepEqual(
    values.workflowValueDefects('{{ $order.total | money }}', ['plate']).map(item => item.reason),
    ['unknown source `$order.total`', 'unknown function `money`'],
  );
});

test('the second copy of the vocabulary is gone, with the drift it had already taken', async () => {
  const runtime = await readFile(path.join(DOMAIN, 'contract-runtime.ts'), 'utf8');
  assert.match(runtime, /resolveWorkflowValue/u, 'assignment rules resolve through the one file');
  // The copy was missing `$now` outright, so an assignment rule stamping `createdAt: "$now"`
  // stored the four-character string in a datetime column on every record it fired for.
  const { 'contract-runtime': loaded } = await loadDomainModules(['contract-runtime']);
  const stamped = loaded.applyCreatePolicyValues(
    [{
      kind: 'rule',
      group: 'assignment',
      definition: { entity: 'Note', effect: { set: { createdAt: '$now', by: '$user.id' } } },
    }],
    'Note',
    {},
    { id: 'u9', role: 'admin' },
  );
  assert.equal(typeof stamped.createdAt, 'number', '`$now` reaches an assignment rule');
  assert.equal(stamped.by, 'u9');
});

// ---------------------------------------------------------------------------
// The static gates, held to the contracts that produced the defects.

const REQUIRED_TARGET = {
  app: {
    entities: [
      { name: 'Patient', label: '患者', primaryField: 'name', fields: [{ name: 'name', label: '姓名', type: 'text' }] },
      {
        name: 'DeletionLog',
        label: '删除记录',
        primaryField: 'objectLabel',
        fields: [
          { name: 'objectLabel', label: '对象', type: 'text', required: true },
          { name: 'deletedAt', label: '删除时间', type: 'datetime', required: true },
        ],
      },
    ],
    workflows: [{
      id: 'wf-soft-delete-patient',
      trigger: { type: 'record_command', entity: 'Patient', actionId: 'soft-delete' },
      steps: [
        { id: 'move', type: 'set_state', field: 'status', to: '已删除' },
        { id: 'log', type: 'create_record', entity: 'DeletionLog', values: { objectLabel: '$record.name' } },
      ],
    }],
  },
};

test('a create_record step missing a required field of its target is named', () => {
  // The laboratory console's 删除患者档案, recorded as 「半执行」: 状态迁移生效、删除记录没写成,
  // HTTP 400, because `DeletionLog.deletedAt` is required and the step gave it nothing.
  const problems = unwritableWorkflowRecords(REQUIRED_TARGET);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /wf-soft-delete-patient/u);
  assert.match(problems[0], /`deletedAt`/u);
  assert.doesNotMatch(problems[0], /objectLabel/u, 'a field the step supplies is not reported');
});

test('a required field somebody else fills is not the step`s to supply', () => {
  const fill = key => ({
    app: {
      ...REQUIRED_TARGET.app,
      entities: REQUIRED_TARGET.app.entities.map(entity => (entity.name === 'DeletionLog'
        ? {
          ...entity,
          fields: entity.fields.map(field => (field.name === 'deletedAt' ? { ...field, ...key } : field)),
        }
        : entity)),
    },
  });
  assert.deepEqual(unwritableWorkflowRecords(fill({ default: 'now' })), [],
    'a declared default arrives without asking');
  assert.deepEqual(unwritableWorkflowRecords(fill({ sourceType: 'autonumber' })), [],
    'an autonumber arrives without asking');
  // A `record_created` workflow on the *target* stamps it after the insert, which is what
  // `projectContract`'s `createGeneratedFields` reads; disagreeing with that would report a
  // field the product actually fills.
  const stamped = {
    app: {
      ...REQUIRED_TARGET.app,
      workflows: [
        ...REQUIRED_TARGET.app.workflows,
        {
          id: 'wf-stamp',
          trigger: { type: 'record_created', entity: 'DeletionLog', phase: 'after_save' },
          steps: [{ id: 's', type: 'update_record', values: { deletedAt: '$now' } }],
        },
      ],
    },
  };
  assert.deepEqual(unwritableWorkflowRecords(stamped), []);
});

test('a UUID stamped into an image column is named, and a built address is not', () => {
  // The memorial portal: `qrCodeUrl: "$record.id"` on every deceased record it created, so
  // the QR code on every memorial made through the form was a broken image while the six
  // seeded by hand rendered.
  const app = {
    entities: [{
      name: 'MemorialDeceased',
      label: '逝者纪念档案',
      primaryField: 'fullName',
      fields: [
        { name: 'fullName', label: '姓名', type: 'text' },
        { name: 'slug', label: '链接标识', type: 'text' },
        { name: 'qrCodeUrl', label: '二维码', type: 'image' },
      ],
    }],
    workflows: [{
      id: 'stamp-memorial-identity',
      trigger: { type: 'record_created', entity: 'MemorialDeceased', phase: 'after_save' },
      steps: [{ id: 'apply', type: 'update_record', values: { slug: '$record.id', qrCodeUrl: '$record.id' } }],
    }],
  };
  const problems = unresolvableWorkflowValues({ app });
  assert.equal(problems.length, 1, 'the address column, and only it');
  assert.match(problems[0], /qrCodeUrl/u);
  // `slug: "$record.id"` is the same cause and is deliberately not reported: a UUID is a
  // valid `text`, just a disappointing link identifier, and no rule here can tell a
  // deliberate id from a useless one.
  assert.doesNotMatch(problems[0], /MemorialDeceased\.slug/u);

  const built = {
    ...app,
    workflows: [{
      ...app.workflows[0],
      steps: [{
        id: 'apply',
        type: 'update_record',
        values: {
          slug: '{{ $record.fullName | slug }}',
          // The address the code opens, not the name it spells. This fixture read
          // `?data={{ $record.fullName | slug | urlencode }}` — the shape the delivered
          // portal shipped, kept here as the picture of "fixed" until acceptance scanned
          // one: 「两张 QR 图片 URL 的 data 参数均为 r1-同名纪念，未包含公开页面 URL」. The
          // product's own host has to come from the literal half; the vocabulary has no
          // source for it, which is the honest thing this now demonstrates.
          qrCodeUrl: 'https://api.qrserver.com/v1/create-qr-code/'
            + '?data=%2Fmemorial%2F{{ $record.fullName | slug | urlencode }}',
        },
      }],
    }],
  };
  assert.deepEqual(unresolvableWorkflowValues({ app: built }), []);
});

test('an assignment rule is checked through the same vocabulary as a step', () => {
  // The memorial portal declared its broken `qrCodeUrl` in both places; checking only the
  // workflow half would have passed that contract.
  const app = {
    entities: [{
      name: 'MemorialDeceased',
      label: '逝者纪念档案',
      primaryField: 'fullName',
      fields: [{ name: 'fullName', label: '姓名', type: 'text' }, { name: 'qrCodeUrl', label: '二维码', type: 'image' }],
    }],
    rules: {
      assignment: {
        memorial_generate_identity: {
          type: 'assignment',
          entity: 'MemorialDeceased',
          effect: { set: { qrCodeUrl: '$record.id' } },
        },
      },
    },
  };
  const problems = unresolvableWorkflowValues({ app });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /rule `memorial_generate_identity`/u);
  // Three `rules` shapes reach this in the corpus and a reader that assumed one threw on
  // the other two.
  assert.deepEqual(
    unresolvableWorkflowValues({ app: { ...app, rules: [app.rules.assignment.memorial_generate_identity] } }).length,
    1,
    'the flat-array shape',
  );
  assert.deepEqual(
    unresolvableWorkflowValues({ app: { ...app, rules: { assignment: [app.rules.assignment.memorial_generate_identity] } } }).length,
    1,
    'the category-of-arrays shape',
  );
});

test('an unknown source or function in a hole is named by the gate', () => {
  const app = {
    entities: [{ name: 'Bill', label: '账单', primaryField: 'name', fields: [{ name: 'name', label: '名', type: 'text' }] }],
    workflows: [{
      id: 'wf-remind',
      trigger: { type: 'record_command', entity: 'Bill', actionId: 'remind' },
      steps: [{ id: 's', type: 'update_record', values: { key: '{{ $order.total | money }}', ok: '{{ $record.name | slug }}' } }],
    }],
  };
  const problems = unresolvableWorkflowValues({ app });
  assert.equal(problems.length, 2);
  assert.ok(problems.some(problem => /is not a value the server can resolve/u.test(problem)));
  assert.ok(problems.some(problem => /not one of the functions/u.test(problem)));
});

test('the gate stays calibrated on the corpus, which now carries no authored defect', async () => {
  // A gate that fires on ordinary contracts teaches an author to ignore it. Measured over
  // every shipped pack, exactly one authored rule wrote a record id into an image field.
  //
  // That was left standing here on the grounds that 「the gate is a generic Skill
  // improvement; a corpus-content fix is a separate job」 -- and the separate job has now
  // been done: the memorial pack builds its `slug` and its QR address out of the record's
  // own primary field, so the corpus is clean and the expected count is zero. Asserting
  // the exact total either way is the calibration this test exists for; a gate that
  // started firing on the other 400 packs would fail this line just as loudly as one that
  // stopped firing at all, which the positive cases above pin from the other side.
  const dir = path.join(ROOT, 'packages/forge/precomputed/packs');
  const { readdir } = await import('node:fs/promises');
  const files = await readdir(dir);
  const findings = [];
  for (const file of files.filter(name => name.endsWith('.json'))) {
    const app = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
    findings.push(
      ...unwritableWorkflowRecords({ app }).map(problem => `${file}: ${problem}`),
      ...unresolvableWorkflowValues({ app }).map(problem => `${file}: ${problem}`),
    );
  }
  assert.ok(files.length > 400, `expected the whole corpus, walked ${files.length}`);
  assert.deepEqual(findings, [], findings.join('\n'));
});

// ---------------------------------------------------------------------------
// Everything one command does, or nothing it does.

test('a command`s steps run in one transaction, and a failing step takes the earlier ones back', async () => {
  const repository = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');
  const helper = repository.slice(repository.indexOf('function inTransaction<T>'));
  const body = helper.slice(0, helper.indexOf('\n}\n'));
  assert.match(body, /BEGIN IMMEDIATE/u);
  assert.match(body, /catch[\s\S]*ROLLBACK[\s\S]*throw error/u,
    '一步失败要把之前的写入撤掉，并且照样把错误抛给调用方');
  assert.match(body, /if \(domainDatabase\.isTransaction\) return run\(\);/u,
    'seeding opens its own transaction; a second BEGIN is an error, not a no-op');

  // The walk is inside it, and the permission refusals stay outside — a 403 has nothing to
  // roll back and should not open a transaction to say so.
  const run = repository.slice(repository.indexOf('  runAction('));
  const method = run.slice(0, run.indexOf('\n  remove('));
  const open = method.indexOf('return inTransaction(');
  assert.notEqual(open, -1, 'runAction walks its steps inside the transaction');
  assert.ok(method.indexOf('recordActionAllowed(') < open, '权限判定在事务之外先做');
  for (const step of ['persistActionUpdate(', 'createFromWorkflow(', 'applyStateMove(']) {
    assert.ok(method.indexOf(step) > open, `${step} 必须在事务内`);
  }
});

test('the driver`s transaction flag is declared, so the guard is not an untyped property', async () => {
  const database = await readFile(path.join(DOMAIN, 'database.ts'), 'utf8');
  assert.match(database, /readonly isTransaction: boolean;/u);
});

test('a satisfied approval gate carries its own authority, not the command`s', async () => {
  const repository = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');
  const move = repository.slice(repository.indexOf('function applyStateMove('));
  const body = move.slice(0, move.indexOf('\n}\n'));
  // `approvalRefusal` deliberately admits any role when `approverRoles` is empty, and
  // `transitionPermissionsFor` unions nothing for an empty list — so a gate that passed
  // would have been followed by a move that 403'd. The two authorities are named apart.
  assert.match(body, /authority: 'command' \| 'approval'/u);
  assert.match(body, /if \(authority === 'approval'\) return true;/u);
  // The edge's own narrowings are not what the gate stands in for: an author writing
  // `allowedRoles` on a transition does not mean "unless an approval sent you".
  const permitted = body.slice(body.indexOf('const permitted ='));
  const bypass = permitted.indexOf("authority === 'approval'");
  assert.ok(permitted.indexOf('allowedRoles') < bypass, 'allowedRoles is checked first');
  assert.ok(permitted.indexOf('ownerOnly') < bypass, 'ownerOnly is checked first');
  // And the gate's own call site passes it.
  assert.match(repository, /gate\.policy\.stateField, target, actor, 'approval',/u);
});

// The other half of the same memorial portal, one acceptance review later.
//
// `unresolvableWorkflowValues` was green on this contract: it asks whether the *value* is an
// address, and `https://api.qrserver.com/...` is one however the query string ends. What the
// code encodes lives after `?data=`, nothing looked there, and both codes on the delivered
// product scanned to `r1-同名纪念` — a person's name, not their page.
//
// Worse than silent: the message this check prints when it does fire handed out
// `?data={{ $record.<field> | slug | urlencode }}` as the recipe, which is this defect
// written down. A gate's own words get followed, so that line changed with this one.
test('a code that encodes a name instead of an address is refused', () => {
  const app = url => ({
    entities: [{
      name: 'Memorial',
      fields: [{ name: 'slug', type: 'text' }, { name: 'qrCodeUrl', type: 'image' }],
    }],
    rules: {
      assignment: {
        'memorial-code': {
          type: 'assignment', entity: 'Memorial', effect: { set: { qrCodeUrl: url } },
        },
      },
    },
  });
  const endpoint = 'https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=';

  const shipped = unresolvableWorkflowValues({ app: app(`${endpoint}{{ $record.slug | urlencode }}`) });
  assert.equal(shipped.length, 1);
  assert.match(shipped[0], /not an address/u);
  assert.match(shipped[0], /valueTemplate/u, 'names the deployment-aware derived alternative');
  assert.match(shipped[0], /APP_PUBLIC_URL/u, 'explains how the public URL is configured');

  // Existing literal addresses remain valid alongside the configured public URL token.
  assert.deepEqual(
    unresolvableWorkflowValues({
      app: app(`${endpoint}https%3A%2F%2Fmemorial.example.org%2Fm%2F{{ $record.slug | urlencode }}`),
    }),
    [],
  );
  // A site-absolute path is an address too: it opens this product rather than that text.
  assert.deepEqual(
    unresolvableWorkflowValues({ app: app(`${endpoint}%2Fm%2F{{ $record.slug | urlencode }}`) }),
    [],
  );
  // And an ordinary image URL is not a code at all — this check must not widen into
  // reviewing every address a rule writes.
  assert.deepEqual(
    unresolvableWorkflowValues({ app: app('https://cdn.example.org/{{ $record.slug }}.png') }),
    [],
  );
});

// 「库存管理模块：支持增减操作」—— 一个 `update_record` 步骤原来只能写字面量或整列照抄,
// 于是「加一」「减一」在契约里说不出来,只能落到 business-rules.ts,而那里的规则 verify 看不见。
test('a step can add to or subtract from the record\'s own column', async () => {
  const { 'workflow-values': values } = await loadDomainModules(['workflow-values']);
  const context = { actor: { id: 'u1', role: 'dueno' }, record: { cantidad: 12, sellos: '7', vacio: null }, now: 1 };
  assert.equal(values.resolveWorkflowValue('$record.cantidad + 1', context), 13);
  assert.equal(values.resolveWorkflowValue('$record.cantidad - 1', context), 11);
  assert.equal(values.resolveWorkflowValue('$record.cantidad+2.5', context), 14.5);
  // A column stored as text still counts; an empty one counts from zero rather than NaN.
  assert.equal(values.resolveWorkflowValue('$record.sellos + 1', context), 8);
  assert.equal(values.resolveWorkflowValue('$record.vacio + 1', context), 1);
  // Not arithmetic: no second operand, a negative literal, two columns, or a hole.
  assert.equal(values.resolveWorkflowValue('$record.cantidad +', context), null);
  assert.equal(values.resolveWorkflowValue('$record.cantidad + $record.sellos', context), null);
  assert.equal(values.resolveWorkflowValue('$record.cantidad', context), 12);
});

// 「活跃队列 = 不是 done/cancelled/rejected 的行」用一个 `!=` 说不出来；`in [...]` 被 derive 原样
// 收下,而求值器对每一行都答 false —— 客户队列页 0 条,表里明明有六条活跃记录。
test('a declared query may say `in [...]` and `not in [...]`, and reads them the way `==` is read', async () => {
  const { 'contract-runtime': runtime } = await loadDomainModules(['contract-runtime']);
  const plan = {
    locale: 'tr-TR',
    queries: [
      { id: 'active', definition: { where: 'record.status in ["waiting", "accepted", "in_progress"]', sort: [{ field: 'position', dir: 'asc' }] } },
      { id: 'history', definition: { where: 'record.status not in ["waiting", "accepted", "in_progress"]' } },
      { id: 'numbers', definition: { where: 'record.position in [1, 3]' } },
    ],
  };
  const records = [
    { id: 'a', status: 'waiting', position: 2 },
    { id: 'b', status: 'done', position: 1 },
    { id: 'c', status: 'in_progress', position: 3 },
    { id: 'd', status: 'rejected', position: 4 },
  ];
  assert.deepEqual(runtime.executeDeclaredQuery(plan, 'active', records).records.map(row => row.id), ['a', 'c']);
  assert.deepEqual(runtime.executeDeclaredQuery(plan, 'history', records).records.map(row => row.id).sort(), ['b', 'd']);
  assert.deepEqual(runtime.executeDeclaredQuery(plan, 'numbers', records).records.map(row => row.id).sort(), ['b', 'c']);
});

test('a declared query may compare with <, <=, > and >= — dates as text, numbers as numbers', async () => {
  const { 'contract-runtime': runtime } = await loadDomainModules(['contract-runtime']);
  // 「本周完成」 written as `record.date >= "2026-08-31"` compiled, passed every gate and answered
  // 0 rows on a table with 30: the operator never matched and the clause fell to `false`.
  const plan = {
    locale: 'en-US',
    queries: [
      { id: 'this-week', definition: { where: 'record.date >= "2026-08-31"' } },
      { id: 'before', definition: { where: 'record.date < "2026-08-31"' } },
      { id: 'big', definition: { where: 'record.xp > 10' } },
      { id: 'small', definition: { where: 'record.xp <= 10' } },
      { id: 'both', definition: { where: 'record.date >= "2026-08-31" && record.xp > 10' } },
    ],
  };
  const records = [
    { id: 'a', date: '2026-08-30', xp: 10 },
    { id: 'b', date: '2026-08-31', xp: 25 },
    { id: 'c', date: '2026-09-06', xp: 5 },
    { id: 'd', date: null, xp: '15' },
  ];
  const ids = (queryId) => runtime.executeDeclaredQuery(plan, queryId, records).records.map(row => row.id).sort();
  assert.deepEqual(ids('this-week'), ['b', 'c']);
  assert.deepEqual(ids('before'), ['a']);
  // a stored "15" is fifteen, so `d` is big; a null date never compares
  assert.deepEqual(ids('big'), ['b', 'd']);
  assert.deepEqual(ids('small'), ['a', 'c']);
  assert.deepEqual(ids('both'), ['b']);
});
