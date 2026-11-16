import { access, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  materializeImportClosure,
  repairDanglingReExports,
  resolveImportClosure,
} from "./copy-component-closure.mjs";

const SOURCE_FILE = /\.(?:css|[cm]?[jt]sx?)$/u;
const TEST_SOURCE = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const BUSINESS_IMPORT = /["']@\/manus-business-components\/([^"']+)["']/gu;
const UI_IMPORT = /["']@\/components\/ui\/([^"']+)["']/gu;
const TEMPLATE_SUPPORT_IMPORT = /["']@\/((?!components\/ui\/|manus-business-components\/)[^"']+)["']/gu;
const PRODUCT_IMPORT = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/gu;

async function optionalJson(target) {
  try {
    return JSON.parse(await readFile(target, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function collectFiles(root) {
  const files = [];
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(target);
      else if (entry.isFile() && SOURCE_FILE.test(entry.name) && !TEST_SOURCE.test(entry.name)) files.push(target);
    }
  }
  await visit(root).catch(error => {
    if (error?.code !== "ENOENT") throw error;
  });
  return files.sort((left, right) => left.localeCompare(right, "en"));
}

export async function resolveComponentEntry(sourceRoot, relativeRoot) {
  const direct = path.join(sourceRoot, relativeRoot);
  const candidates = [
    direct,
    `${direct}.ts`,
    `${direct}.tsx`,
    `${direct}.js`,
    `${direct}.jsx`,
    path.join(direct, "index.ts"),
    path.join(direct, "index.tsx"),
    path.join(direct, "index.js"),
    path.join(direct, "index.jsx"),
  ];
  for (const candidate of candidates) {
    try {
      if ((await stat(candidate)).isFile()) {
        return path.relative(sourceRoot, candidate).split(path.sep).join("/");
      }
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  throw new Error(
    `COMPONENT_MATERIALIZATION_MISSING: ${relativeRoot} (no ${candidates[0]}… under ${sourceRoot}; `
    + 'if this is a standard primitive, the installed Skill is incomplete — reinstall it into a clean directory)',
  );
}

function importedRoots(source, pattern) {
  return [...source.matchAll(pattern)].map(match => match[1]);
}

async function importedEntries(files, root, pattern) {
  const entries = new Set();
  for (const file of files) {
    const source = await readFile(file, "utf8");
    for (const importedRoot of importedRoots(source, pattern)) {
      entries.add(await resolveComponentEntry(root, importedRoot));
    }
  }
  return [...entries].sort((left, right) => left.localeCompare(right, "en"));
}

async function collectImportedEntries(files, root, pattern, missing) {
  const entries = new Set();
  for (const file of files) {
    const source = await readFile(file, "utf8");
    for (const importedRoot of importedRoots(source, pattern)) {
      try {
        entries.add(await resolveComponentEntry(root, importedRoot));
      } catch (error) {
        if (!String(error?.message ?? error).startsWith("COMPONENT_MATERIALIZATION_MISSING:")) throw error;
        missing?.add(importedRoot);
      }
    }
  }
  return [...entries].sort((left, right) => left.localeCompare(right, "en"));
}

async function existingImportedEntries(files, root, pattern) {
  return collectImportedEntries(files, root, pattern, null);
}

async function uiEntriesFromFiles(files, uiRoot) {
  return importedEntries(files, uiRoot, UI_IMPORT);
}

async function expandUiEntries(uiSourceRoot, initialEntries, missing) {
  const entries = new Set(initialEntries);
  let changed = true;
  while (changed) {
    changed = false;
    const plan = await resolveImportClosure({ sourceRoot: uiSourceRoot, entries: [...entries] });
    for (const relativePath of plan.files) {
      const source = await readFile(path.join(uiSourceRoot, relativePath), "utf8");
      for (const importedRoot of importedRoots(source, UI_IMPORT)) {
        let entry;
        try {
          entry = await resolveComponentEntry(uiSourceRoot, importedRoot);
        } catch (error) {
          if (missing && String(error?.message ?? error).startsWith("COMPONENT_MATERIALIZATION_MISSING:")) {
            missing.add(importedRoot);
            continue;
          }
          throw error;
        }
        if (!entries.has(entry)) {
          entries.add(entry);
          changed = true;
        }
      }
    }
  }
  return [...entries].sort((left, right) => left.localeCompare(right, "en"));
}

async function expandTemplateSupportEntries(templateSourceRoot, seedFiles) {
  const entries = new Set(await existingImportedEntries(
    seedFiles,
    templateSourceRoot,
    TEMPLATE_SUPPORT_IMPORT,
  ));
  let changed = true;
  while (changed) {
    changed = false;
    const plan = entries.size > 0
      ? await resolveImportClosure({ sourceRoot: templateSourceRoot, entries: [...entries] })
      : { files: [] };
    for (const relativePath of plan.files) {
      const source = await readFile(path.join(templateSourceRoot, relativePath), "utf8");
      for (const importedRoot of importedRoots(source, TEMPLATE_SUPPORT_IMPORT)) {
        const entry = await resolveComponentEntry(templateSourceRoot, importedRoot);
        if (!entries.has(entry)) {
          entries.add(entry);
          changed = true;
        }
      }
    }
  }
  return [...entries].sort((left, right) => left.localeCompare(right, "en"));
}

export async function materializeBaseUi({ appRoot, templateRoot, reset = false }) {
  const clientSourceRoot = path.join(appRoot, "client/src");
  await pruneUnreachableTemplateModules({ appRoot, templateRoot });
  const uiOutputRoot = path.join(clientSourceRoot, "components/ui");
  const uiSourceRoot = path.join(templateRoot, "client/src/components/ui");
  const productFiles = await reachableProductFiles(clientSourceRoot);
  const businessRoot = path.join(clientSourceRoot, "manus-business-components");
  const businessEntries = await existingImportedEntries(productFiles, businessRoot, BUSINESS_IMPORT);
  const businessFiles = businessEntries.length > 0
    ? (await resolveImportClosure({ sourceRoot: businessRoot, entries: businessEntries })).files
      .map(file => path.join(businessRoot, file))
    : [];
  const initialEntries = await uiEntriesFromFiles([...productFiles, ...businessFiles], uiSourceRoot);
  const entries = await expandUiEntries(uiSourceRoot, initialEntries);
  if (reset) await rm(uiOutputRoot, { recursive: true, force: true });
  await mkdir(uiOutputRoot, { recursive: true });
  const result = entries.length > 0
    ? await materializeImportClosure({ sourceRoot: uiSourceRoot, outputRoot: uiOutputRoot, entries, appRoot })
    : { copied: [], overrides: [] };
  const copiedUiFiles = result.copied.map(file => path.join(uiOutputRoot, file));
  const supportEntries = await expandTemplateSupportEntries(
    path.join(templateRoot, "client/src"),
    copiedUiFiles,
  );
  const support = supportEntries.length > 0
    ? await materializeImportClosure({
        sourceRoot: path.join(templateRoot, "client/src"),
        outputRoot: clientSourceRoot,
        entries: supportEntries,
        appRoot,
      })
    : { copied: [], overrides: [] };
  return { ...result, entries, supportFiles: support.copied };
}

export async function pruneUnreachableTemplateModules({ appRoot, templateRoot }) {
  const clientSourceRoot = path.join(appRoot, "client/src");
  const templateSourceRoot = path.join(templateRoot, "client/src");
  const reachable = new Set(await reachableProductFiles(clientSourceRoot));
  const templateFiles = await collectFiles(templateSourceRoot);
  const removed = [];
  for (const templateFile of templateFiles) {
    const relativePath = path.relative(templateSourceRoot, templateFile);
    if (
      relativePath.endsWith(".d.ts")
      || relativePath.startsWith(`components${path.sep}ui${path.sep}`)
      || reachable.has(path.join(clientSourceRoot, relativePath))
    ) continue;
    const productFile = path.join(clientSourceRoot, relativePath);
    try {
      const [templateSource, productSource] = await Promise.all([
        readFile(templateFile, "utf8"),
        readFile(productFile, "utf8"),
      ]);
      if (templateSource !== productSource) continue;
      await rm(productFile, { force: true });
      removed.push(relativePath.split(path.sep).join("/"));
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  return removed.sort((left, right) => left.localeCompare(right, "en"));
}

function componentNamesForBatch(integration, viewIds) {
  return [...new Set(
    (integration?.mappings ?? [])
      .filter(mapping => viewIds.includes(mapping.viewId) && mapping.status !== "replace")
      .map(mapping => mapping.component)
      .filter(Boolean),
  )].sort((left, right) => left.localeCompare(right, "en"));
}

async function batchClosureEntries({ appRoot, businessComponentsRoot, batch }) {
  const selection = await optionalJson(path.join(appRoot, "industry/component-selection.json"));
  const integration = await optionalJson(path.join(appRoot, "industry/component-integration.json"));
  if (!selection || !integration) {
    throw new Error("COMPONENT_MATERIALIZATION_MISSING: selection and integration manifests are required");
  }
  const catalogByName = new Map((selection.catalog ?? []).map(item => [item.name, item]));
  const importedProductEntries = await importedEntries(
    await reachableProductFiles(path.join(appRoot, "client/src")),
    businessComponentsRoot,
    BUSINESS_IMPORT,
  );
  const importedComponents = importedProductEntries.map(entry => (
    (selection.catalog ?? []).find(item => (
      entry === item.copyRoot || entry.startsWith(`${item.copyRoot}/`)
    ))?.name
  )).filter(Boolean);
  const components = [...new Set([
    ...componentNamesForBatch(integration, batch.viewIds ?? []),
    ...importedComponents,
  ])].sort((left, right) => left.localeCompare(right, "en"));
  const entries = [];
  for (const component of components) {
    const catalogItem = catalogByName.get(component);
    if (!catalogItem?.copyRoot) {
      throw new Error(`COMPONENT_MATERIALIZATION_MISSING: catalog entry for ${component}`);
    }
    entries.push(await resolveComponentEntry(businessComponentsRoot, catalogItem.copyRoot));
  }
  for (const entry of importedProductEntries) {
    if (!entries.includes(entry)) entries.push(entry);
  }
  entries.sort((left, right) => left.localeCompare(right, "en"));
  // The selection travels with the closure: materializeBatchComponents resolves the
  // base-UI template root from it, and re-reading the manifest there would let the two
  // callers disagree about which template the batch was copied from.
  return { selection, components, entries };
}

// The copies used to land only at complete-batch, so a component this batch was told
// to use did not exist while the batch was writing against it: the lease could not
// grant its adaptation, and the module inventory had to promise the file instead of
// stating it. Copy the closure when the batch is leased. complete-batch still runs the
// full pass -- it owns the receipt and the summary, and the closure ledger makes the
// second copy a refresh that leaves any adaptation alone.
export async function prematerializeBatchComponents({
  appRoot,
  businessComponentsRoot,
  templatesRoot,
  batch,
}) {
  const { components, entries } = await batchClosureEntries({
    appRoot,
    businessComponentsRoot,
    batch,
  });
  if (entries.length === 0) return { components, written: [], baseUi: [] };
  const result = await materializeImportClosure({
    sourceRoot: businessComponentsRoot,
    outputRoot: path.join(appRoot, "client/src/manus-business-components"),
    entries,
    appRoot,
  });
  // Copying the components without their base UI leaves the app in a state that is
  // worse than not copying at all: every component on disk imports @/components/ui/*
  // that is not there yet, so a typecheck run mid-batch reports a wall of TS2307 for
  // files the batch never wrote. Base UI is derived from what the copied components
  // import, so it can only be resolved after they land -- do both or neither.
  const selection = await optionalJson(path.join(appRoot, "industry/component-selection.json"));
  const templateRoot = selection?.template ? path.join(templatesRoot, selection.template) : null;
  const ui = templateRoot ? await materializeBaseUi({ appRoot, templateRoot }) : { copied: [] };
  return { components, written: result.written, baseUi: ui.copied };
}

export async function materializeBatchComponents({
  appRoot,
  businessComponentsRoot,
  templatesRoot,
  batch,
}) {
  const { selection, components, entries } = await batchClosureEntries({
    appRoot,
    businessComponentsRoot,
    batch,
  });
  const outputRoot = path.join(appRoot, "client/src/manus-business-components");
  const previousSummary = await optionalJson(path.join(appRoot, "industry/component-materialization.json"));
  const previousComponentFiles = new Set(previousSummary?.componentFiles ?? []);
  const result = entries.length > 0
    ? await materializeImportClosure({ sourceRoot: businessComponentsRoot, outputRoot, entries, appRoot })
    : { copied: [], overrides: [] };
  const templateRoot = path.join(templatesRoot, selection.template);
  const ui = await materializeBaseUi({ appRoot, templateRoot });
  const receipt = {
    schemaVersion: 1,
    status: "materialized",
    batchNumber: batch.batchNumber,
    planningDigest: batch.planningDigest,
    viewIds: batch.viewIds ?? [],
    components,
    componentFiles: result.copied.filter(file => !previousComponentFiles.has(file)),
    baseUiFiles: ui.copied.filter(file => !(previousSummary?.baseUiFiles ?? []).includes(file)),
  };
  const receiptsRoot = path.join(appRoot, ".manus/component-materialization");
  await mkdir(receiptsRoot, { recursive: true });
  await writeFile(path.join(receiptsRoot, `batch-${batch.batchNumber}.json`), `${JSON.stringify(receipt, null, 2)}\n`);
  const summary = {
    schemaVersion: 1,
    status: "materialized",
    batchNumbers: [...new Set([...(previousSummary?.batchNumbers ?? []), batch.batchNumber])].sort((a, b) => a - b),
    businessComponents: [...new Set([...(previousSummary?.businessComponents ?? []), ...components])]
      .sort((left, right) => left.localeCompare(right, "en")),
    componentFiles: [...new Set([...(previousSummary?.componentFiles ?? []), ...result.copied])]
      .sort((left, right) => left.localeCompare(right, "en")),
    baseUiFiles: [...new Set([...(previousSummary?.baseUiFiles ?? []), ...ui.copied])]
      .sort((left, right) => left.localeCompare(right, "en")),
  };
  await writeFile(path.join(appRoot, "industry/component-materialization.json"), `${JSON.stringify(summary, null, 2)}\n`);
  return receipt;
}

async function actualFiles(root) {
  return (await collectFiles(root)).map(file => path.relative(root, file).split(path.sep).join("/"));
}

async function resolveProductModule(sourceRoot, fromFile, specifier) {
  let base;
  if (specifier.startsWith("@/")) base = path.join(sourceRoot, specifier.slice(2));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(fromFile), specifier);
  else return null;
  const extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", ".css"];
  const candidates = [
    base,
    ...extensions.map(extension => `${base}${extension}`),
    ...extensions.map(extension => path.join(base, `index${extension}`)),
  ];
  for (const candidate of candidates) {
    try {
      if ((await stat(candidate)).isFile()) return candidate;
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  return null;
}

async function reachableProductFiles(sourceRoot) {
  const entryCandidates = ["main.tsx", "main.ts", "main.jsx", "main.js"].map(file => path.join(sourceRoot, file));
  let entry = null;
  for (const candidate of entryCandidates) {
    try {
      if ((await stat(candidate)).isFile()) {
        entry = candidate;
        break;
      }
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  if (!entry) return [];
  const visited = new Set();
  const visit = async file => {
    const resolved = path.resolve(file);
    if (visited.has(resolved)) return;
    visited.add(resolved);
    const source = await readFile(resolved, "utf8");
    for (const match of source.matchAll(PRODUCT_IMPORT)) {
      const target = await resolveProductModule(sourceRoot, resolved, match[1]);
      if (
        target
        && !target.includes(`${path.sep}manus-business-components${path.sep}`)
        && !target.includes(`${path.sep}components${path.sep}ui${path.sep}`)
      ) {
        await visit(target);
      }
    }
  };
  await visit(entry);
  return [...visited].sort((left, right) => left.localeCompare(right, "en"));
}

async function unreachableCopies(appRoot) {
  const clientSourceRoot = path.join(appRoot, "client/src");
  const businessRoot = path.join(clientSourceRoot, "manus-business-components");
  const uiRoot = path.join(clientSourceRoot, "components/ui");
  const productFiles = await reachableProductFiles(clientSourceRoot);
  const missingBusiness = new Set();
  const missingUi = new Set();
  const businessEntries = await collectImportedEntries(
    productFiles,
    businessRoot,
    BUSINESS_IMPORT,
    missingBusiness,
  );
  const reachableBusiness = businessEntries.length > 0
    ? (await resolveImportClosure({
        sourceRoot: businessRoot,
        entries: businessEntries,
        tolerateMissingModules: true,
      })).files
    : [];
  const allBusiness = await actualFiles(businessRoot);
  const businessExtras = allBusiness.filter(file => !reachableBusiness.includes(file));

  const businessFiles = await collectFiles(businessRoot);
  const uiEntries = await collectImportedEntries(
    [...productFiles, ...businessFiles],
    uiRoot,
    UI_IMPORT,
    missingUi,
  );
  const reachableUi = uiEntries.length > 0
    ? (await resolveImportClosure({
        sourceRoot: uiRoot,
        entries: await expandUiEntries(uiRoot, uiEntries, missingUi),
        tolerateMissingModules: true,
      })).files
    : [];
  const allUi = await actualFiles(uiRoot);
  const uiExtras = allUi.filter(file => !reachableUi.includes(file));
  const sorted = list => [...list].sort((left, right) => left.localeCompare(right, "en"));
  const missingImports = [
    ...sorted(missingBusiness).map(root => (
      `COMPONENT_MATERIALIZATION_MISSING: client/src/manus-business-components/${root} `
      + '(imported by product code but never copied; materialize the component or remove the import)'
    )),
    ...sorted(missingUi).map(root => (
      `COMPONENT_MATERIALIZATION_MISSING: client/src/components/ui/${root} `
      + '(imported by product code but never copied; copy the primitive from the installed template or remove the import)'
    )),
  ];
  return { businessRoot, uiRoot, businessExtras, uiExtras, missingImports };
}

export async function copiedAssetReachabilityProblems(appRoot) {
  const { businessExtras, uiExtras, missingImports } = await unreachableCopies(appRoot);
  return [
    ...missingImports,
    ...businessExtras.map(file => `COPIED_COMPONENT_UNREACHABLE: client/src/manus-business-components/${file}`),
    ...uiExtras.map(file => `COPIED_BASE_UI_UNREACHABLE: client/src/components/ui/${file}`),
  ];
}

// Copied components arrive via complete-batch's import closure; legitimate
// later edits can orphan dependency files the model never owned. Adoption is
// enforced by its own manifest gate, so finalize prunes this machinery litter
// (and reports it) instead of failing the release on it. Pruning runs to a
// fixed point: removing an orphaned business copy can orphan the base-ui
// copies only it imported, and those must go in the same sweep.
export async function pruneUnreachableCopies(appRoot) {
  const pruned = [];
  const repaired = [];
  for (;;) {
    const { businessRoot, uiRoot, businessExtras, uiExtras } = await unreachableCopies(appRoot);
    // A barrel left pointing at a copy an earlier sweep deleted is the same litter as
    // the copy itself, and it is what the reachability gate reports as a missing import.
    for (const [root, prefix] of [
      [businessRoot, "client/src/manus-business-components"],
      [uiRoot, "client/src/components/ui"],
    ]) {
      for (const file of await repairDanglingReExports(root, await actualFiles(root))) {
        repaired.push(`${prefix}/${file}`);
      }
    }
    if (businessExtras.length === 0 && uiExtras.length === 0) break;
    for (const file of businessExtras) {
      await rm(path.join(businessRoot, file), { force: true });
      pruned.push(`client/src/manus-business-components/${file}`);
    }
    for (const file of uiExtras) {
      await rm(path.join(uiRoot, file), { force: true });
      pruned.push(`client/src/components/ui/${file}`);
    }
  }
  return { pruned: [...pruned, ...repaired] };
}

export async function assertCopiedAssetReachability(appRoot) {
  const problems = await copiedAssetReachabilityProblems(appRoot);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return { status: "passed" };
}

export async function assertBatchMaterializationComplete(appRoot) {
  const history = await optionalJson(path.join(appRoot, ".manus/batch-history.json"));
  for (const batch of history?.batches ?? []) {
    await access(path.join(appRoot, `.manus/component-materialization/batch-${batch.batchNumber}.json`));
  }
  return { status: "passed", batches: history?.batches?.length ?? 0 };
}
