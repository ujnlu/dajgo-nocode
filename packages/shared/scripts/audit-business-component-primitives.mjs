import { access, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_FILE = /\.[cm]?[jt]sx?$/u;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const LOCAL_IMPORT = /(?:import|export)[\s\S]*?\bfrom\s+["'](\.{1,2}\/[^"']+)["']/gu;
const PRIMITIVE_IMPORT = /@\/components\/ui\/([a-z0-9-]+)/gu;
const NATIVE_CONTROL = /<(button|input|progress|select|table|textarea)\b([^>]*)>/gu;

async function exists(filePath) {
  return access(filePath).then(() => true).catch(() => false);
}

async function sourceFiles(target) {
  if (!(await exists(target))) return [];
  const info = await stat(target);
  if (info.isFile()) return SOURCE_FILE.test(target) && !TEST_FILE.test(target) ? [target] : [];
  const files = [];
  for (const entry of await readdir(target, { withFileTypes: true })) {
    const child = path.join(target, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(child));
    else if (SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name)) files.push(child);
  }
  return files.sort();
}

async function resolveLocalImport(sourceFile, specifier) {
  const target = path.resolve(path.dirname(sourceFile), specifier);
  for (const candidate of [
    target,
    `${target}.ts`,
    `${target}.tsx`,
    `${target}.js`,
    `${target}.jsx`,
    path.join(target, 'index.ts'),
    path.join(target, 'index.tsx'),
  ]) {
    if (await exists(candidate) && (await stat(candidate)).isFile()) return candidate;
  }
  return null;
}

async function collectDependencySources(entryFiles, root) {
  const queue = [...entryFiles];
  const visited = new Map();
  while (queue.length > 0) {
    const file = queue.shift();
    if (visited.has(file)) continue;
    const source = await readFile(file, 'utf8');
    visited.set(file, source);
    for (const match of source.matchAll(LOCAL_IMPORT)) {
      const dependency = await resolveLocalImport(file, match[1]);
      if (dependency && dependency.startsWith(`${root}${path.sep}`)) queue.push(dependency);
    }
  }
  return visited;
}

function primitiveName(value) {
  return String(value)
    .replace(/([a-z0-9])([A-Z])/gu, '$1-$2')
    .toLocaleLowerCase('en');
}

export async function auditBusinessComponentPrimitives({ businessComponentsRoot, catalog }) {
  const components = [];
  for (const entry of catalog) {
    const ownedFiles = await sourceFiles(path.join(businessComponentsRoot, entry.copyRoot));
    const dependencySources = await collectDependencySources(ownedFiles, businessComponentsRoot);
    const ownedPrimitives = [...new Set(
      ownedFiles.flatMap(file => {
        const source = dependencySources.get(file) ?? '';
        return [...source.matchAll(PRIMITIVE_IMPORT)].map(match => match[1]);
      }),
    )].sort((left, right) => left.localeCompare(right, 'en'));
    const primitives = [...new Set(
      [...dependencySources.values()].flatMap(source =>
        [...source.matchAll(PRIMITIVE_IMPORT)].map(match => match[1]),
      ),
    )].sort((left, right) => left.localeCompare(right, 'en'));
    const declared = (entry.baseComponents ?? []).map(primitiveName);
    const issues = [];
    if (primitives.length === 0) {
      issues.push('Component reaches no indexed primitive through its local dependency graph.');
    } else if (!declared.some(name => primitives.includes(name))) {
      issues.push('Declared baseComponents do not match the primitives reached by source.');
    }
    for (const file of ownedFiles) {
      const source = dependencySources.get(file) ?? '';
      for (const match of source.matchAll(NATIVE_CONTROL)) {
        if (!/\bdata-native-control-reason\s*=/u.test(match[2])) {
          issues.push(`Unapproved hand-rolled <${match[1]}> in ${path.relative(businessComponentsRoot, file)}.`);
        }
      }
    }
    components.push({
      name: entry.name,
      copyRoot: entry.copyRoot,
      declaredPrimitives: declared,
      primitives,
      adoption: {
        strategy: ownedPrimitives.length > 0 ? 'direct' : 'shared',
        ownedPrimitives,
        inheritedPrimitives: primitives.filter(name => !ownedPrimitives.includes(name)),
      },
      issues,
    });
  }
  const issueCount = components.reduce((count, component) => count + component.issues.length, 0);
  return {
    summary: {
      components: components.length,
      covered: components.filter(component => component.issues.length === 0).length,
      issues: issueCount,
    },
    components,
  };
}

async function main() {
  const businessComponentsRoot = path.resolve(process.argv[2] ?? path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../BusinessComponents',
  ));
  const catalog = JSON.parse(
    await readFile(path.join(businessComponentsRoot, 'registry/catalog.json'), 'utf8'),
  );
  const result = await auditBusinessComponentPrimitives({ businessComponentsRoot, catalog });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.summary.issues > 0) process.exitCode = 1;
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
