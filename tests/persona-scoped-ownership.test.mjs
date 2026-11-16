import assert from 'node:assert/strict';
import test from 'node:test';

// A row-scoped read is correct and, until this existed, unusable in a demo.
//
// `demo-seed` stamps every seeded row `system-initial-data`, and `personaSubjectOwnership`
// claims exactly one row per role — the row of the entity that role *is* (a `Member`, a
// `Client`). Nothing claimed the records that *belong* to that person. So a `customer`
// holding `{ read: true, scope: 'own' }` on `Appointment` owned no appointment and opened
// that page empty, and the expression form lands the same way for a different reason:
// `record.customer` holds the related record's identity value (`林淑华`) and `user.id` is
// `persona-customer`, which are never equal.
//
// That is the trade this closes. Two acceptance reviews scored the unscoped default —
// 「客户可以读取全部训练、营养计划，未严格限定为自己的计划」 — and taking the obvious repair
// swapped a privacy defect for an empty page, which reads worse and is harder to diagnose.
//
// Half the rows, and the half matters in both directions: owning all of them draws a page
// indistinguishable from the unscoped one, so nobody can see the scope working; owning none
// draws nothing. The rows left behind are the other customers'.

const ADAPTER = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { personaOwnershipPlan } = await import(`${ADAPTER}actor-subject.ts`);

const policies = [
  { kind: 'role', id: 'admin', definition: { access: '*' } },
  {
    kind: 'role',
    id: 'customer',
    definition: {
      entities: {
        // The three spellings that resolve per row, and two that do not.
        Appointment: { read: true, scope: 'own', create: true },
        Invoice: { read: 'record.ownerId == user.id' },
        Ticket: { update: 'record.customer == user.id' },
        Service: { read: true },
        Barber: { read: true },
      },
    },
  },
];

const rows = (entity, count) => Array.from({ length: count }, (_, index) => ({
  entity, id: `${entity.toLowerCase()}-${index + 1}`, seededOwnerId: 'system-initial-data',
}));

const FIXTURES = [
  ...rows('Appointment', 6), ...rows('Invoice', 4), ...rows('Ticket', 1),
  ...rows('Service', 3), ...rows('Barber', 3),
];

const claimsFor = (entity, plan) => plan.claims.filter(claim => claim.entity === entity);

test('a persona owns some of the rows its grant is scoped to, and not all of them', () => {
  const plan = personaOwnershipPlan(policies, FIXTURES, true);
  const appointments = claimsFor('Appointment', plan);
  assert.equal(appointments.length, 3, '6 条里应认领 3 条');
  assert.ok(appointments.every(claim => claim.ownerId === 'persona-customer'));
  // The other three stay with the seed owner, which is what makes the filtered page honest.
  assert.ok(appointments.length < FIXTURES.filter(row => row.entity === 'Appointment').length);
  // Every claim carries the owner it expects to replace — the claim SQL is a compare-and-set.
  assert.ok(appointments.every(claim => claim.expectedOwnerId === 'system-initial-data'));
});

test('every spelling the runtime resolves per row is claimed, and no other', () => {
  const plan = personaOwnershipPlan(policies, FIXTURES, true);
  assert.equal(claimsFor('Invoice', plan).length, 2, 'owner 表达式没有被认领');
  assert.equal(claimsFor('Ticket', plan).length, 1, '单行实体应至少认领 1 条');
  // An unscoped grant is the whole catalogue and belongs to nobody.
  assert.equal(claimsFor('Service', plan).length, 0);
  assert.equal(claimsFor('Barber', plan).length, 0);
});

test('an administrator claims nothing, and personas off claims nothing', () => {
  const plan = personaOwnershipPlan(policies, FIXTURES, true);
  assert.ok(plan.claims.every(claim => claim.ownerId !== 'persona-admin'),
    '`access: "*"` 不是任何记录的主体');
  assert.deepEqual(personaOwnershipPlan(policies, FIXTURES, false).claims, []);
});

test('one row is claimed once, whichever rule reached it first', () => {
  // `personaSubjectOwnership` takes ids[0] of the entity a role *is*. Where that entity is
  // also row-scoped, both rules name the same row, and a claim run twice would compare
  // against an owner the first claim already replaced.
  const both = [
    { kind: 'role', id: 'member', definition: { subject: { entity: 'Member' }, entities: { Member: { read: true, scope: 'own' } } } },
  ];
  const plan = personaOwnershipPlan(both, rows('Member', 4), true);
  const ids = plan.claims.map(claim => claim.id);
  assert.equal(new Set(ids).size, ids.length, `同一行被认领了两次：${ids.join(', ')}`);
});

// 评审给这份交付判的两条 P0，都是这一条缺陷：
//   「面试官仅见自己的面试」→ 实测「可看到多个不同面试官的12条记录」
//   「员工仅见本人请假」  → 实测「员工自助角色看到8名员工的请假记录」
// 授权是对的，服务端按 `_ownerId` 过滤也是对的，`row-visibility` 量到的也是对的 ——
// 错的是**这一半是按 id 序切的，跟记录自己写着归谁毫无关系**。
const HR_ENTITIES = [
  { name: 'Employee', label: '员工', primaryField: 'name', fields: [
    { name: 'name', label: '姓名', sourceType: 'text', logicalType: 'text', nullable: false },
  ] },
  { name: 'Interview', label: '面试', primaryField: 'title', fields: [
    { name: 'title', label: '标题', sourceType: 'text', logicalType: 'text', nullable: false },
    { name: 'interviewer', label: '面试官', sourceType: 'relation', logicalType: 'relation', nullable: true, relation: 'Employee' },
  ] },
];
const HR_POLICIES = [
  { kind: 'role', id: 'interviewer', definition: {
    subject: { entity: 'Employee' },
    entities: { Interview: { read: true, scope: 'own' } },
  } },
];
// 6 名员工、6 场面试，面试官依次循环 —— 生成器就是这么排的。
const HR_FIXTURES = [
  ...['严子涵', '高振宇', '何思远'].map((name, index) => ({
    entity: 'Employee', id: `employee-${index}`, seededOwnerId: 'system-initial-data', data: { name },
  })),
  ...Array.from({ length: 6 }, (unused, index) => ({
    entity: 'Interview',
    id: `interview-${index}`,
    seededOwnerId: 'system-initial-data',
    data: { title: `面试${index}`, interviewer: ['严子涵', '高振宇', '何思远'][index % 3] },
  })),
];

test('一个按行限定的角色，拿到的是记录自己写着归它的那些行', () => {
  const plan = personaOwnershipPlan(HR_POLICIES, HR_FIXTURES, true, HR_ENTITIES);
  const subject = plan.claims.find(claim => claim.entity === 'Employee');
  assert.ok(subject, '角色应先认领它自己那条员工记录');
  const identity = HR_FIXTURES.find(row => row.id === subject.id).data.name;

  const mine = plan.claims.filter(claim => claim.entity === 'Interview');
  assert.ok(mine.length > 0, '面试官不该一场面试都没有');
  for (const claim of mine) {
    const row = HR_FIXTURES.find(fixture => fixture.entity === 'Interview' && fixture.id === claim.id);
    assert.equal(row.data.interviewer, identity,
      `认领了一场面试官是「${row.data.interviewer}」的面试，而这个 persona 是「${identity}」`);
  }
  // 而且别人的面试还留在原处 —— 这才让「过滤生效」在页面上看得出来。
  assert.ok(mine.length < HR_FIXTURES.filter(row => row.entity === 'Interview').length);
});

test('缺元信息时退回原来的一半，一行都不多认', () => {
  // 老调用点（不传 entities）必须逐字得到从前的答案。
  const before = personaOwnershipPlan(HR_POLICIES, HR_FIXTURES, true);
  assert.equal(before.claims.filter(claim => claim.entity === 'Interview').length, 3);
});

test('记录不写归属的实体不受影响，仍按一半发', () => {
  // 一份上传、一张订单的归属只有「谁建的」，行上没有这个事实 —— 那一半仍然是对的演示。
  const entities = [
    ...HR_ENTITIES,
    { name: 'Upload', label: '上传', primaryField: 'title', fields: [
      { name: 'title', label: '标题', sourceType: 'text', logicalType: 'text', nullable: false },
    ] },
  ];
  const fixtures = [
    ...HR_FIXTURES,
    ...Array.from({ length: 4 }, (unused, index) => ({
      entity: 'Upload', id: `upload-${index}`, seededOwnerId: 'system-initial-data', data: { title: `件${index}` },
    })),
  ];
  const policies = [{ kind: 'role', id: 'interviewer', definition: {
    subject: { entity: 'Employee' },
    entities: { Interview: { read: true, scope: 'own' }, Upload: { read: true, scope: 'own' } },
  } }];
  const plan = personaOwnershipPlan(policies, fixtures, true, entities);
  assert.equal(plan.claims.filter(claim => claim.entity === 'Upload').length, 2);
});

// 只读角色（用人经理）永远推不出 subject：`subjectEntityFor` 的条件 1 只认 `create`，
// 那是刻意的——它决定服务端要不要替人填字段，拿只读角色去猜量过真的假阳性。
// 但「开局把哪几行判给这个 persona」是另一件事：它填不了字段、放不宽授权，
// 唯一的替代品是按 id 序取前一半，而那个一定错。
const RO_ENTITIES = [
  { name: 'Employee', label: '员工', primaryField: 'name', fields: [
    { name: 'name', label: '姓名', sourceType: 'text', logicalType: 'text', nullable: false },
  ] },
  { name: 'JobApplication', label: '投递', primaryField: 'no', fields: [
    { name: 'no', label: '编号', sourceType: 'text', logicalType: 'text', nullable: false },
    { name: 'hiringManager', label: '用人经理', sourceType: 'relation', logicalType: 'relation', nullable: true, relation: 'Employee' },
  ] },
];
const RO_POLICIES = [
  // 只有 read/update，没有 create —— 所以没有 subject。
  { kind: 'role', id: 'hiring-manager', definition: {
    entities: { JobApplication: { read: true, scope: 'own', update: true } },
  } },
];
const RO_FIXTURES = [
  ...['严子涵', '高振宇'].map((name, i) => ({
    entity: 'Employee', id: `e-${i}`, seededOwnerId: 'system-initial-data', data: { name },
  })),
  ...Array.from({ length: 6 }, (unused, i) => ({
    entity: 'JobApplication', id: `a-${i}`, seededOwnerId: 'system-initial-data',
    data: { no: `JA-${i}`, hiringManager: ['严子涵', '高振宇'][i % 2] },
  })),
];

test('只读角色也按名字对上的关系字段分组，而不是按 id 序切一半', () => {
  const plan = personaOwnershipPlan(RO_POLICIES, RO_FIXTURES, true, RO_ENTITIES);
  const mine = plan.claims.filter(claim => claim.entity === 'JobApplication');
  assert.ok(mine.length > 0);
  const managers = new Set(mine.map(claim =>
    RO_FIXTURES.find(row => row.id === claim.id).data.hiringManager));
  assert.equal(managers.size, 1, `认领的行应只属于一个人：${[...managers].join(', ')}`);
  // 别人的仍然留在原处 —— 过滤生效才看得出来。
  assert.ok(mine.length < 6);
});

test('字段名与角色名对不上就不猜，退回原来的一半', () => {
  const entities = structuredClone(RO_ENTITIES);
  entities[1].fields[1].name = 'owner';   // 与 hiring-manager 对不上
  const plan = personaOwnershipPlan(RO_POLICIES, RO_FIXTURES, true, entities);
  assert.equal(plan.claims.filter(claim => claim.entity === 'JobApplication').length, 3);
});

test('这个字段只有一个取值时也退回一半——「只见自己的」在屏幕上看不出来', () => {
  const fixtures = RO_FIXTURES.map(row => (row.entity === 'JobApplication'
    ? { ...row, data: { ...row.data, hiringManager: '严子涵' } } : row));
  const plan = personaOwnershipPlan(RO_POLICIES, fixtures, true, RO_ENTITIES);
  assert.equal(plan.claims.filter(claim => claim.entity === 'JobApplication').length, 3);
});
