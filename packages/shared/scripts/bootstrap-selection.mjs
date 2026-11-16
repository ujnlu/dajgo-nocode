import { execFileSync } from 'node:child_process';
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserRuntimePreflight } from './browser-runtime.mjs';
import { fixtureIdentityField, providerBlocksDemoFixtures } from './generation-governance.mjs';
import { promptDeclaresAudience, resolveIndustryPrompt } from './resolve-industry-prompt.mjs';
import { readIndexText } from './read-index.mjs';
import {
  LARGE_APP_FAMILY_RANGE,
  LARGE_APP_LEAF_VIEW_COUNT,
  familyImplementationPath,
} from './page-family-plan.mjs';
import {
  createSelectionDraft,
  ensureRequirementNavigation,
  suggestRequirementContractKeys,
} from './selection-draft.mjs';

const SCRIPT_ROOT = path.dirname(fileURLToPath(import.meta.url));

const RECOVERABLE_PREFLIGHT_CODES = new Set([
  'REQUIREMENT_AUTH_GAP',
  'REQUIREMENT_CONTRACT_GAP',
  'REQUIREMENT_DOMAIN_GAP',
  'REQUIREMENT_INTERACTION_GAP',
  'REQUIREMENT_NAVIGATION_GAP',
  'REQUIREMENT_VIEW_GAP',
  'REQUIREMENT_WORKFLOW_GAP',
]);

// The blockers a preflight reports, as a value that changes only when the gate's
// verdict changes: code plus the requirement it names, order-independent.
export function preflightBlockerFingerprint(preflight) {
  return [...new Set((preflight?.blockers ?? []).flatMap(blocker => {
    const ids = (blocker?.requirementIds ?? []).map(id => String(id));
    return ids.length > 0 ? ids.map(id => `${blocker?.code}#${id}`) : [String(blocker?.code)];
  }))].sort().join('|');
}

async function readPreflightBlockerLedger(ledgerPath) {
  try {
    const parsed = JSON.parse(await readFile(ledgerPath, 'utf8'));
    const { schemaVersion: _schemaVersion, ...audiences } = parsed ?? {};
    return audiences;
  } catch {
    return {};
  }
}

async function clearPreflightBlockerLedger(ledgerPath, audience) {
  const ledger = await readPreflightBlockerLedger(ledgerPath);
  if (!(audience in ledger)) return;
  delete ledger[audience];
  await mkdir(path.dirname(ledgerPath), { recursive: true });
  await writeFile(ledgerPath, `${JSON.stringify({ schemaVersion: 1, ...ledger }, null, 1)}\n`);
}

// Workflow commands print their JSON result and exit nonzero on failed or
// blocked status. execFileSync throws on that exit code, so parse the result
// out of the error's captured stdout instead of losing it — otherwise every
// blocked preflight surfaces as a bare "Command failed" and the bounded
// recovery below becomes dead code.
export function parseCommandJson(runCommand, executable, args, options) {
  try {
    return JSON.parse(runCommand(executable, args, options));
  } catch (error) {
    const stdout = typeof error?.stdout === 'string' ? error.stdout.trim() : '';
    if (stdout.startsWith('{')) {
      try {
        return JSON.parse(stdout);
      } catch {
        // fall through to rethrow with stderr context
      }
    }
    const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : '';
    if (stderr && error instanceof Error) {
      error.message = `${error.message}\n${stderr.slice(-600)}`;
    }
    throw error;
  }
}

function preflightBlockerCodes(report) {
  // Compact preflight results carry an empty `errors` array beside the real
  // `blockers` list, so an empty array must not shadow the blockers.
  const items = (report.errors?.length ? report.errors : report.blockers) ?? [];
  return [...new Set(items
    .map(item => typeof item === 'string' ? item : item?.code)
    .map(item => /^([A-Z][A-Z0-9_]+)/u.exec(String(item ?? ''))?.[1])
    .filter(Boolean))];
}

function canRetryPreflight(report) {
  const codes = preflightBlockerCodes(report);
  return codes.length > 0 && codes.every(code => RECOVERABLE_PREFLIGHT_CODES.has(code));
}

const LOCAL_PACK_FILES = Object.freeze([
  'pack.json',
  'app-definition.json',
  'visual-recommendation.json',
]);
const PACK_SCHEMA_REFERENCES = Object.freeze({
  toc: 'toc/minimal-portfolio',
  tob: 'tob/app-promo-operations',
});

// --local-pack <audience>=<dir>: a domain pack authored in the workspace for a
// domain the catalog does not cover. The dir must be <root>/<audience>/<name>
// and contain the four standard pack files; it then flows through the same
// selection, preflight, and scaffold gates as a catalog pack.
export async function resolveLocalPack(value) {
  if (!value) return null;
  const separator = value.indexOf('=');
  const audience = separator > 0 ? value.slice(0, separator) : '';
  const dir = path.resolve(value.slice(separator + 1));
  if (!['toc', 'tob'].includes(audience)) {
    throw new Error(`LOCAL_PACK_INVALID: use --local-pack <toc|tob>=<pack-dir>, got "${value}"`);
  }
  const name = path.basename(dir);
  if (!/^[a-z0-9][a-z0-9-]*$/u.test(name)) {
    throw new Error(`LOCAL_PACK_INVALID: pack directory name must match [a-z0-9-]: ${name}`);
  }
  if (path.basename(path.dirname(dir)) !== audience) {
    throw new Error(`LOCAL_PACK_INVALID: pack dir must end with /${audience}/${name}`);
  }
  for (const file of LOCAL_PACK_FILES) {
    await access(path.join(dir, file)).catch(() => {
      throw new Error(`LOCAL_PACK_INVALID: missing ${file} in ${dir}`);
    });
  }
  return { audience, packId: `${audience}/${name}`, root: path.dirname(path.dirname(dir)), dir };
}

// Continuation handoff for a domain the catalog cannot map: the model authors
// a bounded local pack (schema mirrored from a small official pack, business
// truth from the PRD), then reruns bootstrap with --local-pack. The authored
// pack still passes every existing gate; nothing bypasses validation.
export function buildPackAuthoringHandoff({
  audience,
  resolvedOutputDir,
  resolvedPromptFile,
  references,
  industryPacksRoot,
  databaseTool,
  runtime,
  throughScaffold,
  preflight,
  resolution,
  inferredProjectName,
  bootstrapScript,
  nodeExecutable = process.execPath,
}) {
  const slugBase = /^[a-z0-9][a-z0-9-]*$/u.test(inferredProjectName ?? '')
    ? inferredProjectName
    : 'authored-domain';
  const packName = `${slugBase}`.slice(0, 48).replace(/-+$/u, '');
  const packDir = path.join(resolvedOutputDir, 'local-packs', audience, packName);
  const schemaReferenceRoot = path.join(
    path.resolve(industryPacksRoot),
    PACK_SCHEMA_REFERENCES[audience],
  );
  const retryOutputDir = path.join(resolvedOutputDir, 'local-pack-retry');
  const q = JSON.stringify;
  const retryCommand = [
    q(nodeExecutable),
    q(bootstrapScript),
    '--prompt-file', q(resolvedPromptFile),
    '--references', q(path.resolve(references)),
    '--industry-packs-root', q(path.resolve(industryPacksRoot)),
    '--database-tool', databaseTool,
    '--runtime', runtime,
    ...(throughScaffold ? ['--through-scaffold'] : []),
    '--output-dir', q(retryOutputDir),
    '--local-pack', q(`${audience}=${packDir}`),
  ].join(' ');
  return {
    schemaVersion: 1,
    phase: 'discover',
    status: 'pack-authoring-required',
    audience,
    nextAction: 'author-local-industry-pack',
    reason:
      `${resolution?.selectedIndustryPacks?.[audience] ?? 'the selected pack'} cannot map the explicit PRD leaves for this domain `
      + `(match confidence: ${resolution?.confidence ?? 'unknown'}); the catalog has no closer pack, so author one from the PRD`,
    blockers: (preflight?.blockers ?? []).slice(0, 4),
    packTarget: packDir,
    requiredFiles: [...LOCAL_PACK_FILES],
    schemaReference: schemaReferenceRoot,
    allowedReads: LOCAL_PACK_FILES.map(file => path.join(schemaReferenceRoot, file)),
    allowedWrites: LOCAL_PACK_FILES.map(file => path.join(packDir, file)),
    constraints: {
      appDefinitionMaxBytes: 160000,
      maxViews: 60,
      businessTruth: 'entities, fields, states, roles, actions, and workflows must come from the PRD; never invent private records or unrelated capabilities',
      createReachability: 'every required field must be settable when a record is created: list it in an EntityForm fields or initialValues, or give it a default, an autonumber type, or a rules.assignment effect; a required readOnly field nothing derives makes every create of that entity fail',
    },
    instruction:
      'Author a complete local industry pack for this domain: read the three schemaReference files once and mirror their JSON schema exactly, write the three allowedWrites files with this PRD\'s entities, views, actions, roles, workflows, keywords, and a coherent visual system, then execute retryCommand byte-for-byte. Do not modify Skill assets or reuse the reference pack\'s business content.',
    retryCommand,
  };
}

function nodeVersionParts(version) {
  return String(version).replace(/^v/u, '').split('.').map(value => Number.parseInt(value, 10));
}

export function selectCompatibleNodeExecutable({ currentVersion, currentExecutable, candidates = [] }) {
  const compatible = version => {
    const [major = 0, minor = 0] = nodeVersionParts(version);
    return major > 22 || (major === 22 && minor >= 13);
  };
  if (compatible(currentVersion)) return currentExecutable;
  return candidates
    .filter(candidate => compatible(candidate.version))
    .sort((left, right) => right.version.localeCompare(left.version, 'en', { numeric: true }))[0]
    ?.executable;
}

export async function installedNodeCandidates({
  versionsRoot = path.join(process.env.NVM_DIR ?? path.join(process.env.HOME ?? '', '.nvm'), 'versions/node'),
} = {}) {
  try {
    const candidates = (await readdir(versionsRoot, { withFileTypes: true }))
      .filter(entry => entry.isDirectory())
      .map(entry => ({
        version: entry.name,
        executable: path.join(versionsRoot, entry.name, 'bin/node'),
      }));
    const available = await Promise.all(candidates.map(async candidate => {
      try {
        await access(candidate.executable);
        return candidate;
      } catch {
        return null;
      }
    }));
    return available.filter(Boolean);
  } catch {
    return [];
  }
}

export function compactPlanningBriefForBatch(brief) {
  const businessContext = brief?.businessContext
    ? {
        ...brief.businessContext,
        acceptedRequirements: (brief.businessContext.acceptedRequirements ?? []).map(
          ({ id, text }) => ({ id, text }),
        ),
      }
    : brief?.businessContext;
  const fixtures = brief?.fixtures?.status === 'pending'
    ? {
        status: 'pending',
        writeTarget: brief.fixtures.writeTarget,
        responseShape: {
          fixtures: {
            entities: [{ entity: '<entity>', mode: 'initial-data|empty-state', records: [], reason: '<required for empty-state>' }],
            relationships: brief.fixtures.template?.relationships ?? [],
          },
        },
        pendingEntities: brief.fixtures.pendingEntities ?? [],
      }
    : brief?.fixtures;
  const pageFamilies = brief?.pageFamilies?.status === 'pending'
    ? {
        status: 'pending',
        familyCatalog: brief.pageFamilies.template?.familyCatalog ?? [],
        pendingViewIds: brief.pageFamilies.template?.pendingViewIds ?? [],
        views: brief.pageFamilies.template?.views ?? [],
      }
    : brief?.pageFamilies;
  return {
    schemaVersion: brief?.schemaVersion ?? 1,
    phase: brief?.phase ?? 'planning',
    businessContext,
    pageFamilies,
    fixtures,
  };
}

function authoredFamilyKind(viewType = '') {
  if (/dashboard|analytics|chart|report|stat|funnel|pivot/iu.test(viewType)) return 'analytics';
  if (/form|wizard|intake|builder/iu.test(viewType)) return 'intake';
  if (/detail|profile|dossier/iu.test(viewType)) return 'dossier';
  if (/calendar|schedule|booking|gantt/iu.test(viewType)) return 'scheduling';
  if (/kanban|board|queue|workflow|process/iu.test(viewType)) return 'workflow';
  if (/catalog|gallery|media|grid|showcase|comparison/iu.test(viewType)) return 'catalog';
  if (/config|setting|permission|object|studio|admin/iu.test(viewType)) return 'configuration';
  return 'operations';
}

// A JSONL planning response carries one row per View, and every row used to become
// its own family. At or above the large-app threshold the plan gate demands 6-10
// families, so the prewritten response was unsatisfiable however it was authored --
// the repair loop could only re-word rows it had no way to regroup. Rows now name
// the family they join, and this is the grouping the template proposes.
export function groupPendingViews(views) {
  const pending = views ?? [];
  if (pending.length < LARGE_APP_LEAF_VIEW_COUNT) {
    return pending.map(view => ({ id: `family-${view.viewId}`, views: [view] }));
  }
  const buckets = new Map();
  for (const view of pending) {
    const kind = authoredFamilyKind(view.viewType ?? '');
    if (!buckets.has(kind)) buckets.set(kind, []);
    buckets.get(kind).push(view);
  }
  const groups = [...buckets.entries()].map(([kind, items]) => ({ kind, views: items }));
  while (groups.length < LARGE_APP_FAMILY_RANGE.min) {
    const largest = [...groups].sort((left, right) => right.views.length - left.views.length)[0];
    if (!largest || largest.views.length < 2) break;
    groups.push({ kind: largest.kind, views: largest.views.splice(Math.ceil(largest.views.length / 2)) });
  }
  while (groups.length > LARGE_APP_FAMILY_RANGE.max) {
    groups.sort((left, right) => left.views.length - right.views.length);
    const [first, second] = groups.splice(0, 2);
    groups.push({ kind: first.kind, views: [...first.views, ...second.views] });
  }
  const counts = new Map();
  return groups.map(group => {
    const index = (counts.get(group.kind) ?? 0) + 1;
    counts.set(group.kind, index);
    return { id: `family-${group.kind}-${index}`, views: group.views };
  });
}

// A family may hold several Views, and the plan gate rejects a semantic variant
// reused inside one family, so a View without its own variant takes a positional id.
function groupVariantIds(group) {
  const used = new Set();
  return group.views.map((view, index) => {
    const declared = typeof view.semanticVariant === 'string' ? view.semanticVariant.trim() : '';
    const id = declared && !used.has(declared) ? declared : `${group.id}-surface-${index + 1}`;
    used.add(id);
    return id;
  });
}

function familyRenderKey(familyId) {
  return `family:${String(familyId).replace(/^family-/u, '')}`;
}

export function planningResponseTemplate(brief, { blockedFixtureEntities = new Set() } = {}) {
  const pendingViews = brief?.pageFamilies?.status === 'pending'
    ? brief.pageFamilies.template?.views ?? brief.pageFamilies.views ?? []
    : [];
  const pendingGroups = groupPendingViews(pendingViews);
  const taskTopology = viewType => {
    if (/calendar|schedule/iu.test(viewType)) return 'calendar';
    if (/stats|analytics|dashboard|chart/iu.test(viewType)) return 'analytics';
    if (/config|setting/iu.test(viewType)) return 'configuration';
    if (/map|matrix|capacity|board/iu.test(viewType)) return 'resource-matrix';
    if (/workflow|form|kanban|queue/iu.test(viewType)) return 'workflow-queue';
    return 'record-dossier';
  };
  return {
    ...(brief?.pageFamilies?.status === 'pending'
      ? {
          pageFamilies: {
            families: pendingGroups.map(group => ({
              id: group.id,
              name: '<business family name>',
              pageJob: '<primary page job>',
              topology: '<industry-specific region composition>',
              reusableRegions: group.views.map(view => view.viewId),
              responsiveTransformation: '<desktop to mobile transformation>',
              componentStrategy: '<selected component strategy>',
              industrySignature: '<industry-specific visual signature>',
              implementationPath: familyImplementationPath(group.id),
              renderKey: familyRenderKey(group.id),
              semanticVariants: group.views.map((view, index) => ({
                id: groupVariantIds(group)[index],
                businessQuestion: '<question this View answers>',
                primaryResult: '<visible business result>',
                taskTopology: taskTopology(view.viewType ?? ''),
                primaryDecision: '<decision enabled by this View>',
                primaryAction: '<main executable action>',
                decisionSignals: ['<signal one>', '<signal two>'],
              })),
            })),
            assignments: pendingGroups.flatMap(group => {
              const variantIds = groupVariantIds(group);
              return group.views.map((view, index) => ({
                viewId: view.viewId,
                familyId: group.id,
                semanticVariant: variantIds[index],
              }));
            }),
          },
        }
      : {}),
    ...(brief?.fixtures?.status === 'pending'
      ? {
          fixtures: {
            entities: (brief.fixtures.pendingEntities ?? []).map(({
              entity,
              stateField,
              expectedStates = [],
            }) => {
              if (blockedFixtureEntities.has(entity)) {
                return {
                  entity,
                  mode: 'empty-state',
                  records: [],
                  reason: '<concrete policy reason>',
                };
              }
              const recordCount = Math.max(3, expectedStates.length);
              return {
                entity,
                mode: 'initial-data',
                recordsBySlot: Object.fromEntries(
                  Array.from({ length: recordCount }, (_unused, index) => [
                    `slot-${index + 1}`,
                    stateField && expectedStates[index]
                      ? { [stateField]: expectedStates[index] }
                      : {},
                  ]),
                ),
              };
            }),
            relationships: [],
          },
        }
      : {}),
  };
}

export function planningResponseRows(
  brief,
  { audience, blockedFixtureEntities = new Set() } = {},
) {
  const response = planningResponseTemplate(brief, { blockedFixtureEntities });
  const fixtureHints = new Map(
    (brief?.fixtures?.pendingEntities ?? []).map(entity => [entity.entity, {
      referenceDate: brief?.fixtures?.referenceDate,
      fields: entity.fields ?? [],
    }]),
  );
  const rows = [];
  // One row per View, each naming its family: several rows may share a family, and
  // the family-level fields repeat across them so any single row stays self-describing.
  for (const assignment of response.pageFamilies?.assignments ?? []) {
    const family = (response.pageFamilies.families ?? []).find(item => item.id === assignment.familyId);
    if (!family) continue;
    const variant = family.semanticVariants?.find(item => item.id === assignment.semanticVariant)
      ?? family.semanticVariants?.[0] ?? {};
    rows.push({
      kind: 'page-family',
      audience,
      viewId: assignment.viewId,
      familyId: family.id,
      name: family.name,
      pageJob: family.pageJob,
      topology: family.topology,
      responsiveTransformation: family.responsiveTransformation,
      componentStrategy: family.componentStrategy,
      industrySignature: family.industrySignature,
      businessQuestion: variant.businessQuestion,
      primaryResult: variant.primaryResult,
      primaryDecision: variant.primaryDecision,
      primaryAction: variant.primaryAction,
      decisionSignals: variant.decisionSignals,
    });
  }
  for (const entity of response.fixtures?.entities ?? []) {
    if (entity.mode === 'empty-state') {
      rows.push({
        kind: 'fixture-empty',
        audience,
        entity: entity.entity,
        reason: 'Private or transactional ToC records are created by the signed-in user.',
      });
      continue;
    }
    const hints = fixtureHints.get(entity.entity);
    for (const [recordIndex, [slot, record]] of Object.entries(entity.recordsBySlot ?? {}).entries()) {
      rows.push({
        kind: 'fixture-record',
        audience,
        entity: entity.entity,
        slot,
        record,
        ...(hints?.referenceDate ? { referenceDate: hints.referenceDate } : {}),
        ...(recordIndex === 0 && hints?.fields?.length ? { fieldHints: hints.fields } : {}),
      });
    }
  }
  return rows;
}

const VALID_TASK_TOPOLOGIES = new Set([
  'analytics',
  'calendar',
  'configuration',
  'record-dossier',
  'resource-matrix',
  'risk-worklist',
  'workflow-queue',
]);

function defaultTaskTopology(viewType = '') {
  if (/calendar|schedule/iu.test(viewType)) return 'calendar';
  if (/stats|analytics|dashboard|chart/iu.test(viewType)) return 'analytics';
  if (/config|setting/iu.test(viewType)) return 'configuration';
  if (/map|matrix|capacity|board/iu.test(viewType)) return 'resource-matrix';
  if (/workflow|form|kanban|queue/iu.test(viewType)) return 'workflow-queue';
  return 'record-dossier';
}

// A closed-value field can only ever hold one of its declared options, so there is no
// identity to derive from it. `MemorialTribute.primaryField` is `kind`, a select whose
// options are exactly 蜡烛 and 鲜花, and the fixture rule wants one record per declared
// state -- three of them. The third cloned the first and appended a suffix, so the
// product shipped a tribute card reading `蜡烛-state-3`: a value outside the field's own
// option set, printed as its label. Records on a closed-value field are allowed to
// repeat; the state field is what makes them distinct.
function closedValueOptions(options) {
  if (!Array.isArray(options) || options.length === 0) return null;
  const values = options
    .map(option => (option && typeof option === 'object' ? option.value ?? option.label : option))
    .filter(value => typeof value === 'string' && value.length > 0);
  return values.length > 0 ? values : null;
}

function nextIdentity(seed, stateIndex, identityType, identityOptions) {
  const closed = closedValueOptions(identityOptions);
  if (closed) return closed.includes(seed) ? seed : closed[stateIndex % closed.length];
  const offset = stateIndex + 1;
  if (identityType === 'date' && typeof seed === 'string') {
    const parsed = new Date(`${seed}T00:00:00.000Z`);
    if (!Number.isNaN(parsed.getTime())) {
      parsed.setUTCDate(parsed.getUTCDate() + offset);
      return parsed.toISOString().slice(0, 10);
    }
  }
  if (identityType === 'datetime' && typeof seed === 'string') {
    const parsed = new Date(seed);
    if (!Number.isNaN(parsed.getTime())) {
      parsed.setUTCMinutes(parsed.getUTCMinutes() + offset);
      return parsed.toISOString();
    }
  }
  if (typeof seed === 'number') return seed + offset;
  return `${String(seed ?? 'record')}-state-${stateIndex + 1}`;
}

function normalizeFixtureEntity(entity, expected) {
  if (!expected || entity?.mode !== 'initial-data') return entity;
  const expectedStates = expected.expectedStates ?? [];
  const stateField = expected.stateField;
  const identityField = expected.identityField ?? 'id';
  const limit = Math.max(3, expectedStates.length);
  const records = entity.recordsBySlot && typeof entity.recordsBySlot === 'object'
    ? Array.from({ length: limit }, (_unused, index) => {
        const authored = entity.recordsBySlot[`slot-${index + 1}`];
        const record = authored && typeof authored === 'object' && !Array.isArray(authored)
          ? authored
          : {};
        return stateField && expectedStates[index]
          ? { ...record, [stateField]: expectedStates[index] }
          : record;
      })
    : Array.isArray(entity.records) ? entity.records : [];
  const selected = [];
  const used = new Set();
  for (const state of expectedStates) {
    const index = records.findIndex((record, recordIndex) =>
      !used.has(recordIndex) && record?.[stateField] === state);
    if (index >= 0) {
      selected.push(records[index]);
      used.add(index);
      continue;
    }
    const seed = records[0];
    if (seed) {
      selected.push({
        ...seed,
        [identityField]: nextIdentity(seed[identityField], selected.length, expected.identityType, expected.identityOptions),
        [stateField]: state,
      });
    }
  }
  for (let index = 0; index < records.length && selected.length < limit; index += 1) {
    if (!used.has(index)) selected.push(records[index]);
  }
  const identities = new Set();
  const normalizedRecords = selected.slice(0, limit).map((record, recordIndex) => {
    const closed = closedValueOptions(expected.identityOptions);
    let identity = record?.[identityField];
    let attempt = recordIndex;
    if (closed) {
      if (identity == null || identity === '' || !closed.includes(identity)) {
        identity = closed[recordIndex % closed.length];
      }
    } else {
      while (identity == null || identity === '' || identities.has(identity)) {
        identity = nextIdentity(record?.[identityField], attempt, expected.identityType);
        attempt += 1;
      }
    }
    identities.add(identity);
    return identity === record?.[identityField] ? record : { ...record, [identityField]: identity };
  });
  const { recordsBySlot: _recordsBySlot, ...normalizedEntity } = entity;
  return {
    ...normalizedEntity,
    identityField,
    stateField,
    expectedStates,
    records: normalizedRecords,
  };
}

function fixtureDate(referenceDate, offset, includeTime = false) {
  const parsed = new Date(`${referenceDate ?? '2026-01-01'}T09:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + offset);
  return includeTime ? parsed.toISOString() : parsed.toISOString().slice(0, 10);
}

function fallbackFixtureValue({ entityName, field, index, referenceDate, expectedStates }) {
  const fieldName = field?.name ?? 'field';
  const label = field?.label ?? fieldName;
  if (fieldName === 'id') return `${entityName.toLocaleLowerCase('en')}-${index + 1}`;
  if (field?.relationEntity) return `${field.relationEntity.toLocaleLowerCase('en')}-1`;
  const options = field?.options ?? [];
  if (options.length > 0) return options[index % options.length];
  if (expectedStates?.length > 0 && /status|state/iu.test(fieldName)) {
    return expectedStates[index % expectedStates.length];
  }
  if (field?.type === 'date') return fixtureDate(referenceDate, index);
  if (field?.type === 'datetime') return fixtureDate(referenceDate, index, true);
  if (['number', 'integer', 'currency', 'decimal'].includes(field?.type)) return (index + 1) * 10;
  if (field?.type === 'boolean') return index % 2 === 0;
  if (field?.type === 'email') return `demo-${index + 1}@example.invalid`;
  if (field?.type === 'phone') return `0000000${String(index + 1).padStart(4, '0')}`;
  if (/image|photo|cover|thumbnail/iu.test(fieldName) || field?.type === 'image') return '';
  return `${label}演示${index + 1}`;
}

function fallbackFixtureEntity(expected, contractEntity, referenceDate) {
  const identityField = expected.identityField ?? fixtureIdentityField(contractEntity);
  const fields = contractEntity?.fields ?? expected.fields ?? [];
  const recordCount = Math.max(3, expected.expectedStates?.length ?? 0);
  const records = Array.from({ length: recordCount }, (_unused, index) => Object.fromEntries(
    fields
      .filter(field => field?.sensitive !== true)
      .map(field => [field.name, fallbackFixtureValue({
        entityName: expected.entity,
        field,
        index,
        referenceDate,
        expectedStates: expected.expectedStates,
      })]),
  ));
  if (!fields.some(field => field?.name === identityField)) {
    records.forEach((record, index) => {
      record[identityField] = `${expected.entity.toLocaleLowerCase('en')}-${index + 1}`;
    });
  }
  return normalizeFixtureEntity({
    entity: expected.entity,
    mode: 'initial-data',
    records,
  }, expected);
}

function providerBlocksFixture(appDefinition, entityName) {
  const entity = (appDefinition?.app?.entities ?? []).find(item => item.name === entityName);
  if (!entity) return false;
  const primaryField = (entity.fields ?? []).find(field => field.name === entity.primaryField);
  return primaryField?.sensitive === true
    || ['email', 'phone'].includes(primaryField?.type)
    || providerBlocksDemoFixtures(appDefinition, entity);
}

function fallbackFixtureMedia(entityName, fieldName, record, index) {
  const label = encodeURIComponent(String(
    record?.name ?? record?.title ?? record?.label ?? `${entityName} ${index + 1}`,
  ).slice(0, 40));
  return `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='960' height='640' viewBox='0 0 960 640'%3E%3Crect width='960' height='640' fill='%23e6ece8'/%3E%3Ccircle cx='760' cy='130' r='180' fill='%23c9d9cf'/%3E%3Cpath d='M0 520 Q240 360 480 520 T960 500 V640 H0Z' fill='%2395b3a2'/%3E%3Ctext x='72' y='118' fill='%231f3d32' font-family='sans-serif' font-size='34'%3E${label}%3C/text%3E%3Ctext x='72' y='166' fill='%23567569' font-family='sans-serif' font-size='20'%3E${encodeURIComponent(fieldName)}%3C/text%3E%3C/svg%3E`;
}

function fillRequiredFixtureMedia(entities, appDefinition) {
  const mediaFieldsByEntity = new Map();
  for (const view of appDefinition?.app?.views ?? []) {
    if (!view?.entity) continue;
    const fields = [view.imageField, view.mediaField, view.thumbnailField, view.coverField]
      .filter(value => typeof value === 'string' && value.trim().length > 0);
    if (fields.length === 0) continue;
    const current = mediaFieldsByEntity.get(view.entity) ?? new Set();
    for (const field of fields) current.add(field.trim());
    mediaFieldsByEntity.set(view.entity, current);
  }
  return entities.map(entity => {
    const mediaFields = mediaFieldsByEntity.get(entity.entity);
    if (entity.mode !== 'initial-data' || !mediaFields?.size) return entity;
    return {
      ...entity,
      records: (entity.records ?? []).map((record, index) => {
        const next = { ...record };
        for (const field of mediaFields) {
          if (typeof next[field] !== 'string' || !next[field].trim()) {
            next[field] = fallbackFixtureMedia(entity.entity, field, record, index);
          }
        }
        return next;
      }),
    };
  });
}

function alignFixtureRelationFields(entities, appDefinition) {
  const entityByName = new Map(entities.map(entity => [entity.entity, entity]));
  const contractByName = new Map(
    (appDefinition?.app?.entities ?? []).map(entity => [entity.name, entity]),
  );
  return entities.map(entity => {
    if (entity.mode !== 'initial-data') return entity;
    const relationFields = (contractByName.get(entity.entity)?.fields ?? [])
      .filter(field => typeof field?.relationEntity === 'string');
    if (relationFields.length === 0) return entity;
    return {
      ...entity,
      records: (entity.records ?? []).map((record, index) => {
        const next = { ...record };
        for (const field of relationFields) {
          const target = entityByName.get(field.relationEntity);
          const targetRecords = target?.mode === 'initial-data' ? (target.records ?? []) : [];
          if (targetRecords.length === 0) continue;
          const targetRecord = targetRecords[index % targetRecords.length];
          const targetId = targetRecord?.[target.identityField];
          if (targetId != null && targetId !== '') next[field.name] = targetId;
        }
        return next;
      }),
    };
  });
}

// Exported so the closed-value rule is testable without standing up a planning batch.
export function normalizedFixtureResponse(app, responseFixtures, appDefinition) {
  if (app?.brief?.fixtures?.status !== 'pending') return responseFixtures;
  const pendingEntities = app.brief.fixtures.pendingEntities ?? [];
  const contractEntities = new Map(
    (appDefinition?.app?.entities ?? []).map(entity => [entity.name, entity]),
  );
  const expectedByName = new Map(pendingEntities.map(expected => {
    const contractEntity = contractEntities.get(expected.entity);
    const identityField = expected.identityField ?? fixtureIdentityField(contractEntity);
    const identityFieldContract = (contractEntity?.fields ?? [])
      .find(field => field.name === identityField);
    const identityType = identityFieldContract?.type;
    const identityOptions = identityFieldContract?.options;
    return [expected.entity, { ...expected, identityField, identityType, identityOptions }];
  }));
  const authoredByName = new Map(
    (responseFixtures?.entities ?? [])
      .filter(entity => expectedByName.has(entity?.entity))
      .map(entity => [entity.entity, entity]),
  );
  const entities = alignFixtureRelationFields(fillRequiredFixtureMedia(pendingEntities
    .map(expected => providerBlocksFixture(appDefinition, expected.entity)
      ? {
          entity: expected.entity,
          mode: 'empty-state',
          records: [],
          reason: 'Private or transactional ToC records are created by the signed-in user.',
        }
      : authoredByName.has(expected.entity)
        ? normalizeFixtureEntity(authoredByName.get(expected.entity), expectedByName.get(expected.entity))
        : fallbackFixtureEntity(
            expectedByName.get(expected.entity),
            contractEntities.get(expected.entity),
            app.brief.fixtures.referenceDate,
          )), appDefinition), appDefinition);
  const entityByName = new Map(entities.map(entity => [entity.entity, entity]));
  const authoredRelationships = new Map(
    (responseFixtures?.relationships ?? [])
      .filter(relation => relation && typeof relation === 'object' && !Array.isArray(relation))
      .map(relation => [relation.key, relation]),
  );
  const expectedRelationships = app.brief.fixtures.responseShape?.fixtures?.relationships ?? [];
  const relationships = expectedRelationships.map(expected => {
    const source = entityByName.get(expected.sourceEntity);
    const target = entityByName.get(expected.targetEntity);
    const sourceIds = new Set((source?.records ?? []).map(record => record?.[source.identityField]));
    const targetIds = new Set((target?.records ?? []).map(record => record?.[target.identityField]));
    const authored = authoredRelationships.get(expected.key);
    const validCoverage = (authored?.coverage ?? []).filter(link =>
      sourceIds.has(link?.sourceRecordId) && targetIds.has(link?.targetRecordId));
    const coverage = validCoverage.length > 0
      ? validCoverage.slice(0, 3)
      : source?.mode === 'initial-data' && target?.mode === 'initial-data'
        ? [{
            sourceRecordId: source.records?.[0]?.[source.identityField],
            targetRecordId: target.records?.[0]?.[target.identityField],
          }].filter(link => link.sourceRecordId != null && link.targetRecordId != null)
        : [];
    return { ...expected, coverage };
  });
  return { ...responseFixtures, entities, relationships };
}

function normalizePlanningResponse(app, response, appDefinition) {
  const pendingViewIds = new Set(app?.brief?.pageFamilies?.pendingViewIds ?? []);
  const pendingViews = new Map(
    (app?.brief?.pageFamilies?.views ?? []).map(view => [view.viewId, view]),
  );
  const assignments = pendingViewIds.size > 0
    ? (response?.pageFamilies?.assignments ?? []).filter(assignment =>
        pendingViewIds.has(assignment?.viewId))
    : response?.pageFamilies?.assignments;
  const referencedFamilyIds = new Set((assignments ?? []).map(assignment => assignment?.familyId));
  const familyViewIds = new Map(
    (assignments ?? []).map(assignment => [assignment?.familyId, assignment?.viewId]),
  );
  return {
    ...response,
    ...(response?.fixtures || app?.brief?.fixtures?.status === 'pending'
      ? { fixtures: normalizedFixtureResponse(app, response?.fixtures ?? {}, appDefinition) }
      : {}),
    ...(pendingViewIds.size > 0
      ? {
          pageFamilies: {
            families: (response?.pageFamilies?.families ?? [])
              .filter(family => referencedFamilyIds.has(family?.id))
              .map(family => {
                const view = pendingViews.get(familyViewIds.get(family?.id));
                const contractView = (appDefinition?.app?.views ?? [])
                  .find(item => item.id === familyViewIds.get(family?.id));
                const authoredName = typeof family?.name === 'string' ? family.name.trim() : '';
                return {
                  ...family,
                  name: authoredName && !/^<.*>$/u.test(authoredName)
                    ? authoredName
                    : contractView?.title ?? contractView?.label ?? view?.semanticVariant ?? family?.id,
                  semanticVariants: (family?.semanticVariants ?? []).map(variant => ({
                    ...variant,
                    taskTopology: VALID_TASK_TOPOLOGIES.has(variant?.taskTopology)
                      ? variant.taskTopology
                      : defaultTaskTopology(view?.viewType),
                  })),
                };
              }),
            assignments,
          },
        }
      : {}),
  };
}

export function authoredPlanningFromRows(rows, batch) {
  const responses = new Map((batch.apps ?? []).map(app => [app.audience, {}]));
  for (const row of rows) {
    const response = responses.get(row?.audience);
    if (!response) {
      throw new Error(`PLANNING_BATCH_RESPONSE_INVALID: unknown audience ${row?.audience ?? '<missing>'}`);
    }
    const app = (batch.apps ?? []).find(item => item.audience === row.audience);
    if (row.kind === 'page-family') {
      const view = (app?.brief?.pageFamilies?.views ?? []).find(item => item.viewId === row.viewId);
      if (!view) {
        throw new Error(`PLANNING_BATCH_RESPONSE_INVALID: unknown View ${row.viewId ?? '<missing>'}`);
      }
      response.pageFamilies ??= { families: [], assignments: [] };
      // Rows sharing a familyId fold into one family: the first row carries the
      // family-level description, and every row contributes its own View region and
      // semantic variant. A row without a familyId keeps the one-family-per-View shape.
      const familyId = typeof row.familyId === 'string' && row.familyId.trim().length > 0
        ? row.familyId.trim()
        : `family-${row.viewId}`;
      let family = response.pageFamilies.families.find(item => item.id === familyId);
      if (!family) {
        family = {
          id: familyId,
          name: row.name,
          pageJob: row.pageJob,
          topology: row.topology,
          reusableRegions: [],
          responsiveTransformation: row.responsiveTransformation,
          componentStrategy: row.componentStrategy,
          industrySignature: row.industrySignature,
          implementationPath: familyImplementationPath(familyId),
          renderKey: familyRenderKey(familyId),
          semanticVariants: [],
        };
        response.pageFamilies.families.push(family);
      }
      family.reusableRegions.push(row.viewId);
      const declaredVariant = typeof view.semanticVariant === 'string' ? view.semanticVariant.trim() : '';
      const semanticVariant = declaredVariant
        && !family.semanticVariants.some(item => item.id === declaredVariant)
        ? declaredVariant
        : `${familyId}-surface-${family.semanticVariants.length + 1}`;
      family.semanticVariants.push({
        id: semanticVariant,
        businessQuestion: row.businessQuestion,
        primaryResult: row.primaryResult,
        taskTopology: defaultTaskTopology(view.viewType),
        primaryDecision: row.primaryDecision,
        primaryAction: row.primaryAction,
        decisionSignals: row.decisionSignals,
      });
      response.pageFamilies.assignments.push({
        viewId: row.viewId,
        familyId,
        semanticVariant,
      });
      continue;
    }
    if (row.kind === 'fixture-empty') {
      response.fixtures ??= { entities: [], relationships: [] };
      response.fixtures.entities.push({
        entity: row.entity,
        mode: 'empty-state',
        records: [],
        reason: row.reason,
      });
      continue;
    }
    if (row.kind === 'fixture-record') {
      response.fixtures ??= { entities: [], relationships: [] };
      let entity = response.fixtures.entities.find(item => item.entity === row.entity);
      if (!entity) {
        entity = { entity: row.entity, mode: 'initial-data', recordsBySlot: {} };
        response.fixtures.entities.push(entity);
      }
      if (entity.mode !== 'initial-data' || entity.recordsBySlot[row.slot]) {
        throw new Error(
          `PLANNING_BATCH_RESPONSE_INVALID: duplicate fixture slot ${row.entity}/${row.slot}`,
        );
      }
      entity.recordsBySlot[row.slot] = row.record;
      continue;
    }
    throw new Error(`PLANNING_BATCH_RESPONSE_INVALID: unknown row kind ${row?.kind ?? '<missing>'}`);
  }
  return {
    schemaVersion: 1,
    apps: [...responses].map(([audience, response]) => ({ audience, response })),
  };
}

function parseAuthoredPlanning(source, batch, responsePath) {
  if (!responsePath.endsWith('.jsonl')) return JSON.parse(source);
  const rows = source.split(/\r?\n/u).flatMap((line, index) => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line)];
    } catch {
      throw new Error(
        `PLANNING_BATCH_RESPONSE_INVALID: malformed JSONL line ${index + 1}; stop and rewrite that line once`,
      );
    }
  });
  const rowIdentity = row => [
    row?.kind,
    row?.audience,
    row?.viewId ?? row?.entity,
    row?.slot ?? '',
  ].join(':');
  if (Array.isArray(batch.responseRows)) {
    const expected = batch.responseRows.map(rowIdentity);
    const actual = rows.map(rowIdentity);
    if (new Set(actual).size !== actual.length
        || expected.length !== actual.length
        || expected.some((identity, index) => identity !== actual[index])) {
      throw new Error(
        'PLANNING_BATCH_RESPONSE_INVALID: JSONL row identities/order differ from responseRows; '
        + 'rewrite the response once without adding, removing, or reordering rows',
      );
    }
  }
  return authoredPlanningFromRows(rows, batch);
}

const MAX_PLANNING_REPAIR_ATTEMPTS = 3;

// A plan-ui rejection of authored planning content (fixture tuples, page
// families, …) is a content defect the model can repair by editing the batch
// response — SKILL.md promises bounded recovery for it, so return a structured
// continuation instead of a dead-end throw. Attempts are counted so a
// non-converging repair still terminates.
export function buildPlanningRepairContinuation({
  audience,
  diagnostic,
  briefPath,
  responsePath,
  attempt,
  nodeExecutable = process.execPath,
  bootstrapScript,
}) {
  const q = JSON.stringify;
  return {
    schemaVersion: 1,
    phase: 'planning-batch-apply',
    status: 'planning-repair-required',
    audience,
    nextAction: 'repair-planning-batch-response',
    diagnostic,
    repairAttempt: attempt,
    repairAttemptsRemaining: MAX_PLANNING_REPAIR_ATTEMPTS - attempt,
    repairTarget: responsePath,
    allowedWrites: [responsePath],
    instruction:
      'Repair only the rows named by diagnostic in repairTarget: give each entity distinct, entity-appropriate record values (heterogeneous entities must never share one identical record tuple), keep every row\'s kind, audience, identity, order, and count exact, then execute retryCommand byte-for-byte.',
    retryCommand:
      `${q(nodeExecutable)} ${q(bootstrapScript)} --apply-planning-batch ${q(briefPath)} --batch-response ${q(responsePath)}`,
  };
}

async function readRepairAttempts(counterPath) {
  try {
    const value = JSON.parse(await readFile(counterPath, 'utf8'));
    return Number.isInteger(value?.attempts) ? value.attempts : 0;
  } catch {
    return 0;
  }
}

export async function applyPlanningBatchResponse({
  batchBriefPath,
  responsePath,
  runCommand = execFileSync,
}) {
  const resolvedBriefPath = path.resolve(batchBriefPath);
  const batch = JSON.parse(await readFile(resolvedBriefPath, 'utf8'));
  const resolvedResponsePath = path.resolve(
    responsePath ?? batch.responseTarget ?? path.join(path.dirname(resolvedBriefPath), 'planning-batch-response.json'),
  );
  const authored = parseAuthoredPlanning(
    await readFile(resolvedResponsePath, 'utf8'),
    batch,
    resolvedResponsePath,
  );
  const authoredByAudience = new Map(
    (authored.apps ?? []).map(app => [app?.audience, app?.response]),
  );
  const expectedAudiences = (batch.apps ?? []).map(app => app.audience);
  if (authoredByAudience.size !== expectedAudiences.length
      || expectedAudiences.some(audience => !authoredByAudience.has(audience))) {
    throw new Error(
      `PLANNING_BATCH_RESPONSE_INVALID: expected exactly ${expectedAudiences.join(', ')}`,
    );
  }
  const workflowScript = path.join(SCRIPT_ROOT, 'manus-app-workflow.mjs');
  const results = [];
  for (const app of batch.apps ?? []) {
    const response = authoredByAudience.get(app.audience);
    if (!response || typeof response !== 'object' || Array.isArray(response)) {
      throw new Error(`PLANNING_BATCH_RESPONSE_INVALID: ${app.audience} response is missing`);
    }
    const appDefinition = JSON.parse(await readFile(
      path.join(app.appRoot, 'industry/final-app-definition.json'),
      'utf8',
    ).catch(() => '{}'));
    await writeFile(
      app.writeTarget,
      `${JSON.stringify(normalizePlanningResponse(app, response, appDefinition), null, 2)}\n`,
    );
    const result = parseCommandJson(
      runCommand,
      process.execPath,
      [workflowScript, 'plan-ui', app.appRoot],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    if (result.phase !== 'ui-planned') {
      const diagnostic = typeof result.diagnostic === 'string' && result.diagnostic.trim()
        ? result.diagnostic.trim()
        : result.reason ?? result.status ?? 'unknown';
      const counterPath = path.join(path.dirname(resolvedBriefPath), 'planning-repair-attempts.json');
      const attempt = (await readRepairAttempts(counterPath)) + 1;
      if (attempt >= MAX_PLANNING_REPAIR_ATTEMPTS) {
        throw new Error(
          `PLANNING_BATCH_APPLY_FAILED: ${app.audience} ${diagnostic}; `
          + `${attempt} repair attempts did not converge; stop without inspecting Skill assets`,
        );
      }
      await writeFile(counterPath, `${JSON.stringify({ attempts: attempt })}\n`);
      return buildPlanningRepairContinuation({
        audience: app.audience,
        diagnostic,
        briefPath: resolvedBriefPath,
        responsePath: resolvedResponsePath,
        attempt,
        bootstrapScript: path.join(SCRIPT_ROOT, 'bootstrap-selection.mjs'),
      });
    }
    results.push({
      audience: app.audience,
      appRoot: app.appRoot,
      planningDigest: result.planningDigest ?? null,
      nextBatchCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(workflowScript)} next-batch ${JSON.stringify(app.appRoot)}`,
    });
  }
  await rm(
    path.join(path.dirname(resolvedBriefPath), 'planning-repair-attempts.json'),
    { force: true },
  );
  return {
    schemaVersion: 1,
    phase: 'planning-batch-applied',
    status: 'ready',
    apps: results,
    nextAction: 'execute-next-batch-commands-exactly',
    nextBatchCommands: results.map(app => ({
      audience: app.audience,
      command: app.nextBatchCommand,
    })),
    forbiddenActions: ['list-directories', 'change-directory', 'wrap-command', 'pipe-output'],
    instruction: 'Execute one nextBatchCommands command byte-for-byte. Do not inspect directories, change directory, wrap the command, or pipe its output.',
  };
}

function argument(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function textFromContent(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(textFromContent).join('');
  if (!value || typeof value !== 'object') return '';
  if (typeof value.text === 'string') return value.text;
  if ('content' in value) return textFromContent(value.content);
  return '';
}

export function extractTaskPrompt(managerOutput) {
  const firstUserMessage = managerOutput?.messages?.find(message => message?.source === 'user');
  const rawPrompt = textFromContent(firstUserMessage?.body).trimEnd();
  if (!rawPrompt) throw new Error('TASK_PROMPT_UNAVAILABLE: first user message is empty');
  const envelopeIndex = rawPrompt.search(/\r?\n(?:\r?\n)?---\r?\n\[Reply Format Required\]/u);
  return (envelopeIndex >= 0 ? rawPrompt.slice(0, envelopeIndex) : rawPrompt).trimEnd();
}

export function captureTaskPrompt({ taskId, managerBin }) {
  if (!taskId?.trim()) throw new Error('TASK_PROMPT_UNAVAILABLE: DAJGO_SESSION_ID is empty');
  if (!managerBin?.trim()) {
    throw new Error('TASK_PROMPT_MANAGER_NOT_CONFIGURED: set DAJGO_MANAGER_BIN only in a Manager runtime');
  }
  const output = execFileSync(managerBin, [
    'message', 'list', '--task-id', taskId, '--source', 'user', '--order', 'asc', '--limit', '1',
  ], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 });
  return extractTaskPrompt(JSON.parse(output));
}

export function inferProjectSlug({ projectName, prompt, resolution }) {
  const requested = projectName
    || String(prompt ?? '').match(/(?:应用名称|产品名称|项目名称)\s*[：:]\s*([^。；;\n-]{1,40})/u)?.[1]?.trim()
    || '';
  const slug = requested
    .normalize('NFKD')
    .toLocaleLowerCase('en')
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
  return slug
    || resolution?.selectedIndustryPack?.split('/').at(-1)
    || 'generated-app';
}

// Which audience wins when an authored pack and the resolver disagree.
//
// Named and exported because it is a rule, not a branch: an authored pack outranks a
// *scored* audience and not a *declared* one. Inline, it was three conditions nothing
// could test without a prompt file, an index and a pack on disk.
export function localPackAudienceDecision({ resolvedAudience, declaredInPrompt, localPackAudience }) {
  if (!resolvedAudience) return { audience: localPackAudience, adopted: true };
  if (resolvedAudience === localPackAudience) return { audience: resolvedAudience, adopted: false };
  // `hybrid` means the request asked for both, and a pack for one of them is part of it.
  if (resolvedAudience === 'hybrid') return { audience: resolvedAudience, adopted: false };
  if (declaredInPrompt === null) return { audience: localPackAudience, adopted: true };
  return {
    conflict: `LOCAL_PACK_AUDIENCE_MISMATCH: the request says ${declaredInPrompt} in so many words `
      + `and the local pack targets ${localPackAudience}. One of the two is wrong, and only you can `
      + 'say which: change the pack\'s `audience`, or drop the toB/toC wording from the request.',
  };
}

export async function bootstrapSelection({
  promptFile,
  references,
  projectName,
  searchHint = '',
  outputDir,
  industryPacksRoot,
  databaseTool,
  runtime = 'remote',
  throughScaffold = false,
  localPack = null,
  runCommand = execFileSync,
  browserPreflight = async () => ({ status: 'ready' }),
}) {
  const resolvedPromptFile = path.resolve(promptFile);
  const resolvedOutputDir = path.resolve(outputDir);
  const prompt = await readFile(resolvedPromptFile, 'utf8');
  const index = await readIndexText(path.resolve(references), 'manus-industry-index.jsonl');
  const candidates = index.split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
  const resolution = resolveIndustryPrompt({ prompt, searchHint, candidates });
  if (localPack) {
    // An authored pack outranks a scored audience, and only a scored one.
    //
    // A local pack means `forge derive` ran: no catalogue pack carried this domain, so
    // the author wrote it out — entities, roles, views, the lot. The resolved audience
    // was `cueScore` over keyword lists, computed to rank the catalogue packs that are
    // now not being used. Refusing the pack because that guess disagrees made the guess
    // the authority over the declaration.
    //
    // Reported from a real run: a customer table-booking app — 顾客订座, 我的订座, a rule
    // reading 「顾客仅能读取和操作手机号属于自己的订座」 — scored `tob` on words like
    // 门店 and 审批, and `derive` refused the author's `"audience": "toc"`. The two
    // remedies it offered were to accept `tob` for a consumer product, or to reword the
    // request until the classifier agreed. This skill already records what the second
    // one costs: a reworded prompt ships a product answering a request nobody made.
    //
    // A prompt that *says* `toC` or `B端` is a different matter. That is a declaration
    // too, and two declarations in conflict is something the author has to settle.
    const decision = localPackAudienceDecision({
      resolvedAudience: resolution.audience,
      declaredInPrompt: promptDeclaresAudience(prompt),
      localPackAudience: localPack.audience,
    });
    if (decision.conflict) throw new Error(decision.conflict);
    resolution.audience = decision.audience;
    if (decision.adopted) resolution.primaryAudience = decision.audience;
    resolution.selectedIndustryPacks = {
      ...(resolution.selectedIndustryPacks ?? {}),
      [localPack.audience]: localPack.packId,
    };
  }
  const inferredProjectName = inferProjectSlug({ projectName, prompt, resolution });
  const audiences = resolution.audience === 'hybrid'
    ? ['toc', 'tob']
    : [resolution.audience];
  if (!audiences.every(audience => audience === 'toc' || audience === 'tob')) {
    throw new Error(`Unsupported resolved audience: ${resolution.audience}`);
  }
  await mkdir(resolvedOutputDir, { recursive: true });
  await writeFile(
    path.join(resolvedOutputDir, 'prompt-resolution.json'),
    `${JSON.stringify(resolution, null, 2)}\n`,
  );
  const outputs = [];
  const contractsByAudience = new Map();
  for (const audience of audiences) {
    const fileName = audiences.length === 1 ? 'selection.json' : `selection.${audience}.json`;
    const resolvedOutput = path.join(resolvedOutputDir, fileName);
    const isLocalPack = Boolean(localPack && audience === localPack.audience);
    const audiencePackRoot = isLocalPack
      ? localPack.root
      : industryPacksRoot ? path.resolve(industryPacksRoot) : null;
    let contract;
    if (audiencePackRoot) {
      contract = JSON.parse(await readFile(path.join(
        audiencePackRoot,
        resolution.selectedIndustryPacks?.[audience] ?? resolution.selectedIndustryPack,
        'app-definition.json',
      ), 'utf8'));
    }
    const selection = createSelectionDraft({
      prompt,
      requirementSource: path.relative(resolvedOutputDir, resolvedPromptFile),
      resolution,
      audience,
      projectName: audiences.length === 1
        ? inferredProjectName
        : `${inferredProjectName}-${audience}`,
      contract,
      // Only a locally-derived pack's own declared locale is trusted to outrank the
      // prompt-derived one -- see the comment in createSelectionDraft.
      localPackLocale: isLocalPack ? contract?.app?.locale ?? null : null,
    });
    contract = ensureRequirementNavigation(contract, selection.requirements);
    contractsByAudience.set(audience, contract);
    const resolvedDatabaseTool = databaseTool === 'auto'
      ? (runtime === 'local' ? 'local-sqlite' : 'supabase_execute_sql')
      : databaseTool;
    if (selection.template === 'web-db-user' && resolvedDatabaseTool === 'local-sqlite') {
      selection.database = { provider: 'local-sqlite', localOnly: true, schemaMode: 'create' };
      selection.databaseIntent = { mode: 'local-runtime' };
    } else if (selection.template === 'web-db-user' && resolvedDatabaseTool && resolvedDatabaseTool !== 'none') {
      if (!['execute_sql', 'supabase_execute_sql'].includes(resolvedDatabaseTool)) {
        throw new Error(`DATABASE_CAPABILITY_INVALID: unknown tool ${databaseTool}`);
      }
      selection.databaseCapabilities = { schemaVersion: 1, tool: resolvedDatabaseTool };
    }
    if (isLocalPack) {
      selection.industryPackRoot = localPack.root;
    }
    await writeFile(resolvedOutput, `${JSON.stringify(selection, null, 2)}\n`);
    outputs.push(fileName);
  }
  const preflightCommands = outputs.map((fileName, index) => {
    const outputName = outputs.length === 1 ? 'generated-app' : `generated-${audiences[index]}`;
    return `${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(SCRIPT_ROOT, 'manus-app-workflow.mjs'))} preflight ${fileName} ./${outputName}`;
  });
  const preflightScript = path.join(resolvedOutputDir, '.manus/bootstrap-preflight.sh');
  const baseResult = {
    status: resolution.status,
    audience: resolution.audience,
    selectedIndustryPack: resolution.selectedIndustryPack,
    selectedIndustryPacks: resolution.selectedIndustryPacks,
    outputs,
  };
  if (throughScaffold) {
    await browserPreflight();
    const workflowScript = path.join(SCRIPT_ROOT, 'manus-app-workflow.mjs');
    const scaffoldScript = path.join(SCRIPT_ROOT, 'create-vite-app.mjs');
    const apps = [];
    const responseRows = [];
    for (const [index, fileName] of outputs.entries()) {
      const audience = audiences[index];
      const selectionPath = path.join(resolvedOutputDir, fileName);
      const appRoot = path.join(
        resolvedOutputDir,
        outputs.length === 1 ? 'generated-app' : `generated-${audience}`,
      );
      const commandOptions = {
        cwd: resolvedOutputDir,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      };
      let preflight = parseCommandJson(
        runCommand,
        process.execPath,
        [workflowScript, 'preflight', selectionPath, appRoot],
        commandOptions,
      );
      if (!['ready', 'ready-with-warnings'].includes(preflight.status) && canRetryPreflight(preflight)) {
        const selection = JSON.parse(await readFile(selectionPath, 'utf8'));
        selection.requirements = suggestRequirementContractKeys(
          selection.requirements ?? [],
          contractsByAudience.get(audience),
          { template: selection.template },
        );
        await writeFile(selectionPath, `${JSON.stringify(selection, null, 2)}\n`);
        preflight = parseCommandJson(
          runCommand,
          process.execPath,
          [workflowScript, 'preflight', selectionPath, appRoot],
          commandOptions,
        );
      }
      if (!['ready', 'ready-with-warnings'].includes(preflight.status)) {
        const blockerCodes = preflightBlockerCodes(preflight).slice(0, 6);
        const blockerSummary = blockerCodes.length > 0
          ? blockerCodes.join(', ')
          : `${preflight.blockerCount ?? preflight.blockers?.length ?? 0} blocker(s)`;
        const selectedPack = resolution?.selectedIndustryPacks?.[audience]
          ?? resolution?.selectedIndustryPack ?? 'unknown';
        const example = preflight.blockers?.[0]?.example;
        const onlyRequirementGaps = blockerCodes.length > 0
          && blockerCodes.every(code => code.startsWith('REQUIREMENT_'));
        if (onlyRequirementGaps && !(localPack && audience === localPack.audience)) {
          // The catalog has no pack whose contract can map this domain's PRD
          // leaves: hand off so the model authors a local pack and reruns.
          return buildPackAuthoringHandoff({
            audience,
            resolvedOutputDir,
            resolvedPromptFile,
            references,
            industryPacksRoot,
            databaseTool,
            runtime,
            throughScaffold,
            preflight,
            resolution,
            inferredProjectName,
            bootstrapScript: path.join(SCRIPT_ROOT, 'bootstrap-selection.mjs'),
          });
        }
        // A repair round that leaves the blockers byte-for-byte identical proves the
        // repair channel cannot reach them. Re-issuing the same instruction spends
        // rounds without moving the gate, so say it once and name what has to change.
        const fingerprint = preflightBlockerFingerprint(preflight);
        const ledgerPath = path.join(resolvedOutputDir, '.manus/preflight-blockers.json');
        const ledger = await readPreflightBlockerLedger(ledgerPath);
        if (ledger[audience] === fingerprint) {
          throw new Error(
            `PREFLIGHT_NOT_CONVERGING: ${audience} preflight reports the same blockers as the previous `
            + `attempt (${blockerSummary}), so the last repair changed nothing the gate reads. `
            + 'Change the contract those blockers name — the app definition\'s entities, actions, roles '
            + 'or auth — rather than repeating the repair; report the residue if none of them can carry it.'
            + (example ? ` e.g. ${example}` : ''),
          );
        }
        await mkdir(path.dirname(ledgerPath), { recursive: true });
        await writeFile(
          ledgerPath,
          `${JSON.stringify({ schemaVersion: 1, ...ledger, [audience]: fingerprint }, null, 1)}\n`,
        );
        throw new Error(
          `BOOTSTRAP_PREFLIGHT_BLOCKED: ${audience} ${preflight.status}; `
          + `${blockerSummary}; warnings=${preflight.warningCount ?? preflight.warnings?.length ?? 0}; `
          + `pack=${selectedPack} (match confidence: ${resolution?.confidence ?? 'unknown'})`
          + (example ? `; e.g. ${example}` : '')
          + (onlyRequirementGaps
            ? '; the authored local pack still cannot map these explicit PRD leaves — revise the pack contract instead of authoring another'
            : ''),
        );
      }
      // A passed preflight ends the streak: without clearing it, a later block that
      // happens to name the same requirement would read as a repeat and stop a run
      // that had in fact been making progress.
      await clearPreflightBlockerLedger(
        path.join(resolvedOutputDir, '.manus/preflight-blockers.json'),
        audience,
      );
      runCommand(
        process.execPath,
        [scaffoldScript, selectionPath, appRoot],
        commandOptions,
      );
      const brief = JSON.parse(await readFile(
        path.join(appRoot, 'industry/planning-brief.json'),
        'utf8',
      ));
      const appDefinition = JSON.parse(await readFile(
        path.join(appRoot, 'industry/final-app-definition.json'),
        'utf8',
      ).catch(() => '{}'));
      const blockedFixtureEntities = new Set(
        audience === 'toc'
          ? (brief?.fixtures?.pendingEntities ?? [])
              .filter(entity => providerBlocksFixture(appDefinition, entity.entity))
              .map(entity => entity.entity)
          : [],
      );
      apps.push({
        audience,
        appRoot,
        writeTarget: path.join(appRoot, 'industry/planning-response.json'),
        brief: compactPlanningBriefForBatch(brief),
      });
      responseRows.push(...planningResponseRows(brief, { audience, blockedFixtureEntities }));
    }
    // The pack's reference image is a first-class Discover input: listed in
    // allowedReads so the model actually views it before authoring.
    const visualReferences = [];
    for (const app of apps) {
      const referencePath = path.join(app.appRoot, 'industry/visual-reference.webp');
      const exists = await access(referencePath).then(() => true).catch(() => false);
      if (exists) visualReferences.push({ audience: app.audience, path: referencePath });
    }
    const batchBriefPath = path.join(resolvedOutputDir, '.manus/planning-batch-brief.json');
    const batchContractPath = path.join(resolvedOutputDir, '.manus/planning-batch-contract.json');
    const batchResponsePath = path.join(resolvedOutputDir, '.manus/planning-batch-response.jsonl');
    await mkdir(path.dirname(batchBriefPath), { recursive: true });
    const planningBatch = {
      schemaVersion: 1,
      phase: 'planning-batch',
      apps,
      responseTarget: batchResponsePath,
      responseFormat: 'jsonl',
      responseRows,
      afterAuthoringCommand:
        `${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(SCRIPT_ROOT, 'bootstrap-selection.mjs'))} --apply-planning-batch ${JSON.stringify(batchContractPath)} --batch-response ${JSON.stringify(batchResponsePath)}`,
      instructions: [
        'This persisted object is the only planning input. Read this file exactly once. Do not reopen selections, prompts, or per-app planning artifacts.',
        'responseTarget is prewritten: one compact JSON object per line, in final order. Edit it in place, replacing only <placeholder> text and fixture record slot values. Keep kind, audience, viewId/entity, slot, row order, row count, and prefilled states exact. Give every entity distinct, entity-appropriate record values — heterogeneous entities must never share one identical record tuple. Do not add wrappers, commas between lines, markdown fences, assignments, relationships, or prose. Leave fixture empty-state rows unchanged.',
        'Execute afterAuthoringCommand byte-for-byte. Do not prepend cd, append pipes/redirection, or wrap it; its exit status is authoritative.',
      ],
    };
    // Prewrite the response so the model edits placeholder slots in place
    // instead of transcribing every row from the brief into a new file.
    const authorBrief = {
      schemaVersion: planningBatch.schemaVersion,
      phase: planningBatch.phase,
      responseTarget: planningBatch.responseTarget,
      responseFormat: planningBatch.responseFormat,
      responseRowCount: responseRows.length,
      afterAuthoringCommand: planningBatch.afterAuthoringCommand,
      instructions: planningBatch.instructions,
    };
    const planningBatchSource = `${JSON.stringify(authorBrief)}\n`;
    await writeFile(batchContractPath, `${JSON.stringify(planningBatch)}\n`);
    await writeFile(batchBriefPath, planningBatchSource);
    await writeFile(
      batchResponsePath,
      `${responseRows.map(row => JSON.stringify(row)).join('\n')}\n`,
    );
    return {
      ...baseResult,
      status: 'planning-required',
      phase: 'scaffold-batch',
      nextAction: 'author-planning-batch-response',
      planningBatchPath: batchBriefPath,
      planningBatchBytes: Buffer.byteLength(planningBatchSource),
      allowedReads: [batchBriefPath, batchResponsePath, ...visualReferences.map(item => item.path)],
      allowedWrites: [batchResponsePath],
      ...(visualReferences.length > 0
        ? {
            visualReference: {
              images: visualReferences,
              instruction:
                'View each listed reference image exactly once before authoring the planning response. It is a composition candidate, never a design authority or business truth: decide adopt, adapt, or ignore per app and record that decision with a concrete reason in visualReview during browser QA.',
            },
          }
        : {}),
      afterAuthoringCommand: planningBatch.afterAuthoringCommand,
      instruction: 'Read planningBatchPath exactly once, write allowedWrites once, then execute afterAuthoringCommand byte-for-byte. Do not read selection files or the original Prompt.',
      forbiddenActions: [
        'read-selection-or-user-prompt',
        'read-per-app-planning-brief',
        'read-full-planning-artifacts',
        'inspect-scaffold-source',
      ],
    };
  }
  await mkdir(path.dirname(preflightScript), { recursive: true });
  await writeFile(preflightScript, [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    `cd ${JSON.stringify(resolvedOutputDir)}`,
    'SKILL_ROOT="${SKILL_ROOT:-$HOME/.dajgo/skills/dajago-app-template}"',
    '[ -f "$SKILL_ROOT/SKILL.md" ] || SKILL_ROOT="$HOME/.verdent/skills/dajago-app-template"',
    '[ -f "$SKILL_ROOT/SKILL.md" ] || SKILL_ROOT="$HOME/.codex/skills/dajago-app-template"',
    '[ -f "$SKILL_ROOT/SKILL.md" ] || SKILL_ROOT="$HOME/.claude/skills/dajago-app-template"',
    ...preflightCommands,
    '',
  ].join('\n'));
  return {
    ...baseResult,
    nextCommand: `bash ${JSON.stringify(preflightScript)}`,
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--version')) {
    const { installedSkillIdentity } = await import('./skill-identity.mjs');
    const identity = installedSkillIdentity(path.dirname(fileURLToPath(import.meta.url)));
    process.stdout.write(`${JSON.stringify(identity)}\n`);
    return;
  }
  const applyPlanningBatch = argument(args, '--apply-planning-batch');
  if (applyPlanningBatch) {
    process.stdout.write(`${JSON.stringify(await applyPlanningBatchResponse({
      batchBriefPath: applyPlanningBatch,
      responsePath: argument(args, '--batch-response'),
    }))}\n`);
    return;
  }
  let promptFile = argument(args, '--prompt-file');
  const taskId = argument(args, '--task-id');
  const promptOutput = argument(args, '--prompt-output');
  const references = argument(args, '--references');
  const projectName = argument(args, '--project-name');
  const searchHint = argument(args, '--search-hint') ?? '';
  const outputDir = argument(args, '--output-dir') ?? '.';
  const industryPacksRoot = argument(args, '--industry-packs-root');
  const databaseTool = argument(args, '--database-tool') ?? 'auto';
  const runtimeArgument = argument(args, '--runtime') ?? 'auto';
  if (!['auto', 'local', 'remote'].includes(runtimeArgument)) {
    throw new Error(`RUNTIME_TARGET_INVALID: unknown runtime ${runtimeArgument}`);
  }
  const runtime = runtimeArgument === 'auto' ? 'local' : runtimeArgument;
  if (runtime === 'local' && ['auto', 'local-sqlite'].includes(databaseTool)) {
    const compatibleNode = selectCompatibleNodeExecutable({
      currentVersion: process.version,
      currentExecutable: process.execPath,
      candidates: await installedNodeCandidates(),
    });
    if (!compatibleNode) {
      throw new Error('NODE_RUNTIME_REQUIRED: local SQLite requires Node.js 22.13 or newer before planning');
    }
    if (compatibleNode !== process.execPath) {
      process.stdout.write(execFileSync(compatibleNode, [process.argv[1], ...args], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${path.dirname(compatibleNode)}:${process.env.PATH ?? ''}` },
        maxBuffer: 16 * 1024 * 1024,
      }));
      return;
    }
  }
  const throughScaffold = args.includes('--through-scaffold');
  const promptStdin = args.includes('--prompt-stdin');
  if (!promptFile && promptStdin && promptOutput) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const prompt = Buffer.concat(chunks).toString('utf8');
    if (!prompt.trim()) throw new Error('TASK_PROMPT_UNAVAILABLE: stdin is empty');
    promptFile = path.resolve(promptOutput);
    await mkdir(path.dirname(promptFile), { recursive: true });
    await writeFile(promptFile, prompt);
  } else if (!promptFile && taskId && promptOutput) {
    promptFile = path.resolve(promptOutput);
    await mkdir(path.dirname(promptFile), { recursive: true });
    await writeFile(promptFile, captureTaskPrompt({
      taskId,
      managerBin: process.env.DAJGO_MANAGER_BIN,
    }));
  }
  if (!promptFile || !references) {
    throw new Error(
      'Usage: bootstrap-selection.mjs (--prompt-file <file> | --prompt-stdin --prompt-output <file> '
      + '| --task-id <id> --prompt-output <file>) --references <dir> '
      + '[--project-name <name>] [--search-hint <terms>] [--database-tool <auto|local-sqlite|execute_sql|supabase_execute_sql|none>] '
      + '[--runtime <auto|local|remote>] [--through-scaffold] [--output-dir <dir>]',
    );
  }
  process.stdout.write(`${JSON.stringify(await bootstrapSelection({
    promptFile,
    references,
    projectName,
    searchHint,
    outputDir,
    industryPacksRoot,
    databaseTool,
    runtime,
    throughScaffold,
    localPack: await resolveLocalPack(argument(args, '--local-pack')),
    browserPreflight: browserRuntimePreflight,
  }))}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(async error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    // A stale installed package is indistinguishable from a real Prompt
    // defect without the exact installed version in the failure output.
    try {
      const { installedSkillIdentity } = await import('./skill-identity.mjs');
      const identity = installedSkillIdentity(path.dirname(fileURLToPath(import.meta.url)));
      process.stderr.write(`installedSkill: ${identity.name}@${identity.version}${identity.build ? ` build ${identity.build}` : ''} (${identity.source})\n`);
    } catch {
      // Version diagnostics must never mask the original failure.
    }
    process.exitCode = 1;
  });
}
