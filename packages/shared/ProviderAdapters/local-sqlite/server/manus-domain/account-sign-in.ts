// 产品自己创建的账号,也能从那扇门进来。
//
// `evalAccess` 是编译期写死的一张表 —— 交付说明里印给评审照着输的那几行。产品只有一组固定
// 角色时它够用;一旦产品**自己会创建账号**,它就接不住了。一份私教 SaaS 的验收评审把这条读成
// 了 blocker,证据是一条完整的、每一步都成功的流程:「创建评测客户 0901 后列表由 12 增至 13,
// 刷新可读回邮箱和初始密码;随后 /login 显示"这个登录标识和口令不匹配任何评测账号"」。
// 教练建的账号在库里,门只认那张纸,两者之间一根线都没有。
//
// 补的就是那根线。契约已经有了它需要的另一半:`role.subject.entity` —— 「这个角色**就是**某个
// 实体的一条记录」,`actor-subject.ts` 早就在用它把客户角色解析到客户自己那一行。这里做的是让
// 门也读同一条声明:标识和口令对上了那条记录,进来的身份就是那条记录。
//
// 新口令以带随机盐的 scrypt 哈希存储；初始口令只在创建回执中返回一次。旧版明文记录在首次
// 成功登录时迁移。subject.roleField 显式区分共用账号表的角色；protectLastActive 保护关键角色。
//
// 比对本身仍然只发生在服务端:`projectContract` 是白名单,口令字段的值和这个文件都不到浏览器。

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { DomainActor, DomainEntity, DomainPlan, StoredDomainRecord, DomainField } from './types';
import { sameTenant } from './actor-subject.ts';

/**
 * 一个角色和它「就是」的那个实体。
 *
 * 读的是 `plan.policies[].definition.subject.entity` —— `subjectEntityOf` 读的同一个键,只是
 * 这里要的是全部而不是某一个角色的。
 */
type AccountBinding = {
  role: string; entity: string; roleField?: string; tenantField?: string;
  activeWhen?: { field: string; values: unknown[] };
};
function accountRoles(plan: DomainPlan): AccountBinding[] {
  return plan.policies
    .filter(policy => policy.kind === 'role')
    .flatMap(policy => {
      const subject = (policy.definition as Record<string, unknown> | undefined)?.subject;
      const entity = subject && typeof subject === 'object'
        ? (subject as Record<string, unknown>).entity
        : null;
      return typeof entity === 'string' && entity
        ? [{ ...(subject as Omit<AccountBinding, 'role'>), role: policy.id, entity }]
        : [];
    });
}

/** A declared role column, shared by every role represented by this account table. */
function accountRoleField(plan: DomainPlan, entityName: string): string | undefined {
  const subjects = plan.policies.filter(policy => policy.kind === 'role')
    .map(policy => policy.definition?.subject as { entity?: unknown; roleField?: unknown } | undefined)
    .filter(subject => subject?.entity === entityName);
  const field = subjects[0]?.roleField;
  return typeof field === 'string' && field.length > 0
    && subjects.every(subject => subject?.roleField === field) ? field : undefined;
}

export function accountTenantOf(
  plan: DomainPlan, entityName: string, record: Record<string, unknown>,
): string | undefined {
  const bindings = accountRoles(plan).filter(binding => binding.entity === entityName);
  const field = bindings[0]?.tenantField;
  if (!field || bindings.some(binding => binding.tenantField !== field)) return undefined;
  const value = record[field];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function bindingRoleMatches(plan: DomainPlan, binding: AccountBinding, record: Record<string, unknown>): boolean {
  const siblings = accountRoles(plan).filter(item => item.entity === binding.entity);
  if (!siblings.some(item => item.roleField !== undefined)) return true;
  const field = accountRoleField(plan, binding.entity);
  return Boolean(field && record[field] === binding.role);
}

function bindingActive(binding: AccountBinding, entity: DomainEntity, record: StoredDomainRecord): boolean {
  if (!accountRecordActive(entity, record)) return false;
  const when = binding.activeWhen;
  if (when !== undefined && (!when || typeof when.field !== 'string'
    || !Array.isArray(when.values) || !when.values.includes(record[when.field]))) return false;
  if (binding.tenantField !== undefined
    && (typeof record[binding.tenantField] !== 'string' || !String(record[binding.tenantField]).trim())) return false;
  return true;
}

export function manageableAccountRoleOptions(
  plan: DomainPlan, entityName: string, actor: DomainActor,
): Record<string, string[]> {
  const role = plan.policies.find(policy => policy.kind === 'role' && policy.id === actor.role)?.definition;
  if (role?.access === '*') return {};
  const grants = role?.entities as Record<string, { manageRoles?: unknown; scope?: unknown }> | undefined;
  const declared = grants?.[entityName]?.manageRoles;
  if (declared === undefined) return {};
  const field = accountRoleField(plan, entityName);
  return field ? { [field]: Array.isArray(declared)
    ? declared.filter((value): value is string => typeof value === 'string') : [] } : {};
}

/** Narrows account writes only. An entity permission never implies authority to assign every role. */
export function accountManagementProblem(
  plan: DomainPlan,
  entityName: string,
  input: Record<string, unknown>,
  current: Record<string, unknown> | undefined,
  actor: DomainActor,
): string | undefined {
  const role = plan.policies.find(policy => policy.kind === 'role' && policy.id === actor.role)?.definition;
  if (role?.access === '*') return undefined;
  const grants = role?.entities as Record<string, { manageRoles?: unknown; scope?: unknown }> | undefined;
  const declared = grants?.[entityName]?.manageRoles;
  if (declared === undefined) return undefined;
  const field = accountRoleField(plan, entityName);
  if (!field || !Array.isArray(declared)) return 'Account management policy is invalid';
  const allowed = declared.filter((value): value is string => typeof value === 'string');
  const next = { ...current, ...input };
  // Check the old row too: resetting an administrator's password or first downgrading
  // their role is still management of an administrator account.
  if ((current && !allowed.includes(String(current[field] ?? '')))
    || !allowed.includes(String(next[field] ?? ''))) {
    return `Role ${actor.role} may not manage this account role`;
  }
  if (grants?.[entityName]?.scope === 'tenant') {
    const bindings = accountRoles(plan).filter(item => item.entity === entityName);
    const tenantField = bindings[0]?.tenantField;
    if (!actor.tenantId || !tenantField || bindings.some(item => item.tenantField !== tenantField)
      || (current && !sameTenant(current[tenantField], actor.tenantId)) || !sameTenant(next[tenantField], actor.tenantId)) {
      return 'Role may only manage accounts in its own tenant';
    }
  }
  return undefined;
}

export function accountSubjectEntityNames(plan: DomainPlan): Set<string> {
  return new Set(accountRoles(plan).map(entry => entry.entity));
}

/** Protect explicitly declared critical roles across edits, transitions and deletion. */
export function accountMutationRefusal(
  plan: DomainPlan,
  entity: DomainEntity,
  current: StoredDomainRecord,
  next: Record<string, unknown> | null,
  actor: DomainActor,
  rowsOf: (entityName: string) => StoredDomainRecord[],
): string | null {
  for (const policy of plan.policies.filter(policy => policy.kind === 'role')) {
    const subject = (policy.definition as { subject?: {
      entity?: string; roleField?: string; protectLastActive?: boolean;
      tenantField?: string; activeWhen?: AccountBinding['activeWhen'];
    } })?.subject;
    if (subject?.entity !== entity.name || !subject.roleField || !subject.protectLastActive) continue;
    const binding: AccountBinding = { ...subject, entity: entity.name, role: policy.id };
    const holdsRole = (row: Record<string, unknown>) =>
      bindingRoleMatches(plan, binding, row) && bindingActive(binding, entity, row as StoredDomainRecord)
      && (!binding.tenantField || row[binding.tenantField] === current[binding.tenantField]);
    if (!holdsRole(current) || (next && holdsRole(next))) continue;
    const self = actor.subjectId === String(current.id)
      && (!actor.subjectEntity || actor.subjectEntity === entity.name);
    if (self && next) return '不能停用或降级自己的受保护管理员账号';
    if (!rowsOf(entity.name).some(row => String(row.id) !== String(current.id) && holdsRole(row))) {
      return '必须保留至少一个启用的受保护管理员账号';
    }
  }
  return null;
}

const INACTIVE_ACCOUNT_STATES = new Set([
  'inactive', 'disabled', 'deactivated', 'suspended', 'locked', 'deleted', 'archived',
  '停用', '已停用', '禁用', '已禁用', '注销', '已注销', '离职', '已离职', '锁定', '已锁定',
  '不活跃', '非活跃', '不活躍', '非活躍', '未激活', '未啟用',
]);

/** 一条账号记录现在还能不能代表身份。没有状态声明的旧契约保持原行为。 */
function activeBooleanFieldOf(entity: DomainEntity): DomainField | undefined {
  return entity.fields.find(field => {
    const name = `${field.name} ${field.label}`.toLocaleLowerCase('en');
    return /(?:^|\s)(?:active|enabled)(?:\s|$)|启用|有效/u.test(name)
      && (field.sourceType === 'boolean' || field.logicalType === 'boolean');
  });
}

export function accountRecordActive(
  entity: DomainEntity,
  record: StoredDomainRecord,
): boolean {
  const activeBoolean = activeBooleanFieldOf(entity);
  if (activeBoolean && record[activeBoolean.name] === false) return false;
  const stateField = entity.stateField;
  if (!stateField) return true;
  const state = String(record[stateField] ?? '').trim().toLocaleLowerCase('en');
  return !INACTIVE_ACCOUNT_STATES.has(state);
}

/**
 * The columns a ticket was issued on: role, active state, tenant, identity, login
 * identifier and passcode. A change to any of these retires the row's tickets; a change to
 * anything else (department, a note, last activity) is not a credential event.
 */
export function accountSensitiveFields(plan: DomainPlan, entity: DomainEntity): Set<string> {
  const names = new Set<string>();
  for (const binding of accountRoles(plan).filter(entry => entry.entity === entity.name)) {
    if (binding.roleField) names.add(binding.roleField);
    if (binding.activeWhen?.field) names.add(binding.activeWhen.field);
    if (binding.tenantField) names.add(binding.tenantField);
  }
  if (entity.stateField) names.add(entity.stateField);
  // The login identifier only when it is one (an email / phone typed column). The
  // `primaryField` fallback `identifierFieldOf` uses is the row's *name*: a ticket is bound
  // by row id, and renaming a person is not a credential event -- the smoke pass renames
  // the first row of every list, and that row is the administrator's own.
  for (const type of ['email', 'phone']) {
    const column = entity.fields.find(field => field.sourceType === type || field.logicalType === type)?.name;
    if (column) names.add(column);
  }
  const passcode = passcodeFieldOf(entity);
  if (passcode) names.add(passcode);
  for (const field of entity.fields) {
    const name = `${field.name} ${field.label}`.toLocaleLowerCase('en');
    if (/(?:^|\s)(?:active|enabled)(?:\s|$)|启用|有效/u.test(name)
      && (field.sourceType === 'boolean' || field.logicalType === 'boolean')) names.add(field.name);
  }
  return names;
}

/**
 * The subset of `accountSensitiveFields` that only says whether the row is *active*: the
 * binding's `activeWhen` column, the entity's state field and any active/enabled boolean.
 * Role, tenant, identifier and passcode are identity columns and are not in this set.
 */
export function accountActiveStateFields(plan: DomainPlan, entity: DomainEntity): Set<string> {
  const names = new Set<string>();
  for (const binding of accountRoles(plan).filter(entry => entry.entity === entity.name)) {
    if (binding.activeWhen?.field) names.add(binding.activeWhen.field);
  }
  if (entity.stateField) names.add(entity.stateField);
  for (const field of entity.fields) {
    const name = `${field.name} ${field.label}`.toLocaleLowerCase('en');
    if (/(?:^|\s)(?:active|enabled)(?:\s|$)|启用|有效/u.test(name)
      && (field.sourceType === 'boolean' || field.logicalType === 'boolean')) names.add(field.name);
  }
  return names;
}

/**
 * Whether the row was active for every binding issued on it before the write and still is
 * after it. A payer moving 正常 → 待关闭 with both values in `activeWhen` stays signed in;
 * 待关闭 → 已关闭 does not. Measured on a payments platform: requesting a delayed account
 * closure signed the payer out on the spot (401, /sign-in?reason=session-expired).
 */
export function accountRemainsActive(
  plan: DomainPlan,
  entity: DomainEntity,
  before: StoredDomainRecord,
  after: StoredDomainRecord,
): boolean {
  const bindings = accountRoles(plan).filter(entry => entry.entity === entity.name);
  return bindings.length > 0 && bindings.every(binding =>
    bindingActive(binding, entity, before) && bindingActive(binding, entity, after));
}

/** 每次票据解析都回到账号行复核，缓存中的角色不能让已停用账号继续活着。 */
export function accountActorActive(
  plan: DomainPlan,
  actor: DomainActor,
  rowsOf: (entityName: string) => StoredDomainRecord[],
): boolean {
  if (!actor.subjectId) return true;
  const entityName = actor.subjectEntity
    ?? accountRoles(plan).find(entry => entry.role === actor.role)?.entity;
  if (!entityName) return false;
  const entity = plan.entities.find(candidate => candidate.name === entityName);
  if (!entity) return false;
  const record = rowsOf(entityName).find(row => String(row.id) === actor.subjectId);
  const binding = accountRoles(plan).find(entry => entry.role === actor.role && entry.entity === entityName);
  return Boolean(binding && record && bindingRoleMatches(plan, binding, record)
    && bindingActive(binding, entity, record)
    && (!binding.tenantField || sameTenant(record[binding.tenantField], actor.tenantId)));
}

// 「哪个字段是登录标识」。
//
// 邮箱优先,其次手机号,最后退到实体自己的 `primaryField` —— 那是这条记录在产品里被叫做什么
// 的那个字段,也是一张账号表印出来时最可能被当成用户名的那一列。按**类型**找而不是按名字,
// 因为字段名是产品自己的语言(`email` / `邮箱` / `contactMail` 都出现过),而类型是编译器写的。
function identifierFieldOf(entity: DomainEntity): string | null {
  const byType = (type: string) => entity.fields.find(
    field => field.sourceType === type || field.logicalType === type,
  )?.name;
  return byType('email') ?? byType('phone') ?? (entity.primaryField || null);
}

// 「哪个字段是口令」。
//
// 这个只能按名字找:契约没有 `password` 类型,一个初始密码在契约里就是一个 `text`。名单覆盖
// 这套东西见过的几种拼法,匹配的是**片段**而不是整词,因为真实字段名是 `initialPassword`、
// `loginPasscode`、`初始密码` 这种复合词。
//
// 找不到就没有这条路:一个没有口令字段的实体不是账号,而「任何人输对邮箱就能进」比登不进去
// 坏得多。宁可这扇门对这个产品沉默。
const PASSCODE_HINTS = ['password', 'passcode', 'passwd', 'pwd', '密码', '密碼', '口令'];

export function passcodeFieldOf(entity: DomainEntity): string | null {
  const named = entity.fields.find(field => {
    const haystack = `${field.name} ${field.label}`.toLocaleLowerCase('en');
    return PASSCODE_HINTS.some(hint => haystack.includes(hint));
  });
  return named?.name ?? null;
}

const HASH_PREFIX = 'scrypt-v1';

export function hashAccountPasscode(passcode: string): string {
  const salt = randomBytes(16).toString('base64url');
  const digest = scryptSync(passcode, salt, 32).toString('base64url');
  return `${HASH_PREFIX}$${salt}$${digest}`;
}

export function verifyAccountPasscode(stored: unknown, passcode: string): boolean {
  const value = String(stored ?? '');
  const [prefix, salt, encoded, ...extra] = value.split('$');
  if (prefix !== HASH_PREFIX) return value === passcode; // compatibility for existing rows
  if (!salt || !encoded || extra.length > 0) return false;
  try {
    const expected = Buffer.from(encoded, 'base64url');
    const actual = scryptSync(passcode, salt, expected.length);
    return expected.length > 0 && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function protectAccountPasscode(
  plan: DomainPlan,
  entity: DomainEntity,
  input: Record<string, unknown>,
): { data: Record<string, unknown>; initialPasscode?: string } {
  if (!accountSubjectEntityNames(plan).has(entity.name)) return { data: input };
  const field = passcodeFieldOf(entity);
  if (!field || typeof input[field] !== 'string' || !input[field]) return { data: input };
  const raw = String(input[field]);
  if (raw.startsWith(`${HASH_PREFIX}$`)) return { data: input };
  return { data: { ...input, [field]: hashAccountPasscode(raw) }, initialPasscode: raw };
}

/** 这份契约里,有没有一个实体是可以登录的账号。 */
export function accountSignInAvailable(plan: DomainPlan): boolean {
  return accountRoles(plan).some(({ entity: name }) => {
    const entity = plan.entities.find(candidate => candidate.name === name);
    return Boolean(entity && identifierFieldOf(entity) && passcodeFieldOf(entity));
  });
}

// 按类型找不到标识列时,按**值**找。
//
// `identifierFieldOf` 只认 `email` / `phone` 类型,否则退到 `primaryField`。而这套流水线里
// 另一条出厂规则要求把邮箱声明成 `text`:`email` 类型的列会被种子生成器无条件剥空,声明成
// email 就等于交付一列空值。两条规则各自都对,合在一起的后果是:一个把邮箱写成 `text` 的
// 契约,它的评测账号**永远绑不到记录** —— `evaluationAccountActor` 静默退回
// `persona-<role>`,`subjectId` 为空,`actorSubject` 只好去按 `_ownerId` 猜,于是两个角色可能
// 落到同一条记录上。实测:一份招标产品里,普通用户按下「生成报告」,新记录的申请人被记成了
// 管理员 —— 没有任何一道门看得见这件事。
//
// 判据是**值的唯一性**,不是列名:整张表里恰好只有一条记录、在恰好一列上持有这个登录标识,
// 才认。两条记录持有它,或者一条记录的两列都持有它,都返回 null —— 一个猜出来的身份比一个
// 空身份坏得多,这也是 `actor-subject.ts` 明确拒绝「取第一行」的同一条理由。
function identifierBearingRow(
  entity: DomainEntity,
  rows: StoredDomainRecord[],
  holds: (record: StoredDomainRecord, field: string) => boolean,
): StoredDomainRecord | null {
  const columns = entity.fields
    .filter(field => field.sourceType !== 'relation' && field.logicalType !== 'relation')
    .map(field => field.name);
  const matches = rows.filter(record => columns.some(column => holds(record, column)));
  return matches.length === 1 ? matches[0] : null;
}

export type EvaluationAccount = {
  identifier: string;
  role: string;
  /** Explicit test-account binding, kept in the server plan rather than private seed fields. */
  subject?: { entity: string; id: string };
  /**
   * This account's own passcode, where the request publishes one per account rather than
   * one per product. `CredentialStore` stores a hash per identifier already; without these
   * two keys every row simply took the shared one.
   *
   * A request can publish two credentials that are both acceptance criteria — a business
   * one in its own prose and an evaluation one in its access table — and a single shared
   * passcode makes those two mutually exclusive. `passcodeHash` (salted `scrypt-v1`) wins
   * over `passcode`, the same precedence the shared pair has.
   */
  passcode?: string;
  passcodeHash?: string;
  /**
   * This account's own PIN hash (salted `scrypt-v1`), where the door takes a second factor.
   * The shared `evalAccess.pinHash` gave every account the same PIN, so an audit trail could
   * not tell its rows apart (U31); `derive` writes one of these per account from
   * `evalAccess.pin: "per-account"`. Absent, the row falls back to the shared hash.
   */
  pinHash?: string;
};

/** A published evaluation login still observes its persisted account's lifecycle. */
export function evaluationAccountActor(
  plan: DomainPlan,
  account: EvaluationAccount,
  rowsOf: (entityName: string) => StoredDomainRecord[],
): DomainActor | null {
  const binding = accountRoles(plan).find(entry => entry.role === account.role);
  if (account.subject !== undefined) {
    const subject = account.subject;
    if (!subject || !binding || subject.entity !== binding.entity || !subject.id) return null;
    const entity = plan.entities.find(candidate => candidate.name === subject.entity);
    // `subject.id` 是行 id,也可以是这条记录的标识串(实体 `primaryField` 的值)。
    //
    // 载荷作者在 derive 时手里只有种子里的名字(「Maria Schneider」),没有行 id —— 行 id 是
    // 播种时才生成的。只认行 id 的结果是:这条绑定编译得过、每道静态门都绿,登录时 401
    // 「That account is not available」,而错误信息里没有一个字说 id 形状不对。关系列早就两种
    // 引用都认(`user.subjectId` 对表单存的 id 与播种写的标识串都成立),账号绑定也该一样。
    // 标识串只在**唯一**命中时算数:两位同名患者不能靠名字决定登录成谁。
    const rows = rowsOf(subject.entity);
    const byId = rows.filter(row => String(row.id) === subject.id);
    const byIdentity = byId.length === 0 && entity?.primaryField
      ? rows.filter(row => String(row[entity.primaryField] ?? '').trim() === subject.id.trim())
      : [];
    const matches = byId.length > 0 ? byId : byIdentity;
    const row = matches.length === 1 ? matches[0] : null;
    if (!entity || !row || !bindingRoleMatches(plan, binding, row)
      || !bindingActive(binding, entity, row)) return null;
    return { id: `account:${subject.entity}:${row.id}`, role: account.role,
      subjectId: String(row.id), subjectEntity: subject.entity,
      ...(binding.tenantField ? { tenantId: String(row[binding.tenantField]) }
        : typeof row._tenantId === 'string' && row._tenantId ? { tenantId: row._tenantId } : {}),
    };
  }
  if (binding) {
    const entity = plan.entities.find(candidate => candidate.name === binding.entity);
    const field = entity && identifierFieldOf(entity);
    const wanted = account.identifier.trim().toLocaleLowerCase('en');
    const holds = (record: StoredDomainRecord, name: string) =>
      String(record[name] ?? '').trim().toLocaleLowerCase('en') === wanted;
    const row = (field ? rowsOf(binding.entity).find(record => holds(record, field)) : null)
      ?? (entity ? identifierBearingRow(entity, rowsOf(binding.entity), holds) : null);
    if (row && entity) {
      if (!bindingRoleMatches(plan, binding, row) || !bindingActive(binding, entity, row)) return null;
      return { id: `account:${binding.entity}:${row.id}`, role: account.role,
        subjectId: String(row.id), subjectEntity: binding.entity,
        ...(binding.tenantField ? { tenantId: String(row[binding.tenantField]) }
          : typeof row._tenantId === 'string' && row._tenantId ? { tenantId: row._tenantId } : {}),
      };
    }
  }
  return { id: `persona-${account.role}`, role: account.role };
}

/**
 * 拿标识和口令换一个身份,从产品自己的记录里。
 *
 * `null` 表示没对上 —— 调用方按「不匹配」处理,而且只说一句,不区分「标识不存在」和「口令不对」。
 *
 * 身份的三件事:
 *  - `id` 是从记录派生的稳定串,只属于这一条记录。**不是** `_ownerId`:那是创建者(教练),
 *    用它当身份等于让客户以教练的身份进来。
 *  - `subjectId` 让 `actorSubject` 直接定位到这条记录,而不必靠 `_ownerId` 匹配 —— 教练建的
 *    记录归属在教练名下,而登录进来的是记录本人,这两件事本来就不该用同一个键回答。
 *  - `tenantId` 跟着记录走,否则 `record.<字段> == user.tenantId` 这类授权对每一行都为假,
 *    人进来了却什么都看不见。
 */
export function resolveAccountSignIn(
  plan: DomainPlan,
  identifier: string,
  passcode: string,
  rowsOf: (entityName: string) => StoredDomainRecord[],
  migrateLegacy?: (migration: {
    entity: string; id: string; field: string; previous: string; encoded: string;
  }) => void,
): DomainActor | null {
  const wanted = identifier.trim().toLocaleLowerCase('en');
  if (!wanted || !passcode) return null;
  for (const binding of accountRoles(plan)) {
    const { role, entity: entityName } = binding;
    const entity = plan.entities.find(candidate => candidate.name === entityName);
    if (!entity) continue;
    const identifierField = identifierFieldOf(entity);
    const passcodeField = passcodeFieldOf(entity);
    if (!identifierField || !passcodeField) continue;
    for (const record of rowsOf(entityName)) {
      const stored = String(record[identifierField] ?? '').trim().toLocaleLowerCase('en');
      if (!stored || stored !== wanted) continue;
      // One account table may represent several roles. The stored discriminator is
      // authoritative; declaration order must never grant an administrator role.
      if (!bindingRoleMatches(plan, binding, record)) continue;
      if (!bindingActive(binding, entity, record)) return null;
      // 口令按原样比,不 trim:一个以空格结尾的口令是一个不同的口令,而标识不是。
      if (!verifyAccountPasscode(record[passcodeField], passcode)) return null;
      const previous = String(record[passcodeField] ?? '');
      if (!previous.startsWith(`${HASH_PREFIX}$`)) {
        migrateLegacy?.({
          entity: entityName,
          id: String(record.id),
          field: passcodeField,
          previous,
          encoded: hashAccountPasscode(passcode),
        });
      }
      return {
        id: `account:${entityName}:${record.id}`,
        role,
        subjectId: String(record.id),
        subjectEntity: entityName,
        ...(binding.tenantField
          ? { tenantId: String(record[binding.tenantField]) }
          : typeof record._tenantId === 'string' && record._tenantId
          ? { tenantId: record._tenantId }
          : {}),
      };
    }
  }
  return null;
}
