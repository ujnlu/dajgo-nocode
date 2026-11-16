import assert from 'node:assert/strict';
import test from 'node:test';

// Two roles row-scoped to one entity, and what each of them opens the page to.
//
// `personaScopedOwnership` decided every grant on its own and every one of them took
// `ids.slice(0, share)` -- the same head of the same list. `personaOwnershipPlan`
// de-duplicates by `(entity, id)` keeping the first claimant, so the role that sorted
// first took the whole share and every other row-scoped role on that entity owned
// nothing. One row-scoped role per entity was the undocumented limit, and it is not one
// a contract knows about.
//
// Measured on the acceptance set before this changed, replaying each product's own
// `domain-plan.json` against its own `fixture-plan.json`: 86 row-scoped grants over 15
// app snapshots, 11 of which owned zero rows -- an incident tracker whose `staff` read 0
// of 12 incidents *in the shipped app*, and a distribution product with 4 blind grants.
// Both were repaired by deleting the losing grants from the contract, which is the
// product paying for a seeder limitation. Same replay after: 0 blind.
//
// The deal is per entity, not per grant: claimants are cut successive disjoint blocks of
// `floor(rows / (claimants + 1))`, so the rows nobody claims are still "other people's"
// and a filtered page is still legible as filtered.

const ADAPTER = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { personaOwnershipPlan } = await import(`${ADAPTER}actor-subject.ts`);

const rows = (entity, count) => Array.from({ length: count }, (_, index) => ({
  entity, id: `${entity.toLowerCase()}-${index + 1}`, seededOwnerId: 'system-initial-data',
}));

const role = (id, entities, subject) => ({
  kind: 'role', id, definition: { entities, ...(subject ? { subject } : {}) },
});

const ownedBy = (plan, owner, entity) => plan.claims
  .filter(claim => claim.ownerId === owner && claim.entity === entity)
  .map(claim => claim.id);

test('two roles row-scoped to one entity each own rows, and not the same ones', () => {
  const policies = [
    role('reporter', { Incident: { read: true, scope: 'own' } }),
    role('staff', { Incident: { read: 'record.ownerId == user.id' } }),
  ];
  const plan = personaOwnershipPlan(policies, rows('Incident', 12), true);
  const reporter = ownedBy(plan, 'persona-reporter', 'Incident');
  const staff = ownedBy(plan, 'persona-staff', 'Incident');
  assert.ok(reporter.length > 0, 'reporter 读不到自己被授权的任何一行');
  assert.ok(staff.length > 0, 'staff 读不到自己被授权的任何一行');
  assert.equal(new Set([...reporter, ...staff]).size, reporter.length + staff.length,
    '两个角色不能认领同一行');
  // Still a filtered page: neither persona owns everything, and some rows belong to
  // neither -- which is what makes the scope visible on screen.
  assert.ok(reporter.length + staff.length < 12, '没有留下任何一行给「别人」,过滤就看不出来了');
});

test('an identity-scoped grant still takes exactly one row, and a different one per role', () => {
  const policies = [
    role('client', { User: { read: 'record.id == user.id' } }),
    role('coach', { User: { read: 'record.id == user.id' } }),
  ];
  const plan = personaOwnershipPlan(policies, rows('User', 5), true);
  const client = ownedBy(plan, 'persona-client', 'User');
  const coach = ownedBy(plan, 'persona-coach', 'User');
  assert.deepEqual([client.length, coach.length], [1, 1], '「我这一行」永远只是一行');
  assert.notDeepEqual(client, coach, '两个角色不能是同一个人');
});

test('a subject row is spent, and the scoped deal does not count on it', () => {
  // `personaSubjectOwnership` runs first and takes `member-1`. The scoped pass used to be
  // handed the full list and lose that row to de-duplication afterwards, silently.
  const policies = [
    role('member', { Member: { read: true, scope: 'own' } }, { entity: 'Member' }),
    role('trainer', { Member: { read: 'record.ownerId == user.id' } }),
  ];
  const plan = personaOwnershipPlan(policies, rows('Member', 4), true);
  const member = ownedBy(plan, 'persona-member', 'Member');
  const trainer = ownedBy(plan, 'persona-trainer', 'Member');
  assert.ok(member.includes('member-1'), 'subject 那一行还是 member 的');
  assert.ok(trainer.length > 0, 'trainer 的按行授权仍要读得到行');
  assert.equal(new Set([...member, ...trainer]).size, member.length + trainer.length,
    'subject 已经花掉的行不能再发一次');
});

test('one row-scoped role over six rows still gets the half it always got', () => {
  // The single-claimant arithmetic is unchanged: `floor(6 / (1 + 1))` is the same 3 the
  // head-slicing dealt, so nothing that was working moves.
  const policies = [role('customer', { Appointment: { read: true, scope: 'own' } })];
  const plan = personaOwnershipPlan(policies, rows('Appointment', 6), true);
  assert.equal(ownedBy(plan, 'persona-customer', 'Appointment').length, 3);
});

test('fewer rows than claimants yields rather than dealing a row twice', () => {
  // Two claimants, one row. Somebody owns nothing -- that is the supply, and
  // `row-visibility` is the gate that reports it. What must not happen is the same row
  // handed to both.
  const policies = [
    role('alpha', { Ticket: { read: true, scope: 'own' } }),
    role('beta', { Ticket: { read: true, scope: 'own' } }),
  ];
  const plan = personaOwnershipPlan(policies, rows('Ticket', 1), true);
  const claims = plan.claims.filter(claim => claim.entity === 'Ticket');
  assert.equal(claims.length, 1);
  assert.equal(new Set(claims.map(claim => claim.id)).size, 1);
});
