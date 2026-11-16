import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBusinessFragmentClosure } from './resolve-business-fragment-closure.mjs';

function collectViewEntities(value, result = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectViewEntities(item, result);
    return result;
  }
  if (!value || typeof value !== 'object') return result;
  for (const [key, item] of Object.entries(value)) {
    if (key === 'entity' && typeof item === 'string') result.add(item);
    else if (key === 'entities' && Array.isArray(item)) {
      for (const entity of item) if (typeof entity === 'string') result.add(entity);
    }
    collectViewEntities(item, result);
  }
  return result;
}

export function queryAppContract(options) {
  const entityNames = [...new Set(options.entityNames ?? [])];
  const viewIds = [...new Set(options.viewIds ?? [])];
  if (entityNames.length === 0 && viewIds.length === 0) {
    throw new Error('Provide at least one entity or view selector.');
  }
  const app = options.appDefinition?.app ?? {};
  const viewsById = new Map((app.views ?? []).map(view => [view.id, view]));
  const unknownViews = viewIds.filter(viewId => !viewsById.has(viewId));
  if (unknownViews.length > 0) {
    throw new Error(`Unknown contract views: ${unknownViews.join(', ')}`);
  }
  const entitiesByName = new Set((app.entities ?? []).map(entity => entity.name));
  const unknownEntities = entityNames.filter(entityName => !entitiesByName.has(entityName));
  if (unknownEntities.length > 0) {
    throw new Error(`Unknown contract entities: ${unknownEntities.join(', ')}`);
  }
  const selectedViews = viewIds.map(viewId => viewsById.get(viewId));
  const selectedEntities = new Set(entityNames);
  for (const view of selectedViews) {
    for (const entity of collectViewEntities(view)) selectedEntities.add(entity);
  }
  if (viewIds.length > 0 && selectedEntities.size === 0) {
    throw new Error(
      'View selectors have no declared entity closure; fall back to the complete final-app-definition.json.',
    );
  }
  const closure = resolveBusinessFragmentClosure({
    appDefinition: options.appDefinition,
    entityNames: [...selectedEntities],
    source: options.source ?? {},
  });
  const views = viewIds.length > 0 ? selectedViews : closure.views;
  const selectedViewIds = new Set(views.map(view => view.id));
  const navigation = (app.navigation ?? []).filter(item => selectedViewIds.has(item.view));
  return {
    schemaVersion: 1,
    selection: { viewIds, entityNames },
    appContext: {
      id: app.id,
      name: app.name,
      auth: app.auth,
    },
    ...closure,
    views,
    navigation,
    dependencySummary: {
      ...closure.dependencySummary,
      views: views.map(view => view.id),
    },
  };
}

async function main() {
  const args = process.argv.slice(2);
  const value = flag => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const contractPath = args.find(arg => !arg.startsWith('--'));
  if (!contractPath) {
    throw new Error(
      'Usage: query-app-contract.mjs <final-app-definition.json> [--view id,id] [--entity name,name] [--output slice.json] [--pretty]',
    );
  }
  const appDefinition = JSON.parse(await readFile(path.resolve(contractPath), 'utf8'));
  const split = input => input?.split(',').map(item => item.trim()).filter(Boolean) ?? [];
  const result = queryAppContract({
    appDefinition,
    viewIds: split(value('--view')),
    entityNames: split(value('--entity')),
    source: { sourcePath: path.resolve(contractPath) },
  });
  const output = `${JSON.stringify(result, null, args.includes('--pretty') ? 2 : undefined)}\n`;
  const outputPath = value('--output');
  if (outputPath) await writeFile(path.resolve(outputPath), output);
  else process.stdout.write(output);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
