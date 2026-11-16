export type DomainField = {
  name: string;
  label: string;
  sourceType: string;
  autonumberFormat?: { prefix?: string; date?: 'YYYYMMDD' | 'YYYYMM' | 'YYYY'; padding?: number; scope?: string; scopeBy?: string; separator?: string };
  logicalType: string;
  currency?: string;
  templateSource?: { entity: string; fileField: string; selectionField: string };
  translation?: { source: string; language: string; style?: 'name' | 'text' };
  nullable: boolean;
  default?: unknown;
  options?: unknown[];
  relation?: unknown;
  referenceFrom?: { via: string; field: string };
  validation?: Record<string, unknown>;
  /** Incremented by the public detail visit endpoint, never ordinary form edits. */
  trackVisits?: boolean;
  batchUpload?: boolean | 'records';
  valueTemplate?: string;
  imageFit?: 'contain' | 'cover';
  // 同一条记录内部的算式,读时计算。跨实体的那一半是 `rollup`;这一半是 `formula`。
  //
  // 两种拼法都读(见 `formula-fields.ts` 的 `specValue`):一句表达式 `"budget / headcount"`,
  // 或者一个结构化的二元运算 `{ op, left, right }`。两种在契约里都出现过,而挑一种会让另一种
  // 静默变成一列空格。
  formula?: string | { op: string; left: string; right: string | number };
  /**
   * 条件必填:这一列在**别的列**满足某个条件时才必填 —— 「失败原因」在状态是失败时、「我已确认
   * 扣除 2 个信用」在正文超过 70 字时。同一门 formula 语言(1 = 必填),对这条记录**送上来的**
   * 值算;`normalizeData` 在服务端拒绝,表单在客户端把控件标成必填。一个恒为 1 的表达式和
   * `required: true` 等价,所以不是第二种必填,是同一种的条件版。
   */
  requiredWhen?: string;
  /**
   * 数值的上下界,由载荷声明。浏览器一直看得见它们(`contract.ts` → `<input type="number">`),
   * 服务端到 `field-values.ts` 存在之前看不见 —— 而只在浏览器强制的界不是界。
   */
  min?: number;
  max?: number;
  sensitive?: boolean;
  // 这一列由产品自己写,不由填表的人写 —— `rollup` / `formula` 的合计,或者
  // `applyCreateAuthorityFields` 在 create 时盖的 `tenant` / `ownerId`。
  // `projectContract` 一直把它投进 `contract.ts`(表单因此不问),而 plan 侧没有它,
  // 于是读 plan 的生成器把这些列当成人能填的普通列 —— 见 `domainBehaviourModule`。
  derived?: boolean;
  filledBy?: string;
  // Graded `restricted` by the request: a value about a person (a phone number, a personal
  // link) rather than a credential. Masked on the way out for an actor that only reads this
  // entity -- see `publicRecord`.
  restricted?: boolean;
  // Set by `compileDomainPlan` on a required field an assignment rule fills at create
  // time -- an `owner` set to `$user.id` is required *and* absent from the form, so the
  // plan marks it nullable and flags why. The generator emitted it and this type did
  // not declare it, so every generated app failed its own typecheck with
  // `TS2353: '"assignedOnCreate"' does not exist in type 'DomainField'` on a file
  // neither pipeline's author wrote or could fix.
  assignedOnCreate?: boolean;
  /**
   * An aggregate over the rows that point at this record — see `rollup-fields.ts`. Declared
   * on the parent's own field; the child names nothing.
   */
  rollup?: {
    entity: string;
    via: string;
    aggregate: 'sum' | 'count' | 'average' | 'min' | 'max';
    field?: string;
    /**
     * 哪些子行算数。运行时读的是 `rollup-fields.ts` 的 `rollupWhere`/`counted`,而这里
     * 声明的必须是**它读的那一套** —— 少声明一个键不会在运行时报错,后果在别处:一份写了
     * `gte` 的契约让生成出来的产品在自己的 `tsc` 上报 `TS2353`,而那是一个既不是载荷作者
     * 也不是渲染器作者能修的文件。`assignedOnCreate` 上面那条注释记的就是同一次事故。
     */
    where?: {
      field: string;
      equals?: unknown;
      notIn?: readonly unknown[];
      gt?: number;
      gte?: number;
      lt?: number;
      lte?: number;
      in?: readonly unknown[];
    };
  };
  /**
   * 出向单值查找 —— 本行的引用指向另一行,把那一行的某列取过来。见 `rollup-fields.ts` 的
   * `lookupsOf` / `lookupValuesFor`。汇率表、单价表、税率表都是这个形状:一张少数几行的
   * 参照表,和一列指向它的引用。
   *
   * 键名是 `lookupField` 而不是 `lookup`,而这不是取名品味:`DomainEntity.lookup` 已经被
   * `record-lookup.ts` 的检索/排序策略占了。同名不同义的两个键在同一份契约里,迟早有一个
   * 会被当成另一个读。
   */
  lookupField?: {
    entity: string;
    via: string;
    field: string;
  };
};

export type DomainEntity = {
  deletion?: { mode: 'soft'; managerRoles: string[] };
  lookup?: import('./record-lookup').LookupPolicy;
  createAggregate?: { children: { entity: string; via: string; min?: number }[]; equalTotals?: { left: string; right: string }[] };
  name: string;
  label: string;
  primaryField: string;
  stateField?: string;
  fields: DomainField[];
  /** 往前推进之前,契约要求这条记录先有的子记录。见 `required-children.ts`。 */
  requiresChildren?: { entity: string; via: string; min?: number }[];
};

export type DomainActor = {
  id: string;
  role: string;
  tenantId?: string;
  /**
   * 这个身份**就是**哪条记录 —— 只有从产品自己的账号记录登录进来的身份带它。
   *
   * `actorSubject` 平时靠 `_ownerId === actor.id` 找「我是谁」,而那个键回答的是「谁创建了这条
   * 记录」。教练创建的客户账号,记录归属在教练名下,登录进来的却是记录本人 —— 两件事用同一个
   * 键回答不了,所以本人自己带着记录 id 进来。
   */
  subjectId?: string;
  /** `subjectId` 所属的实体。会话撤销和活跃状态复核不能靠角色猜实体。 */
  subjectEntity?: string;
  /**
   * 同一条记录的**另一个引用** —— 它的标识串(实体的 `primaryField` 值,如 `何思远`)。
   *
   * 一个关系字段存哪一个,由这条记录的来历决定,两种来历都是真的:播种器把关系解析成目标的
   * 标识串(`demo-fixtures.ts` 解析到 `target.data[primaryField]`),而表单的 `Select` 存的是
   * 目标的行 id。`RelationLabels` 的索引对同一件事的处理是两个键都收,这里是同一个道理的
   * 另一半 —— 只认行 id 的话,种子行对本人一行都不匹配,页面开局全空。
   *
   * 实测:一个「客户只看自己的计划」的产品,收窄写对了、服务端按它过滤了,而 `row-visibility`
   * 量出 0/6 —— 六条计划的 `client` 里写着 `何思远`,比对的却是 `initial-client-1`。
   */
  subjectIdentity?: string;
};

export type DomainTransition = {
  reauth?: { kind: 'password' };
  receipt?: { title: string; description?: string; fields: string[]; closeLabel?: string };
  from: string[];
  to: string;
  id?: string;
  label?: string;
  action?: string;
  terminalType?: string;
  allowedRoles?: string[];
  ownerOnly?: boolean;
  requireFields?: string[];
  guard?: string;
  condition?: {
    field?: string;
    operator?: string;
    value?: unknown;
  };
  confirmMessage?: string;
  postFunctions?: unknown[];
  screen?: unknown;
  sideEffects?: Record<string, unknown>;
  stateMachineId?: string;
};

export type DomainPlan = {
  [key: string]: unknown;
  schemaVersion: number;
  contractDigest: string;
  audience: 'toc' | 'tob';
  entities: DomainEntity[];
  actions: Array<{
    id: string;
    entity?: string;
    definition: Record<string, unknown>;
    workflows: string[];
  }>;
  stateMachines: Array<{
    id: string;
    entity: string;
    field: string;
    states: unknown[];
    transitions: DomainTransition[];
  }>;
  policies: Array<{
    kind: string;
    id: string;
    group?: string;
    derivedFrom?: string;
    definition: Record<string, unknown>;
  }>;
  workflows: Array<{
    id: string;
    entity?: string;
    trigger: unknown;
    steps: Array<Record<string, unknown>>;
    definition: Record<string, unknown>;
  }>;
  authentication: { enabled?: boolean; loginRequired?: boolean; providers?: string[] };
  authorization: { defaultRole: string; localDemoRole: string; accessPolicy: string };
  /**
   * 产品往外发东西的地址簿。`config` 里只有环境变量**名**,值在部署里 —— 见
   * `domain-plan.mjs` 的 `INTEGRATION_CONFIG_KEYS`,以及 `integrations.ts` 里那条
   * 「配不上就退回 mock」的解析规则。
   *
   * 可选,而且大多数产品是空的:声明成必填会让每一份既有 plan 编译不过,而它们本来就没有
   * 对外集成这回事。
   */
  integrations?: Array<{
    id: string;
    kind: string;
    label?: string;
    config?: Record<string, unknown>;
  }>;
  /** 没有人点的那一半。判定在 `reminders.ts`,拉线的手在 `outbox-sweep.ts`。 */
  reminders?: import('./reminders').ReminderDeclaration[];
};

export type DomainRecord = Record<string, unknown> & {
  id: string;
  version: number;
  createdAt: number;
  updatedAt: number;
};

export type DomainActionResult = {
  record: DomainRecord;
  navigateTo?: string;
  // Where an `approval_gate` step left this record. Present only when the action ran one.
  //
  // `satisfied: false` is a 200 that changed nothing but the ledger: the approval was
  // recorded and the steps behind the gate were not run. Without this the caller cannot
  // tell that from a command that did its whole job, which is the failure mode the gate's
  // implementation exists to end — so the surface drawing the button is expected to say
  // `recorded/required` back to the reader rather than treating any 200 as done.
  approval?: {
    policyId: string;
    recorded: number;
    required: number;
    satisfied: boolean;
    message?: string;
  };
};

// Stamped onto every row on the way out (`publicRecord`), never stored.
export type RecordAuthority = {
  _canUpdate?: boolean;
  _createRelated?: Record<string, boolean>;
  _canDelete?: boolean;
};

export type StoredDomainRecord = DomainRecord & {
  _ownerId?: string;
  _tenantId?: string;
};
