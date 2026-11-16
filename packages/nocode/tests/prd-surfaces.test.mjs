// The page tree a PRD states, compiled rather than synthesized.
//
// `derive` makes one list View per entity when a payload declares none. That is correct
// and it is blind: a review of a delivered console scored 路由与模块边界 5 of 15 and
// 数据模型字段覆盖 5 of 20, citing `/report-reserve` where the request says
// `/report/reserve`, and a report page with no column set at all. Both were in the document
// the whole time — §6 states the routes, §5 states each page's Persona, entity and output
// fields — and neither reached the payload.
//
// The fixture is a cut of the real document's shape, not the document: `temp/` is not part
// of this package, and a test that needs a 785KB file stops running the moment it moves.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  prdCapabilityGroups, prdCapabilityTitles, prdEntities, prdModules, prdPayload, prdRoutes, prdStateMachines, prdSurfaces,
} from '../scripts/prd-payload.mjs';

const PRD = `# 某酒店运营系统 产品需求文档

## 3. 能力地图

| 能力 | 说明 | 角色 | 需求 |
|---|---|---|---|
| \`module-01\` · 菜品库 | 预订管理下的独立叶子能力。 | persona-hotel-admin | REQ-REPL-MODULE-01 |
| \`module-02\` · 收款记录 | 宴会管理下的独立叶子能力。 | persona-finance | REQ-REPL-MODULE-02 |
| \`module-03\` · 宴会预订台 | 宴会预订台下的独立叶子能力。 | persona-finance | REQ-REPL-MODULE-03 |

## 4. 角色、职责与权限

| 角色 | 目标 | 职责 | 数据范围 |
|---|---|---|---|
| \`persona-hotel-admin\` · 酒店管理员 | 配置系统 | 维护参数 | 全部数据 |
| \`persona-finance\` · 财务/收银 | 对账 | 核对收款 | 资金字段 |
| \`persona-analyst\` · 经营分析员 | 看报表 | 解释口径 | 聚合读模型 |

## 5. 功能范围与系统操作

### REQ-REPL-MODULE-01 · MUST

系统必须在 route-01 提供独立的“菜品库”业务页面，覆盖其字段、动作、权限、异常和持久化边界。

- 所属能力：\`module-01\`
- Persona：persona-hotel-admin
- 输入/输出：输入：筛选条件、表单字段或动作参数；输出：菜品名称, 售价, 开始日期, 页码, 操作
- 执行边界：Web route route-01；Tenant-scoped API /api/v1/module-01
- 引用：entity-dish；entity-audit-event；entity-tenant

### REQ-REPL-MODULE-02 · MUST

系统必须在 route-02 提供独立的“收款记录”业务页面，覆盖其字段、动作、权限、异常和持久化边界。

- 所属能力：\`module-02\`
- Persona：persona-finance；persona-analyst
- 输入/输出：输入：筛选条件、表单字段或动作参数；输出：客户姓名, 金额, 收款方式, 备注
- 引用：entity-deposit-transaction；entity-audit-event

### REQ-REPL-MODULE-03 · MUST

系统必须提供独立宴会预订台，并同时保留年度/月度控制、月历和选中日期厅位明细区域。

- 所属能力：\`module-03\`
- Persona：persona-finance
- 稳定身份：explicit · \`web-route:route-03\`
- 输入/输出：输入：筛选条件、表单字段或动作参数；输出：客户姓名, 金额, 收款方式
- 引用：entity-deposit-transaction；entity-audit-event

## 6. 界面与路由

| 路由 | 用途 | 状态 | 视口 | 操作 |
|---|---|---|---|---|
| \`/reservation/food\` | 提供菜品库的查询、维护、状态和异常处理。 | loading；ready | desktop-observed | 查询；进入菜品库 |
| \`/banquet/receipt\` | 提供收款记录的查询、维护、状态和异常处理。 | loading；ready | desktop-observed | 查询；生成报表；进入收款记录 |
| \`/catering\` | 独立智能订餐工作台：按日期与餐段调度桌台。不得以普通列表替代。 | loading；ready | desktop-observed | 查询 |
| \`/feast\` | 独立宴会预订工作台：以月历和厅位明细组织宴会档期。不得与智能订餐台合并。 | loading；ready | desktop-observed | 查询；进入宴会预订台 |

## 7. 核心实体与字段

### 菜品 · \`entity-dish\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`status\` | string | 是 | 否 | internal | 菜品的业务字段：status。 |
| \`菜品名称\` | string | 是 | 否 | internal | 菜品的业务字段：菜品名称。 |
| \`售价\` | decimal(18,2) | 否 | 否 | internal | 菜品的业务字段：售价。 |
| \`开始日期\` | date | 否 | 否 | internal | 菜品的业务字段：开始日期。 |
| \`助记码\` | string | 否 | 否 | internal | 菜品的业务字段：助记码。 |

### 收款交易 · \`entity-deposit-transaction\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`客户姓名\` | string | 否 | 否 | confidential | 客户姓名。 |
| \`金额\` | decimal(18,2) | 否 | 否 | confidential | 金额。 |
| \`收款方式\` | string | 否 | 否 | internal | 收款方式。 |
| \`备注\` | string | 否 | 否 | internal | 备注。 |

### 审计事件 · \`entity-audit-event\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`事件名称\` | string | 是 | 否 | internal | 事件名称。 |

## 9. 生命周期与状态机

### \`entity-dish\` 状态机

- 全部状态：draft；active；archived

| 转换 | 触发 | 角色 | Guard | 结果 | 拒绝 |
|---|---|---|---|---|---|
| \`draft → active\` | authorized domain action | authorized-domain-role | tenant | 状态持久化为 active | retain |
`;

const surfaces = () => prdSurfaces(
  PRD,
  prdEntities(PRD),
  new Set(['hotel-admin', 'finance', 'analyst']),
  prdStateMachines(PRD),
);

test('§6 states the route and the page it names, including the rows written as prose', () => {
  const routes = prdRoutes(PRD);
  assert.deepEqual(routes.map(route => route.path),
    ['/reservation/food', '/banquet/receipt', '/catering', '/feast']);
  // The title comes out of `进入X` in the operations column, and falls back to `提供X的…`.
  assert.deepEqual(routes.map(route => route.title), ['菜品库', '收款记录', null, '宴会预订台']);
  assert.ok(routes[1].operations.includes('生成报表'));
});

test('§5 states who opens each page, what it shows and which entity it is about', () => {
  const [dish, receipt] = prdModules(PRD);
  assert.equal(dish.title, '菜品库');
  assert.equal(dish.capability, 'module-01');
  assert.deepEqual(dish.personas, ['hotel-admin']);
  assert.deepEqual(receipt.personas, ['finance', 'analyst']);
  // The `输入：…` half is the same sentence on every module and says nothing; only the
  // outputs are this page's field set.
  assert.deepEqual(receipt.outputs, ['客户姓名', '金额', '收款方式', '备注']);
  assert.ok(dish.entities.includes('entity-dish'));
});

test('the route survives as `route`, so the product answers where the request said', () => {
  const { views } = surfaces();
  const dish = views.find(view => view.title === '菜品库');
  assert.equal(dish.route, '/reservation/food');
  // The id stays one ascii segment: it is also the page filename and the component name.
  assert.equal(dish.id, 'reservation-food');
  assert.equal(dish.entity, 'Dish');
});

test('a navigation entry carries no roles, so it cannot outrank the grants', () => {
  const { navigation, report } = surfaces();
  assert.deepEqual(navigation.filter(entry => 'roles' in entry), [],
    'reachability is the entity grants; the entry does not restate them');

  // Two repairs, and the second subsumes the first.
  //
  // §5 scopes a module to personas; the grant that same line implies accumulates per
  // entity across every module naming the persona. `viewReachableBy` asks the entry's
  // `roles` before it asks any grant, so wherever a list existed the narrower statement
  // won -- measured on the real 59-module hotel PRD, the role the product opens as
  // reached 23 of 60 destinations while holding `read` on all of them.
  //
  // Widening the list by the grants closed that, and left a list saying exactly what the
  // grants said: per role, 30/30, 25/25, 25/25, 12/12, 25/25, 13/13, 17/17, 15/15. It
  // also left it stale, because `derive` widens the grants again after this compiler
  // runs. Replayed on that PRD -- default role given `read` on every entity, the way
  // `derive` does -- the widened lists still hold it to 30 of 60; with no list it reaches
  // all 60. A list is additionally narrower than the grants for a role holding
  // `access: '*'`, which `viewReachableBy` admits everywhere and no reader set contains.
  //
  // What §5 scoped is still counted, so dropping the list did not drop the fact.
  assert.ok(report.gated > 0, 'the modules §5 scoped are still reported');
  assert.ok(navigation.length > 0, 'the destinations survive; only the role list went');

  // And a persona §4 never declared still cannot be read as scoping anything.
  const unknown = prdSurfaces(PRD, prdEntities(PRD), new Set(['hotel-admin']), prdStateMachines(PRD));
  assert.equal(unknown.navigation.find(entry => entry.label === '收款记录').roles, undefined);
  assert.ok(unknown.report.gated < report.gated, 'fewer declared personas, fewer scoped modules');
});

test('a column is a field the entity declares AND one a record will carry a value for', () => {
  const { views } = surfaces();
  const dish = views.find(view => view.title === '菜品库');
  // 页码 and 操作 are page chrome the field tables already exclude; 售价 is currency and
  // 开始日期 is a date, both of which the generator always fills; 菜品名称 is the identity.
  assert.deepEqual(dish.columns, ['dishName', 'price', 'startDate']);
  // 收款方式 is an optional text field matching no vocabulary key — `valueForField`
  // withholds a value for one by rule, so declaring it as a column would render a heading
  // and a dash on every row. 备注 stays: the vocabulary does carry it, and the real run
  // seeds it on every record.
  const receipt = views.find(view => view.title === '收款记录');
  assert.deepEqual(receipt.columns, ['customerName', 'amount', 'remark']);
  assert.equal(receipt.outputsDropped, undefined);
});

test('an entity no page covers still gets one, so declaring views takes no surface away', () => {
  const { views, navigation } = surfaces();
  // AuditEvent is named only in `引用`, where it is infrastructure rather than a page's
  // subject, so no module binds it — and `derive` only synthesizes when a payload declares
  // no views at all, which this one no longer does.
  const audit = views.find(view => view.entity === 'AuditEvent');
  assert.ok(audit, 'every entity has a surface');
  assert.equal(audit.route, undefined);
  assert.ok(navigation.some(entry => entry.view === audit.id));
});

test('a route §6 describes in prose is reported, never guessed at', () => {
  const { report } = surfaces();
  assert.equal(report.routes, 4);
  assert.equal(report.joined, 3);
  assert.deepEqual(report.unjoined, ['/catering']);
});

test('the whole payload carries the pages, and `derive` is what reads them next', () => {
  const { payload } = prdPayload(PRD, { name: 'x' });
  assert.equal(payload.views.length, 4);
  assert.equal(payload.navigation.length, 4);
  assert.equal(payload.views.find(view => view.id === 'reservation-food').route, '/reservation/food');
});

// A page whose output list opens with a date range, over an entity that holds money.
// Both of the rules below need that shape and the shared PRD above has neither, so it
// gets its own document rather than a mutation the other eight tests would inherit.
const RANGE_PRD = `# 某酒店运营系统 产品需求文档

## 4. 角色、职责与权限

| 角色 | 目标 | 职责 | 数据范围 |
|---|---|---|---|
| \`persona-finance\` · 财务/收银 | 对账 | 核对收款 | 资金字段 |

## 5. 功能范围与系统操作

### REQ-REPL-MODULE-01 · MUST

系统必须在 route-01 提供独立的“收款记录”业务页面，覆盖其字段、动作、权限、异常和持久化边界。

- 所属能力：\`module-01\`
- Persona：persona-finance
- 输入/输出：输入：筛选条件、表单字段或动作参数；输出：开始日期, 结束日期, 客户姓名, 收款时间
- 引用：entity-deposit-transaction

### REQ-REPL-MODULE-02 · MUST

系统必须在 route-02 提供独立的“菜品库”业务页面，覆盖其字段、动作、权限、异常和持久化边界。

- 所属能力：\`module-02\`
- Persona：persona-finance
- 输入/输出：输入：筛选条件、表单字段或动作参数；输出：菜品名称, 售价, 开始日期
- 引用：entity-dish

## 6. 界面与路由

| 路由 | 用途 | 状态 | 视口 | 操作 |
|---|---|---|---|---|
| \`/banquet/receipt\` | 提供收款记录的查询、维护、状态和异常处理。 | loading；ready | desktop-observed | 查询 |
| \`/reservation/food\` | 提供菜品库的查询、维护、状态和异常处理。 | loading；ready | desktop-observed | 查询 |

## 7. 核心实体与字段

### 收款流水 · \`entity-deposit-transaction\`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| 开始日期 | date | 否 | 区间起 |
| 结束日期 | date | 否 | 区间止 |
| 客户姓名 | text | 是 | 付款客户 |
| 收款时间 | datetime | 是 | 到账时间 |
| 金额 | currency | 是 | 实收 |

### 菜品 · \`entity-dish\`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| 菜品名称 | text | 是 | 菜名 |
| 售价 | currency | 是 | 单价 |
| 开始日期 | date | 否 | 上架日 |
`;

test('a leading date range is the filter bar above the table, not two of its columns', () => {
  const columnsOf = title => prdSurfaces(
    RANGE_PRD, prdEntities(RANGE_PRD), new Set(['finance']), prdStateMachines(RANGE_PRD),
  ).views.find(view => view.title === title).columns;

  // §5's 输出 is a scrape of the page, and a listing page's first two controls are its
  // date range. Measured on the real 785KB document: 30 of 56 modules list 开始日期 and
  // 结束日期, and in 29 of those they are outputs[0] and outputs[1]. Projected as columns
  // they took half of 收款记录's four, which is how a payment record shipped as
  // 开始日期 / 结束日期 / 客户姓名 / 收款时间.
  const receipt = columnsOf('收款记录');
  assert.ok(!receipt.includes('startDate') && !receipt.includes('endDate'),
    `the range came through as columns: ${JSON.stringify(receipt)}`);

  // Positional on purpose, and only as a *pair*. The one module of the 30 that lists the
  // two dates further down lists them among option toggles, where they are not a filter
  // bar — 菜品库 here is the same shape: 开始日期 without 结束日期, in third place, is the
  // dish's own 上架日 and stays.
  assert.deepEqual(columnsOf('菜品库'), ['dishName', 'price', 'startDate']);

  // And the range stays a *field*: dropped from the page, kept in the schema and the form.
  const dates = prdEntities(RANGE_PRD)
    .find(entity => entity.id === 'entity-deposit-transaction').fields
    .filter(field => ['开始日期', '结束日期'].includes(field.label));
  assert.equal(dates.length, 2, 'the range was removed from the entity, not from the page');
});

test('a page over an entity that holds money shows the money', () => {
  const { views } = prdSurfaces(
    RANGE_PRD, prdEntities(RANGE_PRD), new Set(['finance']), prdStateMachines(RANGE_PRD),
  );
  // What the range-drop leaves behind is two columns, and nothing downstream rescues
  // them: `derive` synthesizes columns only when a payload declares none. So 收款记录
  // would ship as 客户姓名 / 收款时间 — a payment record with no amount on it.
  //
  // The first attempt topped every short list up to the cap from the entity's fields,
  // and diluted the pages that were already right: 菜品库's three declared outputs are a
  // complete answer and gained `status` and `mnemonic` behind them. Nothing separates an
  // under-specified list from a deliberately short one by count. The type is decidable
  // instead — an entity that declares money, on a page showing none of it, is not a
  // shorter page but a different one.
  const receipt = views.find(view => view.title === '收款记录').columns;
  assert.deepEqual(receipt, ['customerName', '收款时间', 'amount']);

  // Appended, never displacing: 菜品库 already names its currency field, so the rule is
  // a no-op there rather than a second copy of 售价.
  assert.deepEqual(views.find(view => view.title === '菜品库').columns,
    ['dishName', 'price', 'startDate']);
});

test('the request’s own navigation tree becomes the shell’s groups', () => {
  // A shell with thirty destinations in one flat column is what `navigation-shape.mjs`
  // calls short by a group list, and `sidebar-nav.tsx` refused to invent one by
  // clustering entity names — a guess presented as structure. This document does not
  // need one invented: it writes the tree out on a single 导航 line, and 55 of the 60
  // entries this compiler emits match a page in it, over 11 groups.
  const GROUPED = `${RANGE_PRD}
- 导航：宴会管理 > 收款记录；预订管理 > 菜品库；宴会管理；预订管理
`;
  const { navigation } = prdSurfaces(
    GROUPED, prdEntities(GROUPED), new Set(['finance']), prdStateMachines(GROUPED),
  );
  assert.equal(navigation.find(entry => entry.label === '收款记录').group, '宴会管理');
  assert.equal(navigation.find(entry => entry.label === '菜品库').group, '预订管理');

  // A bare group name with no `>` is the heading repeated, not a destination. Taking it
  // as one would put a page called 宴会管理 in the rail beside the heading of the same
  // name — this document lists all 11 of its groups that way, after the pairs.
  assert.ok(!navigation.some(entry => entry.label === '宴会管理'), 'a heading became a page');

  // And with no 导航 line the entries carry no group at all, rather than a placeholder
  // one: the rail then draws exactly the flat column it drew before.
  const { navigation: ungrouped } = prdSurfaces(
    RANGE_PRD, prdEntities(RANGE_PRD), new Set(['finance']), prdStateMachines(RANGE_PRD),
  );
  assert.deepEqual(ungrouped.filter(entry => 'group' in entry), []);
});

// The tree a PRD states in §3 rather than on a 导航 line. Cut from a 703-page replication
// PRD (`vata-prd/v1.1`, restaurant-chain merchant centre) whose payload shipped every one
// of its 703 destinations ungrouped: the capability table there has two kinds of row, a
// `CAP-X · 标签` row and a `module-<family>-<hash> · 页面` row, and nothing else in the
// document says which page sits under which capability.
const CAPABILITY_PRD = `# 连锁经营商户中心复刻系统 产品需求文档

## 2. 目标与范围

### 能力与模块地图

| 能力 | 说明 | 角色 | 需求 |
|---|---|---|---|
| \`CAP-GOV\` · 组织与基础治理 | 覆盖认证后导航中的组织与基础治理全部叶子页面。 | persona-system-admin，persona-auditor | REQ-CAP-GOV-GOVERNANCE |
| \`CAP-SUPPLY\` · 供应链运营 | 覆盖认证后导航中的供应链运营全部叶子页面。 | persona-supply-chain，persona-store-operator | REQ-CAP-SUPPLY-GOVERNANCE |
| \`CAP-SETTLE\` · 结算与财务对账 | 覆盖认证后导航中的结算与财务对账全部叶子页面。 | persona-finance，persona-auditor | REQ-CAP-SETTLE-GOVERNANCE |
| \`CAP-INTEGRATION\` · 金蝶财务集成 | 覆盖认证后导航中的金蝶财务集成全部叶子页面。 | persona-finance，persona-auditor | REQ-CAP-INTEGRATION-GOVERNANCE |
| \`module-basic-12ca3f58dc67\` · 员工账号叶子能力 | 独立实现、授权、验收和运营“员工账号”页面。 | persona-system-admin，persona-auditor | REQ-REPL-MODULE-BASIC-12CA3F58DC67 |
| \`module-supply-0ed434831664\` · 门店订货叶子能力 | 独立实现、授权、验收和运营“门店订货”页面。 | persona-supply-chain，persona-store-operator | REQ-REPL-MODULE-SUPPLY-0ED434831664 |
| \`module-ledger-9a1b2c3d4e5f\` · 对账单叶子能力 | 独立实现、授权、验收和运营“对账单”页面。 | persona-finance，persona-auditor | REQ-REPL-MODULE-LEDGER-9A1B2C3D4E5F |

## 4. 角色、职责与权限

| 角色 | 目标 | 职责 | 数据范围 |
|---|---|---|---|
| \`persona-system-admin\` · 系统管理员 | 配置平台 | 维护账号 | 全部数据 |
| \`persona-supply-chain\` · 供应链 | 订货 | 维护订货 | 供应链数据 |
| \`persona-finance\` · 财务 | 对账 | 核对 | 资金字段 |

## 5. 功能范围与系统操作

### REQ-REPL-MODULE-BASIC-12CA3F58DC67 · MUST

系统必须在 route-basic-12ca3f58dc67 提供独立的“员工账号”业务页面，覆盖其字段、动作、权限、异常和持久化边界。

- 所属能力：\`module-basic-12ca3f58dc67\`
- Persona：persona-system-admin；persona-auditor
- 输入/输出：输入：筛选条件；输出：账号, 姓名
- 引用：entity-basic-12ca3f58dc67；entity-audit-event

### REQ-REPL-MODULE-SUPPLY-0ED434831664 · MUST

系统必须在 route-supply-0ed434831664 提供独立的“门店订货”业务页面，覆盖其字段、动作、权限、异常和持久化边界。

- 所属能力：\`module-supply-0ed434831664\`
- Persona：persona-supply-chain
- 输入/输出：输入：筛选条件；输出：订货单号, 门店
- 引用：entity-supply-0ed434831664；entity-audit-event

### REQ-REPL-MODULE-LEDGER-9A1B2C3D4E5F · MUST

系统必须在 route-ledger-9a1b2c3d4e5f 提供独立的“对账单”业务页面，覆盖其字段、动作、权限、异常和持久化边界。

- 所属能力：\`module-ledger-9a1b2c3d4e5f\`
- Persona：persona-finance
- 输入/输出：输入：筛选条件；输出：单号
- 引用：entity-ledger-9a1b2c3d4e5f

## 6. 界面与路由

| 路由 | 用途 | 状态 | 视口 | 操作 |
|---|---|---|---|---|
| \`/basic/account\` | 提供员工账号的查询、维护、状态和异常处理。 | ready | desktop-observed | 查询；进入员工账号 |
| \`/finance/ledger\` | 提供对账单的查询、维护、状态和异常处理。 | ready | desktop-observed | 查询；进入对账单 |

## 7. 核心实体与字段

### 员工账号 · \`entity-basic-12ca3f58dc67\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`账号\` | string | 是 | 否 | internal | 账号。 |
| \`姓名\` | string | 是 | 否 | internal | 姓名。 |

### 门店订货 · \`entity-supply-0ed434831664\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`订货单号\` | string | 是 | 否 | internal | 订货单号。 |
| \`门店\` | string | 是 | 否 | internal | 门店。 |

### 对账单 · \`entity-ledger-9a1b2c3d4e5f\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`单号\` | string | 是 | 否 | internal | 单号。 |

### 审计事件 · \`entity-audit-event\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`事件名称\` | string | 是 | 否 | internal | 事件名称。 |
`;

test('§3’s capability table groups the rail when the document writes no 导航 line', () => {
  // The ids this document writes carry a hyphenated family — `module-basic-12ca3f58dc67`,
  // `route-supply-0ed434831664` — and the module-block patterns used to stop at the first
  // hyphen, so not one of the 703 §5 blocks was read: every page went through the
  // unrouted-entity path with no module, no capability and no group to take from it.
  assert.deepEqual(prdModules(CAPABILITY_PRD).map(module => [module.title, module.capability]), [
    ['员工账号', 'module-basic-12ca3f58dc67'],
    ['门店订货', 'module-supply-0ed434831664'],
    ['对账单', 'module-ledger-9a1b2c3d4e5f'],
  ]);
  const { groupOfModule, sources } = prdCapabilityGroups(CAPABILITY_PRD);
  // `supply` is `CAP-SUPPLY` by the family word its id carries.
  assert.equal(groupOfModule.get('module-supply-0ed434831664'), '供应链运营');
  // `basic` names no capability; the module shares its persona set with exactly one
  // capability row, `CAP-GOV`, and that is the parent.
  assert.equal(groupOfModule.get('module-basic-12ca3f58dc67'), '组织与基础治理');
  // `ledger` names no capability either, and two capabilities share its persona set —
  // a parent picked between them would be a guess presented as structure.
  assert.equal(groupOfModule.has('module-ledger-9a1b2c3d4e5f'), false);
  assert.deepEqual(sources, ['family', 'personas']);

  const { navigation, report } = prdSurfaces(
    CAPABILITY_PRD, prdEntities(CAPABILITY_PRD), new Set(['system-admin', 'supply-chain', 'finance']),
    prdStateMachines(CAPABILITY_PRD),
  );
  // A page §6 routes takes its module's capability; a page no route joins, whose entity
  // a module references, takes that module's — the unrouted half of the 703-page rail
  // had gone in with no group beside a routed half that had one.
  assert.equal(navigation.find(entry => entry.label === '员工账号').group, '组织与基础治理');
  assert.equal(navigation.find(entry => entry.label === '门店订货').group, '供应链运营');
  assert.equal('group' in navigation.find(entry => entry.label === '对账单'), false);
  assert.deepEqual(report.navigation, { grouped: 2, ungrouped: 2, groups: 2, sources: ['§3 family', '§3 personas'] });
});

// The third statement of the same tree: the hotel PRD writes the parent into the module
// row's 说明 cell — 「宴会管理下的独立叶子能力」, 59 of 59 rows — and its 导航 line still
// outranks it for any page both name.
test('a module row’s 「X下的独立叶子能力」 is a group, and the 导航 line still wins', () => {
  const { navigation } = prdSurfaces(PRD, prdEntities(PRD), new Set(['finance']), prdStateMachines(PRD));
  assert.equal(navigation.find(entry => entry.label === '菜品库').group, '预订管理');
  assert.equal(navigation.find(entry => entry.label === '收款记录').group, '宴会管理');
  const LINED = `${PRD}\n- 导航：财务 > 收款记录\n`;
  const { navigation: lined } = prdSurfaces(LINED, prdEntities(LINED), new Set(['finance']), prdStateMachines(LINED));
  assert.equal(lined.find(entry => entry.label === '收款记录').group, '财务');
  assert.equal(lined.find(entry => entry.label === '菜品库').group, '预订管理', '§3 fills in behind the line');
});

// See `MODULE_ROUTE_IDENTITY` in prd-payload.mjs. The three pages the measured hotel PRD
// underlines — 「禁止用通用列表、静态卡片或toast替代」 — are the three whose requirement
// blocks are not phrased 「系统必须在 route-x 提供独立的“T”业务页面」, so the title-keyed join
// missed all three and the delivered product answered 404 on every one of them.
test('a page block that names its route in 稳定身份 is a page, whatever its heading says', () => {
  const feast = prdModules(PRD).find(module => module.title === '宴会预订台');
  assert.ok(feast, 'the block states `web-route:` and §3 states its name');
  assert.equal(feast.route, 'route-03');
  assert.equal(feast.capability, 'module-03');
  assert.ok(feast.entities.includes('entity-deposit-transaction'));

  // And the route §6 declared for it now resolves to a View rather than to nothing.
  const { views, report } = surfaces();
  const view = views.find(entry => entry.route === '/feast');
  assert.ok(view, '/feast is a page, not a 404');
  assert.equal(view.entity, 'DepositTransaction');
  assert.ok(!report.unjoined.includes('/feast'));
});

test('§3 names every capability once, which is where a title-less block gets its name', () => {
  const titles = prdCapabilityTitles(PRD);
  assert.equal(titles.get('module-03'), '宴会预订台');
  assert.equal(titles.get('module-01'), '菜品库');
});
