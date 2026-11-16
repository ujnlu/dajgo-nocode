import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { sampleFromPattern } from './lib/pattern-sample.mjs';
import { compileRlsPolicies } from './compile-rls-policies.mjs';

// The one file in the adapter the generated app owns.
//
// Everything else under `server/manus-domain/` is copied out of the adapter with
// `force: true` on every scaffold, which is what carries a compiler fix into every app
// that rebuilds -- and what deleted ~200 lines of a delivered barbershop's own rules,
// written into `repository.ts` because there was nowhere else to put them. `repository.ts`
// now calls `businessRules`, and this filter is what makes that call worth making: the
// hooks stay the compiler's, the rules stay the product's.
//
// Skipped only when the app already has one. A first scaffold still gets the empty stub,
// so the import always resolves.
export const AUTHORED_ADAPTER_SEAM = 'server/manus-domain/business-rules.ts';

export function adapterCopyFilter(adapterRoot, outputRoot, exists = existsSync) {
  const seam = path.resolve(adapterRoot, AUTHORED_ADAPTER_SEAM);
  return source =>
    path.resolve(source) !== seam || !exists(path.join(outputRoot, AUTHORED_ADAPTER_SEAM));
}

const INSTALLABLE_PROVIDERS = new Set(['local-sqlite', 'mysql', 'supabase-postgres']);

// 「这一列是这个实体自己的标识」—— 和运行时 `record-invariants.ts` 的 `isOwnIdentifierField`
// 是同一个判据。判据本身、以及它为什么要有那四条边界,都写在那个文件里,这里不重复。
//
// 为什么抄一份:那边是 `.ts`、这边是 `.mjs`,`.mjs` 没法直接 import `.ts`。
// `tests/own-identifier-is-unique.test.mjs` 有一条把两份实现放在同一张用例表上逐条比,防漂移。
const IDENTIFIER_TOKENS = ['barcode', 'number', 'serial', 'code', 'sku', 'no', '编码', '编号', '工号', '卡号'];
const STANDALONE_TOKENS = new Set(['barcode', 'serial', 'code', 'sku', '编码', '编号', '工号', '卡号']);

const identifierWords = name => name
  .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
  .split(/[^\p{L}\p{N}]+/u)
  .filter(part => part !== '')
  .map(part => part.toLowerCase());

export function ownIdentifierField(entityName, field) {
  const name = typeof field?.name === 'string' ? field.name : '';
  if (name === '') return false;
  if (field.sourceType === 'relation' || field.type === 'relation' || field.relation) return false;
  const lower = name.toLowerCase();
  let suffix = null;
  for (const token of IDENTIFIER_TOKENS) {
    if (!lower.endsWith(token)) continue;
    if (suffix === null || token.length > suffix.length) suffix = token;
  }
  if (suffix === null) return false;
  const stem = name.slice(0, name.length - suffix.length).replace(/[^\p{L}\p{N}]+$/u, '');
  if (stem === '') return STANDALONE_TOKENS.has(suffix);
  if (STANDALONE_TOKENS.has(stem.toLowerCase())) return true;
  const entityWords = new Set(identifierWords(String(entityName ?? '')));
  return identifierWords(stem).some(word => entityWords.has(word));
}

export function assertDatabaseProviderInstallable(target) {
  if (!target || INSTALLABLE_PROVIDERS.has(target.provider)) return;
  throw new Error(
    `DATABASE_PROVIDER_UNAVAILABLE: ${target.provider} has no generated runtime adapter; refusing to retain the starter template's database wiring under a different provider target`,
  );
}

function planModule(plan) {
  return `import type { DomainPlan } from './types';\n\nexport const domainPlan: DomainPlan = ${JSON.stringify(plan, null, 2)};\n`;
}

function contractConformanceModule(plan) {
  return `import { describe, expect, it } from 'vitest';
import { domainPlan } from './plan';

const expectedContractEvidence = ${JSON.stringify(plan, null, 2)} as const;

describe('compiled industry contract', () => {
  it('projects every declared entity, field, policy, action, and state flow into the server plan', () => {
    expect(domainPlan.contractDigest).toBe(expectedContractEvidence.contractDigest);
    expect(domainPlan.entities.map(entity => entity.name)).toEqual(expectedContractEvidence.entities.map(entity => entity.name));
    expect(domainPlan.entities.flatMap(entity => entity.fields.map(field => \`${'${entity.name}'}.${'${field.name}'}\`))).toEqual(expectedContractEvidence.entities.flatMap(entity => entity.fields.map(field => \`${'${entity.name}'}.${'${field.name}'}\`)));
    expect(domainPlan.policies.map(policy => policy.id)).toEqual(expectedContractEvidence.policies.map(policy => policy.id));
    expect(domainPlan.actions.map(action => action.id)).toEqual(expectedContractEvidence.actions.map(action => action.id));
    expect(domainPlan.workflows.map(workflow => workflow.id)).toEqual(expectedContractEvidence.workflows.map(workflow => workflow.id));
    expect(domainPlan.stateMachines.map(machine => machine.id)).toEqual(expectedContractEvidence.stateMachines.map(machine => machine.id));
  });
});
`;
}

// 这个产品自己的关键路径,断言在**结果**上。
//
// 上面那支 `contractConformanceModule` 把整份 plan 抄一份进测试文件,再断言 plan 等于它自己。
// 那是一道漂移检查,有它的用处,而它对**行为**一个字都没说 —— 一份 223 行、跑起来全绿、
// 证明不了任何一次写入能不能成的测试。两份连着的验收把这件事写成同一句话:
//
//   「类型检查与现有测试均通过;交付说明充分,但核心业务回归覆盖薄弱」
//   「增加真实关键路径测试」…「增加服务端权限、CSV、重复车牌、历史持久化及端到端 CRUD 的结果断言」
//
// 所以这里生成的是三条**会因为产品坏掉而红**的断言,而且都从契约推出来,不需要谁去写:
//
//   1. 服务端权限:被拒的角色调 `create`,必须抛 FORBIDDEN。按钮藏起来不算 —— 那是客户端,
//      而验收是直接打 API 的。
//   2. 端到端 CRUD:建 → 读回同一份值 → 改 → 读回改后的值 → 删 → 读不到。
//   3. 必填拒绝且**不产生记录**:少一个必填字段的写入要被拒,而且行数不变。第三句是关键 ——
//      「拒绝了」和「拒绝了并且什么都没留下」是两件事,而后者才是验收问的那件。
//
// 直接打 `domainRepository`,不起 HTTP:这些断言问的是服务端的授权和写入,那一层就在这里,
// 中间隔一个 tRPC 只会把失败读成网络问题。测试自己建、自己删,跑完不留行。
//
// 契约里找不到可测的形状时(没有实体、没有角色、没有必填字段)就不生成对应的那一条 —— 一条
// 恒真的断言比没有断言更坏,它会把「这里没什么可测」印成绿色。
// A 1×1 PNG and a one-line text file, each spelled the way `upload-values.ts` stores an
// upload: mime, a name with an extension, the SHA-256 of the bytes, then the base64 body.
const PROBE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
export function probeUploadDataUrl(kind = 'image') {
  const bytes = kind === 'image' ? PROBE_PNG : Buffer.from('domain-behaviour-probe\n', 'utf8');
  const mime = kind === 'image' ? 'image/png' : 'text/plain';
  const name = kind === 'image' ? 'probe.png' : 'probe.txt';
  const digest = createHash('sha256').update(bytes).digest('hex');
  return `data:${mime};name=${name};sha256=${digest};base64,${bytes.toString('base64')}`;
}

// The bump the generated \`probePatternVariant\` applies at run time, so the generator can
// check at build time that a column's pattern survives it before choosing that path.
export function bumpLastDigitRun(sample, n) {
  return String(sample).replace(/(\d+)(?!.*\d)/u, run =>
    String((Number(run) + n) % (10 ** run.length)).padStart(run.length, '0'));
}

function patternSurvivesDigitBumps(sample, pattern) {
  if (!/\d/u.test(String(sample))) return false;
  let re;
  try { re = new RegExp(pattern, 'u'); } catch { return false; }
  if (!re.test(String(sample))) return false;
  return [1, 2, 3].every(n => re.test(bumpLastDigitRun(sample, n)));
}

export function domainBehaviourModule(plan, fixturePlan) {
  const roles = plan.policies.filter(policy => policy.kind === 'role');
  const entities = plan.entities ?? [];
  const fixtureOf = new Map((fixturePlan?.entities ?? [])
    .map(entry => [entry.entity, entry.records?.[0] ?? {}]));
  // Columns a probe may not reuse verbatim: the identity, and every column under a `unique`
  // validation rule. The probes copy the first fixture record's values -- right for dates and
  // amounts, which must stay inside the product's own rules -- but a 送货单编号 copied twice
  // is refused with 409 by the very rule the contract declares, and the rollup probe that
  // creates two child rows was failing on it. Those columns get a per-call suffix instead.
  const uniqueColumnsOf = entity => {
    const columns = new Set(entity.primaryField ? [entity.primaryField] : []);
    // The compiled plan spells a validation rule as `{ kind: 'rule', group: 'validation',
    // definition: { type: 'validation', entity, effect } }` -- `kind` is never 'validation'.
    // This read `policy.kind` alone, so no unique column from `rules.validation` was ever
    // recognised, and a CNPJ under a unique rule went into two probes verbatim: 409 from the
    // very rule the contract declares (an atendimento product, round-29). Accept every spelling
    // that names the rule as validation.
    for (const policy of plan.policies ?? []) {
      const definition = policy.definition ?? {};
      const isValidation = policy.kind === 'validation' || policy.group === 'validation' || definition.type === 'validation';
      if (!isValidation || definition.entity !== entity.name) continue;
      for (const column of definition.effect?.unique ?? []) columns.add(column);
    }
    return columns;
  };
  // 能被完整走一遍 CRUD 的那一对(实体, 角色)。找不到就不写这一条。
  const grantOf = (role, entity) => role.definition?.access === '*'
    ? { read: true, create: true, update: true, delete: true }
    : (role.definition?.entities ?? {})[entity.name] ?? {};
  const writableField = field => !field.derived && !field.serverAssigned && field.sourceType !== 'autonumber';
  const holdsAll = (role, entity) => {
    const grant = grantOf(role, entity);
    return ['read', 'create', 'update', 'delete'].every(verb => grant[verb] === true);
  };
  // 一个 `read: true` 旁边坐着 `scope: "tenant"` 时,那条授权**不是** `true` —— 运行时的
  // `scopedPermissionValue` 把 scope 折进每个动词(create 除外),于是 `read` 的实际值是字符串
  // `"tenant"`,而 `allowed()` 会拿 `record._tenantId === actor.tenantId` 去问它。
  //
  // 这里的探针身份原先只写 `{ id, role }`,`tenantId` 是 undefined:create 不受 scope 约束所以
  // 建得出来,`resolveCreateAuthority` 给这条新记录盖上 `_tenantId: null`,紧接着的 `get` 就
  // 被自己刚建的记录拒了 —— 生成出来的测试在任何声明了 scope 的契约上必红,而红的是生成器。
  // 给探针一个租户,create 盖章、read 比对,走的还是同一条 scope 路径,断言反而更真。
  // `access: '*'` 不再一律当成「没有 scope」。`roleEntityGrant` 把星号角色**自己写在某个
  // 实体上的** `scope` 照样折进去(星号是实体级不设限,不是行级不设限),所以一个声明了
  // `scope: "tenant"` 的星号角色也需要探针带上租户 —— 不带就是 create 盖 null、紧接着的
  // `get` 被自己刚建的记录拒掉,生成出来的测试必红,而红的是生成器。判据仍旧只读契约里
  // 那一格:没写 `scope` 的星号角色,答案与从前逐字符相同。
  const scopeOf = (role, entity) => (role.definition?.entities ?? {})[entity.name]?.scope;
  // 同一件事的另一种拼法:`read: "record.tenant == user.tenantId"`。运行时对它的回答和
  // `scope: "tenant"` 走同一条路——比的是这一行盖的 `_tenantId` 与 `actor.tenantId`——所以探针
  // 不带租户时 create 盖 null、紧接着的 get 被自己刚建的记录拒,红的仍是生成器。实测
  // (2026-09-07,多租户捐赠 CRM):`Donor` 的借用身份是 `charityAdmin`,它的读授权正是这一拼法,
  // 合计守恒那条测试连着三次 verify 红在 `Role is not allowed to read Donor`,而产品里那条
  // 行级授权恰恰是对的。只认 `user.tenantId` 出现在某个动词的表达式里这一种形状。
  const tenantExpression = grant => ['read', 'update', 'delete']
    .some(verb => typeof grant?.[verb] === 'string' && grant[verb].includes('user.tenantId'));
  const tenantScopedCell = (role, entity) => {
    const grant = (role.definition?.entities ?? {})[entity.name];
    return grant?.scope === 'tenant' || tenantExpression(grant);
  };
  const tenantScopedRole = role => Object.values(role.definition?.entities ?? {})
    .some(grant => grant?.scope === 'tenant' || tenantExpression(grant));
  const actorLiteral = (id, pair) => {
    const scoped = pair.role && pair.entity ? tenantScopedCell(pair.role, pair.entity) : false;
    // `own` 不需要额外的键:`_ownerId` 盖的就是 `actor.id`。
    const tenant = scoped ? `, tenantId: 'probe-tenant'` : '';
    return `{ id: '${id}', role: ${JSON.stringify(pair.role.id)}${tenant} }`;
  };
  // 「改一个值,读回来是改后的值」是这条测试里最有分量的一句,而它需要一个**人能填**的文本列。
  // 原先取第一个凑齐四个动词的实体就收工,于是一个只有 `status`(选项)和 `tenant`(产品自己盖章)
  // 的配置型实体会被选中,update 那一半整个消失 —— 剩下 create/read/delete,而这三个在
  // 「更新返回了 200 但没落库」那类缺陷面前一句话都说不出来。所以先找能走完整套的,找不到再退。
  const editableTextOf = (entity, role) => {
    const allowed = role && grantOf(role, entity).updateFields;
    const fields = (entity.fields ?? []).filter(field => writableField(field)
      && !field.options?.length
      && (!Array.isArray(allowed) || allowed.includes(field.name))
      && ['text', 'string'].includes(String(field.logicalType ?? field.type ?? '').toLowerCase())
      && !['email', 'url', 'phone', 'autonumber'].includes(field.sourceType)
      && !field.validation?.pattern && field.validation?.maxLength === undefined
      && (field.validation?.minLength === undefined
        || field.validation.minLength <= 'domain-behaviour-probe-2'.length));
    return fields.find(field => field.name === entity.primaryField) ?? fields[0];
  };
  let full = null;
  for (const entity of entities) {
    const role = roles.find(candidate => holdsAll(candidate, entity) && editableTextOf(entity, candidate));
    if (role) { full = { entity, role }; break; }
  }
  if (!full) {
    for (const entity of entities) {
      const role = roles.find(candidate => holdsAll(candidate, entity));
      if (role) { full = { entity, role }; break; }
    }
  }
  // 被拒的那一对。`access: '*'` 的角色永远不是它。
  let denied = null;
  for (const entity of entities) {
    const role = roles.find(candidate => candidate.definition?.access !== '*'
      && grantOf(candidate, entity).create !== true);
    if (role) { denied = { entity, role }; break; }
  }
  const writable = writableField;
  const relatedEntities = new Set();
  let usesShapedSample = false;
  let usesPatternVariant = false;
  let usesDateStep = false;
  const sampleValue = (entity, field) => {
    const type = String(field.logicalType ?? field.type ?? 'text').toLowerCase();
    if (type === 'relation') {
      const target = typeof field.relation === 'string' ? field.relation
        : (field.relation?.entity ?? (plan.relations ?? []).find(relation =>
          relation.sourceEntity === entity.name && relation.sourceField === field.name)?.targetEntity);
      if (!target) return `(() => { throw new Error(${JSON.stringify(`Probe needs relation target for ${entity.name}.${field.name}`)}); })()`;
      relatedEntities.add(target);
      return `probeRelated(${JSON.stringify(target)}, actor)`;
    }
    // Reuse declared scalar examples, not stored ids or relation display labels. In particular,
    // dates must retain the fixture's valid interval instead of assigning one day to both ends.
    const sample = fixtureOf.get(entity.name)?.[field.name];
    if (sample !== undefined && sample !== null && sample !== '') {
      // A column under a `unique` rule (or the identity) cannot be copied verbatim: the
      // second probe row, and the seeded row it was copied from, would collide with 409.
      if (typeof sample === 'string' && uniqueColumnsOf(entity).has(field.name)) {
        // …unless the column declares a `validation.pattern`: `"2025-09" + probeSuffix()` is
        // `2025-09-pmf3k0` and the server refuses it with 「月份 的格式不正确」, so every test
        // that probes a related row through that column is red — measured on an admin console
        // whose 月度在职人数 was keyed by a `^\d{4}-\d{2}$` month. Bump the last run of
        // digits instead, keeping its width, which stays inside every digit class the pattern
        // could have asked for; only when the sample carries no digits, or the bumped
        // variants stop matching, does the suffix path stay.
        const pattern = typeof field.validation?.pattern === 'string' ? field.validation.pattern : null;
        if (pattern && patternSurvivesDigitBumps(sample, pattern)) {
          usesPatternVariant = true;
          return `probePatternVariant(${JSON.stringify(sample)}, ${JSON.stringify(pattern)})`;
        }
        // A date identity cannot take a suffix either: `"2026-08-03" + probeSuffix()` is
        // `2026-08-03-pmf3k0`, which `field-values` refuses with 「Date doit être une date」 —
        // measured on a timesheet console whose daily entries are keyed by `workDate`
        // (`primaryFieldRepeats`), so the rollup probe over worked hours went red on a product
        // whose arithmetic was right. Step the calendar instead: each call lands on a distinct
        // day, still a valid ISO date, still inside the column's type.
        if (/^(date|datetime|timestamp)$/u.test(type) && /^\d{4}-\d{2}-\d{2}/u.test(sample)) {
          usesDateStep = true;
          return `probeDateStep(${JSON.stringify(sample)})`;
        }
        // A closed set cannot take a suffix either, and this is the third escape on the same
        // line for the same reason as the two above. `"SAVE" + probeSuffix()` is `SAVE-pmf3k0`,
        // which `field-values` refuses with 「Categoria não é uma das opções disponíveis」, so a
        // contract that declares 「uma justificativa por desvio e categoria」 — a uniqueness pair
        // whose second column is an enum, which is how most of them read (um turno por dia e
        // tipo, um preço por produto e canal) — fails its own `product-tests` gate on a product
        // whose rule is correct. Measured on a budget console (Ibitu Budget, round 44), and again
        // on a law-office console whose 案件 requires two 当事人 children before it may
        // advance (Lawvia Pro, round 29): `unique: ["dava", "rol", "sira"]` sent
        // `"Davacı" + probeSuffix()` into a `select`, and the one test that proves a state
        // move went red with 「Taraf Rolü mevcut seçeneklerden biri değil」 on a contract that
        // was right.
        // Pick another declared option instead: the pair stays distinct through a value the
        // column actually admits, and where the set holds a single option there is nothing to
        // vary, so the sample goes in verbatim and the pair's other column carries the difference.
        const declaredOptions = (Array.isArray(field.options) ? field.options : [])
          .map(option => (typeof option === 'string' ? option : option?.value))
          .filter(value => typeof value === 'string' && value !== '');
        if (declaredOptions.length) {
          return JSON.stringify(declaredOptions.find(value => value !== sample) ?? sample);
        }
        return `${JSON.stringify(sample)} + probeSuffix()`;
      }
      return JSON.stringify(sample);
    }
    // 声明了 `validation.pattern` 的列按模式取样 —— 与播种器、smoke 同一只采样器。否则探针给
    // CNPJ 一列写 'domain-behaviour-probe',服务端按契约拒绝(「CNPJ tem um formato incorreto」),
    // product-tests 门把一份契约正确的产品判死,三条行为测试全红。
    if (typeof field.validation?.pattern === 'string') {
      const patterned = sampleFromPattern(field.validation.pattern, 1);
      if (typeof patterned === 'string') return JSON.stringify(patterned);
    }
    // A required upload column gets a value the server will store, not a bare string:
    // `upload-values.ts` refuses anything that is not a data URL carrying a name with an
    // extension, a recognised signature and a SHA-256 of its own bytes. Measured on a
    // second-hand marketplace whose 商品 declared a required 主图: the generated CRUD probe
    // sent 'domain-behaviour-probe' and `verify`'s product-tests gate failed the whole app
    // with 「主图 的 data URL 无效」 before a single page was looked at.
    const source = String(field.sourceType ?? '').toLowerCase();
    if (source === 'image' || type === 'image') return JSON.stringify(probeUploadDataUrl('image'));
    if (source === 'file' || type === 'file') return JSON.stringify(probeUploadDataUrl('file'));
    // 探针值要过这份契约自己的校验,不然红的是生成器:一个 `validation: { min: 4 }` 的年龄列
    // 塞 1 会被 field-values.ts 拒掉,一个 `email` 列塞 'domain-behaviour-probe' 会被产品自己的
    // 格式规则拒掉 —— 实测一份儿童试听预订产品,两条都在 verify 的 product-tests 里红过。
    if (['number', 'integer', 'decimal', 'currency', 'percent', 'rating'].includes(type)) {
      const min = Number(field.validation?.min);
      const max = Number(field.validation?.max);
      if (Number.isFinite(min) && Number.isFinite(max)) return String(min <= 1 && 1 <= max ? 1 : min);
      if (Number.isFinite(min)) return String(Math.max(1, min));
      if (Number.isFinite(max)) return String(Math.min(1, max));
      return '1';
    }
    if (type === 'boolean') return 'true';
    if (source === 'email' || type === 'email') return "'domain-behaviour-probe@example.test'";
    if (source === 'url' || type === 'url') return "'https://example.test/domain-behaviour-probe'";
    if (source === 'phone' || type === 'phone') return "'+12025550143'";
    // A free-text column the product's own rule may hold to a format — a CPF, a phone, a
    // code. At run time the seeded rows already show that format, so the probe draws a value
    // in it (`shapedSample`, emitted below) and falls back to the literal only when the
    // seeds agree on no shape. The generator cannot know the rule; the seeds can.
    if (['text', 'string'].includes(type) && field.name !== entity.primaryField && !Array.isArray(field.options)) {
      usesShapedSample = true;
      return `shapedSample(${JSON.stringify(entity.name)}, ${JSON.stringify(field.name)}, 'domain-behaviour-probe')`;
    }
    if (['date'].includes(type)) return "'2026-01-27'";
    if (['datetime', 'timestamp'].includes(type)) return "'2026-01-27T09:15:00.000Z'";
    // 选项和状态一样,在计划里是 `{ value, label, … }` 的对象 —— 直接 `JSON.stringify` 会把
    // 整个对象写进字段值,于是生成出来的测试给 `status` 塞了一个对象而不是 `'submitted'`。
    // 语料里也有把选项直接写成字符串的包,所以两种形状都收。
    if (Array.isArray(field.options) && field.options.length > 0) {
      const first = field.options[0];
      const value = first && typeof first === 'object' ? (first.value ?? first.id) : first;
      if (value !== undefined && value !== null) return JSON.stringify(String(value));
    }
    return "'domain-behaviour-probe'";
  };
  // `skip` 是调用方自己会显式写出来的字段。状态推进那两条要自己给开局状态,而这里再写一遍
  // 就是同一个键在一个对象字面量里出现两次 —— 后者恰好赢了,所以它一直没被发现。
  const payloadFor = (entity, skip = null) => {
    const skipped = new Set(Array.isArray(skip) ? skip : [skip]);
    const fields = (entity.fields ?? [])
      .filter(field => !skipped.has(field.name))
      .filter(field => writable(field) && (field.nullable === false || field.name === entity.primaryField));
    const pairs = fields.map(field => `      ${JSON.stringify(field.name)}: ${sampleValue(entity, field)},`);
    return pairs.length > 0 ? pairs.join('\n') : '';
  };
  const blocks = [];
  if (denied) {
    blocks.push(`  it('refuses a create the contract does not grant, on the server', () => {
    const actor = ${actorLiteral('probe-denied', denied)};
    expect(domainRepository.permissions(${JSON.stringify(denied.entity.name)}, actor).canCreate).toBe(false);
    // 权限不是「按钮藏起来了」。验收是直接打 API 的,所以断言写在服务端会不会拒。
    expect(() => domainRepository.create(${JSON.stringify(denied.entity.name)}, {}, actor))
      .toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
  });`);
  }
  if (full) {
    const name = JSON.stringify(full.entity.name);
    const editable = editableTextOf(full.entity, full.role);
    blocks.push(`  it('carries one record through create, read, update and delete', () => {
    const actor = ${actorLiteral('probe-full', full)};
    const created = domainRepository.create(${name}, {
${payloadFor(full.entity)}
    }, actor);
    expect(created.id).toBeTruthy();

    expect(domainRepository.get(${name}, created.id, actor).id).toBe(created.id);
${editable ? `
    const changed = domainRepository.update(${name}, created.id, {
      ${JSON.stringify(editable.name)}: 'domain-behaviour-probe-2',
    }, created.version, actor);
    // 读回来的是改后的值,不是「更新返回了 200」。
    expect(domainRepository.get(${name}, created.id, actor).${editable.name}).toBe('domain-behaviour-probe-2');
    const version = changed.version;` : `
    const version = created.version;`}

    domainRepository.remove(${name}, created.id, version, actor);
    // 读不到时抛 NOT_FOUND,不是返回空 —— 断言写成「返回假值」会在记录还在时也通过。
    expect(() => domainRepository.get(${name}, created.id, actor)).toThrow();
  });`);
    // A lifecycle column is required and yet omitting it is *not* a refusal: `create` stamps
    // the machine's initial state when the payload carries none, which is the right rule --
    // a record's opening state is the contract's to decide, not the creator's. So a probe
    // that deletes it asserts a throw that will never come, and the whole gate goes red on a
    // product with nothing wrong with it. Measured on a POS domain whose `Caja.estado` is the
    // first required column: `create('Caja', {montoApertura: 1500})` returns a record with
    // `estado: 'Pendiente'`, while deleting `montoApertura` instead throws exactly as this
    // test wants. Same reason autonumber and derived columns are already excluded by
    // `writable` -- the server fills them, so their absence proves nothing about validation.
    // Keyed off `plan.stateMachines`, not the field: the compiled plan carries no
    // `transitions` on a field, and a machine with an empty `transitions` list is an
    // ordinary closed set the server does still demand -- measured on this same domain,
    // `Producto.categoria` (a status column, no transitions) throws `is required` exactly
    // as this test wants, while `Caja.estado` (two transitions) comes back `'Pendiente'`.
    const stateFields = new Set((plan.stateMachines ?? [])
      .filter(machine => machine.entity === full.entity.name
        && Array.isArray(machine.transitions) && machine.transitions.length > 0)
      .map(machine => machine.field));
    const requiredFields = (full.entity.fields ?? []).filter(field => writable(field)
      && field.nullable === false && !stateFields.has(field.name));
    const required = requiredFields.find(field => field.name === full.entity.primaryField) ?? requiredFields[0];
    if (required) {
      blocks.push(`  it('rejects a create missing a required field, and stores nothing', () => {
    const actor = ${actorLiteral('probe-required', full)};
    const values: Record<string, unknown> = {
${payloadFor(full.entity)}
    };
    delete values[${JSON.stringify(required.name)}];
    const before = domainRepository.list(${name}, actor).length;
    expect(() => domainRepository.create(${name}, values, actor)).toThrow();
    // 「拒绝了」和「拒绝了并且什么都没留下」是两件事,验收问的是后一件。
    expect(domainRepository.list(${name}, actor).length).toBe(before);
  });`);
    }
    // 一条独立的注入载荷,打在声明了格式的那一列上。评测两次点名要它:「未对全部写入口完成
    // 注入矩阵」,以及「本轮注入型标题与负数同时提交时由数值校验提前阻断,因此缺少一条独立
    // 注入载荷的端到端服务端 readback」—— 混在别的非法值里不算,得单独送一次。
    //
    // 挑的是 email / url / phone 这三类:它们的格式一直只有浏览器那层 `<input type>` 在看,
    // 直接打 tRPC 就绕过去(417 个出厂包里 338 个、81% 带着这三类列)。载荷用 `javascript:`
    // 和 `"><script>`,因为存下来的话前者是一个可点的注入面、后者是一次存储型 XSS。
    const FORMAT_PAYLOADS = {
      email: '"><script>alert(1)</script>@x.com',
      url: 'javascript:alert(1)',
      phone: '<img src=x onerror=alert(1)>',
    };
    const formatted = (full.entity.fields ?? []).find(field =>
      Object.hasOwn(FORMAT_PAYLOADS, String(field.sourceType ?? '').toLowerCase())
      && field.derived !== true && field.formula === undefined && field.rollup === undefined);
    if (formatted) {
      const kind = String(formatted.sourceType).toLowerCase();
      blocks.push(`  it(${JSON.stringify(`refuses an injection payload in ${full.entity.name}.${formatted.name} (${kind}), and stores nothing`)}, () => {
    const actor = ${actorLiteral('probe-injection', full)};
    const values: Record<string, unknown> = {
${payloadFor(full.entity, formatted.name)}
      ${JSON.stringify(formatted.name)}: ${JSON.stringify(FORMAT_PAYLOADS[kind])},
    };
    const before = domainRepository.list(${name}, actor).length;
    // 浏览器那层输入控件拦不住直接打过来的请求,所以这次拒绝只能来自服务端。
    expect(() => domainRepository.create(${name}, values, actor)).toThrow();
    // 「拒绝了」和「拒绝了并且什么都没留下」是两件事,验收问的是后一件。
    expect(domainRepository.list(${name}, actor).length).toBe(before);
  });`);
    }
  }
  // 自己找一次「什么都能做」的角色。下面状态推进那一段也算了一次(`unrestricted`),但它在
  // 这两段**之后**才声明 —— 直接用会踩 TDZ,而那正是这次真跑一遍流水线才发现的东西。
  const wideRole = roles.find(role => role.definition?.access === '*');



  // 合计守恒 —— 一个 `rollup` 说的是「这个数字等于那些行加起来」,而没有一条测试问过它是否成立。
  //
  // 一份土耳其经销商销售交付的验收把这一条列进 D3 的判词:「加入断言付款守恒、分支范围、取消
  // 对营收的影响、完整销售回读的浏览器/API 集成测试」。同一份评审的 D0 里,「取消一笔销售后
  // 显示的总额没变」被判 major —— 而那正是这条断言会红的地方。
  //
  // 两半都断言,因为它们会分别坏掉:总额等于子行之和(算得对),以及**加一条子行总额会动**
  // (真的在重算,不是把一个存下来的数字读出来)。声明了 `where` 的 rollup 再多问一句:被
  // 排除的那种子行不该让总额变 —— 这就是「取消让营收下降」在契约里的样子。
  const rollupOwner = entities.map(entity => {
    const field = (entity.fields ?? []).find(candidate => candidate.rollup
      && typeof candidate.rollup === 'object'
      && typeof candidate.rollup.entity === 'string'
      && typeof candidate.rollup.via === 'string'
      && candidate.rollup.aggregate === 'sum'
      && typeof candidate.rollup.field === 'string');
    if (!field) return null;
    const child = entities.find(candidate => candidate.name === field.rollup.entity);
    // 子实体要能被这条测试自己建出来,否则红的是生成器不是产品。
    if (!child) return null;
    const measured = (child.fields ?? []).find(candidate => candidate.name === field.rollup.field);
    if (!measured || !writable(measured)) return null;
    return { entity, field, child, measured };
  }).find(Boolean);
  if (rollupOwner && wideRole) {
    const { entity, field, child } = rollupOwner;
    const parentName = JSON.stringify(entity.name);
    const childName = JSON.stringify(child.name);
    const rule = field.rollup.where;
    // 被 `where` 排除的那一种子行。`notIn` 给的就是它,`equals` 的反面这里不猜。
    const childColumnOptions = (() => {
      const column = (child.fields ?? []).find(candidate => candidate.name === rule?.field);
      return (column?.options ?? []).map(option => (
        option && typeof option === 'object' ? option.value : option));
    })();
    const excludedValue = rule && Array.isArray(rule.notIn) && rule.notIn.length > 0
      ? rule.notIn[0]
      // `in` 的反面是闭集里不在名单上的第一个;闭集挑不出就不发排除那半段。
      : rule && Array.isArray(rule.in) && rule.in.length > 0
        ? (childColumnOptions.find(option => !rule.in.includes(option)) ?? null)
        : null;
    // 被计入的那一行必须**满足** `where`,否则这条测试断言的是契约的反面。
    //
    // `notIn` 那一支早就知道「哪种行不该算」,而 `equals` 这一支只说了「反面不猜」——两句话
    // 都对,漏掉的是第三句:被加进去的那一行自己也得过 `where`。它由 `payloadFor` 填,而
    // `payloadFor` 按字段自己的样例取值,取到的往往正是被排除的那一种。
    //
    // 实测一份会计台账:`Account.credit` 的 rollup 声明 `where: { field: 'posting',
    // equals: 'posted' }`,生成的测试却建了一条 `"posting": "unposted"` 的分录行,再断言
    // 合计涨了 10。服务端按契约正确地没算它,于是 `expected +0 to be 10` —— 产品是对的,
    // 测试是错的,而 `verify` 因 `product-tests` 直接 blocked。任何声明了 `equals` 的
    // rollup 都过不了自己的这条测试。
    const includedPair = rule && typeof rule.field === 'string' && rule.equals !== undefined
      ? `      ${JSON.stringify(rule.field)}: ${JSON.stringify(rule.equals)},\n`
      : '';
    // 计入行也不能撞上 `notIn` 里的值。字段的闭集里挑一个不在名单上的;挑不出就按原样,
    // 这条测试宁可少断言一次,也不该自己造出一行契约说不该算的数据。
    const includedNotIn = (() => {
      if (!rule || !Array.isArray(rule.notIn) || rule.notIn.length === 0) return '';
      const column = (child.fields ?? []).find(candidate => candidate.name === rule.field);
      const options = (column?.options ?? []).map(option => (
        option && typeof option === 'object' ? option.value : option));
      const allowed = options.find(option => !rule.notIn.includes(option));
      return allowed === undefined
        ? ''
        : `      ${JSON.stringify(rule.field)}: ${JSON.stringify(allowed)},\n`;
    })();
    // `in` 与 `equals` 同一件事的复数形:计入行取名单里的第一个(闭集里有就按闭集的顺序)。
    // 这一支曾经缺席:一份短租运营台把「清洁费从伙伴确认起计入」写成 `in: ['已确认', '已完成']`,
    // 服务端 `rollup-fields.ts` 早就认 `in`,而这里只认 `equals` / `notIn`,生成的计入行落回
    // 闭集第一项「待分配」—— 又一次 `expected +0 to be 10`,产品是对的,测试是错的。
    const includedIn = (() => {
      if (!rule || !Array.isArray(rule.in) || rule.in.length === 0) return '';
      const allowed = childColumnOptions.length > 0
        ? childColumnOptions.find(option => rule.in.includes(option))
        : rule.in[0];
      return allowed === undefined
        ? ''
        : `      ${JSON.stringify(rule.field)}: ${JSON.stringify(allowed)},\n`;
    })();
    const includedRule = includedPair || includedNotIn || includedIn;

    // `where` 问的那一列,可能根本不长在子行上。
    //
    // 「只统计已批准**单据**下的行项」是条件聚合里最常见的一种,而单据的状态住在子行指向的
    // 那一行上。契约的写法是子行上一个 `derived` 列带 `lookupField` —— 服务端每次读时从那
    // 一行取过来。**它是读出来的,不是存进去的**:上面那两支往子行上写 `rule.field`,对这种
    // 列是一次无声的空写,服务端原样忽略。
    //
    // 于是这条测试又回到它本来的失败形态:计入行过不了 `where`,合计不动,`expected 0 to be
    // 10`。实测一份会计台账躲过了它,而躲过的理由是运气 —— `probeRelated` 建的那条分录恰好
    // 从种子里抄到了 `approved`。种子里第一条是 draft 的产品就会红,而红的是测试不是产品。
    //
    // 正确的做法是**建一条状态对的关联记录**,让子行指过去:`where` 于是由构造成立,而不是由
    // 运气成立。被排除的那一半同理 —— 第二条关联记录,状态相反。
    const hopColumn = (child.fields ?? []).find(candidate => candidate.name === rule?.field);
    const hop = hopColumn?.lookupField;
    const hopped = hop && typeof hop.entity === 'string' && typeof hop.via === 'string'
      && typeof hop.field === 'string'
      && (child.fields ?? []).some(candidate => candidate.name === hop.via)
      ? hop
      : null;
    // 祖父行那一列的两个取值。`equals` 直接给了要的那个,反面从闭集里挑;`notIn` / `in`
    // 反过来。挑不出来就整块不发这条测试 —— 一条断言不了 `where` 的合计守恒测试,
    // 断言的是契约的反面。
    const hopValues = (() => {
      if (!hopped) return null;
      const target = (plan.entities ?? []).find(item => item.name === hopped.entity);
      const column = (target?.fields ?? []).find(candidate => candidate.name === hopped.field);
      const options = (column?.options ?? []).map(option => (
        option && typeof option === 'object' ? option.value : option));
      if (rule.equals !== undefined) {
        const failing = options.find(option => option !== rule.equals);
        return failing === undefined ? null : { passing: rule.equals, failing };
      }
      if (Array.isArray(rule.notIn) && rule.notIn.length > 0) {
        const passing = options.find(option => !rule.notIn.includes(option));
        return passing === undefined ? null : { passing, failing: rule.notIn[0] };
      }
      if (Array.isArray(rule.in) && rule.in.length > 0) {
        const passing = options.find(option => rule.in.includes(option));
        const failing = options.find(option => !rule.in.includes(option));
        return passing === undefined || failing === undefined ? null : { passing, failing };
      }
      return null;
    })();
    // 这条关系是这个文件自己写出来的,不经过 `sampleValue`,所以要自己登记 —— 否则
    // `relatedEntities` 是空的,整个 `probeRelated` 辅助块不发,生成出来的测试引用一个
    // 不存在的函数,而这是编译期看不见、运行期才炸的那一种。
    if (hopped && hopValues) relatedEntities.add(hopped.entity);
    // `hopValues` 为 null 时返回空串而不是抛:这条测试整块不会被发出去(下面那道守卫),
    // 而在守卫之前就炸掉会带走整个模块 —— 一个产品的全部自带测试。
    const hopRelation = side => (hopped && hopValues
      ? `      ${JSON.stringify(hopped.via)}: probeRelated(${JSON.stringify(hopped.entity)}, actor, `
        + `{ ${JSON.stringify(hopped.field)}: ${JSON.stringify(hopValues[side])} }),\n`
      : '');
    // 隔了一跳时,子行自己那一列不写:它是 derived 的,写进去也读不回来。
    const countedRule = hopped ? hopRelation('passing') : includedRule;
    const countedSkip = hopped ? [hopped.via] : (includedRule ? [rule.field] : []);
    // 隔了一跳而挑不出两个取值时,这条测试不发。省掉它,比发一条恒红的强 —— 红的会是测试,
    // 不是产品,而一条永远红的自带测试会把 `verify` 的 `product-tests` 门整个堵死。
    const bounds = (child.fields ?? []).find(candidate => candidate.name === field.rollup.field)?.validation ?? {};
    const lower = Number.isFinite(Number(bounds.min)) ? Number(bounds.min) : null;
    const upper = Number.isFinite(Number(bounds.max)) ? Number(bounds.max) : null;
    let sample = lower !== null && lower > 10 ? lower : 10;
    if (upper !== null && sample > upper) sample = upper;
    if (!hopped || hopValues) blocks.push(`  it(${JSON.stringify(`keeps ${entity.name}.${field.name} equal to the ${child.name} rows it sums`)}, () => {
    const actor = { id: 'probe-rollup', role: ${JSON.stringify(wideRole.id)} };
    const parent = domainRepository.create(${parentName}, {
${payloadFor(entity)}
    }, actor);
    const readBack = () => Number(domainRepository.get(${parentName}, parent.id, actor).${field.name} ?? 0);
    const opening = readBack();
    const counted = domainRepository.create(${childName}, {
${payloadFor(child, [field.rollup.via, field.rollup.field, ...countedSkip])}
${countedRule}      ${JSON.stringify(field.rollup.via)}: parent.id,
      ${JSON.stringify(field.rollup.field)}: ${sample},
    }, actor);
    // 加一条子行,合计跟着动 —— 断言的是「在重算」,不是「有个数字」。按**存下来**的值比,
    // 不按送进去的:产品自己的 beforeCreate 可以改写这一列(短信按内容算出的计费),合计
    // 要跟的是存进去的那个数;存不进去(undefined)这里照样红,那才是真缺陷。
    const countedValue = Number(counted.${field.rollup.field});
    expect(readBack()).toBe(opening + countedValue);
${hopped ? `    // 而 \`where\` 排除掉的那一种不该让它动 —— 这里是「一条还没批下来的单据下的行项」。
    domainRepository.create(${childName}, {
${payloadFor(child, [field.rollup.via, field.rollup.field, hopped.via])}
${hopRelation('failing')}      ${JSON.stringify(field.rollup.via)}: parent.id,
      ${JSON.stringify(field.rollup.field)}: 1000,
    }, actor);
    expect(readBack()).toBe(opening + countedValue);
` : excludedValue === null ? '' : `    // 而 \`where\` 排除掉的那一种不该让它动。这就是「取消一笔销售,总营收要下降」在契约里的样子。
    domainRepository.create(${childName}, {
${payloadFor(child, [field.rollup.via, field.rollup.field, rule.field])}
      ${JSON.stringify(field.rollup.via)}: parent.id,
      ${JSON.stringify(field.rollup.field)}: 1000,
      ${JSON.stringify(rule.field)}: ${JSON.stringify(excludedValue)},
    }, actor);
    expect(readBack()).toBe(opening + countedValue);
`}  });`);
  }

  // 分支范围 —— 一个行限定的读授权,服务端到底有没有在过滤。
  //
  // 「Personel 可以读写不相关分支的销售,并读到六个不相关分支的活动」被判 blocker。那个产品的
  // 契约里那条读授权是不是行限定的、写得对不对,是 payload 的事;而**服务端有没有照它过滤**
  // 是这里的事,并且从来没有一条测试问过。
  //
  // 两半:列表只回落在范围里的行,以及**直接按 id 取一条范围外的记录也要被拒**。后一半才是
  // 验收真正按的那个地方 —— 一个只在列表里过滤、按 id 却照发的服务端,在界面上看起来完全正常。
  const scoped = entities.map(entity => {
    const role = roles.find(candidate => typeof grantOf(candidate, entity).read === 'string');
    return role ? { entity, role } : null;
  }).find(Boolean);
  if (scoped && wideRole) {
    const name = JSON.stringify(scoped.entity.name);
    // `<=` 是这条测试身上唯一一句恒真的话,而它恰好压在这一族缺陷的正面。
    //
    // 一份事件台账的验收把它逐字判了下来:「行级授权测试允许 `mine.length` 与 `all.length`
    // 相等,无法发现本轮实际发生的全量可见问题」—— 同一趟评测的 D0 里,那条「eval.reporter
    // 在『我的事件』看到别人提交的事件」被记成 blocker。测试全绿,缺陷照发,因为那句断言在
    // 「服务端一行都没过滤」时也成立。同一族的另一半在一份 POS 上更贵:员工读到 12 家店、
    // 还能结账别店的订单,而这条断言照旧绿。
    //
    // 但「行限定就该少几行」不是普遍真理:`record.active == true` 也是行限定的,而一份种子
    // 里每一行都 active 时它回全部是对的。分界在**这条表达式提不提演员**:提了 `user.` 的
    // 授权,答案必须随人而变,而探针这个人不拥有任何一行、不属于任何租户 —— 它仍旧读到全部
    // 就是服务端没有把那条表达式接上。所以严格不等式只在这一种形状下发,其余照旧只发子集。
    //
    // `all.length > 1` 是第二道守卫:一张只有一行的表,「少几行」无从谈起。
    const personaScoped = String(grantOf(scoped.role, scoped.entity).read).includes('user.');
    blocks.push(`  it(${JSON.stringify(`filters ${scoped.entity.name} to the rows ${scoped.role.id} may read, by list and by id`)}, () => {
    const wide = { id: 'probe-wide', role: ${JSON.stringify(wideRole.id)} };
    const narrow = { id: 'probe-narrow', role: ${JSON.stringify(scoped.role.id)} };
    const all = domainRepository.list(${name}, wide);
    const mine = domainRepository.list(${name}, narrow);
    // 子集,不是等集:一条行限定的读授权如果回了全部,它就不是行限定的。
    expect(mine.length).toBeLessThanOrEqual(all.length);
${personaScoped ? `    // 这条授权提了 \`user.\`,所以答案要随人而变。探针不拥有任何一行、不属于任何租户,
    // 它读到全部就是服务端没有接上那条表达式 —— 界面上看起来完全正常的那一种。
    if (all.length > 1) expect(mine.length).toBeLessThan(all.length);
` : ''}    const visible = new Set(mine.map(row => String(row.id)));
    for (const row of mine) expect(all.some(candidate => String(candidate.id) === String(row.id))).toBe(true);
    // 每一行范围外的记录都要按 id 也拿不到,不只是第一行:只挡列表的服务端在界面上看起来
    // 完全正常,而验收是按 id 直接打 API 的。
    const outside = all.filter(row => !visible.has(String(row.id)));
    for (const row of outside) {
      expect(() => domainRepository.get(${name}, row.id, narrow)).toThrow();
    }
  });`);
  }

  // 契约自己声明的那三类跨记录约束,到底有没有被执行。
  //
  // `record-invariants.ts` 已经把它们编译成运行时守卫:`effect.unique`(这几列的组合只能出现
  // 一次)、`effect.total`(子行合计和父记录的某一列比)、`effect.refuse`(一条记录内部两个字段
  // 的比较)。三个编译器都在,三条都在每次写入时跑 —— 而**一条测试都没有问过它们**。
  //
  // 代价按题记在案上:一份 POS 的订单总额 140000 已经付满,再收 1 元照样 200 并落库;一份
  // 客户档案同一个 CNPJ 存两次两次都成功;一份销售在欠款状态下照样能完成。三条都是 D0
  // blocker,而 D0 的规则是两个 blocker 就 `final = D1 × 0.1` —— 十道题里有六道栽在这一格上。
  //
  // 同一趟评测的 D3 判词是这件事的另一面,二十四份里有二十一份逐字同一句:「测试可运行且有
  // 真实断言,但都是按契约形状生成的通用 CRUD/403/必填测试,不覆盖本产品的关键失败门禁」。
  // 两句话说的是同一个缺口:守卫的机制在、声明在、执行在,唯独没有人在交付前按一下。
  //
  // 所以这三段断言的是**拒绝**,不是接受 —— 一条被声明、被编译、却在运行时放行的规则,和一条
  // 根本没写的规则从外面看一模一样,而前者印在 brief 上,读的人以为它在跑。
  const validationRules = (plan.policies ?? [])
    .filter(policy => {
      const definition = policy.definition ?? {};
      return policy.kind === 'validation' || policy.group === 'validation'
        || definition.type === 'validation';
    })
    .map(policy => policy.definition ?? {});
  // 声明出来的唯一性是 0 条,所以这一段测试从来没发过。
  //
  // 上面那个判词的另一半在这里:这三段断言的形状是对的,但它们只在契约**声明**了规则时才发,而量出
  // 来的是 417 份出厂包和 49 份真实 payload 里声明过唯一性约束的是 **0 份**。于是「第二条撞键的
  // 记录要被拒」这条测试对每一份交付都没写出来 —— 不是断言不真,是根本没有那条断言。
  //
  // 运行时那一侧现在会为「这个实体自己的标识列」合成约束(判据和它的四条边界写在
  // `record-invariants.ts` 的 `isOwnIdentifierField` 上面)。这里用同一个判据补上同样的约束,于是
  // **声明、执行、和测试看到的是同一件事**:188/417 份包、618 列开始真的被按一下。
  //
  // 判据在两个文件里各有一份(那边 `.ts`、这边 `.mjs`,`.mjs` 没法直接 import `.ts`),所以
  // `tests/own-identifier-is-unique.test.mjs` 里有一条把两份实现放在同一张用例表上逐条比,防漂移。
  for (const entity of entities) {
    for (const field of entity.fields ?? []) {
      if (!ownIdentifierField(entity.name, field)) continue;
      const already = validationRules.some(rule => rule.entity === entity.name
        && Array.isArray(rule.effect?.unique)
        && rule.effect.unique.length === 1 && rule.effect.unique[0] === field.name);
      if (already) continue;
      validationRules.push({
        type: 'validation',
        entity: entity.name,
        effect: { unique: [field.name], message: `${field.name} already exists` },
      });
    }
  }
  // 谁能把这个实体建出来并读回来。`wideRole` 优先(它读得到整张表,断言不会红在演员身上),
  // 没有星号角色时退回一个 create + read 都是 `true` 的角色;都没有就整段不发。
  const authorOf = entity => {
    const holds = role => {
      const grant = grantOf(role, entity);
      return grant.create === true && grant.read === true;
    };
    if (wideRole && holds(wideRole)) return wideRole;
    return roles.find(holds) ?? null;
  };

  // 一、唯一性。第二条撞键的记录要被拒,而且**什么都没留下**。
  //
  // 第二份 payload 不重新取样,而是把第一条记录那几列的值抄过来:`sampleValue` 对 unique 列
  // 刻意每次给新值(`probeSuffix`),照原样再造一份是造不出冲突的。抄的是**存进去的**值,
  // 不是送进去的 —— 服务端可以改写它(格式化、补零),而判重比的是入库后的那个。
  const uniqueCase = (() => {
    for (const rule of validationRules) {
      const columns = Array.isArray(rule.effect?.unique) ? rule.effect.unique : [];
      if (typeof rule.entity !== 'string' || columns.length === 0) continue;
      if (!columns.every(column => typeof column === 'string' && column)) continue;
      const entity = entities.find(candidate => candidate.name === rule.entity);
      if (!entity) continue;
      // 抄得过去的列才算:一个 derived / autonumber 列由服务端自己算,抄进去是无声的空写,
      // 而那会让这条测试断言一次永远不会来的拒绝。
      const writableColumns = columns.every(column => {
        const field = (entity.fields ?? []).find(candidate => candidate.name === column);
        return field && writable(field);
      });
      if (!writableColumns) continue;
      const author = authorOf(entity);
      if (!author) continue;
      return { entity, columns, author, message: rule.effect?.message };
    }
    return null;
  })();
  if (uniqueCase) {
    const { entity, columns, author } = uniqueCase;
    const name = JSON.stringify(entity.name);
    blocks.push(`  it(${JSON.stringify(`refuses a second ${entity.name} on the columns the contract declares unique (${columns.join(' + ')}), and stores nothing`)}, () => {
    const actor = { id: 'probe-unique', role: ${JSON.stringify(author.id)} };
    const first = domainRepository.create(${name}, {
${payloadFor(entity)}
    }, actor) as Record<string, unknown>;
    const again: Record<string, unknown> = {
${payloadFor(entity)}
    };
    // 抄入库后的值,不是送进去的:服务端可以改写这几列,而判重比的是入库的那一份。
    for (const column of ${JSON.stringify(columns)}) again[column] = first[column];
    const before = domainRepository.list(${name}, actor).length;
    expect(() => domainRepository.create(${name}, again, actor)).toThrow();
    // 「拒绝了」和「拒绝了并且什么都没留下」是两件事,而验收问的是后一件。
    expect(domainRepository.list(${name}, actor).length).toBe(before);
  });`);
  }

  // 二、合计上限。一条会把子行合计推过父记录那一列的写入,要被拒。
  //
  // 只发算得清的那一半:`aggregate: 'sum'`,`refuse` 是 `> parent.<列>` 或 `>= parent.<列>`
  // (以及它们的字面量形式)。`<` / `<=` 那两个方向说的是「合计不足」,而一条**单独**的子行
  // 天然不足,按同一个套路造不出那次拒绝 —— 造不出就不发,一条恒绿的断言比没有更坏。
  const totalCase = (() => {
    for (const rule of validationRules) {
      const total = rule.effect?.total;
      if (!total || typeof total.via !== 'string' || !total.via) continue;
      if ((total.aggregate ?? 'sum') !== 'sum' || typeof total.field !== 'string') continue;
      const refuse = typeof rule.effect?.refuse === 'string' ? rule.effect.refuse.trim() : '';
      const match = /^(>=|>)\s*(parent\.([A-Za-z_][A-Za-z0-9_]*)|\d+(?:\.\d+)?)$/u.exec(refuse);
      if (!match) continue;
      const child = entities.find(candidate => candidate.name === rule.entity);
      if (!child) continue;
      const viaField = (child.fields ?? []).find(candidate => candidate.name === total.via);
      const measured = (child.fields ?? []).find(candidate => candidate.name === total.field);
      if (!viaField || !measured || !writable(measured) || !writable(viaField)) continue;
      const parentName = viaField.relationEntity
        ?? (typeof viaField.relation === 'string' ? viaField.relation : viaField.relation?.entity);
      const parent = entities.find(candidate => candidate.name === parentName);
      if (!parent) continue;
      const childAuthor = authorOf(child);
      const parentAuthor = authorOf(parent);
      if (!childAuthor || !parentAuthor) continue;
      // 越过上限的那个值要落在这一列自己的取值范围里,否则拒绝来自 `validation.max` 而不是
      // 来自这条规则 —— 断言会绿,而它证明的是另一件事。
      const bound = Number(measured.validation?.max);
      const strict = match[1] === '>';
      const limitColumn = match[3] ?? null;
      // 上限定成一个两边都容得下的数。字面量形式由规则自己给,关系形式由这条测试写进父记录。
      const limit = limitColumn === null ? Number(match[2]) : (Number.isFinite(bound) ? bound - 1 : 100);
      if (!Number.isFinite(limit) || limit <= 0) continue;
      const over = strict ? limit + 1 : limit;
      if (Number.isFinite(bound) && over > bound) continue;
      const floor = Number(measured.validation?.min);
      if (Number.isFinite(floor) && over < floor) continue;
      if (limitColumn !== null) {
        const limitField = (parent.fields ?? []).find(candidate => candidate.name === limitColumn);
        if (!limitField || !writable(limitField)) continue;
        const limitMax = Number(limitField.validation?.max);
        const limitMin = Number(limitField.validation?.min);
        if (Number.isFinite(limitMax) && limit > limitMax) continue;
        if (Number.isFinite(limitMin) && limit < limitMin) continue;
      }
      return {
        child, parent, via: total.via, field: total.field, limitColumn, limit, over,
        childAuthor, parentAuthor,
      };
    }
    return null;
  })();
  if (totalCase) {
    const { child, parent, via, field, limitColumn, limit, over, childAuthor, parentAuthor } = totalCase;
    const childName = JSON.stringify(child.name);
    const parentName = JSON.stringify(parent.name);
    const sameAuthor = childAuthor.id === parentAuthor.id;
    blocks.push(`  it(${JSON.stringify(`refuses a ${child.name} that pushes ${child.name}.${field} past the limit the contract sets, and stores nothing`)}, () => {
    const actor = { id: 'probe-total', role: ${JSON.stringify(childAuthor.id)} };
${sameAuthor ? '    const owner = actor;' : `    const owner = { id: 'probe-total:owner', role: ${JSON.stringify(parentAuthor.id)} };`}
    const parent = domainRepository.create(${parentName}, {
${payloadFor(parent, limitColumn ? [limitColumn] : [])}
${limitColumn ? `      ${JSON.stringify(limitColumn)}: ${limit},\n` : ''}    }, owner);
    const before = domainRepository.list(${childName}, actor).length;
    // 一条子行就越过上限。收满之后再收一元、退款超过已付、明细合计超过合同额 —— 都是这一幕,
    // 而它在这套流程里被判过 blocker:HTTP 200 并落库。
    expect(() => domainRepository.create(${childName}, {
${payloadFor(child, [via, field])}
      ${JSON.stringify(via)}: parent.id,
      ${JSON.stringify(field)}: ${over},
    }, actor)).toThrow();
    expect(domainRepository.list(${childName}, actor).length).toBe(before);
  });`);
  }

  if (blocks.length === 0) {
    return `// 这份契约里没有可以走完一条关键路径的形状(没有实体,或者没有角色持有整套动词),
// 所以这里没有断言。一条恒真的断言比没有断言更坏 —— 它把「没什么可测」印成绿色。
export {};
`;
  }
  // 状态推进 —— 这个产品**做**的事,不是它存的东西。
  //
  // 一份医疗实验室交付的验收把 D3 扣到 0.57,判词是逐字的:「测试覆盖 API 错误上报、契约
  // 一致性、登出和 SDK 启动,**未覆盖患者到收据、医生批准、财务对账等关键业务路径**」。
  // 上面那两条(授权拒绝、CRUD 往返)答的是「记录能不能存」,而「医生批准」是一次状态推进 ——
  // 契约里声明得清清楚楚的东西,却一条测试都没有。
  //
  // 三条断言,分别对应验收会按的三个地方:合法推进真的落库(不是返回 200)、非法目标被拒、
  // 拒绝之后状态没有被改坏。全部从契约生成,不需要谁去猜这个产品是干什么的。
  const machines = plan.stateMachines ?? [];
  const unrestricted = roles.find(role => role.definition?.access === '*');
  const machine = machines.find(item => {
    const states = item?.states ?? [];
    const entity = entities.find(candidate => candidate.name === item?.entity);
    // 状态字段必须是这条测试自己写得进去的。服务端自己赋值的状态字段,显式给它一个开局值
    // 会被拒 —— 那会把生成器的问题伪装成产品的缺陷,而一条分不清这两者的测试比没有更坏。
    const field = (entity?.fields ?? []).find(candidate => candidate.name === item?.field);
    return entity && field && writable(field)
      && states.length >= 2 && (item.transitions ?? []).length > 0;
  });
  if (machine && unrestricted) {
    const entity = entities.find(candidate => candidate.name === machine.entity);
    // 状态在计划里是**对象**:`{ value, label, color, category, doneRatio }`。
    //
    // 这一段原先直接拿 `machine.states[0]` 当状态值用,于是 `opening` 是那整个对象,而
    // `from` 里放的是 `'submitted'` 这样的字符串 —— 一个对象永远不等于一个字符串,`reachable`
    // 于是恒为空,整段状态测试**一条都不生成**。而上面挑 machine 的守卫只看 `states.length >= 2`,
    // 所以状态机顺利入选、然后悄悄什么也没产出:一个带完整生命周期的产品,交付时零状态测试。
    //
    // 一份交付的 D3 判词正是「add high-value tests that assert expense, review-before-save,
    // reporting, budget, and role outcomes」—— 而这条产品线里最该被断言的结果就是状态推进:
    // 「一次返回 200 而库里没动」是这套流程反复被判下来的那一类。
    //
    // 两种形状都收:语料里也有把状态直接写成字符串的包,而这个函数是按前者写的。
    const stateValue = state => (state && typeof state === 'object'
      ? String(state.value ?? state.id ?? '')
      : String(state ?? ''));
    const stateValues = (machine.states ?? []).map(stateValue).filter(Boolean);
    const opening = stateValues[0];
    // `from` 同样有两种写法(单个状态 / 一组),`domain-plan` 会归一成数组,而包里两种都出现过。
    const transitionFrom = item => {
      const from = item.from ?? item.fromState ?? [];
      return (Array.isArray(from) ? from : [from]).map(stateValue).filter(Boolean);
    };
    // 从开局状态出得去的目标。`*` 是「从任何状态」。
    // 从开局状态出得去的**边**,不只是目标状态 —— 因为能不能走这条边,由边自己说了算。
    //
    // `allowedRoles` 是在角色自身的 `transitions` 授权**之前**检查的:一条列了
    // `["securityOfficer"]` 的边,连 `access: "*"` 的管理员也推不动。而这段一直拿
    // `unrestricted` 当演员,于是**任何**声明了 `allowedRoles` 的产品,生成出来的
    // `domain.behaviour.test.ts` 必红,报的是
    // `Role is not allowed to run transition <边名> on <实体>` —— 一句读起来像权限配错了的话,
    // 而权限恰恰是按请求配对的。同一族的另一半(`probeRelated` 用错创建者角色)已经修过。
    //
    // `requireFields` 是第二个坑:那条边在推之前要先填字段,而这条测试只写了开局状态。
    // 两者都避得开就避,避不开再退回原来的选择,让失败照旧暴露出来。
    const edges = (machine.transitions ?? [])
      .filter(item => transitionFrom(item).includes('*') || transitionFrom(item).includes(opening))
      .map(item => ({
        to: stateValue(item.to),
        roles: (Array.isArray(item.allowedRoles) ? item.allowedRoles : []).filter(Boolean),
        needs: (Array.isArray(item.requireFields) ? item.requireFields : []).filter(Boolean),
      }))
      .filter(edge => edge.to !== '' && edge.to !== opening);
    // 谁来推。边点名了角色就用它点的第一个(作者的陈述),没点名就照旧用 `unrestricted`。
    // 谁来推边。边点名了角色就在点名的里面挑,没点名就照旧用 `unrestricted`。
    //
    // 挑的时候先要一个**读得到整张表**的角色:一条边写 `allowedRoles: ["titular", "admin"]`,而 titular
    // 的 read 是 `record.titular == user.subjectId` —— 探针演员没有 subjectId,推边前的那次读答
    // `Role is not allowed to read Convite`,测试红在一个被授权的角色身上。行级授权是产品对的,
    // 探针没有主体是探针的事;所以有 `read: true` 的那位先上,一个都没有再退回点名的第一个。
    const readsWhole = role => {
      const found = roles.find(candidate => candidate.id === role);
      return Boolean(found) && grantOf(found, entity).read === true;
    };
    const driverFor = edge => edge.roles.find(readsWhole) ?? edge.roles[0] ?? unrestricted.id;
    // 点名的角色**全都**按行收窄时(工地平台实测:能推 Employee 的 owner/manager 都是
    // `read: "record.company == user.tenantId"`),没有读整张表的可退,`edge.roles[0]` 上场,推边前
    // 的那次读答 `Role is not allowed to read Employee` —— 红在一个被授权的角色身上,而行级授权
    // 恰恰是产品对的。探针演员没有租户是探针的事:把这条记录在那一列的值交给演员,走的仍是
    // 同一条 scope 路径,断言反而更真。只认 `record.<列> == user.<tenantId|subjectId>` 这一种
    // 形状;其余授权照旧不带。
    const rowScopeOf = (roleId, forEntity) => {
      const found = roles.find(candidate => candidate.id === roleId);
      const read = found ? grantOf(found, forEntity).read : undefined;
      const match = typeof read === 'string'
        ? /^record\.([A-Za-z_$][\w$]*)\s*==\s*user\.(tenantId|subjectId)$/u.exec(read.trim())
        : null;
      if (!match) return null;
      return (forEntity.fields ?? []).some(field => field.name === match[1]) ? { field: match[1], key: match[2] } : null;
    };
    // 谁来**建**这条记录。推边的角色未必能建它:一条边写了 `allowedRoles: ["lavador"]`,而
    // 洗车工只被授了 read + transitions,create 归客户 —— 于是生成出来的测试用洗车工建 Servicio,
    // 红在 `Role is not allowed to create Servicio`,读起来像权限配错了,而权限恰恰是按请求配对的
    // (`probeRelated` 那一半早就用 `relatedCreatorRole` 修过,这里是同一族的另一半)。
    // 推边的角色能建就用它;不能就找一个 `create: true` 的角色;都没有再退回 unrestricted。
    // 建这条记录的角色还得**读得到它引用的每一行**:一个按租户收窄读的 owner(`Company: read
    // "record.id == user.tenantId"`)在探针里没有租户,建 Job 时 `company: reference is
    // unavailable`,两条状态机测试红在一个产品里根本不存在的缺陷上(工地平台实测)。所以只有
    // 对这个实体每个关系目标都持无条件 read 的角色才配当探针的创建者;都不配就退回 unrestricted。
    const resolvesRelations = (role, forEntity) => {
      if (!role) return false;
      if (role.definition?.access === '*' || role.id === unrestricted?.id) return true;
      const spec = typeof forEntity === 'string' ? entities.find(candidate => candidate.name === forEntity) : forEntity;
      return (spec?.fields ?? []).every(field => {
        const target = field.relationEntity ?? (typeof field.relation === 'string' ? field.relation : field.relation?.entity);
        if (typeof target !== 'string' || !target) return true;
        const targetEntity = entities.find(candidate => candidate.name === target);
        return targetEntity ? grantOf(role, targetEntity).read === true : true;
      });
    };
    const creatorFor = (edge, forEntity) => {
      const driver = driverFor(edge);
      const driverRole = roles.find(role => role.id === driver);
      // 读回来的断言是作者做的,所以作者还得读得到整张表:一个按行收窄读的作者建完记录,
      // 紧接着的 `get` 就被自己刚建的记录拒了(演员没有租户)。
      const readsBack = role => grantOf(role, forEntity).read === true;
      if (driverRole && grantOf(driverRole, forEntity).create === true && readsBack(driverRole) && resolvesRelations(driverRole, forEntity)) return driver;
      const creator = roles.find(role => grantOf(role, forEntity).create === true && readsBack(role) && resolvesRelations(role, forEntity));
      return creator?.id ?? unrestricted.id;
    };
    const drivable = edges.filter(edge => edge.needs.length === 0);
    const chosen = drivable[0] ?? edges[0] ?? null;
    // 每条出边都要求填字段时,`drivable` 是空的 —— 而那不是罕见形状,是最常见的一种:
    // 「提交时必须写理由」「关闭时必须写摘要」。回退到 `edges[0]` 再原样推过去,报的是
    // `Transition required field is missing: <字段>`,又一次把生成器的问题写成产品的缺陷。
    //
    // 生成器手里就有这份清单,所以测试可以自己先把它们填上:同一支 `sampleValue` 造值,
    // 只造这条边点名的那几列,填完再推。断言没有变松 —— `requireFields` 仍然在推的那一刻
    // 被服务端检查,这里只是把「用户在对话框里填」的那一步写进了测试。
    const fillNeeded = edge => {
      if (!edge || edge.needs.length === 0) return '';
      const entityFor = entities.find(candidate => candidate.name === machine.entity);
      const pairs = edge.needs
        .map(name => (entityFor?.fields ?? []).find(field => field.name === name))
        .filter(field => field && writable(field))
        .map(field => `      ${JSON.stringify(field.name)}: ${sampleValue(entityFor, field)},`);
      return pairs.length === 0 ? '' : `
    // 这条边点名了必填字段,先填再推 —— 服务端照旧在推的那一刻检查它们。
    const prepared = domainRepository.update(${JSON.stringify(machine.entity)}, created.id, {
${pairs.join('\n')}
    }, created.version, actor);`;
    };
    const reachable = edges.map(edge => edge.to);
    // 声明过、但从开局到不了的状态。找不到就不写那一条 —— 一个每一步都通的状态机没有非法目标。
    const unreachable = stateValues.find(state => state !== opening && !reachable.includes(state));
    if (chosen) {
      const name = JSON.stringify(entity.name);
      const field = JSON.stringify(machine.field);
      const target = JSON.stringify(chosen.to);
      const driver = JSON.stringify(driverFor(chosen));
      const creator = JSON.stringify(creatorFor(chosen, entity));
      const binding = rowScopeOf(driverFor(chosen), entity);
      // 推边的演员:按行收窄的角色带上这条记录在那一列的值;没收窄的就是 `actor` 本人。
      const moverLine = binding
        ? `
    // 推边的角色按 \`record.${binding.field} == user.${binding.key}\` 收窄读;演员带上这条记录在那一列的值,走同一条 scope 路径。
    const mover = { ...actor, ${binding.key}: String(created[${JSON.stringify(binding.field)}] ?? '') };`
        : '';
      const mover = binding ? 'mover' : 'actor';
      // 建记录的人和推边的人可以不是同一个角色;读回来的断言用建记录的人,推边只用 `actor`。
      const authorLine = creator === driver
        ? '    const author = actor;'
        : `    const author = { id: 'probe-state:author', role: ${creator} };`;
      // `requiresChildren` 的实体:任何一条边都先数子记录。生成的测试此前直接推,服务端答
      // 「日记账分录 cannot move to Submitted yet — 分录行: 0/1」,product-tests 门红,又一次把
      // 生成器的问题写成产品的缺陷。与 `fillNeeded` 同一个道理:生成器手里就有这份清单,先建满再推;
      // 断言没有变松 —— 服务端照旧在推的那一刻数它们。
      // `min: 2` 要建两条子记录,而 `payloadFor` 每次给的是同一份样本 —— 两条一模一样。
      // 子实体带一条复合 `unique` 时,第二条就撞在产品自己的规则上:实测 Lawvia Pro 的
      // 当事人 声明 `unique: ["dava", "rol", "sira"]`,生成的测试连建两个「Davacı / 1 号」,
      // 服务端答「Aynı dosyada aynı rol için bu sıra numarası zaten kullanılıyor」,
      // product-tests 门整份红 —— 又一次把生成器的问题写成产品的缺陷。
      // 文本列已经由 `probeSuffix` 每次取新值,闭集列按定义不能变,能变的是数值列:
      // 把 unique 里的数值列按序号抬一格,元组就不同了。覆盖写在 `payloadFor` 之后,
      // 对象字面量里后写的赢。
      const childDistinctors = (child, index) => {
        if (index === 0) return {};
        const unique = uniqueColumnsOf(child);
        const bumped = {};
        for (const field of child.fields ?? []) {
          if (!unique.has(field.name)) continue;
          const type = String(field.logicalType ?? field.sourceType ?? field.type ?? '').toLowerCase();
          if (!['number', 'integer', 'decimal'].includes(type)) continue;
          const sample = Number(fixtureOf.get(child.name)?.[field.name]);
          const base = Number.isFinite(sample) ? sample : 1;
          bumped[field.name] = base + index;
        }
        return bumped;
      };
      // 覆盖的那几个键要**替换**掉 `payloadFor` 写的那一行,不是追加 —— 同名键写两遍的对象
      // 字面量在更严的 TypeScript 配置下是 ts(1117)。
      const withDistinctors = (body, bumped) => {
        const keys = Object.keys(bumped);
        if (keys.length === 0) return body;
        const kept = body.split('\n').filter(line => !keys.some(
          key => line.trimStart().startsWith(`${JSON.stringify(key)}:`)));
        return [...kept, ...keys.map(key => `      ${JSON.stringify(key)}: ${bumped[key]},`)].join('\n');
      };
      const childrenNeeded = () => {
        const required = Array.isArray(entity.requiresChildren) ? entity.requiresChildren : [];
        const lines = [];
        for (const need of required) {
          const child = entities.find(candidate => candidate.name === need.entity);
          if (!child || typeof need.via !== 'string') continue;
          const count = Number.isInteger(need.min) && need.min > 0 ? need.min : 1;
          const childCreator = JSON.stringify(creatorFor(chosen, child));
          const childActor = childCreator === creator ? 'author' : `{ id: 'probe-state:child', role: ${childCreator} }`;
          for (let index = 0; index < count; index += 1) {
            lines.push(`    domainRepository.create(${JSON.stringify(child.name)}, {
${withDistinctors(payloadFor(child, need.via), childDistinctors(child, index))}
      ${JSON.stringify(need.via)}: created.id,
    }, ${childActor});`);
          }
        }
        return lines.length === 0 ? '' : `
    // 这条实体要求先有子记录(requiresChildren),先建满再推 —— 服务端照旧在推的那一刻数它们。
${lines.join('\n')}`;
      };
      blocks.push(`  it('moves a record to a state the contract allows, and stores the move', () => {
    const actor = { id: 'probe-state', role: ${driver} };
${authorLine}
    const created = domainRepository.create(${name}, {
${payloadFor(entity, machine.field)}
      ${field}: ${JSON.stringify(opening)},
    }, author);
    expect(domainRepository.get(${name}, created.id, author)[${field}]).toBe(${JSON.stringify(opening)});
${childrenNeeded()}
${fillNeeded(chosen).replace('}, created.version, actor);', '}, created.version, author);')}${moverLine}
    domainRepository.transition(${name}, created.id, ${target}, ${chosen.needs.length > 0 ? 'prepared.version' : 'created.version'}, ${mover});
    // 读回来的是新状态。一次返回 200 而库里没动,正是验收记下来的那类缺陷。
    expect(domainRepository.get(${name}, created.id, author)[${field}]).toBe(${target});
  });`);
      // ── 声明的整条链条,不只第一跳 ──────────────────────────────────────────────
      // `edges` 只装**开局状态**的出边,于是一台「审查→分派→处理→通知→关闭」的状态机,生成的
      // 测试推一跳就收工。验收逐份点名这件事:21/24 份扣在「关键路径测试具有真实断言」上,
      // 判词写的是「业务测试主要是通用权限/CRUD/必填探针,没有自动覆盖事件审查、分派、处理、
      // 通知和关闭状态机」「只含 13 个用例,关键支付失败路径、浏览器状态动作和取消流程覆盖
      // 明显不足」—— 断言是真的,覆盖不是。加权损失 4.27,是 D0 之外最大的一项。
      //
      // 一条边发一个用例会把前置数据重建 N 遍(`requiresChildren` 的实体尤其贵)。这里改成
      // **一条用例走完整条链**:建一次记录,顺着声明的边一跳一跳推过去,每跳之后读回来断言。
      // 用例数 +1,执行时间约等于原来那一跳再加几次 transition,而覆盖从一条边变成全部。
      const edgesFrom = state => (machine.transitions ?? [])
        .filter(item => transitionFrom(item).includes('*') || transitionFrom(item).includes(state))
        .map(item => ({
          to: stateValue(item.to),
          roles: (Array.isArray(item.allowedRoles) ? item.allowedRoles : []).filter(Boolean),
          needs: (Array.isArray(item.requireFields) ? item.requireFields : []).filter(Boolean),
        }))
        .filter(edge => edge.to !== '' && edge.to !== state);
      // 贪心走一条不重复状态的最长链:每一步先挑不用填字段的边,没有就挑第一条(字段照旧由
      // 测试自己填上)。访问过的状态不再进 —— `from: "*"` 的边(作废/退回)否则会把链绕成圈。
      const walk = [];
      const walked = new Set([opening]);
      let cursor = opening;
      for (let hop = 0; hop < stateValues.length; hop += 1) {
        const out = edgesFrom(cursor).filter(edge => !walked.has(edge.to));
        const next = out.find(edge => edge.needs.length === 0) ?? out[0];
        if (!next) break;
        walk.push(next);
        walked.add(next.to);
        cursor = next.to;
      }
      // 一跳的链就是上面那条用例,不必再发一遍。
      if (walk.length > 1) {
        const entityFor = entities.find(candidate => candidate.name === machine.entity);
        // 用**同一个** creator:`childrenNeeded()` 里那句 `childCreator === creator ? 'author'`
        // 指的就是它,另起一个角色会让子记录用错演员建。
        const pathCreator = creator;
        const hops = walk.map((edge, index) => {
          const driverId = driverFor(edge);
          const bound = rowScopeOf(driverId, entity);
          const sameAsAuthor = JSON.stringify(driverId) === pathCreator;
          const base = sameAsAuthor ? 'author' : `{ id: 'probe-path:${index}', role: ${JSON.stringify(driverId)} }`;
          const moverExpr = bound
            ? `{ ...${base}, ${bound.key}: String(created[${JSON.stringify(bound.field)}] ?? '') }`
            : base;
          const fills = edge.needs
            .map(need => (entityFor?.fields ?? []).find(field => field.name === need))
            .filter(field => field && writable(field))
            .map(field => `      ${JSON.stringify(field.name)}: ${sampleValue(entityFor, field)},`);
          const fillLine = fills.length === 0 ? '' : `
    // 这条边点名了必填字段,先填再推 —— 服务端照旧在推的那一刻检查它们。
    current = domainRepository.update(${name}, created.id, {
${fills.join('\n')}
    }, current.version, author);`;
          return `${fillLine}
    domainRepository.transition(${name}, created.id, ${JSON.stringify(edge.to)}, current.version, ${moverExpr});
    // 每一跳都读回来:一次返回 200 而库里没动,正是验收记下来的那类缺陷。
    current = domainRepository.get(${name}, created.id, author);
    expect(current[${field}]).toBe(${JSON.stringify(edge.to)});`;
        });
        const chain = [opening, ...walk.map(edge => edge.to)].join(' → ');
        blocks.push(`  it(${JSON.stringify(`drives ${entity.name} through the whole lifecycle the contract declares (${chain})`)}, () => {
    const author = { id: 'probe-path:author', role: ${pathCreator} };
    const created = domainRepository.create(${name}, {
${payloadFor(entity, machine.field)}
      ${field}: ${JSON.stringify(opening)},
    }, author);
    expect(domainRepository.get(${name}, created.id, author)[${field}]).toBe(${JSON.stringify(opening)});
${childrenNeeded()}
    let current = domainRepository.get(${name}, created.id, author);
${hops.join('\n')}
  });`);
      }
      if (unreachable) {
        // 同一个演员。换一个角色的话,拒绝可能来自角色而不是来自「这条边不存在」,
        // 而这条测试断言的正是后者。
        blocks.push(`  it('refuses a move the contract does not draw, and leaves the state alone', () => {
    const actor = { id: 'probe-state-illegal', role: ${driver} };
${authorLine.replace('probe-state:author', 'probe-state-illegal:author')}
    const created = domainRepository.create(${name}, {
${payloadFor(entity, machine.field)}
      ${field}: ${JSON.stringify(opening)},
    }, author);${moverLine}
    expect(() => domainRepository.transition(
      ${name}, created.id, ${JSON.stringify(unreachable)}, created.version, ${mover},
    )).toThrow();
    // 被拒之后状态没有被改坏 —— 拒绝的一半是「什么都没发生」。
    expect(domainRepository.get(${name}, created.id, author)[${field}]).toBe(${JSON.stringify(opening)});
  });`);
      }
      // 三、前置守卫:这条边点名了必填字段,**没填就推不动**。
      //
      // `fillNeeded` 是这件事的另一半:它把「用户在对话框里填」写进了合法推进那条测试,于是
      // `requireFields` 在生成的测试里只以「填了就过」的形态出现过。而验收按的是反面 ——
      // 一份货代交付的 D0 里记着「草稿在缺装箱清单、缺 NCM、缺运价证据时仍可推进到『可报价』」,
      // 同一份还记着「未输入 NCM 就能『确认最终 NCM』」;一份工程台账记着「blockerCount=31
      // 仍可归档」;一份销售记着「未填客户确认时间就建立了正式订单」。四条都是同一幕:声明在、
      // 编译在、运行时也在检查,而没有一条测试问过它拒不拒,于是哪天它不拒了没人知道。
      //
      // 只挑**留得空**的那几列:`payloadFor` 只填 `nullable === false` 的列,所以一个「推进时
      // 必填、建档时可空」的字段(这一族的常态)在建完之后确实是空的,不填直接推就是那次拒绝。
      // 全都是建档必填时这条断言造不出来 —— 造不出就不发,一条恒绿的断言比没有更坏。
      const emptyAtCreate = need => {
        const spec = (entity.fields ?? []).find(candidate => candidate.name === need);
        return Boolean(spec) && writable(spec) && spec.nullable !== false && spec.name !== entity.primaryField;
      };
      // 演员、作者、行级绑定全部沿用 `chosen` 那一套,所以只认同一位推进者的边:换一个角色的话,
      // 拒绝可能来自角色而不是来自「这几列还空着」,而这条测试断言的正是后者。
      const guarded = edges.find(edge => edge.needs.length > 0
        && driverFor(edge) === driverFor(chosen)
        && edge.needs.some(emptyAtCreate));
      if (guarded) {
        const blanks = guarded.needs.filter(emptyAtCreate);
        blocks.push(`  it(${JSON.stringify(`refuses the move to ${guarded.to} while ${blanks.join(', ')} is still blank, and leaves the state alone`)}, () => {
    const actor = { id: 'probe-state-guard', role: ${driver} };
${authorLine.replace('probe-state:author', 'probe-state-guard:author')}
    const created = domainRepository.create(${name}, {
${payloadFor(entity, machine.field)}
      ${field}: ${JSON.stringify(opening)},
    }, author);
${childrenNeeded()}${moverLine}
    // 这条边点名了 ${blanks.join('、')},而它们还空着。不填就推 —— 服务端要拒。
    expect(() => domainRepository.transition(
      ${name}, created.id, ${JSON.stringify(guarded.to)}, created.version, ${mover},
    )).toThrow();
    expect(domainRepository.get(${name}, created.id, author)[${field}]).toBe(${JSON.stringify(opening)});
  });`);
      }
      // 四、越权推进:这条边点名了角色,**没被点名的推不动**。
      //
      // `allowedRoles` 在角色自身的 transitions 授权**之前**被检查,所以任何没被点名的角色都
      // 该被拒 —— 连 `access: "*"` 也一样(这份生成器上一轮就是为了这条才给合法推进换了演员)。
      // 而反面从没被断言过,代价按题记着:一份货代交付的 D0 里「报价人员 能执行 老板 的复核
      // 动作,HTTP 200」;一份 POS 里「Personel 能标记交付」;一份健身房里「Personel 能读到
      // 报价存档」。三条都是 blocker,而按钮藏起来在这一格上不算 —— 验收是直接打 API 的。
      //
      // 入侵者用星号角色:它读得到整张表,所以这次拒绝只可能来自这条边本身,不会来自读授权。
      // 星号角色本来就在点名单里时无从谈起,不发。
      // `requiresChildren` 的实体不发:这条测试要自己把子记录建满才推得到守卫那一步,而那段
      // 代码绑在 `chosen` 的作者身上,借过来会红在探针的身份上而不是产品上。
      const gated = (entity.requiresChildren ?? []).length > 0 ? null : edges.find(edge =>
        edge.roles.length > 0 && !edge.roles.includes(unrestricted.id));
      if (gated) {
        const gatedCreator = JSON.stringify(creatorFor(gated, entity));
        // 必填字段先填上,这样剩下唯一能解释这次拒绝的就是角色。
        const prepared = fillNeeded(gated).replace('}, created.version, actor);', '}, created.version, author);');
        blocks.push(`  it(${JSON.stringify(`refuses the move to ${gated.to} from a role the contract does not name, and leaves the state alone`)}, () => {
    const author = { id: 'probe-state-role:author', role: ${gatedCreator} };
    // 点名的是 ${gated.roles.join('、')};入侵者是读得到整张表的 ${unrestricted.id},所以这次拒绝
    // 只可能来自这条边本身。
    const intruder = { id: 'probe-state-role', role: ${JSON.stringify(unrestricted.id)} };
    const created = domainRepository.create(${name}, {
${payloadFor(entity, machine.field)}
      ${field}: ${JSON.stringify(opening)},
    }, author);${prepared}
    expect(() => domainRepository.transition(
      ${name}, created.id, ${JSON.stringify(gated.to)}, ${gated.needs.length > 0 ? 'prepared.version' : 'created.version'}, intruder,
    )).toThrow();
    expect(domainRepository.get(${name}, created.id, author)[${field}]).toBe(${JSON.stringify(opening)});
  });`);
      }
    }
  }

  // Dependency rows are made through the same repository and actor as the probe. Never seed
  // raw SQL or fabricate references: either the real authority can create them, or the test
  // fails and names the missing prerequisite. Cyclic required relations likewise fail loudly.
  //
  // 「同一个 actor 也能把依赖建出来」这句,对目录型关系是假的。一个顾客角色可以拿某件纹身作品去
  // 下预约,却不该能新增作品 —— 读得到、建不了,是这类契约的常态而不是缺陷。旧写法只用探针自己
  // 的身份 create,于是每一个「必填关系指向一张只读目录」的产品都在 `product-tests` 上必红,
  // 报的还是 `Role is not allowed to create <目录实体>`:一句读起来像权限配错了的话,而权限
  // 恰恰是对的,红的是生成器。
  //
  // 依赖行仍旧由**真实权威**建 —— 只是那个权威未必是探针本人。契约里谁持有这个实体的 create,
  // 就用谁的身份建,再由这条边的持有者去引用它;这正是产品里发生的事(纹身师上架作品,顾客拿它
  // 下预约)。找不到任何角色能建时,仍旧退回探针自己,让它照旧红着并说出缺的那一条前提。
  const relatedCases = [];
  const relatedCreators = {};
  for (const name of relatedEntities) {
    const entity = entities.find(candidate => candidate.name === name);
    if (!entity) continue;
    relatedCases.push(`    case ${JSON.stringify(name)}: values = {\n${payloadFor(entity)}\n    }; break;`);
    // 建这一行的角色还不能是「这张表上有一列绑在他身上」的那一个。一个 `actorFields: ["host"]`
    // 的授权在服务端把那一列盖成 actor 自己的 subject，而探针身份没有 subject —— 盖进去的是空，
    // 于是探针明明填了 `host: probeRelated("Member", actor)`，写入却答 `Space.host is required`。
    // 又一次把生成器的问题写成产品的缺陷：授权是按请求配对的（호스트가 자기 숙소를 등록한다），
    // 红的是「用谁的身份建」。空数组是显式的退出声明，所以只有非空的绑定才排除；显式没写时，
    // 一个声明了 subject 的角色对「有关系指向那个主体实体」的表同样会被绑上，一并排除。
    // 都排除完还剩不下人时退回原来的选择，让失败照旧说出缺的那一条前提。
    const bindsActorColumn = role => {
      const grant = grantOf(role, entity);
      if (Array.isArray(grant.actorFields)) return grant.actorFields.length > 0;
      const subjectEntity = role.definition?.subject?.entity;
      if (typeof subjectEntity !== 'string' || !subjectEntity) return false;
      return (entity.fields ?? []).some(field => {
        const target = field.relationEntity
          ?? (typeof field.relation === 'string' ? field.relation : field.relation?.entity);
        return target === subjectEntity;
      });
    };
    const creator = roles.find(role => grantOf(role, entity).create === true && !bindsActorColumn(role))
      ?? roles.find(role => grantOf(role, entity).create === true);
    if (creator) relatedCreators[name] = creator.id;
  }
  const shapedSampleHelper = `
// A value in the shape the seeded rows of this column share — the same length, the same
// non-digit characters at the same positions, the same leading characters — with the digits
// drawn afresh. A product rule that holds a CPF to \`000.000.000-00\` or a phone to \`05\` + nine
// digits accepts it; the generator that wrote this file could not have known the rule.
// Under vitest the database is \`:memory:\` and holds no seeds, so the applied fixture plan on
// disk (\`industry/fixture-plan.json\`, written by \`fixtures --apply\`) is read first; live rows
// are the second source, for a product whose seeds were imported rather than planned.
import { readFileSync } from 'node:fs';
function seededValues(entityName: string, field: string): string[] {
  const out: unknown[] = [];
  try {
    const plan = JSON.parse(readFileSync(new URL('../../industry/fixture-plan.json', import.meta.url), 'utf8')) as {
      entities?: Array<{ entity?: string; records?: Array<Record<string, unknown>> }>;
    };
    for (const entry of plan.entities ?? []) {
      if (entry.entity !== entityName) continue;
      for (const record of entry.records ?? []) out.push(record?.[field]);
    }
  } catch { /* no applied plan on disk: fall through to the live rows */ }
  if (out.length < 2) {
    const rows = domainDatabase.prepare('SELECT data FROM manus_records WHERE entity = ? LIMIT 24').all(entityName) as readonly { data: string }[];
    for (const row of rows) out.push((JSON.parse(row.data) as Record<string, unknown>)[field]);
  }
  return out.filter((value): value is string => typeof value === 'string' && value.trim() !== '').map(value => value.trim());
}
function shapedSample(entityName: string, field: string, fallback: string): string {
  const values = seededValues(entityName, field);
  if (values.length < 2) return fallback;
  const skeletonOf = (value: string) => value.split('').map(char => (/\\d/u.test(char) ? '#' : char)).join('');
  const skeleton = skeletonOf(values[0]);
  if (!skeleton.includes('#') || values[0].replace(/\\D/gu, '').length < 4) return fallback;
  if (!values.every(value => skeletonOf(value) === skeleton)) return fallback;
  let lead = values[0];
  for (const value of values) { let index = 0; while (index < lead.length && lead[index] === value[index]) index += 1; lead = lead.slice(0, index); }
  lead = lead.slice(0, Math.max(0, skeleton.length - 2));
  return lead + skeleton.slice(lead.length).split('').map(char => (char === '#' ? String(Math.floor(Math.random() * 10)) : char)).join('');
}
`;
const relationHelpers = relatedEntities.size ? `
const relatedRecords = new Map<string, string>();
const pendingRelations = new Set<string>();
// 谁在这个产品里有权新增这张表的记录。探针自己有 create 就用探针,没有就借这个角色的身份 ——
// 依赖行仍旧走 repository 与真实授权,只是走的是契约里真正持有它的那一个。
const relatedCreatorRole: Record<string, string> = ${JSON.stringify(relatedCreators)};
// 借来的身份如果按租户收窄读(\`scope: "tenant"\` 或 \`record.<列> == user.tenantId\`),它得站在
// 一个租户里:create 盖的是 \`actor.tenantId\`,紧接着的读回比的也是它。不带租户时盖 null,
// 借用身份被自己刚建的那一行拒掉 —— \`Role is not allowed to read <Entity>\`,红的是生成器。
const tenantScopedRoles = new Set<string>(${JSON.stringify(roles.filter(tenantScopedRole).map(role => role.id))});
function probeAuthor(entityName: string, actor: DomainActor): DomainActor {
  const author = relatedCreatorRole[entityName];
  if (!author || author === actor.role) return actor;
  const borrowed: DomainActor = { ...actor, id: \`${'${actor.id}'}:${'${author}'}\`, role: author };
  if (tenantScopedRoles.has(author) && !borrowed.tenantId) borrowed.tenantId = 'probe-tenant';
  return borrowed;
}
// \`overrides\` 是给合计守恒那条测试用的:一条带 \`where\` 的 rollup,当它问的那一列是子行上
// 一个 \`lookupField\`(「只统计已批准单据下的行项」),那个值就不在子行上而在**这里**建的这
// 一行上。往子行写那一列是无声的空写 —— 它是 derived 的,服务端每次读时重算。
//
// 覆盖值进缓存键,所以「一条已批准的」和「一条还没批的」是两条不同的记录,而不是同一条被
// 复用两次 —— 后者会让这条测试的两半互相抵消。
function probeRelated(entityName: string, actor: DomainActor, overrides?: Record<string, unknown>): string {
  const key = JSON.stringify([entityName, actor.id, actor.role, actor.tenantId, overrides ?? null]);
  const existing = relatedRecords.get(key);
  if (existing) return existing;
  if (pendingRelations.has(key)) throw new Error('Probe needs a non-cyclic fixture dependency: ' + entityName);
  pendingRelations.add(key);
  try {
    let values: Record<string, unknown>;
    switch (entityName) {
${relatedCases.join('\n')}
      default: throw new Error('Probe needs fixture metadata for relation: ' + entityName);
    }
    const author = probeAuthor(entityName, actor);
    const created = domainRepository.create(entityName, { ...values, ...(overrides ?? {}) }, author);
    expect(domainRepository.get(entityName, created.id, author).id).toBe(created.id);
    relatedRecords.set(key, created.id);
    return created.id;
  } finally {
    pendingRelations.delete(key);
  }
}
` : '';

  return `import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
${relationHelpers ? "import type { DomainActor } from './types';\n" : ''}${relationHelpers}${usesShapedSample ? shapedSampleHelper : ''}

// 这个产品自己的关键路径,断言在结果上 —— 见 \`compile-database-provider.mjs\` 的
// \`domainBehaviourModule\`。旁边那支 \`contract.conformance.test.ts\` 查的是契约漂移,
// 它对行为一个字都没说。
// A fresh suffix per call: two probes copying the same identity or unique column must not
// collide with each other or with the seeded row they were copied from.
let probeCounter = 0;
const probeSuffix = () => '-p' + Date.now().toString(36) + (probeCounter++).toString(36);
${usesDateStep ? `// A date column cannot take a suffix -- \`2026-08-03-p…\` is not a date. Step the
// calendar by the counter instead: distinct per call, still a valid ISO date.
const probeDateStep = (sample: string): string => {
  const n = ++probeCounter;
  const at = new Date(sample.slice(0, 10) + 'T00:00:00Z');
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10) + sample.slice(10);
};
` : ''}${usesPatternVariant ? `// A column under \`validation.pattern\` cannot take a suffix -- \`2025-09-p…\` fails
// \`^\\d{4}-\\d{2}$\`. Bump the last run of digits instead, keeping its width, until the
// pattern holds again; the counter makes each call distinct from the last and from the seed.
const probePatternVariant = (sample: string, pattern: string): string => {
  const re = new RegExp(pattern, 'u');
  for (let step = 0; step < 500; step += 1) {
    const n = ++probeCounter;
    const bumped = sample.replace(/(\\d+)(?!.*\\d)/u, run =>
      String((Number(run) + n) % (10 ** run.length)).padStart(run.length, '0'));
    if (bumped !== sample && re.test(bumped)) return bumped;
  }
  return sample + probeSuffix();
};
` : ''}
describe('domain behaviour', () => {
  // A failure must not leave dependency rows, audit entries or workflow side effects behind.
  beforeEach(() => {
    domainDatabase.exec('SAVEPOINT domain_behaviour_probe');
${relationHelpers ? '    relatedRecords.clear();\n    pendingRelations.clear();\n' : ''}  });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT domain_behaviour_probe');
    domainDatabase.exec('RELEASE SAVEPOINT domain_behaviour_probe');
  });
${blocks.join('\n\n')}
});
`;
}

function registerDomainRouter(source) {
  if (source.includes('manusDomain: manusDomainRouter')) return source;
  const withImport = `import { manusDomainRouter } from './manus-domain/router';\n${source}`;
  return withImport.replace(/router\(\{\s*/u, match => `${match}manusDomain: manusDomainRouter,\n  `);
}

function removeImporterDependency(lockfile, dependencyName) {
  const lines = lockfile.split('\n');
  const dependencyLine = `      ${dependencyName}:`;
  const start = lines.indexOf(dependencyLine);
  if (start < 0) return lockfile;

  let end = start + 1;
  while (end < lines.length) {
    const line = lines[end];
    if (line.length > 0 && !line.startsWith('        ')) break;
    end += 1;
  }
  lines.splice(start, end - start);
  return lines.join('\n');
}

const PRIVATE_OR_TRANSACTIONAL_ENTITY =
  /patient|customer|contact|lead|employee|user|account|audit|order|payment|invoice|booking|reservation|contract|transaction|claim|approval|donation|quote|purchase|shipment|患者|客户|联系人|线索|员工|用户|账户|审计|订单|支付|账单|发票|预订|预约|合同|交易|理赔|审批|捐赠|报价|采购|物流/iu;

function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function initialDatabaseRows(plan, fixturePlan) {
  const entities = new Map((plan.entities ?? []).map(entity => [entity.name, entity]));
  return (fixturePlan?.entities ?? []).flatMap(entry => {
    if (entry.mode !== 'initial-data' || !entry.entity) return [];
    const entity = entities.get(entry.entity);
    if (!entity || PRIVATE_OR_TRANSACTIONAL_ENTITY.test(`${entity.name} ${entity.label ?? ''}`)) {
      return [];
    }
    return (entry.records ?? []).map((record, index) => ({
      entity: entity.name,
      id: `initial-${entity.name.toLocaleLowerCase('en')}-${index + 1}`,
      data: record,
    }));
  });
}

function initialDataSql(plan, fixturePlan) {
  const rows = initialDatabaseRows(plan, fixturePlan);
  if (rows.length === 0) return '';
  const values = rows
    .map(row => `(${sqlText(row.entity)}, ${sqlText(row.id)}, ${sqlText(JSON.stringify(row.data))}::jsonb)`)
    .join(',\n    ');
  return `
create table if not exists public.manus_seed_history (
  seed_key text primary key,
  applied_at timestamptz not null default now()
);

with seed_once as (
  insert into public.manus_seed_history (seed_key)
  values (${sqlText(`initial-data:${plan.contractDigest ?? 'unknown'}`)})
  on conflict (seed_key) do nothing
  returning seed_key
)
insert into public.manus_records (entity, id, owner_id, data)
select values.entity, values.id, null, values.data
from (values
    ${values}
) as values(entity, id, data)
where exists (select 1 from seed_once)
on conflict (entity, id) do nothing;
`;
}

// 平台库的那份 SQL,以及它旁边那份给人核对的清单。
//
// 之前这里是一段手写的 SQL:`manus_records` 一张表,四条 `owner_id = auth.uid()` 的策略。
// 它和契约里的角色、租户、字段级授权毫无关系 —— 一个「厨师只读菜单和订单」的契约在那段
// SQL 下,厨师拿 anon key 直连读得完员工表;而 30 张平台表(审计、凭据、webhook 密钥、
// 配额)连建都没建,更谈不上 RLS。
//
// 现在整份由 `compile-rls-policies.mjs` 从契约编译:平台 schema 从适配器源码里抽,
// 每个角色 × 每个实体 × 每个动词一条策略,读的是服务端 `SET LOCAL` 进来的
// `app.role` / `app.user_id` / `app.tenant_id`。
function platformDatabaseArtifacts(plan, fixturePlan) {
  const compiled = compileRlsPolicies({ plan, initialData: initialDataSql(plan, fixturePlan) });
  return { sql: compiled.sql, markdown: compiled.markdown, notes: compiled.notes, policyCount: compiled.policies.length };
}

function platformDatabaseSql(plan, fixturePlan) {
  return platformDatabaseArtifacts(plan, fixturePlan).sql;
}

// supabase 产物要装的**服务端**领域层。
//
// 之前这一支只写了一个客户端模块 + 一段 SQL + 一个依赖 —— `server/manus-domain/` 一个文件
// 都没有,于是一份「用 Supabase」的产物拿不到仓储、审批、状态机、审计里的任何一样,
// 而 tRPC 路由压根没注册。「两端都拦」的服务端那一端根本不存在。
//
// 装法是叠:先铺 local-sqlite 的整套领域层(它是与后端无关的那部分),再拿
// `ProviderAdapters/supabase-postgres/` 覆盖真正不同的那几个文件(pg 驱动、RLS 会话、
// 连接自检、客户端模块)。共用的那些一个字都不抄。
async function installSupabaseProvider({ outputRoot, providerAdaptersRoot, target, plan, fixturePlan }) {
  await installSharedDomainLayer({ outputRoot, providerAdaptersRoot, plan, fixturePlan });

  const overlayRoot = path.join(providerAdaptersRoot, 'supabase-postgres');
  if (existsSync(overlayRoot)) {
    await cp(overlayRoot, outputRoot, {
      recursive: true,
      force: true,
      filter: adapterCopyFilter(overlayRoot, outputRoot),
    });
  }

  const manusRoot = path.join(outputRoot, '.manus');
  await mkdir(manusRoot, { recursive: true });
  const artifacts = platformDatabaseArtifacts(plan, fixturePlan);
  await writeFile(path.join(manusRoot, 'platform-database.sql'), artifacts.sql);
  await writeFile(path.join(manusRoot, 'rls-policies.md'), artifacts.markdown);

  const packagePath = path.join(outputRoot, 'package.json');
  const packageJson = JSON.parse(await readFile(packagePath, 'utf8'));
  packageJson.engines = { node: '>=22.13' };
  packageJson.dependencies ??= {};
  packageJson.dependencies['@supabase/supabase-js'] ??= '^2.57.4';
  // 服务端直连用的驱动。`pnpm-lock.yaml` 里没有它(模板从来没装过),所以这一档的产物
  // 需要跑一次不带 `--frozen-lockfile` 的安装 —— 写进交付说明,不要让它在 CI 里才炸。
  packageJson.dependencies.pg ??= '^8.13.1';
  delete packageJson.dependencies.mysql2;
  packageJson.scripts ??= {};
  // 迁移由这份 SQL 做,不由 drizzle-kit 做:平台表的 DDL 与策略在同一份文件里,
  // 分两处会让「表建了但 RLS 没开」成为一种可能的中间状态。
  packageJson.scripts['db:push'] = 'psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f .manus/platform-database.sql';
  await writeFile(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);

  const lockfilePath = path.join(outputRoot, 'pnpm-lock.yaml');
  try {
    const lockfile = await readFile(lockfilePath, 'utf8');
    const synchronized = removeImporterDependency(lockfile, 'mysql2');
    if (synchronized !== lockfile) await writeFile(lockfilePath, synchronized);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  return {
    schemaVersion: 1,
    provider: target.provider,
    runtimeAuthority: target.runtimeAuthority,
    platformCapability: target.platformCapability,
    contractDigest: plan.contractDigest,
    installed: true,
    localOnly: false,
    platformDatabaseReady: false,
    provisioningRequired: true,
    provisioningSql: '.manus/platform-database.sql',
    policyDigest: '.manus/rls-policies.md',
    rowLevelSecurity: {
      policies: artifacts.policyCount,
      // 库这一侧的身份从哪儿来。两条都要,少一条就只有一端在拦。
      serverSession: ['app.role', 'app.user_id', 'app.tenant_id', 'app.subject_id', 'app.subject_identity'],
      clientClaims: ['app_role', 'sub', 'app_tenant_id', 'app_subject_id', 'app_subject_identity'],
      notes: artifacts.notes,
    },
    // 服务端连的角色**不能**是 superuser、也不能是这些表的 owner:Postgres 对这两者直接
    // 跳过所有策略,而且不报错。`platform-database.sql` 建了 `manus_server` 给它用。
    environment: {
      required: ['DATABASE_URL'],
      client: ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'],
      provisioning: ['SUPABASE_SERVICE_ROLE_KEY'],
      databaseProvider: 'supabase-postgres',
    },
    requiresInstall: ['pg'],
    modelFacingBytes: 0,
  };
}

export async function refreshPlatformDatabaseInitialData({ appRoot }) {
  const resolvedRoot = path.resolve(appRoot);
  let manifest;
  try {
    manifest = JSON.parse(
      await readFile(path.join(resolvedRoot, '.manus/provider-manifest.json'), 'utf8'),
    );
  } catch (error) {
    if (error?.code === 'ENOENT') return { status: 'not-configured' };
    throw error;
  }
  if (!['local-sqlite', 'mysql', 'supabase-postgres'].includes(manifest.provider)) return { status: 'not-platform-provider' };
  const [plan, fixturePlan] = await Promise.all([
    readFile(path.join(resolvedRoot, 'industry/domain-plan.json'), 'utf8').then(JSON.parse),
    readFile(path.join(resolvedRoot, 'industry/fixture-plan.json'), 'utf8').then(JSON.parse),
  ]);
  // This is the existing post-fixture-apply hook in both forge and plan-ui. Local
  // probes also depend on those accepted values: scaffold ran before fixtures were
  // authored, so leaving its old test would retain invalid guessed dates/references.
  // MySQL is refreshed the same way as SQLite and for the same reason: the server is the
  // runtime authority on both, so what needs re-authoring after fixtures land is the
  // behaviour test, not a pile of SQL insert statements. Only the Supabase target, where the
  // database itself holds the initial data, takes the rows path below.
  if (manifest.provider === 'local-sqlite' || manifest.provider === 'mysql') {
    await writeFile(
      path.join(resolvedRoot, 'server/manus-domain/domain.behaviour.test.ts'),
      domainBehaviourModule(plan, fixturePlan),
    );
    return { status: 'refreshed', artifact: 'server/manus-domain/domain.behaviour.test.ts' };
  }
  const rows = initialDatabaseRows(plan, fixturePlan);
  await writeFile(
    path.join(resolvedRoot, '.manus/platform-database.sql'),
    platformDatabaseSql(plan, fixturePlan),
  );
  const nextManifest = {
    ...manifest,
    initialDataMode: 'authoritative-database-records',
    initialDataRecordCount: rows.length,
  };
  await writeFile(
    path.join(resolvedRoot, '.manus/provider-manifest.json'),
    `${JSON.stringify(nextManifest, null, 2)}\n`,
  );
  return { status: 'refreshed', recordCount: rows.length };
}

// 与后端无关的那一整层:仓储、路由、审批、状态机、审计、这份契约的 `plan.ts` 与两个
// 生成出来的测试。三个 provider 装的是同一份 —— 不同的只是它下面那条连接。
//
// 抽出来是因为 supabase 那一支**没有装它**:那一支只写了一个客户端模块 + 一段 SQL,
// 于是一份「用 Supabase」的产物既没有仓储也没注册 tRPC 路由。同一段代码写两遍的下场
// 已经见过一次,所以这里只有一遍。
async function installSharedDomainLayer({ outputRoot, providerAdaptersRoot, plan, fixturePlan }) {
  const adapterRoot = path.join(providerAdaptersRoot, 'local-sqlite');
  await cp(adapterRoot, outputRoot, {
    recursive: true,
    force: true,
    filter: adapterCopyFilter(adapterRoot, outputRoot),
  });
  const domainRoot = path.join(outputRoot, 'server/manus-domain');
  await mkdir(domainRoot, { recursive: true });
  await writeFile(path.join(domainRoot, 'plan.ts'), planModule(plan));
  await writeFile(
    path.join(domainRoot, 'contract.conformance.test.ts'),
    contractConformanceModule(plan),
  );
  // 契约漂移旁边的那一半:这个产品的关键路径,断言在结果上。
  await writeFile(
    path.join(domainRoot, 'domain.behaviour.test.ts'),
    domainBehaviourModule(plan, fixturePlan),
  );

  const routersPath = path.join(outputRoot, 'server/routers.ts');
  const routers = await readFile(routersPath, 'utf8');
  await writeFile(routersPath, registerDomainRouter(routers));

  const gitignorePath = path.join(outputRoot, '.gitignore');
  const gitignore = await readFile(gitignorePath, 'utf8');
  if (!gitignore.split(/\r?\n/u).includes('.data/')) {
    await writeFile(gitignorePath, `${gitignore.trimEnd()}\n.data/\n`);
  }
}

export async function installDatabaseProvider({
  outputRoot,
  providerAdaptersRoot,
  target,
  plan,
  fixturePlan,
}) {
  if (!target) return null;
  assertDatabaseProviderInstallable(target);

  if (target.provider === 'supabase-postgres') {
    const manifest = await installSupabaseProvider({ outputRoot, providerAdaptersRoot, target, plan, fixturePlan });
    await mkdir(path.join(outputRoot, '.manus'), { recursive: true });
    await writeFile(
      path.join(outputRoot, '.manus/provider-manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    return manifest;
  }

  // MySQL is the same server-authoritative runtime as local SQLite -- same repository, same
  // routers, same 4000 lines of domain rules -- reached through a different driver. So it is
  // installed as an overlay rather than a second adapter: `local-sqlite` is laid down whole,
  // then `mysql/` is copied over the top of it, and that second directory holds only the
  // files that genuinely differ (the MySQL schema, the connection resolver, and a `db:push`
  // that provisions a remote database instead of asserting a local file's integrity).
  //
  // Keeping the overlay small is the point. Every fix to `repository.ts` reaches the MySQL
  // build for free, and a file that exists in both directories is a file somebody has to
  // remember to fix twice.
  const adapterRoot = path.join(providerAdaptersRoot, 'local-sqlite');
  await cp(adapterRoot, outputRoot, {
    recursive: true,
    force: true,
    filter: adapterCopyFilter(adapterRoot, outputRoot),
  });
  if (target.provider === 'mysql') {
    const overlayRoot = path.join(providerAdaptersRoot, 'mysql');
    await cp(overlayRoot, outputRoot, {
      recursive: true,
      force: true,
      filter: adapterCopyFilter(overlayRoot, outputRoot),
    });
  }
  const domainRoot = path.join(outputRoot, 'server/manus-domain');
  await mkdir(domainRoot, { recursive: true });
  await writeFile(path.join(domainRoot, 'plan.ts'), planModule(plan));
  await writeFile(
    path.join(domainRoot, 'contract.conformance.test.ts'),
    contractConformanceModule(plan),
  );
  // 契约漂移旁边的那一半:这个产品的关键路径,断言在结果上。
  await writeFile(
    path.join(domainRoot, 'domain.behaviour.test.ts'),
    domainBehaviourModule(plan, fixturePlan),
  );

  const routersPath = path.join(outputRoot, 'server/routers.ts');
  const routers = await readFile(routersPath, 'utf8');
  await writeFile(routersPath, registerDomainRouter(routers));

  const usesMysql = target.provider === 'mysql';
  const packagePath = path.join(outputRoot, 'package.json');
  const packageJson = JSON.parse(await readFile(packagePath, 'utf8'));
  packageJson.engines = { node: '>=22.13' };
  packageJson.scripts['db:push'] = 'tsx server/manus-domain/migrate.ts';
  // The starter template ships `mysql2` and every provider used to delete it, because until
  // there was a MySQL adapter the dependency was dead weight the model could see. On the
  // MySQL target it is the driver: deleting it here produced an app that declared MySQL in
  // its manifest, imported `mysql2` in its worker, and could not resolve it at boot.
  if (usesMysql) packageJson.dependencies.mysql2 ??= '^3.15.0';
  else delete packageJson.dependencies?.mysql2;
  delete packageJson.dependencies?.['@supabase/supabase-js'];
  await writeFile(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);

  const lockfilePath = path.join(outputRoot, 'pnpm-lock.yaml');
  try {
    const lockfile = await readFile(lockfilePath, 'utf8');
    const synchronizedLockfile = removeImporterDependency(
      usesMysql ? lockfile : removeImporterDependency(lockfile, 'mysql2'),
      "'@supabase/supabase-js'",
    );
    if (synchronizedLockfile !== lockfile) {
      await writeFile(lockfilePath, synchronizedLockfile);
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  const gitignorePath = path.join(outputRoot, '.gitignore');
  const gitignore = await readFile(gitignorePath, 'utf8');
  if (!gitignore.split(/\r?\n/u).includes('.data/')) {
    await writeFile(gitignorePath, `${gitignore.trimEnd()}\n.data/\n`);
  }

  const manifest = {
    schemaVersion: 1,
    provider: target.provider,
    runtimeAuthority: target.runtimeAuthority,
    contractDigest: plan.contractDigest,
    installed: true,
    localOnly: target.localOnly === true,
    intentSource: target.intentSource,
    intentPromptDigest: target.intentPromptDigest,
    platformDatabaseReady: false,
    modelFacingBytes: 0,
    // A MySQL build cannot start from nothing the way the SQLite one can: the database is
    // somebody else's, it has to be named, and its schema has to be created before the first
    // request. The manifest says both, so the delivery note and `nocode verify` can read the
    // requirement off the artefact instead of a human remembering it.
    ...(usesMysql
      ? {
          dialect: 'mysql',
          driver: 'mysql2',
          provisioningRequired: true,
          provisioningCommand: 'npm run db:push',
          requiredEnvironment: {
            oneOf: [
              ['DATABASE_URL'],
              ['MYSQL_HOST', 'MYSQL_USER', 'MYSQL_PASSWORD', 'MYSQL_DATABASE'],
            ],
            optional: ['MYSQL_PORT'],
            select: { DATABASE_PROVIDER: 'mysql' },
          },
        }
      : {}),
  };
  await mkdir(path.join(outputRoot, '.manus'), { recursive: true });
  await writeFile(
    path.join(outputRoot, '.manus/provider-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return manifest;
}
