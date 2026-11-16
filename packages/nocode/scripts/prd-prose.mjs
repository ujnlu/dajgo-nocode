// What a prose request states about its own domain, read rather than transcribed.
//
// This family of requests carries a stable nine-section skeleton, and three of those
// sections are machine-readable without being tables:
//
//   §3  核心对象与关系      `<label>：<field>、<field>、…` — objects and their fields
//   §6  状态、规则、权限     `<label>状态：<state>、<state>、…` — one lifecycle per object
//   评测访问契约            `| 角色 | 登录标识 | … | 预期落点 |` — roles, ids and landings
//
// Keyed on the section's own heading vocabulary and on the shape of the line, never on a
// product, an entity or a field name: the same three readers run over a memorial portal
// and a vehicle-gate console. Each carries an English spelling as well, for the same
// reason `prd-payload` reads `| 字段 | 类型 |` and `| field | type |`.
//
// Two callers, which is why this is its own file and imports nothing: `prd-draft.mjs`
// compiles a payload out of it, and `request-fields.mjs` asks it how many fields the
// request declares for an entity when the request declares no tables to count.

// The section this reads, by what its heading says rather than by its number. `## 3.` is
// where this family of documents puts it and `sectionByHeading` prefers a match anywhere,
// so a request that numbers its sections differently — or does not number them — still
// resolves. English spellings included: the dialect is a shape, not a language.
//
// ## 「概念」这一支是后加的,而它是**人写的**评审稿的措辞
//
// 上面那十一个拼法全都是**生成的** PRD 的措辞:仓库里 17 份
// `docs/verification/justice-loop/runs/*/prd.md` 逐份命中 `## 3. 核心对象与关系`,因为它们
// 由同一个包写出来。一份 19k 字的 NightPOS 业务评审稿——真人写的——把同一节叫
// 「## 3. 业务概念与关系 / ### 3.1 核心概念」,于是 `objectSectionCandidates` 返回 0、
// `prd-payload --draft` 以 `NOCODE_PRD_RAW_PROSE_NO_DOMAIN` 退出 1,那一跑手写了 1300 行
// 载荷,`nocode budget` 记下的 brief→payload-lint 空档是 **3m42s,该次流水线最大单段**
// (全程 11m16s 里命令只占 2m32s)。
//
// 加的是**标题的同义词**,不是行的形状:声明段读什么(下面 `readDeclaringSection`)一个字
// 没放宽。`glossary` / `概念与术语` 收进来是因为这一族文档把口径表就放在那个标题下——
// 术语表和概念表在评审稿里是同一张表。
const CORE_OBJECT_HEADING =
  /(核心对象|核心实体|领域对象|业务对象|数据对象|数据模型|对象与关系|实体与关系|业务概念|核心概念|概念与术语|术语与概念|概念模型|概念与关系|core\s+(objects?|entities)|domain\s+(objects?|model|entities)|data\s+model|entities\s+and\s+relations|business\s+concepts?|concepts?\s+and\s+relations|glossary)/iu;
const RULES_HEADING =
  /(状态[、,]?\s*规则|规则[、,]?\s*权限|状态机|业务规则|states?\s*(,|、|and)\s*rules|rules\s*(,|、|and)\s*permissions|state\s+machines?)/iu;
// Matched against every heading rather than the first, because `## 9. 验收场景与评测入口`
// names the same thing one section earlier and carries no table: the access contract is
// the section that actually holds a login-bearing row, and `sectionsByHeading` returns
// each candidate so `prdAccessRoles` can take the one that does.
// 「访问入口」这一支是后加的,而它就是那一族 PRD 实际写的标题:`## 评测访问入口`。
// 上面三个中文变体一个都不是它的子串(评测**访问**入口 里没有「评测入口」),所以那张
// 「角色 | 登录标识 | 密码 | 预期落点」的表在这一族请求上从来没有被读到过——落点、标识和
// 口令三列一起丢,而载荷需要的正是这三列。
//
// 「交付协议」是第五支,而漏掉它的方式和上面那三支不一样:它不是**没命中**,是**命中了错的那一段**。
// 这一族请求用两个同级 `##` 谈评测:`## 9. 验收场景与评测入口` 在前,里面只有验收场景和一段
// 「**评测专用测试账号**」的**无序列表**;真正的凭据表格在后面的 `## 评测交付协议（非业务需求）`
// 之下。前一个标题里的「评测入口」是命中的,于是 `sectionsByHeading` 返回了一个 section ——
// 一个不含任何表格行的 section;而 `sectionsByHeading` 遇到同级 `##` 就 `close()`,所以那张表
// 落在**所有** section 之外,`prdAccessRoles` 一行都读不到,`evalAccess` 编译成 null,
// 交付出去的产品**根本没有那扇门**,而请求逐字印着账号和口令。
//
// 修的是**标题词汇**而不是**行的形状**:放宽到「列表也算」会读到 §9 里那条已被后面表格取代的
// 旧账号,登进不去的门比没有门更难查。表格解析器本体(`prdAccessRoles`)一直是对的。
const EVAL_HEADING = /(评测访问契约|评测访问入口|评测入口|访问入口|访问契约|评测转译|评测交付协议|交付协议|delivery\s+protocol|access\s+contract|evaluation\s+access|test\s+accounts?)/iu;

const HEADING = /^(#{1,6})\s*(.+?)\s*$/u;

/**
 * The lines under the first heading whose text matches, up to the next heading at the same
 * depth or shallower.
 *
 * Depth rather than "the next heading at all": §5 of one of these requests carries a
 * `###` sub-heading per module, and stopping at the first of those would have read one
 * module and called it the section.
 */
export function sectionByHeading(text, matcher) {
  const lines = String(text ?? '').split('\n');
  let start = -1;
  let depth = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const heading = HEADING.exec(lines[index]);
    if (!heading) continue;
    if (start >= 0 && heading[1].length <= depth) return lines.slice(start + 1, index);
    if (start < 0 && matcher.test(heading[2])) {
      start = index;
      depth = heading[1].length;
    }
  }
  return start >= 0 ? lines.slice(start + 1) : [];
}

/** Every section whose heading matches, in document order. See `EVAL_HEADING`. */
export function sectionsByHeading(text, matcher) {
  const lines = String(text ?? '').split('\n');
  const sections = [];
  let start = -1;
  let depth = 0;
  const close = index => {
    if (start >= 0) sections.push(lines.slice(start + 1, index));
    start = -1;
  };
  for (let index = 0; index < lines.length; index += 1) {
    const heading = HEADING.exec(lines[index]);
    if (!heading) continue;
    if (start >= 0 && heading[1].length <= depth) close(index);
    if (start < 0 && matcher.test(heading[2])) {
      start = index;
      depth = heading[1].length;
    }
  }
  close(lines.length);
  return sections;
}

// `A、B（f1、f2）、C` split into three, rather than five: a parenthesised list is one
// item's contents and splitting through it is what turns 「用户（员工、经销商经理、老板、
// 管理员）」 into four entities that do not exist.
export function splitOutsideBrackets(value, separators) {
  const parts = [];
  let buffer = '';
  let depth = 0;
  for (const character of String(value ?? '')) {
    if ('（(【[「『'.includes(character)) depth += 1;
    else if ('）)】]」』'.includes(character)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && separators.includes(character)) {
      if (buffer.trim()) parts.push(buffer.trim());
      buffer = '';
      continue;
    }
    buffer += character;
  }
  if (buffer.trim()) parts.push(buffer.trim());
  return parts;
}

const SENTENCE = /[。．.；;]/u;
const LIST_SEPARATORS = '、，,;；';
// 和 / 及 / 与 / 或 are list separators too, and only inside an item this has already
// split: splitting on them first would cut 「同患者结构，关联主患者」 in the wrong place.
// Applied second, they recover 休息和备注, 续费日期及教练私密备注, 视频或文档 and
// 到期日或重复到期日 — the last of which the delivered payload declares as two fields.
const CONJUNCTION = /(?:和|及|与|或|以及)/u;

// The lead-in that separates the sentence's subject from its list of fields. Everything up
// to and including it is prose about the entity; what follows is the enumeration.
const FIELD_LEAD =
  /^.*?(?:包含字段|字段包括|字段有|字段为|包含|包括|含有|具有|拥有|记录|记载|由)[:：]?/u;
// The same words, asked as "does this sentence have one at all" rather than "where".
const FIELD_LEAD_ONLY = /(?:包含字段|字段包括|字段有|字段为|包含|包括|含有|具有|拥有|记录|记载)/u;

// A sentence that states a rule rather than a field list, and states it with a modal.
// 「分为超级管理员（SUPER）和员工（STAFF），员工仅能处理客户相关操作，不能管理练习、食物、
// 见证或管理员」 splits into four items that all pass every per-item filter — 食物 and 见证
// are real entities of that same request, just not fields of this one. The modal is what
// says the sentence is about what somebody may do; two characters each, so 可 in
// 「可附带照片」 is untouched and only the unambiguous forms fire.
const RULE_SENTENCE = /不能|仅能|只能|无法|不可|不得|禁止|必须|应当/u;

// An item that is a clause rather than a field. Every one of these is a sentence
// connective or a modal, and each was measured taking a real false positive out of the
// eight-request set: 「可附带照片」, 「员工仅能处理客户相关操作」, 「不能管理练习」,
// 「存储于练习库中」, 「可登录访问个人区域」.
const CLAUSE_ITEM =
  /^(?:可|需|应|须|不|仅|只|由|被|每|所有|均|其|该|分为|存储|用于|供|通过|并|以便|属于|关联至)/u;
// A field label is a noun phrase. Twelve characters is the ceiling measured across the
// 11,073 field labels of the shipped corpus, where the 99.5th percentile is 9; the items
// this excludes in the eight-request set are all clauses that survived `CLAUSE_ITEM`.
const FIELD_LABEL_CEILING = 12;

/** The one test that says a token is a field label rather than a clause. */
export function isFieldLabel(item, excluded = new Set()) {
  const value = String(item ?? '').trim();
  // Format examples and explanatory annotations are not part of the label length.
  // Keep the original token so downstream drafting can still read its type/format.
  const label = value.replace(/[（(].*?[）)]/gu, '').trim();
  return label.length > 0
    && label.length <= FIELD_LABEL_CEILING
    && !CLAUSE_ITEM.test(value)
    && !RULE_SENTENCE.test(label)
    && !/[，,]/u.test(value)
    && !excluded.has(value)
    && !excluded.has(label);
}

// A lead-in word that turns out to be inside a field, and the tell that says so.
//
// `FIELD_LEAD` ends `…|记录|记载|由` and is applied with a lazy `^.*?`, so it strips
// everything up to the *first* occurrence anywhere in the sentence. 「请假记录：老人、开始
// 时间、结束时间、请假事由、家属签字、审批人、状态」 contains 由 inside 请假事由, four items
// in — so the line arrived as three fields and the entity shipped without 老人, 开始时间,
// 结束时间 or 请假事由: gone from the schema, the API, every form and every column, with
// every gate downstream still green because they measure the product against the payload.
// 护理记录 and 就诊记录 do the same thing with 记录, which is the more common label of the
// two.
//
// The tell is what the strip leaves behind. A real lead-in is followed by the first item
// (「包含：姓名、年龄」 → 「姓名、年龄」); one caught inside an item leaves the separator that
// item was followed by (「…请假事由、家属签字…」 → 「、家属签字…」). So a body that opens on a
// separator means the lead was not one.
const LEADS_INTO_A_SEPARATOR = new RegExp(`^\\s*[${LIST_SEPARATORS}]`, 'u');

// 顿号那一刀是**括号感知**的(`splitOutsideBrackets`),连词这一刀原来不是,而两刀切的是同
// 一段文字。于是 `包含SMTP配置（主机、端口、邮箱、应用密码、测试按钮）、警报配置（接收邮箱、
// 默认提醒天数、超支阈值模式和值）、应用设置（时区）` 里,第一刀正确地给出三个 item,第二刀
// 在第二个 item 的**括号内部**那个 `和` 上又切了一次 —— `警报配置（…超支阈值模式` 带着 `、`
// 被 `isFieldLabel` 丢掉,`值）` 活了下来。作者写下的是 `警报配置`,交付出去的是一个叫
// `值）` 的列,而 `警报配置` 一起消失。
//
// 修的是**同一条判据两份实现**:连词也只在括号外切。`到期日或重复到期日`(括号外的 `或`)
// 照旧切成两个字段 —— 那一条是 `CONJUNCTION` 存在的理由,它没有变。
const CONJUNCTION_CHARS = '和及与或';
function splitOnConjunction(item) {
  // `以及` 是两个字,`及` 是它的第二个字,所以按字符切之后 `以` 会作为残余留在前一段的尾巴上。
  // 先把 `以及` 归一成 `及`,判据仍然只是「这是不是一个连词字符」。
  const parts = splitOutsideBrackets(item.replace(/以及/gu, '及'), CONJUNCTION_CHARS);
  return parts.length > 1 ? parts : [item];
}

function fieldItems(sentence) {
  const lead = FIELD_LEAD.exec(sentence);
  const stripped = lead ? sentence.slice(lead[0].length) : sentence;
  const body = lead && LEADS_INTO_A_SEPARATOR.test(stripped) ? sentence : stripped;
  return splitOutsideBrackets(body, LIST_SEPARATORS)
    .flatMap(item => (CONJUNCTION.test(item) && item.length > 4 ? splitOnConjunction(item) : [item]))
    .map(item => item.replace(/^(?:和|及|与|或|以及)/u, '').replace(/等+$/u, '').trim())
    .filter(Boolean);
}

/**
 * The field labels one declaration line states, or `[]` when it states none.
 *
 * `excluded` is the set of labels that are something else in this document and would
 * otherwise arrive here as fields. It carries the roles: 「用户（员工、经销商经理、老板、
 * 管理员）」, 「角色：系统管理员、安全官员、指定员工、授权员工」 and 「管理员：分为超级管理员
 * 和员工」 each enumerate this request's own personas inside what reads exactly like a
 * field list, in three different requests. One rule, three false positives removed, and it
 * needs no vocabulary of its own — the personas are already named by the access contract.
 */
export function statedFields(tail, excluded = new Set()) {
  for (const sentence of String(tail ?? '').split(SENTENCE)) {
    const trimmed = sentence.trim();
    if (!trimmed || RULE_SENTENCE.test(trimmed)) continue;
    const items = fieldItems(trimmed).filter(item => isFieldLabel(item, excluded));
    // Two, not one. A single survivor is a sentence this failed to recognise as prose far
    // more often than it is an entity with exactly one stated field, and an entity with no
    // stated fields is a case the report already carries.
    if (items.length >= 2) return items;
  }
  return [];
}

// `<label>：<rest>`, bulleted or not, bold or not. The label is capped because a bullet
// whose whole first clause precedes a colon is a sentence, not a declaration.
// The cap is 24 characters of *label*, and a label that carries its own alias in
// parentheses -- `RequisicaoAbastecimento（加油请求）`, the shape a Portuguese or English
// system written up in Chinese uses on every object -- is a label plus an alias, not a
// sentence. Measured on a fleet console's five-object §3: four read and the fifth, the
// only one whose ascii name ran past 18 characters, vanished from the draft with nothing
// saying so. The alias form is capped at 40 each side; the bare form stays at 24.
const DECLARATION = /^(?:[-*+]\s*)?(?:\*\*)?((?:[^:：*（(]{1,40}[（(][^:：*）)]{1,40}[）)]|[^:：*]{1,24}?))(?:\*\*)?\s*[:：]\s*(.+)$/u;
// The lead-in of the run-on shape: one sentence naming every object, which three of the
// eight requests use instead of one line per object.
const ENUMERATION_LEAD =
  /^(?:核心对象|核心实体|主要对象|主要实体|领域对象|业务对象|核心表|主要表|数据表|对象|实体)(?:包括|包含|有|为|如下)?$|^(?:core\s+objects?|entities|domain\s+objects?)(?:\s+(?:include[sd]?|are))?$/iu;
// A declaration whose subject is the document talking about itself. 关系 is the relation
// summary this dialect writes under its object list; the rest are the same shape.
// 「关系约束」「关系概览」是同一句话的另外两种写法 —— 人写的评审稿把关系摘要放在
// `### 3.2 关系约束` 底下,生成的 PRD 把它写成 §3 里的一行 `关系：…`。同一个东西,同一条拒绝。
const NOT_AN_OBJECT = /^(?:关系(?:说明|约束|概览|一览|图)?|说明|备注|注意|其中|例如|注|relationships?|notes?|relations?)$/iu;
// `商户 1:N 门店；订单 N:1 桌台` —— 一条基数声明。`DECLARATION` 会把 `1:N` 里的冒号读成
// 声明的冒号,于是 `商户 1` 变成一个对象、`N 门店…` 变成它的字段。基数记号本身就是判据:
// 一个对象标签里不会出现 `1:N` / `N:1` / `1:1`。关系本体由 `statedRelations` 另读。
const RELATION_CARDINALITY = /(?<![\d.])[01NMn]\s*[:：]\s*[01NMn](?![\d.])/u;
// 声明段里的 `### 3.1 核心概念` / `#### 3.2 关系约束` —— 文档在说自己的结构,不是在声明对象。
// 判据是「剥掉章节号之后,这个标题说的是本段自己的名字」,词表就是 `CORE_OBJECT_HEADING`
// 与 `NOT_AN_OBJECT`,不新开一张。章节号先剥再判,因为 `### 3.3 订单` 仍然是一个对象标题。
const SECTION_NUMBER = /^\d+(?:[.、]\d+)*[.、]?\s+/u;

// A line that is nothing but a bold label, or a sub-heading, opens an object and the lines
// under it describe *it*. Without this the fourth shape in the set reads inside out: a
// vehicle-gate request writes `**车辆**` and then `- 车牌号：允许相同车牌存在多条登记。`, and
// every one of those bullets matched the declaration rule — so 车牌号, a field, arrived as
// the only entity in the document and 车辆 / 搜索历史 / 用户 arrived as nothing at all.
const OBJECT_HEADING = /^(?:(?:\*\*|__)((?:[^*_:：|（(]{1,40}[（(][^*_:：|）)]{1,40}[）)]|[^*_:：|]{1,24}))(?:\*\*|__)|#{1,6}\s+((?:[^#|（(]{1,40}[（(][^#|）)]{1,40}[）)]|[^#|]{1,24})))$/u;

// ## 概念表:声明段里的第五种形状
//
// 生成的 PRD 把域写成 `<标签>：<字段>、<字段>` 的行,人写的评审稿把它写成一张**两列**表:
//
//     | 概念 | 业务定义 |
//     | --- | --- |
//     | 商户（Merchant） | 签约主体,一个商户对应一份合同与一份账单口径… |
//
// `readDeclaringSection` 过去对 `|` 开头的行一律 `continue` —— 于是 NightPOS 那份评审稿的
// §3 明明逐行写着域,读出来是 0 个对象。第二列是**定义**不是字段,所以这条只长对象不长字段;
// 字段仍走 `ELABORATING_HEADINGS` 那条路从 §5 之类的段里补。
//
// ### 标定(见 docs/verification/justice-loop/prd-declaring-section-shape/)
//
// 正样本 `fixtures/nightpos-review/`(那份评审稿的形状复现)。12 行概念表,基准真值是
// `runs/j35-nightpos/payload.json` 交付的 17 个实体:
//
//   命中 9 —— 商户 门店 员工档案 任职关系 桌台 商品 订单 点单明细 酒瓶寄存
//   假阳 3 —— 平台方 / 数据范围 / 业务角色,三个都是**契约概念不是记录**
//   **精确率 9/12 = 75.0%,召回 9/17 = 52.9%**
//
// 负样本 17 份 `runs/*/prd.md`:**逐份零变化**。这不是巧合也不需要巧合——那 17 份的声明段里
// 一共 0 行以 `|` 开头,这条规则在它们身上没有可开火的输入。
//
// ### 为什么这条能进而 `<模块名>：字段、字段` 那条不能
//
// 后者在 `prd-declaring-section-shape/README.md` 里量过并否决:召回 18%、精确率 59%,而且
// 它在 13 份请求里的 7 份上开火,那 7 份**本来就有声明段**——纯风险零收益。这条相反:只在
// 一个标题已经自称是域的段里开火,吃的是那个段里**当前被静默丢弃**的行,不开火的那一侧是
// 退出 1。两个假阳性家族也不同:那条错在把「文件保存」「前端上传」当实体,这条错在把契约
// 概念当记录,而 `derive` 的报告会把无字段实体逐个点名给作者复核。
const CONCEPT_TABLE_HEAD = /^(概念|概念名|名词|术语|对象|实体|名称|concepts?|terms?|entit(?:y|ies)|objects?|names?)$/iu;
const CONCEPT_TABLE_DEFINITION = /^(业务定义|定义|说明|含义|口径|描述|释义|解释|business\s+definitions?|definitions?|descriptions?|meanings?)$/iu;
const TABLE_RULE = /^[\s|:-]+$/u;

/** `| a | b |` → `['a','b']`,两端的空格与加粗记号剥掉。 */
function tableCells(line) {
  return line.replace(/^\|/u, '').replace(/\|\s*$/u, '')
    .split('|').map(cell => cell.replace(/\*\*|__/gu, '').trim());
}

/** 表头行是不是「概念 | 业务定义」这一族的**两列**表头。 */
function conceptTableHeader(cells) {
  return cells.length === 2
    && CONCEPT_TABLE_HEAD.test(cells[0]) && CONCEPT_TABLE_DEFINITION.test(cells[1]);
}

/**
 * 概念表一行的第一格读成一个对象标签,读不出来时是 null。
 *
 * 尺子和 run-on 那一支逐条相同:剥加粗、拒 `NOT_AN_OBJECT`、裸标签超过 `FIELD_LABEL_CEILING
 * + 4` 就不是一个名字而是一句话;`商户（Merchant）` 这样的拉丁别名**留在标签上**,因为
 * `entityNaming` 正是从那里读出 ascii 名的,剥掉它就只剩 `Entity<n>`。
 */
function conceptLabel(cell) {
  const value = String(cell ?? '').replace(/^[-*+]\s*/u, '').trim();
  if (!value) return null;
  const parenthesised = /^(.+?)[（(](.+)[）)]$/u.exec(value);
  const bare = (parenthesised ? parenthesised[1] : value).trim();
  if (!bare || bare.length > FIELD_LABEL_CEILING + 4) return null;
  if (NOT_AN_OBJECT.test(bare)) return null;
  return parenthesised && LATIN_PARENTHETICAL.test(value) ? value : bare;
}

// 「这份文档在哪儿声明对象」这个问题的**候选小节**,显式化。
//
// 在这之前它不是一个概念,是一个常量:`prdProseObjects` 直接问 `sectionByHeading(text,
// CORE_OBJECT_HEADING)`,§3 既是**唯一**的答案也是**唯一**能被问的地方。两个独立缺陷共用这
// 个根因:
//
//   1. §3 不存在时(`internal-admin-system-base` 是用户原始文案,一个 `##` 都没有,
//      `prd_source_field: 用户原始文案`),整道题以 `NOCODE_PRD_NO_OBJECT_SECTION` 退出 1,
//      R16 那 133 行修复全在这道闸门的下游。
//   2. §3 只有一句 run-on 枚举时(`frappe-complex-03`),九个实体一个字段都没有,于是
//      `statedValueSets` 读遍全文找到的 `客户类型（个人/企业）` 无处可挂 —— 取值域读得到,
//      能挂的列不存在。
//
// 所以候选小节有**两种成员**,而这个区分是判据本身而不是实现细节:
//
//   declaring   §3。**只有它**能让一个对象存在。
//   elaborating §5 / §7 之类。**只能**给 declaring 已经声明过的对象补字段,一个新对象都不许
//               长出来。
//
// 为什么 elaborating 不能升级成 declaring —— 量过,写在下面 `ELABORATING_HEADINGS` 上面。
const OBJECT_SECTION_ROLE = Object.freeze({ declaring: 'declaring', elaborating: 'elaborating' });

// elaborating 段的标题词汇。**不是**「§3 之外再加一条平行旁路」:这些段进来的时候带着
// `elaborating` 这个角色,而 `prdProseObjects` 对这个角色只开放一件事(给已声明的对象补字段),
// 所以「哪儿声明对象」这个问题的答案仍然只有一个 —— §3。
//
// ## 为什么不能让它们也声明对象(量过,拒掉)
//
// 把 §5/§7 当 declaring 段跑过一遍(`probe-sections.mjs`),五份 PRD 上读出来的是:
//   §5: 销售管理[7] 产品管理[4] 客户管理[3] … 公共区域[**37**] 管理后台[20]
//       README文档[4] 日历布局调整[3] 启动URL显示[0] 响应式布局[6] UI一致性[3]
//   §7: 登录页[5] 仪表盘[3] 销售添加页[8] 主页（/）[0] 分类页面（/categories/）[0]
// **41 个候选里 0 个是实体**,全部是模块名与页面名。精确率 0%。§5 的标题自己就说了它谈的是
// 「功能模块」,§7 说的是「页面与信息架构」;把模块当实体会让路由表、数据库和每一个生成页面
// 都多出一个叫 `公共区域` 的表,而它有 37 个「字段」。
const ELABORATING_HEADINGS =
  /(功能模块|功能清单|功能与模块|功能列表|页面与信息架构|信息架构|页面结构|features?|modules?|functional\s+modules?|information\s+architecture|pages?\s+and\s+)/iu;

// elaborating 段里,一行谈的是哪个已声明的对象:行首那个标签,把**模块后缀**剥掉之后,恰好
// 等于一个已声明的对象标签。
//
// 剥后缀这一步量过。出厂语料 417 个包、`d.app.entities` 里 1470 个实体:以 `管理` 结尾的实体
// label 有 **17** 个(1.16%),其中剥掉 `管理` 之后撞上**同包另一个**实体 label 的只有
// **1** 个(`smart-eldercare-platform` 同时声明 `床位` 与 `床位管理`)。也就是说
// 「`<X>管理` 里的 X 就是实体 X」这个方向上,语料自己给出的反例是 1/1470。
//
// 宽版后缀表(加上 `中心|列表|清单|维护`)在同一把尺子上是 40 个实体、2 个撞车 —— `研究中心`、
// `服务中心`、`分拣中心`、`待办/已办列表`、`材料清单`、`仪器维护` 都是**真实体**,剥掉后缀就
// 把它们改了名。所以后缀表只收「不可能是一个实体的完整名字」的那几个:`管理` / `模块` /
// `配置` / `页` / `页面` / `视图`。`设置` **不**收 —— `系统设置` / `费用设置` / `药品设置` /
// `照护配置` 在语料里都是实体,而 `frappe-light-c-only-02` 的 §3 自己就声明了一个叫 `设置`
// 的对象,`设置页面` 这一行剥掉 `页面` 之后正好落在它上面。
const MODULE_SUFFIX = /(管理|模块|配置|页|页面|视图)$/u;

// 一个 elaborating 段里,作者**逐字说了「字段」**的那个引导语。判据是那两个字的出现,不是一
// 张同义词表 —— 精确率逐级的量写在 `elaborateSection` 的文档里(88% → 100%)。英文拼法同理,
// 与这个文件其它读者一样(`| 字段 | 类型 |` 与 `| field | type |` 同时读)。
const FIELD_DECLARATION_LEAD =
  /(?:字段\s*(?:包括|包含|有|为|如下|清单|列表)?\s*[:：]?|包含字段|所含字段|以下字段|fields?\s*(?:include[sd]?|are|:))/u;

/**
 * 「这份文档在哪儿声明对象」——**唯一**的解析权威给出的答案,一段一个角色。
 *
 * §3 只是它的一个成员,而且是唯一带 `declaring` 角色的那个。导出是为了让报告能点名「这一份
 * 文档给出了哪几个候选段」,以及让测试能对**角色**下断言而不是对行为的副作用下断言。
 */
export function objectSectionCandidates(text) {
  const candidates = [];
  for (const lines of sectionsByHeading(text, CORE_OBJECT_HEADING)) {
    candidates.push({ role: OBJECT_SECTION_ROLE.declaring, lines });
  }
  for (const lines of sectionsByHeading(text, ELABORATING_HEADINGS)) {
    candidates.push({ role: OBJECT_SECTION_ROLE.elaborating, lines });
  }
  return candidates;
}

/**
 * The objects the request declares, each with the fields it states for them.
 *
 * Four line shapes, all four present in the eight-request set:
 *   `患者：阿拉伯语名、英语名、…`                       plain
 *   `- **客户（Client）**：包含全名、年龄、…`             bulleted and bold
 *   `核心对象包括：家庭（Household）、用户（User）、…`     one sentence, every object in it
 *   `**车辆**` then `- 车牌号：…`                        a bold label, its fields beneath it
 *
 * 段的来源是 `objectSectionCandidates` —— **一个**权威,两种角色。`declaring` 段(§3)读出对
 * 象;`elaborating` 段(§5/§7)一个对象都不许新增,只能给已声明的对象补它自己那一行里写下的
 * 字段。所以「哪儿声明对象」这个问题在这个文件里只有一处答得上来。
 */
export function prdProseObjects(text, { excluded = new Set() } = {}) {
  const objects = [];
  for (const { role, lines } of objectSectionCandidates(text)) {
    if (role === OBJECT_SECTION_ROLE.declaring) readDeclaringSection(lines, objects, excluded);
    else elaborateSection(lines, objects, excluded);
  }
  return objects;
}

// 一段散文把每个对象写成一句：「设备（geraete）：名称、类型、库存号…。检验与维护（pruefungen/
// wartungen）：类型、周期…。维修（reparaturen）：订单号…。」—— 一行里十二个声明。`DECLARATION`
// 是按行认的，于是整行只读出第一个对象（「设备」），它的字段尾巴里塞着另外十一个对象的全部文字，
// 而且一个提示都没有；实测一份设备台账 14 个对象丢 13 个，作者只好把整份载荷手写一遍。
// 只在一行里**至少两句**各自是声明形状时才按句拆开；单句的行照旧整行交给下面的判据。
// 标定（101 份请求）：只按 `。`/`；` 拆、只要两句是 `标签：尾巴` 就拆，会把「核心视图 VW_ORCAMENTO
// 包含字段：…」「规则：…」「折扣计算顺序：…」「关键字段：…」各读成一个对象，把「初始班次为
// 1=08:00-16:30」按时间里的冒号读成一个对象。所以一句要算作对象声明，还得像一条对象声明：
// 标签不是在说字段/规则/顺序/视图/说明，冒号后面不是一个数字（那是时间），并且要么带着
// 括号里的别名（`设备（geraete）`），要么尾巴是一张至少两项的清单。收窄后 11 份请求里
// 只剩真收益：设备台账 1→11、俱乐部与油漆店 1→9、ISG 档案 1→9、WhatsApp 客服 1→4。
const SPLIT_NOT_AN_OBJECT = /字段|规则|顺序|视图|说明|备注|逻辑|计算|流程/u;
function looksLikeObjectDeclaration(part) {
  const match = DECLARATION.exec(part);
  if (!match) return false;
  const label = match[1].replace(/^\*+|\*+$/gu, '').trim();
  const tail = match[2].trim();
  if (!label || NOT_AN_OBJECT.test(label)) return false;
  // 「实体包括：Exercício（年度）、CentroCusto（成本中心）…」一句列出全部对象，和一句一个对象
  // 的声明同样是拆句的依据——它前面那句「核心视图 … 包含字段：…」才是要跳过的。
  if (ENUMERATION_LEAD.test(label)) return (tail.match(/[、，,]/gu) ?? []).length >= 1;
  if (SPLIT_NOT_AN_OBJECT.test(label)) return false;
  if (/^\d/u.test(tail)) return false;
  const aliased = /[（(][^）)]+[）)]$/u.test(label);
  const listed = (tail.match(/[、，,]/gu) ?? []).length >= 2;
  return aliased || listed;
}
function isEnumerationSentence(part) {
  const match = DECLARATION.exec(part);
  return Boolean(match && ENUMERATION_LEAD.test(match[1].replace(/^\*+|\*+$/gu, '').trim()));
}
function splitRunOnDeclarations(line) {
  const parts = line.split(/(?<=[。；;])/u).map(part => part.trim()).filter(Boolean);
  if (parts.length < 2) return [line];
  const trimmed = parts.map(part => part.replace(/[。；;]$/u, '').trim()).filter(Boolean);
  // 两句以上各自像对象声明就拆；或者「实体包括：…」这样的枚举句不在句首——整行读会把它整个
  // 吞进前一句的字段尾巴里（「核心视图 … 包含字段：…。实体包括：Exercício…」正是这个形状）。
  const declared = trimmed.filter(looksLikeObjectDeclaration).length;
  const enumerationLater = trimmed.slice(1).some(isEnumerationSentence);
  if (declared < 2 && !enumerationLater) return [line];
  // 拆开之后只留像对象声明的句子：「规则：…」「预算数据 BalanceType=2」这类在整行读法里本来
  // 就埋在第一句的字段尾巴里，谁也读不到；拆出来单独交给下面的判据反而会长出一个「规则」对象。
  return trimmed.filter(part => looksLikeObjectDeclaration(part) || isEnumerationSentence(part));
}

function readDeclaringSection(lines, objects, excluded) {
  let open = null;
  // 概念表的行整行交给下面的表读者:`splitRunOnDeclarations` 按 `。；` 拆句,而第二列是一段
  // **定义散文**,拆开之后半句话会当成新的一行走进声明判据。
  let conceptTable = false;
  for (const raw of lines.flatMap(line => {
    const trimmed = String(line ?? '').trim();
    return trimmed.startsWith('|') ? [trimmed] : splitRunOnDeclarations(trimmed);
  })) {
    const line = raw.trim();
    // 空行结束一张 markdown 表,和 markdown 自己的规则一致。
    if (!line) { conceptTable = false; continue; }
    if (line.startsWith('|')) {
      if (TABLE_RULE.test(line)) continue;
      const cells = tableCells(line);
      if (conceptTableHeader(cells)) { conceptTable = true; open = null; continue; }
      // 两列以外的表(`| 角色 | 职责 | 数据范围 |`、`| 字段 | 类型 |`)不是概念表,而且它出现
      // 就说明上一张概念表已经结束了。
      if (!conceptTable || cells.length !== 2) { conceptTable = false; continue; }
      const label = conceptLabel(cells[0]);
      if (label && !objects.some(object => object.label === label)) {
        objects.push({ label, fields: [] });
      }
      continue;
    }
    conceptTable = false;
    const opener = OBJECT_HEADING.exec(line);
    if (opener) {
      const label = (opener[1] ?? opener[2]).trim().replace(SECTION_NUMBER, '').trim();
      if (!label || NOT_AN_OBJECT.test(label) || CORE_OBJECT_HEADING.test(label)) {
        open = null;
        continue;
      }
      open = { label, fields: [] };
      objects.push(open);
      continue;
    }
    if (line.startsWith('#')) continue;
    // A lifecycle line is `<label>：<value>、<value>` down to the character, so this reader
    // cannot tell it from an object by shape alone — and read as one it declares an entity
    // whose fields are that machine's states. `lifecycleDeclaration` is the shared
    // predicate; `prdProseLifecycles` next door takes the same lines and makes the state
    // machine the request was actually stating.
    if (lifecycleDeclaration(line)) continue;
    if (RELATION_CARDINALITY.test(line)) continue;
    const declaration = DECLARATION.exec(line);
    // Under an open object every line is about that object: a `<term>：<prose>` bullet
    // states `<term>` as one of its fields, and a bare sentence may still enumerate
    // several. Both go through the same filters an inline field list does.
    // Only a `<term>：<prose>` bullet or a sentence with a field lead-in. The rest of what
    // sits under a bold label is rules — 「车辆分类固定为住户、预约访客、…七类」 enumerates the
    // *values* of one field and 「支持按完整车牌、后四位、…检索」 enumerates search keys, and
    // both split into perfectly plausible short nouns. A draft is read as a starting point,
    // so a field it does not state costs a line of authoring and a field it invents costs a
    // column in the database.
    if (open) {
      const stated = declaration
        ? [declaration[1].replace(/^\*+|\*+$/gu, '').trim(), ...statedFields(declaration[2], excluded)]
        : (FIELD_LEAD_ONLY.test(line) ? statedFields(line, excluded) : []);
      for (const field of stated) {
        if (!isFieldLabel(field, excluded) || open.fields.includes(field)) continue;
        open.fields.push(field);
      }
      continue;
    }
    if (!declaration) continue;
    const label = declaration[1].replace(/^\*+|\*+$/gu, '').trim();
    const tail = declaration[2].trim();
    if (!label || NOT_AN_OBJECT.test(label)) continue;
    if (!ENUMERATION_LEAD.test(label)) {
      objects.push({ label, fields: statedFields(tail, excluded) });
      continue;
    }
    // The run-on shape. Only the first sentence: what follows it is the relation summary
    // ("关系：计划账单可关联账户或负债"), which names every object again inside prose.
    for (const item of splitOutsideBrackets(tail.split(SENTENCE)[0] ?? '', LIST_SEPARATORS)) {
      const parenthesised = /^(.+?)[（(](.+)[）)]$/u.exec(item);
      const name = (parenthesised ? parenthesised[1] : item).trim();
      if (!name || name.length > FIELD_LABEL_CEILING + 4 || NOT_AN_OBJECT.test(name)) continue;
      // The parenthetical is either this object's ascii spelling or its field list, and
      // the difference is whether it is one word or several items. `statedFields` decides,
      // and answers `[]` for 「（Household）」 — which is then read as a name below.
      const inner = parenthesised ? statedFields(parenthesised[2], excluded) : [];
      // The parenthetical is kept on the label only when it is the ascii spelling
      // `entityNaming` reads — 「交易（类型：支出/收入/付款）」 is neither a name nor a field
      // list, and carrying it would print the whole clause as the entity's title.
      const latin = parenthesised && LATIN_PARENTHETICAL.test(item);
      objects.push({ label: latin ? item : name, fields: inner });
    }
  }
}

/**
 * 一个 `elaborating` 段给**已声明的**对象补字段。新对象一个都不长。
 *
 * 三条判据,全部是结构:
 *
 *   1. 行首标签剥掉 `MODULE_SUFFIX` 之后**恰好等于**一个已声明的对象标签。等于,不是包含 ——
 *      「包含」这个方向 R16 量过并拒掉了(`prose-domain.mjs` 文件头第 1 条:精确率 76.4%)。
 *   2. 冒号后面那一段**逐字写着「字段」**(`FIELD_DECLARATION_LEAD`)。
 *   3. 剩下的每一项过 `isFieldLabel`,并且这个对象还没有这个字段。
 *
 * ## 第 2 条为什么是「逐字写着字段」而不是 `FIELD_LEAD_ONLY`,以及这两级各自的假阳性
 *
 * §3 判断「一个开着的对象下面这句话在不在列字段」用的是 `FIELD_LEAD_ONLY`(含 `包含`/`包括`/
 * `记录` 等十一个词)。在 §3 里那是对的:那一段的**标题**已经说了它谈的是核心对象,一个开着的
 * 对象下面的 `包含…` 只能是字段。§5 的标题说的是「功能模块」,同一个谓词在那里读到的是别的
 * 东西。三级判据,五份 PRD 上逐级量过:
 *
 *   判据                              命中行  真字段  假阳性  精确率
 *   只要第 1 条(标签落在已声明对象上)    17     17     30     36%
 *   第 1 条 + `FIELD_LEAD_ONLY`         5      14      2     88%
 *   第 1 条 + `FIELD_DECLARATION_LEAD`  2      16      0    100%
 *
 * 中间那一级的两个假阳性是同一行:§5 的
 * `- **报价存档（Teklif Arşivim）**：仅Kurucu和Developer可见,个人报价存档,包含新报价表单和
 * 报价列表。` —— `包含` 后面跟的是**两块界面**(左侧表单、右侧列表),而它和一个字段列表逐字符
 * 同形。第一级那 30 个假阳性是操作:`销售添加`/`销售列表`/`销售详情`/`销售编辑`/`销售取消`/
 * `销售导出`/`销售区域筛选` 七个,`产品列表`/`产品搜索`/`产品添加/编辑/删除`/`员工特殊价格设置`
 * 四个,`客户创建/编辑/删除`/`客户搜索` 两个,`经销商列表`/`经销商添加/编辑/删除` 两个,
 * `用户列表`/`用户添加/编辑/删除`/`待审批用户管理`/`员工在线状态显示` 四个,
 * `多图上传`/`灯箱浏览`/`删除` 三个,以及 §7 的 `新报价表单`/`报价列表` 两个。
 *
 * 取第三级。代价是 `- 设置页面：包含SMTP配置（…）、警报配置（…）、应用设置（时区）` 这一行
 * 的两个真字段读不到 —— 它写的是 `包含` 而不是 `字段包括`。少认一个字段是作者补一行,认错
 * 一个字段是数据库里多一列、表单上多一个输入框、而每一道下游门都是绿的,因为它们拿产物比
 * 载荷。目标是 0 假阳性,方向就只有这一个。
 *
 * `frappe-complex-03` 的 §5 一行都不命中(它没有一行说「字段」),所以那道题的
 * `客户类型（个人/企业）`/`信用卡（单次/分期）` 仍然报进 `report.toAuthor.valueSetsUnstated`,
 * 而不是凭一个括号造一列。
 */
function elaborateSection(lines, objects, excluded) {
  if (objects.length === 0) return;
  const known = new Map();
  for (const object of objects) {
    const bare = bareLabel(object.label);
    if (bare && !known.has(bare)) known.set(bare, object);
  }
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('|') || line.startsWith('#')) continue;
    if (lifecycleDeclaration(line)) continue;
    const declaration = DECLARATION.exec(line);
    if (!declaration) continue;
    const label = declaration[1].replace(/^\*+|\*+$/gu, '').trim();
    if (!label || NOT_AN_OBJECT.test(label)) continue;
    const stripped = MODULE_SUFFIX.test(label) ? label.replace(MODULE_SUFFIX, '') : label;
    const owner = known.get(stripped) ?? known.get(bareLabel(stripped));
    if (!owner) continue;
    const tail = declaration[2].trim();
    // 第 2 条。作者逐字说了「字段」,才读这一行的 items。
    if (!FIELD_DECLARATION_LEAD.test(tail)) continue;
    for (const field of statedFields(tail, excluded)) {
      if (!isFieldLabel(field, excluded)) continue;
      if (alreadyStated(owner.fields, field)) continue;
      owner.fields.push(field);
    }
  }
}

// 这个对象是不是已经有这一列了。
//
// **不是**字符串相等。相等这一条把四个重复列放进了产物,四个全部来自同一份文档用两种拼法写
// 同一个字段:§3 写 `类别` / `频率` / `出生日期`+`去世日期` / `YouTube 视频链接`,§5 写
// `类别（下拉）` / `频率（月/双周/年/一次性）` / `出生/去世日期` / `YouTube 链接`。相等判据下
// 这是八列,而作者写的是四个字段 —— 数据库里两列 `类别`、表单上两个下拉框,而下游每一道门都是
// 绿的,因为它们拿产物比载荷。四个重复列里三个还带着括号取值域,所以这不是「多一列没用的」,是
// 「取值域挂在了那个复制品上」:`频率` 保持 text,`频率（月/双周/年/一次性）` 成了 select。
//
// ## 三条判据,以及被量过之后**拒掉**的那一条
//
// 答案键:出厂语料 417 个包、`d.app.entities` 里同一个实体内的 **42,229** 个字段标签对 ——
// 同实体内的两个不同标签,语料自己说它们是**两列**,所以任何在这上面命中的判据都是假阳性。
//
//   1. 去掉括号注释之后相等(`频率（月/双周/年/一次性）` 与 `频率`)。§3 的 `isFieldLabel` 早就
//      用 `bareLabel` 量长度,所以「括号是注释而不是标签的一部分」在这个文件里已经是判据。
//      42,229 对上假阳性 **0**(相等的对已被排除在分母外)。
//
//   2. **拒掉:「一方是另一方的整串前缀或后缀」。** 42,229 对上 **93 个假阳性(0.220%)** ——
//      `运单.发件人` 与 `运单.发件人电话`、`车辆.司机` 与 `车辆.司机电话`、`首页轮播.标题` 与
//      `首页轮播.副标题`、`关键结果.目标` 与 `关键结果.目标值`、`路线图功能.功能` 与
//      `路线图功能.功能状态`,每一对都是语料自己声明的**两列**。合并它们就是把一列删掉,而删
//      掉的那一列在表单上、在 API 上、在种子数据里都消失,没有任何一道门会说话。
//
//   2'. **取:同一条判据按空白分段逐段问,并且要求段数相同。** `YouTube 链接` 与
//      `YouTube 视频链接` 都是两段,`YouTube` 逐字相同、`链接` 是 `视频链接` 的后缀 ⇒ 同一列。
//      而 `发件人` 与 `发件人电话` 各只有一段,段数虽同但那一段就是整串,于是退化成第 2 条 ——
//      所以还要求 `A.length >= 2`:**一个不含空白的标签这条规则不管**,交给第 1 条或者放行。
//      42,229 对上假阳性 **0(0.0000%)**。分段是结构(作者自己打的那个空格),不是词汇。
//
//   3. 斜杠把它切开、每一段补上共用的尾巴之后,每一段都已经被声明过
//      (`出生/去世日期` → `出生日期` + `去世日期`,两个 §3 都声明了)。
//
// 判不出来就**让它进来**并且原样保留 —— 这个函数的方向是「拦掉证明得了是重复的那些」,不是
// 「猜哪些像重复」。
function alreadyStated(fields, candidate) {
  const bare = bareLabel(candidate);
  for (const field of fields) {
    const existing = bareLabel(field);
    if (existing === bare || field === candidate) return true;
    if (sameSegmentwise(existing, bare)) return true;
  }
  // `出生/去世日期` —— 一个斜杠序列共用尾巴的缩写。展开之后每一段都已声明,才算重复。
  const expanded = slashExpansion(bare);
  return expanded.length > 0
    && expanded.every(one => fields.some(field => bareLabel(field) === one));
}

// 判据 2'。段数相同、每一段相等或互为前后缀、且至少有一段不相等(否则两串就是同一串),并且
// **至少两段** —— 一段的情况退化成被拒掉的第 2 条,见 `alreadyStated` 的注释。
function sameSegmentwise(left, right) {
  const a = left.split(/\s+/u).filter(Boolean);
  const b = right.split(/\s+/u).filter(Boolean);
  if (a.length < 2 || a.length !== b.length) return false;
  const affix = (x, y) => x.length >= 2 && y.length >= 2
    && (y.endsWith(x) || y.startsWith(x) || x.endsWith(y) || x.startsWith(y));
  return a.every((part, index) => part === b[index] || affix(part, b[index]))
    && a.some((part, index) => part !== b[index]);
}

// `出生/去世日期` → `['出生日期', '去世日期']`。共用**最后一段**的尾巴,这是这一族 PRD 写
// 「两个日期」的缩写法;它和一个真字段 `关联账户/负债`(两个不同的目标,不共用尾巴)的区别在于
// 展开之后每一段在不在已声明集合里,而那一句 `every` 在 `alreadyStated` 里。这里只负责给出
// **一种**候选展开,给不出就是空数组 —— 给出每一种切法会让这个函数去猜,而它不猜。
//
// 尾巴的长度由第一段定:`出生/去世日期` 里 `出生` 两字,所以尾巴是 `去世日期` 去掉头两字的
// `日期`。`关联账户/负债` 里 `关联账户` 四字而 `负债` 只有两字,`last.length <= head.length`
// 直接返回空 —— 那是两个目标而不是一个共用尾巴的缩写。
function slashExpansion(label) {
  const parts = splitOutsideBrackets(label, '/／');
  if (parts.length < 2) return [];
  const head = parts[0];
  const last = parts[parts.length - 1];
  if (head.length === 0 || last.length <= head.length) return [];
  const tail = last.slice(head.length);
  if (tail.length < 2) return [];
  return parts.map((part, index) => (index === parts.length - 1 ? part : `${part}${tail}`));
}

// `客户（Client）` / `Household (household)` — the ascii spelling a request puts beside its
// own label. 16 of the 55 objects in the eight-request set carry one, and it is always the
// name the delivered payload used.
export const LATIN_PARENTHETICAL = /[（(]\s*([A-Za-z][A-Za-z0-9 _-]{1,40})\s*[）)]/u;

export function pascal(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/gu, '')
    .split(/[^A-Za-z0-9]+/u)
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');
}

/** The label with any parenthetical stripped — 「客户（Client）」 reads back as 「客户」. */
export function bareLabel(label) {
  return String(label ?? '').replace(/[（(].*?[）)]/gu, '').trim() || String(label ?? '').trim();
}

// `| 角色 | 登录标识 | 密码 | 预期落点 | 预置演示数据 |` — the access contract every request
// in this family closes with. The login's local part is the role id the delivered payloads
// used verbatim in 13 of the 17 roles across the set (`eval.technician@` → `technician`),
// and the landing column is the page that role must open on — the one thing a whole-page
// refusal contradicts, and the defect two of these runs spent a `redomain` round on.
const CONTRACT_ROW = /^\|(.+)\|\s*$/u;
const LOGIN = /`?\s*([A-Za-z0-9._+-]+)@[A-Za-z0-9.-]+\s*`?/u;
const SEPARATOR_ROW = /^\|[\s:|-]+\|$/u;

// `- login_identifier: eval.admin@example.test` — the same access contract written as one
// key per line instead of one row per role.
//
// The fifth recurrence of one defect. `declareEvalAccess` in `scaffold.mjs` records the
// first four, and all four fixed the *table* branch: the table got read, the conversion was
// made single, accounts got bound to declared roles, the entry address came along. A
// request that states the identical three facts (identifier, passcode, landing) as
// `- key: value` lines is read by none of it — `CONTRACT_ROW` demands a leading and
// trailing `|`, so this dialect yields no role, `prdEvalAccess` returns null, and
// `domain-plan.mjs` synthesizes `identifier = <role id>` with a digest-derived passcode.
// The reviewer types the account the request published and is refused. That is the same
// delivered failure the memorial portal filed, against a different dialect.
//
// Keyed on the ascii key names the dialect writes, never on «a line containing an @». That
// distinction is the whole reason `prd-eval-delivery-protocol-heading.test.mjs` reads rows:
// a request in that family carried a **superseded** account list
// (`- 管理员账号：legacy.admin@…`) in an earlier section, and a line-shaped reader would
// have shipped a door onto it. `管理员账号` is not one of these keys, and this branch only
// speaks when the table produced nothing at all — two locks, because one was not enough
// the last four times.
const CONTRACT_KEY =
  /^(?:[-*+]\s*)?(?:\*\*)?\s*(role|login_identifier|login_id|username|account|password|passcode|expected_landing|landing)\s*(?:\*\*)?\s*[:：]\s*(.+)$/iu;

/** The roles a `- key: value` access contract names, used only when no table stated any. */
function keyedAccessRoles(lines) {
  const roles = [];
  const taken = new Set();
  let pending = null;
  const flush = () => {
    if (!pending?.identifier) { pending = null; return; }
    const login = LOGIN.exec(pending.identifier);
    if (!login) { pending = null; return; }
    const local = login[1].replace(/^eval\./u, '');
    const id = local.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '') || 'role';
    if (!taken.has(id)) {
      taken.add(id);
      roles.push({
        id,
        label: pending.label || id,
        identifier: login[0].replace(/`/gu, '').trim(),
        passcode: pending.passcode ?? null,
        landing: pending.landing ?? null,
      });
    }
    pending = null;
  };
  for (const raw of lines) {
    const keyed = CONTRACT_KEY.exec(raw.trim());
    if (!keyed) continue;
    const key = keyed[1].toLowerCase();
    const value = keyed[2].replace(/`/gu, '').trim();
    if (!value) continue;
    // A second identifier opens a second account. The dialect has no row boundary, so the
    // identifier is the boundary — everything keyed after it belongs to it.
    if (/^(login_identifier|login_id|username|account)$/u.test(key)) {
      if (pending?.identifier) flush();
      pending = { ...(pending ?? {}), identifier: value };
      continue;
    }
    pending ??= {};
    if (key === 'role') pending.label = value;
    else if (key === 'password' || key === 'passcode') pending.passcode = value;
    else pending.landing = value;
  }
  flush();
  return roles;
}

/** The roles the access contract names, in the order it names them. */
export function prdAccessRoles(text) {
  const lines = sectionsByHeading(text, EVAL_HEADING).flat();
  const roles = [];
  const taken = new Set();
  for (const raw of lines) {
    const line = raw.trim();
    if (!CONTRACT_ROW.test(line) || SEPARATOR_ROW.test(line)) continue;
    const cells = line.slice(1, -1).split('|').map(cell => cell.trim());
    if (cells.length < 2) continue;
    const login = LOGIN.exec(cells[1] ?? '');
    if (!login) continue;
    const label = cells[0].replace(/`/gu, '').trim();
    if (!label) continue;
    // `eval.admin` → `admin`; anything else keeps its whole local part. Both are ascii
    // already, which is the reason this column is the id source rather than the label.
    const local = login[1].replace(/^eval\./u, '');
    const id = local.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '') || 'role';
    if (taken.has(id)) continue;
    taken.add(id);
    // 第 2、3 列就是那张表的另外两句话:标识本身,和口令。此前只取了 id、label 和落点,
    // 而 PRD 写这张表的目的正是「审阅者照着这两列登进去」——一份交付被判「指定评测账号
    // 无法按要求登录」,而登录标识和密码一直印在同一行里,只是没人读第 3 列。
    const passcode = (cells[2] ?? '').replace(/`/gu, '').trim() || null;
    roles.push({
      id,
      label,
      identifier: login[0].replace(/`/gu, '').trim(),
      passcode,
      landing: (cells[3] ?? '').replace(/`/gu, '').trim() || null,
    });
  }
  // 表读出了账号,表就是权威的 —— 逐键那一支一个字都不看。这不是省事,是那份纪念馆请求的
  // §9 里还躺着一份被取代的账号清单,而「表在场时仍去读行」正是会把门装到它上面的那个改法。
  return roles.length > 0 ? roles : keyedAccessRoles(lines);
}

// `登录入口：\`/admin/login\`` — the address the same section tells a reviewer to open.
//
// It sits beside the credential table and under the same heading, so it is read by the same
// pass: a request that publishes an identifier and a passcode also publishes where to type
// them, and two of the three were being read. A delivered memorial portal answered
// `/sign-in` while the request said `/admin/login`; the credentials were refused *and* the
// address was wrong, and only one of those two is about credentials.
//
// A path, not a page: one leading slash, no scheme, no host, no query. Anything else is a
// sentence that happened to contain the word, and a door mounted on it would be a door
// nobody can reach — which is the failure this reader exists to end rather than to move.
//
// `[_\s-]*` between the words, because the `- key: value` dialect spells it `login_entry`
// and `\s*` does not match an underscore: the address was being dropped for the same
// requests whose credentials were, and a door at an address nobody was given is the other
// half of the same delivered failure.
const LOGIN_ENTRY =
  /^(?:[-*+]\s*)?(?:\*\*)?\s*(?:登录入口|登陆入口|登录地址|登录页(?:面|地址)?|后台入口|管理入口|评测入口|入口(?:路径|地址)|login[_\s-]*(?:entry|path|url|page)?|sign[-\s_]?in[_\s-]*(?:path|url|page)?|entry[_\s-]*(?:path|point|url)?)\s*(?:\*\*)?\s*[:：]\s*(.+)$/iu;
const ENTRY_PATH = /^\/[A-Za-z0-9._~\-/]*$/u;

/** The entry path the access contract names, or `null` when it names none. */
export function prdEvalLoginPath(text) {
  for (const raw of sectionsByHeading(text, EVAL_HEADING).flat()) {
    const entry = LOGIN_ENTRY.exec(raw.trim());
    if (!entry) continue;
    // The first token after the colon. The line is prose around one address —
    // 「登录入口：`/admin/login`（管理员）」 — and everything after the first whitespace or
    // bracket is that prose.
    const value = entry[1].replace(/`/gu, '').trim().split(/[\s（(，,。;；]/u)[0];
    const normalized = value.replace(/\/+$/u, '') || '/';
    if (!ENTRY_PATH.test(normalized)) continue;
    return normalized;
  }
  return null;
}

/**
 * The door this request declares, in the shape `domain-plan.mjs`'s `evalAccess()` accepts
 * from an author — `{ passcode, accounts: [{ identifier, role }], loginPath? }` — or `null`
 * when the request declares none.
 *
 * **One conversion, two branches.** `prdAccessRoles` reads the table; this turns the rows
 * into the contract key, and both of the two paths a delivery can take through this skill
 * consume it: `prd-draft.mjs` writes it into the `derive` payload (the `prd-payload --draft`
 * branch), and `scaffold.mjs` writes it onto the compiled contract (the `brief` → pack
 * mainline). It lives beside the reader rather than in either caller because a second copy
 * is exactly how the two branches came to disagree in the first place: the draft branch had
 * this logic and shipped the declared credentials, the mainline had none and shipped a
 * synthesized `identifier = role id` with a random passcode, and a reviewer holding the
 * request's own account got `UNAUTHORIZED` from a door that was working perfectly.
 *
 * `null` when the table states no passcode or no identifier: there is no door in that case
 * and the pipeline's own synthesized one is the right answer, which is what keeps every
 * product that never mentions accounts byte-for-byte unchanged.
 */
export function prdEvalAccess(text) {
  const roles = prdAccessRoles(text);
  const accounts = roles
    .filter(role => typeof role.identifier === 'string' && role.identifier)
    .map(role => ({ identifier: role.identifier, role: role.id }));
  const passcode = roles.map(role => role.passcode).find(Boolean) ?? null;
  if (!passcode || accounts.length === 0) return null;
  const loginPath = prdEvalLoginPath(text);
  return { passcode, accounts, ...(loginPath ? { loginPath } : {}) };
}

// `- **销售状态**：待处理、已交付、已取消等。` — one lifecycle per line, the subject in
// front of 状态. Five of the seven readable requests state at least one this way, and each
// of the five matched the states the delivered payload shipped.
const LIFECYCLE_LINE =
  /^(?:[-*+]\s*)?(?:\*\*)?(.{1,16}?)(?:状态|生命周期|流转|lifecycle|states?)(?:颜色|流转|值|说明)?(?:\*\*)?\s*[:：]\s*(.+)$/u;

/**
 * The states one lifecycle line enumerates, or fewer than two when the line is a sentence
 * that happened to contain 状态.
 *
 * Cut at the first comma, then split. This dialect writes the enumeration and then a
 * trailing clause about something else in the same sentence — 「待处理（灰色）、进行中
 * （蓝色）、已完成（绿色）、已交付（黄色），剩余余额始终红色」 — and a comma-separated
 * split reads 剩余余额始终红色 as a fifth state, which then reaches the contract as a
 * lifecycle value and draws a button. The enumerator here is 、 and /, never ，.
 */
function lifecycleStates(tail) {
  const enumerated = (tail.split(SENTENCE)[0] ?? '').split(/[，,]/u)[0];
  return [...new Set(splitOutsideBrackets(enumerated, '、;；/／')
    .map(state => state.replace(/[（(].*?[）)]/gu, '').replace(/等+$/u, '').trim())
    // No `CLAUSE_ITEM` here, which is the field reader's filter and the wrong one for a
    // value: 「活跃/不活跃」 is a two-state lifecycle and 不活跃 opens with the negation that
    // rule exists to drop, so the whole machine came back one state short and was skipped.
    // The comma cut above is what keeps a trailing clause out; a state only has to be a
    // short non-empty value.
    .filter(state => state && state.length <= FIELD_LABEL_CEILING))];
}

/**
 * The subject and states of a line that declares a lifecycle, or `null` for every other
 * line — the one predicate two readers have to agree on.
 *
 * They did not, and the disagreement cost a delivered run its whole state machine set. A
 * real procurement request wrote its lifecycles inside the object section, under a plain
 * 「状态定义：」 lead with no heading of its own:
 *
 *   入住申请状态：草稿、待回访、待审批、已批准、已驳回、已入住
 *
 * `prdProseObjects` reads that as `<label>：<field>、<field>` — because that is exactly
 * what it is, shape for shape — so the five lines arrived as five entities whose fields
 * were 草稿 and 待回访, they reached the route table, the database and five generated
 * pages, and `prdProseLifecycles` (reading only the rules section) answered `lifecycles:
 * 0`. The run threw the draft away and hand-authored 51 entities and 33 state machines
 * instead: 5m30s of one 15m run, its single largest turn.
 *
 * So the shape decides once, here, and both readers ask. A line is a lifecycle when its
 * subject ends in 状态/生命周期/流转 *and* its tail enumerates two or more short values —
 * 「状态说明：见附录」 is neither, and stays whatever the object reader makes of it.
 */
export function lifecycleDeclaration(line) {
  const match = LIFECYCLE_LINE.exec(String(line).trim());
  if (!match) return null;
  const subject = match[1].replace(/^\*+|\*+$/gu, '').trim();
  const states = lifecycleStates(match[2]);
  // Two states are a lifecycle; one is a sentence that happened to contain 状态.
  return subject && states.length >= 2 ? { subject, states } : null;
}

/**
 * The lifecycles the request states, keyed by the object label they name.
 *
 * Read from the rules section **and** the object section, because a request states them
 * in whichever one it has — the eight-request eval set writes them under 「## 6. 状态、
 * 规则、权限」 and the procurement request above writes them under 「## 4. 核心对象与
 * 关系」. Reading both is safe rather than greedy: a line only becomes a lifecycle when
 * its subject names an object this same draft is declaring, so a section full of prose
 * contributes nothing.
 *
 * Transitions are the declaration order read as a chain, which is what the order means in
 * every one of the five and is still a guess: the report names every entity whose
 * transitions came from here so the authoring turn reviews exactly those lines. States
 * without transitions would be worse — `forge` draws no lifecycle control at all for a
 * status field that declares none, so the product would ship the states as a dropdown.
 */
export function prdProseLifecycles(text, labels) {
  const known = new Map(labels.map(label => [bareLabel(label), label]));
  // Longest first, so 「入住登记状态」 resolves to 入住登记 rather than to 入住 where a
  // request declares both.
  const byLength = [...known.keys()].sort((left, right) => right.length - left.length);
  const lifecycles = new Map();
  const lines = [
    ...sectionByHeading(text, RULES_HEADING),
    ...sectionByHeading(text, CORE_OBJECT_HEADING),
  ];
  for (const raw of lines) {
    const declaration = lifecycleDeclaration(raw);
    if (!declaration) continue;
    const { subject, states } = declaration;
    // Exact first, then the longest declared label the subject opens with: 「账单批价状
    // 态：待批价、待审核、已审核、已驳回」 is 账单's machine written with the step in the
    // middle of the word, and a request that says so is stating a lifecycle rather than
    // introducing a 账单批价 the rest of the document never mentions again.
    // …and one more direction, where the object carries the noun the state line drops:
    // 「请假状态：待审批、请假中、…」 against a declared 请假记录. Only when exactly one
    // declared label opens with the subject — two of them and the request has not said
    // which machine this is, which is a line for the authoring turn rather than a guess.
    const opensWith = byLength.filter(label => label.startsWith(subject));
    const owner = known.get(subject) ?? known.get(bareLabel(subject))
      ?? known.get(byLength.find(label => subject.startsWith(label)) ?? '')
      ?? (opensWith.length === 1 ? known.get(opensWith[0]) : undefined);
    if (!owner || lifecycles.has(owner)) continue;
    lifecycles.set(owner, {
      states,
      transitions: states.slice(0, -1).map((from, index) => ({ from, to: states[index + 1] })),
    });
  }
  return lifecycles;
}

/**
 * Every spelling of a persona this request names, which is what tells a role enumeration
 * from a field list.
 *
 * 「用户（员工、经销商经理、老板、管理员）」, 「角色：系统管理员、安全官员、指定员工、授权
 * 员工」 and 「管理员：分为超级管理员（SUPER）和员工（STAFF）」 each enumerate this request's
 * own personas inside what reads exactly like a field list, in three different requests.
 * The access contract already names them, so this needs no vocabulary of its own — but it
 * needs *both* spellings of each row: 「Personel（员工）」 is bare-labelled `Personel` while
 * the object section writes 员工.
 */
// A field the request says may hold the same value twice.
//
// `fixtures` refuses a seed plan whose records repeat their identity — 「two records sharing
// one is a defect the fixtures gate fails」 — so a `primaryField` chosen on a column the
// request has already said is not unique is a guaranteed refusal plus a `redomain`, which
// is what one delivered run paid: 「车牌号：允许相同车牌存在多条登记」 is the first line under
// the entity, the draft picked 车牌号 anyway, and `fixtures --apply --reviewed` came back
// with three `repeats the identity` rows. `SKILL.md` names that exact scenario in its
// definition of `redomain`; the point of reading it here is that nobody should have to.
//
// The sentence, not the field: a permission verb plus a sameness word plus a plurality
// word. Read across the whole request rather than only §3, because a request states this
// wherever it states its rules (that run states it in both §3 and §6). Which *field* it is
// about is decided by the caller, from its own declared labels appearing in the sentence —
// so a sentence about something this entity does not declare cannot exclude anything.
const REPEATABLE_SENTENCE = new RegExp(
  '(?:允许|容许|支持|可以|可)[^。；;\\n]{0,16}'
  + '(?:(?:相同|同一|重复)[^。；;\\n]{0,12}(?:存在|出现|登记|录入|新增|提交|有|多条|多个|多笔|多次|重复)'
  + '|重复)',
  'u',
);
// The English half, written as its own alternative because the word order is the other way
// round: `duplicate plate numbers are allowed`, `may repeat`, `not unique`.
const REPEATABLE_SENTENCE_EN =
  /\b(?:duplicate|repeated?|non-?unique|not\s+unique)\b[^.;\n]{0,40}\b(?:allow|permitted|possible|ok)\w*\b|\bmay\s+(?:be\s+)?(?:repeat|duplicat)\w*/iu;

/**
 * Every label the request says may repeat, in the sentences that say so.
 *
 * `labels` is what the caller has declared — field labels, entity labels — so this can
 * only ever name something the payload already carries. A label is matched as a
 * contiguous substring of the sentence rather than by word overlap, the same rule the
 * request-coverage exemptions settled on after loose matching mis-exempted 2 of 26.
 */
export function prdRepeatableLabels(text, labels) {
  const found = new Map();
  const known = [...new Set([...labels].map(label => String(label ?? '').trim()).filter(Boolean))]
    // Longest first so 「车牌号」 is credited before 「车牌」 when a sentence carries both.
    .sort((first, second) => second.length - first.length);
  for (const sentence of String(text ?? '').split(/[。；;\n]/u)) {
    const line = sentence.trim();
    if (line === '') continue;
    if (!REPEATABLE_SENTENCE.test(line) && !REPEATABLE_SENTENCE_EN.test(line)) continue;
    for (const label of known) {
      if (!line.includes(label) || found.has(label)) continue;
      found.set(label, line.slice(0, 60));
    }
  }
  return found;
}

// A request with no evaluation-access table still names its personas, in the one section
// whose heading says so: 「## 5. 角色与访问」 followed by one bullet per role. The eight
// generated PRDs of the eval set all close with the table, so nothing here was ever
// exercised by them — and a real procurement request carries no table at all. The one in
// front of this change listed six roles in prose, `prdAccessRoles` answered none, and the
// draft shipped `roles: 0`, which `derive` reads as a single unrestricted `admin`: the
// delivered product would have had no permission boundary, and the run hand-authored six
// roles and 306 grants instead.
const ROLE_SECTION_HEADING = /(角色|人员分工|persona|\broles?\b)/iu;
// The bullet, and the two guards that keep a requirement list out of it. A line under
// 「角色管理」 in §3 reads `- **REQ-3.1.2** 角色管理：分别管理员和超级管理员`, which is the
// same shape as a role bullet and is a requirement about roles rather than one.
const ROLE_LINE = /^[-*+]\s*(?:\*\*)?([^:：*|]{1,20}?)(?:\*\*)?\s*[:：]\s*(.+)$/u;
const REQUIREMENT_LINE = /^[-*+]\s*(?:\*\*)?(?:REQ|需求|FR)[-\s.\d]/iu;
// What makes a label a person rather than a module. Written from the personas the corpus
// itself declares — 117 distinct role labels across the 416 packs — plus the latin words
// an English request uses for the same thing.
const PERSONA_LABEL =
  /(员|师|工|长|主管|经理|医生|护士|客户|用户|人员|教练|学生|家长|老板|商家|管理|admin|user|manager|staff|owner|client|guest|operator|viewer|coach|nurse|doctor)/iu;
// …and the half of that vocabulary that names a module instead. 权限管理 and 角色管理 both
// end in 管理 and both sit under a heading that says 角色, so the persona test alone reads
// a requirement list as a cast of six. A person is not a 管理/模块/设置/配置/功能.
const NOT_A_PERSONA = /(管理|模块|设置|配置|功能|流程|规则|说明|概述|范围)$/u;

/**
 * The roles a request states in prose, in the shape `prdAccessRoles` returns them, so the
 * draft's grants, default role and report need to know nothing about which one answered.
 *
 * `dictionary` is the corpus's role label→id index (117 labels over 416 packs), passed in
 * for the same reason the entity one is: an id invented here would reach the contract and
 * the persona header. What it cannot resolve gets `role<n>` and a line in the report —
 * never a second role's id with a digit stuck on the end, which is what a substring match
 * on 仓库管理员 produces (`admin2`, a name that says this role is the administrator).
 */
export function prdProseRoles(text, dictionary = new Map()) {
  const rows = [];
  for (const raw of sectionsByHeading(text, ROLE_SECTION_HEADING).flat()) {
    const line = raw.trim();
    if (!line || REQUIREMENT_LINE.test(line)) continue;
    const match = ROLE_LINE.exec(line);
    if (!match) continue;
    const label = match[1].replace(/^\*+|\*+$/gu, '').trim();
    if (!label || !PERSONA_LABEL.test(label) || NOT_AN_OBJECT.test(label)) continue;
    if (NOT_A_PERSONA.test(bareLabel(label))) continue;
    if (rows.some(row => row.label === label)) continue;
    rows.push({ label });
  }
  // Ids last, over the whole set, because "unique among this request's own roles" is a
  // property of the set rather than of one row.
  const claimed = new Map();
  for (const row of rows) {
    const bare = bareLabel(row.label);
    const latin = LATIN_PARENTHETICAL.exec(row.label)?.[1] ?? null;
    const exact = dictionary.get(bare) ?? dictionary.get(row.label) ?? null;
    const id = (latin && latin.toLowerCase().replace(/[^a-z0-9]+/gu, '')) || exact;
    if (!id || claimed.has(id)) continue;
    claimed.set(id, row.label);
    row.id = id;
  }
  let spare = 1;
  for (const row of rows) {
    while (!row.id) {
      const candidate = `role${spare}`;
      spare += 1;
      if (!claimed.has(candidate)) { claimed.set(candidate, row.label); row.id = candidate; }
    }
  }
  return rows.map(row => ({ id: row.id, label: row.label, landing: null }));
}

export function prdPersonaLabels(text) {
  const labels = new Set();
  // Both readers: a request with no access table names its personas in prose, and 「角色」
  // is then also a *field* on its 员工 object — the exclusion this feeds is what keeps the
  // two apart.
  const declared = prdAccessRoles(text);
  for (const role of (declared.length > 0 ? declared : prdProseRoles(text))) {
    for (const part of [role.label, bareLabel(role.label), ...splitOutsideBrackets(role.label, '/／')]) {
      const outer = String(part ?? '').replace(/[（(].*?[）)]/gu, '').trim();
      if (outer) labels.add(outer);
      const inner = /[（(]\s*([^）)]+)\s*[）)]/u.exec(String(part ?? ''));
      if (inner) for (const one of splitOutsideBrackets(inner[1], '/／')) labels.add(one.trim());
    }
  }
  return labels;
}

/** The title line of the request, which is what the product is called. */
export function prdTitle(text) {
  for (const line of String(text ?? '').split('\n')) {
    const heading = /^#\s+(.+?)\s*$/u.exec(line);
    if (heading) return heading[1].replace(/`/gu, '').trim();
  }
  return null;
}

// 产品名 —— `prdTitle` 是文档的标题,而标题的尾巴常常是文档类型而不是产品名。
// `prd-payload` 过去的缺省是字面量 `PRD`:宴策通那份 8781 行的 PRD 编译出来的产物,浏览器
// 标签、外壳标题、交付说明上印的都是「PRD」三个字母,而文档第一行就写着它叫什么。`prd-draft`
// 那一侧用了 `prdTitle`,拿到的是「… 产品需求文档」—— 好一点,但那五个字仍然印在每一页上。
//
// 剥空了就返回 null:一个只叫「产品需求文档」的标题说不出产品名,那时调用方自己的回落成立。
const DOCUMENT_KIND_SUFFIX = new RegExp(
  '(?:\\s|·|-|—|:|：)*(?:'
  + '产品需求文档|需求规格说明书|需求说明书|需求文档|产品文档|设计文档|规格说明|说明书'
  + '|product\\s+requirements?\\s+document|requirements?\\s+document|product\\s+spec(?:ification)?'
  + '|spec(?:ification)?|design\\s+doc(?:ument)?|PRD|MRD|RFC'
  + ')\\s*$',
  'iu',
);

export function prdProductName(text) {
  let title = prdTitle(text);
  if (!title) return null;
  // 尾巴会叠着写:「… 产品需求文档 PRD」。剥到不再变为止。
  for (let round = 0; round < 4; round += 1) {
    const stripped = title.replace(DOCUMENT_KIND_SUFFIX, '').trim();
    if (stripped === title) break;
    title = stripped;
  }
  return title.length > 0 ? title : null;
}
