// Step 2 of the forge contract: the entities this app is about.
//
// A prompt names some of them. "帮我做个诊所预约系统" names none -- and an app with
// no entities is a brochure, so the sparse case is the normal case rather than the
// error case. The 416 offline packs already hold 1,434 entities that were derived
// once, offline, from real applications; the resolver's job is to pick the pack the
// prompt is about and then say, per entity, whether the prompt asked for it or the
// pack supplied it. That provenance is what lets a later stage prune: a supplement
// is a default, and a default may be dropped, while a prompt-named entity may not.

import path from 'node:path';
import { assetPaths, readIndex } from './lib/assets.mjs';
import { packBundle, readPrecomputed } from './precompute.mjs';

// Below this the prompt cannot have described a domain, so the pack's own entity
// set is the product's scope rather than a suggestion. Matches the main skill's
// sparse threshold so both halves agree on what "sparse" means.
const SPARSE_PROMPT_CHARS = 600;

// A supplemented app should open as a coherent operating loop, not as 78 entities.
// It bounds *supplements* only -- entities the prompt never mentioned. Whatever the
// prompt named is kept whole however many that is, because a cap that silently drops
// something the user asked for is the offline knowledge acting as a ceiling, which is
// the one thing it must never be.
const SUPPLEMENT_CEILING = 8;

// What a prompt that already described its own domain gets on top. Small on purpose,
// and no longer deducted from the ceiling: a detailed prompt naming ten entities used
// to end up with `8 - 10 -> 0` supplements, so describing the product more precisely
// bought fewer of the pack's own dependencies rather than more.
const DETAILED_SUPPLEMENT_BUDGET = 3;

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('en');
}

// An entity is "named by the prompt" when the prompt contains its label, its name, or
// one of the keywords the offline pass recorded for it.
//
// That test used to be `prompt.includes(label)` and nothing else, which is the wrong
// direction for the half of the corpus that is Chinese. Pack labels are compound
// nouns and prompts use the plain word: `逝者纪念档案` is not a substring of a prompt
// that says 逝者, `纪念照片` is not one of a prompt that says 照片. Measured on the
// memorial prompt that names all five of its entities in plain words -- 逝者, 照片,
// 记忆, 评论, 蜡烛, 献花 -- every one of the five came back `pack-supplement`.
//
// That is not a cosmetic mislabel. Provenance is what the whole scope decision runs
// on: a supplement may be pruned and a prompt-named entity may not, and the
// supplement budget shrinks as prompt-named entities grow. Reading `prompt` as
// `pack-supplement` everywhere means the user's own words had no influence on which
// entities the product ends up with.
//
// So the label is also broken into the runs a prompt would actually use.
//
// `keywords` is deliberately *not* one of the terms any more, though it used to be.
// The offline pass fills it differently per pack: `[name, label]` on the memorial
// packs, and on the agriculture pack every field label and every related entity name
// as well -- `CropCycle` carries `田块` because it has a plot field. Matching on that
// made every entity referencing FieldPlot "named by the prompt" the moment the
// prompt said 田块, and the brief then told the model the user had asked for a
// 传感器读数 they never mentioned. Provenance is a claim about the user's words and
// has to stay one; relation closeness is a real signal and already has a home, in
// `rankSupplements`.
export function entityNamedByPrompt(entity, promptText, { ambiguous } = {}) {
  const haystack = normalize(promptText);
  const terms = [entity.entity, entity.label].map(normalize);
  if (terms.some(term => term.length >= 2 && haystack.includes(term))) return true;
  return [...labelGrams(terms)].some(gram => !ambiguous?.has(gram) && haystack.includes(gram));
}

// Generic enough to appear in any prompt of any industry, so a match on one says
// nothing about this entity. `管理`/`系统`/`平台` match every B2B prompt written.
const GENERIC_GRAMS = new Set([
  '管理', '系统', '平台', '服务', '信息', '数据', '记录', '内容', '列表', '详情',
  '中心', '业务', '功能', '页面', '应用', '网站', '在线', '数字', '智能', '综合',
]);

// The two- and three-character runs of a CJK label. `逝者纪念档案` yields 逝者, 纪念,
// 档案 and their three-character neighbours; a prompt saying 逝者 hits the first.
//
// Two characters is the shortest run that carries meaning in Chinese and the longest
// that risks matching by accident, which is what `GENERIC_GRAMS` and the
// discriminative filter in `resolveDomain` are for -- not a longer minimum, because
// most of the words a prompt actually uses are exactly two characters.
export function labelGrams(terms) {
  const grams = new Set();
  for (const term of terms) {
    for (const run of String(term).match(/[\u4e00-\u9fff]{2,}/gu) ?? []) {
      for (const size of [2, 3]) {
        for (let index = 0; index + size <= run.length; index += 1) {
          const gram = run.slice(index, index + size);
          if (!GENERIC_GRAMS.has(gram)) grams.add(gram);
        }
      }
    }
  }
  return grams;
}

// Grams that most of the pack's own entities share. `纪念` is in three of the five
// memorial entities, so a prompt saying 纪念馆 says nothing about which of them it
// meant; `逝者` is in one, and a prompt saying it means that one. Computed over the
// candidate set rather than fixed in a list, because what is discriminative is a
// property of the pack, not of the language.
export function ambiguousGrams(entities) {
  if (entities.length < 3) return new Set();
  const counts = new Map();
  for (const entity of entities) {
    for (const gram of labelGrams([entity.label, entity.entity].map(normalize))) {
      counts.set(gram, (counts.get(gram) ?? 0) + 1);
    }
  }
  const limit = entities.length / 2;
  return new Set([...counts].filter(([, count]) => count > limit).map(([gram]) => gram));
}

export async function resolveDomain({ prompt, searchHint = '', packId = null, localPack = null }) {
  const { scripts } = await assetPaths();
  const [{ resolveIndustryPrompt, promptDeclaresAudience }, candidates] = await Promise.all([
    import(path.join(scripts, 'resolve-industry-prompt.mjs')),
    readIndex('manus-industry-index.jsonl'),
  ]);

  // Narrow the candidate set before scoring, never the scoring itself. A candidate
  // that shares no keyword with the prompt has an empty `matchedTerms` and cannot
  // clear its own `minHits`, so dropping it cannot change which pack wins -- and
  // `tests/forge.test.mjs` asserts that across a spread of prompts rather than
  // taking the argument on faith.
  const scored = packId ? candidates : await prefilter(prompt, searchHint, candidates);
  const resolution = packId
    ? forcedResolution(packId, candidates)
    : localPack
      ? { ...localPackResolution(localPack), generationLocale: await promptLocale(prompt) }
      : resolveIndustryPrompt({ prompt, searchHint, candidates: scored });

  // The resolver reports one qualified pack for a single-audience prompt and a
  // per-audience map for a hybrid one; both shapes reduce to the same list.
  const selectedPacks = [
    ...new Set(
      [
        resolution.selectedIndustryPack,
        ...Object.values(resolution.selectedIndustryPacks ?? {}),
      ]
        .filter(Boolean)
        .map(id => qualifiedPackId(id, resolution, candidates)),
    ),
  ];

  // The entity index is 2.3MB and the relation index 480KB, and a run needs the
  // rows for one pack out of 414. Precomputed bundles make that a file read.
  const localBundle = resolution.localPackDir ? await localPackBundle(resolution) : null;
  const bundles = localBundle ? [localBundle] : await Promise.all(selectedPacks.map(pack => packBundle(pack)));
  let packEntities;
  let relations;
  if (bundles.every(bundle => bundle !== null)) {
    packEntities = bundles.flatMap(bundle =>
      bundle.entities.map(row => ({ ...row, entity: row.name, industryPack: bundle.pack })));
    relations = bundles.flatMap(bundle =>
      bundle.relations.map(row => ({
        sourceEntity: row.from,
        targetEntity: row.to,
        industryPack: bundle.pack,
      })));
  } else {
    // The index fallback exists for an unbuilt checkout. A *package* ships only 3 of
    // the 13 indexes -- the other ten are resharded into `precomputed/packs` -- so
    // here it reads files that were deliberately left out, and its ENOENT names
    // `manus-entity-index` while the actual cause is a missing directory. A recorded
    // run read that message as "this skill's offline indexes are missing", concluded
    // the skill was unusable, and rebuilt the product by hand.
    const [entityRows, relationRows] = await Promise.all([
      readIndex('manus-entity-index.jsonl'),
      readIndex('manus-relation-index.jsonl'),
    ]).catch(error => {
      throw new Error(
        `FORGE_PROJECTIONS_MISSING: no precomputed pack bundle for ${selectedPacks.join(', ')} `
        + `and the index fallback is unavailable (${error?.message ?? error}). This install `
        + 'cannot resolve entities. Run `forge doctor` for the exact cause and fix. Do not '
        + 'work around it by building the product by hand.',
        { cause: error },
      );
    });
    packEntities = entityRows.filter(row => selectedPacks.includes(row.industryPack));
    relations = relationRows.filter(row => selectedPacks.includes(row.industryPack));
  }

  const sparse = String(prompt ?? '').trim().length < SPARSE_PROMPT_CHARS;
  // An authored pack -- `--local-pack`, or one `forge derive` wrote -- was taken from
  // this request and nothing else, so every entity in it is prompt provenance by
  // construction. Running the label matcher over it would mark them `pack-supplement`,
  // which reads as "the offline corpus supplied this" about content the corpus has
  // never seen, and would then let the supplement budget prune the domain the reader
  // just authored.
  const ambiguous = ambiguousGrams(packEntities);
  const named = localBundle
    ? packEntities
    : packEntities.filter(entity => entityNamedByPrompt(entity, prompt, { ambiguous }));
  const unnamed = packEntities.filter(entity => !named.includes(entity));

  // A prompt that named nothing gets the pack's own loop. A prompt that named some
  // entities keeps every one of them plus whatever the pack says they depend on,
  // bounded so the supplement stays a coherent loop rather than the pack's catalogue.
  const supplementBudget = named.length === 0
    ? SUPPLEMENT_CEILING
    : sparse
      ? Math.max(0, SUPPLEMENT_CEILING - named.length)
      : DETAILED_SUPPLEMENT_BUDGET;
  const ranked = rankSupplements(unnamed, named, relations);
  const supplemented = ranked.slice(0, supplementBudget);
  // Named, not counted. A bounded scope reported as a whole one reads as "this is
  // everything the industry has", and the reader has no way to ask for the rest.
  const droppedSupplements = ranked.slice(supplementBudget);

  return {
    schemaVersion: 1,
    prompt: { chars: String(prompt ?? '').trim().length, sparse },
    // Carried through rather than recomputed: the product's language, currency and
    // time zone are decided here, and a page authored against a Chinese knowledge
    // base for an English prompt is the failure this field exists to prevent.
    generationLocale: resolution.generationLocale ?? null,
    // Carried so the knowledge join uses the authored pack instead of looking for a
    // precomputed bundle that cannot exist for a pack written minutes ago.
    localBundle,
    // Where that pack lives on disk, not just what is in it.
    //
    // `scaffold` re-resolves the pack through `bootstrap-selection`, and it was only
    // ever given the shipped 416. So a domain authored by `forge derive` was written,
    // briefed from, reported in the receipt as `packId` -- and then silently replaced
    // at scaffold by whatever the catalog matched. Measured: a derived gym pack
    // (Coach/GroupClass/Booking) scaffolded into `toc/toc-fitness`'s content, and a
    // derived memorial pack with the `Administrator` entity that its auth requirement
    // needed compiled the catalog pack without it -- so the blocker `derive` was run
    // to clear reappeared word for word, and the run's next move was to reword the
    // user's prompt until the gate stopped asking.
    //
    // `bootstrap-selection` has taken `--local-pack <audience>=<dir>` all along.
    // Forge just never passed it.
    localPackDir: resolution.localPackDir ?? null,
    matchStatus: resolution.status ?? null,
    confidence: resolution.confidence ?? null,
    // Which audiences the request scored for, and whether it said so or was guessed.
    //
    // The resolver computes both and returns one. When a prompt cues both — "面向公众的
    // 公开区域和供管理员使用的管理后台" — the rule is that inferred cues never authorize a
    // second application, so one audience wins and the other is dropped. That rule is
    // right: `hybrid` builds two complete products and one incidental word should not
    // double a run. What was missing is that nothing ever said the drop happened. A
    // memorial request whose product is the public tribute page and whose back office is
    // the accessory resolved `tob/digital-memorial-operations`, and every one of the eight
    // Views it compiled was an operations surface. The public half was not drawn badly; it
    // was never in the contract, and the receipt read `matched / high`.
    audienceScores: resolution.audienceScores ?? null,
    audienceDeclared: Boolean(promptDeclaresAudience(prompt)),
    audience: resolution.audience ?? null,
    // Present whenever the request declared both audiences, from whichever branch found
    // that out. The generic-fallback branch below builds its own — no pack scored, so
    // there is nothing to name beside the conflict. `hybrid-match` already reports
    // `audience: 'hybrid'` and `confidence: 'review-required'` honestly and used to stop
    // there: `brief`'s printed report never read either field, so a request that matched
    // a real pack *per audience* — this one did, `tob/restaurant-management` and
    // `toc/toc-restaurant` both scored — surfaced as cleanly as a confident single-pack
    // match, and the audience the run built from it was whichever the hard-coded
    // tie-break happened to prefer. `brief` reads this one field either way.
    audienceConflict: resolution.audienceConflict
      ?? (resolution.audience === 'hybrid'
        ? {
          detail: 'the request declares both toB and toC explicitly — a literal '
            + '"toB"/"B端" and a literal "toC"/"C端" both appear, outside a negated '
            + 'clause. Both resolved to real industry packs '
            + `(${Object.entries(resolution.selectedIndustryPacks ?? {})
              .map(([audienceName, packId]) => `${audienceName}: ${packId}`).join(', ') || 'unresolved'}), `
            + `and "${resolution.primaryAudience ?? 'tob'}" was carried forward because a `
            + 'tie has to resolve to something, not because the request said so more '
            + 'clearly on that side.',
          scores: resolution.audienceScores ?? null,
        }
        : null),
    selectedPacks,
    packCandidates: (resolution.candidates ?? [])
      .slice(0, 5)
      .map(candidate => ({
        id: candidate.industryPack ?? candidate.id ?? null,
        name: candidate.name ?? null,
        score: candidate.score ?? null,
        matchedTerms: candidate.matchedTerms ?? [],
      })),
    entities: [
      ...named.map(entity => projectEntity(entity, 'prompt')),
      ...supplemented.map(entity => projectEntity(entity, 'pack-supplement')),
    ],
    // 对外集成和到期提醒,原样带到 brief。不按实体裁剪:一条集成不属于任何一个实体,而一条
    // 提醒盯的实体即使被 `boundedScope` 裁掉了,那条声明本身仍然是作者该看见的事实。
    integrations: bundles.flatMap(item => item?.integrations ?? []),
    reminders: bundles.flatMap(item => item?.reminders ?? []),
    // The pack's other entities, and why they are not here. They remain available:
    // `--pack` briefs the whole pack, and `forge extend` adds one to a scaffolded app.
    ...(droppedSupplements.length > 0
      ? {
        boundedScope: {
          reason: named.length === 0
            ? `the pack carries more entities than the ${SUPPLEMENT_CEILING}-entity opening loop`
            : `the prompt named ${named.length} entit${named.length === 1 ? 'y' : 'ies'}; `
              + `${supplementBudget} pack supplement(s) were added on top`,
          notIncluded: droppedSupplements.map(entity => entity.label ?? entity.entity),
          recover: 'Re-brief with --pack <id> for the whole pack, or `forge extend` a '
            + 'scaffolded app with the one this product turned out to need.',
        },
      }
      : {}),
    // The resolver never fails; it degrades. `asdfghjkl qwerty`, `冷链仓储温控管理平台`
    // and `律师事务所官网` all land on `toc/professional-landing` with one entity and
    // `status: generic-fallback`. For the third that is the right answer -- a
    // brochure site needs no entities. For the second it is silently wrong: an
    // operations product built on a content pack has no state machines, no
    // workflows, no permissions, which is every asset this skill exists to apply.
    //
    // Nothing here can tell those two apart. The audience scores are absent on a
    // fallback, so there is no signal to key on -- only the reader of the prompt
    // knows which it is. So this reports rather than decides, and names the recovery.
    weakMatch: resolution.status === 'generic-fallback' || resolution.confidence === 'fallback'
      ? {
        reason: 'no industry pack matched this prompt; a generic fallback was used',
        pack: selectedPacks[0] ?? null,
        entityCount: named.length + supplemented.length,
        lifecycleCount: 0,
        decide:
          'If the product only presents content, this is fine. If it has to persist '
          + 'and progress business records, the fallback carries none of that -- '
          + 'author a local pack from the request instead.',
      }
      : null,
    // Named so a later stage can re-add one deliberately; the ranking already
    // decided these are the least connected to what the prompt asked for.
    droppedPackEntities: ranked.slice(supplementBudget).map(entity => entity.entity),
  };
}

// Which unnamed entity earns the last slot is not an index-order question. A prompt
// that named InspectionTask, FieldPlot and TreatmentPlan is about farms whether or
// not it typed the word, and the relation index already records that FieldPlot.farm
// points at Farm. So an entity the named set points at -- or that points back at it --
// outranks one that merely sits in the same pack, and AuditLog stops beating Farm.
export function rankSupplements(unnamed, named, relations) {
  const namedNames = new Set(named.map(entity => entity.entity));
  const degree = new Map();
  for (const relation of relations ?? []) {
    const { sourceEntity, targetEntity } = relation;
    if (namedNames.has(sourceEntity) && !namedNames.has(targetEntity)) {
      degree.set(targetEntity, (degree.get(targetEntity) ?? 0) + 1);
    }
    if (namedNames.has(targetEntity) && !namedNames.has(sourceEntity)) {
      degree.set(sourceEntity, (degree.get(sourceEntity) ?? 0) + 1);
    }
  }
  return [...unnamed].sort(
    (left, right) =>
      (degree.get(right.entity) ?? 0) - (degree.get(left.entity) ?? 0)
      || left.entity.localeCompare(right.entity),
  );
}

async function localPackBundle(resolution) {
  const { readFile } = await import('node:fs/promises');
  const { bundleFromPackDefinition, knowledgeFromPackFile } = await import('./precompute.mjs');
  const { isUniversalKnowledge } = await import('./universal-knowledge.mjs');
  const dir = resolution.localPackDir;
  const definition = JSON.parse(await readFile(path.join(dir, 'app-definition.json'), 'utf8'));
  const visual = await readFile(path.join(dir, 'visual-recommendation.json'), 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);
  // A derived pack's prose, if `derive` was given any. Read from the pack's own file
  // because there is no index behind it -- it was written minutes ago, for one domain,
  // by the run that is about to build from it. Filtered the same way a catalogue pack's
  // is, so a payload that restated an invariant rule cannot reintroduce the duplication
  // the hoist removed; `derive` refuses those at authoring time, and this is the second
  // line for a pack authored before that refusal existed.
  const knowledge = (await knowledgeFromPackFile(dir))
    .filter(row => !isUniversalKnowledge(row.section, row.text));
  return bundleFromPackDefinition(resolution.selectedIndustryPack, definition, visual, null, knowledge);
}

export async function prefilter(prompt, searchHint, candidates) {
  const text = await readPrecomputed('keyword-prefilter.json');
  if (text === null) return candidates;
  const { terms } = JSON.parse(text);
  const haystack = normalize([prompt, searchHint].filter(Boolean).join(' '));
  const wanted = new Set();
  for (const [term, holders] of Object.entries(terms)) {
    if (haystack.includes(term)) for (const id of holders) wanted.add(id);
  }
  // No overlap at all means the prompt names no industry this catalog knows. Hand
  // back everything so the real matcher gets to say that in its own vocabulary
  // (`status: 'unmatched'`) rather than being handed an empty list.
  if (wanted.size === 0) return candidates;
  return candidates.filter(candidate => wanted.has(`${candidate.audience}/${candidate.id}`));
}

function projectEntity(entity, provenance) {
  return {
    name: entity.entity,
    label: entity.label,
    provenance,
    primaryField: entity.primaryField ?? null,
    stateField: entity.stateField ?? null,
    fields: entity.fields ?? [],
    industryPack: entity.industryPack,
  };
}

function qualifiedPackId(id, resolution, candidates) {
  if (String(id).includes('/')) return String(id);
  const match = candidates.find(candidate => candidate.id === id);
  const audience = match?.audience ?? resolution.audience;
  return audience ? `${audience}/${id}` : String(id);
}

// The product's language, resolved from the prompt.
//
// Every shipped pack declares a locale and an authored one does not, so the value had
// quietly been coming from whichever pack the catalog matched. Scoping the brief to
// the authored pack -- which is the correct scope -- therefore turned
// `locale: zh-CN | currency: CNY` into `locale: ? | currency: ?` for a Chinese
// request. The prompt is the authority either way: it is what `resolveGenerationLocale`
// reads, and "the product speaks the language of the user prompt" is one of the five
// rules the brief states are not the author's to redecide.
//
// Imported through `assetPaths()` like every other reach into the compiler-led
// pipeline: the repo lays these out as siblings and an installed skill does not, so a
// relative specifier resolves in a checkout and fails everywhere the skill is used.
async function promptLocale(prompt) {
  const { scripts } = await assetPaths();
  const { resolveGenerationLocale } = await import(
    path.join(scripts, 'generation-locale.mjs')
  );
  return resolveGenerationLocale({ prompt });
}

// A pack the model authored from the request, used in place of a fallback that
// matched nothing. Its bundle is built on demand rather than precomputed, because it
// did not exist when the package was built.
//
// The locale is resolved from the prompt here rather than carried from the pack. Every
// shipped pack declares one; an authored pack does not, and the matched-pack path was
// where the value had been coming from -- so scoping the brief to the authored pack
// correctly turned `locale: zh-CN | currency: CNY` into `locale: ? | currency: ?` for a
// Chinese request. The prompt is the authority for language either way: it is what
// `resolveGenerationLocale` reads, and "the product speaks the language of the user
// prompt" is one of the five rules the brief says are not the author's to redecide.
function localPackResolution({ audience, dir }) {
  const name = path.basename(dir);
  return {
    status: 'local-pack',
    confidence: 'authored',
    audience,
    selectedIndustryPack: `${audience}/${name}`,
    candidates: [{ industryPack: `${audience}/${name}`, name, score: null }],
    localPackDir: dir,
  };
}

function forcedResolution(packId, candidates) {
  const id = String(packId).includes('/') ? String(packId).split('/').pop() : String(packId);
  const match = candidates.find(candidate => candidate.id === id);
  if (!match) throw new Error(`Unknown industry pack: ${packId}`);
  return {
    status: 'forced',
    confidence: 'explicit',
    audience: match.audience,
    selectedIndustryPack: `${match.audience}/${match.id}`,
    candidates: [{ industryPack: `${match.audience}/${match.id}`, name: match.name, score: null }],
  };
}
