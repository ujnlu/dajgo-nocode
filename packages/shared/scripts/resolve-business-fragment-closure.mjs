import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function objectValues(record) {
  return record && typeof record === 'object' && !Array.isArray(record)
    ? Object.values(record)
    : [];
}

function referencesEntity(value, entityNames) {
  if (typeof value === 'string') return entityNames.has(value);
  if (Array.isArray(value)) return value.some(item => referencesEntity(item, entityNames));
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, item]) => (
    /entity$/iu.test(key) && typeof item === 'string' && entityNames.has(item)
  ) || referencesEntity(item, entityNames));
}

function actionId(action) {
  return action?.id ?? action?.name ?? action?.label;
}

export function resolveBusinessFragmentClosure(options) {
  const app = options.appDefinition?.app ?? {};
  const allEntities = app.entities ?? [];
  const selected = new Set(options.entityNames);
  let changed = true;
  while (changed) {
    changed = false;
    for (const entity of allEntities) {
      if (!selected.has(entity.name)) continue;
      for (const field of entity.fields ?? []) {
        if (field.relationEntity && !selected.has(field.relationEntity)) {
          selected.add(field.relationEntity);
          changed = true;
        }
      }
    }
    for (const relation of app.relationships ?? []) {
      if (selected.has(relation.sourceEntity) && !selected.has(relation.targetEntity)) {
        selected.add(relation.targetEntity);
        changed = true;
      }
    }
  }

  const entities = allEntities.filter(entity => selected.has(entity.name));
  const relationships = (app.relationships ?? []).filter(relation =>
    selected.has(relation.sourceEntity) && selected.has(relation.targetEntity));
  const actions = (app.actions ?? []).filter(action => selected.has(action.entity));
  const actionIds = new Set(actions.map(actionId).filter(Boolean));
  const workflowIds = new Set(actions.map(action => action.workflowId).filter(Boolean));
  const workflows = (app.workflows ?? []).filter(workflow => {
    const id = workflow.id ?? workflow.name ?? workflow.label;
    return workflowIds.has(id)
      || selected.has(workflow.trigger?.entity)
      || actionIds.has(workflow.trigger?.actionId);
  });
  const rules = {};
  for (const [group, groupRules] of Object.entries(app.rules ?? {})) {
    const selectedRules = Object.fromEntries(Object.entries(groupRules ?? {}).filter(([, rule]) =>
      !rule?.entity || selected.has(rule.entity)));
    if (Object.keys(selectedRules).length > 0) rules[group] = selectedRules;
  }
  const roles = { defaultRole: app.roles?.defaultRole, roles: {} };
  for (const [roleId, role] of Object.entries(app.roles?.roles ?? {})) {
    if (role?.access === '*') {
      roles.roles[roleId] = role;
      continue;
    }
    const entityPermissions = Object.fromEntries(Object.entries(role?.entities ?? {})
      .filter(([entity]) => selected.has(entity)));
    if (Object.keys(entityPermissions).length > 0 || roleId === roles.defaultRole) {
      roles.roles[roleId] = { ...role, entities: entityPermissions };
    }
  }
  const views = (app.views ?? []).filter(view => referencesEntity(view, selected));
  const viewIds = new Set(views.map(view => view.id).filter(Boolean));
  const navigation = (app.navigation ?? []).filter(item => viewIds.has(item.view));
  const queries = (app.queries ?? []).filter(query => referencesEntity(query, selected));

  return {
    schemaVersion: 1,
    source: options.source ?? {},
    requestedEntities: options.entityNames,
    entities,
    relationships,
    actions,
    workflows,
    roles,
    rules,
    views,
    navigation,
    queries,
    dependencySummary: {
      entities: entities.map(entity => entity.name),
      actions: actions.map(actionId).filter(Boolean),
      workflows: workflows.map(workflow => workflow.id ?? workflow.name ?? workflow.label),
      roles: Object.keys(roles.roles),
      rules: objectValues(rules).reduce((total, group) => total + Object.keys(group ?? {}).length, 0),
      views: views.map(view => view.id),
    },
  };
}

async function main() {
  const [appDefinitionPath, entitiesArg, outputPath] = process.argv.slice(2);
  if (!appDefinitionPath || !entitiesArg) {
    throw new Error('Usage: resolve-business-fragment-closure.mjs <app-definition.json> <EntityA,EntityB> [output.json]');
  }
  const appDefinition = JSON.parse(await readFile(path.resolve(appDefinitionPath), 'utf8'));
  const closure = resolveBusinessFragmentClosure({
    appDefinition,
    entityNames: entitiesArg.split(',').map(value => value.trim()).filter(Boolean),
    source: { sourcePath: path.resolve(appDefinitionPath) },
  });
  const output = `${JSON.stringify(closure, null, 2)}\n`;
  if (outputPath) await writeFile(path.resolve(outputPath), output);
  else process.stdout.write(output);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
