import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveCatalogClosure } from './copy-component-closure.mjs';
import { createViteApp } from './create-vite-app.mjs';
import { selectIndustryPack } from './select-industry-pack.mjs';

const APP_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/u;
const TEMPLATES = new Set(['web-static', 'web-db-user']);

async function assertOutputAbsent(outputRoot) {
  try {
    await access(outputRoot);
  } catch {
    return;
  }
  throw new Error(`Output directory already exists: ${outputRoot}`);
}

function validateAppShape(app) {
  if (!APP_ID_PATTERN.test(app.id ?? '')) {
    throw new Error(`Invalid app id: ${app.id}`);
  }
  if (app.audience !== 'toc' && app.audience !== 'tob') {
    throw new Error(`Invalid app audience: ${app.audience}`);
  }
  if (!TEMPLATES.has(app.template)) {
    throw new Error(`Unsupported template: ${app.template}`);
  }
  if (app.components !== undefined && !Array.isArray(app.components)) {
    throw new Error(`App components must be an array: ${app.id}`);
  }
}

function validateAppPair(apps) {
  if (!Array.isArray(apps) || apps.length !== 2) {
    throw new Error('A solution requires exactly one toc app and one tob app.');
  }
  for (const app of apps) validateAppShape(app);
  if (new Set(apps.map(app => app.id)).size !== apps.length) {
    throw new Error('A solution requires unique app ids.');
  }
  const audiences = apps.map(app => app.audience).sort();
  if (audiences[0] !== 'tob' || audiences[1] !== 'toc') {
    throw new Error('A solution requires exactly one toc app and one tob app.');
  }
}

function entityDefinitions(appDefinition) {
  return new Map(
    (appDefinition?.app?.entities ?? [])
      .filter(entity => typeof entity?.name === 'string' && entity.name.length > 0)
      .map(entity => [entity.name, entity]),
  );
}

function entityField(entity, fieldName) {
  return (entity?.fields ?? []).find(field => field?.name === fieldName);
}

function fieldStates(field) {
  return new Set((field?.options ?? []).map(option =>
    typeof option === 'string' ? option : option?.value ?? option?.label).filter(Boolean));
}

function validateEntityMappings(mappings, selectedApps) {
  if (!Array.isArray(mappings)) {
    throw new Error('sharedDomain.entityMappings must be an array.');
  }
  const canonicalNames = mappings.map(mapping => mapping.canonicalName);
  if (
    canonicalNames.some(name => typeof name !== 'string' || name.length === 0) ||
    new Set(canonicalNames).size !== canonicalNames.length
  ) {
    throw new Error('Shared entity mappings require unique canonical names.');
  }
  for (const mapping of mappings) {
    for (const selectedApp of selectedApps) {
      const mappedEntity = mapping.entities?.[selectedApp.app.id];
      if (typeof mappedEntity !== 'string' || mappedEntity.length === 0) {
        throw new Error(
          `Shared entity ${mapping.canonicalName} must map app ${selectedApp.app.id}.`,
        );
      }
      if (!selectedApp.entities.has(mappedEntity)) {
        throw new Error(
          `Shared entity ${mapping.canonicalName} references missing entity ` +
            `${mappedEntity} in app ${selectedApp.app.id}.`,
        );
      }
    }
    const requiredObjects = ['identityMapping', 'ownershipTranslation', 'exposedFields'];
    for (const key of requiredObjects) {
      if (!mapping[key] || typeof mapping[key] !== 'object' || Array.isArray(mapping[key])) {
        throw new Error(`Shared entity ${mapping.canonicalName} requires ${key}.`);
      }
    }
    if (!['toc-to-tob', 'tob-to-toc', 'bidirectional'].includes(mapping.direction)) {
      throw new Error(`Shared entity ${mapping.canonicalName} requires a valid direction.`);
    }
    if (!Array.isArray(mapping.fieldMappings) || !Array.isArray(mapping.statusMappings)) {
      throw new Error(
        `Shared entity ${mapping.canonicalName} requires fieldMappings and statusMappings arrays.`,
      );
    }
    if (!['reject', 'source-wins', 'target-wins', 'latest-wins'].includes(mapping.conflictPolicy)) {
      throw new Error(`Shared entity ${mapping.canonicalName} requires a valid conflictPolicy.`);
    }
    if (!Number.isInteger(mapping.retryPolicy?.maxAttempts) || mapping.retryPolicy.maxAttempts < 1) {
      throw new Error(`Shared entity ${mapping.canonicalName} requires retryPolicy.maxAttempts.`);
    }
    for (const selectedApp of selectedApps) {
      const appId = selectedApp.app.id;
      const entityName = mapping.entities[appId];
      const entity = selectedApp.entities.get(entityName);
      const requiredFieldNames = [
        mapping.identityMapping[appId],
        ...(mapping.fieldMappings ?? []).map(fieldMapping => fieldMapping.fields?.[appId]),
        ...(mapping.exposedFields[appId] ?? []),
      ].filter(Boolean);
      for (const fieldName of requiredFieldNames) {
        if (!entityField(entity, fieldName)) {
          throw new Error(
            `Shared entity ${mapping.canonicalName} references missing field ` +
              `${fieldName} in app ${appId}.${entityName}.`,
          );
        }
      }
      for (const statusMapping of mapping.statusMappings) {
        const state = statusMapping.states?.[appId];
        if (!state) {
          throw new Error(
            `Shared entity ${mapping.canonicalName} status ${statusMapping.canonicalState} ` +
              `must map app ${appId}.`,
          );
        }
        const stateField = entityField(entity, entity?.stateField);
        if (!fieldStates(stateField).has(state)) {
          throw new Error(
            `Shared entity ${mapping.canonicalName} references missing state ` +
              `${state} in app ${appId}.${entityName}.`,
          );
        }
      }
    }
  }
}

function buildRootPackage(projectName, apps) {
  const scripts = {};
  for (const app of apps) {
    scripts[`install:${app.id}`] = `pnpm --dir apps/${app.id} install --frozen-lockfile`;
    scripts[`build:${app.id}`] = `pnpm --dir apps/${app.id} build`;
    scripts[`dev:${app.id}`] = `pnpm --dir apps/${app.id} dev`;
  }
  scripts['install:apps'] = apps.map(app => `pnpm run install:${app.id}`).join(' && ');
  scripts['build:apps'] = apps.map(app => `pnpm run build:${app.id}`).join(' && ');
  return {
    name: projectName,
    private: true,
    version: '1.0.0',
    scripts,
  };
}

export async function createViteSolution(options) {
  if (!APP_ID_PATTERN.test(options.projectName ?? '')) {
    throw new Error(`Invalid project name: ${options.projectName}`);
  }
  validateAppPair(options.apps);
  await assertOutputAbsent(options.outputRoot);

  const selectedApps = [];
  for (const app of options.apps) {
    const selected = await selectIndustryPack({
      industryPacksRoot: options.industryPacksRoot,
      packId: app.industryPack,
    });
    if (
      selected.pack.audience !== app.audience ||
      selected.appDefinition.audience !== app.audience
    ) {
      throw new Error(
        `Industry pack ${app.industryPack} does not match app audience ${app.audience}.`,
      );
    }
    if (Array.isArray(app.components) && app.components.length > 0) {
      resolveCatalogClosure(app.components, options.catalog);
    }
    selectedApps.push({
      app,
      selected,
      entities: entityDefinitions(selected.appDefinition),
    });
  }

  const entityMappings = options.sharedDomain?.entityMappings ?? [];
  validateEntityMappings(entityMappings, selectedApps);

  await mkdir(path.join(options.outputRoot, 'apps'), { recursive: true });
  const generatedApps = [];
  for (const selectedApp of selectedApps) {
    const appOutputRoot = path.join(options.outputRoot, 'apps', selectedApp.app.id);
    const generated = await createViteApp({
      ...selectedApp.app,
      projectName: `${options.projectName}-${selectedApp.app.id}`,
      outputRoot: appOutputRoot,
      templatesRoot: options.templatesRoot,
      industryPacksRoot: options.industryPacksRoot,
      businessComponentsRoot: options.businessComponentsRoot,
      catalog: options.catalog,
    });
    generatedApps.push({
      id: selectedApp.app.id,
      audience: selectedApp.app.audience,
      industryPack: selectedApp.app.industryPack,
      outputRoot: generated.outputRoot,
      closure: generated.closure,
    });
  }

  const referencesRoot = path.join(options.outputRoot, 'packages/domain/references');
  await mkdir(referencesRoot, { recursive: true });
  for (const selectedApp of selectedApps) {
    await writeFile(
      path.join(referencesRoot, `${selectedApp.app.id}.json`),
      `${JSON.stringify(selectedApp.selected.appDefinition, null, 2)}\n`,
    );
  }
  const domainManifest = {
    schemaVersion: 1,
    projectName: options.projectName,
    apps: selectedApps.map(({ app }) => ({
      id: app.id,
      audience: app.audience,
      industryPack: app.industryPack,
      referencePath: `references/${app.id}.json`,
    })),
    entityMappings,
    referencePolicy: {
      sharedFacts: 'explicit-entity-mappings-only',
      permissions: 'namespaced-per-app-reference',
      stateMachines: 'namespaced-per-app-reference',
      workflows: 'namespaced-per-app-reference',
      userRequestPrecedence: true,
    },
  };
  await writeFile(
    path.join(options.outputRoot, 'packages/domain/manifest.json'),
    `${JSON.stringify(domainManifest, null, 2)}\n`,
  );
  await writeFile(
    path.join(options.outputRoot, 'solution.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        projectName: options.projectName,
        apps: options.apps,
        sharedDomain: { entityMappings },
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(
    path.join(options.outputRoot, 'package.json'),
    `${JSON.stringify(buildRootPackage(options.projectName, options.apps), null, 2)}\n`,
  );

  return {
    outputRoot: options.outputRoot,
    apps: generatedApps,
    domainManifest,
  };
}

async function main() {
  const configPath = process.argv[2];
  const outputRoot = process.argv[3];
  if (!configPath || !outputRoot) {
    throw new Error('Usage: create-vite-solution.mjs <config.json> <output-directory>');
  }
  const scriptRoot = path.dirname(fileURLToPath(import.meta.url));
  const config = JSON.parse(await readFile(path.resolve(configPath), 'utf8'));
  const businessComponentsRoot = path.resolve(scriptRoot, '../BusinessComponents');
  const catalog = JSON.parse(
    await readFile(path.join(businessComponentsRoot, 'registry/catalog.json'), 'utf8'),
  );
  await createViteSolution({
    ...config,
    outputRoot: path.resolve(outputRoot),
    templatesRoot: path.resolve(scriptRoot, '../templates'),
    industryPacksRoot: path.resolve(scriptRoot, '../IndustryPacks'),
    businessComponentsRoot,
    catalog,
  });
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
