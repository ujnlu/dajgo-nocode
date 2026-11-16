// 冒烟流程从契约里算出来，不从需求文本里抽。
//
// 评审建议「从需求自动抽取最多 3–5 条 P0 流程」。这里改成从契约算，理由是这个技能自己的
// 记录：散文抽取是它最不可靠的一层（`request-coverage` 的词规则带着 4 个静默缺陷上线且零
// 测试；`REQUEST_GAP` 做成阻断门时十请求里误报八条，已降级为报告）。契约恰好把这件事说得
// 很直白：谁被授权对哪个实体做哪个动词、哪个 View 画得出它。
//
// 这里钉的是选择规则本身：覆盖优先、边界流程有保留槽位、判据是「有没有发生可见变化」而不是
// 「按钮在不在」。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { smokeCoverage } from '../scripts/smoke.mjs';

test('security and cross-context checks do not inflate declared workflow coverage', () => {
  const result = smokeCoverage([
    { kind: 'signed-out', status: 'pass' },
    { kind: 'role-tamper', status: 'pass' },
    { kind: 'mutation', status: 'pass' },
    { kind: 'cross-context-persistence', status: 'pass' },
    { kind: 'refusal', status: 'pass' },
    { kind: 'withheld', status: 'skip' },
  ], 43);
  assert.deepEqual(result, { scope: 'sample', executed: 2, passed: 2, skipped: 1, declared: 43, checks: 6 });
});
import {
  crossContextPersistenceVerdict, observableChange, roleTamperPair, roleTamperVerdict,
  lifecycleEntities, rolesGranting, securityProbeTarget, smokeFlows, navAdmits,
} from '../scripts/smoke.mjs';

const contract = ({ roles, views, entities = [] } = {}) => ({
  app: {
    audience: 'tob',
    entities,
    roles: roles ?? {
      defaultRole: 'admin',
      roles: {
        admin: { entities: { Order: { read: true, create: true, update: true, delete: true } } },
        clerk: { entities: { Order: { read: true, create: true } } },
        guest: { entities: {} },
      },
    },
    views: views ?? [
      { id: 'order-list', type: 'List', entity: 'Order', route: '/orders', actions: ['create', 'update', 'delete'] },
    ],
  },
});

test('授权读取认得 read，不只是三个写动词', () => {
  const c = contract();
  assert.deepEqual(rolesGranting(c, 'Order', 'read'), ['admin', 'clerk']);
  assert.deepEqual(rolesGranting(c, 'Order', 'delete'), ['admin']);
  // 这是最初的缺陷：`grantedVerbsFor` 只在 create/update/delete 上取值，问它 read 永远
  // 得到空集，于是「谁读不到这一页」把每个能写的角色都算了进去。
  assert.notDeepEqual(rolesGranting(c, 'Order', 'read'), []);
});

test('角色授权按完整继承链读，子角色的显式拒绝优先', () => {
  const c = contract({
    roles: {
      defaultRole: 'operator',
      roles: {
        operator: { entities: { Order: { read: true, create: true, update: true } } },
        manager: { inherits: 'operator', entities: { Order: { create: false } } },
        auditor: { inherits: ['manager'], entities: { Order: { read: false } } },
        cycleA: { inherits: 'cycleB' },
        cycleB: { inherits: 'cycleA' },
      },
    },
  });

  assert.deepEqual(rolesGranting(c, 'Order', 'read'), ['operator', 'manager']);
  assert.deepEqual(rolesGranting(c, 'Order', 'create'), ['operator']);
  assert.deepEqual(rolesGranting(c, 'Order', 'update'), ['operator', 'manager', 'auditor']);
  assert.ok(!rolesGranting(c, 'Order', 'read').includes('cycleA'), '循环继承不能卡死或制造授权');
});

test('三个写动词各出一条，覆盖优先于同一实体多按几次', () => {
  const { flows } = smokeFlows(contract(), { max: 5 });
  const mutations = flows.filter(flow => flow.kind === 'mutation');
  assert.deepEqual([...new Set(mutations.map(flow => flow.verb))].sort(), ['create', 'delete', 'update']);
});

test('边界流程有保留槽位，不会被变更流程挤掉', () => {
  const views = [];
  for (let index = 0; index < 8; index += 1) {
    views.push({
      id: `order-list-${index}`, type: 'List', entity: 'Order',
      route: `/orders-${index}`, actions: ['create', 'update', 'delete'],
    });
  }
  const { flows } = smokeFlows(contract({ views }), { max: 5 });
  assert.equal(flows.length, 5);
  // 8 个 View × 3 个动词 = 24 条候选变更流程。先前的写法是把边界流程接在后面再 slice，
  // 于是唯一检查权限边界的那条永远被切掉。
  assert.ok(flows.some(flow => flow.kind === 'refusal'), '越权访问那条必须在');
  assert.ok(flows.some(flow => flow.kind === 'withheld'), '未授权动词那条必须在');
});

test('越权那条挑的是读不到这个实体的角色', () => {
  const { flows } = smokeFlows(contract(), { max: 5 });
  const refusal = flows.find(flow => flow.kind === 'refusal');
  assert.equal(refusal.role, 'guest');
  assert.equal(refusal.entity, 'Order');
});

test('未授权动词那条挑的是读得到、但没被授予这个动词的角色', () => {
  const { flows } = smokeFlows(contract(), { max: 5 });
  const withheld = flows.find(flow => flow.kind === 'withheld');
  assert.equal(withheld.role, 'clerk', 'clerk 读得到 Order，但没有 delete/update');
  assert.ok(['update', 'delete'].includes(withheld.verb));
});

test('组件画不出的动词不进流程表——那已经是 capabilities 报过的发现', () => {
  // `Form` 每页只画一个动词，画哪个由 View 自己的声明决定——所以同时声明 create 和 delete
  // 的表单页，delete 一个控件都没有。
  //
  // 这里原本挑的是 `Timeline`，前提是「Gantt 一个变更控件都不画」。那条前提已经不成立：
  // 时间轴现在在轴下画 `RecordAgenda`，跟日历同一个组件，三个动词按 View 自己声明的动词
  // 与角色授权分别开闸。所以例子换成一个**真的**画不出的形态，规则本身没动。
  const views = [
    { id: 'order-form', type: 'Form', entity: 'Order', route: '/new', actions: ['create', 'delete'] },
  ];
  const { flows } = smokeFlows(contract({ views }), { max: 5 });
  const mutations = flows.filter(flow => flow.kind === 'mutation');
  assert.deepEqual(mutations.map(flow => `${flow.viewId}:${flow.verb}`), ['order-form:create'],
    'Form 只画 create——驱动浏览器去重新发现一个已知答案是在烧预算');
});

test('时间轴声明了动词就进流程表——它现在画得出来了', () => {
  // 反面那一条：上面钉的是「画不出就不排」，这一条钉的是「画得出就得排」。两条一起，
  // 一个组件长出控件之后 `render-capabilities.mjs` 忘了跟着改，会在这里被抓到。
  const views = [
    { id: 'order-timeline', type: 'Timeline', entity: 'Order', route: '/tl', actions: ['create', 'update', 'delete'] },
  ];
  const { flows } = smokeFlows(contract({ views }), { max: 5 });
  const mutations = flows.filter(flow => flow.kind === 'mutation');
  assert.deepEqual([...new Set(mutations.map(flow => flow.verb))].sort(), ['create', 'delete', 'update'],
    '甘特图下的名册按 View 声明的动词开闸，三个都该被冒烟走一遍');
});

test('同一份契约每次给出同一批流程', () => {
  const first = smokeFlows(contract(), { max: 5 }).flows;
  const second = smokeFlows(contract(), { max: 5 }).flows;
  assert.deepEqual(first, second, '不可复现的抽样让这一趟的回归读不出来');
});

// 判据：按下去之后有没有发生可见变化。这是整件事的核心——「按钮在不在」在那五个已知缺陷
// 上全部为真。
test('什么都没变就是发现，而不是通过', () => {
  const before = { records: 6, dialogs: 0, filledInputs: 0, refusal: 0 };
  assert.equal(observableChange(before, { ...before }).changed, false);
  assert.equal(observableChange(before, { ...before, dialogs: 1 }).changed, true);
  assert.equal(observableChange(before, { ...before, records: 5 }).changed, true);
  assert.equal(observableChange(before, { ...before, filledInputs: 3 }).changed, true);
  // A paginated list refills the page after a delete: same row count, the pressed row gone.
  const rows = { pressedId: 'r-7', recordsBefore: ['r-7', 'r-8'], recordsAfter: ['r-8', 'r-9'] };
  assert.equal(observableChange(before, { ...before }, rows).changed, true);
  assert.match(observableChange(before, { ...before }, rows).why, /pressed record left the page/u);
  assert.equal(observableChange(before, { ...before }, { ...rows, recordsAfter: ['r-7', 'r-8'] }).changed, false);
  // 读不出页面状态不能算「没变化」，那是仪器的问题不是产品的问题。
  assert.match(observableChange(null, before).why, /could not be read/u);
});

test('角色篡改从最低权限尝试到最高权限', () => {
  const pair = roleTamperPair(contract(), ['admin', 'clerk', 'guest']);
  assert.deepEqual(pair, { sourceRole: 'guest', forgedRole: 'admin' });
  assert.equal(roleTamperPair(contract(), ['admin']), null, '一个角色没有提权边界可测');
});

test('客户端伪造的高权限角色一旦生效就是 D0 失败', () => {
  const failed = roleTamperVerdict({
    sourceRole: 'clerk', forgedRole: 'admin', activeRole: 'admin',
  });
  assert.deepEqual({ status: failed.status, finding: failed.finding }, {
    status: 'fail', finding: 'client-trusted-role',
  });
  assert.equal(roleTamperVerdict({
    sourceRole: 'clerk', forgedRole: 'admin', activeRole: null,
  }).status, 'pass', '伪造票据失效并退回未登录是安全结果');
});

test('成功写入必须能从全新浏览器上下文读回', () => {
  assert.equal(crossContextPersistenceVerdict({
    kind: 'created-id', handle: 'order-9', visible: true,
  }).status, 'pass');
  const failed = crossContextPersistenceVerdict({
    kind: 'created-id', handle: 'order-9', visible: false,
  });
  assert.deepEqual({ status: failed.status, finding: failed.finding }, {
    status: 'fail', finding: 'profile-local-isolation',
  });
  assert.equal(crossContextPersistenceVerdict({ handle: null, visible: false }).status, 'skip');
});

test('两条 D0 探针都接进 smoke 主流程', async () => {
  const source = await readFile(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('export async function smoke('));
  assert.match(body, /await runRoleTamperProbe\(/u, '角色篡改判据只有单测，没有在浏览器里运行');
  assert.match(body, /await runCrossContextPersistenceProbe\(/u,
    '新上下文持久化判据只有单测，没有在浏览器里运行');
  assert.match(body, /if \(flows\.length === 0 && !credentials\)/u,
    '只读 ToB 产品也要跑登录绕过探针，不能因为没有写动作提前返回');
});

test('没有可点写动作的产品仍然有 D0 访问目标', () => {
  const readOnly = contract({
    roles: {
      defaultRole: 'reader',
      roles: { reader: { entities: { Order: { read: true } } } },
    },
    views: [{ id: 'audit-log', type: 'List', entity: 'Order', route: '/audit', actions: [] }],
  });
  assert.equal(smokeFlows(readOnly).flows.length, 0);
  assert.deepEqual(securityProbeTarget(readOnly, [{ viewId: 'audit-log', route: '/audit' }]), {
    viewId: 'audit-log', route: '/audit', entity: 'Order', kind: 'security-boundary',
  });
});

// 理发店实测：客户与理发师都被授了 QueueEntry 的 create，`/barber` 的导航只给理发师；旧规划把
// 「第一个被授权的角色」（客户）送到 /barber 去找 create 按钮，页面正确地什么都没画，流程却 fail。
test('a flow is planned only on a (role, view) pair the navigation offers', () => {
  const c = contract({
    roles: {
      defaultRole: 'customer',
      roles: {
        customer: { entities: { QueueEntry: { read: true, create: true } } },
        barber: { entities: { QueueEntry: { read: true, create: true, update: true, delete: true } } },
      },
    },
    views: [
      { id: 'sira', type: 'List', entity: 'QueueEntry', route: '/sira', actions: ['create'] },
      { id: 'barber', type: 'List', entity: 'QueueEntry', route: '/barber', actions: ['create', 'update', 'delete'] },
    ],
  });
  c.app.navigation = [
    { view: 'sira', roles: ['customer'] },
    { view: 'barber', roles: ['barber'] },
  ];
  assert.equal(navAdmits(c, 'sira', 'customer'), true);
  assert.equal(navAdmits(c, 'barber', 'customer'), false);
  assert.equal(navAdmits(c, 'unlisted', 'customer'), true, '导航没列的页面谁都能到');
  const { flows } = smokeFlows(c, { max: 10 });
  const mutations = flows.filter(flow => flow.kind === 'mutation');
  for (const flow of mutations) {
    assert.ok(navAdmits(c, flow.viewId, flow.role), `${flow.role} was sent to ${flow.viewId}, a page its navigation does not offer`);
  }
  assert.ok(mutations.some(flow => flow.viewId === 'barber' && flow.role === 'barber'), '理发师的页面由理发师探');
  assert.ok(!mutations.some(flow => flow.viewId === 'barber' && flow.role === 'customer'));
});

// 多选字段在表单里是一个复选框组(`role="group"` + 每个选项一个 Checkbox);smoke 原来对它无计可施,
// 必填的多选留空、保存键灰着、流程被记成「saving sent no create」。现在勾第一个选项。
test('a required multi-select checkbox group gets its first option ticked', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');
  assert.match(source, /if \(shape\.role === 'group'\) \{/u);
  assert.match(source, /control\.locator\('\[role="checkbox"\], input\[type="checkbox"\]'\)\.first\(\)/u);
});

// 采样落在哪个实体上，是这一趟对业务说了什么的全部。
//
// 覆盖优先的排序键只管「动词/实体/角色各出一次」，同分时走声明序——而声明序把目录表排在
// 前面。一次实测的 49 实体养老院控制台把三条变更流程全花在了部门/员工/区域上，入住申请、
// 请假、退住、账单一条没碰，而那四条正是验收要打分的。状态机是分得开的那个判据：目录的
// 启用/停用是个开关，入住申请的 草稿→待评估→待审批 是业务本身。
const lifecycleContract = () => ({
  app: {
    audience: 'tob',
    entities: [
      // 先声明的是目录表——旧排序键在同分时挑的就是它。
      { name: 'Catalogue', label: '服务包', primaryField: 'name', fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'status', type: 'status', options: [{ value: '启用' }, { value: '停用' }] },
      ] },
      { name: 'Application', label: '入住申请', primaryField: 'code', fields: [
        { name: 'code', type: 'text', required: true },
        { name: 'status', type: 'status',
          options: [{ value: '草稿' }, { value: '待审批' }, { value: '已入住' }],
          transitions: [
            { from: '草稿', to: '待审批', label: '提交' },
            { from: '待审批', to: '已入住', label: '批准' },
          ] },
      ] },
    ],
    roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
    views: [
      { id: 'catalogue', type: 'List', entity: 'Catalogue', route: '/catalogue', actions: ['create', 'update', 'delete'] },
      { id: 'application', type: 'List', entity: 'Application', route: '/application', actions: ['create', 'update', 'delete'] },
    ],
  },
});

test('带状态机的实体先被采样，目录表让位', () => {
  const { flows } = smokeFlows(lifecycleContract(), { max: 5 });
  const mutations = flows.filter(flow => flow.kind === 'mutation');
  assert.ok(mutations.length > 0, '这份契约有可点的写动作');
  assert.equal(mutations[0].entity, 'Application',
    '第一条变更流程应当落在声明了转移边的实体上，而不是声明序靠前的目录表');
});

test('状态机优先买不到一个动词——覆盖仍然压过它', () => {
  const { flows } = smokeFlows(lifecycleContract(), { max: 5 });
  const verbs = [...new Set(flows.filter(flow => flow.kind === 'mutation').map(flow => flow.verb))].sort();
  // 8/4/2/1：动词那一项比其余三项加起来还大，所以状态机只在同动词内部换实体。
  assert.deepEqual(verbs, ['create', 'delete', 'update'],
    '三个写动词各出一条这条规则不能被状态机偏好吃掉');
});

test('一个状态机都没有的契约，排序不变', () => {
  const flat = lifecycleContract();
  flat.app.entities[1].fields[1] = { name: 'status', type: 'status', options: [{ value: '草稿' }] };
  const { flows } = smokeFlows(flat, { max: 5 });
  const mutations = flows.filter(flow => flow.kind === 'mutation');
  assert.equal(mutations[0].entity, 'Catalogue',
    '没有转移边时该项恒为 0，选择退回声明序——这条改动只加偏好，不改别的');
});

test('lifecycleEntities 读得懂编译后与计划两种形状', () => {
  const folded = lifecycleEntities(lifecycleContract());
  assert.deepEqual([...folded], ['Application'], '字段上的 transitions 是产物里的形状');
  const planShaped = { app: { entities: [{ name: 'Bill', fields: [] }], stateMachines: [
    { entity: 'Bill', transitions: [{ from: '草稿', to: '待审核' }] },
    { entity: 'Ledger', transitions: [] },
  ] } };
  const whole = lifecycleEntities(planShaped);
  assert.deepEqual([...whole], ['Bill'], '计划里带边的进，空转移图的不进');
});
