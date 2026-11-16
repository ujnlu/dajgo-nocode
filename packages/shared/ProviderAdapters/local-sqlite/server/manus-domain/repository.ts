import { batchLimitFor, refuse } from './upload-values';
import type { DomainField } from './types';
import { directReferenceTarget, inheritedReferenceAllowed } from './reference-from';
import { enqueueThresholdReminders, sweepSoonFor } from './outbox-sweep';
import { assertRecordQuota } from './quota';
import { lookupRecords, normalizeLookupData } from './record-lookup';
import { relationWriteProblem } from './relation-write';
import { aggregateChildren, assertAggregateTotals, assertAggregateVersions } from './aggregate-create';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual, types as utilTypes } from 'node:util';
import { applyCreatePolicyValues, executeDeclaredQuery, showWhenRefusal } from './contract-runtime';
import { closedStatesOf } from './closed-record';
import { missingChildren, requirementApplies, requirementsOf } from './required-children';
import {
  actorSubject,
  actorBoundRelationFields,
  actorOwnSubjectValues,
  applyActorSubjectRelations,
  declaredScopeFields,
  demoTenantIdentity,
  inheritedScopeOf,
  requiredHostReferences,
  relationTargetOf,
  roleEntityGrant,
  scopedGrantAllows,
  scopedPermissionValue,
  stripActorSubjectRelations,
  stripForeignCreateFields,
} from './actor-subject';
// Re-exported, not redefined: both rules live beside `rowScoped` in `actor-subject.ts`
// now, because the half of the pair that hands a persona its rows and the half that
// decides whether it may read them have to be one rule, and only that file can be
// imported by a check outside the app.
export { recordPermissionExpressionMatches, roleEntityGrant, scopedPermissionValue } from './actor-subject';
import { domainDatabase } from './database';
import { recordInsert, executeInsertEffect } from './database-effect';
import {
  accountActorActive, accountMutationRefusal, accountSubjectEntityNames, passcodeFieldOf, protectAccountPasscode,
  accountManagementProblem, manageableAccountRoleOptions, accountTenantOf, accountSensitiveFields,
  accountActiveStateFields, accountRemainsActive } from './account-sign-in';
import { revokeEvalSessionsForSubject } from './eval-session';
// The product's own rules, in the one file here the compiler never rewrites.
import { businessRules, type BusinessRuleContext } from './business-rules';
import { mutationAuthorized, type MutationAuthorizationRules } from './mutation-authorization';
import { DomainRepositoryError } from './error';
import { storeUploadValues } from './file-storage';
import { actionPermissionsFor } from './action-permissions';
import { transitionAllowedRoles } from './state-move-authority';
import { resolveActionStateMachine } from './state-machine-resolution';
import {
  actionStateMovesAllowed, actionStateMovesReachable, actionStateTargets, unreachableStateEdit,
} from './state-move-authority';
import { distinctSlug, resolveWorkflowValue, slugStampedFields } from './workflow-values';
import {
  actionApprovalGates, approvalGateRefusal, approvalNamesRole, approvalPolicyFor, approvalRoleRefusal,
  approvalRefusal, approvalSubjectRefusal, gateStepPolicy, gateThreshold,
  type ApprovalPolicy,
} from './approval-policy';
import { closedBy } from './closed-record';
import { conditionRefusal } from './transition-condition';
import { enqueueOutbox, resolveAdapter, setWorkflowDeliveryValidator, type IntegrationDeclaration } from './integrations';
import { bindWorkflowRecord, workflowRequirementRefusal, type WorkflowBindingContext } from './workflow-bindings';
import { fillTemplate } from './reminders';
import { rollupValuesFor, rollupsOf, lookupValuesFor, lookupsOf } from './rollup-fields';
import { formattedAutonumber, partitionedFormat, type AutonumberFormat } from './autonumber-format';
import { relatedInvariantProblem, relationEntityOf } from './related-invariants';
import { evaluateFormula, formulaValuesFor, withPinnedNow } from './formula-fields';
import { publicAppUrl, valueTemplateFields } from './value-template-fields';
import { assertFieldValues, useStateMachines } from './field-values';
import { runIdempotentAction } from './action-idempotency';
import { assertOrdinaryStateWrite, requireSensitivePassword, sensitivePrincipal, type SensitiveOperation } from './sensitive-operation';
import { decodeActivityCursor, encodeActivityCursor } from './activity-feed';
import {
  freezeConstraintsOf, freezeProblem, overlapConflict, overlapConstraintsOf,
  parentStateProblem, parentStateRequirementsOf,
  childRequirementsOf, emptyRollupProblem,
  recordInvariantProblem, recordInvariantsOf, totalConflict, totalConstraintsOf,
  uniqueConflict, uniqueConstraintsOf,
} from './record-invariants';
import { domainPlan } from './plan';
import type {
  DomainActionResult,
  DomainActor,
  DomainEntity,
  DomainPlan,
  DomainRecord,
  DomainTransition,
  StoredDomainRecord,
} from './types';

type Permission = 'read' | 'create' | 'update' | 'delete';

// The sensitive operation the command currently being walked runs under, so a `set_state`
// step reaches the same re-authentication the action's own status change does without
// every door repeating the argument. Set by `runAction` around its walk and restored
// afterwards; `undefined` outside one, which is the same "no operation" every other caller
// already meant.
let currentSensitiveOperation: SensitiveOperation | undefined;

// Rules may derive candidate values, but their identity and previous-record context
// are evidence, not mutable working state. Deep clones also detach nested JSON values
// so changing a candidate cannot poison the old snapshot used by authorization/guards.
function ruleSnapshot<T>(value: T): T {
  const freeze = (item: unknown): void => {
    if (!item || typeof item !== 'object' || Object.isFrozen(item)) return;
    for (const nested of Object.values(item)) freeze(nested);
    Object.freeze(item);
  };
  const snapshot = structuredClone(value);
  freeze(snapshot);
  return snapshot;
}

function writeRuleContext(entity: string, actor: DomainActor, record: StoredDomainRecord) {
  return { entity, actor: Object.freeze(actor), record: ruleSnapshot(record) };
}

function revokeChangedAccountSessions(entity: DomainEntity, record: StoredDomainRecord, before?: StoredDomainRecord): void {
  if (!accountSubjectEntityNames(domainPlan).has(entity.name)) return;
  // A ticket holds the role resolved when it was issued. Password, identifier, role and
  // active-state changes must therefore all retire old tickets; checking only `active`
  // left a password-reset account logged in on every browser that already held one.
  //
  // And only those. Revoking on *every* write to the row logged an administrator out of
  // every browser the moment they edited their own department or a note -- the smoke
  // pass on an ERP hit it on its first update, and the page's own read came back 401
  // while the save had gone through. Where the edit had renamed the row, an evaluation
  // account bound by that name could not sign back in at all. With the previous row in
  // hand, compare the credential columns (`accountSensitiveFields`) and leave the ticket
  // alone when none of them moved; without it (an action's version mismatch) revoke as before.
  if (before) {
    const sensitive = accountSensitiveFields(domainPlan, entity);
    const changedNames = [...sensitive].filter(name => !isDeepStrictEqual(before[name] ?? null, record[name] ?? null));
    if (changedNames.length === 0) return;
    // A state move that keeps the account active for every binding it holds -- 正常 → 待关闭
    // with both in `activeWhen` -- is not a credential event either: the payer who asked for a
    // delayed closure stays signed in. Identity columns (role, tenant, identifier, passcode)
    // still retire the ticket on any change.
    const activeState = accountActiveStateFields(domainPlan, entity);
    if (changedNames.every(name => activeState.has(name)) && accountRemainsActive(domainPlan, entity, before, record)) return;
  }
  revokeEvalSessionsForSubject(entity.name, String(record.id));
}

// The substitutions live in `workflow-values.ts`, which imports nothing but its own types
// and so can be exercised by a test runner. This is the adapter: same three arguments every
// caller here already passes, plus the instant, which a transition's side effects share
// across their fields and a step takes fresh.
function workflowValue(
  value: unknown,
  actor: DomainActor,
  record: Record<string, unknown>,
  now = Date.now(),
) {
  return resolveWorkflowValue(value, { actor, record, now, app: { publicUrl: publicAppUrl() } });
}

function transitionValue(
  value: unknown,
  actor: DomainActor,
  record: Record<string, unknown>,
  now: number,
) {
  return workflowValue(value, actor, record, now);
}

export function transitionSideEffectValues(
  transition: DomainTransition,
  actor: DomainActor,
  record: Record<string, unknown>,
  now = Date.now(),
) {
  const result: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(transition.sideEffects ?? {})) {
    result[field] = transitionValue(value, actor, record, now);
  }
  for (const item of transition.postFunctions ?? []) {
    if (!item || typeof item !== 'object') continue;
    const operation = item as Record<string, unknown>;
    const config = operation.config;
    if (operation.type !== 'set_field' || !config || typeof config !== 'object') continue;
    const values = config as Record<string, unknown>;
    if (typeof values.field !== 'string' || !values.field) continue;
    result[values.field] = transitionValue(values.value, actor, record, now);
  }
  return result;
}

export function applyCreateWorkflowValues(
  workflows: DomainPlan['workflows'],
  entityName: string,
  input: Record<string, unknown>,
  actor: DomainActor,
  // The column an unqualified `set_state` names. Passed in rather than resolved from a
  // plan so this stays a pure function of its arguments; `prepareCreateData` hands it the
  // entity's own declaration, which is the same first reading `resolveActionStateMachine`
  // makes.
  stateField?: string,
  // The id the row is about to be stored under.
  //
  // `$record.id` is the ordinary way a pack writes "derive this from the record itself",
  // and on creation it resolved against the *input*, which has no id yet: `workflowValue`
  // returned `?? null` and the assignment wrote null over whatever the operator had
  // typed. Measured on a delivered digital memorial whose pack generates
  // `slug` and `qrCodeUrl` that way -- `prepareCreateData` returned `slug: null` for an
  // input carrying `slug: 'joao'`, so every memorial created through the product had no
  // link identifier at all, the form's slug box discarded what was typed into it, and the
  // per-memorial URL the request asked for could never resolve. The acceptance review saw
  // the surface of it (「新增逝者表单允许手工填写 Slug…未体现自动生成」) rather than the
  // null underneath.
  //
  // `create` now picks the id before it prepares the data and passes it here, which is
  // the only thing that makes `$record.id` answerable at the moment it is asked.
  recordId?: string,
  bindStep?: (record: Record<string, unknown>, step: Record<string, unknown>) => Record<string, unknown>,
) {
  const result = { ...input };
  // Read by `workflowValue` for `$record.*`, and never written to the row: the caller
  // reduces to declared fields afterwards, and `id` is a column rather than a field.
  const withPendingId = (values: Record<string, unknown>) =>
    (recordId === undefined ? values : { ...values, id: recordId });
  for (const workflow of workflows) {
    const definition = workflow.definition;
    const trigger = workflow.trigger;
    if (definition.enabled === false || !trigger || typeof trigger !== 'object') continue;
    const triggerRecord = trigger as Record<string, unknown>;
    if (triggerRecord.type !== 'record_created' || triggerRecord.entity !== entityName) continue;
    for (const step of workflow.steps) {
      // A `set_state` on creation is an initial value, not a transition: there is no
      // record yet and so no edge to check, and `normalizeData` still holds it to the
      // field's declared options. Honoured here because the payload contract puts
      // `set_state` in the same `steps` list whatever the trigger, so a domain that opens
      // its lifecycle with one had that step silently dropped and every record arrived in
      // whichever state the field's `default` named.
      if (step.type === 'set_state' && typeof step.to === 'string') {
        const field = typeof step.field === 'string' && step.field ? step.field : stateField;
        if (field) result[field] = step.to;
        continue;
      }
      if (step.type !== 'update_record' || !step.values || typeof step.values !== 'object') continue;
      for (const [field, value] of Object.entries(step.values as Record<string, unknown>)) {
        const source = bindStep ? bindStep(withPendingId(result), step) : withPendingId(result);
        result[field] = workflowValue(value, actor, source);
      }
    }
  }
  return result;
}

export function isValidStateTransition(
  transitions: Array<{ from: string[]; to: string }>,
  from: unknown,
  to: string,
) {
  const current = String(from);
  if (current === to) return false;
  return transitions.some(
    transition =>
      transition.to === to &&
      (transition.from.includes('*') || transition.from.includes(current)),
  );
}

function isMissingRequiredValue(value: unknown) {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}

/**
 * 「无条件必填」这一句缺不缺值 —— 一份判据,两条写路径共用。
 *
 * 无条件必填(`!field.nullable`)问的只有一件事:**这一格有没有一个回答**。它不问那个回答是
 * 哪一个。所以每一种值各自的结论是:
 *
 *   `false`      已填。取消勾选是一个回答,不是空。判成缺值的后果不是「拦住了一次坏写」,
 *                而是**「停用某个开关」这个动作永远做不成** —— 唯一能过校验的走法是把值写成
 *                `true`,也就是把数据改坏当成通过校验。
 *   `0`          已填。和 `false` 是同一类错:一个数字必填列的 0(折扣 0、库存 0、余额 0)是
 *                业务上最常要落下的那个数,判成缺值就等于「0 存不进去」。
 *   `''`         真的空。一个字都没打的文本框和没碰过它没有区别;只含空白的串同理。
 *   `null`       真的空。表单显式清空、或者关系选择器解除了指向。
 *   `undefined`  真的空。这一列在这次提交里根本没出现。
 *
 * 条件必填(`requiredWhen`)是**另一条**规则,判据故意不同:它问的是「这个条件成立时这一格
 * 必须为真」,所以那一支把未勾选也算缺 —— 确认没勾就是没确认。两条不能合成一条,合起来会
 * 让上面那个死结回来(见 `required-boolean-false-is-a-value` 那批用例)。
 *
 * 抽成函数并导出,是因为原先只有创建那一路写着它,编辑那一路整段落空 —— 同一句判据被写在
 * 一个 `partial` 分支里面,而编辑永远走 `partial`。两条路径读同一个函数,是这条缺陷不再各自
 * 漂移的唯一办法。
 */
export function unconditionalRequiredValueMissing(
  field: { nullable?: boolean },
  value: unknown,
): boolean {
  if (field.nullable) return false;
  // `false` 和 `0` 不在这张表里,而这正是这个函数存在的理由。
  return value === undefined || value === null
    || (typeof value === 'string' && value.trim() === '');
}

/**
 * 一次编辑把某个必填列**清空**了 —— 那一列的名字,没有就是 `undefined`。
 *
 * 创建那一路问过必填(`normalizeData` 的非 `partial` 分支),编辑那一路一次都没问过:
 * `update` 走的是 `normalizeData(…, true)`,而必填整段写在 `if (!partial)` 里面。于是
 * 一条必填列可以被一次普通编辑写成 `null` 或者空串,写入返回 200,而同一个值在创建时会被
 * 400 拒掉。同一个契约声明,两个动词两种答案。
 *
 * 判的是**合并之后**的行,不是这次送来的那几个字段:一次只改备注的编辑不该因为「必填的
 * 那一列没送来」被拦下 —— 那一列在库里好好地存着。所以缺不缺值这件事,读的是
 * `{ ...stored, ...submitted }`。
 *
 * 而这里正是「`false` 要当已填」真正咬人的地方:一条必填布尔列存着 `true` 的记录,取消勾选
 * 提交上来的是 `false`。如果判据把 `false` 算成缺,这次编辑被 400 拒掉,「停用这个开关」
 * 就永远做不成 —— 判据共用 `unconditionalRequiredValueMissing`,`false` 与 `0` 一路放行。
 *
 * 派生列不问。`formula` / `rollup` / `derived` 三种列库里根本没有值(读的时候才算,见
 * `calculateRollups` 与 `publicRecord`),按「存着的是空」去要求它们,等于要求每一次编辑都
 * 把算出来的值回传上来。
 *
 * 纯函数,行由调用方喂进来 —— 和 `record-invariants.ts` 里那批同一个分工。
 */
export function clearedRequiredField(
  entity: Pick<DomainEntity, 'fields'>,
  stored: Record<string, unknown>,
  submitted: Record<string, unknown>,
): string | undefined {
  const merged = { ...stored, ...submitted };
  for (const field of entity.fields) {
    if (field.nullable) continue;
    // 派生列没有存下来的值可言。
    if (field.derived === true || field.formula !== undefined || field.rollup !== undefined) continue;
    // 这次编辑没碰这一列,就不是这次编辑清空的它。库里本来就空的行不该被一次无关的保存拦住。
    if (!Object.hasOwn(submitted, field.name)) continue;
    if (unconditionalRequiredValueMissing(field, merged[field.name])) return field.name;
  }
  return undefined;
}

export function evaluateTransitionConstraints(
  transition: DomainTransition,
  context: { actor: DomainActor; record: Record<string, unknown> },
): string | undefined {
  if (transition.allowedRoles && !transition.allowedRoles.includes(context.actor.role)) {
    return 'Role is not allowed to execute this transition';
  }
  const missing = transition.requireFields?.find(field =>
    isMissingRequiredValue(context.record[field]),
  );
  if (missing) return `Transition required field is missing: ${missing}`;
  if (transition.guard) {
    if (transition.guard !== 'record.ownerId == user.id') {
      return `Unsupported guard: ${transition.guard}`;
    }
    if (context.record.ownerId !== context.actor.id) return 'Transition guard rejected';
  }
  if (transition.condition) {
    const refusal = conditionRefusal(transition.condition, context.record);
    if (refusal) return refusal;
  }
  return undefined;
}

export function transitionRequiredFieldValues(
  transition: DomainTransition,
  input: Record<string, unknown> = {},
) {
  const requiredFields = new Set(transition.requireFields ?? []);
  return Object.fromEntries(
    Object.entries(input).filter(([field]) => requiredFields.has(field)),
  );
}

// 三张按名字查 plan 的表,记忆化在同一个理由上。
//
// `domainPlan` 是编译期常量,而这三个函数在**每行**的读路径上:`publicRecord` 每行要 2 次
// `entityPlan`(敏感列和受限列各扫一遍字段)、1 + 每条命令 1 次 `machinesFor`、每次权限判定
// 1 次 `roleDefinition`。实测 40 实体 / 60 机器 / 8 角色的 plan,一次 60 行 6 命令的 list 请求
// 光这三处就是 0.43ms,记忆化后 0.03ms —— 而它们的答案一次运行内不会变。
//
// `machinesFor` 那一处还不只是查找:它每次 `filter` 都新分配一个数组,一次请求 420 个,全是
// 立刻就丢的垃圾。共享同一个实例是安全的,三个调用点都只读它(`closedBy` 的形参声明成
// `readonly`,里面只有一个 for-of)。
//
// 普通 Map 而不是 `WeakMap<plan, …>`:这个文件读的是模块级的那一个 `domainPlan`,一个进程里
// 只有一份。共享模块(`state-move-authority`、`state-machine-resolution`)按 plan 分桶,是因为
// 那两个文件收 plan 作参数,测试里每个用例给一份新的。
const ENTITY_PLANS = new Map<string, DomainEntity>();
const ENTITY_MACHINES = new Map<string, DomainPlan['stateMachines']>();
const ROLE_DEFINITIONS = new Map<string, Record<string, unknown> | undefined>();

function entityPlan(name: string): DomainEntity {
  const held = ENTITY_PLANS.get(name);
  if (held) return held;
  const entity = domainPlan.entities.find(item => item.name === name);
  if (!entity) throw new DomainRepositoryError('NOT_FOUND', `Unknown entity: ${name}`);
  ENTITY_PLANS.set(name, entity);
  return entity;
}

function roleDefinition(role: string): Record<string, unknown> | undefined {
  // `has` 而不是 `get() ?? compute()`:「这个角色没有 policy」是一个答案,而后一种写法会让它
  // 每次都重扫一遍 —— 未认证角色恰好就是这一档,而它是每个匿名请求都会走到的那一档。
  if (ROLE_DEFINITIONS.has(role)) return ROLE_DEFINITIONS.get(role);
  const definition = domainPlan.policies
    .find(item => item.kind === 'role' && item.id === role)?.definition;
  ROLE_DEFINITIONS.set(role, definition);
  return definition;
}

// The grant this role holds, `access: "*"` included -- `roleEntityGrant` in
// `actor-subject.ts` rather than a star short-circuit and a `scopedPermissionValue` call
// spelled out here.
//
// The star used to return `true` before any entity policy was read, so a `scope` such a role
// wrote on one of its own entities was compiled into nothing: two `access: "*"` roles over an
// archive declaring per-person ownership read the same rows, `identicalSets: true`, with the
// seed's owner column deliberately split across two accounts. `access: "*"` is unrestricted
// at the *entity* level -- it needs no grant to reach the entity -- and cannot also mean
// unrestricted at the row level for a role that wrote `scope: "own"` in the same breath.
//
// One entry, not a second copy: `row-visibility` calls the same function on the same
// contract, which is the only way the gate and the server can be measuring one rule.
function permissionFor(actor: DomainActor, entity: string, permission: Permission): unknown {
  return roleEntityGrant(roleDefinition(actor.role), entity, permission);
}

// Which fields this role may write on this entity — `true` when the contract narrows
// nothing, which is every role in every pack that does not say otherwise.
//
// The four verbs are per entity, and a role that may update *some* of a record is the shape
// they cannot express. A delivered security console needed exactly it — 保安只能加临时备注,
// 不能改车辆本身 — so the rule went into `business-rules.ts`, which is invisible to the
// contract by design. The consequence was on screen: the shared renderer read `update: true`,
// drew the whole edit form, the operator filled it in, and the server refused. The
// acceptance review filed it as 界面承诺可以修改，提交后却失败，用户会认为系统不稳定.
//
// A promise the product cannot keep is worse than a narrower product, and the fix the
// review itself named is a field projection per role — so the contract carries one now, and
// this is the one place that reads it. `updateFields` on the role's own entity grant, next
// to the verb it narrows.
export function writableFieldsFor(actor: DomainActor, entity: string): true | readonly string[] {
  const role = roleDefinition(actor.role);
  if (role?.access === '*') return true;
  const entities = role?.entities;
  if (!entities || typeof entities !== 'object') return true;
  const entityPolicy = (entities as Record<string, unknown>)[entity];
  if (!entityPolicy || typeof entityPolicy !== 'object') return true;
  const declared = (entityPolicy as Record<string, unknown>).updateFields;
  if (!Array.isArray(declared)) return true;
  // An empty list is a role that may run transitions and commands on a record without
  // editing any field of it by hand — a real shape, and not the same as "no narrowing".
  return declared.filter((name): name is string => typeof name === 'string' && name.length > 0);
}

// Which declared fields may leave the server for this role. Entity-level `read` is still
// checked first by `allowed`; this only narrows a grant and can never create one.
export function readableFieldsFor(actor: DomainActor, entity: string): true | readonly string[] {
  const role = roleDefinition(actor.role);
  if (role?.access === '*') return true;
  const entities = role?.entities;
  if (!entities || typeof entities !== 'object') return true;
  const entityPolicy = (entities as Record<string, unknown>)[entity];
  if (!entityPolicy || typeof entityPolicy !== 'object') return true;
  const declared = (entityPolicy as Record<string, unknown>).readFields;
  if (!Array.isArray(declared)) return true;
  return declared.filter((name): name is string => typeof name === 'string' && name.length > 0);
}

function isScopedPermission(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

// Every machine declared for this entity. `closedBy` needs all of them: finishing any one
// lifecycle closes the record, and an entity may carry more than one.
function machinesFor(entity: string) {
  const held = ENTITY_MACHINES.get(entity);
  if (held) return held;
  const machines = domainPlan.stateMachines.filter(machine => machine.entity === entity);
  ENTITY_MACHINES.set(entity, machines);
  return machines;
}

// 字段域校验也要看得到状态机。
//
// `field-values.ts` 是所有写入路径共用的那道校验,而它读不到 `plan.ts`(反向 import 会把它绑到
// 编译期产物上,连单测都装不起来)。所以在这里把读法交进去一次:一列的合法值是它的 `options`
// 和它的状态机说得出来的那些状态**并起来**。少了后一半,只由受限的边走得到的那个终点会被判成
// 「不是可选项之一」,于是那条边根本走不到自己的授权检查 —— 拒绝的理由本该是授权。
useStateMachines(machinesFor);

/**
 * Whether this actor may do this to this record — role authority first, and then whether
 * the record is still open to being changed at all.
 *
 * The closed check lives here, in the one function both doors go through, rather than at
 * the mutation: `_canUpdate` is computed from this same call, so a record whose lifecycle
 * has ended loses its 编辑 control on the page *and* is refused at the API by one rule.
 * Splitting them is how this file's other comments describe a button that 403s.
 *
 * Only `update`. `read` is unaffected — a finished record is exactly the one people go
 * back to read — and `delete` stays with the roles, because removing a closed record is
 * housekeeping rather than editing it (and because `smoke` deletes a real record and puts
 * it back). Transitions need no rule of their own: a closed state is one no transition
 * leaves, so `rowTransitions` already returns none for it.
 */
/** A child discussion inherits visibility from its referenced parent record. */
function parentScopeAllowed(
  actor: DomainActor,
  entityName: string,
  record: Record<string, unknown>,
  visited = new Set<string>(),
): boolean {
  const grant = (roleDefinition(actor.role)?.entities as Record<string, Record<string, unknown>> | undefined)?.[entityName];
  const via = grant?.parentScope;
  if (via === undefined) return true;
  if (typeof via !== 'string' || visited.size >= 16) return false;
  const field = entityPlan(entityName).fields.find(field => field.name === via);
  const parentEntity = field && relationTargetOf(field);
  const reference = record[via];
  if (!parentEntity || typeof reference !== 'string' || !reference) return false;
  const key = `${entityName}:${String(record.id ?? reference)}`;
  if (visited.has(key)) return false;
  const seen = new Set(visited).add(key);
  const parent = read(parentEntity, reference) ?? readByIdentity(entityPlan(parentEntity), reference);
  return Boolean(parent && allowed(actor, parentEntity, 'read', parent, seen));
}

/**
 * Whether this row sits in a scope this actor is not standing in — the question a grant
 * spelled as a bare `true` never asks.
 *
 * `allowed()` below resolves a row-scoped grant through `scopedGrantAllows`, which is the
 * only place `record._tenantId` is ever compared against `actor.tenantId`. It is reached
 * only when the grant is a *string*: `isScopedPermission` requires one, and the `value ===
 * true` branch short-circuits before it. So an entity whose grant reads `{ read: true,
 * update: true }` is answered without the comparison — by design for an entity nobody
 * scoped, and a hole for one whose rows *are* scoped.
 *
 * That hole is where the child layer fell through, and the stamping fix is what exposed it.
 * A child hanging off a host by a required reference declares no scope column, so its rows
 * used to be stamped `_tenantId: null` and there was nothing to compare even if something
 * had asked. `inheritedScopeOf` fixed the value half (stamping went 70/106 → 88/106,
 * `Payment` 0/12 → 12/12, `SaleItem` 0/6 → 6/6, all 18 inherited values equal to their
 * host). The comparison half stayed missing, and the measurement did not move: a role
 * legitimately holding 23,230 still read 104,390, over-reading 81,160 (77.7%).
 *
 * The write half is worse than the read half and was measured separately. A cross-scope
 * `update` of a *host* row 403s (the host's grant is an expression, so the comparison
 * happens). The same request against a child row returned **200 and the row was actually
 * changed** — 「跨作用域数据篡改」rather than 「信息泄露」. `parentScopeAllowed` above could
 * have caught it, but it opts in on a `parentScope` key the contract has to declare, and
 * this one does not: its third line returns `true` when the key is absent.
 *
 * Stamping is a necessary condition, not a sufficient one. This is the sufficient half.
 *
 * Four boundaries, each load-bearing, and the first two are why this cannot simply drop the
 * `value === true` short-circuit:
 *
 *  - **A scope must exist on both sides to be compared.** Nothing is refused unless the
 *    contract names the dimension (`declaredScopeFields`), the actor stands in a value, and
 *    the row resolves to one. A contract declaring no `tenantField` is answered exactly as
 *    before — which is most of the corpus, and dropping the short-circuit instead would
 *    refuse every row of every entity in all of them.
 *  - **Silence is not refusal.** A row whose scope cannot be resolved (a nullable reference
 *    nobody filled, a host that is gone) stays writable. Reading "unknown" as "not yours"
 *    turns an entity the contract never narrowed into one nobody can write, which is the
 *    failure mode that produces an empty product — and this file's neighbours have three
 *    comments about shipping one.
 *  - **The contract's own answer outranks this.** An entity that declares the dimension
 *    itself, or a grant already written as a scope expression, is resolved by the value it
 *    wrote down; `inheritedScopeOf` refuses to walk for the former, and the latter reaches
 *    `scopedGrantAllows`. `access: "*"` is a contract saying "all of it" and is untouched.
 *  - **No field or entity name is written down here.** The dimension comes from
 *    `declaredScopeFields(policies)` — the contract's `subject.tenantField`, the same single
 *    entry `initialDataAuthority` reads — and the host chain from `inheritedScopeOf`, which
 *    walks the contract's own `relation` / `nullable`. Retyping either vocabulary would make
 *    a third copy of it, drifting in the direction that produced this whole family of
 *    defects.
 *
 * `data` rather than only a stored row, because `create` has no stored row: the scope of a
 * child being inserted is knowable only by following its required references to the host it
 * is being hung off, which is the same walk and the same refusal.
 */
/**
 * A declared scope column\'s value in the one spelling both sides of the comparison use.
 *
 * A relation holds **two** references and the product uses both: the seeder writes the
 * target row\'s identity (`BTA 伊斯坦布尔·卡德柯伊店`), and every form on the page writes its
 * id (`initial-dealer-1`). `demoTenantIdentity` normalises spelling, not reference, so the
 * same row arrived under two different scopes and the id one matched nobody.
 *
 * What that cost, measured on a four-role dealer console whose scope column is a relation:
 * the identical create was **200 written as the name and 403 written as the id**, same
 * actor, same session, same row. Since the browser only ever sends the id, *every*
 * whole-page create form on that product was a refusal while every API and seed path
 * worked -- and `verify`, `judge --business` and the typecheck were all green, because
 * none of them submits a form. `smoke` saw it and could only say the save reached no
 * handler.
 *
 * Resolved through the same `read` / `readByIdentity` pair `inheritedScopeOf` walks hosts
 * with, so an id and an identity land on one value rather than on two. A column that is
 * not a relation, or a reference that resolves to nothing, is handed back untouched: this
 * normalises a reference, and inventing one is what the unresolvable-stays-writable
 * boundary above exists to refuse.
 */
function scopeReferenceIdentity(
  entityName: string,
  field: string,
  value: unknown,
): unknown {
  if (typeof value !== 'string' || value.trim() === '') return value;
  const spec = (domainPlan.entities as unknown as readonly {
    name: string;
    fields: readonly {
      name?: string; sourceType?: string; relation?: string; relationEntity?: string;
    }[];
  }[]).find(item => item.name === entityName);
  const declaredField = (spec?.fields ?? []).find(item => item?.name === field);
  // 计划里目标实体写在 `relation` 上；`relationEntity` 是 payload 那一侧的拼法。两个都认，
  // 因为读错键的后果是这个助手静默什么都不做,而那正是它要修的那一类缺陷。
  const target = declaredField?.sourceType === 'relation'
    ? (declaredField?.relation ?? declaredField?.relationEntity)
    : null;
  if (typeof target !== 'string' || !target) return value;
  if (!domainPlan.entities.some(item => item.name === target)) return value;
  const plan = entityPlan(target);
  const row = read(target, value) ?? readByIdentity(plan, value);
  const identity = row?.[plan.primaryField];
  if (typeof identity === 'string' && identity.trim() !== '') return identity;
  // 引用指向的那一行找不到 —— 宿主没了,或者身份串在目标表里不唯一。**这不是「另一个作用域」,
  // 是问不出作用域**,而这个文件上面第二条边界写着「沉默不是拒绝」:解析不出来的保持可写。
  //
  // 把原值还回去是错的:一个 id 形状的悬空引用会原样通过 `demoTenantIdentity`,与身份侧的
  // 归一值永不相等,于是它变成一条恒真的拒绝 —— 正是这个助手要修的那种「永真比较」,
  // 只是换了个位置。返回 undefined 让它落到 `inheritedScopeOf`,问不出来就放行。
  return undefined;
}

// 一个身份(primaryField 值)在目标实体里是否只指向一行。身份形态的比较只在这时才安全:两家
// 同名的公司会让「按身份比一次」把别家的行放进来 —— 实测两个都叫 Creditore Test 的租户互相
// 看见对方的付款请求。不唯一就保留原始值,让行 id 形态那一轮去比。
function identityUnique(entityName: string, identity: string): boolean {
  const plan = entityPlan(entityName);
  if (!plan.primaryField) return false;
  let seen = 0;
  for (const row of rowsOf(entityName)) {
    if (String(row[plan.primaryField] ?? '') === identity && (seen += 1) > 1) return false;
  }
  return seen === 1;
}

function relationTargetName(entityName: string, field: string): string | null {
  const spec = (domainPlan.entities as unknown as readonly {
    name: string; fields: readonly { name?: string; sourceType?: string; relation?: string; relationEntity?: string }[];
  }[]).find(item => item.name === entityName);
  const declaredField = (spec?.fields ?? []).find(item => item?.name === field);
  const target = declaredField?.sourceType === 'relation' ? (declaredField?.relation ?? declaredField?.relationEntity) : null;
  return typeof target === 'string' && target && domainPlan.entities.some(item => item.name === target) ? target : null;
}

// 这一行上每个关系列的值,换成它指向的那一行的身份(primaryField 值)。解析不出来或身份不唯一的保留原样。
function scopeIdentityRecord(entityName: string, record: StoredDomainRecord): StoredDomainRecord {
  const spec = (domainPlan.entities as unknown as readonly {
    name: string; fields: readonly { name?: string; sourceType?: string; relation?: string; relationEntity?: string }[];
  }[]).find(item => item.name === entityName);
  if (!spec) return record;
  const out: Record<string, unknown> = { ...record };
  for (const field of spec.fields) {
    if (!field?.name || field.sourceType !== 'relation') continue;
    const value = record[field.name];
    if (typeof value !== 'string' || value.trim() === '') continue;
    const identity = scopeReferenceIdentity(entityName, field.name, value);
    const target = relationTargetName(entityName, field.name);
    if (typeof identity === 'string' && identity.trim() !== '' && target && identityUnique(target, identity)) out[field.name] = identity;
  }
  return out as StoredDomainRecord;
}

// 与 `scopeReferenceIdentity` 相反的方向:一个关系值(id 或身份)换成目标行的 **id**。
function scopeReferenceRowId(entityName: string, field: string, value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const spec = (domainPlan.entities as unknown as readonly {
    name: string; fields: readonly { name?: string; sourceType?: string; relation?: string; relationEntity?: string }[];
  }[]).find(item => item.name === entityName);
  const declaredField = (spec?.fields ?? []).find(item => item?.name === field);
  const target = declaredField?.sourceType === 'relation' ? (declaredField?.relation ?? declaredField?.relationEntity) : null;
  if (typeof target !== 'string' || !target || !domainPlan.entities.some(item => item.name === target)) return undefined;
  const row = read(target, value) ?? readByIdentity(entityPlan(target), value);
  return row ? String(row.id) : undefined;
}

// 这一行上每个关系列的值,换成它指向的那一行的 id。
function scopeRowIdRecord(entityName: string, record: StoredDomainRecord): StoredDomainRecord {
  const spec = (domainPlan.entities as unknown as readonly {
    name: string; fields: readonly { name?: string; sourceType?: string }[];
  }[]).find(item => item.name === entityName);
  if (!spec) return record;
  const out: Record<string, unknown> = { ...record };
  for (const field of spec.fields) {
    if (!field?.name || field.sourceType !== 'relation') continue;
    const id = scopeReferenceRowId(entityName, field.name, record[field.name]);
    if (id) out[field.name] = id;
  }
  return out as StoredDomainRecord;
}

// 这个身份的租户和主体,换成各自那一行的 id。
function scopeRowIdActor(actor: DomainActor): DomainActor {
  const subject = (roleDefinition(actor.role) as { subject?: { entity?: string; tenantField?: string } } | undefined)?.subject;
  const subjectEntity = actor.subjectEntity ?? subject?.entity;
  if (!subjectEntity || !domainPlan.entities.some(item => item.name === subjectEntity)) return actor;
  const next: DomainActor = { ...actor };
  if (typeof actor.tenantId === 'string' && actor.tenantId !== '' && typeof subject?.tenantField === 'string') {
    const id = scopeReferenceRowId(subjectEntity, subject.tenantField, actor.tenantId);
    if (id) next.tenantId = id;
  }
  if (typeof actor.subjectId === 'string' && actor.subjectId !== '') {
    const row = read(subjectEntity, actor.subjectId) ?? readByIdentity(entityPlan(subjectEntity), actor.subjectId);
    if (row) next.subjectId = String(row.id);
  }
  return next;
}

// 这个身份的租户和主体,换成各自那一行的身份 —— 和 `scopeIdentityRecord` 站在同一种拼法上。
function scopeIdentityActor(actor: DomainActor): DomainActor {
  const subject = (roleDefinition(actor.role) as { subject?: { entity?: string; tenantField?: string } } | undefined)?.subject;
  const subjectEntity = actor.subjectEntity ?? subject?.entity;
  if (!subjectEntity || !domainPlan.entities.some(item => item.name === subjectEntity)) return actor;
  const next: DomainActor = { ...actor };
  if (typeof actor.tenantId === 'string' && actor.tenantId !== '' && typeof subject?.tenantField === 'string') {
    const identity = scopeReferenceIdentity(subjectEntity, subject.tenantField, actor.tenantId);
    const target = relationTargetName(subjectEntity, subject.tenantField);
    if (typeof identity === 'string' && identity.trim() !== '' && target && identityUnique(target, identity)) next.tenantId = identity;
  }
  if (typeof actor.subjectId === 'string' && actor.subjectId !== '') {
    const plan = entityPlan(subjectEntity);
    const row = read(subjectEntity, actor.subjectId) ?? readByIdentity(plan, actor.subjectId);
    const identity = row?.[plan.primaryField];
    if (typeof identity === 'string' && identity.trim() !== '' && identityUnique(subjectEntity, identity)) next.subjectId = identity;
  }
  return next;
}

function scopeConflict(
  actor: DomainActor,
  entityName: string,
  record: Record<string, unknown>,
): boolean {
  const actorScope = actor.tenantId;
  // Both sides are needed. An actor standing nowhere has nothing to compare, and a role
  // holding the contract's blanket grant is not what this rule is here to correct.
  if (typeof actorScope !== 'string' || actorScope === '') return false;
  if (roleDefinition(actor.role)?.access === '*') return false;
  const declared = declaredScopeFields(domainPlan.policies);
  if (declared.length === 0) return false;
  // The row's own answer first: the stamp is where the server records it, and the declared
  // column is where the product wrote it.
  //
  // The two are not spelled the same way, and that is the whole of the regression this
  // normalisation closes. Every value on the *storage* side has been through
  // `demoTenantIdentity`: `initialDataAuthority` ends `const tenantId = n(own ?? inherited)`
  // before `manus_records.tenant_id` is written, so the stamp `recordFromRow` hands back is
  // `demo-tenant-…` for any scope value that is not already id-shaped. So has the *identity*
  // side: `personaTenantPlan` is built from `authorityOf(fixture).tenantId`, and that is the
  // value `withDemoTenant` puts on `actor.tenantId`. The **declared column keeps the raw
  // value** — a branch column holds a shop's name, not a hash of it.
  //
  // Comparing those two spellings directly is a comparison that can only ever be unequal,
  // and unequal here means "another scope". Which branch is taken depends on how the row
  // arrived, so one row got two opposite answers within a single request:
  //
  //  - `allowed(actor, entity, 'update', current)` is handed a *stored* row. It carries
  //    `_tenantId`, the first branch is taken, the comparison is normalised on both sides and
  //    correct — this is what stamps `_canUpdate: true`.
  //  - `update`'s own check is handed `data`, which went through `normalizeData` ->
  //    `writableData`, whose first line drops every key the entity does not *declare*.
  //    `_tenantId` is not a declared column, so it is filtered out, the second branch is
  //    taken, and raw is compared against normalised: unequal for every row, including the
  //    actor's own. `_canUpdate: true` followed by 403 on that same row, measured across five
  //    payloads and three version numbers; `verify`'s `mutation-readiness` gate named it too.
  //    `transition` was unaffected because it only ever touches stored rows.
  //
  // Normalising rather than projecting `_tenantId` into the response on purpose:
  // `publicRecord` deliberately strips `_ownerId`/`_tenantId`, and
  // `action-permission-projection.test.mjs` holds it to that. Handing the client its tenant
  // identity so the server can read it back is a new hole opened to close a false refusal —
  // and it would let a client state its own scope. Both sides of the comparison stay the
  // server's to decide, and the function that decides them is the one the seeder and the
  // persona plan already share, not a second copy of the rule.
  const stamped = record._tenantId;
  const own = typeof stamped === 'string' && stamped !== ''
    ? stamped
    : declared.map(field => scopeReferenceIdentity(entityName, field, record[field]))
      .find((value): value is string => typeof value === 'string' && value.trim() !== '');
  const resolved = own ?? inheritedScopeOf({
    identity: scopeReferenceIdentity,
    entities: domainPlan.entities as unknown as readonly { name: string; fields: readonly Record<string, unknown>[] }[],
    entityName,
    data: record,
    policies: domainPlan.policies,
    read: (entity, reference) => read(entity, reference)
      ?? readByIdentity(entityPlan(entity), reference),
  });
  // One normalisation, on the way out, for every branch above: the stamp is already in this
  // spelling and passes through unchanged, and a raw declared column — this row's own or a
  // host's, since `inheritedScopeOf` reads the host's declared column the same raw way — is
  // brought into it. Normalising the branches separately would be two places to keep in step,
  // and this comparison having two spellings on its two sides is the defect being fixed.
  const scope = demoTenantIdentity(resolved);
  // Unresolvable stays writable — see the second boundary above.
  if (typeof scope !== 'string' || scope === '') return false;
  if (scope === demoTenantIdentity(actorScope)) return false;
  // 行那一侧已经换成了目标行的身份(`scopeReferenceIdentity`),身份那一侧却还是登录时从账号
  // 记录里读出来的原始值 —— 账号是从表单建的就是 id,是种子建的就是名字。两种拼法比不到一起,
  // 而比不到一起在这里读作「另一个范围」:同一个业务员,种子账号能建报价,同事从表单建的账号
  // 建不了。身份那一侧也换成目标行的身份再比一次。
  const actorIdentity = scopeIdentityActor(actor).tenantId;
  return scope !== demoTenantIdentity(actorIdentity);
}

/**
 * 能读宿主行的人,就能读挂在它下面的子行。
 *
 * 一条子行(`SaleItem` / `Payment`,由**必填** relation 挂在 `Sale` 上)自己没有作用域列,
 * 它的 `_tenantId` 是建它的人的租户,`_ownerId` 是建它的人。`scopedGrantAllows` 的 `tenant` /
 * `owner` 两支只读这两枚戳:一个无租户的全权角色替业务员补录的三行商品、四笔付款,戳是
 * NULL / 那个管理员,于是业务员打开**自己**那张单,商品 0、付款 0,而单头上的 rollup 已经把
 * 付款合计算出来了 —— 外部评审(2026-09-09,经销商销售台)记成 D0 blocker
 * 「core.personel-detail.children-hidden」。
 *
 * 写路径早就沿宿主链走了(`scopeConflict` 用 `inheritedScopeOf` 拒绝跨作用域的写),读路径
 * 一直没有对应的准入。这一段就是那一半,四条边界,少一条就是新的越权面:
 *
 *  1. 只对 `read`:写仍由 `scopeConflict` 与 `parentScopeAllowed` 把关。
 *  2. 只在本行没有自己的作用域答案时借宿主:租户口径下行自己盖了 `_tenantId`,或实体自己声明了
 *     作用域列,那是它自己的答案,不借(与 `inheritedScopeOf` 「本实体声明了就不走」同一条规则);
 *     归属口径(`owner`)由宿主行答 —— 子行没有自己的归属可言。
 *  3. 必填宿主**全部**可读才算(`every`),与 `inheritedScopeOf` 对两个宿主分歧时拒绝的态度一致。
 *  4. 没有必填宿主的行不是子行,答案不变 —— 否则等于给「谁都不属于」的孤儿行开门。
 *
 * 宿主链的词汇从 `requiredHostReferences` 读,不在这里重打一份:种子路径与创建路径当年正是
 * 因为两份词汇而对同一行给出两个租户。
 */
/**
 * 租户实体自己那一行,对站在这个租户里的人可读。
 *
 * `Dealer` 是作用域本身(`subject.tenantField: "dealer"` 指向它),它的行没有 `dealer` 列,种子
 * 与创建路径都盖不上 `_tenantId`。于是 `Dealer: { read: true, scope: "tenant" }` 对门店经理
 * 一行都不成立:经理看不到自己的门店,新建销售单时经销商那一格是空的禁用框,提交 400
 * `dealer: reference is unavailable`。实测于经销商销售台复现载荷:yonetici sees dealers 0。
 * 表达式拼法(`record.id == user.tenantId`)早由 `scopeRowIdRecord` 那次重试覆盖,裸的
 * `tenant` 一直没有。判据:这一行的 id 或身份,归一后等于演员的租户(两种拼法都比)。
 */
function ownScopeRow(
  actor: DomainActor,
  entityName: string,
  record: StoredDomainRecord,
  grant: string,
): boolean {
  if (!grant.includes('tenant')) return false;
  if (!scopeTargetEntities().has(entityName)) return false;
  return rowIsActorTenant(actor, entityName, record);
}

/** The entities a declared scope field points at — the tenant entity, usually one. */
function scopeTargetEntities(): Set<string> {
  const declared = declaredScopeFields(domainPlan.policies);
  const targets = new Set<string>();
  if (declared.length === 0) return targets;
  for (const entity of domainPlan.entities) {
    for (const field of entity.fields) {
      if (!declared.includes(field.name)) continue;
      const target = relationTargetOf(field as DomainField);
      if (target) targets.add(target);
    }
  }
  return targets;
}

/** Whether this row of the scope entity is the one the actor stands in, in any spelling. */
function rowIsActorTenant(actor: DomainActor, entityName: string, record: Record<string, unknown>): boolean {
  const tenant = actor.tenantId;
  if (typeof tenant !== 'string' || tenant === '') return false;
  const identity = record[entityPlan(entityName).primaryField];
  const spellings = [record.id, identity]
    .filter((value): value is string => typeof value === 'string' && value !== '')
    .map(value => demoTenantIdentity(value));
  const mine = [tenant, scopeIdentityActor(actor).tenantId, scopeRowIdActor(actor).tenantId]
    .filter((value): value is string => typeof value === 'string' && value !== '')
    .map(value => demoTenantIdentity(value));
  return spellings.some(value => mine.includes(value));
}

/** The scope-entity row this actor stands in, or null. Bounded: scope entities are few rows. */
function actorTenantRow(actor: DomainActor): { entity: string; id: string; label: string } | null {
  if (typeof actor.tenantId !== 'string' || actor.tenantId === '') return null;
  for (const entityName of scopeTargetEntities()) {
    const row = rowsOf(entityName).find(candidate => rowIsActorTenant(actor, entityName, candidate));
    if (!row) continue;
    const label = row[entityPlan(entityName).primaryField];
    return { entity: entityName, id: String(row.id), label: typeof label === 'string' && label !== '' ? label : String(row.id) };
  }
  return null;
}

function hostRowsReadable(
  actor: DomainActor,
  entityName: string,
  record: StoredDomainRecord,
  grant: string,
  permission: Permission,
  visited: Set<string>,
): boolean {
  if (permission !== 'read') return false;
  // 租户口径的授权,本行盖了租户戳就是它自己的答案,不借宿主;归属口径(`owner`)问的是
  // 「谁建的」,子行的租户戳答不了它 —— 管理员替业务员补的商品行租户对、归属不对,正是评审那一例。
  if (grant.includes('tenant') && typeof record._tenantId === 'string' && record._tenantId !== '') return false;
  const declared = declaredScopeFields(domainPlan.policies);
  if (entityPlan(entityName).fields.some(field => declared.includes(field.name))) return false;
  const hosts = requiredHostReferences(
    domainPlan.entities as unknown as readonly { name: string; fields: readonly Record<string, unknown>[] }[],
    entityName,
  );
  if (hosts.length === 0 || visited.size >= 16) return false;
  const key = `${entityName}:${String(record.id ?? '')}`;
  if (visited.has(key)) return false;
  const seen = new Set(visited).add(key);
  let walked = 0;
  for (const field of hosts) {
    const host = relationTargetOf(field as DomainField);
    const reference = record[String(field.name)];
    if (!host || typeof reference !== 'string' || reference.trim() === '') continue;
    const row = read(host, reference) ?? readByIdentity(entityPlan(host), reference);
    if (!row) return false;
    if (!allowed(actor, host, 'read', row, seen)) return false;
    walked += 1;
  }
  return walked > 0;
}

function allowed(
  actor: DomainActor,
  entity: string,
  permission: Permission,
  record?: StoredDomainRecord,
  visited = new Set<string>(),
): boolean {
  if (record && !parentScopeAllowed(actor, entity, record, visited)) return false;
  if (permission !== 'read' && record && accountManagementProblem(domainPlan, entity, {}, record, actor)) return false;
  if (permission === 'update' && record && closedBy(machinesFor(entity), record)) return false;
  const value = permissionFor(actor, entity, permission);
  // Asked of every verb through the one function all of them go through — read, update,
  // delete, the read that precedes a transition or a record action, and the bulk writes
  // that loop over it. A copy per call site is how four of them would end up disagreeing.
  if (record && scopeConflict(actor, entity, record)) return false;
  const baseAllowed = value === true || (isScopedPermission(value) && !!record
    && (scopedGrantAllows(value, record, actor)
      // 同一条关系值有两种形状(行 id / 目标的 primaryField),`scopeConflict` 早就两种都认,而
      // 这条按行的授权表达式(`record.cidade == user.tenantId`)一直在比原始字串。实测:经理
      // 从表单建的报价把城市存成 id,业务员的租户是从种子账号读出来的城市**名**,于是这一行
      // 对业务员不存在 —— 种子建的看得见、同事建的看不见,页面上没有任何东西会说出这件事。
      // 原始比较不成立时,两边都换成目标行的身份再比一次;两次都不成立才是真的不在范围里。
      || scopedGrantAllows(value, scopeIdentityRecord(entity, record), scopeIdentityActor(actor))
      // 第三次:两边都换成**行 id**。`record.id == user.tenantId` 是租户实体自己那一行的授权
      // (客户读自己的公司),`record.id` 永远是 id,而种子账号的租户是名字 —— 上面那次身份化
      // 把名字留成名字,仍比不上。实测:客户角色对 12 家公司一行都读不到,`row-visibility`
      // 门报警,建工单时 `account: reference is unavailable`。
      || scopedGrantAllows(value, scopeRowIdRecord(entity, record), scopeRowIdActor(actor))
      // 子行的可见性就是宿主行的可见性 —— 见 `hostRowsReadable`。
      || hostRowsReadable(actor, entity, record, value, permission, visited)
      // 租户实体自己那一行 —— 见 `ownScopeRow`。
      || ownScopeRow(actor, entity, record, value)));
  if (!record || (permission !== 'update' && permission !== 'delete')) return baseAllowed;
  return mutationAuthorized(baseAllowed, businessRules as MutationAuthorizationRules, { entity, operation: permission, actor, record, phase: 'capability' });
}

function assertAccountManagement(
  entity: string, data: Record<string, unknown>, current: Record<string, unknown> | undefined, actor: DomainActor,
): void {
  const problem = accountManagementProblem(domainPlan, entity, data, current, actor);
  if (problem) throw new DomainRepositoryError('FORBIDDEN', problem);
}

function syncAccountTenant(entity: string, id: string, data: Record<string, unknown>): void {
  const tenant = accountTenantOf(domainPlan, entity, data);
  if (tenant !== undefined) {
    domainDatabase.prepare('UPDATE manus_records SET tenant_id = ? WHERE entity = ? AND id = ?')
      .run(tenant, entity, id);
  }
}

function deny(entity: string, permission: Permission): never {
  throw new DomainRepositoryError(
    'FORBIDDEN',
    `Role is not allowed to ${permission} ${entity}`,
  );
}

function potentiallyAllowed(actor: DomainActor, entity: string, permission: Permission) {
  const value = permissionFor(actor, entity, permission);
  return value === true || isScopedPermission(value);
}

export function recordActionAllowed(
  plan: DomainPlan,
  entityName: string,
  actionId: string,
  actor: DomainActor,
  // The record the action would run against. Optional so the existing `actions`-list path
  // keeps its old signature; the transition path below needs it, because a transition's
  // grant can depend on ownership and on this role's read access to this row.
  record?: Record<string, unknown>,
) {
  const role = plan.policies.find(
    item => item.kind === 'role' && item.id === actor.role,
  )?.definition;
  if (role?.access === '*') return true;
  const entities = role?.entities;
  if (!entities || typeof entities !== 'object') return false;
  const entityPolicy = (entities as Record<string, unknown>)[entityName];
  if (!entityPolicy || typeof entityPolicy !== 'object') return false;
  const actions = (entityPolicy as Record<string, unknown>).actions;
  if (actions === true || (Array.isArray(actions) && actions.includes(actionId))) {
    // The action grant, and then the authority for what the action *does*. `applyStateMove`
    // now refuses a state move this role may not drive, so a command whose whole effect is
    // one would be drawn, pressed and 403'd -- the shape this file spends most of its
    // comments closing. Deciding it here keeps the control and the refusal on one rule.
    return actionStateMovesAllowed(
      plan,
      entityName,
      actionId,
      actor,
      record ?? {},
      field => resolveActionStateMachine(plan, entityName, field),
      (transition, from) => recordTransitionAllowed(plan, entityName, transition, actor, from),
    );
  }

  // An action whose approval gate names this role.
  //
  // The other half of the blocker `approvalRoleRefusal` documents. There, a technician was
  // shown a control the policy would refuse; here is the reader on the other side of the
  // same journey — the doctor the policy *does* name, who saw no approval control at all,
  // so the record could neither advance nor be handed back. 「Doctor Results Tracking
  // showed no actionable approval control on the In Progress records.」
  //
  // `transitionPermissionsFor` already unions a policy's `approvedState` into the approver
  // role's transition grant, so the *transition* door has admitted the approver since the
  // gate was implemented. This door had not: a `run_workflow` command carries no
  // `statusValue`, so the grant below cannot see it, and an approver without an `actions`
  // grant fell through to `false`. The two doors disagreeing about one policy is the drift
  // this file spends its comments on — and the disagreement is worse here than the usual
  // shape, because the command a workflow-bound gate guards is the *only* way to sign.
  //
  // Named roles only, never an empty `approverRoles`: `approvalNamesRole` and not
  // `isApprover`, so a policy that names nobody hands the command to nobody.
  //
  // And every state move the command performs still has to be one this role may drive. For
  // a gate-only workflow — 120 of the corpus's 382 — there are none, and the signature is
  // the whole command. For a gate followed by `set_state` the approver reaches the move
  // through the union above when the step lands on `approvedState`, and does not when it
  // lands anywhere else: a command that would 403 halfway through is one this door leaves
  // shut, exactly as `recordActionAllowed`'s other two branches do.
  const gates = actionApprovalGates(plan, entityName, actionId);
  if (gates.length > 0 && gates.some(gate => {
    const approval = approvalPolicyFor(plan, entityName, gate.policyId);
    return approval ? approvalNamesRole(approval, actor.role) : false;
  })) {
    return actionStateMovesAllowed(
      plan,
      entityName,
      actionId,
      actor,
      record ?? {},
      field => resolveActionStateMachine(plan, entityName, field),
      (transition, from) => recordTransitionAllowed(plan, entityName, transition, actor, from),
    );
  }

  // An action that performs a transition the role is already granted, by the transition's
  // own name rather than by the action's.
  //
  // Measured against a running server, both calls as the same `member` persona, on two
  // records in the same state:
  //
  //     manusDomain.transition  to 已取消                 -> 200, allowed
  //     manusDomain.action      cancel-own-reservation   -> 403
  //
  // The same state change, refused through the door the product actually renders. The
  // contract declares the command 取消我的订座, grants the member `transitions:
  // ["取消预约"]` -- which is the transition that command performs -- and `EntityListView`
  // draws the button from `CONTRACT.actions`. Only `actions` was ever read here, and a
  // role scoped by transition declares none, so the button was permitted, visible, and
  // refused on click. An acceptance review of a delivered restaurant product reported it
  // as "取消我的订座 动作当前不可靠 ... 核心流程不闭环".
  //
  // Delegated to `recordTransitionAllowed` rather than reimplemented: that function
  // already knows the four names a transition answers to (`id`, `label`, `action`, `to`),
  // the approval-rule targets that widen the grant, and the `allowedRoles`/`ownerOnly`
  // narrowing -- and a second copy of that reasoning here is how the two doors drift apart
  // again. This grants nothing the role could not already do; it stops one of the two ways
  // of doing it from refusing.
  const definition = plan.actions.find(
    item => item.id === actionId && item.entity === entityName,
  )?.definition as { statusField?: unknown; statusValue?: unknown } | undefined;
  if (typeof definition?.statusValue !== 'string') return false;
  const field = typeof definition.statusField === 'string' ? definition.statusField : undefined;
  const machine = plan.stateMachines.find(
    item => item.entity === entityName && (field === undefined || item.field === field),
  );
  if (!machine) return false;
  return machine.transitions
    .filter(item => item.to === definition.statusValue)
    .some(item => recordTransitionAllowed(plan, entityName, item, actor, record ?? {}));
}

function roleEntityPolicy(
  plan: DomainPlan,
  entityName: string,
  actor: DomainActor,
): Record<string, unknown> | null {
  const role = plan.policies.find(
    item => item.kind === 'role' && item.id === actor.role,
  )?.definition;
  if (role?.access === '*') return { access: '*' };
  const entities = role?.entities;
  if (!entities || typeof entities !== 'object') return null;
  const policy = (entities as Record<string, unknown>)[entityName];
  return policy && typeof policy === 'object' ? policy as Record<string, unknown> : null;
}

function planPermissionAllowed(
  plan: DomainPlan,
  entityName: string,
  permission: Permission,
  actor: DomainActor,
  record: Record<string, unknown>,
) {
  // `roleEntityGrant`, not `policy?.[permission]`: reading the raw verb skipped the `scope`
  // fold entirely, so an entity narrowed per person answered `true` here while the list
  // endpoint filtered it -- the same drift the comment below is about, one level up. The
  // star's own row scope is folded in there too, for the same reason.
  const role = plan.policies.find(
    item => item.kind === 'role' && item.id === actor.role,
  )?.definition;
  const value = roleEntityGrant(role as Record<string, unknown> | undefined, entityName, permission);
  if (value === true) return true;
  if (!isScopedPermission(value)) return false;
  // The same evaluator `allowed()` uses. These were two copies of one branch structure,
  // and a scoped read that worked on the list endpoint and not on a transition guard --
  // or the reverse -- is the drift a second copy is for.
  return scopedGrantAllows(value, record as StoredDomainRecord, actor);
}

export function transitionPermissionsFor(
  plan: DomainPlan,
  entityName: string,
  actor: DomainActor,
): true | string[] {
  const policy = roleEntityPolicy(plan, entityName, actor);
  if (policy?.access === '*') return true;
  if (policy?.transitions === true) return true;
  const approvalTargets = plan.policies.flatMap((candidate) => {
    if (candidate.kind !== 'rule') return [];
    const definition = candidate.definition as Record<string, unknown>;
    if (definition.type !== 'approval' || definition.entity !== entityName) return [];
    const effect = definition.effect && typeof definition.effect === 'object'
      ? definition.effect as Record<string, unknown>
      : {};
    const roles = Array.isArray(effect.approverRoles)
      ? effect.approverRoles
      : Array.isArray(definition.roles)
        ? definition.roles
        : [];
    return roles.includes(actor.role) && typeof effect.approvedState === 'string'
      ? [effect.approvedState]
      : [];
  });
  if (Array.isArray(policy?.transitions)) {
    return [...new Set([
      ...policy.transitions.filter((item): item is string => typeof item === 'string'),
      ...approvalTargets,
    ])];
  }
  return [...new Set(approvalTargets)];
}

/**
 * Whether the acting person is the approver a record names, or `undefined` when this
 * product cannot tell.
 *
 * `approverField` is a relation, so the stored value is the *target record's* identity —
 * `EMP-0001`, or a uuid — and the acting person is `persona-hr_manager`. Comparing those
 * two directly is what made every approval in a delivered HR console answer 「操作失败：
 * LeaveRequest is assigned to a different approver」, on records whose approver the person
 * pressing the button actually was.
 *
 * So the question is asked the way `actorSubject` asks it, and against the same evidence:
 * a person *is* the record they own. Resolve the relation to a row of the target entity,
 * then read its `_ownerId`.
 *
 * `undefined` in three cases, each of which must not refuse: the record routes to nobody
 * yet; the relation points at a row this contract has no entity for or that no longer
 * exists; or the row belongs to `system-initial-data`, i.e. to nobody in particular —
 * which is most of a seeded demo, and refusing there would turn every seeded approval into
 * a dead button.
 */
function namedApproverIs(
  entityName: string,
  policy: ApprovalPolicy,
  record: StoredDomainRecord,
  actor: DomainActor,
): boolean | undefined {
  if (!policy.approverField) return undefined;
  const raw = record[policy.approverField];
  const value = typeof raw === 'string' ? raw.trim() : raw == null ? '' : String(raw);
  if (value === '') return undefined;
  const field = entityPlan(entityName).fields.find(item => item.name === policy.approverField);
  const target = field ? relationTargetOf(field) : null;
  // Not a relation at all: the payload named a plain column holding whoever approves. Then
  // the value is compared to the actor directly, which is the one case where that is right.
  if (!target) return value === actor.id;
  const approver = rowsOf(target)
    .find(row => String(row.id) === value || String(row[entityPlan(target).primaryField] ?? '') === value);
  if (!approver) return undefined;
  const owner = approver._ownerId;
  if (typeof owner !== 'string' || owner === '' || owner === 'system-initial-data') return undefined;
  return owner === actor.id;
}

/**
 * Whether an approval policy would refuse this actor on this record, for a move that only
 * an approval grants.
 *
 * Draw-time half of `approvalSubjectRefusal`. `transitionsGranted` above hands an approver
 * role the policy's `approvedState`, which is a statement about the role and knows nothing
 * about the row — so without this the person who filed a request is shown the button that
 * approves it and is refused on press. Same function as the refusal, so the two answers
 * cannot drift.
 */
/** `access: '*'`, spelled once. Three callers asked this, in three copies of one `.some()`. */
function unrestrictedRole(plan: Pick<DomainPlan, 'policies'>, actorRole: string): boolean {
  return plan.policies.some(candidate => candidate.kind === 'role'
    && candidate.id === actorRole
    && (candidate.definition as Record<string, unknown>).access === '*');
}

function approvalWouldRefuse(
  plan: DomainPlan,
  entityName: string,
  actor: DomainActor,
  record: Record<string, unknown>,
  toState: string,
): boolean {
  const policy = approvalPolicyFor(plan, entityName);
  if (!policy || policy.approvedState !== toState) return false;
  const unrestricted = unrestrictedRole(plan, actor.role);
  // 先问角色：`transitionPermissionsFor` 对 `transitions: true` 的角色直接答 `true`，审批目标态
  // 也在里面，而这里此前只问了记名审批人与自审批。实测一份企业管理台：财务持
  // `PagamentoFornecedor: { transitions: true }`，付款的审批规则只写了总监，财务按下裸转移
  // 「总监审批」，付款推进到「已批准」，HTTP 200——多级审批的第二级被一条普通转移边绕过，
  // 而同一条边的命令（`approval_gate`）会拒。`approvalRoleRefusal` 就是命令那一侧问的那句话。
  if (approvalRoleRefusal(policy, entityName, actor.role, unrestricted) !== null) return true;
  const named = namedApproverIs(entityName, policy, record as StoredDomainRecord, actor);
  return approvalSubjectRefusal(policy, entityName, {
    actorId: actor.id,
    ...(record._ownerId ? { ownerId: String(record._ownerId) } : {}),
    ...(named === undefined ? {} : { isNamedApprover: named }),
  }, unrestricted) !== null;
}

/**
 * 这条边**自己**声明的限制:名单、只限本人、审批门。
 *
 * 抽出来是因为有两个调用方,而它们对「还需要什么」的答案不同。`transition` 那个动词额外要求
 * 角色被显式授予这条迁移(下面 `recordTransitionAllowed` 的后半段);普通的 `update` 不能要求
 * 那个 —— 语料里绝大多数角色持有 `update` 却没有任何 `transitions` 授权,拿那条判据去卡它,
 * 每一次碰到状态列的普通编辑都会变成 403。它要强制的是这一半:**契约明确写下来的那些限制**。
 *
 * 一份交付因为没有这一半被判 blocker:「Personel 可从销售列表编辑必填状态并将自己的待处理销售
 * 保存为已交付」—— 状态列是必填,所以编辑表单画了它,把目标值直接写进去就绕过了整套状态授权。
 */
export function transitionRestrictionRefuses(
  plan: DomainPlan,
  entityName: string,
  transition: DomainTransition,
  actor: DomainActor,
  record: Record<string, unknown>,
): boolean | string {
  const edgeRoles = transitionAllowedRoles(transition);
  if (edgeRoles.length && !edgeRoles.includes(actor.role)) return true;
  if (transition.ownerOnly === true && record._ownerId !== actor.id) return true;
  // `guard` and `condition`, which `evaluateTransitionConstraints` has always enforced on
  // the press and this side never asked about at all.
  //
  // Both are facts about the record standing in front of the reader -- this seat is not
  // yours, this order's balance is not settled -- so a control drawn in front of either is
  // a button whose only outcome is the refusal beside it. That is the same defect this file
  // spends its comments on, and it was invisible while `condition` had four operators and
  // one corpus use: giving it `<`, `<=`, `>` and `>=` is what makes it worth writing, and a
  // gate people actually write is a gate that has to be drawn correctly.
  //
  // `requireFields` is deliberately NOT here, and the difference is who can fix it. A
  // condition is something the reader must go and change elsewhere first; a required field
  // is something the transition dialog collects on the way through -- see
  // `transitionRequiredFieldValues`, which exists to hand it that list. Withholding the
  // control would hide the one form that can satisfy it.
  //
  // `guard` reads `record.ownerId`, a column the entity declares, and not the platform's
  // own `_ownerId` that `ownerOnly` above reads. Two different questions that happen to
  // rhyme: the corpus's single `guard` is a cinema seat whose `ownerId` column holds
  // whoever is holding it, and `ownerOnly` is about who filed the row.
  if (transition.guard && transition.guard !== 'record.ownerId == user.id') return true;
  if (transition.guard && record.ownerId !== actor.id) return true;
  // The `condition` refusal is handed back as its own sentence, and it is the only one in
  // this list that is. Two reasons, and both matter.
  //
  // It is the one restriction the reader can clear alone -- 「余额是 2830,这条边要求 <= 0」
  // sends them to a column; every other branch here sends them to an administrator. Folded
  // into `true`, the sentence `conditionRefusal` had already composed was dropped one line
  // after being computed, and the two call sites had nothing left to say but 「Role X may
  // not move …」. So a clinic console's 「余额未结清不得交付」 refused with a sentence about
  // roles: the reader asks for permission, gets it, and still cannot move the record.
  //
  // And it is the only one whose reason is safe to say. `conditionRefusal` names a column
  // the entity declares and the value already on the row in front of the reader. The
  // identity refusals above stay a bare `true` deliberately -- 「this row is not yours」
  // must not arrive carrying the owner's id, and this function is also called while drawing
  // controls over records the actor may not read in full.
  if (transition.condition) {
    const refusal = conditionRefusal(transition.condition, record);
    if (refusal !== undefined) return refusal;
  }
  return approvalWouldRefuse(plan, entityName, actor, record, transition.to);
}

export function recordTransitionAllowed(
  plan: DomainPlan,
  entityName: string,
  transition: DomainTransition,
  actor: DomainActor,
  record: Record<string, unknown>,
) {
  if (transitionRestrictionRefuses(plan, entityName, transition, actor, record)) return false;
  const permissions = transitionPermissionsFor(plan, entityName, actor);
  const names = [transition.id, transition.label, transition.action, transition.to].filter(
    (item): item is string => typeof item === 'string' && item.length > 0,
  );
  const explicitlyGranted = permissions === true || names.some(name => permissions.includes(name));
  return explicitlyGranted && planPermissionAllowed(plan, entityName, 'read', actor, record);
}

export function resolveTransitionStateMachine(
  plan: DomainPlan,
  entityName: string,
  to: string,
  record: Record<string, unknown>,
) {
  return plan.stateMachines.find(machine => {
    if (machine.entity !== entityName) return false;
    const from = String(record[machine.field] ?? '');
    return machine.transitions.some(
      transition =>
        transition.to === to &&
        to !== from &&
        (transition.from.includes('*') || transition.from.includes(from)),
    );
  });
}

// The approvals already standing on this record, and this actor's own added to them.
//
// `manus_audit` is the ledger rather than a new table: it already carries one row per
// actor per action with a JSON `detail`, it is written inside the same synchronous
// better-sqlite3 connection as the record, and an approval *is* an audit event -- storing
// it anywhere else would mean the audit trail and the tally could disagree.
//
// Keyed by the state the record was in when the approval was cast. A three-approver policy
// that has collected two, then sees the record move back to `draft` and be resubmitted, is
// not two thirds approved: those signatures were given to a different version of the
// request. Keying on the state makes the tally reset exactly when the thing being approved
// changes, with no expiry logic and nothing to sweep.
//
// Distinct actors, not rows: clicking twice is one approval. `requiredApprovals: 2` means
// two people.
function recordApproval(
  entityName: string,
  id: string,
  policy: ApprovalPolicy,
  state: string,
  actor: DomainActor,
) {
  const action = `approval:${policy.id}`;
  const rows = domainDatabase
    .prepare('SELECT actor_id, detail FROM manus_audit WHERE entity = ? AND record_id = ? AND action = ?')
    .all(entityName, id, action) as { actor_id: string; detail: string }[];
  const approvers = new Set(rows
    .filter(row => {
      try {
        return (JSON.parse(row.detail) as { state?: unknown }).state === state;
      } catch {
        return false;
      }
    })
    .map(row => row.actor_id));
  if (!approvers.has(actor.id)) {
    audit(actor, entityName, id, action, { policyId: policy.id, state, at: Date.now() });
    approvers.add(actor.id);
  }
  return { recorded: approvers.size, required: policy.requiredApprovals };
}

// One state move, applied the way the server has always applied one: find the edge, refuse
// what the machine does not declare, evaluate the transition's constraints, then persist it
// together with the transition's own side effects.
//
// Extracted because there are now three callers -- a workflow `set_state` step, an action's
// own `statusField`/`statusValue`, and a satisfied approval gate applying its policy's
// `approvedState`. The first two were already the same twenty lines twice over, and the
// third arriving as a third copy is how the three drift into three different answers to
// "may this move happen".
// One `approval_gate` step, executed.
//
// The decisions live in `approval-policy.ts`, which imports one type and so can be loaded
// by a test runner; what is left here is the half that needs storage — the ledger, and the
// tally it produces.
function runApprovalGate(
  entityName: string,
  id: string,
  // `policy` and `policyId` both, because both are written. `payload-help.mjs` documents
  // the step as `{ id, type: "approval_gate", policy }` and `derive-domain.mjs` reads
  // `step.policy ?? step.policyId`; this side read only the second, so every gate written
  // the way the authoring contract describes arrived here naming nothing. It survived on
  // the fallback in `approvalPolicyFor` — the entity's single approval rule — which is
  // right on all 417 shipped packs and wrong the moment an entity declares two (a first and
  // second approval, the shape a real product reaches for), where the resolver finds no
  // single candidate and the press answers `No approval policy for this gate`.
  step: { policy?: unknown; policyId?: unknown; requiredApprovals?: unknown; message?: unknown },
  current: StoredDomainRecord,
  actor: DomainActor,
  // Whether this gate is the only thing deciding which states may run the command — true
  // when no `set_state` follows it in the workflow.
  guardsState: boolean,
): { policy: ApprovalPolicy; approval: NonNullable<DomainActionResult['approval']> } {
  const resolved = approvalPolicyFor(domainPlan, entityName, gateStepPolicy(step));
  // A gate with no rule behind it cannot say who may approve or how many are needed, so
  // there is nothing to enforce and no honest way to let it through. Loud, because the
  // alternative is the behaviour this whole change exists to end.
  if (!resolved) {
    throw new DomainRepositoryError('BAD_REQUEST', 'No approval policy for this gate');
  }
  const policy = gateThreshold(resolved, step.requiredApprovals);
  const machine = resolveActionStateMachine(domainPlan, entityName, policy.stateField);
  const field = policy.stateField ?? machine?.field;
  const state = typeof field === 'string' ? String(current[field] ?? '') : '';
  const unrestricted = unrestrictedRole(domainPlan, actor.role);
  const refusal = approvalRefusal(
    policy, entityName, actor.role, unrestricted, state, guardsState,
    (() => {
      const named = namedApproverIs(entityName, policy, current, actor);
      return {
        actorId: actor.id,
        ...(current._ownerId ? { ownerId: String(current._ownerId) } : {}),
        ...(named === undefined ? {} : { isNamedApprover: named }),
      };
    })(),
  );
  if (refusal) throw new DomainRepositoryError(refusal.code, refusal.message);
  const tally = recordApproval(entityName, id, policy, state, actor);
  return {
    policy,
    approval: {
      policyId: policy.id,
      recorded: tally.recorded,
      required: tally.required,
      satisfied: tally.recorded >= tally.required,
      ...(typeof step.message === 'string' && step.message ? { message: step.message } : {}),
    },
  };
}

// What a `$record.<relation>` hole is worth once it leaves the record it was copied from.
//
// A relation column holds the *target record's* identity, and which identity depends on who
// wrote the row: the target's `id` for anything a person picked out of a select, the seeded
// identity string for anything `demo-fixtures` wrote. Copying that straight into a text
// column on another entity prints whichever one it happened to be, and on a record a person
// created through the product that is a UUID.
//
// Measured on a delivered HR console. `accept-offer` is the workflow the whole recruiting
// funnel exists to reach — Offer accepted, therefore an Employee — and its step wrote
// `fullName: "$record.candidate"`. The acceptance review read it off the 员工档案 page:
// 「Offer 接受后创建员工时，员工姓名取的是 Candidate ID，而不是候选人姓名」. Nothing was
// malformed, every gate was green, and the one record the flow produces was unreadable.
//
// Only where the destination is *not* itself a relation to the same entity: a step wiring
// `Interview.application` to `$record.id` means the link, and a link is an id. So this reads
// two declarations — the source column is a relation, the destination column is not — and
// substitutes the target record's own `primaryField` where both hold.
function readableWorkflowValue(
  resolved: unknown,
  expression: unknown,
  target: DomainEntity,
  targetField: string,
  sourceEntityName?: string,
): unknown {
  if (!sourceEntityName || typeof resolved !== 'string' || resolved === '') return resolved;
  if (typeof expression !== 'string' || !expression.startsWith('$record.')) return resolved;
  const sourceEntity = domainPlan.entities.find(item => item.name === sourceEntityName);
  const sourceField = sourceEntity?.fields.find(
    field => field.name === expression.slice('$record.'.length),
  );
  const relationEntity = typeof sourceField?.relation === 'string' ? sourceField.relation : '';
  if (!relationEntity) return resolved;
  const destination = target.fields.find(field => field.name === targetField);
  if (typeof destination?.relation === 'string' && destination.relation === relationEntity) {
    return resolved;
  }
  const related = domainPlan.entities.find(item => item.name === relationEntity);
  if (!related?.primaryField) return resolved;
  // Either identifier reaches here, so both are asked. `read` answers a stored id; a value
  // the fixtures wrote is already the identity and is returned as itself.
  const row = read(relationEntity, resolved);
  const named = row?.[related.primaryField];
  return typeof named === 'string' && named !== '' ? named : resolved;
}

// A `create_record` step's record, written through the same preparation the ordinary
// create path uses — generated fields, assignment rules, `record_created` workflow values
// and normalization — so a record a workflow makes is indistinguishable from one a person
// made, which is the only way the rest of the product can render it.
//
// `$record.<field>` and `$user.id` resolve against the record the action is running on,
// which is what makes the step useful: the order a quote creates carries the quote's own
// customer and total.
// The source record as a *reader* would see its relations: every relation column whose
// stored value is another row's id is replaced by that row's own name (its primaryField).
//
// Templates are prose. `{{ $record.tender }}` inside a notification's body is meant to name
// the tender, and what the stored column holds is `initial-tender-1` -- which is exactly
// what a delivered console printed: 「招标机会「initial-tender-1」的 PDF 报告已生成」 in every
// in-app notice, beside a title that spelled the same record by name because the seed had
// stored the name. `readableWorkflowValue` below already fixes the *pure* case (a value
// that is nothing but `$record.<relation>` copied into a text column); a template with
// words around the hole never reached it. Relation *targets* keep the id: a relation column
// is a link, and the link is the id -- callers pass the raw source for those.
function displaySource(sourceEntityName: string | undefined, source: Record<string, unknown>): Record<string, unknown> {
  if (!sourceEntityName) return source;
  const sourceEntity = domainPlan.entities.find(item => item.name === sourceEntityName);
  if (!sourceEntity) return source;
  const shown: Record<string, unknown> = { ...source };
  for (const field of sourceEntity.fields) {
    const relationEntity = typeof field.relation === 'string' ? field.relation : '';
    if (!relationEntity) continue;
    const value = source[field.name];
    if (typeof value !== 'string' || value === '') continue;
    const related = domainPlan.entities.find(item => item.name === relationEntity);
    if (!related?.primaryField) continue;
    const row = read(relationEntity, value);
    const named = row?.[related.primaryField];
    if (typeof named === 'string' && named !== '') shown[field.name] = named;
  }
  return shown;
}

function createFromWorkflow(
  entityName: string,
  values: unknown,
  actor: DomainActor,
  source: Record<string, unknown>,
  // `create_related`'s spelling of the same idea: `{ targetField: sourceField }`, copied
  // off the record rather than substituted out of a `$record.` template. Applied first so
  // an explicit `values` entry can still override a mapping.
  fieldMappings?: unknown,
  // The entity `source` is a record of, so a value copied off it can be read back as what
  // that column *means* rather than as what it stores. Optional because `create_related`'s
  // own callers already copy field to field; see `readableWorkflowValue`.
  sourceEntityName?: string,
) {
  const entity = entityPlan(entityName);
  const mapped = fieldMappings && typeof fieldMappings === 'object'
    ? Object.fromEntries(
      Object.entries(fieldMappings as Record<string, unknown>)
        .filter(([, from]) => typeof from === 'string')
        .map(([field, from]) => [field, source[from as string] ?? null]),
    )
    : {};
  const input = values && typeof values === 'object'
    ? {
      ...mapped,
      ...Object.fromEntries(
        Object.entries(values as Record<string, unknown>)
          .map(([field, value]) => {
            // A relation column takes the id (the link *is* the id); every other column is
            // prose or a copy and reads relations by name -- see `displaySource`.
            const destination = entity.fields.find(candidate => candidate.name === field);
            const linksElsewhere = typeof destination?.relation === 'string';
            return [
              field,
              readableWorkflowValue(
                workflowValue(value, actor, linksElsewhere ? source : displaySource(sourceEntityName, source)),
                value,
                entity,
                field,
                sourceEntityName,
              ),
            ];
          }),
      ),
    }
    : mapped;
  // Workflow-created records should carry through same-named source values when the
  // contract marks those target fields as required.  Authors commonly declare a
  // notification/transaction workflow with only the relation binding; dropping fields
  // such as `amount` or `transactionDate` then makes the insert fail even though the
  // source record already has authoritative values.  Explicit step values/mappings win.
  for (const field of entity.fields) {
    if (field.nullable !== false || !isMissingRequiredValue(input[field.name])) continue;
    if (!isMissingRequiredValue(source[field.name])) input[field.name] = source[field.name];
  }
  // 工作流写的行也是这个实体的行:`business-rules.ts` 的 beforeCreate / afterCreate 对它一样成立。
  //
  // 之前这条路径绕过了两只钩子。实测一份审核监控台:「执行定时检查」用 `create_record` 写一条
  // StatusCheck,规则里 beforeCreate 负责盖检查时间、对比旧新状态写「No changes」;命令按下去,
  // 行是插进去了,检查时间空着、摘要是模板里的字面量 —— 表单建的同一种记录却什么都对。
  // 一个实体的规则不应取决于这一行是谁写的。
  const context = { entity: entityName, actor: Object.freeze(actor) };
  const hooked = businessRules.beforeCreate?.(input, context) ?? input;
  const data = prepareCreateData(domainPlan, entity, hooked, actor, nextAutonumber);
  assertOrdinaryStateWrite(domainPlan, entityName, null, data);
  assertAccountManagement(entityName, data, undefined, actor);
  assertCrossRecordInvariants(entityName, data, null);
  const id = randomUUID();
  const now = Date.now();
  const authority = resolveCreateAuthority(data, actor, entityName);
  authority.tenantId = accountTenantOf(domainPlan, entityName, data) ?? authority.tenantId;
  recordInsert(entityName, () => domainDatabase
    .prepare(
      'INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
    )
    .run(entityName, id, authority.ownerId, authority.tenantId, JSON.stringify(data), now, now));
  audit(actor, entityName, id, 'workflow_create', data);
  {
    const created = read(entityName, id);
    if (created) businessRules.afterCreate?.(ruleSnapshot(created), { ...context, record: ruleSnapshot(created) });
  }
  return id;
}

// The half of a `record_created` workflow that has to wait for the record to exist.
//
// `applyCreateWorkflowValues` runs before the insert and can therefore only *shape the
// input*: it honours `set_state` and `update_record` because both write columns of the row
// being made. `create_record` writes a different row, so it was skipped there — and it was
// skipped everywhere else too, because the only executor for it lived in `runAction`. A
// contract could declare it (`forge derive --help` documents `create_record` under
// `workflows`, beside the `record_created` trigger), `verify` passed it, the create
// returned 200, and the second record was never written.
//
// Measured on a delivered HR console. Two of its five workflows were `record_created` ->
// `create_record NotificationLog`: 新投递通知 and 面试安排通知, the product's whole answer to
// the PRD's §5 notification table. Creating an application or an interview through the
// product produced no notification at all, and the acceptance review recorded it as
// 「新投递和创建面试对应的通知工作流在普通创建路径中不会实际创建通知记录」. Zero of the 416
// shipped packs declare this shape, so nothing in the catalogue ever exercised it; every
// contract that does is a derived one, written against the payload contract that advertises
// it.
//
// Deliberately not recursive. A record this makes does not run its own `record_created`
// creates: the command path's `create_record` does not cascade either, and two entities
// whose workflows create each other would otherwise not terminate.
function createWorkflowRecords(
  step: Record<string, unknown>, actor: DomainActor, source: Record<string, unknown>, sourceEntity: string,
  sourceTenantId?: unknown,
) {
  if (typeof step.entity !== 'string') return;
  if (step.recipients === undefined) {
    createFromWorkflow(step.entity, step.values, actor, source, undefined, sourceEntity);
    return;
  }
  const recipients = step.recipients as { role?: unknown; field?: unknown } | null;
  const subject = typeof recipients?.role === 'string'
    ? roleDefinition(recipients.role)?.subject as { entity?: string; roleField?: string } | undefined
    : undefined;
  const field = entityPlan(step.entity).fields.find(field => field.name === recipients?.field);
  if (!subject?.entity || !subject.roleField || !field || relationTargetOf(field) !== subject.entity) {
    throw new DomainRepositoryError('BAD_REQUEST', 'Workflow recipients must name an account role and a matching recipient relation');
  }
  const accountEntity = entityPlan(subject.entity);
  if (!accountEntity.fields.some(field => field.name === subject.roleField)) {
    throw new DomainRepositoryError('BAD_REQUEST', 'Workflow recipient role field is not declared');
  }
  const values = step.values && typeof step.values === 'object' && !Array.isArray(step.values) ? step.values : {};
  const tenantId = sourceTenantId ?? actor.tenantId;
  for (const person of rowsOf(subject.entity)) {
    const personTenant = accountTenantOf(domainPlan, subject.entity, person) ?? person._tenantId;
    if (tenantId && personTenant !== tenantId) continue;
    const recipientActor: DomainActor = {
      id: `account:${subject.entity}:${person.id}`, role: String(recipients?.role),
      subjectEntity: subject.entity, subjectId: String(person.id),
      ...(personTenant ? { tenantId: personTenant } : {}),
    };
    // Reuse live account eligibility so declared approval states and role bindings
    // constrain recipients in exactly the same way as sign-in and queued delivery.
    if (!accountActorActive(domainPlan, recipientActor, rowsOf)) continue;
    createFromWorkflow(step.entity, { ...values, [field.name]: String(person.id) }, actor, source, undefined, sourceEntity);
  }
}

function boundWorkflowSource(plan: DomainPlan, entity: string, record: Record<string, unknown>,
  step: Record<string, unknown>, actor: DomainActor) {
  let bound: Record<string, unknown>;
  try {
    bound = bindWorkflowRecord(plan, entity, record, step.bindings,
      (relatedEntity, reference) => domainRepository.get(relatedEntity, reference, actor));
  } catch (error) {
    if (error instanceof DomainRepositoryError) throw error;
    throw new DomainRepositoryError('BAD_REQUEST', error instanceof Error ? error.message : 'Invalid workflow binding');
  }
  const unmet = workflowRequirementRefusal(step.requires, bound);
  if (unmet) throw new DomainRepositoryError('BAD_REQUEST', unmet);
  return bound;
}

function readSourceForWorkflow(sourceEntity: string, source: Record<string, unknown>, actor: DomainActor): DomainRecord {
  try {
    return domainRepository.get(sourceEntity, String(source.id), actor);
  } catch (error) {
    if ((error as { code?: string } | null)?.code !== 'FORBIDDEN') throw error;
    const stored = read(sourceEntity, String(source.id)) ?? (source as StoredDomainRecord);
    return withRollups(sourceEntity, [stored], [publicRecord(stored, sourceEntity, actor, true)], actor)[0];
  }
}

function executeCreateStep(step: Record<string, unknown>, actor: DomainActor,
  source: Record<string, unknown>, sourceEntity: string, effect: string) {
  const entity = step.entity as string;
  // Project the persisted source before binding, never over the binding aliases.
  // This supplies current formulas/rollups without exposing raw redacted fields.
  //
  // Through the actor's *read* gate first, and past it when the gate says no. The source is
  // the record this actor just wrote, in the same transaction -- and the role that submits a
  // public form usually holds `create` without `read` (a booking request, a contact form, an
  // ad landing page's lead). Measured on a delivered landing page: every visitor submit
  // answered 403 「Role is not allowed to read Lead」 from this line and the lead rolled
  // back, because the `record_created` workflow behind it read the lead back *as the visitor*.
  // A creator may read their own creation for the step's bindings; `create` already projects
  // its response that way (`publicRecord(…, true)`), so a denied read falls back to the same.
  const projected = readSourceForWorkflow(sourceEntity, source, actor);
  const bound = boundWorkflowSource(domainPlan, sourceEntity, projected, step, actor);
  // A step can expand into multiple recipients. Keep that existing expansion and
  // restore the whole optional step if any target insert has a storage failure.
  const run = () => createWorkflowRecords(step, actor, bound, sourceEntity, source._tenantId);
  if (step.onInsertError === undefined) return run();
  if (step.onInsertError !== 'log_and_continue') throw new Error('Invalid onInsertError policy');
  return executeInsertEffect({ entity, sourceEntity, sourceId: source.id, sourceVersion: source.version, effect }, run);
}

function executeNotifyStep(
  step: Record<string, unknown>, actor: DomainActor, source: Record<string, unknown>,
  sourceEntity: string, actionId: string,
) {
  if (step.type !== 'notify' || typeof step.integration !== 'string') return;
  const bindingContext: WorkflowBindingContext = {};
  const stepRecord = boundWorkflowSource(domainPlan, sourceEntity, source, step, actor);
  const integrations = (domainPlan as { integrations?: IntegrationDeclaration[] }).integrations ?? [];
  const integration = integrations.find(item => item.id === step.integration);
  if (step.requireConfigured === true && (!integration || !resolveAdapter(integration).configured)) {
    throw new DomainRepositoryError('BAD_REQUEST', 'Notification channel is not configured; nothing was sent');
  }
  const payload = step.payload && typeof step.payload === 'object' && !Array.isArray(step.payload)
    ? Object.fromEntries(Object.entries(step.payload).map(([key, value]) =>
      [key, workflowValue(value, actor, stepRecord)])) : {};
  if (integration?.kind === 'smtp' && integration.config?.recipientFromPayload === true
    && (typeof payload.to !== 'string' || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/u.test(payload.to))) {
    throw new DomainRepositoryError('BAD_REQUEST', 'A valid recipient email is required');
  }
  enqueueOutbox(integrations, {
    integration: step.integration,
    // Prose again: a notification names records, it does not link them.
    title: fillTemplate(String(step.title ?? actionId), displaySource(sourceEntity, stepRecord)),
    body: fillTemplate(String(step.body ?? ''), displaySource(sourceEntity, stepRecord)),
    payload: { ...payload, __requireConfigured: step.requireConfigured === true,
      __workflowDelivery: { actor, bindings: step.bindings, requires: step.requires, bindingContext },
      entity: sourceEntity, recordId: source.id, actionId, actorId: actor.id },
  });
}

function runCreatedRecordWorkflows(
  entityName: string,
  created: Record<string, unknown>,
  actor: DomainActor,
) {
  for (const workflow of domainPlan.workflows) {
    if (workflow.definition.enabled === false) continue;
    const trigger = workflow.trigger;
    if (!trigger || typeof trigger !== 'object') continue;
    const triggerRecord = trigger as Record<string, unknown>;
    if (triggerRecord.type !== 'record_created' || triggerRecord.entity !== entityName) continue;
    for (const step of workflow.steps) {
      // `notify` 与 `create_record` 并列,和 `runTransitionedRecordWorkflows` 同一个形状。
      // 在这一行存在之前,循环体是 `if (step.type !== 'create_record') continue`,于是每一条
      // `record_created → notify` 的工作流都是死的:契约声明得出来、`verify` 全绿、创建返回
      // 200,而 outbox 里什么都没有。一份交付出去的实验室产品把 WhatsApp/邮件通知全声明在
      // 这个触发器上,验收评审记的是「通知 step 未从实际 UI 触发,属于死工作流」。
      //
      // 这里只补 `notify`:它写 outbox,不改这一行。`set_state` / `update_record` 不能照搬
      // 进来 —— `applyStateMove` 自己会回调 `runTransitionedRecordWorkflows`,一条自带
      // 状态步骤的触发器工作流会自激。那一半要先有递归防护才能收敛。
      if (step.type === 'create_record' && typeof step.entity === 'string') {
        executeCreateStep(step, actor, created, entityName, workflow.id);
      } else if (step.type === 'notify') {
        executeNotifyStep(step, actor, created, entityName, workflow.id);
      }
    }
  }
}


/** Declared state-change effects run in the same transaction as every state-write door. */
function runTransitionedRecordWorkflows(
  entityName: string,
  before: StoredDomainRecord,
  after: StoredDomainRecord,
  actor: DomainActor,
) {
  for (const workflow of domainPlan.workflows) {
    if (workflow.definition.enabled === false) continue;
    const trigger = workflow.trigger as Record<string, unknown> | null;
    if (!trigger || trigger.type !== 'record_transitioned' || trigger.entity !== entityName) continue;
    const field = typeof trigger.field === 'string' ? trigger.field : entityPlan(entityName).stateField;
    if (!field || before[field] === after[field]) continue;
    const matches = (condition: unknown, value: unknown) => condition === undefined
      || condition === '*' || (Array.isArray(condition) ? condition.includes(value) : condition === value);
    if (!matches(trigger.from, before[field]) || !matches(trigger.to, after[field])) continue;
    // `create_record` / `notify` / `update_record` —— 三步都执行。
    //
    // `update_record` 原先在这条路上被**静默跳过**,而「迁移时给记录盖一个时间戳」正是这个
    // 触发器最常见的用法:`claimedAt`、`approvedAt`、`closedAt`。声明得出来、`derive` 不拦、
    // `verify` 全绿、`notify` 照常发到群里,唯独那一列永远是空的 —— 与「声明得出来、运行时
    // 不执行」记下的那一族逐字同形。实测:一个订单认领台声明了
    // `record_transitioned → update_record {claimedAt: "{{$now}}"}`,认领通知发出去了,
    // 认领时间没有。
    //
    // 这里可以写而 `record_created` 那条路不行,原因写在那一段自己的注释里:那时这一行正在
    // 被创建,回头改它是另一回事;而到了这里记录已经落库,`after` 就是它最新的样子。
    // 版本号会因此再进一格 —— 调用方拿着旧版本再发命令会撞 `Record version conflict`,
    // 这与 `notify` 之后的行为一致,重读即可。
    for (const step of workflow.steps) {
      if (step.type === 'create_record' && typeof step.entity === 'string') {
        executeCreateStep(step, actor, after, entityName, workflow.id);
      } else if (step.type === 'notify') {
        executeNotifyStep(step, actor, after, entityName, workflow.id);
      } else if (step.type === 'update_record' && step.values && typeof step.values === 'object') {
        const values = Object.fromEntries(
          Object.entries(step.values as Record<string, unknown>).map(([field, value]) => [
            field,
            workflowValue(value, actor, after),
          ]),
        );
        for (const target of updateStepTargets(step, entityName, after, workflow.id)) {
          persistActionUpdate(
            target.entity, String(target.row.id), target.row, values,
            Number(target.row.version), actor,
          );
        }
      }
    }
  }
}

// 一个 `update_record` 步骤要改哪些行。
//
// 不声明 `entity` 就是改触发它的那一行 —— 这是原来唯一的行为,655 个既有步骤走的都是这条。
//
// 声明了 `entity` + `via` 就是跨实体传播。以前 `step.entity` 在这里根本没被读过,而同一个循环里
// `create_record` 是认它的:形状看着对称,行为并不对称,于是一条
// `update_record { entity: "Result", values: {...} }` 会静默写到触发记录自己身上 —— 声明里说
// 「取消之后把结果单也收掉」,库里发生的是取消单自己改了几列、结果单原地不动,而调用方拿到 200。
//
//   D6.2 | complex-saas-01
//     取消审批没有原子地传播到结果生命周期与供应商负债
//
// `via` 是契约里已有的词:`createAggregate.children[].via` 指的就是子实体上回指父记录的那个关联
// 列,连匹配写法都照 `rememberAggregateParents` —— 关联值可能存目标的 `id`,也可能存它的
// `primaryField` 身份串(两种写法都合法,前者来自表单,后者来自 `fixtures --apply`)。
//
// 方向由 `via` 长在哪一边决定,作者不必再声明一次:
//   - `via` 在目标实体上、指回触发实体  → 父推子,改所有挂在这条记录下的行(取消审批 → 它的结果单)
//   - `via` 在触发实体上、指向目标实体  → 子推父,改它指向的那一行(冲回供应商负债)
//
// 权限走操作者,不走系统:`persistActionUpdate` 里那道门照常拦。拦下来会抛,而每一扇写门都在
// `inTransaction` 里,所以整条迁移一起回滚 —— 要么完整传播,要么什么都没发生。给系统权限就是
// 静默授予角色本来没有的写权,那正是丢 D0 的作用域泄漏。
//
// 扇出上限沿用聚合那一侧的 100:传播不该变成一次没有边界的批量改写。
function updateStepTargets(
  step: Record<string, unknown>, entityName: string, after: StoredDomainRecord, workflowId: string,
): Array<{ entity: string; row: StoredDomainRecord }> {
  const declared = typeof step.entity === 'string' ? step.entity : '';
  if (!declared || declared === entityName) {
    if (typeof step.via === 'string' && step.via) {
      throw new DomainRepositoryError(
        'BAD_REQUEST',
        `workflow ${workflowId}: update_record declares via ${step.via} without a different `
        + 'entity. A step that writes its own row needs no relation to walk.',
      );
    }
    return [{ entity: entityName, row: after }];
  }
  const via = typeof step.via === 'string' ? step.via : '';
  if (!via) {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      `workflow ${workflowId}: update_record targets ${declared} without via. Name the relation `
      + 'field that links the two records; the runtime will not guess which row to write.',
    );
  }
  const target = domainPlan.entities.find(entity => entity.name === declared);
  if (!target) {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      `workflow ${workflowId}: update_record targets ${declared}, which is not an entity.`,
    );
  }
  const inbound = target.fields.find(field => field.name === via);
  const outbound = entityPlan(entityName).fields.find(field => field.name === via);
  const matches = (reference: unknown, row: StoredDomainRecord, primaryField: string) =>
    reference !== undefined && reference !== null && reference !== ''
    && (String(row.id) === String(reference) || String(row[primaryField]) === String(reference));
  // 父推子:`via` 长在目标实体上,指回触发实体。
  if (inbound?.relation && String(inbound.relation) === entityName) {
    const rows = rowsOf(declared)
      .filter(row => matches(row[via], after, entityPlan(entityName).primaryField));
    if (rows.length > 100) {
      throw new DomainRepositoryError(
        'BAD_REQUEST',
        `workflow ${workflowId}: update_record on ${declared} via ${via} matched ${rows.length} `
        + 'records; propagation is capped at 100 so one transition cannot rewrite a whole table.',
      );
    }
    return rows.map(row => ({ entity: declared, row }));
  }
  // 子推父:`via` 长在触发实体上,指向目标。
  if (outbound?.relation && String(outbound.relation) === declared) {
    const reference = after[via];
    const rows = rowsOf(declared).filter(row => matches(reference, row, target.primaryField));
    return rows.map(row => ({ entity: declared, row }));
  }
  throw new DomainRepositoryError(
    'BAD_REQUEST',
    `workflow ${workflowId}: update_record via ${via} does not relate ${entityName} and `
    + `${declared}. A relation field on either side must point at the other.`,
  );
}

function applyStateMove(
  entityName: string,
  id: string,
  current: StoredDomainRecord,
  field: unknown,
  to: string,
  actor: DomainActor,
  // Which authority is moving this record.
  //
  // `command` is a workflow's `set_state` step or an action's own `statusValue`, and its
  // authority is the role's `transitions` grant -- the same one `manusDomain.transition`
  // reads. `approval` is a satisfied gate applying its policy's `approvedState`, and that
  // authority is the policy: `approvalRefusal` has already decided who may sign, and
  // `transitionPermissionsFor` unions the approved state into the grant for exactly the
  // roles it names. Relying on that union alone would have been an accident waiting on one
  // input -- `approvalRefusal` deliberately admits *any* role when `approverRoles` is empty
  // (0 of the corpus's 382 approval rules today), and the union contributes nothing for an
  // empty list, so the gate would pass and the move behind it would 403. Said outright
  // rather than inferred.
  authority: 'command' | 'approval' = 'command',
  // The sensitive operation this move is running under.
  //
  // A reauth-protected edge has to re-authenticate at the door it is actually walked
  // through, and a `set_state` step inside a command walk is such a door. The step loop
  // does not repeat this argument at every call -- `runAction` publishes the operation it
  // is running for the length of its walk, and that is what an omitted argument falls back
  // to. Passing it explicitly still wins, which is what the approval door and the
  // action's own `statusValue` door do.
  operation: SensitiveOperation | undefined = currentSensitiveOperation,
): StoredDomainRecord {
  const machine = resolveActionStateMachine(domainPlan, entityName, field);
  if (!machine) {
    throw new DomainRepositoryError('BAD_REQUEST', 'No state machine for action');
  }
  const from = String(current[machine.field]);
  // Every edge that reaches the target from here, not the first one. Two edges may share
  // a `to` and differ in `allowedRoles`, and picking by declaration order would decide
  // authority by which one happened to be written first -- the shape
  // `recordActionAllowed` already answers with `.some(...)`.
  const edges = machine.transitions.filter(
    item => item.to === to && (item.from.includes('*') || item.from.includes(from)),
  );
  if (edges.length === 0 || from === to) {
    throw new DomainRepositoryError('BAD_REQUEST', 'Invalid action state transition');
  }
  // The authority check `manusDomain.transition` has always run, on the door that never ran
  // it. Without this a command's `set_state` step moved any edge the machine declared, so a
  // role's `actions` grant conferred every transition any command on the entity performs --
  // past the transition's own `allowedRoles`, past its `ownerOnly`, and past a
  // `transitions: false` written beside the `actions: true` in the same grant. See
  // `state-move-authority.ts` for the delivered product that measured it.
  //
  // The edge's own narrowings hold whichever door this is: `allowedRoles` and `ownerOnly`
  // are declarations about *this transition*, and an author who writes them does not mean
  // "unless you arrive through a command" or "unless an approval sent you".
  const permitted = (item: DomainTransition) => {
    const itemRoles = transitionAllowedRoles(item);
    if (itemRoles.length && !itemRoles.includes(actor.role)) return false;
    if (item.ownerOnly === true && current._ownerId !== actor.id) return false;
    if (authority === 'approval') return true;
    return recordTransitionAllowed(domainPlan, entityName, item, actor, current);
  };
  const transition = edges.find(permitted);
  if (!transition) {
    throw new DomainRepositoryError(
      'FORBIDDEN',
      `Role is not allowed to run transition ${edges[0].label ?? to} on ${entityName}`,
    );
  }
  if (edges.some(edge => edge.reauth)) {
    if (!operation) throw new DomainRepositoryError('FORBIDDEN', 'Sensitive operation authentication failed');
    requireSensitivePassword(operation, actor);
  }
  const constraintError = evaluateTransitionConstraints(transition, { actor, record: current });
  if (constraintError) throw new DomainRepositoryError('FORBIDDEN', constraintError);
  // The same hook `transition` calls, on the other door into a state move: a workflow's
  // `set_state` step, an action's own `statusValue`, a satisfied approval gate. A rule
  // wired at only one of the two is a rule that holds until somebody presses the other
  // button -- which is what a hand-written version of this had to be told twice.
  const entity = entityPlan(entityName);
  const change = stripActorSubjectRelations(domainPlan, entity, {
    [machine.field]: to,
    ...transitionSideEffectValues(transition, actor, current),
  }, actor.role);
  const values = structuredClone({ ...normalizeData(entity, current, true), ...normalizeData(entity, change, true) });
  const context = { ...writeRuleContext(entityName, actor, current), to, values };
  refuseMissingChildren(entity, machine, current as Record<string, unknown>, to);
  businessRules.beforeTransition?.(context);
  const moved = persistActionUpdate(
    entityName,
    id,
    current,
    change,
    current.version,
    actor,
    { field: machine.field, to },
  );
  runTransitionedRecordWorkflows(entityName, current, moved, actor);
  businessRules.afterTransition?.(ruleSnapshot(moved), context);
  return moved;
}

// Everything one command does, or nothing it does.
//
// `runAction` walks a workflow's steps and writes between them -- `set_state` persists,
// then `create_record` inserts, then the next step reads what the last one wrote. Each
// write was its own committed statement, so a step that failed left every earlier step
// applied and reported the failure as if nothing had happened.
//
// Two delivered products shipped the same half-execution. A dealer console's
// 标记为已交付 answered `失败：ActivityLog.actor is required` in red while the sale had in
// fact moved to 已交付 -- the `set_state` committed, the `create_record` behind it did not.
// A laboratory console's 删除患者档案 was recorded as 「半执行」: 状态迁移生效、删除记录没写成,
// HTTP 400. In both the operator is told the command failed, the record says it succeeded,
// and the audit trail the failing step exists to write is the one that is missing.
//
// Joins an open transaction rather than nesting one: `node:sqlite` has no savepoint helper
// here and a second `BEGIN IMMEDIATE` is an error, not a no-op. The driver's own
// `isTransaction` is the guard rather than a counter this module keeps, because seeding
// opens a transaction directly (`demo-seed.ts`) and a counter would not see it -- turning
// an integrity fix into a crash on the one path that already had the property.
function inTransaction<T>(run: () => T): T {
  if (domainDatabase.isTransaction) return run();
  domainDatabase.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    domainDatabase.exec('COMMIT');
    return result;
  } catch (error) {
    domainDatabase.exec('ROLLBACK');
    throw error;
  }
}

// The third door into a state move, and the only one that is not a state-move verb: an
// ordinary `update` that happens to write the entity's primary state field.
//
// The two verbs -- `transition` and `applyStateMove` -- own their door and call the hook
// on it directly, which is what the seam's contract is stated in terms of. This one
// arrives through a generic write that may not be a move at all, so the decision "was
// this a move" is what is named here, and the hook is read off the seam once rather than
// re-reached at a third call site. Same hook, same context shape: a rule wired at only
// one door is a rule that holds until somebody presses another button.
// 契约自己说的那条子记录要求，在**每一扇**推进状态的门上。
//
// 这个检查原本只写在 `transition` 里，而 `beforeTransition` 那个钩子在三处都接了 ——
// 本文件自己把道理写了两遍：「a rule wired at only one door is a rule that holds until
// somebody presses another button」。同一句话对合同里声明的规则同样成立，而它当时只挂了
// 一扇门。
//
// 后果是静默的：`requiresChildren` 编译进合同、`derive` 报它已声明、静态门全绿，而生成的
// 编辑表单改状态走的正是另一条路。实测（教练周计划）：一个没有任何 seans 的计划从表单里
// 被直接发布成「Yayında」，而同一条边走 `transition` 时会被拒。
function refuseMissingChildren(
  entity: { requiresChildren?: unknown; name: string; label?: string; primaryField: string },
  machine: Parameters<typeof closedStatesOf>[0],
  current: Record<string, unknown>,
  to: string,
): void {
  const requirements = requirementsOf(entity as unknown as { requiresChildren?: unknown; name: string });
  if (requirements.length === 0 || !requirementApplies(closedStatesOf(machine), to)) return;
  const missing = missingChildren(
    current,
    entity.primaryField,
    requirements,
    child => rowsOf(child) as unknown as readonly Record<string, unknown>[],
    child => entityPlan(child)?.label ?? child,
  );
  if (missing.length === 0) return;
  throw new DomainRepositoryError(
    'BAD_REQUEST',
    `${entity.label ?? entity.name} cannot move to ${to} yet — ${missing.join('; ')}`,
  );
}

function runBeforeStateMove(context: BusinessRuleContext | undefined): void {
  if (!context) return;
  const entity = entityPlan(context.entity);
  const machine = entity && context.to
    ? machinesFor(context.entity).find(item => item.transitions.some(edge => edge.to === context.to))
    : undefined;
  if (entity && machine && context.to && context.record) {
    refuseMissingChildren(entity, machine, context.record as Record<string, unknown>, context.to);
  }
  const { beforeTransition } = businessRules;
  beforeTransition?.(context);
}

// SQLite's transaction is synchronous. Refuse async rules before they start, and
// reject a returned thenable rather than committing a write with unfinished effects.
function synchronousWriteHook(hook: unknown, invoke: () => unknown): void {
  if (utilTypes.isAsyncFunction(hook)) {
    throw new Error('Write lifecycle hooks must be synchronous');
  }
  const result = invoke();
  if (result && (typeof result === 'object' || typeof result === 'function')
    && typeof (result as { then?: unknown }).then === 'function') {
    // Only observe an already-started native Promise. Assimilating an arbitrary
    // thenable here would start its work on a microtask *after* this write rolls back.
    // Use the native method, not a rule's potentially overridden then/catch method.
    if (utilTypes.isPromise(result)) {
      void Promise.prototype.then.call(result, undefined, () => {});
    }
    throw new Error('Write lifecycle hooks must be synchronous');
  }
}

// A stable snapshot for multi-batch feeds without taking SQLite's writer reservation.
// WAL lets writers continue while this deferred transaction walks the authorized page.
function inReadTransaction<T>(run: () => T): T {
  if (domainDatabase.isTransaction) return run();
  domainDatabase.exec('BEGIN');
  try {
    const result = run();
    domainDatabase.exec('COMMIT');
    return result;
  } catch (error) {
    domainDatabase.exec('ROLLBACK');
    throw error;
  }
}

function persistActionUpdate(
  entityName: string,
  id: string,
  current: StoredDomainRecord,
  values: Record<string, unknown>,
  expectedVersion: number,
  actor: DomainActor,
  trustedStateMove?: { field: string; to: string },
) {
  const entity = entityPlan(entityName);
  // The product's own rules see an action's values exactly as they see a form update. A
  // 「软删除」 action that sets `active: false` is how the rule learns to stamp the
  // deactivation time; before this the action wrote around `beforeUpdate` and the column
  // the rule owned stayed empty on every row an action touched (`createFromWorkflow` had
  // the same gap on the create side and was hooked the same way).
  const ruled = businessRules.beforeUpdate?.(values, writeRuleContext(entityName, actor, current)) ?? values;
  const data = {
    ...normalizeData(entity, current, true),
    ...normalizeData(entity, ruled, true),
  };
  assertOrdinaryStateWrite(domainPlan, entityName, current, data, trustedStateMove);
  const invariant = recordInvariantProblem(domainPlan, entity, data);
  if (invariant) throw new DomainRepositoryError('BAD_REQUEST', invariant);
  assertCrossRecordInvariants(entityName, data, id, current);
  assertAccountManagement(entityName, data, current, actor);
  const accountRefusal = accountMutationRefusal(domainPlan, entity, current, data, actor, rowsOf);
  if (accountRefusal) throw new DomainRepositoryError('FORBIDDEN', accountRefusal);
  const result = domainDatabase
    .prepare(
      'UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ? AND version = ?',
    )
    .run(JSON.stringify(data), Date.now(), entityName, id, expectedVersion);
  if (result.changes !== 1) {
    throw new DomainRepositoryError('CONFLICT', 'Record version conflict');
  }
  syncAccountTenant(entityName, id, data);
  audit(actor, entityName, id, 'record_action', values);
  const updated = read(entityName, id);
  if (!updated) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
  synchronousWriteHook(businessRules.afterUpdate, () =>
    businessRules.afterUpdate?.(ruleSnapshot(updated), writeRuleContext(entityName, actor, current)));
  return updated;
}

export function recordFromRow(row: Record<string, unknown>): StoredDomainRecord {
  const data = JSON.parse(String(row.data)) as Record<string, unknown>;
  return {
    ...data,
    ...(data.version === undefined ? {} : { releaseVersion: data.version }),
    id: String(row.id),
    version: Number(row.version),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    ...(row.owner_id == null ? {} : { _ownerId: String(row.owner_id) }),
    ...(row.tenant_id == null ? {} : { _tenantId: String(row.tenant_id) }),
  };
}

// The transitions and commands this actor may run *on this row*.
//
// Both are record-dependent on the server — `recordTransitionAllowed` narrows by the
// transition's own `ownerOnly` and by this role's read scope, and `recordActionAllowed`
// delegates to it for a command that performs a transition. The client had neither fact:
// `permissions.transitions` and `permissions.actions` are per entity, so an `ownerOnly`
// step was drawn on every row and refused on the ones that were not the reader's.
//
// The answer is stamped, never the inputs. `_ownerId` stays stripped: handing the client
// the ownership and letting it re-derive the rule is a second implementation of the rule,
// which is the thing that drifts.
// Every machine the entity declares, not one of them. An entity may carry more than one
// state field, and `action-state-machine-resolution.test.mjs` refuses any new path that
// takes `stateMachines.find(… entity === entityName)` — picking by declaration order is a
// resolved defect with its own resolver. There is no machine to pick here: this reports
// what the row allows, so it reports it for all of them.
function rowTransitions(entityName: string, actor: DomainActor, record: StoredDomainRecord) {
  const machines = domainPlan.stateMachines.filter(item => item.entity === entityName);
  if (machines.length === 0) return undefined;
  return machines.flatMap(machine => {
    const from = String(record[machine.field] ?? '');
    return machine.transitions
      .filter(item => item.from.includes('*') || item.from.includes(from))
      .filter(item => recordTransitionAllowed(domainPlan, entityName, item, actor, record))
      .map(item => item.to);
  });
}

/**
 * Whether this command is worth drawing on this row — as opposed to whether this role
 * holds it, which `recordActionAllowed` answers.
 *
 * Both refusals below are the server's already; this is the half that keeps the button
 * from being drawn in front of them. `recordActionAllowed` cannot answer either, and not by
 * oversight: it returns `true` outright for a role with `access: '*'`, which is right for a
 * *grant* — an administrator holds every command — and wrong for these two, which are facts
 * about the record rather than about the role. Measured on a running product before this
 * existed: an admin's own candidate, and a candidate already 已录用, both listed
 * `submit_Candidate_approval_policy` in `_actions` while the server refused the press.
 */
/**
 * The draw-time half of the gate, on this record.
 *
 * The decision is `approvalGateRefusal`, which is a pure function of the plan and so is
 * testable for what it decides; what is left here is the half that needs storage — reading
 * the row an `approverField` points at, to answer whether the person at the keyboard is
 * the approver it names.
 */
function actionApprovalWouldRefuse(
  entityName: string,
  actor: DomainActor,
  record: StoredDomainRecord,
  actionId: string,
): boolean {
  return approvalGateRefusal(
    domainPlan,
    entityName,
    actionId,
    actor.role,
    unrestrictedRole(domainPlan, actor.role),
    policy => {
      const named = namedApproverIs(entityName, policy, record, actor);
      return {
        actorId: actor.id,
        ...(record._ownerId ? { ownerId: String(record._ownerId) } : {}),
        ...(named === undefined ? {} : { isNamedApprover: named }),
      };
    },
  ) !== null;
}

function actionOfferable(
  entityName: string,
  actor: DomainActor,
  record: StoredDomainRecord,
  actionId: string,
): boolean {
  // Before the state walk, because a gate-only command moves no state and the walk would
  // pass it through untouched.
  if (actionApprovalWouldRefuse(entityName, actor, record, actionId)) return false;
  const targets = actionStateTargets(domainPlan, entityName, actionId);
  if (targets.length === 0) return true;
  // Nothing moves a finished record. A command with no state effect at all is left alone:
  // printing or exporting a closed record is exactly what people do with one.
  if (closedBy(machinesFor(entityName), record)) return false;
  // And nothing skips a step. The lifecycle's own order, read from where this record
  // stands -- see `actionStateMovesReachable` for the blocker that measured its absence.
  if (!actionStateMovesReachable(
    domainPlan, entityName, actionId, record,
    field => resolveActionStateMachine(domainPlan, entityName, field),
  )) return false;
  return !targets.some(target =>
    approvalWouldRefuse(domainPlan, entityName, actor, record, target.to));
}

function rowActions(entityName: string, actor: DomainActor, record: StoredDomainRecord) {
  const declared = domainPlan.actions.filter(item => item.entity === entityName);
  if (declared.length === 0) return undefined;
  return declared
    .filter(item => recordActionAllowed(domainPlan, entityName, item.id, actor, record)
      && actionOfferable(entityName, actor, record, item.id))
    .map(item => item.id);
}

// What the client is allowed to see of a stored row — including, per row, what this actor
// may do to it.
//
// `_canUpdate` / `_canDelete` are computed by the same `allowed()` the mutations
// themselves go through, so the page and the server cannot answer differently. Without
// them the client had one answer per *entity*: `manusDomain.actor` returns
// `permissions[entity]`, and a role whose grant is a row scope — `"record.spender ==
// user.id"`, which is how a payload says 「members manage their own expenses」 — collapsed
// to a single boolean there. Every row then drew 编辑 and 删除, on records the server would
// refuse. An acceptance review of a generated household product recorded it as 「成员…仍能
// 编辑、删除所有人的费用，没有落实"仅管理自己的费用"」.
//
// Stamped on every row rather than only on scoped ones: a flag that is present sometimes
// is a flag every reader has to know the absence rule for, and `true`/`false` grants
// answer this cheaply anyway.
// Enough of the value to recognise a record by, and not enough to reach the person: a
// Chinese mobile number reads 138****7924, which is how every operations console in this
// market writes it. Anything else keeps its first character and its length is not implied —
// a mask that preserved length would leak it.
function maskRestricted(value: string): string {
  const digits = value.replace(/\D/gu, '');
  if (digits.length >= 7 && digits.length <= 15) {
    return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
  }
  return `${value.slice(0, 1)}****`;
}

export function projectRecordFields<T extends Record<string, unknown>>(
  record: T,
  declaredFieldNames: readonly string[],
  readableFields: true | readonly string[],
  sensitiveFieldNames: readonly string[] = [],
): T {
  const result = { ...record };
  const allowed = readableFields === true ? null : new Set(readableFields);
  const sensitive = new Set(sensitiveFieldNames);
  for (const name of declaredFieldNames) {
    if (sensitive.has(name) || (allowed && !allowed.has(name))) delete result[name];
  }
  return result;
}

function secretFieldsOf(entity: DomainEntity): string[] {
  const fields = entity.fields.filter(field => field.sensitive === true).map(field => field.name);
  const passcode = accountSubjectEntityNames(domainPlan).has(entity.name) ? passcodeFieldOf(entity) : null;
  return passcode ? [...new Set([...fields, passcode])] : fields;
}

function withoutSecrets<T extends Record<string, unknown>>(entity: DomainEntity, record: T): T {
  return projectRecordFields(record, entity.fields.map(field => field.name), true, secretFieldsOf(entity));
}

function projectReadableRecord(
  record: DomainRecord,
  entityName: string,
  actor: DomainActor,
): DomainRecord {
  const entity = entityPlan(entityName);
  const fields = entity.fields;
  const secrets = secretFieldsOf(entity);
  const projected = projectRecordFields(
    record,
    fields.map(field => field.name),
    readableFieldsFor(actor, entityName),
    secrets,
  );
  const readable = readableFieldsFor(actor, entityName);
  const visibleFields = fields.filter(field => !secrets.includes(field.name) && (readable === true || readable.includes(field.name)));
  const derived = valueTemplateFields(visibleFields, {
    actor, record: projected, now: Date.now(), app: { publicUrl: publicAppUrl() },
  });
  if (!record._canUpdate && !record._canDelete && !allowed(actor, entityName, 'create')) {
    for (const field of visibleFields) {
      const value = derived[field.name];
      if (field.restricted && typeof value === 'string' && value.trim()) derived[field.name] = maskRestricted(value);
    }
  }
  return { ...projected, ...derived };
}

function createFieldsFor(entityName: string, actor: DomainActor): readonly string[] | undefined {
  if (roleDefinition(actor.role)?.access === '*') return undefined;
  const grant = (roleDefinition(actor.role)?.entities as Record<string,Record<string,unknown>> | undefined)?.[entityName];
  return Array.isArray(grant?.createFields) ? grant.createFields.filter((field): field is string => typeof field === 'string') : undefined;
}
function relatedCreateFields(entityName:string, actor:DomainActor): Record<string,readonly string[]> {
 const fields:Record<string,readonly string[]>={};
 for(const child of domainPlan.entities) for(const field of child.fields) if(relationTargetOf(field)===entityName){const allowed=createFieldsFor(child.name,actor);if(allowed)fields[`${child.name}.${field.name}`]=allowed;}
 return fields;
}
function relatedCreateCapabilities(entityName: string, record: StoredDomainRecord, actor: DomainActor): Record<string, boolean> | undefined {
  if (!(businessRules as MutationAuthorizationRules).authorizeMutation) return undefined;
  const capabilities: Record<string, boolean> = {};
  for (const child of domainPlan.entities) for (const field of child.fields) {
    if (relationTargetOf(field) !== entityName) continue;
    capabilities[`${child.name}.${field.name}`] = mutationAuthorized(allowed(actor, child.name, 'create'), businessRules as MutationAuthorizationRules, {
      entity: child.name, operation: 'create', actor, input: { [field.name]: record.id }, phase: 'capability',
    });
  }
  return capabilities;
}

function publicRecord(
  record: StoredDomainRecord,
  entityName: string,
  actor: DomainActor,
  deferProjection = false,
): DomainRecord {
  const { _ownerId: _discardedOwnerId, _tenantId: _discardedTenantId, ...result } = record;
  // A credential does not leave the server. This is the one boundary every read crosses —
  // `list`, `get` and `runQuery` all end here — and it was
  // handing back 访问秘钥Secret and 访问签名Sign/访问Code in full while the form above them
  // rendered dots: a review scored it 「集成凭据在API层明文下发…前端掩码不能代替服务端脱敏」.
  // The key is dropped rather than masked, so nothing can round-trip a mask back into
  // storage; an update merges over the stored row and `normalizeData` below drops an empty
  // submission of a sensitive field, so an operator who saves without retyping keeps the value.
  // Once each. This runs per row of every list, and both of these walk the entity's
  // transitions — computing them inside the spread as well as in the test beside it would
  // be the same work twice on the hot path.
  // The record's own arithmetic, computed here rather than stored. `publicRecord` is the
  // one boundary every read crosses, so a 人均 or a 余额 cannot be stale behind an edit:
  // there is nothing to be stale. Assigned before the authority fields below so a formula
  // can never overwrite one, and read from `result`, which is the row as it now stands.
  //
  // One pass, not a dependency graph: a formula naming another formula's column reads the
  // stored value (usually absent) and yields `null`. Chained derivations are a contract
  // shape this pipeline has never produced, and guessing at an evaluation order is how a
  // read starts depending on field declaration order.
  Object.assign(result, formulaValuesFor(entityPlan(entityName).fields, result));
  const transitions = rowTransitions(entityName, actor, record);
  const actions = rowActions(entityName, actor, record);
  const canUpdate = allowed(actor, entityName, 'update', record);
  const canDelete = allowed(actor, entityName, 'delete', record);
  const createRelated = relatedCreateCapabilities(entityName, record, actor);
  // A phone number is not a credential and the two need different answers. Dropping the key
  // (what `sensitive` does above) is right for a secret nobody reads back, and wrong here:
  // 客户电话 is the column a 预订员 picks up the phone from, and a product that blanks it for
  // everybody has satisfied a review by deleting the job. So the request's own
  // 敏感级别 `restricted` is enforced *per actor*, on the one distinction the contract can
  // already answer: whoever may write this record works it and reads the value whole;
  // whoever may only read it is reading a report, and a report does not need the digits.
  //
  // Measured on a 38-entity hotel console: 18 restricted fields, and the roles this masks
  // for are exactly the ones an acceptance review named — 「分析员、财务等角色拥有明显过宽的
  // 创建、更新或删除权限」 beside 「27 个电话类字段…没有按角色脱敏」.
  if (!canUpdate && !canDelete && !allowed(actor, entityName, 'create')) {
    for (const field of entityPlan(entityName).fields) {
      if (field.restricted !== true) continue;
      const value = (result as Record<string, unknown>)[field.name];
      if (typeof value === 'string' && value.trim() !== '') {
        (result as Record<string, unknown>)[field.name] = maskRestricted(value);
      }
    }
  }
  const response = {
    ...result,
    _canUpdate: canUpdate,
    ...(createRelated === undefined ? {} : { _createRelated: createRelated, _createRelatedFields: relatedCreateFields(entityName,actor) }),
    _canDelete: canDelete,
    // Absent where the entity declares no lifecycle and no commands, so a record with
    // nothing to say about them carries nothing, and the client's fallback to the entity
    // answer stays the ordinary path rather than a special case.
    ...(transitions === undefined ? {} : { _transitions: transitions }),
    ...(actions === undefined ? {} : { _actions: actions }),
  };
  return deferProjection ? response : projectReadableRecord(response, entityName, actor);
}

/**
 * The `rollup` columns of a batch of records, filled in.
 *
 * On the batch rather than on the row: `publicRecord` runs once per record of every list,
 * and reading the children there would be one query per row per rollup — the shape that
 * turns a 200-row page into 400 reads. Here each declaration reads its child entity once
 * and every parent is answered from that one pass.
 *
 * Applied after `publicRecord`, so a rollup lands on the object the client receives and
 * never on the stored row: a total that was written down is a second source of truth, and
 * it is stale the moment somebody edits a line.
 *
 * 整趟包在 `withPinnedNow` 里,所以一份列表里每一行的 `$now` 是**同一个**瞬时。没有它的时候
 * 一致性只到「每行内部一致」:`formulaValuesFor` 各自钉一次,于是恰好跨过午夜的那一趟里前几行
 * 算今天、后几行算明天,而同一列「已逾期天数」在同一屏上差一天。
 *
 * 这里包得住,是因为这一整趟是**同步**的 —— `withPinnedNow` 的钉子是一个模块级变量,跨不过
 * `await`,而这个函数从头到尾没有一个 `await`:`rowsOf` 走的是 better-sqlite3 的同步 prepare,
 * 求值器里没有 I/O。一个 `async` 回调会在第一次 `await` 时解钉,包出来的是一个假的保证 ——
 * 读者以为有跨行一致性而实际没有,那比不包更糟。
 */
// 链式合计的递归深度。3 层够用(行项 → 工作者行 → 周表),而一个环形声明在这里停住,
// 不是把一次读挂死。
const ROLLUP_DEPTH_LIMIT = 3;
let rollupDepth = 0;

function calculateRollups<T extends Record<string, unknown>>(
  entityName: string,
  stored: readonly StoredDomainRecord[],
  published: T[],
): T[] {
  if (published.length === 0) return published;
  const entity = entityPlan(entityName);
  const rollups = rollupsOf(entity);
  const lookups = lookupsOf(entity);
  return withPinnedNow(() => {
    for (const rollup of rollups) {
      // A declaration naming an entity this contract does not have is left alone rather than
      // throwing: the column then reads exactly as it did before rollups existed, and
      // `derive` is where a bad reference gets reported.
      if (!domainPlan.entities.some(item => item.name === rollup.spec.entity)) continue;
      const childFields = entityPlan(rollup.spec.entity).fields;
      const children = rowsOf(rollup.spec.entity).map(row => ({ ...row, ...formulaValuesFor(childFields, row) }));
      // 一个合计之上的合计:周表的「工时合计」加的是每个工作者行的「本周工时」,而后者自己
      // 也是一个 rollup —— 读时算出来的,库里没有这一列。子行只补过 `formula` 时,被加的是
      // 一列 `undefined`,总数恒 0,而每一道静态门都是绿的:声明对、渲染对、子行上的数也对,
      // 只有父行那一格永远是零。和 `formula` / lookup 同一条理由,同一个位置补。
      //
      // 只在这条合计真的读到子实体的一个 rollup 列时才递归,深度封顶:A 合计 B、B 合计 A 的
      // 一对声明不能让一次读进入无限递归。`withPinnedNow` 只有最外层钉时刻,嵌套安全。
      if (typeof rollup.spec.field === 'string'
        && rollupDepth < ROLLUP_DEPTH_LIMIT
        && rollupsOf(entityPlan(rollup.spec.entity)).some(item => item.name === rollup.spec.field)) {
        rollupDepth += 1;
        try {
          calculateRollups(rollup.spec.entity, children as unknown as StoredDomainRecord[], children);
        } finally {
          rollupDepth -= 1;
        }
      }
      // 子行的 `where` 可以问它**自己的单据**的状态。
      //
      // 「只统计已批准单据下的行项」是条件聚合里最常见的那一种 —— 已批准的分录、已确认的
      // 订单、已入账的凭证 —— 而它问的那一列不长在子行上,长在子行指向的那一行上。
      // `lookupField` 早就能把那一列取过来,但这里的子行只补过 `formula`,没补过 lookup,
      // 于是那一列在 `counted` 眼里恒为 `undefined`:`equals` 永远不成立,合计恒为 0;
      // `notIn` 永远成立,`where` 等于没写。两种都是静默的错数字。
      //
      // 只在 `where` 真的问到一个 lookup 列时才去读目标表 —— 没问到的产品一次读都不多。
      const askedColumn = rollup.spec.where?.field;
      for (const lookup of lookupsOf({ fields: childFields })) {
        if (lookup.name !== askedColumn) continue;
        if (!domainPlan.entities.some(item => item.name === lookup.spec.entity)) continue;
        const via = entityPlan(lookup.spec.entity);
        const targets = rowsOf(lookup.spec.entity)
          .map(row => ({ ...row, ...formulaValuesFor(via.fields, row) }));
        const looked = lookupValuesFor(lookup.spec, children, via.primaryField, targets);
        for (const child of children) {
          const value = looked.get(String(child.id ?? ''));
          if (value !== undefined) (child as Record<string, unknown>)[lookup.name] = value;
        }
      }
      const values = rollupValuesFor(rollup.spec, stored, entity.primaryField, children);
      for (const record of published) {
        const value = values.get(String(record.id ?? ''));
        if (value !== undefined) (record as Record<string, unknown>)[rollup.name] = value;
      }
    }
    // 出向查找,在合计之后、补算算式之前。顺序是硬要求:查来的值要能当算式的操作数 ——
    // 「金额 × 汇率」里的汇率住在另一张表上,而 `formula` 只读 `record[name]`,也就是本行自己的
    // 列。查完再算,那一列才写得出来;反过来就只能得到一列 `null`。
    //
    // 同一条批量纪律:每条声明把目标表读一次、索引一次,之后每一行是一次 Map 命中。按行去查
    // 就是 rollup 那一侧专门避开的形状 —— 一份 200 行的列表变成 200 次读。
    for (const lookup of lookups) {
      if (!domainPlan.entities.some(item => item.name === lookup.spec.entity)) continue;
      const target = entityPlan(lookup.spec.entity);
      // 目标行也先算一趟算式:被查的那一列自己可能是一个 formula(单价表上的「含税单价」),
      // 而一个没算过的目标行会把它交出成空 —— 和子行那一侧同一个理由。
      const targets = rowsOf(lookup.spec.entity)
        .map(row => ({ ...row, ...formulaValuesFor(target.fields, row) }));
      const values = lookupValuesFor(lookup.spec, published, target.primaryField, targets);
      for (const record of published) {
        const value = values.get(String(record.id ?? ''));
        if (value !== undefined) (record as Record<string, unknown>)[lookup.name] = value;
      }
    }
    // 合计之后再算一遍算式。`publicRecord` 里已经算过一趟,而那一趟发生在 rollup 之前,所以
    // 一条 `剩余 = 预算 − 已花` 在那里读到的「已花」还是空的,诚实地给了 `null` —— 那是一列
    // 本来算得出来的空。这一行只补引用了合计的那些:同一个函数,同一趟语义,换一个时机。
    //
    // 「剩余 / 使用率 / 是否超支」正是被判 0.40(权重 20%)的那一项要的三个数,而它们的操作数
    // 无一例外是一个 rollup。
    //
    // 查找也进这道门:一个只声明了 `lookupField`、没声明 `rollup` 的实体(汇率表那一类:一列
    // 引用加一句 `金额 × 汇率`)在只看 `rollups.length` 的门前会被挡在外面,于是查来的汇率
    // 永远不是任何算式的操作数 —— 接了线却没有出口。
    if (rollups.length > 0 || lookups.length > 0) {
      for (const record of published) {
        Object.assign(record, formulaValuesFor(entity.fields, record as Record<string, unknown>));
      }
    }
    return published;
  });
}

function withRollups(
  entityName: string,
  stored: readonly StoredDomainRecord[],
  published: DomainRecord[],
  actor: DomainActor,
): DomainRecord[] {
  // All populated public responses cross this boundary, including tables without rollups.
  return calculateRollups(entityName, stored, published)
    .map(record => projectReadableRecord(record, entityName, actor));
}

function readableStoredRecords(entityName: string, actor: DomainActor): StoredDomainRecord[] {
  const rows = domainDatabase
    .prepare('SELECT * FROM manus_records WHERE entity = ? ORDER BY updated_at DESC')
    .all(entityName) as Array<Record<string, unknown>>;
  return rows.map(recordFromRow).filter(record => allowed(actor, entityName, 'read', record));
}

// Every stored row of an entity, permission checks not applied. Only `actorSubject`
// calls it, and only for the one row the caller already owns -- see the note there.
/**
 * 别的实体里，通过**必填**关系指着这一行的记录：按实体计数，给删除前的引用完整性检查用。
 * 关系值有两种形状（行 id / 目标的 primaryField），两个都认，与 `relatedRow` 同一条惯例。
 */
function referencingRows(entityName: string, record: StoredDomainRecord): { entity: string; label: string; count: number }[] {
  const identity = entityPlan(entityName).primaryField;
  const identityValue = identity ? record[identity] : undefined;
  const matches = (value: unknown) => value === record.id
    || (typeof identityValue === 'string' && identityValue !== '' && value === identityValue);
  const out: { entity: string; label: string; count: number }[] = [];
  // 随父记录一起被看见的子记录（评论、附件）不算引用者：它们的可见性本来就跟着父记录走
  // —— `referenceFrom` 声明的，或者某个角色对它的授权写着 `parentScope: <这条关系>`
  // （`parent-scoped-comments` 那套语义）—— 父记录没了它们也就不再出现，这是既有的级联。
  // 挡住的是**独立存在**的记录指着这一行：活动指着客户、合同指着预算。
  const parentScoped = new Set<string>();
  for (const policy of domainPlan.policies) {
    if (policy.kind !== 'role') continue;
    const grants = (policy.definition as { entities?: Record<string, { parentScope?: unknown }> }).entities ?? {};
    for (const [child, grant] of Object.entries(grants)) {
      if (grant && typeof grant === 'object' && typeof grant.parentScope === 'string') parentScoped.add(`${child}:${grant.parentScope}`);
    }
  }
  for (const other of domainPlan.entities) {
    const required = other.fields.filter(field =>
      field.logicalType === 'relation' && field.relation === entityName && field.nullable === false
      && field.referenceFrom === undefined && !parentScoped.has(`${other.name}:${field.name}`));
    if (required.length === 0) continue;
    let count = 0;
    for (const row of rowsOf(other.name)) {
      if (required.some(field => matches(row[field.name]))) count += 1;
    }
    if (count > 0) out.push({ entity: other.name, label: other.label ?? other.name, count });
  }
  return out;
}

function rowsOf(entity: string): StoredDomainRecord[] {
  return (domainDatabase
    .prepare('SELECT * FROM manus_records WHERE entity = ?')
    .all(entity) as Array<Record<string, unknown>>).map(recordFromRow);
}

function read(entity: string, id: string): StoredDomainRecord | undefined {
  const row = domainDatabase
    .prepare('SELECT * FROM manus_records WHERE entity = ? AND id = ?')
    .get(entity, id) as Record<string, unknown> | undefined;
  return row ? recordFromRow(row) : undefined;
}

// The other identifier a record has: the value of its `primaryField`.
//
// Stored ids are `randomUUID()` on create and `initial-<entity>-<n>` in the seed, and
// neither is what a product puts in a link. A shared due-diligence report is
// `/reports/BG-HD-2026-0815` -- its 报告编号, the entity's `primaryField`, and the only
// identifier this business has a name for. `get` answered that with NOT_FOUND, the page
// held the branch it renders while the record is absent, and the route was a permanent
// `正在加载尽调报告...` in a delivered app. Reading the identity here means a detail route
// may carry either one.
//
// Exactly one match counts. A `primaryField` that repeats is not an identifier, and
// answering with the first of several would make the page depend on insertion order.
function readByIdentity(entity: DomainEntity, value: string): StoredDomainRecord | undefined {
  if (!value || !entity.primaryField) return undefined;
  const matched = (domainDatabase
    .prepare('SELECT * FROM manus_records WHERE entity = ?')
    .all(entity.name) as Array<Record<string, unknown>>)
    .map(recordFromRow)
    .filter(record => String(record[entity.primaryField] ?? '') === value);
  return matched.length === 1 ? matched[0] : undefined;
}

export function applyCreateGeneratedFields(
  entity: DomainEntity,
  input: Record<string, unknown>,
  // `number | string` because a document number is not always a number: see
  // `nextAutonumber`, which continues the shape the column is already written in.
  resolveAutonumber: (field: DomainEntity['fields'][number]) => number | string,
): Record<string, unknown> {
  const result = { ...input };
  for (const field of entity.fields) {
    if (field.sourceType !== 'autonumber') continue;
    if (!field.autonumberFormat && !isMissingRequiredValue(result[field.name])) continue;
    result[field.name] = resolveAutonumber(field);
  }
  return result;
}

// The next serial in the sequence this column already holds — its shape included.
//
// This read `Number(stored)` and returned a bare integer, which is two failures against a
// seeded product. `demo-fixtures` writes a document number the way a business writes one,
// `JA-0001` through `JA-0012`; `Number('JA-0001')` is `NaN`, so every seeded row was skipped
// and the counter restarted at 1. The first record a person created was `1`, in the first
// column of a list whose other twelve rows read `JA-00xx` — a column that looks like two
// products, and a 单号 nobody can quote.
//
// So the tail is read as the number and the surrounding text is carried forward: the prefix
// the seed chose, and its zero padding. A column with nothing in it yet has no shape to
// continue and gets the bare integer it always did.
const AUTONUMBER_SHAPE = /^(.*?)(\d+)$/u;

// The reservation key a number lives under. `scope` names a counter shared across columns;
// `scopeBy` partitions that counter by the value of one field on the record — «报价编号按城市
// 独立序列»: Macaé counts COT-0001, COT-0002… and Piracicaba its own COT-0001. Without the
// partition every city would draw from one series and the request's rule is silently broken.
function autonumberReservationScope(entityName: string, fieldName: string, format: AutonumberFormat | undefined, partition: string | null): string {
  const base = format?.scope || `${entityName}.${fieldName}`;
  return partition === null ? base : `${base}|${partition}`;
}

function autonumberPartitionOf(format: AutonumberFormat | undefined, record: Record<string, unknown> | undefined): string | null {
  if (!format?.scopeBy) return null;
  const value = record?.[format.scopeBy];
  return value === undefined || value === null ? '' : String(value);
}

function nextAutonumber(entityName: string, fieldName: string, record?: Record<string, unknown>): number | string {
  const format = entityPlan(entityName).fields.find(field => field.name === fieldName)?.autonumberFormat;
  // Self-contained on purpose: `tests/autonumber-allocation.test.mjs` lifts this one function's
  // source into a vm with stubs, so the partition helpers are local copies of the module-level
  // ones `purge` uses (same two lines; keep them in step).
  // A relation column holds the target's id when a form wrote the row and the target's identity
  // string when the seeder did (`relation-write.ts` accepts both), so «same city» has to be read
  // through the target: either spelling of Piracicaba is the one partition, or a seeded
  // COT-0007 and a typed COT-0001 would share a city and a number.
  const partitionOf = (spec: { scopeBy?: string } | undefined, data: Record<string, unknown> | undefined): string | null => {
    if (!spec?.scopeBy) return null;
    const value = data?.[spec.scopeBy];
    if (value === undefined || value === null || value === '') return '';
    const raw = String(value);
    const column = entityPlan(entityName).fields.find(field => field.name === spec.scopeBy);
    const target = typeof column?.relation === 'string' ? column.relation
      : (column?.relation as { entity?: string } | undefined)?.entity
        ?? ((domainPlan as { relations?: Array<{ sourceEntity?: string; sourceField?: string; targetEntity?: string }> }).relations ?? [])
          .find(relation => relation.sourceEntity === entityName && relation.sourceField === spec.scopeBy)?.targetEntity;
    if (!target) return raw;
    const targetEntity = domainPlan.entities.find(candidate => candidate.name === target);
    const rows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(target) as Array<{ id: string; data: string }>;
    const hit = rows.find(row => row.id === raw)
      ?? rows.find(row => targetEntity?.primaryField && String((JSON.parse(row.data) as Record<string, unknown>)[targetEntity.primaryField] ?? '') === raw);
    return hit ? hit.id : raw;
  };
  const partition = partitionOf(format, record);
  const sharedScope = format?.scope || `${entityName}.${fieldName}`;
  const scope = partition === null ? sharedScope : `${sharedScope}|${partition}`;
  const members = format?.scope ? domainPlan.entities.flatMap(entity => entity.fields
    .filter(field => field.sourceType === 'autonumber' && field.autonumberFormat?.scope === sharedScope)
    .map(field => ({ entity: entity.name, field: field.name, scopeBy: field.autonumberFormat?.scopeBy ?? null }))) : [{ entity: entityName, field: fieldName, scopeBy: format?.scopeBy ?? null }];
  const existing: unknown[] = [];
  for (const member of members) {
    const rows = domainDatabase.prepare('SELECT data FROM manus_records WHERE entity = ? UNION ALL SELECT snapshot AS data FROM manus_trash WHERE entity = ?')
      .all(member.entity, member.entity) as Array<{ data: string }>;
    for (const row of rows) {
      const data = JSON.parse(row.data) as Record<string, unknown>;
      // Only rows in the same partition count: another city's COT-0007 says nothing about ours.
      if (partition !== null && member.scopeBy && partitionOf({ scopeBy: member.scopeBy }, data) !== partition) continue;
      existing.push(data[member.field]);
    }
  }
  existing.push(...(domainDatabase.prepare('SELECT value FROM manus_autonumber_reservations WHERE scope = ?')
    .all(scope) as Array<{ value: string }>).map(row => row.value));
  const remember = (value: number | string) => {
    domainDatabase.prepare('INSERT INTO manus_autonumber_reservations(scope,value) VALUES(?,?)').run(scope, String(value));
    return value;
  };
  // 前缀里的 `{city}` 换成这条记录的值：两个分区各自从 0001 起，主字段值却不能撞车
  // （`Macaé-0001` / `Piracicaba-0001`），否则第二座城市的第一张单就是一个重复的标识。
  const shaped = format && partition !== null ? partitionedFormat(format, record ?? {}) : format;
  const formatted = formattedAutonumber(existing, shaped);
  if (formatted !== undefined) return remember(formatted);
  let highest = 0;
  let shape: { prefix: string; width: number } | null = null;
  for (const stored of existing) {
    if (stored === null || stored === undefined || stored === '') continue;
    const matched = AUTONUMBER_SHAPE.exec(String(stored));
    if (!matched) continue;
    const value = Number(matched[2]);
    if (!Number.isFinite(value) || value < highest) continue;
    highest = value;
    // The highest row's own shape, so a column that has been written in two shapes
    // continues the one the latest number was written in rather than an arbitrary row's.
    shape = { prefix: matched[1], width: matched[2].length };
  }
  const next = highest + 1;
  if (!shape || (shape.prefix === '' && shape.width === 1)) return remember(next);
  return remember(`${shape.prefix}${String(next).padStart(shape.width, '0')}`);
}

// `authored` 是 `business-rules.ts` 的 beforeCreate / beforeUpdate **自己写上去**的那些列(值与客户端
// 送来的不同)。一条规则把工单派给本账户的一个内部成员,而开工单的客户按授权读不到那个人的行 ——
// 「引用的行要对操作者可读」这半句是防客户端指向别人的记录,不是防服务端自己派单。实测一份客服
// 平台:自动派单的 `responsavel` 被判 `reference is unavailable`,产品测试整条红。行必须存在照旧。
function assertWritableRelations(entity: DomainEntity, input: Record<string, unknown>, actor: DomainActor, current?: StoredDomainRecord, authored: ReadonlySet<string> = new Set()) {
  const subject = actorSubject(domainPlan, actor, rowsOf);
  const subjectDeclaration = roleDefinition(actor.role)?.subject as { tenantField?: string } | undefined;
  const tenantField = subject && subjectDeclaration?.tenantField
    ? entityPlan(subject.entity).fields.find(field => field.name === subjectDeclaration.tenantField) : undefined;
  const tenantEntity = tenantField && relationTargetOf(tenantField);
  const subjectRecord = subject && read(subject.entity, subject.id);
  // This permits referencing the verified subject tenant, never reading its settings.
  const ownTenantReference = (target: string, row: Record<string, unknown>) => !!tenantField
    && tenantEntity === target && row.id === actor.tenantId
    && subjectRecord?.[tenantField.name] === actor.tenantId;
  const problem = relationWriteProblem(entity.fields, input, current,
    (target, reference, field) => {
      if (Object.hasOwn(field, 'referenceFrom')) return read(target, reference);
      const targetEntity = entityPlan(target);
      return rowsOf(target).find(row => row.id === reference || String(row[targetEntity.primaryField]) === reference);
    },
    (target, row, field) => Object.hasOwn(field, 'referenceFrom')
      ? inheritedReferenceAllowed({
        entity, field: field as DomainField, values: { ...current, ...input }, target: row as StoredDomainRecord,
        tenantId: actor.tenantId, tenantField: subjectDeclaration?.tenantField, tenantEntity: directReferenceTarget(tenantField ?? undefined),
        subject: subjectRecord ?? undefined, current, entityOf: entityPlan, read,
        canManage: (parentEntity, parent) => allowed(actor, parentEntity, 'read', parent)
          && allowed(actor, parentEntity, 'update', parent)
          && mutationAuthorized(true, businessRules as MutationAuthorizationRules, {
            entity: parentEntity, operation: 'update', actor, record: parent, input: {}, phase: 'mutation',
          }),
      })
      : authored.has(field.name)
        || (subject?.entity === target && subject.id === row.id)
        || ownTenantReference(target, row)
        || allowed(actor, target, 'read', row as StoredDomainRecord),
  );
  if (problem) throw new DomainRepositoryError('BAD_REQUEST', problem);
}

function writableData(entity: DomainEntity, input: Record<string, unknown>) {
  const known = new Set(entity.fields.map(field => field.name));
  const sensitive = new Set(secretFieldsOf(entity));
  const restricted = new Set(entity.fields.filter(field => field.restricted === true).map(f => f.name));
  return Object.fromEntries(Object.entries(input).filter(([name, value]) => {
    if (!known.has(name)) return false;
    // The other half of the redaction in `publicRecord`. Reads no longer carry a credential,
    // so the edit form opens with that box empty — and an update merges over the stored row,
    // which means submitting the empty box would erase the secret the operator never meant
    // to touch. An empty value for a sensitive field is "not retyped", not "cleared": it is
    // dropped from the write and the stored value stands. Clearing one is done by deleting
    // the connection, which is a decision with a control of its own.
    if (sensitive.has(name) && (value === '' || value === null || value === undefined)) return false;
    // And the same half for the mask. A restricted value leaves the server as 138****7924
    // for an actor that only reads the entity; anything that submits that string back is
    // returning what it was shown, not stating a new phone number, so the stored digits
    // stand. The write path this guards is narrow by construction — masking only happens
    // for an actor with no write verb — which is why it is a guard and not a repair.
    if (restricted.has(name) && typeof value === 'string' && /\*{4}/u.test(value)) return false;
    return true;
  }));
}

function normalizeData(entity: DomainEntity, input: Record<string, unknown>, partial: boolean) {
  const data = writableData(entity, input);
  if (!partial) {
    for (const field of entity.fields) {
      if (data[field.name] === undefined && field.default !== undefined) {
        data[field.name] = field.default;
      }
      const value = data[field.name];
      // 判据的理由(以及 `false` / `0` / `''` / `null` / `undefined` 各自的结论)写在
      // `unconditionalRequiredValueMissing` 上;编辑那一路读的就是那个函数。这里保持展开的
      // 写法,因为 `required-boolean-false-is-a-value` 那批用例按源码文本钉住这一支「不含
      // `value === false`」—— 那条断言正是这条缺陷的守卫,不该为了少写一行而绕过它。
      if (!field.nullable && (value === undefined || value === null
        || (typeof value === 'string' && value.trim() === ''))) {
        throw new DomainRepositoryError(
          'BAD_REQUEST',
          `${entity.name}.${field.name} is required`,
        );
      }
    }
    // 条件必填,在无条件必填之后、按送上来的整条记录算。`requiredWhen` 是一句 formula(1 = 必填):
    // 「我已确认扣除 2 个信用」在正文超过 70 字时必须为真;「失败原因」在结果是失败时必须有字。
    // 一个未勾选的复选框是 `false`,和空一样算缺 —— 确认没勾就是没确认,不是「填了个否」。
    // 表单在客户端把同一条算式算成 `required`,所以正常提交到不了这里;到了这里的是绕过表单的写。
    for (const field of entity.fields) {
      const condition = typeof field.requiredWhen === 'string' ? field.requiredWhen.trim() : '';
      if (condition === '' || evaluateFormula(condition, data) !== 1) continue;
      const value = data[field.name];
      if (value === undefined || value === null || value === false
        || (typeof value === 'string' && value.trim() === '')) {
        throw new DomainRepositoryError(
          'BAD_REQUEST',
          `${entity.name}.${field.name} is required when ${condition}`,
        );
      }
    }
  }
  // 必填之外的字段域校验在 `field-values.ts` 的 `fieldValueProblem` 里:类型(一个 `number` 列
  // 不再收 `"abc"` / `Infinity` / `1e309`)、日历分量、以及**载荷自己声明的界** —— `boundOf` 把
  // 字段顶层的 `min` / `max` 和另一种拼法都读了。这三样以前确实都只到浏览器,直接打 tRPC 就绕
  // 过去,但那已经是过去式;下面这行 `assertFieldValues` 就是它们的入口。改这段注释是因为它原来
  // 写着「类型一个字都不看」,而那句话会让下一个人把已经修好的东西再修一遍。
  // 拒绝发生在这里而不是写之后,「保持数据不变」说的就是这个位置。
  //
  // 状态机由 `field-values.ts` 自己去问 —— 见文件末尾 `useStateMachines` 那一句接线。一条
  // 生命周期走得到的终点未必也写在 `options` 里(受限的那条边通常只由 `transition` 走,界面上
  // 不该让人手选它),而把那种值判成「不是可选项之一」会让**受限的边根本走不到自己的授权
  // 检查** —— 抛出来的是一句错的话,而拦住它的理由本该是授权。
  assertFieldValues(entity, data);
  // 字段各自说得通之后,再问这条记录**整体**说不说得通 —— 「退款不超过已付」是两个合法的数字
  // 凑成的一句不合法的话,逐字段校验永远看不见它。声明得出、编译得进契约、而运行时一个读者都
  // 没有,是这条规则家族在此之前的全部状态(见 `record-invariants.ts`)。
  //
  // partial 的那一路自然落空:比不出来的子句一律不拒,所以一次部分更新不会因为「另一半没送来」
  // 被拦下。整条记录的那次检查在 `update` 里,对着合并之后的行做。
  const invariant = recordInvariantProblem(domainPlan, entity, data);
  if (invariant) throw new DomainRepositoryError('BAD_REQUEST', invariant);
  return data;
}

/**
 * What a write did to the values it was given: dropped, rewritten, or filled in.
 *
 * `manus_audit` records the row that was *stored*, which answers "what is there now" and
 * not "what happened to what I sent" — and the gap between those two is where a whole
 * class of defect lives silently. Three real ones, all found by hand-written probes
 * because nothing in the running product would say:
 *
 *   - a `record_created` workflow resolving `$record.id` before the id existed wrote
 *     `slug: null` over the operator's `slug: 'joao'`, and create returned 200;
 *   - an acceptance review reported 「"订金类型"显示为 ¥2,830」 — a value landing in a
 *     field that is not the one it belongs to;
 *   - `normalizeData` drops every key the entity does not declare, so a form or an
 *     import sending a misspelled field loses it with no error anywhere.
 *
 * Each is invisible from the outside: the request succeeds, the page re-renders, and the
 * only evidence is a value nobody typed. This makes the delta itself observable, so the
 * question "why is that field wrong" is answered by reading a line instead of by
 * reconstructing the write.
 *
 * Pure and exported so it can be asserted without a database.
 */
export function writeDelta(
  submitted: Record<string, unknown>,
  stored: Record<string, unknown>,
) {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const dropped: string[] = [];
  const rewritten: Array<{ field: string; sent: unknown; stored: unknown }> = [];
  for (const [field, sent] of Object.entries(submitted ?? {})) {
    // `id` is the row's key rather than one of its fields, and it is never stored in
    // `data` — reporting it as dropped on every single write would bury the real ones.
    if (field === 'id') continue;
    if (!Object.hasOwn(stored, field)) dropped.push(field);
    else if (!same(stored[field], sent)) rewritten.push({ field, sent, stored: stored[field] });
  }
  // Values the write produced on its own: an autonumber, a create workflow, a policy, a
  // field default. Named rather than diffed, because the interesting fact is *that* the
  // server authored them — the value itself is already in the row.
  const filled = Object.keys(stored).filter(field =>
    !Object.hasOwn(submitted ?? {}, field) && stored[field] !== undefined && stored[field] !== null);
  return { dropped, rewritten, filled };
}

// Development only, and deliberately.
//
// The line carries submitted values, which on a real tenant are somebody's name, phone or
// contract amount — exactly what `CLS` masking exists to keep out of places like this. A
// preview running on the author's own machine is the one context where seeing them is both
// safe and the entire point.
function reportWriteDelta(
  kind: 'create' | 'update',
  entity: string,
  recordId: string,
  submitted: Record<string, unknown>,
  stored: Record<string, unknown>,
) {
  if (process.env.NODE_ENV !== 'development') return;
  const definition = entityPlan(entity);
  const delta = writeDelta(withoutSecrets(definition, submitted), withoutSecrets(definition, stored));
  if (delta.dropped.length === 0 && delta.rewritten.length === 0 && delta.filled.length === 0) return;
  // One line, prefixed, so it is greppable out of a dev-server log that is mostly Vite.
  console.log(`MANUS_WRITE_DELTA ${JSON.stringify({ kind, entity, recordId, ...delta })}`);
}

function audit(actor: DomainActor, entity: string, recordId: string, action: string, detail: unknown) {
  const safeDetail = detail && typeof detail === 'object' && !Array.isArray(detail)
    ? withoutSecrets(entityPlan(entity), detail as Record<string, unknown>) : detail;
  domainDatabase
    .prepare(
      'INSERT INTO manus_audit (id, entity, record_id, action, actor_id, at, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(randomUUID(), entity, recordId, action, actor.id, Date.now(), JSON.stringify(safeDetail));
}

export function resolveCreateAuthority(
  input: Record<string, unknown>,
  actor: DomainActor,
  entityName?: string,
): { ownerId: string; tenantId: string | null } {
  const own = actor.tenantId;
  if (typeof own === 'string' && own !== '') return { ownerId: actor.id, tenantId: own };
  // 建的人没有租户(无租户的全权角色替人补录)时,子行沿必填关系继承宿主的租户 —— 与种子路径
  // `initialDataAuthority` 的 `own ?? inherited` 同一顺序。此前这里只取 actor.tenantId,于是
  // 管理员替业务员补的商品行盖着 NULL,业务员按租户读自己的单时一行都读不到。
  const inherited = entityName ? inheritedScopeOf({
    identity: scopeReferenceIdentity,
    entities: domainPlan.entities as unknown as readonly { name: string; fields: readonly Record<string, unknown>[] }[],
    entityName,
    data: input,
    policies: domainPlan.policies,
    read: (entity, reference) => read(entity, reference) ?? readByIdentity(entityPlan(entity), reference),
  }) : null;
  return { ownerId: actor.id, tenantId: inherited === null ? null : demoTenantIdentity(inherited) };
}

/**
 * The authority columns a newly created record carries.
 *
 * The scope column is the contract's to name, exactly as it is at seed time. This used to
 * write `tenantId` / `tenant` and nothing else, so a contract expressing this dimension as
 * a relation called `branch` -- and writing its only row-scoped grants as
 * `record.branch == user.tenantId` -- had every *created* row land with that column empty.
 * The row is then outside the creator's own scope: the operator presses save, the write
 * succeeds, and the record is invisible to the person who just made it. `initialDataAuthority`
 * closes the same hole on the seed path; this is the create path of the one root cause.
 *
 * `declaredScopeFields` is the seeder's reader, imported rather than retyped: a second
 * vocabulary of field names here is what produced this defect in the first place.
 *
 * Three bounds, all of them the same rule the `tenantId` / `tenant` pair already obeyed:
 * only a column the entity declares, only when the acting identity carries a scope, and
 * only when the submission left it blank -- a value the operator typed is theirs, not
 * this function's to overwrite.
 */
export function applyCreateAuthorityFields(
  entity: DomainEntity,
  input: Record<string, unknown>,
  actor: DomainActor,
  policies?: DomainPlan['policies'],
): Record<string, unknown> {
  const fieldNames = new Set(entity.fields.map(field => field.name));
  // An ownership column that is a *relation* holds a row reference, and the acting identity
  // (`persona-admin`, `acc-admin`, an OAuth subject) is not a row of the target entity: a
  // Lead whose 负责人 relation happened to be named `owner` was stamped with the actor id and
  // every create answered 400「owner: reference is unavailable」. So a relation column is
  // stamped only with the actor's own subject row, and only when the target is that entity
  // and the submission left it blank; a value the operator picked stands; anything else is
  // left alone -- the plain-text ownership columns keep the creator's id as before.
  const relationTarget = (name: string): string | null => {
    const field = entity.fields.find(item => item.name === name) as { relation?: unknown } | undefined;
    const relation = field?.relation;
    if (typeof relation === 'string') return relation;
    if (relation && typeof relation === 'object' && 'entity' in relation) return String((relation as { entity: unknown }).entity);
    return null;
  };
  const ownershipStamp = (name: string): Record<string, unknown> => {
    if (!fieldNames.has(name)) return {};
    const target = relationTarget(name);
    if (target === null) return { [name]: actor.id };
    const given = input[name];
    if (given !== undefined && given !== null && given !== '') return {};
    return actor.subjectEntity === target && typeof actor.subjectId === 'string' && actor.subjectId !== ''
      ? { [name]: actor.subjectId }
      : {};
  };
  // A column *named* tenant is not always the scope stamp either. A payments platform declares
  // `PaymentRequest.tenant` as a relation to its `Tenant` entity and the tenant role is a
  // subject of that entity; the stamp below wrote `actor.tenantId` -- the demo-tenant hash --
  // over the client's value and the subject binding's row id, and every create answered
  // 「tenant: reference is unavailable」. A relation keeps what the client and the binding wrote.
  const relationNames = new Set(entity.fields
    .filter(field => String(field.sourceType ?? '').toLowerCase() === 'relation' || String(field.logicalType ?? '').toLowerCase() === 'relation')
    .map(field => field.name));
  const stampable = (name: string) => fieldNames.has(name) && !relationNames.has(name);
  const declaredScope = actor.tenantId
    ? declaredScopeFields(policies).filter(
      field => fieldNames.has(field)
        && (input[field] === undefined || input[field] === null || input[field] === ''),
    )
    : [];
  return {
    ...input,
    ...ownershipStamp('ownerId'),
    ...ownershipStamp('owner'),
    ...ownershipStamp('createdBy'),
    ...(stampable('tenantId') && actor.tenantId
      ? { tenantId: actor.tenantId }
      : {}),
    ...(stampable('tenant') && actor.tenantId
      ? { tenant: actor.tenantId }
      : {}),
    // A declared scope column that is a *relation* takes the actor's tenant **row** — its id,
    // which the relation write resolves — never the normalised `demo-tenant-…` identity: that
    // spelling resolves to no row, so a form that left 经销商 to the server got 400
    // `dealer: reference is unavailable`. Unresolvable stays unstamped rather than wrong.
    ...Object.fromEntries(declaredScope.flatMap(field => {
      if (!relationNames.has(field)) return [[field, actor.tenantId]];
      const row = actorTenantRow(actor);
      const target = relationTarget(field);
      return row && (target === null || row.entity === target) ? [[field, row.id]] : [];
    })),
  };
}

export function prepareCreateData(
  plan: DomainPlan,
  entity: DomainEntity,
  input: Record<string, unknown>,
  actor: DomainActor,
  // See `nextAutonumber`: a document number carries the shape the column is written in, so
  // this is `number | string` all the way through rather than only at the allocator.
  nextNumber: (entityName: string, fieldName: string, record?: Record<string, unknown>) => number | string,
  recordId?: string,
) {
  const withAuthority = applyCreateAuthorityFields(entity, input, actor, plan.policies);
  const authoritativeInput = applyCreateGeneratedFields(
    entity,
    withAuthority,
    field => nextNumber(entity.name, field.name, withAuthority),
  );
  for (const field of entity.fields) if (field.trackVisits) authoritativeInput[field.name] = 0;
  // The acting record, for `$subject.<field>` in an assignment's `set` / `default`: a shop
  // pressing 一键呼叫 fills the call with its own address. Read here rather than threaded
  // through the signature, so the workflow `create_record` path gets it as well.
  const subject = actorSubject(plan, actor, rowsOf);
  const subjectRow = subject ? read(subject.entity, subject.id) ?? null : null;
  const assignedInput = applyCreatePolicyValues(
    plan.policies,
    entity.name,
    normalizeData(entity, authoritativeInput, true),
    actor,
    subjectRow,
  );
  const stamped = applyCreateWorkflowValues(
    plan.workflows, entity.name, assignedInput, actor, entity.stateField, recordId,
    (record, step) => boundWorkflowSource(plan, entity.name, record, step, actor),
  );
  // A stamped URL path segment has to name one record.
  //
  // `| slug` is the author declaring "this column is a path segment", and `slugify` is a
  // pure function of the text -- so two deceased called 陈美玲 got the same slug and the
  // shared link only ever reached whichever row was written second. The first record had no
  // reachable public page at all; the acceptance review named it
  // `memorial.slug.same-name-collision` and charged a major core defect for it.
  //
  // Done here rather than in `applyCreateWorkflowValues` because that function is pure and
  // this needs the table. Done on create only, and only for columns a `| slug` pipe actually
  // stamps -- see `slugStampedFields`.
  //
  // Cost: one `rowsOf` per slug column, and only for entities that declare one. Almost no
  // entity does, and the ones that do are reading a table they are about to be inserted into
  // anyway.
  const slugFields = slugStampedFields(plan.workflows, entity.name);
  for (const field of slugFields) {
    const candidate = stamped[field];
    if (typeof candidate !== 'string' || candidate === '') continue;
    stamped[field] = distinctSlug(candidate, rowsOf(entity.name).map(row => row[field]));
  }
  return normalizeData(entity, stamped, false);
}

export function recordMatchesQuery(
  record: DomainRecord,
  query: string | undefined,
  fields: string[],
): boolean {
  const normalizedQuery = query?.trim().toLocaleLowerCase();
  if (!normalizedQuery) return true;
  return fields.some(field => {
    const value = record[field];
    if (value === null || value === undefined) return false;
    const searchable = typeof value === 'string' ? value : JSON.stringify(value);
    return searchable.toLocaleLowerCase().includes(normalizedQuery);
  });
}

/**
 * 这次更新是不是把记录推进到了一个**非初态** —— `requireParentState` 用它分辨「建单」和「改单」。
 *
 * 初态取生命周期的第一个状态,和 `field-values.ts` 读 `machine.states` 是同一种读法(状态既
 * 可以是一个字符串,也可以是一个 `{ value }`,两种在契约里都出现过)。没有生命周期的实体上
 * 每一次更新都不算推进,那时这一族只在 create 说话。
 */
function enteringLaterState(
  entity: DomainEntity,
  previous: Record<string, unknown>,
  merged: Record<string, unknown>,
): boolean {
  const machine = domainPlan.stateMachines.find(item => item.entity === entity.name);
  const field = machine?.field ?? entity.stateField;
  if (!field) return false;
  const to = merged[field];
  if (to === undefined || to === null || to === '') return false;
  if (String(previous[field] ?? '') === String(to)) return false;
  const first = (machine?.states ?? [])[0];
  const initial = first && typeof first === 'object' && 'value' in first
    ? (first as { value: unknown }).value
    : first;
  return initial === undefined || String(initial) !== String(to);
}

/**
 * 这次更新是不是**离开初始状态**的那一次 —— `requireChildren` 用它分辨「提交」和「后续流转」。
 *
 * 和 `enteringLaterState` 差一个方向,两个都要:那一个问「去的地方是不是非初态」(它要管的是
 * 建单之后的每一次推进),这一个问「来的地方是不是初态」。差别正是这一族的边界所在 ——
 * 草稿→已提交 要判,已提交→已交付 不判。后者不判不是宽松,是这条规则的一半:一笔已经提交过
 * 的单子必须还能被收尾、取消、退回,而再判一遍会在退款把合计冲平的那一刻把收尾路径锁死。
 *
 * 初态取生命周期的第一个状态,和 `enteringLaterState` 同一种读法(状态既可以是字符串,也可以
 * 是 `{ value }`)。读不出初态、或者这次根本没动状态列,都返回 `false` —— 比不出来一律放行。
 */
function leavingInitialState(
  entity: DomainEntity,
  previous: Record<string, unknown>,
  merged: Record<string, unknown>,
): boolean {
  const machine = domainPlan.stateMachines.find(item => item.entity === entity.name);
  const field = machine?.field ?? entity.stateField;
  if (!field) return false;
  const to = merged[field];
  if (to === undefined || to === null || to === '') return false;
  const from = previous[field];
  if (String(from ?? '') === String(to)) return false;
  const first = (machine?.states ?? [])[0];
  const initial = first && typeof first === 'object' && 'value' in first
    ? (first as { value: unknown }).value
    : first;
  if (initial === undefined) return false;
  return String(initial) === String(from ?? '');
}

/**
 * 这次推进是不是在**收摊** —— 走向一个没有任何出边的终态。
 *
 * `requireChildren` 要它,而这不是一个特例,是那条规则的一半:一张填错了的空草稿必须始终能
 * 作废。如果「取消」也要先补齐子行,这道校验就变成一个没有出口的房间 —— 那句话是
 * `required-children.ts` 自己写下的,它那一族的「关闭态例外」解决的正是同一个问题。这里用的
 * 也是同一处定义(`closedStatesOf`:一个被终态边指到、而且没有任何出边的状态),于是「往前」
 * 和「收摊」两件事在两族规则里不会各说各话。
 */
function movingToClosedState(
  entity: DomainEntity,
  merged: Record<string, unknown>,
): boolean {
  const machine = domainPlan.stateMachines.find(item => item.entity === entity.name);
  if (!machine) return false;
  const to = merged[machine.field ?? entity.stateField ?? ''];
  if (to === undefined || to === null || to === '') return false;
  return closedStatesOf(machine).has(String(to));
}

/**
 * 跨记录的那两类完整性,在写进去之前问一遍。
 *
 * 和 `recordInvariantProblem` 分开,因为这两类**要读别的行**:一条记录自己内部说不说得通是个
 * 纯函数,而「这一天已经有一笔了没有」「加上这一笔超没超过订单金额」必须看整张表。判据仍然在
 * `record-invariants.ts` 里(纯函数,可单测),这里只负责把行喂给它。
 *
 * 一次写入最多读两张表,而且只在这个实体真的声明了这类规则时才读 -- 绝大多数实体一条都没有,
 * 那时这个函数一条 SQL 都不发。
 *
 * `selfId` 在更新时把这条记录自己排除掉:一次不动那几列的更新不该撞上自己,一次改金额的更新
 * 也不该把旧金额和新金额一起算进合计。
 *
 * `previous` 是**写之前**那一行,create 时是 `null`。只有两族要它,而它们各要一半:
 * `freezeAfter` 要拿它读「这条记录现在处在什么状态」(读合并之后的行会让结账那一次写入拒掉
 * 它自己),`requireParentState` 要拿它分辨这次更新是不是一次状态推进。
 */
function assertCrossRecordInvariants(
  entityName: string,
  merged: Record<string, unknown>,
  selfId: string | null,
  previous: Record<string, unknown> | null = null,
): void {
  const uniques = uniqueConstraintsOf(domainPlan).filter(item => item.entity === entityName);
  const totals = totalConstraintsOf(domainPlan).filter(item => item.entity === entityName);
  const parentStates = parentStateRequirementsOf(domainPlan).filter(item => item.entity === entityName);
  const childRequirements = childRequirementsOf(domainPlan).filter(item => item.entity === entityName);
  const freezes = freezeConstraintsOf(domainPlan).filter(item => item.entity === entityName);
  const overlaps = overlapConstraintsOf(domainPlan).filter(item => item.entity === entityName);
  const hasRelated = domainPlan.policies.some(policy => {
    const definition = policy.definition as Record<string, unknown> | undefined;
    const effect = definition?.effect as Record<string, unknown> | undefined;
    return policy.kind === 'rule' && definition?.type === 'validation'
      && definition.entity === entityName && effect && Object.hasOwn(effect, 'related');
  });
  const declared = uniques.length + totals.length
    + parentStates.length + freezes.length + overlaps.length + childRequirements.length;
  if (declared === 0 && !hasRelated) return;
  const cache = new Map<string, Record<string, unknown>[]>();
  const computedRows = (name: string) => {
    if (!cache.has(name)) {
      const stored = rowsOf(name);
      cache.set(name, calculateRollups(name, stored, stored.map(row => ({ ...row }))));
    }
    return cache.get(name)!;
  };
  const lookup = (name: string, reference: unknown) => {
    if (reference == null || reference === '') return null;
    const primary = entityPlan(name).primaryField;
    const rows = computedRows(name);
    return rows.find(row => String(row.id) === String(reference))
      ?? rows.find(row => String(row[primary]) === String(reference)) ?? null;
  };
  const entity = entityPlan(entityName);
  const relatedProblem = relatedInvariantProblem(domainPlan, entity, merged, lookup);
  if (relatedProblem) throw new DomainRepositoryError('BAD_REQUEST', relatedProblem);
  // 冻结那一族只看新旧两行,一条别的行都不用读 -- 放在最前面,而且 create 一句话都不说。
  for (const constraint of freezes) {
    const problem = freezeProblem(constraint, entity.stateField, previous, merged);
    if (problem) throw new DomainRepositoryError('BAD_REQUEST', problem);
  }
  if (declared - freezes.length === 0) return;
  // 子行一条都没有的父记录不许往前走 —— `requireParentState` 的镜像那一半。
  //
  // 由来是一份土耳其销售交付的 D0 blocker:一笔没录任何商品、没录任何付款的销售被创建,详情页
  // 显示 Sale total ₺0 / Payment total ₺0,而**交付动作仍然成功**并回读为 delivered。
  // Final 0.026,D0=0.10 —— D0 是乘数。
  //
  // 只在「离开初态那一次推进」上问,而且只问那个实体自己声明过 rollup 的列 —— 判据全在
  // `childRequirementsOf` 里,这里只负责把**算过 rollup 的**那一行喂给它。合计必须现算:
  // rollup 是读时计算、从不落库(`rollup-fields.ts` 的纪律),`merged` 上那一列是客户端送来的
  // 值或者压根没有,拿它判等于让被校验的一方自己报分。
  if (childRequirements.length > 0 && previous !== null
    && leavingInitialState(entityPlan(entityName), previous, merged)
    && !movingToClosedState(entityPlan(entityName), merged)) {
    const self = computedRows(entityName).find(row => String(row.id ?? '') === String(selfId ?? ''));
    // 找不到自己就放行:那是「比不出来」,不是「不合法」。
    if (self) {
      for (const requirement of childRequirements) {
        const problem = emptyRollupProblem(requirement, self, true);
        if (problem) throw new DomainRepositoryError('BAD_REQUEST', problem);
      }
    }
  }
  const canonical = (row: Record<string, unknown>) => {
    // Incoming writes have not been decorated for reads yet. Totals must include
    // derived amounts (for example refund + retained credit), never client values.
    const result = { ...row, ...formulaValuesFor(entity.fields, row) };
    for (const field of entity.fields) {
      const target = relationEntityOf(field);
      if (target && result[field.name] != null) {
        result[field.name] = lookup(target, result[field.name])?.id ?? result[field.name];
      }
    }
    return result;
  };
  const incoming = canonical(merged);
  const siblings = rowsOf(entityName).map(canonical);
  for (const constraint of uniques) {
    const problem = uniqueConflict(constraint, incoming, siblings, selfId);
    if (problem) throw new DomainRepositoryError('CONFLICT', problem);
  }
  // 时间段相交,和唯一性同一个语义家族(「这一行和别的行放在一起说不通」),所以同样是 409。
  for (const constraint of overlaps) {
    const problem = overlapConflict(constraint, incoming, siblings, selfId);
    if (problem) throw new DomainRepositoryError('CONFLICT', problem);
  }
  // 父记录的状态:create 每次都问,update 只在这次写入把记录**推进到一个非初态**时问。
  //
  // 不是每次更新都问,因为「门店停业时不能开台」说的是开台,不是「停业期间这张台的备注也不许
  // 改」—— 父记录的状态在子记录建好之后还会变,而一条已经存在的记录必须还能被收尾。初态排除
  // 掉的是「建单」那一步的另一种拼法(有些产品先建草稿再由工作流推进),它已经在 create 那次
  // 问过了,再问一遍只会把同一句话说两次。
  //
  // 推进那一半默认**不**问,要作者写 `onAdvance: true` 才问 —— 见 `ParentStateRequirement`
  // 的那段论证:「已结账」是后继状态,无条件问会把停业前那些单子的收尾路径一起锁死,而那
  // 正是这条规则明说要放行的一半。
  if (parentStates.length > 0) {
    for (const requirement of parentStates) {
      if (previous !== null
        && !(requirement.onAdvance && enteringLaterState(entity, previous, merged))) continue;
      const target = relationEntityOf(entity.fields.find(field => field.name === requirement.via));
      // 关系读不出目标实体 = 这条规则指着一个不存在的关系。放行并不掩盖它:`derive` 的
      // `validation-rule-names-unknown-column` 在作者还握着载荷的时候就把它报出来了。
      if (!target) continue;
      const problem = parentStateProblem(requirement, incoming, reference => lookup(target, reference));
      if (problem) throw new DomainRepositoryError('BAD_REQUEST', problem);
    }
  }
  if (totals.length === 0) return;
  for (const constraint of totals) {
    // 父实体由那个关系字段自己说 -- 契约里已经写着它指向谁,这里不猜。
    const relation = entity.fields.find(field => field.name === constraint.via)?.relation;
    const parentEntity = typeof relation === 'string'
      ? relation
      : (relation as { entity?: string } | undefined)?.entity;
    if (!parentEntity) continue;
    const parents = computedRows(parentEntity);
    const parentPrimary = domainPlan.entities.find(item => item.name === parentEntity)?.primaryField;
    // 两个引用都认。一个关系字段存的是行 id 还是标识串,由这条记录的来历决定:播种器写标识串,
    // 表单的 Select 写行 id。只认一个,合计约束在半数产品上静默失效 -- 找不到父记录就放行。
    const parentOf = (reference: unknown) => {
      const wanted = String(reference ?? '');
      return parents.find(row => String(row.id ?? '') === wanted)
        ?? (parentPrimary ? parents.find(row => String(row[parentPrimary] ?? '') === wanted) : undefined)
        ?? null;
    };
    const parent = parentOf(incoming[constraint.via]);
    // Validate the complete aggregate after all lines have been redistributed.
    if (parent && aggregateEditing.has(`${parentEntity}:${parent.id}`)) continue;
    const problem = totalConflict(constraint, incoming, siblings, parentOf, selfId);
    if (problem) throw new DomainRepositoryError('BAD_REQUEST', problem);
  }
}

function auditActor(actorId: string): { role: string | null; label: string } {
  let roleId: string | null = actorId.startsWith('persona-') ? actorId.slice(8) : null;
  if (actorId.startsWith('eval:')) {
    const accounts = (domainPlan as { evalAccess?: { accounts: Array<{ identifier: string; role: string }> } }).evalAccess?.accounts ?? [];
    roleId = accounts.find(account => account.identifier.toLocaleLowerCase('en') === actorId.slice(5).toLocaleLowerCase('en'))?.role ?? null;
  }
  let person: StoredDomainRecord | undefined;
  if (actorId.startsWith('account:')) {
    const [, entity, ...parts] = actorId.split(':');
    if (domainPlan.entities.some(item => item.name === entity)) person = read(entity, parts.join(':'));
    if (person) {
      const policy = domainPlan.policies.find(policy => {
        const subject = policy.definition?.subject as { entity?: string; roleField?: string } | undefined;
        return policy.kind === 'role' && subject?.entity === entity
          && (!subject.roleField || person?.[subject.roleField] === policy.id);
      });
      roleId = policy?.id ?? null;
    }
  }
  const role = roleId ? roleDefinition(roleId) : null;
  const subject = role?.subject as { entity?: string; labelField?: string } | undefined;
  if (!person && subject?.entity) person = rowsOf(subject.entity).find(row => row._ownerId === actorId);
  const labelField = subject?.labelField;
  const safeLabel = labelField && subject?.entity && !secretFieldsOf(entityPlan(subject.entity)).includes(labelField) && entityPlan(subject.entity).fields
    .some(field => field.name === labelField && field.sensitive !== true && field.restricted !== true);
  const name = safeLabel && person ? person[labelField!] : null;
  return { role: roleId, label: typeof name === 'string' && name ? name : String(role?.label ?? roleId ?? 'System') };
}

const aggregateCreating = new Set<string>();
const aggregateEditing = new Set<string>();

// ---------------------------------------------------------------------------------------
// A record invariant over a `rollup` column, re-checked from the child side.
//
// `recordInvariantProblem` runs on writes to the invariant's *own* entity, against the
// merged row. That is exactly right for a comparison between two stored columns, and blind
// for the shape most conservation rules actually take: 「支付总额必须等于销售金额」 is
// `record.paidTotal != record.totalAmount` declared on the parent, and `paidTotal` is not a
// stored column at all -- it is a `sum` over the child rows. Inserting a child therefore
// changes the value the invariant compares **without writing a single byte to the parent
// row**, so the check never ran. Measured on a delivery: a 140,000 sale with one payment of
// 1, a gap of 99,998, persisted and read back. The rule was live and correct; the
// dependency edge was missing. The parent's own write path was blind for the same reason
// from the other direction -- its merged row carries no rollup value either, so the
// comparison silently fell through the "can't compare" branch.
//
// A rollup is a dependency edge. This walks it: after any write that could move a rollup an
// invariant reads, the affected parent is re-evaluated against its **decorated** row --
// `calculateRollups`, the same decoration the read path applies, so there is one definition
// of what that column holds rather than a second one written here.
//
// Nothing here knows an entity, a field or an industry: the closure is read off the two
// declarations that already exist (the invariant names `record.<field>`; that field
// declares a `rollup` naming its child). A contract with no such pair does no extra work,
// which is nearly every entity.
type RollupInvariantEdge = { readonly parent: string; readonly child: string };

let rollupInvariantEdgeCache: RollupInvariantEdge[] | undefined;

function rollupInvariantEdges(): RollupInvariantEdge[] {
  if (rollupInvariantEdgeCache) return rollupInvariantEdgeCache;
  const edges = new Map<string, RollupInvariantEdge>();
  for (const invariant of recordInvariantsOf(domainPlan)) {
    const entity = domainPlan.entities.find(item => item.name === invariant.entity);
    if (!entity) continue;
    const referenced = new Set(
      [...invariant.refuse.matchAll(/record\.([A-Za-z_][A-Za-z0-9_]*)/gu)].map(match => match[1]),
    );
    for (const rollup of rollupsOf(entity)) {
      if (!referenced.has(rollup.name)) continue;
      edges.set(`${entity.name}:${rollup.spec.entity}`, { parent: entity.name, child: rollup.spec.entity });
    }
  }
  rollupInvariantEdgeCache = [...edges.values()];
  return rollupInvariantEdgeCache;
}

// The parents a write could have moved, collected while the transaction is open and checked
// once before it commits -- the same shape as `aggregateEffects` and for the same reason: a
// nested workflow write must not be judged on a half-finished set of lines.
let rollupInvariantEffects: Map<string, { entity: string; id: string }> | undefined;

function rememberRollupInvariantParents(entityName: string, record: Record<string, unknown> | undefined) {
  if (!record || !rollupInvariantEffects) return;
  for (const edge of rollupInvariantEdges()) {
    if (edge.parent === entityName) {
      if (typeof record.id === 'string' && record.id) {
        rollupInvariantEffects.set(`${edge.parent}:${record.id}`, { entity: edge.parent, id: record.id });
      }
      continue;
    }
    if (edge.child !== entityName) continue;
    const childEntity = domainPlan.entities.find(item => item.name === edge.child);
    const parentEntity = domainPlan.entities.find(item => item.name === edge.parent);
    if (!childEntity || !parentEntity) continue;
    for (const field of childEntity.fields) {
      if (relationEntityOf(field) !== edge.parent) continue;
      const reference = record[field.name];
      if (reference === undefined || reference === null || reference === '') continue;
      // Both spellings of a relation, the pair `rollupValuesFor` already reconciles: a form
      // stores the target's id, the seeder stores its identity string.
      for (const row of rowsOf(edge.parent)) {
        if (String(row.id) === String(reference)
          || String(row[parentEntity.primaryField] ?? '') === String(reference)) {
          rollupInvariantEffects.set(`${edge.parent}:${row.id}`, { entity: edge.parent, id: String(row.id) });
        }
      }
    }
  }
}

function assertAffectedRollupInvariants() {
  for (const affected of rollupInvariantEffects?.values() ?? []) {
    const stored = read(affected.entity, affected.id);
    if (!stored) continue;
    const entity = entityPlan(affected.entity);
    // A conservation rule over an aggregate is a claim about a *collection*, and an empty
    // collection makes no claim. A `sum` over no rows is 0, so checking a parent that has
    // no children yet would refuse the parent's own creation -- 「申报 1000、还没录一笔结算」
    // is the ordinary first step of every such flow, not a violation. The check therefore
    // begins the moment the first child exists, which is also the moment the total starts
    // being a number somebody could read and disagree with.
    //
    // Deliberately per-edge rather than global: a parent may feed several rollups, and one
    // of them having rows says nothing about another.
    const edges = rollupInvariantEdges().filter(edge => edge.parent === entity.name);
    const populated = edges.some(edge => rollupsOf(entity).some(rollup => {
      if (rollup.spec.entity !== edge.child) return false;
      const children = rowsOf(edge.child);
      return children.some(child => {
        const reference = child[rollup.spec.via];
        if (reference === undefined || reference === null || reference === '') return false;
        return String(reference) === String(stored.id)
          || String(reference) === String(stored[entity.primaryField] ?? '\u0000');
      });
    }));
    if (!populated) continue;
    const [decorated] = calculateRollups(
      entity.name,
      [stored],
      [{ ...stored } as Record<string, unknown>],
    );
    // "Can't compare" stays "allow": `refuses` answers that way already, so a parent whose
    // other operand is still empty is not refused for a comparison nobody can make.
    const problem = recordInvariantProblem(domainPlan, entity, decorated);
    if (problem) throw new DomainRepositoryError('BAD_REQUEST', problem);
  }
}

// Aggregate invariants apply to later line edits/deletions too. Collect affected
// parents during nested workflow writes and check once, before the outer commit.
let aggregateEffects: Map<string, { entity: string; id: string }> | undefined;
function rememberAggregateParents(entityName: string, record: Record<string, unknown> | undefined) {
  if (!record || !aggregateEffects) return;
  for (const parent of domainPlan.entities) {
    if (!parent.createAggregate) continue;
    if (parent.name === entityName && typeof record.id === 'string') {
      aggregateEffects.set(`${parent.name}:${record.id}`, { entity: parent.name, id: record.id });
    }
    for (const child of parent.createAggregate.children) {
      if (child.entity !== entityName) continue;
      const reference = record[child.via];
      if (reference === undefined || reference === null || reference === '') continue;
      for (const row of rowsOf(parent.name)) {
        if (String(row.id) === String(reference) || String(row[parent.primaryField]) === String(reference)) {
          aggregateEffects.set(`${parent.name}:${row.id}`, { entity: parent.name, id: row.id });
        }
      }
    }
  }
}

function assertAffectedAggregates() {
  for (const affected of aggregateEffects?.values() ?? []) {
    const row = read(affected.entity, affected.id);
    if (!row) continue;
    const entity = entityPlan(affected.entity);
    const aggregate = entity.createAggregate!;
    const record: Record<string, unknown> = { ...row };
    for (const child of aggregate.children) {
      const related = rowsOf(child.entity).filter(item => String(item[child.via]) === row.id
        || String(item[child.via]) === String(row[entity.primaryField]));
      const count = related.length;
      for (const item of related) assertCrossRecordInvariants(child.entity, item, item.id);
      if (count < (child.min ?? 1)) {
        throw new DomainRepositoryError('BAD_REQUEST', `${child.entity}: ${child.min ?? 1} records required`);
      }
    }
    for (const rollup of rollupsOf(entity)) {
      const children = rowsOf(rollup.spec.entity).map(item => ({
        ...item, ...formulaValuesFor(entityPlan(rollup.spec.entity).fields, item),
      }));
      record[rollup.name] = rollupValuesFor(rollup.spec, [row], entity.primaryField, children).get(row.id);
    }
    Object.assign(record, formulaValuesFor(entity.fields, record));
    try { assertAggregateTotals(aggregate, record); }
    catch (error) { throw new DomainRepositoryError('BAD_REQUEST', String((error as Error).message)); }
  }
}

function aggregateMutation<T>(entityName: string, id: string | undefined, input: Record<string, unknown>, mutate: () => T): T {
  const nested = aggregateEffects !== undefined;
  return inTransaction(() => {
    if (!nested) aggregateEffects = new Map();
    if (!nested) rollupInvariantEffects = new Map();
    try {
      rememberAggregateParents(entityName, id ? read(entityName, id) : undefined);
      rememberAggregateParents(entityName, input);
      // The row as it stands *before* the write matters as much as the payload: a payment
      // moved to another sale, or deleted outright, leaves the old parent's total changed
      // while the incoming values say nothing about it.
      const before = id ? read(entityName, id) : undefined;
      rememberRollupInvariantParents(entityName, before);
      rememberRollupInvariantParents(entityName, { ...input, ...(id ? { id } : {}) });
      const result = mutate();
      if (result && typeof result === 'object') rememberAggregateParents(entityName, result as Record<string, unknown>);
      if (result && typeof result === 'object') {
        rememberRollupInvariantParents(entityName, result as Record<string, unknown>);
      }
      if (!nested) assertAffectedAggregates();
      if (!nested) assertAffectedRollupInvariants();
      return result;
    } finally {
      if (!nested) aggregateEffects = undefined;
      if (!nested) rollupInvariantEffects = undefined;
    }
  });
}


export const domainRepository = {
  // Who the actor *is*, for the client that has to render a bound relation as a name
  // rather than a control. `null` for nearly every role; never another actor's record.
  subject(actor: DomainActor) {
    return actorSubject(domainPlan, actor, rowsOf);
  },

  /**
   * 一个实体的全部行,不过授权。
   *
   * 只有一个调用方,而且它必须这样读:`evalSignIn` 在拿标识和口令换身份 —— 这一刻还**没有**
   * 身份,一次按权限过滤的读会返回空,于是每个账号都登不进去。同一个理由 `actorSubject` 上面
   * 那段注释已经写过一次(「the actor cannot read this entity — that is the premise」)。
   *
   * 泄露面是零:返回值不出服务端,`account-sign-in.ts` 只用它比对两个字段,回给浏览器的是一张
   * 票据。
   */
  rows(entityName: string): StoredDomainRecord[] {
    return rowsOf(entityName);
  },

  migrateAccountPasscode(migration: {
    entity: string; id: string; field: string; previous: string; encoded: string;
  }): boolean {
    const entity = entityPlan(migration.entity);
    if (!accountSubjectEntityNames(domainPlan).has(entity.name)
      || passcodeFieldOf(entity) !== migration.field) return false;
    return inTransaction(() => {
      const current = read(entity.name, migration.id);
      if (!current || current[migration.field] !== migration.previous) return false;
      const data = { ...normalizeData(entity, current, true), [migration.field]: migration.encoded };
      const result = domainDatabase.prepare(
        'UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ? AND version = ?',
      ).run(JSON.stringify(data), Date.now(), entity.name, migration.id, current.version);
      if (result.changes === 1) revokeChangedAccountSessions(entity, { ...current, ...data }, current);
      return result.changes === 1;
    });
  },

  /**
   * 一次提交,一张单加它的 N 条明细。
   *
   * 这个批次一直是**一个事务**,缺的是一句话:第 1 条写入怎么指向第 0 条刚建出来的那一行。
   * 明细行的 `sale` 列要的是一个 id,而那个 id 在客户端发出这个请求时还不存在 —— 于是
   * 作者只剩两条路,两条都被验收记下来过:
   *
   *  - 先 create 父,拿到 id,再逐条 create 子。这**不在一个事务里**:父落了库,第二条
   *    明细被必填或唯一约束拒掉,屏幕上是一句红字,数据库里是一张没有明细的单。一份收银
   *    交付的判词逐字是 `partial-composite-result`。
   *  - 用这个批次,但子行填不出父的 id。于是那一列留空 —— 必填的话整批拒,不必填的话建出
   *    一堆挂不上任何单的孤儿明细。另一份交付的核心销售写入就停在这里(三条商品行的表单
   *    填得出来、提交进不去),它一个人连带 D1 八条、D4、D6、D8 一起判了 0。
   *
   * 所以批次里的写入可以拿 `$new.<序号>` 当值:那一列填第 <序号> 条操作产生的那一行的 id。
   *
   * 四条边界都是「宁可拒,不要写一个看起来像数据的东西」:
   *  - **只认整个值相等**,不做子串替换。一条备注写着「差价 $new.0 元」是文字,不是引用;
   *    子串替换会把它改成一个 uuid,而那看起来完全像是操作员自己打的。
   *  - **只能往回指**(序号严格小于当前这一条)。往前指和自指在一个顺序执行的批次里没有
   *    答案,而给它一个空串就是把「无解」写成「没填」。
   *  - **越界或写歪的序号一律拒**。把 `$new.9` 原样写进关系列,得到的是一条指向不存在
   *    记录的引用 —— 列表照样画得出来,只是那一格永远解析不出名字。宁可当场 400。
   *  - update 也进这张表(它那一行的 id),所以「先建父,再把子挂上去,再回头更新父的合计」
   *    这种三步走同样表达得出来。
   *
   * 每一条写入仍然走 `create`/`update` 本人 —— 权限、必填、唯一、状态门、跨记录不变式、
   * `record_created` 工作流,一条都没有绕过去。这里加的只是「那个 id 叫什么」。
   */
  writeBatch(operations: ReadonlyArray<{entity:string;data:Record<string,unknown>;id?:string;expectedVersion?:number}>, actor:DomainActor) {
    if (!operations.length || operations.length > 256) throw new DomainRepositoryError('BAD_REQUEST', 'A batch must contain 1 to 256 writes');
    const written: string[] = [];
    const resolveReference = (value: unknown, index: number): unknown => {
      if (typeof value !== 'string') return value;
      const match = /^\$new\.(.*)$/u.exec(value);
      if (!match) return value;
      const ordinal = match[1];
      if (!/^\d+$/u.test(ordinal)) {
        throw new DomainRepositoryError('BAD_REQUEST', `A batch reference must read $new.<index>, not ${value}`);
      }
      const target = Number(ordinal);
      if (target >= index) {
        throw new DomainRepositoryError('BAD_REQUEST', `Batch write ${index} cannot reference ${target}: a batch runs in order`);
      }
      return written[target];
    };
    return inTransaction(() => operations.map((operation, index) => {
      const data = Object.fromEntries(Object.entries(operation.data).map(([field, value]) => [
        field,
        Array.isArray(value) ? value.map(item => resolveReference(item, index)) : resolveReference(value, index),
      ]));
      const result = operation.id
        ? (() => {
          if (!Number.isInteger(operation.expectedVersion) || Number(operation.expectedVersion) < 1) throw new DomainRepositoryError('BAD_REQUEST', 'An update requires its current version');
          return domainRepository.update(operation.entity, operation.id, data, operation.expectedVersion!, actor);
        })()
        : domainRepository.create(operation.entity, data, actor);
      written.push(String((result as { id?: unknown } | undefined)?.id ?? operation.id ?? ''));
      return result;
    }));
  },
  permissions(entityName: string, actor: DomainActor) {
    entityPlan(entityName);
    const transitions = transitionPermissionsFor(domainPlan, entityName, actor);
    return {
      canRead: potentiallyAllowed(actor, entityName, 'read'),
      canCreate: potentiallyAllowed(actor, entityName, 'create'),
      canUpdate: potentiallyAllowed(actor, entityName, 'update'),
      canDelete: potentiallyAllowed(actor, entityName, 'delete'),
      actions: actionPermissionsFor(domainPlan, entityName, actor, transitions),
      transitions,
      // The read projection is sent for the same reason as the write projection below:
      // field headers and empty cells must not reveal columns the response has removed.
      readableFields: readableFieldsFor(actor, entityName),
      // `true` unless the contract narrowed it. Sent with the verbs rather than derived on
      // the client, for the same reason the verbs are: the server is the authority, and a
      // form that decides for itself which fields it may send is a second opinion.
      updatableFields: writableFieldsFor(actor, entityName),
      writableOptions: manageableAccountRoleOptions(domainPlan, entityName, actor),
      boundRelationFields: actorBoundRelationFields(domainPlan, entityPlan(entityName), actor.role),
      secretFields: secretFieldsOf(entityPlan(entityName)),
    } as const;
  },

  list(
    entityName: string,
    actor: DomainActor,
    query?: string,
    requestedFields: string[] = [],
  ): DomainRecord[] {
    const entity = entityPlan(entityName);
    if (!potentiallyAllowed(actor, entityName, 'read')) deny(entityName, 'read');
    const declaredFields = new Set(entity.fields.map(field => field.name));
    const searchFields = requestedFields.filter(field => declaredFields.has(field));
    const effectiveSearchFields = searchFields.length > 0 ? searchFields : [...declaredFields];
    // The readable rows are kept as stored as well as published, because a rollup is
    // matched on the parent's `id` and its identity — and `publicRecord` strips neither,
    // but does drop `sensitive` columns, so the stored row is the honest input.
    const readable = readableStoredRecords(entityName, actor);
    const listed = withRollups(
      entityName, readable, readable.map(record => publicRecord(record, entityName, actor, true)), actor,
    )
      // After the rollups, so a search box can find a record by its computed total the same
      // way it finds one by a stored column.
      .filter(record => entity.lookup || recordMatchesQuery(record, query, effectiveSearchFields));
    return lookupRecords(listed, query ?? '', entity.lookup);
  },

  // `search` and `requestedFields` are the same pair `list` takes, and they are here for
  // the same reason they are there: a View scoped to a declared query is still a page
  // somebody has to find a record on. Without them the surface renders the query's whole
  // result and the search box above it has nothing to send -- which is exactly what
  // shipped: a 車輛 console whose 車牌照會 page was the product's first flow, drawn as a
  // pre-sorted table of every vehicle with no way to type a plate into it, and scored
  // `核心车牌查询无法执行` on delivery.
  //
  // The search runs *before* the query's own predicate, sort and measures, because
  // `executeDeclaredQuery` is what makes the result this query's: filtering after it
  // would leave the measures counting rows the reader can no longer see.
  runQuery(
    queryId: string,
    actor: DomainActor,
    search?: string,
    requestedFields: string[] = [],
  ) {
    const queries = Array.isArray(domainPlan.queries)
      ? domainPlan.queries as Array<{ id?: string; definition?: { source?: string } }>
      : [];
    const query = queries.find(item => item.id === queryId);
    const source = query?.definition?.source;
    if (!query || typeof source !== 'string' || !source) {
      throw new DomainRepositoryError('NOT_FOUND', `Unknown declared query: ${queryId}`);
    }
    const entity = entityPlan(source);
    if (!potentiallyAllowed(actor, source, 'read')) deny(source, 'read');
    const readable = readableStoredRecords(source, actor);
    const calculated = calculateRollups(
      source, readable, readable.map(record => publicRecord(record, source, actor, true)),
    );
    const project = (record: DomainRecord) => projectReadableRecord(record, source, actor);
    const declaredFields = new Set(entity.fields.map(field => field.name));
    const searchFields = requestedFields.filter(field => declaredFields.has(field));
    const effectiveSearchFields = searchFields.length > 0 ? searchFields : [...declaredFields];
    // Free-text input may only search the public projection. The contract's fixed where
    // and sort clauses can still use internal operands after row authorization.
    const visible = calculated.map(project)
      .filter(record => entity.lookup || recordMatchesQuery(record, search, effectiveSearchFields));
    const byId = new Map(calculated.map(record => [record.id, record]));
    const searched = lookupRecords(visible, search ?? '', entity.lookup)
      .map(record => byId.get(record.id)!);
    return executeDeclaredQuery(domainPlan, queryId, searched, project);
  },

  get(entityName: string, id: string, actor: DomainActor): DomainRecord {
    const entity = entityPlan(entityName);
    const record = read(entityName, id) ?? readByIdentity(entity, id);
    if (!record) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
    if (!allowed(actor, entityName, 'read', record)) deny(entityName, 'read');
    return withRollups(
      entityName, [record], [publicRecord(record, entityName, actor, true)], actor,
    )[0];
  },

  recordVisit(entityName: string, id: string, idempotencyKey: string, actor: DomainActor): { count: number } {
    const entity = entityPlan(entityName);
    const counter = entity.fields.find(field => field.trackVisits === true
      && ['number', 'integer'].includes(field.sourceType));
    if (!counter) throw new DomainRepositoryError('BAD_REQUEST', 'Visit tracking is not declared');
    return inTransaction(() => {
      const current = read(entityName, id);
      if (!current) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
      if (!allowed(actor, entityName, 'read', current)) deny(entityName, 'read');
      const fingerprint = createHash('sha256').update(JSON.stringify({
        operation: 'visit', entityName, id, actor: actor.id, role: actor.role,
      })).digest('hex');
      return runIdempotentAction(idempotencyKey, fingerprint, () => {
        const previous = Number(current[counter.name] ?? 0);
        const count = Number.isSafeInteger(previous) && previous >= 0 ? previous + 1 : 1;
        if (!Number.isSafeInteger(count)) throw new DomainRepositoryError('CONFLICT', 'Visit counter is full');
        // Traffic does not change an editor's version or the record's business date.
        domainDatabase.prepare('UPDATE manus_records SET data = json_set(data, ?, ?) WHERE entity = ? AND id = ?')
          .run(`$.${counter.name}`, count, entityName, id);
        return { count };
      });
    });
  },

  createImageBatch(entityName: string, input: Record<string, unknown>, actor: DomainActor): DomainRecord[] {
    const entity = entityPlan(entityName);
    // 一文件一记录,image 与 file 都认(`batchUpload: "records"`);`true` 的 image 字段仍走这里,
    // 是历史行为。上限按类型:图片 8、文件 12,与 upload-values 说同一个数。
    const field = entity.fields.find(candidate => ['image', 'file'].includes(candidate.sourceType) && Boolean(candidate.batchUpload));
    const images = field && input[field.name];
    const limit = field ? batchLimitFor(field.sourceType) : 0;
    if (!field || !Array.isArray(images) || images.length < 1 || images.length > limit) {
      throw new DomainRepositoryError('BAD_REQUEST', `Select between 1 and ${limit || 8} files for a declared batch`);
    }
    return inTransaction(() => images.map(image => this.create(entityName, { ...input, [field.name]: image }, actor)));
  },

  /**
   * 这条记录都经历过什么 —— `manus_audit` 一直在逐条写,只是从来没有读路径。
   *
   * 缺这一条同时压着两件事:验收的「错误恢复 1/4:无状态撤销、失败处理和完整流程历史入口」,
   * 和漏斗要的「平均阶段停留时间」—— 停留时间是两次状态变更之间的差,没有历史就算不出来,
   * 拿 `updatedAt` 顶替只会得到「最后一次写库到现在」,那不是停留时间。
   *
   * 授权走 `get` 的同一条路:先把记录读出来(读不到就 404/403),再给它的历史。
   * 一条读不到的记录,它的历史也读不到 —— 两个判据是同一个,不是这里另写一份。
   *
   * `detail` 存的是当时那一行的快照；差异只包含当前角色可读的非敏感字段。
   */
  history(entityName: string, id: string, actor: DomainActor): {
    at: number; action: string; state: string | null;
    actor: { role: string | null; label: string };
    changes: { field: string; before?: unknown; after: unknown }[];
  }[] {
    const entity = entityPlan(entityName);
    const record = read(entityName, id) ?? readByIdentity(entity, id);
    if (!record) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
    if (!allowed(actor, entityName, 'read', record)) deny(entityName, 'read');
    // 实体自己写着它的状态字段,不用去猜类型 —— `status` 编译后的 `logicalType` 是 `enum`,
    // 按类型找会一个都找不到(实测:历史每一行的状态都是 null,只好退回印内部的 action 串)。
    const stateField = entity.stateField ?? null;
    const rows = domainDatabase
      .prepare('SELECT action, actor_id, at, detail FROM manus_audit WHERE entity = ? AND record_id = ? ORDER BY at ASC, rowid ASC')
      .all(entityName, String(record.id)) as { action: string; actor_id: string; at: number; detail: string }[];
    const previous: Record<string, unknown> = {};
    const readable = readableFieldsFor(actor, entityName);
    const canReadRestricted = allowed(actor, entityName, 'update', record)
      || allowed(actor, entityName, 'delete', record) || allowed(actor, entityName, 'create');
    const secrets = secretFieldsOf(entity);
    const visible = entity.fields.filter(field => !secrets.includes(field.name)
      && (!field.restricted || canReadRestricted)
      && (readable === true || readable.includes(field.name)));
    return rows.map(row => {
      let state: string | null = null;
      if (stateField && visible.some(field => field.name === stateField)) {
        try {
          const detail = JSON.parse(row.detail) as Record<string, unknown> | null;
          const value = detail && typeof detail === 'object' ? detail[stateField] : null;
          if (typeof value === 'string' && value.trim() !== '') state = value;
        } catch { state = null; }
      }
      let detail: Record<string, unknown> = {};
      try { const parsed = JSON.parse(row.detail); if (parsed && typeof parsed === 'object') detail = parsed; } catch { /* Legacy malformed entry has no publishable changes. */ }
      const changes: { field: string; before?: unknown; after: unknown }[] = [];
      for (const field of visible) {
        if (!Object.hasOwn(detail, field.name)) continue;
        const after = detail[field.name];
        if (JSON.stringify(previous[field.name]) !== JSON.stringify(after)) {
          changes.push({ field: field.name, ...(Object.hasOwn(previous, field.name) ? { before: previous[field.name] } : {}), after });
        }
        previous[field.name] = after;
      }
      return { at: Number(row.at), action: String(row.action), state, actor: auditActor(String(row.actor_id)), changes };
    });
  },

  // `actor` 跟着 `action` 一起出去。`history()` 上一行就调了 `auditActor`,把 `persona-*` /
  // `eval:*` / `account:<entity>:<id>` 解析成 `{ role, label }`;而这里 `actor_id` 连 SELECT
  // 都没进,于是同一张 `manus_audit` 在详情页是「张敏 修改了」,在活动流是一行没有主语的
  // `approval:approval.safety-close-approval`。评测把它记成「raw internal actor ids, UUIDs
  // and technical action names appear in user-facing activity」,10 道题里 8 道扣在这一条上。
  // 解析用的是同一个 `auditActor`,不是第二份实现 —— 两份会漂。
  activity(input: { entities?: readonly string[]; cursor?: string; limit?: number }, actor: DomainActor): {
    events: { id: string; entity: string; recordId: string; action: string; at: number;
      actor: { role: string | null; label: string } }[];
    nextCursor: string | null;
  } {
    return inReadTransaction(() => {
    const limit = Math.max(1, Math.min(100, Math.floor(input.limit ?? 30)));
    const cursor = decodeActivityCursor(input.cursor);
    const entities = [...new Set(input.entities ?? [])];
    for (const entity of entities) entityPlan(entity);
    const batchSize = Math.max(100, limit * 5);
    const events = [];
    let scanCursor: { at: number; id: string } | null = null;
    // Row scope may hide an arbitrary number of audit rows. Keyset pagination keeps each
    // batch indexed and stable while avoiding both OFFSET rescans and BEGIN IMMEDIATE's
    // write lock on a read-only poll.
    while (events.length < limit) {
      const where: string[] = [];
      const values: unknown[] = [];
      if (entities.length > 0) {
        where.push(`entity IN (${entities.map(() => '?').join(', ')})`);
        values.push(...entities);
      }
      if (cursor) {
        where.push('(at > ? OR (at = ? AND id > ?))');
        values.push(cursor.at, cursor.at, cursor.id);
      }
      if (scanCursor) {
        where.push('(at < ? OR (at = ? AND id < ?))');
        values.push(scanCursor.at, scanCursor.at, scanCursor.id);
      }
      const rows = domainDatabase.prepare(
        `SELECT id, entity, record_id, action, actor_id, at, detail FROM manus_audit ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY at DESC, id DESC LIMIT ?`,
      ).all(...values, batchSize) as Array<{
        id: string; entity: string; record_id: string; action: string; actor_id: string; at: number; detail: string;
      }>;
      if (rows.length === 0) break;
      const last = rows.at(-1)!;
      scanCursor = { at: Number(last.at), id: last.id };
      for (const row of rows) {
        if (events.length >= limit) break;
        let record = read(row.entity, row.record_id);
        if (!record && row.action === 'delete') {
          try {
            const snapshot = JSON.parse(row.detail) as unknown;
            if (snapshot && typeof snapshot === 'object') record = snapshot as StoredDomainRecord;
          } catch { record = undefined; }
        }
        if (!record || !allowed(actor, row.entity, 'read', record)) continue;
        events.push({ id: row.id, entity: row.entity, recordId: row.record_id,
          action: row.action, at: Number(row.at), actor: auditActor(String(row.actor_id)) });
      }
      if (rows.length < batchSize) break;
    }
    const newest = events[0];
    return {
      events,
      nextCursor: newest ? encodeActivityCursor({ at: newest.at, id: newest.id }) : input.cursor ?? null,
    };
    });
  },

  create(entityName: string, input: Record<string, unknown>, actor: DomainActor): DomainRecord {
    // 这次写入对送来的值做了什么,报在**这个**动词上 —— `update` 一直报在自己身上,而 `create`
    // 的那一行留在了 `createRecord` 里。两个动词是外面唯一调得到的入口,一个报一个不报的时候,
    // 读代码的人在 `create` 上看不到任何一行说它报过,而这个 delta 存在的全部理由就是被看见。
    //
    // 存下来的那一行原样交给它,而不是 `publicRecord` 的返回值:后者按角色抹掉了敏感列,而
    // 「送来的值有没有被改写」问的是**存进去**的那一份。凭据仍然出不来 —— `reportWriteDelta`
    // 自己对两边都过一遍 `withoutSecrets`。
    const created = aggregateMutation(entityName, undefined, input, () => this.createRecord(entityName, input, actor));
    const stored = read(entityName, String(created.id));
    if (stored) reportWriteDelta('create', entityName, String(created.id), input, stored);
    return created;
  },

  createRecord(entityName: string, input: Record<string, unknown>, actor: DomainActor): DomainRecord {
    const aggregate = entityPlan(entityName).createAggregate;
    if (aggregate && !aggregateCreating.has(entityName)) {
      if (!allowed(actor, entityName, 'create')) deny(entityName, 'create');
      let groups: ReturnType<typeof aggregateChildren>;
      try { groups = aggregateChildren(aggregate, input._children); }
      catch (error) { throw new DomainRepositoryError('BAD_REQUEST', String((error as Error).message)); }
      const { _children, id: _untrustedId, ...header } = input;
      return inTransaction(() => {
        aggregateCreating.add(entityName);
        try {
          const parent = this.create(entityName, header, actor);
          for (const group of groups) {
            for (const row of group.records) {
              const { id: _childId, ...values } = row;
              this.create(group.entity, { ...values, [group.via]: parent.id }, actor);
            }
          }
          const result = this.get(entityName, parent.id, actor);
          try { assertAggregateTotals(aggregate, result); }
          catch (error) { throw new DomainRepositoryError('BAD_REQUEST', String((error as Error).message)); }
          return result;
        } finally { aggregateCreating.delete(entityName); }
      });
    }
    return inTransaction(() => {
    const entity = entityPlan(entityName);
    if (!allowed(actor, entityName, 'create')) deny(entityName, 'create');
    // After the permission check, so a denied actor never reaches the product's own code,
    // and before anything reads the values, so a derived field is derived once. Returning
    // nothing leaves the submission as it was.
    const context = { entity: entityName, actor: Object.freeze(actor) };
    const createFields = createFieldsFor(entityName, actor);
    if (createFields && Object.keys(input).some(field => !createFields.includes(field))) deny(entityName, 'create');
    if (!mutationAuthorized(true, businessRules as MutationAuthorizationRules, { ...context, operation: 'create', input, phase: 'mutation' })) deny(entityName, 'create');
    // Hooks validate the same trusted subject identity that will be persisted. The
    // client deliberately omits bound relations; neither it nor a hook may choose them.
    const createSubject = actorSubject(domainPlan, actor, rowsOf);
    const boundInput = applyActorSubjectRelations(
      domainPlan, entity, stripForeignCreateFields(entity, input, actor.role), actor, createSubject,
    );
    const submittedRaw = businessRules.beforeCreate?.(boundInput, context) ?? boundInput;
    const protectedPasscode = protectAccountPasscode(domainPlan, entity, normalizeLookupData(submittedRaw, entity.lookup));
    const submitted = protectedPasscode.data;
    const recordId = typeof submitted.id === 'string' && submitted.id ? submitted.id : randomUUID();
    const data = prepareCreateData(
      domainPlan,
      entity,
      // Before anything else reads the input: a relation pointing at the entity this
      // role *is* is not a value the client gets to send. Overwritten rather than
      // defaulted, so a submitted id naming somebody else's record cannot survive.
      //
      // Not stripped a second time. `filledBy` withholds a field from *other creators*;
      // the client's copy already went at `boundInput`, so whatever `filledBy` column is
      // in `submitted` now was written by the product's own `beforeCreate` -- the segment
      // count a message costs, the balance a top-up leaves behind. Stripping here again
      // erased exactly those values and left the column empty on every row.
      applyActorSubjectRelations(domainPlan, entity, submitted, actor, createSubject),
      actor,
      nextAutonumber,
      // Chosen before the data is prepared, not after: a pack that derives a field from
      // `$record.id` on creation is asking a question that has no answer until this line
      // has run. Same value either way -- it is only the ordering that moved.
      recordId,
    );
    // 附件落盘:data URL 换成 `/api/files/<id>`,字节离开这一行 JSON(见 file-storage.ts)。
    // 在校验之后(上面的 prepareCreateData 已经按签名、扩展名、摘要认过它)、在存进去之前。
    storeUploadValues(entityName, data, actor, recordId);
    // 跨记录那两类,在这一行之前问 -- 「保持数据不变」说的就是这个位置。
    assertOrdinaryStateWrite(domainPlan, entityName, null, data);
    assertAccountManagement(entityName, data, undefined, actor);
    assertWritableRelations(entity, data, actor, undefined,
      new Set(Object.keys(submittedRaw).filter(key => submittedRaw[key] !== boundInput[key])));
    assertCrossRecordInvariants(entityName, data, null);
    const now = Date.now();
    const authority = resolveCreateAuthority(data, actor, entityName);
    authority.tenantId = accountTenantOf(domainPlan, entityName, data) ?? authority.tenantId;
    // The row and the records its own `record_created` workflows make, together or not at
    // all. Without the transaction a `create_record` step that cannot satisfy a required
    // field on its target throws *after* the parent row is committed, and the operator's
    // red message then describes a create that did happen — the same disagreement
    // `runAction` wraps its own walk to avoid.
    const inserted = inTransaction(() => {
      if (!parentScopeAllowed(actor, entityName, data)) deny(entityName, 'create');
      // The same refusal `allowed()` makes for every other verb, asked here because `create`
      // is the one write with no stored row to hand it: a child's scope is knowable only by
      // following the required references in the values being inserted. Hanging a new row off
      // somebody else's host is a cross-scope write like any other, and refusing it after the
      // grant rather than instead of it keeps 403 the answer to 「不该由这个身份写」.
      if (scopeConflict(actor, entityName, data)) deny(entityName, 'create');
      // 套餐的记录上限(`quota.ts`):授权与范围都过了之后、落行之前问一句「还装得下吗」。
      assertRecordQuota();
      recordInsert(entityName, () => domainDatabase
        .prepare(
          'INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
        )
        .run(entityName, recordId, authority.ownerId, authority.tenantId, JSON.stringify(data), now, now));
      audit(actor, entityName, recordId, 'create', data);
      const row = read(entityName, recordId);
      if (!row) {
        throw new DomainRepositoryError('INTERNAL_SERVER_ERROR', 'Created record not found');
      }
      runCreatedRecordWorkflows(entityName, row, actor);
      enqueueThresholdReminders(entityName, row);
      businessRules.afterCreate?.(ruleSnapshot(row), { ...context, record: ruleSnapshot(row) });
      return read(entityName, recordId) ?? row;
    });
    // delta 报在 `create` 那个动词上,不在这里 —— 聚合创建会让这个函数对每条子记录再走一遍,
    // 报在这里等于同一次调用打出好几行,而外面读代码的人在 `create` 上又看不到它。
    // Read again afterwards, so a rule that also touched *this* record does not have to
    // return the row it wrote, and cannot leave the caller holding the one from before it
    // ran. Every exit from this repository still stamps the row authority through
    // `publicRecord`, which is what `row-level-authority` holds it to.
    // 到期提醒跟着写入走:一条「日期设为今天」的待办保存后,不该等一分钟才响。见 `sweepSoonFor`。
    sweepSoonFor(entityName);
    const created = read(entityName, recordId) ?? inserted;
    // 和 `get` 走同一条:合计要算上,算式要跟着合计走一遍。
    //
    // 少了这一句,刚建出来的那条记录返回的是一个没有合计的行 —— `spent` 缺席,于是
    // `remaining` 和 `使用率` 都是 `null`。刷新一下就对了,而**没人会刷新**:读的人刚按下
    // 保存,屏幕上那几列是空的,这正是「保存成功但数字没动」被一次次判下来的那种样子。
    const response = withRollups(
      entityName, [created], [publicRecord(created, entityName, actor, true)], actor,
    )[0];
    return protectedPasscode.initialPasscode
      ? { ...response, _initialPassword: protectedPasscode.initialPasscode }
      : response;
    });
  },

  update(
    entityName: string,
    id: string,
    input: Record<string, unknown>,
    expectedVersion: number,
    actor: DomainActor,
  ): DomainRecord {
    // 和 `create` 对称:两个动词都在自己这一层报出这次写入对送来的值做了什么。
    const updated = aggregateMutation(entityName, id, input, () => this.updateRecord(entityName, id, input, expectedVersion, actor));
    const stored = read(entityName, id);
    if (stored) reportWriteDelta('update', entityName, id, input, stored);
    return updated;
  },

  updateRecord(
    entityName: string,
    id: string,
    input: Record<string, unknown>,
    expectedVersion: number,
    actor: DomainActor,
  ): DomainRecord {
    return inTransaction(() => {
    const entity = entityPlan(entityName);
    if (entity.createAggregate && Object.hasOwn(input, '_children')) {
      const aggregate = entity.createAggregate;
      const parent = read(entityName, id);
      if (!parent) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
      if (!allowed(actor, entityName, 'update', parent)) deny(entityName, 'update');
      let groups: ReturnType<typeof aggregateChildren>;
      try { groups = aggregateChildren(aggregate, input._children); }
      catch (error) { throw new DomainRepositoryError('BAD_REQUEST', String((error as Error).message)); }
      const original = Object.fromEntries(groups.map(group => [group.entity,
        rowsOf(group.entity).filter(row => String(row[group.via]) === id
          || String(row[group.via]) === String(parent[entity.primaryField])),
      ]));
      try { assertAggregateVersions(aggregate, input._childVersions, original); }
      catch (error) { throw new DomainRepositoryError('CONFLICT', String((error as Error).message)); }
      for (const group of groups) {
        const ids = group.records.filter(row => row.id).map(row => String(row.id));
        if (new Set(ids).size !== ids.length || ids.some(childId => !original[group.entity].some(row => row.id === childId))) {
          throw new DomainRepositoryError('BAD_REQUEST', `${group.entity}: invalid child identity`);
        }
      }
      const { _children, _childVersions, ...header } = input;
      aggregateEditing.add(`${entityName}:${id}`);
      try {
        this.updateRecord(entityName, id, header, expectedVersion, actor);
        for (const group of groups) {
          const kept = new Set(group.records.filter(row => row.id).map(row => String(row.id)));
          for (const row of original[group.entity]) {
            if (!kept.has(row.id)) this.remove(group.entity, row.id, row.version, actor);
          }
          const childEntity = entityPlan(group.entity);
          const editable = new Set(childEntity.fields.filter(field => !field.derived && !field.formula && !field.rollup).map(field => field.name));
          for (const row of group.records) {
            const values = Object.fromEntries(Object.entries(row).filter(([key]) => editable.has(key)));
            values[group.via] = id;
            const existing = row.id ? original[group.entity].find(item => item.id === row.id) : undefined;
            if (!existing) this.create(group.entity, values, actor);
            else if (Object.entries(values).some(([key, value]) => JSON.stringify(existing[key]) !== JSON.stringify(value))) {
              this.update(group.entity, existing.id, values, existing.version, actor);
            }
          }
        }
        return this.get(entityName, id, actor);
      } finally { aggregateEditing.delete(`${entityName}:${id}`); }
    }
    const current = read(entityName, id);
    if (!current) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
    // Said before the role check, and said differently: 「你没有权限」 is the wrong answer
    // to an edit refused because the record is finished, and it is the answer the operator
    // would file a bug about. CONFLICT rather than FORBIDDEN for the same reason — nothing
    // about this actor would make the write succeed.
    const closed = closedBy(machinesFor(entityName), current);
    if (closed) {
      throw new DomainRepositoryError(
        'CONFLICT',
        `${entity.label} is closed at "${closed.state}" and cannot be edited`,
      );
    }
    if (!allowed(actor, entityName, 'update', current)) deny(entityName, 'update');
    if (!mutationAuthorized(true, businessRules as MutationAuthorizationRules, { entity: entityName, operation: 'update', actor, record: current, input, phase: 'mutation' })) deny(entityName, 'update');
    const requestedRaw = businessRules.beforeUpdate?.(input, writeRuleContext(entityName, actor, current))
      ?? input;
    const priority = entity.lookup?.priority;
    const changesPriority = priority && (Object.hasOwn(requestedRaw, priority.field)
      || (priority.multiField && Object.hasOwn(requestedRaw, priority.multiField)));
    const normalizedRequest = changesPriority
      ? { ...requestedRaw, [priority.field]: normalizeLookupData({ ...current, ...requestedRaw }, entity.lookup)[priority.field] }
      : requestedRaw;
    const requested = protectAccountPasscode(domainPlan, entity, normalizedRequest).data;
    // The field scope, enforced here rather than trusted from the form. The renderer draws
    // only these fields, and a request that names another one is refused by name — silently
    // dropping it would persist a record that disagrees with what was submitted, which is
    // the failure the audit trail exists to make impossible.
    const writable = writableFieldsFor(actor, entityName);
    if (writable !== true) {
      const permitted = new Set(writable);
      // 收窄的是**这个人**能改什么,不是服务端自己能改什么。`beforeUpdate` 是产品自己的规则
      // 代码,它顺手盖上的列(最近活动时间、由分类算出的优先级)不是表单提交的;原先这里
      // 对钩子的输出整份检查,于是一个只被授权改「임시 메모」的保安,存一条备注就被拒:
      // `refused: priorityRank, plateNo, lastSeenAt` —— 三个都是钩子写的,一个都不是他填的。
      // 实测一份安保台账上「保安可添加临时备注」这一条因此整段不通,而静态门全绿。
      // 所以只对客户端送来的键做收窄;钩子新增的键按服务端代码对待。
      const submittedByClient = new Set(Object.keys(input));
      const refused = Object.keys(requested).filter(
        name => submittedByClient.has(name) && !permitted.has(name) && !name.startsWith('_'),
      );
      if (refused.length > 0) {
        throw new DomainRepositoryError(
          'FORBIDDEN',
          `Role ${actor.role} may only update ${writable.join(', ') || '(no fields)'} on ${entityName}; refused: ${refused.join(', ')}`,
        );
      }
    }
    const accepted = stripActorSubjectRelations(domainPlan, entity, requested, actor.role);
    assertOrdinaryStateWrite(domainPlan, entityName, current, accepted);
    for (const field of entity.fields) {
      if (field.trackVisits && Object.hasOwn(accepted, field.name)) accepted[field.name] = current[field.name] ?? 0;
    }
    // A lifecycle column is not an ordinary writable field. `transition` has always held a
    // state change to the edges its machine declares; this verb did not, so the machine was
    // advisory to anyone holding `update` — see `unreachableStateEdit`.
    // 归属不是表单能改的。
    //
    // `applyCreateAuthorityFields` 在创建那一刻把 `ownerId` / `owner` / `createdBy` / `tenantId`
    // 盖成这次操作者的身份,而更新从来没有再问一次 —— 于是同一个人可以在编辑表单里把创建者
    // 改成别人。一份交付被这样判过 major:「Developer 可编辑和删除 Kurucu 创建的个人报价,
    // 创建者字段还可由表单改写」,而后半句正是前半句能成立的原因:按行归属的授权读的就是这一列,
    // 改得动它,就等于自己给自己发一张通行证。
    //
    // 存的那份值直接盖回去,而不是按名拒绝。理由和 `sensitive` 那一段相同:每一个编辑表单的
    // 草稿都是整条记录的副本,归属列原样带回来是常态而不是攻击,按名拒绝会让每一次普通编辑都
    // 变成 403。服务端的答案压过提交的答案,记录不动,操作照常完成。
    for (const column of ['ownerId', 'owner', 'createdBy', 'tenantId', 'tenant']) {
      if (Object.hasOwn(accepted, column) && Object.hasOwn(current, column)) {
        accepted[column] = current[column];
      }
    }
    const jump = unreachableStateEdit(domainPlan, entityName, current, accepted);
    if (jump) {
      throw new DomainRepositoryError(
        'BAD_REQUEST',
        `${entityName}.${jump.field} cannot move from ${jump.from} to ${jump.to}: `
        + `${jump.reachable.length > 0 ? `reachable from here: ${jump.reachable.join(', ')}` : 'nothing is reachable from here'}`,
      );
    }
    // 这条边走得通,不等于**这个人**走得通。
    //
    // `unreachableStateEdit` 上面问的是「机器里有没有这条边」,而 `transition` 那个动词一直
    // 还问第二个问题:这条边声明的 `allowedRoles` / `ownerOnly` / 审批门,以及这个角色被授予的
    // transitions。普通的 `update` 从不问它,于是任何拿着 `update` 的人都能把状态直接写成
    // 目标值,把一整套状态授权绕过去 —— 一份交付被判 blocker:「Personel 可从销售列表编辑
    // 必填状态并将自己的待处理销售保存为已交付」。
    //
    // 强制的是这条边**自己声明**的限制(名单 / 只限本人 / 审批门),不是「这个角色有没有被
    // 显式授予迁移」—— 后者是 `transition` 动词的契约,而语料里绝大多数角色持有 `update` 却
    // 没有任何 `transitions` 授权,用它来卡普通编辑会把每一次碰到状态列的保存都变成 403。
    // 契约没写限制的边,这里一个字都不说。找不到边的情况留给上面那道检查。
    // The edge's values/guards see exactly the filtered, normalized candidate that will
    // be persisted, including unchanged required values and protected ownership fields.
    const data = structuredClone(normalizeData(entity, { ...current, ...writableData(entity, accepted) }, true));
    // 必填在编辑上也成立 —— 之前不成立。`normalizeData(…, true)` 是 `partial`,而必填整段写在
    // `if (!partial)` 里面,于是同一个契约声明在创建时 400、在编辑时 200:一次普通编辑可以把
    // 必填列写成 `null` 或者空串。
    //
    // 读的是服务端合并之后的行(`current` + 这次可写的提交),不是客户端送来的那几个字段 ——
    // 判据和理由都在 `clearedRequiredField` 上,连同「`false` / `0` 算已填」那一条:取消勾选
    // 一个必填布尔提交的是 `false`,判成缺值会让「停用这个开关」永远做不成。
    const cleared = clearedRequiredField(entity, current as Record<string, unknown>, writableData(entity, accepted));
    if (cleared !== undefined) {
      throw new DomainRepositoryError('BAD_REQUEST', `${entity.name}.${cleared} is required`);
    }
    // 附件落盘,与 createRecord 同一处约定:校验之后、存进去之前(见 file-storage.ts)。
    storeUploadValues(entityName, data, actor, id);
    const stateField = typeof entity.stateField === 'string' ? entity.stateField : null;
    let moveContext: { entity: string; actor: DomainActor; record: StoredDomainRecord; to: string; values: Record<string, unknown> } | undefined;
    if (stateField && Object.hasOwn(data, stateField)) {
      const to = String(data[stateField] ?? '');
      const from = String(current[stateField] ?? '');
      if (to !== '' && to !== from) {
        // A target label may also belong to an auxiliary machine. Resolve only the
        // declared primary lifecycle field, retaining declaration order for its edges.
        const machine = machinesFor(entityName).find(item => item.field === stateField
          && item.transitions.some(edge => edge.to === to
            && (edge.from.includes('*') || edge.from.includes(from))));
        const edge = machine?.transitions.find(
          transition => transition.to === to
            && (transition.from.includes('*') || transition.from.includes(from)),
        );
        const candidate = { ...current, ...data };
        // The refusal is caught, not just tested. When it carries its own sentence -- the
        // `condition` branch -- that sentence *is* the message, because it names the column
        // and the value the reader has to go and change. The role sentence stays the wording
        // for every other branch, where the reader genuinely cannot proceed alone. Written
        // once here rather than recomposed: `transition-condition.ts` is the only place that
        // says this, and a second phrasing at the call site is how this family drifts back.
        if (edge) {
          const refusal = transitionRestrictionRefuses(domainPlan, entityName, edge, actor, candidate);
          if (refusal) {
            throw new DomainRepositoryError(
              'FORBIDDEN',
              typeof refusal === 'string'
                ? refusal
                : `Role ${actor.role} may not move ${entityName}.${stateField} from ${from} to ${to}`,
            );
          }
          // Role restrictions were checked above with update's existing semantics;
          // unlike the dedicated verb, update does not require a transition grant.
          const constraintError = evaluateTransitionConstraints({ ...edge, allowedRoles: undefined }, { actor, record: candidate });
          if (constraintError) throw new DomainRepositoryError('FORBIDDEN', constraintError);
          moveContext = { ...writeRuleContext(entityName, actor, current), to, values: data };
        }
      }
    }
    // 记录不变量对着**合并之后**的行判,不是对着这次送来的那几个字段:「退款不超过已付」里的
    // 已付常常一个字都没改,而它正是要比的那一边。
    const invariant = recordInvariantProblem(domainPlan, entity, data);
    if (invariant) throw new DomainRepositoryError('BAD_REQUEST', invariant);
    // 跨记录那两类,带上自己的 id:不动那几列的更新不该撞上自己,改金额的更新也不该把旧金额
    // 和新金额一起算进合计。
    if (!parentScopeAllowed(actor, entityName, data)) deny(entityName, 'update');
    // Asked again on the *merged* values, not only on the row as it stood. `allowed()` above
    // refused a row already sitting in another scope; this refuses an update that *moves* one
    // there — repointing a child's required reference at somebody else's host writes a row
    // out of this actor's reach, and the row it started from was legitimately theirs.
    if (scopeConflict(actor, entityName, data)) deny(entityName, 'update');
    inTransaction(() => {
    assertWritableRelations(entity, accepted, actor, current,
      new Set(Object.keys(requestedRaw).filter(key => requestedRaw[key] !== input[key])));
    assertCrossRecordInvariants(entityName, data, id, current);
    assertAccountManagement(entityName, data, current, actor);
    const accountRefusal = accountMutationRefusal(domainPlan, entity, current, data, actor, rowsOf);
    if (accountRefusal) throw new DomainRepositoryError('FORBIDDEN', accountRefusal);
    runBeforeStateMove(moveContext);
    assertOrdinaryStateWrite(domainPlan, entityName, current, data);
    const result = domainDatabase
      .prepare(
        'UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ? AND version = ?',
      )
      .run(JSON.stringify(data), Date.now(), entityName, id, expectedVersion);
    if (result.changes !== 1) {
      throw new DomainRepositoryError('CONFLICT', 'Record version conflict');
    }
    syncAccountTenant(entityName, id, data);
    audit(actor, entityName, id, 'update', requested);
    });
    // delta 报在 `update` 那个动词上,不在这里 —— 和 `create` 同一条:`updateRecord` 在聚合
    // 那一路上会对自己再走一遍,报在这里会让同一次调用打出好几行。
    const stored = read(entityName, id);
    if (stored) {
      sweepSoonFor(entityName);
      synchronousWriteHook(businessRules.afterUpdate, () =>
        businessRules.afterUpdate?.(ruleSnapshot(stored), writeRuleContext(entityName, actor, current)));
      runTransitionedRecordWorkflows(entityName, current, stored, actor);
      if (moveContext) businessRules.afterTransition?.(ruleSnapshot(read(entityName, id) ?? stored), moveContext);
      revokeChangedAccountSessions(entity, stored, current);
    }
    return this.get(entityName, id, actor);
    });
  },

  transition(
    entityName: string,
    id: string,
    to: string,
    expectedVersion: number,
    actor: DomainActor,
    input: Record<string, unknown> = {},
    idempotencyKey: string = randomUUID(),
  ): DomainRecord {
    const entity = entityPlan(entityName);
    const operation = { entity: entityName, id, expectedVersion, operation: `transition:${to}` };
    const initial = read(entityName, id);
    if (!initial) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
    if (!allowed(actor, entityName, 'read', initial)) deny(entityName, 'read');
    // Include all inbound protected edges on a receipt retry: the original source state
    // is gone, but authentication must still precede the idempotency cache.
    const sensitiveTargets = domainPlan.stateMachines.filter(machine => machine.entity === entityName)
      .flatMap(machine => machine.transitions.filter(edge => edge.to === to && edge.reauth));
    if (sensitiveTargets.length) {
      if (!sensitiveTargets.some(edge => recordTransitionAllowed(domainPlan, entityName, edge, actor, initial))) {
        throw new DomainRepositoryError('FORBIDDEN', 'Sensitive operation is not permitted');
      }
      requireSensitivePassword(operation, actor);
    }
    const fingerprint = createHash('sha256').update(JSON.stringify({
      actor: actor.id, role: actor.role, principal: sensitivePrincipal(operation, actor), entityName, id, to, expectedVersion, input,
    })).digest('hex');
    return inTransaction(() => runIdempotentAction(idempotencyKey, fingerprint, () => {
    const current = read(entityName, id);
    if (!current) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
    const machine = resolveTransitionStateMachine(domainPlan, entityName, to, current);
    if (!machine) throw new DomainRepositoryError('BAD_REQUEST', 'Invalid state transition');
    const from = current[machine.field];
    const transition = machine.transitions.find(
      item =>
        item.to === to &&
        (item.from.includes('*') || item.from.includes(String(from))),
    );
    if (!transition || String(from) === to) throw new DomainRepositoryError('BAD_REQUEST', 'Invalid state transition');
    if (!recordTransitionAllowed(domainPlan, entityName, transition, actor, current)) {
      throw new DomainRepositoryError(
        'FORBIDDEN',
        `Role is not allowed to run transition ${transition.label ?? transition.to} on ${entityName}`,
      );
    }
    // 边合法、角色也允许,还差契约自己说的那一条:这条记录该有的子记录到齐了没有。
    //
    // 一份交付被判 blocker:一笔 ₺140,000 的销售不带任何条目和付款就提交了。校验放在推进这一步
    // 而不是创建,理由和关闭态放行一样,都写在 `required-children.ts` 顶上。
    refuseMissingChildren(entity, machine, current as Record<string, unknown>, to);
    // The machine allows the edge and the roles permit it; whether *this* business does is
    // the question no contract states -- a client cancelling an appointment that has
    // already started, say. `applyStateMove` calls the same hook for the command door.
    // A transition's `requireFields` is a client-supplied merge like any other -- it just
    // arrives through a different verb than `update`, which has stripped bound relations
    // from the moment this mechanism landed. Without this, a role that may run any
    // transition requiring any field could repoint `Order.member` at somebody else, past
    // the guard on the verb that was actually hardened.
    //
    // Stripped here so a forged value cannot satisfy the transition's own constraint on
    // its way in, and again on the assembled input below so that `a transition never
    // writes a bound relation` holds at the one statement that writes -- whatever a
    // contract's side effects declare.
    const requiredFieldValues = normalizeData(
      entity,
      stripActorSubjectRelations(
        domainPlan,
        entity,
        transitionRequiredFieldValues(transition, input),
        actor.role,
      ),
      true,
    );
    const constraintError = evaluateTransitionConstraints(transition, {
      actor,
      record: { ...current, ...requiredFieldValues },
    });
    if (constraintError) throw new DomainRepositoryError('FORBIDDEN', constraintError);
    const sideEffects = transitionSideEffectValues(transition, actor, current);
    // Side effects that assign the acting record itself survive the strip; see
    // `actorOwnSubjectValues` for the half-committed 接单 this closes.
    const transitionInput = actorOwnSubjectValues(
      stripActorSubjectRelations(
        domainPlan,
        entity,
        {
          ...requiredFieldValues,
          [machine.field]: to,
          ...sideEffects,
        },
        actor.role,
      ),
      sideEffects,
      actorBoundRelationFields(domainPlan, entity, actor.role),
      actor,
    );
    // Signature transitions should leave durable signer evidence when the contract
    // declares the conventional fields. This keeps approval/sign actions auditable
    // without requiring every generated workflow to repeat the same three assignments.
    const transitionLabel = String(transition.label ?? to).toLowerCase();
    // 「准备去签」不是签。`Prêt à signer` / `ready to sign` / `待签署` 和签名那一条含同一个
    // 词根,而它们是同一台状态机上的两条边:准备那一条到的状态**还留着**一条同样含词根的出向
    // 边(那才是签名),签名那一条到的状态没有。按结构分,不按词表分 —— 一份法语工时表上,
    // 「Prêt à signer」曾把签名人和签署时间盖在一张还没签的表上,而每一道静态门都是绿的。
    const looksLikeSignature = (label: string) => /sign|签署|assin|firma|approv|批准/u.test(label.toLowerCase());
    const destinationStillSigns = machine.transitions.some(edge =>
      edge.from.includes(to) && looksLikeSignature(String(edge.label ?? edge.to)));
    if (looksLikeSignature(transitionLabel) && !destinationStillSigns) {
      const declared = new Set(entity.fields.map(item => item.name));
      // 签名人是**谁**,不是哪个账号句柄。`actor.id` 在演示登录下是 `account:Employee:initial-…`,
      // 印在合同和工时表上读不出是谁;`subjectIdentity` 是每次请求按绑定行刷新的那个名字。
      const signerName = actor.subjectIdentity ?? actor.id;
      if (declared.has('signerName') && isMissingRequiredValue(transitionInput.signerName)) {
        transitionInput.signerName = signerName;
      }
      if (declared.has('signerTitle') && isMissingRequiredValue(transitionInput.signerTitle)) {
        transitionInput.signerTitle = actor.role;
      }
      if (declared.has('signedAt') && isMissingRequiredValue(transitionInput.signedAt)) {
        transitionInput.signedAt = new Date().toISOString();
      }
    }
    const data: Record<string, unknown> = structuredClone({
      ...normalizeData(entity, current, true),
      ...normalizeData(entity, transitionInput, true),
    });
    const moveContext = { ...writeRuleContext(entityName, actor, current), to, values: data };
    assertOrdinaryStateWrite(domainPlan, entityName, current, data, { field: machine.field, to });
    businessRules.beforeTransition?.(moveContext);
    assertOrdinaryStateWrite(domainPlan, entityName, current, data, { field: machine.field, to });
    inTransaction(() => {
      assertCrossRecordInvariants(entityName, data, id, current);
      assertAccountManagement(entityName, data, current, actor);
      const accountRefusal = accountMutationRefusal(domainPlan, entity, current, data, actor, rowsOf);
      if (accountRefusal) throw new DomainRepositoryError('FORBIDDEN', accountRefusal);
      const result = domainDatabase
        .prepare(
          'UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ? AND version = ?',
        )
        .run(JSON.stringify(data), Date.now(), entityName, id, expectedVersion);
      if (result.changes !== 1) {
        throw new DomainRepositoryError('CONFLICT', 'Record version conflict');
      }
      // The row, audit, product hook, related writes and session revocation are one unit.
      // A failing hook therefore leaves the previous state and version intact.
      syncAccountTenant(entityName, id, data);
      audit(actor, entityName, id, `transition:${transition.label ?? transition.to}`, data);
      runTransitionedRecordWorkflows(entityName, current, read(entityName, id) ?? current, actor);
      businessRules.afterTransition?.(ruleSnapshot(read(entityName, id) ?? current), moveContext);
      const stored = read(entityName, id);
      if (stored) revokeChangedAccountSessions(entity, stored, current);
    });
    return this.get(entityName, id, actor);
    }));
  },

  runAction(
    entityName: string,
    id: string,
    actionId: string,
    expectedVersion: number,
    actor: DomainActor,
    idempotencyKey: string = randomUUID(),
  ): DomainActionResult {
    entityPlan(entityName);
    const action = domainPlan.actions.find(
      item => item.id === actionId && item.entity === entityName,
    );
    if (!action) throw new DomainRepositoryError('NOT_FOUND', 'Unknown record action');
    const operation = { entity: entityName, id, expectedVersion, operation: `action:${actionId}` };
    const initial = read(entityName, id);
    if (!initial) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
    if (!allowed(actor, entityName, 'read', initial)) deny(entityName, 'read');
    if (!recordActionAllowed(domainPlan, entityName, actionId, actor, read(entityName, id) ?? {})) {
      throw new DomainRepositoryError(
        'FORBIDDEN',
        `Role is not allowed to run ${actionId} on ${entityName}`,
      );
    }
    // One transaction for the whole walk. A step that throws — a `create_record` missing a
    // required field on its target is the measured one — takes every earlier step's write
    // back out with it, so the operator's red message and the record agree.
    const steps = domainPlan.workflows.filter(workflow => workflow.definition.enabled !== false
      && (action.workflows.includes(workflow.id) || action.definition.workflowId === workflow.id))
      .flatMap(workflow => workflow.steps);
    // One reading of "which column is the lifecycle" for this whole preflight. Both
    // readers below only *look* -- projecting where the record would stand, and finding the
    // edges that demand re-authentication. The move itself resolves once, inside
    // `applyStateMove`; handing that same rule to a reader is the rule being used, not a
    // second answer to it.
    const lifecycleOf = (field: unknown) => resolveActionStateMachine(domainPlan, entityName, field);
    // A workflow's ordinary update is not a state-move door. Preflight those writes
    // before any create/notification, and repeat the guard at the actual SQL write.
    const protectedFields = new Set(machinesFor(entityName)
      .filter(machine => machine.transitions.some(edge => edge.reauth)).map(machine => machine.field));
    const projected = { ...initial };
    for (const step of steps) {
      if (step.type === 'set_state' && typeof step.to === 'string') {
        const machine = lifecycleOf(step.field);
        if (machine) projected[machine.field] = step.to;
      }
      if (step.type !== 'update_record' || !step.values || typeof step.values !== 'object') continue;
      if (!Object.keys(step.values).some(field => protectedFields.has(field))) continue;
      const bound = bindWorkflowRecord(domainPlan, entityName, projected, step.bindings,
        (entity, reference) => domainRepository.get(entity, reference, actor));
      const values = Object.fromEntries(Object.entries(step.values).map(([field, value]) =>
        [field, workflowValue(value, actor, bound)]));
      assertOrdinaryStateWrite(domainPlan, entityName, projected, values);
      Object.assign(projected, values);
    }
    const targets = steps.filter(step => step.type === 'set_state').map(step => ({ field: step.field, to: step.to }));
    if (typeof action.definition.statusValue === 'string') targets.push({ field: action.definition.statusField, to: action.definition.statusValue });
    for (const gate of actionApprovalGates(domainPlan, entityName, actionId)) {
      const policy = approvalPolicyFor(domainPlan, entityName, gate.policyId);
      if (policy?.approvedState) targets.push({ field: policy.stateField, to: policy.approvedState });
    }
    let sensitive = Boolean(action.definition.reauth);
    for (const target of targets) {
      const machine = lifecycleOf(target.field);
      const protectedEdges = machine?.transitions.filter(edge => edge.to === target.to && edge.reauth) ?? [];
      if (!protectedEdges.length) continue;
      if (!protectedEdges.some(edge => recordTransitionAllowed(domainPlan, entityName, edge, actor, initial))) {
        throw new DomainRepositoryError('FORBIDDEN', 'Sensitive operation is not permitted');
      }
      sensitive = true;
    }
    if (sensitive) requireSensitivePassword(operation, actor);
    const fingerprint = createHash('sha256').update(JSON.stringify({
      actor: actor.id, role: actor.role, principal: sensitivePrincipal(operation, actor), entityName, id, actionId, expectedVersion,
    })).digest('hex');
    const previousSensitiveOperation = currentSensitiveOperation;
    currentSensitiveOperation = operation;
    try {
    return inTransaction(() => runIdempotentAction(
      idempotencyKey,
      fingerprint,
      (): DomainActionResult => {
      let current = read(entityName, id);
      if (!current) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
      if (!allowed(actor, entityName, 'read', current)) deny(entityName, 'read');
      if (current.version !== expectedVersion) {
        throw new DomainRepositoryError('CONFLICT', 'Record version conflict');
      }
      let navigateTo: string | undefined;
      // Whether anything below actually moved the record's state. An action that declares a
      // status change and reaches the end of this method without one has not run — see the
      // block after the loop.
      let movedState = false;
      // What a satisfied — or unmet — approval gate has to tell the caller. A gate whose
      // threshold is not yet reached is not a failure and not a success: the approval was
      // recorded and the rest of the workflow did not run, which is two facts a 200 carrying
      // only the record cannot express.
      let approval: DomainActionResult['approval'] | undefined;
      let halted = false;
      // The id of a record this command made on another entity, so the caller can say that a
      // record was created rather than reporting a source record that did not change.
      let createdRelated: string | undefined;
      // Every entity a `create_record` step wrote to, in order. A command whose whole
      // outcome is a record on *another* entity — 「이거 먹었어요」 on a restaurant writing a
      // meal record — leaves the row it was pressed on unchanged, so without this the client
      // has nothing to say and the press reads as the silent no-op it is not.
      const createdEntities: string[] = [];
      const workflowIds = new Set([
        ...action.workflows,
        ...(typeof action.definition.workflowId === 'string'
          ? [action.definition.workflowId]
          : []),
      ]);
      for (const workflowId of workflowIds) {
        if (halted) break;
        const workflow = domainPlan.workflows.find(item => item.id === workflowId);
        if (!workflow || workflow.definition.enabled === false) continue;
        for (const [index, step] of workflow.steps.entries()) {
          // Target creation uses the authorized computed projection and binds only
          // after that read. It retains the command's authority and recipient walk.
          if (step.type === 'create_record' && typeof step.entity === 'string') {
            executeCreateStep(step, actor, current, entityName, workflow.id);
            createdEntities.push(step.entity);
            continue;
          }
          let stepRecord: Record<string, unknown>;
          const bindingContext: WorkflowBindingContext | undefined = step.type === 'notify' ? {} : undefined;
          try {
            stepRecord = bindWorkflowRecord(domainPlan, entityName, current, step.bindings,
              (entity, reference) => domainRepository.get(entity, reference, actor), bindingContext);
          } catch (error) {
            if (error instanceof DomainRepositoryError) throw error;
            throw new DomainRepositoryError('BAD_REQUEST', error instanceof Error ? error.message : 'Invalid workflow binding');
          }
          const unmet = workflowRequirementRefusal(step.requires, stepRecord);
          if (unmet) throw new DomainRepositoryError('BAD_REQUEST', unmet);
          if (step.type === 'navigate_view' && typeof step.targetView === 'string') {
            navigateTo = step.targetView;
            continue;
          }
          if (step.type === 'update_record' && step.values && typeof step.values === 'object') {
            const values = Object.fromEntries(
              Object.entries(step.values as Record<string, unknown>).map(([field, value]) => [
                field,
                workflowValue(value, actor, stepRecord),
              ]),
            );
            current = persistActionUpdate(
              entityName,
              id,
              current,
              values,
              current.version,
              actor,
            );
            continue;
          }
          // Telling something outside this product that the record moved.
          //
          // Compiled from `{"type": "notify", "integration": ..., "title": ..., "body": ...}`
          // and executed here rather than after the command, so a later step that throws
          // takes the message back with it -- `runAction` runs in one transaction, and a
          // notification about a state change that was rolled back is worse than none.
          //
          // Enqueue, not send: the network is the one thing in this loop that can hang, and
          // an operator waiting on a Feishu timeout to learn whether their approval landed
          // has been told the wrong thing about their own click. `deliverDueOutbox` sends,
          // retries and records; see `integrations.ts` for that contract.
          if (step.type === 'notify' && typeof step.integration === 'string') {
            const integrations = (domainPlan as { integrations?: IntegrationDeclaration[] }).integrations ?? [];
            const integration = integrations.find(item => item.id === step.integration);
            if (step.requireConfigured === true && (!integration || !resolveAdapter(integration).configured)) {
              throw new DomainRepositoryError('BAD_REQUEST', 'Notification channel is not configured; nothing was sent');
            }
            const payload = step.payload && typeof step.payload === 'object' && !Array.isArray(step.payload)
              ? Object.fromEntries(Object.entries(step.payload).map(([key, value]) => [key, workflowValue(value, actor, stepRecord)])) : {};
            if (integration?.kind === 'smtp' && integration.config?.recipientFromPayload === true
              && (typeof payload.to !== 'string' || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/u.test(payload.to))) {
              throw new DomainRepositoryError('BAD_REQUEST', 'A valid recipient email is required');
            }
            enqueueOutbox(
              integrations,
              {
                integration: step.integration,
                title: fillTemplate(String(step.title ?? actionId), stepRecord),
                body: fillTemplate(String(step.body ?? ''), stepRecord),
                payload: { ...payload, __requireConfigured: step.requireConfigured === true,
                  __workflowDelivery: { actor, bindings: step.bindings, requires: step.requires, bindingContext },
                  entity: entityName, recordId: id, actionId, actorId: actor.id },
              },
            );
            continue;
          }
          if (step.type === 'approval_gate') {
            const moved = workflow.steps.slice(index + 1).some(later => later.type === 'set_state');
            const gate = runApprovalGate(entityName, id, step, current, actor, !moved);
            approval = gate.approval;
            if (!gate.approval.satisfied) {
              // The signature is recorded and the record has not moved. Every later step —
              // here and in any workflow after this one — is what the approval was gating,
              // so none of it runs.
              halted = true;
              break;
            }
            // What "approved" means, when the workflow does not say. 120 of the corpus's 382
            // gates are the whole of their workflow: no `set_state` after them, so a
            // satisfied gate that only returned `true` would still leave the click with
            // nothing to show for it. The policy's own `approvedState` is the declaration to
            // read, and it is read only when no later step in this workflow already moves
            // that column — otherwise the gate and the `set_state` behind it would both
            // apply the same edge and the second would be refused as illegal.
            const target = gate.policy.approvedState;
            if (target && !moved) {
              current = applyStateMove(
                entityName, id, current, gate.policy.stateField, target, actor, 'approval', operation,
              );
              movedState = true;
            }
            continue;
          }
          if (step.type === 'set_state' && typeof step.to === 'string') {
            current = applyStateMove(entityName, id, current, step.field, step.to, actor);
            movedState = true;
          }
        }
      }

      // An action whose state change is declared on the action itself rather than in a
      // workflow.
      //
      // `type: "update_status"` carries `statusField` and `statusValue` in the app
      // definition, and until this ran nothing on the server read either of them: the loop
      // above executes *workflow steps*, and every one of the corpus's nine `update_status`
      // actions declares no workflow at all -- `workflowId: null`, no `record_command`
      // trigger naming it. The set was empty, the loop did nothing, and the method returned
      // `{ record: publicRecord(current) }` -- HTTP 200, record unchanged. The client then
      // invalidated its queries on success and re-rendered the same state.
      //
      // A silent success is the worst shape this could have: a delivered restaurant product
      // shipped 取消我的订座 as a visible, permitted, clickable command that did nothing and
      // reported nothing, and an acceptance review could only describe it as a "risk" of the
      // status not changing, because there is no error anywhere to point at.
      // `sync-implementation-coverage.mjs` already reads `statusField`/`statusValue` as the
      // action's anchors, so the contract and the coverage checker both understood the shape
      // that the runtime did not.
      //
      // Through the state machine, not around it. This applies the same transition lookup,
      // the same illegal-edge refusal and the same constraint evaluation as a `set_state`
      // step, so an action cannot jump an edge the lifecycle does not declare -- which is
      // also the answer to "编辑/取消未按订单状态限制": 取消 from an already-terminal state now
      // fails loudly instead of being permitted by an action that never checked.
      const declaredStatus = action.definition as {
        statusField?: unknown;
        statusValue?: unknown;
        type?: unknown;
        targetEntity?: unknown;
        fieldMappings?: unknown;
        showWhen?: unknown;
      };

      // `type: "create_related"` — a command that makes a record on *another* entity out of
      // this one. `operations-backoffice` declares the corpus's only instance,
      // `Quote -> 转销售订单 -> SalesOrder`, carrying `targetEntity`, a `fieldMappings` of
      // target-field-to-source-field, and a `showWhen` limiting it to an accepted quote.
      //
      // Every part of that was compiled and none of it was executed: no workflow is bound, so
      // the loop above had nothing to walk, and the method returned the quote unchanged. The
      // order the button names was never made. It is the same silent 200 as `update_status`
      // before it, one declaration further out.
      //
      // `showWhen` is enforced here as well as drawn from, because a control the client hides
      // is not a permission — the route is still callable and the far end has to hold the
      // rule.
      if (!halted && declaredStatus.type === 'create_related'
        && typeof declaredStatus.targetEntity === 'string') {
        const blocked = showWhenRefusal(declaredStatus.showWhen, current);
        if (blocked) throw new DomainRepositoryError('BAD_REQUEST', blocked);
        createdRelated = createFromWorkflow(
          declaredStatus.targetEntity,
          undefined,
          actor,
          current,
          declaredStatus.fieldMappings,
        );
      }
      //
      // Not after a gate that is still holding. `halted` says the approval threshold was not
      // reached, and the action's own status change is exactly what the gate exists to stand
      // in front of.
      if (!movedState && !halted && typeof declaredStatus.statusValue === 'string') {
        current = applyStateMove(
          entityName,
          id,
          current,
          declaredStatus.statusField,
          declaredStatus.statusValue,
          actor,
          'command', operation,
        );
      }

      if (current.version !== expectedVersion) {
        revokeChangedAccountSessions(entityPlan(entityName), current);
      }

        return {
        record: publicRecord(current, entityName, actor),
        ...(navigateTo ? { navigateTo } : {}),
        ...(approval ? { approval } : {}),
        ...(createdRelated ? { createdRelated } : {}),
        ...(createdEntities.length > 0 ? { createdEntities } : {}),
        };
      },
    ));
    } finally {
      currentSensitiveOperation = previousSensitiveOperation;
    }
  },

  remove(entityName: string, id: string, expectedVersion: number, actor: DomainActor) {
    return aggregateMutation(entityName, id, {}, () => this.removeRecord(entityName, id, expectedVersion, actor));
  },

  removeRecord(entityName: string, id: string, expectedVersion: number, actor: DomainActor) {
    return inTransaction(() => {
    const current = read(entityName, id);
    if (!current) throw new DomainRepositoryError('NOT_FOUND', 'Record not found');
    if (!allowed(actor, entityName, 'delete', current)) deny(entityName, 'delete');
    if (!mutationAuthorized(true, businessRules as MutationAuthorizationRules, { entity: entityName, operation: 'delete', actor, record: current, phase: 'mutation' })) deny(entityName, 'delete');
    const accountRefusal = accountMutationRefusal(domainPlan, entityPlan(entityName), current, null, actor, rowsOf);
    if (accountRefusal) throw new DomainRepositoryError('FORBIDDEN', accountRefusal);
    // 规则先放手：afterCreate 为这一行生出来的从属记录（预订生出的清洁任务）会让下面的引用
    // 检查永远说「还有 1 条记录引用它」，而没有一处能让规则删掉那些从未开始的从属行。
    // 钩子跑在授权之后、引用检查之前，同一个事务里；它删掉的行不再被计数，留下的照旧点名。
    businessRules.beforeRemove?.(ruleSnapshot(current), writeRuleContext(entityName, actor, current));
    // 引用完整性：还有别的记录指着这一行，就不能删。
    //
    // 实测一份租赁台：删掉一个带 3 个活动、2 份预算、1 份合同的客户，200，六条子记录的关系列
    // 从此指向不存在的行——列表印「—」，详情页打不开，验收判「数据库应保证引用完整性」0 分。
    // 只看**必填**关系：一条可空的关系（预算上可选的活动）断了是空，不是坏；一条必填的关系
    // 断了就是孤儿。回的是 409 与一句说清楚被谁引用的话，让读者去处理子记录或换成级联。
    const referrers = referencingRows(entityName, current);
    if (referrers.length > 0) {
      // 说给读者听的那半走 `refuse` —— 这句原来是写死的中文，一份 pt-BR 的产品也照样收到它。
      throw new DomainRepositoryError('CONFLICT', refuse('record.stillReferenced', {
        count: referrers.reduce((sum, item) => sum + item.count, 0),
        detail: referrers.map(item => `${item.label} ${item.count}`).join(', '),
      }));
    }
    if (entityPlan(entityName).deletion?.mode === 'soft') {
      domainDatabase.prepare('INSERT INTO manus_trash (entity,id,snapshot,deleted_by,deleted_at) VALUES (?,?,?,?,?)')
        .run(entityName, id, JSON.stringify(current), actor.id, Date.now());
    }
    const result = domainDatabase
      .prepare('DELETE FROM manus_records WHERE entity = ? AND id = ? AND version = ?')
      .run(entityName, id, expectedVersion);
    if (result.changes !== 1) {
      throw new DomainRepositoryError('CONFLICT', 'Record version conflict');
    }
    // Keep the internal authorization snapshot after the row is gone. `activity` never
    // returns it, but row/tenant scope still needs the exact record it would have checked
    // before deletion; otherwise every successful delete disappears from the feed.
    audit(actor, entityName, id, 'delete', current);
    synchronousWriteHook(businessRules.afterRemove, () =>
      businessRules.afterRemove?.(ruleSnapshot(current), writeRuleContext(entityName, actor, current)));
    businessRules.afterDelete?.(ruleSnapshot(current), writeRuleContext(entityName, actor, current));
    if (accountSubjectEntityNames(domainPlan).has(entityName)) {
      revokeEvalSessionsForSubject(entityName, id);
    }
    return { success: true } as const;
    });
  },

  trash(actor: DomainActor) {
    const entities = domainPlan.entities.filter(entity => entity.deletion?.managerRoles.includes(actor.role));
    if (entities.length === 0) throw new DomainRepositoryError('FORBIDDEN', 'Deleted records are restricted');
    const rows = domainDatabase.prepare('SELECT * FROM manus_trash ORDER BY deleted_at DESC').all() as
      Array<{ entity: string; id: string; snapshot: string; deleted_by: string; deleted_at: number }>;
    return rows.flatMap(row => {
      const entity = entities.find(item => item.name === row.entity);
      if (!entity) return [];
      const snapshot = JSON.parse(row.snapshot) as StoredDomainRecord;
      if (!allowed(actor, entity.name, 'read', snapshot)) return [];
      return [{ entity: entity.name, entityLabel: entity.label, id: row.id,
        label: String(snapshot[entity.primaryField] ?? row.id), deletedBy: row.deleted_by,
        deletedAt: row.deleted_at, record: publicRecord(snapshot, entity.name, actor) }];
    });
  },

  restore(entityName: string, id: string, actor: DomainActor): DomainRecord {
    const entity = entityPlan(entityName);
    if (!entity.deletion?.managerRoles.includes(actor.role)) throw new DomainRepositoryError('FORBIDDEN', 'Restore is restricted');
    return inTransaction(() => {
      const row = domainDatabase.prepare('SELECT snapshot FROM manus_trash WHERE entity=? AND id=?')
        .get(entityName, id) as { snapshot: string } | undefined;
      if (!row) throw new DomainRepositoryError('NOT_FOUND', 'Deleted record not found');
      const snapshot = JSON.parse(row.snapshot) as StoredDomainRecord;
      if (!allowed(actor, entityName, 'read', snapshot)) deny(entityName, 'read');
      const data = normalizeData(entity, snapshot, false);
      assertOrdinaryStateWrite(domainPlan, entityName, null, data);
      assertCrossRecordInvariants(entityName, data, null);
      domainDatabase.prepare('INSERT INTO manus_records (entity,id,owner_id,tenant_id,version,data,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(entityName, id, snapshot._ownerId ?? actor.id, snapshot._tenantId ?? null,
          snapshot.version + 1, JSON.stringify(data), snapshot.createdAt, Date.now());
      domainDatabase.prepare('DELETE FROM manus_trash WHERE entity=? AND id=?').run(entityName, id);
      audit(actor, entityName, id, 'restore', data);
      return this.get(entityName, id, actor);
    });
  },

  purge(entityName: string, id: string, actor: DomainActor) {
    const entity = entityPlan(entityName);
    if (!entity.deletion?.managerRoles.includes(actor.role)) throw new DomainRepositoryError('FORBIDDEN', 'Permanent deletion is restricted');
    return inTransaction(() => {
      const row = domainDatabase.prepare('SELECT snapshot FROM manus_trash WHERE entity=? AND id=?')
        .get(entityName, id) as { snapshot: string } | undefined;
      if (!row) throw new DomainRepositoryError('NOT_FOUND', 'Deleted record not found');
      if (!allowed(actor, entityName, 'read', JSON.parse(row.snapshot))) deny(entityName, 'read');
      const snapshot = JSON.parse(row.snapshot) as Record<string, unknown>;
      for (const field of entity.fields.filter(field => field.sourceType === 'autonumber')) {
        const value = snapshot[field.name];
        if (value !== undefined && value !== null && value !== '') {
          domainDatabase.prepare('INSERT OR IGNORE INTO manus_autonumber_reservations(scope,value) VALUES(?,?)')
            .run(autonumberReservationScope(entityName, field.name, field.autonumberFormat, autonumberPartitionOf(field.autonumberFormat, snapshot)), String(value));
        }
      }
      domainDatabase.prepare('DELETE FROM manus_trash WHERE entity=? AND id=?').run(entityName, id);
      // Keep actor/time/action metadata without retaining the permanently deleted document in old audit snapshots.
      domainDatabase.prepare("UPDATE manus_audit SET detail='{}' WHERE entity=? AND record_id=?").run(entityName, id);
      audit(actor, entityName, id, 'purge', {});
      return { success: true } as const;
    });
  },
};

// Re-read authority and declared business conditions immediately before dispatch.
// This validation completes before the transport runs; no transaction holds a network call.
setWorkflowDeliveryValidator(payload => {
  const saved = payload.__workflowDelivery as {
    actor: DomainActor; bindings?: unknown; requires?: unknown; bindingContext?: WorkflowBindingContext;
  };
  if (!accountActorActive(domainPlan, saved.actor, rowsOf)) {
    throw new DomainRepositoryError('FORBIDDEN', 'Notification account is inactive or its role has changed');
  }
  const entity = String(payload.entity), id = String(payload.recordId), action = String(payload.actionId);
  const current = read(entity, id);
  if (!current) throw new DomainRepositoryError('NOT_FOUND', 'Notification source no longer exists');
  if (!allowed(saved.actor, entity, 'read', current)) {
    throw new DomainRepositoryError('FORBIDDEN', 'Notification source is no longer permitted');
  }
  if (!recordActionAllowed(domainPlan, entity, action, saved.actor, current)) {
    throw new DomainRepositoryError('FORBIDDEN', 'Notification is no longer permitted');
  }
  const bindingContext: WorkflowBindingContext = {};
  const bound = bindWorkflowRecord(domainPlan, entity, current, saved.bindings,
    (target, reference) => domainRepository.get(target, reference, saved.actor), bindingContext);
  const refusal = workflowRequirementRefusal(saved.requires, bound);
  if (refusal) throw new DomainRepositoryError('BAD_REQUEST', refusal);
  if (!saved.bindingContext || !isDeepStrictEqual(saved.bindingContext, bindingContext)) {
    throw new DomainRepositoryError('BAD_REQUEST', 'Notification context changed or is unavailable; please initiate the notification again');
  }
});
