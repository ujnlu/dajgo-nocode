import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readIndexLines } from './read-index.mjs';

const INDEX_FILES = {
  industry: 'manus-industry-index.jsonl',
  entity: 'manus-entity-index.jsonl',
  relation: 'manus-relation-index.jsonl',
  'state-flow': 'manus-state-flow-index.jsonl',
  workflow: 'manus-workflow-index.jsonl',
  action: 'manus-action-index.jsonl',
  role: 'manus-role-index.jsonl',
  rule: 'manus-rule-index.jsonl',
  view: 'manus-view-index.jsonl',
  component: 'manus-component-index.jsonl',
  primitive: 'manus-primitive-index.jsonl',
  knowledge: 'manus-knowledge-index.jsonl',
  visual: 'manus-visual-index.jsonl',
};

const MAX_RESULT_LIMIT = 20;

const IDENTITY_KEYS = new Set([
  'id', 'name', 'entity', 'label', 'actionId', 'roleId', 'ruleId', 'viewId',
  'workflowId', 'field', 'fieldLabel', 'sourceEntity', 'sourceField', 'targetEntity',
]);
const CONTEXT_KEYS = new Set([
  'keywords', 'aliases', 'category', 'archetype', 'industryPack', 'appName',
  'states', 'stepTypes', 'viewType', 'ruleType', 'capabilities', 'industryTags',
  'useWhen', 'avoidWhen', 'baseComponents', 'importPath', 'section', 'text',
]);
const COMPACT_KEYS = [
  'id', 'name', 'entity', 'label', 'actionId', 'roleId', 'ruleId', 'viewId', 'workflowId',
  'category', 'archetype', 'audience', 'industryPack', 'appName', 'capabilities', 'industryTags',
  'useWhen', 'avoidWhen', 'variants', 'baseComponents', 'requiredInputs', 'actions', 'states',
  'stepTypes', 'viewType', 'ruleType', 'importPath', 'copyRoot', 'sourcePath', 'sourcePointer',
];
const REFERENCE_COMPACT_KEYS = [
  'id', 'label', 'audience', 'industryPack', 'appName', 'category', 'archetype',
  'section', 'text', 'sourcePath', 'sourcePointer',
];
const INDUSTRY_COMPACT_KEYS = [
  'description',
  'entities',
  'statusReferences',
  'roles',
  'workflows',
  'recommendedComponents',
];

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('en');
}

function flattenStrings(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(flattenStrings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(flattenStrings);
  return [];
}

function scoreEntry(entry, queryTerms, allowPartial) {
  const identity = [...IDENTITY_KEYS].flatMap(key => flattenStrings(entry[key])).map(normalize);
  const context = [...CONTEXT_KEYS].flatMap(key => flattenStrings(entry[key])).map(normalize);
  let score = 0;
  const matchedTerms = [];
  for (const term of queryTerms) {
    const exactIdentity = identity.some(value => value === term);
    const partialIdentity = identity.some(value => value.includes(term));
    const exactContext = context.some(value => value === term);
    const partialContext = context.some(value => value.includes(term));
    if (exactIdentity) score += 100;
    else if (partialIdentity) score += 50;
    else if (exactContext) score += 20;
    else if (partialContext) score += 8;
    else continue;
    matchedTerms.push(term);
  }
  if (matchedTerms.length === 0 || (!allowPartial && matchedTerms.length < queryTerms.length)) {
    return { score: 0, matchedTerms };
  }
  return {
    score: allowPartial
      ? score + matchedTerms.length * 25
        + Math.round((matchedTerms.length / queryTerms.length) * 100)
      : score,
    matchedTerms,
  };
}

async function readJsonLines(filePath) {
  const text = await readFile(filePath, 'utf8');
  return text.split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, 'utf8'));
}

function namedValues(values) {
  return (Array.isArray(values) ? values : []).flatMap(value => {
    if (typeof value === 'string') return [value];
    const name = value?.name ?? value?.id ?? value?.label;
    return typeof name === 'string' ? [name] : [];
  });
}

function optionValues(values) {
  return (Array.isArray(values) ? values : []).flatMap(value => {
    if (typeof value === 'string') return [value];
    const option = value?.value ?? value?.label;
    return typeof option === 'string' ? [option] : [];
  });
}

function keyedItems(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).map(([id, item]) => ({
    id,
    ...(item && typeof item === 'object' && !Array.isArray(item) ? item : { label: String(item) }),
  }));
}

function ruleItems(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([ruleType, group]) =>
    keyedItems(group).map(rule => ({ ...rule, ruleType })),
  );
}

async function discoverSourcePacks(root) {
  const packs = [];
  for (const audience of ['toc', 'tob']) {
    let directories;
    try {
      directories = await readdir(path.join(root, 'IndustryPacks', audience), {
        withFileTypes: true,
      });
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      throw error;
    }
    for (const directory of directories) {
      if (!directory.isDirectory()) continue;
      packs.push({
        id: directory.name,
        audience,
        appDefinitionPath: `${audience}/${directory.name}/app-definition.json`,
        packPath: `${audience}/${directory.name}/pack.json`,
        knowledgePath: `${audience}/${directory.name}/knowledge.json`,
        visualRecommendationPath: `${audience}/${directory.name}/visual-recommendation.json`,
      });
    }
  }
  return packs;
}

function sourceFragment(kind, item, metadata, index) {
  const identity = item?.name ?? item?.id ?? item?.label ?? `${kind}-${index}`;
  const base = {
    ...item,
    id: `${metadata.industryPack}#${identity}`,
    audience: metadata.audience,
    industryPack: metadata.industryPack,
    appName: metadata.appName,
    category: metadata.category,
    archetype: metadata.archetype,
    sourcePath: metadata.sourcePath,
  };
  if (kind === 'entity') {
    return {
      ...base,
      entity: item.name,
      label: item.label ?? item.name,
      keywords: [
        item.name,
        item.label,
        ...(item.fields ?? []).flatMap(field => [
          field.name,
          field.label,
          ...namedValues(field.options),
        ]),
      ].filter(Boolean),
    };
  }
  if (kind === 'relation') return { ...base, label: item.label ?? identity };
  if (kind === 'state-flow') {
    return {
      ...base,
      id: `${metadata.industryPack}#${item.entity}.${item.name}`,
      entity: item.entity,
      field: item.name,
      fieldLabel: item.label ?? item.name,
      states: optionValues(item.options),
      keywords: [
        item.entity,
        item.name,
        item.label,
        ...optionValues(item.options),
        ...flattenStrings(item.transitions),
      ].filter(Boolean),
    };
  }
  if (kind === 'action') return { ...base, actionId: item.id ?? item.name };
  if (kind === 'role') return { ...base, roleId: item.id ?? item.name };
  if (kind === 'rule') return { ...base, ruleId: item.id ?? item.name };
  if (kind === 'view') return { ...base, viewId: item.id ?? item.name };
  if (kind === 'workflow') return { ...base, workflowId: item.id ?? item.name };
  return base;
}

function collectTextReferences(value, metadata, kind, sourcePath) {
  const entries = [];
  const visit = (candidate, pointer, sections) => {
    if (Array.isArray(candidate)) {
      candidate.forEach((item, index) => visit(item, `${pointer}/${index}`, sections));
      return;
    }
    if (!candidate || typeof candidate !== 'object') return;
    if (typeof candidate.text === 'string' && candidate.text.trim()) {
      entries.push({
        id: `${metadata.industryPack}#${kind}:${pointer}`,
        ...metadata,
        section: sections.join('.'),
        text: candidate.text.trim(),
        keywords: sections,
        sourcePath,
        sourcePointer: pointer,
      });
    }
    for (const [key, child] of Object.entries(candidate)) {
      if (key !== 'text') visit(child, `${pointer}/${key}`, [...sections, key]);
    }
  };
  visit(value, '', []);
  return entries;
}

async function readSourceTreeEntries(root, kind) {
  if (kind === 'component' || kind === 'primitive') {
    const filename = kind === 'component' ? 'catalog.json' : 'primitives.json';
    const entries = await readJson(path.join(root, 'BusinessComponents/registry', filename));
    return entries.map(entry => ({
      ...entry,
      importPath: kind === 'component'
        ? `@/manus-business-components/${entry.copyRoot}`
        : `@/components/ui/${entry.name}`,
    }));
  }

  const sourcePacks = await discoverSourcePacks(root);
  const entries = [];
  for (const registryEntry of sourcePacks) {
    const definition = await readJson(
      path.join(root, 'IndustryPacks', registryEntry.appDefinitionPath),
    );
    const app = definition.app ?? {};
    const industryPack = `${registryEntry.audience}/${registryEntry.id}`;
    const sourcePath = `IndustryPacks/${registryEntry.appDefinitionPath}`;
    const metadata = {
      audience: registryEntry.audience,
      industryPack,
      appName: definition.name ?? registryEntry.id,
      category: definition.category ?? '',
      archetype: definition.archetype ?? '',
      sourcePath,
    };
    if (kind === 'industry') {
      const pack = await readJson(path.join(root, 'IndustryPacks', registryEntry.packPath));
      entries.push({
        id: registryEntry.id,
        ...metadata,
        name: definition.name ?? registryEntry.id,
        description: definition.description ?? '',
        keywords: [...new Set([
          ...(definition.requiredKeywords ?? []),
          ...(definition.keywords ?? []),
          ...(pack.keywords ?? []),
        ])],
        entities: namedValues(app.entities),
        roles: namedValues(keyedItems(app.roles?.roles ?? app.roles)),
        workflows: namedValues(app.workflows),
        capabilities: pack.capabilities ?? [],
        recommendedComponents: pack.recommendedComponents ?? [],
      });
      continue;
    }
    if (kind === 'knowledge' || kind === 'visual') {
      const relativePath = kind === 'knowledge'
        ? registryEntry.knowledgePath
        : registryEntry.visualRecommendationPath;
      const source = await readJson(path.join(root, 'IndustryPacks', relativePath));
      entries.push(...collectTextReferences(
        source,
        metadata,
        kind,
        `IndustryPacks/${relativePath}`,
      ));
      continue;
    }
    const collections = {
      entity: app.entities,
      relation: app.relationships,
      workflow: app.workflows,
      action: app.actions,
      role: keyedItems(app.roles?.roles ?? app.roles),
      rule: ruleItems(app.rules),
      view: app.views,
    };
    if (kind === 'state-flow') {
      for (const entity of app.entities ?? []) {
        for (const field of entity.fields ?? []) {
          if (field.type !== 'status') continue;
          entries.push(sourceFragment(kind, { ...field, entity: entity.name }, metadata, entries.length));
        }
      }
      continue;
    }
    for (const [index, item] of keyedItems(collections[kind]).entries()) {
      entries.push(sourceFragment(kind, item, metadata, index));
    }
  }
  return entries;
}

async function readEntries(root, kind) {
  try {
    return await readIndexLines(root, INDEX_FILES[kind]);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    return readSourceTreeEntries(root, kind);
  }
}

function compactEntry(entry, kind) {
  const keys = kind === 'industry'
    ? [...COMPACT_KEYS, ...INDUSTRY_COMPACT_KEYS]
    : kind === 'knowledge' || kind === 'visual'
      ? REFERENCE_COMPACT_KEYS
      : COMPACT_KEYS;
  return Object.fromEntries(
    keys.filter(key => entry[key] !== undefined).map(key => [key, entry[key]]),
  );
}

export async function searchBusinessFragments(options) {
  const queryTerms = normalize(options.query).split(/\s+/u).filter(Boolean);
  if (queryTerms.length === 0) throw new Error('Search query must not be empty.');
  const kinds = options.kinds?.length ? options.kinds : Object.keys(INDEX_FILES);
  const unknown = kinds.filter(kind => !INDEX_FILES[kind]);
  if (unknown.length > 0) throw new Error(`Unknown fragment kinds: ${unknown.join(', ')}`);
  const results = [];
  let scannedEntries = 0;
  const coverageMatchedTerms = new Set();
  for (const kind of kinds) {
    const entries = await readEntries(options.referencesRoot, kind);
    for (const entry of entries) {
      if (options.audience && entry.audience && entry.audience !== options.audience) continue;
      scannedEntries += 1;
      // Discovery indexes must answer partial queries. Requiring every term to hit
      // meant "photo gallery" returned [] while "gallery" returned two components,
      // and an empty result reads as "nothing like this exists" — the one answer a
      // discovery tool must never give wrongly. Full matches still outrank partial.
      const match = scoreEntry(entry, queryTerms, kind === 'industry' || kind === 'component');
      match.matchedTerms.forEach(term => coverageMatchedTerms.add(term));
      if (match.score > 0) results.push({ kind, ...match, entry });
    }
  }
  const limit = Math.min(Math.max(options.limit ?? 10, 1), MAX_RESULT_LIMIT);
  const selected = results
    .sort((left, right) => right.score - left.score
      || String(left.entry.id ?? left.entry.name).localeCompare(
        String(right.entry.id ?? right.entry.name),
        'en',
    ))
    .slice(0, limit);
  let formatted = selected;
  if (options.format === 'compact') formatted = selected.map(result => ({
    kind: result.kind,
    score: result.score,
    entry: compactEntry(result.entry, result.kind),
  }));
  if (options.format && options.format !== 'full') {
    if (options.format !== 'compact') {
      throw new Error(`Unsupported search result format: ${options.format}`);
    }
  }
  if (!options.includeCoverage) return formatted;
  const matchedTerms = queryTerms.filter(term => coverageMatchedTerms.has(term));
  return {
    coverage: {
      queryTerms,
      matchedTerms,
      unmatchedTerms: queryTerms.filter(term => !matchedTerms.includes(term)),
      scannedEntries,
      matchedEntries: results.length,
      returnedEntries: formatted.length,
      truncated: results.length > formatted.length,
    },
    results: formatted,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const value = flag => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const referencesRoot = value('--references');
  const query = value('--query');
  if (!referencesRoot || !query) {
    throw new Error('Usage: search-business-fragments.mjs --references <dir> --query <text> [--kinds entity,action,knowledge,visual] [--audience toc|tob] [--limit 10] [--format compact|full] [--coverage]');
  }
  const results = await searchBusinessFragments({
    referencesRoot: path.resolve(referencesRoot),
    query,
    kinds: value('--kinds')?.split(',').filter(Boolean),
    audience: value('--audience'),
    limit: value('--limit') ? Number(value('--limit')) : 10,
    format: value('--format'),
    includeCoverage: args.includes('--coverage'),
  });
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
