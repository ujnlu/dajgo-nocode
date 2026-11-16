import { createHash } from 'node:crypto';
import { planContractSurfaces } from './plan-contract-surfaces.mjs';

// 这是一份白名单:不在上面的键,在 `domain-plan.json` 那一侧就不存在了。
//
// `evalAccess` 是评测入口的账号表(标识 + 口令 + 角色),服务端的 `router.ts` 用它对一次登录。
// 它必须在这里,而不能在 surface 或 experience 层:那两层最终会到浏览器,而口令不该到。
// 这一跳漏掉过一次——载荷、本地包、`final-app-definition.json` 三处都带着它,`domain-plan.json`
// 里是 null,而每一道门都绿:一份「服务端校验的登录」静静地退化成了一个身份选择器。
const DOMAIN_KEYS = [
  'auth',
  'evalAccess',
  'entities',
  'relationships',
  'stateMachines',
  'actions',
  'queries',
  'documents',
  'reports',
  'workflows',
  'rules',
  // 产品往外说话的两条声明。这是同一条链上的第四道白名单 —— `derive` 的 app 对象、这里、
  // `domain-plan.mjs` 的编译器、`projectContract` —— 而这一道是用单测找不出来的:前三道都
  // 直接吃 `app`,只有 `compileDomainPlan` 吃的是**这里投影出来的** domain 层。
  //
  // 漏掉的样子:`contract.ts`(浏览器)里两条声明齐全,`plan.ts`(服务端,真正负责发)里
  // 是两个空数组。产品看起来声明了飞书待办,而没有任何东西会发 —— 每一道静态门都是绿的。
  // 这是 scaffold 出真产物才看得见的那一类,不是单测。
  'integrations',
  'reminders',
];

const SURFACE_PRESENTATION_KEYS = new Set([
  'type',
  'title',
  'columns',
  'layout',
  'composition',
  'presentation',
  'density',
  'spacing',
  'variant',
  'semanticVariant',
  'cardVariant',
  'visual',
  'theme',
  'primaryColor',
  'children',
  'tabs',
  'primary',
  'secondary',
]);

const EXPERIENCE_VIEW_KEYS = [
  'title',
  'columns',
  'layout',
  'composition',
  'presentation',
  'density',
  'spacing',
  'variant',
  'semanticVariant',
  'cardVariant',
  'visual',
];

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableValue(value[key])]));
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(stableValue(value))).digest('hex');
}

function withDigest(value) {
  return { ...value, sha256: digest(value) };
}

function withoutDigest(value) {
  const { sha256: _sha256, ...rest } = value ?? {};
  return rest;
}

function identifier(item) {
  if (typeof item === 'string') return item;
  return item?.id ?? item?.name ?? null;
}

function identifiers(items) {
  const values = Array.isArray(items) ? items : Object.entries(items ?? {}).map(([id, item]) => ({ id, ...item }));
  return [...new Set(values.map(identifier).filter(Boolean))].sort((left, right) => left.localeCompare(right));
}

function materializeBooleanAccessRoles(app) {
  const roles = app.roles;
  if (!roles || typeof roles !== 'object' || Array.isArray(roles)) return roles ?? {};
  const sourceRoles = roles.roles ?? roles;
  const views = Array.isArray(app.views) ? app.views : [];
  const navigation = Array.isArray(app.navigation) ? app.navigation : [];
  const viewsById = new Map(views.map(view => [view?.id, view]));
  const materialized = Object.fromEntries(Object.entries(sourceRoles).map(([roleId, role]) => {
    if (role?.access !== true) return [roleId, role];
    const reachableViews = navigation
      .filter(item => Array.isArray(item?.roles) && item.roles.includes(roleId))
      .map(item => viewsById.get(item.view ?? item.viewId))
      .filter(Boolean);
    const roleViews = views.filter(view =>
      Array.isArray(view?.roles) && view.roles.includes(roleId),
    );
    const entities = { ...(role.entities ?? {}) };
    for (const view of [...reachableViews, ...roleViews]) {
      if (typeof view.entity !== 'string') continue;
      const existing = entities[view.entity];
      const current = existing && typeof existing === 'object' && !Array.isArray(existing)
        ? existing
        : {};
      const ownerScoped = [...reachableViews, ...roleViews].some(candidate =>
        candidate?.entity === view.entity
        && typeof candidate.where === 'string'
        && /\buser\./u.test(candidate.where),
      );
      const canCreate = roleViews.some(candidate =>
        candidate?.entity === view.entity && candidate.type === 'EntityForm',
      );
      entities[view.entity] = {
        read: true,
        create: canCreate,
        update: false,
        delete: false,
        ...(ownerScoped ? { scope: 'own' } : {}),
        ...current,
      };
    }
    const { access: _ambiguousAccess, ...definition } = role;
    return [roleId, { ...definition, entities }];
  }));
  return roles.roles ? { ...roles, roles: materialized } : materialized;
}

function projectRoles(roles) {
  if (!roles || typeof roles !== 'object') return roles ?? {};
  if (Array.isArray(roles)) {
    return roles.map(role => {
      const { views: _views, ...definition } = role ?? {};
      return stableValue(definition);
    });
  }
  const sourceRoles = roles.roles ?? roles;
  const projectedRoles = Object.fromEntries(Object.entries(sourceRoles).map(([id, role]) => {
    const { views: _views, ...definition } = role ?? {};
    return [id, stableValue(definition)];
  }));
  return roles.roles
    ? stableValue({ ...roles, roles: projectedRoles })
    : stableValue(projectedRoles);
}

function roleVisibility(roles) {
  const sourceRoles = Array.isArray(roles)
    ? roles.map(role => [identifier(role), role])
    : Object.entries(roles?.roles ?? roles ?? {});
  const visible = new Map();
  for (const [roleId, role] of sourceRoles) {
    if (!roleId) continue;
    for (const [viewId, granted] of Object.entries(role?.views ?? {})) {
      if (granted !== true) continue;
      const roleIds = visible.get(viewId) ?? [];
      roleIds.push(roleId);
      visible.set(viewId, roleIds);
    }
  }
  return new Map([...visible].map(([viewId, roleIds]) => [viewId, roleIds.sort()]));
}

function surfaceDefinition(view) {
  return stableValue(Object.fromEntries(
    Object.entries(view ?? {}).filter(([key]) => !SURFACE_PRESENTATION_KEYS.has(key)),
  ));
}

function actionIds(actions, knownActionIds) {
  return [...new Set((Array.isArray(actions) ? actions : [])
    .map(action => typeof action === 'string' ? action : (action?.actionId ?? action?.id))
    .filter(actionId => actionId && knownActionIds.has(actionId)))].sort();
}

function targetViewIds(value) {
  if (Array.isArray(value)) return [...new Set(value.flatMap(targetViewIds))].sort();
  if (!value || typeof value !== 'object') return [];
  return [...new Set(Object.entries(value).flatMap(([key, child]) =>
    ['targetView', 'view', 'viewId'].includes(key) && typeof child === 'string'
      ? [child]
      : targetViewIds(child)))].sort();
}

function createDomainContract(appDefinition) {
  const app = appDefinition?.app ?? {};
  const projectedApp = { id: app.id ?? appDefinition?.name ?? 'app' };
  if (app.locale !== undefined) projectedApp.locale = stableValue(app.locale);
  for (const key of DOMAIN_KEYS) {
    if (app[key] !== undefined) projectedApp[key] = stableValue(app[key]);
  }
  projectedApp.roles = projectRoles(materializeBooleanAccessRoles(app));
  return withDigest({
    schemaVersion: 1,
    audience: appDefinition?.audience ?? null,
    app: stableValue(projectedApp),
  });
}

function createSurfaceContract(appDefinition) {
  const app = appDefinition?.app ?? {};
  const planned = planContractSurfaces(app);
  const navigation = Array.isArray(app.navigation) ? app.navigation : [];
  const reachableIds = new Set(navigation.map(item => item?.view ?? item?.viewId).filter(Boolean));
  const navRoles = new Map(navigation.map(item => [
    item?.view ?? item?.viewId,
    Array.isArray(item?.roles) ? [...item.roles].sort() : [],
  ]));
  const knownActionIds = new Set(identifiers(app.actions));
  const visibleByRole = roleVisibility(app.roles);
  const surfaces = planned.surfaces.map(surface => {
    const definition = surfaceDefinition(surface.definition);
    const visibleToRoles = [...new Set([
      ...(visibleByRole.get(surface.id) ?? []),
      ...(navRoles.get(surface.id) ?? []),
    ])].sort();
    return stableValue({
      id: surface.id,
      routeId: surface.routeId,
      parentId: surface.parentId,
      placement: surface.placement,
      requiredReachability: reachableIds.has(surface.id),
      ...(surface.entity ? { entity: surface.entity } : {}),
      ...(typeof surface.definition?.query === 'string' ? { query: surface.definition.query } : {}),
      ...(actionIds(surface.definition?.actions, knownActionIds).length > 0
        ? { actionIds: actionIds(surface.definition.actions, knownActionIds) }
        : {}),
      ...(visibleToRoles.length > 0 ? { visibleToRoles } : {}),
      targetViewIds: targetViewIds(surface.definition),
      definition,
    });
  }).sort((left, right) => left.id.localeCompare(right.id));
  return withDigest({
    schemaVersion: 1,
    appId: app.id ?? appDefinition?.name ?? 'app',
    surfaces,
  });
}

function createExperienceSeed(appDefinition) {
  const app = appDefinition?.app ?? {};
  const planned = planContractSurfaces(app);
  const projectedApp = {};
  for (const key of ['name', 'subtitle', 'layout', 'theme', 'primaryColor']) {
    if (app[key] !== undefined) projectedApp[key] = stableValue(app[key]);
  }
  const views = planned.surfaces.map(surface => {
    const view = surface.definition ?? {};
    const projected = { id: surface.id, component: surface.type };
    for (const key of EXPERIENCE_VIEW_KEYS) {
      if (view[key] !== undefined) projected[key] = stableValue(view[key]);
    }
    return stableValue(projected);
  }).sort((left, right) => left.id.localeCompare(right.id));
  const navigation = (Array.isArray(app.navigation) ? app.navigation : [])
    .map((item, order) => ({
      viewId: item?.view ?? item?.viewId,
      ...(item?.label !== undefined ? { label: item.label } : {}),
      order,
    }))
    .filter(item => typeof item.viewId === 'string');
  return withDigest({
    schemaVersion: 1,
    appId: app.id ?? appDefinition?.name ?? 'app',
    app: stableValue(projectedApp),
    views,
    navigation,
  });
}

function createScopeIndex({ domain, surface, experience }) {
  const app = domain.app ?? {};
  const roleSource = app.roles?.roles ?? app.roles ?? {};
  return withDigest({
    schemaVersion: 1,
    contractDigests: {
      domain: domain.sha256,
      surface: surface.sha256,
      experience: experience.sha256,
    },
    keys: {
      entities: identifiers(app.entities),
      surfaces: surface.surfaces.map(item => item.id).sort(),
      actions: identifiers(app.actions),
      queries: identifiers(app.queries),
      workflows: identifiers(app.workflows),
      roles: identifiers(roleSource),
    },
  });
}

export function createContractLayerProjections(appDefinition) {
  const domain = createDomainContract(appDefinition);
  const surface = createSurfaceContract(appDefinition);
  const experience = createExperienceSeed(appDefinition);
  const scope = createScopeIndex({ domain, surface, experience });
  return { domain, surface, experience, scope };
}

function assertDigest(name, contract) {
  if (!contract || contract.sha256 !== digest(withoutDigest(contract))) {
    throw new Error(`CONTRACT_LAYER_INVALID: ${name} digest is stale`);
  }
}

function assertKnown(kind, id, known, surfaceId) {
  if (id && !known.has(id)) {
    throw new Error(`CONTRACT_LAYER_INVALID: surface ${surfaceId} references unknown ${kind} ${id}`);
  }
}

export function validateContractLayerProjections(input) {
  const { appDefinition, domain, surface, experience, scope } = input;
  const domainApp = domain?.app ?? {};
  const entityIds = new Set(identifiers(domainApp.entities));
  const queryIds = new Set(identifiers(domainApp.queries));
  const actionIdSet = new Set(identifiers(domainApp.actions));
  const roleIds = new Set(identifiers(domainApp.roles?.roles ?? domainApp.roles));
  const surfaceIds = new Set((surface?.surfaces ?? []).map(item => item.id));

  for (const item of surface?.surfaces ?? []) {
    assertKnown('entity', item.entity, entityIds, item.id);
    assertKnown('query', item.query, queryIds, item.id);
    for (const actionId of item.actionIds ?? []) assertKnown('action', actionId, actionIdSet, item.id);
    for (const roleId of item.visibleToRoles ?? []) assertKnown('role', roleId, roleIds, item.id);
    for (const targetViewId of item.targetViewIds ?? []) {
      assertKnown('View', targetViewId, surfaceIds, item.id);
    }
  }
  for (const item of experience?.views ?? []) assertKnown('View', item.id, surfaceIds, item.id);
  for (const item of experience?.navigation ?? []) {
    assertKnown('View', item.viewId, surfaceIds, item.viewId);
  }

  for (const [name, contract] of Object.entries({ domain, surface, experience, scope })) {
    assertDigest(name, contract);
  }
  const expected = createContractLayerProjections(appDefinition);
  for (const name of ['domain', 'surface', 'experience', 'scope']) {
    if (expected[name].sha256 !== input[name].sha256) {
      throw new Error(`CONTRACT_LAYER_INVALID: ${name} projection is stale`);
    }
  }
  if (
    scope.contractDigests?.domain !== domain.sha256
    || scope.contractDigests?.surface !== surface.sha256
    || scope.contractDigests?.experience !== experience.sha256
  ) {
    throw new Error('CONTRACT_LAYER_INVALID: scope contract digests are stale');
  }
  return {
    entities: entityIds.size,
    surfaces: surfaceIds.size,
    experienceViews: experience.views.length,
    scopeKeys: Object.values(scope.keys ?? {}).flat().length,
  };
}
