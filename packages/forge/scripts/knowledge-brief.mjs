// Step 3 of the forge contract: the industry knowledge, attached to the entities.
//
// State machines, actions, workflows, approval and permission rules, roles and
// relations were derived offline from real applications across 416 packs. They are
// the difference between a CRUD table and an application that knows a claim cannot
// go from Draft to Paid. Read as flat indexes they are 41MB; read as "everything
// known about these eight entities" they are 10-16k tokens, which is the whole
// reason this stage exists.
//
// The join is per entity on purpose. A state machine listed separately from the
// entity it governs gets rendered as a status chip and forgotten; hanging off
// `entities[].stateMachine` it is impossible to author the entity without seeing it.

import { readIndex } from './lib/assets.mjs';
import { packBundle } from './precompute.mjs';
import { viewCompositions } from './view-composition.mjs';

// Prose facts and visual facts are the two indexes with no per-entity key, and they
// are also the two largest. Bounded rather than joined -- except the visual half,
// which is not bounded at all any more. Measured across all 416 packs, lifting the
// bound costs a median of 424 tokens and 1,375 at p90, and what it buys back is every
// row of `antiPatterns`, `entityPresentation` and `layoutTopology` instead of the
// first one of each. The prose half stays capped because its tail is both longer and
// flatter: the same measurement puts it at +3,381 tokens at p90 and +9,079 at worst.
const PROSE_LIMIT = 40;

function inPacks(rows, packs) {
  const wanted = new Set(packs);
  return rows.filter(row => wanted.has(row.industryPack));
}

function byEntity(rows, key = 'entity') {
  const map = new Map();
  for (const row of rows) {
    const name = row[key];
    if (!name) continue;
    const list = map.get(name) ?? [];
    list.push(row);
    map.set(name, list);
  }
  return map;
}

// A precomputed bundle is the same rows this function would have scanned thirteen
// gzipped indexes to find -- 41MB of them, ~4 seconds, every run. Built offline it
// is one file read. The index path stays as the fallback so an unbuilt checkout
// still works, and so the two can be diffed when the bundles are regenerated.
async function rowsFromBundles(packs) {
  const bundles = await Promise.all(packs.map(pack => packBundle(pack)));
  if (bundles.some(bundle => bundle === null)) return null;
  return rowsFromBundleList(bundles);
}

function rowsFromBundleList(bundles) {
  const gather = key => bundles.flatMap(bundle =>
    bundle[key].map(row => ({ ...row, industryPack: bundle.pack })));
  return {
    states: gather('states').map(row => ({ ...row, entity: row.entity })),
    actions: gather('actions'),
    workflows: gather('workflows').map(row => ({ ...row, triggerEntity: row.entity })),
    rules: gather('rules'),
    roles: gather('roles').map(row => ({ ...row, roleId: row.id })),
    relations: gather('relations').map(row => ({
      ...row,
      sourceEntity: row.from,
      sourceField: row.field,
      targetEntity: row.to,
    })),
    views: gather('views').map(row => ({ ...row, viewId: row.id, viewType: row.type })),
    knowledge: gather('knowledge'),
    visual: gather('visual'),
  };
}

export async function buildKnowledgeBrief({ packs, entityNames, localBundle = null, viewTitles = null }) {
  // A pack authored during this run has no precomputed bundle and never will; it is
  // handed in directly.
  const precomputed = localBundle
    ? rowsFromBundleList([localBundle])
    : await rowsFromBundles(packs);
  const [states, actions, workflows, rules, roles, relations, views, knowledge, visual] =
    precomputed
      ? [precomputed.states, precomputed.actions, precomputed.workflows, precomputed.rules,
        precomputed.roles, precomputed.relations, precomputed.views, precomputed.knowledge,
        precomputed.visual]
      : await Promise.all([
      readIndex('manus-state-flow-index.jsonl'),
      readIndex('manus-action-index.jsonl'),
      readIndex('manus-workflow-index.jsonl'),
      readIndex('manus-rule-index.jsonl'),
      readIndex('manus-role-index.jsonl'),
      readIndex('manus-relation-index.jsonl'),
      readIndex('manus-view-index.jsonl'),
      readIndex('manus-knowledge-index.jsonl'),
      readIndex('manus-visual-index.jsonl'),
    ]).catch(error => {
      // Same trap as resolve-domain's: in a package these ten indexes do not exist,
      // because their content ships resharded in `precomputed/packs`.
      throw new Error(
        `FORGE_PROJECTIONS_MISSING: industry knowledge needs either a precomputed bundle `
        + `for ${packs.join(', ')} or the full index set (${error?.message ?? error}). `
        + 'Run `forge doctor`. Do not work around it by building the product by hand.',
        { cause: error },
      );
    });

  const wanted = new Set(entityNames);
  const scopedStates = byEntity(inPacks(states, packs));
  const scopedActions = byEntity(inPacks(actions, packs));
  const scopedRules = byEntity(inPacks(rules, packs));
  const scopedWorkflows = byEntity(inPacks(workflows, packs), 'triggerEntity');
  const scopedRelations = inPacks(relations, packs);
  const scopedRoles = inPacks(roles, packs);
  const scopedViews = inPacks(views, packs);

  const perEntity = {};
  for (const name of wanted) {
    perEntity[name] = {
      // A field whose declared states have no transitions is a classification, not
      // a lifecycle; both are kept and the shape says which is which.
      stateMachines: (scopedStates.get(name) ?? []).map(row => ({
        field: row.field,
        fieldLabel: row.fieldLabel,
        states: row.states ?? [],
        transitions: row.transitions ?? [],
        lifecycle: (row.transitions ?? []).length > 0,
      })),
      actions: (scopedActions.get(name) ?? []).map(row => ({
        id: row.actionId ?? row.id,
        label: row.label,
        type: row.type,
        workflowId: row.workflowId ?? null,
      })),
      workflows: (scopedWorkflows.get(name) ?? []).map(row => ({
        id: row.workflowId ?? row.id,
        label: row.label,
        trigger: row.triggerType ?? row.trigger,
        steps: row.stepTypes ?? row.steps ?? [],
        stateTargets: row.stateTargets ?? [],
      })),
      // Approval, validation and permission rules arrive under one key because the
      // authoring decision they drive is the same one: what the surface must refuse.
      rules: (scopedRules.get(name) ?? []).map(row => ({
        id: row.ruleId ?? row.id,
        type: row.ruleType ?? row.type,
        label: row.label,
        roles: row.roles ?? [],
        effect: row.effect ?? null,
      })),
      relations: scopedRelations
        .filter(row => row.sourceEntity === name || row.targetEntity === name)
        .map(row => ({
          from: row.sourceEntity,
          field: row.sourceField,
          to: row.targetEntity,
          direction: row.sourceEntity === name ? 'outgoing' : 'incoming',
        })),
    };
  }

  return {
    schemaVersion: 1,
    packs,
    perEntity,
    // Roles carry entity permissions, which is what makes a persona switch recompute
    // records rather than repaint a label.
    roles: dedupeRoles(scopedRoles),
    // The pack's own views are reference information architecture, not a mandate:
    // the AI owns composition and may merge, split or ignore them. Kept because a
    // pack that declares an approval queue is telling you the loop has one.
    referenceViews: scopedViews.map(row => ({
      id: row.viewId ?? row.id,
      type: row.viewType ?? row.type,
      title: row.title,
      entities: row.entities ?? [],
      actions: row.actions ?? [],
    })),
    industryFacts: boundedFacts(inPacks(knowledge, packs), PROSE_LIMIT),
    // `visualSystem.*` is left out on purpose. Its colour tokens, typography, density,
    // spacing, radius and elevation are the input `compile-theme.mjs` turns into the
    // 50 CSS variables in `business-theme.css`, which the scaffold already ships and
    // every page already inherits. Repeating them as prose costs ~400 tokens and
    // actively misleads: a model told `canvas is #E8E6D2` writes the literal, which
    // does not follow dark mode, instead of `var(--business-color-canvas)`, which
    // does. What stays is the half a theme file cannot carry -- the anti-patterns and
    // the industry's own reading of its surfaces.
    // `viewPresentation` was dropped whole for a different reason, and dropping it
    // whole was wrong twice over. It is the only per-page composition instruction in
    // the whole brief -- `菜品展示 -> Media-led grid with consistent crops and concise
    // supporting metadata`, `订单看板 -> Status lanes that make work-in-progress and
    // transition actions visible` -- and a delivered restaurant product rendered all
    // thirty of its pages through one shared list component precisely because nothing
    // it was given had ever said what any individual page should look like.
    //
    // Reading it back turned out to be two separate problems. 624 of its 3,394 rows
    // were authored all along and could not be parsed, because the flattened row was
    // split on `.` and every pack that writes `。` collapsed -- 207 of 416 packs got
    // zero composition lines while holding compositions on disk. Those now arrive as
    // their own field from `precompute`. The other 1,790 are the generator's filler,
    // `<Type> presentation aligned to its business task and data density`, and they
    // are filled from the 88-entry view-type table in `view-composition.mjs`.
    //
    // What is kept is the composition sentence keyed by the View it belongs to. The
    // entity binding is `referenceViews` above in a shape that survives pruning, and
    // the entry-action sentence is the other half of the boilerplate. On
    // `tob/restaurant-management` this is 6 rows of 26, 467 bytes, ~155 tokens against
    // a 9,904-token brief; on the 135 packs the filler reaches it is ~13 lines, and on
    // the 281 packs that already write their own it costs nothing.
    visualFacts: allFacts([
      ...inPacks(visual, packs)
        .filter(row => !/^(?:visualSystem|viewPresentation)/u.test(String(row.section ?? ''))),
      ...viewCompositions(inPacks(visual, packs), scopedViews.map(row => ({
        id: row.viewId ?? row.id,
        type: row.viewType ?? row.type,
        // The contract's title when there is a contract, because that is what the page is
        // called everywhere else in the brief; the pack's when there is not.
        title: viewTitles?.[row.viewId ?? row.id] ?? row.title,
        // And the pack's own, kept: a composition that only repeats the page name is
        // detected against the name the pack wrote it beside, which on a localized
        // product is not the name the page now has.
        sourceTitle: row.title,
      }))),
    ]),
    // Said once, in place of the six sections it replaces.
    themeTokens: 'Compiled into client/src/business-theme.css from this pack\'s visual '
      + 'system. Paint with var(--business-color-*), var(--business-font-*), '
      + 'var(--business-space-*); a literal hex does not follow dark mode.',
  };
}

function dedupeRoles(rows) {
  const seen = new Map();
  for (const row of rows) {
    if (seen.has(row.roleId)) continue;
    seen.set(row.roleId, {
      id: row.roleId,
      label: row.label,
      access: row.access ?? null,
      entityPermissions: row.entityPermissions ?? {},
      isDefault: Boolean(row.isDefault),
    });
  }
  return [...seen.values()];
}

// Prose is sampled across its sections rather than truncated from the top, because a
// flat slice of 20,210 facts returns forty statements about entities and none about
// risk, privacy or the flows the product exists to run.
function factsBySection(rows, key = 'section') {
  const bySection = new Map();
  for (const row of rows) {
    const section = row[key] ?? 'other';
    const list = bySection.get(section) ?? [];
    list.push(row.text);
    bySection.set(section, list);
  }
  return bySection;
}

function allFacts(rows, key = 'section') {
  return Object.fromEntries(factsBySection(rows, key));
}

// An allocation, not a per-section ceiling.
//
// This was `floor(limit / sections)` rows from every section, which on all 416 packs
// evaluated to exactly 1: every pack carries at least 13 sections against limits of 40
// and 24, so the `Math.max(1, ...)` beside it was doing the whole job and the number
// none of it. Both halves of that were wrong. One line of boilerplate --
// `imagery.fallback: use a branded typographic fallback` -- survived at the same rate
// as the four industry-specific anti-patterns next to it, and a 35-section pack
// rendered 35 rows under a stated limit of 24, so the limit did not bound either.
//
// Largest remainder instead: one row per section as the floor, the remaining slots in
// proportion to what each section actually carries, and the total is the limit. Order
// is the bundle's own, which is stable per pack, so the rendered block stays
// byte-identical across runs.
function boundedFacts(rows, limit, key = 'section') {
  const bySection = factsBySection(rows, key);
  const sections = [...bySection.keys()];
  if (sections.length === 0) return {};
  const sizes = sections.map(section => bySection.get(section).length);
  if (sizes.reduce((sum, size) => sum + size, 0) <= limit) {
    return Object.fromEntries(sections.map(section => [section, bySection.get(section)]));
  }
  // More sections than slots: the biggest carriers get the one row each, rather than
  // whichever happened to be enumerated first.
  if (sections.length >= limit) {
    return Object.fromEntries(
      sections
        .map((section, index) => [section, sizes[index]])
        .sort((left, right) => right[1] - left[1])
        .slice(0, limit)
        .map(([section]) => [section, bySection.get(section).slice(0, 1)]),
    );
  }
  const spare = limit - sections.length;
  const beyondFirst = sizes.map(size => size - 1);
  const pool = beyondFirst.reduce((sum, size) => sum + size, 0);
  const share = beyondFirst.map(size => (pool === 0 ? 0 : (size * spare) / pool));
  const extra = share.map(Math.floor);
  let left = spare - extra.reduce((sum, size) => sum + size, 0);
  const byRemainder = share
    .map((value, index) => [index, value - Math.floor(value)])
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  for (const [index] of byRemainder) {
    if (left <= 0) break;
    if (extra[index] >= beyondFirst[index]) continue;
    extra[index] += 1;
    left -= 1;
  }
  return Object.fromEntries(
    sections.map((section, index) => [section, bySection.get(section).slice(0, 1 + extra[index])]),
  );
}
