// 三种声明式服务端规则,在真的适配器上跑一遍。
//
// round-32 NightPOS 实测:五条**手写**进 `business-rules.ts` 的服务端规则把 Final 从 0.6449
// 抬到 0.7468(D1 0.7786→0.8357、D6 0.70→0.9625)。同一批 14 份交付里 9 份的
// `business-rules.ts` 与模板逐字节相同 —— 那 0.10 分绝大多数产品从来没拿到过,因为拿它要付
// 一次手写(而那一轮两次 `indexOf` 锚点把文件切乱)。这三种形状把那五条规则里重复出现的三句话
// 变成载荷里的一行声明。
//
// 两半都测,而且顺序是刻意的:
//   - 纯函数那一半(`record-invariants.ts` 的编译器与判定)—— 边界条件在这里说得清楚;
//   - 适配器那一半 —— `repository.ts` 真的把行喂给它、真的抛 400/409。这个仓库为「读源码
//     断言一行还在」的检查付过不止一次代价,所以拒绝与放行两侧都由真的 create/update 说。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOMAIN = path.join(
  HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain',
);
const rules = await import(pathToFileURL(path.join(DOMAIN, 'record-invariants.ts')).href);

const plan = policies => ({ policies });
const rule = (id, entity, effect) => ({
  kind: 'rule',
  group: 'validation',
  id: `validation.${id}`,
  definition: { type: 'validation', entity, effect },
});

// ---------------------------------------------------------------------------------------
// 纯函数那一半。

const OPEN_STORE = rule('open-store', 'Order', {
  requireParentState: { via: 'store', field: 'status', values: ['营业中'] },
  message: '门店未在营业,不能开台',
});

test('requireParentState:父记录状态不在名单里就拒,在名单里放行', () => {
  const requirement = rules.parentStateRequirementsOf(plan([OPEN_STORE]))[0];
  const closed = () => ({ id: 's1', status: '停业' });
  const open = () => ({ id: 's1', status: '营业中' });
  assert.equal(rules.parentStateProblem(requirement, { store: 's1' }, closed), '门店未在营业,不能开台');
  assert.equal(rules.parentStateProblem(requirement, { store: 's1' }, open), null);
  // 父记录**找到了**而那一列是空的:拒。「门店在营业」是要被肯定的一句话,空不是肯定。
  assert.equal(
    rules.parentStateProblem(requirement, { store: 's1' }, () => ({ id: 's1' })),
    '门店未在营业,不能开台',
  );
});

test('requireParentState:比不出来的两种一律放行', () => {
  const requirement = rules.parentStateRequirementsOf(plan([OPEN_STORE]))[0];
  // 关系没填 —— 一次不含这个关系的部分更新不该被拦。
  for (const row of [{}, { store: null }, { store: '' }]) {
    assert.equal(rules.parentStateProblem(requirement, row, () => ({ status: '停业' })), null);
  }
  // 父记录找不到 —— 关系列存 id 还是标识串由这条记录的来历决定,解析在调用方,这里不猜。
  assert.equal(rules.parentStateProblem(requirement, { store: 's9' }, () => null), null);
});

test('requireParentState:空的允许集不编译 —— 一条对每一行都成立的拒绝会把实体锁死', () => {
  assert.deepEqual(
    rules.parentStateRequirementsOf(plan([
      rule('x', 'Order', { requireParentState: { via: 'store', field: 'status', values: [] } }),
      rule('y', 'Order', { requireParentState: { via: 'store', field: 'status' } }),
      rule('z', 'Order', { requireParentState: { field: 'status', values: ['营业中'] } }),
    ])),
    [],
  );
});

// 同一族门,判据从「在名单里」换成「过不过这个阈值」。
//
// 「交付前患者余额必须为 0」以前在载荷里没有拼写:`condition` 会比较但只读自己那一行,
// `requireParentState` 跨得过关系但只比枚举 —— 一句业务最常说的门(父记录某个**数**的阈值)
// 正好掉在两者的缝里。掉进去那一份在余额未结时把货交了出去:`complex-saas-01` D0=0.1,
// final 0.052。D0 是乘数,所以扣的是全部。
const SETTLED_PATIENT = rule('settled-patient', 'Delivery', {
  requireParentState: { via: 'patient', field: 'balance', operator: '<=', value: 0 },
  message: '患者仍有未结余额,不能交付',
});

test('requireParentState 比较形态:余额结清放行,还欠着就拒', () => {
  const requirement = rules.parentStateRequirementsOf(plan([SETTLED_PATIENT]))[0];
  assert.equal(requirement.operator, '<=');
  assert.equal(requirement.value, 0);
  assert.equal(rules.parentStateProblem(requirement, { patient: 'p1' }, () => ({ balance: 0 })), null);
  assert.equal(
    rules.parentStateProblem(requirement, { patient: 'p1' }, () => ({ balance: 250 })),
    '患者仍有未结余额,不能交付',
  );
  // 存成字符串是同一个数量 —— 表单 post 上来的是 "0"。
  assert.equal(rules.parentStateProblem(requirement, { patient: 'p1' }, () => ({ balance: '0' })), null);
});

test('requireParentState 比较形态:那一列没填不算已结清 —— 这正是交付被放过去的那一步', () => {
  const requirement = rules.parentStateRequirementsOf(plan([SETTLED_PATIENT]))[0];
  // `Number('')` 和 `Number(null)` 都是 0。真按 0 算,这道门就对每一个还没记过账的患者放行,
  // 恰好是它存在的理由的反面。所以「比不出来」在这里是拒,不是放行 —— 和枚举形态那条
  // 「父记录找到了而那一列是空的:拒」是同一句话。
  for (const balance of ['', null, undefined, true, []]) {
    assert.equal(
      rules.parentStateProblem(requirement, { patient: 'p1' }, () => ({ balance })),
      '患者仍有未结余额,不能交付',
    );
  }
});

test('requireParentState 比较形态:关系空/父记录找不到照旧放行', () => {
  const requirement = rules.parentStateRequirementsOf(plan([SETTLED_PATIENT]))[0];
  // 收窄只发生在「确实指到了一条父记录」时,否则部分更新与导入会整批失败。
  for (const row of [{}, { patient: null }, { patient: '' }]) {
    assert.equal(rules.parentStateProblem(requirement, row, () => ({ balance: 250 })), null);
  }
  assert.equal(rules.parentStateProblem(requirement, { patient: 'p9' }, () => null), null);
});

test('requireParentState:比较形态不必写 values,而拼错的运算符不编译', () => {
  assert.equal(rules.parentStateRequirementsOf(plan([SETTLED_PATIENT])).length, 1);
  // 编译不出来比编译成一道永远拒的门好:后者是没人能从外面调试的生命周期死胡同。
  assert.deepEqual(
    rules.parentStateRequirementsOf(plan([
      rule('a', 'Delivery', { requireParentState: { via: 'patient', field: 'balance', operator: 'lte', value: 0 } }),
      rule('b', 'Delivery', { requireParentState: { via: 'patient', field: 'balance', operator: '<=' } }),
    ])),
    [],
  );
});

test('requireParentState 比较形态:没写 message 时的默认句子带上运算符', () => {
  const [requirement] = rules.parentStateRequirementsOf(plan([
    rule('c', 'Delivery', { requireParentState: { via: 'patient', field: 'balance', operator: '<=', value: 0 } }),
  ]));
  assert.equal(requirement.message, 'patient.balance must be <= 0');
});

const FROZEN_ORDER = rule('frozen-order', 'Order', {
  freezeAfter: { states: ['已结账'], fields: ['total', 'snapshot'] },
  message: '已结账订单的金额与快照不可修改',
});

test('freezeAfter:结账之后改金额被拒,改别的列放行', () => {
  const constraint = rules.freezeConstraintsOf(plan([FROZEN_ORDER]))[0];
  const previous = { status: '已结账', total: 128, snapshot: 'a', note: '' };
  assert.equal(
    rules.freezeProblem(constraint, 'status', previous, { ...previous, total: 1 }),
    '已结账订单的金额与快照不可修改',
  );
  assert.equal(rules.freezeProblem(constraint, 'status', previous, { ...previous, note: '打包' }), null);
  // 同一个值再写一遍不是「改」—— 表单每次都把整行送回来,把那判成修改会让已结账订单一次都存不了。
  assert.equal(rules.freezeProblem(constraint, 'status', previous, { ...previous, total: '128' }), null);
});

test('freezeAfter:没进冻结状态、以及 create,一句话都不说', () => {
  const constraint = rules.freezeConstraintsOf(plan([FROZEN_ORDER]))[0];
  const open = { status: '进行中', total: 128 };
  assert.equal(rules.freezeProblem(constraint, 'status', open, { ...open, total: 1 }), null);
  assert.equal(rules.freezeProblem(constraint, 'status', null, { status: '已结账', total: 1 }), null);
  // 读不到状态列就不冻。一个没有生命周期的实体上写 freezeAfter 是笔误,而静默拒绝每一次更新
  // 是这个笔误最坏的一种表现。
  assert.equal(rules.freezeProblem(constraint, undefined, { total: 128 }, { total: 1 }), null);
});

test('freezeAfter:判的是写之前那一行的状态,不是合并之后的', () => {
  // 结账那一次写入本身就是「把状态推到已结账,同时把金额定死」。读合并之后的行会让这条规则
  // 拒掉它自己要保护的那一次落账。
  const constraint = rules.freezeConstraintsOf(plan([FROZEN_ORDER]))[0];
  const previous = { status: '进行中', total: 0 };
  assert.equal(rules.freezeProblem(constraint, 'status', previous, { status: '已结账', total: 128 }), null);
});

const NO_DOUBLE_SHIFT = rule('no-double-shift', 'Shift', {
  noOverlap: {
    subject: 'employee',
    start: 'startsAt',
    end: 'endsAt',
    when: { field: 'status', values: ['已发布'] },
  },
  message: '同一员工的已发布班次不能重叠',
});

const shift = (over, from, to, status = '已发布') =>
  ({ id: over + from, employee: over, startsAt: from, endsAt: to, status });

test('noOverlap:同一员工的已发布班次相交被拒,首尾相接放行', () => {
  const constraint = rules.overlapConstraintsOf(plan([NO_DOUBLE_SHIFT]))[0];
  const rows = [shift('何思远', '2026-09-10T08:00:00.000Z', '2026-09-10T16:00:00.000Z')];
  assert.equal(
    rules.overlapConflict(constraint, shift('何思远', '2026-09-10T12:00:00.000Z', '2026-09-10T20:00:00.000Z'), rows),
    '同一员工的已发布班次不能重叠',
  );
  // 左闭右开:上一段的结束时刻等于下一段的开始时刻不算相交。排班、会议室、床位共同的读法。
  assert.equal(
    rules.overlapConflict(constraint, shift('何思远', '2026-09-10T16:00:00.000Z', '2026-09-11T00:00:00.000Z'), rows),
    null,
  );
  // 别的员工同一时段:不是冲突。
  assert.equal(
    rules.overlapConflict(constraint, shift('王浩然', '2026-09-10T12:00:00.000Z', '2026-09-10T20:00:00.000Z'), rows),
    null,
  );
});

test('noOverlap:when 对两边都要成立', () => {
  const constraint = rules.overlapConstraintsOf(plan([NO_DOUBLE_SHIFT]))[0];
  const published = [shift('何思远', '2026-09-10T08:00:00.000Z', '2026-09-10T16:00:00.000Z')];
  const draft = [shift('何思远', '2026-09-10T08:00:00.000Z', '2026-09-10T16:00:00.000Z', '草稿')];
  const incoming = shift('何思远', '2026-09-10T12:00:00.000Z', '2026-09-10T20:00:00.000Z');
  assert.equal(rules.overlapConflict(constraint, incoming, draft), null, '草稿不占位');
  assert.equal(
    rules.overlapConflict(constraint, { ...incoming, status: '草稿' }, published),
    null,
    '还没发布的这一张不该被自己将来的状态提前拒掉',
  );
  assert.equal(rules.overlapConflict(constraint, incoming, published), '同一员工的已发布班次不能重叠');
});

test('noOverlap:更新时排除自己,取不出时间段就放行', () => {
  const constraint = rules.overlapConstraintsOf(plan([NO_DOUBLE_SHIFT]))[0];
  const rows = [{ ...shift('何思远', '2026-09-10T08:00:00.000Z', '2026-09-10T16:00:00.000Z'), id: 'sh1' }];
  // 把班次往后挪十分钟不该撞上挪之前的它。
  assert.equal(
    rules.overlapConflict(constraint, { ...rows[0], startsAt: '2026-09-10T08:10:00.000Z' }, rows, 'sh1'),
    null,
  );
  for (const broken of [
    { employee: '何思远', startsAt: '2026-09-10T12:00:00.000Z' },
    { employee: '何思远', startsAt: '不是日期', endsAt: '2026-09-10T20:00:00.000Z', status: '已发布' },
    // 结束早于开始:那是 `effect.refuse` 的地盘,不是这一族的。
    { employee: '何思远', startsAt: '2026-09-10T20:00:00.000Z', endsAt: '2026-09-10T12:00:00.000Z', status: '已发布' },
  ]) {
    assert.equal(rules.overlapConflict(constraint, broken, rows), null, JSON.stringify(broken));
  }
});

// ---------------------------------------------------------------------------------------
// 适配器那一半 —— 真的 create / update,真的 400 / 409。

process.env.VITEST = '1';
process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'forge-declarative-rules-'));
register('./adapter-resolver.mjs', import.meta.url);

const text = name => ({ name, label: name, sourceType: 'text', logicalType: 'string', nullable: true });
const { domainPlan } = await import(pathToFileURL(path.join(DOMAIN, 'plan.ts')).href);
domainPlan.entities.push(
  {
    name: 'DrStore',
    label: 'Store',
    primaryField: 'name',
    stateField: 'status',
    fields: [
      { ...text('name'), nullable: false },
      { name: 'status', label: 'status', sourceType: 'status', logicalType: 'enum', nullable: false, options: ['营业中', '停业'] },
    ],
  },
  {
    name: 'DrOrder',
    label: 'Order',
    primaryField: 'code',
    stateField: 'status',
    fields: [
      { ...text('code'), nullable: false },
      { name: 'store', label: 'store', sourceType: 'relation', logicalType: 'relation', nullable: true, relation: 'DrStore' },
      { name: 'total', label: 'total', sourceType: 'number', logicalType: 'number', nullable: true },
      text('note'),
      { name: 'status', label: 'status', sourceType: 'status', logicalType: 'enum', nullable: false, options: ['进行中', '已结账'] },
    ],
  },
  {
    // `onAdvance: true` 的那一族要一个自己的实体:同一份数据、同一次推进,差别只在规则里
    // 那一个键,所以两条规则不能挂在同一个实体上。
    name: 'DrAdvance',
    label: 'Dispatch',
    primaryField: 'code',
    stateField: 'status',
    fields: [
      { ...text('code'), nullable: false },
      { name: 'store', label: 'store', sourceType: 'relation', logicalType: 'relation', nullable: true, relation: 'DrStore' },
      { name: 'status', label: 'status', sourceType: 'status', logicalType: 'enum', nullable: false, options: ['进行中', '已发出'] },
    ],
  },
  {
    name: 'DrShift',
    label: 'Shift',
    primaryField: 'code',
    fields: [
      { ...text('code'), nullable: false },
      text('employee'),
      { name: 'startsAt', label: 'startsAt', sourceType: 'datetime', logicalType: 'datetime', nullable: true },
      { name: 'endsAt', label: 'endsAt', sourceType: 'datetime', logicalType: 'datetime', nullable: true },
      { name: 'status', label: 'status', sourceType: 'status', logicalType: 'enum', nullable: false, options: ['草稿', '已发布'] },
    ],
  },
);
domainPlan.policies.push(
  { kind: 'role', id: 'drboss', definition: { label: 'boss', access: '*' } },
  rule('dr-open-store', 'DrOrder', {
    requireParentState: { via: 'store', field: 'status', values: ['营业中'] },
    message: '门店未在营业,不能开台',
  }),
  rule('dr-advance-store', 'DrAdvance', {
    requireParentState: { via: 'store', field: 'status', values: ['营业中'], onAdvance: true },
    message: '仓库未在营业,不能确认发出',
  }),
  rule('dr-frozen-order', 'DrOrder', {
    freezeAfter: { states: ['已结账'], fields: ['total'] },
    message: '已结账订单的金额不可修改',
  }),
  rule('dr-no-double-shift', 'DrShift', {
    noOverlap: {
      subject: 'employee',
      start: 'startsAt',
      end: 'endsAt',
      when: { field: 'status', values: ['已发布'] },
    },
    message: '同一员工的已发布班次不能重叠',
  }),
);
const { domainRepository: repo } = await import(pathToFileURL(path.join(DOMAIN, 'repository.ts')).href);
const boss = { id: 'dr-boss', role: 'drboss' };

const open = repo.create('DrStore', { name: '朝阳店', status: '营业中' }, boss);
const closed = repo.create('DrStore', { name: '望京店', status: '停业' }, boss);

test('适配器:停业门店开不了台,营业门店开得了', () => {
  assert.throws(
    () => repo.create('DrOrder', { code: 'A-1', store: closed.id, status: '进行中' }, boss),
    /门店未在营业,不能开台/u,
  );
  const order = repo.create('DrOrder', { code: 'A-2', store: open.id, status: '进行中' }, boss);
  assert.equal(order.code, 'A-2');
});

test('适配器:已结账订单改金额被拒,进行中的改得动', () => {
  const running = repo.create('DrOrder', { code: 'B-1', store: open.id, total: 100, status: '进行中' }, boss);
  const edited = repo.update('DrOrder', running.id, { total: 120 }, running.version, boss);
  assert.equal(edited.total, 120);
  // 结账那一次写入本身要过 —— 冻的是结账之后的编辑,不是结账本身。
  const settled = repo.update('DrOrder', running.id, { status: '已结账', total: 128 }, edited.version, boss);
  assert.equal(settled.total, 128);
  assert.throws(
    () => repo.update('DrOrder', settled.id, { total: 1 }, settled.version, boss),
    /已结账订单的金额不可修改/u,
  );
  // 冻的是那几列,不是整条记录。
  const noted = repo.update('DrOrder', settled.id, { note: '发票已开' }, settled.version, boss);
  assert.equal(noted.note, '发票已开');
});

test('适配器:同一员工的已发布班次重叠被拒,草稿与相接的班次放行', () => {
  repo.create('DrShift', {
    code: 'S-1', employee: '何思远', status: '已发布',
    startsAt: '2026-09-10T08:00:00.000Z', endsAt: '2026-09-10T16:00:00.000Z',
  }, boss);
  assert.throws(
    () => repo.create('DrShift', {
      code: 'S-2', employee: '何思远', status: '已发布',
      startsAt: '2026-09-10T12:00:00.000Z', endsAt: '2026-09-10T20:00:00.000Z',
    }, boss),
    /同一员工的已发布班次不能重叠/u,
  );
  const draft = repo.create('DrShift', {
    code: 'S-3', employee: '何思远', status: '草稿',
    startsAt: '2026-09-10T12:00:00.000Z', endsAt: '2026-09-10T20:00:00.000Z',
  }, boss);
  assert.equal(draft.code, 'S-3');
  const next = repo.create('DrShift', {
    code: 'S-4', employee: '何思远', status: '已发布',
    startsAt: '2026-09-10T16:00:00.000Z', endsAt: '2026-09-11T00:00:00.000Z',
  }, boss);
  assert.equal(next.code, 'S-4');
  // 那张草稿一旦发布就撞上 S-1 —— 拒绝发生在更新这一侧,不只在创建那一侧。
  assert.throws(
    () => repo.update('DrShift', draft.id, { status: '已发布' }, draft.version, boss),
    /同一员工的已发布班次不能重叠/u,
  );
});

test('适配器:父记录状态只在 create 与状态推进时问,普通编辑不问', () => {
  const store = repo.create('DrStore', { name: '三里屯店', status: '营业中' }, boss);
  const order = repo.create('DrOrder', { code: 'C-1', store: store.id, total: 60, status: '进行中' }, boss);
  repo.update('DrStore', store.id, { status: '停业' }, store.version, boss);
  // 门店停业之后,这张已经存在的单子还改得动 —— 「停业时不能开台」说的是开台,不是
  // 「停业期间这张台的备注也不许改」。
  const noted = repo.update('DrOrder', order.id, { note: '客人加了一份' }, order.version, boss);
  assert.equal(noted.note, '客人加了一份');
  // **推进到后继状态也不问** —— 默认只在 create 那一次问。
  //
  // 这是被一份 PRD 判出来的默认值:「门店临时停业:禁止新开台,允许处理已存在的未结事项」。
  // 「已结账」正是订单生命周期里的后继状态,所以推进时也问,等于把停业前那些单子锁死在
  // 进行中 —— 恰好是这条业务规则明说要放行的那一半。守卫说的是「开台」。
  const settled = repo.update('DrOrder', order.id, { status: '已结账' }, noted.version, boss);
  assert.equal(settled.status, '已结账');
});

test('适配器:写了 onAdvance 的规则,推进时才会再问一次父记录', () => {
  const store = repo.create('DrStore', { name: '望京店', status: '营业中' }, boss);
  const order = repo.create('DrAdvance', { code: 'A-1', store: store.id, status: '进行中' }, boss);
  repo.update('DrStore', store.id, { status: '停业' }, store.version, boss);
  // 同一份数据、同一次推进,差别只在规则里那一个键。
  assert.throws(
    () => repo.update('DrAdvance', order.id, { status: '已发出' }, order.version, boss),
    /仓库未在营业,不能确认发出/u,
  );
});

// ---------------------------------------------------------------------------------------
// derive 那一半:一条指着不存在的列的规则,在作者还握着载荷的时候被说出来。

const { predictableRefusals } = await import('../scripts/derive-domain.mjs');

const SHOP = {
  entities: [
    { name: 'Store', fields: [{ name: 'name', type: 'text' }, { name: 'status', type: 'status' }] },
    {
      name: 'Order',
      fields: [
        { name: 'code', type: 'text' },
        { name: 'store', type: 'relation', relationEntity: 'Store' },
        { name: 'total', type: 'number' },
        { name: 'status', type: 'status' },
      ],
    },
  ],
};
const refusalsFor = validation => predictableRefusals({ ...SHOP, rules: { validation } });
const danglingIn = validation => refusalsFor(validation).blocks
  .find(block => block.rule === 'validation-rule-names-unknown-column');

test('derive:三种新形状写对了,既不报散文也不报未知列,而且进回执', () => {
  const result = refusalsFor({
    'open-store': {
      type: 'validation', entity: 'Order',
      effect: {
        requireParentState: { via: 'store', field: 'status', values: ['营业中'] },
        message: '门店未在营业,不能开台',
      },
    },
    'frozen-order': {
      type: 'validation', entity: 'Order',
      effect: { freezeAfter: { states: ['已结账'], fields: ['total'] }, message: '不可改' },
    },
  });
  assert.equal(result.blocks.find(block => block.rule === 'validation-rule-is-prose'), undefined);
  assert.equal(result.blocks.find(block => block.rule === 'validation-rule-names-unknown-column'), undefined);
  assert.deepEqual(result.enforcedValidations, [
    { id: 'open-store', entity: 'Order', effect: ['requireParentState'] },
    { id: 'frozen-order', entity: 'Order', effect: ['freezeAfter'] },
  ]);
});

test('derive:拼错的列名与不是关系的 via,都被点名', () => {
  const block = danglingIn({
    'wrong-column': {
      type: 'validation', entity: 'Order',
      effect: { freezeAfter: { states: ['已结账'], fields: ['montoTotal'] } },
    },
    'wrong-parent-column': {
      type: 'validation', entity: 'Order',
      effect: { requireParentState: { via: 'store', field: 'abierto', values: ['sí'] } },
    },
    'via-is-not-a-relation': {
      type: 'validation', entity: 'Order',
      effect: { requireParentState: { via: 'code', field: 'status', values: ['营业中'] } },
    },
  });
  assert.ok(block, '三条都指着契约里没有的东西');
  assert.equal(block.rules.length, 3);
  assert.match(block.rules[0], /freezeAfter\.fields: montoTotal/u);
  assert.match(block.rules[1], /requireParentState\.field: Store\.abierto/u);
  assert.match(block.rules[2], /requireParentState\.via: code/u);
});

test('derive:同一处判据也接住了 unique / total / noOverlap 与 refuse 的列名', () => {
  // 这一族到这条判据出现之前一处校验都没有:每个编译器对读不懂的形状都是静默 `continue`,
  // 于是一个拼错的列名让整条规则消失,而声明、编译、brief 三处都看不出来。
  const block = danglingIn({
    dup: { type: 'validation', entity: 'Order', effect: { unique: ['code', 'mesa'] } },
    cap: {
      type: 'validation', entity: 'Order',
      effect: { total: { via: 'store', field: 'importe' }, refuse: '> parent.limit' },
    },
    slot: {
      type: 'validation', entity: 'Order',
      effect: { noOverlap: { subject: 'store', start: 'desde', end: 'hasta' } },
    },
    ceiling: {
      type: 'validation', entity: 'Order',
      effect: { refuse: 'record.total > record.limite' },
    },
  });
  assert.ok(block);
  assert.deepEqual(block.rules.map(line => line.split(' → ')[1]), [
    'unique: mesa',
    'total.field: importe',
    'noOverlap.start: desde、noOverlap.end: hasta',
    'refuse: limite',
  ]);
});
