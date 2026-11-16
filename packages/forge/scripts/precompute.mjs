// Offline precomputation.
//
// Two different applications -- an agriculture inspection workbench and a clinic
// booking system -- produce briefs that share 4,792 of their 8,674 tokens verbatim.
// That 55% is the component inventory and the authoring contract: the same bytes
// for every product this skill will ever build. Computing it per run is wasted
// work three ways.
//
// It costs ~4 seconds of index scanning per brief, because the menu is rebuilt from
// a 230-row index and the knowledge join reads thirteen gzipped files totalling
// 41MB. It costs byte-stability, because a Map iteration order that shifts by one
// line breaks a prompt cache that would otherwise hit. And it costs the cache
// itself: an invariant block that arrives *after* the variable one can never be a
// cacheable prefix, no matter how identical it is.
//
// So: render the invariant block once, at build time, and put it first.

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { assetPaths, readIndex } from './lib/assets.mjs';
import { buildMenu } from './component-menu.mjs';
import { shippedStructures } from './view-composition.mjs';
import { renderInvariant } from './render-brief.mjs';
import { isUniversalKnowledge } from './universal-knowledge.mjs';

export function precomputedRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../precomputed');
}

function digest(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

// The pack's own navigation, and the one thing `pack.json` says that nothing read.
//
// `app.navigation` is 1,869 entries across the 416 -- ordered, labelled, role-scoped, and
// task-named rather than an entity inventory: `诊所中心 → 患者关系与诊疗服务工作台 →
// 预约日历`. It reaches the generated product through `industry/final-app-definition.json`,
// which `create-vite-app` writes from this file, so the shell renders it correctly. What
// never saw it was the brief -- so an author told "the pack's Views are reference
// information architecture" had no idea the pack had also said what order they go in and
// who may reach each one, while `layoutTopology.navigation` described the shape of that
// same bar in prose two sections away.
//
// `pack.json` is the other half, and two of its three unread fields stay unread:
//
//   `recommendedComponents` is an inventory, not a declaration. Measured, it is a
//   superset of the pack's own `views[].type` on 334 of 416 packs, and the extras are
//   components no View in that pack uses -- `StatsGridView` on 98 packs that have none.
//   The pack says as much itself in `portability.implementationGuarantee: false`.
//   Carrying it would put ~10 component names per pack beside a per-View statement that
//   is more specific and already ships. `portability` is carried instead, as the one
//   sentence that says why the list is not a mandate.
//
//   `entryAssets` names `app-definition.json` and `visual-recommendation.json` by the
//   filenames every reader already hardcodes, and names neither `pack.json`,
//   `knowledge.json` nor `visual-reference.webp`. An indirection with no variance behind
//   it and two thirds of the directory missing from it.
function packFacts(packManifest, definition) {
  const rows = [];
  const navigation = definition?.app?.navigation;
  if (Array.isArray(navigation) && navigation.length > 0) {
    rows.push({
      section: 'navigation',
      text: navigation
        .map(item => String(item?.label ?? item?.view ?? '').trim())
        .filter(Boolean)
        .join(' → '),
    });
    // Role scoping is the half a label list cannot carry: an entry every role reaches
    // and one only `admin` reaches are different pages. Said only when they differ,
    // because "all five roles, five times" is the same sentence as silence.
    // The exceptions, not the roster. Listing every entry's roles printed the same five
    // role names thirteen times on the measured pack; what is worth a line is the entry
    // a role cannot reach.
    const scoped = navigation.filter(item => Array.isArray(item?.roles) && item.roles.length > 0);
    const widest = Math.max(0, ...scoped.map(item => item.roles.length));
    const narrower = scoped
      .filter(item => item.roles.length < widest)
      .map(item => `${item.label}: ${item.roles.join(', ')}`);
    if (narrower.length > 0 && narrower.length < scoped.length) {
      rows.push({ section: 'navigation.restricted', text: narrower.join('; ') });
    }
  }
  // What the pack's own View types are, in the vocabulary of what forge ships. The pack
  // speaks in 230 BusinessComponents and the menu is 7 structures and 53 primitives, and
  // nothing until now said which of the pack's pages are one of the seven.
  const structures = shippedStructures(definition?.app?.views ?? []);
  if (structures.length > 0) {
    rows.push({ section: 'shippedStructures', text: structures.join(' · ') });
  }
  return rows;
}

// Bookkeeping, not authoring guidance. `provenance` and `referenceProvenance` are the
// source URLs the pack was derived from, `visualReferences` restates the image contract
// the scaffold already hands over as a path, and `authorityGuard` restates the brief's
// own opening rule -- "not yours: business truth" -- in the pack's words. The digests and
// `audience` / `industry` / `sourceName` are already the reason this pack was selected.
const VISUAL_METADATA = /^(?:schemaVersion|sourceName|audience|industry|provenance|referenceProvenance|visualReferences|authorityGuard|[A-Za-z]+Digest)$/u;

// Sections the index never carried.
//
// The visual index is built upstream and it does not flatten everything a pack writes.
// Measured across the 416: `operationalContract` (72 packs) and `stateGuidance` (66) and
// `additionalStateLanguage` (3) reach no bundle at all -- and they are the specific half
// of sections whose generic half does arrive. `statePresentation` ships "express this
// state inside the relevant business region with a clear explanation and next action"
// for every state on every pack; `stateGuidance` on the same pack says "auditors are
// read-only and restricted request actions remain server-denied" and "preserve filters
// and the open dispatch sheet". The same shape as `viewPresentation`: the template
// survives, the decision does not.
//
// Read from the pack's own file rather than waiting for the index to be rebuilt, which is
// the same route `viewPresentation`'s composition now takes. Median cost where it applies
// is ~114 tokens for the contract and ~63 for the guidance, on 72 of 416 packs and
// nothing at all on the other 344.
function sectionsTheIndexMissed(rows, visualSource) {
  if (!visualSource || typeof visualSource !== 'object') return [];
  const carried = new Set(rows.map(row => String(row.section ?? '').split('.')[0]));
  const missed = {};
  for (const [key, value] of Object.entries(visualSource)) {
    if (carried.has(key) || VISUAL_METADATA.test(key)) continue;
    missed[key] = value;
  }
  return collectVisualFacts(missed);
}

// The composition sentence, carried rather than reconstructed.
//
// A pack's `visual-recommendation.json` holds `viewPresentation` as an array of
// `{viewId, role, primaryContent, composition, entryAction}`. The visual index
// flattens each entry into one string -- the three sentences joined by spaces -- and
// that join is lossy in exactly one direction: a pack that ends `primaryContent` with
// `。` rather than `.`, or does not end it at all, cannot be split back apart. 624 of
// 3,394 rows across the catalogue are in that shape, and the brief was dropping every
// one of them, which is 207 of 416 packs receiving no page composition at all while
// holding authored compositions on disk.
//
// So the bundle carries `view` and `composition` beside the flattened `text` rather
// than asking the reader to parse them back out. `text` is unchanged, so `forge facts
// --section viewPresentation` still answers with the whole row; the two added keys
// cost ~300KB across a 12MB corpus and nothing at all in the prompt.
function joinPresentation(entry) {
  return [entry.primaryContent, entry.composition, entry.entryAction]
    .map(part => String(part ?? '').trim())
    .filter(Boolean)
    .join(' ');
}

function presentationEntries(visualSource) {
  const list = Array.isArray(visualSource?.viewPresentation) ? visualSource.viewPresentation : [];
  const entries = new Map();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object' || !entry.viewId) continue;
    entries.set(String(entry.viewId), entry);
  }
  return entries;
}

function presentationRow(viewId, entry) {
  return {
    section: 'viewPresentation',
    view: viewId,
    text: joinPresentation(entry),
    composition: String(entry.composition ?? '').trim() || null,
  };
}

// Index order is kept, because the rendered block has to stay byte-identical across
// runs and that is what a prompt cache is keyed on. The two ways the index and the
// pack disagree are both resolved in the pack's favour: the 44 rows the index never
// got, because the pack moved after the index was built, are appended, and the 46
// index rows naming a View the pack no longer declares are dropped.
function viewPresentationCarried(rows, visualSource) {
  const entries = presentationEntries(visualSource);
  const seen = new Set();
  const carried = [];
  for (const row of rows) {
    if (row.section !== 'viewPresentation') {
      carried.push({ section: row.section, text: row.text });
      continue;
    }
    const entry = entries.get(String(row.label ?? ''));
    if (entry) {
      seen.add(String(row.label));
      carried.push(presentationRow(String(row.label), entry));
      continue;
    }
    // An index row describing a View the pack no longer declares. 46 of them, and the
    // pack's own file is the authority on which pages exist, so they go rather than
    // becoming composition advice for a page nobody can open.
    if (entries.size === 0) carried.push({ section: row.section, text: row.text });
  }
  for (const [viewId, entry] of entries) {
    if (seen.has(viewId)) continue;
    carried.push(presentationRow(viewId, entry));
  }
  return [...carried, ...sectionsTheIndexMissed(carried, visualSource)];
}

// The per-pack bundle is what the thirteen-index scan produces for one pack. Written
// once per pack rather than recomputed per prompt: a run reads one file instead of
// 41MB, and the bytes are identical across runs of the same pack, which is the other
// half of what makes the brief cacheable.
// 作者在视图上写下、而渲染器真的会读的那几个键。见下面两处投影的注释:量过的声明数与
// `open-shell.mjs` 里的引用数都在那里。空数组不带,免得把「没声明」写成「声明了空的」——
// 这两件事在渲染器里是两条路(声明了就照单执行,没声明才去猜)。
function authoredViewKeys(view) {
  if (!view) return {};
  const carried = {};
  for (const key of ['charts', 'metrics', 'columns', 'summaryFields', 'cardFields']) {
    if (Array.isArray(view[key]) && view[key].length > 0) carried[key] = view[key];
  }
  if (typeof view.stateField === 'string' && view.stateField) carried.stateField = view.stateField;
  return carried;
}

function bundleForPack(
  pack, rows, visualSource = null, packManifest = null, definition = null, knowledgeRows = null,
) {
  const {
    entities, states, actions, workflows, rules, roles, relations, views, knowledge, visual,
  } = rows;
  const inPack = list => list.filter(row => row.industryPack === pack);
  return {
    pack,
    entities: inPack(entities).map(row => ({
      name: row.entity,
      label: row.label,
      primaryField: row.primaryField ?? null,
      stateField: row.stateField ?? null,
      fields: row.fields ?? [],
      keywords: row.keywords ?? [],
    })),
    states: inPack(states).map(row => ({
      entity: row.entity,
      field: row.field,
      fieldLabel: row.fieldLabel,
      states: row.states ?? [],
      transitions: row.transitions ?? [],
    })),
    actions: inPack(actions).map(row => ({
      entity: row.entity,
      id: row.actionId,
      label: row.label,
      type: row.type,
      workflowId: row.workflowId ?? null,
    })),
    workflows: inPack(workflows).map(row => ({
      entity: row.triggerEntity,
      id: row.workflowId,
      label: row.label,
      trigger: row.triggerType,
      steps: row.stepTypes ?? [],
      stateTargets: row.stateTargets ?? [],
    })),
    rules: inPack(rules).map(row => ({
      entity: row.entity,
      id: row.ruleId,
      type: row.ruleType,
      label: row.label,
      roles: row.roles ?? [],
      effect: row.effect ?? null,
    })),
    roles: inPack(roles).map(row => ({
      id: row.roleId,
      label: row.label,
      access: row.access ?? null,
      entityPermissions: row.entityPermissions ?? {},
      isDefault: Boolean(row.isDefault),
    })),
    relations: inPack(relations).map(row => ({
      from: row.sourceEntity,
      field: row.sourceField,
      to: row.targetEntity,
    })),
    // 索引这条路同样要补,而且只能从定义里取:`manus-view-index.jsonl` 的行没有这几个键
    // (量过:id/viewId/viewType/title/actions/entities/fields/... 里一个都没有)。这个函数
    // 本来就收着 `definition`,按 id 对上就行 —— 否则「走索引的包」和「走定义的包」拿到的
    // 是两种视图,而哪条路跑取决于索引新不新,这种差别最难查。
    views: inPack(views).map(row => ({
      id: row.viewId,
      type: row.viewType,
      title: row.title,
      entities: row.entities ?? [],
      actions: row.actions ?? [],
      ...authoredViewKeys((definition?.app?.views ?? []).find(view => view?.id === row.viewId)),
    })),
    // Prose is already bounded at build time rather than at read time, so the
    // 15.9MB knowledge index and the 11.8MB visual index never ship into a run.
    knowledge: (knowledgeRows ?? inPack(knowledge))
      .filter(row => !isUniversalKnowledge(row.section, row.text))
      .map(row => ({ section: row.section, text: row.text })),
    visual: [
      ...viewPresentationCarried(inPack(visual), visualSource),
      ...packFacts(packManifest, definition),
    ],
  };
}

// A bundle built from the pack's own app-definition, for packs the derived indexes
// do not cover.
//
// The failure this exists for: a memorial prompt resolved to
// `tob/digital-memorial-operations`, which the matcher can select because it is in
// the industry index -- and which has zero rows in the entity index, so precompute
// wrote no bundle and `brief` died with FORGE_PROJECTIONS_MISSING. The pack's own
// app-definition has five entities and eight views the whole time. Upstream, the
// memorial packs were rewritten and their derived indexes were never rebuilt;
// precompute inherited that staleness by deriving its pack list from the indexes
// instead of from the set the matcher can actually choose.
//
// `knowledge.json` groups prose three levels deep -- group, section, entry -- and the
// index flattens it to `{section, text}` with the group prefixed. Same shape here, so a
// bundle cannot tell which copy it was served from and nothing downstream has to care.
export async function knowledgeFromPackFile(packDir) {
  const source = await readFile(path.join(packDir, 'knowledge.json'), 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);
  if (!source) return [];
  const rows = [];
  for (const group of ['industryKnowledge', 'designGuidance', 'acceptanceCriteria']) {
    for (const [section, entries] of Object.entries(source[group] ?? {})) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        const text = typeof entry === 'string' ? entry : entry?.text;
        if (typeof text === 'string' && text.length > 0) {
          rows.push({ section: `${group}.${section}`, text });
        }
      }
    }
  }
  return rows;
}

// Two of 416 packs reach this with no index rows at all. Sixty reach it from the
// staleness branch above, which is why `knowledgeRows` is a parameter and not an
// empty literal: see the note on the field below. The point is not the count: it is
// that the coverage question is now asked against the selectable set.
// 产品对外说话的两条声明,投影成 brief 读得懂的形状。brief 不说的能力,在写页面的时候
// 是看不见的 —— 与 `photographs` 同一个理由,也是同一类失败。
function integrationsOf(app) {
  return (app.integrations ?? [])
    .filter(integration => integration?.id)
    .map(integration => ({
      id: integration.id,
      kind: integration.kind ?? 'mock',
      label: integration.label ?? integration.id,
    }));
}

function remindersOf(app) {
  return (app.reminders ?? [])
    .filter(reminder => reminder?.id && reminder?.entity)
    .map(reminder => ({
      id: reminder.id,
      entity: reminder.entity,
      dateField: reminder.dateField ?? reminder.field ?? '',
      offsetDays: Number.isFinite(Number(reminder.offsetDays)) ? Number(reminder.offsetDays) : 0,
      integration: reminder.integration ?? '',
      label: reminder.title ?? reminder.id,
    }));
}

export function bundleFromPackDefinition(
  pack, definition, visualRecommendation, packManifest = null, knowledgeRows = [],
) {
  const app = definition?.app ?? {};
  const entities = app.entities ?? [];
  const states = [];
  for (const entity of entities) {
    for (const field of entity.fields ?? []) {
      const options = (field.options ?? []).map(option => option?.value ?? option).filter(Boolean);
      if (options.length === 0) continue;
      states.push({
        entity: entity.name,
        field: field.name,
        fieldLabel: field.label,
        states: options,
        // The index stores `from` as an array; a pack declares it as a single
        // value. Normalising here keeps one shape downstream -- a raw string would
        // reach `from.join('/')` in the renderer and throw.
        transitions: (field.transitions ?? []).map(transition => ({
          ...transition,
          from: Array.isArray(transition.from) ? transition.from : [transition.from].filter(Boolean),
        })),
      });
    }
  }
  const rules = [];
  for (const [ruleType, group] of Object.entries(app.rules ?? {})) {
    for (const [ruleId, rule] of Object.entries(group ?? {})) {
      if (!rule?.entity) continue;
      rules.push({
        entity: rule.entity,
        id: ruleId,
        type: ruleType,
        label: rule.label ?? ruleId,
        roles: rule.roles ?? [],
        effect: rule.effect ?? null,
      });
    }
  }
  const defaultRole = app.roles?.defaultRole;
  return {
    pack,
    entities: entities.map(entity => ({
      name: entity.name,
      label: entity.label,
      primaryField: entity.primaryField ?? null,
      stateField: entity.stateField ?? null,
      fields: entity.fields ?? [],
      keywords: [entity.name, entity.label].filter(Boolean),
    })),
    states,
    actions: (app.actions ?? []).map(action => ({
      entity: action.entity,
      id: action.id,
      label: action.label,
      type: action.type,
      workflowId: action.workflowId ?? null,
    })),
    workflows: (app.workflows ?? []).map(workflow => ({
      entity: workflow.triggerEntity ?? workflow.entity,
      id: workflow.id,
      label: workflow.label,
      trigger: workflow.trigger?.type ?? workflow.triggerType,
      steps: (workflow.steps ?? []).map(step => step?.type ?? step).filter(Boolean),
      stateTargets: workflow.stateTargets ?? [],
    })),
    rules,
    // 产品对外说话的两条声明。这个 bundle 是 brief 读到的那份 domain,而 brief 不说的能力
    // 在写页面时是看不见的 —— 与 `photographs` 同一个理由,也是同一类失败。
    // 缺席而不是空表:这个 bundle 是 416 个包各自的预计算文件,而声明了对外集成的包目前一个
    // 都没有。无条件写两个 `[]` 会让每一份预计算文件都变一遍 —— 63 个文件的 diff,内容是零。
    ...(integrationsOf(app).length > 0 ? { integrations: integrationsOf(app) } : {}),
    ...(remindersOf(app).length > 0 ? { reminders: remindersOf(app) } : {}),
    roles: Object.entries(app.roles?.roles ?? {}).map(([id, role]) => ({
      id,
      label: role?.label ?? id,
      access: role?.access ?? null,
      entityPermissions: role?.entities ?? {},
      isDefault: id === defaultRole,
    })),
    relations: (app.relationships ?? []).map(relation => ({
      from: relation.sourceEntity,
      field: relation.sourceField,
      to: relation.targetEntity,
    })),
    // 作者写下的那几个键要跟着过来。
    //
    // 这个投影原先只留 `{id,type,title,entities,actions}`,于是包里**声明过**的展示决定在这条
    // 边界上整片消失。在 417 个源包的 4,971 个视图上量:`summaryFields` 2123、`columns` 1022、
    // `stateField` 399、`cardFields` 392、`charts` 105、`metrics` 89 —— 全部到不了下游。
    // `resolveDomain` 走的正是这个函数,所以这不是某条边路:一个从包生成的产品拿到的图表是
    // 渲染器猜的那张(状态分布 count + 趋势 count),而不是包里写好的那张;一张声明了 12 列
    // 投影的表拿到的是「六列猜测」。一份真实评分把这件事逐字写成扣分:「0 个视图带指标/汇总口径」。
    //
    // 只补渲染器真的读的那 6 个键 —— 在 `open-shell.mjs` 的契约投影里数过:metrics/charts/
    // columns/summaryFields/cardFields/stateField 各有引用,`filters` **一次都没有**,所以
    // 它不在这里,补一个没人读的键只会让下一个人以为它生效了。
    views: (app.views ?? []).map(view => ({
      id: view.id,
      type: view.type,
      title: view.title,
      entities: [view.entity, ...(view.entities ?? [])].filter(Boolean),
      actions: (view.actions ?? []).map(action => action?.id ?? action).filter(Boolean),
      ...authoredViewKeys(view),
    })),
    // Passed in rather than empty. This path is reached two ways, and only one of
    // them means the prose is gone: a pack with no index rows has none to carry, but a
    // pack that got here from the staleness branch has perfectly good ones. Staleness
    // is a property of the *derived* collections -- entities, views, actions -- which
    // are rebuilt from `app-definition.json` when that file outruns the index.
    // `knowledge.json` is authored beside it and derived from nothing, so its rows
    // cannot be stale in that sense, and dropping them cost 58 packs 1,705 facts that
    // the index was carrying correctly the whole time.
    knowledge: knowledgeRows
      .filter(row => !isUniversalKnowledge(row.section, row.text))
      .map(row => ({ section: row.section, text: row.text })),
    visual: [
      ...collectVisualFacts(visualRecommendation),
      ...packFacts(packManifest, definition),
    ],
    derivedFrom: 'app-definition',
  };
}

function collectVisualFacts(node, section = [], facts = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectVisualFacts(item, section, facts);
    return facts;
  }
  if (typeof node === 'string') {
    facts.push({ section: section.join('.') || 'strategy', text: node });
    return facts;
  }
  if (!node || typeof node !== 'object') return facts;
  for (const [key, value] of Object.entries(node)) {
    if (section.length === 0 && VISUAL_METADATA.test(key)) continue;
    // The one branch that is not a blind walk: flattening `viewPresentation` into
    // five dotted rows per View loses which composition belongs to which View, which
    // is the only thing the brief reads it for.
    if (section.length === 0 && key === 'viewPresentation') {
      for (const [viewId, entry] of presentationEntries({ viewPresentation: value })) {
        facts.push(presentationRow(viewId, entry));
      }
      continue;
    }
    collectVisualFacts(value, [...section, key], facts);
  }
  return facts;
}

export async function precompute({ onProgress = () => {} } = {}) {
  const root = precomputedRoot();
  await rm(root, { force: true, recursive: true });
  await mkdir(path.join(root, 'packs'), { recursive: true });

  onProgress('component menu');
  const menu = await buildMenu();
  const menuText = renderInvariant(menu);
  await writeFile(path.join(root, 'component-menu.md'), menuText);

  // A business-noun dictionary, built from the corpus rather than shipped as a word
  // list. `forge reconcile` reads the prompt back against the app's own contract and
  // has to tell a business noun from a sliding-window fragment: without a dictionary
  // it reports 做一, 个数, 字纪 and 馆网 alongside 逝者 and 蜡烛, and a candidate list
  // that is 90% noise is one nobody reads.
  //
  // The corpus already is that dictionary. 416 packs carry ~7.5k entity labels, field
  // labels, view titles and role labels between them, and the two- and three-character
  // runs of those are what a Chinese prompt actually says. Measured on the memorial
  // prompt: 8 of 9 real nouns kept, 27 of 28 fragments dropped.
  // Which business components carry structure a primitive does not. Measured here
  // because it reads all 230 sources; `component-triage.mjs` says what the
  // measurement is and why the declared capabilities cannot answer it.
  onProgress('component triage');
  {
    const { triage } = await import('./component-triage.mjs');
    const { businessComponents } = await assetPaths();
    const catalog = JSON.parse(
      await readFile(path.join(businessComponents, 'registry/catalog.json'), 'utf8'),
    );
    const byName = new Map(catalog.map(item => [item.name, item]));
    const result = await triage({
      businessComponentsRoot: businessComponents,
      entries: (await readIndex('manus-component-index.jsonl'))
        .map(entry => ({ ...entry, copyRoot: byName.get(entry.name)?.copyRoot ?? entry.copyRoot })),
      threshold: 0.88,
    });
    await writeFile(path.join(root, 'component-triage.json'), JSON.stringify(result));
  }

  onProgress('business vocabulary');

  onProgress('reading indexes');
  const [entities, states, actions, workflows, rules, roles, relations, views, knowledge, visual] =
    await Promise.all([
      readIndex('manus-entity-index.jsonl'),
      readIndex('manus-state-flow-index.jsonl'),
      readIndex('manus-action-index.jsonl'),
      readIndex('manus-workflow-index.jsonl'),
      readIndex('manus-rule-index.jsonl'),
      readIndex('manus-role-index.jsonl'),
      readIndex('manus-relation-index.jsonl'),
      readIndex('manus-view-index.jsonl'),
      readIndex('manus-knowledge-index.jsonl'),
      readIndex('manus-visual-index.jsonl'),
    ]);
  const rows = { entities, states, actions, workflows, rules, roles, relations, views, knowledge, visual };

  // Coverage is defined by what the matcher can select, not by what the derived
  // indexes happen to contain. Those two sets differ, and the gap is exactly where
  // a run dies.
  const selectable = await readIndex('manus-industry-index.jsonl');
  const packIds = [...new Set(selectable.map(row => `${row.audience}/${row.id}`))].sort();
  const indexed = new Set([
    ...entities.map(row => row.industryPack),
    ...views.map(row => row.industryPack),
  ].filter(Boolean));

  onProgress(`${packIds.length} packs`);
  const { packs: packsRoot } = await assetPaths();
  // Built from the bundles rather than from the derived indexes, because the two
  // sets differ and the gap is exactly where this would be wrong: the memorial packs
  // carry no derived index rows at all, so an index-built vocabulary knows neither
  // 记忆 nor 蜡烛 -- the words the one prompt about them actually uses.
  const vocabulary = new Set();
  const addTerm = value => {
    for (const run of String(value ?? '').match(/[\u4e00-\u9fff]{2,}/gu) ?? []) {
      for (const size of [2, 3]) {
        for (let index = 0; index + size <= run.length; index += 1) {
          vocabulary.add(run.slice(index, index + size));
        }
      }
    }
  };

  let bytes = 0;
  let derived = 0;
  let stale = 0;
  for (const pack of packIds) {
    let bundle;
    // Read for both paths now, not just the fallback: the index's flattened
    // `viewPresentation` string is the lossy copy, and this file is the original.
    const visual = await readFile(path.join(packsRoot, pack, 'visual-recommendation.json'), 'utf8')
      .then(text => JSON.parse(text))
      .catch(() => null);
    // Both paths now read the pack's own two manifests: the derived indexes carry
    // neither `app.navigation` nor anything from `pack.json`.
    const [definition, packManifest] = await Promise.all([
      readFile(path.join(packsRoot, pack, 'app-definition.json'), 'utf8')
        .then(text => JSON.parse(text)).catch(() => null),
      readFile(path.join(packsRoot, pack, 'pack.json'), 'utf8')
        .then(text => JSON.parse(text)).catch(() => null),
    ]);
    // Index first, because for 400 packs it is a faithful copy and already parsed.
    // The pack's own file second, because for two of them -- the memorial packs, which
    // carry no derived index rows of any kind -- it is the only copy there is, and 112
    // authored facts otherwise ship as an empty array with nothing recording why.
    const indexKnowledge = rows.knowledge.filter(row => row.industryPack === pack);
    const packKnowledge = indexKnowledge.length > 0
      ? indexKnowledge
      : await knowledgeFromPackFile(path.join(packsRoot, pack));
    if (indexed.has(pack)) {
      bundle = bundleForPack(pack, rows, visual, packManifest, definition, packKnowledge);
      // The index is a derived artifact built upstream, and it goes stale the moment a
      // pack is edited here. `viewPresentation` was the first place that showed; this is
      // the general form. A pack whose own file declares entities the index does not
      // carry is a pack whose fix would land in the file and never reach a brief, which
      // is worse than the original defect because it looks fixed. Counted, not silent.
      // Every collection, not just entities. A pack edited to add the View its own entity
      // had nowhere to live in changes no entity count at all, so an entities-only check
      // reports the pack healthy and ships the stale index anyway -- which is the same
      // failure one level up: a fix that looks applied and never reaches a brief.
      const app = definition?.app ?? {};
      const understated = [
        [(app.entities ?? []).length, bundle.entities.length],
        [(app.views ?? []).length, bundle.views.length],
        [(app.actions ?? []).length, bundle.actions.length],
        [(app.workflows ?? []).length, bundle.workflows.length],
        [(app.relationships ?? []).length, bundle.relations.length],
      ].some(([declared, carried]) => declared > carried);
      if (understated) {
        bundle = bundleFromPackDefinition(pack, definition, visual, packManifest, packKnowledge);
        stale += 1;
      }
    } else {
      if (!definition) throw new Error(`${pack}: no app-definition.json and no index rows`);
      bundle = bundleFromPackDefinition(pack, definition, visual, packManifest, packKnowledge);
      derived += 1;
    }
    for (const entity of bundle.entities ?? []) {
      addTerm(entity.label);
      for (const field of entity.fields ?? []) addTerm(field.label);
    }
    for (const view of bundle.views ?? []) addTerm(view.title);
    for (const role of bundle.roles ?? []) addTerm(role.label);

    const target = path.join(root, 'packs', `${pack.replace('/', '__')}.json`);
    const text = JSON.stringify(bundle);
    bytes += Buffer.byteLength(text);
    await writeFile(target, text);
  }

  // Pack matching is 3,340ms of a 3,500ms brief, and none of it is about the
  // prompt: `resolveIndustryPrompt` NFKC-normalizes every keyword of all 416
  // candidates on every call, which for CJK keyword lists is ~15,000 normalizations
  // per run. Normalizing them once here turns the runtime question into a set
  // lookup that names the candidates worth scoring. It is a prefilter, not a
  // replacement: the real matcher still scores, and a candidate sharing no term
  // with the prompt cannot score above zero in it anyway.
  onProgress('keyword prefilter');
  const industry = await readIndex('manus-industry-index.jsonl');
  const terms = new Map();
  for (const candidate of industry) {
    const id = `${candidate.audience}/${candidate.id}`;
    const all = [
      ...(candidate.requiredKeywords ?? []),
      ...(candidate.keywords ?? []),
      ...(candidate.prioritySignals ?? []),
    ];
    for (const keyword of all) {
      const term = String(keyword).normalize('NFKC').toLocaleLowerCase('en').trim();
      if (term.length < 2) continue;
      const holders = terms.get(term) ?? new Set();
      holders.add(id);
      terms.set(term, holders);
    }
  }
  await writeFile(
    path.join(root, 'keyword-prefilter.json'),
    JSON.stringify({
      schemaVersion: 1,
      terms: Object.fromEntries([...terms].map(([term, holders]) => [term, [...holders]])),
    }),
  );

  await writeFile(
    path.join(root, 'business-vocabulary.json'),
    JSON.stringify([...vocabulary].sort()),
  );

  const manifest = {
    schemaVersion: 1,
    packs: packIds.length,
    primitives: menu.counts.primitives,
    vocabularyTerms: vocabulary.size,
    // The digest is what a cached prefix is keyed on in practice: if it changes, the
    // invariant block changed and every cached run is invalidated on purpose.
    invariantDigest: digest(menuText),
    invariantTokens: Math.ceil(Buffer.byteLength(menuText) / 4),
    packBundleBytes: bytes,
    prefilterTerms: terms.size,
    // Named so a growing number is visible: each one is a pack whose derived
    // indexes are stale upstream.
    packsDerivedFromDefinition: derived,
    // Packs whose own app-definition declares more entities than the index carries, and
    // which are therefore built from the file instead. Zero is the healthy number.
    packsRebuiltFromFile: stale,
  };
  await writeFile(path.join(root, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

// Plain wins, `.gz` is the fallback -- the same shape the shared indexes use. A
// working checkout keeps plain files so a rebuild is one write; the packaged skill
// ships them gzipped, where the 414 pack bundles go from 10.5MB to 2.5MB.
export async function readPrecomputed(name) {
  const target = path.join(precomputedRoot(), name);
  try {
    return await readFile(target, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  try {
    return gunzipSync(await readFile(`${target}.gz`)).toString('utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

// 打包时 416 个分片合成一条 `precomputed/packs.jsonl.gz`（见 `package-tree.mjs` 的
// `bundlePackShards`：2.44MB -> 1.73MB）。源码树仍是一个分片一个文件，两种都要读得出来。
//
// 整条流解一次、缓存在进程里：实测 70ms 解压 + 95ms 解析 416 条、堆 23MB。只要一个包的调用方
// 因此第一次读贵了 160ms；而真正的大头 `industry-view-prior` 本来就要全读 416 个，它从 416 次
// open 变成 1 次。
// 记忆化的是 *promise*，不是 Map。先前这里在 await 之前就把 `packBundles` 赋成空 Map，
// 于是并发的第二个调用看见一个非 null 的空 Map 就直接返回了——`.get()` 给 undefined，
// 调用方回落到按包分片那条路。源码树里正好有 `precomputed/packs/` 而没有 `packs.jsonl.gz`，
// 两条调用都走分片、都成功；打包安装恰好相反，只有 bundle 没有分片。所以这个竞态只在
// 打包安装上、且只在一次要多个包时发作：hybrid 提示走 `Promise.all` 取两个包，第二个必然
// 拿到空 Map，`brief` 死在 FORGE_PROJECTIONS_MISSING 上，而它报的是索引回退的 ENOENT。
// 单包提示只有一次调用，所以语料扫描、测试和任何 dev 运行都碰不到它。
let packBundles = null;

async function bundledPacks() {
  if (packBundles) return packBundles;
  packBundles = (async () => {
    const bundles = new Map();
    try {
      const raw = await readFile(path.join(precomputedRoot(), 'packs.jsonl.gz'));
      for (const line of gunzipSync(raw).toString('utf8').split('\n')) {
        if (line === '') continue;
        const bundle = JSON.parse(line);
        if (bundle?.pack) bundles.set(bundle.pack, bundle);
      }
    } catch (error) {
      // 源码树里没有这个文件，分片还在目录里——空 Map 让下面回落到单文件那条路。
      if (error?.code !== 'ENOENT') throw error;
    }
    return bundles;
  })();
  return packBundles;
}

export async function packBundle(pack) {
  const bundled = (await bundledPacks()).get(pack);
  if (bundled) return bundled;
  const text = await readPrecomputed(path.join('packs', `${pack.replace('/', '__')}.json`));
  return text === null ? null : JSON.parse(text);
}
