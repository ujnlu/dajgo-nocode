// The one command that replaces forge's (scaffold -> author every page by hand ->
// install -> verify -> repair) with (scaffold -> render every page generically ->
// install). `forge scaffold` still does everything it always did — the database, the
// tRPC domain API, `client/src/contract.ts`, prompt-scope pruning, dependency
// install — dajgo-nocode only takes over from the point where forge would otherwise
// leave a `data-forge-placeholder` stub per View.
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveAppRoot } from './lib/app-root.mjs';
import { assetPaths } from './lib/assets.mjs';
import { parseForgeJson, runForge } from './lib/run-forge.mjs';
import { extractContract, renderApp } from './render-app.mjs';
import { rememberRestored, replayRestored } from './restored-views.mjs';
import { completeGenericSurfaces } from './generic-surface-completion.mjs';
import { widenNavigationToReaders } from './widen-navigation.mjs';
import { applyCapabilityPlan, capabilityPlan } from './lib/capability-plan.mjs';
import { inspectArtifactPath, restoreTestArtifacts } from './lib/restart-artifacts.mjs';

// What prompt-scope pruning removed, read off the file forge writes rather than off its
// stdout — `industry/scope-pruning.json` is on disk either way, and this survives forge
// choosing not to mention it.
//
// This exists because a run lost a page and nothing said so. A derive payload declared
// five Views; the compiled contract carried four. `care-pledge-list` was pruned because
// the one-line prompt named 照护承诺 in words the anchor did not match, and every gate
// still passed — `routes` and `coverage` check the *pruned* contract against itself, so
// they are consistent with a product that quietly lost a feature. The run reported
// "every declared View is routed", which was true and not what anyone wanted to know.
/** 被剪视图 → 它们所属的实体名，只看载荷自己声明的视图。纯函数，可测。 */
export function authoredPrunedEntities(prunedViewIds, appDefinition) {
  const views = appDefinition?.app?.views ?? appDefinition?.views ?? [];
  const pruned = new Set((prunedViewIds ?? []).map(String));
  const entities = [];
  for (const view of views) {
    if (!pruned.has(String(view?.id ?? ''))) continue;
    const owner = typeof view?.entity === 'string' ? view.entity
      : Array.isArray(view?.entities) ? view.entities.find(name => typeof name === 'string') : null;
    if (owner && !entities.includes(owner)) entities.push(owner);
  }
  return entities;
}

async function rememberAuthoredPrunedViews(root, appRoot, packId) {
  if (typeof packId !== 'string' || !packId) return null;
  const readJson = file => readFile(file, 'utf8').then(JSON.parse).catch(() => null);
  // 只对本地（derive 出来的）包做：出厂包的多余展示页正是剪枝要剪的东西。
  const definition = await readJson(path.join(root, 'local-packs', packId, 'app-definition.json'));
  if (!definition) return null;
  const pruning = await readJson(path.join(appRoot, 'industry/scope-pruning.json'));
  if (!pruning?.applied) return null;
  const entities = authoredPrunedEntities(pruning.prunedViewIds, definition);
  if (entities.length === 0) return null;
  await rememberRestored(root, entities);
  return { entities, prunedViewIds: pruning.prunedViewIds ?? [] };
}

async function prunedScope(appRoot) {
  try {
    const raw = await readFile(path.join(appRoot, 'industry/scope-pruning.json'), 'utf8');
    const pruning = JSON.parse(raw);
    const views = pruning.prunedViewIds ?? [];
    const actions = pruning.prunedActionIds ?? [];
    if (!pruning.applied || (views.length === 0 && actions.length === 0)) return null;
    return {
      prunedViewIds: views,
      ...(actions.length > 0 ? { prunedActionIds: actions } : {}),
      detail: `${views.length} View(s) the domain declares are not in the compiled contract: `
        + 'prompt-scope pruning kept the surfaces the request itself anchors and dropped these. '
        + 'Every gate downstream reads the pruned contract, so none of them can report this.',
      decide: 'If these are surfaces the product needs, `nocode restore <root> <Entity...>` gives '
        + 'back a View the pack already authored — it never invents one. If the request genuinely '
        + 'did not ask for them, this is the pruning working.',
    };
  } catch {
    return null;
  }
}

// The only keys of forge's scaffold result this flow deliberately withholds, each
// because dajgo-nocode answers the same question differently and forwarding both would
// mean handing back two contradictory next steps. Everything else forge reports is
// forwarded verbatim.
/**
 * What a `--restart` actually cost, once the pages this flow generates are taken out of it.
 *
 * forge decides a page is somebody's work by the absence of its own placeholder marker --
 * correct for forge, where a written page is a written page, and wrong for every app this
 * skill produces: `render-app` replaces all of them with a three-line pass-through to
 * `ViewRenderer`, none of which carries the marker. So `scaffold --restart` handed a
 * measured 13-entity run a `restore` list of sixteen files -- fourteen generated
 * pass-throughs plus `App.tsx` and `index.css` -- and told it to copy each one back by
 * hand. Every page on that list is rewritten byte-for-byte by the next `nocode scaffold`,
 * and copying one back is worse than useless: forge's own instruction warns that a page
 * whose View the re-derived contract no longer carries has to be rewritten rather than
 * restored, which is exactly what a restart-after-`derive --force` produces.
 *
 * `App.tsx` goes with them for the same reason and on this skill's own authority --
 * SKILL.md's prohibitions name `App.tsx` and `pages/views/*` as files the compiler
 * rewrites on every run, so an edit there is reverted rather than kept.
 *
 * What survives filtering is what genuinely does not regenerate: a page somebody replaced
 * (`rendersThroughRenderer` says so, the same predicate the verify waiver splits on), a
 * hand-written `SignIn.tsx`, `index.css`, and the reviewed `industry/fixture-plan.json`.
 *
 * Exported so the correction can be asserted without scaffolding an app twice.
 */
export const SEED_PLAN = 'industry/fixture-plan.json';

/**
 * The archived seed plan, copied back over the fresh scaffold — the entities it still fits.
 *
 * `--restart` moves the whole app aside and the authored records go with it. Everything
 * else on forge's `restore` list is either regenerated (see `restartCost`) or a design
 * decision a person made; the plan is neither. It is the records themselves, and the only
 * way back to them was a `cp` the RESTORE sentence asked for by hand. A measured run met
 * this twice in one session and re-authored the whole plan from scratch both times -- two
 * large writes, four extra `fixtures` round trips, and a second set of records that no
 * longer matched the first.
 *
 * Filtered per entity, and by the seeder's own rule rather than a proxy for it.
 * `buildDemoFixtures` drops a record whose `data[entity.primaryField]` is undefined, so an
 * entity the re-derived contract no longer declares, or one whose identity field moved,
 * carries records that will not seed. Copying those back looks like a saved plan and
 * produces an empty product: measured on a restart that renamed the domain, the whole plan
 * came back, `fixtures --apply` answered `not-required: already authored` (so it never
 * re-planned), and `nocode verify`'s `seeding` gate failed with 「计划声明了记录，运行时不
 * 会播种它们」. A stale plan `--apply` refuses to replace is a worse dead end than no plan
 * at all, which is the state this was fixing.
 *
 * So what does not fit stays in the archive and is named. An entity with no records is not
 * carried either: `scaffold` writes a fresh plan whose every entity is `mode: "pending"`
 * with nothing in it, and overwriting an authored plan with that shell would be this fix
 * running backwards.
 */
/**
 * The fields this entity's carried records cannot possibly be right about.
 *
 * Two shapes, and both were measured on the same run:
 *
 *  * **Retyped.** A field the new contract types differently from the old one. The values
 *    on these records were generated for the type it *was*, so at best they are the wrong
 *    kind of value and at worst they do not seed at all. `relation` is the case that has
 *    to be caught here rather than left to `--apply`: a text 候选人 does not resolve to a
 *    `Candidate`, and nothing downstream refuses it — the cell simply reads as whatever
 *    string the vocabulary happened to write, or as nothing.
 *  * **Added, and never answered.** A field the old contract did not declare at all, that
 *    no carried record carries a value for. The plan predates the field; there is nothing
 *    to keep.
 *
 * Deliberately *not* every field that happens to be empty. A record legitimately leaves
 * fields blank — the vocabulary declines rather than invents, `withheldUntilTerminal`
 * withholds an end date from a record that has not ended — and treating those as staleness
 * would throw away every reviewed plan on this path, which is the failure this whole
 * function exists to prevent. Only what the *contract* changed counts.
 *
 * With no prior contract to compare against (an archive that predates this, a hand-made
 * one) nothing is stale: the same posture the identity check takes when there is no
 * definition to read.
 */
// 旧不旧看**值**，不看类型名。一个字段改了类型，它的记录是不是还能用，取决于记录里的值在
// 新类型下合不合法：`email` → `text` 是同一串字符（`redomain` 帮助文本自己举的例子），
// `text` → `number` 要看那串字符是不是数，`text` → `relation` 则一定不行 —— 值要对上目标
// 实体的身份，归档无法担保。原先只比较类型名，于是为显示联系方式而把 8 列 email/phone 改成
// text 的那趟 `redomain`（2026-09-07，HR 交付）把 5 个实体、59 条复核过的记录丢在归档里，
// `smoke` 随即 `persona-unbound` / `no-records` 全红，而从归档 `cp` 回来的同一份计划原样就能种。
function valueFitsType(value, type) {
  if (value === undefined || value === null || value === '') return false;
  switch (type) {
    case 'text': case 'longtext': case 'email': case 'phone': case 'url':
      return typeof value === 'string' || typeof value === 'number';
    case 'number': case 'currency': case 'percent':
      return typeof value === 'number'
        || (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)));
    case 'boolean':
      return typeof value === 'boolean';
    case 'date': case 'datetime':
      return typeof value === 'string' && !Number.isNaN(Date.parse(value));
    default:
      // relation / status / image / file / multiSelect：值要对上身份、闭集或可存的地址，
      // 归档说不清，交给重新规划。
      return false;
  }
}

export function staleAgainstContract(records, fields, priorFields) {
  if (!priorFields) return [];
  return fields.filter(field => {
    const was = priorFields.get(field.name);
    const now = String(field?.type ?? 'text').toLowerCase();
    if (was !== undefined) {
      return was !== now && !records.every(record => valueFitsType(record?.[field.name], now));
    }
    return records.every(record => record?.[field.name] === undefined || record[field.name] === '');
  });
}

export async function restoreSeedPlan(appRoot, movedTo, { readSource, writeTarget, readTarget, contract } = {}) {
  const read = readSource
    ?? (relative => readFile(path.join(movedTo, relative), 'utf8').catch(() => null));
  const archived = await read(SEED_PLAN);
  if (archived === null) return null;
  let plan;
  try {
    plan = JSON.parse(archived);
  } catch {
    return null;
  }
  const definition = contract ?? await readFile(
    path.join(appRoot, 'industry/final-app-definition.json'), 'utf8',
  ).then(JSON.parse).catch(() => null);
  const identityByEntity = new Map((definition?.app?.entities ?? [])
    .map(entity => [entity.name, entity.primaryField ?? null]));
  // The domain these records were written against, read out of the archive beside them.
  //
  // `redomain` exists because the *domain* was wrong, and its own help text names the
  // cases: a field typed `email` that has to be `text`, an entity whose `primaryField`
  // cannot be unique. So the plan it carries over was written against a contract that no
  // longer exists, and the two checks below this one cannot see that: an entity keeps its
  // name and its identity field while every other field around them changes.
  //
  // Measured on an HR product. `JobApplication.candidate` and `.role` were typed `text`
  // (a draft payload compiles 「申请属于一个候选人」 that way), the plan was authored and
  // applied, and `redomain` then retyped both as `relation`. The archived records carried
  // neither field — the vocabulary had nothing to say about a text-typed 候选人 — and the
  // plan came back marked `initial-data` regardless. From there every road was closed:
  // `forge fixtures` answered `not-required` (the entity is settled), so the two relations
  // were never planned; `scaffold` read them as fields with no seed value and kept them off
  // the surfaces that declare them; and the delivered product had a 申请 table with no
  // 候选人 and no 职位 column, silently, with every gate green.
  //
  // So the third question is whether this entity's *fields* still match: what the new
  // contract declares that the old one did not, or declares differently. An entity whose
  // domain moved goes back to the archive and is re-planned from the new contract, which
  // is what `redomain` was asked to do. An entity whose domain did not move is carried
  // exactly as before — a reviewed plan is not thrown away because a sibling changed.
  const priorDefinition = await read('industry/final-app-definition.json')
    .then(raw => (raw === null ? null : JSON.parse(raw)))
    .catch(() => null);
  const priorFields = new Map(((priorDefinition?.app ?? priorDefinition)?.entities ?? []).map(
    entity => [entity.name, new Map((entity.fields ?? []).map(
      field => [field.name, String(field.type ?? 'text').toLowerCase()],
    ))],
  ));
  const fieldsByEntity = new Map((definition?.app?.entities ?? []).map(
    entity => [entity.name, entity.fields ?? []],
  ));
  const kept = [];
  const dropped = [];
  for (const entry of plan?.entities ?? []) {
    const name = String(entry?.entity ?? '');
    const records = entry?.records ?? [];
    if (!name || records.length === 0) continue;
    // No contract to check against is not a reason to drop records; the whole plan is
    // carried and `fixtures --apply` validates it, exactly as it did before.
    if (definition === null) { kept.push(entry); continue; }
    if (!identityByEntity.has(name)) {
      dropped.push({ entity: name, records: records.length, why: 'the re-derived contract no longer declares it' });
      continue;
    }
    const identity = identityByEntity.get(name);
    const seedable = identity !== null
      && records.every(record => record?.[identity] !== undefined && record[identity] !== '');
    if (!seedable) {
      dropped.push({
        entity: name,
        records: records.length,
        why: `its identity field is now \`${identity ?? 'id'}\`, which these records do not carry`,
      });
      continue;
    }
    const stale = staleAgainstContract(records, fieldsByEntity.get(name) ?? [], priorFields.get(name));
    if (stale.length > 0) {
      dropped.push({
        entity: name,
        records: records.length,
        why: `the re-derived contract changed ${stale.map(field => `\`${field.name}\``).join(', ')} `
          + 'and these records were written against the field(s) it replaced — '
          + 're-planned from the new contract instead',
      });
      continue;
    }
    kept.push(entry);
  }
  if (kept.length === 0) {
    return dropped.length === 0 ? null : { file: null, entities: [], records: 0, dropped, note: staleNote(movedTo) };
  }
  const write = writeTarget
    ?? (async (relative, contents) => {
      const destination = path.join(appRoot, relative);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, contents);
    });
  // 合并进新 scaffold 自己写的计划，而不是用「归档里剩下的」覆盖它。
  //
  // 新 scaffold 已经为每个实体写了一条 `pending`；原先这里整份覆盖，被丢下的实体就从计划里
  // **消失**了 —— 不是 pending，是不存在。于是 `fixtures --apply` 无从重新规划它，
  // `mutation-readiness` / `seeding` 两道门看不见它，`verify` 全绿，直到 `smoke` 在一张空表上
  // 报 `persona-unbound` / `no-records`。实测（2026-09-07，MiniHR 端到端）：redomain 丢下
  // Employee 与 JobApplication，`verify` ok，库里只有 Department 与 Interview，面试官账号绑不上。
  // 被丢下的实体留在新计划里仍是 `pending`，下一次 `--apply` 就把它们按新契约种出来。
  const readFresh = readTarget
    ?? (relative => readFile(path.join(appRoot, relative), 'utf8').catch(() => null));
  const fresh = await readFresh(SEED_PLAN).then(raw => (raw === null ? null : JSON.parse(raw))).catch(() => null);
  const keptByName = new Map(kept.map(entry => [String(entry.entity), entry]));
  const merged = fresh && Array.isArray(fresh.entities)
    ? {
      ...fresh,
      entities: [
        ...fresh.entities.map(entry => keptByName.get(String(entry?.entity ?? '')) ?? entry),
        ...kept.filter(entry => !fresh.entities.some(row => String(row?.entity ?? '') === String(entry.entity))),
      ],
    }
    : { ...plan, entities: kept };
  // 计划里还有两个键说的是「哪些实体没答、哪些关系没连」，而上面那一步只换了 `entities`。
  //
  // 新 scaffold 写的计划把每个它自己种不出的实体都列进 `pendingEntityNames`，关系一律
  // `coverage: []`。归档记录并回来之后这两个键还是新计划的：一个实体带着 12 条 `initial-data`
  // 记录，名字却仍在 pending 名单上。往后每条路都堵：`fixtures --apply` 按 mode 判 settled，
  // 答 `not-required`，从不改写名单；`mutation-readiness` 只读名单，报「5 个实体仍是 pending」；
  // `--review` 再 `--apply --reviewed` 时 `coverageProblems` 对每条关系都要一条覆盖链接，而计划
  // 里一条都没有，`FIXTURES_INVALID` 连报两次、`relinked: 0`。实测（2026-09-07，Masader 多租户
  // 捐赠 CRM）：三次只改授权的 redomain，每次 verify 都被同一条假 pending 挡住，最后靠删掉
  // 计划从头规划才走通——被丢的是一份已复核的阿拉伯语种子。
  //
  // 名单从记录自己算：mode 仍是 `pending`（或缺 mode）的才算没答。覆盖链接从归档里按
  // （源实体, 源字段, 目标实体）搬回来，键不比——`relationshipKeys` 的序号会随契约重排——
  // 且只在两端记录都原样携带时搬：一端被重新规划，链接指向的标识就不一定还在。
  const keptNames = new Set(kept.map(entry => String(entry.entity)));
  const shapeOf = relation => [relation?.sourceEntity, relation?.sourceField ?? '', relation?.targetEntity]
    .map(part => String(part ?? '')).join('\u0000');
  const archivedCoverage = new Map((plan?.relationships ?? [])
    .filter(relation => Array.isArray(relation?.coverage) && relation.coverage.length > 0
      && keptNames.has(String(relation.sourceEntity)) && keptNames.has(String(relation.targetEntity)))
    .map(relation => [shapeOf(relation), relation.coverage]));
  const relationships = Array.isArray(merged.relationships)
    ? merged.relationships.map(relation => ((relation?.coverage ?? []).length === 0 && archivedCoverage.has(shapeOf(relation))
      ? { ...relation, coverage: archivedCoverage.get(shapeOf(relation)) }
      : relation))
    : merged.relationships;
  const carried = {
    ...merged,
    ...(relationships === undefined ? {} : { relationships }),
    pendingEntityNames: merged.entities
      .filter(entry => !entry?.mode || entry.mode === 'pending')
      .map(entry => String(entry.entity)),
  };
  await write(SEED_PLAN, `${JSON.stringify(carried, null, 2)}\n`);
  return {
    file: SEED_PLAN,
    entities: kept.map(entry => String(entry.entity)),
    records: kept.reduce((total, entry) => total + entry.records.length, 0),
    ...(dropped.length > 0 ? { dropped, note: staleNote(movedTo) } : {}),
    carried: 'The authored records were copied back over the fresh scaffold, so they survive '
      + 'the restart. Run `nocode fixtures <root> --apply` now: it seeds the database from them '
      + 'and re-plans whatever `dropped` names.',
  };
}


// The rules file is documented as the one the compiler never rewrites. A restart rewrites it.
//
// `adapterCopyFilter` protects `server/manus-domain/business-rules.ts` by asking whether the
// output root already has one -- correct for a re-scaffold in place, and false by
// construction for `--restart`, which moves the whole app to `generated-app.interrupted-N`
// and copies the adapter into a *fresh* root. So the empty stub comes back, and forge's own
// restore list does not name the file (it lists what forge wrote, and the product's rules
// were written by whoever authored them).
//
// Measured on a real run: `business-rules.ts` went from 146 lines to the 69-line stub across
// one `redomain`, taking a duplicate-plate refusal and every derived-field rule with it. The
// run only noticed because it happened to `wc -l` the archive by hand, and re-typed them.
// Nothing in the output said anything, and no gate can: the rules are deliberately invisible
// to `verify` (that is the trade named in changing-generated-code.md).
//
// Recover only into a missing file or the exact adapter stub. A changed contract can
// invalidate string-based rules while typechecking still passes, so recovery never
// claims compatibility: these rules and their acceptance tests must be reviewed again.
export const BUSINESS_RULES = 'server/manus-domain/business-rules.ts';

// What the template ships. A restart that carries this back would be carrying nothing, and
// saying it did would be noise on every rescaffold of a product with no rules of its own.
function isEmptyRuleStub(source) {
  return /export const businessRules: BusinessRules = \{\};/u.test(String(source ?? ''));
}

// And it has to *be* the rules file. `repository.ts` imports `businessRules` from this path,
// so anything the product wrote here declares it; a blob that does not is something else
// entirely, and writing it to this path would break the import the stub exists to keep
// resolvable. Caught by a test whose archive stub answered every path with the same source.
function declaresRules(source) {
  return /\bbusinessRules\b/u.test(String(source ?? ''));
}

export async function restoreBusinessRules(appRoot, movedTo, { readSource, writeTarget } = {}) {
  if (!readSource) {
    const source = await inspectArtifactPath(movedTo, BUSINESS_RULES);
    if (source.kind === 'missing') return null;
    if (source.kind !== 'file') return {
      file: null, status: 'skipped', validation: 'required',
      skipped: [{ path: BUSINESS_RULES, reason: source.reason ?? 'archive path is not a regular file' }],
    };
  }
  const read = readSource
    ?? (relative => readFile(path.join(movedTo, relative), 'utf8').catch(() => null));
  const archived = await read(BUSINESS_RULES);
  if (archived === null || !declaresRules(archived) || isEmptyRuleStub(archived)) return null;
  const target = await inspectArtifactPath(appRoot, BUSINESS_RULES);
  const current = target.kind === 'file' ? await readFile(path.join(appRoot, BUSINESS_RULES), 'utf8') : null;
  const same = current === archived;
  let replaceable = target.kind === 'missing' || same;
  if (!replaceable && target.kind === 'file' && isEmptyRuleStub(current)) {
    const assets = await assetPaths();
    const stub = await readFile(path.join(assets.root, 'ProviderAdapters/local-sqlite', BUSINESS_RULES), 'utf8');
    replaceable = current === stub;
  }
  if (!replaceable) return {
    file: null, status: 'conflict', validation: 'required',
    conflicts: [{ path: BUSINESS_RULES, reason: target.reason ?? 'fresh scaffold differs from the empty adapter stub; archive retained' }],
  };
  const write = writeTarget
    ?? (async (relative, contents) => {
      const destination = path.join(appRoot, relative);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, contents);
    });
  if (!same) await write(BUSINESS_RULES, archived);
  return {
    file: BUSINESS_RULES,
    bytes: Buffer.byteLength(archived),
    status: same ? 'already-present' : 'restored',
    validation: 'required',
    carried: 'The product\'s own server rules were preserved; forge\'s restore list does not '
      + 'name them. Review against the current contract and re-run acceptance tests. '
      + 'Typechecking alone cannot establish business-rule compatibility, and recovery '
      + 'does not restore any previous passing result.',
  };
}


// The attachment's column mapping, which a restart archives and nothing regenerates.
//
// `industry/` is rewritten from the new contract, which is why nothing under it is carried
// -- with one existing exception, the seed plan above, and this is the second. A
// `data-mapping.json` is not derived from the contract: it is the operator's reading of a
// spreadsheet's own columns, the one artefact of the run that describes the *attachment*
// rather than the domain, and re-deriving it means re-reading every header of every file.
//
// Measured on a 24-file archive: three `redomain`s, and each one lost this file. The run
// recovered it by hand every time -- `cp` from `generated-app.interrupted-N`, re-run
// `nocode data <root> <dir>` to restore the profile the apply checksums against, then
// re-patch it -- and that recovery, not the domain change, is most of what the attachment
// stage cost. Carried on the same argument as the rules file: the fresh scaffold has no
// mapping at all, so copying the archived one over it can lose nothing, and a mapping that
// names a field the re-derived contract dropped fails loudly on the next `--apply` (`the
// mapping targets fields the entity does not declare`) with the file in front of the reader.
export const DATA_MAPPING = 'industry/data-mapping.json';

export async function restoreDataMapping(appRoot, movedTo, { readSource, writeTarget } = {}) {
  const read = readSource
    ?? (relative => readFile(path.join(movedTo, relative), 'utf8').catch(() => null));
  const archived = await read(DATA_MAPPING);
  if (archived === null) return null;
  let sources = 0;
  try {
    const parsed = JSON.parse(archived);
    if (!Array.isArray(parsed?.sources) || parsed.sources.length === 0) return null;
    sources = parsed.sources.length;
  } catch {
    // Unparseable is not this function's to repair, and writing it back would only move
    // the refusal one stage later.
    return null;
  }
  const write = writeTarget
    ?? (async (relative, contents) => {
      const destination = path.join(appRoot, relative);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, contents);
    });
  await write(DATA_MAPPING, archived);
  return {
    file: DATA_MAPPING,
    sources,
    carried: `The attachment's column mapping (${sources} source file(s)) was copied back over `
      + 'the fresh scaffold. Re-profile before applying it — `nocode data <root> <the same zip '
      + 'or input dir>` — because `--apply` checksums each source against a profile this '
      + 'restart did not carry. Read it against the new contract first: a column mapped onto '
      + 'a field the re-derived domain no longer declares is refused by name on `--apply`.',
  };
}

// 审校分片跟计划一起搬回来。
//
// `--restart` 把整个 app 挪到 `generated-app.interrupted-N`，`industry/fixture-review/` 里
// 人写过的分片也跟着走了。计划本身由 `restoreSeedPlan` 载运，但字段一改名（`tenant` →
// `charity`）计划里那个实体的记录就被丢、重新规划成占位值，而分片是按标识重连的，本来吃得
// 下改名。实测（2026-09-07，Masader）：同一份阿拉伯语种子脚本写了三遍，每遍两分多钟，
// 两遍都是因为这个目录没被搬回来。搬回来之后 `--apply --reviewed` 直接合并；分片与新契约
// 不合的字段由合并那一步逐条拒绝并说出名字，不在这里猜。
export const REVIEW_SHARDS = 'industry/fixture-review';
export async function restoreReviewShards(appRoot, movedTo, { readSource, writeTarget, list } = {}) {
  const archived = (list ?? await filesUnder(movedTo, REVIEW_SHARDS)).filter(file => file.endsWith('.json'));
  if (archived.length === 0) return null;
  const read = readSource
    ?? (relative => readFile(path.join(movedTo, relative), 'utf8').catch(() => null));
  const write = writeTarget
    ?? (async (relative, contents) => {
      const destination = path.join(appRoot, relative);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, contents);
    });
  const carried = [];
  for (const file of archived) {
    const contents = await read(file);
    if (contents === null) continue;
    try { JSON.parse(contents); } catch { continue; }
    await write(file, contents);
    carried.push(path.basename(file, '.json'));
  }
  if (carried.length === 0) return null;
  return {
    dir: REVIEW_SHARDS,
    shards: carried,
    carried: `${carried.length} reviewed shard(s) were copied back over the fresh scaffold. `
      + 'After `nocode fixtures <root> --apply`, `nocode fixtures <root> --apply --reviewed` '
      + 'merges them onto the re-planned base — a shard whose fields the re-derived contract '
      + 'no longer declares is refused by name at that merge, so nothing is guessed here.',
  };
}

// The files a restart loses that nobody's list names.
//
// forge's `restore` list is what *forge* wrote, so a file the operator created is not on it:
// a shared component, a hook, a page outside `pages/views/`. `--restart` moves the whole app
// to `generated-app.interrupted-N`, the fresh scaffold does not have them, and nothing says
// so. Measured on a real run: `client/src/components/VehicleLookupPanel.tsx` (304 lines,
// imported by the one page the run had authored) vanished across a `redomain` and was
// re-typed from scratch — twice, because the second `redomain` did it again. The run found
// it only by `wc -l`-ing the archive against the fresh app by hand.
//
// Copied rather than listed, and the safety argument is that they are *absent*: a file the
// fresh scaffold does not have cannot be clobbered by one from the archive.
//
// `pages/views/` is excluded, and that exclusion is the whole care in this function. A page
// missing from the fresh app is a View the re-derived contract dropped, and restoring it is
// exactly what `regenerated`'s note refuses — "restoring it puts a dead route back". Same
// for anything outside `client/src`: `server/manus-domain` is the compiler's (bar the rules
// seam above), and `industry/` is rewritten from the new contract.
const CARRIED_ROOT = 'client/src';
const NOT_CARRIED = /^client\/src\/pages\/views\//u;

async function filesUnder(root, relative = '') {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true }).catch(() => []);
  const found = [];
  for (const entry of entries) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...await filesUnder(root, child));
    else if (entry.isFile()) found.push(child);
  }
  return found;
}

export async function restoreAuthoredFiles(appRoot, movedTo, { readSource, writeTarget, list } = {}) {
  const archived = list ?? await filesUnder(movedTo, CARRIED_ROOT);
  const read = readSource
    ?? (relative => readFile(path.join(movedTo, relative), 'utf8').catch(() => null));
  const carried = [];
  for (const relative of archived) {
    if (NOT_CARRIED.test(relative)) continue;
    // Absent from the fresh scaffold is the whole test. A file it wrote itself is present
    // and is left exactly as this render wrote it.
    const present = await readFile(path.join(appRoot, relative), 'utf8').then(() => true, () => false);
    if (present) continue;
    const contents = await read(relative);
    if (contents === null) continue;
    const write = writeTarget
      ?? (async (target, body) => {
        const destination = path.join(appRoot, target);
        await mkdir(path.dirname(destination), { recursive: true });
        await writeFile(destination, body);
      });
    await write(relative, contents);
    carried.push(relative);
  }
  if (carried.length === 0) return null;
  return {
    files: carried,
    why: `${carried.length} file(s) existed under ${path.basename(movedTo)} and not in the fresh `
      + 'scaffold, so they are this run\'s own work rather than the compiler\'s — forge\'s '
      + 'restore list names only what forge wrote. Copied back. A page under `pages/views/` is '
      + 'deliberately not carried: absent there means the re-derived contract dropped that View.',
  };
}

async function pruneArchiveDependencies(movedTo) {
  const target = path.join(movedTo, 'node_modules');
  const present = await stat(target).then(entry => entry.isDirectory(), () => false);
  if (!present) return null;
  try {
    await rm(target, { recursive: true, force: true });
  } catch {
    return null;
  }
  return {
    path: `${path.basename(movedTo)}/node_modules`,
    why: 'the archive keeps this run\'s own work for `restore`; installed dependencies are '
      + 'not that, the fresh scaffold reinstalls them from the pnpm store, and each archive '
      + 'held ~600MB of them.',
  };
}

function staleNote(movedTo) {
  return `${path.basename(movedTo)} still holds the full plan. The entities under \`dropped\` `
    + 'were left there because the re-derived contract cannot seed them as written; they stay '
    + '`pending` in the fresh plan, so `nocode fixtures <root> --apply` re-plans them from the new '
    + 'contract — run it before `preview` / `verify`, or those pages open empty and the roles '
    + 'bound to them cannot sign in. Re-author the values through `--review` if the old records '
    + 'still matter.';
}


// The one correction this skill owes the brief it inherits.
//
// `forge/brief.md` is what SKILL.md tells a run to read instead of the source, and its
// *What the scaffold leaves you* section ends by saying there is no `EmptyState` here and
// that an empty state, a status pill and a KPI are the author's to compose. True of
// dajgo-forge. This app ships thirty-odd structure modules including `empty-state.tsx`,
// `record-form-dialog.tsx` and `status-tone.tsx`, and a run that believes the sentence
// either hand-rolls them — `missing empty state`, `create form not in an overlay`, both
// reported by `nocode verify` — or reads the sources, ~50k tokens of files whose own
// headers say not to. A measured run did both.
//
// Appended rather than spliced into that paragraph: the paragraph is forge's and is
// correct where forge writes it, and a section that names it and supersedes it says more
// than an edited sentence would. Between markers so a second scaffold replaces it instead
// of stacking a third copy.
async function appendStructuresApi(root, appRoot) {
  const {
    structuresApi, structuresSection, withReachableFactsCommand, withStructuresSection,
  } = await import('./structures-api.mjs');
  const modules = await structuresApi(appRoot).catch(() => null);
  if (!modules) return null;
  const briefPath = path.join(root, 'forge/brief.md');
  const brief = await readFile(briefPath, 'utf8').catch(() => null);
  if (brief === null) return null;
  const body = structuresSection(modules);
  await writeFile(briefPath, withReachableFactsCommand(withStructuresSection(brief, body)));
  return {
    path: 'forge/brief.md',
    modules: modules.length,
    tokens: Math.ceil(Buffer.byteLength(body) / 4),
    note: 'The brief\'s own section says this app ships no `EmptyState` and that compositions '
      + 'are yours — that is dajgo-forge\'s answer, and this renderer ships the parts it is '
      + 'made of. The appended section lists them with their props, read off the files at '
      + 'scaffold time. Compose from them rather than reading them: `empty-state.tsx` alone '
      + 'is longer than the whole table.',
  };
}

// The server half of the same correction.
//
// `appendStructuresApi` above tells a run what the *client* ships so it composes instead of
// hand-rolling. This tells it what the *server* leaves it, which until now the brief did not
// mention at all — and `server/manus-domain/business-rules.ts` is the one file in that
// directory the compiler never rewrites, so it is the one a product's own rules have to go
// in. A run needing those signatures had exactly one way to get them: open the directory
// SKILL.md tells it not to open. A measured run read ~4,000 lines doing it and still wrote
// `field.type` against a `DomainField` that has no such key.
async function appendDomainApi(root, appRoot) {
  const { domainApi, domainSection, withDomainSection } = await import('./domain-api.mjs');
  const api = await domainApi(appRoot).catch(() => null);
  if (!api) return null;
  const briefPath = path.join(root, 'forge/brief.md');
  const brief = await readFile(briefPath, 'utf8').catch(() => null);
  if (brief === null) return null;
  const body = domainSection(api);
  await writeFile(briefPath, withDomainSection(brief, body));
  return {
    path: 'forge/brief.md',
    hooks: api.hooks.length,
    tokens: Math.ceil(Buffer.byteLength(body) / 4),
    note: 'The five `business-rules.ts` hooks and the `DomainField` keys, read off the '
      + 'generated app. This is the whole of what `server/manus-domain/` leaves you; the rest '
      + 'of that directory is rewritten on every scaffold. `field.type` and `field.required` '
      + 'do not exist there — `sourceType`, `logicalType` and `nullable` do.',
  };
}

export async function restartCost(restarted, { appRoot, readSource, writeTarget, contract, reviewShardList } = {}) {
  if (!restarted || !restarted.movedTo || (!appRoot && !restarted.restore?.length)) {
    return restarted;
  }
  const { rendersThroughRenderer } = await import('./capability-coverage.mjs');
  const read = readSource
    ?? (relative => readFile(path.join(restarted.movedTo, relative), 'utf8').catch(() => ''));
  const seedPlan = appRoot
    ? await restoreSeedPlan(appRoot, restarted.movedTo, { readSource, writeTarget, contract })
    : null;
  const rules = appRoot
    ? await restoreBusinessRules(appRoot, restarted.movedTo, { readSource, writeTarget })
    : null;
  const authored = appRoot
    ? await restoreAuthoredFiles(appRoot, restarted.movedTo, { writeTarget })
    : null;
  const dataMapping = appRoot
    ? await restoreDataMapping(appRoot, restarted.movedTo, { readSource, writeTarget })
    : null;
  const reviewShards = appRoot
    ? await restoreReviewShards(appRoot, restarted.movedTo, { readSource, writeTarget, list: reviewShardList })
    : null;
  const authoredTests = appRoot ? await restoreTestArtifacts(appRoot, restarted.movedTo) : null;
  // 归档里的 `node_modules` 不是这一轮的工作：restore 名单从不列它，新 scaffold 自己重装
  // （pnpm store 命中，4 秒）。留着它，每趟 `redomain` 在根下多占 ~600MB —— 实测一份 HR 交付
  // 三趟 redomain 留下 1.9GB 归档，而从里面被要回的只有 `industry/fixture-plan.json`。
  // 只在真实文件系统上做（注入了 readSource / writeTarget 的是测试替身）；删不掉不算失败。
  const archivePruned = !readSource && !writeTarget
    ? await pruneArchiveDependencies(restarted.movedTo)
    : null;
  const kept = [];
  const regenerated = [];
  for (const entry of Array.isArray(restarted.restore) ? restarted.restore : []) {
    const file = String(entry?.path ?? '');
    if (file === 'client/src/App.tsx') { regenerated.push(file); continue; }
    if (seedPlan?.file && file === SEED_PLAN) continue;
    if (/^client\/src\/pages\/views\/[^/]+\.tsx$/u.test(file)
      && rendersThroughRenderer(await read(file))) {
      regenerated.push(file);
      continue;
    }
    kept.push(entry);
  }
  if (regenerated.length === 0 && !seedPlan && !rules && !authored && !dataMapping && !authoredTests && !reviewShards) return restarted;
  const recoveryNeedsAttention = [rules, authoredTests].some(report => report?.conflicts?.length || report?.skipped?.length);
  const revalidation = rules || authoredTests
    ? ' Review recovered sources against the current contract and re-run acceptance tests; recovery is not validation.'
    : '';
  const { restore: _dropped, RESTORE: _replaced, ...rest } = restarted;
  return {
    ...rest,
    ...(seedPlan ? { seedPlanRestored: seedPlan } : {}),
    ...(rules ? { businessRulesRestored: rules } : {}),
    ...(authored ? { authoredFilesRestored: authored } : {}),
    ...(dataMapping ? { dataMappingRestored: dataMapping } : {}),
    ...(reviewShards ? { reviewShardsRestored: reviewShards } : {}),
    ...(authoredTests ? { authoredTestsRestored: authoredTests } : {}),
    ...(archivePruned ? { archivePruned } : {}),
    // Named rather than counted: a reader deciding whether to trust this needs to see
    // that the files taken off the list are the ones it recognises as generated.
    ...(regenerated.length === 0 ? {} : { regenerated: {
      files: regenerated,
      why: `${regenerated.length} file(s) forge listed as this run's work are written by `
        + '`nocode scaffold` itself — pass-through pages and the shell — so the fresh '
        + 'scaffold already has them. Do not copy them back: a page whose View the '
        + 're-derived contract no longer carries is one this render drops, and restoring '
        + 'it puts a dead route back.',
    } }),
    ...(kept.length > 0
      ? {
        restore: kept,
        RESTORE: `${kept.length} file(s) under ${path.basename(restarted.movedTo)} are not `
          + 'regenerated by this flow. Copy each `restore` path from there to the same path '
          + `under generated-app, then \`nocode fixtures <root> --apply\` to rebuild the seed. `
          + '`index.css` appears here whenever anything else does and is the scaffold\'s own '
          + 'output until somebody edits it — compare before copying.' + revalidation,
      }
      : {
        RESTART_COST: (recoveryNeedsAttention
          ? 'Recovery conflicts or skipped paths require review; originals remain in the archive.'
          : 'nothing to copy back automatically. Generated files were rebuilt and eligible authored files were preserved.')
          + ' `nocode fixtures <root> --apply` reseeds the fresh app.' + revalidation,
      }),
  };
}

const FORGE_KEYS_REPLACED = new Set([
  // Forge's next step is "author every page, then verify" — the exact stage this skill
  // exists to skip. The result's own top-level `next` is the one to follow.
  'nextStep',
  // Forge's own scaffold-time install; `forge install` runs again below (the generic
  // structures import primitives the placeholder stubs never did) and that second run's
  // result is reported as the top-level `installed`.
  'installed',
]);

// A consumer-facing surface that shows operational lifecycle states, named rather than
// silently filtered.
//
// The request was to hide 草稿/已停用 rows from visitors. There is no way to do that
// correctly in a renderer, and the reason is measurable rather than cautious. The
// contract declares `stateMachines: [{entity, field, states, transitions, lifecycle}]`
// and nothing in it says which state is public. The obvious structural substitute —
// "hide the initial state", derived from the transition graph — was checked against a
// real 44-entity contract and fails on it:
//
//   Tenant              states ["启用","停用"]        transitions: none declared
//                       -> every state is both initial and terminal, so the rule hides
//                          every record of the entity
//   PaymentMethodConfig states ["支付方式","订金类型"]  a *category*, not a lifecycle at all
//                       -> "initial state" is a meaningless question here
//
// A rule that empties two entities to tidy up a third is worse than the leak. And the
// mechanism that does work already exists: a **declared query**
// (`record.publishState == '已发布'`) is resolved server-side by forge, scoping the View
// to exactly the rows it should show — and `queryScope` now carries its predicate to the
// client, so a record created from that page satisfies it. Making a public page show only
// published rows is one entry in the domain payload, not a rule in a shared renderer.
//
// So this reports instead of deciding: which surfaces have the exposure, and the one fix
// that is actually correct for them.
function consumerLifecycleExposure(contract, audience) {
  if (audience !== 'toc') return null;
  const machines = new Map((contract.stateMachines ?? [])
    .filter(machine => machine.lifecycle)
    .map(machine => [machine.entity, machine]));
  if (machines.size === 0) return null;
  const exposed = [];
  for (const role of contract.roles ?? []) {
    const grants = role.entityPermissions;
    if (!grants || Object.keys(grants).length === 0) continue; // unrestricted: an operator
    for (const view of contract.views ?? []) {
      if (view.query) continue; // already scoped server-side — the correct shape
      for (const entity of view.entities ?? []) {
        const machine = machines.get(entity);
        const grant = grants[entity];
        if (!machine || !grant?.read || grant.update) continue;
        exposed.push(`${view.id} (${role.id} reads ${entity}.${machine.field}: ${machine.states.join('/')})`);
      }
    }
  }
  if (exposed.length === 0) return null;
  return {
    surfaces: [...new Set(exposed)],
    detail: 'A role that may read but not update these entities sees every record in every '
      + 'lifecycle state, including the ones a product would normally keep internal — a '
      + 'draft, a disabled entry, a cancelled request.',
    why: 'Nothing in the contract says which state is public, and deriving it from the '
      + 'transition graph does not survive real data: an entity can declare states with no '
      + 'transitions at all (every state is then "initial"), and a `status` field is '
      + 'sometimes a category rather than a lifecycle.',
    decide: 'Scope the View with a declared query — `{ id, source: <Entity>, where: '
      + '"record.<field> == \'<public state>\'" }` in the domain payload, and `"query": '
      + '"<id>"` on the View. forge resolves it server-side, so the rows never reach the '
      + 'client, and `queryScope` makes a record created from that page satisfy it.',
  };
}

// The fields the seed generator can put no value on, written where `openShell` can read
// them *before* it bakes the contract.
//
// This is the one step that closes the timing gap: `fixtures` already computes the same
// narrowing and writes it to `industry/surface-projection.json`, but it runs after
// `scaffold`, and `openShell` — the only thing that subtracts a projection from the
// contract's columns — runs during it. So the narrowing a run computes has never applied
// to that run. Measured on a 62-view product: `reservation-period` shipped five columns
// while the projection beside it said two, and the page drew three columns of dashes.
//
// Failure here is not fatal. A missing or unreadable list leaves `openShell` with exactly
// the projection it had before, which is today's behaviour — a column of dashes rather
// than a missing column. Blocking a scaffold over an optimisation would trade a cosmetic
// defect for a dead pipeline.
// 停掉这个根上还活着的 preview。失败不致命：拿不到记录、进程已经走了、或者信号发不出去，
// 都退回今天的行为（服务器继续跑，只是它服务的东西已经不在那个路径上了）。
async function stopStalePreview(root, onProgress) {
  try {
    const { stopRecordedPreview } = await import('./preview.mjs');
    return await stopRecordedPreview(root, { onProgress });
  } catch {
    return null;
  }
}

async function writeUnfillableFields(root, onProgress) {
  try {
    const { unfillableFieldsFile, UNFILLABLE_FIELDS_PATH } = await import('./unfillable-fields.mjs');
    const definition = await preScaffoldDefinition(root);
    if (!definition) return null;
    const file = unfillableFieldsFile(definition.app, definition.source);
    await mkdir(path.join(root, path.dirname(UNFILLABLE_FIELDS_PATH)), { recursive: true });
    await writeFile(path.join(root, UNFILLABLE_FIELDS_PATH), `${JSON.stringify(file, null, 2)}\n`);
    if (file.fields.length > 0) {
      onProgress?.(`${file.fields.length} field(s) no seed value exists for — kept off the surfaces that declare them`);
    }
    return { count: file.fields.length, source: definition.source };
  } catch {
    return null;
  }
}

// The domain as it stands *before* `scaffold` compiles it. Both paths were measured to
// carry every field the compiled contract ends up with — 781/781 on a derived domain,
// 39/39 on a shipped pack — which is what makes asking this early sound. View ids are not
// all present that early (a pack path synthesized one), which is why the list this feeds
// is keyed on fields and never on surfaces.
async function preScaffoldDefinition(root) {
  const readJson = file => readFile(file, 'utf8').then(JSON.parse).catch(() => null);
  // The derived domain wins where there is one: `derive` wrote it from the payload and
  // `scaffold` is about to brief from it, so it is the domain this product actually ships.
  const localRoot = path.join(root, 'local-packs');
  const audiences = await readdir(localRoot).catch(() => []);
  for (const audience of audiences) {
    const slugs = await readdir(path.join(localRoot, audience)).catch(() => []);
    for (const slug of slugs) {
      const app = await readJson(path.join(localRoot, audience, slug, 'app-definition.json'));
      if (app) return { app, source: `local-packs/${audience}/${slug}` };
    }
  }
  // Otherwise the shipped pack `brief` resolved, by the slug it recorded.
  const brief = await readJson(path.join(root, 'forge/brief.json'));
  const slug = (brief?.knowledge?.packs ?? [])[0];
  if (!slug) return null;
  const { packs } = await assetPaths();
  const app = await readJson(path.join(packs, slug, 'app-definition.json'));
  return app ? { app, source: `IndustryPacks/${slug}` } : null;
}

// `forge scaffold` compiles the pack `brief` resolved. Without `forge/brief.json` it throws
// an uncaught `No brief at <root>/forge/brief.json. Run `forge brief` first.` — a stack
// trace on stderr, an empty stdout, so this layer returned `forgeResult: null` and relayed
// the trace. Pasted from a real run on a fresh `d11/`.
//
// Three things wrong with letting that through, and the third is why this is a precheck
// rather than a nicer error message. `forge brief` cannot be typed here — forge is vendored,
// not on PATH. It also cannot be run the way that sentence implies: `brief` needs the
// request itself on stdin, and a reader who types the command they were given gets a second
// failure. And the run root is the likeliest thing that is actually wrong — a fresh
// directory, or a sibling of the one that was briefed.
// One line per command, verdict included — `flow-log.mjs` writes it and `budget` reads it.
async function lastBriefVerdict(root) {
  const log = await readFile(path.join(root, 'forge/nocode-flow.log'), 'utf8').catch(() => null);
  if (log === null) return null;
  const attempts = log.split('\n').filter(line => /\sbrief\s+(ok|fail)\b/u.test(line));
  const last = attempts.at(-1);
  return last ? (last.includes(' brief ok') ? 'succeeded' : 'failed') : null;
}

async function briefPrecheck(root) {
  const { existsSync } = await import('node:fs');
  const briefed = existsSync(path.join(root, 'forge/brief.json'));
  const request = existsSync(path.join(root, 'forge/user-prompt.md'));
  if (briefed && request) return null;

  // `brief.json` is not proof that `brief` ran. `forge derive` writes a provisional one of
  // its own for the pack it just authored, and writes no `forge/user-prompt.md` -- so a
  // root that went straight to `derive` satisfies the check above and fails one command
  // later, inside forge, with a bare `ENOENT: no such file or directory, open
  // '<root>/forge/user-prompt.md'` and a node stack. That is the file
  // `bootstrap-selection.mjs` is handed as `--prompt-file`, so it is the file this gate
  // has to ask about; asking about `brief.json` instead was asking whether *some* command
  // had written to `forge/`.
  //
  // Its own branch because the recovery is different and cheaper than any of the three
  // below: nothing is wrong with the domain, `brief` simply has not run yet, and running
  // it now resolves the pack `derive` just authored rather than a shipped one -- measured
  // on this repo, `derive` -> `brief` -> `scaffold` compiles the derived pack and delivers.
  // So this says "brief this root", not "start over".
  if (briefed && !request) {
    return {
      status: 'blocked',
      stage: 'request-missing',
      detail: `no forge/user-prompt.md at ${root}, so forge scaffold has no request text to `
        + 'compile the pack against',
      why: '`forge/brief.json` is here but the request is not, which is what a root that ran '
        + '`derive` without ever running `brief` looks like: `derive` writes a provisional '
        + 'brief for the pack it authored and never writes the request down.',
      fix: 'nocode brief <root> --prompt-stdin, with the request itself on stdin:\n'
        + '  node "$NOCODE" brief ' + root + ' --prompt-stdin <<\'EOF\'\n'
        + '  <the user\'s request, verbatim>\n'
        + '  EOF\n'
        + 'then scaffold the same root. Briefing after `derive` is safe and is not a restart: '
        + 'it resolves the local pack `derive` just wrote, not a shipped one, and the domain '
        + 'on disk is untouched.',
    };
  }

  const scaffolded = existsSync(path.join(root, 'generated-app/industry/final-app-definition.json'));
  const priorBrief = await lastBriefVerdict(root);
  return {
    status: 'blocked',
    stage: 'brief-missing',
    detail: `no forge/brief.json at ${root}, so there is no resolved pack for scaffold to compile`,
    ...(scaffolded
      // A root with an app but no brief is not an unbriefed run — it is one that was moved
      // or copied without its `forge/` directory, and re-briefing it would resolve a pack
      // against a request nobody re-stated.
      ? {
        why: 'this root already holds a compiled app, so it was briefed somewhere else and '
          + 'copied here without its `forge/` directory. Scaffolding again would resolve a '
          + 'fresh pack over the app that is already there.',
        fix: 'copy `forge/` over from the root this app was built in, or work in that root. '
          + 'To change the app that is here, `nocode summary <root>` says what it is and '
          + 'which command changes what — no scaffold needed.',
      }
      : priorBrief === 'failed'
        // Telling somebody to run the command they already ran is telling them to repeat a
        // failure. `forge/nocode-flow.log` records every command with its verdict, and a
        // `brief fail` there means the request never resolved a pack — re-running it
        // unchanged produces the same refusal, which this run has already paid for once.
        ? {
          why: '`brief` has run in this root and its last attempt failed. The brief was '
            + 'never written, so this is that failure surfacing one command later.',
          fix: 'read why `brief` refused before re-running it — a request no pack covers is '
            + 'answered by authoring the domain (`nocode derive <root> --stdin`), not by '
            + 'briefing again. `nocode budget <root>` prints this root\'s command log.',
        }
      : {
        fix: 'nocode brief <root> --prompt-stdin, with the request itself on stdin:\n'
          + '  node "$NOCODE" brief ' + root + ' --prompt-stdin <<\'EOF\'\n'
          + '  <the user\'s request, verbatim>\n'
          + '  EOF\n'
          + 'then scaffold the same root. `brief` reads the request; it cannot be run without one.',
      }),
  };
}

/**
 * The evaluation door the request itself publishes, written onto the compiled contract.
 *
 * **The fourth gap in the same defect, and the one nobody was standing in.** A request in
 * this family closes with `| 角色 | 登录标识 | 密码 | 预期落点 |` and a `登录入口：` line —
 * the account a reviewer has been told to sign in with. `prdAccessRoles` reads that table
 * correctly and `prdEvalAccess` turns it into the contract key, and until this function
 * existed the only production caller of either was `prd-draft.mjs`, on the
 * `prd-payload --draft` branch. A delivery whose `brief` resolves a shipped industry pack
 * goes `brief → scaffold` and never touches that branch, so `app.evalAccess` arrived at
 * `domain-plan.mjs` as `undefined`, its author branch had nothing to accept, and its
 * synthesize branch built the only door there was: `identifier = <role id>`, passcode a
 * function of the contract digest. Measured on a delivered memorial portal — the request's
 * own `eval.admin@…` / `EvalOnly!2026` got `UNAUTHORIZED` from the API and
 * 「这个登录标识和口令不匹配任何评测账号。」 from the page, while `admin` / `2f6ndbzfbs`
 * signed in. The door worked; it answered to a key nobody had been given.
 *
 * Three properties this has to have, and each of them is a way the previous three attempts
 * missed:
 *
 *  * **One reader, both branches.** The conversion is `prdEvalAccess`, beside the table
 *    reader, and this is a caller rather than a second copy. Two copies is how one branch
 *    came to issue what the other refuses.
 *  * **Silence when nothing is declared.** No table, or a table with no passcode, and this
 *    writes nothing at all — the synthesized door is the right answer for every product
 *    that never mentions accounts, and it is what `evalAccess()`'s own comments were
 *    written for.
 *  * **Accounts bound to roles the contract declares.** `evalAccess()` filters an account
 *    whose role nothing declares, so writing one would compile a door with no accounts and
 *    fall *back* to synthesis with the reader believing it had been honoured. Refused here
 *    and reported instead, because 「表里的角色这份契约没有」 is a fact about the request
 *    and the pack, not a thing to paper over.
 *
 * Runs between `forge scaffold` and the render, so the recompile happens before anything
 * reads the plan. `null` when there is nothing to say.
 */
export async function declareEvalAccess(root, appRoot) {
  const request = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8').catch(() => '');
  if (!request.trim()) return null;
  const { prdEvalAccess } = await import('./prd-prose.mjs');
  const declared = prdEvalAccess(request);
  if (!declared) return null;

  const contractPath = path.join(appRoot, 'industry/final-app-definition.json');
  const source = await readFile(contractPath, 'utf8').catch(() => null);
  if (source === null) return null;
  let contract;
  try {
    contract = JSON.parse(source);
  } catch {
    return null;
  }
  const app = contract?.app;
  if (!app || typeof app !== 'object') return null;
  // An authored `evalAccess` outranks this. `derive`'s payload carries one on the draft
  // branch and a pack may declare one of its own; overwriting either would be this function
  // arguing with the very declaration it exists to honour.
  if (app.evalAccess !== undefined) {
    return { status: 'already-declared', accounts: (app.evalAccess?.accounts ?? []).length };
  }
  const roles = Object.keys(app.roles?.roles ?? app.roles ?? {}).filter(key => key !== 'defaultRole');
  const accounts = declared.accounts.filter(account => roles.includes(account.role));
  if (accounts.length === 0) {
    return {
      status: 'unmatched-roles',
      declared: declared.accounts.map(account => account.role),
      contractRoles: roles,
      detail: 'the request publishes evaluation accounts, and every one of them names a role '
        + 'this contract does not declare — so none can be bound and the sign-in door stays '
        + 'the synthesized one.',
      fix: 'the role ids are derived from the login column of the request\'s own table — the '
        + 'part before the `@`. Either the pack names its roles differently, or the request\'s '
        + 'table and the resolved domain disagree about who the personas are; `contractRoles` '
        + 'above lists the roles the contract carries.',
    };
  }

  app.evalAccess = {
    passcode: declared.passcode,
    accounts,
    // The address the request told the reviewer to open. Kept beside the credentials rather
    // than in a second key because it is the third column of the same declaration, and a
    // door at an address nobody was given is the same delivered failure as a key nobody
    // was given — a review of exactly this product filed both.
    ...(declared.loginPath ? { loginPath: declared.loginPath } : {}),
  };
  await writeFile(contractPath, `${JSON.stringify(contract, null, 2)}\n`);

  // `server/manus-domain/plan.ts` is the file the server reads, and it was compiled from
  // the contract a moment ago without this key. Recompiled through forge's own
  // `recompileFromContract` rather than a second compile written here: it is the same
  // function forge's own extend and restore paths call, so the plan, the projections and
  // the client contract cannot disagree about what was just written.
  const { forgeRoot } = await import('./lib/assets.mjs');
  const { pathToFileURL } = await import('node:url');
  const forge = await forgeRoot();
  const { recompileFromContract } = await import(
    pathToFileURL(path.join(forge, 'scripts/extend-contract.mjs')).href
  );
  let regenerated;
  try {
    regenerated = await recompileFromContract(appRoot, contract);
  } catch (error) {
    // The contract on disk now declares a door the compiled plan does not carry, which is
    // worse than either state on its own: `verify` would read the declaration and the
    // server would answer the synthesized key. Put the contract back and say so.
    await writeFile(contractPath, source);
    return {
      status: 'blocked',
      stage: 'eval-access-recompile',
      detail: String(error?.message ?? error).slice(0, 1000),
      note: 'the contract was restored, so the product still ships the synthesized door — '
        + 'the credentials the request publishes will be refused.',
    };
  }
  // `recompileFromContract` writes the plan the server imports; `industry/domain-plan.json`
  // is the copy `verify`, `preview`, `smoke` and `judge` read to print the accounts in the
  // handover note. Written here because those four are this skill's, and a handover note
  // that prints the synthesized passcode for a product that no longer uses it sends a
  // reviewer to a door that refuses them.
  const { assetPaths: paths } = await import('./lib/assets.mjs');
  const { scripts } = await paths();
  const [{ compileDomainPlan }, { createContractLayerProjections }] = await Promise.all([
    import(pathToFileURL(path.join(scripts, 'domain-plan.mjs')).href),
    import(pathToFileURL(path.join(scripts, 'contract-layer-projections.mjs')).href),
  ]);
  const layers = createContractLayerProjections(contract);
  const plan = compileDomainPlan(layers.domain, { template: 'web-db-user' });
  await writeFile(
    path.join(appRoot, 'industry/domain-plan.json'), `${JSON.stringify(plan, null, 2)}\n`,
  );

  return {
    status: 'ok',
    accounts: accounts.map(account => account.identifier),
    roles: accounts.map(account => account.role),
    ...(declared.loginPath ? { loginPath: declared.loginPath } : {}),
    scope: plan.evalAccess?.scope ?? null,
    regenerated: regenerated?.regenerated ?? [],
    detail: 'the request publishes these accounts, so the server now checks them instead of '
      + 'the passcode this pipeline would have synthesized. Hand them over with the URL.',
  };
}

export async function scaffold(root, {
  onProgress, skipInstall = false, databaseTool, runtime, packScope = false, restart = false,
} = {}) {
  const missing = await briefPrecheck(root);
  if (missing) return missing;
  // Before anything moves. `--restart` renames `generated-app` to
  // `generated-app.interrupted-N`, and a dev server started against the old name follows
  // the *inode*: it goes on opening `.data/app.sqlite` under the archive while Vite serves
  // the fresh client files by absolute path. New code, previous domain's records, and
  // nothing on either side reports it — `verify` reads files and `judge` reads that same
  // poisoned server. See `stopRecordedPreview` for the run this was measured on.
  const stoppedPreview = restart ? await stopStalePreview(root, onProgress) : null;
  const unfillable = await writeUnfillableFields(root, onProgress);
  onProgress?.('forge scaffold: database, tRPC API, contract.ts');
  const scaffoldArgs = [
    'scaffold', root,
    ...(skipInstall ? ['--skip-install'] : []),
    // The escape from `RUN_IN_PROGRESS`, and it used to be unreachable through this
    // command. Forge refuses a second scaffold into a root that already holds one and
    // names the recovery itself -- `next: forge scaffold <root> --restart` -- but this
    // options object was an allowlist, `restart` was not on it, and `nocode scaffold
    // <root> --restart` therefore dropped the flag and re-ran the identical refusal.
    // Measured on a recorded run: the same blocked JSON twice, three minutes apart, the
    // second one in answer to the flag that exists to clear it. The run concluded the
    // re-scaffold was impossible and spent the next ten minutes hand-editing
    // `plan.ts`, `repository.ts` and `router.ts` to replicate what the compiler would
    // have emitted from the pack it had just edited.
    ...(restart ? ['--restart'] : []),
    // Passed straight through to `forge scaffold`, which passes them straight
    // through to `bootstrap-selection.mjs` (both default to 'auto' there if
    // omitted) — dajgo-nocode has no opinion of its own on database/runtime choice,
    // the same as it has none on entities or state machines: that decision belongs
    // to forge's compiler, not to the render step layered on top of it.
    ...(databaseTool ? ['--database-tool', String(databaseTool)] : []),
    ...(runtime ? ['--runtime', String(runtime)] : []),
    // Scaffold the pack at its own declared scope, with no request to measure it
    // against — what a corpus sweep over the pack library needs, and what neither
    // preflight nor prompt-scope pruning has anything to check for. Off unless asked:
    // a delivery always has a request, and both gates are right for one.
    ...(packScope ? ['--pack-scope'] : []),
  ];
  // `--skip-install` has to reach the prewarm too, or it skips the install and keeps
  // the download.
  //
  // `create-vite-app.mjs` ends every scaffold by spawning a *detached, unref'd*
  // `pnpm fetch --ignore-workspace`, deliberately: it pulls the lockfile's tarballs into
  // the store while the model is still authoring, so the install that follows is a warm
  // link instead of a cold fetch. That is right for a delivery and exactly wrong for a
  // sweep that has said it will never install — 416 packs spawn 416 detached fetches
  // whose entire product is discarded with the scratch directory. Measured while both
  // corpus runs were in flight: a machine with 8 cores at load average 60-120, almost
  // all of it `pnpm fetch`, on runs doing no installation at all. Because the child is
  // detached and unref'd, it also outlives the scaffold that started it, so the cost
  // lands on whatever is running next.
  //
  // forge already has the switch (`DAJGO_SKIP_PREWARM`); it just was not wired to the
  // flag that means the same thing.
  const scaffoldRun = await runForge(scaffoldArgs, skipInstall ? { env: { DAJGO_SKIP_PREWARM: '1' } } : {});
  const scaffoldResult = parseForgeJson(scaffoldRun.stdout);
  if (scaffoldRun.code !== 0 || !scaffoldResult || scaffoldResult.status !== 'ok') {
    return {
      status: 'blocked',
      stage: 'forge-scaffold',
      forgeResult: scaffoldResult,
      stderr: scaffoldRun.stderr.slice(0, 4000) || undefined,
    };
  }

  const appRoot = resolveAppRoot(root);
  // Before the render, so the Views this gives back are drawn by the same pass as the rest.
  //
  // Pruning runs on every scaffold, including the `--restart` inside `redomain`, so a
  // rescaffold takes back exactly the Views a previous `nocode restore` asked for — and
  // nothing in the payload, the contract or the pack remembers that somebody asked. The
  // hotel console run typed the same thirteen entity names twice; a run that does not
  // notice ships fifteen fewer pages with every gate green, because every gate reads the
  // pruned contract. Never fails the scaffold: see `replayRestored`.
  // 手写载荷里声明的视图不是「包的附件」，是请求本身。prompt-scope 剪枝按请求原文锚定
  // 页面，对一个 derive 出来的本地包它剪掉的正是作者刚写下的 tenants / products / payments /
  // storefront —— 实测（2026-09-07，Masader）13 个视图剪掉 7 个，作者读输出、查 `restore --help`、
  // 再要回来，一分钟；之后每次 redomain 都再剪再补。这里把被剪视图的实体直接记进
  // `forge/restored-views.json`，下面那一步 `replayRestored` 就在同一次 scaffold 里要回来。
  const authoredPruned = await rememberAuthoredPrunedViews(root, appRoot, scaffoldResult?.packId);
  if (authoredPruned) {
    onProgress?.(`${authoredPruned.entities.length} entit(ies) whose Views pruning took from the `
      + 'authored payload are asked back in this same scaffold');
  }
  const restoredViews = await replayRestored(root, appRoot, {
    onProgress, runForge, parseForgeJson,
  });
  // Prompt-scope derivation can leave a request-owned entity in the schema/API without a
  // page, or grant a CRUD verb that no generated surface declares. Both are deterministic
  // contract gaps, so close them in one `forge extend` call before the renderer runs. The
  // completion policy deliberately ignores pack supplements; see generic-surface-completion.
  const genericSurfaceCompletion = await completeGenericSurfaces(root, appRoot, {
    onProgress, runForge, parseForgeJson,
  });
  if (genericSurfaceCompletion?.status === 'blocked') return genericSurfaceCompletion;
  // 名单与授权的漂移在这里补，因为下面每一道门（capability plan、navigation-access、judge）
  // 读的都是这一步之后的合同 —— 见 widen-navigation.mjs 头部。失败只记录，不拦 scaffold：
  // 放宽本身是修一个 warn 级的门，不该反过来把整次构建拦死。
  const navigationWidened = await widenNavigationToReaders(appRoot, { onProgress })
    .catch(error => ({ status: 'skipped', error: String(error?.message ?? error).slice(0, 300) }));
  const compiledContract = extractContract(
    await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'),
  );
  // 能力选择要看**领域**契约,不只是客户端投影。
  //
  // `capabilityPlan` 自己写着「声明了 `documents` 就选 `document.pdf`」,连测试都有
  // (`documents-select-pdf-capability.test.mjs`)。可是这里喂给它的是 `client/src/contract.ts`
  // —— 那是 `projectContract` 按白名单逐键重建出来的投影,`documents` 与 `integrations`
  // 都不在名单里(客户端是在运行时从 actor 端点拿版式清单的)。于是那条规则在流水线里
  // **永远不成立**:只有当请求正文碰巧写了「PDF」,`requestedCapabilities` 才会救它一把。
  //
  // 代价不是少一个能力,是**应用编译不出来**:`record-pdf.ts` 无条件发出并 `import 'pdf-lib'`,
  // 而 pdf-lib 只在选中 `document.pdf` 时才安装 —— typecheck 与 build 双双 TS2307。
  // 实测两份产物:一份请求里写了「PDF导出」的正常,另一份只在载荷里声明 `documents`、
  // 请求正文一个 PDF 字样都没有的,装不上包、build 直接红。
  // 这正是 `conditional-package-static-specifier` 记过的那一族,换了一个入口复发。
  const domainDefinition = await readFile(
    path.join(appRoot, 'industry/final-app-definition.json'), 'utf8',
  ).then(text => JSON.parse(text)).catch(() => null);
  const domainApp = domainDefinition?.app ?? domainDefinition ?? {};
  const capabilityContract = {
    ...compiledContract,
    ...(Array.isArray(domainApp.documents) && domainApp.documents.length > 0
      ? { documents: domainApp.documents } : {}),
    ...(Array.isArray(domainApp.integrations) && domainApp.integrations.length > 0
      ? { integrations: domainApp.integrations } : {}),
  };
  const request = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8').catch(() => '');
  const capabilities = await applyCapabilityPlan(
    appRoot,
    capabilityPlan({ contract: capabilityContract, request }),
    { runForge, skipInstall },
  );
  if (capabilities.status === 'blocked') return capabilities;
  // After the last `forge extend` on this path and before the render.
  //
  // After, because `completeGenericSurfaces` and `applyCapabilityPlan` both rewrite the
  // contract through forge and would carry a door written ahead of them along for the ride
  // or drop it; before, because the render decides which path the door is mounted on and it
  // reads the contract this writes.
  const evalAccessDeclared = await declareEvalAccess(root, appRoot);
  if (evalAccessDeclared?.status === 'blocked') return evalAccessDeclared;
  if (evalAccessDeclared?.status === 'ok') {
    onProgress?.(`the request publishes ${evalAccessDeclared.accounts.length} evaluation `
      + `account(s); the door now checks them — see result.evalAccess`);
  }
  const rendered = await renderApp(appRoot, { onProgress });
  const structures = await appendStructuresApi(root, appRoot);
  const domain = await appendDomainApi(root, appRoot);
  if (structures) {
    onProgress?.(`brief.md now lists the ${structures.modules} structure module(s) this `
      + 'renderer ships — see result.structuresApi');
  }
  const promptScope = await prunedScope(appRoot);
  const lifecycleExposure = await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8')
    .then(source => consumerLifecycleExposure(extractContract(source), rendered.audience))
    .catch(() => null);
  if (lifecycleExposure) {
    onProgress?.(`${lifecycleExposure.surfaces.length} consumer surface(s) show operational `
      + 'lifecycle states — see result.consumerLifecycleExposure');
  }
  if (promptScope) {
    onProgress?.(`prompt-scope pruning dropped ${promptScope.prunedViewIds.length} declared View(s) `
      + `— see result.promptScopePruned`);
  }

  // `--skip-install` used to mean "skip forge's scaffold-time install" and then run
  // `forge install` here anyway, which is the step that fetches dependencies — so the
  // flag skipped a few seconds and kept the minutes. Measured during the full-corpus
  // sweep: twelve concurrent `pnpm fetch --ignore-workspace` processes were the single
  // largest consumer of the machine, on runs that had asked for no install at all and
  // only ever read `client/src/contract.ts` and `client/src/view-renderer/view-registry.ts`
  // — both of which are written above, by `forge scaffold` and by `renderApp`, before
  // this line. The flag now means what it says.
  //
  // It is still the wrong flag for building an app: without this step the primitives the
  // render newly imports are not materialized and the app will not typecheck, which is
  // why the returned `installed` says so rather than being quietly absent.
  let installResult;
  if (skipInstall) {
    installResult = {
      status: 'skipped',
      why: '--skip-install: no primitive was materialized and no dependency was fetched. '
        + 'The generated sources are complete; the app is not buildable until `forge install` runs.',
    };
  } else {
    onProgress?.('forge install: materialize any primitive the render newly imports');
    const installRun = await runForge(['install', appRoot]);
    installResult = parseForgeJson(installRun.stdout);
    // The capability packages, read back off disk rather than off the report that said
    // they were installed.
    //
    // `applyCapabilityPlan` runs `pnpm add` and answers `ok` — and on two measured
    // products the packages were in `package.json` and **not in `node_modules`** by the
    // time this function returned, so `typecheck` and `build` both failed on
    // `Cannot find module 'pdf-lib'`, which reads as a broken template rather than as a
    // missing install. A third product had them, and the only difference was that it had
    // been through an extra `redomain` — that is, the outcome was not deterministic, and
    // an intermittent failure of this shape costs a whole diagnosis before the one-line
    // answer (`pnpm install`) is found.
    //
    // So it is asked rather than assumed: every declared package is resolved from the app
    // root, and the ones that are not are installed again through the same forge command.
    // A product declaring no capability package does none of this.
    const declared = (capabilities?.packages ?? [])
      .map(entry => String(entry).slice(0, String(entry).lastIndexOf('@')))
      .filter(Boolean);
    const missing = [];
    for (const name of declared) {
      const resolved = await stat(path.join(appRoot, 'node_modules', ...name.split('/')))
        .then(() => true).catch(() => false);
      if (!resolved) missing.push(name);
    }
    if (missing.length > 0) {
      onProgress?.(`capability packages declared but not on disk: ${missing.join(', ')} — installing again`);
      const repaired = await runForge(['install', appRoot, '--package', (capabilities?.packages ?? []).join(',')]);
      installResult = {
        ...installResult,
        capabilityPackagesRepaired: {
          missing,
          result: parseForgeJson(repaired.stdout),
          why: 'declared in `package.json` and absent from `node_modules` after the first '
            + 'install; typecheck and build fail on the import rather than on anything the '
            + 'product got wrong',
        },
      };
    }
  }

  // 放在最后，不是紧跟着那次安装:实测里紧跟着查的时候包还在,等 scaffold 返回时没了 ——
  // 也就是说这一步之后还有东西把它们拿走了。判据要问的是「这个函数交出去的那一刻在不在」。
  //
  // `applyCapabilityPlan` 跑完 `pnpm add` 答 `ok`,而在三个实测产物里有两个,函数返回时
  // 那些包在 `package.json` 里、**不在 `node_modules` 里**:typecheck 与 build 双双失败在
  // `Cannot find module 'pdf-lib'`,读起来像模板坏了。好的那个只是中间多过了一次
  // `redomain` —— 也就是说这件事不确定,而这种形状的间歇失败要先付一整轮诊断,
  // 才找到那句一行的答案(`pnpm install`)。
  //
  // 所以读盘问一次:每个声明的包按名字解析到 `node_modules`(作用域包拆开),
  // 缺的那些走同一条 forge 命令再装一遍。没有声明能力包的产品一步都不多走。
  if (!skipInstall) {
    const declaredPackages = capabilities?.packages ?? [];
    const absent = [];
    for (const entry of declaredPackages) {
      const name = String(entry).slice(0, String(entry).lastIndexOf('@'));
      if (!name) continue;
      const resolved = await stat(path.join(appRoot, 'node_modules', ...name.split('/')))
        .then(() => true).catch(() => false);
      if (!resolved) absent.push(name);
    }
    if (absent.length > 0) {
      onProgress?.(`capability packages declared but not on disk: ${absent.join(', ')} — installing again`);
      const repaired = await runForge(['install', appRoot, '--package', declaredPackages.join(',')]);
      installResult = {
        ...installResult,
        capabilityPackagesRepaired: {
          missing: absent,
          result: parseForgeJson(repaired.stdout),
          why: 'declared in `package.json` and absent from `node_modules` when `scaffold` was '
            + 'about to return; typecheck and build fail on the import rather than on anything '
            + 'the product got wrong',
        },
      };
    }
  }

  return {
    status: 'ok',
    appRoot,
    // Everything forge said, minus the keys this flow explicitly replaces — a denylist,
    // not an allowlist, and the difference is the whole bug.
    //
    // This used to keep two keys, `dependencies` and `inventory`. Measured on a real
    // scaffold, forge's result is 16 keys and **4,197 bytes total**: the filter was not
    // buying anything, and what it silently dropped included `uncoveredByContract` — the
    // business nouns the shipped contract does not carry, i.e. precisely the report that
    // answers "did this build everything that was asked for". A run asked that question
    // and got no answer, because the answer had been discarded one layer up.
    //
    // Narrowing an allowlist would only shrink the same failure: the next key forge adds
    // would still vanish, still without a sound. Forwarding by default inverts it — a new
    // key shows up on its own, and anything missing is missing because a line below names
    // it and says why.
    forgeScaffold: Object.fromEntries(
      Object.entries({
        ...scaffoldResult,
        // The one key forwarding-by-default gets wrong: forge's restart accounting reads
        // a marker this flow's pages do not carry. See `restartCost`.
        ...(scaffoldResult.restarted
          ? { restarted: await restartCost(scaffoldResult.restarted, { appRoot }) }
          : {}),
      }).filter(([key]) => !FORGE_KEYS_REPLACED.has(key)),
    ),
    ...(structures ? { structuresApi: structures } : {}),
    ...(domain ? { domainApi: domain } : {}),
    ...(promptScope ? { promptScopePruned: promptScope } : {}),
    // Beside the pruning that made it necessary, so the two are read together: this names
    // the Views pruning took a second time and this scaffold asked back on its own.
    ...(restoredViews ? { restoredViews } : {}),
    ...(genericSurfaceCompletion ? { genericSurfaceCompletion } : {}),
    ...(navigationWidened && (navigationWidened.changes?.length || navigationWidened.status) ? { navigationWidened } : {}),
    // The credentials to hand over, or the reason there are none. Reported on the result
    // rather than only logged because the identifiers are what a reviewer types, and a
    // scaffold that silently kept the synthesized passcode is the failure this key exists
    // to make visible.
    ...(evalAccessDeclared ? { evalAccess: evalAccessDeclared } : {}),
    capabilities,
    ...(lifecycleExposure ? { consumerLifecycleExposure: lifecycleExposure } : {}),
    // Reported rather than done in silence: the URL the caller was handed a moment ago
    // stops answering here, and a run that does not know that reads the next page it opens
    // as a defect in the product.
    ...(stoppedPreview ? { stoppedPreview } : {}),
    rendered,
    installed: installResult,
    // Preview first, then seed. This line used to read `fixtures --apply, then preview`
    // and it is the line a run actually follows -- SKILL.md's flow block is read once,
    // this arrives at the moment the decision is taken. Behind it a measured delivery
    // sat 6m02s between working code and an address anybody could open, all of it an
    // *optional* fixture review. `preview` reads no seed plan, and `fixtures --apply`
    // replays into the live database, so the server started here serves the rows without
    // a restart -- the ordering was sequence, never dependency.
    next: `nocode preview ${root}, then nocode fixtures ${root} --apply`,
  };
}
