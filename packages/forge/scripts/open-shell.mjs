// Turning the compiled product back into an authorable one.
//
// `createViteApp` does two jobs under one name. It builds the runtime -- the SQLite
// provider, the tRPC domain API, the Drizzle schema, the seed, the auth wiring --
// and it also *compiles a product surface*: a `client/src/pages/Home.tsx` it marks
// `authoring: 'compiled'` ("the shell stays frozen"), a `client/src/views/families/`
// tree, and a page-family machine that decides which records, which actions and
// which permissions each View renders. The author's reach was what was left over:
// `app-chrome.tsx`, a `<id>.chrome.tsx` per family, and a `surfaces` map of
// appearance knobs.
//
// That reach was measured in the field and it is not enough. The one run that went
// end to end authored three files and produced a lifecycle band sitting *above* a
// KanbanBoard it did not control; six of its QA failures reproduced byte-identically
// with every authored override stripped out, because they came from a compiled
// binding the author could not reach. The `fields` knob -- the one lever it had --
// dropped all six declared columns when it was used.
//
// So the runtime half is kept and the surface half is deleted. What replaces it is
// data and plumbing, never pixels: `contract.ts` (the entities, state machines,
// roles, actions and views as typed data), the `business/` layer (server-backed
// permissions, transitions, and the four observable markers as a by-product of
// writing JSX), a routing shell, and one empty page per View for the author to
// fill. Nothing here paints. A scaffold that emits finished-looking chrome gets
// shipped as finished, and every product opens wearing the same face.

import { access, cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { FORGE_TEMPLATE, assetPaths, forgeTemplatesRoot } from './lib/assets.mjs';
import {
  STATE_FIELD_TYPES, actionIsStateOnly, actionStateEffects, actionWriteEffects, stateFieldOf,
  viewRouteParams, viewRoutePaths,
} from './lib/contract-commands.mjs';
import { readShippedContract, shippedContractPath } from './shipped-contract.mjs';

// Compiled surface, deleted. Everything else `createViteApp` wrote is runtime.
//
// `App.tsx` is not listed because it is overwritten rather than removed, and
// `Home.test.tsx` is, because a test for a page that no longer exists fails the
// typecheck gate on a scaffold nobody has touched yet. `manus-business-components`
// is defensive: nothing copies it any more, and a stale one left by an older run in
// the same directory would keep resolving imports that should now fail loudly.
const COMPILED_SURFACE = [
  'client/src/views',
  'client/src/pages/Home.tsx',
  'client/src/pages/Home.test.tsx',
  'client/src/pages/ComponentShowcase.tsx',
  // Deleted again. The triage that argued for keeping 81 of the 230 is right that
  // 149 are a label on a shared frame -- and the 81 survivors still take `fields`,
  // `labels`, `permissions` and `state` as props, which is the contract `@/business`
  // replaced with facts the server answers. A page that can read an actor's rights
  // from either has two sources of truth for them. Nothing imports this directory
  // now, and a stale copy left by an older run would keep those imports resolving.
  // The compiled shell's own contract projection, and the only importer of the
  // business-components type barrel once Home.tsx is gone. `contract.ts` replaces it.
  'client/src/runtime',
];


// The `{field, value}` a declared query filters on, for the client to prefill a create
// form with. Only the single-field equality form is read — `record.<field> == '<value>'`
// — which is what every declared query in the corpus uses. Anything more complex (a
// range, a conjunction, a computed comparison) yields nothing rather than a guess: a
// half-understood predicate prefilled into a form is worse than an empty field, because
// the reader cannot see that it was guessed.
// `batchUpload` has two spellings and two field types. `true` on an `image` field: one
// record holds the list. `"records"` on an `image` or `file` field: one record per file
// picked -- what a 文件上传台 asks for (每个文件的存储路径). Anything else is not projected.
export function batchUploadOf(field) {
  if (!field || !['image', 'file'].includes(field.type)) return null;
  if (field.batchUpload === true || field.batchUpload === 'records') return field.batchUpload;
  return null;
}

function queryScope(app, queryId) {
  if (typeof queryId !== 'string' || !queryId) return {};
  const query = (app?.queries ?? []).find(candidate => candidate?.id === queryId);
  const match = String(query?.where ?? '').match(/^\s*record\.([A-Za-z0-9_]+)\s*==\s*(.+?)\s*$/u);
  if (!match) return {};
  const raw = match[2];
  // 引号里不能再有引号：析取式 `record.status == "A" || record.status == "B"` 的右侧以引号开头、
  // 以引号结尾，旧的非贪婪匹配把中间整段（含 `|| record.status ==`）当成一个值，于是上面那段
  // 「只读单字段等值、复杂谓词什么都不给」的自述被绕过：新建表单预填出一个不存在的状态值。
  const quoted = raw.match(/^(['"])([^'"]*)\1$/u);
  const value = quoted ? quoted[2] : raw === 'true' ? true : raw === 'false' ? false : /^-?\d+(?:\.\d+)?$/u.test(raw) ? Number(raw) : undefined;
  if (value === undefined) return {};
  return { queryScope: { field: match[1], value } };
}

// The declared query a metric is over, with that query's own label, or nothing.
//
// Nothing rather than the raw id: a metric whose `query` names no declared query would
// otherwise reach the client, fetch an empty result and print a confident `0`. Unfiltered
// is the honest fallback, and it is the figure the tile drew before this key existed.
function declaredMetricQuery(app, metric) {
  if (typeof metric?.query !== 'string' || !metric.query) return {};
  const declared = (app?.queries ?? []).find(candidate => candidate?.id === metric.query);
  if (!declared) return {};
  const label = typeof declared.label === 'string' && declared.label ? declared.label : metric.query;
  return { query: metric.query, queryLabel: label, ...declaredMetricMeasure(declared, metric) };
}

// The figure a metric names, when it names one that the query it reads actually states.
//
// This is the key that made the whole `measures` wiring pointless. A Dashboard has two ways
// to say "this page wants these numbers": `metrics`, which 88 Views in the catalogue use and
// which is the shape a pack reaches for first, and `query.measures`, which the previous fix
// taught the client to read. The renderer's branch prefers `metrics`, so the fix landed on
// the path nobody walks -- and `metrics` had no way to point at a declared measure at all.
// A pack that wrote one anyway got it dropped here without a word: not in the allowlist, so
// gone, and a tile with no `field` left falls into `MetricTile`'s count branch and prints
// `records.length`. Measured on a 行政成本 console: five tiles headed 总花费 / 每月在职人数 /
// 人均月花费 all printed `1`, and four on the 预算与实际差异对比 page all printed `6`, each
// with 「· 计数 ·」 underneath. The acceptance review reads the heading, not the 口径 line.
//
// Resolved against the query's own `measures` rather than trusted from the metric, for the
// same reason `queryLabel` above is: the declaration belongs to the query, so a measure the
// query does not state is dropped instead of shipped -- the client would read an absent key
// off the server's bundle, get `undefined`, and print `—` under a label somebody wrote.
//
// `aggregate` and `field` come from the measure too, and overwrite whatever the metric said.
// Two declarations of one figure cannot disagree on screen: the server computed the measure
// by *its* aggregate, so a tile printing 「合计」 over a figure the server averaged is a lie
// the reader cannot detect. The metric keeps its own `label` -- that is the half a pack
// writes for a reader, and the half the query id is no substitute for.
// The measure vocabulary and the metric vocabulary differ in exactly one word: a measure
// declares `avg`, the tile reads `average`. The other four -- `sum` `count` `min` `max` --
// are spelled the same on both sides and pass through unchanged.
//
// Written as a table because the ternary chain it replaces claimed, one line above itself,
// to apply the "same normalization" as `declaredMeasures`. It did not. `declaredMeasures`
// checks `MEASURE_AGGREGATES`, which holds five words; the chain handled `count` and `avg`
// and answered `sum` for everything else. So a measure declared `max` -- computed as a
// maximum by `executeDeclaredQuery`, carried as `max` in the query bundle, captioned 「区间」
// by `MeasureTile` -- arrived at `MetricTile` as `sum` and printed 「合计」.
//
// The number was right and the caption lied, which is why no numeric assertion ever caught
// it: a reader sees 「合计 ¥217,899」 and understands the figure as a total. And the
// unconditional `: 'sum'` fallback meant every aggregate added after that line would inherit
// the same silence instead of failing while its author was still watching.
const METRIC_AGGREGATE_BY_MEASURE = new Map([
  ['sum', 'sum'],
  ['count', 'count'],
  ['avg', 'average'],
  ['average', 'average'],
  ['min', 'min'],
  ['max', 'max'],
]);

// The three aggregates a `MetricTile` computes for itself, when the metric names no measure.
// `count` is the default a metric with no `aggregate` at all is asking for -- 209 of the 220
// metrics in the catalogue, so silence here is a real declaration and not an omission. A word
// outside this set is not: it is an authoring error, and the previous `: 'count'` fallback
// answered it with the same 「计数」 it answers silence with, printing `records.length` under
// whatever heading the author wrote. `min`/`max` are deliberately absent -- this tile has no
// arithmetic for them, and a metric wanting one has `query.measures`, where the server does
// the work and `declaredMetricMeasure` carries the word through.
const TILE_AGGREGATES = new Set(['count', 'sum', 'average']);

function metricAggregate(metric, view) {
  if (metric.aggregate === undefined || metric.aggregate === null || metric.aggregate === '') {
    return 'count';
  }
  const aggregate = String(metric.aggregate);
  if (!TILE_AGGREGATES.has(aggregate)) {
    throw new Error(
      `View '${view?.id ?? '?'}' metric '${metric.label ?? metric.entity}' declares aggregate`
      + ` '${aggregate}', which this tile cannot compute. Declare 'count', 'sum' or 'average',`
      + ` or state the figure as a measure on the View's query.`);
  }
  return aggregate;
}

function declaredMetricMeasure(query, metric) {
  if (typeof metric?.measure !== 'string' || !metric.measure) return {};
  const declared = (Array.isArray(query?.measures) ? query.measures : [])
    .find(candidate => candidate?.id === metric.measure);
  if (!declared) return {};
  const aggregate = String(declared.aggregate ?? 'sum');
  const stated = METRIC_AGGREGATE_BY_MEASURE.get(aggregate);
  // Loud here, where the author is still holding the declaration, rather than a word invented
  // for the reader at render time.
  if (!stated) {
    throw new Error(
      `Measure '${declared.id}' declares aggregate '${aggregate}', which no tile caption can`
      + ` state. Declare one of 'sum', 'count', 'avg', 'min', 'max' — a word the server`
      + ` computes and the tile can print.`);
  }
  return {
    measure: declared.id,
    aggregate: stated,
    // The measure's own column, carried so the tile can format the figure by that column's
    // declared type and currency. A `count` has none and must not carry one.
    ...(aggregate !== 'count' && typeof declared.field === 'string' && declared.field
      ? { field: declared.field }
      : {}),
  };
}

// The declared queries, by the ids the Views reference — and the figures each one states.
//
// `queries` was not on this allowlist, so `CONTRACT.queries` did not exist in any browser
// and the whole `measures` declaration was dead on arrival. The server half was never
// broken: `executeDeclaredQuery` computes every declared measure, `runQuery` returns them
// in `{ records, measures }`, and `useDeclaredQuery` resolves that pair. Nothing on the
// client could ask *which* figures a query stated, so the dashboard tile summed whichever
// money column came first instead — and a View titled 「预算与实际差异对比」 carried no
// variance figure, because the difference was a declared measure the renderer could not see.
// `fixtures.mjs` had already written the workaround down ("`CONTRACT.queries` is empty
// there, so this reads the definition directly"), which is the same omission from the
// generator's side.
//
// Whitelisted key by key, like every other projection here, and deliberately narrower than
// the plan's own shape: `where` and `sort` stay server-side. The id is the whole answer for
// *reading* rows — `manusDomain.query` resolves the predicate against the plan — and a
// `where` string is server-side expression syntax the client has no business evaluating
// (the same reasoning `queryScope` above states for parsing rather than shipping it).
// `measures` is the half a page *renders* rather than sends, so it is the half that travels.
//
// Absent rather than `[]` when a query declares no measures. The two are different facts —
// "states no figures" and "states figures, and there are none" — and a renderer that
// cannot tell them apart has to guess for both, which is the defect this key exists to end.
const MEASURE_AGGREGATES = new Set(['sum', 'avg', 'count', 'min', 'max']);

function declaredMeasures(query) {
  const measures = (Array.isArray(query?.measures) ? query.measures : [])
    .filter(measure => measure && typeof measure.id === 'string' && measure.id)
    .map(measure => {
      const aggregate = String(measure.aggregate ?? 'sum');
      return {
        id: measure.id,
        label: typeof measure.label === 'string' && measure.label ? measure.label : measure.id,
        // The server's own default, restated rather than left blank: `executeDeclaredQuery`
        // reads `measure.aggregate ?? 'sum'`, so a declaration that names none *is* a sum
        // and the label under the figure has to say the same word the server computed.
        aggregate: MEASURE_AGGREGATES.has(aggregate) ? aggregate : 'sum',
        // No field on a `count`: it is over rows, and carrying an inert column name here
        // would let a tile print "counted <some column>" about arithmetic that ignored it.
        ...(aggregate !== 'count' && typeof measure.field === 'string' && measure.field
          ? { field: measure.field }
          : {}),
      };
    });
  return measures.length > 0 ? { measures } : {};
}

// 这条查询切的是哪几列 —— 列名而已，不是谓词。
//
// `where` 仍留在服务端（上面说过原因），但首页的瓦片要知道一件事：这条查询切的是**状态**
// 还是别的。切状态的查询数的是「现在停在某个状态的行」，按月过滤它没有意义（实测：两条逾期
// 应收全在上个月到期，「逾期款项合计」印「—」）。列名不是表达式，客户端拿它只做一次比较。
function narrowedColumns(query) {
  const where = typeof query?.where === 'string' ? query.where : '';
  const names = [...where.matchAll(/record\.([A-Za-z0-9_]+)/gu)].map(match => match[1]);
  const unique = [...new Set(names)];
  return unique.length > 0 ? { narrows: unique } : {};
}

function declaredQueries(app) {
  return (app?.queries ?? [])
    .filter(query => query && typeof query.id === 'string' && query.id)
    .map(query => ({
      id: query.id,
      label: typeof query.label === 'string' && query.label ? query.label : query.id,
      ...(typeof query.source === 'string' && query.source ? { source: query.source } : {}),
      ...narrowedColumns(query),
      ...declaredMeasures(query),
    }));
}

function literal(value) {
  return JSON.stringify(value ?? null);
}

// A pack declares `from` as a single state; a precomputed bundle normalizes it to a
// list. Both shapes reach this file depending on whether the pack was authored
// during the run, and a transition read from the wrong one silently never matches.
function transitionFrom(transition) {
  const from = transition.from ?? transition.fromState ?? [];
  return (Array.isArray(from) ? from : [from]).filter(Boolean).map(String);
}

// The declared copy per option value, or null when the pack declares none worth
// carrying. Absent rather than an identity map, so a consumer can tell "this pack
// named its states" from "these are ids and the product has to say them itself".
function optionLabels(field) {
  const pairs = (field.options ?? [])
    .filter(option => option && typeof option === 'object' && option.label
      && String(option.label) !== String(option.value))
    .map(option => [String(option.value), String(option.label)]);
  return pairs.length > 0 ? Object.fromEntries(pairs) : null;
}

// The declared polarity per option value, or null when the pack states none.
//
// `options` is flattened to `string[]` on purpose and stays that way -- see the note at
// the `options` row of the field projection, and `FieldContract.options` in
// `business/types.ts` ("Always plain strings"). So the one key the flattening drops that a
// renderer cannot do without travels *beside* it as a parallel map, and every existing
// consumer of `options` reads exactly what it read before.
//
// `category` is what states whether a value is good news, and it is the only source for it:
// measured over the 416 packs it is a **closed four-value domain** -- `active` 1,403,
// `done` 845, `open` 842, `cancelled` 530, 3,620 instances -- so reading it adds no
// vocabulary and grows no case per business term. `status-tone.tsx` maps exactly two of the
// four (`done` -> success, `cancelled` -> danger); `open` and `active` are positions in a
// lifecycle rather than outcomes and stay uncoloured there. Without this key that consumer
// is unreachable: a budget console's 「已超支」 is the fourth declared value, so it took
// `--chart-4`, a green, and the over-budget row rendered the same colour as the completed
// one -- inverted information, not missing information.
//
// Absent rather than an empty object where nothing is declared, the same distinction
// `optionLabels` draws above: `derive` and `prd-payload` author options as bare strings, and
// "this pack stated polarity" has to stay tellable from "these are ids".
function optionCategories(field) {
  const pairs = (field.options ?? [])
    .filter(option => option && typeof option === 'object' && option.value !== undefined
      && typeof option.category === 'string' && option.category.trim() !== '')
    .map(option => [String(option.value), option.category.trim()]);
  return pairs.length > 0 ? Object.fromEntries(pairs) : null;
}

function optionValues(field) {
  return (field.options ?? [])
    .map(option => (typeof option === 'string' ? option : option?.value))
    .filter(Boolean)
    .map(String);
}


function primaryFieldOf(entity) {
  if (entity.primaryField) return entity.primaryField;
  const fields = entity.fields ?? [];
  return (fields.find(field => field.required && field.type === 'text') ?? fields[0])?.name ?? null;
}

// The signature browser QA compares against, computed by the function that compares
// it. Not reimplemented here: it hashes the view's entity, query, type, columns, card
// fields, state field, actions and child topology in a fixed order, and a second
// implementation that drifts by one field fails every route with
// `domain signature does not match the contract`.
//
// It is loaded lazily because `projectContract` is also called from paths that have no
// business touching the QA module, and the import costs 60ms.
let signatureOf = null;
export async function loadDomainSignature() {
  if (signatureOf) return signatureOf;
  const { scripts } = await assetPaths();
  ({ domainSignature: signatureOf } = await import(path.join(scripts, 'browser-qa-collector.mjs')));
  return signatureOf;
}

// Which columns each surface may show, from the module that decides it for both halves
// of the two-way lock. Loaded the same lazy way and for the same reason.
let surfaceProjection = null;
export async function loadSurfaceProjection() {
  if (surfaceProjection) return surfaceProjection;
  const { scripts } = await assetPaths();
  surfaceProjection = await import(path.join(scripts, 'surface-projection.mjs'));
  return surfaceProjection;
}

// The projection this product ships under, and the columns it takes off each surface.
//
// Two sources, merged in one place so `contract.ts` and the gates cannot hold different
// opinions: what an author wrote in `industry/surface-projection.json`, and the narrowing
// every seeded product needs whether or not anyone wrote it down. The authored entry wins
// for a View it names -- a human narrowing further is a product decision -- and the
// computed one fills in every View it does not.
//
// `columnsDropped` is a *subtraction*, not a replacement, because "declared columns" is
// read two different ways on either side of this boundary: upstream a `GalleryView`
// declaring `columns: 3` has no columns at all, while `@/contract` carries its
// `cardFields` under that name. Subtracting what the projection took away leaves the
// gallery exactly as it was, which is also how the gate reads it.
export async function surfaceProjectionFor(appRoot, contract) {
  const {
    SURFACE_PROJECTION_PATH, providerDeadColumnProjection, declaredColumns, projectedColumns,
  } = await loadSurfaceProjection();
  const authored = await readFile(path.join(appRoot, SURFACE_PROJECTION_PATH), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  // One computed source, not two. The second one used to read `forge/unfillable-fields.json`
  // — a *prediction*, made before anything is seeded, that the generator would have no value
  // for a field — and took the column off the surface on the strength of it.
  //
  // Product decision, 2026-09-01: 「列上去，内容为空就为空」. A column nobody has filled stays
  // on the page and renders an empty cell, because that is the honest picture of a fact
  // nobody has written; taking the heading away says instead that the product does not track
  // something its own create form still collects. So the prediction no longer narrows
  // anything, and the two rules that read the same emptiness after seeding moved with it in
  // the same pass: `column no record fills` in forge's `fixture-integrity.mjs` went from
  // `problems` to `notes`, and dajgo-nocode's `narrowEmptyColumns` stopped subtracting
  // `!filled.has(name)`.
  //
  // `providerDeadColumnProjection` stays and is now the only computed narrowing, because it
  // is not the same case: its value is dropped at the door whatever anyone writes, so that
  // column can never fill and a heading over it promises something impossible.
  const computed = providerDeadColumnProjection(contract?.app ?? {});
  const surfaces = {
    ...(computed?.surfaces ?? {}),
    ...(authored?.surfaces ?? {}),
  };
  const projection = Object.keys(surfaces).length > 0 ? { schemaVersion: 1, surfaces } : null;
  const columnsDropped = new Map();
  for (const view of contract?.app?.views ?? []) {
    if (!view?.id || !surfaces[view.id]) continue;
    const kept = new Set(projectedColumns(view, projection));
    const dropped = declaredColumns(view).filter(name => !kept.has(name));
    if (dropped.length > 0) columnsDropped.set(view.id, new Set(dropped));
  }
  return { file: SURFACE_PROJECTION_PATH, projection, columnsDropped };
}

// Fields a create writes for you, so a form has no business asking for them.
//
// Two mechanisms, and both are the runtime's own: `applyCreateGeneratedFields` fills an
// `autonumber`, and `applyCreateWorkflowValues` runs every `record_created` workflow's
// `update_record` step. A pack that derives `slug` and `qrCodeUrl` from `$record.id` on
// creation is using the second, and nothing said so on the client — so the create form
// drew two text boxes whose contents the server overwrites, and an acceptance review
// reported the surface of that as 「新增逝者表单允许手工填写 Slug 和二维码地址，未体现自动
// 生成」.
//
// Read off the workflows rather than the `rules.assignment` mirror of them: the mirror is
// a second spelling of the same fact and the workflows are what actually executes, so
// this cannot drift into promising a generation the server does not perform.
//
// Deliberately not `set_state`: an initial state is a value the operator may still have a
// legitimate say in, and hiding a status field is the opposite of the other complaint on
// the same review.
function createGeneratedFields(app) {
  const byEntity = new Map();
  const mark = (entity, field) => {
    if (!entity || !field) return;
    if (!byEntity.has(entity)) byEntity.set(entity, new Set());
    byEntity.get(entity).add(field);
  };
  for (const entity of app.entities ?? []) {
    for (const field of entity.fields ?? []) {
      if (field.sourceType === 'autonumber') mark(entity.name ?? entity.id, field.name);
    }
  }
  for (const workflow of app.workflows ?? []) {
    if (workflow?.enabled === false) continue;
    const trigger = workflow?.trigger;
    if (trigger?.type !== 'record_created' || !trigger.entity) continue;
    for (const step of workflow.steps ?? []) {
      if (step?.type !== 'update_record' || !step.values || typeof step.values !== 'object') continue;
      for (const field of Object.keys(step.values)) mark(trigger.entity, field);
    }
  }
  return byEntity;
}

// The columns a transition writes or collects, per entity, so a form can stop asking for
// them. A `sideEffects` value written as a template (`{{ $now }}`, `{{ $user.subjectId }}`)
// is the server's to stamp when that edge fires -- a 确认时间, a 撤销时间, the 加油员 who
// pressed 确认 -- and a create form that offers it is a box whose contents the edge
// overwrites. A literal side effect (`priority: "high"`) is a default the operator may
// still legitimately set, so it does not count. `requireFields` is the other half: the
// transition dialog collects 撤销理由 on the way to 已撤销, so it is not a question the
// create form should ask of a record that has not been confirmed yet. Measured on a
// delivered fleet console: the 加油确认 create form offered 确认时间, 撤销时间 and 撤销理由
// on a record whose state was still 待确认.
function transitionOwnedFields(app) {
  const stamped = new Map();
  const collected = new Map();
  // The same rule for a `record_transitioned` workflow's `update_record` step: a template
  // value there (`closedAt: "{{ $now }}"`) is stamped by the server when the edge fires, and
  // the runtime executes it (`runTransitionedRecordWorkflows`). It was the one stamping
  // path this projection did not read, so a create form still drew the box.
  for (const workflow of app.workflows ?? []) {
    if (workflow?.enabled === false) continue;
    const trigger = workflow?.trigger;
    if (trigger?.type !== 'record_transitioned' || typeof trigger.entity !== 'string' || !trigger.entity) continue;
    for (const step of workflow.steps ?? []) {
      if (step?.type !== 'update_record' || !step.values || typeof step.values !== 'object') continue;
      for (const [target, value] of Object.entries(step.values)) {
        if (typeof value !== 'string' || !/\{\{[\s\S]*\}\}/u.test(value)) continue;
        if (!stamped.has(trigger.entity)) stamped.set(trigger.entity, new Set());
        stamped.get(trigger.entity).add(target);
      }
    }
  }
  for (const entity of app.entities ?? []) {
    const entityName = entity.name ?? entity.id;
    for (const field of entity.fields ?? []) {
      for (const transition of field.transitions ?? []) {
        const label = String(transition.label ?? transition.to ?? '');
        for (const [target, value] of Object.entries(transition.sideEffects ?? {})) {
          if (typeof value === 'string' && /\{\{[\s\S]*\}\}/u.test(value)) {
            if (!stamped.has(entityName)) stamped.set(entityName, new Set());
            stamped.get(entityName).add(target);
          }
        }
        for (const target of Array.isArray(transition.requireFields) ? transition.requireFields : []) {
          if (typeof target !== 'string' || !target) continue;
          if (!collected.has(entityName)) collected.set(entityName, new Map());
          const labels = collected.get(entityName);
          if (!labels.has(target)) labels.set(target, []);
          if (label && !labels.get(target).includes(label)) labels.get(target).push(label);
        }
      }
    }
  }
  return { stamped, collected };
}

// The field types `transition-input.tsx`'s dialog can collect. Kept in step with the
// allowlist in `requiredTransitionInputs`; a type missing here stays on the create form.
const TRANSITION_COLLECTABLE_TYPES = new Set(['text', 'longText', 'email', 'url', 'phone', 'number', 'integer',
  'currency', 'percent', 'boolean', 'date', 'datetime', 'select', 'status', 'multiSelect']);

export function projectContract(contract, { domainSignature = null, columnsDropped = null } = {}) {
  const app = contract?.app ?? {};
  const generatedOnCreate = createGeneratedFields(app);
  const transitionOwned = transitionOwnedFields(app);
  const entities = (app.entities ?? []).map(entity => ({
    name: entity.name ?? entity.id,
    label: entity.label ?? entity.name ?? entity.id,
    primaryField: primaryFieldOf(entity),
    ...(entity.primaryFieldRepeats === true ? { primaryFieldRepeats: true } : {}),
    ...(entity.lookup ? { lookup: entity.lookup } : {}),
    // The app, not just the entity. This is the column every surface draws its badge,
    // stepper and command gate from, and the compiled plan is what the server writes
    // through -- so the two have to be resolved by the same judgement. Two columns both
    // carrying transitions and no `entity.stateField` is the shape the entity alone
    // cannot settle: it falls through to declaration order here while `domain-plan.mjs`
    // reads the naming the contract's own `set_state` step carries, and the client drew
    // `zFlow` while the server drove `aFlow`.
    stateField: stateFieldOf(entity, app),
    ...(entity.createAggregate ? { createAggregate: entity.createAggregate } : {}),
    // The source's own word for what this is. A derived pack carries it when the request
    // stated it (§7 of a PRD writes `settings-aggregate` under each heading); a shipped
    // pack may not, and `null` is the honest answer rather than a guessed default.
    kind: ['domain-entity', 'settings-aggregate', 'read-model'].includes(entity.kind)
      ? entity.kind
      : null,
    // Which fields read this record when it is squeezed onto one line, as the pack wrote
    // it on the entity's own `ui`. The fourth projection this allowlist has dropped —
    // `metrics`, `charts` and `summaryFields` are the first three, and the rule stated at
    // `summaryFields` below ("a key nobody adds here is a declaration that reaches
    // `final-app-definition.json` intact and `client/src/contract.ts` not at all") is what
    // this row is.
    //
    // Measured over all 416 packs: **96 instances across 194 entities, and
    // `rg -n compactFields -g '!*.json'` answered 0** — not one reached the client. So a
    // pack that named its compact fields on the entity rather than on each View had them
    // ranked by declared type on every card, agenda row and preview row it drew.
    //
    // Entity-level, so it is read *after* both View keys: a View's `columns` was written
    // for one page and this was written for all of them. See `declaredSummaryFields`.
    ...(Array.isArray(entity.ui?.compactFields)
      && entity.ui.compactFields.some(name => typeof name === 'string' && name)
      ? {
        compactFields: entity.ui.compactFields
          .filter(name => typeof name === 'string' && name),
      }
      : {}),
    fields: (entity.fields ?? []).map(field => ({
      name: field.name,
      ...(generatedOnCreate.get(entity.name ?? entity.id)?.has(field.name)
        ? { generatedOnCreate: true }
        : {}),
      ...(transitionOwned.stamped.get(entity.name ?? entity.id)?.has(field.name)
        ? { stampedByTransition: true }
        : {}),
      // Only the types the transition dialog can actually collect. `requiredTransitionInputs`
      // refuses relation / image / file pickers (they need their own authorized data source),
      // and the create form withholds every `collectedByTransition` column -- so a relation
      // named in `requireFields` had no door at all: absent from the form, refused at the
      // edge with 「此操作需要当前无法编辑的信息」. Measured on an ERP's 运单 → 发出 requiring
      // 承运商: the row could never leave 草稿. Left unmarked, the form offers it and the edge
      // still checks it.
      ...(transitionOwned.collected.get(entity.name ?? entity.id)?.has(field.name)
        && TRANSITION_COLLECTABLE_TYPES.has(String(field.type ?? 'text'))
        ? { collectedByTransition: transitionOwned.collected.get(entity.name ?? entity.id).get(field.name) }
        : {}),
      label: field.label ?? field.name,
      type: field.type ?? 'text',
      ...(field.required ? { required: true } : {}),
      // 这一列的钱是哪一种。产品级的 `currency` 是一个产品一个答案,而一份巴格达实验室的
      // 验收记的正是它解不掉的那一条:「金额虽标注 USD/IQD,却普遍显示沙特里亚尔符号」——
      // 列名分别写着两种货币,而 locale 的地区推出了第三种。见 `record-fields.tsx` 的
      // `fieldCurrency`:列 > 产品 > 地区惯例,三档都是真话。
      ...(typeof field.currency === 'string' && /^[A-Z]{3}$/u.test(field.currency)
        ? { currency: field.currency }
        : {}),
      ...(field.tone === 'danger' ? { tone: 'danger' } : {}),
      ...(field.highlightWhen ? { highlightWhen: field.highlightWhen } : {}),
      ...(field.translation ? { translation: field.translation } : {}),
      ...(field.templateSource ? { templateSource: field.templateSource } : {}),
      // Who fills this in, when it is not whoever creates the record.
      //
      // `generatedOnCreate` above covers the field the *server* writes. This is the other
      // half and there was no way to say it: a field somebody else fills in later, during
      // review. A delivered fitness console put 教练评语 and 教练反馈 on the form a client
      // submits a training video with -- 「客户上传表单暴露"教练评语""教练反馈"等字段，权限
      // 模型错误」 -- and nothing in the contract could have told the renderer otherwise,
      // because per-field write authority does not exist here and a `longText` a reviewer
      // fills is structurally identical to one the submitter fills.
      //
      // Declarative rather than inferred, and deliberately so: `question` and
      // `coachFeedback` on that entity are the same shape, the same type and the same
      // optionality, so any rule that dropped one would drop the other. The role id is
      // carried rather than a bare boolean because the detail surface can name it, and
      // because a reader of the contract should be able to see *who* without opening the
      // roles.
      // The server computes this one, on every save.
      //
      // `generatedOnCreate` above is the create-time half and it is inferred from the
      // workflows that stamp it; this is the half no workflow states, because the value is
      // recomputed by the product's own rules whenever the record is written -- a 合计, a
      // 人均, a 环比. There is nothing to infer it from: 总花费 and 饮料总价 are the same
      // type, the same optionality and the same shape, and any rule that dropped the first
      // would drop the second. So it is declared, exactly as `filledBy` beside it is.
      //
      // A delivered cost console shipped an edit dialog of nineteen fields in which 人均
      // 月花费, 总花费 and 环比变化 were all typed into by hand and all overwritten on
      // save. The acceptance review scored 错误预防 1/4 over it -- 「允许手动修改19个计算
      // 及汇总字段」 -- and the contract had no way to say otherwise.
      //
      // Separate from the field's `type` on purpose. Typing such a column `formula` would
      // have reached the existing `SERVER_OWNED_TYPES` drop, and would have cost the
      // currency formatting, the numeric alignment and the list column that make 总花费
      // readable at all. What the value *is* and who *writes* it are two facts.
      //
      // 声明了 `rollup` 或 `formula` 的列**就是**服务端算出来的,不必再等载荷补一句
      // `derived: true`。少了这一句,那一列会出现在新增和编辑表单里:读的人填一个数,保存
      // 成功,下一次读回来是服务端算的那个 —— 一个改得动、改了又不算数的格子,比一个只读的
      // 格子坏得多。两个键都读,因为它们是同一族里的两个:一个把子行加起来,一个把这条记录
      // 自己的列算到一起。
      ...(field.derived === true || field.rollup || field.formula || field.trackVisits || field.valueTemplate ? { derived: true } : {}),
      // The expression itself travels too, so the form can preview the column live while
      // the operator types (`formula-preview.ts`); it names only this record's own columns,
      // which the same client already holds. A rollup does not travel: it needs other rows.
      ...((typeof field.formula === 'string' && field.formula.trim() !== '') || (field.formula && typeof field.formula === 'object')
        ? { formula: field.formula }
        : {}),
      // Conditional required, in the same formula language (1 = required), so the form can
      // mark the control required as the operator fills the fields the condition reads.
      ...(typeof field.requiredWhen === 'string' && field.requiredWhen.trim() !== ''
        ? { requiredWhen: field.requiredWhen.trim() }
        : {}),
      ...(field.trackVisits === true && ['number', 'integer'].includes(field.type) ? { trackVisits: true } : {}),
      ...(batchUploadOf(field) ? { batchUpload: batchUploadOf(field) } : {}),
      ...(field.type === 'image' && ['contain', 'cover'].includes(field.imageFit) ? { imageFit: field.imageFit } : {}),
      ...(typeof field.filledBy === 'string' && field.filledBy.trim() !== ''
        ? { filledBy: field.filledBy.trim() }
        : {}),
      ...(field.relationEntity ? { relationEntity: field.relationEntity } : {}),
      // The options a picker offers for this relation: a declared query over the target entity
      // (open slots, active customers, products on sale) instead of every row it has.
      ...(field.relationEntity && typeof field.relationQuery === 'string' && field.relationQuery !== ''
        && (app.queries ?? []).some(query => query?.id === field.relationQuery)
        ? { relationQuery: field.relationQuery } : {}),
      // A numeric bound the pack states, carried rather than dropped.
      //
      // This is an allowlist, so a key absent from it does not reach `contract.ts` and no
      // consumer downstream can ask about it. `min`/`max` were absent, and two things
      // depended on them without any way to know they had been stated: the create form
      // rendered an unbounded number input, and the fixture generator drew every currency
      // column from one 1200-19200 band. An acceptance review of a delivered barbershop read
      // the second one off the page — 「预约价格达到 R$2,830-9,380，与服务价格 R$45-65 明显
      // 矛盾」 — while `final-app-definition.json` had carried `min: 45, max: 65` all along.
      //
      // Finite-checked rather than truthy-checked: `min: 0` is a bound and `0` is falsy.
      ...(Number.isFinite(field.validation?.min ?? field.min) ? { min: field.validation?.min ?? field.min } : {}),
      ...(Number.isFinite(field.validation?.max ?? field.max) ? { max: field.validation?.max ?? field.max } : {}),
      ...(field.options ? { options: optionValues(field) } : {}),
      // The copy for each option, when the pack declares any.
      //
      // `options` is flattened to values on purpose -- a `string | {value}` union
      // makes every consumer narrow -- but flattening threw the labels away entirely,
      // and 1,280 of 3,944 declared options carry one. So a Chinese product rendered
      // `Draft`, `Closed` and `active` in its badges off the id, because the id was
      // all that reached it. Measured across the catalog: 3,718 option values are
      // latin identifiers with no localized label at all, 3,317 of them in packs whose
      // entities are named in Chinese.
      ...(optionLabels(field) ? { optionLabels: optionLabels(field) } : {}),
      // The polarity for each option, when the pack declares it. The second key the
      // flattening above drops, carried the same parallel way and for the same reason --
      // see `optionCategories`. This is the whole transport for semantic colour: the
      // consumer (`statusAppearance`'s fourth parameter, already written) reads nothing
      // else, and reads nothing at all until this row exists.
      ...(optionCategories(field) ? { optionCategories: optionCategories(field) } : {}),
    })),
  }));

  // Derived from the fields rather than read from `app.stateMachines`: that key is
  // present and empty on the packs checked, while the transitions themselves live on
  // the status field. Reading the empty one produces a product with no lifecycle and
  // no error -- the exact failure the authoring contract calls "a different, wrong
  // application".
  const stateMachines = (app.entities ?? []).flatMap(entity => (entity.fields ?? [])
    .filter(field => STATE_FIELD_TYPES.has(field.type) || (field.transitions ?? []).length > 0)
    .map(field => ({
      entity: entity.name ?? entity.id,
      field: field.name,
      fieldLabel: field.label ?? field.name,
      lifecycle: (field.transitions ?? []).length > 0,
      states: optionValues(field),
      transitions: (field.transitions ?? []).map(transition => ({
        ...(Array.isArray(transition.requireFields) ? { requireFields: transition.requireFields } : {}),
        // Carried for the same reason `requireFields` is: the draw has to agree with the
        // press. `evaluateTransitionConstraints` refuses an edge whose `allowedRoles` does
        // not name the actor, and the client had no way to know that -- so every role was
        // offered every edge and learned the answer from a 403. Measured on a delivered
        // incident console: the 指定员工 workbench drew three security-only edges, and
        // pressing one answered 「لا يسمح دورك بتنفيذ هذه العملية」. The server was right
        // both times; the page was wrong before the press.
        ...(Array.isArray(transition.allowedRoles) && transition.allowedRoles.length > 0
          ? { allowedRoles: transition.allowedRoles.map(String) } : {}),
        ...(transition.reauth?.kind === 'password' ? { reauth: { kind: 'password' } } : {}),
        from: transitionFrom(transition),
        to: String(transition.to),
        ...(transition.receipt && typeof transition.receipt.title === "string"
          && Array.isArray(transition.receipt.fields)
          ? { receipt: transition.receipt } : {}),
        // Carried so the client can decide a grant the way the endpoint does. The server
        // matches a role's `transitions` list against `id`, `label`, `action` and `to`;
        // projecting `to` alone left a warehouse pack granting `reserve-location` reading
        // as ungranted on the client while the endpoint allowed it, and the lifecycle
        // rendered as buttons nobody was allowed to press.
        ...(typeof transition.id === 'string' && transition.id ? { id: transition.id } : {}),
        ...(typeof transition.action === 'string' && transition.action
          ? { action: transition.action }
          : {}),
        // A pack that declares no label leaves only the state id, and `won` is a
        // machine identifier -- an app shipped a button reading `转为won` because this
        // fallback was handed over as if it were copy. It stays, because a button with
        // no text at all is worse, but it is marked so the author knows to write the
        // copy and `forge extend` can carry it.
        label: transition.label ?? String(transition.to),
        ...(transition.label ? {} : { labelIsStateId: true }),
        ...(transition.terminalType ? { terminal: true } : {}),
      })),
    })));

  const roleDefinitions = app.roles?.roles ?? app.roles ?? {};
  // The role an actor has before anything says otherwise. Carried so the client can
  // name the active role on the first paint instead of after the actor query lands.
  const defaultRole = app.roles?.defaultRole ?? Object.keys(roleDefinitions)[0] ?? null;
  // Resolved grants, not the role's own line of the table.
  //
  // This used to read `definition.entities` and nothing else, which drops the two ways
  // a contract says "and everything else too": `access: '*'` and `inherits`. The client
  // is not the only thing that reads this rule -- browser QA derives the navigation it
  // expects per role with `navigationViewIdsForRole`, which resolves both -- so the two
  // agreed only for the roles that happened to spell every grant out. A role inheriting
  // from another compiled to its own handful of entities, `ViewNav` rendered that, and
  // QA failed it as `role-navigation-mismatch` against the inherited set. A role holding
  // `access: '*'` compiled to `{}`, which `ViewNav` reads as unrestricted -- right by
  // accident, and it is why the wildcard case never showed up as a failure.
  //
  // The consequence a reader sees is the one reported from a delivered app: seven roles,
  // fifty-six pages, and the navigation identical for every one of them. Resolving here
  // makes `entityPermissions` the complete grant map for the role, so `ViewNav`'s
  // one-line rule is correct against it and two roles that really are the same are
  // visibly the same -- which `duplicateRoleProjections` already reports.
  const entityNames = entities.map(entity => entity.name).filter(Boolean);
  const parentsOf = definition => (Array.isArray(definition?.inherits)
    ? definition.inherits
    : definition?.inherits ? [definition.inherits] : []).map(String);
  // Same shape as the QA collector's: a cycle is a false rather than a hang.
  const grantsFor = (roleId, entity, operation, visiting = new Set()) => {
    if (visiting.has(roleId)) return false;
    const definition = roleDefinitions[roleId];
    if (!definition) return false;
    if (definition.access === '*' || definition.access === true) return true;
    // A grant is `true`, `false`, or a record-scope expression. An expression means
    // "sometimes", and the server is the only place that can evaluate it -- reported
    // here as `true` so the surface offers the command and the server refuses it,
    // never the other way round.
    if (definition.entities?.[entity]?.[operation]) return true;
    const next = new Set(visiting).add(roleId);
    return parentsOf(definition).some(parent => grantsFor(parent, entity, operation, next));
  };
  const roles = Object.entries(roleDefinitions).map(([id, definition]) => {
    // Which entities this role can name at all, resolved the same way. A wildcard or an
    // inherited grant reaches every entity in the contract; an explicit table reaches
    // the ones it lists, plus whatever its parents list.
    const reachable = definition?.access === '*' || definition?.access === true
      ? entityNames
      : entityNames.filter(entity =>
        ['read', 'create', 'update', 'delete'].some(operation => grantsFor(id, entity, operation)));
    return {
      id,
      label: definition?.label ?? id,
      entityPermissions: Object.fromEntries(
        reachable.map(entity => [
          entity,
          Object.fromEntries(
            ['read', 'create', 'update', 'delete']
              .map(operation => [operation, grantsFor(id, entity, operation)]),
          ),
        ]),
      ),
    };
  });

  // The product's language, decided before the Views are named: a title is contract
  // data, so a page rewritten in Chinese still carries the English name into the
  // navigation, the stub comment and the brief.
  const locale = contract?.generationLocale?.locale ?? app.locale ?? null;
  // The currency this product's money is in, when the domain says so.
  //
  // `formatFieldValue` hardcoded `'CNY'` and had no fact to read instead: a `pt-BR` or
  // `en-US` product rendered every `currency` field as `¥`. 21 of the 416 packs declare a
  // currency and it was dropped here, so even the ones that said so were ignored.
  //
  // No locale-to-currency inference beyond the region convention below, and none at all
  // when a domain declares its own: measured on a real lab console, `locale: zh-CN` with
  // every amount in USD — the region default would have been wrong there in exactly the
  // way the hardcoded default was. A declaration outranks a convention.
  const currency = typeof app.currency === 'string' && /^[A-Za-z]{3}$/u.test(app.currency)
    ? app.currency.toUpperCase()
    : null;

  // The pack's capability showcases, dropped before anything downstream sees them.
  //
  // `--enterprise--` is the pack generator's own name for a page about a *capability*
  // -- the import wizard, the bulk editor, the global search -- attached to whichever
  // entity was handy. Measured across the 416 shipped projections: 214 packs carry
  // them, 2121 Views in total, and of those **0 are navigated by the pack that ships
  // them and 0 declare an action**. They are read-only pages the pack itself gives no
  // way to reach, over an entity chosen by convenience.
  //
  // They were not free. A recorded restaurant run got 10 of its 31 Views this way,
  // every one `{MenuItem}` -- including `Booking grid` and `Shift planner`, which have
  // nothing to do with a dish. Each arrived as a stub carrying `data-forge-placeholder`,
  // and `verify` blocks while any placeholder is left, so 32% of that run's authoring
  // was pages nobody asked for and nobody could open. They also carry English titles
  // into a Chinese product, because their names come from the archetype rather than
  // from the industry.
  //
  // `restore-prompt-scope` and `anchor-prompt-scope` already refuse to bring one back,
  // quoting the pruner's own doc: capability showcases are among the extras pruning
  // exists to remove. This is that predicate used to remove them rather than only to
  // refuse them.
  //
  // A showcase the pack does navigate is kept. That is the one way a pack can say a
  // surface is part of its product, and across the 416 projections it never does -- but
  // a rule that reads the evidence beats one that assumes it.
  //
  // Which is why the evidence has to be the *pack's* navigation and not whatever
  // `app.navigation` holds by the time this runs. It is not the same list. Pruning
  // rebuilds it: `prompt-scope-pruning` keeps the entries whose View survived and then
  // appends one for every retained View that has none, so that nothing it kept is
  // unreachable. On the restaurant pack that turns 13 authored entries into 25 -- one
  // per View -- and every capability showcase becomes "navigated" on the way through.
  //
  // The first version of this filter read that list, so `spared` was every View, nothing
  // was ever dropped, and a measured scaffold reported `droppedShowcases: []` with all
  // ten showcase pages on disk. The user opened the product on 导入向导 mapping
  // `dish_name`, `food_cost` and `guest_rating` -- three names this contract does not
  // contain -- and the drop that was supposed to prevent it had been inert since it was
  // written. Direct unit calls against the pack passed, because the pack is the one input
  // where the two lists agree.
  //
  // So navigation counts as evidence only while it is selective. A list naming every View
  // distinguishes nothing and cannot be a statement about any one of them; a list naming
  // some is a pack choosing, and a showcase in it is kept.
  //
  // A requirement naming one is not checked, because forge cannot produce that key:
  // `anchor-prompt-scope` picks anchors through `pickRestorableView`, and
  // `isRestorableSurface` excludes `--enterprise--` outright. Anchoring by entity would
  // have dragged them in, which is the measurement that predicate exists for.
  const navigated = new Set((app.navigation ?? [])
    .map(entry => entry.view ?? entry.viewId)
    .filter(Boolean));
  const spared = navigated.size < (app.views ?? []).length ? navigated : new Set();
  const shipped = (app.views ?? []).filter(view =>
    !String(view.id ?? '').includes('--enterprise--') || spared.has(view.id));
  const droppedShowcases = (app.views ?? [])
    .filter(view => !shipped.includes(view))
    .map(view => view.id);

  // `/${view.id}` unless the View declared its own `route`, which is the request's route
  // tree surviving into the product rather than being flattened into one slug per page.
  // `viewRoutePaths` says why it refused any it refused; `derive` prints those, and here
  // the fallback is the id-path this always used.
  const { paths: routePaths } = viewRoutePaths(shipped);
  // And which column the keyed half of a Detail route addresses a record by, where the View
  // says. Refusals are reported by `derive`, at the one moment the author still holds the
  // payload that wrote it; a View that declares nothing gets no key here and the renderer
  // emits today's `:record`, byte for byte.
  const { params: routeParams } = viewRouteParams(shipped, app.entities ?? []);
  const activityViewTypes = new Set([
    'ActivityTimelineView', 'ActivityLogView', 'AuditTrailView', 'AuditLogView',
  ]);
  const views = shipped.map(view => ({
    id: view.id,
    path: routePaths.get(view.id) ?? `/${view.id}`,
    // The record column this surface's own address names. Optional rather than
    // `null`-defaulted, for `colorField`'s reason: the no-declaration path is the one every
    // product already takes, and a `null` would be a second spelling of "absent".
    ...(routeParams.has(view.id) ? { routeParam: routeParams.get(view.id) } : {}),
    title: view.title ?? view.id,
    archetype: view.type ?? null,
    // Activity is a capability, not a word hidden in a title. Compile the explicit flag
    // from either an authored declaration or one of the contract's activity archetypes;
    // the runtime then reads only this bit and never guesses from localized copy.
    ...(view.activity === true || activityViewTypes.has(view.type) ? { activity: true } : {}),
    ...(view.map && typeof view.map === 'object' ? { map: {
      geometryField: typeof view.map.geometryField === 'string' ? view.map.geometryField : '',
      ...Object.fromEntries(['labelField','categoryField','statusField','groupField','styleUrl'].filter(key => typeof view.map[key] === 'string').map(key => [key, view.map[key]])),
      ...(Number.isInteger(view.map.clusterThreshold) && view.map.clusterThreshold >= 0 ? {clusterThreshold:view.map.clusterThreshold} : {}),
      // One more entity's shapes on the same map — a boundary, a district, a delivery zone —
      // drawn as outlines under the records. Points of the overlay entity are not drawn.
      ...(view.map.overlay && typeof view.map.overlay === 'object' && typeof view.map.overlay.entity === 'string' && typeof view.map.overlay.geometryField === 'string'
        ? { overlay: { entity: view.map.overlay.entity, geometryField: view.map.overlay.geometryField,
          ...(typeof view.map.overlay.labelField === 'string' ? { labelField: view.map.overlay.labelField } : {}),
          ...(/^#[0-9a-f]{6}$/i.test(view.map.overlay.color) ? { color: view.map.overlay.color } : {}) } } : {}),
      ...Object.fromEntries(['categories','statuses'].filter(key => Array.isArray(view.map[key])).map(key => [key, view.map[key].filter(rule => rule && typeof rule.value === 'string' && /^#[0-9a-f]{6}$/i.test(rule.color)).map(rule => ({value:rule.value,color:rule.color,...(['circle','square','triangle'].includes(rule.shape)?{shape:rule.shape}:{})}))])),
    }} : {}),
    ...(Array.isArray(view.filterFields) ? { filterFields: view.filterFields.filter(field => typeof field === 'string') } : {}),
    ...(Number.isInteger(view.pageSize) && view.pageSize > 0 ? { pageSize: view.pageSize } : {}),
    // 实时刷新:秒数,下限 3 —— 再快就是把一台开发服务器当消息总线用。这份投影是白名单,
    // 不写在这里的键在契约里一个字都没有(实测过一次:payload 有、契约没有、页面照旧不刷新)。
    ...(Number.isInteger(view.refreshSeconds) && view.refreshSeconds >= 3 ? { refreshSeconds: view.refreshSeconds } : {}),
    ...(view.inbox && typeof view.inbox === 'object'
      && ['readField','dateField','targetField','targetView'].every(key=>typeof view.inbox[key]==='string')
      && ['titleFields','bodyFields'].every(key=>view.inbox[key] && typeof view.inbox[key]==='object'
        && Object.values(view.inbox[key]).every(value=>typeof value==='string'))
      ? { inbox: { titleFields:view.inbox.titleFields, bodyFields:view.inbox.bodyFields,
        readField:view.inbox.readField,dateField:view.inbox.dateField,
        targetField:view.inbox.targetField,targetView:view.inbox.targetView } } : {}),
    // The summary figures this surface is *for*, as the pack declared them.
    //
    // A Dashboard's `metrics` are `{label, entity, field?, aggregate}` — 「累计访问量 =
    // sum(MemorialDeceased.visitCount)」, 「纪念照片 = count(MemorialPhoto)」 — and none of
    // them reached the client. The View kept only its own `entity`, so a dashboard whose
    // pack had authored six figures across five entities rendered whatever the generic
    // summary could invent from one, and an acceptance review reported it as 「管理仪表盘
    // 只有逝者相关统计…还出现疑似异常的『60』」. The 60 was `sum(visitCount)` over the three
    // seeded records: the number the pack asked for, drawn with its label thrown away.
    //
    // Measured across the catalogue: 88 of 416 packs declare metrics, 220 in total, and
    // **all 88** put at least one of them on an entity other than the View's own — so the
    // single-entity reading was never enough for any pack that declares them at all.
    // Aggregates in use are `count` (209), `sum` (7) and `average` (4).
    ...(Array.isArray(view.metrics) && view.metrics.length > 0
      ? {
        metrics: view.metrics
          .filter(metric => metric && typeof metric.entity === 'string' && metric.entity)
          .map(metric => ({
            label: typeof metric.label === 'string' && metric.label ? metric.label : metric.entity,
            entity: metric.entity,
            // Absent and unrecognized are two different declarations and used to get one
            // answer. A metric that names no aggregate *is* a count -- that is the documented
            // default and 209 of the 220 in the catalogue rely on it. A metric that names one
            // this tile cannot compute is an authoring error, and answering `count` for it
            // printed 「计数」 over `records.length` beside a heading that said something else.
            // Same repair as `declaredMetricMeasure` above, for the same reason: a fallback
            // that cannot tell silence from a typo has to lie about one of them.
            aggregate: metricAggregate(metric, view),
            // Only `sum` and `average` read a field; `count` never does, and carrying one
            // for it would invite a renderer to divide by a column that means nothing.
            //
            // Read off the resolved aggregate rather than the raw key: an absent aggregate is
            // a count, and testing `metric.aggregate !== 'count'` let `undefined` through, so
            // a metric that declared only a field shipped as a count *carrying* that field.
            ...(typeof metric.field === 'string' && metric.field
              && metricAggregate(metric, view) !== 'count'
              ? { field: metric.field }
              : {}),
            // The rows this figure is over, when it is not every row of the entity.
            //
            // A metric could name an entity and an aggregate and nothing else, so a tile
            // headed 「待付供应商项」 counted every supplier item there was. A delivered lab
            // console declared exactly that beside an `open-payables` query it had already
            // written for the list page: the tile printed 12 against 3 actually open, and
            // the acceptance review filed 「工作台核心数字错误」 -- the wrong number under
            // the right heading, which is the same trap the paragraph above records for a
            // metric with no label at all.
            //
            // Same mechanism as a View's own `query`: an id into `queries`, resolved by the
            // server, so the filter is written once and cannot drift from the list beside
            // it. `queryLabel` rides along because the tile has to *say* it is filtered --
            // 「结果数」 over a filtered set and over all rows are two different figures and
            // a reader cannot tell them apart from the number.
            //
            // Resolved against `app.queries` here rather than trusted from the metric: the
            // label belongs to the query, so a pack that renames one renames every tile
            // reading it, and an id naming no declared query is dropped rather than
            // shipped. A tile pointed at a query that is not there fetches nothing and
            // prints `0` under a heading somebody wrote -- which is the same wrong-number
            // failure this key exists to fix, arriving the other way round. `derive`
            // reports the drop; see `metric-query-undeclared`.
            ...declaredMetricQuery(app, metric),
          })),
      }
      : {}),
    // The axes a chart states for itself, and the second half of the same trap `metrics`
    // above records. This projection is an allowlist -- every key is rebuilt by hand -- so
    // a key nobody adds here is a declaration that reaches `final-app-definition.json`
    // intact and `client/src/contract.ts` not at all.
    //
    // Two things read it and both were blind. `ChartView` draws whatever it can guess when
    // the View does not say, so a declared 「按月份看人均月花费」 came out as a chart of
    // something else; and `canonicalKindFor` asks `supportsKind` whether a Chart has
    // anything to group by, which for an entity whose 月份 column is honestly `text` is
    // "no" -- so the View degraded to `List` and the trend the request named by name
    // shipped as a table. Found by running the pipeline: the payload declared
    // `type: "Chart"`, the app definition carried it, and `view-registry.ts` said `List`.
    ...(['all', 'month'].includes(view.timeScope) ? { timeScope: view.timeScope } : {}),
    // 首页上只做快捷录入、不进面板的实体。一份律所请求：主面板不许出现任何财务数据，却要有
    // 一个「快速财务输入」按钮弹出表单——把财务实体写进 `entities` 会连瓦片和队列一起画出来。
    // 名字只认本载荷声明的实体；授权仍由角色的 create 决定，这个键只说「这一页有这个入口」。
    ...(Array.isArray(view.quickCreate) ? {
      quickCreate: view.quickCreate.filter(name => typeof name === 'string' && entityNames.includes(name)),
    } : {}),
    ...(Array.isArray(view.shareTargets) ? {
      shareTargets: view.shareTargets.filter(target => ['whatsapp', 'facebook', 'copy'].includes(target)),
    } : {}),
    ...(view.landing && (app.entities ?? []).some(entity => entity.name === view.landing.entity) ? {
      landing: {
        entity: view.landing.entity,
        ...(typeof view.landing.browseView === 'string' ? { browseView: view.landing.browseView } : {}),
        ...(typeof view.landing.ctaLabel === 'string' ? { ctaLabel: view.landing.ctaLabel } : {}),
        ...(Array.isArray(view.landing.collections) ? { collections: view.landing.collections
          .filter(section => section && typeof section.id === 'string' && typeof section.title === 'string'
            && (app.entities ?? []).some(entity => entity.name === section.entity))
          .map(section => ({ id: section.id, entity: section.entity, title: section.title,
            ...(typeof section.sortField === 'string' ? { sortField: section.sortField } : {}),
            ...(['asc','desc'].includes(section.direction) ? { direction: section.direction } : {}),
            ...(typeof section.anniversaryField === 'string' ? { anniversaryField: section.anniversaryField } : {}),
            ...(Number.isFinite(section.limit) ? { limit: Math.max(1, Math.min(section.limit, 50)) } : {}),
          })) } : {}),
      },
    } : {}),
    ...(Array.isArray(view.charts) && view.charts.length > 0
      ? {
        charts: view.charts
          .filter(chart => chart && typeof chart === 'object')
          .map(chart => ({
            ...(typeof chart.id === 'string' && chart.id ? { id: chart.id } : {}),
            ...(typeof chart.chartType === 'string' && chart.chartType
              ? { chartType: chart.chartType } : {}),
            ...(typeof chart.title === 'string' && chart.title ? { title: chart.title } : {}),
            ...(typeof chart.entity === 'string' && chart.entity ? { entity: chart.entity } : {}),
            ...(typeof chart.xField === 'string' && chart.xField ? { xField: chart.xField } : {}),
            ...(typeof chart.yField === 'string' && chart.yField ? { yField: chart.yField } : {}),
            aggregate: ['count', 'sum', 'average'].includes(chart.aggregate)
              ? chart.aggregate
              : 'sum',
          })),
      }
      : {}),
    // The exact field projection, and it is exact: for an `EntityList` the browser
    // pass fails a column it did not expect as loudly as one that is missing
    // (`has unexpected visible fields:...`). Carried into `@/contract` because the
    // author cannot satisfy a list they cannot see -- it lived only in
    // `final-app-definition.json`, which the brief says not to read.
    // `columns` is overloaded in the contract and the two meanings are not
    // compatible: on an `EntityList` it is a list of field names, on a `GalleryView`
    // it is a grid column *count* -- `pest-gallery` declares `columns: 3`. Spreading
    // that threw `(view.columns ?? []) is not iterable` and took `scaffold` down on
    // the main path. Coerced by shape rather than by view type, because the type is
    // the pack's reading and the shape is what is actually there.
    //
    // Minus what `industry/surface-projection.json` takes off this surface. The
    // narrowing has to land here and not only in the file: `@/contract` is what the
    // renderer draws from, so a column left in it is a column the page shows and the
    // browser pass then fails as unexpected.
    columns: [
      ...(Array.isArray(view.columns) ? view.columns : []),
      ...(Array.isArray(view.cardFields) ? view.cardFields : []),
    ].filter(item => typeof item === 'string' && !columnsDropped?.get(view.id)?.has(item)),
    // A consumer page's own editorial content, as its pack wrote it.
    //
    // `PageSection` is 158 Views in the catalogue, **every one of them ToC and 157 of
    // them named by their pack's own navigation**, and each carries a `sections` list:
    // 130 heroes, 120 feature bands, 68 galleries, 65 calls to action, 52 lead forms, 38
    // pricing tables, 34 stat rows, 28 timelines, 22 testimonial blocks. That is the body
    // copy of a landing page, written by somebody, reaching `final-app-definition.json`
    // and stopping there — the same allowlist story as `summaryFields` above.
    //
    // It matters more here than the count suggests. `toc-landing-view.tsx` records that
    // **157 of 164** ToC landing Views render *zero* content sections, because its body
    // is built from entities and 141 of those packs declare exactly one. The page was
    // thin for want of content, and the content was in this key the whole time.
    //
    // Projected as copy, never as behaviour. An `actions` entry keeps its `label` and
    // nothing else: the pack states what a button should say, not what it does, and a
    // button wired to a label is the inert control the whole flow exists to refuse. The
    // landing page's real call to action is resolved from the consumer role's grants —
    // see `primaryEntity` in `landing-plan.ts` — and this only ever renames it.
    ...(Array.isArray(view.sections) && view.sections.length > 0
      ? {
        sections: view.sections
          .filter(section => section && typeof section === 'object')
          .map(section => ({
            ...(typeof section.id === 'string' && section.id ? { id: section.id } : {}),
            kind: typeof section.type === 'string' ? section.type : null,
            ...(typeof section.title === 'string' && section.title ? { title: section.title } : {}),
            ...(typeof section.subtitle === 'string' && section.subtitle
              ? { subtitle: section.subtitle } : {}),
            ...(typeof section.style === 'string' && section.style ? { style: section.style } : {}),
            ...(Array.isArray(section.items) && section.items.length > 0
              ? {
                items: section.items
                  .filter(item => item && typeof item === 'object')
                  .map(item => ({
                    ...(typeof item.title === 'string' && item.title ? { title: item.title } : {}),
                    ...(typeof item.description === 'string' && item.description
                      ? { description: item.description } : {}),
                    ...(typeof item.badge === 'string' && item.badge ? { badge: item.badge } : {}),
                  }))
                  .filter(item => item.title || item.description),
              }
              : {}),
            ...(Array.isArray(section.actions) && section.actions.length > 0
              ? {
                actionLabels: section.actions
                  .map(action => (typeof action === 'string' ? action : action?.label))
                  .filter(label => typeof label === 'string' && label),
              }
              : {}),
          }))
          .filter(section => section.kind || section.title || (section.items?.length ?? 0) > 0),
      }
      : {}),
    // The fields a *summary* surface draws, as the pack declared them — and the third
    // time this allowlist has dropped a projection somebody wrote. `metrics` and
    // `charts` above are the first two, and the rule stated there ("a key nobody adds
    // here is a declaration that reaches `final-app-definition.json` intact and
    // `client/src/contract.ts` not at all") is what this row is.
    //
    // Measured over all 416 packs: **2,936 Views across 218 packs declare
    // `summaryFields`, 9,988 field names in total, and not one of them reached the
    // client.** The renderer therefore ranked its own three fields by declared type
    // (`summaryFieldsFor`) on every board card, calendar agenda row, card-grid summary
    // and dashboard preview row in the corpus — a guess standing in for a decision the
    // pack had already made.
    //
    // Kept separate from `columns` rather than merged into it the way `cardFields` is,
    // because the two are disjoint by construction — of 4,263 Views declaring either,
    // **0 declare both** — and because `columns` carries the browser pass's
    // `exactFieldProjection` contract for an `EntityList`. Merging would put 2,936 Views
    // under a per-column QA judgement written for a different key. `field-render.tsx`
    // reads this one where it currently guesses.
    ...(Array.isArray(view.summaryFields) && view.summaryFields.length > 0
      ? {
        summaryFields: view.summaryFields
          .filter(name => typeof name === 'string' && name
            && !columnsDropped?.get(view.id)?.has(name)),
      }
      : {}),
    // What `ViewRoot` puts on `data-domain-signature`. QA reads it off the View root
    // and refuses a route without one; nothing in the shell attached it, so every
    // authored page failed `has no domain result signature` however well it rendered.
    ...(domainSignature ? { domainSignature: domainSignature(view) } : {}),
    // The declared query this surface is scoped to, by id. Without it two Views over
    // the same entity are the same View: measured on a real console, `office-doc-library`,
    // `marketing-plan-library` and `marketing-sms-library` reached `@/contract`
    // identical in every field — same entity, same columns, same actions, same
    // archetype — because the only thing separating them upstream was
    // `query: "office-docs" | "marketing-plans" | "marketing-sms"`, and that was dropped
    // here. Three navigation entries promising three libraries all listed every
    // KnowledgeAsset. Browser QA reported it as `rendered the same domain result as`,
    // which is the symptom; showing records the surface never claimed is the defect.
    //
    // The id, not the definition: `manusDomain.query` resolves it server-side against
    // the plan's own `queries`, so the client needs the handle and nothing else.
    ...(typeof view.query === 'string' && view.query ? { query: view.query } : {}),
    // The query's own predicate, as `{field, value}`, beside the id.
    //
    // The id alone is the whole answer for *reading* — `manusDomain.query` resolves it
    // server-side — and that is what the comment above says. It is not the whole answer
    // for *writing*. Measured with a browser on a real console: creating a record from
    // 「办公文档库」 (a View scoped to `record.kind == '办公文档'`) with only the title
    // filled in produces a record whose `kind` is something else, so it correctly does
    // not belong to the query the page is scoped to, and the page it was created from
    // still shows the old rows. Browser QA reports `create-result-not-visible`; a person
    // reports that the product lost their record.
    //
    // A surface scoped to a predicate should create records that satisfy it. The client
    // cannot do that with a handle it can only pass back to the server, so the predicate
    // travels too — parsed rather than shipped whole, because a `where` string is
    // server-side expression syntax and the client has no business evaluating it.
    ...(view.config?.responsiveTable === 'scroll' ? { responsiveTable: 'scroll' } : {}),
    ...queryScope(app, view.query),
    entities: [...new Set([
      view.entity,
      ...(view.entities ?? []),
      ...(view.children ?? []).map(child => child?.inline?.entity),
    ].filter(Boolean))],
    actions: (view.actions ?? [])
      .map(action => (typeof action === 'string' ? action : action?.id))
      .filter(Boolean),
    // A surface that reads records something else maintains. Carried because the empty
    // `actions` above cannot say it: `view-actions.mjs` reads an empty list as "not
    // decided" and fills it in, and the renderer needs to take the *state moves* off the
    // page too — those are granted per role, not per surface, so nothing in `actions`
    // describes them. `ReadOnlySurfaceProvider` in the generated app is the reader.
    ...(view.readOnly === true ? { readOnly: true } : {}),
    // `schedule` 逐键重建，和它上面的 `map` / `inbox` 一样 —— 它曾经是这一段里唯一整块
    // 透传的复合键。
    //
    // 代价：payload 里一个 `schedule` 上的拼错键会被原样抄进 `contract.ts`，而
    // `ScheduleContract` 没声明它，于是**生成出来的 app 自己编译不过**。实测（销售管理
    // 系统，CalendarView 上写了 `schedule: { dateField, titleField }`）：
    // `client/src/contract.ts(679,9): error TS2353: Object literal may only specify known
    // properties, and '"titleField"' does not exist in type 'ScheduleContract'`。
    // `verify` 把它记成 warn（「Generator or template defects, not this run's」），
    // 交付出去的产品带着一个 TypeScript 错误。
    //
    // 白名单来自 `ScheduleContract` 自己。不在名单里的键现在安静地掉队 —— 与本文件其余
    // 每一个投影同一条规矩（[[contract-projection-is-an-allowlist]]），
    // 代价从「产品编译不过」降到「这个键没生效」。
    ...(view.schedule && typeof view.schedule === 'object' && typeof view.schedule.dateField === 'string'
      ? { schedule: Object.fromEntries(Object.entries(view.schedule).filter(([key]) => [
        'dateField', 'frequencyField', 'rules', 'amountField', 'categoryField',
        'priorityValues', 'sortBy', 'expandDays', 'maxItemsPerDay', 'fitViewport',
        'completion', 'transactions',
      ].includes(key))) }
      : {}),
    ...(Array.isArray(view.dashboardTables) ? { dashboardTables: view.dashboardTables.filter(id => typeof id === 'string') } : {}),
    ...(Array.isArray(view.inlineFields) ? { inlineFields: view.inlineFields.filter(id => typeof id === 'string') } : {}),
    ...(view.periodicGrid && typeof view.periodicGrid === 'object' ? { periodicGrid: view.periodicGrid } : {}),
    ...(typeof view.integrationSettings === 'string' ? { integrationSettings: view.integrationSettings } : {}),
    ...(view.systemResource === 'trash' ? { systemResource: 'trash' } : {}),
    ...(view.systemResource === 'report' && typeof view.reportId === 'string' ? { systemResource: 'report', reportId: view.reportId } : {}),
    ...(typeof view.afterCreate?.openRelated === 'string' ? { afterCreate: { openRelated: view.afterCreate.openRelated } } : {}),
    stateField: view.stateField ?? null,
    // Which column this surface renders as a coloured chip, as the pack states it.
    //
    // The other half of `stateField` above, and dropped by this allowlist while that one
    // was carried. 87 instances across the corpus, 66 of them naming `status` -- and it is
    // the only authority for a question no rule about field *types* can answer: `健康度`
    // and `风险等级` are closed option sets carrying the signal a console is read for, and
    // `菜品分类` is a closed option set carrying none. Without it `chipColumnStates` falls
    // back to an inline `/状态|狀態|status|state/iu` over the field's name and label, which
    // cannot recognise either of the first two.
    //
    // Optional rather than `null`-defaulted, unlike `stateField`: the consumer's no-colorField
    // path is the one every product without the declaration already takes, and a `null` here
    // would be a second spelling of "absent" for it to distinguish.
    ...(typeof view.colorField === 'string' && view.colorField.trim() !== ''
      ? { colorField: view.colorField.trim() }
      : {}),
    // The pack's own reading of how this surface decomposes. Reference, not
    // instruction: merge the regions, split them, drop them.
    regions: (view.children ?? [])
      .map(child => child?.inline)
      .filter(Boolean)
      .map(region => ({
        id: region.id,
        ...(Array.isArray(region.actions) ? { actions: region.actions.map(action => typeof action === 'string' ? action : action?.id).filter(Boolean) } : {}),
        archetype: region.type ?? null,
        title: region.title ?? region.id,
        entity: region.entity ?? null,
        // Which records this region reads, where it reads a slice of its entity rather
        // than all of it — 「未处理队列」 beside 「历史订单」 on one subject. Dropped by this
        // projection before it existed, so two regions over one entity could only ever be
        // one card; see `regionStates` in prd-payload.mjs for what may state it.
        ...(Array.isArray(region.states) && region.states.length > 0
          ? { states: region.states.filter(state => typeof state === 'string' && state !== '') }
          : {}),
        // The fields this region's own preview rows draw, and this is where nearly all
        // of that declaration lives. Measured over the catalogue: 2,936 Views declare
        // `summaryFields`, and once the `--enterprise--` capability showcases are set
        // aside — 2,121 of them, none navigated, pruned out of every product — **803 of
        // the remaining 815 are here**, in `children[].inline`, against 2 on a top-level
        // View. A `CompositeView` is the shape that declares them, and 233 of the 239 in
        // the catalogue are named by their pack's own navigation, so they ship.
        //
        // Same key, same reason, one level down from the View projection above: the
        // allowlist is rebuilt by hand, so a key nobody adds is a declaration that
        // reaches `final-app-definition.json` intact and `client/src/contract.ts` not at
        // all. Adding it only to the View would have carried 2 of the 815.
        ...(Array.isArray(region.summaryFields) && region.summaryFields.length > 0
          ? {
            summaryFields: region.summaryFields
              .filter(name => typeof name === 'string' && name),
          }
          : {}),
        // One level further down, because a `TabContainerView` keeps its panels here and
        // nothing was reading them. Measured over the catalogue: **386 tab panels across
        // 92 composed Views, every one of them naming an entity** (376 `EntityList`), and
        // the container itself names none — which is exactly the shape `dashboard-view`
        // skips ("a `TabContainerView` region is a container for other regions, and there
        // is nothing for a card to count"). So the container was skipped and its panels
        // went with it: an average of 4.2 declared surfaces per affected page, drawn as
        // nothing.
        //
        // Carried as a nested list rather than flattened into the region array beside it,
        // and that is the whole design decision. Flattening is one line and it is wrong:
        // a page whose author wrote four tabs meant four tabs, and splicing them in as
        // four more cards turns a page of 4 into a page of 8 — measured, `base 1 → +6` on
        // some. The nesting is the author's statement that these are alternatives, and
        // the renderer is what should honour it.
        ...(Array.isArray(region.tabs) && region.tabs.length > 0
          ? {
            tabs: region.tabs
              .map(tab => tab?.inline)
              .filter(panel => panel && panel.entity)
              .map(panel => ({
                id: panel.id,
                archetype: panel.type ?? null,
                title: panel.title ?? panel.id,
                entity: panel.entity,
                ...(Array.isArray(panel.states) && panel.states.length > 0
                  ? { states: panel.states.filter(state => typeof state === 'string' && state !== '') }
                  : {}),
                ...(Array.isArray(panel.summaryFields) && panel.summaryFields.length > 0
                  ? { summaryFields: panel.summaryFields.filter(name => typeof name === 'string' && name) }
                  : {}),
              })),
          }
          : {}),
      })),
  }));

  return {
    id: app.id ?? 'app',
    name: app.name ?? 'App',
    subtitle: app.subtitle ?? null,
    ...(app.support ? { support: app.support } : {}),
    ...(app.roleLandingViews ? { roleLandingViews: app.roleLandingViews } : {}),
    locale,
    // 第二套标签，按语言。请求点名了不止一门界面语言时才有；单语产品这个键不出现，外壳
    // 也就不画切换器。投影是白名单，所以这一行是它到得了页面的唯一通道。
    ...(app.translations && Object.keys(app.translations).length > 0
      ? { translations: app.translations }
      : {}),
    ...(currency ? { currency } : {}),
    entities,
    stateMachines,
    // The state change each command performs, carried so the surface that draws the
    // button can decide the same thing the server will.
    //
    // This projection used to be `{id, label, entity, type}` and nothing else, which is
    // what made a delivered catalogue offer Publish on a record that was already
    // published: `customActionsFor` rendered every declared command on every record
    // because the fact that would have gated it -- the workflow's
    // `set_state publishState -> Published` -- was dropped here. The click reached
    // `repository.ts`, which does look the edge up, and came back
    // `400 Invalid action state transition`. The server was right; the button could not
    // see what the server could.
    //
    // Resolved by the same function the static command gate reads, and the field is
    // filled in from the entity's lifecycle when the step names none -- the server
    // matches any machine on the entity in that case, so leaving it null here would put
    // the two back out of step. A command that moves no state carries no effect and
    // stays available everywhere, which is the ordinary shape of an export or a notify.
    actions: (app.actions ?? []).map(action => {
      const owner = (app.entities ?? []).find(entity =>
        (entity.name ?? entity.id) === action.entity);
      // Every effect, not the first. A command bound to two workflows, or to one that
      // moves two columns, is legal on this record only if *all* of its moves are, and
      // a projection carrying one of them would hide that from every reader.
      //
      // Resolved with the app for the same reason `entities[].stateField` above is: a
      // step that names no field is resolved by the server against the plan's lifecycle,
      // and this is the fact the button gates on. Reading the entity alone gated an
      // unqualified `set_state` on a machine the server never touches, so the button
      // offered an edge its own column does not declare and the click came back 400.
      const effects = actionStateEffects(action, app.workflows ?? [])
        .map(effect => ({ field: effect.field ?? stateFieldOf(owner, app), to: effect.to }))
        .filter(effect => effect.field);
      // Whether the command is *only* those effects. A surface that also draws the
      // lifecycle stepper needs it: a command whose whole content is a transition the
      // stepper already offers is the same click twice, and one whose workflow also
      // creates a record is not. Emitted only alongside effects, so its absence never
      // has to be read as "moves no state" and "does other things" at once.
      const stateOnly = effects.length > 0 && actionIsStateOnly(action, app.workflows ?? []);
      // 命令写进记录的字面值。`stateEffects` 只认 `set_state`,所以一个用 `update_record`
      // 翻布尔位的命令此前带不出任何可判定的东西,客户端只能把它画在每一行上 —— 见
      // `actionWriteEffects` 的注释。只在拿到效果时才发,缺席就是老behaviour。
      const writeEffects = effects.length === 0
        ? actionWriteEffects(action, app.workflows ?? [])
        : [];
      // The action's own availability rule, when it declares one. Ten corpus actions carry
      // `showWhen: { field, values }` and this projection dropped all ten, so the only
      // thing gating a command was its `stateEffects` — which six of them have and four do
      // not. `operations-backoffice`'s 转销售订单 is the clearest: its whole rule is "an
      // accepted quote", it moves no state, and it rendered on every quote in the product.
      const showWhen = action.showWhen;
      return {
        id: action.id,
        ...(action.reauth?.kind === 'password' ? { reauth: { kind: 'password' } } : {}),
        label: action.label ?? action.id,
        entity: action.entity ?? null,
        type: action.type ?? 'custom',
        ...(effects.length > 0 ? { stateEffects: effects } : {}),
        ...(writeEffects.length > 0 ? { writeEffects } : {}),
        ...(stateOnly ? { stateOnly: true } : {}),
        ...(showWhen && typeof showWhen === 'object'
          && typeof showWhen.field === 'string' && Array.isArray(showWhen.values)
          ? { showWhen: { field: showWhen.field, values: showWhen.values.map(String) } }
          : {}),
        // Where a `create_related` puts the record it makes. Carried so the surface can
        // name it: the command's whole outcome is a row on *another* entity, which this
        // page does not show, so a successful click is invisible without it.
        ...(action.type === 'create_related' && typeof action.targetEntity === 'string'
          ? { targetEntity: action.targetEntity }
          : {}),
      };
    }),
    // 产品会往外发东西这件事,客户端得知道 —— 一个页面要画发件箱,先得知道有发件箱。
    //
    // 只带 id / kind / label。`config` 里是环境变量名,那是部署的事,而 `contract.ts` 是打包
    // 进浏览器的文件:一份不该出现在那里的运维细节,和一份出现在那里的凭证,只差一次手误。
    // 这是白名单式重建的用处 —— 见 `projectContract` 逐键重建的理由。
    integrations: (app.integrations ?? [])
      .filter(integration => integration && typeof integration.id === 'string')
      .map(integration => ({
        id: integration.id,
        kind: typeof integration.kind === 'string' ? integration.kind : 'mock',
        label: typeof integration.label === 'string' && integration.label
          ? integration.label
          : integration.id,
      })),
    // 到期提醒的那份清单,同样只带能印在页面上的部分:哪个实体、盯哪一列、提前/逾期几天。
    // 一个产品说了「合同到期前 7 天提醒」,那句话本身就是页面要写给读者看的东西。
    reminders: (app.reminders ?? [])
      .filter(reminder => reminder && typeof reminder.id === 'string'
        && typeof reminder.entity === 'string' && typeof reminder.integration === 'string')
      .map(reminder => ({
        id: reminder.id,
        entity: reminder.entity,
        dateField: String(reminder.dateField ?? reminder.field ?? ''),
        offsetDays: Number.isFinite(Number(reminder.offsetDays)) ? Number(reminder.offsetDays) : 0,
        integration: reminder.integration,
        label: typeof reminder.title === 'string' && reminder.title ? reminder.title : reminder.id,
      })),
    defaultRole,
    roles,
    views,
    // The figures each declared query states, for the surfaces that name one. Absent when
    // the product declares no queries at all, so an existing `contract.ts` keeps its shape.
    ...(declaredQueries(app).length > 0 ? { queries: declaredQueries(app) } : {}),
    navigation: navigationFor(app, views),
    droppedShowcases,
  };
}

// What ships in `@/contract`, minus what only the scaffold needed.
//
// `projectContract` returns `droppedShowcases` for `stages.mjs` to report once -- the
// pack's capability pages, named so a run can see what was offered and lost. It was
// then serialized into `contract.ts` along with everything else, and `AppContract` does
// not declare it, so every generated app opened with
// `client/src/contract.ts(N,3): error TS2353: Object literal may only specify known
// properties, and '"droppedShowcases"' does not exist in type 'AppContract'` -- on the
// one file the header directly above tells the author not to edit. A measured run hit
// it on both of its apps and hand-patched the generated file to get past it.
//
// The field is a scaffold-time diagnostic, not business truth, and nothing in the
// client reads it. It stays on the returned object and stays out of the app.
function runtimeContract({ droppedShowcases: _droppedShowcases, ...contract }) {
  return contract;
}

// Every routed View gets a destination.
//
// This used to copy `app.navigation` verbatim, and a pack navigates a subset of what
// it ships: measured on `tob/restaurant-management`, 15 entries for 31 routed Views.
// The other 16 were routed, stubbed, and counted by the placeholder check -- so the
// author had to write all 16 before `verify` would run -- and then reachable only by
// typing the URL. `routes` reported each one as "routed and authored, and nothing
// opens it", once per round, as a warning nobody can act on without editing a
// navigation the contract did not offer.
//
// `ViewNav`'s fallback does not save it either: it swaps in every View only when
// `navigation` is *empty*, so one pack entry hides the other thirty.
//
// The pack's own entries come first and keep their label, order and role list -- that
// is its reading of the product's spine. What it left out is appended in view order,
// labelled by the View's own title and scoped to no role, which `ViewNav` then narrows
// by each role's read grant on the View's entities.
//
// This makes a large navigation the common case rather than the exception, and QA
// stops accepting an undesigned one above 12 destinations. That is the intended
// trade: a page the product ships is a page a person can reach, and grouping thirty
// destinations is a design problem, while hiding sixteen of them is a missing product.
//
// Two things it does *not* do, both measured on a delivered cold-chain console.
//
// It does not promote a per-record detail page to a destination. `EntityDetailView`
// routes to a static path and carries its own record picker, so a detail View over an
// entity the navigation already reaches is a second way to browse rows the list
// already lists -- and the pack, which navigated `inbound-detail` and declined
// `outbound-detail` and `exception-detail` over the same three entities, is saying so
// explicitly. Browser QA reads the pack's `app.navigation` as the expected set and
// reported both appended pages as `unexpected reachable navigation`, for every role.
// The route stays: a detail View a pack *does* navigate keeps its entry, and one it
// does not is still routed, still gated by `viewReachableBy`, still openable by URL.
// Measured across the 416 shipped packs: 96 of 2,977 appended destinations are detail
// pages over an already-navigated entity, and exactly one detail page in the corpus is
// the only surface over its entity -- that one is still appended.
//
// And it does not copy a role list the client would then read differently from QA.
// `entityPermissions` above is already resolved through `access: '*'` and `inherits`
// -- the comment there says why, and names `navigationViewIdsForRole` as the rule it
// has to agree with. The per-entry `roles` list was still copied verbatim, and
// `ViewNav.viewReachableBy` reads it as a plain `includes`. So on a contract whose
// consignor portal is `roles: ['consignor']`, QA's `allowedByInheritance` admits the
// wildcard `admin` and the client did not: `admin` lost the one destination that
// separated it from `supervisor`, which cost three findings at once --
// `role-navigation-mismatch:admin`, `consignor-portal has no reachable navigation
// control`, and `role-product-projection-did-not-change:admin,supervisor` on two roles
// that were no longer distinguishable. Resolving here is the same move already made
// for `entityPermissions`, one field over.
//
// The pack's own list stays at the front of the resolved one, in its own order, so an
// entry a reader compares against the pack still reads as the pack wrote it.
function navigationFor(app, views) {
  // Mirrors `allowedByInheritance` in browser-qa-collector.mjs. A cycle is a false
  // rather than a hang, same as `grantsFor` above.
  const roleTable = app.roles?.roles ?? app.roles ?? {};
  const declaredRoles = Object.keys(roleTable)
    .filter(role => !['accessPolicy', 'defaultRole', 'roles'].includes(role));
  const parentsOf = definition => (Array.isArray(definition?.inherits)
    ? definition.inherits
    : definition?.inherits ? [definition.inherits] : []).map(String);
  const reaches = (entryRoles, roleId, visiting = new Set()) => {
    if (entryRoles.includes(roleId)) return true;
    if (visiting.has(roleId)) return false;
    const definition = roleTable[roleId];
    // A wildcard role reaches an entry it is not listed on -- it holds every grant --
    // unless the entry is already scoped to another wildcard role or to the default
    // one, which is a contract deliberately handing one page to one persona.
    if (definition?.access === '*' || definition?.access === true) {
      if (entryRoles.some(other => other !== roleId
        && (roleTable[other]?.access === '*' || roleTable[other]?.access === true))) return false;
      return !entryRoles.includes(app.roles?.defaultRole);
    }
    const next = new Set(visiting).add(roleId);
    return parentsOf(definition).some(parent => reaches(entryRoles, parent, next));
  };
  // An entry scoped to nobody is reachable by everybody, and stays that way: resolving
  // `[]` into the full role list would say the same thing at ten times the size, and
  // would go stale the moment a role is added.
  const resolveRoles = entryRoles => (entryRoles.length === 0 || declaredRoles.length === 0
    ? entryRoles
    : [...entryRoles, ...declaredRoles.filter(role =>
      !entryRoles.includes(role) && reaches(entryRoles, role))]);

  const entries = (app.navigation ?? []).map(entry => ({
    view: entry.view ?? entry.viewId,
    label: entry.label ?? entry.view ?? entry.viewId,
    roles: resolveRoles(entry.roles ?? []),
    // The capability a destination belongs to, when the contract names one. Carried
    // rather than derived: `sidebar-nav.tsx` states the rule that a navigation past
    // twelve destinations owes its reader groups, and states equally that clustering
    // entity names into groups would be a guess presented as structure. This is the
    // upstream half that comment asks for — a group reaches a shell only when a pack or
    // a request wrote one. 69 of the corpus's 1,974 navigation entries carry one; a
    // PRD that writes its own tree (「宴会管理 > 宴会订单管理；…」) compiles 55 of 60.
    ...(typeof entry.group === 'string' && entry.group.trim() !== ''
      ? { group: entry.group.trim() }
      : {}),
  }));
  const navigated = new Set(entries.map(entry => entry.view));
  // Read off the projected View, which carries the pack's `type` as `archetype` and its
  // full entity list as `entities`. Matched on the archetype rather than the View id:
  // an id is free text and 95 of the 96 detail pages in the corpus say it in both
  // places, so the id adds one page and a way to drop a list someone named `...-detail`.
  const entityOf = view => view.entities?.[0] ?? view.entity ?? null;
  const navigatedEntities = new Set(views
    .filter(view => navigated.has(view.id))
    .map(entityOf)
    .filter(Boolean));
  // A synthesized entry inherits the scope of the entries that already navigate its
  // entity, and `roles: []` is not that scope -- it is the widest statement the contract
  // can make.
  //
  // The loop below exists so a View nobody listed is still reachable, which is right. What
  // it wrote was an entry the author never wrote, carrying the one role list that means
  // *everybody* (see `resolveRoles` above: "an entry scoped to nobody is reachable by
  // everybody, and stays that way"). In a contract whose every declared entry is
  // role-scoped, that makes the synthesized page the single page every persona can see.
  //
  // Measured on a delivered fitness console: 23 of its 24 Views were listed and scoped,
  // `client-detail` was not listed, and the entry synthesized for it put 客户详情与计划分配
  // in the *client's* own sidebar -- from which a client read all six clients, their
  // account states, renewal dates and the coach's private notes. The acceptance review
  // opened with it: 「客户越权访问」.
  //
  // The union, not the intersection: a page must not disappear from a role that already
  // reaches a sibling over the same entity, and an intersection of disjoint lists is `[]`,
  // which would land back on "everybody" while looking like a narrowing. And only when
  // every sibling is scoped -- one unscoped sibling means the entity is navigable by
  // everyone already, so there is nothing here to leak and nothing to inherit.
  const siblingRoles = entity => {
    const siblings = entries.filter(entry => {
      const view = views.find(candidate => candidate.id === entry.view);
      return view ? entityOf(view) === entity : false;
    });
    if (siblings.length === 0) return [];
    if (siblings.some(entry => (entry.roles ?? []).length === 0)) return [];
    return [...new Set(siblings.flatMap(entry => entry.roles))];
  };
  for (const view of views) {
    if (navigated.has(view.id)) continue;
    const entity = entityOf(view);
    // `archetype` is the pack's reading and is absent on a derived View, whose only shape
    // word is `type`. Read both: a derived fleet console declared four standalone
    // `EntityDetail` Views beside their lists, none carried an archetype, and all four were
    // appended here as top-level destinations -- 「车辆详情」 in every persona's sidebar,
    // opening on whichever record sorted first.
    if (/detail/iu.test(String(view.archetype ?? view.type ?? '')) && entity && navigatedEntities.has(entity)) continue;
    entries.push({
      view: view.id,
      label: view.title ?? view.id,
      roles: entity ? siblingRoles(entity) : [],
    });
  }
  return entries;
}

export function renderContractModule(projected) {
  const data = JSON.stringify(runtimeContract(projected), null, 2);
  // Its own size, printed in it. The file is a little code and a lot of serialized data --
  // 7,133 lines in a measured product -- and reading it is what a run reaches for when it
  // wants one entity's fields. That answer is three lines of brief or one function call,
  // and the difference is only visible if the file says how big the question was.
  const lines = data.split('\n').length;
  return `// Generated by \`forge scaffold\` from industry/final-app-definition.json.
//
// This is the business truth: the entities and their fields, the state machines and
// their transitions, the declared actions, the roles with their entity permissions,
// and the Views the product routes. Render it any way you like. Do not edit this
// file -- it is regenerated, and a product that quietly drops a transition or
// invents a state is not a lighter version of the application, it is a wrong one.
//
// Reading it is rarely the cheap way to any of that. The data below is ${lines} lines,
// and every fact an author wants from it has a shorter source: an entity's fields and
// states are in \`forge/brief.md\` under *Entities*, a View's exact column projection is
// under *Views to build*, and at runtime \`@/business\` reads this file for you --
// \`entityFields\`, \`fieldContract\`, \`optionLabel\`, \`viewColumns\`, \`stateMachineFor\`.
// A recorded run opened this file three times in one turn for a field list the brief had
// already printed, and carried all three copies in its context to the end of the turn.
import type { AppContract } from '@/business/types';

export const CONTRACT: AppContract = ${data} as const;

export const VIEWS = CONTRACT.views;
export const ENTITIES = CONTRACT.entities;
export const ROLES = CONTRACT.roles;
export const NAVIGATION = CONTRACT.navigation;

export function viewById(id: string) {
  return CONTRACT.views.find(view => view.id === id) ?? null;
}

export function entityByName(name: string) {
  return CONTRACT.entities.find(entity => entity.name === name) ?? null;
}
`;
}

// A page file per View, and each one is empty on purpose.
//
// It carries the route, the View marker and the contract facts the author needs in
// scope -- and then says, in the one place the author is certainly looking, that
// nothing has been built yet. `data-forge-placeholder` is what the coverage gate
// fails on, so an unwritten page cannot reach a browser pass looking finished.
function renderViewStub(view, componentName) {
  const entities = view.entities.length > 0 ? view.entities.join(', ') : '(none declared)';
  const actions = view.actions.length > 0 ? view.actions.join(', ') : '(none declared)';
  const regions = view.regions.length > 0
    ? view.regions.map(region => `//     ${region.id} — ${region.archetype ?? 'region'}: ${region.title}`).join('\n')
    : '//     (none)';
  return `import { ViewRoot } from '@/business';

// ${view.title}
//
//   entities   ${entities}
//   actions    ${actions}
//   archetype  ${view.archetype ?? '(none)'} — the industry pack's reading of this surface,
//              not a component to import.
//   regions    how the pack decomposed it; reference, not instruction:
${regions}
//
// Replace everything below. Compose from the primitives under @/components/ui, from
// the hooks in @/business, and from native JSX. Keep the ViewRoot marker and remove
// the placeholder: \`forge verify\` fails while any placeholder is left.
//
// The paths above are deliberately unquoted: \`forge install\` materializes primitives
// by scanning this file for import specifiers and cannot tell a quoted path in a
// comment from a real one -- a quoted glob here asks it to install a primitive named
// \`*\` and fails the whole step.
export default function ${componentName}() {
  return (
    <ViewRoot viewId=${literal(view.id)}>
      <p data-forge-placeholder=${literal(view.id)}>Unwritten View: ${view.title}</p>
    </ViewRoot>
  );
}
`;
}

function componentNameFor(viewId) {
  const base = String(viewId)
    .split(/[^a-zA-Z0-9]+/u)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  return /^[A-Za-z]/u.test(base) ? `${base}View` : `View${base}`;
}

// View ids are unique; the identifiers derived from them need not be -- `a-b` and
// `a_b` collapse to the same name, and two `import X from` lines for different
// modules is a syntax error rather than a wrong page. Suffixed on collision.
function componentNames(views) {
  const taken = new Set();
  return new Map(views.map(view => {
    let name = componentNameFor(view.id);
    for (let suffix = 2; taken.has(name); suffix += 1) name = `${componentNameFor(view.id)}${suffix}`;
    taken.add(name);
    return [view.id, name];
  }));
}

function renderApp(views, names) {
  const imports = views
    .map(view => `import ${names.get(view.id)} from '@/pages/views/${view.id}';`)
    .join('\n');
  const routes = views
    .map(view => `      <Route path=${literal(view.path)} component={${names.get(view.id)}} />`)
    .join('\n');
  const home = views[0];
  return `import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/NotFound';
import { Redirect, Route, Switch } from 'wouter';
import ErrorBoundary from '@/components/ErrorBoundary';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { ActorProvider, RoleSwitcher, SignInEntry, ViewNav } from '@/business';
${imports}

// Yours to change. The shell, the navigation, the chrome around the routes and the
// theme are all authored -- this is a working starting point, not a frozen surface.
//
// ViewNav and RoleSwitcher are here unstyled because browser QA checks, on every
// route and for every role, that each reachable View has a visible destination and
// that the persona control projects the active role. Restyle them, move them, or
// replace them with your own; leave a product with neither and QA reports every
// route as unreachable.
//
// One rule survives editing: routing pushes one distinct pathname per View. An
// in-page anchor never changes location.pathname and fails every destination check,
// so a redesign that turns these routes into tabs on one page fails QA even when it
// looks right.
function Router() {
  return (
    <Switch>
${home ? `      <Route path="/"><Redirect to=${literal(home.path)} /></Route>\n` : ''}${routes}
      <Route component={NotFound} />
    </Switch>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <ActorProvider>
            <Toaster />
            <header>
              <ViewNav />
              {/* 门后面有角色而这个读者还没进过门时,这里画一个看得见的「登录」;其余情况它
                  自己返回 null。别把它删掉换成面板里那条「切换账号」—— 一份交付的验收正是
                  照这一点记的:「公开页没有规定文案与位置的登录入口」。 */}
              <SignInEntry />
              <RoleSwitcher />
            </header>
            <Router />
          </ActorProvider>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
`;
}


// Copy, marked as forge's rather than the template's.
//
// `forge install` runs `pruneUnreachableTemplateModules`, which deletes any file that
// (a) exists in the template, (b) is not reachable from `main.tsx`, and (c) is
// byte-identical to the template's copy. Everything restored here is unreachable by
// construction -- it is there for the author to reach *later* -- so all three held,
// and install quietly emptied `components/structures/`, `hooks/` and the four
// components immediately after this function wrote them. `business/` survived only
// because the generated `App.tsx` happens to import it.
//
// Every scaffold between adding `structures/` and finding this shipped an empty
// directory. The inventory gate is what found it.
//
// The header is the fix and it is the pruner's own contract: a copy that differs from
// the template was changed on purpose, so it is kept. Making it a sentence that says
// why also means anyone reading the file knows how it got there.
const RESTORED_HEADER = [
  '// Restored by `forge scaffold`. Import it, edit it, or delete it — it is yours.',
  '//',
  '// You almost certainly do not need to read it. Every hook, every marker helper and',
  '// every signature in this layer is already in `forge/brief.md` under *What the scaffold',
  '// leaves you*, and `forge facts <root> --section "What the scaffold leaves you"`',
  '// reprints that section by itself. `business/` and `components/structures/` are ~1,600',
  '// lines between them: a recorded run opened six of them in full for facts the brief had',
  '// handed it on the first turn, and then paid for those lines again on every step of the',
  '// turn that followed, because a tool result stays in the context that reads it. Open one',
  '// when a gate names it.',
  '//',
  '// This header is load-bearing: `forge install` prunes template modules that nothing',
  '// imports yet, and it keeps any copy that differs from the template. Removing these',
  '// lines makes the file identical again, and the next install deletes it.',
  '',
].join('\n');

export { RESTORED_HEADER };

async function copyRestored(from, to) {
  const info = await stat(from);
  if (info.isDirectory()) {
    await mkdir(to, { recursive: true });
    for (const entry of await readdir(from)) {
      await copyRestored(path.join(from, entry), path.join(to, entry));
    }
    return;
  }
  const source = await readFile(from, 'utf8');
  await mkdir(path.dirname(to), { recursive: true });
  await writeFile(to, /\.tsx?$/u.test(from) ? `${RESTORED_HEADER}${source}` : source);
}

export async function openShell(appRoot) {
  const contract = await readShippedContract(appRoot);
  const surfaces = await surfaceProjectionFor(appRoot, contract);
  const projected = projectContract(contract, {
    domainSignature: await loadDomainSignature(),
    columnsDropped: surfaces.columnsDropped,
  });

  // The dropped showcases, taken out of the contract on disk as well as out of the
  // product -- because everything downstream reads the file rather than this projection.
  //
  // Dropping them from `projected` alone leaves the two disagreeing, and the disagreement
  // is not harmless. `industry/final-app-definition.json` is what the browser pass builds
  // its plan from and what the `routes` gate reconciles against, so ten Views that are
  // declared, navigated, unrouted and unauthored read to both of them as ten destinations
  // the product offers and cannot open. Measured on a restaurant scaffold with the drop
  // working: 15 page files, 15 routes, and a contract still declaring 25 Views and
  // navigating all of them.
  //
  // `shipped-contract.mjs` states the invariant this restores: after scaffold the brief,
  // the gates and the pass all read the file the product is compiled from, so that
  // nothing has a second opinion about what shipped. A View with no route, no page and no
  // entry in `@/contract` did not ship.
  if (projected.droppedShowcases.length > 0) {
    const dropped = new Set(projected.droppedShowcases);
    const app = contract.app ?? {};
    await writeFile(shippedContractPath(appRoot), `${JSON.stringify({
      ...contract,
      app: {
        ...app,
        views: (app.views ?? []).filter(view => !dropped.has(view.id)),
        navigation: (app.navigation ?? [])
          .filter(entry => !dropped.has(entry.view ?? entry.viewId)),
      },
    }, null, 2)}\n`);
  }

  // The projection on disk, so that everything reading the file agrees with the
  // `@/contract` just written from it.
  //
  // Nothing wrote this file before. It is the sanctioned repair the `fixtures` gate
  // names ("narrow the surface in `industry/surface-projection.json` with a reason"),
  // and the only hands that could write it were a model's -- so a pipeline with no
  // authoring step could not take the advice, and every product it built shipped a
  // contact column the provider had already emptied. The gate reported it, the browser
  // pass expected the column the page had stopped drawing, and neither had anywhere to
  // send the fix.
  //
  // Written after the showcase drop above, because a projection naming a View the
  // contract no longer declares is itself a reported problem.
  if (surfaces.projection) {
    const shipped = new Set(projected.views.map(view => view.id));
    const kept = Object.fromEntries(
      Object.entries(surfaces.projection.surfaces).filter(([viewId]) => shipped.has(viewId)),
    );
    if (Object.keys(kept).length > 0) {
      await writeFile(
        path.join(appRoot, surfaces.file),
        `${JSON.stringify({ ...surfaces.projection, surfaces: kept }, null, 2)}\n`,
      );
    }
  }

  for (const relative of COMPILED_SURFACE) {
    await rm(path.join(appRoot, relative), { recursive: true, force: true });
  }

  // The business layer is copied rather than generated: it is behaviour, it is the
  // same for every product, and it is easier to fix in a file than in a template
  // string. `createViteApp` prunes template modules nothing imports, so it is gone
  // by the time this runs and has to be put back.
  await copyRestored(
    path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'client/src/business'),
    path.join(appRoot, 'client/src/business'),
  );
  // Copied outright rather than materialized on import, unlike the primitives. There
  // are three of them, they are small, and a structure the author does not know exists
  // is one they rebuild by hand -- which is the failure the whole component library
  // was supposed to prevent and mostly did not.
  await copyRestored(
    path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'client/src/components/structures'),
    path.join(appRoot, 'client/src/components/structures'),
  );
  // The map, for the same reason and by a longer road. It is a real Google Maps
  // integration -- script loading with a cached promise, marker lifecycle, proxy
  // auth, an error state when no key is configured -- and the template's own README
  // and `references/maps-integration.md` both tell an author to import it from this
  // path. It was still absent from every generated app: nothing imports it, so
  // `create-vite-app` pruned it, and this file copied only `business` and
  // `structures`. Documented, recommended, and not on disk is the exact shape of the
  // defect that once left a run hand-rolling every surface from raw JSX.
  // The map, and the three beside it that the same pruning removed for the same
  // reason. Found by the inventory gate rather than one at a time by a model that
  // tried an import: `AIChatBox`, `DashboardLayout` and `DashboardLayoutSkeleton` are
  // named in the template's README exactly as `Map.tsx` was, and were absent from
  // every generated app exactly as it was. Six of ten documented paths were.
  const templateRoot = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE);
  const restored = ['Map.tsx', 'AIChatBox.tsx', 'DashboardLayout.tsx', 'DashboardLayoutSkeleton.tsx'];
  for (const component of restored) {
    await copyRestored(
      path.join(templateRoot, 'client/src/components', component),
      path.join(appRoot, 'client/src/components', component),
    );
  }

  // Everything the copied modules import, resolved to a fixpoint.
  //
  // Three rounds of this were fixed by hand first, each one a list that turned out to
  // be incomplete: `Map.tsx` needed `@/hooks/usePersistFn`, `DashboardLayout` needed
  // `@/_core/hooks/useAuth` and `@/hooks/useMobile`, and the primitives they pulled in
  // needed `@/components/ui/dialog` and `@/hooks/useComposition` of their own. A
  // hand-maintained list is the same defect as the docs that started this: it
  // describes the closure at the moment someone wrote it down.
  //
  // Why it cannot be left to `forge install`: `materializeBaseUi` walks the import
  // graph from `main.tsx`, so a module nobody imports yet is unreachable and never
  // materializes -- correct for *materializing*, wrong for *compiling*, because
  // `tsc -p tsconfig.json` typechecks everything under `client/src` reachable or not.
  // A copied module whose imports resolve to nothing fails the typecheck gate on a
  // scaffold nobody has touched.
  await materializeSupport(appRoot, templateRoot);

  // The build script, unhooked from the other pipeline's verifier.
  //
  // `package.json` ships `build: node .manus/quality/verify-generated-app.mjs . && vite
  // build && esbuild ...`, and that verifier is the compiler-led pipeline's final
  // gate. It requires 6-10 page families, a `client/src/pages/Home.tsx`, component
  // adoption and integration manifests, and visual adoption evidence -- every one of
  // which forge deliberately does not produce. So `pnpm build` failed on every app
  // forge has ever generated, and nothing here noticed, because `forge verify` runs
  // `vite build` directly rather than through the script.
  //
  // Reported from a real machine as `PAGE_FAMILY_IMPLEMENTATION_GAP` and
  // `ENOENT: client/src/pages/Home.tsx` on a delivered app. Forge's own gates are
  // `forge verify`; the app's build is a build.
  const manifestPath = path.join(appRoot, 'package.json');
  // Tolerated rather than required: `openShell` is also exercised against a bare
  // contract plus a `client/src` tree, and a missing manifest is not a reason to fail
  // a scaffold that has one.
  const manifest = await readFile(manifestPath, 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);
  const foreignGate = /^node \.manus\/quality\/verify-generated-app\.mjs \.\s*&&\s*/u;
  let unhooked = null;
  if (manifest && foreignGate.test(manifest.scripts?.build ?? '')) {
    unhooked = manifest.scripts.build;
    manifest.scripts.build = manifest.scripts.build.replace(foreignGate, '');
    // The same command under its own name. Left in place it is a gate a reader would
    // reasonably run, and it fails for the same reason.
    delete manifest.scripts['verify:generated'];
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  const names = componentNames(projected.views);
  await writeFile(path.join(appRoot, 'client/src/contract.ts'), renderContractModule(projected));
  await writeFile(path.join(appRoot, 'client/src/App.tsx'), renderApp(projected.views, names));
  await writeViewStubs(appRoot, contract);

  return {
    contract: 'client/src/contract.ts',
    businessLayer: 'client/src/business',
    structures: 'client/src/components/structures',
    templateComponents: ['Map', 'AIChatBox', 'DashboardLayout', 'DashboardLayoutSkeleton'],
    shell: 'client/src/App.tsx',
    ...(unhooked ? { buildScriptUnhooked: "removed the compiler-led pipeline's verify-generated-app gate from `pnpm build`" } : {}),
    views: projected.views.map(view => ({ id: view.id, path: view.path, file: `client/src/pages/views/${view.id}.tsx` })),
    droppedShowcases: projected.droppedShowcases,
    counts: {
      entities: projected.entities.length,
      lifecycles: projected.stateMachines.filter(machine => machine.lifecycle).length,
      roles: projected.roles.length,
      views: projected.views.length,
    },
  };
}

// Which files in a scaffolded app the author owns. Inverted from what it replaced:
// the compiled shell made everything outside `views/families/` unreachable, and this
// makes everything outside the runtime authored.
const RUNTIME = [
  /^client\/src\/_core\//u,
  /^client\/src\/components\/ui\//u,
  /^client\/src\/business\//u,
  /^client\/src\/lib\//u,
  /^client\/src\/hooks\//u,
  /^client\/src\/contexts\//u,
  /^client\/src\/(main\.tsx|contract\.ts|index\.css|business-theme\.css|const\.ts)$/u,
];

// 服务端有**一个**作者的文件,而它以前落在这道判断的外面。
//
// `server/manus-domain/business-rules.ts` 是编译器唯一不重写的那一个,整份文档都在教作者把
// 跨记录的拒绝、派生值和副作用写进去(见它自己开头那段注释,以及
// `compile-database-provider.mjs` 的 `AUTHORED_ADAPTER_SEAM`)。但下面第一句就要求
// `client/src/` 前缀,于是服务端的任何一行错都被算成「模板缺陷」——`typecheckGate` 因此只
// `warn`,而 `warn` 不拦。
//
// 代价量得出来:这个骨架第 61 行的 `record[primaryField]` 缺一个类型标注,报 TS7053。五份
// 完全不同的产品的验收报的是**同一个文件同一行同一列**,五份 D3.1「交付可复现与配置分离」各扣
// 一刀,加权合计 1.025 —— 而每一轮它都只是一条 warn。
//
// 只加这**一个**路径,不放整个 `server/`:那里其余每一个文件都是 scaffold 每次覆写的,在那些
// 行上 fail 就是让作者去修一个下一次 scaffold 会还原的东西 —— 也就是这道 split 一开始要防的
// 那件事。
const AUTHORED_SERVER_SEAM = 'server/manus-domain/business-rules.ts';

export function isAuthoredPath(relativePath) {
  const normalized = String(relativePath).replaceAll('\\', '/').replace(/^\.\//u, '');
  if (normalized === AUTHORED_SERVER_SEAM) return true;
  if (!normalized.startsWith('client/src/')) return false;
  return !RUNTIME.some(pattern => pattern.test(normalized));
}

// Regenerating `client/src/contract.ts` alone, for `forge extend`. The shell and the
// pages are the author's by then and are left exactly as they are.
export async function writeClientContract(appRoot, contract) {
  const projected = projectContract(contract, {
    domainSignature: await loadDomainSignature(),
    columnsDropped: (await surfaceProjectionFor(appRoot, contract)).columnsDropped,
  });
  await writeFile(path.join(appRoot, 'client/src/contract.ts'), renderContractModule(projected));
  return {
    counts: {
      entities: projected.entities.length,
      lifecycles: projected.stateMachines.filter(machine => machine.lifecycle).length,
      roles: projected.roles.length,
      views: projected.views.length,
    },
  };
}

// One empty page per View. `onlyMissing` is what `forge extend` passes: a rerun over
// a product that has been authored must add the pages for the Views that are new and
// touch nothing else, and "does the file exist" is the only honest test of that --
// the alternative is diffing a stub against a page someone rewrote.
export async function writeViewStubs(appRoot, contract, { onlyMissing = false } = {}) {
  const projected = projectContract(contract, {
    domainSignature: await loadDomainSignature(),
    columnsDropped: (await surfaceProjectionFor(appRoot, contract)).columnsDropped,
  });
  // The build script, unhooked from the other pipeline's verifier.
  //
  // `package.json` ships `build: node .manus/quality/verify-generated-app.mjs . && vite
  // build && esbuild ...`, and that verifier is the compiler-led pipeline's final
  // gate. It requires 6-10 page families, a `client/src/pages/Home.tsx`, component
  // adoption and integration manifests, and visual adoption evidence -- every one of
  // which forge deliberately does not produce. So `pnpm build` failed on every app
  // forge has ever generated, and nothing here noticed, because `forge verify` runs
  // `vite build` directly rather than through the script.
  //
  // Reported from a real machine as `PAGE_FAMILY_IMPLEMENTATION_GAP` and
  // `ENOENT: client/src/pages/Home.tsx` on a delivered app. Forge's own gates are
  // `forge verify`; the app's build is a build.
  const manifestPath = path.join(appRoot, 'package.json');
  // Tolerated rather than required: `openShell` is also exercised against a bare
  // contract plus a `client/src` tree, and a missing manifest is not a reason to fail
  // a scaffold that has one.
  const manifest = await readFile(manifestPath, 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);
  const foreignGate = /^node \.manus\/quality\/verify-generated-app\.mjs \.\s*&&\s*/u;
  let unhooked = null;
  if (manifest && foreignGate.test(manifest.scripts?.build ?? '')) {
    unhooked = manifest.scripts.build;
    manifest.scripts.build = manifest.scripts.build.replace(foreignGate, '');
    // The same command under its own name. Left in place it is a gate a reader would
    // reasonably run, and it fails for the same reason.
    delete manifest.scripts['verify:generated'];
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  const names = componentNames(projected.views);
  const viewsDir = path.join(appRoot, 'client/src/pages/views');
  await mkdir(viewsDir, { recursive: true });
  const written = [];
  const routes = [];
  for (const view of projected.views) {
    const target = path.join(viewsDir, `${view.id}.tsx`);
    if (onlyMissing && await access(target).then(() => true, () => false)) continue;
    await writeFile(target, renderViewStub(view, names.get(view.id)));
    written.push(`client/src/pages/views/${view.id}.tsx`);
    routes.push(`<Route path="${view.path}" component={${names.get(view.id)}} />`);
  }
  return { written, routes };
}

// Copy, from the template, every `@/...` or `./ui/...` module the app imports and
// does not have -- then do it again for what those imports, until nothing new is
// found. Bounded by the template's own module count, so the loop always terminates;
// the guard is there because a cycle in the template would otherwise spin.
export async function materializeSupport(appRoot, templateRoot = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE)) {
  const clientRoot = path.join(appRoot, 'client/src');
  const templateClient = path.join(templateRoot, 'client/src');
  const IMPORT = /from ['"](@\/[A-Za-z0-9_./-]+|\.\/ui\/[a-z0-9-]+)['"]/gu;

  const files = async root => {
    const out = [];
    const walk = async directory => {
      for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (/\.tsx?$/u.test(entry.name)) out.push(full);
      }
    };
    await walk(root);
    return out;
  };

  const resolveIn = async (root, relative) => {
    for (const extension of ['', '.tsx', '.ts', '/index.tsx', '/index.ts']) {
      const candidate = path.join(root, `${relative}${extension}`);
      if (await access(candidate).then(() => true, () => false)) return candidate;
    }
    return null;
  };

  const copied = [];
  for (let round = 0; round < 12; round += 1) {
    let added = 0;
    for (const file of await files(clientRoot)) {
      const source = await readFile(file, 'utf8').catch(() => '');
      for (const [, specifier] of source.matchAll(IMPORT)) {
        const relative = specifier.startsWith('./ui/')
          ? `components/ui/${specifier.slice('./ui/'.length)}`
          : specifier.slice('@/'.length);
        if (await resolveIn(clientRoot, relative)) continue;
        const source = await resolveIn(templateClient, relative);
        if (!source) continue; // not the template's to give; the inventory gate reports it
        const target = path.join(clientRoot, path.relative(templateClient, source));
        await mkdir(path.dirname(target), { recursive: true });
        await copyRestored(source, target);
        copied.push(path.relative(clientRoot, target));
        added += 1;
      }
    }
    if (added === 0) break;
  }
  return copied;
}
