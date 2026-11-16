// The whole-corpus check. Briefs, scaffolds and audits every industry pack, then writes
// one manifest that names each pack exactly once.
//
// Why it scaffolds rather than reading `app-definition.json` directly: the thing under
// test is not the pack, it is what this skill *renders from* the pack. The pack's raw
// view tree goes through forge's compiler (which prunes, merges and re-projects it) and
// then through `computeCanonicalKinds`; a static reading of the pack would audit neither.
// Scaffolding costs ~4.5s per pack, so the whole corpus is ~4 minutes across 8 workers,
// and each app directory is deleted the moment its contract has been read — 416 apps at
// 2.9MB would otherwise be 1.2GB of garbage.
//
// `auditContract` is pure and exported on its own so the regression tests can exercise
// every rule against a hand-written contract without scaffolding anything.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { canonicalKindFor } from './archetype-map.mjs';
import { parseContractLiteral } from './render-app.mjs';
import {
  capabilitiesOf, isAttachmentType, isFileType, isImageType, isMoneyType, isNumericType,
  projectedColumns,
} from './render-capabilities.mjs';
import { assetPaths, forgeRoot } from './lib/assets.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const SKILL_ROOT = path.resolve(here, '..');

// The mirror of `CRUD_VERB_ACTION_TYPES` in `template-fragment/structures/action-utils.ts`,
// where the reasoning lives. Kept as a copy rather than an import because that file is a
// TSX-era fragment that imports `@/contract`, which does not resolve outside a scaffolded
// app; `nocode.test.mjs` asserts the two lists are identical.
//
// This loop asks whether the renderer surfaces each declared action. An action the
// renderer deliberately never draws as a command — because running it is a server no-op —
// is not an unreachable capability, and reporting it as one would put 210 corpus-wide
// findings in front of a reader with no fix behind any of them.
const CRUD_VERB_ACTION_TYPES = new Set([
  'create', 'create_record',
  'update', 'update_record',
  'delete', 'delete_record',
]);

// Every pack is scaffolded by a fresh child process that reads the renderer off disk, so
// a run takes about an hour and anything edited during it applies to the packs after the
// edit and not the ones before. The first attempt at a baseline was lost exactly that
// way — half the corpus measured against the old renderer, half against the new, and no
// way to tell from the report which was which. This is the cheap guard: fingerprint
// everything a scaffold reads, before and after, and record both. A run whose
// `rendererBefore` and `rendererAfter` differ measured two different renderers and its
// numbers mean nothing.
const RENDERER_INPUTS = [
  'scripts/archetype-map.mjs',
  'scripts/render-app.mjs',
  'scripts/render-capabilities.mjs',
  'template-fragment',
];

async function hashPath(target, hash) {
  const info = await stat(target).catch(() => null);
  if (!info) return;
  if (info.isDirectory()) {
    for (const child of (await readdir(target)).sort()) await hashPath(path.join(target, child), hash);
    return;
  }
  hash.update(path.relative(SKILL_ROOT, target));
  hash.update(await readFile(target));
}

export async function rendererFingerprint() {
  const hash = createHash('sha256');
  for (const input of RENDERER_INPUTS) await hashPath(path.join(SKILL_ROOT, input), hash);
  return hash.digest('hex').slice(0, 16);
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

// Severity is about what the reader loses, not about how hard it is to fix.
//   P0  a declared capability of the product cannot be reached at all
//   P1  the surface renders, but discards something the contract declared
//   P2  the surface renders everything and reads badly doing it
export const SEVERITIES = ['P0', 'P1', 'P2'];

// Who can fix it. `renderer` means the shared components decide this and a change here
// reaches all 416 packs; `contract` means the pack — or forge's compiler applying that
// pack's own scope — decided it, and the renderer's only honest response is to draw what
// it was given. The split matters because a corpus report that mixes them invites
// exactly the wrong fix: inventing surfaces the contract never declared in order to make
// a number go down.
export const OWNERS = ['renderer', 'contract'];

export const RULES = {
  'entity-unreachable': { severity: 'P0', what: 'a readable entity no View surfaces' },
  'action-unreachable': { severity: 'P0', what: 'a declared action no surface can invoke' },
  'lifecycle-unreachable': { severity: 'P0', what: 'declared transitions no surface can drive' },
  'route-collision': { severity: 'P0', what: 'two Views compile to one route or component' },
  'registry-drift': { severity: 'P0', what: 'the emitted registry disagrees with the mapper' },
  'archetype-flattened': { severity: 'P1', what: 'an explicit archetype the kind cannot express' },
  'image-unrendered': { severity: 'P1', what: 'a declared image field no surface shows' },
  'attachment-unrendered': { severity: 'P1', what: 'a declared file field no surface offers' },
  'numeric-column-unaligned': { severity: 'P1', what: 'money or quantity in a text-aligned column' },
  'regions-dropped': { severity: 'P1', what: 'a composed View whose regions are discarded' },
  'column-budget-exceeded': { severity: 'P2', what: 'a table wider than its viewport budget' },
  'columns-undeclared': { severity: 'P2', what: 'a table projecting every field it can find' },
  'board-card-underfilled': { severity: 'P2', what: 'cards that carry only the primary field' },
};

// The raw archetypes whose *name* states a presentation the seven kinds had no answer
// for. Grouped by what the contract must supply for the intent to be renderable at all:
// a chart needs something to measure, a gallery needs a picture, an attachment surface
// needs a file. An intent whose contract cannot supply it is not a finding — routing a
// GalleryView over an entity with no image field to a card grid of blank frames would be
// worse than the table it gets today.
export const INTENT_FAMILIES = {
  chart: {
    needs: 'measure',
    capability: 'chart',
    archetypes: [
      'ChartView', 'ForecastTrendView', 'ConversionFunnelView', 'DrilldownChartView',
      'WaterfallView', 'TrendChartView', 'AnalyticsView', 'AnalyticsDashboard',
      'CohortAnalysisView', 'FunnelView', 'HeatmapView', 'ScatterPlotView',
      'DistributionView', 'ComparisonChartView', 'BurndownChartView', 'ParetoChartView',
      'CorrelationView', 'RegressionView', 'TimeSeriesView', 'SparklineGridView',
    ],
  },
  gallery: {
    needs: 'image',
    capability: 'cardGrid',
    archetypes: [
      'GalleryView', 'CatalogView', 'ProductGridView', 'MediaGridView', 'PhotoGridView',
      'ImageGalleryView', 'MoodBoardView', 'LookbookView', 'ShowcaseView', 'CardGridView',
      'PortfolioView', 'MenuGridView', 'ThumbnailGridView',
    ],
  },
  attachment: {
    needs: 'file-or-locator',
    capability: 'attachments',
    archetypes: [
      'FileManagerView', 'AttachmentGalleryView', 'DocumentListView', 'FileBrowserView',
      'DocumentLibraryView', 'AssetLibraryView', 'DownloadCenterView', 'FileUploadView',
    ],
  },
};

const ARCHETYPE_INTENT = new Map();
for (const [family, spec] of Object.entries(INTENT_FAMILIES)) {
  for (const archetype of spec.archetypes) ARCHETYPE_INTENT.set(archetype, family);
}

// A CJK glyph occupies two columns of the same table a Latin letter occupies one of, so
// a six-column table of Chinese labels is a twelve-column table's width. Counting
// characters is what makes a column cap look satisfied while the table still overflows.
export function displayWidth(text) {
  let width = 0;
  for (const char of String(text ?? '')) {
    const code = char.codePointAt(0);
    width += (code >= 0x1100 && (
      code <= 0x115f
      || (code >= 0x2e80 && code <= 0xa4cf)
      || (code >= 0xac00 && code <= 0xd7a3)
      || (code >= 0xf900 && code <= 0xfaff)
      || (code >= 0xfe30 && code <= 0xfe6f)
      || (code >= 0xff00 && code <= 0xff60)
      || (code >= 0xffe0 && code <= 0xffe6)
      || (code >= 0x20000 && code <= 0x3fffd)
    )) ? 2 : 1;
  }
  return width;
}

// A desktop table gets ~110 half-width columns before it stops fitting 1440px at the
// font size the shell renders; the leading picture and the trailing action column eat
// into that, so the budget for the declared projection is 96.
const COLUMN_WIDTH_BUDGET = 96;
const COLUMN_COUNT_BUDGET = 8;

const KINDS_THAT_SURFACE_ALL_ENTITIES = new Set(['Dashboard']);

function entityIndex(contract) {
  return new Map((contract.entities ?? []).map(entity => [entity.name, entity]));
}

// Which entities a View actually puts on screen. Every single-subject kind reads
// `view.entities[0]` and ignores the rest — that is not a defect in itself (the others
// are usually surfaced elsewhere), but it is the reason an entity can be listed on three
// Views and still be invisible.
export function surfacedEntities(view, kind) {
  const entities = Array.isArray(view.entities) ? view.entities : [];
  if (KINDS_THAT_SURFACE_ALL_ENTITIES.has(kind)) return entities;
  return entities.slice(0, 1);
}

function defaultGrants(contract) {
  const roleId = contract.defaultRole ?? contract.roles?.[0]?.id;
  const role = (contract.roles ?? []).find(candidate => candidate.id === roleId);
  return role?.entityPermissions ?? null;
}

function readableBySomeRole(contract, entityName) {
  const roles = contract.roles ?? [];
  if (roles.length === 0) return true;
  return roles.some(role => {
    const grants = role.entityPermissions;
    if (!grants || Object.keys(grants).length === 0) return true;
    return grants[entityName]?.read === true;
  });
}

/**
 * The rule set. Pure: contract in, findings out.
 * @param {object} contract compiled AppContract
 * @param {Record<string,string>} kinds viewId -> canonical kind, as the app will render it
 * @param {object} [meta] `{ audience, registryKinds }`
 */
export function auditContract(contract, kinds, meta = {}) {
  const findings = [];
  // Every finding about a View carries the canonical kind that View rendered as, filled in
  // here rather than at each call site. Two of the eight view-scoped rules passed `kind`
  // and six did not, so the summary's `byFindingKind` read `{ undefined: 1607 }` — the
  // breakdown by kind existed, was published, and was empty for 85% of the corpus. It is
  // the classification that makes a renderer finding actionable: 115 P2s is a number,
  // "115 P2s, all of them on List" is where to look. Derived from `kindOf` so a rule
  // added later cannot forget it, and still overridable by a caller that already knows.
  const add = (rule, detail) => findings.push({
    rule,
    severity: RULES[rule].severity,
    owner: 'renderer',
    ...(detail.view ? { kind: kindOf(detail.view) } : {}),
    ...detail,
  });
  const views = contract.views ?? [];
  const entities = entityIndex(contract);
  const kindOf = viewId => kinds[viewId] ?? 'Dashboard';
  // `meta.audience` was accepted, documented and never read, so every rule asked the ToB
  // capability table what a ToC app renders. Bound once here and used everywhere a
  // capability is looked up.
  const capsOf = viewId => capabilitiesOf(kindOf(viewId), meta.audience);

  // --- reachability -------------------------------------------------------
  const surfacedBy = new Map();
  for (const view of views) {
    for (const entity of surfacedEntities(view, kindOf(view.id))) {
      if (!surfacedBy.has(entity)) surfacedBy.set(entity, []);
      surfacedBy.get(entity).push(view);
    }
  }

  for (const entity of contract.entities ?? []) {
    if (!readableBySomeRole(contract, entity.name)) continue;
    if ((surfacedBy.get(entity.name) ?? []).length === 0) {
      // Named by a View but past `entities[0]` means the renderer dropped it — every
      // single-subject kind reads the first entry and ignores the rest. Named by no View
      // at all is the contract's own scope and not something a component can answer.
      const listedSomewhere = views.some(view => (view.entities ?? []).includes(entity.name));
      add('entity-unreachable', {
        entity: entity.name,
        owner: listedSomewhere ? 'renderer' : 'contract',
        detail: listedSomewhere
          ? `${entity.label ?? entity.name} is named by a View but never its subject`
          : `${entity.label ?? entity.name} is on no View`,
      });
    }
  }

  // A capability is reachable when *some* surface that shows the entity has it.
  const capabilityReach = (entityName, capability) =>
    (surfacedBy.get(entityName) ?? []).some(view => capsOf(view.id)[capability]);

  // The two surfaces with nowhere to put the control, asked of the entity rather than of
  // the app.
  //
  // A **Form** draws no record — `records: 'form'` — so an entity whose every surface is a
  // submission form has nothing on screen for a stepper, a command or a photograph to be
  // attached to.
  //
  // A **ToC Dashboard** is `ToCLandingView`, a marketing page, and the person reading it is
  // the person the record is about. 31 ToC packs — landing page plus submission form —
  // declare an operational machine over a lead: `AppDownloadInterest`,
  // `CharityVolunteerRegistration`, `SignFlowLead`, `MusicPlatformWaitlist`. The visitor
  // submits; whoever works the lead does it somewhere that is not this app. A transition
  // control there is a visitor marking their own lead 已转化 and a stepper there publishes
  // the internal state names to the public — the exposure `scripts/scaffold.mjs` already
  // refuses to guess at in `consumerLifecycleExposure`, and the reason
  // `AUDIENCE_CAPABILITIES.toc` withholds all three capabilities from that page on purpose.
  //
  // Per entity and not per app, because the app-level version got one pack wrong and the
  // way it got it wrong is the argument for this one: `toc/startup-launch-portal` has a
  // `Waitlist` on exactly the same landing-plus-form pair as the other 31, and one List
  // over an unrelated entity elsewhere in the product. An app-level test saw the List and
  // called the Waitlist finding the renderer's, which would have sent someone looking for
  // a shared-component fix for a surface that does not exist.
  const noCorrectSurface = entityName => (surfacedBy.get(entityName) ?? []).every(view =>
    capsOf(view.id).records === 'form'
    || (meta.audience === 'toc' && kindOf(view.id) === 'Dashboard'));
  // `renderer` is a claim that a change to the shared components would fix the finding.
  // It is worth being strict about, because the claim is what makes the split useful: the
  // renderer-owned count is the work queue, and padding it with findings whose only
  // available "fix" would make the product wrong is how a work queue stops being read.
  //
  // It stays falsifiable: every other canonical kind draws records and carries all three
  // capabilities, so a kind that gains records without them lands outside this predicate
  // and is reported as the renderer's, which is what it would be.
  const ownerFor = entityName => {
    if ((surfacedBy.get(entityName) ?? []).length === 0) return 'contract';
    return noCorrectSurface(entityName) ? 'contract' : 'renderer';
  };

  // Attributing a finding to the pack is a claim, and the detail line is where the claim
  // is checkable — so it names the surfaces this entity actually has rather than reciting
  // the two cases. A back-office pack whose 工单 is only on a submission form was being
  // told it had "a consumer landing page", which is the kind of sentence that teaches a
  // reader to stop believing the attribution.
  const surfaceProse = entityName => {
    const named = [...new Set((surfacedBy.get(entityName) ?? []).map(view => (
      meta.audience === 'toc' && kindOf(view.id) === 'Dashboard' ? 'a consumer landing page'
        : capsOf(view.id).records === 'form' ? 'a submission form'
          : `a ${kindOf(view.id)}`)))];
    const phrase = named.length > 1
      ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`
      : named[0];
    return `it is only on ${phrase}, ${named.length > 1 ? 'and none of those is' : 'which is not'} `
      + 'a place a shared renderer may put one';
  };

  for (const action of contract.actions ?? []) {
    if (CRUD_VERB_ACTION_TYPES.has(action.type)) continue;
    if (!action.entity || !entities.has(action.entity)) continue;
    if (!readableBySomeRole(contract, action.entity)) continue;
    if (!capabilityReach(action.entity, 'customActions')) {
      add('action-unreachable', {
        entity: action.entity, action: action.id,
        owner: ownerFor(action.entity),
        detail: `${action.label ?? action.id} has no surface that renders it`,
      });
    }
  }

  for (const machine of contract.stateMachines ?? []) {
    if (!machine.lifecycle || (machine.transitions ?? []).length === 0) continue;
    if (!entities.has(machine.entity)) continue;
    if (!readableBySomeRole(contract, machine.entity)) continue;
    if (!capabilityReach(machine.entity, 'transitions')) {
      add('lifecycle-unreachable', {
        entity: machine.entity,
        owner: ownerFor(machine.entity),
        detail: `${machine.transitions.length} transitions with no surface that drives them`
          + ((surfacedBy.get(machine.entity) ?? []).length > 0 && noCorrectSurface(machine.entity)
            ? ` — ${surfaceProse(machine.entity)}`
            : ''),
      });
    }
  }

  const byPath = new Map();
  // "one route **or component**" — the rule said both and checked one.
  //
  // The route half is `view.path`, and a duplicate there means one of the two Views is
  // simply not reachable by URL. The component half is `view.id`, and it is the worse of
  // the two: the emitted `CANONICAL_KIND` registry is an object literal keyed by id and
  // `viewById` is a lookup on it, so a duplicate id does not collide loudly — the second
  // entry overwrites the first, and one View silently renders as the other, with the
  // other's kind. An id collision therefore has to be reported even when the two Views
  // have distinct paths, which is exactly the case a path-only check cannot see.
  //
  // Empty keys are skipped rather than grouped: two Views that both declare no path are
  // a contract that never said where they go, not two Views fighting over one route.
  const byId = new Map();
  for (const view of views) {
    const route = String(view.path ?? '');
    if (route && byPath.has(route)) {
      add('route-collision', { view: view.id, detail: `shares route ${route} with ${byPath.get(route)}` });
    } else if (route) byPath.set(route, view.id);

    const id = String(view.id ?? '');
    if (id && byId.has(id)) {
      add('route-collision', {
        view: id,
        detail: `two Views share the id ${id}; the registry keeps one and the other renders as it`,
      });
    } else if (id) byId.set(id, view.path ?? '');
  }

  if (meta.registryKinds) {
    for (const view of views) {
      const emitted = meta.registryKinds[view.id];
      if (emitted && emitted !== kindOf(view.id)) {
        add('registry-drift', {
          view: view.id,
          detail: `registry says ${emitted}, mapper says ${kindOf(view.id)}`,
        });
      }
    }
  }

  // --- per-View presentation ---------------------------------------------
  for (const view of views) {
    const kind = kindOf(view.id);
    const caps = capsOf(view.id);
    const subject = entities.get(surfacedEntities(view, kind)[0] ?? '');
    const fields = subject?.fields ?? [];

    const family = ARCHETYPE_INTENT.get(view.archetype);
    if (family) {
      const spec = INTENT_FAMILIES[family];
      const supported = family === 'chart'
        ? fields.some(field => isNumericType(field.type)) || Boolean(subject?.stateField)
        : family === 'gallery'
          ? fields.some(field => isImageType(field.type))
          // `isAttachmentType` here and `isFileType` below, deliberately. This branch
          // asks "could the file surface this View asked for have worked?", and the View
          // asking is what makes a locator a document. The unrendered-attachment rule
          // below asks the opposite question of an entity nobody routed to a file
          // surface, where a `url` really is just a link.
          : fields.some(field => isAttachmentType(field.type));
      if (supported && !caps[spec.capability]) {
        add('archetype-flattened', {
          view: view.id, family, archetype: view.archetype, kind,
          detail: `${view.archetype} rendered as ${kind}`,
        });
      }
    }

    if ((view.regions ?? []).length > 1 && !caps.regions) {
      add('regions-dropped', {
        view: view.id, kind,
        detail: `${view.regions.length} declared regions rendered as one ${kind}`,
      });
    }

    // `chart+table` included, because it *is* a table — the same `EntityListView` under
    // a chart. Auditing only `records === 'table'` meant routing an analytical View to
    // the new Chart kind also quietly exempted its table from every column rule.
    if (caps.records === 'table' || caps.records === 'chart+table') {
      // What the reader will actually see, not what the entity declares. For a declared
      // projection the two are the same; for an undeclared one the component applies
      // `defaultProjection`, and modelling that here is the difference between auditing
      // this renderer and auditing the one before it.
      const shown = projectedColumns(view, fields, caps);
      const byName = new Map(fields.map(field => [field.name, field]));
      const numeric = shown.filter(name => isNumericType(byName.get(name)?.type));
      if (numeric.length > 0 && !caps.numericAlignment) {
        add('numeric-column-unaligned', {
          view: view.id, columns: numeric,
          detail: `${numeric.length} numeric columns aligned as text`,
        });
      }
      // Still reported, and no longer as a defect in the renderer: the table is readable
      // either way, but *which* six of twenty-one fields it shows was decided by a
      // fallback rather than by the pack. That is a fact about the contract — the pack
      // that cares declares `columns` and is honoured exactly — so it is the contract's,
      // and the detail says what the reader ends up with rather than repeating a
      // twelve-column table the component stopped rendering.
      if ((view.columns ?? []).length === 0 && fields.length > COLUMN_COUNT_BUDGET) {
        add('columns-undeclared', {
          view: view.id, owner: 'contract',
          detail: `no declared projection, so the renderer shows ${shown.length} of `
            + `${fields.length} fields and the rest only in the record`,
        });
      }
      const width = shown.reduce(
        (sum, name) => sum + displayWidth(byName.get(name)?.label ?? name) + 3, 0);
      if (shown.length > COLUMN_COUNT_BUDGET || width > COLUMN_WIDTH_BUDGET) {
        // A projection the pack declared is the pack's own decision about what this
        // table is for, and browser QA holds the table to that exact list — the renderer
        // may not drop a column from it. Only a projection the renderer chose for itself
        // is the renderer's to make narrower.
        add('column-budget-exceeded', {
          view: view.id, columns: shown.length, width,
          owner: (view.columns ?? []).length > 0 ? 'contract' : 'renderer',
          detail: `${shown.length} columns, ${width} display columns wide`,
        });
      }
    }

    // `Dashboard` beside `Board`, and it was the omission rather than the rule that was
    // wrong: both kinds draw a record as a line of its own, both had a component that drew
    // only the name, and only one of them was ever asked. The 392 findings this rule
    // closed on the Kanban card were the same defect the dashboard preview row still had.
    if ((kind === 'Board' || kind === 'Dashboard') && !caps.cardSecondaryFields) {
      const secondary = fields.filter(field =>
        field.name !== subject?.primaryField && field.name !== subject?.stateField);
      if (secondary.length >= 2) {
        add('board-card-underfilled', {
          view: view.id,
          detail: `${secondary.length} other declared fields never reach the card`,
        });
      }
    }
  }

  // --- entity-level media -------------------------------------------------
  for (const entity of contract.entities ?? []) {
    if (!readableBySomeRole(contract, entity.name)) continue;
    if ((surfacedBy.get(entity.name) ?? []).length === 0) continue;
    const hasImage = (entity.fields ?? []).some(field => isImageType(field.type));
    if (hasImage) {
      const shown = (surfacedBy.get(entity.name) ?? [])
        .some(view => capsOf(view.id).image !== 'none');
      if (!shown) {
        // Same ownership question as a lifecycle: a picture on an entity that only ever
        // appears on a submission form has no surface to be shown on, and a visitor's
        // upload on a public landing page has no surface it *should* be shown on.
        add('image-unrendered', {
          entity: entity.name,
          owner: ownerFor(entity.name),
          detail: 'declares a picture that no surface it appears on renders',
        });
      }
    }
    const hasFile = (entity.fields ?? []).some(field => isFileType(field.type));
    if (hasFile && !capabilityReach(entity.name, 'attachments')) {
      add('attachment-unrendered', {
        entity: entity.name,
        owner: ownerFor(entity.name),
        detail: 'declares a file that no surface it appears on offers',
      });
    }
  }

  return findings;
}

// ---------------------------------------------------------------------------
// Driver
// ---------------------------------------------------------------------------

export function extractContract(source) {
  const match = source.match(/AppContract\s*=\s*([\s\S]*?\n\})\s*as const;/u);
  if (!match) throw new Error('contract.ts did not contain a CONTRACT literal');
  // Shared with `render-app.mjs` rather than copied. Two readers of one file are two
  // answers to "is this contract readable", and this was the copy that would have stayed
  // strict-JSON after the other one learned not to be.
  return parseContractLiteral(match[1]);
}

// The emitted registry is `JSON.stringify`d, so its keys and values are double-quoted.
// This matched only single quotes, and a `for` loop that matches nothing returns `{}`
// rather than throwing: `extractRegistryKinds` reported an empty registry for every app
// ever generated, and `registry-drift` — a P0 rule whose whole job is catching the
// renderer and the audit disagreeing about a View's kind — could not fire once in 416
// packs. A rule that cannot fail is worse than an absent one, because the manifest
// counts it as checked.
//
// Both quote styles are accepted rather than only the emitted one: the parser's job is
// to read the registry, not to also be a style assertion that fails silently.
export function extractRegistryKinds(source) {
  const body = source.match(/CANONICAL_KIND[^=]*=\s*(\{[\s\S]*?\n\})/u);
  if (!body) return null;
  const kinds = {};
  for (const line of body[1].split('\n')) {
    const entry = line.match(/^\s*['"]([^'"]+)['"]\s*:\s*['"]([A-Za-z]+)['"]/u);
    if (entry) kinds[entry[1]] = entry[2];
  }
  return kinds;
}

export async function listPacks() {
  const { packs: packsRoot } = await assetPaths();
  const out = [];
  for (const audience of (await readdir(packsRoot)).sort()) {
    const audienceDir = path.join(packsRoot, audience);
    if (!(await stat(audienceDir)).isDirectory()) continue;
    for (const dir of (await readdir(audienceDir)).sort()) {
      const defPath = path.join(audienceDir, dir, 'app-definition.json');
      try {
        await stat(defPath);
      } catch {
        continue;
      }
      out.push({ pack: `${audience}/${dir}`, audience, dir, defPath });
    }
  }
  return out;
}

function run(command, args, cwd, timeout = 180_000) {
  return new Promise(resolve => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.stdout.on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { err += chunk; });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
    child.on('error', error => {
      clearTimeout(timer);
      resolve({ code: -1, out, err: String(error) });
    });
  });
}

// Why a failed stage said no.
//
// This used to be `(err || out).trim()`, which reads as "prefer the error stream" and
// behaves as "always take the progress log": both `forge` and `nocode` write their
// verdict as JSON on stdout and their step-by-step narration on stderr, so `err` is
// non-empty on every run including the failing ones. Every `failed` row in the first
// corpus manifest carried a cheerful progress line where its reason should have been,
// which is how a run can fail 15 packs and leave nobody able to say why.
//
// The verdict is a JSON object on stdout; `why` or `error` inside it is the sentence a
// human wants. Fall back to the raw streams only when there is no verdict to read.
export function failureText(result) {
  const json = String(result.out ?? '').match(/\{[\s\S]*\}/u);
  if (json) {
    try {
      const parsed = JSON.parse(json[0]);
      // nocode wraps forge's verdict rather than restating it, so the sentence that
      // names the actual stage — `localization`, and which pack it was speaking about —
      // is one level down. Read the innermost verdict that has a reason.
      const inner = parsed.forgeResult ?? parsed.result ?? {};
      const reason = inner.reason ?? inner.why ?? inner.error
        ?? parsed.reason ?? parsed.why ?? parsed.error ?? parsed.message;
      const stage = inner.stage ?? parsed.stage;
      const at = inner.packId && inner.packId !== parsed.packId ? ` [compiled ${inner.packId}]` : '';
      if (reason) {
        return `${parsed.status ?? 'failed'}${stage ? `@${stage}` : ''}${at}: ${String(reason)}`
          .trim().slice(0, 400);
      }
    } catch { /* not a verdict — fall through to the streams */ }
  }
  return String(result.out || result.err || '').trim().slice(0, 400);
}

export function packDefectsOf(stdout) {
  const json = String(stdout ?? '').match(/\{[\s\S]*\}/u);
  if (!json) return null;
  let parsed;
  try {
    parsed = JSON.parse(json[0]);
  } catch {
    return null;
  }
  const defects = parsed.packDefects;
  if (Array.isArray(defects)) return defects.length > 0 ? defects : null;
  if (defects && Array.isArray(defects.detail)) return defects.detail.length > 0 ? defects.detail : null;
  return null;
}

export async function auditPack(entry, options = {}) {
  const started = Date.now();
  const forge = path.join(await forgeRoot(), 'forge.mjs');
  const nocode = path.join(SKILL_ROOT, 'nocode.mjs');
  const workspace = await mkdtemp(path.join(options.scratch ?? tmpdir(), 'nocode-audit-'));
  const record = { pack: entry.pack, audience: entry.audience, status: 'failed', findings: [] };
  try {
    const definition = JSON.parse(await readFile(entry.defPath, 'utf8'));
    const prompt = definition.name ?? definition.app?.name ?? entry.dir;
    // `--local-pack`, not `--pack`, and the difference is the difference between a
    // manifest and a rumour.
    //
    // `--pack` is a *hint*: `forge scaffold` re-resolves the industry pack from the
    // prompt text, so a run briefed with `--pack toc/toc-hotel` compiles whatever the
    // words "云栖度假酒店" select — measured over one quarter of the corpus, 32 packs in
    // 104 compiled a different pack than the one the row was named after, 10 of them
    // landing on the generic `toc/professional-landing` fallback and 5 crossing audience
    // into a `tob/*` pack entirely. A manifest with 416 rows, a third of which measure a
    // pack other than the one they name, proves nothing about corpus coverage.
    //
    // `--local-pack <audience>=<dir>` pins the definition by path. It also settles the
    // second failure: the pack's own declared `locale` outranks whatever the prompt
    // resolves to, so the 15-in-104 `localization` refusals — 7 of which name locales
    // (`en-CA`, `da-DK`, `sv-SE`, `nl-NL`, `en-AU`) that no prompt can produce — do not
    // arise. Those were the harness failing to ask for the pack, not the product failing
    // to render it.
    //
    // 钉的是**工作区里的副本**，不是语料原地。
    //
    // `forge scaffold` 的 `LOCAL_PACK_OUTSIDE_ROOT` 拒绝 `brief.json` 里记着一条不在本 run root
    // 之下的包路径：run root 被复制或搬走之后那条记录会指回旧位置，于是编译的是旧目录、这里的
    // 每一处改动被静默忽略。它的前提是「派生包按构造就住在自己的 run root 里」
    // （`derive` 写 `<root>/local-packs/<audience>/<slug>`），而这里原先直接钉语料目录——
    // 按构造在 root 之外，于是 416 个包每一个都停在 scaffold，`corpus` 这条全语料回归检查
    // 整个跑不出结论。实测两种形态（仓库/装好的包）同样红，所以不是打包引入的。
    //
    // 复制三到四个 JSON 到 `local-packs/` 下，钉住的仍然是这一份定义（`--pack` 那条会被
    // 重新解析，见上），同时那条记录变成真的、就在旁边。
    const slug = path.basename(path.dirname(entry.defPath));
    const pinned = path.join(workspace, 'local-packs', entry.audience, slug);
    await cp(path.dirname(entry.defPath), pinned, { recursive: true });
    const brief = await run(
      process.execPath,
      [forge, 'brief', '.', '--local-pack', `${entry.audience}=${pinned}`, '--prompt', prompt],
      workspace,
    );
    if (brief.code !== 0) {
      record.stage = 'brief';
      record.error = failureText(brief);
      return record;
    }
    // 交付决定，机器这一侧。
    //
    // `scaffold` 前面新立了一道门:没有 `forge/delivery-decision.json` 就 `DELIVERY_DECISION_REQUIRED`。
    // 它对着一个人是对的——存储词选不了交付形态,那是作者的判断。但这条路上没有人:`corpus` 是
    // 417 个包的机器批跑,每个包的「请求」就是包名那一句话。于是这道门把整条全语料回归检查
    // 一起关掉了,而且是**静默地**关成 `fail (scaffold)`:读到的人会以为是那个包坏了。实测对照
    // 过一个没碰过的包,同样停在同一行,所以不是某个包的问题。
    //
    // `--accept-draft` 正是给这个场景的:请求里既没有明确排除服务端、也没有浏览器本地数据层时,
    // 它按草稿冻结 `server` 并把 `autoAccepted` 与那句 disclose 一并写进结果。纯代码,不调模型。
    // 包名那一句话按构造不带这两种信号,所以这里不是绕过判断,是这条路上判断本来就为空。
    const delivery = await run(process.execPath, [nocode, 'delivery', '.', '--accept-draft'], workspace);
    if (delivery.code !== 0) {
      record.stage = 'delivery';
      record.error = failureText(delivery);
      return record;
    }
    const scaffold = await run(process.execPath, [nocode, 'scaffold', '.', '--pack-scope', '--skip-install'], workspace);
    if (scaffold.code !== 0) {
      record.stage = 'scaffold';
      record.error = failureText(scaffold);
      return record;
    }
    const appRoot = path.join(workspace, 'generated-app');
    const contract = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
    const registryKinds = extractRegistryKinds(
      await readFile(path.join(appRoot, 'client/src/view-renderer/view-registry.ts'), 'utf8'));
    const kinds = {};
    for (const view of contract.views ?? []) kinds[view.id] = canonicalKindFor(view, contract);
    record.status = 'passed';
    record.views = (contract.views ?? []).length;
    record.entities = (contract.entities ?? []).length;
    record.kinds = Object.values(kinds).reduce((acc, kind) => {
      acc[kind] = (acc[kind] ?? 0) + 1;
      return acc;
    }, {});
    record.findings = auditContract(contract, kinds, { audience: entry.audience, registryKinds });
    // What the *pack* got wrong, kept separate from what the renderer got wrong.
    //
    // forge emits `packDefects: { count, packId, detail: [...] }`. This read
    // `/"packDefects":\s*(\[[^\]]*\])/`, an array literal, which never matched an object
    // — so the entire pack-defect channel was dark for the whole corpus and every
    // requirement gap forge had already found was thrown away at the boundary. Parse the
    // verdict as JSON instead of regexing a shape out of it, and accept either form so a
    // future flattening of the payload does not silently go dark again.
    record.packDefects = packDefectsOf(scaffold.out);
    if (!record.packDefects) delete record.packDefects;
  } catch (error) {
    record.stage = record.stage ?? 'audit';
    record.error = String(error?.message ?? error).slice(0, 400);
  } finally {
    record.ms = Date.now() - started;
    // Renamed, not deleted. A scaffolded app carries a pnpm `node_modules` of tens of
    // thousands of hardlinks; `rm -r` over that races a scaffold still flushing and
    // raises `ENOTEMPTY`, which is how the first full-corpus attempt lost 200 packs of
    // finished work when the rejection escaped into `Promise.all`. A rename is atomic,
    // constant-time and cannot fail that way, so the hot path gets the directory out of
    // sight and a sweeper running alongside the workers deletes it.
    //
    // Housekeeping is also not allowed to decide the run's outcome, hence the catch.
    try {
      await rename(workspace, path.join(path.dirname(workspace), `.trash-${path.basename(workspace)}`));
    } catch {
      try {
        await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch (error) {
        record.scratchLeft = `${workspace}: ${String(error?.message ?? error).slice(0, 120)}`;
      }
    }
  }
  return record;
}

export async function runCorpus(options = {}) {
  const { concurrency = 8, onProgress = () => {}, only } = options;
  const rendererBefore = await rendererFingerprint();
  const packs = (await listPacks()).filter(entry => !only || only.includes(entry.pack));
  // A `--scratch` that does not exist yet is the ordinary case — the directory it names
  // is one this run fills and the previous run's sweeper emptied, and pointing at a
  // fresh path is how a run is kept isolated from a run already in flight. Without this
  // line every one of the 416 packs failed identically with `ENOENT ... mkdtemp`,
  // reported as 416 driver failures rather than as the one missing directory it was.
  if (options.scratch) await mkdir(options.scratch, { recursive: true });
  const results = new Array(packs.length);
  let cursor = 0;
  let done = 0;
  // A worker that throws would abandon its share of the corpus and, through
  // `Promise.all`, everyone else's finished work with it. Nothing inside the loop is
  // permitted to reject: an unexpected failure becomes a `failed` record for that one
  // pack, which is exactly what the manifest is for.
  const worker = async () => {
    for (;;) {
      const index = cursor++;
      if (index >= packs.length) return;
      const entry = packs[index];
      try {
        results[index] = await auditPack(entry, options);
      } catch (error) {
        results[index] = {
          pack: entry.pack, audience: entry.audience, status: 'failed',
          stage: 'driver', error: String(error?.message ?? error).slice(0, 400), findings: [],
        };
      }
      onProgress({ done: ++done, total: packs.length, record: results[index] });
    }
  };
  // The sweeper runs *alongside* the workers, not after them. A scaffolded app is a
  // few hundred megabytes of pnpm tree; 416 of them held to the end of the run is tens
  // of gigabytes, and the first attempt at this filled the disk to 67% before it was
  // halfway through. Renaming is still what the hot path does — it is atomic and cannot
  // raise ENOTEMPTY against a scaffold still flushing — but the deletion now trails a
  // pack or two behind instead of 416, so peak usage is bounded by concurrency rather
  // than by corpus size. It is deliberately one directory at a time: deleting is I/O the
  // scaffolds need, and a sweeper that races them makes the run slower, not smaller.
  let sweeping = Boolean(options.scratch);
  const sweep = async () => {
    while (sweeping) {
      let swept = 0;
      for (const left of await readdir(options.scratch).catch(() => [])) {
        if (!left.startsWith('.trash-')) continue;
        await rm(path.join(options.scratch, left), { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
        swept += 1;
      }
      if (swept === 0) await new Promise(resolve => setTimeout(resolve, 2000));
    }
  };
  const sweeper = sweeping ? sweep() : Promise.resolve();
  await Promise.all(Array.from({ length: Math.min(concurrency, packs.length) }, worker));
  sweeping = false;
  await sweeper;
  // A last pass for whatever the workers trashed while the sweeper was on its way out.
  if (options.scratch) {
    for (const left of await readdir(options.scratch).catch(() => [])) {
      if (left.startsWith('.trash-')) {
        await rm(path.join(options.scratch, left), { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
      }
    }
  }
  return summarize(results, { rendererBefore, rendererAfter: await rendererFingerprint() });
}

export function summarize(records, meta = {}) {
  const bySeverity = { P0: 0, P1: 0, P2: 0 };
  const byOwner = { renderer: 0, contract: 0 };
  const byRule = {};
  const byKind = {};
  for (const record of records) {
    for (const finding of record.findings ?? []) {
      bySeverity[finding.severity] = (bySeverity[finding.severity] ?? 0) + 1;
      byOwner[finding.owner] = (byOwner[finding.owner] ?? 0) + 1;
      byRule[finding.rule] = (byRule[finding.rule] ?? 0) + 1;
      const kind = finding.kind ?? '(entity)';
      byKind[kind] = (byKind[kind] ?? 0) + 1;
    }
  }
  const kindTotals = {};
  for (const record of records) {
    for (const [kind, count] of Object.entries(record.kinds ?? {})) {
      kindTotals[kind] = (kindTotals[kind] ?? 0) + count;
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    ...meta,
    // Two different hashes mean the renderer changed under the run: the packs audited
    // before the edit and the packs audited after it were not measured against the same
    // product, so the totals below are a mixture and not a baseline.
    rendererStable: !meta.rendererBefore || meta.rendererBefore === meta.rendererAfter,
    packs: records.length,
    attempted: records.length,
    passed: records.filter(record => record.status === 'passed').length,
    failed: records.filter(record => record.status !== 'passed').length,
    findings: Object.values(bySeverity).reduce((a, b) => a + b, 0),
    bySeverity,
    byOwner,
    byRule,
    byFindingKind: byKind,
    renderedKinds: kindTotals,
    rules: RULES,
    results: records,
  };
}

export async function writeReport(summary, target) {
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(summary, null, 2)}\n`);
  return target;
}
