// 导航 `roles` 与角色实体授权的分歧，以及它刻意不报的那些。
//
// 两条真实校准臂钉在这里：一个 62 条导航的产物默认角色只走得到 23 条（必须 fail），
// 和 24 个 shipped pack 脚手架里唯一会命中的那两种形状（必须 pass）。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { scratchDir } from './paths.mjs';
import {
  BLOCKED_SHARE, NAVIGATION_FLOOR, navigationAccess, navigationAccessGate, visibilityGrants,
} from '../scripts/navigation-access.mjs';

const full = { read: true, create: true, update: true, delete: true };
const readOnly = { read: true, create: false, update: false, delete: false };
const submitOnly = { read: false, create: true, update: false, delete: false };

function contractOf(views, roles, navigation, defaultRole) {
  return { defaultRole, roles, views, navigation };
}

test('导航把默认角色挡在它有 read 授权的页面外面', () => {
  const views = ['a', 'b', 'c'].map(id => ({ id, archetype: 'EntityList', entities: ['Order'] }));
  const report = navigationAccess(contractOf(
    views,
    [{ id: 'admin', entityPermissions: { Order: full } }, { id: 'agent', entityPermissions: { Order: full } }],
    [{ view: 'a', roles: ['admin'] }, { view: 'b', roles: ['agent'] }, { view: 'c', roles: ['agent'] }],
    'admin',
  ));
  assert.equal(report.default.reach, 1);
  assert.deepEqual(report.default.blocked, ['b', 'c']);
});

test('提交型角色不算被挡：read:false / create:true 是刻意的', () => {
  // 语料里 38% 的包有这种角色/实体对。按完整动词集判定时它们全是假阳性——24 个包里
  // 11 个命中，收窄到 read 之后是 2 个。
  const report = navigationAccess(contractOf(
    [{ id: 'book', archetype: 'EntityForm', entities: ['Booking'] },
      { id: 'admin-list', archetype: 'EntityList', entities: ['Booking'] }],
    [{ id: 'visitor', entityPermissions: { Booking: submitOnly } }],
    [{ view: 'book', roles: ['visitor'] }, { view: 'admin-list', roles: ['staff'] }],
    'visitor',
  ));
  assert.deepEqual(report.default.blocked, []);
  assert.equal(report.default.reach, 1);
});

test('不指名角色的导航条目谁都能进，可达性回落到实体授权', () => {
  const report = navigationAccess(contractOf(
    [{ id: 'a', archetype: 'EntityList', entities: ['Order'] },
      { id: 'b', archetype: 'EntityList', entities: ['Ledger'] }],
    [{ id: 'clerk', entityPermissions: { Order: readOnly } }],
    [{ view: 'a' }, { view: 'b', roles: [] }],
    'clerk',
  ));
  assert.equal(report.default.reach, 1, 'Ledger 没有授权，条目不限角色也进不去');
  assert.deepEqual(report.default.blocked, [], '读不到的页面被导航略过不算矛盾');
});

test('visibility 规则的显式授予优先于导航条目的 roles', () => {
  const contract = contractOf(
    [{ id: 'audit-log', archetype: 'EntityList', entities: ['AuditLog'] }],
    [{ id: 'admin', entityPermissions: { AuditLog: readOnly } }],
    [{ view: 'audit-log', roles: ['auditor'] }],
    'admin',
  );
  assert.deepEqual(navigationAccess(contract).default.blocked, ['audit-log']);
  assert.deepEqual(navigationAccess(contract, { 'audit-log': ['admin'] }).default.blocked, []);
});

test('不受限角色（access:"*"，没有 entityPermissions）到得了任何页面', () => {
  const report = navigationAccess(contractOf(
    [{ id: 'a', archetype: 'EntityList', entities: ['Order'] }],
    [{ id: 'root', entityPermissions: {} }],
    [{ view: 'a' }],
    'root',
  ));
  assert.equal(report.default.reach, 1);
});

test('行级范围表达式是带条件的授权，不是拒绝', () => {
  const report = navigationAccess(contractOf(
    [{ id: 'mine', archetype: 'EntityList', entities: ['Order'] }],
    [{ id: 'agent', entityPermissions: { Order: { read: 'record.ownerId == user.id' } } }],
    [{ view: 'mine', roles: ['manager'] }],
    'agent',
  ));
  assert.deepEqual(report.default.blocked, ['mine'], '读得到（带过滤）却被导航挡住，仍是矛盾');
});

test('fail 的两个门槛一起校准，语料里的两个形状都不到线', () => {
  // it-incident-operations：15 条导航挡 1 条 —— 量不到线。
  const share = 1 / 15;
  assert.ok(15 >= NAVIGATION_FLOOR && share < BLOCKED_SHARE);
  // 3 条导航的 toc 落地页挡 2 条 —— 比例过线，条数不到线。
  assert.ok(3 < NAVIGATION_FLOOR);
  // 实测产物：62 条导航挡 39 条。
  assert.ok(62 >= NAVIGATION_FLOOR && 39 / 62 >= BLOCKED_SHARE);
});

test('visibilityGrants 只收 effect.visible === true 的规则', () => {
  const grants = visibilityGrants({
    app: {
      rules: {
        visibility: {
          shown: { roles: ['admin'], effect: { view: 'audit-log', visible: true } },
          hidden: { roles: ['clerk'], effect: { view: 'payroll', visible: false } },
          shapeless: { roles: ['admin'] },
        },
      },
    },
  });
  assert.deepEqual(grants, { 'audit-log': ['admin'] });
});


// 门本身，从它真正的入口跑一遍。checker 单独测过还不够：本仓库记过一次「告警分支从未被
// 执行过」——检查函数是对的，包住它的那层第一次触发就抛异常。
async function appWith({ audience, navigation, roles, views, defaultRole }) {
  const root = await scratchDir('navgate-test-');
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  const contract = { defaultRole, roles, views, navigation };
  await writeFile(path.join(root, 'client/src/contract.ts'),
    `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
  await writeFile(path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({ audience, app: { rules: {} } }));
  return root;
}

// 12 条导航，默认角色对每个实体都有 read，导航只把 4 条留给它 —— 8/12 被挡，67%。
// 12 个模块各自一个实体，默认角色全都读得到，导航只给它 4 个 —— 另外 8 个模块它在任何页面上
// 都看不到。这是「需求里写了这些模块，打开找不到」的形状；同一实体换个角色的页面不是（见下）。
function blockedApp(audience) {
  const entity = i => `Module${i}`;
  const read = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [entity(i), { read: true }]));
  return {
    audience,
    defaultRole: 'lead',
    roles: [{ id: 'lead', entityPermissions: read }, { id: 'other', entityPermissions: read }],
    views: Array.from({ length: 12 }, (_, i) => ({ id: `v${i}`, archetype: 'EntityList', entities: [entity(i)] })),
    navigation: Array.from({ length: 12 }, (_, i) => ({ view: `v${i}`, roles: [i < 4 ? 'lead' : 'other'] })),
  };
}

test('同一实体换个角色的页面不算丢掉的模块：客户走得到「我的服务」，洗车工的队列只是别人的视角', async () => {
  // 洗车店实测：客户对 Servicio/Cliente 有 read，走得到自己的两个页面；队列、看板、客户表、
  // 老板面板、报表都 scope 给了洗车工/老板。旧门数出「有权却进不去 5/11」而 fail，两条修法都会
  // 把产品改坏。这些页面画的实体客户已经在别的页面上看得到 —— 是 shadowed，不是 uncovered。
  const readOnlyGrant = { read: true, create: true, update: false, delete: false };
  const root = await appWith({
    audience: 'tob',
    defaultRole: 'cliente',
    roles: [
      { id: 'cliente', entityPermissions: { Servicio: readOnlyGrant, Cliente: readOnlyGrant, Paquete: readOnlyGrant } },
      { id: 'lavador', entityPermissions: { Servicio: readOnlyGrant, Inventario: readOnlyGrant } },
      { id: 'dueno', entityPermissions: {} },
    ],
    views: [
      { id: 'mis-servicios', archetype: 'EntityList', entities: ['Servicio'] },
      { id: 'ticket', archetype: 'EntityDetail', entities: ['Servicio'] },
      { id: 'tarjeta', archetype: 'EntityDetail', entities: ['Cliente'] },
      { id: 'paquetes', archetype: 'EntityList', entities: ['Paquete'] },
      { id: 'cola', archetype: 'EntityList', entities: ['Servicio'] },
      { id: 'tablero', archetype: 'KanbanBoard', entities: ['Servicio'] },
      { id: 'clientes', archetype: 'EntityList', entities: ['Cliente'] },
      { id: 'panel', archetype: 'Dashboard', entities: ['Servicio', 'Cliente', 'Inventario'] },
      { id: 'ingresos', archetype: 'Dashboard', entities: [] },
      { id: 'inventario', archetype: 'EntityList', entities: ['Inventario'] },
    ],
    navigation: [
      { view: 'mis-servicios', roles: ['cliente'] }, { view: 'ticket', roles: ['cliente', 'dueno'] },
      { view: 'tarjeta', roles: ['cliente'] }, { view: 'paquetes', roles: ['cliente', 'lavador', 'dueno'] },
      { view: 'cola', roles: ['lavador', 'dueno'] }, { view: 'tablero', roles: ['dueno'] },
      { view: 'clientes', roles: ['dueno'] }, { view: 'panel', roles: ['dueno'] },
      { view: 'ingresos', roles: ['dueno'] }, { view: 'inventario', roles: ['lavador', 'dueno'] },
    ],
  });
  try {
    const gate = await navigationAccessGate(root);
    assert.equal(gate.status, 'pass', gate.detail);
    assert.match(gate.detail, /别的角色的视角/u, '要把 shadowed 的那几页说出来，不是静悄悄地过');
    assert.match(gate.detail, /cola/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('uncovered 与 shadowed 的划分：读得到的实体没有任何可达页面画它，才是丢掉的模块', () => {
  const report = navigationAccess(contractOf(
    [{ id: 'mine', archetype: 'EntityList', entities: ['Order'] },
      { id: 'board', archetype: 'KanbanBoard', entities: ['Order'] },
      { id: 'ledger', archetype: 'EntityList', entities: ['Ledger'] },
      { id: 'home', archetype: 'Dashboard', entities: [] }],
    [{ id: 'agent', entityPermissions: { Order: readOnly, Ledger: readOnly } }],
    [{ view: 'mine', roles: ['agent'] }, { view: 'board', roles: ['manager'] },
      { view: 'ledger', roles: ['manager'] }, { view: 'home', roles: ['manager'] }],
    'agent',
  ));
  assert.deepEqual(report.default.blocked, ['board', 'ledger', 'home'], 'blocked 仍是全量，报出来');
  assert.deepEqual(report.default.uncovered, ['ledger'], 'Ledger 没有任何可达页面画它');
  assert.deepEqual(report.default.shadowed, ['board', 'home'], 'Order 已在 mine 上画了；home 是 chrome');
});

test('tob：默认角色被挡掉三分之一以上，门 fail 并点名页面', async () => {
  const root = await appWith(blockedApp('tob'));
  try {
    const gate = await navigationAccessGate(root);
    assert.equal(gate.status, 'fail');
    assert.match(gate.detail, /可达 4\/12/u);
    assert.ok(gate.problems.some(line => line.includes('v11')), '被挡的页面要逐个点名');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('toc：同一份合同只报不挡，公开访客看不到后台是对的', async () => {
  const root = await appWith(blockedApp('toc'));
  try {
    const gate = await navigationAccessGate(root);
    assert.equal(gate.status, 'pass');
    assert.match(gate.detail, /只报不挡/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('读不出合同时门是 fail，不是静悄悄的 pass', async () => {
  const root = await scratchDir('navgate-empty-');
  try {
    const gate = await navigationAccessGate(root);
    assert.equal(gate.status, 'fail');
  } finally { await rm(root, { recursive: true, force: true }); }
});

// The gate offered two fixes as equals. A real run took the first one -- widened eight
// client-portal entries with `super` and `staff` -- the gate went green, and the
// acceptance review wrote 「角色导航混乱：SUPER 和 STAFF 同时看到大量客户个人区导航」. The
// gate pushed the product to a worse shape, by its own leading advice.
test('a persona-scoped page is not answered by widening its roles', async () => {
  const { navigationAccessGate } = await import('../scripts/navigation-access.mjs');
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const pathMod = await import('node:path');
  const root = await scratchDir('nav-advice-');
  await mkdir(pathMod.join(root, 'client/src'), { recursive: true });
  const entity = name => ({ name, label: name, primaryField: 'title', fields: [{ name: 'title', label: '标题', type: 'text' }] });
  const view = (id, e) => ({ id, title: id, path: `/${id}`, archetype: 'EntityList', entities: [e], columns: ['title'] });
  const grants = { read: true, create: false, update: false, delete: false };
  const reachable = ['A', 'B', 'C', 'D', 'E'];
  const contract = {
    locale: 'zh-CN',
    defaultRole: 'super',
    entities: ['Routine', 'Progress', 'Message', 'Food', ...reachable].map(entity),
    views: [view('my-training', 'Routine'), view('my-progress', 'Progress'),
      view('ask-coach', 'Message'), view('foods', 'Food'),
      ...reachable.map(name => view(`open-${name.toLowerCase()}`, name))],
    roles: [
      { id: 'super', label: 'SUPER', entityPermissions: Object.fromEntries(['Routine', 'Progress', 'Message', 'Food', ...reachable].map(e => [e, grants])) },
      { id: 'staff', label: 'STAFF', entityPermissions: { Food: grants } },
      { id: 'client', label: 'Client', entityPermissions: Object.fromEntries(['Routine', 'Progress', 'Message'].map(e => [e, grants])) },
    ],
    // Three pages that belong to the client, and one whose list merely forgot `super`.
    navigation: [
      { label: '我的训练', view: 'my-training', roles: ['client'] },
      { label: '身体进展', view: 'my-progress', roles: ['client'] },
      { label: '咨询教练', view: 'ask-coach', roles: ['client'] },
      { label: '食谱', view: 'foods', roles: ['staff'] },
      ...reachable.map(name => ({ label: name, view: `open-${name.toLowerCase()}`, roles: [] })),
    ],
  };
  await writeFile(pathMod.join(root, 'client/src/contract.ts'),
    `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
  const gate = await navigationAccessGate(root);
  assert.equal(gate.status, 'fail', `the default role is blocked from four pages it can read (${gate.detail})`);
  const advice = gate.problems.join('\n');
  // The persona-scoped three are named, and named as the ones NOT to widen.
  assert.match(advice, /不要.*加进/u, 'the gate still offers widening as the leading fix');
  for (const view of ['my-training', 'my-progress', 'ask-coach']) {
    assert.ok(advice.includes(view), `${view} is not named among the persona-scoped pages`);
  }
  // And the one that really is a narrow list still gets the widening advice.
  assert.match(advice, /foods/u, 'the genuinely-narrow entry lost its own advice');
  const widenLine = gate.problems.find(line => line.includes('只是漏了'));
  assert.ok(widenLine && widenLine.includes('foods') && !widenLine.includes('my-training'),
    `the two buckets are mixed back together in one sentence:\n${advice}`);
});

// `tob/app-promo-operations` 的形状，语料 416 个脚手架里默认角色可达 0 的那唯一一个：
// 2 条导航都 scope 给了 member，而 visitor 对同一个实体有 read。nav=2 远在
// NAVIGATION_FLOOR 之下 —— 正是那道地板放它过去的。
function strandedDefaultApp(audience) {
  return {
    audience,
    defaultRole: 'visitor',
    roles: [{ id: 'visitor', entityPermissions: { Promo: { read: true } } },
      { id: 'member', entityPermissions: { Promo: { read: true } } }],
    views: [{ id: 'v0', archetype: 'EntityList', entities: ['Promo'] },
      { id: 'v1', archetype: 'EntityList', entities: ['Promo'] }],
    navigation: [{ view: 'v0', roles: ['member'] }, { view: 'v1', roles: ['member'] }],
  };
}

test('默认角色一条导航都走不到时 fail，不受导航条数的地板管', async () => {
  const app = strandedDefaultApp('tob');
  assert.ok(app.navigation.length < NAVIGATION_FLOOR, '前提：这个量本来会被地板放过去');
  const root = await appWith(app);
  try {
    const gate = await navigationAccessGate(root);
    assert.equal(gate.status, 'fail');
    assert.match(gate.detail, /一条导航都走不到/u);
    assert.ok(gate.problems.some(line => line.includes('空产品')), '要说出交付出去是什么样子');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('toc 的公开访客仍然只报不挡，和量的那条门槛同一个豁免', async () => {
  const root = await appWith(strandedDefaultApp('toc'));
  try {
    assert.equal((await navigationAccessGate(root)).status, 'pass');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('非默认角色一条导航都走不到：只报不挡，而且是自己一行', async () => {
  // 语料里 24/416 个产物有这个形状，33 个角色实例，其中 20 个是同一个写法：`auditor`
  // 被授了满仓 read 却一条导航条目都没列它。默认角色这里是满格的 —— 门必须 pass，
  // 而这句话必须还在。
  const root = await appWith({
    audience: 'tob',
    defaultRole: 'operator',
    roles: [{ id: 'operator', entityPermissions: { Order: { read: true } } },
      { id: 'auditor', entityPermissions: { Order: { read: true } } }],
    views: Array.from({ length: 9 }, (_, i) => ({ id: `v${i}`, archetype: 'EntityList', entities: ['Order'] })),
    navigation: Array.from({ length: 9 }, (_, i) => ({ view: `v${i}`, roles: ['operator'] })),
  });
  try {
    const gate = await navigationAccessGate(root);
    assert.equal(gate.status, 'pass', '修法有三条且哪条对取决于产品，所以不挡');
    const note = (gate.problems ?? []).find(line => line.includes('auditor'));
    assert.ok(note, '不能只混在逗号表里 —— `auditor 0/9` 在一行角色可达数里读不出来');
    assert.match(note, /空产品/u);
    // 三条修法都要在，因为「加进 roles」单独给出去时把一个真实交付推坏过。
    for (const fix of ['navigation\\[\\]\\.roles', '收回', '不该在产品里']) {
      assert.match(note, new RegExp(fix, 'u'));
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('为了下拉选项才有的 read 不构成丢掉的模块：只读 Dealer 且 Dealer 是它可写实体的关系目标，管理面板不放宽', () => {
  const contract = {
    defaultRole: 'personel',
    entities: [
      { name: 'Dealer', fields: [{ name: 'dealerName', type: 'text' }] },
      { name: 'Sale', fields: [{ name: 'dealer', type: 'relation', relationEntity: 'Dealer' }] },
    ],
    views: [
      { id: 'admin-panel', archetype: 'Dashboard', entities: ['Dealer'] },
      { id: 'sales', archetype: 'EntityList', entities: ['Sale'] },
    ],
    roles: [
      { id: 'personel', entityPermissions: { Dealer: readOnly, Sale: full } },
      { id: 'auditor', entityPermissions: { Dealer: readOnly, Sale: readOnly } },
    ],
    navigation: [{ view: 'admin-panel', roles: ['developer'] }, { view: 'sales' }],
  };
  const report = navigationAccess(contract);
  const personel = report.roles.find(row => row.role === 'personel');
  const auditor = report.roles.find(row => row.role === 'auditor');
  assert.deepEqual(personel.blocked, ['admin-panel'], '被挡仍如实报出来');
  assert.deepEqual(personel.uncovered, [], 'Personel 的 Dealer read 只为选经销商，管理面板不是它丢掉的模块');
  assert.deepEqual(auditor.uncovered, ['admin-panel'], '纯只读的审计角色没有可写实体，它的页面照旧算丢掉的模块');
});
