// Whether the pack actually covered the request.
//
// `forge extend` made the industry knowledge a floor instead of a ceiling, and then
// nothing in the flow ever stood on it. Extending was a command a run had to think of
// on its own, between a brief that reads as complete and a scaffold that compiles
// whatever the brief said. The `boundedScope` block and the "floor, not a ceiling"
// line in the brief are prose; prose is not a step.
//
// This measurement is the step -- but not a *command*. It reads the prompt back
// against the entity set and reports the business nouns that appear in one and not
// the other, as candidates, never as decisions. A noun the resolver missed is exactly
// what `entityNamedByPrompt` cannot see: `悼念留言` against a prompt that says 评论 is
// a synonym, not a substring, and no gram index bridges it. A reader of the prompt
// closes that gap in one glance and nothing else can.
//
// It ran as `forge reconcile` for one revision and was deleted as a command, not as a
// measurement. Before scaffold it had no contract to read, so it fell back to
// `brief.json` -- the same input `buildBrief` had already passed to the same function
// -- and printed the same noun list the brief had already printed twice. Two round
// trips and three copies of one array for one answer. `brief` carries it now, and
// `scaffold` re-asks it against the contract that actually shipped, which is the one
// scope the brief cannot see.
//
// Neither caller calls `extend` itself. Which candidates are real entities, what
// fields they carry and what states they move through is business judgement, and a
// command that guessed would be the pack-as-ceiling problem again with a new author.

import path from 'node:path';
import { readPrecomputed } from './precompute.mjs';
import { readShippedContract } from './shipped-contract.mjs';

// Words that appear in every prompt of every industry and name nothing.
const STOPWORDS = new Set([
  '系统', '平台', '应用', '网站', '管理', '功能', '页面', '数据', '信息', '内容',
  '用户', '需要', '可以', '支持', '实现', '提供', '包括', '以及', '还有', '一个',
  '我要', '帮我', '做一个', '要有', '能够', '进行', '相关', '各种', '所有', '这个',
  'system', 'platform', 'website', 'application', 'manage', 'management', 'support',
  'need', 'want', 'build', 'create', 'make', 'with', 'that', 'this', 'have', 'also',
  'feature', 'features', 'page', 'pages', 'data', 'user', 'users', 'and', 'the', 'for',
]);

// Function words. A gram that starts or ends with one is a window that swallowed a
// particle -- `要记录`, `的保` -- not a term. They survive the corpus filter because
// some pack label somewhere contains the same two characters in the same order.
const PARTICLES = '的了和与或在是也要就都还把被给对从向为之而但则如若其此该等及以于个每';

function bounded(noun) {
  return !PARTICLES.includes(noun[0]) && !PARTICLES.includes(noun[noun.length - 1]);
}

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('en');
}

// Two- and three-character CJK runs plus ASCII words of four or more characters,
// filtered against the corpus vocabulary.
//
// The filter is the whole difference between a usable list and an unusable one. A
// prompt of 80 characters yields ~108 grams, and without a dictionary 92 of them come
// back "uncovered": 做一, 个数, 字纪, 馆网, 客无, 需登. That is not a candidate list,
// it is a wall, and a wall gets skipped.
//
// The dictionary is the corpus itself -- 16.5k grams of the entity labels, field
// labels, view titles and role labels of 416 packs, built at precompute time. A gram
// that names a business concept anywhere in that corpus is a business noun here too;
// one that appears in none of it is a fragment. Measured on the memorial prompt: 8 of
// 9 real nouns kept, 27 of 28 fragments dropped.
export function promptNouns(prompt, vocabulary = null) {
  const nouns = new Map();
  const text = String(prompt ?? '');
  for (const run of text.match(/[一-鿿]{2,}/gu) ?? []) {
    for (const size of [2, 3]) {
      for (let index = 0; index + size <= run.length; index += 1) {
        const noun = run.slice(index, index + size);
        if (STOPWORDS.has(noun) || !bounded(noun)) continue;
        if (vocabulary && !vocabulary.has(noun)) continue;
        nouns.set(noun, (nouns.get(noun) ?? 0) + 1);
      }
    }
  }
  for (const word of text.match(/[A-Za-z][A-Za-z0-9]{3,}/gu) ?? []) {
    const noun = normalize(word);
    if (!STOPWORDS.has(noun)) nouns.set(noun, (nouns.get(noun) ?? 0) + 1);
  }
  return nouns;
}

// Everything the domain already says, as one haystack: entity names and labels, and
// every field label. A prompt noun that appears in any of them is accounted for --
// 二维码 is covered by `qrCodeUrl / 二维码`, and reporting it as missing would bury the
// one candidate that matters under twenty that do not.
//
// Takes either a scaffolded contract or the brief's own entity list, because the
// question is worth asking at both moments and they are the same question. Before
// scaffold it asks "is this pack the right pack"; after, "did the product end up
// covering the request". Only the first can still change which pack is used.
export function domainVocabulary(source) {
  const app = source?.app ?? source;
  const entities = app?.entities ?? source ?? [];
  const views = app?.views ?? [];
  const terms = [];
  for (const entity of entities) {
    terms.push(entity.name, entity.label);
    for (const field of entity.fields ?? []) {
      terms.push(field.name, field.label);
      // A declared option is something the pack says this field holds, and a prompt that
      // quotes it is quoting the pack. Leaving these out was the numerator's half of the
      // coverage problem: measured on a PRD written *from*
      // `tob/customer-support-operations`, 24 of its "uncovered" nouns were the pack's own
      // declared values — triaged, escalated, reopened, breached, waived, enterprise,
      // critical, portal, 主管, 管理员, 账号, 账单 — and coverage read 0.28 instead of 0.36.
      // A specification generated from a pack quotes its enums heavily, by construction.
      for (const option of field.options ?? []) {
        terms.push(typeof option === 'string' ? option : option?.value, option?.label);
      }
    }
  }
  for (const view of views) terms.push(view.title, view.id);
  // The same fact in the three other places a bundle or a contract keeps it. `states`
  // is the pack bundle's shape, `stateMachines` the compiled contract's; both carry the
  // state values and the transition labels, which is where 分诊/升级/重开 live.
  for (const machine of app?.states ?? app?.stateMachines ?? []) {
    terms.push(machine.fieldLabel, ...(machine.states ?? []));
    for (const transition of machine.transitions ?? []) terms.push(transition.label);
  }
  // Roles arrive as a list (bundle, contract) or as the id-keyed map a pack definition
  // writes. Both, because this function is handed all three.
  const roles = app?.roles;
  for (const role of Array.isArray(roles)
    ? roles
    : Object.entries(roles?.roles ?? (roles && typeof roles === 'object' ? roles : {}))
      .filter(([key]) => key !== 'defaultRole')
      .map(([id, role]) => ({ id, label: role?.label }))) {
    terms.push(role.id, role.label);
  }
  for (const action of app?.actions ?? []) terms.push(action.label, action.id);
  return normalize(terms.filter(Boolean).join(' '));
}

export const contractVocabulary = domainVocabulary;

// The measurement both `brief` and `reconcile` run: which of the prompt's business
// nouns the domain accounts for, and which it does not.
export async function coverage(prompt, source) {
  const corpus = await readPrecomputed('business-vocabulary.json')
    .then(text => (text ? new Set(JSON.parse(text)) : null))
    .catch(() => null);
  const vocabulary = domainVocabulary(source);
  const covered = [];
  const candidates = [];
  for (const [noun, count] of promptNouns(prompt, corpus)) {
    (vocabulary.includes(normalize(noun)) ? covered : candidates).push({ noun, count });
  }
  // A gram that is a window of a longer candidate is that candidate seen sideways:
  // `理员` beside `管理员` is not a second thing to consider. And two three-character
  // grams overlapping by two are both windows onto a term longer than either.
  const uncovered = candidates.filter(item => !candidates.some(other => {
    if (other.noun === item.noun) return false;
    if (other.noun.includes(item.noun)) return true;
    return item.noun.length === 3 && other.noun.length === 3
      && (item.noun.slice(1) === other.noun.slice(0, 2) || item.noun.slice(0, 2) === other.noun.slice(1));
  }));
  uncovered.sort((left, right) => right.count - left.count || right.noun.length - left.noun.length);
  return {
    covered: covered.map(item => item.noun),
    uncovered: uncovered.map(item => item.noun),
    degraded: corpus ? null : 'no business-vocabulary.json; run `forge precompute`',
  };
}

// The shape both callers report. `brief` asks it against the resolved pack, and
// `scaffold` asks it again against the contract the app is compiled from; the second
// is the only one that can see what `promptScopePruning` cut.
//
// Counts and a bounded candidate list, no prose: the guidance differs by caller --
// before scaffold the cheap answer is a different pack, after it the only answer is
// `extend` -- so each names its own, and neither pays for the other's.
export async function coverageReport(prompt, source, { limit = 12 } = {}) {
  const { covered, uncovered, degraded } = await coverage(prompt, source);
  const total = covered.length + uncovered.length;
  const ratio = total === 0 ? null : covered.length / total;
  return {
    covered: covered.length,
    total,
    ratio: ratio === null ? null : Number(ratio.toFixed(2)),
    candidates: uncovered.slice(0, limit),
    // A truncated list that does not say it was truncated reads as a complete one.
    ...(uncovered.length > limit ? { candidatesOmitted: uncovered.length - limit } : {}),
    ...(degraded ? { degraded } : {}),
  };
}

// Why a candidate list is worth reading at all. One sentence, shared by both callers
// so they cannot drift on what the pass is for.
export const COVERAGE_QUESTION =
  'For each candidate: is it a business record this product must persist and progress? '
  + 'Most will be adjectives, verbs or fragments — say so and move on. The ones that are '
  + 'not are what the industry pack did not cover. Entity resolution matches the pack\'s '
  + 'own labels against the prompt, so a concept named with a different word than the pack '
  + 'uses — 评论 against 悼念留言 — cannot be matched that way, and is exactly what this is for.';

// The standalone pass, on top of the measurement above.
//
// `brief` reports coverage against the pack it resolved and `scaffold` against the
// contract it compiled, which covers both automatic moments. This is the one a run
// invokes on purpose -- after reading a brief, before committing to it -- and it
// exists separately because the two automatic reports answer "is this number bad"
// while a reader asking on purpose wants the candidates and the recovery.
//
// Source resolution matters more than it looks. Requiring the scaffolded contract
// made this fire *after* the database and the domain API had been built from the
// entity set it was checking; falling back to the brief's own entities is what lets
// a wrong pack still be replaced cheaply.
export async function reconcile(root, { limit = 12 } = {}) {
  const { readFile } = await import('node:fs/promises');
  const appRoot = path.join(root, 'generated-app');
  const contract = await readShippedContract(appRoot)
    .catch(() => readShippedContract(root))
    .catch(() => null);
  const brief = contract
    ? null
    : await readFile(path.join(root, 'forge/brief.json'), 'utf8')
      .then(text => JSON.parse(text))
      .catch(() => null);
  const source = contract ?? (brief ? { entities: brief.domain?.entities ?? [] } : null);
  if (!source) {
    return {
      status: 'blocked',
      detail: `no forge/brief.json and no industry/final-app-definition.json under ${root}. `
        + 'Run `forge brief` first.',
    };
  }
  const prompt = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8').catch(() => '');
  if (!prompt.trim()) {
    return { status: 'blocked', detail: 'no forge/user-prompt.md. Run `forge brief` first.' };
  }

  const report = await coverageReport(prompt, source, { limit });
  const entities = (source.app?.entities ?? source.entities ?? [])
    .map(entity => `${entity.name} (${entity.label})`);

  // The other direction. This pass asked "what did the prompt name that the pack has
  // no room for" and stopped there, which is half the reconciliation: a pack is as
  // often too wide as too narrow. An appointment-booking prompt gets `MedicalRecord`
  // it never mentioned, and the brief marks it `pack-supplement` and says it "may be
  // dropped for a reason" -- with nothing that asks whether this is the reason.
  let unasked = [];
  if (contract) {
    const { dropCandidates } = await import('./drop-entity.mjs');
    const briefEntities = await readFile(path.join(root, 'forge/brief.json'), 'utf8')
      .then(text => JSON.parse(text).domain?.entities ?? [])
      .catch(() => []);
    const promptNamed = briefEntities
      .filter(entity => entity.provenance === 'prompt')
      .map(entity => entity.name);
    unasked = dropCandidates({ contract, promptNamed })
      .map(item => `${item.entity} (${item.label})${item.renderedIn.length > 0 ? '' : ' — no View renders it'}`);
  }

  return {
    status: report.candidates.length === 0 ? 'covered' : 'review-required',
    scope: contract ? 'scaffolded-contract' : 'brief',
    entities,
    ...report,
    ...(unasked.length > 0
      ? {
        unasked,
        unaskedQuestion:
          'These are in the contract and named nowhere in the prompt, and nothing the '
          + 'prompt did name points at them. Most are the pack being sensible -- an '
          + 'audit log, an owner -- and belong. The ones that are the pack modelling a '
          + 'different product are what `forge drop <root> <Entity...>` removes. '
          + 'Dropping is for whole entities only: a field, a state or a transition is '
          + "the pack's reading of how the business works, not its guess at scope.",
      }
      : {}),
    question: report.candidates.length === 0
      ? 'Every business noun in the prompt is accounted for by an entity, a field or a View.'
      : COVERAGE_QUESTION,
    // Before scaffold a wrong pack is still replaceable; after, the only move is to
    // add to what was built. Naming the one that applies beats naming both.
    next: report.candidates.length === 0
      ? (contract ? `forge fixtures ${root}` : `forge scaffold ${root}`)
      : contract
        ? 'Real ones: `forge extend <root> --stdin` with their fields, relations and state '
          + 'machine. Nothing to add: proceed to `forge fixtures`.'
        : 'Real ones, and the pack is broadly right: `forge scaffold` then `forge extend`. '
          + 'Real ones, and the pack is the wrong industry: `forge derive` now, before '
          + 'anything is built from it.',
  };
}
