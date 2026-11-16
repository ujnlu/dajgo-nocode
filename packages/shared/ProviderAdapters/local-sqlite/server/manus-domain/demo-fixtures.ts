import type { DomainField, DomainPlan } from './types';
import { resolveWorkflowValue } from './workflow-values.ts';
import { accountSubjectEntityNames } from './account-sign-in.ts';

export type DemoFixture = { entity: string; id: string; data: Record<string, unknown> };
export type PlannedFixturePlan = {
  entities?: Array<{
    entity?: string;
    mode?: string;
    records?: Array<Record<string, unknown>>;
  }>;
  relationships?: Array<{
    sourceEntity?: string;
    targetEntity?: string;
    sourceField?: string;
    coverage?: Array<{
      sourceRecordId?: string;
      targetRecordId?: string;
    }>;
  }>;
};

// What belongs to one person, and therefore may not be invented for a demo.
//
// The list started from who a record is *about* -- a patient, a customer, a lead -- and
// missed the records a person owns. A ToC shop run hit both halves of that in two rounds:
// `Order` was refused as transactional and told to use `empty-state`, and then
// `DeliveryAddress`, `CartItem` and two others came back as "publicly readable directory
// entity ... requires initial records". A delivery address is someone's home and a cart is
// someone's session; the flow was forbidding invented orders while demanding invented
// addresses, which is the rule contradicting its own reason.
//
// Narrow on purpose. `收货地址` and not `地址`, because `门店地址` is the shop's own and is
// catalogue data. `购物车` and `收藏` are always one person's. A review, a rating and a
// coupon are not on this list: a demo shop showing sample reviews and offers is normal,
// and only records a person submitted about themselves are refused here.
// `cart(?![ae])`: `cart` alone also matched Portuguese/Italian/Spanish *carta* (a letter, a
// restaurant menu, a card) and *cartera* -- a romantic site's 「Carta para Jupter」 was refused
// as a shopping cart. `ShoppingCart` / `CartItem` still match; only the Romance word is released.
const STRICTLY_PRIVATE_ENTITY =
  /patient|customer|contact|lead|employee|user|account|audit|cart(?![ae])|basket|wishlist|favou?rite|(?:delivery|shipping|billing|home)[\s_-]*address|患者|客户|联系人|线索|员工|用户|账户|审计|购物车|收藏|心愿单|(?:收货|配送|收件|账单)地址/iu;
// A record whose subject is a rule, not a person.
//
// `STRICTLY_PRIVATE_ENTITY` matches anywhere in the name and the label, which is what it
// has to do -- `PatientCase · 病例` and `SubscriberLead · Reader update` both name a person
// only in the name. The cost is that the private word may be a *qualifier* rather than the
// subject: `AccountPolicy · 租户业务参数` is a tenant's configuration, `CustomerCategory ·
// 客户分类` is a lookup table, and neither is a record anybody submitted about themselves.
// Measured, on a real derived domain: `AccountPolicy` planned four records and seeded none,
// so every page of it opened empty, and the seeding gate reported it as the only thing
// blocking a verify.
//
// The head noun decides, and it is read off the *label* -- the human name -- falling back
// to the entity name only where there is no label. Not "contains a configuration word":
// `PolicyCustomer` would be a customer, and 客户保单 is somebody's insurance contract.
//
// Calibrated against the 416-pack corpus rather than reasoned about: 1,186 distinct
// entities, 86 of which `STRICTLY_PRIVATE_ENTITY` matches, and this releases **none of
// them**. Nineteen corpus entities do carry a configuration head (`AccessPolicy · 访问策略`,
// `SystemSetting · 系统设置`, `ApprovalPolicy · 路由规则`), so the shape is real and
// represented there; it simply never collides with a private word in an authored pack. The
// collision is what a domain derived from a scraped PRD produces.
//
// An earlier attempt released a private entity whose *label* did not match while its name
// did. The corpus refused it outright: 22 entities have that shape and almost all are real
// -- `PatientCase · 病例`, `PatientAppointment · 就诊预约`, `Customer · 游客`, and every
// `*Lead · 咨询/委托`. Measuring is what killed it.
//
// `policy` is not in the English half on purpose. An insurance policy is a customer's
// contract, and `InsurancePolicy` is a corpus entity. 策略 carries no such reading, and a
// governance policy labelled in English still lands here through 设置/参数/规则 or is left
// refused -- which is the safe direction.
const CONFIGURATION_SUBJECT =
  /(?:settings?|configs?|configurations?|parameters?|preferences?|templates?|rules?|types?|categor(?:y|ies)|tiers?|levels?|quotas?|permissions?)$|(?:参数|设置|配置|策略|模板|规则|类型|分类|等级|权限|配额)$/iu;

/**
 * `STRICTLY_PRIVATE_ENTITY`, minus the records whose subject is a rule.
 *
 * One function, because the two questions this file asks — is it private, and may it be
 * seeded — must not answer them differently, and because the plan-side copy in
 * `generation-governance.mjs` has one thing to stay in step with rather than four call
 * sites. Same words there, deliberately.
 */
function strictlyPrivateEntity(name: string, label: string) {
  const operationalName = `${name ?? ''} ${label ?? ''}`
    .replace(/work[\s_-]*order/giu, 'operational-task')
    .replace(/工单/gu, '运营任务');
  if (!STRICTLY_PRIVATE_ENTITY.test(operationalName)) return false;
  return !CONFIGURATION_SUBJECT.test(String(label || name || '').trim());
}
const TRANSACTIONAL_ENTITY =
  /order|payment|invoice|booking|reservation|contract|transaction|claim|approval|donation|quote|purchase|shipment|订单|支付|账单|发票|预订|预约|合同|交易|理赔|审批|捐赠|报价|采购|物流/iu;
const PUBLIC_CATALOG_DESCRIPTOR =
  /offering|service|product|catalog|listing|package|plan|opportunity|方案|服务|目录|套餐|产品|机会/iu;
const SAFE_PUBLIC_CATALOG_SUFFIX =
  /(?:(?:offering|service|product|catalog|listing|package|plan)s?|opportunit(?:y|ies)|方案|服务|目录|套餐|产品|机会)\s*$/iu;

export function isPrivateOrTransactionalEntity(
  name: string,
  label: string,
  explicitlyPublicCatalog = false,
) {
  const operationalName = `${name} ${label}`
    .replace(/work[\s_-]*order/giu, 'operational-task')
    .replace(/工单/gu, '运营任务');
  if (
    explicitlyPublicCatalog
    && PUBLIC_CATALOG_DESCRIPTOR.test(operationalName)
    && SAFE_PUBLIC_CATALOG_SUFFIX.test(operationalName)
  ) return false;
  if (strictlyPrivateEntity(name, label)) return true;
  return TRANSACTIONAL_ENTITY.test(operationalName);
}

// 后台工作队列，不是某个访客的私人档案。
//
// `generation-governance.mjs` 的 `providerBlocksDemoFixtures` 里有一条同名的豁免，
// 注释写得很清楚：「一个消费级产品里的后台实体：某个员工角色读它并驱动它的生命周期，
// 所以这些行是这门生意自己的工作队列，而不是某一位访客的档案」，并且指出隐私由
// **字段级**剥离保证（`sensitive` / `email` / `phone` 无论计划怎么写都不入库）。
//
// 那条豁免加在了计划侧，**从来没有到达运行时这一份**。后果是两条规则当面顶牛：
// `fixtureModeConstraint` 判定 Order 必须 `initial-data`（理由原文：「一个不是公开角色的
// 角色读它并被授予了它的状态迁移：它渲染的看板或队列开局没有任何行，任何已声明的迁移
// 都无法被走一遍」），播种器读到 `initial-data` 之后仍按名字里的「订单」把整个实体丢掉，
// 于是 `forge fixtures --apply` 不许把它标成 `empty-state`，而标成 `initial-data` 的记录
// 一条也进不了库。实测代价：一条咖啡品牌泳道上 15 条只有浏览器看得见的发现
// （14 条 `did not render/bind declared field` 加 1 条 `missing update entry`），
// 静态门当时 16 pass / 2 warn / 0 fail。
//
// 判据与计划侧逐条对齐：读它的角色不是公开角色、该角色被授予 transitions 或 actions、
// 且这个实体确实有一台状态机（一个没有机器的 `transitions: true` 什么也没授予）。
const PUBLIC_ROLE_IDS = ['anonymous', 'guest', 'visitor', 'public'];

function publicRoleIdsOf(plan: DomainPlan) {
  const ids = new Set<string>(PUBLIC_ROLE_IDS);
  const authentication = (plan as { authentication?: { enabled?: boolean; loginRequired?: boolean } }).authentication;
  const protectedByLogin = authentication?.enabled === true && authentication?.loginRequired === true;
  const defaultRole = plan.authorization?.defaultRole;
  if (!protectedByLogin && typeof defaultRole === 'string' && defaultRole.length > 0) ids.add(defaultRole);
  return ids;
}

export function isOperatorManagedEntity(plan: DomainPlan, entityName: string, entityLabel: string) {
  // 「一个人自己的档案」这条规则仍然压过它，与计划侧同序：后台队列的豁免不适用于
  // 患者、客户、购物车这类记录，它们的主体就是那个人。
  if (strictlyPrivateEntity(entityName, entityLabel)) return false;
  const machines = (plan as { stateMachines?: Array<{ entity?: string }> }).stateMachines ?? [];
  if (!machines.some(machine => machine?.entity === entityName)) return false;
  const publicRoles = publicRoleIdsOf(plan);
  return (plan.policies ?? []).some(policy => {
    if (policy.kind !== 'role' || publicRoles.has(String(policy.id))) return false;
    const definition = policy.definition as {
      entities?: Record<string, { read?: unknown; transitions?: unknown; actions?: unknown }>;
    };
    const permission = definition?.entities?.[entityName];
    if (!permission) return false;
    // 按行作用域的 read 也是 read(与计划侧 `readsEntity` 同一条判据):一个只看自己那几行、
    // 却被授予接单/开始/送达迁移的配送员,驱动的正是这条生命周期;`subject` 绑定会把裸 `true`
    // 改写成 `record.x == user.subjectId`,原先这里读到表达式就当没读,整个实体一行都不播。
    if (!readsEntity(permission.read)) return false;
    return permission.transitions === true || permission.actions === true;
  });
}

function readsEntity(read: unknown) {
  if (read === true || ['all', 'public', 'own', 'tenant'].includes(String(read))) return true;
  return typeof read === 'string'
    && /^\s*record\.[A-Za-z_][A-Za-z0-9_]*\s*==\s*(?:user\.(?:id|subjectId|tenantId)|"[^"]*"|'[^']*'|\d+)/u.test(read);
}

// 「有没有第二方」—— 与计划侧 `hasForeignRecordSubject` 同一条判据，读的是同一份声明的
// 另一种编码（`plan.policies[kind:'role']`，由 `domain-plan.mjs` 的 `compileRoles` 从
// `app.roles` 编出来）。
//
// 计划侧的原话：`providerBlocksDemoFixtures` 存在的理由是「伪造一条访客提交的记录，比一个
// 开局为空的界面更糟」，而这句话有一个前提 —— **存在一位访客**。这条规则从来没有检查过它。
//
// 实测于一份单人契约：一个角色、九个实体全量授权、没有公开角色、没有逐记录作用域。
// 计划侧改完之后放行这九个实体并因此**拒绝** `empty-state`，运行时这一份照旧按名字里的
// 「交易 / 账单」把整个实体丢掉。于是计划写了 10/6/6 行记录、运行时播了 0/0/0：
// 静态门全绿（它们读的是计划文件），产品的日历和账本各开一个空页。
//
// 只从声明里读，永远不从名字里读：产品里到底有没有第二方，以及有没有哪条授权把行绑在
// 读它的人身上。
const RECORD_OWNERSHIP_SCOPE = /^(?:own|tenant)$/u;
const RECORD_OWNERSHIP_EXPRESSION =
  /^\s*record\.[A-Za-z_][A-Za-z0-9_]*\s*==\s*user\.(?:id|subjectId|tenantId)\b/u;

function scopesRecordsToTheirSubject(permission: unknown) {
  if (!permission || typeof permission !== 'object') return false;
  const record = permission as Record<string, unknown>;
  if (RECORD_OWNERSHIP_SCOPE.test(String(record.scope ?? ''))) return true;
  return Object.values(record).some(value =>
    typeof value === 'string'
    && (RECORD_OWNERSHIP_SCOPE.test(value) || RECORD_OWNERSHIP_EXPRESSION.test(value)));
}

function roleDefinitionsOf(plan: DomainPlan) {
  return (plan.policies ?? [])
    .filter(policy => policy.kind === 'role')
    .map(policy => policy.definition as Record<string, unknown>)
    .filter(definition => definition && typeof definition === 'object');
}

function hasForeignRecordSubject(plan: DomainPlan) {
  const definitions = roleDefinitionsOf(plan);
  // 行被声明为属于读它的那个人 —— 顾客门户、租户控制台。`scope: 'own'` 就是这么说的，
  // 而且即使产品只声明了一个角色它也仍然这么说：那个角色代表着许多人，一次一位。
  if (definitions.some(definition =>
    Object.values((definition.entities ?? {}) as Record<string, unknown>)
      .some(scopesRecordsToTheirSubject)
    || scopesRecordsToTheirSubject(definition))) return true;
  // 或者产品里干脆就有不止一方。两个角色是两个人，各自的记录可能是对方的；
  // 一个角色是单人工具的操作者，里面的记录只可能是他自己的。
  return definitions.length > 1;
}

// 唯一那个角色已经把**这个实体**声明成了自己工作区的一部分。
//
// 「没有第二方」是上面那个前提失效的必要条件，但不是充分条件。一家只声明了一条空白
// `access: '*'` admin 的商店同样是一个角色、同样没有逐记录作用域 —— 而它的 `Order` 仍然是
// 某个人的购买。只按角色数量放行会把那个 `Order` 放出来，那是把
// `toc-fixture-deadlock`（「一个人拥有的东西不许被伪造」）那条隐私规则反过来读。
//
// 区别写在声明里：`access: '*'` 对任何**具体**实体都不构成证据，因为几乎每个应用都会声明
// 一条覆盖一切的、私有实体也包在里面。逐实体的授权才是关于那个实体的陈述。
function soleRoleDeclaresEntity(plan: DomainPlan, entityName: string) {
  return roleDefinitionsOf(plan).some(definition => {
    const entities = definition.entities;
    return Boolean(entities)
      && typeof entities === 'object'
      && !Array.isArray(entities)
      && Object.prototype.hasOwnProperty.call(entities as Record<string, unknown>, entityName);
  });
}

/**
 * 契约有没有说出**这些行是谁的** —— 与计划侧 `contractDeclaresRecordSubject` 同一条判据，
 * 读的是同一份声明经 `compileDomainPlan` 之后的编码。
 *
 * 计划侧的理由照抄：`strictlyPrivateEntity` 是从**名字**回答「这是不是某一个人拥有的记录」，
 * 而它词表里有一个词，名字回答不了。`account` / `账户` 说的是「一样东西被某人持有」，
 * 至于**持有人是谁**，这个词说不出来。实测于一份派生出来的个人预算契约：`Account · 账户`
 * 被正则的中英两半同时命中，`derive` 对整个产品只报了一条降级
 * `{"rule":"toc-entity-seeds-empty","entity":"Account","cause":"name"}` —— `cause: name`；
 * 它播了 0 行，而形状完全相同的兄弟 `Liability · 负债` / `IncomeSource · 收入来源` 各播 6 行。
 * 改名成 `Wallet · 钱包` 就放行，这就是「判的是词」的反证。
 *
 * 这个词混在一起的两种读法，在**声明**里是分得开的：
 *
 * - 单人账本里的**自有资产**账户：整份契约里没有任何东西点名一个主体 —— 这个实体不点名、
 *   别的实体也不点名、它没有指向人的字段、也不带识别某个人的联系方式或凭证。
 *   产品里没有第二个人，这行就只可能是操作者自己的 —— 没有谁需要被保护。
 * - 多方产品里存的**别人的**账户：契约点了名（`Member` / `Customer` / `User`），或者这个实体
 *   指向他们，或者它带着识别他们的联系方式或凭证。哪一种都是声明在说这行属于谁，
 *   凭空造它就是凭空造一个人的档案。
 *
 * 刻意**不是**只读头名词：只读头名词会把 `PatientCase · 病例` 放出来 —— 语料里 186 条私密词
 * 命中中有 116 条把主体写在限定词上，含真实的病例与客户档案 —— 那是把
 * `toc-fixture-deadlock` 的隐私规则反过来读。
 *
 * 而它只在单人放行**内部**运行：`hasForeignRecordSubject` 与 `soleRoleDeclaresEntity` 必须
 * 先过，所以一个有两个角色、有任何 `scope: 'own'` 授权、或只有一条通配 `access: '*'` admin
 * 的产品根本走不到这里。词表**一个字都没删**：阀门之外名字判据照旧是最后一道，
 * `tests/toc-fixture-deadlock.test.mjs` 钉的就是它。
 *
 * 编码差异（与计划侧读同一份声明的不同拼法，不是另一条判据）：
 * 字段类型在 plan 里叫 `sourceType` 而不是 `type`；关系表在 plan 里叫 `plan.relations`
 * 而不是 `app.relationships`；provider 的剥离判据（`sensitive` / `email` / `phone`）
 * 与这个文件写入时逐条丢弃的是同一条。
 */
const PARTY_SUBJECT =
  /patient|customer|client|contact|lead|employee|staff|member|subscriber|guest|visitor|applicant|resident|student|donor|holder|user|supplier|vendor|tenant|cart|basket|wishlist|favou?rite|(?:delivery|shipping|billing|home)[\s_-]*address|患者|病人|客户|顾客|客人|联系人|线索|员工|职员|会员|用户|订户|访客|申请人|住户|学生|持有人|供应商|租户|购物车|收藏|心愿单|(?:收货|配送|收件|账单)地址/iu;
const CREDENTIAL_FIELD =
  /password|passcode|secret|token|credential|apikey|accesskey|privatekey|otp|密码|口令|凭证|令牌|密钥/iu;

// 与计划侧 `providerStripsField` 同一条：`sensitive`，或一个联系渠道类型。
function providerStripsField(field: DomainField | undefined) {
  return field?.sensitive === true || ['email', 'phone'].includes(String(field?.sourceType ?? ''));
}

// 播种时把 `record_created` 的赋值步骤跑一遍。
//
// 契约声明 `record_created → update_record {slug: '{{ $record.fullName | slug }}'}` 时,
// 这一列在**运行时**由 workflow 盖上;而播种器不跑 workflow,于是种子里留着造数器按文本列
// 发的占位串(`路径标识演示 1`)。产品一打开就是一批「演示 1 / 演示 2」躺在本该是 slug、
// 单号、二维码地址的列上,而每一道静态门都是绿的 —— 它们只看列在不在,不看列里是什么。
//
// 只跑改**这一行**的步骤:`update_record` / `set_state` 播种器算得出来。
// `create_record` 与 `notify` 写的是别的行和外部投递,那两样属于运行时,不属于造数。
// 造数器占位的两种形状,与 `demoValue` 的文本回落及 nocode 造数器的「待补充」占位一致。
// 这个文件必须自包含(见下方 loadSeeder 注释),所以是本地副本而不是 import。
const SEED_PLACEHOLDER = /演示\s*\d+$|^待补充[：:]/u;
// 造数器往 `image` 列里发的是照片池里按关键词挑的图 —— 和「演示 N」一样是兜底值,不是谁写下的
// 事实。一条 `record_created → update_record { qrCodeUrl: 'https://api.qrserver.com/…' }` 的声明
// 说这一列由产品自己算,种子行留着人像照就成了「同一列两种语义,取决于这行是谁写的」。
// 审校者手写的别的地址(自家 CDN、真实照片)不在这两个域名上,照旧留着。
const SEED_PHOTO_POOL = /^https:\/\/images\.(?:unsplash|pexels)\.com\//u;
function seedValueReplaceable(current: unknown): boolean {
  if (current === undefined || current === null || current === '') return true;
  return typeof current === 'string' && (SEED_PLACEHOLDER.test(current) || SEED_PHOTO_POOL.test(current));
}

function seededWorkflowValues(
  plan: DomainPlan,
  entityName: string,
  record: Record<string, unknown>,
  now: number,
): Record<string, unknown> {
  const applied: Record<string, unknown> = {};
  for (const workflow of plan.workflows ?? []) {
    if (workflow.definition?.enabled === false) continue;
    const trigger = workflow.trigger as Record<string, unknown> | null | undefined;
    if (!trigger || trigger.type !== 'record_created' || trigger.entity !== entityName) continue;
    for (const step of workflow.steps ?? []) {
      if (step.type !== 'update_record' && step.type !== 'set_state') continue;
      const values = (step as Record<string, unknown>).values;
      if (!values || typeof values !== 'object') continue;
      for (const [field, template] of Object.entries(values as Record<string, unknown>)) {
        // 只盖两种值:空,和造数器自己的占位(`<列名>演示 3`、`待补充：…`)。计划里
        // 非占位的值是评审或造数器认真给的**决定** —— 一次实测:12 行错峰的 `openedAt`
        // 被 `{{ $now }}`(每行同一个 DEMO_EPOCH)盖成清一色「2026-01-01 00:00」,
        // 而这一行存在的理由只是替掉 `路径标识演示 1` 那类占位串。
        const current = ({ ...record, ...applied } as Record<string, unknown>)[field];
        if (!seedValueReplaceable(current)) continue;
        // 每一行各自求值 —— 一份复制会让两条记录拿到同一个 slug,而 slug 要唯一。
        const resolved = resolveWorkflowValue(template, {
          record: { ...record, ...applied },
          actor: { id: 'seed', role: plan.defaultRole ?? '', subjectId: null, tenantId: null },
          now,
        } as never);
        if (resolved !== undefined && resolved !== null) applied[field] = resolved;
      }
    }
  }
  return applied;
}

// 下面两个是 `account-sign-in.ts` 的 `identifierFieldOf` 与 `actor-subject.ts` 的
// `subjectEntityOf` 的同形副本,而不是对它们的 import。
//
// **这个文件必须自包含**:它被单独复制进每个生成应用(`server/manus-domain/demo-fixtures.ts`),
// 而 `seed-agreement.mjs` 的 `loadSeeder` 直接 `import()` 那一份。任何跨模块 import 在那个
// 上下文里都解析不到 —— 实测加了三行 import 之后 `seed-agreement` 的 13 条判据全部变成
// `blocked`(「装载不了播种器」),而它们本来是绿的。
//
// 代价是两份实现可能漂移,所以两边都只读**契约里的同一处声明**:登录标识按 `sourceType`
// 找(email → phone → primaryField),登录主体看 `policies[kind:'role'].definition.subject.entity`。
// 判据本身写在契约里,不写在这两份代码里。
function seedIdentifierFieldOf(entity: DomainPlan['entities'][number]): string | null {
  const byType = (type: string) => entity.fields.find(
    field => field.sourceType === type || field.logicalType === type,
  )?.name;
  return byType('email') ?? byType('phone') ?? (entity.primaryField || null);
}

function seedSubjectEntityOf(plan: DomainPlan, role: string): string | null {
  const definition = plan.policies.find(item => item.kind === 'role' && item.id === role)
    ?.definition as Record<string, unknown> | undefined;
  const subject = definition?.subject;
  if (!subject || typeof subject !== 'object') return null;
  const entity = (subject as Record<string, unknown>).entity;
  return typeof entity === 'string' && entity !== '' ? entity : null;
}

// 登录主体自己的登录标识 —— 剥离规则的唯一例外。
//
// `identifierFieldOf` 按**类型**找登录标识：邮箱优先，其次手机号。而上面这条把所有
// `email` / `phone` 无条件剥掉。两条合起来是一个死结：**登录标识永远不可能入库**，
// 于是交付说明印给评审照着输的那个账号，库里根本没有这一行。
//
// 例外只开给一个字段，判据来自契约自己的声明而不是字段名：某个角色的 `subject.entity`
// 指着这个实体（`subjectEntityOf`），说明它是登录主体；那么它的 identifier 是「这个人
// 用来进门的名字」，不是「别人的联系方式」。同一行上的第二个 `email` / `phone`
// （联系电话之类）照旧剥掉 —— 那确实是隐私，而且没有人拿它登录。
function loginIdentifierField(plan: DomainPlan, entity: DomainPlan['entities'][number]) {
  const isSubject = plan.policies.some(
    item => item.kind === 'role' && seedSubjectEntityOf(plan, item.id) === entity.name,
  );
  if (!isSubject) return null;
  const name = seedIdentifierFieldOf(entity);
  // `sensitive` 压过这条放行。作者把一列标成敏感是一句明确的话,而「它同时是登录标识」
  // 不构成反驳 —— 那种产品要的是一个不入库的账号,不是一个被播种的密级字段。
  const field = entity.fields.find(item => item.name === name);
  return field && field.sensitive !== true ? name : null;
}

function contractDeclaresRecordSubject(plan: DomainPlan, entity: DomainPlan['entities'][number]) {
  const describes = (value: unknown) => PARTY_SUBJECT.test(String(value ?? ''));
  // 这个实体自己就以某一方命名，头名词或限定词都算。
  if (describes(`${entity.name ?? ''} ${entity.label ?? ''}`)) return true;
  // 或者产品里别的实体是 —— 那就是一个有第二方在里面的产品，这行就有可能是他们中某人的。
  if ((plan.entities ?? []).some(item =>
    item !== entity && describes(`${item?.name ?? ''} ${item?.label ?? ''}`))) return true;
  // 或者这行指向一个人，或带着识别一个人的东西。
  if ((entity.fields ?? []).some(field => {
    const described = `${field?.name ?? ''} ${field?.label ?? ''}`;
    if (field?.relation !== undefined && describes(described)) return true;
    if (providerStripsField(field)) return true;
    return CREDENTIAL_FIELD.test(described);
  })) return true;
  const relations = (plan as { relations?: Array<Record<string, unknown>> }).relations ?? [];
  return relations.some(relation =>
    relation?.sourceEntity === entity.name
    && describes(`${relation?.targetEntity ?? ''} ${relation?.sourceField ?? ''}`));
}

/**
 * 没有第二方，「这条是别人提交的」对每一行都是假的 —— 于是把 交易/账单/order 当作提交证据的
 * 名字判据，读的是一本个人账本自己的主题。
 *
 * 与计划侧同序：两条关于记录**本身**（而不是关于谁提交了它）的规则仍然生效 ——
 * `strictlyPrivateEntity`（在这条放行里问的是**声明**而不是名字，见
 * `contractDeclaresRecordSubject`），以及一个被 provider 剥掉的主字段（`sensitive` /
 * `email` / `phone`，与这个文件在写入时逐条丢弃的是同一个判据：主字段被剥掉，
 * 记录就没有身份可存）。
 */
function seedableAsSoleOwnerRecord(plan: DomainPlan, entity: DomainPlan['entities'][number]) {
  const identity = entity.fields.find(field => field.name === entity.primaryField);
  return !hasForeignRecordSubject(plan)
    && soleRoleDeclaresEntity(plan, entity.name)
    && !(strictlyPrivateEntity(entity.name, entity.label)
      && contractDeclaresRecordSubject(plan, entity))
    && !providerStripsField(identity);
}

function optionValue(option: unknown) {
  if (typeof option === 'string') return option;
  if (!option || typeof option !== 'object') return undefined;
  const record = option as Record<string, unknown>;
  return record.value ?? record.label;
}

const DEMO_EPOCH = Date.UTC(2026, 0, 1);

function stringValues(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
}

// Every clause names a column and a constant, none names `user.*`. Kept byte-equal with the
// governance copy; `public-catalogue-literal-read.test.mjs` runs both against one grant.
function literalOnlyRead(read: unknown): boolean {
  if (typeof read !== 'string' || read.trim() === '') return false;
  const clauses = read.split(/\s*(?:&&|\|\|)\s*/u).map(clause => clause.trim());
  return clauses.length > 0 && clauses.every(clause =>
    /^record\.[A-Za-z_][A-Za-z0-9_]*\s*(?:==|!=)\s*(?:"[^"]*"|'[^']*'|\d+(?:\.\d+)?|true|false)$/u.test(clause));
}

function isPublicCatalogEntity(plan: DomainPlan, entityName: string) {
  const defaultRole = plan.authorization?.defaultRole;
  if (!defaultRole) return false;
  return (plan.policies ?? []).some(policy => {
    const definition = policy.definition;
    if (policy.kind === 'role' && policy.id === defaultRole) {
      // A role with blanket access reads everything, and this was the one place in the
      // pipeline that did not know it. `permissionFor` in repository.ts answers
      // `access: '*'` before it looks at the per-entity map, and
      // `publiclyReadableEntityNames` in generation-governance.mjs adds every entity when
      // it sees one -- so the plan validator accepted `initial-data` for a ToC catalogue
      // and the server that boots off that plan classified the same entity as not
      // publicly readable and dropped every record on the floor.
      //
      // It is not a rare shape: `forge derive` writes exactly one `admin` with
      // `access: '*'` and makes it the default whenever a request declares no roles, and
      // a request for a public-facing product usually does not. A delivered 法拍房 site
      // opened on `找到 0 套标的` over a fixture plan holding real listings, with every
      // gate green above it because each one reads the plan file rather than what the
      // seeder does with it.
      if (definition.access === '*') return true;
      const entities = definition.entities;
      if (!entities || typeof entities !== 'object' || Array.isArray(entities)) return false;
      const permission = (entities as Record<string, unknown>)[entityName];
      if (!permission || typeof permission !== 'object' || Array.isArray(permission)) return false;
      const read = (permission as Record<string, unknown>).read;
      // A literal filter (`record.status == "已开放"`) is a public catalogue with a
      // published flag, not a person's rows -- same predicate as
      // `publiclyReadableEntityNames` in generation-governance.mjs, and the two must agree
      // or the plan validator accepts `initial-data` for rows this seeder then drops.
      return read === true || literalOnlyRead(read);
    }
    if (policy.kind !== 'rule') return false;
    const condition = definition.condition;
    return (
      definition.type === 'sharing' &&
      definition.entity === entityName &&
      stringValues(definition.roles).includes(defaultRole) &&
      stringValues(definition.actions).includes('read') &&
      (condition === true || condition === 'true')
    );
  });
}

function isSafeOperationalCoordinate(
  plan: DomainPlan,
  entity: DomainPlan['entities'][number],
  field: DomainField,
  value: unknown,
) {
  if (plan.audience !== 'tob' || typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (isPrivateOrTransactionalEntity(entity.name, entity.label)) return false;
  return /^(?:lat|latitude|lng|longitude)$/iu.test(field.name);
}

function demoValue(field: DomainField, index: number, now: number) {
  const option = field.options?.[index % Math.max(1, field.options.length)];
  if (option !== undefined) {
    const value = optionValue(option);
    return field.sourceType === 'multiSelect' ? [value] : value;
  }
  if (field.default !== undefined) return field.default;
  const ordinal = index + 1;
  if (field.logicalType === 'boolean') return index % 2 === 0;
  if (['integer', 'number', 'decimal'].includes(field.logicalType)) return ordinal * 10;
  if (field.logicalType === 'date') {
    return new Date(now + index * 86_400_000).toISOString().slice(0, 10);
  }
  if (field.logicalType === 'datetime') {
    return new Date(now + index * 3_600_000).toISOString();
  }
  if (field.logicalType === 'time') return `${String(9 + index).padStart(2, '0')}:00`;
  if (field.logicalType === 'json') return { demo: true, sequence: ordinal };
  if (field.logicalType === 'file') {
    const label = encodeURIComponent(`${field.label}演示${ordinal}`);
    return `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='960' height='640'%3E%3Crect width='100%25' height='100%25' fill='%23dce9df'/%3E%3Ctext x='50%25' y='50%25' text-anchor='middle' fill='%23173d30' font-size='36'%3E${label}%3C/text%3E%3C/svg%3E`;
  }
  if (field.logicalType === 'relation') {
    const target = typeof field.relation === 'string' ? field.relation : 'reference';
    return `demo-${target.toLocaleLowerCase('en')}-${ordinal}`;
  }
  return `${field.label}演示 ${ordinal}`;
}

function buildPlannedFixtures(
  plan: DomainPlan,
  fixturePlan: PlannedFixturePlan | undefined,
): DemoFixture[] | undefined {
  const plannedEntities = fixturePlan?.entities;
  if (!plannedEntities?.length || plannedEntities.some(entry => entry.mode === 'pending')) {
    return undefined;
  }
  const entityByName = new Map(plan.entities.map(entity => [entity.name, entity]));
  const fixtures = plannedEntities.flatMap(entry => {
    if (!['initial-data', 'demo'].includes(entry.mode ?? '') || !entry.entity) return [];
    const entity = entityByName.get(entry.entity);
    // 账号表(某个角色 *就是* 它的一行,`subject.entity`)照样播种,不管名字里有没有「客户」、
    // 访客读不读得到:评测账号按 id 绑到种子行,空表就是一扇谁也打不开的门。个人信息与口令
    // 由 `providerStripsField` 逐列剥掉,播进去的只有名字和状态。与计划侧
    // `accountSubjectEntityNames` 同一条判据。
    const operatorManaged = Boolean(entity)
      && (isOperatorManagedEntity(plan, entity!.name, entity!.label)
        || accountSubjectEntityNames(plan).has(entity!.name));
    // 与计划侧 `providerBlocksDemoFixtures` 同序：单人产品的放行走在名字判据之前。
    const soleOwner = Boolean(entity) && seedableAsSoleOwnerRecord(plan, entity!);
    if (
      !entity
      || (plan.audience === 'toc' && !operatorManaged && !soleOwner
        && !isPublicCatalogEntity(plan, entity.name))
      || (plan.audience === 'toc' && !operatorManaged && !soleOwner && isPrivateOrTransactionalEntity(
          entity.name,
          entity.label,
          true,
        ))
    ) return [];
    // 计划路径的同一条例外。这里是**主路径** —— 带 `fixturePlan` 的运行都走它,
    // 只改下面那条 bootstrap 路径等于没改(`helper-written-then-wired-to-two-of-seven`)。
    const plannedLoginIdentifier = loginIdentifierField(plan, entity);
    const allowedFields = new Set(
      entity.fields
        .filter(field => field.name === plannedLoginIdentifier
          || (field.sensitive !== true && !['email', 'phone'].includes(field.sourceType)))
        .map(field => field.name),
    );
    const fieldByName = new Map(entity.fields.map(field => [field.name, field]));
    return (entry.records ?? []).flatMap((record, index) => {
      const data = Object.fromEntries(
        Object.entries(record).filter(([field, value]) => allowedFields.has(field)
          || (typeof value === 'string' && value.startsWith('QA-DEMO-'))
          || (fieldByName.has(field)
            && isSafeOperationalCoordinate(plan, entity, fieldByName.get(field)!, value))),
      );
      if (data[entity.primaryField] === undefined) return [];
      // 契约声明的 `record_created` 赋值步骤,在这一行落盘前跑一遍 —— 否则这些列
      // 留着造数器的占位串,而运行时本该由 workflow 盖上真值。
      Object.assign(data, seededWorkflowValues(plan, entity.name, data, DEMO_EPOCH));
      return [{
        entity: entity.name,
        id: `${entry.mode === 'initial-data' ? 'initial' : 'demo'}-${entity.name.toLocaleLowerCase('en')}-${index + 1}`,
        data,
      }];
    });
  });
  const fixturesByIdentity = new Map<string, DemoFixture>();
  for (const fixture of fixtures) {
    const entity = entityByName.get(fixture.entity);
    const identity = entity ? fixture.data[entity.primaryField] : undefined;
    if (typeof identity === 'string' && identity.trim()) {
      fixturesByIdentity.set(`${fixture.entity}:${identity}`, fixture);
    }
  }
  for (const relationship of fixturePlan?.relationships ?? []) {
    if (!relationship.sourceEntity || !relationship.targetEntity || !relationship.sourceField) continue;
    const targetEntity = entityByName.get(relationship.targetEntity);
    for (const link of relationship.coverage ?? []) {
      if (!link.sourceRecordId || !link.targetRecordId) continue;
      const source = fixturesByIdentity.get(`${relationship.sourceEntity}:${link.sourceRecordId}`);
      const target = fixturesByIdentity.get(`${relationship.targetEntity}:${link.targetRecordId}`);
      if (!source || !target) continue;
      // A relation field's value is the target's own identity string everywhere else
      // in this product -- the author's own fixture records use it directly
      // (`ReservationOrder.customer = "李文娟"`, not a generated id), and
      // `useRecord(entity, id)` documents resolving "the real id, or the value of its
      // primaryField" for exactly that reason. This loop used to overwrite an
      // already-correct author-written value with the target's opaque internal id
      // (`initial-staff-2`) whenever a coverage link happened to name that pair --
      // and every relationship needs at least one coverage link, so at least one
      // record per relationship shipped a raw id where every other page expected a
      // display string. `target.id` is kept only as the fallback for a target with no
      // resolvable identity, which the primaryField filter above should already rule
      // out.
      const targetIdentity = targetEntity ? target.data[targetEntity.primaryField] : undefined;
      // The author's own relation value wins when it already names a real target.
      //
      // `fixturesByIdentity` is keyed by identity string, and an entity whose identity
      // repeats (`primaryFieldRepeats` — three invoice lines all called 「Tomate Italiano
      // cx 20 kg」) keeps only the *last* record under that key. A coverage link written
      // for the first line then lands on the last one and overwrites its `nota` with the
      // first line's invoice: measured on a greenhouse ledger, order PED-0001 showed 850
      // boxes invoiced against 400 ordered, because a 450-box line of another invoice had
      // been re-pointed at it. Every static gate was green — the value is a valid identity.
      const current = source.data[relationship.sourceField];
      if (typeof current === 'string' && current.trim()
        && fixturesByIdentity.has(`${relationship.targetEntity}:${current}`)) continue;
      source.data[relationship.sourceField] = typeof targetIdentity === 'string' && targetIdentity.trim()
        ? targetIdentity
        : target.id;
    }
  }
  return fixtures;
}

export function buildDemoFixtures(
  plan: DomainPlan,
  now = DEMO_EPOCH,
  fixturePlan?: PlannedFixturePlan,
): DemoFixture[] {
  const plannedFixtures = buildPlannedFixtures(plan, fixturePlan);
  if (plannedFixtures) return plannedFixtures;
  return plan.entities.flatMap(entity => {
    // 同一条放行，同一个顺序。走 bootstrap 种子的那条路径也是这个产品开局的样子。
    const soleOwner = seedableAsSoleOwnerRecord(plan, entity);
    const loginIdentifier = loginIdentifierField(plan, entity);
    // 登录主体实体不能因为「员工 / 客户 是私人实体」而整个不播种:它一行都没有的时候,
    // 这个产品**没有任何账号可以登进去**。`PARTY_SUBJECT` 命中的正是 `employee` /
    // `customer` / `员工` / `客户` 这些词,所以每一个账号表都会被它拦下。
    // 例外只开给契约自己声明成 `subject.entity` 的那一个,别的私人实体照旧不播种。
    if (
      !soleOwner
      && !loginIdentifier
      && isPrivateOrTransactionalEntity(
        entity.name,
        entity.label,
        isPublicCatalogEntity(plan, entity.name),
      )
    ) return [];
    // toC 的这一条**不开登录主体例外**:一个面向消费者的产品不播种私人记录是刻意的,
    // 而「它是账号表」不构成反驳 —— toC 的账号本来就该由访客自己注册,不是出厂就有。
    // 实测:在这里加例外会让 9 条 `seed-agreement` 判据失效,它们要的正是这份「不播种」。
    if (plan.audience === 'toc' && !soleOwner && !isPublicCatalogEntity(plan, entity.name)) return [];
    // 一个必填的联系渠道让整个实体不可播种 —— 除非那一列正是登录标识，
    // 那一列有值才是这个产品能被登进去的前提。
    const hasRequiredSensitiveContact = entity.fields.some(
      field =>
        field.name !== loginIdentifier
        && (field.sensitive === true
          || (!field.nullable && ['email', 'phone'].includes(field.sourceType))),
    );
    if (hasRequiredSensitiveContact) return [];
    return Array.from({ length: 3 }, (_, index) => {
      const id = `initial-${entity.name.toLocaleLowerCase('en')}-${index + 1}`;
      const data = Object.fromEntries(
        entity.fields.flatMap(field => {
          if (
            field.name !== loginIdentifier
            && (field.sensitive === true || ['email', 'phone'].includes(field.sourceType))
          ) return [];
          if (field.name === loginIdentifier) {
            // 造数器**故意不造邮箱**(`value-vocabulary.mjs`:「No email pattern, deliberately」),
            // 而这一列是评审照着交付说明输进登录框的那个值 —— 它必须是可输入的形状,
            // 不能是「员工演示 1」。`.test` 是保留域名,不会撞到任何真实地址。
            const local = `${entity.name.toLocaleLowerCase('en')}${index + 1}`;
            return [[field.name, field.sourceType === 'phone'
              ? `+100000000${index + 1}`
              : `${local}@example.test`]];
          }
          if (field.name === entity.primaryField) {
            return [[field.name, `${entity.label}演示 ${index + 1}`]];
          }
          const value = demoValue(field, index, now);
          return value === undefined ? [] : [[field.name, value]];
        }),
      );
      return { entity: entity.name, id, data };
    });
  });
}

// The seeder is the only step between the plan on disk and the records the product
// holds, and it is allowed to drop things: a ToC product does not open holding invented
// leads, and a record missing its entity's `primaryField` has no identity to store.
// Dropping them in silence is the part that shipped a broken product. Every gate in
// `forge verify` reads `industry/fixture-plan.json`, so a plan of real records passes all
// of them while the app serves none, and the run's own evidence -- the dev log -- said
// nothing either. A delivered 法拍房 catalogue opened on `找到 0 套标的` that way.
//
// So the drop announces itself, per entity, in the log the author and the browser pass
// both already read. It is not a gate and cannot fail a build; it is the difference
// between an empty product with a reason and an empty product with none.
export function warnAboutDroppedRecords(
  fixturePlan: PlannedFixturePlan,
  fixtures: DemoFixture[],
  planPath: string,
) {
  const seeded = new Set(fixtures.map(fixture => fixture.entity));
  const dropped = (fixturePlan.entities ?? [])
    .filter(entry =>
      typeof entry?.entity === 'string'
      && entry.mode !== 'empty-state'
      && (entry.records?.length ?? 0) > 0
      && !seeded.has(entry.entity))
    .map(entry => `${entry.entity} (${entry.records?.length ?? 0})`);
  if (dropped.length === 0) return;
  console.warn(
    `[manus-domain] ${dropped.length} entit${dropped.length === 1 ? 'y' : 'ies'} in `
      + `${planPath} declared records that were not seeded: ${dropped.join(', ')}. `
      + 'Every page over them opens empty. The local provider skips an entity whose records '
      + 'hold personal or transactional data in a `toc` product, and a record that carries no '
      + "value for its entity's `primaryField`; a plan entry still marked `pending` discards "
      + 'the whole authored plan in favour of the bootstrap seeds.',
  );
}

export function keepFixturesForEmptyEntities(
  fixtures: DemoFixture[],
  occupiedEntities: ReadonlySet<string>,
) {
  return fixtures.filter(fixture => !occupiedEntities.has(fixture.entity));
}

export function keepFixturesForUnoccupiedEntitiesOrExistingDemoRows(
  fixtures: DemoFixture[],
  occupiedEntities: ReadonlySet<string>,
  existingDemoRows: ReadonlySet<string>,
) {
  return fixtures.filter(fixture => (
    !occupiedEntities.has(fixture.entity)
    || existingDemoRows.has(`${fixture.entity}:${fixture.id}`)
  ));
}
