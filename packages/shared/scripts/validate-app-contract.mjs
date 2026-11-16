import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BUILTIN_ACTIONS = new Set([
  'approve', 'archive', 'assign', 'create', 'delete', 'export', 'import',
  'read', 'review', 'submit', 'update',
]);

function idOf(value) {
  return value?.id ?? value?.name ?? value?.label;
}

function optionValues(field) {
  return new Set((field?.options ?? []).map(option =>
    typeof option === 'string' ? option : option?.value ?? option?.label).filter(Boolean));
}

function assertUnique(values, label, errors) {
  const seen = new Set();
  for (const value of values.filter(Boolean)) {
    if (seen.has(value)) errors.push(`Duplicate ${label}: ${value}`);
    seen.add(value);
  }
}

function collectViewRefs(value, inheritedEntity, refs) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectViewRefs(item, inheritedEntity, refs);
    return;
  }
  const entity = typeof value.entity === 'string' ? value.entity : inheritedEntity;
  if (entity) refs.entities.add(entity);
  if (entity && Array.isArray(value.fields)) {
    for (const field of value.fields) if (typeof field === 'string') refs.fields.push({ entity, field });
  }
  if (Array.isArray(value.actions)) {
    for (const action of value.actions) {
      const actionValue = typeof action === 'string' ? action : action?.id ?? action?.actionId;
      if (actionValue) refs.actions.add(actionValue);
    }
  }
  for (const child of Object.values(value)) collectViewRefs(child, entity, refs);
}

const PRESENTATION_ONLY_VIEW_KEYS = new Set([
  'description', 'icon', 'id', 'label', 'section', 'subtitle', 'title',
]);

function semanticViewValue(value) {
  if (Array.isArray(value)) return value.map(semanticViewValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .filter(key => !PRESENTATION_ONLY_VIEW_KEYS.has(key))
      .sort()
      .map(key => [key, semanticViewValue(value[key])]),
  );
}

function validateDistinctViewSemantics(views, errors) {
  const viewsBySemantics = new Map();
  for (const view of views) {
    if (!view?.id) continue;
    const signature = JSON.stringify(semanticViewValue(view));
    const matchingViewId = viewsBySemantics.get(signature);
    if (matchingViewId) {
      errors.push(`Views ${matchingViewId} and ${view.id} have the same page semantics`);
    } else {
      viewsBySemantics.set(signature, view.id);
    }
  }
}

function validateNavigableViewContent(views, navigation, errors) {
  const navigableViewIds = new Set(navigation.map(item => item?.view ?? item?.viewId).filter(Boolean));
  for (const view of views) {
    if (!navigableViewIds.has(view?.id)) continue;
    const config = view?.config && typeof view.config === 'object' ? view.config : {};
    if (view.type === 'SplitView' && !(view.primary ?? config.primary) && !(view.secondary ?? config.secondary)) {
      errors.push(`Navigable SplitView ${view.id} has no primary and secondary content`);
    }
    if (view.type === 'CompositeView' && !((view.children ?? config.children)?.length > 0)) {
      errors.push(`Navigable CompositeView ${view.id} has no children`);
    }
    if (view.type === 'TabContainerView' && !((view.tabs ?? config.tabs)?.length > 0)) {
      errors.push(`Navigable TabContainerView ${view.id} has no tabs`);
    }
    const columns = Array.isArray(view.columns)
      ? view.columns
      : Array.isArray(config.columns)
        ? config.columns
        : [];
    if (view.type === 'EntityList' && view.entity && columns.length === 0) {
      errors.push(`Navigable EntityList ${view.id} must declare explicit columns for ${view.entity}`);
    }
  }
}

function collectNestedViewIds(value, refs = []) {
  if (Array.isArray(value)) {
    for (const item of value) collectNestedViewIds(item, refs);
    return refs;
  }
  if (!value || typeof value !== 'object') return refs;
  if (typeof value.viewId === 'string') refs.push(value.viewId);
  if (typeof value.targetView === 'string') refs.push(value.targetView);
  for (const child of Object.values(value)) collectNestedViewIds(child, refs);
  return refs;
}

const NUMERIC_FIELD_TYPES = new Set(['currency', 'duration', 'number', 'percent', 'rating']);

function collectTypedViews(value, views = [], seen = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectTypedViews(item, views, seen);
    return views;
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return views;
  seen.add(value);
  if (typeof value.type === 'string') views.push(value);
  for (const child of Object.values(value)) collectTypedViews(child, views, seen);
  return views;
}

function validateAnalyticalBindings(app, entityByName, errors) {
  for (const view of collectTypedViews(app?.views ?? [])) {
    if (view.type === 'ChartView') {
      for (const chart of view.charts ?? []) {
        const entityName = chart.entity ?? view.entity;
        const entity = entityByName.get(entityName);
        if (!entity) continue;
        const fieldByName = new Map((entity.fields ?? []).map(field => [field.name, field]));
        const xField = chart.xField ?? chart.groupField;
        const yField = chart.yField ?? chart.valueField;
        if (xField && !fieldByName.has(xField)) errors.push(`View ${view.id} chart references missing field ${entityName}.${xField}`);
        if (yField && !fieldByName.has(yField)) errors.push(`View ${view.id} chart references missing field ${entityName}.${yField}`);
        const aggregate = chart.aggregate ?? chart.aggregation ?? 'count';
        if (aggregate !== 'count') {
          if (!yField) errors.push(`View ${view.id} chart ${aggregate} aggregation requires a numeric field`);
          else if (fieldByName.has(yField) && !NUMERIC_FIELD_TYPES.has(fieldByName.get(yField)?.type)) {
            errors.push(`View ${view.id} chart ${aggregate} aggregation requires numeric field ${entityName}.${yField}`);
          }
        }
        if (xField && /(?:^|_)(?:month|period|year)(?:$|_)/iu.test(xField)) {
          const timeScope = chart.timeScope ?? view.timeScope;
          const granularities = Array.isArray(timeScope?.granularities) ? timeScope.granularities : [];
          if (timeScope?.default !== 'current'
            || !granularities.includes('month')
            || !granularities.includes('year')
            || timeScope?.annualSummary !== true) {
            errors.push(`View ${view.id} period analytics requires timeScope default current with month and year granularities and annualSummary true`);
          }
        }
      }
    }
    if (view.type === 'Dashboard' || view.type === 'StatsGridView') {
      for (const metric of view.metrics ?? view.stats ?? []) {
        const entityName = metric.entity ?? view.entity;
        const entity = entityByName.get(entityName);
        if (!entity) continue;
        const fieldName = metric.field ?? metric.valueField;
        const aggregate = metric.aggregate ?? metric.aggregation ?? 'count';
        const field = (entity.fields ?? []).find(candidate => candidate.name === fieldName);
        if (fieldName && !field) errors.push(`View ${view.id} metric references missing field ${entityName}.${fieldName}`);
        if (aggregate !== 'count') {
          if (!fieldName) errors.push(`View ${view.id} metric ${aggregate} aggregation requires a numeric field`);
          else if (field && !NUMERIC_FIELD_TYPES.has(field.type)) {
            errors.push(`View ${view.id} metric ${aggregate} aggregation requires numeric field ${entityName}.${fieldName}`);
          }
        }
      }
    }
  }
}

// The domain repository rejects every non-nullable field a create did not carry,
// so one required field that no surface can send makes every create of its entity
// fail — and the run only learns that from browser QA, as a cascade of
// "create-result-not-visible" projections behind one 400 (SOURCES.md:
// unsatisfiable create contract). These predicates mirror the create path exactly:
// server-supplied values (default, autonumber, state default, authority field,
// assignment effect, record_created workflow) and form-supplied values (a form's
// initialValues reach the server; its rendered fields never include a readOnly one).
const CREATE_AUTHORITY_FIELDS = new Set(['createdBy', 'owner', 'ownerId', 'tenant', 'tenantId']);
// The runtime contract marks these types readOnly whatever the field says, so no
// form renders them either; only autonumber is actually filled at create.
const SERVER_OWNED_FIELD_TYPES = new Set([
  'createdBy', 'createdTime', 'formula', 'lookup', 'rollup', 'updatedBy', 'updatedTime',
]);

function createSurfaceEntities(app) {
  const entities = new Set();
  for (const action of app?.actions ?? []) {
    if (action?.type === 'create' && typeof action.entity === 'string') entities.add(action.entity);
  }
  for (const view of collectTypedViews(app?.views ?? [])) {
    if (typeof view.entity !== 'string') continue;
    const offersCreate = (view.actions ?? []).some(action => {
      const actionId = typeof action === 'string' ? action : action?.id ?? action?.actionId;
      return typeof actionId === 'string' && /add|create|submit/iu.test(actionId);
    });
    if (view.type === 'EntityForm' || offersCreate) entities.add(view.entity);
  }
  return entities;
}

function serverAssignedCreateFields(app) {
  const assigned = new Map();
  const add = (entityName, fieldName) => {
    if (typeof entityName !== 'string' || typeof fieldName !== 'string') return;
    if (!assigned.has(entityName)) assigned.set(entityName, new Set());
    assigned.get(entityName).add(fieldName);
  };
  for (const rule of Object.values(app?.rules?.assignment ?? {})) {
    for (const fieldName of Object.keys(rule?.effect?.set ?? {})) add(rule?.entity, fieldName);
  }
  for (const workflow of app?.workflows ?? []) {
    if (workflow?.trigger?.type !== 'record_created') continue;
    for (const step of workflow.steps ?? []) {
      if (step?.type !== 'update_record') continue;
      for (const fieldName of Object.keys(step.values ?? {})) add(workflow.trigger.entity, fieldName);
    }
  }
  return assigned;
}

function formSuppliedCreateFields(app) {
  const supplied = new Map();
  const restricted = new Set();
  for (const view of collectTypedViews(app?.views ?? [])) {
    if (view.type !== 'EntityForm' || typeof view.entity !== 'string') continue;
    if (!supplied.has(view.entity)) supplied.set(view.entity, new Set());
    const fields = supplied.get(view.entity);
    for (const [fieldName, initialValue] of Object.entries(view.initialValues ?? {})) {
      if (initialValue !== null && initialValue !== undefined && initialValue !== '') fields.add(fieldName);
    }
    if (!Array.isArray(view.fields)) continue;
    restricted.add(view.entity);
    for (const fieldName of view.fields) if (typeof fieldName === 'string') fields.add(fieldName);
  }
  return { supplied, restricted };
}

export function collectCreateSatisfiabilityErrors(app) {
  const errors = [];
  const createEntities = createSurfaceEntities(app);
  const assigned = serverAssignedCreateFields(app);
  const { supplied, restricted } = formSuppliedCreateFields(app);
  for (const entity of app?.entities ?? []) {
    if (typeof entity?.name !== 'string' || !createEntities.has(entity.name)) continue;
    const formFields = supplied.get(entity.name) ?? new Set();
    for (const field of entity.fields ?? []) {
      if (field?.required !== true || typeof field.name !== 'string') continue;
      if (field.default !== undefined && field.default !== null) continue;
      if (field.type === 'autonumber') continue;
      if (entity.stateField === field.name && (field.options ?? []).length > 0) continue;
      if (CREATE_AUTHORITY_FIELDS.has(field.name)) continue;
      if (assigned.get(entity.name)?.has(field.name)) continue;
      if (formFields.has(field.name)) continue;
      const reason = field.readOnly === true
        ? 'it is readOnly, so no form renders it'
        : SERVER_OWNED_FIELD_TYPES.has(field.type)
          ? `its ${field.type} type is server-owned, so no form renders it`
          : restricted.has(entity.name)
            ? `no EntityForm for ${entity.name} lists it`
            : null;
      if (!reason) continue;
      errors.push(
        `Required field ${entity.name}.${field.name} cannot reach create: ${reason}, and no default, autonumber, assignment effect or record_created workflow sets it, so every create fails with "${entity.name}.${field.name} is required". Add it to an EntityForm (fields or initialValues), give it a default or autonumber, set it from rules.assignment, or drop required.`,
      );
    }
  }
  return errors;
}

// Two navigation entries reading the same words are one control to the person using
// the page. A recorded release shipped a top bar carrying the same label twice against
// two different Views: the page cannot say which is which, and browser QA, which
// matches business actions by their visible label, cannot either.
function validateDistinctNavigationLabels(navigation, errors) {
  const viewByLabel = new Map();
  for (const item of navigation) {
    const label = String(item?.label ?? '').trim();
    if (!label) continue;
    const view = item?.view ?? item?.viewId ?? '';
    const prior = viewByLabel.get(label);
    // The same label against the same View is one entry scoped to several roles, which
    // is how a role-aware navigation is declared; only a collision across Views hides
    // a destination behind another one's words.
    if (prior !== undefined && prior !== view) {
      errors.push(
        `Navigation label ${label} is declared for both ${prior} and ${view}; give each destination the words that tell it apart`,
      );
      continue;
    }
    viewByLabel.set(label, view);
  }
}

function collectAppPageIntegrityErrors(app, errors) {
  const views = app?.views ?? [];
  const navigation = app?.navigation ?? [];
  const viewIds = new Set(views.map(view => view?.id).filter(Boolean));
  validateDistinctViewSemantics(views, errors);
  validateDistinctNavigationLabels(navigation, errors);
  validateNavigableViewContent(views, navigation, errors);
  for (const view of views) {
    for (const referencedViewId of collectNestedViewIds(view)) {
      if (!viewIds.has(referencedViewId)) {
        errors.push(`View ${view.id} references missing nested view ${referencedViewId}`);
      }
    }
  }
}

export function validateAppPageIntegrity(app) {
  const errors = [];
  collectAppPageIntegrityErrors(app, errors);
  if (errors.length > 0) throw new Error(`Invalid app page integrity:\n- ${errors.join('\n- ')}`);
  return {
    views: (app?.views ?? []).length,
    navigation: (app?.navigation ?? []).length,
  };
}

export function validateAppContract(contract) {
  const errors = [];
  const app = contract?.app ?? {};
  const entities = app.entities ?? [];
  const entityByName = new Map(entities.filter(entity => entity?.name).map(entity => [entity.name, entity]));
  assertUnique([...entityByName.keys()], 'entity', errors);
  for (const entity of entities) {
    assertUnique((entity.fields ?? []).map(field => field.name), `field in ${entity.name}`, errors);
    const fields = new Set((entity.fields ?? []).map(field => field.name).filter(Boolean));
    if (entity.primaryField && !fields.has(entity.primaryField)) errors.push(`Missing primary field ${entity.name}.${entity.primaryField}`);
    if (entity.stateField && !fields.has(entity.stateField)) errors.push(`Missing state field ${entity.name}.${entity.stateField}`);
    for (const field of entity.fields ?? []) {
      if (field.relationEntity && !entityByName.has(field.relationEntity)) {
        errors.push(`Missing relation entity ${field.relationEntity} for ${entity.name}.${field.name}`);
      }
      if (field.type === 'status') {
        const states = optionValues(field);
        for (const transition of field.transitions ?? []) {
          for (const from of Array.isArray(transition.from) ? transition.from : [transition.from]) {
            if (from && from !== '*' && !states.has(from)) errors.push(`Missing transition state ${from} in ${entity.name}.${field.name}`);
          }
          if (transition.to && !states.has(transition.to)) errors.push(`Missing transition state ${transition.to} in ${entity.name}.${field.name}`);
        }
      }
    }
  }
  for (const relation of app.relationships ?? []) {
    const source = entityByName.get(relation.sourceEntity);
    if (!source) errors.push(`Missing relationship source entity ${relation.sourceEntity}`);
    if (!entityByName.has(relation.targetEntity)) errors.push(`Missing relationship target entity ${relation.targetEntity}`);
    if (source && !(source.fields ?? []).some(field => field.name === relation.sourceField)) {
      errors.push(`Missing relationship field ${relation.sourceEntity}.${relation.sourceField}`);
    }
  }
  const actions = app.actions ?? [];
  const actionIds = new Set(actions.map(idOf).filter(Boolean));
  assertUnique([...actionIds], 'action', errors);
  const workflows = app.workflows ?? [];
  const workflowIds = new Set(workflows.map(idOf).filter(Boolean));
  assertUnique([...workflowIds], 'workflow', errors);
  for (const action of actions) {
    if (action.entity && !entityByName.has(action.entity)) errors.push(`Action ${idOf(action)} references missing entity ${action.entity}`);
    if (action.workflowId && !workflowIds.has(action.workflowId)) errors.push(`Action ${idOf(action)} references missing workflow ${action.workflowId}`);
  }
  for (const workflow of workflows) {
    const workflowId = idOf(workflow);
    const entityName = workflow.trigger?.entity;
    if (entityName && !entityByName.has(entityName)) errors.push(`Workflow ${workflowId} references missing entity ${entityName}`);
    if (workflow.trigger?.actionId && !actionIds.has(workflow.trigger.actionId)) errors.push(`Workflow ${workflowId} references missing action ${workflow.trigger.actionId}`);
    for (const step of workflow.steps ?? []) {
      const stepEntityName = step.entity ?? entityName;
      if (stepEntityName && !entityByName.has(stepEntityName)) errors.push(`Workflow ${workflowId} step references missing entity ${stepEntityName}`);
      if (step.type === 'set_state' && stepEntityName) {
        const entity = entityByName.get(stepEntityName);
        const fieldName = step.field ?? entity?.stateField;
        const field = (entity?.fields ?? []).find(candidate => candidate.name === fieldName);
        if (!field || !optionValues(field).has(step.to)) {
          errors.push(`Workflow ${workflowId} state ${step.to} is missing from ${stepEntityName}.${fieldName ?? 'stateField'}`);
        }
      }
    }
  }
  const roles = app.roles?.roles ?? {};
  const roleIds = new Set(Object.keys(roles));
  if (app.roles?.defaultRole && !roleIds.has(app.roles.defaultRole)) errors.push(`Missing default role ${app.roles.defaultRole}`);
  for (const [roleId, role] of Object.entries(roles)) {
    for (const entityName of Object.keys(role?.entities ?? {})) {
      if (!entityByName.has(entityName)) errors.push(`Role ${roleId} references missing entity ${entityName}`);
    }
  }
  for (const [group, groupRules] of Object.entries(app.rules ?? {})) {
    for (const [ruleId, rule] of Object.entries(groupRules ?? {})) {
      if (rule?.entity && !entityByName.has(rule.entity)) errors.push(`Rule ${group}.${ruleId} references missing entity ${rule.entity}`);
      for (const roleId of rule?.roles ?? []) if (!roleIds.has(roleId)) errors.push(`Rule ${group}.${ruleId} references missing role ${roleId}`);
      for (const actionId of rule?.actions ?? []) {
        if (!BUILTIN_ACTIONS.has(actionId) && !actionIds.has(actionId)) {
          errors.push(`Rule ${group}.${ruleId} references missing action ${actionId}`);
        }
      }
    }
  }
  const views = app.views ?? [];
  const viewIds = new Set(views.map(view => view.id).filter(Boolean));
  assertUnique([...viewIds], 'view', errors);
  collectAppPageIntegrityErrors(app, errors);
  validateAnalyticalBindings(app, entityByName, errors);
  errors.push(...collectCreateSatisfiabilityErrors(app));
  for (const view of views) {
    const refs = { entities: new Set(), fields: [], actions: new Set() };
    collectViewRefs(view, undefined, refs);
    for (const entityName of refs.entities) if (!entityByName.has(entityName)) errors.push(`View ${view.id} references missing entity ${entityName}`);
    for (const { entity, field } of refs.fields) {
      if (!(entityByName.get(entity)?.fields ?? []).some(candidate => candidate.name === field)) errors.push(`View ${view.id} references missing field ${entity}.${field}`);
    }
    for (const actionId of refs.actions) {
      if (!BUILTIN_ACTIONS.has(actionId) && !actionIds.has(actionId)) {
        errors.push(`View ${view.id} references missing action ${actionId}`);
      }
    }
    if (view.type === 'EntityForm' && view.initialValues && typeof view.initialValues === 'object') {
      const entity = entityByName.get(view.entity);
      for (const [fieldName, initialValue] of Object.entries(view.initialValues)) {
        const field = (entity?.fields ?? []).find(candidate => candidate.name === fieldName);
        if (!field || !['select', 'multiSelect', 'status'].includes(field.type) || initialValue == null) continue;
        const values = optionValues(field);
        const candidates = Array.isArray(initialValue) ? initialValue : [initialValue];
        for (const candidate of candidates) {
          if (!values.has(candidate)) errors.push(`View ${view.id} initial value ${candidate} is missing from ${view.entity}.${fieldName} options`);
        }
      }
    }
  }
  for (const item of app.navigation ?? []) {
    if (item.view && !viewIds.has(item.view)) errors.push(`Navigation references missing view ${item.view}`);
    for (const roleId of item.roles ?? []) if (!roleIds.has(roleId)) errors.push(`Navigation ${item.label ?? item.view} references missing role ${roleId}`);
  }
  if (errors.length > 0) throw new Error(`Invalid final app contract:\n- ${errors.join('\n- ')}`);
  return {
    entities: entities.length,
    relationships: (app.relationships ?? []).length,
    actions: actions.length,
    workflows: workflows.length,
    roles: roleIds.size,
    views: views.length,
    navigation: (app.navigation ?? []).length,
  };
}

async function main() {
  const contractPath = process.argv[2];
  if (!contractPath) throw new Error('Usage: validate-app-contract.mjs <final-app-definition.json>');
  const contract = JSON.parse(await readFile(path.resolve(contractPath), 'utf8'));
  process.stdout.write(`${JSON.stringify(validateAppContract(contract), null, 2)}\n`);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
