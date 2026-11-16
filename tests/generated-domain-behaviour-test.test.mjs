// 生成的产品自带的那份测试，断言的是它自己。
//
// 一直生成的 `contract.conformance.test.ts` 把整份 plan 抄一份进文件，再断言 plan 等于它自己。
// 那是一道契约漂移检查，有用；而它对**行为**一个字都没说 —— 223 行、跑起来全绿、证明不了
// 任何一次写入能不能成。两份连着的验收把这件事写成同一句：
//
//   「类型检查与现有测试均通过；……但核心业务回归覆盖薄弱」
//   「增加真实关键路径测试」…「增加服务端权限……及端到端 CRUD 的结果断言」
//
// 所以旁边多生成一份 `domain.behaviour.test.ts`。这个文件钉的是**它生成了什么**，以及
// 更要紧的：它在没有可测形状时**什么都不生成** —— 一条恒真的断言比没有断言更坏。
import assert from 'node:assert/strict';
import test from 'node:test';
import { domainBehaviourModule } from '../packages/shared/scripts/compile-database-provider.mjs';

const field = (name, extra = {}) => ({ name, label: name, logicalType: 'text', nullable: true, ...extra });

const plan = ({ roles, fields = [field('name')] }) => ({
  entities: [{ name: 'Bill', primaryField: 'name', fields }],
  policies: roles.map(([id, definition]) => ({ kind: 'role', id, definition })),
  actions: [], workflows: [], stateMachines: [],
});

const ALL = { Bill: { read: true, create: true, update: true, delete: true } };

test('一个持有整套动词的角色，生成一条走完 CRUD 的断言', () => {
  const source = domainBehaviourModule(plan({ roles: [['admin', { entities: ALL }]] }));
  assert.match(source, /domainRepository\.create\("Bill"/u);
  // 读回来的是改后的值，而不是「更新返回了 200」—— 这一条是这份测试存在的理由。
  assert.match(source, /domainRepository\.get\("Bill", created\.id, actor\)\.name\).toBe\('domain-behaviour-probe-2'\)/u);
  // 删完读不到，用抛错断言：`get` 读不到时抛 NOT_FOUND，写成「返回假值」会在记录还在时也通过。
  assert.match(source, /expect\(\(\) => domainRepository\.get\("Bill", created\.id, actor\)\)\.toThrow\(\)/u);
});

test('被拒的角色要有一条服务端断言 —— 按钮藏起来不算', () => {
  const source = domainBehaviourModule(plan({
    roles: [['admin', { entities: ALL }], ['viewer', { entities: { Bill: { read: true } } }]],
  }));
  assert.match(source, /canCreate\)\.toBe\(false\)/u);
  assert.match(source, /expect\(\(\) => domainRepository\.create\("Bill"[\s\S]*?\)\)\s*\.toThrowError\(expect\.objectContaining\(\{ code: 'FORBIDDEN' \}\)\)/u,
    '验收是直接打 API 的，所以断言写在服务端会不会拒');
});

test('有必填字段时，断言「拒绝了」并且「什么都没留下」', () => {
  const source = domainBehaviourModule(plan({
    roles: [['admin', { entities: ALL }]],
    fields: [field('name', { nullable: false })],
  }));
  assert.match(source, /const before = domainRepository\.list\("Bill", actor\)\.length/u);
  assert.match(source, /toBe\(before\)/u, '行数不变才是「不产生记录」');
});

// 这一条是这个文件真正在守的东西。
test('没有可测的形状时,一条断言都不生成 —— 恒真的绿比没有更坏', () => {
  // 没有实体。
  assert.match(domainBehaviourModule({ entities: [], policies: [], actions: [], workflows: [], stateMachines: [] }),
    /export \{\};/u);
  // 有实体，但没有角色持有整套动词，也没有被拒的角色可比。
  const thin = domainBehaviourModule(plan({ roles: [['only', { access: '*' }]] }));
  assert.doesNotMatch(thin, /toThrow\(\)[\s\S]*canCreate/u);
  // `access: '*'` 的角色能走完 CRUD，所以那一条还在；而它不该被当成「被拒的角色」。
  assert.match(thin, /domainRepository\.create/u);
  assert.doesNotMatch(thin, /canCreate\)\.toBe\(false\)/u,
    'access:"*" 的角色不可能是被拒的那一个');
});

test('生成的是可解析的 TypeScript,不是一段拼错的字符串', () => {
  const source = domainBehaviourModule(plan({
    roles: [['admin', { entities: ALL }], ['viewer', { entities: { Bill: { read: true } } }]],
    fields: [field('name', { nullable: false }), field('note')],
  }));
  // 括号和大括号成对 —— 这份代码是拼出来的，而拼错的模板字面量正好红过一次。
  for (const [open, close] of [['(', ')'], ['{', '}'], ['[', ']']]) {
    const opens = source.split(open).length - 1;
    const closes = source.split(close).length - 1;
    assert.equal(opens, closes, `${open}${close} 不成对`);
  }
  assert.doesNotMatch(source, /\$\{/u, '模板占位符没有被求值就写进了产物');
});

// 行限定的读授权 —— 服务端到底有没有在过滤。
//
// 「Personel 可以读写不相关分支的销售，并读到六个不相关分支的活动」被一份土耳其经销商销售
// 交付判成 blocker。那条读授权在契约里是不是行限定的，是 payload 的事；而**服务端有没有照它
// 过滤**是这里的事，而且在这条断言之前没有任何测试问过。
test('一条行限定的读授权，生成一条按列表和按 id 两头验的断言', () => {
  const source = domainBehaviourModule(plan({
    roles: [
      ['boss', { access: '*' }],
      ['staff', { entities: { Bill: { read: 'record.branch == user.branch', create: true } } }],
    ],
  }));
  assert.match(source, /filters Bill to the rows staff may read, by list and by id/u);
  // 两半都要在。只挡列表、按 id 却照发的服务端，在界面上看起来完全正常 —— 那正是验收按的地方。
  assert.match(source, /domainRepository\.list\("Bill", narrow\)/u);
  // 每一行范围外的记录都要按 id 再验一次，不只是第一行。
  assert.match(source, /const outside = all\.filter\(row => !visible\.has\(String\(row\.id\)\)\)/u);
  assert.match(source, /expect\(\(\) => domainRepository\.get\("Bill", row\.id, narrow\)\)\.toThrow\(\)/u);
});

// 一份事件台账的验收把这条断言里的 `<=` 逐字判了下来：「行级授权测试允许 `mine.length` 与
// `all.length` 相等，无法发现本轮实际发生的全量可见问题」—— 同一趟评测的 D0 里正记着
// 「eval.reporter 在『我的事件』看到别人提交的事件」。测试全绿、缺陷照发，因为 `<=` 在
// 「服务端一行都没过滤」时也成立。同一族的另一半在一份 POS 上更贵：员工读到 12 家店、
// 还能结账别店的订单，而这条断言照旧绿。
test('读授权提到演员时,断言严格少于 —— `<=` 在服务端一行都没过滤时也成立', () => {
  const source = domainBehaviourModule(plan({
    roles: [
      ['boss', { access: '*' }],
      ['staff', { entities: { Bill: { read: 'record.owner == user.id', create: true } } }],
    ],
  }));
  assert.match(source, /if \(all\.length > 1\) expect\(mine\.length\)\.toBeLessThan\(all\.length\)/u);
});

// 而「行限定就该少几行」不是普遍真理：`record.active == true` 也是行限定的，一份每行都 active
// 的种子里它回全部是对的。分界在这条表达式**提不提演员**。
test('读授权不提演员时,不发那句严格不等式 —— 恒假的红比没有更坏', () => {
  const source = domainBehaviourModule(plan({
    roles: [
      ['boss', { access: '*' }],
      ['staff', { entities: { Bill: { read: 'record.active == true', create: true } } }],
    ],
  }));
  assert.match(source, /filters Bill to the rows staff may read/u);
  assert.doesNotMatch(source, /toBeLessThan\(all\.length\)/u);
});

test('读授权全是布尔时，不生成那条断言', () => {
  // 恒真的断言比没有断言更坏：一个谁都能读全部的产品，「子集」这个断言永远成立。
  const source = domainBehaviourModule(plan({
    roles: [['boss', { access: '*' }], ['staff', { entities: { Bill: { read: true } } }]],
  }));
  assert.doesNotMatch(source, /by list and by id/u);
});

// 合计守恒 —— 一个 `rollup` 说的是「这个数字等于那些行加起来」。
//
// 同一份验收把它列进 D3 的判词：「加入断言付款守恒、分支范围、取消对营收的影响、完整销售
// 回读的集成测试」，而 D0 里「取消一笔销售后显示的总额没变」被判 major。
const rollupPlan = where => ({
  entities: [
    {
      name: 'Bill',
      primaryField: 'name',
      fields: [
        field('name'),
        {
          name: 'total', label: 'total', logicalType: 'currency', nullable: true, derived: true,
          rollup: { entity: 'Line', via: 'bill', aggregate: 'sum', field: 'amount', ...(where ? { where } : {}) },
        },
      ],
    },
    {
      name: 'Line',
      primaryField: 'label',
      fields: [
        field('label'),
        field('bill', { logicalType: 'relation' }),
        field('amount', { logicalType: 'currency' }),
        field('state', { logicalType: 'text' }),
      ],
    },
  ],
  policies: [{ kind: 'role', id: 'boss', definition: { access: '*' } }],
  actions: [], workflows: [], stateMachines: [],
});

test('一个 sum 型 rollup，生成「加一条子行合计要动」的断言', () => {
  const source = domainBehaviourModule(rollupPlan(null));
  assert.match(source, /keeps Bill\.total equal to the Line rows it sums/u);
  // 断言的是在重算，不是「有个数字」。送进去的是 10，但期望值按**存下来**的那个数比
  // （10b32af0：产品自己的 beforeCreate 可以改写这一列，合计要跟的是入库值；存不进去时
  // `Number(undefined)` 是 NaN，这条照样红）。
  assert.match(source, /const counted = domainRepository\.create\("Line", \{[\s\S]*?"amount": 10,\n\s*\}, actor\);/u);
  assert.match(source, /const countedValue = Number\(counted\.amount\);/u);
  assert.match(source, /expect\(readBack\(\)\)\.toBe\(opening \+ countedValue\)/u);
});

test('rollup 声明了 where，多生成「被排除的子行不该让合计变」', () => {
  const source = domainBehaviourModule(rollupPlan({ field: 'state', notIn: ['cancelled'] }));
  // 这就是「取消一笔销售，总营收要下降」在契约里的样子。
  assert.match(source, /"state": "cancelled"/u);
  const body = source.slice(source.indexOf('keeps Bill.total'));
  // 两处都比 `opening + countedValue`（10b32af0 起不再写死 10）：同一个期望值，才说明被排除的那行没动。
  assert.equal((body.slice(0, body.indexOf('});')).match(/toBe\(opening \+ countedValue\)/gu) ?? []).length, 2,
    '加一条算数的子行合计要动，加一条被 where 排除的不该动 —— 两个断言，同一个期望值');
});

// ── 一次真跑 PRD 流水线抓出来的两条,都是「红的是生成器不是产品」 ──────────────────

test('行限定的授权,探针身份要带上它自己的租户', () => {
  // `read: true` 旁边坐着 `scope: "tenant"`。运行时的 `scopedPermissionValue` 会把 scope 折进
  // 每个动词(create 除外),于是 `read` 的实际值是字符串 `"tenant"`,`allowed()` 拿
  // `record._tenantId === actor.tenantId` 去问它。探针不带租户,create 盖上的是 `null`,
  // 紧接着的 `get` 就被它自己刚建的记录拒了 —— 断言必红,而红的是生成器。
  const source = domainBehaviourModule(plan({
    roles: [['finance', { entities: { Bill: { ...ALL.Bill, scope: 'tenant' } } }]],
  }));
  assert.match(source, /const actor = \{ id: 'probe-full', role: "finance", tenantId: 'probe-tenant' \}/u);
  // `own` 不需要额外的键:`_ownerId` 盖的就是 `actor.id`,所以不要多写一个。
  const owned = domainBehaviourModule(plan({
    roles: [['owner', { entities: { Bill: { ...ALL.Bill, scope: 'own' } } }]],
  }));
  assert.doesNotMatch(owned, /tenantId:/u);
});

test('产品自己盖章的列不能被当成「可编辑文本字段」', () => {
  // `derived` 的列是 `applyCreateAuthorityFields` 每次 create 都会重写的那一种。写进去再读回来,
  // 读到的是产品盖的章而不是测试写的值。
  const source = domainBehaviourModule(plan({
    roles: [['admin', { entities: ALL }]],
    fields: [field('status', { logicalType: 'status' }), field('tenant', { derived: true })],
  }));
  assert.doesNotMatch(source, /'domain-behaviour-probe-2'/u, 'derived 列不能拿来做 update 断言');
});

test('优先挑一个改得动的实体,而不是撞上的第一个', () => {
  // 只有选项列和盖章列的配置型实体排在前面时,原先直接取它,update 那一半整条消失。
  const source = domainBehaviourModule({
    entities: [
      { name: 'Policy', primaryField: 'status', fields: [field('status', { logicalType: 'status' }), field('tenant', { derived: true })] },
      { name: 'Bill', primaryField: 'name', fields: [field('name')] },
    ],
    policies: [{ kind: 'role', id: 'admin', definition: { entities: { ...ALL, Policy: ALL.Bill } } }],
    actions: [], workflows: [], stateMachines: [],
  });
  assert.match(source, /domainRepository\.get\("Bill", created\.id, actor\)\.name\).toBe\('domain-behaviour-probe-2'\)/u);
});

// ── 契约自己声明的跨记录约束,到底有没有被执行 ────────────────────────────────
//
// `record-invariants.ts` 已经把 `effect.unique` 和 `effect.total` 编译成运行时守卫,两条都在
// 每次写入时跑 —— 而在这几条断言之前**一条测试都没有问过它们**。代价按题记在案上：一份 POS
// 的订单总额 140000 已经付满、再收 1 元照样 200 并落库；一份客户档案同一个 CNPJ 存两次两次
// 都成功。两条都是 D0 blocker，而 D0 的规则是两个 blocker 就 `final = D1 × 0.1`。
const validation = (entity, effect) => ({
  kind: 'rule', group: 'validation', id: `rules.validation.${entity}`,
  definition: { type: 'validation', entity, effect },
});

test('声明了 unique 的列,生成一条「第二条撞键要被拒且什么都没留下」', () => {
  const source = domainBehaviourModule({
    entities: [{ name: 'Client', primaryField: 'name', fields: [
      field('name', { nullable: false }), field('cnpj', { nullable: false }),
    ] }],
    policies: [
      { kind: 'role', id: 'admin', definition: { access: '*' } },
      validation('Client', { unique: ['cnpj'], message: 'já cadastrado' }),
    ],
    actions: [], workflows: [], stateMachines: [],
  });
  assert.match(source, /refuses a second Client on the columns the contract declares unique \(cnpj\)/u);
  // 第二份 payload 不重新取样：`sampleValue` 对 unique 列刻意每次给新值，照原样再造一份
  // 是造不出冲突的。抄的是**入库后**的值 —— 服务端可以改写这几列，而判重比的是那一份。
  assert.match(source, /for \(const column of \["cnpj"\]\) again\[column\] = first\[column\];/u);
  assert.match(source, /expect\(\(\) => domainRepository\.create\("Client", again, actor\)\)\.toThrow\(\)/u);
  assert.match(source, /expect\(domainRepository\.list\("Client", actor\)\.length\)\.toBe\(before\)/u,
    '「拒绝了」和「拒绝了并且什么都没留下」是两件事，而验收问的是后一件');
});

test('unique 落在服务端自己算的列上时,那一条不发 —— 抄进去是无声的空写', () => {
  const source = domainBehaviourModule({
    entities: [{ name: 'Client', primaryField: 'name', fields: [
      field('name', { nullable: false }), field('code', { nullable: false, derived: true }),
    ] }],
    policies: [
      { kind: 'role', id: 'admin', definition: { access: '*' } },
      validation('Client', { unique: ['code'] }),
    ],
    actions: [], workflows: [], stateMachines: [],
  });
  assert.doesNotMatch(source, /declares unique/u);
});

const totalPlan = refuse => ({
  entities: [
    { name: 'Order', primaryField: 'reference', fields: [
      field('reference', { nullable: false }),
      { name: 'totalAmount', label: 'totalAmount', logicalType: 'currency', nullable: false },
    ] },
    { name: 'Payment', primaryField: 'reference', fields: [
      field('reference', { nullable: false }),
      field('order', { logicalType: 'relation', relation: 'Order', nullable: false }),
      { name: 'amount', label: 'amount', logicalType: 'currency', nullable: false },
    ] },
  ],
  policies: [
    { kind: 'role', id: 'admin', definition: { access: '*' } },
    validation('Payment', {
      total: { via: 'order', aggregate: 'sum', field: 'amount' },
      refuse, message: 'excede o total',
    }),
  ],
  actions: [], workflows: [], stateMachines: [],
});

test('声明了合计上限的子行,生成一条「越过上限要被拒且什么都没留下」', () => {
  const source = domainBehaviourModule(totalPlan('> parent.totalAmount'));
  assert.match(source, /refuses a Payment that pushes Payment\.amount past the limit the contract sets/u);
  // 上限由测试自己写进父记录，越过它的那一笔比上限大一 —— 这正是「已付满再收一元」那一幕。
  assert.match(source, /"totalAmount": 100,/u);
  assert.match(source, /"amount": 101,/u);
  assert.match(source, /expect\(\(\) => domainRepository\.create\("Payment"[\s\S]*?\)\)\.toThrow\(\)/u);
  assert.match(source, /expect\(domainRepository\.list\("Payment", actor\)\.length\)\.toBe\(before\)/u);
});

test('合计规则说的是「不足」时,那一条不发 —— 单独一条子行天然不足', () => {
  // `< parent.totalAmount` 说的是「合计还没到」，按同一个套路造不出那次拒绝。
  assert.doesNotMatch(domainBehaviourModule(totalPlan('< parent.totalAmount')), /past the limit/u);
});

// ── 状态推进的两个反面 ──────────────────────────────────────────────────────
//
// `fillNeeded` 把「用户在对话框里填」写进了合法推进那条测试，于是 `requireFields` 在生成的
// 测试里只以「填了就过」的形态出现过。而验收按的是反面：一份货代交付的 D0 里记着「草稿在缺
// 装箱清单、缺 NCM、缺运价证据时仍可推进到『可报价』」，一份工程台账记着「blockerCount=31
// 仍可归档」。`allowedRoles` 同理：「报价人员 能执行 老板 的复核动作，HTTP 200」。
const machinePlan = ({ requireFields = [], allowedRoles = [], roles }) => ({
  entities: [{ name: 'Quote', primaryField: 'reference', fields: [
    field('reference', { nullable: false }),
    field('stage', { logicalType: 'status', options: ['draft', 'quotable'] }),
    field('ncm'),
  ] }],
  policies: roles.map(([id, definition]) => ({ kind: 'role', id, definition })),
  actions: [], workflows: [],
  stateMachines: [{
    id: 'quote.stage', entity: 'Quote', field: 'stage',
    states: [{ value: 'draft' }, { value: 'quotable' }],
    transitions: [{ name: 'quote', from: ['draft'], to: 'quotable', requireFields, allowedRoles }],
  }],
});

test('边点名了必填字段,生成一条「空着就推不动」', () => {
  const source = domainBehaviourModule(machinePlan({
    requireFields: ['ncm'], roles: [['admin', { access: '*' }]],
  }));
  assert.match(source, /refuses the move to quotable while ncm is still blank/u);
  // 这条测试的关键是**不填**：`payloadFor` 只填 `nullable === false` 的列，所以 `ncm` 建完
  // 之后确实是空的，直接推就是那次拒绝。填了再推是旁边那条合法推进在做的事。
  const body = source.slice(source.indexOf('refuses the move to quotable while'));
  assert.doesNotMatch(body.slice(0, body.indexOf('});')), /"ncm":/u, '守卫那条不许把它填上');
  assert.match(body, /expect\(domainRepository\.get\("Quote", created\.id, author\)\["stage"\]\)\.toBe\("draft"\)/u,
    '拒绝的一半是「什么都没发生」');
});

test('必填字段在建档时也必填时,那一条不发 —— 建完就不是空的,断言恒绿', () => {
  const source = domainBehaviourModule(machinePlan({
    requireFields: ['reference'], roles: [['admin', { access: '*' }]],
  }));
  assert.doesNotMatch(source, /is still blank/u);
});

test('边点名了角色,生成一条「没被点名的推不动」—— 按钮藏起来不算', () => {
  const source = domainBehaviourModule(machinePlan({
    allowedRoles: ['boss'],
    roles: [['admin', { access: '*' }], ['boss', { entities: { Quote: { read: true, transitions: true } } }]],
  }));
  assert.match(source, /refuses the move to quotable from a role the contract does not name/u);
  // `allowedRoles` 在角色自身的授权**之前**被检查，所以连 `access: "*"` 也推不动 —— 入侵者
  // 用它正是因为它读得到整张表，这次拒绝只可能来自这条边本身。
  assert.match(source, /const intruder = \{ id: 'probe-state-role', role: "admin" \}/u);
  assert.match(source, /expect\(domainRepository\.get\("Quote", created\.id, author\)\["stage"\]\)\.toBe\("draft"\)/u);
});

test('星号角色本来就在点名单里时,那一条不发 —— 无从谈起', () => {
  const source = domainBehaviourModule(machinePlan({
    allowedRoles: ['admin'], roles: [['admin', { access: '*' }]],
  }));
  assert.doesNotMatch(source, /does not name/u);
});

// 实测(2026-09-07,Masader 多租户捐赠 CRM):合计守恒那条测试的演员是 `*` 角色,但 Donor 的借用身份
// 是 `charityAdmin`,它的读授权是 `record.tenant == user.tenantId`;借用身份不带租户,建完自己就读不回,
// 三次 verify 都红在 `Role is not allowed to read Donor`,而产品里那条行级授权恰恰是对的。
test('按 user.tenantId 表达式收窄的角色,借它建依赖行时要带上租户', () => {
  const scoped = { read: 'record.tenant == user.tenantId', create: true, update: 'record.tenant == user.tenantId', delete: true };
  const money = { name: 'amount', label: 'amount', logicalType: 'currency', nullable: false };
  const source = domainBehaviourModule({
    entities: [
      { name: 'Tenant', primaryField: 'name', fields: [field('name')] },
      { name: 'Donor', primaryField: 'name', fields: [
        field('name'), field('tenant'),
        field('charity', { logicalType: 'relation', relation: 'Tenant', nullable: false }),
      ] },
      { name: 'Campaign', primaryField: 'title', fields: [
        field('title'), field('tenant'),
        { name: 'raised', label: 'raised', logicalType: 'currency', derived: true,
          rollup: { entity: 'Donation', via: 'campaign', aggregate: 'sum', field: 'amount' } },
      ] },
      { name: 'Donation', primaryField: 'reference', fields: [
        field('reference'), field('tenant'), money,
        field('donor', { logicalType: 'relation', relation: 'Donor', nullable: false }),
        field('campaign', { logicalType: 'relation', relation: 'Campaign', nullable: false }),
      ] },
    ],
    // charityAdmin 排在前面,所以 Donor 的借用身份是它 —— 与实测一致。
    policies: [
      { kind: 'role', id: 'charityAdmin', definition: { entities: { Donor: scoped, Donation: scoped, Campaign: scoped, Tenant: { read: true } } } },
      { kind: 'role', id: 'superadmin', definition: { access: '*' } },
    ],
    actions: [], workflows: [], stateMachines: [],
  });
  assert.match(source, /"Donor":"charityAdmin"/u, '依赖行由持有 create 的第一个角色建');
  assert.match(source, /const tenantScopedRoles = new Set<string>\(\["charityAdmin"\]\)/u,
    '表达式 `record.x == user.tenantId` 与 `scope: "tenant"` 走同一条运行时路径,一样算按租户收窄');
  assert.match(source, /if \(tenantScopedRoles\.has\(author\) && !borrowed\.tenantId\) borrowed\.tenantId = 'probe-tenant';/u);
  // 没有按租户收窄的角色时,这张表是空的,借用身份一个键都不多。
  const plain = domainBehaviourModule(plan({ roles: [['admin', { entities: ALL }]] }));
  assert.doesNotMatch(plain, /tenantId: 'probe-tenant'/u);
});

// 一台多段状态机要被走完,不是推一跳就收工。`edges` 只装开局状态的出边,于是一台
// 「上报→分诊→指派→解决→关闭」的机器,生成的测试只验了第一跳 —— 21/24 份评测扣在
// 「关键路径测试具有真实断言」上,判词逐份写的是「没有自动覆盖事件审查、分派、处理、通知和
// 关闭状态机」。断言是真的,覆盖不是。
const lifecyclePlan = () => {
  const f = (name, extra = {}) => ({
    name, logicalType: 'text', sourceType: 'text', nullable: true, ...extra,
  });
  return {
    entities: [{ name: 'Incident', primaryField: 'reference', fields: [
      f('reference', { nullable: false }),
      f('stage', { logicalType: 'status', options: ['reported', 'triaged', 'assigned', 'resolved', 'closed'] }),
      f('summary'), f('assignee'),
    ] }],
    policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
    actions: [], workflows: [],
    stateMachines: [{
      id: 'i.stage', entity: 'Incident', field: 'stage',
      states: ['reported', 'triaged', 'assigned', 'resolved', 'closed'].map(value => ({ value })),
      transitions: [
        { name: 'triage', from: ['reported'], to: 'triaged' },
        { name: 'assign', from: ['triaged'], to: 'assigned', requireFields: ['assignee'] },
        { name: 'resolve', from: ['assigned'], to: 'resolved', requireFields: ['summary'] },
        { name: 'close', from: ['resolved'], to: 'closed' },
        { name: 'void', from: ['*'], to: 'reported' },
      ],
    }],
  };
};

test('多段状态机要被走完,每一跳都读回来断言 —— 不是推一跳就收工', () => {
  const source = domainBehaviourModule(lifecyclePlan());
  assert.match(source, /drives Incident through the whole lifecycle the contract declares \(reported → triaged → assigned → resolved → closed\)/u,
    '用例名里就该写明它走了哪条链,评测读的是用例名');
  const body = source.slice(source.indexOf('drives Incident'));
  const one = body.slice(0, body.indexOf('\n  });'));
  for (const state of ['triaged', 'assigned', 'resolved', 'closed']) {
    assert.match(one, new RegExp(`expect\\(current\\["stage"\\]\\)\\.toBe\\("${state}"\\)`, 'u'),
      `${state} 那一跳没有读回来断言 —— 一次返回 200 而库里没动正是要抓的缺陷`);
  }
  // 点名必填字段的边,测试自己先填上再推;填的是那条边点的列,不是全表。
  assert.match(one, /"assignee": shapedSample/u);
  assert.match(one, /"summary": shapedSample/u);
  // 版本要跟着走:每跳拿上一跳读回来的 version,否则第二跳就撞乐观锁。
  assert.doesNotMatch(one.slice(one.indexOf('"triaged"')), /created\.version/u,
    '第二跳之后不能再用 created.version');
});

test('`from: "*"` 的边不把链绕成圈 —— 作废边回到开局,走查会原地打转', () => {
  const source = domainBehaviourModule(lifecyclePlan());
  const body = source.slice(source.indexOf('drives Incident'));
  const one = body.slice(0, body.indexOf('\n  });'));
  const hops = [...one.matchAll(/\.toBe\("(\w+)"\)/gu)].map(match => match[1]);
  assert.deepEqual(hops, ['reported', 'triaged', 'assigned', 'resolved', 'closed'],
    '每个状态只该进一次');
});

test('只有一跳的状态机不发链条用例 —— 与上面那条代表用例重复', () => {
  const source = domainBehaviourModule(machinePlan({ roles: [['admin', { access: '*' }]] }));
  assert.doesNotMatch(source, /through the whole lifecycle/u);
});

// 声明了格式的列(email / url / phone)一直只有浏览器那层 `<input type>` 在看,直接打 tRPC 就
// 绕过去。评测两次点名要一条**独立**的注入载荷 readback:「未对全部写入口完成注入矩阵」、
// 「注入型标题与负数同时提交时由数值校验提前阻断,因此缺少一条独立注入载荷的端到端服务端
// readback」—— 混在别的非法值里不算。
const contactPlan = () => ({
  entities: [{ name: 'Contact', primaryField: 'name', fields: [
    { name: 'name', logicalType: 'string', sourceType: 'text', nullable: false },
    { name: 'email', logicalType: 'string', sourceType: 'email', nullable: true },
    { name: 'site', logicalType: 'string', sourceType: 'url', nullable: true },
  ] }],
  policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
  actions: [], workflows: [], stateMachines: [],
});

test('声明了格式的列要收到一条独立的注入载荷,并且什么都不许留下', () => {
  const source = domainBehaviourModule(contactPlan());
  assert.match(source, /refuses an injection payload in Contact\.email \(email\), and stores nothing/u);
  const body = source.slice(source.indexOf('refuses an injection payload'));
  const one = body.slice(0, body.indexOf('\n  });'));
  assert.match(one, /script>alert\(1\)/u, '载荷要是真载荷,不是一句 "invalid"');
  assert.match(one, /\.toThrow\(\)/u);
  // 拒绝了不等于没留下。这两条断言分别会坏掉,所以都要有。
  assert.match(one, /const before = domainRepository\.list/u);
  assert.match(one, /\.length\)\.toBe\(before\)/u);
  // 同一个键不能出现两次 —— TS 的对象字面量重复键是编译错误,那会让整包测试跑不起来。
  const keys = [...one.matchAll(/^      "(\w+)":/gmu)].map(match => match[1]);
  assert.deepEqual(keys, [...new Set(keys)], `载荷里有重复键: ${keys.join(' ')}`);
});

test('没有格式列的实体不发注入用例 —— 无从谈起', () => {
  const plan = contactPlan();
  plan.entities[0].fields = plan.entities[0].fields.filter(field => field.sourceType === 'text');
  assert.doesNotMatch(domainBehaviourModule(plan), /refuses an injection payload/u);
});
