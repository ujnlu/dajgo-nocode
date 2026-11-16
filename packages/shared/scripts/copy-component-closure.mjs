import { createHash } from "node:crypto";
import { copyFile, cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const TEST_SOURCE = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;

const digestOf = contents => createHash("sha256").update(contents).digest("hex");

function isPortableProductionAsset(sourcePath) {
  const parts = sourcePath.split(path.sep);
  return (
    path.basename(sourcePath) !== "testDom.tsx" &&
    path.basename(sourcePath) !== "batchADescriptors.ts" &&
    !parts.includes("__tests__") &&
    !parts.includes("__snapshots__") &&
    !TEST_SOURCE.test(sourcePath)
  );
}

function assertRelativePortablePath(relativePath) {
  if (
    !relativePath ||
    path.isAbsolute(relativePath) ||
    relativePath.split(/[\\/]/u).includes("..") ||
    relativePath.includes("\0")
  ) {
    throw new Error(`Invalid component closure path: ${relativePath}`);
  }
}

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", ".css"];
const IMPORT_FROM = /import\s+(?:type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']\s*;?/gu;
const SIDE_EFFECT_IMPORT = /import\s+["']([^"']+)["']\s*;?/gu;
const EXPORT_FROM = /export\s+(type\s+)?\{([\s\S]*?)\}\s+from\s+["']([^"']+)["']\s*;?/gu;
const EXPORT_STAR = /export\s+\*\s+from\s+["']([^"']+)["']\s*;?/gu;
const EXPORTED_DECLARATION = /export\s+(?:declare\s+)?(?:const|let|var|function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gu;

function importedNames(clause) {
  const named = clause.match(/\{([\s\S]*?)\}/u)?.[1];
  if (!named) return null;
  return new Set(
    named
      .split(",")
      .map(item => item.trim().replace(/^type\s+/u, "").split(/\s+as\s+/u)[0]?.trim())
      .filter(Boolean),
  );
}

// Walking the library is one job and walking the app's copies is another. A dangling
// relative import inside BusinessComponents is a real library defect and must stop the
// run. The same shape inside the generated app is the machinery litter prune exists to
// sweep -- an orphan left by a narrowing closure -- but the walk threw before prune
// could ever run, so the app wedged in a state no repair turn could reach: the barrel
// on disk re-exported a file the closure no longer copies, and every later pass died on
// that same line. Tolerating it there hands the sweep something to remove.
async function existingModule(sourceRoot, fromRelative, specifier, tolerateMissing = false) {
  if (!specifier.startsWith(".")) return null;
  const base = path.resolve(sourceRoot, path.dirname(fromRelative), specifier);
  const sourcePrefix = `${path.resolve(sourceRoot)}${path.sep}`;
  if (base !== path.resolve(sourceRoot) && !base.startsWith(sourcePrefix)) {
    throw new Error(`Invalid component import path: ${specifier}`);
  }
  const candidates = [
    base,
    ...SOURCE_EXTENSIONS.map(extension => `${base}${extension}`),
    ...SOURCE_EXTENSIONS.map(extension => path.join(base, `index${extension}`)),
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
  if (tolerateMissing) return null;
  throw new Error(`Missing component import: ${specifier} from ${fromRelative}`);
}

function directExportedNames(source) {
  const names = new Set();
  for (const match of source.matchAll(EXPORTED_DECLARATION)) names.add(match[1]);
  for (const match of source.matchAll(/export\s+(?:type\s+)?\{([\s\S]*?)\}(?!\s+from)/gu)) {
    for (const item of match[1].split(",")) {
      const name = item.trim().replace(/^type\s+/u, "").split(/\s+as\s+/u).at(-1)?.trim();
      if (name) names.add(name);
    }
  }
  return names;
}

async function exportedNamesForModule(sourceRoot, relativePath, cache, stack = new Set(), tolerateMissing = false) {
  if (cache.has(relativePath)) return cache.get(relativePath);
  if (stack.has(relativePath)) return new Set();
  stack.add(relativePath);
  const source = await readFile(path.join(sourceRoot, relativePath), "utf8");
  const names = directExportedNames(source);
  for (const match of source.matchAll(EXPORT_FROM)) {
    for (const item of match[2].split(",")) {
      const name = item.trim().replace(/^type\s+/u, "").split(/\s+as\s+/u).at(-1)?.trim();
      if (name) names.add(name);
    }
  }
  for (const match of source.matchAll(EXPORT_STAR)) {
    const target = await existingModule(sourceRoot, relativePath, match[1], tolerateMissing);
    if (!target) continue;
    const targetNames = await exportedNamesForModule(sourceRoot, target, cache, stack, tolerateMissing);
    for (const name of targetNames) names.add(name);
  }
  stack.delete(relativePath);
  cache.set(relativePath, names);
  return names;
}

function importStatements(source) {
  const statements = [];
  for (const match of source.matchAll(IMPORT_FROM)) {
    statements.push({ specifier: match[2], names: importedNames(match[1]) });
  }
  for (const match of source.matchAll(SIDE_EFFECT_IMPORT)) {
    statements.push({ specifier: match[1], names: null });
  }
  return statements;
}

async function filteredBarrel(sourceRoot, relativePath, source, requestedNames, exportCache, tolerateMissing = false) {
  if (path.basename(relativePath).split(".")[0] !== "index") {
    return { source, dependencies: [] };
  }
  const dependencies = [];
  const kept = [];
  const matches = [
    ...Array.from(source.matchAll(EXPORT_FROM)).map(match => ({
      text: match[0],
      specifier: match[3],
      names: new Set(match[2].split(",").map(item => item.trim().replace(/^type\s+/u, "").split(/\s+as\s+/u).at(-1)?.trim()).filter(Boolean)),
    })),
    ...Array.from(source.matchAll(EXPORT_STAR)).map(match => ({
      text: match[0], specifier: match[1], names: null,
    })),
  ];
  for (const entry of matches) {
    const target = await existingModule(sourceRoot, relativePath, entry.specifier, tolerateMissing);
    if (!target) continue;
    if (!requestedNames) {
      dependencies.push({ relativePath: target, names: null });
      continue;
    }
    const available = entry.names ?? await exportedNamesForModule(sourceRoot, target, exportCache, new Set(), tolerateMissing);
    const needed = new Set([...requestedNames].filter(name => available.has(name)));
    if (needed.size === 0) continue;
    kept.push(entry.text.trim());
    dependencies.push({ relativePath: target, names: needed });
  }
  const localBody = source
    .replace(EXPORT_FROM, "")
    .replace(EXPORT_STAR, "")
    .trim();
  return {
    source: `${[localBody, ...kept].filter(Boolean).join("\n")}\n`,
    dependencies,
  };
}

async function finalizedBarrel(sourceRoot, relativePath, source, files, tolerateMissing = false) {
  if (path.basename(relativePath).split(".")[0] !== "index") return source;
  const kept = [];
  const matches = [
    ...Array.from(source.matchAll(EXPORT_FROM)).map(match => ({
      text: match[0],
      specifier: match[3],
    })),
    ...Array.from(source.matchAll(EXPORT_STAR)).map(match => ({
      text: match[0],
      specifier: match[1],
    })),
  ];
  for (const entry of matches) {
    const target = await existingModule(sourceRoot, relativePath, entry.specifier, tolerateMissing);
    if (target && files.has(target)) kept.push(entry.text.trim());
  }
  const localBody = source.replace(EXPORT_FROM, "").replace(EXPORT_STAR, "").trim();
  return `${[localBody, ...kept].filter(Boolean).join("\n")}\n`;
}

export async function resolveImportClosure({ sourceRoot, entries, tolerateMissingModules = false }) {
  const resolvedRoot = path.resolve(sourceRoot);
  const files = new Set();
  const overrides = new Map();
  const exportCache = new Map();
  const visited = new Map();

  const visit = async (relativePath, names = null) => {
    assertRelativePortablePath(relativePath);
    const previous = visited.get(relativePath);
    if (previous === null || (visited.has(relativePath) && names === null)) return;
    let requestedNames = names;
    if (names) {
      const merged = new Set([...(previous ?? []), ...names]);
      if (previous && merged.size === previous.size) return;
      requestedNames = merged;
      visited.set(relativePath, merged);
    } else {
      visited.set(relativePath, null);
    }
    const source = await readFile(path.join(resolvedRoot, relativePath), "utf8");
    files.add(relativePath);
    const barrel = await filteredBarrel(resolvedRoot, relativePath, source, requestedNames, exportCache, tolerateMissingModules);
    if (barrel.source !== source) overrides.set(relativePath, barrel.source);
    for (const dependency of barrel.dependencies) {
      await visit(dependency.relativePath, dependency.names);
    }
    for (const statement of importStatements(barrel.source)) {
      const target = await existingModule(resolvedRoot, relativePath, statement.specifier, tolerateMissingModules);
      if (target) await visit(target, statement.names);
    }
  };

  for (const entry of entries) await visit(entry, null);
  for (const relativePath of files) {
    if (path.basename(relativePath).split(".")[0] !== "index") continue;
    const source = await readFile(path.join(resolvedRoot, relativePath), "utf8");
    const finalized = await finalizedBarrel(resolvedRoot, relativePath, source, files, tolerateMissingModules);
    if (finalized !== source) overrides.set(relativePath, finalized);
    else overrides.delete(relativePath);
  }
  return {
    files: [...files].sort((left, right) => left.localeCompare(right, "en")),
    overrides: Object.fromEntries([...overrides].sort(([left], [right]) => left.localeCompare(right, "en"))),
  };
}

// SKILL.md tells the batch that a partial component match is handled by modifying the
// copied BusinessComponent inside the generated app. This function copied over the
// target unconditionally, so the next complete-batch whose closure included that file
// silently reverted the adaptation -- the instruction was not merely unsanctioned, it
// was undone. Ledger what materialization itself wrote: a file that no longer matches
// that is the model's, and a barrel whose contents legitimately change as the closure
// grows still refreshes, because it still matches.
export const COMPONENT_CLOSURE_LEDGER = '.manus/component-closure.json';

// The adaptation guard protects the model's edits to a copied component. A file whose
// entire body is re-exports carries no behavior to edit, and its contents are a pure
// function of the closure, so a hash mismatch there means the ledger drifted -- not that
// anyone adapted it. Freezing it on that mismatch is what strands a re-export pointing
// at a file later closures stop copying.
export function isGeneratedBarrel(source) {
  return (
    /\bexport\s+(?:\*|\{)/u.test(source) &&
    source.replace(EXPORT_FROM, "").replace(EXPORT_STAR, "").trim() === ""
  );
}

async function readLedger(ledgerPath) {
  if (!ledgerPath) return {};
  try {
    const parsed = JSON.parse(await readFile(ledgerPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed.files ?? {}) : {};
  } catch {
    return {};
  }
}

export async function materializeImportClosure({ sourceRoot, outputRoot, entries, appRoot }) {
  const plan = await resolveImportClosure({ sourceRoot, entries });
  const ledgerPath = appRoot ? path.join(appRoot, COMPONENT_CLOSURE_LEDGER) : null;
  const ledger = await readLedger(ledgerPath);
  const copied = [];
  const adapted = [];
  for (const relativePath of plan.files) {
    const target = path.join(outputRoot, relativePath);
    const intended = Object.hasOwn(plan.overrides, relativePath)
      ? Buffer.from(plan.overrides[relativePath])
      : await readFile(path.join(sourceRoot, relativePath));
    const key = ledgerPath ? path.relative(appRoot, target).split(path.sep).join('/') : null;
    if (key && ledger[key] && !isGeneratedBarrel(intended.toString('utf8'))) {
      const current = await readFile(target).catch(() => null);
      if (current && digestOf(current) !== ledger[key]) {
        adapted.push(key);
        continue;
      }
    }
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, intended);
    copied.push(relativePath);
    if (key) ledger[key] = digestOf(intended);
  }
  if (ledgerPath) {
    await mkdir(path.dirname(ledgerPath), { recursive: true });
    await writeFile(ledgerPath, `${JSON.stringify({ schemaVersion: 1, files: ledger }, null, 2)}\n`);
  }
  // `copied` stays the whole closure: callers use it as the file list of the
  // materialized surface, and an adapted file is still part of that surface.
  return { copied: plan.files, written: copied, overrides: Object.keys(plan.overrides), adapted };
}

// Pruning removes an orphaned copy but cannot remove the line that points at it, so the
// barrel keeps re-exporting a file that is gone and every later walk sees a dangling
// reference. Sweep those lines in the same pass that deletes their targets.
export async function repairDanglingReExports(root, relativePaths) {
  const repaired = [];
  for (const relativePath of relativePaths) {
    if (path.basename(relativePath).split(".")[0] !== "index") continue;
    const target = path.join(root, relativePath);
    const source = await readFile(target, "utf8").catch(() => null);
    if (source === null || !isGeneratedBarrel(source)) continue;
    const kept = [];
    let dropped = false;
    const matches = [
      ...Array.from(source.matchAll(EXPORT_FROM)).map(match => ({ text: match[0], specifier: match[3] })),
      ...Array.from(source.matchAll(EXPORT_STAR)).map(match => ({ text: match[0], specifier: match[1] })),
    ];
    for (const entry of matches) {
      if (await existingModule(root, relativePath, entry.specifier, true)) kept.push(entry.text.trim());
      else dropped = true;
    }
    if (!dropped) continue;
    await writeFile(target, `${kept.join("\n")}\n`);
    repaired.push(relativePath);
  }
  return repaired;
}

export function resolveCatalogClosure(componentNames, catalog) {
  const byName = new Map(catalog.map(item => [item.name, item]));
  const state = new Map();
  const stack = [];
  const paths = [];
  const seenPaths = new Set();
  const addPath = value => {
    assertRelativePortablePath(value);
    if (!seenPaths.has(value)) {
      seenPaths.add(value);
      paths.push(value);
    }
  };
  const visit = name => {
    const item = byName.get(name);
    if (!item) throw new Error(`Unknown business component: ${name}`);
    if (state.get(name) === "visited") return;
    if (state.get(name) === "visiting") {
      const start = stack.indexOf(name);
      throw new Error(`Business component dependency cycle: ${[...stack.slice(start), name].join(" -> ")}`);
    }
    state.set(name, "visiting");
    stack.push(name);
    for (const dependency of item.dependencies ?? []) {
      if (dependency.startsWith("component:")) visit(dependency.slice("component:".length));
      else addPath(dependency);
    }
    addPath(item.copyRoot);
    stack.pop();
    state.set(name, "visited");
  };
  if (componentNames.length > 0) addPath("styles/recipes.ts");
  for (const name of componentNames) visit(name);
  return paths;
}

export async function copyComponentClosure({
  businessComponentsRoot,
  outputRoot,
  closure,
}) {
  const copied = [];
  const seen = new Set();
  await mkdir(outputRoot, { recursive: true });
  for (const relativePath of closure) {
    assertRelativePortablePath(relativePath);
    if (seen.has(relativePath)) continue;
    seen.add(relativePath);
    try {
      await cp(
        path.join(businessComponentsRoot, relativePath),
        path.join(outputRoot, relativePath),
        {
          recursive: true,
          errorOnExist: true,
          force: false,
          filter: isPortableProductionAsset,
        },
      );
    } catch (error) {
      throw new Error(`Missing component closure asset: ${relativePath}`, { cause: error });
    }
    copied.push(relativePath);
  }
  return copied;
}
