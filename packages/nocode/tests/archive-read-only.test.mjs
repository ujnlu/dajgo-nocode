// 「同一 BanquetOrder 被投射成多个可以新建、编辑、删除的页面」「历史订单默认只读；修订需要明确
// 权限和审计记录」——一次验收评审的 P1。`commands()` 是按实体答的：某实体的角色授了三个动词，
// 它的每一页就都画三个，于是历史订单和活的订单页同权。
//
// 条件是「别处还有人维护这个实体」，这条件就是整条规则：一个实体唯一的那张页面，不管标题写不写
// 「历史」，都是它的维护页；降了它，记录就没有任何地方可改，而唯一的痕迹是
// `capabilities.unsurfaced`。
//
// 夹具沿用 `prd-surfaces.test.mjs` 的那一份，加两个模块：一个和活页共用实体（该降），一个是自己
// 实体上唯一的页面（不该降）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prdEntities, prdStateMachines, prdSurfaces } from '../scripts/prd-payload.mjs';

const FRAGMENT = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'template-fragment');

const PRD = `# 某酒店运营系统 产品需求文档

## 3. 能力地图

| 能力 | 说明 | 角色 | 需求 |
|---|---|---|---|
| \`module-01\` · 菜品库 | 预订管理下的独立叶子能力。 | persona-hotel-admin | REQ-REPL-MODULE-01 |
| \`module-02\` · 收款记录 | 宴会管理下的独立叶子能力。 | persona-finance | REQ-REPL-MODULE-02 |
| \`module-03\` · 宴会预订台 | 宴会预订台下的独立叶子能力。 | persona-finance | REQ-REPL-MODULE-03 |
| \`module-04\` · 历史收款记录 | 宴会管理下的独立叶子能力。 | persona-finance | REQ-REPL-MODULE-04 |
| \`module-05\` · 作废订单 | 系统管理下的独立叶子能力。 | persona-hotel-admin | REQ-REPL-MODULE-05 |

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

### REQ-REPL-MODULE-04 · MUST

系统必须在 route-04 提供独立的“历史收款记录”业务页面，覆盖其字段、动作、权限、异常和持久化边界。

- 所属能力：\`module-04\`
- Persona：persona-finance
- 输入/输出：输入：筛选条件；输出：客户姓名, 金额
- 引用：entity-deposit-transaction

### REQ-REPL-MODULE-05 · MUST

系统必须在 route-05 提供独立的“作废订单”业务页面，覆盖其字段、动作、权限、异常和持久化边界。

- 所属能力：\`module-05\`
- Persona：persona-hotel-admin
- 输入/输出：输入：筛选条件；输出：作废单号
- 引用：entity-void-order

## 6. 界面与路由

| 路由 | 用途 | 状态 | 视口 | 操作 |
|---|---|---|---|---|
| \`/reservation/food\` | 提供菜品库的查询、维护、状态和异常处理。 | loading；ready | desktop-observed | 查询；进入菜品库 |
| \`/banquet/receipt\` | 提供收款记录的查询、维护、状态和异常处理。 | loading；ready | desktop-observed | 查询；生成报表；进入收款记录 |
| \`/catering\` | 独立智能订餐工作台：按日期与餐段调度桌台。不得以普通列表替代。 | loading；ready | desktop-observed | 查询 |
| \`/banquet/receipt-history\` | 提供历史收款记录的查询。 | loading；ready | desktop-observed | 查询；进入历史收款记录 |
| \`/order/void\` | 提供作废订单的查询。 | loading；ready | desktop-observed | 查询；进入作废订单 |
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

### 作废订单 · \`entity-void-order\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`作废单号\` | string | 是 | 否 | internal | 作废单号。 |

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

const ROLES = {
  'hotel-admin': { entities: { VoidOrder: { read: true, create: true, update: true, delete: true } } },
  finance: { entities: { DepositTransaction: { read: true, create: true, update: true, delete: true } } },
};
const surfaces = () => prdSurfaces(
  PRD, prdEntities(PRD), new Set(['hotel-admin', 'finance', 'analyst']), prdStateMachines(PRD), ROLES,
);
const titled = (views, title) => views.find(view => view.title === title);

test('别处有人维护同一个实体时，归档页交出三个动词', () => {
  const { views } = surfaces();
  const live = titled(views, '收款记录');
  const archive = titled(views, '历史收款记录');
  assert.ok(live && archive, '两页都要在');
  assert.deepEqual(live.actions, ['create', 'update', 'delete'], '活页照旧');
  assert.equal(archive.actions, undefined, '归档页不再声明 CRUD');
  assert.equal(archive.readOnly, true);
});

test('一个实体唯一的那张页面不降级，哪怕标题写着「历史」', () => {
  const orphan = titled(surfaces().views, '作废订单');
  assert.ok(orphan);
  assert.deepEqual(orphan.actions, ['create', 'update', 'delete'],
    '降了它，这个实体就没有任何地方能维护了');
  assert.equal(orphan.readOnly, undefined);
});

test('报告点名降了哪几页——静默改权限不是修法', () => {
  assert.deepEqual(surfaces().report.readOnly.map(entry => entry.title), ['历史收款记录']);
});

test('用 readOnly 而不是空 actions：空数组在 forge 那边表示「没决定」，会被原样填回三个动词', () => {
  const archive = titled(surfaces().views, '历史收款记录');
  assert.ok(!('actions' in archive));
});

// 渲染器这一侧：一个 provider 罩住整棵子树，不是十二个 return 各写一遍。
//
// 收掉的不只是 CRUD。状态迁移和命名命令是按角色授权的、不在 View 的 `actions` 里，所以归档页
// 起初照样画得出「签约 / 开始服务 / 完成」——实测读数 `{banquet-order-to-signed:3, …}`，
// 加了这个 provider 之后是 `{}`，而 12 条记录仍然在页面上。
test('只读是整页的属性，所以在分发的外层声明一次', async () => {
  const renderer = await readFile(path.join(FRAGMENT, 'view-renderer/ViewRenderer.tsx'), 'utf8');
  assert.match(renderer, /<ReadOnlySurfaceProvider readOnly=\{view\.readOnly === true\}>/u);
  // 在 `RelationLabels` 外面：标签讲的是记录，这条讲的是这个面。
  assert.ok(renderer.indexOf('<ReadOnlySurfaceProvider') < renderer.indexOf('<RelationLabels'),
    'provider 要罩住整棵子树，包括从这一页打开的对话框');
  assert.match(renderer, /ReadOnlySurfaceProvider,?\s/u, '要从 @/business 导进来');
});
