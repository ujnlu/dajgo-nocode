// Fixture authoring, in forge's own vocabulary.
//
// The scaffold stops for one genuinely model-shaped step: the pack declares each
// entity's states, and somebody has to write records that are plausible for this
// business. Forge used to answer that by returning the upstream handoff verbatim --
// including `afterAuthoringCommand: node .../manus-app-workflow.mjs plan-ui`. A run
// followed that thread into the compiler-led pipeline, reached `next-batch`, and
// died on `PAGE_FAMILY_PLAN_INVALID: large apps require 6-10 page families`, a gate
// belonging to a flow forge does not use.
//
// Emitting another pipeline's commands is how a run ends up in another pipeline. The
// step is real; the vocabulary has to be this one's.
//
// `--apply` then went on calling `plan-ui` internally, which is the same coupling one
// layer down, and it cost the same thing twice:
//
//   - `forge extend` adds a View, `plan-ui` runs `validatePageFamilyPlan`, and the run
//     dies on `PAGE_FAMILY_PLAN_INVALID: unassigned Views resident-roster, ...`.
//     Satisfying that gate means authoring a semanticVariant -- taskTopology,
//     primaryDecision, two decisionSignals -- per added View, in a taxonomy forge does
//     not use, does not read, and whose only other artifact points at the `Home.tsx`
//     forge deletes.
//   - the request was read from `planning-brief.json`, frozen at scaffold. On a run
//     where pruning left 3 Views and `extend` added 6, it asked for seed data for 2 of
//     9 entities and the other 7 opened empty.
//
// So the fixture half is done here, against the contract as it stands now:
// `createFixturePlan` from the live `final-app-definition.json` says which entities
// are rendered, `applyPlanningResponse` merges the authored records in, and
// `validateFixturePlan` is the same gate `plan-ui` would have run -- minus the page
// families, the style architecture and the UI-plan receipt, none of which forge reads.

import { rm, writeFile } from 'node:fs/promises';
import { fieldLine } from './render-brief.mjs';
import path from 'node:path';
import { readJson } from './read-json.mjs';
import { assetPaths } from './lib/assets.mjs';

const CONTRACT = 'industry/final-app-definition.json';
const PLAN = 'industry/fixture-plan.json';
const BRIEF = 'industry/planning-brief.json';
const RESPONSE = 'industry/planning-response.json';

// A multi-value field holds a list, and a list is never a member of its own option set.
//
// `allowed.has(value)` against `["无"]` is false however legal the contents are -- Set
// membership on an array is by identity -- and the message interpolated that same array
// into `"${value}"`, which renders as `无`. So a fixture whose every value was declared
// got refused with `MenuItem.allergens="无" is outside its declared options (...|无)`:
// a sentence that contradicts itself, twelve of them in one payload, none of them
// naming anything to change. Reported from a Mac run.
//
// Read off the value, not off the declared type. A contract that omits `type` on a
// multi-value field is common, and deciding list-ness from the type would turn today's
// false refusal into a differently-worded one. The list is right there in the record.
// Distinct problems, and an honest count of what did not fit.
//
// The messages carry no record identity, so one malformed field in a six-record fixture
// produced six indistinguishable copies of the same sentence -- and the cap is twelve, so
// a payload that looked like twelve problems was four problems and eight repeats. Whatever
// the cap then cut went unmentioned, which reads as "that is all of them": the run fixes
// twelve, reruns, and meets a set it was never told existed.
export function reportedProblems(problems, limit) {
  const distinct = [...new Set(problems)];
  return {
    problems: distinct.slice(0, limit),
    ...(distinct.length > limit ? { omitted: distinct.length - limit } : {}),
  };
}

function closedSetProblems(entity, field, value, allowed) {
  const outside = member => !allowed.has(member);
  const say = member => `${entity}.${field}="${member}" is outside its declared options `
    + `(${[...allowed].join('|')})`;
  return (Array.isArray(value) ? value.filter(outside).map(say) : outside(value) ? [say(value)] : []);
}

const PLACEHOLDER = /^(?:demo|qa|sample|test|placeholder)[-_]|[-_]state[-_]\d+$/iu;
const ATTEMPTS = 'industry/.fixture-attempts.json';

// How many times `--apply` has come back with this same code, and what to say once
// repeating it has stopped being a strategy.
//
// A measured run hit `FIXTURES_INVALID` eight times in six minutes over a coverage
// check it could not satisfy from any file it controlled, then stopped trying and
// authored pages instead. The app shipped on the bootstrap's seeds and every later
// gate passed. Nothing in the eight identical replies said "this is the third time",
// and nothing said what forge would do about it -- so the cheapest reading available
// was that fixtures are optional.
async function attemptCounter(root, code) {
  const file = path.join(root, ATTEMPTS);
  if (!code) return rm(file, { force: true }).then(() => 0, () => 0);
  const previous = await readJson(file);
  const count = previous?.code === code ? (previous.count ?? 0) + 1 : 1;
  await writeFile(file, `${JSON.stringify({ code, count }, null, 2)}\n`).catch(() => {});
  return count;
}

function ordinal(count) {
  const tens = count % 100;
  if (tens >= 11 && tens <= 13) return `${count}th`;
  return `${count}${['th', 'st', 'nd', 'rd'][count % 10] ?? 'th'}`;
}

function stuck(code, count) {
  if (count < 3) return {};
  return {
    attempt: count,
    stuck:
      `\`${code}\` for the ${ordinal(count)} time. Rewriting the same file again is not the next `
      + 'move: read what the check actually compares. `forge explain ' + code + '` and '
      + '`forge fixtures <root>` (no flags) print the request as it stands now, including '
      + 'the identity field each relationship is matched on — which is usually not the '
      + 'field the records are keyed by.',
    doNotRouteAround:
      'Fixtures are not an optional stage. `forge verify` fails on a plan that still holds '
      + 'bootstrap seeds, so an app authored past this point is not deliverable — it renders '
      + '`${label}演示1` where the business data belongs.',
  };
}

async function upstream(module) {
  const { scripts } = await assetPaths();
  return import(path.join(scripts, module));
}

// What still needs authoring, from the contract the app is compiled from rather than
// from the brief that was written before `extend` touched it.
// The entities a relation points at, which no View renders.
//
// `createFixturePlan` builds the plan from the entities some View names, which is right
// for what a page lists and wrong for what a form picks from: a relation field renders as
// a Select over the target's records, so a target with no records is an empty Select on a
// form the product cannot be used without. `forge extend` is where this arrives -- adding
// an entity does not add a View for it, and the shared entities of a two-product request
// (the stores, tables and meal periods both halves read) are exactly that shape.
//
// Measured: a run split a toB/toC restaurant request into two roots, extended the consumer
// root with RestaurantStore, DiningTable and MealPeriod, and got a fixture request naming
// two entities. It authored all five anyway -- correctly, they are what the booking form
// picks from -- and `--apply` answered `pending entities RestaurantStore, DiningTable,
// MealPeriod` on every attempt while silently discarding those three record sets, because
// a name in `pendingEntityNames` that the plan has no entry for can never be resolved.
// Asking for them is the half that makes the answer possible; the clamp at the apply site
// is the half that makes a wrong answer a no-op instead of a dead end.
function relationTargetEntries(definition, carried, fixtureIdentity, stateFieldOf) {
  const declared = new Map((definition.app?.entities ?? []).map(entity => [entity.name, entity]));
  const wanted = new Set();
  for (const name of carried) {
    for (const field of declared.get(name)?.fields ?? []) {
      const target = field.relationEntity;
      if (typeof target !== 'string' || carried.has(target) || !declared.has(target)) continue;
      wanted.add(target);
    }
  }
  return [...wanted].map(name => {
    const entity = declared.get(name);
    // The same resolver `createFixturePlan` uses, passed in rather than re-derived: this
    // entry and that one describe the same entity's lifecycle, and a second copy of the
    // predicate is how they came to disagree.
    const stateField = stateFieldOf(entity);
    const options = (entity.fields ?? []).find(field => field.name === stateField)?.options ?? [];
    return {
      entity: name,
      identityField: fixtureIdentity(entity),
      stateField,
      expectedStates: options
        .map(option => (typeof option === 'string' ? option : option?.value ?? option?.label))
        .filter(Boolean),
      mode: 'pending',
      records: [],
      // Said on the entry itself, because the request otherwise gives no reason why an
      // entity with no page of its own is being asked for.
      neededFor: 'no View renders this entity; it is what a relation field on a rendered '
        + 'entity picks from, and an empty Select is a form that cannot be submitted.',
    };
  });
}

// The entities a real attachment gives no evidence for, once one has been imported.
//
// `forge data <root> <zip> --apply` (`ingest.mjs`) maps zip files to entities by hand,
// one `sources` entry per file the business's own export actually holds — a real
// audit trail would be a file in it. An entity outside that mapping has no source
// behind it at all, so the ordinary "write plausible records" fallback below invents a
// page's worth of narrative that reads as this business's history and is not: a
// generated municipal-services product once shipped an "操作审计" (operation audit)
// page whose one flagged row read "飞书开放接口返回 429 频率限制，待办推送未送达" — a
// specific, plausible-sounding integration failure that never happened, because
// nothing about this business's real export said anything about Feishu at all.
// `empty-state` is the honest surface for that entity until its own source exists,
// the same call the provider-blocked rule above already makes for personal data the
// local provider will not seed.
//
// Scoped to entities a View actually renders (`renderedEntityNames`, not
// `expected.entities`, which also carries relation targets): a relation target with no
// records is a Select nothing can pick from, and an unusable form is worse than
// content this rule exists to prevent.
//
// `rowCount`, which is the key `tabular-data-pipeline.mjs` actually writes. This function
// asked for `file.rows` — a key nothing has ever written into that file — so `Number(
// undefined) > 0` was false for every file of every attachment, `files` was always empty,
// and this rule **has never once fired**. Everything above it is the argument for a branch
// no run reached: measured on a 25-file archive whose import receipt, summary and mapping
// were all on disk and correct, the rule returned `null` and five uncovered entities were
// seeded with invented records anyway. The reader of a dead guard cannot tell it from a
// guard that had nothing to say, which is why the count below is asserted in a test rather
// than trusted from the shape of the file.
async function zipUncoveredEntities(root, renderedEntityNames) {
  const summary = await readJson(path.join(root, '.manus/tabular-data-summary.json'));
  const files = (summary?.files ?? [])
    .filter(file => Number(file?.rowCount ?? file?.rows) > 0);
  if (files.length === 0) return null;
  const mapping = await readJson(path.join(root, 'industry/data-mapping.json'));
  const mapped = new Set((mapping?.sources ?? []).map(source => source?.entity).filter(Boolean));
  return new Set([...renderedEntityNames].filter(name => !mapped.has(name)));
}

async function pendingState(root) {
  const definition = await readJson(path.join(root, CONTRACT));
  if (!definition) {
    return { blocked: `no ${CONTRACT} under ${root}. Run \`forge scaffold\` first.` };
  }
  const {
    createFixturePlan,
    fixtureIdentityField: fixtureIdentity,
    fixtureModeConstraint,
    stateFieldOf,
  } = await upstream('generation-governance.mjs');
  const built = createFixturePlan(definition);
  const expected = {
    ...built,
    entities: [
      ...built.entities,
      ...relationTargetEntries(definition, new Set(built.entities.map(entry => entry.entity)), fixtureIdentity, stateFieldOf),
    ],
  };
  const zipUncovered = await zipUncoveredEntities(root, new Set(built.entities.map(entry => entry.entity)));
  const existing = await readJson(path.join(root, PLAN));
  const settled = new Map(
    (existing?.entities ?? [])
      .filter(entry => entry.mode && entry.mode !== 'pending')
      .map(entry => [entry.entity, entry]),
  );
  const byName = new Map((definition.app?.entities ?? []).map(entity => [entity.name, entity]));
  // Which fields count as media is a property of the *views*, not the entity: a field
  // is media when some View names it as its image, media, thumbnail or cover slot.
  const mediaFields = new Map();
  for (const view of definition.app?.views ?? []) {
    if (!view?.entity) continue;
    const named = [view.imageField, view.mediaField, view.thumbnailField, view.coverField]
      .filter(value => typeof value === 'string' && value.trim().length > 0);
    if (named.length === 0) continue;
    const current = mediaFields.get(view.entity) ?? new Set();
    for (const field of named) current.add(field.trim());
    mediaFields.set(view.entity, current);
  }
  const pending = expected.entities
    .filter(entry => !settled.has(entry.entity))
    .map(entry => ({
      ...entry,
      label: byName.get(entry.entity)?.label ?? entry.entity,
      // The validator's per-entity verdict, printed where the mode is chosen. The mode
      // rules below are written as principles, and a principle generalises: a memorial
      // run applied "empty-state is for what a visitor submits" to four visitor-facing
      // entities and `--apply` returned all four as "publicly readable directory entity
      // requires initial records" — the constraint was computable before the response
      // was written, and now it is written into the request instead.
      ...(() => {
        const constraint = fixtureModeConstraint(definition, byName.get(entry.entity));
        // The attachment's own verdict about this entity: rows were imported for this app
        // and none of them are about it.
        const uncovered = zipUncovered?.has(entry.entity)
          ? {
            mode: 'empty-state',
            why: 'a raw-data attachment was imported for this app (`forge data`) and no '
              + 'source in it maps to this entity — inventing records for it would present '
              + 'fabricated content as this business\'s own data',
          }
          : null;
        // …and it outranks a constraint that asks for records, which it did not used to.
        //
        // `??` gave the uncovered rule the *last* word only when nothing else spoke, and
        // something almost always does: `fixtureModeConstraint` answers `initial-data` for
        // every operator-managed entity — anything with a lifecycle a role is granted — on
        // the ground that an empty board leaves its transitions unverified. That is a real
        // argument about a demo, and it loses to a real argument about the truth: when the
        // person handed over their own data, an entity that data says nothing about has no
        // records, and six invented 合同审批 rows are this business being told a story about
        // itself.
        //
        // Measured on a delivered 行政成本 console. The request said 「如果存在业务诉求，但是
        // 没有实际数据，就显示空内容」, a 25-file archive covered 24 of its 29 entities, and
        // `fixtures --apply` seeded the other five anyway. The run answered it by editing
        // `industry/fixture-plan.json` by hand — a file whose own `--apply` help says edits
        // there do not reach the seeder — and then had to do it again after **every one of
        // seven `redomain`s**, because a rescaffold re-plans and the five went back to
        // `pending` each time. That loop is most of the difference between that run's
        // fifteen-minute budget and the twenty-eight minutes it took.
        //
        // Scoped by construction, not by judgement: `zipUncoveredEntities` returns null
        // unless an attachment with rows was actually imported, and never names an entity a
        // `sources` entry maps. A product with no attachment reaches none of this, and one
        // with an attachment keeps every constraint over the entities the attachment feeds.
        //
        // An `empty-state` constraint keeps its own sentence: it and this one agree on the
        // mode, and the provider's reason is the more specific of the two.
        const chosen = constraint?.mode === 'empty-state' ? constraint : (uncovered ?? constraint);
        return chosen ? { modeRequired: chosen.mode, modeWhy: chosen.why } : {};
      })(),
      // Only the fields a record can be *rejected* over: a value outside a closed
      // option set is the failure this request exists to prevent, and the option sets
      // are not derivable from anything else here.
      //
      // The full line -- `fullName:text!  slug:text!  mainPhoto:image  …` -- used to be
      // here, byte-identical to the one `brief.md` printed minutes earlier and still on
      // disk. Restating a file the reader can re-read is not a safety net, it is 180
      // tokens; `fieldsFrom` below says where the whole list is.
      fields: (byName.get(entry.entity)?.fields ?? [])
        .filter(field => Array.isArray(field.options) && field.options.length > 0)
        .map(fieldLine).join('  '),
      // The same fields as data, for the checks. `fields` above is a display string —
      // and `fixtureProblems` read its options off `fields`, so the moment it became a
      // string the closed-option check stopped finding anything and said so to nobody.
      // The unit test missed it because it hand-builds its `pending`; a real run is
      // what surfaced it. Stripped before the request is printed.
      fieldContracts: byName.get(entry.entity)?.fields ?? [],
      // The fields a View renders as its image/media slot. `validateFixturePlan`
      // requires a non-empty value on *every* record for these, and the request said
      // only "use distinct media for distinct records" -- a style note, not the rule
      // it is. A response that follows the request exactly comes back as
      // `FIXTURE_PLAN_INVALID: <Entity>.<field> requires non-empty media for every
      // initial record`, after the whole set has been written.
      ...(mediaFields.get(entry.entity)?.size > 0
        ? { mediaRequired: [...mediaFields.get(entry.entity)] }
        : {}),
    }));
  // Every rendered entity, with the already-authored records carried through, so the
  // plan the response merges into is complete before `validateFixturePlan` reads it.
  const base = {
    ...expected,
    entities: expected.entities.map(entry => settled.get(entry.entity) ?? entry),
    pendingEntityNames: pending.map(entry => entry.entity),
  };
  // Relationships are part of the request, not an afterthought. `validateFixturePlan`
  // requires a coverage link for every relationship whose source entity ships records,
  // and a request that does not mention them produces a fixture set that is rejected
  // for something the author was never asked to write. It stayed invisible while only
  // two entities were rendered -- `createFixturePlan` keeps relationships whose *both*
  // ends are rendered, and those two had none between them.
  const covered = relationshipIndex((existing?.relationships ?? [])
    .filter(relation => (relation.coverage ?? []).length > 0));
  const identityOf = new Map(expected.entities.map(entry => [entry.entity, entry.identityField]));
  const relationships = expected.relationships
    .filter(relation => !covered(relation))
    .map(relation => ({
      key: relation.key,
      sourceEntity: relation.sourceEntity,
      targetEntity: relation.targetEntity,
      ...(relation.sourceField ? { sourceField: relation.sourceField } : {}),
      sourceRecordIdField: identityOf.get(relation.sourceEntity) ?? null,
      targetRecordIdField: identityOf.get(relation.targetEntity) ?? null,
      coverage: [],
    }));
  // Re-keyed onto the relationship the plan is being rebuilt around. A carried entry keeps
  // whatever key the plan that wrote it used, and the next round asks the *current* key for
  // it -- which is how a plan carried across a re-derive answered every lookup with a miss.
  base.relationships = expected.relationships
    .map(relation => { const match = covered(relation); return match ? { ...match, key: relation.key } : relation; });
  return { definition, pending, relationships, base, settled: [...settled.keys()] };
}

// `only` narrows the request to named entities and the relationships that touch
// them. It exists because the alternative was observed: a run wanted the plan for
// three entities out of a large app, reached for `jq` against
// `industry/fixture-plan.json`, and wrote
//
//   .entities[] | select(…), .relationships[] | select(…)
//
// which jq parses as `.entities[] | (select(…), .relationships[] | select(…))` --
// `,` binds looser than `|` -- so it asked each *entity* for `.relationships`, got
// null, and failed with `Cannot iterate over null`. It then ran the same command
// twice more and changed a key name rather than the parenthesisation, and the harness
// stopped it as an error loop. Three turns spent, nothing learned, and the answer was
// a projection this command already owned.
// An attachment that was profiled and never imported.
//
// `forge data <root> <file>` copies the source under `industry/offline-data/input/` and
// profiles it into a summary carrying at most three redacted sample rows per file --
// three, because the samples are most of the profile's size and three is enough to decide
// which column is the identity and what its values look like. Those three exist for the
// model to read. `forge data <root> --apply` is what imports every row, and it gates
// itself on the count: summary rows, source rows and materialized rows have to be one
// number.
//
// Nothing connected the two stages. A run profiled an 80-row employee sheet, read the
// three samples, came here, hand-authored three plausible records, and shipped a product
// whose 员工名录 read `共 3 条记录` while the other 80 sat in `industry/offline-data/input/`
// untouched. Every gate passed: the plan was filled, the records looked real, the browser
// pass found three rows and three rows rendered. The three the model was shown became the
// three the product had.
//
// So the two stages know about each other here.
async function unimportedAttachment(root) {
  const summary = await readJson(path.join(root, '.manus/tabular-data-summary.json'));
  if (!summary) return null;
  const files = (summary.files ?? []).filter(file => Number(file?.rows) > 0);
  if (files.length === 0) return null;
  const mapping = await readJson(path.join(root, 'industry/data-mapping.json'));
  const plan = await readJson(path.join(root, 'industry/fixture-plan.json'));
  const imported = new Set((plan?.entities ?? [])
    .filter(entry => entry.mode === 'initial-data' && (entry.records ?? []).length > 0)
    .map(entry => entry.entity));
  const targets = [...new Set((mapping?.sources ?? []).map(source => source?.entity).filter(Boolean))];
  // A mapping whose entities are all imported is the healthy case, and the only one.
  if (mapping && targets.length > 0 && targets.every(entity => imported.has(entity))) return null;
  return {
    rows: files.reduce((total, file) => total + Number(file.rows ?? 0), 0),
    files: files.map(file => `${file.path} (${file.rows} rows)`),
    pending: targets.filter(entity => !imported.has(entity)),
    hasMapping: Boolean(mapping),
  };
}

export async function fixtureRequest(appRoot, { only = [] } = {}) {
  const root = path.resolve(appRoot);
  const wanted = new Set((Array.isArray(only) ? only : [only]).filter(Boolean).map(String));
  const state = await pendingState(root);
  if (state.blocked) return { status: 'blocked', detail: state.blocked };

  const attachment = await unimportedAttachment(root);
  if (attachment) {
    return {
      status: 'blocked',
      detail: `an attachment holding ${attachment.rows} row(s) was profiled and never `
        + `imported: ${attachment.files.join(', ')}`,
      ATTACHMENT_NOT_IMPORTED: 'The profile shows at most three sample rows per file, and '
        + 'they exist for you to read — not to be copied in here as the product\'s data. '
        + 'Authoring records now ships three of them and leaves the rest in '
        + 'industry/offline-data/input/, which is what a product reporting `共 3 条记录` '
        + 'over an 80-row source looks like.',
      ...(attachment.pending.length > 0 ? { entitiesNotImported: attachment.pending } : {}),
      fix: attachment.hasMapping
        ? 'forge data <root> --apply — it imports every row and gates itself on the count, '
          + 'so summary rows, source rows and materialized rows are one number. Then rerun '
          + '`forge fixtures` for whatever the attachment does not cover.'
        : 'Write industry/data-mapping.json from the profile `forge data` printed — one '
          + '`sources` entry per file it should import, a `skip` entry for each file this '
          + 'product does not model — then `forge data <root> --apply`. Nothing this '
          + 'command writes is a substitute for that.',
    };
  }

  if (state.pending.length === 0) {
    return { status: 'not-required', detail: `already authored: ${state.settled.join(', ') || 'nothing rendered'}` };
  }
  const brief = await readJson(path.join(root, BRIEF));
  const fixtures = brief?.fixtures ?? {};
  const shownRelationships = state.relationships.filter(relation =>
    wanted.size === 0
    || wanted.has(relation.sourceEntity)
    || wanted.has(relation.targetEntity));
  // The identity values of an entity the author is *not* being asked to write.
  //
  // An entity scaffold already seeded -- an operational resource, or one carried from an
  // earlier round -- is settled, so it is correctly absent from `entities` below. Its
  // relationships are not: `coverageProblems` requires a link for every relationship
  // whose source ships records, and both halves of a link are identity values. For a
  // settled target the author was being asked for a value it had never been shown, out
  // of a file the request does not mention.
  //
  // Measured on a field-service product: `Technician` was pre-seeded at scaffold,
  // `WorkOrder-Technician-5` and `ServiceVisit-Technician-7` demanded coverage into it,
  // and nothing in the request said what a Technician record is called. `--apply`
  // returned `FIXTURES_INVALID` on both, all twelve authored entities stayed `pending`,
  // and the app opened on bootstrap seeds. The same omission leaves `WorkOrder.technician`
  // unfillable, so the product's central assignment workflow ships with no assignee on
  // any row -- a validator failure and a business defect from one missing disclosure.
  //
  // `coverageProblems` has read the settled half of the record set since the Reservation
  // defect above; this is the same fact told to the author instead of only to the checker.
  // Narrowed to the entities a shown relationship actually names: the settled half can be
  // most of a re-run's plan, and the author needs the ids it is being asked to link to.
  const settledNames = new Set(state.settled ?? []);
  const settledRecordIds = Object.fromEntries(
    [...new Set(shownRelationships
      .flatMap(relation => [relation.sourceEntity, relation.targetEntity])
      .filter(name => settledNames.has(name)))]
      .map(name => {
        const entry = (state.base?.entities ?? []).find(item => item.entity === name);
        const identityField = entry?.identityField ?? null;
        const recordIds = [...new Set((entry?.records ?? [])
          .map(record => record?.[identityField])
          .filter(value => value !== undefined && value !== null && value !== ''))];
        return [name, { identityField, recordIds }];
      })
      .filter(([, disclosure]) => disclosure.recordIds.length > 0),
  );
  return {
    status: 'authoring-required',
    write: path.join(root, RESPONSE),
    referenceDate: fixtures.referenceDate ?? null,
    rules: [
      ...(fixtures.qualityRules ?? []),
      'One record per declared state, and the identity field must read like a real '
        + 'record of this business -- not `demo-*`, `sample-*`, or `<seed>-state-2`.',
      'A value for a field with declared options must come from those options.',
      'A field listed in an entity\'s `mediaRequired` needs a non-empty, distinct value on '
        + 'every record: a View renders it as an image, and a blank one is rejected.',
      // The browser pass blocks on a remote asset it cannot fetch -- `<host><path> could
      // not be loaded (...); serve this asset from the app instead of a remote host` --
      // and only the template's own font hosts are exempt. A recorded run seeded ten
      // records with Unsplash URLs; the network happened to be up, so it passed, and the
      // same fixtures in a sandbox without DNS fail every route at once for a reason that
      // has nothing to do with the pages.
      'A media value is fetched by the browser pass, and a host it cannot reach fails '
        + 'every route that renders the record. Use a URL you know resolves, or put the '
        + 'file under the app and reference it by path.',
      'Set each entity\'s `mode`. An entity below carrying `modeRequired` has no choice: '
        + 'the plan validator accepts exactly that mode for it, `modeWhy` says why, and '
        + 'the verdict is per entity — it does not generalise to its neighbours. For the '
        + 'rest, `initial-data` is the answer for anything a page lists: every View over '
        + 'the entity opens on its empty state without it, and a console of those reads as '
        + 'a product that does not work — 当前没有记录 under a table, under a search box, '
        + 'under a column of controls that never render because there is no row to render '
        + 'them on. `empty-state` is for the entity that holds what a visitor submits and '
        + 'would otherwise ship fabricated personal records. `pending` is the unanswered '
        + 'state and is rejected.',
      ...(state.relationships.length > 0
        ? ['Every relationship below needs at least one coverage link, written as '
          + '`{"sourceRecordId": "<the source record\'s identity value>", "targetRecordId": '
          + '"<the target record\'s identity value>"}`. An entity set to `empty-state` is '
          + 'exempt and must declare none.']
        : []),
      ...(Object.keys(settledRecordIds).length > 0
        ? ['A relationship below can name an entity that is not in `entities` -- it was '
          + 'already seeded and needs no records from you. `settledRecordIds` lists what '
          + 'those records are called; a link into one of them, and a relation field '
          + 'pointing at one, must use a value from there. Inventing one is rejected as '
          + '"is not a <Entity> record".']
        : []),
    ],
    // Nested under `fixtures`, which is where the response is read from. The upstream
    // template is a bare `{mode, entities}` and forge handed it over unchanged; a
    // response written to match it passed forge's own validation, reached the merge,
    // and left every entity `pending` -- because the merge reads
    // `response.fixtures.entities`, found nothing there, and the records were dropped
    // on the floor. The envelope was the defect, and it was forge's own instruction.
    // One entity, not all of them. The envelope is what the defect was about, and one
    // example carries it; repeating it per pending entity restated `entities` below in
    // a second shape and cost 506 tokens to say the same thing twice.
    template: {
      schemaVersion: 1,
      mode: 'ai-authored-data',
      fixtures: {
        entities: [
          {
            entity: state.pending[0]?.entity ?? '<Entity>',
            identityField: state.pending[0]?.identityField ?? '<field>',
            stateField: state.pending[0]?.stateField ?? null,
            expectedStates: state.pending[0]?.expectedStates ?? [],
            // A real value, not a placeholder vocabulary. The example carried
            // `mode: 'authored'` for one revision -- a word the validator has never
            // accepted -- so a response written exactly as shown was rejected as
            // `FIXTURE_PLAN_INVALID: <Entity>.mode must be initial-data or empty-state`,
            // and the rules two fields up said so all along. An example that
            // contradicts the rule beside it is worse than no example.
            mode: 'initial-data',
            records: [{ '<identityField>': '<value>', '…': '…' }],
          },
        ],
        // `coverage` is a list of *links*, not of ids. The request published the key
        // and the two field names and left the element shape to be guessed; a flat
        // list of source ids validates as `sourceRecordId "undefined" is not a
        // record`, twelve times, after the whole response has been written.
        relationships: state.relationships.slice(0, 1).map(relation => ({
          ...relation,
          coverage: [{ sourceRecordId: '<source identity>', targetRecordId: '<target identity>' }],
        })),
      },
      note: 'One entry per entity in `entities` below, and one per entry in '
        + '`relationships`. `mode` is `initial-data` or `empty-state` per the rules above; '
        + '`pending` is the unanswered state and is rejected.',
    },
    // `fieldContracts` is for the checks, not for the reader: the same fields are
    // already one line above as `fields`, and printing both is paying twice.
    entities: state.pending
      .filter(entity => wanted.size === 0 || wanted.has(entity.entity))
      .map(({ fieldContracts, ...printed }) => printed),
    // Where the rest of each entity's fields are. The brief is on disk and was written
    // by the scaffold that produced this contract, so it cannot be stale — and the
    // compaction above is only honest if it says what it left out.
    fieldsFrom: 'forge/brief.md § Entities — the `fields:` line under each entity. Only the '
      + 'closed option sets are repeated above, because a value outside one is what a record '
      + 'gets rejected for.',
    ...(shownRelationships.length > 0 ? { relationships: shownRelationships } : {}),
    ...(Object.keys(settledRecordIds).length > 0 ? { settledRecordIds } : {}),
    // A filter that silently matches nothing reads as "these entities need no
    // fixtures", which is the opposite of what an unknown name means.
    ...(wanted.size > 0
      ? {
        filteredTo: [...wanted],
        ...(() => {
          const known = new Set(state.pending.map(entity => entity.entity));
          const missing = [...wanted].filter(name => !known.has(name));
          return missing.length > 0
            ? {
              WARNING: `not pending: ${missing.join(', ')}. Either already authored, or `
                + `not an entity in this contract. Pending: ${state.pending.map(e => e.entity).join(', ')}`,
            }
            : {};
        })(),
      }
      : {}),
    then: 'forge fixtures <root> --apply',
  };
}

// The pending set as `applyFixtures` builds it, for tests that would otherwise
// hand-build one and validate against a shape production does not use.
export async function pendingEntitiesForTest(appRoot) {
  return (await pendingState(path.resolve(appRoot))).pending ?? [];
}

export function fixtureProblems(response, pendingEntities) {
  const problems = [];
  const byName = new Map((pendingEntities ?? []).map(entity => [entity.entity, entity]));
  const MODES = ['initial-data', 'demo', 'empty-state'];
  for (const entry of response?.fixtures?.entities ?? response?.entities ?? []) {
    const declared = byName.get(entry.entity);
    if (!declared) continue;
    // Reported here rather than left to the merge, which answers with the upstream
    // code and no clue that the word came from forge's own example. Not a `continue`:
    // an envelope mistake must not swallow the record-quality findings, or the author
    // fixes the mode and spends a second round learning the records were wrong too.
    if (entry.mode !== undefined && !MODES.includes(entry.mode)) {
      problems.push(`${entry.entity}: mode "${entry.mode}" is not one of ${MODES.join(', ')}`);
    }
    const records = entry.records ?? [];
    // `modeRequired` used to be advisory only -- printed in the request, enforced two
    // rounds later by the upstream plan validator, which cannot see the zip-coverage
    // rule below at all (it has no idea a `forge data` mapping exists). Checked here,
    // a mismatch is caught in the same round the response is written, for either
    // direction: an entity the zip gives no evidence for handed `initial-data` records
    // anyway, or one the local provider seeds handed `empty-state` and shipped with a
    // blank page.
    if (declared.modeRequired === 'empty-state' && entry.mode !== 'empty-state') {
      problems.push(
        `${entry.entity}: mode must be "empty-state" here — ${declared.modeWhy}. `
        + `{"entity":"${entry.entity}","mode":"empty-state","reason":"<why, from modeWhy above>"}`,
      );
      continue;
    }
    if (declared.modeRequired === 'initial-data' && entry.mode === 'empty-state') {
      problems.push(
        `${entry.entity}: mode cannot be "empty-state" here — ${declared.modeWhy}. Author `
        + 'initial-data records instead.',
      );
      continue;
    }
    // `empty-state` is an authored answer, not an omission, and it is the answer the
    // upstream plan validator *demands* for a private or transactional ToC entity:
    // `FIXTURE_PLAN_INVALID: Reservation is a private or transactional ToC entity that
    // the local provider does not seed; use empty-state`. This gate used to require
    // records from every entry whatever its mode, so a recorded run met the two rules
    // head-on -- author records for Reservation and the plan refuses them, declare it
    // empty-state and this refuses the absence -- with no third move. What an empty-state
    // entry does owe is the reason, which is the one thing upstream asks of it, and
    // saying so here beats a second round to learn it. `coverageProblems` below already
    // reads the mode this way.
    if (entry.mode === 'empty-state') {
      if (records.length > 0) {
        problems.push(
          `${entry.entity}: empty-state seeds nothing, so the records here are dropped in `
          + 'silence — remove them, or switch the mode to initial-data if they should ship',
        );
      }
      if (!String(entry.reason ?? '').trim()) {
        problems.push(
          `${entry.entity}: empty-state needs a \`reason\` saying why this entity ships with `
          + 'no records — put it on this entity\'s entry, beside `mode`: '
          + `{"entity":"${entry.entity}","mode":"empty-state","reason":"<why>"}`,
        );
      }
      continue;
    }
    if (records.length === 0) {
      problems.push(`${entry.entity}: no records authored`);
      continue;
    }
    const identityField = declared.identityField;
    const stateField = declared.stateField;
    const options = new Map(
      (declared.fieldContracts ?? declared.fields ?? [])
        .filter(field => Array.isArray(field.options) && field.options.length > 0)
        .map(field => [
          field.name,
          new Set(field.options.map(option => option?.value ?? option)),
        ]),
    );
    const seenStates = new Set();
    for (const record of records) {
      const identity = record?.[identityField];
      if (!identity || String(identity).trim() === '') {
        problems.push(`${entry.entity}: a record has no ${identityField}`);
      } else if (PLACEHOLDER.test(String(identity))) {
        problems.push(
          `${entry.entity}: ${identityField}="${identity}" is a placeholder, not a record `
          + 'of this business',
        );
      }
      for (const [field, allowed] of options) {
        const value = record?.[field];
        if (value === undefined || value === null) continue;
        problems.push(...closedSetProblems(entry.entity, field, value, allowed));
      }
      if (stateField && record?.[stateField]) seenStates.add(record[stateField]);
    }
    for (const state of declared.expectedStates ?? []) {
      if (!seenStates.has(state)) problems.push(`${entry.entity}: no record in state "${state}"`);
    }
    for (const field of declared.mediaRequired ?? []) {
      const missing = records.filter(record => {
        const value = record?.[field];
        return value === undefined || value === null || String(value).trim() === '';
      }).length;
      if (missing > 0) {
        problems.push(
          `${entry.entity}.${field}: ${missing} of ${records.length} records have no value, and a `
          + 'View renders it as media — every initial record needs one, each distinct',
        );
      }
    }
  }
  return problems;
}

// The relationship half of the same check. Reported here rather than left to
// `validateFixturePlan` for the reason every other check in this file exists: the
// upstream message names the relationship key, and the author needs to know which
// identity values it wanted.
// Find a relationship's entry in a list that may have been written under a different
// naming scheme, or under the same scheme before something renumbered it.
//
// A relationship's key used to be its *position* in the rendered list, so declaring one new
// relationship renumbered every key after it -- and coverage is carried between rounds by
// key. A run that added one field to one entity was answered with 12 `needs at least one
// coverage link`, none of which named a link its author had failed to write; the repair
// was a hand-written script that rebuilt the indices. Keys are derived from the
// relationship's own shape now, which fixes the renumbering, and this exists for the plans
// already on disk under the old scheme -- and for the reverse, a plan written under the new
// one being read by an older definition.
//
// Key first, because an author-declared `id` means what it says and two relationships can
// legitimately share a shape. The shape is `source -> field -> target`, which is the same
// triple `coverageProblems` checks the links against, so a fallback match cannot claim a
// relationship whose ends differ.
function relationshipShape(relation) {
  return `${relation?.sourceEntity ?? ''}\u0000${relation?.sourceField ?? ''}\u0000${relation?.targetEntity ?? ''}`;
}

export function relationshipIndex(relationships) {
  const byKey = new Map();
  const byShape = new Map();
  for (const relation of relationships ?? []) {
    if (relation?.key !== undefined && !byKey.has(relation.key)) byKey.set(relation.key, relation);
    const shape = relationshipShape(relation);
    // Only when the shape names exactly one entry. Two relationships sharing a shape make
    // the fallback ambiguous, and a wrong link is worse than a missing one.
    byShape.set(shape, byShape.has(shape) ? null : relation);
  }
  return (relation) => byKey.get(relation?.key) ?? byShape.get(relationshipShape(relation)) ?? undefined;
}

export function coverageProblems(response, state) {
  const problems = [];
  // A relationship has two ends, and after the first `--entity` batch one of them is
  // usually settled: its records are in the plan on disk, not in the response being
  // checked. Reading identities out of the response alone reported every link into an
  // already-authored entity as `sourceRecordId "林女士" is not a Reservation record`
  // -- against a response whose Reservation records were named exactly that. Nothing
  // the author could write satisfied it, because the set it was checked against was
  // empty; an observed run spent eight `--apply` attempts on that and shipped the
  // seeded placeholder data instead. The settled half of the plan is part of the
  // record set, so read both.
  const settled = new Map(
    (state.base?.entities ?? []).map(entry => [entry.entity, entry]),
  );
  const authored = new Map(
    (response?.fixtures?.entities ?? []).map(entry => [entry.entity, entry]),
  );
  const modes = new Map(
    [...new Set([...settled.keys(), ...authored.keys()])]
      .map(name => [name, (authored.get(name) ?? settled.get(name))?.mode]),
  );
  // And the identity field comes from whichever half declares it. `state.pending`
  // holds only the entities still unauthored, so looking it up there returned
  // `undefined` for exactly the settled entities above, and `record[undefined]` is
  // how a full record set reads as empty.
  const identities = new Map(
    [...modes.keys()].map(name => {
      const field = state.pending.find(item => item.entity === name)?.identityField
        ?? settled.get(name)?.identityField;
      const records = [
        ...(authored.get(name)?.records ?? []),
        ...(settled.get(name)?.records ?? []),
      ];
      return [name, new Set(records.map(record => record?.[field]).filter(Boolean))];
    }),
  );
  const links = relationshipIndex(response?.fixtures?.relationships ?? []);
  for (const relation of state.relationships ?? []) {
    const sourceMode = modes.get(relation.sourceEntity);
    const coverage = links(relation)?.coverage ?? [];
    if (sourceMode === 'empty-state') {
      if (coverage.length > 0) {
        problems.push(
          `${relation.key}: ${relation.sourceEntity} is empty-state and must declare no coverage`,
        );
      }
      continue;
    }
    // The same rule on the other end of the arrow, which was missing. `empty-state` is
    // the planner refusing to invent records for an entity that belongs to a person -- a
    // `Customer`, a `CustomOrder` -- and a link *into* one of those is exactly as
    // unwritable as a link out of one. Checked on the source only, this stage
    // contradicted itself: the planner forces `Customer` to `empty-state`, then this
    // demanded "at least one coverage link ... to Customer.name", and a 12-entity
    // furniture catalogue with seven such relationships had no move that satisfied both --
    // every `--apply` returned FIXTURES_INVALID and the product could not be generated at
    // all. Same phrasing as the source case so `explain` answers both.
    const targetMode = modes.get(relation.targetEntity);
    if (targetMode === 'empty-state') {
      if (coverage.length > 0) {
        problems.push(
          `${relation.key}: ${relation.targetEntity} is empty-state and must declare no coverage`,
        );
      }
      continue;
    }
    if (coverage.length === 0) {
      problems.push(
        `${relation.key}: needs at least one coverage link from ${relation.sourceEntity}`
        + `.${relation.sourceRecordIdField} to ${relation.targetEntity}.${relation.targetRecordIdField}`,
      );
      continue;
    }
    for (const link of coverage) {
      if (!identities.get(relation.sourceEntity)?.has(link?.sourceRecordId)) {
        problems.push(`${relation.key}: sourceRecordId "${link?.sourceRecordId}" is not a ${relation.sourceEntity} record`);
      }
      if (!identities.get(relation.targetEntity)?.has(link?.targetRecordId)) {
        problems.push(`${relation.key}: targetRecordId "${link?.targetRecordId}" is not a ${relation.targetEntity} record`);
      }
    }
  }
  return problems;
}

function responseEntityNames(response) {
  const entities = response?.fixtures?.entities ?? response?.entities ?? [];
  return new Set(entities.map(entry => entry?.entity).filter(Boolean));
}

export async function applyFixtures(appRoot) {
  const root = path.resolve(appRoot);
  const state = await pendingState(root);
  if (state.blocked) return { status: 'blocked', detail: state.blocked };

  let response = await readJson(path.join(root, RESPONSE));
  if (!response) {
    // The response is consumed on success, so an absent file means either "not
    // written yet" or "already applied". Saying the first when it is the second sends
    // a run back to redo work that is done.
    if (state.pending.length === 0) {
      return { status: 'ok', alreadyApplied: true, applied: state.settled };
    }
    return {
      status: 'blocked',
      code: 'FIXTURES_NOT_AUTHORED',
      detail: `No ${RESPONSE}. Run \`forge fixtures <root>\` for what to write.`,
    };
  }
  // `fixtureProblems` reads either envelope; the merge reads only the nested one.
  // Accepting a shape here that is dropped one call later is how a run gets a valid
  // fixture set rejected for a reason that names the entity rather than the envelope,
  // so the flat shape is lifted rather than refused.
  if (!response?.fixtures?.entities && Array.isArray(response?.entities)) {
    response = {
      ...response,
      fixtures: { entities: response.entities, relationships: response.relationships ?? [] },
    };
  }
  const problems = [
    ...fixtureProblems(response, state.pending),
    ...coverageProblems(response, state),
  ];
  if (problems.length > 0) {
    return {
      status: 'blocked',
      code: 'FIXTURES_INVALID',
      ...reportedProblems(problems, 12),
      ...stuck('FIXTURES_INVALID', await attemptCounter(root, 'FIXTURES_INVALID')),
    };
  }

  const [{ applyPlanningResponse }, { validateFixturePlan }, { refreshPlatformDatabaseInitialData }] =
    await Promise.all([
      upstream('planning-brief.mjs'),
      upstream('generation-governance.mjs'),
      upstream('compile-database-provider.mjs'),
    ]);
  // Re-apply, not just first-apply. `applyPlanningResponse` replaces an entity only
  // while its name is still in `pendingEntityNames`, and the first successful apply
  // empties that list -- so every later apply merged nothing and still returned
  // `status: ok` with the record set it had not changed. A run that adds a field with
  // `forge extend` after `fixtures`, which the flow explicitly supports, then cannot
  // seed it: the plan reports success, the column stays null on every record, and the
  // page renders an empty slice for a filter the data was supposed to satisfy. The
  // response names the entities it is re-authoring; those are the ones to replace.
  const reauthored = [...responseEntityNames(response)];
  // Clamped to what the plan carries, and never wider.
  //
  // `applyPlanningResponse` clears a pending name by resolving the plan entry of that
  // name, so a name with no entry cannot be cleared by anything the author writes -- and
  // `validateFixturePlan` refuses a plan with any name left pending. Adding every
  // response-named entity here without checking turned "you answered for an entity this
  // plan does not carry" into an unrecoverable block: each retry re-added the name, the
  // records under it were dropped, and the message named entities the request had never
  // asked for. Measured on a two-product restaurant run, three entities, every attempt.
  const carried = new Set((state.base?.entities ?? []).map(entry => entry.entity));
  const unknown = reauthored.filter(name => !carried.has(name));
  const applied = applyPlanningResponse(
    {
      pageFamilyPlan: null,
      fixturePlan: {
        ...state.base,
        pendingEntityNames: [
          ...new Set([...(state.base?.pendingEntityNames ?? []), ...reauthored]),
        ].filter(name => carried.has(name)),
      },
    },
    response,
  ).fixturePlan;
  try {
    validateFixturePlan(applied, state.definition);
  } catch (error) {
    // The upstream code, kept: it names the entity and the rule, which is what the
    // author has to act on. Wrapping it in a forge code would lose both.
    //
    // `validateFixturePlan` reports every problem in the plan rather than the first,
    // and they arrive as a list. Rendered as a list here too: the 600-character
    // truncation below was sized for one problem, and applying it to eight would put
    // the loop back by hiding the ones past the cut.
    const problems = Array.isArray(error?.problems) ? error.problems : null;
    const code = String(error?.message ?? error).split(':', 1)[0];
    return {
      status: 'blocked',
      code,
      ...stuck(code, await attemptCounter(root, code)),
      ...(problems && problems.length > 1
        ? {
          ...reportedProblems(problems, 25),
          next: 'Fix all of them, then rerun `forge fixtures <root> --apply` once. Every '
            + 'problem above was in the plan on this run; rerunning after each single fix '
            + 'is one round per problem for a stage that costs nothing to re-read.',
        }
        : { detail: String(error?.message ?? error).slice(0, 600) }),
    };
  }
  await writeFile(path.join(root, PLAN), `${JSON.stringify(applied, null, 2)}\n`);
  await refreshPlatformDatabaseInitialData({ appRoot: root });
  await rm(path.join(root, RESPONSE), { force: true });
  await attemptCounter(root, null);
  return {
    status: 'ok',
    applied: applied.entities.map(entry => `${entry.entity}:${entry.mode}`),
    ...(state.pending.length === 0 && reauthored.length > 0
      ? { reseeded: reauthored.length }
      : {}),
    // Named rather than dropped in silence. These are entries the response carried for
    // something this contract does not declare -- a typo, or an entity that belongs to
    // the other root of a two-product request. Their records were not seeded, and a run
    // that is not told that will look for them in the product later.
    ...(unknown.length > 0
      ? {
        notInThisContract: unknown,
        note: `the response authored records for ${unknown.join(', ')}, which this `
          + 'contract does not declare. Nothing was seeded for them. If the product needs '
          + `the entity, \`forge extend ${appRoot} --stdin\` adds it and then this seeds `
          + 'it; if it belongs to the other product of a split request, it goes in that '
          + 'root instead.',
      }
      : {}),
  };
}
