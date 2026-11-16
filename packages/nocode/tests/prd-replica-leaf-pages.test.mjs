// A replication PRD — 338 leaf routes written `/replica/<family>-<hash>`, one `entity-<family>-<hash>`
// each, §17 acceptance cases stating every page's field and operation contract, §8 relating
// every table to 经营组织 through `组织ID`, §9 giving every machine the same four words.
//
// Measured (2026-09-08, 703-entity restaurant-chain merchant centre, scored 0.246 on the
// Fullstack Stage2 route): the compiler joined 0 of 338 routes, emitted `createdAt` on 171
// entities (`payload-lint` block), left 365 of 366 entities with no relation and no tenant
// column (`tenant_id` NULL on 3,675 rows — the one Blocker), coloured no lifecycle, and
// listed 43% of the contracted fields. Every one of those was in the document.
//
// The fixture is a cut of that document's shape, not the document.

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import {
  leafTitle, operationKind, prdAcceptanceContracts, prdDeclaredRelations, prdFieldName, prdPayload,
  prdSurfaceSections,
} from '../scripts/prd-payload.mjs';
import { requestFieldTables } from '../scripts/request-fields.mjs';

const PRD = `# 连锁经营商户中心复刻系统 产品需求文档

## 2. 目标与范围

### 能力与模块地图

| 能力 | 说明 | 角色 | 需求 |
|---|---|---|---|
| \`CAP-GOV\` · 组织与基础治理 | 覆盖认证后导航中的组织与基础治理全部叶子页面。 | persona-system-admin，persona-auditor | REQ-CAP-GOV |
| \`CAP-BUSINESS\` · 营业交易运营 | 覆盖认证后导航中的营业交易运营全部叶子页面。 | persona-store-operator，persona-operations-manager | REQ-CAP-BUSINESS |
| \`module-basic-12ca3f58dc67\` · 员工账号叶子能力 | 独立实现、授权、验收和运营“员工账号”页面。 | persona-system-admin，persona-auditor | REQ-REPL-MODULE-BASIC-12CA3F58DC67-8C0BEB97 |
| \`module-business-1c2a1f256ad7\` · 营业目标叶子能力 | 独立实现、授权、验收和运营“营业目标”页面。 | persona-store-operator，persona-operations-manager | REQ-REPL-MODULE-BUSINESS-1C2A1F256AD7-3CE1B0E6 |

## 4. 角色与权限

| 角色 | 目标 | 职责 | 数据范围 |
|---|---|---|---|
| \`persona-system-admin\` · 系统管理员 | 配置组织 | 配置组织、账号、权限和平台参数 | 全组织配置范围 |
| \`persona-store-operator\` · 门店运营人员 | 处理门店营业 | 处理门店营业、商品、菜单和日常任务 | 所辖门店范围 |
| \`persona-operations-manager\` · 总部运营经理 | 制定策略 | 制定经营策略并监督多门店执行 | 所辖品牌与组织范围 |
| \`persona-auditor\` · 审计与风控人员 | 查看日志 | 查看日志、异常、权限和关键业务留痕 | 只读审计范围 |

## 5. 功能需求

### REQ-REPL-MODULE-BASIC-12CA3F58DC67-8C0BEB97 · MUST

系统必须为“员工账号”页面提供独立实现。

- 所属能力：\`module-basic-12ca3f58dc67\`
- Persona：persona-system-admin，persona-auditor
- 引用：entity-basic-12ca3f58dc67；entity-organization

### REQ-REPL-MODULE-BUSINESS-1C2A1F256AD7-3CE1B0E6 · MUST

系统必须为“营业目标”页面提供独立实现。

- 所属能力：\`module-business-1c2a1f256ad7\`
- Persona：persona-store-operator，persona-operations-manager
- 引用：entity-business-1c2a1f256ad7；entity-organization

## 6. 页面与交互

### 营业交易运营工作台 · \`surface-cap-business\`

- 角色：persona-store-operator，persona-operations-manager
- 导航：全局主导航→能力分组→叶子页面，逐级展开与返回

| 路由 | 用途 | 状态 | 视口 | 操作 |
|---|---|---|---|---|
| \`/replica/business-1c2a1f256ad7\` | 独立承载营业目标的查询、操作、状态和异常处理 | loading；ready；empty；error；denied | desktop>=1280；tablet>=768；mobile>=375 | 查看历史数据；批量导入；查询；重置；设置 |

### 组织与基础治理工作台 · \`surface-cap-gov\`

- 角色：persona-system-admin，persona-auditor
- 导航：全局主导航→能力分组→叶子页面，逐级展开与返回

| 路由 | 用途 | 状态 | 视口 | 操作 |
|---|---|---|---|---|
| \`/replica/basic-12ca3f58dc67\` | 独立承载员工账号的查询、操作、状态和异常处理 | loading；ready；empty；error；denied | desktop>=1280；tablet>=768；mobile>=375 | 新增员工账号；导入账号；导出；批量修改账号；查询；高级筛选；重置；重置账号&密码 |

## 7. 数据模型

### 经营组织 · \`entity-organization\`

品牌、公司、区域、门店和仓库等经营数据的统一租户与权限边界。

- Owner：platform-domain-owner
- 租户范围：平台租户内的组织树、品牌和门店授权

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`组织ID\` | string | 是 | 是 | internal | 组织稳定标识 |
| \`组织名称\` | string | 是 | 否 | internal | 组织展示名称 |
| \`组织类型\` | string | 是 | 否 | internal | 品牌、公司、区域、门店或仓库 |
| \`状态\` | string | 是 | 否 | internal | 组织启停状态 |

### 员工账号记录 · \`entity-basic-12ca3f58dc67\`

支撑“员工账号”页面的数据合同。

- Owner：cap-gov-domain-owner
- 租户范围：按租户、组织树、品牌与门店权限过滤

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`记录ID\` | string | 是 | 是 | internal | 实体稳定标识 |
| \`组织ID\` | string | 是 | 否 | internal | 数据租户与组织范围 |
| \`员工姓名\` | string | 是 | 否 | internal | 员工账号页面观察字段：员工姓名 |
| \`手机号\` | string | 否 | 否 | restricted | 员工账号页面观察字段：手机号 |
| \`登录账号\` | string | 否 | 否 | internal | 员工账号页面观察字段：登录账号 |
| \`账号来源\` | string | 否 | 否 | internal | 员工账号页面观察字段：账号来源 |
| \`角色\` | string | 否 | 否 | internal | 员工账号页面观察字段：角色 |
| \`所属组织\` | string | 否 | 否 | internal | 员工账号页面观察字段：所属组织 |
| \`适用组织\` | string | 否 | 否 | internal | 员工账号页面观察字段：适用组织 |
| \`状态\` | string | 否 | 否 | internal | 员工账号页面观察字段：状态 |
| \`创建时间\` | datetime | 否 | 否 | internal | 员工账号页面观察字段：创建时间 |
| \`更新时间\` | datetime | 否 | 否 | internal | 员工账号页面观察字段：更新时间 |

### 营业目标记录 · \`entity-business-1c2a1f256ad7\`

支撑“营业目标”页面的数据合同。

- Owner：cap-business-domain-owner
- 租户范围：按租户、组织树、品牌与门店权限过滤

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`记录ID\` | string | 是 | 是 | internal | 实体稳定标识 |
| \`组织ID\` | string | 是 | 否 | internal | 数据租户与组织范围 |
| \`目标名称\` | string | 是 | 否 | internal | 营业目标页面观察字段：目标名称 |
| \`目标金额\` | decimal | 否 | 否 | internal | 营业目标页面观察字段：目标金额 |
| \`完成率\` | decimal | 否 | 否 | internal | 营业目标页面观察字段：完成率 |
| \`门店数\` | integer | 否 | 否 | internal | 营业目标页面观察字段：门店数 |
| \`状态\` | string | 否 | 否 | internal | 营业目标页面观察字段：状态 |
| \`创建时间\` | datetime | 否 | 否 | internal | 营业目标页面观察字段：创建时间 |
| \`更新时间\` | datetime | 否 | 否 | internal | 营业目标页面观察字段：更新时间 |

## 8. 实体关系

### 完整关系清单

| 来源 | 关系 | 目标 | 基数 | 必需 | 外键 | 约束 |
|---|---|---|---|---:|---|---|
| \`entity-basic-12ca3f58dc67\` | 员工账号数据归属于一个经营组织 | \`entity-organization\` | N:1 | 是 | \`组织ID\` | 跨租户引用禁止 |
| \`entity-business-1c2a1f256ad7\` | 营业目标数据归属于一个经营组织 | \`entity-organization\` | N:1 | 是 | \`组织ID\` | 跨租户引用禁止 |
| \`entity-business-1c2a1f256ad7\` | 营业目标与同一能力内的消息管理通过业务引用联动 | \`entity-business-340dba41c0dc\` | N:N | 否 | \`关联记录ID\` | 只允许引用同租户数据 |

## 9. 生命周期

对存在状态或可操作的实体统一定义草稿、生效、停用、归档状态机。

### \`entity-basic-12ca3f58dc67\` 状态机

- 初始状态：\`draft\`
- 终态：archived
- 全部状态：draft；active；disabled；archived

| 转换 | 触发 | 角色 | Guard | 结果 | 拒绝 |
|---|---|---|---|---|---|
| \`draft → active\` | 保存并启用 | persona-system-admin | 必填字段校验通过 | 生成可查询的生效版本 | 字段错误时保持草稿 |
| \`active → disabled\` | 停用 | persona-system-admin | 不存在运行中依赖 | 停止新业务引用 | 存在依赖时拒绝 |
| \`disabled → archived\` | 归档 | persona-system-admin | 满足保留策略 | 从默认列表隐藏 | 法定保留不满足时拒绝 |

## 17. 端到端验收

### accept-repl-module-basic-12ca3f58dc67-8c0beb97 · 员工账号叶子页面可独立实现与验收

- 类型：happy-path
- 关联需求：REQ-REPL-MODULE-BASIC-12CA3F58DC67-8C0BEB97
- Given：使用有权访问目标组织的角色登录，进入路由 RT-MOD-12CA3F58DC67
- When：执行“新增员工账号”并观察页面状态
- Then：页面展示字段合同（员工姓名, 手机号, 登录账号, 账号来源, 角色, 所属组织, 适用组织, 状态）；提供操作合同（新增员工账号, 导入账号, 导出, 批量修改账号, 更多, 查询, 高级筛选, 重置, 重置账号&密码）；不得显示其他租户数据；错误可定位且不会静默失败

### accept-repl-module-business-1c2a1f256ad7-3ce1b0e6 · 营业目标叶子页面可独立实现与验收

- 类型：happy-path
- 关联需求：REQ-REPL-MODULE-BUSINESS-1C2A1F256AD7-3CE1B0E6
- Given：使用有权访问目标组织的角色登录，进入路由 RT-MOD-1C2A1F256AD7
- When：执行“查询”并观察页面状态
- Then：页面展示字段合同（目标名称, 目标金额, 状态）；提供操作合同（查看历史数据, 批量导入, 查询, 重置, 设置）；不得显示其他租户数据
`;

const compiled = () => prdPayload(PRD, { name: '连锁经营商户中心', locale: 'zh-CN' });
const entityOf = (payload, name) => payload.entities.find(entity => entity.name === name);

test('a system column never gets its name handed out, whatever label maps to it', () => {
  assert.equal(prdFieldName('创建时间'), 'createdTime');
  assert.equal(prdFieldName('更新时间'), 'updatedTime');
  assert.equal(prdFieldName('createdAt'), 'createdTime');
  assert.equal(prdFieldName('version'), 'versionNo');
  const { payload } = compiled();
  const reserved = new Set(['id', 'version', 'createdat', 'updatedat', 'ownerid', 'tenantid', 'entity']);
  const clashes = payload.entities.flatMap(entity => entity.fields
    .filter(field => reserved.has(String(field.name ?? '').toLowerCase()))
    .map(field => `${entity.name}.${field.name}`));
  assert.deepEqual(clashes, [], 'measured: 171 entities blocked on `createdAt` before this');
  const created = entityOf(payload, 'Basic12ca3f58dc67').fields.find(field => field.label === '创建时间');
  assert.equal(created.name, 'createdTime');
});

test('§8’s foreign key turns the column §7 declared into the relation the document states', () => {
  const relations = prdDeclaredRelations(PRD);
  assert.equal(relations.length, 3);
  assert.deepEqual(relations[0], {
    source: 'entity-basic-12ca3f58dc67', target: 'entity-organization', foreignKey: '组织ID',
    cardinality: 'N:1', required: true,
  });
  const { payload } = compiled();
  const staff = entityOf(payload, 'Basic12ca3f58dc67');
  const organization = staff.fields.find(field => field.label === '组织ID');
  assert.equal(organization.type, 'relation');
  assert.equal(organization.relationEntity, 'Organization');
  assert.equal(organization.required, true);
  // The N:N row names a column §7 never declared: nothing is invented for it.
  const business = entityOf(payload, 'Business1c2a1f256ad7');
  assert.equal(business.fields.find(field => field.label === '关联记录ID'), undefined);
  // The organisation's own 组织ID is its identity, not a self-reference.
  assert.equal(entityOf(payload, 'Organization').fields.find(field => field.label === '组织ID').type, 'text');
});

test('a 租户范围 line, or an id column defined as the tenant, is the tenant policy — and it scopes the grants', () => {
  const tables = requestFieldTables(PRD);
  assert.equal(tables.find(table => table.heading.includes('entity-basic-12ca3f58dc67')).tenantScoped, true);
  // Only the definition cell: a table with neither the line nor a tenant-defined column stays unscoped.
  const bare = requestFieldTables(`### 菜品 · \`entity-dish\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`菜品ID\` | string | 是 | 是 | internal | 菜品稳定标识 |
`);
  assert.equal(bare[0].tenantScoped, false);
  // And the line can say no.
  const platform = requestFieldTables(`### 字典 · \`entity-dict\`

- 租户范围：平台级，不隔离

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`字典ID\` | string | 是 | 是 | internal | 字典稳定标识 |
`);
  assert.equal(platform[0].tenantScoped, false);

  const { payload, report } = compiled();
  const staff = entityOf(payload, 'Basic12ca3f58dc67');
  const tenant = staff.fields.find(field => field.name === 'tenant');
  assert.ok(tenant, 'measured: 3,675 rows with tenant_id NULL and every role reading every organisation');
  assert.equal(tenant.derived, true);
  assert.equal(tenant.type, 'text');
  // 所辖门店范围 → scoped; 全组织配置范围 → not.
  assert.equal(payload.roles['store-operator'].entities.Business1c2a1f256ad7.scope, 'tenant');
  assert.equal(payload.roles.auditor.entities.Basic12ca3f58dc67.scope, 'tenant');
  assert.equal(payload.roles['system-admin'].entities.Basic12ca3f58dc67.scope, undefined);
  assert.deepEqual(report.globalScopeRoles, ['system-admin']);
});

test('the four lifecycle words §9 defines carry their polarity; any other machine stays uncoloured', () => {
  const { payload } = compiled();
  const status = entityOf(payload, 'Basic12ca3f58dc67').fields.find(field => field.name === 'status');
  assert.deepEqual(status.options, [
    { value: 'draft', label: '草稿', category: 'info' },
    { value: 'active', label: '生效', category: 'positive' },
    { value: 'disabled', label: '停用', category: 'negative' },
    { value: 'archived', label: '已归档', category: 'neutral' },
  ]);
  assert.equal(payload.actions.find(action => action.id === 'basic-12ca3f58dc67-to-disabled').label, '停用');
  const mixed = prdPayload(PRD.replace('全部状态：draft；active；disabled；archived', '全部状态：draft；active；escalated；archived')
    .replace('`active → disabled`', '`active → escalated`').replace('`disabled → archived`', '`escalated → archived`'),
  { name: 'x' }).payload;
  const half = entityOf(mixed, 'Basic12ca3f58dc67').fields.find(field => field.name === 'status');
  assert.ok(half.options.every(option => option.category === undefined),
    `a half-known machine must not be half-coloured: ${JSON.stringify(half.options)}`);
});

test('a route whose last segment is the entity id joins on that, with §17’s field contract as its columns', () => {
  assert.equal(leafTitle('员工账号叶子能力'), '员工账号');
  assert.equal(leafTitle('员工账号叶子页面可独立实现与验收'), '员工账号');
  assert.deepEqual([...prdAcceptanceContracts(PRD).keys()], ['basic-12ca3f58dc67', 'business-1c2a1f256ad7']);
  assert.deepEqual(prdSurfaceSections(PRD).get('/replica/basic-12ca3f58dc67').personas, ['system-admin', 'auditor']);

  const { payload, report } = compiled();
  assert.equal(report.surfaces.routes, 2);
  assert.equal(report.surfaces.joined, 2, 'measured: 0 of 338 on the title key');
  assert.deepEqual(report.surfaces.unjoined, []);
  assert.deepEqual(report.surfaces.joinedVia, { title: 0, slug: 2 });

  const staffPage = payload.views.find(view => view.route === '/replica/basic-12ca3f58dc67');
  assert.ok(staffPage);
  assert.equal(staffPage.entity, 'Basic12ca3f58dc67');
  assert.equal(staffPage.title, '员工账号');
  // Eight contracted fields, of which 手机号 is a phone (never seeded, never a column) and
  // the free-text ones without a vocabulary key are fields but not columns. Whatever is
  // left is more than the six the fallback would have capped at.
  assert.ok(staffPage.columns.includes('status'));
  assert.ok(staffPage.columns.includes('fullName') || staffPage.columns.includes('员工姓名'));
  assert.ok(!staffPage.columns.includes('mobile'));
  const nav = payload.navigation.find(entry => entry.view === staffPage.id);
  assert.equal(nav.group, '组织与基础治理', 'from §3 by the persona set the module row shares with CAP-GOV');
  assert.equal(payload.navigation.find(entry => entry.view === payload.views.find(view => view.route === '/replica/business-1c2a1f256ad7').id).group, '营业交易运营');
});

test('a declared column set is kept whole up to the router’s limit; only the undeclared fallback is capped at six', () => {
  const wide = prdPayload(PRD.replace(
    '页面展示字段合同（目标名称, 目标金额, 状态）',
    '页面展示字段合同（目标名称, 目标金额, 完成率, 门店数, 创建时间, 更新时间, 组织ID, 状态, 记录ID）',
  ), { name: 'x' }).payload;
  const page = wide.views.find(view => view.route === '/replica/business-1c2a1f256ad7');
  // 状态 (no machine on this entity) and 记录ID (free text, no vocabulary) are fields, not
  // columns — `fillable` keeps them off the page. The other seven all stay: one more than
  // the six the old slice kept.
  assert.ok(page.columns.length >= 7 && page.columns.length <= 16, JSON.stringify(page.columns));
  assert.ok(page.columns.includes('createdTime'));
  assert.ok(page.columns.includes('organizationId'));
});

test('operations the document names are counted by what a generated page can answer, and the domain verbs are listed', () => {
  assert.equal(operationKind('查询'), 'generic');
  assert.equal(operationKind('停用'), 'lifecycle');
  assert.equal(operationKind('重置账号&密码'), 'domain');
  const { report } = compiled();
  const { operations } = report.surfaces;
  assert.equal(operations.declared, operations.generic + operations.lifecycle + operations.domain);
  assert.ok(operations.generic >= 8);
  assert.deepEqual(operations.domainVerbs.map(row => row.verb).sort(),
    ['导入账号', '批量修改账号', '新增员工账号', '设置', '重置账号&密码'].sort());
});

test('the compiled payload passes payload-lint without a block', async () => {
  const root = await scratchDir('nocode-replica-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), PRD);
  const { payload } = compiled();
  const findings = await derivePrecheck(root, JSON.stringify(payload));
  const blocks = findings.filter(finding => finding.severity === 'block' || finding.severity === 'error');
  assert.deepEqual(blocks.map(finding => finding.code), [], JSON.stringify(blocks, null, 1).slice(0, 1500));
});
