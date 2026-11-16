import assert from 'node:assert/strict';
import test from 'node:test';

import { deriveActorSubjects, relationFieldsOf, subjectEntityFor } from '../scripts/actor-subject.mjs';

// The rule that decides which entity a role *is*.
//
// It exists because a relation control offers the rows of its target, so a role with no
// read on that target is shown an empty listbox for a field it must nonetheless fill.
// Measured on a delivered coffee product: `member` may create an `Order`, `Order.member`
// points at `Member`, `member` has no `Member` read -- correctly, since that table is the
// other customers -- and the order could not be placed at all.
//
// Everything here is about *not* firing. A wrong subject is not a leak (the server binds
// only to a row the actor already owns, so a mis-derived subject binds nothing), but it
// replaces a working relation picker with a person's own name, which is a silent product
// defect. So the four conditions are each pinned by a case that was actually measured
// wrong while the rule was being written, and the last test sweeps the shipped library.

const entity = (name, fields = []) => ({ name, fields });
const rel = (name, target) => ({ name, type: 'relation', relation: { entity: target } });
const text = name => ({ name, type: 'text' });

// The coffee contract, reduced to the part the rule reads.
const COFFEE = {
  entities: [
    entity('Member', [text('name'), text('phone')]),
    entity('Order', [text('orderNo'), rel('member', 'Member')]),
    entity('Store', [text('name')]),
    entity('StoreVisit', [rel('store', 'Store')]),
  ],
  roles: {
    member: { entities: { Order: { read: true, create: true }, Store: { read: true }, StoreVisit: { read: true, create: true } } },
    storeManager: { entities: { Member: { read: true }, Order: { read: true, update: true } } },
    admin: { access: '*' },
  },
};

test('the measured coffee failure: the role that cannot browse members is one', () => {
  const { subjects, notes } = deriveActorSubjects(COFFEE.entities, COFFEE.roles);
  assert.deepEqual(subjects.member, { entity: 'Member' });

  // A role that may read the table picks from it normally; that path is untouched, and
  // giving `storeManager` a subject would replace a working picker with a fixed name.
  assert.equal(subjects.storeManager, undefined);
  assert.equal(subjects.admin, undefined, 'a blanket grant reads everything, so it chooses');

  // `StoreVisit.store` also points at an entity, and `member` can read `Store`. The rule
  // must not treat "has an inbound relation from something I create" as sufficient.
  assert.ok(!Object.values(subjects).some(subject => subject.entity === 'Store'));
  assert.ok(Array.isArray(notes));
});

test('a permission expression is a grant, not an absence', () => {
  // Measured on the furniture contract, and the first draft got it backwards. A grant
  // verb is `true`, `false`, or a record-permission expression:
  //
  //     "read": "record.ownerId == user.id"
  //
  // Testing `=== true` read that string as "no read", and the rule declared `customer` to
  // be a `Customer` -- taking away the scoped picker the contract had deliberately built.
  const entities = [
    entity('Customer', [text('name')]),
    entity('CustomOrder', [text('code'), rel('customer', 'Customer')]),
  ];
  const scoped = subjectEntityFor(
    { entities: { Customer: { read: 'record.ownerId == user.id' }, CustomOrder: { read: true, create: true } } },
    entities,
    'customer',
  );
  assert.equal(scoped.entity, null, 'a scoped read is still a read');

  // With the read genuinely absent the same role is a subject, which is what makes the
  // assertion above about the expression and not about the shape of the fixture.
  const denied = subjectEntityFor(
    { entities: { CustomOrder: { read: true, create: true } } },
    entities,
    'customer',
  );
  assert.equal(denied.entity, 'Customer');
});

test('a role that writes the entity is not it', () => {
  // `visitor` may submit a `QuoteRequest` and may not read one back. That is a
  // write-only inbox, not an identity, and binding a relation to "the visitor's own
  // QuoteRequest" would point every new request at the first one they filed.
  const entities = [
    entity('QuoteRequest', [text('summary')]),
    entity('Followup', [text('note'), rel('request', 'QuoteRequest')]),
  ];
  const { entity: subject } = subjectEntityFor(
    { entities: { QuoteRequest: { create: true }, Followup: { read: true, create: true } } },
    entities,
    'quote_request',
  );
  assert.equal(subject, null);
});

test('a child of something the role creates is not the role', () => {
  // Measured across the shipped packs while the rule was being written: a cinema contract
  // put `manager`, `operator` and `tenant_admin` down as being a `CinemaSeat`, because a
  // seat is unreadable to them and their `Booking` points at one.
  //
  // The discriminator is that a seat belongs to a hall the role creates. The obvious
  // alternative -- "a subject has no outgoing relations" -- was tried and rejected: it
  // also excludes `User -> Plan`, which is a correct subject.
  const entities = [
    entity('Hall', [text('name')]),
    entity('CinemaSeat', [text('row'), rel('hall', 'Hall')]),
    entity('Booking', [text('code'), rel('seat', 'CinemaSeat')]),
  ];
  const manager = {
    entities: { Hall: { read: true, create: true }, Booking: { read: true, create: true } },
  };
  assert.equal(subjectEntityFor(manager, entities, 'manager').entity, null, 'a seat is inventory, not an identity');

  // The same role without authority over halls -- a `guest` who may only book -- walks
  // straight past condition 4, because that condition asks who the *role* manages rather
  // than what the seat *is*. This is the false positive an independent review found, and
  // it is not inert: `demo-seed` would hand the guest persona ownership of the first
  // seeded seat, manufacturing exactly the identity the runtime refuses to invent, and
  // once the runtime fails closed the same wrong answer strips a field the guest could
  // have filled. Condition 5 is what actually refuses it: nothing in this contract names
  // a role `cinemaseat`, and no field pointing at a seat is called `guest`.
  const guest = { entities: { Booking: { read: true, create: true } } };
  assert.equal(subjectEntityFor(guest, entities, 'guest').entity, null,
    'a seat is not an identity just because the role cannot read it');

  // And the corroboration is not a rubber stamp on whatever survives: rename the role to
  // the entity and the contract is now *saying* the actor is one, which is the only
  // reading under which this fires.
  assert.equal(subjectEntityFor(guest, entities, 'cinema_seat').entity, 'CinemaSeat');
});

test('an ambiguous role gets nothing', () => {
  // Two candidates is not a tie to break. Picking either would bind a relation to a
  // record chosen by declaration order, and the honest surface -- the field says it
  // cannot be filled -- is better than a confidently wrong identity.
  // Both candidates have to survive corroboration for this to be the tie it is testing --
  // otherwise the `null` below would be condition 5 doing the work and the ambiguity
  // branch would never be reached. `Member` corroborates on the entity's own name;
  // `Household` corroborates on the field `Invitation.member` pointing at it. A contract
  // that says both is a contract that has not said which one the role is.
  const entities = [
    entity('Member', [text('name')]),
    entity('Household', [text('name')]),
    entity('Order', [text('code'), rel('member', 'Member')]),
    entity('Invitation', [text('code'), rel('member', 'Household')]),
  ];
  const { entity: subject, candidates } = subjectEntityFor(
    { entities: { Order: { read: true, create: true }, Invitation: { read: true, create: true } } },
    entities,
    'member',
  );
  assert.equal(subject, null);
  assert.deepEqual(candidates.sort(), ['Household', 'Member']);
});

test('relationFieldsOf reads both declared relation shapes', () => {
  // `relation: { entity }` is what a payload carries; `relationEntity` is what the
  // compiled contract carries. Reading one shape only made the rule silently find no
  // relations at all on half the corpus.
  assert.deepEqual(
    relationFieldsOf(entity('Order', [
      text('code'),
      { name: 'member', relation: { entity: 'Member' } },
      { name: 'store', relationEntity: 'Store' },
      { name: 'broken', relation: {} },
    ])),
    [['member', 'Member'], ['store', 'Store']],
  );
});

test('the rule stays quiet across the shipped pack library', async () => {
  // The rule's cost is measured in false positives, so it is measured against every
  // contract that ships rather than against the two apps that motivated it.
  //
  // A pack states its roles as an array of `{ id, access, entityPermissions }` while a
  // derived contract states them as `roles.roles[id].entities`; `precompute.mjs` maps one
  // onto the other with `entityPermissions: role?.entities ?? {}`, so the adapter below is
  // that same mapping read backwards rather than a shape invented for this test. Getting
  // it wrong is not a loud failure -- an unrecognised role map yields no candidates and
  // the sweep passes having examined nothing -- which is why the role and relation counts
  // are asserted before the result is.
  const { readdir, readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const path = await import('node:path');
  const root = fileURLToPath(new URL('../precomputed/packs/', import.meta.url));
  const names = (await readdir(root).catch(() => [])).filter(name => name.endsWith('.json'));
  assert.ok(names.length > 300, `the library has to be on disk, saw ${names.length} packs`);

  let roles = 0;
  let relations = 0;
  const found = [];
  for (const name of names) {
    const pack = JSON.parse(await readFile(path.default.join(root, name), 'utf8'));
    const entities = pack.entities ?? [];
    relations += entities.reduce((count, entity) => count + relationFieldsOf(entity).length, 0);
    const declared = Object.fromEntries((pack.roles ?? []).map(role => [
      role.id,
      { access: role.access ?? undefined, entities: role.entityPermissions ?? {} },
    ]));
    roles += Object.keys(declared).length;
    const { subjects } = deriveActorSubjects(entities, declared);
    for (const [role, subject] of Object.entries(subjects)) {
      found.push(`${name.replace('.json', '')}:${role}->${subject.entity}`);
    }
  }

  // Both preconditions, because either one silently empty turns this into a green test
  // that read nothing: no roles means no candidate ever, no relations means no target.
  assert.ok(roles > 1000, `roles actually read: ${roles}`);
  assert.ok(relations > 500, `relation fields actually read: ${relations}`); // measured 898

  // Exactly one, and it is named -- not "few", which is how an earlier draft of this test
  // hid the bug.
  //
  // That draft asserted "fewer than 1% of roles" and that every subject's entity name was
  // one of Tenant/User/Customer/Member/Account/Profile. Both were the bug wearing a
  // disguise: the first accepted any small number of wrong answers, and the second was a
  // whitelist of identity-sounding words that made `sales_rep -> Tenant` -- a tenancy
  // context, not a person -- read as correct. So the assertion is the exact set.
  //
  // It read zero for as long as condition 1 was `create` alone. The comment that stood
  // here said zero was right because "none of these packs denies read on a relation target
  // it also names after a role" -- and that sentence is false of this library, which is
  // the whole reason the widened condition was worth measuring. `tob__hr-core-operations` denies `interviewer`
  // every verb on `Employee`, declares `Interview.interviewer -> Employee`, and its own
  // author already wrote the grant as `read: "record.interviewer == user.id"`. The pack
  // was asking for a subject; the rule could not see it, because an interviewer creates
  // nothing.
  //
  // A second entry appearing here is a real signal and not a threshold to raise: check the
  // pack the way this one was checked -- does the role read a record *about* it that it
  // cannot browse, and does the contract name it after that record -- before changing this
  // line.
  assert.deepEqual(found, ['tob__hr-core-operations:interviewer->Employee'],
    `the derived subjects over the shipped library changed; got: ${found.join(', ')}`);
});
