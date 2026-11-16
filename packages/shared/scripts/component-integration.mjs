import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planContractSurfaces } from './plan-contract-surfaces.mjs';

const FINAL_STATUSES = new Set(['reuse', 'adapt', 'replace', 'authored']);
const NON_PRODUCT_EVIDENCE =
  /(?:^|\/)(?:components\/ui|manus-business-components|pages\/ComponentShowcase)(?:\/|\.|$)|(?:^|\/)App\.[cm]?[jt]sx?$|(?:^|\/)(?:layout|shell)\.[cm]?[jt]sx?$/iu;

function words(value) {
  return String(value ?? '')
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function sameSurfaceType(viewType, componentName) {
  const type = words(viewType).join('');
  const name = words(componentName).join('');
  return name === type || name === `${type}view` || `${name}view` === type;
}

function appOf(appDefinition) {
  return appDefinition?.app ?? appDefinition ?? {};
}

function declaredViews(appDefinition) {
  const app = appOf(appDefinition);
  return planContractSurfaces(app).surfaces.map(surface => surface.definition);
}

function navigationFor(appDefinition, viewId) {
  const navigation = appOf(appDefinition).navigation;
  if (!Array.isArray(navigation)) return [];
  return navigation
    .filter(item => item?.view === viewId || item?.viewId === viewId)
    .map(item => ({
      ...(typeof item.label === 'string' ? { label: item.label } : {}),
      ...(typeof item.path === 'string' ? { path: item.path } : {}),
      ...(Array.isArray(item.roles) ? { roles: item.roles } : {}),
    }));
}

function entityFor(appDefinition, entityName) {
  const entities = appOf(appDefinition).entities;
  return Array.isArray(entities) ? entities.find(entity => entity?.name === entityName) : undefined;
}

function viewFieldNames(view, entity) {
  const declared = [];
  for (const [key, value] of Object.entries(view)) {
    if (/fields?$/iu.test(key)) {
      if (typeof value === 'string') declared.push(value);
      if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string') declared.push(item);
          if (typeof item?.field === 'string') declared.push(item.field);
          if (typeof item?.name === 'string') declared.push(item.name);
        }
      }
    }
  }
  const required = [entity?.primaryField, view.stateField, entity?.stateField].filter(Boolean);
  return [...new Set([...required, ...declared])];
}

function bindingsFor(appDefinition, view) {
  const entity = entityFor(appDefinition, view.entity);
  const stateField = view.stateField ?? entity?.stateField;
  return {
    ...(typeof entity?.primaryField === 'string' ? { primaryField: entity.primaryField } : {}),
    ...(typeof stateField === 'string' ? { stateField } : {}),
    ...(viewFieldNames(view, entity).length > 0 ? { fields: viewFieldNames(view, entity) } : {}),
    ...(Array.isArray(view.actions) ? { actions: view.actions } : {}),
  };
}

function matchingCandidate(view, candidates) {
  return (
    (candidates ?? []).find(candidate =>
      (candidate.suggestedSurfaces ?? []).some(surface => surface?.id === view.id),
    ) ??
    (candidates ?? []).find(
      candidate =>
        (candidate.suggestedSurfaces ?? []).length === 0 &&
        sameSurfaceType(view.type, candidate.name),
    )
  );
}

function mappingFor(appDefinition, view, candidate) {
  return {
    viewId: view.id,
    viewType: view.type,
    ...(typeof view.title === 'string' ? { title: view.title } : {}),
    ...(typeof view.entity === 'string' ? { entity: view.entity } : {}),
    ...(navigationFor(appDefinition, view.id).length > 0
      ? { navigation: navigationFor(appDefinition, view.id) }
      : {}),
    component: candidate.name,
    ...(candidate.importPath ? { importPath: candidate.importPath } : {}),
    bindings: bindingsFor(appDefinition, view),
    status: 'pending',
    rationale: '',
    evidence: [],
  };
}

export function createComponentIntegrationManifest({ appDefinition, candidates, previous }) {
  const previousByKey = new Map(
    (previous?.mappings ?? []).map(mapping => [
      `${mapping.viewId}\u0000${mapping.component}`,
      mapping,
    ]),
  );
  const mappings = declaredViews(appDefinition)
    .map(view => {
      const candidate = matchingCandidate(view, candidates);
      if (!candidate) return null;
      const expected = mappingFor(appDefinition, view, candidate);
      const existing = previousByKey.get(`${expected.viewId}\u0000${expected.component}`);
      return existing
        ? {
            ...expected,
            status: existing.status,
            rationale: existing.rationale,
            ...(existing.replacement ? { replacement: existing.replacement } : {}),
            evidence: Array.isArray(existing.evidence) ? existing.evidence : [],
          }
        : expected;
    })
    .filter(Boolean);
  return { schemaVersion: 1, mappings };
}

export function componentCandidatesFromApi(componentApi) {
  return (componentApi?.components ?? []).map(component => ({
    name: component.name,
    ...(component.importPath ? { importPath: component.importPath } : {}),
    suggestedSurfaces: Array.isArray(component.suggestedSurfaces)
      ? component.suggestedSurfaces
      : [],
  }));
}

function escapePattern(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function importsAndRenders(source, mapping) {
  const name = escapePattern(mapping.component);
  const target = mapping.importPath
    ? escapePattern(mapping.importPath)
    : `[^"']*manus-business-components/[^"']*${name}`;
  const imported = new RegExp(
    `import\\s+(?:type\\s+)?(?:\\{[^}]*\\b${name}\\b[^}]*\\}|${name})[\\s\\S]{0,240}?from\\s+["']${target}["']`,
    'u',
  ).test(source);
  return imported && new RegExp(`<${name}\\b`, 'u').test(source);
}

function declaresReplacement(source, replacementName) {
  const name = escapePattern(replacementName);
  return new RegExp(`(?:function|class|const)\\s+${name}\\b|<${name}\\b`, 'u').test(source);
}

function declaresViewRegion(source, viewId) {
  const literal = new RegExp(`data-view-id\\s*=\\s*["']${escapePattern(viewId)}["']`, 'u').test(
    source,
  );
  const runtimeBound = /data-view-id\s*=\s*\{[^}]+\}/u.test(source) && source.includes(viewId);
  return literal || runtimeBound;
}

// complete-batch and finalize must accept exactly the same evidence, or a batch
// passes on a rule finalize does not hold and the repair lands on the wrong file.
// Both ask this one question instead of each re-deriving it.
// SKILL.md has always ended the composition rule with "build from native markup where
// it does not [fit] -- a slice that reaches for none of it is a legitimate answer
// rather than a defect", and the brief tells the batch it may render a declared column
// as `<dt data-field-name="field">` in authored JSX. ADOPTION_NOT_RENDERED refused
// both, and its documented escape is unreachable for the Views that matter:
// sameSurfaceType rejects a replacement whose View type names the built-in, which is
// every EntityList, EntityDetail, GalleryView and EntityForm. So the standard surfaces
// were locked to one component's markup and the instructions were describing a freedom
// the gate did not grant. What adoption protects is that the region is a business
// surface rather than decoration -- so prove that directly: the View's own region, a
// call into the domain runtime, and every field the mapping declares emitted as a
// field marker.
const DOMAIN_RUNTIME_CALL = /trpc\.manusDomain\.|useViewRecords\s*\(/u;

function rendersDeclaredField(source, field) {
  const escaped = escapePattern(field);
  return new RegExp(
    `data-field-name\\s*=\\s*(?:["']${escaped}["']|\\{\\s*["'\`]${escaped}["'\`]\\s*\\})`,
    'u',
  ).test(source);
}

export function authoredViewTakeover(source, mapping) {
  if (!declaresViewRegion(source, mapping?.viewId)) return { taken: false, bound: false, missing: [] };
  if (!DOMAIN_RUNTIME_CALL.test(source)) return { taken: false, bound: false, missing: [] };
  const declared = [
    ...new Set(
      [mapping?.bindings?.primaryField, ...(mapping?.bindings?.fields ?? [])].filter(
        field => typeof field === 'string' && field.length > 0,
      ),
    ),
  ];
  const missing = declared.filter(field => !rendersDeclaredField(source, field));
  return { taken: missing.length === 0, bound: true, missing };
}

export function rendersMappedComponent(source, mapping) {
  if (
    !declaresViewRegion(source, mapping.viewId) &&
    !declaresContractDrivenRuntimeRegion(source, mapping)
  ) {
    return false;
  }
  return importsAndRenders(source, mapping);
}

function declaresContractDrivenRuntimeRegion(source, mapping) {
  if (!/data-view-id\s*=\s*\{[^}]+\}/u.test(source)) return false;
  if (!/(?:app|contract)\.views\.find\s*\(/u.test(source)) return false;
  const viewType = escapePattern(mapping.viewType);
  return new RegExp(
    `(?:activeView|currentView)[^\n]{0,80}type[^\n]{0,40}(?:===|==)\\s*["']${viewType}["']`,
    'u',
  ).test(source);
}

function productEvidencePath(root, evidencePath) {
  if (typeof evidencePath !== 'string' || !evidencePath.startsWith('client/src/')) {
    throw new Error(
      `Component integration evidence must be a client/src product path: ${evidencePath}`,
    );
  }
  const normalized = path.posix.normalize(evidencePath);
  if (
    normalized !== evidencePath ||
    normalized.includes('..') ||
    NON_PRODUCT_EVIDENCE.test(normalized)
  ) {
    throw new Error(`Component integration evidence must point to a product page: ${evidencePath}`);
  }
  const resolved = path.resolve(root, ...normalized.split('/'));
  const clientRoot = `${path.resolve(root, 'client/src')}${path.sep}`;
  if (!resolved.startsWith(clientRoot)) {
    throw new Error(`Component integration evidence escapes client/src: ${evidencePath}`);
  }
  return resolved;
}

function comparableMappings(manifest) {
  return (manifest.mappings ?? []).map(mapping => ({
    viewId: mapping.viewId,
    component: mapping.component,
    viewType: mapping.viewType,
  }));
}

async function productSources(root) {
  const sourceRoot = path.join(root, 'client/src');
  const results = [];
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'manus-business-components' || entry.name === 'ui') continue;
        await visit(absolute);
      } else if (/\.[cm]?[jt]sx?$/u.test(entry.name)) {
        const relative = path.relative(root, absolute).split(path.sep).join('/');
        if (!NON_PRODUCT_EVIDENCE.test(relative)) {
          results.push({ relative, source: await readFile(absolute, 'utf8') });
        }
      }
    }
  }
  await visit(sourceRoot).catch(error => {
    if (error?.code !== 'ENOENT') throw error;
  });
  return results.sort((left, right) => left.relative.localeCompare(right.relative));
}

// An adapted copy was recorded as `reuse`, because the status only ever moved to
// `adapt` when the mapping already said so -- and nothing sets that before the slice
// is written. The closure ledger already knows: it holds the digest materialization
// last wrote, so a copy that no longer matches is one the batch changed.
const COMPONENT_COPY = /^client\/src\/manus-business-components\/(?:core|enterprise|presentation)\/([^/]+)\/index\.tsx$/u;

export async function adaptedComponentNames(root) {
  const ledger = await readFile(path.join(root, '.manus/component-closure.json'), 'utf8')
    .then(text => JSON.parse(text)?.files ?? {})
    .catch(() => ({}));
  const adapted = new Set();
  for (const [relativePath, digest] of Object.entries(ledger)) {
    const component = COMPONENT_COPY.exec(relativePath)?.[1];
    if (!component) continue;
    const current = await readFile(path.join(root, relativePath)).catch(() => null);
    if (!current) continue;
    if (createHash('sha256').update(current).digest('hex') !== digest) adapted.add(component);
  }
  return adapted;
}

async function deriveReuseEvidence(root, manifest) {
  const sources = await productSources(root);
  const adapted = await adaptedComponentNames(root);
  return {
    ...manifest,
    mappings: manifest.mappings.map(mapping => {
      if (mapping.status === 'replace') return mapping;
      const matches = sources
        .filter(
          ({ source }) =>
            declaresViewRegion(source, mapping.viewId) && importsAndRenders(source, mapping),
        )
        .map(({ relative }) => relative);
      if (matches.length === 0) {
        // A View the slice took over is a finished decision, not a pending one; left
        // unpromoted it fails as "decision is pending" with nothing the batch can do.
        const authored = sources
          .filter(({ source }) => authoredViewTakeover(source, mapping).taken)
          .map(({ relative }) => relative);
        if (authored.length === 0) return mapping;
        return {
          ...mapping,
          status: 'authored',
          rationale:
            mapping.rationale?.trim().length >= 12
              ? mapping.rationale
              : 'The slice renders this View from its own markup, bound to the domain runtime and the declared fields.',
          evidence: authored,
        };
      }
      const adaptedHere = adapted.has(mapping.component) || mapping.status === 'adapt';
      return {
        ...mapping,
        status: adaptedHere ? 'adapt' : 'reuse',
        rationale:
          mapping.rationale?.trim().length >= 12
            ? mapping.rationale
            : adaptedHere
              ? 'The copied component was modified in this app for this View; the shared library is unchanged.'
              : 'Offline source inspection verified this component on the declared product View.',
        evidence: matches,
      };
    }),
  };
}

export async function verifyComponentIntegration({ root, appDefinition, candidates, manifest }) {
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.mappings)) {
    throw new Error('component-integration.json must use schemaVersion 1 with mappings');
  }
  if (declaredViews(appDefinition).length > 0 && (candidates ?? []).length === 0) {
    throw new Error(
      'The product contract has reachable Views but no built-in business component foundation was selected',
    );
  }
  const expected = createComponentIntegrationManifest({ appDefinition, candidates });
  if (
    JSON.stringify(comparableMappings(expected)) !== JSON.stringify(comparableMappings(manifest))
  ) {
    throw new Error('Component integration mappings disagree with the final app contract');
  }
  const counts = { reuse: 0, adapt: 0, replace: 0, authored: 0 };
  for (const mapping of manifest.mappings) {
    if (!FINAL_STATUSES.has(mapping.status)) {
      throw new Error(`Component integration decision is pending for ${mapping.viewId}`);
    }
    if (typeof mapping.rationale !== 'string' || mapping.rationale.trim().length < 12) {
      throw new Error(`Component integration requires a concrete rationale for ${mapping.viewId}`);
    }
    if (!Array.isArray(mapping.evidence) || mapping.evidence.length === 0) {
      throw new Error(`Component integration requires product evidence for ${mapping.viewId}`);
    }
    if (mapping.status === 'replace') {
      if (
        !mapping.replacement ||
        !['indexed-component', 'custom-business-component', 'native-semantics'].includes(
          mapping.replacement.kind,
        ) ||
        typeof mapping.replacement.name !== 'string' ||
        mapping.replacement.name.trim().length < 3 ||
        typeof mapping.replacement.missingCapability !== 'string' ||
        mapping.replacement.missingCapability.trim().length < 3
      ) {
        throw new Error(`Replacement for ${mapping.viewId} requires a named capability gap`);
      }
      if (sameSurfaceType(mapping.viewType, mapping.component)) {
        throw new Error(
          `View ${mapping.viewId} has an exact built-in business component ${mapping.component}; reuse or adapt it instead of replacing it`,
        );
      }
    }
    let hasEvidence = false;
    for (const evidencePath of mapping.evidence) {
      const source = await readFile(productEvidencePath(root, evidencePath), 'utf8');
      if (mapping.status === 'replace') {
        if (
          !declaresViewRegion(source, mapping.viewId) &&
          !declaresContractDrivenRuntimeRegion(source, mapping)
        )
          continue;
        hasEvidence ||= declaresReplacement(source, mapping.replacement.name);
      } else if (mapping.status === 'authored') {
        hasEvidence ||= authoredViewTakeover(source, mapping).taken;
      } else {
        hasEvidence ||= rendersMappedComponent(source, mapping);
      }
    }
    if (!hasEvidence) {
      const expectedBehavior =
        mapping.status === 'replace'
          ? `declare ${mapping.replacement.name}`
          : mapping.status === 'authored'
            ? `render the View region from the domain runtime with a data-field-name marker for every declared field`
            : `import and render ${mapping.component}`;
      throw new Error(
        `Evidence for ${mapping.viewId} must reference the View and ${expectedBehavior}`,
      );
    }
    counts[mapping.status] += 1;
  }
  return { mappings: manifest.mappings.length, ...counts };
}

export async function syncComponentIntegration(root) {
  const manifestPath = path.join(root, 'industry/component-integration.json');
  const [appDefinition, componentApi] = await Promise.all([
    readFile(path.join(root, 'industry/final-app-definition.json'), 'utf8').then(JSON.parse),
    readFile(path.join(root, 'industry/component-api.json'), 'utf8').then(JSON.parse),
  ]);
  const previous = await readFile(manifestPath, 'utf8')
    .then(JSON.parse)
    .catch(error => {
      if (error?.code === 'ENOENT') return undefined;
      throw error;
    });
  const manifest = await deriveReuseEvidence(
    root,
    createComponentIntegrationManifest({
      appDefinition,
      candidates: componentCandidatesFromApi(componentApi),
      previous,
    }),
  );
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

async function main() {
  const root = process.argv[2];
  if (!root || process.argv[3] !== '--sync') {
    throw new Error('Usage: component-integration.mjs <generated-app-root> --sync');
  }
  process.stdout.write(
    `${JSON.stringify(await syncComponentIntegration(path.resolve(root)), null, 2)}\n`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
