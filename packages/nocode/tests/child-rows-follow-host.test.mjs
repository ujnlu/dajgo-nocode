// 能读宿主行的人就能读它的子行;租户实体自己那一行对站在里面的人可读;继承作用域时宿主的
// 关系列按身份拼写。三条都来自同一份外部评审(2026-09-09,经销商销售台)的 D0 blocker
// 「core.personel-detail.children-hidden」及其复现:管理员替业务员补录的商品行,业务员打开
// 自己的单看到 0 行;门店经理对经销商表 `scope: "tenant"` 一行都读不到。
//
// 沙箱装配与 `cross-scope-write.test.mjs` 同一套:`allowed()` 及其依赖的判据原样从出货源码
// 装进来,数据库/状态机/业务规则给「不拦」的替身,任何一次为真只能来自授权判据本身。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const rules = await import(pathToFileURL(path.join(DOMAIN, 'actor-subject.ts')).href);
const REPOSITORY = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');

function fnSource(name) {
  const body = REPOSITORY.match(new RegExp(`\\n(?:export )?function ${name}\\([\\s\\S]*?\\n\\}`, 'u'))?.[0];
  assert.ok(body, `repository.ts 里找不到 \`${name}\``);
  return stripTypeScriptTypes(body.replace(/^\s*export /u, '\n'));
}

function shipped({ entities, policies, rows }) {
  const domainPlan = { policies, entities, stateMachines: [], actions: [] };
  const byName = name => entities.find(entity => entity.name === name);
  const readRow = (entity, id) => (rows[entity] ?? []).find(row => row.id === id);
  const readByIdentity = (entity, value) => {
    const spec = typeof entity === 'string' ? byName(entity) : entity;
    const matched = (rows[spec?.name] ?? []).filter(row => String(row[spec?.primaryField] ?? '') === value);
    return matched.length === 1 ? matched[0] : undefined;
  };
  const sandbox = {
    scopedGrantAllows: rules.scopedGrantAllows,
    scopedPermissionValue: rules.scopedPermissionValue,
    roleEntityGrant: rules.roleEntityGrant,
    declaredScopeFields: rules.declaredScopeFields,
    demoTenantIdentity: rules.demoTenantIdentity,
    relationTargetOf: rules.relationTargetOf,
    inheritedScopeOf: rules.inheritedScopeOf,
    requiredHostReferences: rules.requiredHostReferences,
    domainPlan,
    ROLE_DEFINITIONS: new Map(),
    ENTITY_MACHINES: new Map(),
    businessRules: {},
    mutationAuthorized: base => base,
    accountManagementProblem: () => null,
    closedBy: () => null,
    machinesFor: () => [],
    entityPlan: name => byName(name) ?? { name, fields: [] },
    read: readRow,
    readByIdentity,
    rowsOf: name => rows[name] ?? [],
  };
  const names = ['roleDefinition', 'permissionFor', 'isScopedPermission', 'parentScopeAllowed',
    'scopeReferenceIdentity', 'scopeIdentityRecord', 'scopeIdentityActor', 'scopeReferenceRowId',
    'scopeRowIdRecord', 'scopeRowIdActor', 'identityUnique', 'relationTargetName', 'scopeConflict',
    'scopeTargetEntities', 'rowIsActorTenant',
    'actorTenantRow', 'ownScopeRow', 'hostRowsReadable', 'allowed'];
  const source = [...names.map(fnSource), '({ allowed, scopeConflict, actorTenantRow })'].join('\n');
  return runInNewContext(source, sandbox, { filename: path.join(DOMAIN, 'repository.ts') });
}

const plain = name => ({ name, label: name, sourceType: 'text', logicalType: 'text', nullable: false });
const relation = (name, entity) => ({ name, label: name, sourceType: 'relation', logicalType: 'relation', relation: entity, nullable: false });

// Dealer 是作用域本身;Sale 带作用域关系列;SaleItem 由必填引用挂在 Sale 上,自己没有作用域列。
const ENTITIES = [
  { name: 'Dealer', label: 'Dealer', primaryField: 'dealerName', fields: [plain('dealerName')] },
  { name: 'Personel', label: 'Personel', primaryField: 'fullName', fields: [plain('fullName'), relation('dealer', 'Dealer')] },
  { name: 'Sale', label: 'Sale', primaryField: 'saleNo', fields: [plain('saleNo'), relation('dealer', 'Dealer')] },
  { name: 'SaleItem', label: 'SaleItem', primaryField: 'lineLabel', fields: [plain('lineLabel'), relation('sale', 'Sale')] },
];
const POLICIES = [{
  kind: 'role', id: 'personel',
  definition: {
    subject: { entity: 'Personel', roleField: 'role', tenantField: 'dealer' },
    entities: {
      Dealer: { read: true, scope: 'tenant' },
      Sale: { read: true, create: true, scope: 'own' },
      SaleItem: { read: true, scope: 'own' },
    },
  },
}];
const DEALER = '博斯普鲁斯汽车';
const ROWS = {
  Dealer: [{ id: 'initial-dealer-1', dealerName: DEALER }, { id: 'initial-dealer-2', dealerName: '安卡拉中央车行' }],
  Personel: [{ id: 'initial-personel-1', fullName: '冯文杰', dealer: DEALER, _tenantId: rules.demoTenantIdentity(DEALER) }],
  Sale: [
    // 表单建的:关系列存的是目标行的 id,租户戳是演员的归一身份 —— 两种拼法,同一家店。
    { id: 'sale-mine', saleNo: 'S-1', dealer: 'initial-dealer-1', _ownerId: 'persona-personel', _tenantId: rules.demoTenantIdentity(DEALER) },
    { id: 'sale-theirs', saleNo: 'S-2', dealer: 'initial-dealer-2', _ownerId: 'persona-other', _tenantId: rules.demoTenantIdentity('安卡拉中央车行') },
  ],
  SaleItem: [
    // 管理员(无租户)替业务员补录的两行:归属是管理员,租户戳空。
    { id: 'item-under-mine', lineLabel: 'L-1', sale: 'sale-mine', _ownerId: 'persona-developer' },
    { id: 'item-under-theirs', lineLabel: 'L-2', sale: 'sale-theirs', _ownerId: 'persona-developer' },
    // 孤儿行:没有宿主可借,答案不变(读不到)。
    { id: 'item-orphan', lineLabel: 'L-3', sale: '', _ownerId: 'persona-developer' },
  ],
};
const ACTOR = { id: 'persona-personel', role: 'personel', tenantId: rules.demoTenantIdentity(DEALER), subjectId: 'initial-personel-1' };
const ask = () => shipped({ entities: ENTITIES, policies: POLICIES, rows: ROWS });

test('own 口径的子行:能读宿主就能读,别人建的也一样;别人的宿主下面的读不到;孤儿行读不到', () => {
  const { allowed } = ask();
  assert.equal(allowed(ACTOR, 'Sale', 'read', ROWS.Sale[0]), true, '自己的单先得读得到');
  assert.equal(allowed(ACTOR, 'SaleItem', 'read', ROWS.SaleItem[0]), true, '管理员在我的单下补的商品行');
  assert.equal(allowed(ACTOR, 'SaleItem', 'read', ROWS.SaleItem[1]), false, '别人单下的商品行');
  assert.equal(allowed(ACTOR, 'SaleItem', 'read', ROWS.SaleItem[2]), false, '没有宿主的行不借');
});

test('继承作用域时宿主的关系列按身份拼写:表单存 id 的宿主不再被判成另一家店', () => {
  const { scopeConflict } = ask();
  assert.equal(scopeConflict(ACTOR, 'SaleItem', ROWS.SaleItem[0]), false, 'id 拼法的宿主与身份拼法的演员是同一家店');
  assert.equal(scopeConflict(ACTOR, 'SaleItem', ROWS.SaleItem[1]), true, '真的另一家店仍然冲突');
});

test('租户实体自己那一行:裸 tenant 授权对站在里面的人成立,对别的店不成立', () => {
  const { allowed, actorTenantRow } = ask();
  assert.equal(allowed(ACTOR, 'Dealer', 'read', ROWS.Dealer[0]), true, '自己的经销商');
  assert.equal(allowed(ACTOR, 'Dealer', 'read', ROWS.Dealer[1]), false, '别家经销商');
  // 沙箱里造的对象跨 realm,原型不同 —— 比字段,不比引用。
  assert.deepEqual({ ...actorTenantRow(ACTOR) }, { entity: 'Dealer', id: 'initial-dealer-1', label: DEALER });
});

test('作用域列不绑定:写入语义不变,跨作用域的写照旧被拒而不是被静默改写', () => {
  // 经理在新建时选到别家门店那条 blocker 修在读的那一头(`ownScopeRow` 让他只读得到自己那家,
  // 选择器里本来就只有一项)。绑定会静默覆盖客户端送来的值,而这个仓库对跨作用域的写一直是
  // 拒绝 —— forge 的 `row-scope-two-spellings` 钉着它,两处不能各说各话。
  const plan = { policies: POLICIES, entities: ENTITIES };
  assert.deepEqual(rules.actorBoundRelationFields(plan, ENTITIES[2], 'personel'), [],
    'Sale.dealer 指向作用域实体,不绑定');
  const { scopeConflict } = ask();
  assert.equal(scopeConflict(ACTOR, 'Sale', ROWS.Sale[1]), true, '别家的单仍然是跨作用域');
});
