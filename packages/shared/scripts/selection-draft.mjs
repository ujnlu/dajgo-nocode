import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractExplicitRequirements, scopeRequirementSource } from './requirement-baseline.mjs';
import { createImplementationCoverageManifest, LANGUAGE_WORDS } from './sync-implementation-coverage.mjs';
import { resolveGenerationLocale } from './generation-locale.mjs';

const AUDIENCES = new Set(['toc', 'tob']);
// `crud` / `增删改查` — the one word a PRD writes when it means all three verbs at once, and
// the word this table did not know.
//
// Without it a leaf reading 「支持CRUD」 or 「供应商管理：CRUD，城市关联」 has no action
// intent, so no `action:*` key is ever selected for it. Two consequences, and the second is
// the one that stops a run: a page that the request says must create, edit and delete is
// traced to a `view:` and nothing else; and where that View is a Dashboard — which carries
// no entity — the tuple is `view:` alone, which is exactly what `REQUIREMENT_DOMAIN_GAP`
// refuses. Reproduced from a blocked scaffold: `prompt-63e1bc61f11a` 「支持CRUD」 mapped to
// `["view:care-command-center"]`, and the recovery it printed — add surfaces to the pack —
// names nothing that closes it, because the missing half was a verb this regex could not see.
//
// Calibrated on the request corpus rather than guessed: 12 of the 35 stored request
// documents write `CRUD` or `增删改查`, in lines like 「供应商管理：CRUD，城市关联，CSV批量
// 导入。」 and 「员工管理：CRUD支持，关联公司」 — an entity, and all three verbs on it.
//
// Deliberately not added to `MUTATION_INTENT_TYPES`: that table narrows which action *type*
// a leaf means, and CRUD means all of them. Leaving `mutationTypesFor` undefined is the
// honest answer and lets the View's own verbs decide, which is what an unnarrowed intent
// already does everywhere else.
const ACTION_INTENT_PATTERN = /(?:\b(?:create|add|upload|submit|save|edit|update|delete|schedule|book|approve|reject|ban|crud)\b|新增|新建|创建|添加|上传|提交|保存|编辑|更新|删除|增删改查|安排|叫号|入座|补货|审批|驳回|封禁|支持[^。；]*(?:分配|调整|记录|预约|预订|订座))/iu;
const MUTATING_ACTION_TYPES = new Set([
  'create', 'update', 'delete', 'remove', 'upsert', 'transition', 'update_status', 'submit',
]);
const NON_STANDALONE_VIEW_TYPE = /^(?:RecordHighlights|GlobalSearch|QuickActionBar|AIRecordSummary|ApprovalPanel|BulkEdit|ImportWizard)View$/u;
// A PRD clause that names its own product surface stays a surface clause even
// when it also mentions copy, sign-in, deployment, or a rule. Demoting one to
// visual-constraint or infrastructure drops the page in silence:
// suggestRequirementContractKeys never picks a view:* for those two kinds and
// requirement coverage exempts them from REQUIREMENT_VIEW_GAP, so the surface
// reaches neither the contract nor a gate. A clause that scopes every surface
// at once ("所有页面采用暖色调") declares no page of its own and keeps its
// constraint kind.
//
// `domain-rule` was left out of that guard and fails worse than silently. It is
// grouped with infrastructure in suggestRequirementContractKeys, so it is denied a
// view:* -- and it is *not* in requirement-coverage's exemption list, so it is
// required to have one. Any clause that names a page and also carries 规则, 审计 or
// 权限 therefore lands in a state nothing can satisfy. Two clauses in one recorded
// run did, both opening 设置…页面:
//
//   设置部门预算使用统计页面，按部门维度统计预算使用情况  -> surface-capability, view mapped
//   设置操作审计页面，保留全流程操作审计记录              -> domain-rule, REQUIREMENT_VIEW_GAP
//
// The only difference is 审计. The run answered the gap the one way that moves it --
// rewording the requirement -- and since the id is a hash of the text, each rewrite
// produced a fresh id and a fresh gap: six rounds, and a delivered user-prompt.md that
// no longer said what was asked for.
const SURFACE_NOUN = /(?:页面|门户|首页|主页|工作台|仪表盘|看板|个人中心|[一-鿿]{1,5}(?<![分翻换一网])页|\b(?:page|screen|dashboard|portal)\b)/iu;
const GLOBAL_SURFACE_SCOPE = /(?:所有|每一个|每个|各个|各|全部|整体|全站|\b(?:all|every|each)\s+)(?:的)?\s*(?:页面|页|pages?|screens?)/giu;

function namesOwnSurface(text) {
  return SURFACE_NOUN.test(String(text ?? '').replace(GLOBAL_SURFACE_SCOPE, ''));
}

const SEMANTIC_STOPWORDS = new Set([
  '支持', '展示', '使用', '提供', '可以', '需要', '包含', '管理', '当前', '至少', '必须',
  'the', 'and', 'with', 'from', 'into', 'view', 'page', 'data', 'management',
]);

// Memoised for the same reason `requirement-baseline.mjs`'s `shingles` is: the only
// caller is the inner half of a nested loop, and the value it tokenises belongs to the
// outer half.
//
// `candidateScore(requirement.text, candidate)` is reached from
// `requirements.map(r => candidates.map(c => candidateScore(r.text, c)))`, so this runs
// once per (requirement, candidate) pair while depending on the requirement alone —
// every candidate after the first re-derives a token list that cannot have changed.
//
// Measured by CPU profile of `bootstrap-selection.mjs` on a 59-module PRD: 2.63s of a
// 14.4s run, the single largest cost in it, on ~1.2K distinct requirement strings.
//
// Module-scoped rather than call-scoped because the two call sites are separate
// functions. That is safe here and would not be everywhere: this module is only ever
// loaded by a short-lived CLI process that exits when the selection is written, so the
// map dies with it. A long-lived host importing this would want a bounded cache.
const semanticTokenCache = new Map();

function semanticTokens(value) {
  const key = String(value ?? '');
  const memoised = semanticTokenCache.get(key);
  if (memoised !== undefined) return memoised;
  const normalized = key.toLowerCase();
  const tokens = new Set(
    normalized.match(/[a-z][a-z0-9-]{1,}|[\p{Script=Han}]{2,}/gu) ?? [],
  );
  for (const chunk of normalized.match(/[\p{Script=Han}]{2,}/gu) ?? []) {
    for (let index = 0; index < chunk.length - 1; index += 1) {
      tokens.add(chunk.slice(index, index + 2));
    }
  }
  const result = [...tokens].filter(token => !SEMANTIC_STOPWORDS.has(token));
  semanticTokenCache.set(key, result);
  return result;
}

function candidateScore(requirementText, candidate) {
  const haystack = String(candidate.searchText ?? '').toLowerCase();
  const label = String(candidate.label ?? '').toLowerCase();
  const normalizedRequirement = String(requirementText).toLowerCase();
  let score = label.length >= 2 && normalizedRequirement.includes(label) ? 20 : 0;
  for (const token of semanticTokens(requirementText)) {
    if (token.length >= 2 && haystack.includes(token)) score += token.length >= 4 ? 4 : 1;
  }
  return score;
}

function fallbackViewForRequirement(text, candidates) {
  const source = String(text ?? '');
  const typePatterns = [
    [/前台|消费者|顾客|宾客|customer|consumer|guest/iu, /CustomerJourney|Catalog|Gallery/iu],
    [/首页|总览|指标|趋势|分布|分析|提醒|dashboard|overview|analytics/iu, /Analytics|Dashboard|Composite/iu],
    [/菜单|目录|卡片|图文|catalog|gallery/iu, /Catalog|Gallery/iu],
    [/日历|日期|排期|calendar|schedule/iu, /Calendar|Schedule/iu],
    [/看板|状态|流程|队列|board|kanban|workflow|queue/iu, /Board|Kanban|Workflow|Queue/iu],
    [/详情|档案|detail|profile/iu, /Detail|Profile/iu],
    [/表单|提交|新建|创建|form|create/iu, /Form/iu],
    [/列表|记录|管理|list|record/iu, /List|Booking|Inventory/iu],
  ];
  for (const [intent, viewType] of typePatterns) {
    if (!intent.test(source)) continue;
    const matched = candidates.find(candidate => candidate.kind === 'view' && viewType.test(String(candidate.searchText)));
    if (matched) return matched;
  }
  return undefined;
}

// A leaf that says "delete" is not covered by a create action, however valid that
// key is. Preferring the action type the verb asks for costs nothing when the
// contract offers it, and falls back to the previous choice when it does not, so
// this sharpens mappings without newly blocking any prompt.
const MUTATION_INTENT_TYPES = [
  [/删除|移除|下架|\bdelete\b|\bremove\b/iu, new Set(['delete', 'remove'])],
  [/编辑|修改|更新|\bedit\b|\bupdate\b/iu, new Set(['update', 'edit', 'upsert', 'update_status', 'transition'])],
  [/新增|新建|创建|上传|提交|添加|\bcreate\b|\badd\b|\bupload\b|\bsubmit\b/iu, new Set(['create', 'upsert', 'submit'])],
];

function mutationTypesFor(text) {
  return MUTATION_INTENT_TYPES.find(([pattern]) => pattern.test(String(text ?? '')))?.[1];
}

// The three spellings `app.roles` arrives in. Only the labels are read through this --
// which roles exist is the manifest's answer, above -- so an unrecognised shape degrades
// to matching on role ids rather than to a role that cannot be mapped.
function roleEntries(roles) {
  const source = roles?.roles ?? roles?.items;
  if (Array.isArray(source)) {
    return source
      .map((role, index) => [String(role?.id ?? role?.name ?? role?.key ?? index), role])
      .filter(([id]) => id.length > 0);
  }
  return Object.entries(source ?? {});
}

function contractCandidates(contract, template) {
  const app = contract?.app ?? {};
  const manifest = createImplementationCoverageManifest(contract, { template });
  const byKey = new Map(manifest.requirements.map(item => [item.key, item]));
  const entityByName = new Map((app.entities ?? []).map(entity => [entity.name, entity]));
  const candidates = [];
  const add = (key, kind, label, values = [], metadata = {}) => {
    if (!byKey.has(key) && metadata.allowUncovered !== true) return;
    candidates.push({ key, kind, label, searchText: [key, label, ...values].filter(Boolean).join(' '), ...metadata });
  };
  for (const view of app.views ?? []) {
    if (NON_STANDALONE_VIEW_TYPE.test(String(view.type ?? ''))) continue;
    add(`view:${view.id}`, 'view', view.title ?? view.label ?? view.id, [
      view.id, view.type,
    ], { entity: view.entity, allowUncovered: true });
  }
  for (const item of app.navigation ?? []) {
    const target = item.view ?? item.viewId ?? item.label;
    add(`navigation:${target}`, 'domain', item.label ?? target, [target]);
  }
  for (const tag of Object.keys(app.translations ?? {})) {
    add(`localization:${tag}`, 'domain', tag, LANGUAGE_WORDS(tag));
  }
  for (const entity of app.entities ?? []) {
    add(`entity:${entity.name}`, 'domain', entity.label ?? entity.name, [entity.name], { entity: entity.name });
    for (const field of entity.fields ?? []) {
      add(`field:${entity.name}.${field.name}`, 'field', field.label ?? field.name, [
        entity.name, entity.label, field.name,
      ], { entity: entity.name });
    }
  }
  // 视图声明的 CRUD 动词，与 `sync-implementation-coverage.mjs` 里那一段配对。
  // 两边必须发出同一组键：`add()` 只接受 manifest 里有的键，而门读的 `known` 也来自
  // manifest —— 少了这一边，键存在但映射器永远挑不到它。
  const CRUD_VERBS = new Set(['create', 'update', 'delete']);
  const CRUD_VERB_WORDS = {
    create: ['新增', '新建', '创建', '添加', '录入', '提交', '保存', 'create', 'add', 'new', 'submit', 'save'],
    update: ['编辑', '修改', '更新', '调整', 'edit', 'update', 'modify'],
    delete: ['删除', '移除', '作废', 'delete', 'remove'],
  };
  for (const view of app.views ?? []) {
    if (!view?.entity || !Array.isArray(view.actions)) continue;
    for (const verb of view.actions) {
      const name = String(verb ?? '').toLowerCase();
      if (!CRUD_VERBS.has(name)) continue;
      const entity = entityByName.get(view.entity);
      // `searchText` 带上这个动词的中英说法，否则一条写着「点击添加图标按钮保存产品」的
      // 需求匹配不到 `action:Product.create` —— 键在场却挑不中，等于没加。
      add(`action:${view.entity}.${name}`, 'action', entity?.label ?? view.entity, [
        view.entity, entity?.label, view.title, ...CRUD_VERB_WORDS[name],
      ], { entity: view.entity, actionType: `${name}_record`, neverFiller: true });
    }
  }
  for (const action of app.actions ?? []) {
    add(`action:${action.id ?? action.name ?? action.label}`, 'action', action.label ?? action.id, [
      action.id, action.type, action.entity, entityByName.get(action.entity)?.label,
    ], { entity: action.entity, actionType: action.type });
  }
  for (const workflow of app.workflows ?? []) {
    add(`workflow:${workflow.id ?? workflow.name ?? workflow.label}`, 'action', workflow.label ?? workflow.id, [
      workflow.id, workflow.entity,
    ]);
  }
  if (app.auth?.enabled) add('auth:primary', 'auth', '登录认证', app.auth.providers);
  // Roles are enumerated from the manifest, not from a second reading of `app.roles`.
  //
  // Every other collection above is an array in the contract and has one spelling.
  // `app.roles.roles` has three -- a map keyed by id, an array of `{id, ...}`, and
  // `app.roles.items` -- and this line used to be `Object.entries(app.roles?.roles ?? {})`,
  // which sees only the first. `sync-implementation-coverage.mjs`, which builds the very
  // set `REQUIREMENT_AUTH_GAP` checks against, reads all three through its own
  // `collectionEntries`. So on an array-shaped pack the gate's `known` had `role:*` keys
  // and this candidate list had none, and the two disagreed about whether a role exists.
  //
  // That disagreement is not a missed match, it is a non-terminating run. The gate
  // separates "you did not map it" from "there is nothing to map to" precisely so the
  // second can name a contract edit that ends the loop -- but it decides which by asking
  // whether `known` has any `role:` key, and `known` did. So it reported the first: map a
  // `role:*` key that this function could not offer for any requirement, on any round.
  // Reported from a blocked scaffold, reproduced exactly by flipping this one contract's
  // roles between the two shapes with nothing else changed: map shape maps
  // `role:reader`+`role:editor` and passes, array shape maps neither and blocks on
  // `REQUIREMENT_AUTH_GAP: ... needs role:* contract mappings` -- whose recovery text
  // asks the author to add a role to a pack that already declares two.
  //
  // Teaching this line the same three spellings would fix today's shape and leave the
  // same trap armed for the fourth. Reading the manifest makes the two sets the same set
  // by construction: `add()` already refuses any key the manifest does not carry, so
  // anything this loop could contribute beyond it would have been dropped anyway.
  // The label is still looked up from `app.roles` because the manifest stores the role
  // *id* as its label and a Chinese requirement matches on 读者, not on `reader` -- but a
  // shape it cannot read now costs matching quality only, never the candidate's
  // existence.
  const roleLabelById = new Map(roleEntries(app.roles).map(([id, role]) => [id, role?.label]));
  for (const item of manifest.requirements) {
    if (item.kind !== 'role') continue;
    const roleId = item.key.slice('role:'.length);
    add(item.key, 'role', roleLabelById.get(roleId) ?? item.label ?? roleId, [roleId]);
  }
  return candidates;
}

export function ensureRequirementNavigation(contract, requirements = []) {
  if (!contract) return contract;
  const upgraded = structuredClone(contract);
  const app = upgraded?.app ?? upgraded;
  const views = new Map((app.views ?? []).map(view => [view.id, view]));
  const reachable = new Set((app.navigation ?? []).map(item => item.view ?? item.viewId));
  const additions = [];
  for (const requirement of requirements ?? []) {
    if (requirement?.decision !== 'accepted') continue;
    for (const key of requirement.contractKeys ?? []) {
      if (!String(key).startsWith('view:')) continue;
      const viewId = String(key).slice(5);
      const view = views.get(viewId);
      if (!view || reachable.has(viewId)) continue;
      additions.push({ label: view.title ?? view.label ?? view.id, view: view.id });
      reachable.add(viewId);
    }
  }
  if (additions.length > 0) app.navigation = [...(app.navigation ?? []), ...additions];
  return upgraded;
}

// Requirement baselines reject two source leaves whose contract-key mapping
// collapses to the same tuple (REQUIREMENT_SOURCE_COLLAPSE) or whose non-view
// portion collapses across different views (REQUIREMENT_DOMAIN_COLLAPSE). A
// small pack contract easily maps distinct PRD leaves to one best tuple, so
// after suggestion each colliding leaf deterministically appends the closest
// unused field/action/navigation key until its non-view signature is unique.
// Every key kind some gate in `requirement-coverage.mjs` asks for back by name:
// `view:` (REQUIREMENT_VIEW_GAP), `action:`/`workflow:` (REQUIREMENT_INTERACTION_GAP),
// `auth:`/`role:` (REQUIREMENT_AUTH_GAP). A key the gate will demand back is not a key
// this function may spend to break a tie -- dropping one trades a duplicate signature
// for a blocked run.
//
// What is left over is the domain tuple (`entity:`, `field:`, `query:`,
// `state-machine:`), and REQUIREMENT_DOMAIN_GAP wants only *one* of those, so the
// second and third `field:` are the whole of this function's spending money.
const PINNED_CONTRACT_KEY = /^(?:view:|auth:|role:|action:|workflow:)/u;

function diversifyRequirementMappings(mapped, candidates) {
  const signatureOf = keys => {
    const domainKeys = keys.filter(key => !key.startsWith('view:'));
    return [...new Set(domainKeys.length > 0 ? domainKeys : keys)].sort().join('\n');
  };
  const seen = new Set();
  for (const requirement of mapped) {
    const keys = requirement.contractKeys ?? [];
    if (keys.length === 0 || requirement.decision === 'rejected') continue;
    let signature = signatureOf(keys);
    if (!seen.has(signature)) {
      seen.add(signature);
      continue;
    }
    const anchorEntity = keys
      .map(key => candidates.find(candidate => candidate.key === key)?.entity)
      .find(Boolean);
    const pool = candidates
      .filter(candidate => ['field', 'action', 'domain'].includes(candidate.kind))
      .map(candidate => ({
        ...candidate,
        score: candidateScore(requirement.text, candidate)
          + (anchorEntity && candidate.entity === anchorEntity ? 2 : 0),
      }))
      .sort((left, right) => right.score - left.score || left.key.localeCompare(right.key));
    // Trim a field, never the auth or role mapping.
    //
    // This was `keys.slice(0, 7)`, and the two keys it cut are the two the coverage
    // gate checks by name. `suggestRequirementContractKeys` pushes in a fixed order --
    // view, entity, fields, action, `auth:primary`, then roles -- so an 8-key leaf that
    // collides here loses exactly its `role:*` mapping, and the refill loop below draws
    // from a pool of `field`/`action`/`domain` only, so it can never put one back.
    //
    // The result is the same non-terminating run this file's siblings are written to
    // avoid, and it is worse than the shape mismatch above because it is invisible: the
    // leaf *was* mapped correctly, and only the collision path unmapped it. Reported from
    // a blocked scaffold whose leaf arrived at the gate with 7 keys ending in
    // `auth:primary` -- REQUIREMENT_AUTH_GAP demanded `role:*`, a remap produced it, and
    // this line removed it again on every round. Reproduced by giving two leaves the same
    // words against a one-entity contract: the first keeps 8 keys including `role:editor`,
    // the second is truncated to those same 7.
    //
    // A field is the right thing to lose. There are up to three of them, they are the
    // most redundant part of the tuple (the entity is already mapped), and dropping one
    // is what the seven-key budget is for -- it exists to leave room for the
    // distinguishing key the loop below appends, not to decide which mappings survive.
    const pinnedCount = keys.filter(key => PINNED_CONTRACT_KEY.test(key)).length;
    // At least one domain key stays whatever the budget says, because
    // REQUIREMENT_DOMAIN_GAP wants one and an empty tuple is another blocked run.
    // When the pinned keys alone fill the budget nothing is dropped and the signature
    // stays colliding -- a duplicate mapping is the lesser failure, and it is the one
    // this function was written to reduce rather than the one it must never cause.
    const surplus = new Set(
      keys.filter(key => !PINNED_CONTRACT_KEY.test(key)).slice(Math.max(1, 7 - pinnedCount)),
    );
    const next = keys.length >= 8 ? keys.filter(key => !surplus.has(key)) : [...keys];
    signature = signatureOf(next);
    // Colliding leaves can outnumber the single-key variants of a shared base
    // tuple, so grow combinations: when every single append is taken, pad the
    // base with the first unused key and retry until the signature is unique.
    while (seen.has(signature) && next.length < 8) {
      // 断言型的键不能拿来凑唯一性。
      //
      // 这个循环是为「两条叶子映射塌成同一个签名」准备的，它拿池子里第一个没用过的键去补位
      // —— 对一个 `field:` 或 `navigation:` 键来说这是无害的冗余，但 `action:<Entity>.create`
      // 说的是「这条需求是关于新建 Product 的」。当填充用它，需求追踪里就多出一条**假的**证据。
      //
      // 实测（产品管理系统，63 条需求）：这族键刚加进来时，31 条需求拿到了它，其中 **24 条**
      // 的动词跟需求文本对不上 —— 「页面不包含搜索框」被标成 create，「页面不显示…标题文字」
      // 被标成 delete。同一份请求在这族键存在之前是 23 条带 action 键、**0 条**对不上。
      // 证明数字变好而证据变假，是比不改更坏的结果。
      const fillable = candidate => !candidate.neverFiller;
      const single = pool.find(candidate =>
        !next.includes(candidate.key)
        && fillable(candidate)
        && !seen.has(signatureOf([...next, candidate.key])));
      const filler = single ?? pool.find(candidate =>
        !next.includes(candidate.key) && fillable(candidate));
      if (!filler) break;
      next.push(filler.key);
      signature = signatureOf(next);
    }
    requirement.contractKeys = next;
    seen.add(signature);
  }
  return mapped;
}

export function suggestRequirementContractKeys(requirements, contract, { template = 'web-db-user' } = {}) {
  if (!contract) return requirements ?? [];
  const candidates = contractCandidates(contract, template);
  // Two Views over the same entity score the same on a sentence that names only the
  // entity -- 「Veiculo（车辆）：包含车牌、型号…」 lands 20 on 车辆管理 and 20 on 车辆详情 --
  // and the tie used to fall to the key's spelling, where `view:veiculo-detail` sorts
  // before `view:veiculos`. The un-navigated Detail then won, `ensureRequiredViewNavigation`
  // appended it to the sidebar so the coverage gate could see it, and a delivered fleet
  // console offered 车辆详情 / 加油请求详情 / 加油确认详情 / 警报详情 as top-level
  // destinations to every persona. A View the product already navigates is the surface a
  // requirement means when nothing in its words picks one; the spelling stays the last
  // resort it always was.
  const navigated = new Set(((contract.app ?? contract)?.navigation ?? [])
    .map(entry => entry?.view ?? entry?.viewId).filter(Boolean));
  const reachableFirst = candidate => (candidate.kind === 'view'
    && navigated.has(String(candidate.key).slice('view:'.length)) ? 1 : 0);
  return diversifyRequirementMappings((requirements ?? []).map(requirement => {
    if (['visual-constraint'].includes(requirement.kind)) return requirement;
    const ranked = candidates
      .map(candidate => ({ ...candidate, score: candidateScore(requirement.text, candidate) }))
      .filter(candidate => candidate.score > 0)
      .sort((left, right) => right.score - left.score
        || reachableFirst(right) - reachableFirst(left)
        || left.key.localeCompare(right.key));
    const selected = [];
    const take = (kind, minimumScore = 2) => ranked.find(candidate =>
      candidate.kind === kind
      && candidate.score >= minimumScore
      && !selected.includes(candidate.key));
    const actionIntent = requirement.kind === 'action-workflow'
      || (
        !['infrastructure', 'domain-rule'].includes(requirement.kind)
        && ACTION_INTENT_PATTERN.test(requirement.text)
      );
    const surfaceIntent = ['surface-capability', 'action-workflow'].includes(requirement.kind)
      || (
        !['infrastructure', 'domain-rule'].includes(requirement.kind)
        && /页面|首页|工作台|看板|日历|列表|详情|目录|表单|page|dashboard|calendar|board|list|detail|catalog|form/iu.test(requirement.text)
      );
    const topologyView = surfaceIntent
      ? fallbackViewForRequirement(requirement.text, candidates)
      : undefined;
    // fallbackViewForRequirement matches on View type alone. Consulting it before
    // the ranked score made it the primary path: a leaf naming "照片管理" landed on
    // the app's first EntityList instead of the View whose own label it repeats.
    const bestView = (surfaceIntent ? take('view', 2) : undefined) ?? topologyView;
    const bestField = ranked.find(candidate => candidate.kind === 'field' && candidate.score >= 1);
    const bestDomain = ranked.find(candidate => candidate.kind === 'domain' && candidate.entity && candidate.score >= 1);
    const intentTypes = actionIntent ? mutationTypesFor(requirement.text) : undefined;
    const matchesIntent = candidate => !intentTypes || intentTypes.has(candidate.actionType ?? '');
    const viewBoundAction = actionIntent && bestView?.entity
      ? ranked.find(candidate =>
          candidate.kind === 'action'
          && candidate.entity === bestView.entity
          && candidate.score >= 2
          && matchesIntent(candidate))
        ?? ranked.find(candidate =>
          candidate.kind === 'action'
          && candidate.entity === bestView.entity
          && candidate.score >= 2)
      : undefined;
    const entityCompatibleAction = actionIntent && bestView?.entity
      ? candidates.find(candidate =>
          candidate.kind === 'action'
          && candidate.entity === bestView.entity
          && matchesIntent(candidate))
        ?? candidates.find(candidate =>
          candidate.kind === 'action'
          && candidate.entity === bestView.entity)
      : undefined;
    // A correctly typed action anywhere in the contract beats a wrongly typed one on
    // the View's own entity: a leaf about deleting photos is served by the delete
    // action it names, not by whichever create the mapped View happens to expose.
    const intentAction = intentTypes
      ? ranked.find(candidate => candidate.kind === 'action' && matchesIntent(candidate))
        ?? candidates.find(candidate => candidate.kind === 'action' && matchesIntent(candidate))
      : undefined;
    const action = viewBoundAction
      ?? (actionIntent ? take('action', 4) : undefined)
      ?? intentAction
      ?? entityCompatibleAction
      ?? (actionIntent ? candidates.find(candidate => candidate.kind === 'action') : undefined);
    const anchorEntity = action?.entity ?? topologyView?.entity ?? bestField?.entity ?? bestDomain?.entity;
    const view = bestView ?? (anchorEntity
      ? ranked.find(candidate => (
          candidate.kind === 'view'
          && candidate.entity === anchorEntity
        )) ?? candidates.find(candidate => candidate.kind === 'view' && candidate.entity === anchorEntity)
      : undefined) ?? (surfaceIntent ? candidates.find(candidate => candidate.kind === 'view') : undefined);
    if (view) selected.push(view.key);
    const selectedEntity = anchorEntity ?? view?.entity;
    const viewEntity = selectedEntity
      ? candidates.find(candidate => candidate.key === `entity:${selectedEntity}`)
      : undefined;
    const domain = viewEntity ?? take('domain');
    if (domain) selected.push(domain.key);
    const matchingFields = ranked.filter(candidate =>
      candidate.kind === 'field'
      && candidate.score >= 2
      && (!selectedEntity || candidate.entity === selectedEntity));
    const fallbackFields = ranked.filter(candidate => candidate.kind === 'field' && candidate.score >= 2);
    for (const field of (matchingFields.length > 0 ? matchingFields : fallbackFields).slice(0, 3)) selected.push(field.key);
    if (action) selected.push(action.key);
    if (/登录|认证|账号|账户|权限|角色|auth|sign[ -]?in|login|permission|role/iu.test(requirement.text)) {
      const auth = take('auth') ?? candidates.find(candidate => candidate.kind === 'auth');
      if (auth) selected.push(auth.key);
    }
    if (/权限|角色|经理|人员|审计|管理员|role|permission/iu.test(requirement.text)) {
      const matchingRoles = ranked.filter(candidate => candidate.kind === 'role').slice(0, 2);
      const roleFallback = candidates.filter(candidate => candidate.kind === 'role').slice(0, 2);
      for (const role of matchingRoles.length > 0 ? matchingRoles : roleFallback) selected.push(role.key);
    }
    const selectedCandidates = selected
      .map(key => candidates.find(candidate => candidate.key === key))
      .filter(Boolean);
    const selectedView = selectedCandidates.find(candidate => candidate.kind === 'view');
    const resolvedEntity = selectedView?.entity
      ?? selectedCandidates.find(candidate => candidate.entity)?.entity;
    const compatibleExisting = (requirement.contractKeys ?? []).filter(key => {
      const existing = candidates.find(candidate => candidate.key === key);
      if (!existing) return true;
      if (existing.kind === 'view') return selectedView?.key === existing.key;
      if (
        resolvedEntity
        && existing.entity
        && ['domain', 'field', 'action'].includes(existing.kind)
      ) {
        return existing.entity === resolvedEntity;
      }
      return true;
    });
    const contractKeys = [...new Set([...selected, ...compatibleExisting])].slice(0, 8);
    // A cross-cutting policy clause names no entity, field or page — 凭据默认脱敏且不得进入
    // 日志、截图或遥测 scores zero against every candidate. Left empty it fails
    // REQUIREMENT_COVERAGE_INVALID and REQUIREMENT_DOMAIN_GAP, and the only edit that
    // closes either is inventing a surface the request never asked for. What actually
    // answers such a clause is the contract's authentication and roles, so map it there.
    if (contractKeys.length === 0) {
      const policy = candidates.filter(candidate =>
        candidate.key === 'auth:primary' || candidate.kind === 'role');
      if (policy.length > 0) return { ...requirement, contractKeys: policy.slice(0, 3).map(c => c.key) };
    }
    return { ...requirement, contractKeys };
  }), candidates);
}

function requirementKind(text) {
  const declaresSurface = namesOwnSurface(text);
  // A visual noun that is the head of a business compound names a surface, not a
  // constraint on one: 朋友圈文案库 is a page, and 文案 alone made it visual-constraint --
  // the kind suggestRequirementContractKeys refuses to map and REQUIREMENT_AUTH_GAP still
  // demands mappings from. Its three leaves blocked a 59-view PRD with no edit that could
  // close them. Require the CJK visual nouns to stand alone rather than head a 库/表/单/中心.
  if (!declaresSurface && /视觉|配色|布局(?![库表单页])|风格(?![库表单页])|文案(?![库表单页管理列表中心模块])|响应式|应用名称|品牌名称|不得展示.*(?:UUID|内部名称|英文系统)|visual|layout|style|copy/iu.test(text)) {
    return 'visual-constraint';
  }
  // 表单与可访问性的行为约束 ——「验证失败保留输入」「焦点可见」「颜色对比符合 WCAG」——
  // 说的是任何一个面该怎么行事,它们没有自己的领域:渲染器实现它们,而契约里没有一格能被指认。
  // 归成 surface-capability 时,explicit leaf 欠一个领域键,唯一能关掉的编辑是编一个字段。
  // 98 份语料 5848 条叶子里命中 3 条,都是这一类。
  if (!declaresSurface && /保留(?:已填|已输入|输入|填写)|焦点可见|键盘可(?:用|达|操作)|颜色对比|对比度|WCAG/u.test(text)) {
    return 'visual-constraint';
  }
  if (!declaresSurface && /数据库|登录|认证|发布|部署|集成|生成一套可运行的.+应用|database|auth|deploy|integration|create .+ app/iu.test(text)) {
    return 'infrastructure';
  }
  if (!declaresSurface && /权限|只能|不得|禁止|审计|规则|隔离|permission|must not|only/iu.test(text)) {
    return 'domain-rule';
  }
  if (ACTION_INTENT_PATTERN.test(text)) {
    return 'action-workflow';
  }
  return 'surface-capability';
}

function contractRequiresUserRuntime(contract) {
  const app = contract?.app ?? {};
  if (app.auth?.enabled || (app.auth?.providers ?? []).length > 0) return true;
  if ((app.actions ?? []).some(action => MUTATING_ACTION_TYPES.has(action.type))) return true;
  if ((app.entities ?? []).some(entity => (
    (entity.fields ?? []).some(field => /^(?:ownerId|userId|accountId)$/u.test(field.name))
  ))) return true;
  return (app.views ?? []).some(view => (
    view.authRequired
    || ['create', 'edit', 'update'].includes(view.mode)
    || (view.actions ?? []).some(action => (
      typeof action === 'string'
        ? MUTATING_ACTION_TYPES.has(action)
        : MUTATING_ACTION_TYPES.has(action?.type)
    ))
  ));
}

export function createSelectionDraft({
  prompt,
  requirementSource,
  resolution,
  audience,
  projectName,
  contract,
  localPackLocale = null,
}) {
  if (!AUDIENCES.has(audience)) throw new Error(`Unsupported audience: ${audience}`);
  const industryPack = resolution?.selectedIndustryPacks?.[audience]
    ?? resolution?.selectedIndustryPack;
  if (!industryPack || !industryPack.startsWith(`${audience}/`)) {
    throw new Error(`No ${audience} industry pack in prompt resolution.`);
  }
  const template = audience === 'toc' && !contractRequiresUserRuntime(contract)
    ? 'web-static'
    : 'web-db-user';
  const requirements = suggestRequirementContractKeys(extractExplicitRequirements(scopeRequirementSource(prompt, audience)).map(requirement => ({
    ...requirement,
    kind: requirementKind(requirement.text),
    decision: 'accepted',
    contractKeys: [],
  })), contract, { template });
  // A locally-derived pack's own declared `app.locale` is a deliberate authoring
  // decision -- `derive-domain.mjs` sets it from the language the author actually wrote
  // the pack's own labels in -- and it can name a language the prompt itself never
  // mentions by word (a Chinese-language request for a Portuguese-speaking cemetery
  // product, say). `resolution.generationLocale` only ever read the raw prompt text,
  // resolved before this pack was ever loaded, so it cannot see that declaration.
  // Re-resolving from the same prompt with it as the explicit `locale` keeps whatever
  // market signal the prompt's own text carries (`resolveGenerationLocale` still scans
  // `prompt` for one) while fixing which language wins -- forwarding the *old*
  // resolution's market forward instead would anchor the market to the wrong locale's
  // region (a Chinese-market fallback riding along onto a Portuguese product) rather
  // than either the prompt's own words or the new locale's own region. This must stay
  // scoped to a local pack: a *shipped* catalogue pack's own `app.locale` (134+ of 416
  // declare one) names the language the pack was authored in, not what this particular
  // request asked for, and letting it win there would silently defeat the translation
  // `applyContractLocalization` exists to do.
  const generationLocale = localPackLocale && localPackLocale !== resolution.generationLocale?.locale
    ? resolveGenerationLocale({ prompt, locale: localPackLocale })
    : resolution.generationLocale;
  return {
    schemaVersion: 1,
    projectName,
    prompt,
    requirementSource,
    requirementAudience: audience,
    executionProfile: 'standard',
    template,
    industryPack,
    components: [],
    databaseCapabilities: { schemaVersion: 1 },
    generationLocale,
    localization: {
      locale: generationLocale?.locale ?? 'zh-CN',
      messages: {},
    },
    requirements,
  };
}

function argument(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const promptFile = argument(args, '--prompt-file');
  const resolutionFile = argument(args, '--resolution');
  const audience = argument(args, '--audience');
  const projectName = argument(args, '--project-name');
  const output = argument(args, '--output');
  if (!promptFile || !resolutionFile || !audience || !projectName || !output) {
    throw new Error(
      'Usage: selection-draft.mjs --prompt-file <file> --resolution <file> '
      + '--audience <toc|tob> --project-name <name> --output <selection.json>',
    );
  }
  const resolvedPromptFile = path.resolve(promptFile);
  const resolvedOutput = path.resolve(output);
  const selection = createSelectionDraft({
    prompt: await readFile(resolvedPromptFile, 'utf8'),
    requirementSource: path.relative(path.dirname(resolvedOutput), resolvedPromptFile),
    resolution: JSON.parse(await readFile(path.resolve(resolutionFile), 'utf8')),
    audience,
    projectName,
  });
  await mkdir(path.dirname(resolvedOutput), { recursive: true });
  await writeFile(resolvedOutput, `${JSON.stringify(selection, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({
    audience: selection.requirementAudience,
    industryPack: selection.industryPack,
    requirements: selection.requirements.length,
    output: resolvedOutput,
  })}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
