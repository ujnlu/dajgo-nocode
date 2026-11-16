// A `derive` payload compiled from a PRD that states its own domain in tables.
//
// `brief` reports `INDUSTRY PACK UNDER-COVERS THIS REQUEST` and it is usually right.
// Measured on the 59-module 宴请酒店 PRD this repository keeps, through the real resolver:
// the whole 785KB document scores 144 of 1067 business nouns (13%) against
// `tob/restaurant-management`, and feeding only its domain sections (§4, §6–§9) scores
// 47 of 545 (9%) against a *worse* pack. The ratio is not the problem and cannot be tuned
// out of it: the pack declares 9 entities and the request declares 38, so `scaffold`
// refuses with `REQUIREMENT_DOMAIN_GAP` and the only way forward is `derive`.
//
// What that costs is the reason this file exists. `derive` is the one authoring turn in
// this flow, and on a document like this one it means enumerating 44 entities and 791
// fields out of 785KB by hand. That is the loop that shipped `if (fields.length >= 12)
// break;` — every static gate passed, because each one measures the product against the
// payload rather than against the request, and the delivered console was scored
// 「客户回访核心字段未完整落地」 over fields 13 through 23 of one entity.
//
// The document does not need reading for any of it. This family of PRDs is generated, and
// it states the domain in five machine-readable places:
//
//   §4  角色、职责与权限     `persona-x` · label, one row per role
//   §5  功能范围与系统操作    per requirement: Persona：…, 引用：entity-…  (who may touch what)
//   §7  核心实体与字段       `### label · \`entity-x\`` + | 字段 | 类型 | 必填 | … |
//   §9  生命周期与状态机     `### \`entity-x\` 状态机` + 全部状态 + | `a → b` | … |
//
// `requestFieldTables` already reads §7 — it has since `NOCODE_REQUEST_FIELDS_UNDECLARED`
// was written, and it is already calibrated on this exact document (38 tables here, zero
// on every prose request in the repository, and the scraped page chrome 操作/页码/请输入…
// filtered out). It was only ever used to *report* what a payload had lost. This compiles
// a payload out of it instead, so nothing can be lost in the first place.
//
// It also reads §5 and §6 for the page tree — see `prdSurfaces` below, and the reason
// there: `derive` synthesizes one list View per entity when a payload declares none, which
// is correct and is blind to the routes, field sets and Persona gates the request already
// states.
//
//   §6  路由表                `| \`/report/reserve\` | 提供X的… | … | 查询；进入X |`
//
// What this does not do, said plainly: it writes no `entityPresentation`. That is a
// judgment about how a record wants to be laid out, measured against all 1,086 catalogue
// entries as underivable from the schema (it agrees on 205 and contradicts on 568), so it
// stays an authoring decision and `derive` reports the entities left out.

import { requestFieldTables } from './request-fields.mjs';
import { vocabularyPattern } from './value-vocabulary.mjs';
import { authoredDeclarations } from './lib/authored-declarations.mjs';
import { prdProductName } from './prd-prose.mjs';

// 授权期该写的声明,重新导出一次,给同样在编译域的那些读者用。
//
// `prd-draft.mjs` 编译散文请求(R13 五道题全部走它),它已经从这里拿 `prdFieldType` /
// `prdPrimaryField` / `prdSchedule` 等一整组判据。声明这一步同理:它属于「一份域编好之后
// 该带上什么」,而不属于「这段文本怎么读」,所以它只该有一份实现。
// 「同一语义两份实现」这个形状在本仓库已经翻过四次。
export { authoredDeclarations, closedValueFields, structuralFormulas, viewColorFields }
  from './lib/authored-declarations.mjs';

const ENTITY_HEADING = /`(entity-[a-z0-9-]+)`/u;
const PERSONA_ROW = /`persona-([a-z0-9-]+)`\s*·\s*(.+?)\s*(?:\||$)/u;
const STATE_HEADING = /^#{1,6}\s+`(entity-[a-z0-9-]+)`\s*状态机\s*$/u;
const TRANSITION = /`([^`→]+)→([^`]+)`/u;

/** `entity-customer-follow-up` -> `CustomerFollowUp`. */
export function entityNameFromId(id) {
  return String(id ?? '')
    .replace(/^entity-/u, '')
    .split(/[^a-z0-9]+/iu)
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');
}

// Field names, for the labels this family of documents writes over and over.
//
// Every field's `name` is a column and a JSON key and nothing a reader ever sees — the
// surfaces all render `label` — so `derive` synthesizes one when the payload leaves it
// out, and a Chinese label with no ascii in it becomes `field7`. That is correct and it is
// also unpleasant to read in a schema, so the labels that actually repeat get real names.
//
// Measured on the PRD above: 791 fields across 422 distinct labels, and the tail is long —
// 270 labels appear exactly once. A dictionary is therefore deliberately *not* trying to
// cover it. It covers the vocabulary that recurs, the rest becomes `fieldN`, and `derive`
// reports every synthesized name so an author can overrule any of them in a second
// payload. Same shape and same honest limit as `value-vocabulary.mjs` next door: authored
// once, inherited by every product, and never claiming to know the business.
const FIELD_NAMES = new Map(Object.entries({
  状态: 'status', 启用状态: 'enabledStatus', 订单状态: 'orderStatus', 支付状态: 'paymentStatus',
  线索状态: 'leadStatus', 审核状态: 'reviewStatus',
  开始日期: 'startDate', 结束日期: 'endDate', 创建日期: 'createdDate', 锁定日期: 'lockedDate',
  日期: 'date', 就餐时间: 'diningTime', 下单时间: 'orderedAt', 洽谈日期: 'negotiatedOn',
  宴会日期: 'banquetDate', 交定金日期: 'depositPaidOn', 创建时间: 'createdTime', 更新时间: 'updatedTime',
  修改时间: 'modifiedAt', 发送时间: 'sentAt',
  姓名: 'fullName', 客户姓名: 'customerName', 销售姓名: 'salesName', 店员名称: 'staffName',
  客户: 'customer', 接单人: 'orderTaker', 跟单人: 'follower', 接待人: 'receptionist',
  创建人: 'createdBy', 报单人: 'reporter', 操作人: 'operator', 客户名称: 'customerName',
  修改人: 'modifiedBy', 更新人: 'updatedBy', 记录ID: 'recordId', 组织ID: 'organizationId',
  联系电话: 'contactPhone', 客户电话: 'customerPhone', 手机号: 'mobile', 手机: 'mobile',
  电话: 'phone', 联系方式: 'contact', 邮箱: 'email',
  金额: 'amount', 消费金额: 'spendAmount', 销售金额: 'salesAmount', 订金: 'deposit',
  价格: 'price', 售价: 'price', 单价: 'unitPrice', 定价: 'listPrice', 优惠价: 'memberPrice',
  会员价: 'memberPrice', 成本价: 'costPrice', 小计: 'subtotal', 餐标: 'perHeadBudget',
  排序: 'sortOrder', 排序号: 'sortOrder', 排名: 'rank', 备注: 'remark', 说明: 'description',
  详情: 'details', 内容: 'content', 短信内容: 'smsContent', 模板主题: 'templateSubject',
  分类: 'category', 客户分类: 'customerCategory', 菜品分类: 'dishCategory', 分类标识: 'categoryTag',
  标签: 'tag', 销售标签: 'salesTag', 类型: 'kind', 宴会类型: 'banquetType', 用餐类型: 'diningType',
  餐段: 'mealPeriod', 锁定餐段: 'lockedMealPeriod', 午餐: 'lunch', 晚餐: 'dinner',
  桌台: 'diningTable', 桌台名称: 'tableName', 桌台区域: 'tableArea', 区域: 'area',
  宴会厅: 'banquetHall', 包厢号及桌数: 'roomAndTables', 桌数: 'tableCount', 摆台桌数: 'setTables',
  备桌数: 'spareTables', 人数: 'partySize', 数量: 'quantity', 菜品数量: 'dishCount',
  菜品名称: 'dishName', 套餐名称: 'packageName', 助记码: 'mnemonic', 规格: 'spec',
  单位: 'unit', 做法: 'method', 单号: 'orderNo', 订单数: 'orderCount',
  性别: 'gender', 是否会员: 'isMember', 是否宴会: 'isBanquet', 是否发短信: 'sendSms',
  是否发邀请函: 'sendInvitation', 支付方式: 'paymentMethod', 客户来源: 'customerSource',
  宴会档期: 'banquetSlot', 消费频次: 'visitFrequency', 高频关注: 'highFrequencyFlag',
  重点关注: 'keyAccountFlag', 门店名称: 'storeName', 结算科目名称: 'settlementSubject',
  锁定原因: 'lockReason', 线路名: 'lineName', 线路号码: 'lineNumber',
  激励积分: 'rewardPoints', 惩罚积分: 'penaltyPoints', 接单提成: 'orderCommission',
  开新客数: 'newCustomerCount', 开新客提成: 'newCustomerCommission', 业绩: 'performance',
}));

// A verb for each lifecycle state this family of documents uses, so the commands the
// product offers read as commands.
//
// `selection-draft.mjs` picks an action for every `action-workflow` requirement leaf and
// its last fallback is unconditional, so **one** action in the contract clears all of them
// and zero clears none — measured here as 84 `REQUIREMENT_INTERACTION_GAP` errors from a
// payload with no `actions`. One placeholder would therefore compile. What it would not do
// is give the reader a button worth pressing: the action a person is actually offered is
// whichever one the payload wrote.
//
// The PRD already says what the verbs are — §9 states 30 state machines and every
// transition in them is a command somebody performs — and it states them as ascii state
// names with no Chinese anywhere in the transition table. So the states get labels here
// and the transitions become actions. A state this does not know keeps its own name in the
// label rather than being dropped: `转为 escalated` is worse copy than 「升级」 and it is
// still a real, pressable command over a transition the document declared.
const STATE_VERBS = new Map(Object.entries({
  draft: '转为草稿', active: '启用', inactive: '停用', disabled: '停用', archived: '归档',
  confirmed: '确认', seated: '入座', completed: '完成', cancelled: '取消',
  new: '新建', contacted: '标记已联系', qualified: '确认有效', invalid: '标记无效',
  won: '赢单', lost: '丢单', signed: '签约', expired: '标记到期', terminated: '终止',
  pending: '转为待处理', paid: '确认收款', refunded: '退款', void: '作废',
  queued: '排队', sending: '开始发送', sent: '标记已发送', failed: '标记失败',
  'pending-review': '提交审核', approved: '审核通过', 'in-service': '开始服务',
}));

// The one lifecycle whose polarity the document states rather than leaves to a guess.
//
// §9 of this family of PRDs opens with 「对存在状态或可操作的实体统一定义草稿、生效、停用、
// 归档状态机」 and then writes every machine as `draft → active → disabled → archived`, ascii
// ids with no Chinese on the option. `derive` refuses a `status` whose options carry no
// `category`, and it is right to: polarity read off graph *structure* measured 89.6% per
// field on 866 corpus fields, which is why `lib/authored-declarations.mjs` leaves it out.
// This is not that. These four words are defined by the document itself, in the sentence
// above, and their reading is the one `references/derive-payload.md`'s own examples give
// (`draft` → info, `archived` → neutral, a voided state → negative).
//
// Applied only when *every* state of a machine is one of these words. A machine that mixes
// them with its own states (`active` beside `escalated`, `on-hold`) gets no category at all,
// because a board with half its columns coloured correctly reads worse than one with none.
// Measured on the 703-entity replication PRD: 173 machines, 173 exactly this set — every one
// of them a `WARNING_UNSTATED_POLARITY` finding before this, and an authoring turn spent
// writing the same four lines 173 times.
const LIFECYCLE_WORDS = new Map(Object.entries({
  draft: { label: '草稿', category: 'info' },
  active: { label: '生效', category: 'positive' },
  inactive: { label: '停用', category: 'negative' },
  disabled: { label: '停用', category: 'negative' },
  archived: { label: '已归档', category: 'neutral' },
}));

export function lifecycleOptions(states) {
  const values = (states ?? []).map(value => String(value));
  if (values.length === 0 || !values.every(value => LIFECYCLE_WORDS.has(value))) {
    return values.map(value => ({ value }));
  }
  return values.map(value => ({ value, ...LIFECYCLE_WORDS.get(value) }));
}

/**
 * 这个必填,这份文档答得上吗。
 *
 * `required` 在下游是硬的:`demo-fixtures.ts` 的计划校验器拒绝一条缺了必填字段的记录,所以
 * 种子生成器**不能**把它留空 —— 词表答不上就写自己的未解析标记「待补充」,而那个标记会渲染:
 * 在列表里、在详情弹窗里、在编辑表单里。`derive` 在 scaffold 之前就逐字报了这一条
 * (`NOCODE_SEED_PLACEHOLDER_FIELDS`),并且给了两个答法:声明这一列真正持有的闭集,或者
 * 去掉 `required` 让这一列诚实地空着。
 *
 * 这个编译器答得上第一个的,早就答了 —— §9 的 30 台状态机在上面变成了 `options`。剩下的三类
 * 是这份文档**自己没说**的,所以答第二个:
 *
 * 1. `status` 行而 §9 没有给这个实体状态机。文档给几乎每个实体都加了一行样板 `status`
 *    (定义栏就是字段名的回声:「销售绩效分析的业务字段:status。」),而 §7 在标题下一行写着
 *    这些实体是 `read-model` 或 append-only —— 它们本来就没有生命周期。声明了一列生命周期
 *    却没有说这条生命周期是什么,就不是一列生命周期。
 * 2. 类型栏写 `enum` 而成员一处都没列。一个没有成员的闭集,没有任何值可以诚实地填进去;
 *    编一批出来是**捏造业务事实** —— 见 `value-vocabulary.mjs` 里 FAQ 那段注释。
 * 3. 以 `Id` 结尾、不是这张表的标识、也没解析成关系的列。§8 把 `subjectId` 当外键用了 118 次,
 *    指向 118 个不同的实体 —— 多态外键,没有一张表可以关联,也没有一个 id 可以生成。
 *    (语料标定否掉了「给这类列生成流水号」:11,325 个字段里 214 个以 `Id` 结尾,其中 156 个是
 *    `ownerId`、还有 `tenantId`/`userId` 这类运行时盖章列和 `orderId`/`productId` 这类真外键,
 *    给它们编号都是错的。)
 *
 * 字段本身一律保留 —— 少一个字段是 schema、API、表单和列里都少一列,而这里少的只是一个
 * 下游填不出的 NOT NULL。
 */
export function answerableRequired(field, { hasMachine = false, primaryFieldName = null } = {}) {
  if (field?.required !== true) return true;
  const key = String(field.name ?? field.label ?? '');
  if (Array.isArray(field.options) && field.options.length > 0) return true;
  if ((field.name === 'status' || field.label === 'status') && !hasMachine) return false;
  if (field.closedSet === true) return false;
  if (/[A-Za-z]Id$/u.test(key) && key !== primaryFieldName
    && !field.relationEntity && !field.relation) return false;
  return true;
}

/** The camelCase name for a label, or `null` to let `derive` synthesize one. */
// The columns every record already carries, and the name a field that means the same
// thing takes instead. `createdAt` is the one this table used to hand out: 创建时间 maps to
// it naturally, the runtime overwrites the stored value with the system column on every
// read, and `payload-lint` refuses the payload as `NOCODE_RESERVED_FIELD_NAME` — measured
// on a 703-entity replication PRD, 171 entities blocked on that one row of this table.
// The label stays what the document wrote; only the ascii name moves.
const RESERVED_COLUMNS = new Map(Object.entries({
  id: 'recordId', version: 'versionNo', createdat: 'createdTime', updatedat: 'updatedTime',
  ownerid: 'ownerRef', tenantid: 'tenantRef', entity: 'entityName',
}));

export function prdFieldName(label) {
  const text = String(label ?? '').trim();
  if (text === '') return null;
  const named = /^[a-z][A-Za-z0-9]*$/u.test(text) ? text : (FIELD_NAMES.get(text) ?? null);
  if (!named) return null;
  return RESERVED_COLUMNS.get(named.toLowerCase()) ?? named;
}

// The declared type, then the label. The column is right about shape (a date is a date)
// and blind to meaning: this document types every phone number, every photograph and
// every paragraph of prose as `string`, which is the type that renders as a one-line text
// box. `file` and `image` are the two that matter most — they are the only types that
// render a picker at all, and a product whose entities declare neither can never show a
// photograph on any surface, whatever else is right.
const BY_LABEL = [
  // 二维码 included: the value of a QR field is a PNG the page should draw, not a link
  // somebody clicks. A memorial portal typed 「纪念馆二维码」 `url` and rendered
  // `https://api.qrserver.com/v1/create-qr-code/?…` as a line of text.
  [/照片|图片|头像|封面|缩略图|轮播图|背景图|二维码/u, 'image'],
  // Before the `url` rule below, because 「纪念视频（YouTube 链接）」 is both and the video is
  // the thing it is. See `video-embed.ts` for what a player will accept.
  [/视频|录像|短片|video/iu, 'video'],
  [/附件|文件|上传|证照|扫描件|合同文档/u, 'file'],
  [/手机|电话|联系方式|座机/u, 'phone'],
  [/邮箱|email/iu, 'email'],
  [/网址|链接|地址链接|url/iu, 'url'],
  // A category, whatever money word sits in front of it. The head noun decides.
  //
  // The money rule below matches 订金 anywhere in the label, so 「订金类型」 — a *kind* of
  // deposit, one of a closed set — compiled as `currency`. Two acceptance findings on one
  // banquet console came from that single misreading: the demo data filled it like an
  // amount (「"订金类型"显示为 ¥2,830」) and the create form drew it as a number input
  // (「"订金类型"被实现成数字输入」). Same shape `demo-fixtures.ts` already learned with
  // `CONFIGURATION_SUBJECT`: `AccountPolicy` is a policy, not an account.
  //
  // Calibrated over this document's own 781 compiled fields: 35 came out `currency` and
  // this flips exactly two of them — 「订金类型」 and 「订金类型名称」 — leaving 销售金额,
  // 展示菜品单价, 接单提成 and the rest untouched.
  //
  // `text` rather than `select`: the honest answer when the table states no values. It is
  // not a number box and the seeder will not put an amount in it, which is the whole of
  // what was wrong. 说明/备注/名称 are deliberately absent from the list — they belong to
  // the `longText` rule further down and this must not take them from it.
  // The negative lookahead is not decoration. Sitting above the money rule puts this above
  // the `boolean` rule too, and the first cut took 「启用状态」 — nine fields in this one
  // document — from it: an on/off switch turned into a free-text box, which is the very
  // complaint (「关键枚举大量使用自由文本」) this change exists to reduce. Caught by diffing
  // the whole type histogram rather than the two labels being aimed at; the money flip was
  // 3 fields and the collateral was 9.
  [/^(?!(?:是否|有无|允许|启用|开启|禁用|支持))(?:.*)(?:类型|类别|方式|状态|分类|等级|级别)(?:名称)?$/u, 'text'],
  // `费$` and the bare 定金 are money the head-noun rules above already leave alone: 场地费,
  // 服务费 and 定金 are all declared `string` in the document that prompted this, and all
  // three sit on 新建宴会订单 — the one form an acceptance review opens first. It scored them
  // 「多个字段类型不合理：…收款方式等大量使用普通文本框」, and a fee typed `text` is worse
  // than a wrong control: `demo-fixtures.ts` writes no value into an open-text field whose
  // label reaches no vocabulary key, so all three were blank on every seeded row as well.
  //
  // `费$` rather than 费: 收费方式 and 缴费状态 are a method and a state, and both are taken
  // by the rule above this one before this is reached. `^定金$` rather than 定金: 定金卡号 is
  // a card number and 订金类型 is a category, and the anchors are what keep them out. On the
  // 781-field document this moves exactly 8 fields — 场地费, 服务费, 定金, 人均消费 and their
  // read-model copies — and no other type changes.
  [/金额|价格|定价|售价|单价|会员价|提成|订金|费用|成本|费$|^定金$|价$|价[（(]|[（(]元[）)]/u, 'currency'],
  // A recurrence frequency is a category, not a ratio. Explicit numeric PRD types still win.
  [/频率$|频次$/u, 'text'],
  [/率$|占比|百分比/u, 'percent'],
  // A Chinese switch rarely says 是否. 允许生成散客单, 启用经典4列小桌台模式, 启用简约4列小桌台模式
  // are all `string` in the document and all of them are checkboxes on the page it was
  // scraped from; typed `text` they reach no vocabulary, seed nothing, and land in a list
  // column that is empty on every row.
  [/^(是否|有无|允许|启用|开启|禁用|支持)|开关$/u, 'boolean'],
  // A count and an index. 排序 leads six of this document's entity tables and is the
  // position of the row, not a sentence; 总有效订单, 开新客数, 桌数, 人数 are quantities.
  // `参数` is excluded by hand: it ends in 数 and is the only word here that is not one.
  [/^排序号?$|^序号$|^排名$/u, 'number'],
  [/(数量|人数|桌数|台数|次数|个数|客数|订单数|积分)$/u, 'number'],
  [/^总.{0,6}(订单|数|额|量)$/u, 'number'],
  // `参数` is the one word here that ends in 数 and is not a count.
  [/(?<!参)数$/u, 'number'],
  [/备注|说明|详情|内容|描述|文案|摘要/u, 'longText'],
];

// A label that reads like a field and is not one. `requestFieldTables` already drops the
// page chrome this family of documents records beside its fields — 操作, 页码, a search
// placeholder — and these are the two shapes it does not know, both from the same scrape:
// a settings screen's own data-contract heading, and the accessibility hint a rich-text
// editor puts in the DOM. Both arrived as `text` fields, both seeded nothing, and both were
// declared as list columns.
const NOT_A_FIELD_LABEL = /数据契约|富文本编辑器|编辑区域|获取帮助/u;

const BY_DECLARED = new Map(Object.entries({
  string: 'text', text: 'text', integer: 'number', int: 'number', number: 'number',
  decimal: 'number', float: 'number', date: 'date', datetime: 'datetime',
  timestamp: 'datetime', boolean: 'boolean', bool: 'boolean', enum: 'text', json: 'longText',
}));

// A label the declared `date` cannot be right about.
//
// 宴 is a banquet, never a moment. 「生日宴」 is declared `date` in the document this was
// measured on while its five siblings in the same table — 婚宴, 宝宝宴, 寿宴, 升学宴,
// 其他宴会 — are all `string`: a scrape slip in one row of one table, and nothing
// downstream could tell. Typed `date`, `fixtures.mjs` reads 生日 in the label, seeds the
// birth-date band, and a banquet-analytics list prints a date of birth under a column
// counting birthday banquets. The acceptance review recorded it verbatim:
// 「"生日宴"列实际展示出生日期」.
//
// Only the suffix, and only against a declared date. A field genuinely about when a
// banquet happens is called 宴会日期 / 开席时间 and keeps its type; this fires on the one
// shape where the noun the label ends in is a thing and the column claims it is a time.
// Measured over the 781 compiled fields of that document: one field moves.
const NOT_A_MOMENT = /宴$|宴会$/u;

// The persona whose scope is the tenant rather than one desk. Matched on the role id and
// on §4's own label, because a document writes `persona-hotel-admin` in one and 酒店管理员
// in the other. Deliberately narrow: 主管 / 经理 / 负责人 are supervisors of one function
// and stay exactly as §5 scoped them — measured on this document, only 酒店管理员 matches
// and the other seven personas are untouched.
const ADMINISTRATOR_ROLE = /管理员|超级管理|系统管理|\badmin\b|-admin$|^admin|administrator|owner/iu;

export function prdFieldType(label, declared) {
  if (NOT_A_FIELD_LABEL.test(String(label ?? ''))) return 'text';
  const type = String(declared ?? '').trim().toLowerCase().replace(/\(.*\)$/u, '');
  const declaredKind = BY_DECLARED.get(type);
  if ((declaredKind === 'date' || declaredKind === 'datetime') && NOT_A_MOMENT.test(String(label ?? ''))) {
    return 'text';
  }
  // A `decimal(18,2)` labelled 销售金额 is money; the same declared type labelled 排序 is a
  // number. The label decides first for exactly the cases the column cannot express.
  for (const [pattern, mapped] of BY_LABEL) {
    if (pattern.test(String(label ?? ''))) {
      // …except where the declared type contradicts it outright. `开始日期` is a date and
      // the label rules above say nothing about it; `锁定日期` typed `date` must not become
      // a `longText` because it contains 定.
      if (BY_DECLARED.get(type) === 'date' || BY_DECLARED.get(type) === 'datetime') break;
      return mapped;
    }
  }
  return BY_DECLARED.get(type) ?? 'text';
}

// What a record is called, and what it is merely sorted or annotated by. The first is the
// primary field; the second is what a naive "first text column" rule picks instead, and
// 排序 leads six of this document's own entity tables.
const IDENTITY_LABEL = /名称|姓名|标题|名$|单号|编号|批次|线路名/u;
const HOUSEKEEPING_LABEL = /^(排序|排序号|排名|备注|说明|详情|内容|操作|分类|标签|类型|状态|性别|单位|规格|区域)$/u;

/**
 * The field a record is called by, or `null` when nothing in the table reads like a name.
 *
 * Exported because two callers ask it and a second copy of the rule would drift: the
 * payload writes it as `primaryField`, and `prdSurfaces` needs the same answer to know
 * that a column over it always has a value — `identityValue` fills the identity of every
 * seeded record, whatever the vocabulary knows.
 */
export function prdPrimaryField(fields, entityLabel = '') {
  const identity = field => IDENTITY_LABEL.test(String(field.label ?? ''));
  const housekeeping = field => HOUSEKEEPING_LABEL.test(String(field.label ?? ''));
  // A record is never called by who owns it. `tenant` is a stamp the server writes and the
  // permission layer reads, and on an entity whose table declares nothing else — 租户业务参数
  // is `status` and the tenant, and that is the whole table — the last-resort branch below
  // picked it as the name: the seeder then filled the *identity* of those rows with store
  // names (大学城店, 和平路旗舰店), `initialDataAuthority` stamped those as the tenant, and
  // every tenant-scoped role read 0 of 4 rows because no persona stands in a tenant called
  // 大学城店. `row-visibility` caught it; the picker is where it is decided.
  const authority = field => /^(tenant|tenantId|ownerId|owner|createdBy)$/u.test(String(field.name ?? ''));
  const textual = (fields ?? []).filter(field => field.type === 'text'
    && field.name !== 'status' && !authority(field));
  // The field the entity is named after.
  //
  // 餐段's table declares 早餐 / 午餐 / 晚餐 / 餐段, none of which reads as a name to
  // `IDENTITY_LABEL`, so the rule below took the first text column and every record in the
  // 餐段设置 list was titled 早餐 — the column heading said 早餐 and the four rows under it
  // read 午市 / 下午茶 / 晚市 / 夜宵. The entity's own word was right there in the table.
  //
  // Exact match only, and housekeeping still loses. `订单` × `订单状态` would otherwise
  // satisfy a contains-rule and title every order by its state; requiring the label to *be*
  // the entity's word keeps this to the case it is for.
  const named = String(entityLabel ?? '').trim();
  const eponymous = named
    ? (fields ?? []).find(field => String(field.label ?? '').trim() === named && !housekeeping(field))
    : null;
  if (eponymous) return eponymous;
  // Last resort: any field the seeder will actually put a value in, `status` included.
  // `demo-fixtures.ts` drops every record whose `data[primaryField]` is undefined, so an
  // entity with no primary field seeds nothing at all — and 租户业务参数 declares exactly one
  // field, its lifecycle, because the rest of its table is `id`/`tenantId`. Titling those
  // records by their state is a weak identity; seeding none of them is not an identity
  // question at all, it is four pages that open empty.
  const anyUsable = (fields ?? []).find(field => !NEVER_SEEDED.has(String(field.type ?? 'text'))
    && !authority(field));
  return textual.find(identity) ?? textual.find(field => !housekeeping(field)) ?? anyUsable ?? null;
}

/**
 * What each entity *is*, in the document's own word: `domain-entity`, `settings-aggregate`
 * or `read-model`. §7 writes it on the line under every heading.
 *
 * It decides one thing here, and it is a thing no label can. A settings aggregate's picture
 * fields are configuration slots — 首页背景图设置, 首页轮播图设置, 包厢缩略图 — not
 * photographs *of* a record, and typing them `image` both puts stock photography into a
 * settings form and asks the fixture library for photographs it does not have: measured on
 * 小程序预订配置, five `image` fields drawing on two pools of four photographs over four
 * records, so `dealPhotoStarts` ran out of rotations and two columns shipped the identical
 * URL on every row. A dish's 菜品照片 is the opposite case and keeps its type, because
 * `entity-dish` says `domain-entity`.
 */
export function prdEntityKinds(text) {
  const kinds = new Map();
  const pattern = /^#{1,6}\s+.+?·\s*`(entity-[a-z0-9-]+)`\s*\n+([^\n]+)/gmu;
  for (const match of String(text ?? '').matchAll(pattern)) {
    const kind = /(domain-entity|settings-aggregate|read-model)/u.exec(match[2]);
    if (kind) kinds.set(match[1], kind[1]);
  }
  return kinds;
}

// 一列到底是不是指向另一张表的引用。
//
// `BY_DECLARED` 的类型词表里从来没有 `relation` —— string/number/date/boolean/enum/json,
// 就这些。于是 PRD 产出的产品**完全表达不出父子关系**:一张行项表写着「所属销售单」,编译
// 出来是一个自由文本列。渲染器整套关系机制(`RelationLabels`、`useRelationOptions`、详情页
// 的反向关联子面板)对这类产品全是够不着的死代码。一份 nocode 产物被判的 blocker
// `sale.composition-ui-missing`(新建销售只有一个产品下拉和一个总额,没有多商品与拆分支付)
// 就是这个缺口的正面,D8.2「完整组合交易未形成可执行的单次旅程」是它的背面。
//
// 判据自验证:目标必须是**本文档 §7 里声明过的另一张表**。解析不出目标就什么都不做,那一列
// 还是文本 —— 这和这个仓库别处的立场一致,证不出来的不动。
//
// 只认标签**整体**是「可选前缀 + 那张表的标签 + 可选 ID 后缀」。不能只看「标签里出现了实体
// 名」:一张销售表上的 `客户姓名` 里有 `客户`,但它存的是名字不是引用,把它变成关系会改掉这
// 一列的语义。`所属客户`、`客户编号`、光是 `客户` 都是引用;`客户姓名`、`客户等级` 不是。
//
// 中英两套写法。英文 PRD 里同一个洞原本整个开着:`Sale ID`、`Related Product`、`Branch Ref`
// 一个都不认,于是英文文档产出的产品仍然没有父子关系 —— 修了一半的洞和没修一样。
//
// 分隔符 `[\s_-]*` 把三种拼法收在一条规则里:`SaleId`、`Sale ID`、`sale_id`。前后缀都可选,
// 所以裸实体名(`Branch`、`门店`)本身就算引用 —— 一张销售表上一列就叫 `Branch`,它指的是门店。
const REFERENCE_PREFIX = '(?:所属|关联|对应|归属|上级|父|related|parent|owning|associated|linked)?';
const REFERENCE_SUFFIX = '(?:编号|编码|单号|号|id|ref|code|no|number|key)?';
const SEPARATOR = '[\\s_-]*';

/**
 * 这一列引用的实体 id,或 `null`。
 *
 * `declared` 是本文档声明过的 `{ id, label }`,`ownId` 是这一列所在的那张表 —— 一张表引用
 * 自己不是组合,是自指,那由别处的层级字段表达。
 */
// 这些词就算恰好等于某个实体的标签,也不是引用。
//
// 大小写不敏感是英文侧必须的(`Sale ID` / `sale_id` / `SALE_ID` 是同一列),代价是一个窄口子:
// 某个实体正好叫 `Order` 时,另一张表上一列 `order`(排序)会被判成指向它的引用。中文侧
// `排序` 早就在 `HOUSEKEEPING_LABEL` 里挡着,英文侧原本没有对应的一份。
//
// 只列**从来不会是外键**的那些管理列。`code`、`ref`、`no` 不在里面 —— 它们是引用的后缀而不是
// 独立的列名;`name`、`title` 也不在 —— 它们不会等于实体标签,不需要这一层。
const NOT_A_REFERENCE = /^(order|sort|rank|type|kind|status|state|category|tag|label|note|notes|remark|comment|description|desc|level|priority|position|index|sequence|seq)$/iu;

export function prdReferencedEntity(fieldLabel, ownId, declared) {
  const label = String(fieldLabel ?? '').trim().replace(/`/gu, '');
  if (!label || NOT_A_REFERENCE.test(label)) return null;
  for (const entity of declared) {
    if (!entity?.id || entity.id === ownId || !entity.label) continue;
    const target = String(entity.label).trim();
    if (!target) continue;
    // `iu`:英文标签的大小写不该决定一列是不是引用(`Sale ID` / `sale id` / `SALE_ID`)。
    // 中文没有大小写,这个标志对它无影响。
    const pattern = new RegExp(
      `^${REFERENCE_PREFIX}${SEPARATOR}${escapeForPattern(target)}${SEPARATOR}${REFERENCE_SUFFIX}$`,
      'iu',
    );
    if (pattern.test(label)) return entity.id;
  }
  return null;
}

function escapeForPattern(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** The `### label · \`entity-x\`` sections of §7, with each field's label, type and requiredness. */
// §8's relation table, where the document writes one: `| 来源 | 关系 | 目标 | 基数 | 必需 |
// 外键 | 约束 |`. The 外键 cell names a column §7 already declared on the source entity —
// 「`组织ID`」 on 702 of 702 rows of the replication PRD — and that column is the relation the
// document is stating, typed `string` in §7 only because §7 types every column `string`.
//
// Read here rather than left to `prdReferencedEntity`: that resolver matches a column's
// *label* against the target's label (所属客户 → 客户), and 组织ID does not contain 经营组织.
// What it cost when nothing read this: 365 of 366 entities with no relation column at all
// (`NOCODE_LINKAGE_ABSENT`), no organisation filter on any list, and every 「组织树
// 数据边界」 sentence of the document with no column to hang on. A three-column table with
// no 外键 cell (`| entity-dish | 多对一 | entity-tenant |`) states no column and is left alone.
const RELATION_SOURCE = /^`?(entity-[a-z0-9-]+)`?$/u;

export function prdDeclaredRelations(text) {
  const relations = [];
  let head = null;
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim().startsWith('|')) { head = null; continue; }
    const cells = line.split('|').slice(1, -1).map(cell => cell.trim());
    if (/^[\s:|-]+$/u.test(line.trim())) continue;
    if (/^(来源|source)$/iu.test(cells[0] ?? '') && cells.some(cell => /^(外键|foreign key)$/iu.test(cell))) {
      head = cells;
      continue;
    }
    if (!head) continue;
    const at = pattern => head.findIndex(cell => pattern.test(cell));
    const source = RELATION_SOURCE.exec(cells[0] ?? '')?.[1];
    const target = RELATION_SOURCE.exec(cells[at(/^(目标|target)$/iu)] ?? '')?.[1];
    const foreignKey = String(cells[at(/^(外键|foreign key)$/iu)] ?? '').replace(/`/gu, '').trim();
    if (!source || !target || !foreignKey) continue;
    const requiredAt = at(/^(必需|必填|required)$/iu);
    relations.push({
      source, target, foreignKey,
      cardinality: String(cells[at(/^(基数|cardinality)$/iu)] ?? '').trim() || null,
      required: requiredAt >= 0 && /^(是|yes|y|true)$/iu.test(cells[requiredAt] ?? ''),
    });
  }
  return relations;
}

export function prdEntities(text) {
  const entities = [];
  const kinds = prdEntityKinds(text);
  const relationsBySource = new Map();
  for (const relation of prdDeclaredRelations(text)) {
    if (!relationsBySource.has(relation.source)) relationsBySource.set(relation.source, []);
    relationsBySource.get(relation.source).push(relation);
  }
  // 先把本文档声明过的表扫一遍。引用解析要拿目标去比对,而目标可能出现在引用它的那张表
  // 之前或之后 —— 一趟边建边比会让「行项在父单前面」的文档解析不出一半的关系。
  const declared = [];
  for (const table of requestFieldTables(text)) {
    const declaredId = ENTITY_HEADING.exec(table.heading)?.[1];
    if (declaredId) declared.push({ id: declaredId, label: table.heading.split('·')[0].trim().replace(/`/gu, '') });
  }
  // Whether this request is written in Chinese, asked once of the whole document rather
  // than per table. The audit-event table of this very PRD is ascii from end to end
  // (`auditEventId`, `subjectId`, `actionType`, `occurredAt`) — a technical table inside a
  // Chinese document, not an English one — and a per-table reading would leave exactly that
  // page shipping English headings.
  const chineseDocument = /[\u4e00-\u9fff]/u.test(String(text ?? ''));
  for (const table of requestFieldTables(text)) {
    const id = ENTITY_HEADING.exec(table.heading)?.[1];
    if (!id) continue;
    const label = table.heading.split('·')[0].trim().replace(/`/g, '');
    const head = table.head ?? [];
    const typeAt = head.findIndex(cell => /^(类型|type)$/iu.test(cell));
    const requiredAt = head.findIndex(cell => /^(必填|required)$/iu.test(cell));
    // The column that says how far a value may travel. §7 grades every field
    // `internal` / `confidential` / `restricted` — 912 / 103 / 32 of them on this document —
    // and nothing had ever read it: the delivered console handed 27 phone columns back in
    // full to every role, which an acceptance review scored 「27 个电话类字段…没有按角色脱敏」.
    //
    // Only `restricted` is carried, and that is the calibration rather than caution: its 32
    // fields are 30 phone numbers plus two activity links — values about a *person* — while
    // `confidential` is scraped far wider (支付方式名称, 订金类型名称, 允许翻台时录入消费金额),
    // and masking those would blank the columns an operator works from to satisfy a grading
    // rule. See `publicRecord`: the mask is applied to a role that only reads this entity,
    // never to the one that works it.
    const tierAt = head.findIndex(cell => /^(敏感级别|敏感度|sensitivity|classification)$/iu.test(cell));
    const seen = new Set();
    const taken = new Set();
    const fields = [];
    for (const row of table.rows ?? []) {
      if (seen.has(row.name) || NOT_A_FIELD_LABEL.test(row.name)) continue;
      seen.add(row.name);
      const declaredType = prdFieldType(row.name, typeAt >= 0 ? row.cells[typeAt] : '');
      // A configuration slot is not a photograph of anything. See `prdEntityKinds`.
      const plainType = declaredType === 'image' && kinds.get(id) === 'settings-aggregate'
        ? 'text' : declaredType;
      // 指向另一张声明过的表的列。见 `prdReferencedEntity`:解析不出目标就保持原类型。
      const referenced = prdReferencedEntity(row.name, id, declared);
      const type = referenced ? 'relation' : plainType;
      // 售价 and 价格 both mean `price` and an entity that declares both would be
      // `Dish.price is declared twice`. The second one keeps its label and loses its name:
      // `derive` then synthesizes a unique one, which is the same policy applied in the
      // same place rather than a second numbering scheme invented here.
      const named = prdFieldName(row.name);
      const name = named && !taken.has(named) ? named : null;
      if (name) taken.add(name);
      // A credential is never demo data. `demo-fixtures.ts` has always stripped `sensitive`
      // fields field-by-field before anything is written, and this compiler had never set
      // the key — so 访问秘钥Secret and 访问签名Sign/访问Code were seeded like any other text
      // and came back whole from the API, under a UI that masks them. A review scored it
      // 「集成凭据在API层明文下发…前端掩码不能代替服务端脱敏」. Measured over this document:
      // 2 of 781 fields match, and they are those two. Narrow on purpose — the list is
      // credential vocabulary, not a guess at what looks private.
      const credential = /secret|token|password|passcode|passwd|pwd|api[-_ ]?key|密钥|秘钥|密码|密碼|口令|凭据|凭证|签名/iu
        .test([name, row.name].filter(Boolean).join(' '));
      fields.push({
        ...(name ? { name } : {}),
        label: row.name,
        type,
        ...(referenced ? { relationEntity: entityNameFromId(referenced) } : {}),
        ...(credential ? { sensitive: true } : {}),
        ...(tierAt >= 0 && /^restricted$/iu.test((row.cells[tierAt] ?? '').trim()) && !credential
          ? { restricted: true }
          : {}),
        ...(requiredAt >= 0 && /^(是|yes|y|true)$/iu.test(row.cells[requiredAt] ?? '') ? { required: true } : {}),
        // 这一列的类型栏写的是 `enum` —— 一个闭集。`BY_DECLARED` 把它映成 `text`,因为这份
        // 文档从不在字段表里列成员;而「是闭集」和「成员是什么」是两件事,后者答不上不该让
        // 前者也一起丢掉。`answerableRequired` 是唯一的读者:一个没有成员的必填闭集,种子
        // 生成器写不出任何一个诚实的值。
        ...(/^enum$/iu.test(String(typeAt >= 0 ? row.cells[typeAt] : '').trim())
          ? { closedSet: true }
          : {}),
      });
    }
    // §8's foreign keys, on the columns §7 declared. Only a column that exists, only a
    // target the document declares, never the entity itself; a `relation` the label
    // resolver already found is kept as it found it.
    const declaredIds = new Set(declared.map(entity => entity.id));
    for (const relation of relationsBySource.get(id) ?? []) {
      if (relation.target === id || !declaredIds.has(relation.target)) continue;
      const field = fields.find(item => item.label === relation.foreignKey || item.name === relation.foreignKey);
      if (!field || field.type === 'relation') continue;
      field.type = 'relation';
      field.relationEntity = entityNameFromId(relation.target);
      if (relation.required) field.required = true;
    }
    // The tenant the document says every row of this entity belongs to.
    //
    // Named `tenant` rather than `tenantId`, and that is the whole of why it works: the
    // seed vocabulary keys 租户 off the *field name* (`{ keys: ['tenant'], values:
    // ['T-1042', 'T-2075'] }`) and offers exactly two values so the isolation is visible —
    // a tenant-scoped list shows about half the rows and the other half demonstrably
    // belongs to somebody else. `tenantid` matches a merchant-id pattern of four instead,
    // which is four tenants over twelve rows and a role that reads a quarter of its own
    // product.
    //
    // This works because *this* pass names the column, so it can name the one the runtime
    // falls back to. It is not a general licence to call the dimension `tenant`: the stamp
    // (`initialDataAuthority`) reads the column the contract declares on a role's
    // `subject.tenantField` and only then falls back to `tenantId` / `tenant`. A contract
    // that expresses this dimension under its own domain name — a relation called `branch`,
    // with grants written `record.branch == user.tenantId` — must declare
    // `tenantField: "branch"` or the stamp lands `_tenantId: null` on every row and every
    // one of those grants reads zero rows. See `references/derive-payload.md`.
    //
    // `derived`, because the server writes it: the create form stops asking for a tenant
    // nobody types, and the value is still read on every surface that shows the record.
    if (table.tenantScoped && fields.length > 0 && !fields.some(field => field.name === 'tenant')) {
      fields.push({ name: 'tenant', label: '租户', type: 'text', derived: true });
    }
    // The document's own answer to what this entity *is* — `domain-entity`,
    // `settings-aggregate` or `read-model` — carried onto the entity rather than
    // re-derived downstream. `prdViewKind` reads it: a settings aggregate with a
    // status field is not a work board, and a read model exists to be compared.
    if (fields.length > 0) {
      entities.push({ id, name: entityNameFromId(id), label, fields: readableLabels(fields, chineseDocument),
        ...(kinds.get(id) ? { prdKind: kinds.get(id) } : {}) });
    }
  }
  return entities;
}

// A schema name where a field label belongs.
//
// This document writes its own tables in Chinese and then leaves the columns every
// generated schema carries in ascii — `status` on **37 of its 38 entities**, plus a handful
// on the audit entity. The label is what a column heading and a form label print, so a
// zh-CN console shipped a 状态 column headed `status`, on nearly every page.
//
// Deliberately tiny, and keyed on the name being *exactly* one of these: this is the
// vocabulary a schema generator emits, not a translation table. A field the document
// actually named — `AgentID`, `schema` — is not in here and keeps the word the author
// wrote, because renaming that is guessing at their domain.
//
// Only when the label is ascii to begin with. A table that already says 状态 is left alone.
const SCHEMA_FIELD_LABELS = {
  status: '状态', result: '结果', reason: '原因', remark: '备注', note: '备注',
  name: '名称', title: '标题', code: '编号', type: '类型', category: '分类',
  amount: '金额', price: '价格', quantity: '数量', total: '合计',
  phone: '电话', email: '邮箱', address: '地址',
  actionType: '动作类型', occurredAt: '发生时间',
  createdAt: '创建时间', updatedAt: '更新时间', createdBy: '创建人', updatedBy: '更新人',
};

// Applied only inside a Chinese request. That is what makes an ascii label here a schema
// name rather than the document's own language: an English PRD's `status` column is simply
// its word for it, and translating that would do to an English product exactly what this
// exists to undo for a Chinese one.
function readableLabels(fields, chineseDocument) {
  if (!chineseDocument) return fields;
  return fields.map(field => {
    const raw = String(field.label ?? '').trim();
    if (!raw || /[\u4e00-\u9fff]/u.test(raw)) return field;
    const readable = SCHEMA_FIELD_LABELS[raw];
    return readable ? { ...field, label: readable } : field;
  });
}

/** §9's state machines, keyed by the `entity-x` they belong to. */
export function prdStateMachines(text) {
  const lines = String(text ?? '').split('\n');
  const machines = new Map();
  let current = null;
  for (const line of lines) {
    const heading = STATE_HEADING.exec(line.trim());
    if (heading) {
      current = { states: [], transitions: [] };
      machines.set(heading[1], current);
      continue;
    }
    if (/^#{1,6}\s/u.test(line)) { current = null; continue; }
    if (!current) continue;
    // 「终态：completed；cancelled」. Read rather than inferred from the graph: this
    // document's own chain runs draft → confirmed → seated → completed → cancelled, so
    // `completed` *has* an outgoing edge and a reading that called a state terminal when
    // nothing leaves it would have answered 「历史」 with cancelled alone — one state out of
    // the two the document names. The line is one regex and it is already written down.
    const terminal = /^-\s*终态[:：]\s*(.+)$/u.exec(line.trim());
    if (terminal) {
      current.terminal = terminal[1].split(/[；;，,、]/u).map(state => state.trim().replace(/`/g, '')).filter(Boolean);
      continue;
    }
    const all = /^-\s*全部状态[:：]\s*(.+)$/u.exec(line.trim());
    if (all) {
      current.states = all[1].split(/[；;，,、]/u).map(state => state.trim().replace(/`/g, '')).filter(Boolean);
      continue;
    }
    if (!line.trim().startsWith('|')) continue;
    const transition = TRANSITION.exec(line);
    if (!transition) continue;
    const from = transition[1].trim();
    const to = transition[2].trim();
    // No `label`. The transition table states `pending → paid` and, in the column that
    // could have carried a verb, 「authorized domain action」 — so this document names no
    // copy for the command, and writing `label: to` was not carrying a fact, it was
    // manufacturing one.
    //
    // The cost was not the button text: forge falls back to the state id either way, so
    // it reads `paid` in both versions. The cost was the *marking*. `open-shell.mjs` sets
    // `labelIsStateId: true` only when a transition arrives with no label, and that flag
    // is the one thing that tells a brief, a gate or an author "this control is showing a
    // machine identifier, write the copy". Supplying a label unconditionally meant the
    // flag could never be set for anything compiled from a PRD — the whole derive path
    // silently opted itself out of the mechanism built for exactly its situation.
    // Reported on a delivered banquet console as 「按钮只显示下一个状态代码，不如"确认收款"
    // "办理退款""作废收据"清晰」, with nothing anywhere having said so first.
    if (from && to) current.transitions.push({ from, to });
  }
  for (const machine of machines.values()) {
    // The transition table is the authority on which states exist: a `全部状态` line that
    // lists a state nothing reaches is still a state, and a transition through one the
    // line forgot would otherwise fail `extend`'s own "transitions through X, not one of
    // its options".
    const states = new Set(machine.states);
    for (const { from, to } of machine.transitions) { states.add(from); states.add(to); }
    machine.states = [...states];
  }
  return machines;
}

/**
 * §4's personas, and what §5 says each of them touches.
 *
 * The grant is per requirement: a requirement names the personas that carry it out and the
 * entities it reads and writes, so the pair is the permission. A role that appears in no
 * requirement gets nothing rather than everything — an empty grant map is what `derive`
 * reads as unrestricted, which is the opposite of what an absent role means.
 */
// §4's 数据范围 cell, for the one thing it decides here: whether the tenant stamp scopes
// this persona at all. 「全组织配置范围」, 「跨门店」, 「所有租户」 name the whole tree; 「所辖门店
// 范围」, 「只读审计范围」, 「全部数据」 (which, on a per-hotel console, means the hotel) do not.
// Narrow on purpose — a persona the document does not put over the whole organisation stays
// scoped, which is the safe direction for a permission.
const GLOBAL_SCOPE = /全组织|全平台|全集团|跨(?:组织|门店|租户|品牌|区域)|(?:所有|全部)(?:组织|门店|租户|品牌)/u;

export function prdRoles(text, entityIds) {
  const roles = new Map();
  let scopeAt = -1;
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map(cell => cell.trim());
    const headerScope = cells.findIndex(cell => /^(数据范围|data scope)$/iu.test(cell));
    if (headerScope >= 0) { scopeAt = headerScope; continue; }
    const row = PERSONA_ROW.exec(line);
    if (!row) continue;
    const id = row[1];
    if (!roles.has(id)) {
      roles.set(id, {
        label: row[2].replace(/`/g, '').trim(),
        entities: new Set(),
        readOnly: new Set(),
        globalScope: scopeAt >= 0 && GLOBAL_SCOPE.test(cells[scopeAt] ?? ''),
      });
    }
  }
  const blocks = String(text ?? '').split(/^#{2,6}\s+/mu);
  for (const block of blocks) {
    const personas = /^-\s*Persona[:：]\s*(.+)$/mu.exec(block)?.[1] ?? '';
    const referenced = /^-\s*引用[:：]\s*(.+)$/mu.exec(block)?.[1] ?? '';
    if (!personas || !referenced) continue;
    // Every module's `引用` line ends in the same infrastructure suffix —
    // `entity-audit-event；entity-tenant；rule-…；route-…` — on 118 of 118 modules in the
    // measured PRD, while no other entity appears in more than four. Those two are how the
    // product is *governed* (tenant isolation, the audit trail), not what the route is
    // about, and granting them off a reference the whole document repeats is what gave
    // 经营分析员 delete on 审计事件 and 租户: a review scored it 「角色权限不是最小权限」.
    // The split is positional rather than by name, because two modules (参数设置, 首页) do
    // put `entity-tenant` in the business slot ahead of the suffix and genuinely maintain
    // it — a name-keyed rule would strip 酒店管理员's own reason to exist.
    const suffixAt = referenced.indexOf('entity-audit-event');
    const slice = at => [...String(at).matchAll(/entity-[a-z0-9-]+/gu)].map(match => match[0])
      .filter(entity => entityIds.has(entity));
    const ids = slice(suffixAt >= 0 ? referenced.slice(0, suffixAt) : referenced);
    const infra = suffixAt >= 0 ? slice(referenced.slice(suffixAt)) : [];
    if (ids.length === 0 && infra.length === 0) continue;
    for (const persona of personas.split(/[，,、；;]/u)) {
      const id = persona.trim().replace(/`/g, '').replace(/^persona-/u, '');
      const role = roles.get(id);
      if (!role) continue;
      for (const entity of ids) role.entities.add(entity);
      for (const entity of infra) role.readOnly.add(entity);
    }
  }
  return roles;
}

// §6's route table and §5's module blocks, joined — the request's own page tree.
//
// This is the half that used to be left to `derive`'s synthesis, and the cost of leaving
// it there was measured on a delivered console. `derive` synthesizes one list View per
// entity when a payload declares none: correct, and blind to everything §6 states. A
// review of that console scored 路由与模块边界 5 of 15 and 数据模型字段覆盖 5 of 20, and
// both citations were the same two pages — `/report-reserve` where the request says
// `/report/reserve`, and a report page whose column set was empty because nothing carried
// one. Neither is a rendering defect. Both are the request arriving with a page tree and
// the payload throwing it away.
//
// Three things are read, and each one answers a dimension that was scored:
//
//   §6  | `/report/reserve` | 提供X的… | states | viewports | 查询；生成报表；进入X |
//         the URL verbatim, which `view.route` now carries all the way to `<Route path=>`
//   §5  系统必须在 route-094dfc0c 提供独立的“宴会预订明细”业务页面
//       - Persona：persona-analyst；persona-sales-manager；persona-hotel-admin
//       - 输入/输出：… 输出：接单人, 交定金日期, 客户姓名, …
//       - 引用：entity-banquet-order；entity-audit-event；entity-tenant
//         who may open it, which fields it shows, and which entity it is about
//
// The two are joined on the page's title, because that is the only key they share: §6
// writes it inside 进入X in the operations column, §5 inside the quotes of its opening
// sentence. Measured on the 59-module 宴请酒店 PRD: 59 routes, 56 module blocks, **56
// joined**, all 56 binding to an entity §7 declares, and 445 of 548 declared output labels
// resolving to a field that entity actually has. The three that do not join are the ones
// §6 describes in prose instead of the 提供X的… form — two full-screen workstations and a
// four-dialog integration hub — and they are reported, not guessed at.
//
// What a route contributes and what it does not:
//
//   - `route`  the path verbatim. `viewRoutePaths` in forge refuses what it cannot answer
//              at and says why, so a bad one costs the URL and never the page.
//   - `columns` only the outputs the bound entity declares, and only those a record will
//              actually carry a value for. Two filters, because two gates:
//              a column naming a field the entity does not have fails the browser pass's
//              projection as loudly as a missing one, and a column *no record fills*
//              renders a heading and a dash on every row — which forge's fixtures gate
//              reports as a defect and a reader reads as data that failed to load.
//              The second filter is not a guess. `valueForField` says in so many words
//              that it withholds a value for a field whose label matches no vocabulary
//              key unless the field is required, so `vocabularyPattern` — the seeder's own
//              index — answers it directly. Measured on this PRD, over the seeded plan:
//              the 56 pages' raw output lists come to 476 columns of which **223 are
//              empty**; keeping only options / relations / required / non-text types /
//              a vocabulary match / the entity's identity leaves **254 columns, 253 of
//              them filled, one empty, and nothing dropped that had a value**. For scale,
//              letting `derive` synthesize instead gives 220 columns with 65 empty.
//   - `roles`  on the navigation entry, from Persona, **widened by the grants**. Not on the
//              View: what a role may do is its entity grant, which `prdRoles` reads from
//              the same §5 line.
//
//              The same line, and they drifted anyway, because the two aggregate at
//              different levels: a grant is per *entity* and accumulates across every
//              module that names the persona, while the navigation scope is per *module*
//              and does not. So a persona §5 routes to 23 of 59 modules ends up holding
//              `read` on nearly every entity — and gated out of the other 36 pages.
//              Measured on the 宴请酒店 PRD, in the delivered product: the default role
//              reached **23 of 62** destinations, and 39 of the 39 it could not reach were
//              pages it held `read` on. `viewReachableBy` asks the entry's `roles` before
//              it asks any grant, so the narrower statement won every time.
//
//              The first repair was to widen the list — §5's personas plus every role the
//              payload grants `read` on that page's entity. It closed the drift and left
//              the list saying exactly what the grants already said: measured per role on
//              this PRD, entries reachable with the list against entries reachable from
//              the grants alone came to 30/30, 25/25, 25/25, 12/12, 25/25, 13/13, 17/17,
//              15/15. Eight roles, no difference.
//
//              So no list is emitted at all. A widened list is not merely redundant, it
//              is redundant *now* and stale later: `derive` runs after this compiler and
//              widens a role's grants again, and these lists would stay pinned to the
//              grants as they were here. Replaying that on this PRD — give the default
//              role `read` on every entity, the way `derive` does — the widened lists
//              still hold it to 30 of 60 destinations; without them it reaches all 60. It
//              is also strictly narrower for a role holding `access: '*'`, which
//              `viewReachableBy` admits everywhere and no reader list contains.
//
//              §5's routing is not lost: it is why the entry exists, and `report.gated`
//              counts the modules it scoped.
//   - actions   nothing. The operations column says 查询, 生成报表, 进入X — a vocabulary
//              with no overlap with `['create','update','delete']`, and inventing a mapping
//              would put buttons on a page over a verb the request never granted. `derive`
//              synthesizes from the grants, which is the honest source.
//
// Every entity §7 declares that no module page covers still gets a plain list View, so
// declaring views here cannot take a surface away: `derive` only synthesizes when a payload
// declares none, and a payload that declares 56 of 59 would silently drop the rest.

const ROUTE_ROW = /^\|\s*`(\/[^`]*)`\s*\|/u;
// `进入宴会预订明细` and `进入首页，区域ID为Z42` — the title ends where the sentence turns
// into a note about it.
const ENTER_OPERATION = /^进入([^，,。：:（(]+)/u;
const PURPOSE_TITLE = /^提供(.+?)的[^的]*$/u;
const MODULE_HEADING = /系统必须在\s+(route-[a-z0-9-]+)\s+提供独立的[“"]([^”"]+)[”"]业务页面/u;
// The same block, written the way this document writes the pages it cares most about.
//
// `MODULE_HEADING` reads the title out of the heading sentence, and three of the 59
// modules in the measured hotel PRD do not use that sentence — 「系统必须提供独立智能订餐台，
// 并同时保留…七类业务责任」, 「系统必须在预订管理 > 厂商对接设置保留四张入口卡片及四个独立
// 弹窗」, 「系统必须提供独立宴会预订台…」. They are phrased differently *because* they are the
// three the document singles out: 「智能订餐台、宴会预订台和厂商对接设置必须按本PRD的区域场景、
// 弹窗状态、字段、行级动作和目的地验收，禁止用通用列表、静态卡片或toast替代」.
//
// So the compiler dropped exactly the three pages the request underlines, and it dropped
// them silently: no module carried the title `进入智能订餐台` resolves to, the route joined
// to nothing, and no View was emitted. An acceptance review of the delivered product led
// with it — 「P0：三个关键页面缺失，直接访问均显示应用内 404」 — and scored 功能覆盖 18/35.
//
// A block states a page when its own 稳定身份 line names a `web-route:`; that is the
// document saying "this requirement is a surface" rather than a heading sentence saying it
// in one particular wording. Measured on that PRD: 56 blocks match the heading and all 56
// also carry a `web-route:`, 3 carry the `web-route:` alone, and those 3 are the three
// missing pages. No block carries a `web-route:` that is not a page — the OPERABILITY
// requirement that shares each module's 所属能力 is stamped `ai-draft:` instead.
const MODULE_ROUTE_IDENTITY = /^-\s*稳定身份[:：].*?web-route:\s*`?(route-[a-z0-9-]+)`?/mu;
// §3's capability table: `| \`module-x\` · 智能订餐台 | …`. The title `MODULE_HEADING`
// would have quoted, stated once for every module in the document, and the only place a
// block with no heading title can get its own name from.
const CAPABILITY_ROW = /^\|\s*`(module-[a-z0-9-]+)`\s*·\s*([^|]+?)\s*\|/gmu;

export function prdCapabilityTitles(text) {
  const titles = new Map();
  for (const row of String(text ?? '').matchAll(CAPABILITY_ROW)) {
    if (!titles.has(row[1])) titles.set(row[1], row[2].trim());
  }
  return titles;
}
// Present in every module's `引用` line and never a page of its own: the audit trail and
// the tenant are how the whole product is governed, not what any one route is about.
const INFRASTRUCTURE_ENTITY = /^entity-(audit-event|tenant)$/u;

// The one sentence in this document that says a page is *composed*, and the one nothing
// here had ever read. 116 of 118 modules state themselves with the same template —
// 「提供独立的“X”业务页面，覆盖其字段、动作、权限、异常和持久化边界」 — which is a CRUD page
// and is what this compiler is good at. Two do not:
//
//   系统必须提供独立智能订餐台，并同时保留日期/餐段条、订单来源切换、未处理队列、桌台状态板、
//   运营汇总、订单搜索和创建订单表单七类业务责任。
//
// Compiled off the field table alone, that module is `ReservationOrder` + one view type,
// and it shipped as a plain CalendarView — which an acceptance review scored as its first
// P0: 「/catering 与 /feast 都被实现为普通 Calendar，缺少订单来源、未处理队列、…」. The
// regions were declared in prose the whole time; the compiler read every line of the block
// around this sentence and never this sentence.
//
// `dashboard-view.tsx` has drawn `view.regions` since it was written and the contract has
// carried the key — this is the producer that was missing, not the surface.
const COMPOSED_REGIONS = /(?:并)?同时保留(.+?)(?:[一二三四五六七八九十]+类业务责任|区域)?[。.]/u;

// §6 states the third composed page, and states it in the route table rather than in a
// requirement sentence: 「根页面保留四张入口卡片，并以四个独立弹窗状态维护POS、开放平台/会员、
// 桌台映射和餐段映射」. A review read the shipped page as its second P0 — 「/reservation/vendor
// 当前是 IntegrationConnection 的通用 KanbanBoard，没有POS、会员/开放平台、桌台映射、餐段映射
// 四个独立流程」.
//
// Gated on the *count* — 「四张…卡片」, 「四个…弹窗」 — because the enumeration verb alone is
// not a signal: 35 routes in this table say 「维护」 and 116 of the 118 say it inside the same
// template, 「提供X的查询、维护、状态和异常处理」. Exactly one route states a count, and it is
// this one.
const COUNTED_SURFACES = /[一二三四五六七八九十\d]+\s*(?:张|个)[^，,。;；]{0,8}(?:卡片|弹窗|入口|区域|面板)/u;
const MAINTAINED_LIST = /维护(.+?)[。.]/u;

function prdCountedRegions(purpose) {
  const text = String(purpose ?? '');
  if (!COUNTED_SURFACES.test(text)) return [];
  const stated = MAINTAINED_LIST.exec(text)?.[1];
  if (!stated) return [];
  return stated
    .split(/[、,，]|和(?=[^和]*$)/u)
    .map(value => value.trim().replace(/`/gu, ''))
    .filter(value => value.length >= 2 && value.length <= 20);
}

// Which records a named region reads, when its own name says so and the document has
// already declared the lifecycle that answers it.
//
// 「未处理队列」 and 「订单搜索」 are both readings of one entity, and until now a page
// could hold only one card per entity — so the queue the request names outright was
// dropped as a duplicate of the list beside it. What makes the queue expressible and the
// search not is that a queue is a *state* slice: §9 declares 全部状态 and the transition
// table says which of them nothing leaves, so 「还没走完的那些」 is arithmetic over the
// document rather than a guess at what a title means. A search box is a control, and no
// filter expresses it.
//
// Deliberately two families and no more. Every other region title on this PRD — 运营汇总,
// 订单来源切换, 桌台状态板 — names a reading this cannot compute, and inventing a filter
// for those would ship a card that silently shows the wrong records, which is worse than
// the card it replaces. Matched on a contiguous fragment, the same rule
// `entityForRegion` uses, because a token list is what bound 「业务快捷入口」 to 员工.
const QUEUE_REGION = /队列|待办|待处理|未处理|待跟进|待确认|backlog|queue|inbox/u;
const ARCHIVE_REGION = /历史|归档|已完成|已结束|已办结|archive|history|completed/u;

export function regionStates(title, machine) {
  const states = (machine?.states ?? []).filter(state => typeof state === 'string' && state !== '');
  if (states.length < 2) return null;
  // A state nothing leaves is where a record stops. The 终态 line says the same thing in
  // prose; the transition table is the half already parsed, and the two agree on this
  // document (completed, cancelled).
  const declared = (machine?.terminal ?? []).filter(state => states.includes(state));
  const leaves = new Set((machine?.transitions ?? []).map(transition => transition?.from));
  const terminal = declared.length > 0 ? declared : states.filter(state => !leaves.has(state));
  if (terminal.length === 0 || terminal.length === states.length) return null;
  const text = String(title ?? '');
  if (QUEUE_REGION.test(text)) return states.filter(state => !terminal.includes(state));
  if (ARCHIVE_REGION.test(text)) return terminal;
  return null;
}

function prdComposedRegions(block) {
  const stated = COMPOSED_REGIONS.exec(String(block ?? ''))?.[1];
  if (!stated) return [];
  return stated
    .split(/[、,，]|和(?=[^和]*$)/u)
    .map(value => value.trim().replace(/`/gu, ''))
    .filter(value => value.length >= 2 && value.length <= 20);
}

// Which entity a named region reads. Matched on the longest shared *contiguous* run
// against each entity's own §7 label rather than on a word list: 「桌台状态板」 and 「桌台与
// 区域」 share 桌台, 「销售机会/日报」 and 「宴会销售机会」 share 销售机会. A region naming
// nothing the domain declares — 月历, 运营汇总 — falls to the module's own subject, which
// is the honest answer for a region that is a reading of the page's main record.
function entityForRegion(regionTitle, entities, fallback) {
  // Prefixes and suffixes of the label only, never a run out of its middle. A Chinese
  // entity label is 定语 + 中心词, so both ends carry identity and the middle carries
  // qualifiers: 「桌台与区域」 is reached by its head 桌台, 「宴会销售机会」 by its tail
  // 销售机会. Matching the middle as well is what bound 「业务快捷入口」 to 员工与业务角色
  // and 「选中日期厅位明细」 to 短信用量 — on the qualifier 业务 and on a fragment of a word.
  // Two characters is the floor either way; a one-character overlap is a coincidence.
  // The module's own subject wins whenever the region names it at all, before any other
  // entity is considered. 「订单搜索」 on 智能订餐台 is a reading of *this page's* orders;
  // ranking by match length instead handed it to 订单与菜品分析视图, whose label merely
  // starts with 订单 — a read model standing in for the record the page exists to take.
  // A region only leaves the subject when it names something the subject cannot answer:
  // 桌台状态板, 日期/餐段条.
  const subject = String(fallback?.label ?? '');
  for (let size = subject.length; size >= 2; size -= 1) {
    for (let start = 0; start + size <= subject.length; start += 1) {
      if (regionTitle.includes(subject.slice(start, start + size))) return fallback;
    }
  }
  let best = null;
  let bestRun = 0;
  for (const entity of entities) {
    const label = String(entity.label ?? '');
    // Asymmetric floors, calibrated on this document's own 14 declared regions. A short
    // *tail* in Chinese is usually the generic 中心词 a whole family of labels shares —
    // 明细, 记录, 设置 — and 「选中日期厅位明细」 bound to 短信发送明细 on exactly that,
    // putting SMS rows under a banquet-hall heading. A short *head* is the subject itself
    // (桌台与区域 → 桌台), so two is enough there. The whole label always counts.
    const affixes = [label];
    for (let size = label.length - 1; size >= 2; size -= 1) {
      affixes.push(label.slice(0, size));
      if (size >= 3) affixes.push(label.slice(label.length - size));
    }
    for (const run of affixes) {
      if (run.length > bestRun && regionTitle.includes(run)) { best = entity; bestRun = run.length; }
    }
  }
  return bestRun >= 2 ? best : fallback;
}

// The navigation tree the request states, as `分组 > 页面` pairs on one line.
//
// A shell with a flat column of thirty destinations is what
// `assets/manus-web-dev/scripts/navigation-shape.mjs` names as owing its reader three
// things past twelve: a search box, a coverage count, and *groups*. `sidebar-nav.tsx`
// shipped the first two and said in a comment why not the third — `NavigationContract`
// is `{view, label, roles}`, so a generated app carries no notion of which capability a
// destination belongs to, and clustering entity names into groups would be a guess
// presented as structure.
//
// It is not a guess here. This document writes the tree out: 「宴会管理 > 宴会订单管理；
// 报表中心 > 宴会预订明细；订单管理 > 预留单；…」 — 56 `分组 > 页面` pairs over 11
// groups, matching 55 of the 60 navigation entries this compiler emits. The five it does
// not match are 首页 and four pages no §5 module covers, which have no group because the
// request gave them none.
//
// Read as a whole line rather than per module, because that is where the document puts
// it: one 导航 line listing every destination, not a 分组 field on each block. Entries
// without a `>` are the group headings themselves repeated, and are skipped — a heading
// is not a page.
const NAVIGATION_LINE = /^-\s*导航[:：]\s*(.+)$/mu;

// The two other places a PRD states the same tree, read when there is no 导航 line.
//
// Measured on a 703-page replication PRD (`vata-prd/v1.1`, restaurant-chain merchant
// centre): no 导航 line at all, so every one of its 703 destinations shipped in one flat
// rail — the screenshot the user sent back was the rail, scrolled to `共 703 个页面`. The
// tree was in §3 the whole time, in two kinds of row of the one capability table:
//
//   | `CAP-SUPPLY` · 供应链运营            | … | persona-supply-chain，persona-store-operator | … |
//   | `module-supply-0ed434831664` · 门店订货叶子能力 | … | persona-supply-chain，persona-store-operator | … |
//
// A module row belongs to a capability row by the family word its id carries — `supply`
// is `CAP-SUPPLY` — and, where the family is named differently from the capability
// (`module-basic-*` under `CAP-GOV`, `module-download-*` under `CAP-REPORT`), by the
// persona set the two rows share, provided exactly one capability shares it. A module that
// matches neither way stays ungrouped; guessing a parent is the thing `sidebar-nav.tsx`
// refused to do, and this compiler agrees.
//
// The hotel PRD this compiler was measured on writes the parent in the module row's own
// 说明 cell instead — 「宴会管理下的独立叶子能力」, 59 of 59 rows — which is the third source.
const CAPABILITY_HEADING_ROW = /^\|\s*`(CAP-[A-Z0-9_-]+)`\s*·\s*([^|]+?)\s*\|([^\n]*)$/gmu;
const MODULE_ROW = /^\|\s*`(module-[a-z0-9-]+)`\s*·\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|/gmu;
const PARENT_IN_DESCRIPTION = /^([^，,。；;]{1,24}?)下的独立叶子能力/u;

function personaSet(cell) {
  return new Set(String(cell ?? '')
    .split(/[；;，,、\s]+/u)
    .map(value => value.trim().replace(/`/gu, ''))
    .filter(value => /^persona-/u.test(value)));
}

function sameSet(a, b) {
  return a.size === b.size && a.size > 0 && [...a].every(value => b.has(value));
}

/**
 * `{ groupOfModule, groupOfTitle, source }` — the parent §3 states for each module id and
 * for each module title, and which of the three statements it came from.
 */
export function prdCapabilityGroups(text) {
  const source = String(text ?? '');
  const groupOfModule = new Map();
  const groupOfTitle = new Map();
  const capabilities = [];
  for (const row of source.matchAll(CAPABILITY_HEADING_ROW)) {
    const cells = row[3].split('|').map(cell => cell.trim());
    capabilities.push({
      id: row[1],
      family: row[1].replace(/^CAP-/u, '').toLowerCase().replace(/[^a-z0-9]/gu, ''),
      label: row[2].trim(),
      personas: personaSet(cells[1]),
    });
  }
  const byFamily = new Map(capabilities.map(capability => [capability.family, capability]));
  const sources = new Set();
  for (const row of source.matchAll(MODULE_ROW)) {
    const [, id, title, description, personaCell] = row;
    let group = null;
    let via = null;
    const stated = PARENT_IN_DESCRIPTION.exec(description.trim())?.[1]?.trim();
    if (stated) { group = stated; via = 'description'; }
    if (!group) {
      const family = /^module-([a-z0-9]+?)(?:-|$)/u.exec(id)?.[1] ?? '';
      const capability = byFamily.get(family);
      if (capability) { group = capability.label; via = 'family'; }
    }
    if (!group) {
      const personas = personaSet(personaCell);
      const sharing = capabilities.filter(capability => sameSet(capability.personas, personas));
      if (sharing.length === 1) { group = sharing[0].label; via = 'personas'; }
    }
    if (!group) continue;
    sources.add(via);
    if (!groupOfModule.has(id)) groupOfModule.set(id, group);
    if (!groupOfTitle.has(title.trim())) groupOfTitle.set(title.trim(), group);
  }
  const ORDER = ['description', 'family', 'personas'];
  return {
    groupOfModule, groupOfTitle, capabilities: capabilities.length,
    sources: ORDER.filter(via => sources.has(via)),
  };
}

export function prdNavigationGroups(text) {
  const line = NAVIGATION_LINE.exec(String(text ?? ''))?.[1];
  const groups = new Map();
  if (line) {
    for (const item of line.split(/[；;]/u)) {
      const parts = item.split('>').map(part => part.trim()).filter(Boolean);
      if (parts.length < 2) continue;
      // Deepest label is the page, everything above it is its path; the first segment is
      // the group a sidebar draws. A repeated page keeps the first group named for it.
      const page = parts[parts.length - 1];
      if (!groups.has(page)) groups.set(page, parts[0]);
    }
  }
  // §3's statement fills in behind the 导航 line, never over it: a page the line placed
  // keeps that placement, a page it never mentioned takes the capability it sits under.
  for (const [title, group] of prdCapabilityGroups(text).groupOfTitle) {
    if (!groups.has(title)) groups.set(title, group);
  }
  return groups;
}

/** §6's route rows: the path the request states, the page it names, and its operations. */
export function prdRoutes(text) {
  const routes = [];
  const seen = new Set();
  for (const line of String(text ?? '').split('\n')) {
    if (!ROUTE_ROW.test(line.trim())) continue;
    const cells = line.split('|').slice(1, -1).map(cell => cell.trim().replace(/`/gu, ''));
    const path = cells[0];
    // §6 states one table per surface and a product may have several; the same route in
    // two of them is one page, and the first statement of it is the one to read.
    if (seen.has(path)) continue;
    seen.add(path);
    const operations = String(cells[4] ?? '').split(/[；;]/u).map(value => value.trim()).filter(Boolean);
    const title = operations.map(operation => ENTER_OPERATION.exec(operation)?.[1]?.trim()).find(Boolean)
      ?? PURPOSE_TITLE.exec(String(cells[1] ?? ''))?.[1]?.trim()
      ?? null;
    routes.push({ path, title, purpose: String(cells[1] ?? ''), operations });
  }
  return routes;
}

// §6 written as one table per workstation: `### 营业交易运营工作台 · \`surface-cap-business\``,
// a `- 角色：` line, then the route rows. The heading is the group the rail draws when §3
// has no row for the module, and the 角色 line is who §6 says opens every route under it.
const SURFACE_HEADING = /^#{1,6}\s+(.+?)\s*·\s*`surface-([a-z0-9-]+)`\s*$/u;
const SURFACE_ROLES = /^-\s*角色[:：]\s*(.+)$/u;

/** `path -> { id, label, personas }` for every §6 route row that sits under a surface heading. */
export function prdSurfaceSections(text) {
  const byPath = new Map();
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    const heading = SURFACE_HEADING.exec(line.trim());
    if (heading) {
      current = { id: heading[2], label: heading[1].replace(/`/gu, '').replace(/工作台$/u, '').trim(), personas: [] };
      continue;
    }
    if (/^#{1,6}\s/u.test(line)) { current = null; continue; }
    if (!current) continue;
    const roles = SURFACE_ROLES.exec(line.trim());
    if (roles) {
      current.personas = roles[1].split(/[；;，,、]/u)
        .map(value => value.trim().replace(/`/gu, '').replace(/^persona-/u, '')).filter(Boolean);
      continue;
    }
    if (!ROUTE_ROW.test(line.trim())) continue;
    const path = line.split('|').slice(1, -1)[0].trim().replace(/`/gu, '');
    if (!byPath.has(path)) byPath.set(path, current);
  }
  return byPath;
}

// §17's acceptance cases, one per leaf page:
//
//   ### accept-repl-module-basic-12ca3f58dc67-8c0beb97 · 员工账号叶子页面可独立实现与验收
//   - 类型：happy-path
//   - Given：使用有权访问目标组织的角色登录，进入路由 RT-MOD-12CA3F58DC67
//   - Then：页面展示字段合同（员工姓名, 手机号, …）；提供操作合同（新增员工账号, 导入账号, …）；…
//
// The field contract is this page's column set — the only place the replication PRD
// states one, since its §5 blocks carry no 输出 line — and the operation contract is what
// a reviewer opens the page to press. Keyed by the module slug the case id carries
// (`basic-12ca3f58dc67`), which is also the last segment of the §6 route.
const ACCEPT_HEADING = /^#{1,6}\s+`?(accept-[a-z0-9-]+)`?\s*·\s*(.+?)\s*$/u;
const ACCEPT_SLUG = /^accept-(?:repl-)?(?:module-)?(.+?)-[0-9a-f]{6,}$/u;
const FIELD_CONTRACT = /字段合同[（(](.+?)[)）]/u;
const OPERATION_CONTRACT = /操作合同[（(](.+?)[)）]/u;
const LEAF_TITLE_CHROME = /(叶子能力|叶子页面.*|可独立实现与验收.*)$/u;

export function leafTitle(title) {
  const text = String(title ?? '').replace(/`/gu, '').replace(LEAF_TITLE_CHROME, '').trim();
  return text || null;
}

/** `slug -> { id, title, type, fields, operations }` for every §17 case that states a contract. */
export function prdAcceptanceContracts(text) {
  const bySlug = new Map();
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    const heading = ACCEPT_HEADING.exec(line.trim());
    if (heading) {
      const slug = ACCEPT_SLUG.exec(heading[1])?.[1] ?? null;
      current = { id: heading[1], slug, title: heading[2].trim(), type: null, fields: [], operations: [] };
      if (slug && !bySlug.has(slug)) bySlug.set(slug, current);
      continue;
    }
    if (/^#{1,6}\s/u.test(line)) { current = null; continue; }
    if (!current) continue;
    const type = /^-\s*类型[:：]\s*(.+)$/u.exec(line.trim());
    if (type) { current.type = type[1].trim(); continue; }
    const then = /^-\s*Then[:：]\s*(.+)$/u.exec(line.trim());
    if (!then) continue;
    const split = cell => String(cell ?? '').split(/[,，、]/u).map(value => value.trim()).filter(Boolean);
    current.fields = split(FIELD_CONTRACT.exec(then[1])?.[1]);
    current.operations = split(OPERATION_CONTRACT.exec(then[1])?.[1]);
  }
  return bySlug;
}

// The verbs a generated page already offers, in the words §6's operations column and
// §17's operation contracts use for them. Everything else the document names —「下发」,
// 「批量审核」, 「同步平台商品」, 「重置账号&密码」 — is a domain command no generic surface
// carries, and the honest thing to do with it is count it, name it, and hand the list to
// the handover as a gap, rather than draw a button over a verb nothing implements.
// Measured on the replication PRD: 1,345 operation requirements, 65% generic, 14% a
// lifecycle move, 21% domain verbs the delivered product lacked — and the review scored
// 操作合同 0.6 while the handover had never listed them.
const GENERIC_OPERATION = /^(查询|搜索|检索|重置|导出|批量导出|导入|批量导入|新增|新建|添加|创建|编辑|修改|删除|批量删除|保存|取消|查看|详情|更多|批量操作|分页|筛选|高级筛选|查看修改日志|查看历史数据|查看操作日志|查看日志|说明)$/u;
const LIFECYCLE_OPERATION = /^(启用|停用|禁用|归档|发布|生效|作废|启用关闭|开启关闭|启用\/停用|开启\/关闭)$/u;

export function operationKind(operation) {
  const verb = String(operation ?? '').trim();
  if (!verb) return null;
  if (GENERIC_OPERATION.test(verb)) return 'generic';
  if (LIFECYCLE_OPERATION.test(verb) || [...STATE_VERBS.values()].includes(verb)) return 'lifecycle';
  return 'domain';
}

/** §5's module requirement blocks: who opens the page, what it shows, what it is about. */
export function prdModules(text) {
  const modules = [];
  const capabilityTitles = prdCapabilityTitles(text);
  for (const block of String(text ?? '').split(/^#{2,6}\s+/mu)) {
    const heading = MODULE_HEADING.exec(block);
    const capability = /^-\s*所属能力[:：]\s*`?(module-[a-z0-9-]+)`?/mu.exec(block)?.[1] ?? null;
    // See `MODULE_ROUTE_IDENTITY`. The heading is the fast path and answers 56 of 59; a
    // block that states a `web-route:` and takes its name from §3's capability table is
    // the same page written in another sentence, and dropping it 404s the route §6
    // declares for it.
    const routeIdentity = heading ? null : MODULE_ROUTE_IDENTITY.exec(block);
    const title = heading ? heading[2].trim() : (capability ? capabilityTitles.get(capability) : null);
    if (!heading && !(routeIdentity && title)) continue;
    const personas = (/^-\s*Persona[:：]\s*(.+)$/mu.exec(block)?.[1] ?? '')
      .split(/[；;，,、]/u)
      .map(value => value.trim().replace(/`/gu, '').replace(/^persona-/u, ''))
      .filter(Boolean);
    const entities = [...String(/^-\s*引用[:：]\s*(.+)$/mu.exec(block)?.[1] ?? '')
      .matchAll(/entity-[a-z0-9-]+/gu)].map(match => match[0]);
    // `输入：筛选条件、表单字段或动作参数；输出：开始日期, 结束日期, …` — the inputs are the
    // same sentence on every module and say nothing; the outputs are this page's field set.
    const outputs = (/^-\s*输入\/输出[:：][^\n]*?输出[:：]\s*(.+)$/mu.exec(block)?.[1] ?? '')
      .split(/[,，、；;]/u)
      .map(value => value.trim().replace(/`/gu, ''))
      .filter(Boolean);
    modules.push({
      route: heading ? heading[1] : routeIdentity[1],
      title,
      capability,
      personas,
      entities,
      outputs,
      regions: prdComposedRegions(block),
    });
  }
  return modules;
}

// A field the seeded records will carry a value for.
//
// The rule is `valueForField`'s, read from the generator rather than restated: a closed
// option set cycles, a relation draws from a pool, a non-text type has a formula, a
// required field falls through to an explicit unresolved marker, the identity is filled by
// `identityValue` — and an optional text field whose label matches no vocabulary key gets
// nothing, on purpose, because there is no sentence a deterministic generator can write
// that is true of the record.
const OPEN_TEXT = new Set(['text', 'longText', 'longtext', 'richtext', 'textarea', 'markdown']);

// How many columns a View may declare, and why there are two numbers.
//
// `LIST_FIELDS_REQUEST_CAP` is not a matter of taste. `manus-domain/router.ts` validates
// the list query as `fields: z.array(z.string().min(1)).max(16)`, so a seventeenth column
// is a **400 Bad Request** and the page renders nothing at all — no rows, no columns, and
// no create control, because none of it has data behind it. One View did exactly that on a
// real run and browser QA reported it as 38 separate `did not bind declared field` findings
// plus a missing mutation surface: one defect wearing thirty-nine faces, invisible to every
// static gate, because the contract is well-formed and it is the server that refuses.
// `tests/prd-column-cap.test.mjs` reads that `.max()` back out of the router, so the two
// numbers cannot drift apart quietly.
//
// `SYNTHESIZED_COLUMN_CAP` is `derive`'s own `LIST_COLUMN_CAP`, applied where `derive`
// would have been the one choosing: a View for an entity the request never gave a field set
// to. A page the request *did* describe keeps the field set it was given — that is the
// request's own answer to "what belongs on this page", and truncating it to six is the
// thing this file exists to stop.
const LIST_FIELDS_REQUEST_CAP = 16;
const SYNTHESIZED_COLUMN_CAP = 6;

// Types the seeder never leaves a value in, whatever the label says. `phone` and `email`
// the local provider strips from every record on purpose — a demo does not open holding
// invented contact details — and `url` is absent unless a View names the field as its media
// slot, for the same reason an `image` is: a link that 404s is worse than a blank. All three
// are perfectly good *fields*; none of them is a column, and the gate says so in those words
// ("typed `phone`, and the local provider drops it from every seeded record").
const NEVER_SEEDED = new Set(['phone', 'email', 'url', 'link', 'video']);

// The two labels a page's output list opens with when what was read off the screen was
// the filter bar above the table rather than the table.
//
// §5's 输出 is a scrape, and a listing page's first two controls are its date range. On
// this document that is not an occasional shape: 30 of 56 modules list 开始日期 and
// 结束日期, and in 29 of the 30 they are outputs[0] and outputs[1] — the one exception
// lists them further down, among option toggles, where they are not a leading pair and
// this leaves them alone. 31 modules list 页码 as an output for the same reason; the
// field tables already exclude that one.
//
// What it cost: the pair is projected as two columns, and on a card there are only so
// many. 收款记录 drew 开始日期 / 结束日期 / 客户姓名 / 收款时间 — a payment record shown
// without its amount, its hall, its receipt number or how it was paid, which is what a
// reviewer of the delivered console reported. The dates are still fields, still in the
// schema and still on the form. They are just not what the page is about.
const RANGE_FILTER_HEAD = ['开始日期', '结束日期'];

function outputColumns(outputs) {
  const list = (outputs ?? []).map(String);
  return list[0] === RANGE_FILTER_HEAD[0] && list[1] === RANGE_FILTER_HEAD[1]
    ? list.slice(2)
    : list;
}

export function fillable(field, primary, hasMachine) {
  if (!field) return false;
  if (Array.isArray(field.options) && field.options.length > 0) return true;
  if (field.relationEntity) return true;
  if (NEVER_SEEDED.has(String(field.type ?? 'text'))) return false;
  // `required` used to answer yes here, and it answers the wrong question. Required means
  // the seeder *must* put something in the field, not that it can put anything meaningful:
  // `valueForField`'s last branch writes the unresolved marker 「待补充」 on purpose, so a
  // reviewer sees the hole rather than a disguised one. Promoting such a field to a column
  // turns that marker into the page. Measured on the delivered console: 统一业务审计事件
  // declares five required plain-text fields, three of them (subjectId, actionType, result)
  // unfillable, and the table rendered 待补充 in three of its five columns on every row —
  // past `blankColumn`, which only counts *empty* cells, and past every static gate.
  //
  // It stays a field, in the schema and in the form. It is not a column. The same
  // distinction this file already draws two lines down for `phone` and `email`: "All three
  // are perfectly good *fields*; none of them is a column."
  //
  // A required field with a shape the generator can fill — a date, a number, a lifecycle,
  // an identity — still passes, on the branches below.
  if (!OPEN_TEXT.has(String(field.type ?? 'text'))) return true;
  // The lifecycle: §9's states become this field's options one step later, so it is a
  // closed set by the time anything seeds it.
  if (hasMachine && field.name === 'status') return true;
  if (primary && (field.name ?? field.label) === (primary.name ?? primary.label)) return true;
  return Boolean(vocabularyPattern({ label: field.label, name: field.name, type: field.type }, 'zh'));
}

/** `/report/reserve` -> `report-reserve`; the View id, which is also its page filename. */
export function idFromPath(routePath) {
  const slug = String(routePath ?? '').toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '');
  return slug === '' ? null : slug;
}

/** `BanquetOrder` -> `banquet-order-list`, the id `derive` would have synthesized. */
export function idFromEntity(name) {
  return `${String(name ?? '')
    .replace(/([a-z0-9])([A-Z])/gu, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')}-list`;
}

// What shape a page wants, out of the two facts the document already states about it:
// what the module is called, and what the entity is made of.
//
// Every View this file compiled used to arrive with no `type`, so `derive` defaulted all
// of them to `EntityList` and the product drew one table per page — 56 of them here.
// That is not a rendering limitation: the renderer carries ten canonical kinds and the
// judge measures the result, reporting `17 of 23 views render the same structure` on the
// delivered console. A pack-matched product gets its variety from the pack's own `views`;
// a derived one had no source for it at all, and this is that source.
//
// Every branch below is checked against the compiled contract downstream —
// `canonicalKindFor` -> `supportsKind` degrades an unmet intent to `List` rather than
// drawing a broken page — so a wrong guess here costs the page nothing it did not already
// have. That asymmetry is why this reads evidence rather than waiting for certainty.
const REPORT_TITLE = /排行|统计|分析|驾驶舱|绩效|业绩|占比|趋势/u;
// Reference data: a catalogue, a template library, a type list, a lookup. It has a
// status field (enabled/disabled) and no work moving through it, so a board would sort
// it into 「启用」 and 「停用」 columns and call that a workflow. 菜品库, 营销短信库,
// 服务任务类型 and 客户档案列表 all arrived as Kanban boards before this line.
const CATALOGUE_TITLE = /库$|档案|名录|目录|模板|模版|文案|类型$|查询$|设置|参数/u;
const SCHEDULE_TITLE = /档期|日历|排期|预订台|订餐台/u;
const OVERVIEW_TITLE = /^(首页|经营总览|工作台|概览)/u;
const ARCHIVE_TITLE = /历史|归档|无效|失效|作废/u;
const IMAGE_TYPES = new Set(['image', 'photo', 'picture']);
// `daterange` alongside the four scalars, and this one addition was measured rather than
// assumed. Across the 417 shipped packs 88 entities carry an authored `CalendarView`; on
// exactly one of them the subject's only dated column is a `dateRange` —
// `project-management`'s `task-calendar` over `Task.plannedDate` — and a `date`-only
// reading answered that pack with `Milestone`, whose three `date` columns made it the only
// Calendar candidate. That was the single wrong answer in the whole measurement, and it was
// **this predicate being narrow rather than the rule being wrong**: `prd-draft.mjs`'s
// `KIND_REQUIREMENT.CalendarView` already reads `daterange`, so the two halves of one
// question were answering it differently and the narrower half won here.
const DATE_TYPES = new Set(['date', 'daterange', 'datetime', 'time', 'timestamp']);

// The names above are the *canonical kinds* the renderer resolves to; these are the
// spellings the rest of the pipeline keys on, and they are not the same vocabulary.
//
// `canonicalKindFor` accepts a bare canonical name, so `type: 'Board'` renders a Kanban
// perfectly well and every static gate passes. What it does not do is match any of forge's
// raw-type allowlists — and `view-actions.mjs`'s `MANAGED_COLLECTION` is one, listing
// `KanbanBoard` and `GalleryView` and `CalendarView` because those are what the 416 packs
// write. Measured: emitting canonical names dropped this document's Views with actions
// from 50 to 25, so 25 pages shipped with no create, update or delete control and every
// gate stayed green — `validate-app-contract` and `browser-qa-collector` key on the raw
// name too. Writing what the corpus writes keeps all of them applicable.
//
// `Timeline` and `ChartView` are deliberately outside `MANAGED_COLLECTION` and stay there:
// `TimelineView` in `entity-view-adapters.tsx` draws no create control, so declaring the
// verb would only move the failure from "missing button" to "undrawable action", and a
// 新建 on a chart is the invented-capability failure that allowlist exists to prevent.
const RAW_TYPE = {
  List: 'EntityList',
  Board: 'KanbanBoard',
  Gallery: 'GalleryView',
  Calendar: 'CalendarView',
  Chart: 'ChartView',
  Dashboard: 'Dashboard',
  // 一条记录自己那一页。`EntityDetail` 是 417 个包里的写法(100 个视图这么写,另外 15 个写
  // `DetailView`,`TYPE_MAP` 把两者都归到 `Detail`),所以照抄多数派那个拼法。
  //
  // 它不在 `DRAWS_COMMANDS` 里,和 `Timeline`/`ChartView` 同理:详情页画的是一条记录的字段,
  // 不画「新建」。声明了 create 只会把「少一个按钮」换成 capabilities.undrawable。
  //
  // 加这一行的代价是可量的:`render-app.mjs:1600` 见到 Detail 就额外发一条
  // `/<path>/:record`,这是**整条流水线里唯一**能长出「按外部键寻址的详情页」的地方,而在
  // 这一行落地之前 `rawViewType('Detail')` 返回 null,于是这条路由一条都发不出来。
  Detail: 'EntityDetail',
};

// Which of the six spellings above draws maintenance controls.
//
// A mirror of `view-actions.mjs`'s `MANAGED_COLLECTION`, held here for the same reason
// `RAW_TYPE` is: this compiler is synchronous and imports nothing from forge, so that it
// stays testable without the corpus or the vendored skill on disk.
// `tests/prd-view-commands.test.mjs` reads the real allowlist back out of forge and pins
// the two together, the same way `tests/prd-column-cap.test.mjs` pins the column cap to
// the router's own `.max()`.
//
// The consequence of getting it wrong runs both ways and neither is silent for long: a
// `create` declared on a `ChartView` is `capabilities.undrawable` (a real product had 8 of
// them), and a `create` *not* declared on an `EntityList` is a page that renders a table,
// a search box and no way to add a record — which is what a delivered 服务订单 console
// shipped over an entity whose roles granted all four verbs.
const DRAWS_COMMANDS = new Set(['EntityList', 'KanbanBoard', 'GalleryView', 'CalendarView']);

/** Whether a surface of this raw type can render create/update/delete. */
export function rawTypeDrawsCommands(rawType) {
  return DRAWS_COMMANDS.has(String(rawType ?? ''));
}

// The write verbs any role in this payload grants over one entity.
//
// The same question `view-actions.mjs`'s `grantedVerbs` asks of a compiled contract, asked
// of a payload that has not been compiled yet — and it has to be asked here, because
// declaring `views` at all turns off `derive`'s per-entity synthesis, and that synthesis is
// what used to attach `grantedWriteVerbs(roles, entity)` to every list. A payload that
// declares Views and no `actions` ships a product whose capability is real everywhere
// except on screen: `viewActionDefaults` back-fills only a View over an entity with a real
// lifecycle, on purpose (a closed option set is not a state machine, and a 新建 on a
// settings row is the invented capability that allowlist exists to prevent), so every
// ordinary collection stays read-only. Measured on a five-entity console: 0 of 6 Views got
// a single control.
export function grantedWriteVerbs(roles, entityName) {
  const declared = roles?.roles && typeof roles.roles === 'object' ? roles.roles : (roles ?? {});
  const granted = new Set();
  for (const role of Object.values(declared)) {
    if (!role || typeof role !== 'object') continue;
    if (role.access === '*') return ['create', 'update', 'delete'];
    const grant = role.entities?.[entityName];
    if (!grant || typeof grant !== 'object') continue;
    for (const verb of ['create', 'update', 'delete']) if (grant[verb] === true) granted.add(verb);
  }
  return ['create', 'update', 'delete'].filter(verb => granted.has(verb));
}

/**
 * A canonical kind spelled the way the corpus spells it, or `null` for one this table does
 * not carry. `Timeline` and `Attachments` are deliberately absent — see `RAW_TYPE` — and a
 * caller holding one of those has to fall through to a shape the renderer draws with
 * controls on it.
 */
export function rawViewType(kind) {
  return RAW_TYPE[kind] ?? null;
}

/** The kind, spelled the way the corpus spells it. */
export function prdViewType(title, entity, options) {
  return RAW_TYPE[prdViewKind(title, entity, options)] ?? 'EntityList';
}

export function prdViewKind(title, entity, { hasMachine = false, audience = 'toc' } = {}) {
  const label = String(title ?? '');
  const fields = entity?.fields ?? [];
  const type = field => String(field?.type ?? 'text').toLowerCase();
  const hasImage = fields.some(field => IMAGE_TYPES.has(type(field)));
  const hasDate = fields.some(field => DATE_TYPES.has(type(field)));
  const prdKind = entity?.prdKind ?? null;

  // A home page is not a list of anything, and it is the one page the reader opens first.
  if (OVERVIEW_TITLE.test(label)) return 'Dashboard';
  // A picture grid, when there are pictures — and only where a grid is what the reader
  // came for. Ahead of the rest because a catalogue whose records carry photographs reads
  // as a catalogue whatever its title says.
  //
  // `audience` is why this is not unconditional. Widening the photo library's own tag
  // words put a picture on rooms, residents, consumables and departments, which is what a
  // console with no imagery was asked for — but a back office reads its records in
  // columns, and turning 部门 into a grid of stock office photographs takes the columns
  // away to make room for them. The photograph still reaches a `tob` page: `RecordThumb`
  // draws it in the table row, the card and the detail panel. A `toc` catalogue keeps the
  // grid, which is the case this rule was written for.
  if (hasImage && audience !== 'tob') return 'Gallery';
  // 排行榜 / 统计表 / 分析, or an entity the document itself calls a read model: the page
  // exists to compare magnitudes, and a table of five rows is the one shape that cannot.
  // `supportsKind` still requires something to group by before this is honoured.
  if (REPORT_TITLE.test(label) || prdKind === 'read-model') return 'Chart';
  // A schedule wants the axis it is about.
  if (SCHEDULE_TITLE.test(label) && hasDate) return 'Calendar';
  // A ledger is a table. 来电记录 / 客户回访记录 / 宴会服务跟踪表 were routed to `Timeline`
  // here and all four of them came back wrong, in three ways that a title rule cannot see:
  // `TimelineView` draws a **Gantt**, so it needs a real span, and these entities carry
  // 开始日期/结束日期 only because the request's field tables give every record a pair —
  // the bar widths encode nothing; it renders the record's primary field and no other, so a
  // call log showed neither the number, the time nor the caller (and where no identity
  // vocabulary matches, six bars all read 「来电记录N号」); and it draws so little that
  // **4 of 4 were whitespace blockers**, the only archetype with a perfect failure rate.
  // A schedule still reaches `CalendarView` on the branch above, which is the case a date
  // axis actually serves.
  // Everything below here is a table unless the page is somewhere work is *moving*.
  //
  // `hasMachine` alone is not that test and was the first cut: 30 of this document's 38
  // entities declare a state machine, including every settings aggregate (`启用状态`:
  // draft/active/archived is a lifecycle in the schema and a switch on the page), so the
  // rule made 42 of 60 pages a Kanban board — 参数设置 and 结算科目设置 among them — and
  // 70% of one shape is the defect this function exists to remove, wearing a new archetype.
  //
  // So: the document's own `domain-entity`, and an archive is still a table. A board of
  // 历史订单 sorts finished work into the states it finished in.
  if (prdKind === 'settings-aggregate' || ARCHIVE_TITLE.test(label) || CATALOGUE_TITLE.test(label)) return 'List';
  if (hasMachine && prdKind === 'domain-entity') return 'Board';
  return 'List';
}

// The date axis a calendar page is *about*, and what else its cells can carry.
//
// `ViewRenderer` mounts `TemporalCalendarView` on `view.schedule && kind === 'Calendar'`
// and nothing else. That component already implements the whole specified calendar —
// `maxItemsPerDay ?? 6`, `expandDays`, `CompletionToggle`, `amountField` — and
// `ScheduleContract` already declares every one of those keys. What was missing was a
// producer: measured across the whole tree, `schedule` appeared in exactly one place,
// `open-shell.mjs`'s projection, which only *forwards* it. Nobody ever wrote one, so
// every derived calendar page fell to the fallback `CalendarView` adapter, and the
// specified behaviours had no input to render from.
//
// The inputs here are field **types** only — `date`/`dateRange` for the axis,
// `currency`/`number` for the amount, `boolean` for the completion mark. No field name, no
// business word, no locale: a whitelist of names is what this repo already has eleven of,
// and a twelfth would flip on the next request that spells its columns differently.
//
// Silence is the default and it matters: `dateField` is not optional in
// `ScheduleContract`, and one pointing at a column that does not exist renders a month
// grid with every cell empty — strictly worse than the fallback list. So an entity with
// no dated column gets no `schedule` at all.
//
// **`dateRange` is a planning date and it is read second.** Measured on the 417 shipped
// packs: of the 88 entities carrying an authored `CalendarView`, 84 have a `date` column,
// 2 have both, and exactly 1 — `project-management`'s `Task.plannedDate` — has *only* a
// `dateRange`. A `date`-only predicate answered that pack with `Milestone` (three `date`
// columns, so the only candidate), the single wrong answer in the whole measurement.
// `date` still wins wherever both exist, and not as a tie-break: `date` is the axis the
// measurement already scored 100% on, and `dateRange` only answers the case it cannot.
export function prdSchedule(entity) {
  const fields = entity?.fields ?? [];
  const typeOf = field => String(field?.type ?? 'text').toLowerCase();
  const nameOf = field => field?.name ?? field?.label;
  // `date`, then `dateRange`. `datetime`/`timestamp` are audit stamps far more often than
  // they are a planned-on date, and `time` is a clock reading with no day in it —
  // `occurrences` buckets by day, so those three produce a grid keyed on the wrong thing.
  const named = type => fields.find(field => typeOf(field) === type && nameOf(field));
  const axis = named('date') ?? named('daterange');
  if (!axis) return null;
  const amount = fields.find(field => ['currency', 'decimal', 'number'].includes(typeOf(field)));
  // No `completion`, deliberately. `CompletionToggle` returns `null` unless the contract
  // also names a `setAction`/`clearAction`, and those name domain commands this stage does
  // not author — a drafted view carries only the CRUD verbs. A `completion` block without
  // them is a key that reads as configured and renders nothing, which is harder to notice
  // than its absence. Whoever adds the commands adds the `completion` that points at them.
  return {
    dateField: nameOf(axis),
    ...(amount && nameOf(amount) ? { amountField: nameOf(amount) } : {}),
  };
}

/**
 * The Views and navigation §5 and §6 state, plus a plain list for every entity they miss.
 *
 * `entities` is `prdEntities`' output — the §7 tables, so a column can be checked against
 * the fields the entity actually declares. `roleIds` is the set of role keys the payload
 * ends up carrying, so a Persona §4 never declared cannot gate a navigation entry into
 * being invisible to everyone -- `report.gated` counts the modules §5 scoped, which is the
 * only thing that survives of the scope. No entry carries a `roles` list; the reason is
 * written above `ROUTE_ROW`.
 */
export function prdSurfaces(text, entities, roleIds, machines = new Map(), roles = {}) {
  const navigationGroups = prdNavigationGroups(text);
  const { groupOfModule } = prdCapabilityGroups(text);
  const capabilityTitles = prdCapabilityTitles(text);
  const surfaceSections = prdSurfaceSections(text);
  const contracts = prdAcceptanceContracts(text);
  const byEntityId = new Map(entities.map(entity => [entity.id, entity]));
  const modulesByTitle = new Map();
  // The group an entity's page belongs to when no route joins it to a module: the
  // capability of the first module that references it. Without this, the 703-page
  // document's unrouted half went into the rail with no group while the routed half had
  // one — two rails in one, which reads worse than either.
  const groupOfEntity = new Map();
  const groupOf = module => navigationGroups.get(module.title)
    ?? (module.capability ? groupOfModule.get(module.capability) : undefined)
    ?? module.group;
  for (const module of prdModules(text)) {
    if (!modulesByTitle.has(module.title)) modulesByTitle.set(module.title, module);
    const group = groupOf(module);
    if (!group) continue;
    for (const id of module.entities) {
      if (!INFRASTRUCTURE_ENTITY.test(id) && !groupOfEntity.has(id)) groupOfEntity.set(id, group);
    }
  }
  const views = [];
  const navigation = [];
  const taken = new Set();
  const covered = new Set();
  // The verbs the payload's own roles grant, on a surface that can draw them. Declaring
  // `views` turns off `derive`'s per-entity synthesis, which is what used to attach them;
  // `viewActionDefaults` back-fills only a View over an entity with a real lifecycle, so
  // every ordinary collection here shipped read-only until this. See `grantedWriteVerbs`.
  const commands = (entityName, type) => {
    if (!rawTypeDrawsCommands(type)) return null;
    const verbs = grantedWriteVerbs(roles, entityName);
    return verbs.length > 0 ? verbs : null;
  };
  const report = {
    routes: 0, joined: 0, joinedVia: { title: 0, slug: 0 }, unjoined: [], withColumns: 0, columns: 0,
    columnsUnfilled: 0, columnsUndeclared: 0, gated: 0, readOnly: [],
    navigation: { grouped: 0, ungrouped: 0, groups: 0, sources: [] },
    // Every operation §6 / §17 names for a joined page, by what a generated page can answer
    // with. `domain` is the handover's gap list; see `operationKind`.
    operations: { declared: 0, generic: 0, lifecycle: 0, domain: 0, domainVerbs: [] },
  };
  const domainVerbs = new Map();
  const countOperations = (route, contract) => {
    const verbs = [...new Set([...(route.operations ?? []), ...(contract?.operations ?? [])])];
    for (const verb of verbs) {
      const kind = operationKind(verb);
      if (!kind) continue;
      report.operations.declared += 1;
      report.operations[kind] += 1;
      if (kind === 'domain') domainVerbs.set(verb, (domainVerbs.get(verb) ?? 0) + 1);
    }
  };
  // The last segment of a §6 route, when it is the id §7 gave the entity the page is
  // about: `/replica/business-1c2a1f256ad7` ↔ `entity-business-1c2a1f256ad7`. A document
  // written this way joins its routes to its entities by construction and needs neither
  // a 进入X operation nor a §5 heading to say so — measured, 338 of 338 routes of the
  // replication PRD were 「unjoined」 on the title key and 338 of 338 join on this one.
  const entityForSlug = slug => {
    if (!slug) return null;
    const exact = byEntityId.get(`entity-${slug}`);
    if (exact) return exact;
    const suffixed = entities.filter(entity => entity.id.endsWith(`-${slug}`));
    return suffixed.length === 1 ? suffixed[0] : null;
  };

  const claim = wanted => {
    let id = wanted;
    for (let suffix = 2; taken.has(id); suffix += 1) id = `${wanted}-${suffix}`;
    taken.add(id);
    return id;
  };

  for (const route of prdRoutes(text)) {
    report.routes += 1;
    let module = route.title ? modulesByTitle.get(route.title) : null;
    let entity = module
      ? module.entities.filter(id => !INFRASTRUCTURE_ENTITY.test(id)).map(id => byEntityId.get(id)).find(Boolean)
      : null;
    let contract = null;
    let via = 'title';
    if (!module || !entity) {
      const slug = route.path.split('/').filter(Boolean).pop() ?? null;
      const slugEntity = entityForSlug(slug);
      if (slugEntity) {
        contract = contracts.get(slug) ?? null;
        const moduleId = `module-${slug}`;
        const surface = surfaceSections.get(route.path) ?? null;
        // The page's name, from the three places the document states it, in order of how
        // exactly they name *this page*: §3's module row (员工账号叶子能力), §17's case
        // heading (员工账号叶子页面可独立实现与验收), the entity's own label (员工账号记录).
        const title = leafTitle(capabilityTitles.get(moduleId)) ?? leafTitle(contract?.title) ?? slugEntity.label;
        module = {
          route: route.path,
          title,
          capability: groupOfModule.has(moduleId) ? moduleId : null,
          group: surface?.label ?? null,
          personas: surface?.personas ?? [],
          entities: [slugEntity.id],
          outputs: contract?.fields ?? [],
          regions: [],
        };
        entity = slugEntity;
        via = 'slug';
      }
    }
    if (!module || !entity) {
      report.unjoined.push(`${route.path}${route.title ? ` (${route.title})` : ''}`);
      continue;
    }
    report.joined += 1;
    report.joinedVia[via] += 1;
    countOperations(route, contract);
    const id = claim(idFromPath(route.path) ?? idFromEntity(entity.name));
    // By `name` where the field has one and by `label` where it does not: `derive`'s
    // `normalizeFieldNames` resolves a column written as a label, and this document leaves
    // 414 of 422 labels with no ascii name of their own.
    const declared = new Map();
    const byName = new Map();
    for (const field of entity.fields) {
      const name = field.name ?? field.label;
      declared.set(field.label, name);
      if (field.name) declared.set(field.name, field.name);
      byName.set(name, field);
    }
    const primary = prdPrimaryField(entity.fields, entity.label);
    const hasMachine = machines.has(entity.id);
    const outputs = outputColumns(module.outputs);
    const named = [...new Set(outputs.map(label => declared.get(label)).filter(Boolean))];
    // The range the line above dropped as chrome, in whatever form this entity names it,
    // so the top-up below cannot walk it back in through the entity's own field list.
    const rangeChrome = new Set(module.outputs.length === outputs.length
      ? []
      : RANGE_FILTER_HEAD.map(label => declared.get(label)).filter(Boolean));
    const filtered = named.filter(name => byName.get(name) && fillable(byName.get(name), primary, hasMachine));
    // The same door the loop below already watches, on this side of it. Filtering a module
    // whose every declared output is unfillable leaves *no* columns, `columns` is then
    // omitted, and `derive` synthesizes them from the entity's fields in declaration order
    // knowing nothing about what the seeder fills — so the columns come back, and they are
    // worse than the ones that were dropped. Measured: 精准营销活动 (营销类别, 短信内容,
    // 覆盖人群), 知识分类与标签 and 经营驾驶舱 arrived that way, six of the seven columns still
    // empty on every row after the module pages were filtered.
    //
    // Capped at six, which is the number `derive` caps its own synthesis at, and for the
    // same reason: these are the columns nobody declared. 首页's fallback ran to 22 and a
    // 22-column table is a different defect from an empty one. A module's own declared
    // outputs are never capped — those are what the request says the page shows.
    // ...and, separately, the amount.
    //
    // The first cut of this topped every short column list up to the cap from the
    // entity's own fields, and the corpus said it was too much: 菜品库 declares 菜品名称 /
    // 售价 / 开始日期 — a complete answer — and the top-up appended `status` and
    // `mnemonic` behind it. Nothing distinguishes an under-specified output list from a
    // deliberately short one by *count*, so counting is the wrong question.
    //
    // What is decidable is the type. A page over an entity that declares money, showing
    // none of it, is not a shorter page — it is a different one. 收款记录 shipped as
    // 客户姓名 / 收款时间 with 金额（元） and 可退（元） on the record and neither on the
    // card, which is what a reviewer of the delivered banquet console read. So a currency
    // field the entity declares is appended when the outputs named no currency at all,
    // and nothing else is. Measured on this document: 26 pages sit over an entity with a
    // currency field, 25 of them now carry one, and the exception is a page whose own
    // six declared outputs fill the cap — a request that named its columns is never
    // displaced.
    const base = filtered.length > 0 ? filtered : entity.fields
      .filter(field => fillable(field, primary, hasMachine))
      .map(field => field.name ?? field.label)
      .slice(0, 6);
    const money = entity.fields
      .filter(field => (field.type ?? '') === 'currency')
      .map(field => field.name ?? field.label);
    // Six is the cap on the columns *nobody declared* (the fallback above); a page whose
    // request wrote its column set keeps it, up to the number the router will search. The
    // first cut sliced both to six — measured on the replication PRD, 2,576 fields the §17
    // contracts name, 1,097 on a list, and a review that scored 字段合同 0.7 citing exactly
    // that 43%.
    const columns = (money.some(name => base.includes(name))
      ? base
      : [...base, ...money.filter(name => !rangeChrome.has(name))])
      .slice(0, filtered.length > 0 ? LIST_FIELDS_REQUEST_CAP : SYNTHESIZED_COLUMN_CAP);
    report.columns += columns.length;
    report.columnsUnfilled += named.length - filtered.length;
    report.columnsUndeclared += module.outputs.length - named.length;
    if (columns.length > 0) report.withColumns += 1;
    const declaredPersonas = module.personas.filter(persona => roleIds.has(persona));
    if (declaredPersonas.length > 0) report.gated += 1;
    covered.add(entity.id);
    const type = prdViewType(module.title, entity, { hasMachine });
    // A module that stated its own composition is a workbench, not a list of one record
    // type: 智能订餐台 reads orders, tables and a queue on one surface and 「按其中一个实体的
    // 日历」 is the wrong shape for all three. `Dashboard` is the kind whose structure draws
    // `regions`, and each region resolves to whichever entity its own name points at.
    const declaredRegions = (module.regions ?? []).length > 0
      ? module.regions
      : prdCountedRegions(route.purpose);
    const composed = declaredRegions
      .map((title, index) => {
        const target = entityForRegion(title, entities, entity);
        if (!target) return null;
        const slice = regionStates(title, machines.get(target.id));
        return {
          id: `${id}-r${index + 1}`,
          title,
          entity: target.name,
          ...(slice ? { states: slice } : {}),
        };
      })
      .filter(Boolean);
    // One region per entity. `dashboard-view.tsx` deduplicates on title+entity and draws a
    // card per survivor, and every card over the same entity reads the same records — so
    // 宴会预订台, whose seven declared regions all resolve to 宴会销售机会, would render seven
    // identical cards under seven different headings. That is a worse page than the single
    // calendar it replaced, and 「信息量大，页面同质化明显」 was already on the review.
    //
    // What this cannot yet express is the *slice*: 「未处理队列」 and 「订单搜索」 are two
    // readings of one entity and the contract's region carries `{id, title, entity}` with
    // no query of its own. So the composition this emits is by subject — 餐段, 订单, 桌台 on
    // 智能订餐台 — and the per-region filter stays undelivered rather than faked.
    // Keyed by subject *and* slice: two regions over one entity are two cards only when
    // they read different records, which is exactly what `states` now says. Without the
    // slice this stays what it was — one card per entity — so a page whose regions name no
    // queue is unchanged.
    const byEntity = new Map();
    for (const region of composed) {
      const key = `${region.entity}::${(region.states ?? []).join(',')}`;
      if (!byEntity.has(key)) byEntity.set(key, region);
    }
    const distinct = [...byEntity.values()];
    const composedEntities = distinct.map(region => region.entity);
    views.push({
      id,
      route: route.path,
      title: module.title,
      entity: entity.name,
      // One subject is enough, because a Dashboard is not only its entity cards. The first
      // cut of this required two, on the reasoning that a one-card Dashboard would lose the
      // month grid 宴会预订台's own 「月历」 region asks for — **that was wrong**: `MonthGridBand`
      // is part of every Dashboard, and 智能订餐台 draws 「经营日历」 under exactly that name.
      // Of 宴会预订台's seven declared regions, four are answered by structures a Dashboard
      // already carries — 年度/月度控制 by `MonthScopeBar`, 月历 by the grid, 月度统计 by the
      // summary tiles, 销售机会/日报 by the card — which a bare CalendarView answers with one.
      // The dedup above still holds it to one card per entity, so there is no repetition to
      // trade for it. Still undelivered: 午晚餐切换 and 选中日期厅位明细, which need a per-region
      // query and a 厅位 entity this document never declares.
      ...(distinct.length > 0
        // `children[].inline`, not `regions`: `projectContract` builds the contract's
        // `regions` out of `view.children` and reads no key called `regions` at all, so a
        // payload writing the destination name lands nowhere and says nothing — the
        // allowlist drops what it does not recognise. Measured: the first cut of this
        // wrote `regions`, the payload and `final-app-definition.json` both carried all
        // seven, and `contract.ts` came out `"regions": []`.
        ? {
          type: 'Dashboard',
          entities: composedEntities,
          children: distinct.map(region => ({ inline: region })),
          // Declared, because turning these three into Dashboards took their commands
          // away: `viewActionsDefaulted` fills `actions` from the role grants only for a
          // View that renders a collection over one entity, and a composed View is not
          // one. Measured on this document: 智能订餐台 carried `create,update,delete`
          // before this change and `[]` after — a workbench whose own 「创建订单表单」
          // region had no button, which is a worse page than the calendar it replaced.
          actions: ['create', 'update', 'delete'],
        }
        : {
          ...(type === 'EntityList' ? {} : { type }),
          ...(columns.length > 0 ? { columns } : {}),
          ...(commands(entity.name, type) ? { actions: commands(entity.name, type) } : {}),
        }),
    });
    navigation.push({
      label: module.title,
      view: id,
      ...(groupOf(module) ? { group: groupOf(module) } : {}),
    });
  }

  // Declaring views turns `derive`'s per-entity synthesis off entirely, so an entity no
  // route covers would have no surface at all — five pages' worth on this document, and
  // the failure is silent: `capability-coverage` reports it as `unsurfaced`, one line
  // among many, long after the payload was written.
  for (const entity of entities) {
    if (covered.has(entity.id)) continue;
    const id = claim(idFromEntity(entity.name));
    // Columns here too, filtered the same way. Left off, `derive`'s `synthesizedColumns`
    // fills them from the entity's fields with no knowledge of what the seeder will fill,
    // and these pages carried five of the thirteen empty columns left after the module
    // pages were filtered — the same defect, arriving through the door this was not
    // watching.
    const primary = prdPrimaryField(entity.fields, entity.label);
    const hasMachine = machines.has(entity.id);
    // ...and capped exactly the way `derive`'s own `synthesizedColumns` caps: the entity's
    // identity first, then declaration order, six columns. Uncapped, `Tenant` — forty
    // switch fields on one settings record — declared 39 of them, and the list query
    // `manus-domain/router.ts` validates as `fields: z.array(...).max(16)` answered **400**
    // to every request that page made. Browser QA reported it as 38 `did not bind declared
    // field` findings and a missing mutation surface; every static gate passed, because the
    // contract is well-formed and it is the server that says no.
    const identity = primary ? (primary.name ?? primary.label) : null;
    const fillableNames = entity.fields
      .filter(field => fillable(field, primary, hasMachine))
      .map(field => field.name ?? field.label);
    // The lifecycle rides directly behind the identity, matching `derive`'s own
    // `synthesizedColumns`. Declaration order puts the state last (an author writes what a
    // record is, then what is happening to it) and the cap then drops it: measured over the
    // 416-pack corpus, that cost the state column on 250 of 1,167 lifecycle entities, while
    // 619 of those same entities are given it by an author who wrote the list by hand.
    const ordered = identity && fillableNames.includes(identity)
      ? [identity, ...fillableNames.filter(name => name !== identity)]
      : fillableNames;
    const columns = (hasMachine && ordered.includes('status')
      ? [ordered[0], 'status', ...ordered.slice(1).filter(name => name !== 'status')]
      : ordered).slice(0, SYNTHESIZED_COLUMN_CAP);
    const type = prdViewType(entity.label, entity, { hasMachine });
    const actions = commands(entity.name, type);
    views.push({
      id,
      title: entity.label,
      entity: entity.name,
      ...(type === 'EntityList' ? {} : { type }),
      ...(columns.length > 0 ? { columns } : {}),
      ...(actions ? { actions } : {}),
    });
    const group = navigationGroups.get(entity.label) ?? groupOfEntity.get(entity.id);
    navigation.push({
      label: entity.label,
      view: id,
      ...(group ? { group } : {}),
    });
  }
  // An archive is read-only where something else maintains the records.
  //
  // 「历史订单默认只读；修订需要明确权限和审计记录」 and 「同一 BanquetOrder 被投射成多个可以
  // 新建、编辑、删除的页面」 — one acceptance review's P1, and both halves of it are this.
  // `commands()` answers per entity: every page over an entity whose roles grant the three
  // verbs draws all three, so 历史订单, 历史宴会订单 and 无效客户 shipped as full editors of
  // the same records the live pages maintain. A reader then cannot tell which page is the
  // one to work in, and neither can an auditor.
  //
  // Conditional on another page carrying the verbs, and that condition is the whole rule: an
  // archive that is the *only* surface over its entity is that entity's maintenance page
  // whatever its title says, and demoting it would leave the records unreachable with
  // `capabilities.unsurfaced` as the only trace. `ARCHIVE_TITLE` is the same regex that
  // already decides an archive renders as a table rather than as a board — one reading of
  // the title, used twice, rather than two that can disagree.
  //
  // `readOnly: true` rather than `actions: []`: the empty list means "not decided" to
  // `view-actions.mjs`, which fills it in — measured, 66 of the 67 corpus Views that write
  // one are filled in today.
  const maintainedElsewhere = new Set();
  for (const view of views) {
    if (!view.entity || ARCHIVE_TITLE.test(view.title ?? '')) continue;
    if ((view.actions ?? []).some(verb => verb === 'create' || verb === 'update')) {
      maintainedElsewhere.add(view.entity);
    }
  }
  for (const view of views) {
    if (!view.entity || !ARCHIVE_TITLE.test(view.title ?? '')) continue;
    if (!maintainedElsewhere.has(view.entity)) continue;
    if (!view.actions) continue;
    delete view.actions;
    view.readOnly = true;
    report.readOnly.push({ view: view.id, title: view.title, entity: view.entity });
  }
  // Said in numbers, because the rail is the first thing a reader sees and the last thing
  // `payload-lint`'s NOCODE_NAVIGATION_UNGROUPED warning gets read for.
  report.navigation.grouped = navigation.filter(entry => entry.group).length;
  report.navigation.ungrouped = navigation.length - report.navigation.grouped;
  report.navigation.groups = new Set(navigation.map(entry => entry.group).filter(Boolean)).size;
  report.navigation.sources = [
    ...(NAVIGATION_LINE.test(text ?? '') ? ['导航 line'] : []),
    ...prdCapabilityGroups(text).sources.map(via => `§3 ${via}`),
    ...(report.joinedVia.slug > 0 && surfaceSections.size > 0 ? ['§6 surface heading'] : []),
  ];
  report.operations.domainVerbs = [...domainVerbs]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'))
    .slice(0, 40)
    .map(([verb, pages]) => ({ verb, pages }));
  return { views, navigation, report };
}

/**
 * The whole payload, plus a report of what was read and what was not.
 *
 * Throws when the document states no entity tables at all: a prose request has nothing
 * here to compile and the answer for it is the authoring turn this replaces, not a payload
 * built from nothing. Refusing loudly is the point — `requestFieldTables` returns zero
 * tables on every prose request measured, so this is the difference between "wrong tool"
 * and a domain quietly missing 38 entities.
 */
// `locale` carries no default. It used to be `'zh-CN'` — not resolved from anything, just
// the language most measured requests were written in — and `derive` reads a declared
// locale as the author's own statement, so the hardcoded value silently outranked what
// `brief` had already resolved from the request itself. Left off, the payload omits the
// key and brief's resolution stands, which is what the payload contract documents as the
// default. `nocode.mjs` passes the interface language the PRD names, when it names one.
export function prdPayload(text, { name, locale, audience = 'tob' } = {}) {
  const entities = prdEntities(text);
  if (entities.length === 0) {
    throw new Error(
      'NOCODE_PRD_NOT_TABULAR: this request declares no entity field tables, so there is no '
      + 'domain here to compile. `prd-payload` reads a PRD that states its own entities as '
      + '`### <label> · `entity-x`` sections with a `| 字段 | 类型 | … |` table under each. A '
      + 'request written as prose has none. Run it again with `--draft`: that reads what a '
      + 'prose request *does* state — its 核心对象与关系 lines, its `<label>状态：a、b、c` '
      + 'lifecycles and its access-contract roles — into a payload `derive` accepts in under '
      + 'a second, so the authoring turn described in references/derive-payload.md starts '
      + 'from derive\'s own warnings rather than producing them. The draft is not the '
      + 'payload; read the `toAuthor` lists it prints.',
    );
  }
  const machines = prdStateMachines(text);
  const entityIds = new Set(entities.map(entity => entity.id));
  const roles = prdRoles(text, entityIds);
  const report = {
    entities: entities.length,
    fields: entities.reduce((total, entity) => total + entity.fields.length, 0),
    stateMachines: 0,
    roles: roles.size,
    globalScopeRoles: [...roles].filter(([, role]) => role.globalScope).map(([id]) => id),
    unnamedFields: 0,
    entitiesWithoutRole: [],
    surfaces: null,
  };

  const payloadEntities = entities.map(entity => {
    const machine = machines.get(entity.id);
    let fields = entity.fields;
    if (machine && machine.states.length > 0) {
      report.stateMachines += 1;
      const state = {
        name: 'status',
        label: fields.find(field => field.name === 'status')?.label ?? '状态',
        type: 'status',
        options: lifecycleOptions(machine.states),
        transitions: machine.transitions,
      };
      // The document declares a bare `status` on nearly every entity and states its
      // lifecycle three sections away; joining them here is the whole point, so the
      // declared field is replaced rather than left beside the real one.
      fields = fields.some(field => field.name === 'status')
        ? fields.map(field => (field.name === 'status' ? state : field))
        : [...fields, state];
    }
    // The identity a list is read by, and the field every seeded record is titled with.
    //
    // Not a phone and not the lifecycle: an entity whose primary field is a `phone` seeds
    // no records at all (the local fixture provider strips them), which is how two pages of
    // a delivered console opened empty and stayed that way. Nor the first text field in
    // declaration order, which on 菜品 is 排序 — a sort index, and every dish would be
    // listed by it. A label that reads like a name wins; failing that, a text field that is
    // demonstrably not one of the housekeeping columns; failing that, nothing, because a
    // wrong identity is worse than an absent one and `derive` picks its own.
    const primary = prdPrimaryField(fields, entity.label);
    // 见 `answerableRequired`。这一步在 `primary` 之后,因为这张表自己的标识列是可以答上的
    // (`identityFor` 给每条记录一个名字),而同一个形状的另一列不是。
    const primaryName = primary ? String(primary.name ?? primary.label ?? '') : null;
    fields = fields.map(field => {
      if (answerableRequired(field, { hasMachine: Boolean(machine), primaryFieldName: primaryName })) {
        return field;
      }
      const { required: _dropped, closedSet: _closed, ...rest } = field;
      return rest;
    });
    // `closedSet` 只服务上面那条判据,不是载荷契约里的键 —— 剩下的字段也不该带着它出门。
    fields = fields.map(field => {
      if (field.closedSet === undefined) return field;
      const { closedSet: _closed, ...rest } = field;
      return rest;
    });
    report.unnamedFields += fields.filter(field => !field.name).length;
    return {
      name: entity.name,
      label: entity.label,
      // By label when the field has no name yet — `normalizeFieldNames` resolves a
      // reference written as a label, which is the case this payload is full of. Emitting
      // nothing instead is what shipped: 宴会订单, 销售机会, 桌台与区域, 餐段 and 小程序预订配置
      // each have an identity field the request never wrote in ascii (宴会标题,
      // 销售机会标题, 桌台区域名称, 早餐), so `primaryField` was omitted, `id` was defaulted
      // in, no field is called `id`, and `demo-fixtures.ts` drops every record whose
      // `data[primaryField]` is undefined. Five entities planned 4-5 records each and
      // seeded none; every page of each opened empty.
      ...(primary ? { primaryField: primary.name ?? primary.label } : {}),
      ...(machine ? { stateField: 'status' } : {}),
      // §7 writes what each entity *is* on the line under its heading, `prdEntityKinds`
      // has always parsed it (37 of 37 here), and it has only ever been used inside this
      // compiler to stop a settings aggregate's 背景图设置 from being typed `image`. It
      // never reached the payload, so nothing downstream could tell a record that happens
      // *in* time from a catalogue that merely has a date on it — and `month-scope.tsx`,
      // which takes an entity's first date field as its timeline, filtered 桌台与区域 by
      // 锁定日期 and drew 「共 0 条」 on 智能订餐台 while the same five rows showed on
      // another page. A locked-on date is an attribute of a table, not when the table exists.
      ...(entity.prdKind ? { kind: entity.prdKind } : {}),
      fields,
    };
  });

  const byId = new Map(entities.map(entity => [entity.id, entity.name]));
  // Row scope, from the same declaration the `tenant` field came from. A grant without it
  // reads every hotel's rows however many tenants the records carry, which is the half of
  // 「RLS 强制 tenantId」 a field alone cannot state — and `nocode verify`'s `row-visibility`
  // gate only counts rows for a grant that *is* row-scoped, so before this it had nothing
  // to count on any of the eight roles.
  //
  // Only where the entity carries the field: a tenant-scoped grant over records with no
  // tenant value admits nothing, which is a page that opens empty for that role with every
  // other gate green — the exact shape `references/derive-payload.md` warns about.
  const tenantScoped = new Set(entities
    .filter(entity => (entity.fields ?? []).some(field => field.name === 'tenant'))
    .map(entity => entity.name));
  // ...and not on a persona §4 puts over the whole organisation (`globalScope`): the stamp
  // holds two tenants, and a 系统管理员 whose data scope reads 「全组织配置范围」 scoped to one
  // of them would refuse half the product it is defined to configure.
  const scoped = (entityName, grant, role = null) => (tenantScoped.has(entityName) && !role?.globalScope
    ? { ...grant, scope: 'tenant' }
    : grant);
  const payloadRoles = {};
  const adminWidened = [];
  for (const [id, role] of roles) {
    const grants = {};
    for (const entityId of role.entities) {
      const entityName = byId.get(entityId);
      // `transitions` and `actions` alongside the four CRUD verbs, and inside the entity's
      // own grant object — at the top level of a map-shaped role both keys are dropped
      // silently. They are not decoration: `demo-fixtures.ts`'s `isOperatorManagedEntity`
      // seeds an entity only when a non-public role reads it, **is granted transitions**,
      // and it has a state machine, so a payload that grants CRUD and no transitions plans
      // records the runtime then refuses to seed. Measured on this PRD: five entities —
      // 餐段, 桌台与区域, 小程序预订配置, 销售机会, 宴会订单 — planned 4-5 records each and
      // seeded none, and every page of each opened empty. The same grant is what makes the
      // 95 lifecycle actions below pressable rather than merely declared.
      if (entityName) {
        // A read model is not a record anyone authors: §7 names these six with the
        // document's own suffix (`-view`, `-read-model`) and §4 gives 经营分析员 「聚合读
        // 模型」 as its whole data scope. Granting writes on them is what a review read as
        // 「分析数据的修改、删除能力」. `transitions`/`actions` stay: seeding asks for read
        // plus one of the two (demo-fixtures.ts `isOperatorManagedEntity`), and dropping
        // them empties six pages to satisfy a permission finding — trading one defect for
        // a worse one.
        const readModel = /-(view|read-model)$/u.test(entityId);
        grants[entityName] = scoped(entityName, readModel
          ? { read: true, create: false, update: false, delete: false, actions: true, transitions: true }
          : { read: true, create: true, update: true, delete: true, actions: true, transitions: true }, role);
      }
    }
    // The infrastructure suffix: readable, never writable. An entity that also holds a
    // business slot on some other module keeps the grant that slot already wrote.
    for (const entityId of role.readOnly ?? []) {
      const entityName = byId.get(entityId);
      if (entityName && !grants[entityName]) {
        grants[entityName] = scoped(entityName, {
          read: true, create: false, update: false, delete: false, actions: false, transitions: false,
        }, role);
      }
    }
    // An administrator reads its own tenant's records, whether or not §5 routed a module
    // to it.
    //
    // The grants above accumulate per *module*: a persona holds `read` on an entity
    // because some §5 block named both. That is right for a specialist and wrong for the
    // one persona whose scope is the whole tenant — measured on this document, 酒店管理员
    // came out reading 20 of 38 entities and holding no read at all on 预订订单, 来电记录,
    // 订金交易, 客户回访, 销售线索, 销售机会 or 宴会合同, because §5 routes those modules to
    // the agents who work them. The delivered console then refused its own administrator:
    // 「酒店管理员首页和宴会预订台仍出现"当前角色无权查看"，和"管理员"身份直觉不符」.
    //
    // Read only. Writes stay exactly where §5 put them, so this widens what an admin can
    // *see* and nothing about what it may change — an administrator who cannot open a page
    // is a modelling slip, an administrator silently granted delete on every table is a
    // permission model nobody asked for. `access: '*'` is deliberately not used either: it
    // would hand over writes as well.
    if (ADMINISTRATOR_ROLE.test(id) || ADMINISTRATOR_ROLE.test(String(role.label ?? ''))) {
      for (const entity of entities) {
        if (grants[entity.name]) continue;
        grants[entity.name] = scoped(entity.name, {
          read: true, create: false, update: false, delete: false, actions: false, transitions: false,
        }, role);
        adminWidened.push(`${id}.${entity.name}`);
      }
    }
    payloadRoles[id] = Object.keys(grants).length > 0
      ? { label: role.label, entities: grants }
      // A persona §4 declares and §5 never routes work to. `access: "*"` and not an empty
      // grant map: the two compile to the same thing (`derive` reads an empty map as
      // unrestricted) and only one of them says so.
      : { label: role.label, access: '*' };
  }
  // One action and one workflow per declared transition. `run_workflow` and not
  // `update_record`: a lifecycle move is a state change, and `set_state` is the step that
  // performs one — an `update_record` writing the same field would move the record without
  // the contract ever saying a lifecycle happened.
  const actions = [];
  const workflows = [];
  for (const entity of entities) {
    const machine = machines.get(entity.id);
    if (!machine) continue;
    const slug = entity.id.replace(/^entity-/u, '');
    const seen = new Set();
    for (const { to } of machine.transitions) {
      if (seen.has(to)) continue;
      seen.add(to);
      const id = `${slug}-to-${String(to).toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`;
      const label = STATE_VERBS.get(to) ?? `转为 ${to}`;
      actions.push({ id, label, entity: entity.name, type: 'run_workflow', workflowId: `${id}-flow` });
      workflows.push({
        id: `${id}-flow`,
        label,
        enabled: true,
        trigger: { type: 'record_command', entity: entity.name, actionId: id, label },
        steps: [{ id: `${id}-step`, type: 'set_state', field: 'status', to }],
      });
    }
  }
  report.actions = actions.length;

  // After the roles, because `roleIds` decides which §5 personas count as scoping at all,
  // and a Persona §4 never declared is not one of them.
  const surfaces = prdSurfaces(text, entities, new Set(Object.keys(payloadRoles)), machines, payloadRoles);
  report.surfaces = surfaces.report;

  const granted = new Set(Object.values(payloadRoles).flatMap(role => Object.keys(role.entities ?? {})));
  report.entitiesWithoutRole = payloadEntities.map(entity => entity.name).filter(entity => !granted.has(entity));

  // 授权期把结构上已经确定的声明写出来 —— 见 `lib/authored-declarations.mjs` 的头注。
  //
  // 这一步放在最后,在视图与角色都建好之后,因为它有一件事要读视图:`colorField` 指向的是
  // **视图自己已经在分组的那个字段**,而分组键是上面 `prdSurfaces` 刚写下来的。
  //
  // R13 的 A/B 双跑量到授权产物的 `options` 只占字段总数 7.4%(出厂 22.0%)、视图
  // `colorField` **0 个**(出厂 87 个),而渲染器认得这两样 —— 它只是从来没收到过。
  // 这一步补的是「结构已经把内容定下来」的那部分:转移图的顶点补成 `options`、
  // 视图已分组的列写成 `colorField`、恰好两个 date 列时的工期。**极性不在里面** ——
  // 3561 条标注上量到的逐字段全对率只有 89.6%,而半张着色正确的看板比不着色更糟。
  const authored = authoredDeclarations({
    entities: payloadEntities,
    ...(surfaces.views.length > 0 ? { views: surfaces.views } : {}),
  });
  report.authored = {
    colorFields: authored.colorFields.length,
    formulas: authored.formulas.length,
    // 沉默的地方要报出来,而不是悄悄不发。这是 `payload-help` 已经详述过 `rollup`/`formula`
    // 却仍然没人写的那个形状的另一面:一条 finding 点名到字段,比一段文档更可能被读。
    findings: authored.findings,
  };

  return {
    payload: {
      name: name ?? prdProductName(text) ?? 'PRD',
      audience,
      ...(locale ? { locale } : {}),
      entities: authored.entities,
      ...(Object.keys(payloadRoles).length > 0 ? { roles: payloadRoles } : {}),
      ...(surfaces.views.length > 0
        ? { views: authored.views ?? surfaces.views, navigation: surfaces.navigation }
        : {}),
      ...(actions.length > 0 ? { actions, workflows } : {}),
    },
    report,
  };
}
