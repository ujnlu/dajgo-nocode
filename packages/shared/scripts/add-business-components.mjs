import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createComponentAdoptionManifest } from './component-adoption.mjs';
import { createComponentApiManifest } from './component-api.mjs';
import { componentRequiredInputs } from './component-required-inputs.mjs';
import { resolveComponentEntry } from './component-materialization.mjs';
import {
  materializeImportClosure,
  resolveCatalogClosure,
} from './copy-component-closure.mjs';

export const MAX_NEW_COMPONENTS_PER_ITERATION = 3;

function uniqueNames(names) {
  return [...new Set((names ?? []).map(name => name.trim()).filter(Boolean))];
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, 'utf8'));
}

async function writeJson(filePath, value) {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

export async function addBusinessComponents({
  appRoot,
  names,
  businessComponentsRoot,
  catalog,
  expansionReason,
}) {
  const requested = uniqueNames(names);
  const componentRoot = path.join(appRoot, 'client/src/manus-business-components');
  const selectionPath = path.join(appRoot, 'industry/component-selection.json');
  const adoptionPath = path.join(appRoot, 'industry/component-adoption.json');
  const componentApiPath = path.join(appRoot, 'industry/component-api.json');
  const selection = await readJson(selectionPath);
  const existingComponents = uniqueNames(selection.components);
  const existingNames = new Set(existingComponents);
  const added = requested.filter(name => !existingNames.has(name));
  const normalizedExpansionReason = expansionReason?.trim() ?? '';
  if (
    added.length > MAX_NEW_COMPONENTS_PER_ITERATION
    && normalizedExpansionReason.length < 20
  ) {
    throw new Error(
      `Add at most ${MAX_NEW_COMPONENTS_PER_ITERATION} new business components per iteration, or provide a concrete expansionReason for the coherent capability set`,
    );
  }

  if (added.length === 0) {
    return {
      added,
      components: existingComponents,
      closure: selection.closure ?? resolveCatalogClosure(existingComponents, catalog),
      copied: [],
    };
  }

  const components = [...existingComponents, ...added];
  const closure = resolveCatalogClosure(components, catalog);
  const catalogByName = new Map(catalog.map(item => [item.name, item]));
  const entries = await Promise.all(added.map(async name => {
    const copyRoot = catalogByName.get(name)?.copyRoot;
    if (!copyRoot) throw new Error(`Unknown business component: ${name}`);
    return resolveComponentEntry(businessComponentsRoot, copyRoot);
  }));
  const copied = entries.length > 0
    ? (await materializeImportClosure({
        sourceRoot: businessComponentsRoot,
        outputRoot: componentRoot,
        entries,
        // Writing outside the ledger desyncs it: the next materialization reads the
        // difference as an adaptation and stops refreshing these files forever.
        appRoot,
      })).copied
    : [];
  const candidates = added.map(name => ({
    name,
    reasons: [
      normalizedExpansionReason || 'Added after a page-level capability gap was confirmed.',
    ],
  }));

  await writeJson(selectionPath, {
    ...selection,
    components,
    componentCandidates: [...(selection.componentCandidates ?? []), ...candidates],
    closure,
  });
  await writeJson(
    componentApiPath,
    createComponentApiManifest(
      components,
      catalog,
      [],
      await componentRequiredInputs(
        businessComponentsRoot,
        (catalog ?? []).filter(entry => components.includes(entry.name)),
      ),
    ),
  );

  const adoption = await readJson(adoptionPath);
  const pending = createComponentAdoptionManifest({
    mode: adoption.selectionMode ?? selection.componentSelectionMode ?? 'automatic',
    candidates,
  });
  const existingDecisions = adoption.decisions ?? [];
  const decidedNames = new Set(existingDecisions.map(decision => decision.name));
  await writeJson(adoptionPath, {
    ...adoption,
    decisions: [
      ...existingDecisions,
      ...pending.decisions.filter(decision => !decidedNames.has(decision.name)),
    ],
  });

  return { added, components, closure, copied };
}

async function main() {
  const args = process.argv.slice(2);
  const [appRootArg, namesArg] = args;
  const reasonIndex = args.indexOf('--reason');
  const expansionReason = reasonIndex >= 0 ? args[reasonIndex + 1] : undefined;
  if (!appRootArg || !namesArg) {
    throw new Error(
      'Usage: add-business-components.mjs <generated-app-root> <ComponentA,ComponentB> [--reason "why this coherent set is required"]',
    );
  }
  const scriptRoot = path.dirname(fileURLToPath(import.meta.url));
  const businessComponentsRoot = path.resolve(scriptRoot, '../BusinessComponents');
  const catalog = await readJson(path.join(businessComponentsRoot, 'registry/catalog.json'));
  const result = await addBusinessComponents({
    appRoot: path.resolve(appRootArg),
    names: namesArg.split(','),
    businessComponentsRoot,
    catalog,
    expansionReason,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
