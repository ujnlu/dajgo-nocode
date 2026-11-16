// 种子不能违反产品自己声明的规则。
//
// 今天合入了三种声明式 `rules.validation` effect，`record-invariants.ts` 在写入前真的按它们
// 拒绝，而种子规划器一条都不读：它只读过 `effect.refuse` 的数值上限（`conservationCeilings`）
// 与 `effect.unique` / `effect.related`（`reconcileFixtureRelations`）。后果是一份排班产品
// 可能播出同一个员工、同一时段、都处于「已发布」的班次 —— 页面上一批违反自己声明规则的行。
//
// 语料上量过：417 个出厂包 + 49 份归档载荷 = 466 份，`requireParentState` / `freezeAfter` /
// `noOverlap` 各 0 命中。所以判据不能靠语料回归，只能靠**把真的运行时检查器请过来判**：
// 下面每一条断言都跑 `record-invariants.ts` 自己的 `overlapConflict` / `parentStateProblem`，
// 不是重写一份判重逻辑。判据锚在会变的参照物上必假绿 —— 这里锚的是服务端那一份。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { avoidDeclaredOverlaps, satisfyDeclaredParentStates } from '../scripts/fixtures.mjs';
import { sharedFile } from './paths.mjs';

// 服务端那一份规则编译器，直接跑，不复刻 —— 与 `record-invariants.test.mjs` 同一条加载路径。
const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const RULES = await import(pathToFileURL(path.join(DOMAIN, 'record-invariants.ts')).href);
const invariants = async () => RULES;

const planOf = rules => ({
  policies: Object.entries(rules).map(([id, definition]) => ({ id, kind: 'rule', definition })),
});

/** 一批行两两求交，返回真正撞上的对数 —— 判定用服务端的 `overlapConflict`。 */
async function clashes(constraint, records) {
  const { overlapConflict } = await invariants();
  let count = 0;
  for (const [index, record] of records.entries()) {
    const before = records.slice(0, index);
    if (overlapConflict(constraint, record, before)) count += 1;
  }
  return count;
}

const SHIFT_RULE = {
  type: 'validation',
  entity: 'Shift',
  effect: {
    noOverlap: { subject: 'employee', start: 'startsAt', end: 'endsAt', when: { field: 'status', values: ['已发布'] } },
    message: '同一员工的已发布班次不能重叠',
  },
};

const shiftFields = new Map([['Shift', [
  { name: 'employee', type: 'relation', relationEntity: 'Employee' },
  { name: 'startsAt', type: 'datetime' },
  { name: 'endsAt', type: 'datetime' },
  { name: 'status', type: 'select' },
]]]);

// 生成器今天会播出来的那一种：同一支业务日阶梯，同一天、同一格、同一个员工。
function collidingShifts() {
  const rows = [];
  for (let i = 0; i < 6; i += 1) {
    rows.push({
      code: `SH-${i + 1}`,
      employee: i % 2 === 0 ? '张伟' : '李娜',
      startsAt: '2026-09-14T01:00:00.000Z',
      endsAt: '2026-09-14T09:00:00.000Z',
      status: '已发布',
    });
  }
  return rows;
}

test('避让前，同一员工的已发布班次真的两两相交 —— 风险不是想出来的', async () => {
  const { overlapConstraintsOf } = await invariants();
  const [constraint] = overlapConstraintsOf(planOf({ 'shift-overlap': SHIFT_RULE }));
  assert.ok(constraint, 'noOverlap 规则要能被服务端编译出来');
  assert.equal(await clashes(constraint, collidingShifts()), 4, '张伟 2 次 + 李娜 2 次');
});

test('避让后 clashes 为 0，判定用服务端自己的 overlapConflict', async () => {
  const { overlapConstraintsOf } = await invariants();
  const [constraint] = overlapConstraintsOf(planOf({ 'shift-overlap': SHIFT_RULE }));
  const records = collidingShifts();
  const entries = [{ entity: 'Shift', identityField: 'code', records }];
  const result = avoidDeclaredOverlaps(entries, shiftFields, [SHIFT_RULE]);
  assert.equal(result.unresolved.length, 0);
  assert.ok(result.changed > 0);
  assert.equal(await clashes(constraint, records), 0);
});

test('避让是确定性的 —— 同一份计划跑两次给同一份数据', () => {
  const run = () => {
    const records = collidingShifts();
    avoidDeclaredOverlaps([{ entity: 'Shift', identityField: 'code', records }], shiftFields, [SHIFT_RULE]);
    return records;
  };
  assert.deepEqual(run(), run());
});

test('时长保住了 —— 排班仍然是 8 小时，不是被摊平成一小时', () => {
  const records = collidingShifts();
  avoidDeclaredOverlaps([{ entity: 'Shift', identityField: 'code', records }], shiftFields, [SHIFT_RULE]);
  for (const record of records) {
    assert.equal(Date.parse(record.endsAt) - Date.parse(record.startsAt), 8 * 60 * 60 * 1000);
  }
});

test('`when` 命中的行才排，草稿一个字都不改 —— 约束对两边都要成立', () => {
  const records = collidingShifts();
  records[2].status = '草稿';
  const draft = { ...records[2] };
  avoidDeclaredOverlaps([{ entity: 'Shift', identityField: 'code', records }], shiftFields, [SHIFT_RULE]);
  assert.deepEqual(records[2], draft, '草稿行原样保留');
});

test('主体列为空的行不动 —— `span()` 对空主体返回 null，它撞不到任何人', () => {
  const records = collidingShifts();
  records[0].employee = '';
  const orphan = { ...records[0] };
  avoidDeclaredOverlaps([{ entity: 'Shift', identityField: 'code', records }], shiftFields, [SHIFT_RULE]);
  assert.deepEqual(records[0], orphan);
});

test('`date` 列写回日期串，不是 ISO 时刻 —— 写错格式 apply 会整批判非法', async () => {
  const rule = {
    type: 'validation', entity: 'Booking',
    effect: { noOverlap: { subject: 'room', start: 'checkIn', end: 'checkOut' }, message: '同一房间不能重复预订' },
  };
  const fields = new Map([['Booking', [
    { name: 'room', type: 'relation', relationEntity: 'Room' },
    { name: 'checkIn', type: 'date' }, { name: 'checkOut', type: 'date' },
  ]]]);
  const records = [
    { code: 'B1', room: '201', checkIn: '2026-09-14', checkOut: '2026-09-16' },
    { code: 'B2', room: '201', checkIn: '2026-09-15', checkOut: '2026-09-17' },
  ];
  avoidDeclaredOverlaps([{ entity: 'Booking', identityField: 'code', records }], fields, [rule]);
  for (const record of records) {
    assert.match(record.checkIn, /^\d{4}-\d{2}-\d{2}$/u);
    assert.match(record.checkOut, /^\d{4}-\d{2}-\d{2}$/u);
  }
  const { overlapConstraintsOf } = await invariants();
  const [constraint] = overlapConstraintsOf(planOf({ booking: rule }));
  assert.equal(await clashes(constraint, records), 0);
});

test('声明指到不存在的列上时报 unresolved，不猜', () => {
  const rule = {
    type: 'validation', entity: 'Shift',
    effect: { noOverlap: { subject: 'employee', start: 'from', end: 'to' }, message: 'x' },
  };
  const records = collidingShifts();
  const result = avoidDeclaredOverlaps([{ entity: 'Shift', identityField: 'code', records }], shiftFields, [rule]);
  assert.equal(result.changed, 0);
  assert.match(result.unresolved[0], /no such column/u);
});

// ---------------------------------------------------------------------------------------

const STORE_RULE = {
  type: 'validation', entity: 'Order',
  effect: {
    requireParentState: { via: 'store', field: 'status', values: ['营业中'] },
    message: '门店停业时不能开台',
  },
};
const orderFields = new Map([['Order', [{ name: 'store', type: 'relation', relationEntity: 'Store' }]]]);

const storeSeed = () => [
  { entity: 'Order', identityField: 'code', records: [
    { code: 'O1', store: '和平路店' }, { code: 'O2', store: '南京西路店' },
    { code: 'O3', store: '和平路店' }, { code: 'O4', store: '虹桥店' },
  ] },
  { entity: 'Store', identityField: 'name', records: [
    { name: '和平路店', status: '停业' }, { name: '南京西路店', status: '营业中' },
    { name: '虹桥店', status: '盘点中' }, { name: '徐家汇店', status: '营业中' },
  ] },
];

test('现有关系逻辑并不天然满足 requireParentState —— 它读不到这个键', async () => {
  const { reconcileFixtureRelations } = await import('../scripts/fixture-relation-coherence.mjs');
  const { parentStateRequirementsOf, parentStateProblem } = await invariants();
  const entries = storeSeed();
  reconcileFixtureRelations(entries, orderFields, [STORE_RULE]);
  const [requirement] = parentStateRequirementsOf(planOf({ store: STORE_RULE }));
  const stores = new Map(entries[1].records.map(row => [row.name, row]));
  const bad = entries[0].records.filter(
    record => parentStateProblem(requirement, record, ref => stores.get(String(ref)) ?? null),
  );
  assert.ok(bad.length > 0, '求解器跑完仍有子记录指着不合格的父 —— 所以这一支不是无用功');
});

test('避让后每一行的父状态都在 values 里，判定用服务端的 parentStateProblem', async () => {
  const { parentStateRequirementsOf, parentStateProblem } = await invariants();
  const entries = storeSeed();
  const result = satisfyDeclaredParentStates(entries, orderFields, [STORE_RULE]);
  assert.equal(result.unresolved.length, 0);
  const [requirement] = parentStateRequirementsOf(planOf({ store: STORE_RULE }));
  const stores = new Map(entries[1].records.map(row => [row.name, row]));
  for (const record of entries[0].records) {
    assert.equal(parentStateProblem(requirement, record, ref => stores.get(String(ref)) ?? null), null);
  }
});

test('已经指对了的行一个字都不动 —— 只在真违规时才重指', () => {
  const entries = storeSeed();
  satisfyDeclaredParentStates(entries, orderFields, [STORE_RULE]);
  assert.equal(entries[0].records[1].store, '南京西路店', '本来就合格的那一行保持原样');
});

test('重指摊在合格的父上，不全压到第一条', () => {
  const entries = storeSeed();
  satisfyDeclaredParentStates(entries, orderFields, [STORE_RULE]);
  const relinked = [entries[0].records[0].store, entries[0].records[2].store, entries[0].records[3].store];
  assert.ok(new Set(relinked).size > 1, `全压到一条上了：${relinked.join(', ')}`);
});

test('关系没填的行照旧不填 —— parentStateProblem 对空引用直接放行', () => {
  const entries = storeSeed();
  entries[0].records[0].store = '';
  satisfyDeclaredParentStates(entries, orderFields, [STORE_RULE]);
  assert.equal(entries[0].records[0].store, '');
});

test('一条合格的父都没有时报 unresolved，不伪造一条「营业中」的门店', () => {
  const entries = storeSeed();
  for (const store of entries[1].records) store.status = '停业';
  const result = satisfyDeclaredParentStates(entries, orderFields, [STORE_RULE]);
  assert.equal(result.changed, 0);
  assert.equal(entries[1].records.filter(row => row.status === '营业中').length, 0, '父状态一个都没被改');
  assert.match(result.unresolved[0], /no seeded Store row is in any of those states/u);
});

// ---------------------------------------------------------------------------------------
// 同一个键的比较形态：跨实体 **且** 数值门。
//
// 「患者结清了才能交付」以前两边都写不出来 —— 边上的 `condition` 会比较但只读自己那一行，
// `requireParentState` 跳得过关系但只比枚举。落在缝里的那一份在余额未结时把货交了出去
// （`complex-saas-01` D0=0.1，final 被乘到 0.031）。现在这条门写得出来了，播种器必须跟着认：
// 它要是仍按枚举那支判「没有 values 就跳过」，就会把一条运行时必拒的组合播进去，然后整批
// apply 挂在一个与种子毫无关系的报错上。

const SETTLED_RULE = {
  type: 'validation', entity: 'Delivery',
  effect: {
    requireParentState: { via: 'patient', field: 'balance', operator: '<=', value: 0 },
    message: '患者未结清时不能交付',
  },
};
const deliveryFields = new Map([['Delivery', [{ name: 'patient', type: 'relation', relationEntity: 'Patient' }]]]);

const settledSeed = () => [
  { entity: 'Delivery', identityField: 'code', records: [
    { code: 'D1', patient: '王芳' }, { code: 'D2', patient: '赵磊' },
    { code: 'D3', patient: '王芳' }, { code: 'D4', patient: '孙悦' },
  ] },
  { entity: 'Patient', identityField: 'name', records: [
    { name: '王芳', balance: 320 }, { name: '赵磊', balance: 0 },
    { name: '孙悦', balance: '' }, { name: '周敏', balance: -15 },
  ] },
];

test('比较形态的父状态门也被播种器认账，判定用服务端的 parentStateProblem', async () => {
  const { parentStateRequirementsOf, parentStateProblem } = await invariants();
  const entries = settledSeed();
  const result = satisfyDeclaredParentStates(entries, deliveryFields, [SETTLED_RULE]);
  assert.equal(result.unresolved.length, 0);
  assert.ok(result.changed > 0, '欠费的那几行必须被重指 —— 一行不动说明这一支根本没收这条规则');
  const [requirement] = parentStateRequirementsOf(planOf({ settled: SETTLED_RULE }));
  assert.ok(requirement, '比较形态要能被服务端编译出来');
  const patients = new Map(entries[1].records.map(row => [row.name, row]));
  for (const record of entries[0].records) {
    assert.equal(parentStateProblem(requirement, record, ref => patients.get(String(ref)) ?? null), null);
  }
});

test('余额没填不算已结清 —— 播种器不把空值当 0，否则它正是这道门要拦的那一行', () => {
  const entries = settledSeed();
  satisfyDeclaredParentStates(entries, deliveryFields, [SETTLED_RULE]);
  const chosen = entries[0].records.map(record => record.patient);
  assert.ok(!chosen.includes('孙悦'), `空余额被当成已结清了：${chosen.join(', ')}`);
});

test('父状态一个字都不改 —— 欠费是种子自己的事实，改的是子记录指向谁', () => {
  const entries = settledSeed();
  satisfyDeclaredParentStates(entries, deliveryFields, [SETTLED_RULE]);
  assert.deepEqual(
    entries[1].records.map(row => row.balance),
    [320, 0, '', -15],
  );
});

test('一个结清的父都没有时报 unresolved，措辞按阈值说话而不是按名单说话', () => {
  const entries = settledSeed();
  for (const patient of entries[1].records) patient.balance = 500;
  const result = satisfyDeclaredParentStates(entries, deliveryFields, [SETTLED_RULE]);
  assert.equal(result.changed, 0);
  assert.match(result.unresolved[0], /requires Patient\.balance <= 0/u);
  assert.match(result.unresolved[0], /no seeded Patient row satisfies it/u);
});

test('freezeAfter 对种子恒为放行 —— 播种是 create，没有前身，所以不为它做避让', async () => {
  const { freezeConstraintsOf, freezeProblem } = await invariants();
  const rule = {
    type: 'validation', entity: 'Order',
    effect: { freezeAfter: { states: ['已结账'], fields: ['total'] }, message: '已结账订单的金额不能改' },
  };
  const [constraint] = freezeConstraintsOf(planOf({ freeze: rule }));
  assert.ok(constraint, 'freezeAfter 要能被编译出来');
  // `previous` 为 null 就是 create。任何一行、任何一个状态，都一句话不说。
  for (const state of ['已结账', '进行中', undefined]) {
    assert.equal(freezeProblem(constraint, 'status', null, { status: state, total: 999 }), null);
  }
});
