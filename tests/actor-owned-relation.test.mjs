import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// The server half of the actor-owned relation binding, and mostly the negative half.
//
// The product problem is that a role which may not read an entity is shown an empty
// relation picker for a field it must fill. The fix binds the field to the acting
// record -- which means the server is now writing a foreign key on the person's behalf,
// so the interesting questions are all about what it must refuse to write:
//
//   * a create naming somebody else's row must not store that row,
//   * an update must not be able to move a record onto a different subject,
//   * a role that picks its relations normally must keep the value it picked,
//   * and no subject record must produce no invented one.
//
// Every assertion below fails against the code before the binding existed: there the
// client's value went to the database as sent, which is the whole point.

const ADAPTER = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const {
  actorBoundRelationFields, actorSubject, applyActorSubjectRelations, PERSONA_CLAIM_SQL,
  PERSONA_RELEASE_SQL, personaOwnershipPlan, personaSubjectOwnership, relationTargetOf,
  stripActorSubjectRelations, subjectEntityOf,
} = await import(`${ADAPTER}actor-subject.ts`);

// The coffee contract as it reaches the server: `subject` rides through `compileRoles`
// inside the role's own definition, which is what lets this work with no compiler change.
const PLAN = {
  entities: [
    {
      name: 'Member',
      label: '会员',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '姓名', sourceType: 'text' },
        { name: 'phone', label: '手机号', sourceType: 'text' },
      ],
    },
    {
      name: 'Order',
      label: '订单',
      primaryField: 'orderNo',
      fields: [
        { name: 'orderNo', label: '单号', sourceType: 'text' },
        { name: 'member', label: '下单会员', sourceType: 'relation', relation: 'Member' },
        { name: 'note', label: '备注', sourceType: 'text' },
      ],
    },
  ],
  policies: [
    { kind: 'role', id: 'member', definition: { entities: { Order: { read: true, create: true } }, subject: { entity: 'Member' } } },
    { kind: 'role', id: 'admin', definition: { access: '*' } },
  ],
};

const ORDER = PLAN.entities[1];
const MEMBER_ACTOR = { id: 'persona-member', role: 'member' };
const ADMIN_ACTOR = { id: 'persona-admin', role: 'admin' };

// Two members, so "bound to the actor" and "the first row of the table" are different
// answers and the tests can tell them apart.
const MEMBERS = [
  { id: 'mem-other', createdAt: 1, name: '刘女士', _ownerId: 'persona-storeManager' },
  { id: 'mem-mine', createdAt: 2, name: '王先生', _ownerId: 'persona-member' },
];
const rowsOf = entity => (entity === 'Member' ? MEMBERS : []);

test('the subject rides in on the role definition the compiler already passes through', () => {
  assert.equal(subjectEntityOf(PLAN, 'member'), 'Member');
  assert.equal(subjectEntityOf(PLAN, 'admin'), null);
  assert.equal(subjectEntityOf(PLAN, 'nobody'), null);

  // A malformed subject is not a subject. `definition` is contract data, so the shapes
  // it can arrive in are whatever an author or a derivation wrote.
  for (const subject of [null, 'Member', {}, { entity: '' }, { entity: 42 }]) {
    const plan = { ...PLAN, policies: [{ kind: 'role', id: 'r', definition: { subject } }] };
    assert.equal(subjectEntityOf(plan, 'r'), null, JSON.stringify(subject));
  }
});

test('a relation names its target in either shape the compiler emits', () => {
  // `compileEntity` writes `relation: field.relation ?? field.relationEntity`, so the
  // compiled value is `{ entity: 'Member' }` for a contract that declared the long form
  // and `'Member'` for one that declared `relationEntity`. Both spellings ship.
  //
  // This is not hypothetical tidiness: the first version of the binding compared the
  // field to the name directly, matched only the string form, and did nothing at all on
  // the object form -- silently, since an unbound field just renders the empty picker the
  // whole mechanism exists to remove.
  assert.equal(relationTargetOf({ relation: 'Member' }), 'Member');
  assert.equal(relationTargetOf({ relation: { entity: 'Member' } }), 'Member');
  for (const field of [{}, { relation: '' }, { relation: {} }, { relation: { entity: '' } }, { relation: null }]) {
    assert.equal(relationTargetOf(field), null, JSON.stringify(field));
  }

  const objectForm = {
    name: 'Order',
    fields: [{ name: 'member', sourceType: 'relation', relation: { entity: 'Member' } }],
  };
  assert.deepEqual(actorBoundRelationFields(PLAN, objectForm, 'member'), ['member']);
});

test('the acting record is the one the actor owns, never merely the first one', () => {
  const subject = actorSubject(PLAN, MEMBER_ACTOR, rowsOf);
  assert.deepEqual(subject, { entity: 'Member', id: 'mem-mine', label: '王先生' });

  // The label is the entity's own `primaryField`, so what the person is shown is the
  // string they already know themselves by -- not an id with a friendly wrapper.
  assert.equal(subject.label, MEMBERS[1].name);
});

test('an actor who owns no subject record gets none invented', () => {
  // The failure mode that matters: a mis-derived subject, a persona that was never
  // seeded, a fresh database. Returning any row here would attach one person's order to
  // another person's account, which is worse than the empty control being repaired.
  const stranger = { id: 'persona-nobody', role: 'member' };
  assert.equal(actorSubject(PLAN, stranger, rowsOf), null);
  assert.equal(actorSubject(PLAN, MEMBER_ACTOR, () => []), null);

  // And with no subject the bound field is stripped rather than passed through, so
  // ordinary validation refuses the create instead of this writing a null identity -- or,
  // worse, whatever id the client happened to send. See the fail-closed test below.
  const input = { orderNo: 'A-1' };
  assert.deepEqual(applyActorSubjectRelations(PLAN, ORDER, input, MEMBER_ACTOR, null), input);
});

test('a create naming somebody else’s record stores the actor’s own', () => {
  // The security negative. Before the binding this value reached the database verbatim:
  // a member could place an order against any member id they could name, and the id is
  // in the page for any record they can read.
  const subject = actorSubject(PLAN, MEMBER_ACTOR, rowsOf);
  const forged = applyActorSubjectRelations(
    PLAN, ORDER, { orderNo: 'A-1', member: 'mem-other', note: '给别人下单' }, MEMBER_ACTOR, subject,
  );
  assert.equal(forged.member, 'mem-mine', 'the submitted member is overwritten, not merged');
  assert.equal(forged.orderNo, 'A-1', 'and nothing else about the record is touched');
  assert.equal(forged.note, '给别人下单');

  // Overwritten rather than filled-when-empty: a check that only wrote the field when it
  // was missing would let exactly the forged value above through.
  const empty = applyActorSubjectRelations(PLAN, ORDER, { orderNo: 'A-2' }, MEMBER_ACTOR, subject);
  assert.equal(empty.member, 'mem-mine');
});

test('an update cannot move a record onto a different subject', () => {
  // Not rebound to the actor -- dropped. On an existing record the relation links two
  // things that already exist, and a role that cannot read the target must be able to
  // change it to nothing at all: not to somebody else's row, and not to its own either.
  // `update` merges over stored data, so removing the key keeps what the record says.
  const accepted = stripActorSubjectRelations(
    PLAN, ORDER, { member: 'mem-other', note: '改单' }, 'member',
  );
  assert.deepEqual(accepted, { note: '改单' });
  assert.ok(!('member' in accepted), 'the relation key never reaches the stored data');

  const own = stripActorSubjectRelations(PLAN, ORDER, { member: 'mem-mine' }, 'member');
  assert.deepEqual(own, {}, 'even the actor’s own id is dropped rather than rewritten');
});

test('a role that browses the entity normally keeps the value it picked', () => {
  // The regression guard on the other side. `admin` has no subject, so both functions are
  // identities and the ordinary relation picker behaves exactly as it did before.
  const input = { orderNo: 'A-3', member: 'mem-other' };
  assert.deepEqual(applyActorSubjectRelations(PLAN, ORDER, input, ADMIN_ACTOR, null), input);
  assert.deepEqual(
    applyActorSubjectRelations(PLAN, ORDER, input, ADMIN_ACTOR, actorSubject(PLAN, ADMIN_ACTOR, rowsOf)),
    input,
  );
  assert.deepEqual(stripActorSubjectRelations(PLAN, ORDER, input, 'admin'), input);
  assert.deepEqual(actorBoundRelationFields(PLAN, ORDER, 'admin'), []);
});

test('only relations that point at the subject entity are bound', () => {
  // A subject does not make every relation on the form the server's to write. An order
  // pointing at a store as well as a member must keep its store picker.
  const plan = {
    ...PLAN,
    entities: [
      ...PLAN.entities,
      { name: 'Store', primaryField: 'name', fields: [{ name: 'name', sourceType: 'text' }] },
    ],
  };
  const order = {
    name: 'Order',
    primaryField: 'orderNo',
    fields: [
      { name: 'orderNo', sourceType: 'text' },
      { name: 'member', sourceType: 'relation', relation: 'Member' },
      { name: 'store', sourceType: 'relation', relation: 'Store' },
    ],
  };
  assert.deepEqual(actorBoundRelationFields(plan, order, 'member'), ['member']);

  const written = applyActorSubjectRelations(
    plan, order, { store: 'store-2', member: 'mem-other' }, MEMBER_ACTOR, actorSubject(plan, MEMBER_ACTOR, rowsOf),
  );
  assert.equal(written.store, 'store-2', 'a relation the person may browse is still theirs to choose');
  assert.equal(written.member, 'mem-mine');
});

test('the binding survives plan compilation, which is why no compiler change was needed', async () => {
  // `subject` is a key the compiler has never heard of. It reaches the server only
  // because a role's definition is passed through whole (`stableContractValue` sorts
  // keys rather than whitelisting them) -- an assumption worth pinning, since a whitelist
  // added later would drop the subject silently and every bound form would revert to the
  // empty picker with nothing failing anywhere.
  //
  // Compiled through the exported entry point rather than the internal `compileRoles`,
  // so what is asserted is what the server actually loads.
  const { compileDomainPlan } = await import('../packages/shared/scripts/domain-plan.mjs');
  const compiled = compileDomainPlan({
    app: {
      name: 'coffee',
      entities: PLAN.entities.map(entity => ({
        name: entity.name,
        label: entity.label,
        primaryField: entity.primaryField,
        fields: entity.fields.map(field => ({
          name: field.name,
          label: field.label ?? field.name,
          type: field.sourceType === 'relation' ? 'relation' : 'text',
          ...(field.relation ? { relation: { entity: field.relation } } : {}),
        })),
      })),
      relationships: [
        { sourceEntity: 'Order', targetEntity: 'Member', sourceField: 'member', type: 'many-to-one' },
      ],
      views: [{ id: 'my-orders', type: 'EntityList', entity: 'Order' }],
      roles: {
        defaultRole: 'member',
        roles: {
          member: {
            entities: { Order: { read: true, create: true } },
            subject: { entity: 'Member' },
          },
          admin: { access: '*' },
        },
      },
    },
  });

  const role = compiled.policies.find(policy => policy.kind === 'role' && policy.id === 'member');
  assert.ok(role, `no member policy in the compiled plan: ${JSON.stringify(compiled.policies).slice(0, 200)}`);
  assert.deepEqual(role.definition.subject, { entity: 'Member' },
    'an unknown key on a role definition must survive compilation');

  // And the server's reader agrees with the compiler, against the real compiled plan
  // rather than the hand-written one the rest of this file uses.
  assert.equal(subjectEntityOf(compiled, 'member'), 'Member');
  assert.equal(subjectEntityOf(compiled, 'admin'), null);

  // The relation field the binding acts on is named the same way after compilation --
  // `sourceType: 'relation'` with `relation` holding the target's name. Reading it
  // wrongly would silently bind nothing.
  const order = compiled.entities.find(entity => entity.name === 'Order');
  assert.deepEqual(actorBoundRelationFields(compiled, order, 'member'), ['member'],
    `compiled Order fields: ${JSON.stringify(order.fields)}`);
});

test('each persona claims its own seeded record, and only under the persona flag', () => {
  // `actorSubject` resolves by ownership alone, so a seeded `Member` owned by
  // `system-initial-data` belongs to nobody and every persona would come back with no
  // subject -- the binding would be dead in exactly the app the acceptance run walks.
  // Closing that gap is legitimate only where the identity is already fabricated, which
  // is why the caller runs this inside `MANUS_TEST_PERSONAS === '1'` and nowhere else.
  const policies = [
    { kind: 'role', id: 'member', definition: { subject: { entity: 'Member' } } },
    { kind: 'role', id: 'guest', definition: { subject: { entity: 'Member' } } },
    { kind: 'role', id: 'admin', definition: { access: '*' } },
  ];
  const ids = new Map([['Member', ['mem-1', 'mem-2', 'mem-3']]]);

  const claims = personaSubjectOwnership(policies, ids);
  assert.deepEqual(claims, [
    { entity: 'Member', id: 'mem-1', ownerId: 'persona-guest' },
    { entity: 'Member', id: 'mem-2', ownerId: 'persona-member' },
  ]);

  // Two roles sharing a subject entity must not be handed the same row: they would then
  // be the same person, and an order placed by one would read as placed by the other.
  const owners = new Set(claims.map(claim => claim.ownerId));
  const rows = new Set(claims.map(claim => claim.id));
  assert.equal(owners.size, claims.length);
  assert.equal(rows.size, claims.length);

  // A role with no subject claims nothing, and neither does one whose table came up short
  // -- the seed must not run past the end of what was actually inserted.
  assert.ok(!claims.some(claim => claim.ownerId === 'persona-admin'));
  assert.deepEqual(personaSubjectOwnership(policies, new Map([['Member', ['only-one']]])).length, 1);
  assert.deepEqual(personaSubjectOwnership(policies, new Map()), []);

  // Sorted by role, so the same database seeds the same way twice. An assignment that
  // depended on policy order would move personas between records between runs.
  assert.deepEqual(
    personaSubjectOwnership([...policies].reverse(), ids),
    claims,
  );
});

test('a role declared a subject never supplies the field, even when the lookup fails', () => {
  // The fail-open an independent security review found, and the one path an attacker can
  // actually reach: everything else here assumes the overwrite ran, so if the subject
  // cannot be resolved -- the row was deleted, never seeded, or its ownership never got
  // stamped because the persona flag came up after the database did -- the submitted
  // value used to be returned untouched and stored verbatim.
  //
  // Whether these fields are the client's to send is a fact about the role's declaration,
  // not about whether a lookup happened to succeed, so the strip is unconditional.
  const forged = { orderNo: 'A-1', member: 'member-2', note: 'someone else’s' };
  const out = applyActorSubjectRelations(PLAN, ORDER, forged, MEMBER_ACTOR, null);
  assert.equal('member' in out, false, 'the forged id must not survive as a stored value');
  assert.equal(out.member, undefined);
  // Everything the person legitimately typed still goes through -- this is a strip of one
  // field, not a refusal of the request.
  assert.deepEqual({ ...out }, { orderNo: 'A-1', note: 'someone else’s' });

  // And with the field gone, the contract's own `nullable: false` is what refuses the
  // create, with the same message any missing required field gets. That is the
  // fail-closed behaviour: no forged write, and no silent success either.
  const required = PLAN.entities.find(entity => entity.name === 'Order')
    .fields.find(field => field.name === 'member');
  assert.ok(required, 'the bound field is still declared; only the submitted value is dropped');

  // A role with no subject declared is untouched by any of this -- it keeps picking.
  const ordinary = applyActorSubjectRelations(PLAN, ORDER, forged, { id: 'u-9', role: 'admin' }, null);
  assert.equal(ordinary.member, 'member-2');
});

test('persona ownership is reconciled per boot, in both directions', () => {
  // The seed-history gate is right for the rows and wrong for their ownership: the rows
  // are inserted once, but who owns them depends on the mode the server booted in, and
  // the mode changes between boots on one database. Inside the gate, bringing
  // MANUS_TEST_PERSONAS=1 up on an already-seeded database stamped nothing at all, so
  // every persona resolved no subject and the binding silently did not happen -- which
  // from the browser is indistinguishable from the defect it fixes.
  const fixtures = [
    { entity: 'Member', id: 'initial-member-1', seededOwnerId: 'system-initial-data' },
    { entity: 'Member', id: 'initial-member-2', seededOwnerId: 'system-initial-data' },
  ];
  const policies = [
    { kind: 'role', id: 'member', definition: { subject: { entity: 'Member' } } },
    { kind: 'role', id: 'admin', definition: {} },
  ];

  const on = personaOwnershipPlan(policies, fixtures, true);
  assert.deepEqual(on.claims, [{
    entity: 'Member', id: 'initial-member-1', ownerId: 'persona-member',
    expectedOwnerId: 'system-initial-data',
  }]);
  // Released first, so a role that used to hold a different row does not strand it.
  assert.deepEqual(on.releases.map(row => row.id), ['initial-member-1', 'initial-member-2']);
  assert.ok(on.releases.every(row => row.ownerId === 'system-initial-data'));

  // Running the same boot twice must reach the same state, not accumulate.
  assert.deepEqual(personaOwnershipPlan(policies, fixtures, true), on);

  // Personas off is not "do nothing": a claim from an earlier boot has to be let go, or a
  // test identity owns seeded data permanently.
  const off = personaOwnershipPlan(policies, fixtures, false);
  assert.deepEqual(off.claims, []);
  assert.deepEqual(off.releases, on.releases);

  // A role the contract gives no subject claims nothing in either mode.
  const noSubject = personaOwnershipPlan(
    [{ kind: 'role', id: 'guest', definition: {} }],
    fixtures,
    true,
  );
  assert.deepEqual(noSubject.claims, []);
});

test('the shipped statements refuse to take a fixture row a real login owns', () => {
  // A plan test cannot see this defect. `personaOwnershipPlan` returned the right rows
  // both before and after: the missing bound lived in the SQL, and the SQL was the one
  // thing no test executed. So this runs the two statements the server prepares --
  // imported, not retyped -- against a real database.
  //
  // The case: a fixture id is stable, so a real login can come to own one (a seeded demo
  // record handed to a person, an id reused after a reset). The release is correctly
  // bounded to `persona-` owners and declines to touch that row. The claim then wrote it
  // anyway, because it matched on `(entity, id)` alone -- and `real-user-42` lost their
  // record to a test identity that only exists when MANUS_TEST_PERSONAS is set.
  const fixtures = [
    { entity: 'Member', id: 'initial-member-1', seededOwnerId: 'system-initial-data' },
    { entity: 'Member', id: 'initial-member-2', seededOwnerId: 'system-initial-data' },
  ];
  const policies = [{ kind: 'role', id: 'member', definition: { subject: { entity: 'Member' } } }];
  const open = owners => {
    const database = new DatabaseSync(':memory:');
    database.exec('CREATE TABLE manus_records (entity TEXT, id TEXT, owner_id TEXT)');
    const insert = database.prepare('INSERT INTO manus_records (entity, id, owner_id) VALUES (?, ?, ?)');
    for (const [id, owner] of Object.entries(owners)) insert.run('Member', id, owner);
    const release = database.prepare(PERSONA_RELEASE_SQL);
    const claim = database.prepare(PERSONA_CLAIM_SQL);
    return {
      reconcile: personasOn => {
        const plan = personaOwnershipPlan(policies, fixtures, personasOn);
        for (const row of plan.releases) release.run(row.ownerId, row.entity, row.id);
        for (const row of plan.claims) claim.run(row.ownerId, row.entity, row.id, row.expectedOwnerId);
      },
      ownerOf: id => database
        .prepare('SELECT owner_id FROM manus_records WHERE entity = ? AND id = ?')
        .get('Member', id).owner_id,
      close: () => database.close(),
    };
  };

  // The row the plan assigns to `persona-member` is the one a real login holds.
  const taken = open({ 'initial-member-1': 'real-user-42', 'initial-member-2': 'system-initial-data' });
  taken.reconcile(true);
  assert.equal(taken.ownerOf('initial-member-1'), 'real-user-42');
  // Refused, and not reassigned to the next row either: the plan hands out one row per
  // role and this states which. The persona simply has no subject this boot, the binding
  // does not happen, and the page says the field cannot be filled -- the safe direction,
  // and the one this compare-and-set is for. Asserting the neighbour is untouched is what
  // keeps a future "just take the next one" from landing unnoticed.
  assert.equal(taken.ownerOf('initial-member-2'), 'system-initial-data');
  taken.reconcile(true);
  assert.equal(taken.ownerOf('initial-member-1'), 'real-user-42');
  taken.close();

  // The ordinary database, where the assigned row is sitting at its seeded owner. Without
  // this half, a compare-and-set that never matched anything would pass the half above.
  const ordinary = open({ 'initial-member-1': 'system-initial-data', 'initial-member-2': 'system-initial-data' });
  ordinary.reconcile(true);
  assert.equal(ordinary.ownerOf('initial-member-1'), 'persona-member');
  assert.equal(ordinary.ownerOf('initial-member-2'), 'system-initial-data');

  // Idempotent: the release puts it back to the seeded owner, so the claim matches again.
  ordinary.reconcile(true);
  assert.equal(ordinary.ownerOf('initial-member-1'), 'persona-member');

  // Personas off lets the claim go, which is the residue half of this mechanism.
  ordinary.reconcile(false);
  assert.equal(ordinary.ownerOf('initial-member-1'), 'system-initial-data');
  ordinary.close();
});

// --- the transition verb ----------------------------------------------------

// `update` was hardened when this mechanism landed; `transition` was not, and it merges a
// client-supplied object too. A transition may declare `requireFields`, the client sends
// values for them, and the repository merged that straight into the row -- so a role that
// may run *any* transition requiring the bound relation could repoint it at somebody else
// through a verb nobody had looked at.
//
// Reproduced against a running preview before the fix, one file apart, same request:
//
//   pre-fix   transition 200 -> member = initial-member-2   (the attacker's target)
//   fixed     transition 200 -> member = initial-member-1   (the actor's own subject)
//
// with `deliveredCycles: 99` sent alongside in both arms and stored in both, which is what
// makes the red arm meaningful: `requireFields` really was live, the transition really did
// write the fields it declared, and only the bound relation was refused. A strip that ate
// the whole merge would have shown 99 missing.
//
// What is below is not that run. `repository.ts` imports its neighbours without file
// extensions and cannot be loaded by `node --test`, so the two assertions here are: the
// rule, on the exact object shape the transition path assembles, and a source check that
// the path still calls it. The second is a wiring guard, not proof of behaviour.

// What `transitionRequiredFieldValues` in `repository.ts` does -- restated because that
// module is not importable here. Kept to one line so there is nothing to drift.
const requiredOnly = (requireFields, input) =>
  Object.fromEntries(Object.entries(input).filter(([field]) => requireFields.includes(field)));

test('a transition cannot repoint the bound relation through requireFields', () => {
  // The attack: a transition that legitimately requires `note`, sent with `member` too.
  const sent = { member: 'mem-other', note: '暂停原因' };
  const required = requiredOnly(['member', 'note'], sent);
  assert.deepEqual(required, sent, 'the transition really does require both, as the app did');

  const stripped = stripActorSubjectRelations(PLAN, ORDER, required, 'member');
  assert.deepEqual(stripped, { note: '暂停原因' });
  assert.ok(!('member' in stripped), 'the forged relation never reaches the constraint check');

  // The write is assembled a second time from the stripped values plus the new state and
  // the transition's own side effects, and is stripped again there -- a contract may
  // declare a side effect that writes the field, and that object is not client-supplied
  // but is not audited either. Bound relations are the server's to write, from the
  // subject, or not at all.
  const assembled = stripActorSubjectRelations(
    PLAN, ORDER, { ...stripped, state: '已暂停', member: 'mem-other' }, 'member',
  );
  assert.deepEqual(assembled, { note: '暂停原因', state: '已暂停' });

  // The other half, or the strip is just a deletion: a role with no subject runs the same
  // transition and keeps every value it sent.
  assert.deepEqual(stripActorSubjectRelations(PLAN, ORDER, required, 'admin'), sent);
});

test('the transition path still strips, on both objects it builds', () => {
  // A wiring guard over source text, which is a weak instrument and the only one available
  // for a module `node --test` cannot import. It asserts that neither call site was lost,
  // not that either works -- the test above is where the rule is exercised.
  const source = readFileSync(new URL(`${ADAPTER}repository.ts`, import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('  transition('));
  const scope = body.slice(0, body.indexOf('\n  },'));
  assert.ok(scope.includes('transitionRequiredFieldValues'), 'found the transition body');
  assert.equal(
    scope.split('stripActorSubjectRelations').length - 1, 2,
    'transition() strips the client merge and the assembled write, and still both',
  );
});
