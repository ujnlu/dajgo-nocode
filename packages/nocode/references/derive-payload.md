# Authoring a `derive` payload

> **Owns:** the decisions a `derive` payload has to take — fields, `entityPresentation`, `image` fields, polarity, `visualSystem` — and what each `derive` / `payload-lint` code is asking for.
> **Read when:** `brief` printed `INDUSTRY PACK UNDER-COVERS THIS REQUEST`, or `derive` / `payload-lint` printed a `NOCODE_*` code: read **the section that code names below**, not the file.
> **Never:** never read this whole file before the first `derive` (13,000 words, paid on every later turn), and never cap the fields a payload declares to make a gate quiet.

## Read by code, not whole

This file is 13,000 words, and a tool result stays in the context of every turn after it.
The two things a payload author needs before the first `derive` are short: the
**「First: is the payload already written?」** section right below (`prd-payload`,
`--draft`, `payload columns`), and `nocode payload derive` for the key list. Everything
else is a section that answers one refusal or warning, and every such message from
`derive-precheck` / `payload-lint` ends with 「展开写法见 … 的「<section>」」 naming it.
Open that section and no other. The index, so a code can be looked up without a scan:

| `derive` / `payload-lint` prints | Read |
| --- | --- |
| `NOCODE_FIELDS_TRUNCATED` (blocks; `--allow-field-loss` records a decision) | The pack has to carry the request, and often does not |
| `NOCODE_DECLARATION_STRUCTURAL_GAP` (blocks on `category`; `--allow-unstated-polarity`) | `NOCODE_DECLARATION_STRUCTURAL_GAP` — the second gate that refuses |
| `NOCODE_SEED_PLACEHOLDER_FIELDS`, `NOCODE_SEED_IDENTITY_UNWRITABLE`, `NOCODE_REQUIRED_CONTACT_UNSEEDED`, `NOCODE_IDENTITY_FIELD_*`, `NOCODE_RESERVED_FIELD_NAME`, `NOCODE_EVAL_ACCESS_SHAPE`, `NOCODE_DEFAULT_ROLE_MISPLACED`, `NOCODE_COMMAND_STATE_UNREACHABLE`, `NOCODE_TRANSITION_GRAPH_DEFECT`, `NOCODE_VIEW_VERB_UNDRAWABLE`, `NOCODE_ACTION_VALUES_NOT_EXECUTED` | The shapes `derive` refuses, before you send it |
| `NOCODE_LIFECYCLE_AMBIGUOUS`, `NOCODE_ROLLUP_WHERE_INERT` | A closed list's values carry their polarity, and a view says which column colours it |
| `NOCODE_SCHEDULE_AMOUNT_NOT_NUMERIC` | A closed list's values carry their polarity, and a view says which column colours it |
| `NOCODE_CHARTS_NOT_DRAWN`, `NOCODE_SURFACE_KIND_UNDECLARED`, `NOCODE_QUERY_ID_RENAMED_REFERENCE` | A Dashboard's figures are declared, or they are guessed |
| `NOCODE_QUERY_DEFINITION_NESTED`, `NOCODE_WHERE_CLAUSE_UNREADABLE` | `queries` 是平的，不要自己写 `definition` |
| `NOCODE_DOCUMENT_ROLES_UNSAID`, `NOCODE_EXPORT_SURFACE_UNDECLARED` | Record documents, reports and post-save navigation |
| `NOCODE_WORKFLOW_VALUES_UNRESOLVABLE`, `NOCODE_WORKFLOW_RECORD_UNWRITABLE`, `NOCODE_WORKFLOW_RECORD_FIELD_UNKNOWN`, `NOCODE_WORKFLOW_RECIPIENTS_UNRESOLVABLE`, `NOCODE_TRANSITION_CLAIMS_RESULT_WITHOUT_EFFECT` | Durable state-change records |
| `NOCODE_LIMIT_COLUMN_UNENFORCED` | A declared ceiling needs a rule that reads it |
| `NOCODE_APPROVAL_STATED_NOT_DECLARED`, `NOCODE_APPROVER_COLLECTED_AS_TEXT` | 审批是自己的一条边 |
| `NOCODE_VISUAL_SYSTEM_UNCOMPILABLE`, `NOCODE_FONT_FAMILY_NOT_FETCHED` | 产品自己的调色板与字体：`visualSystem` |
| `NOCODE_EVAL_LANDING_*` | 评测协议的落点压过 `roleLandingViews` |
| `NOCODE_NO_IMAGE_FIELD` / `NOCODE_CONFIGURATION_PHOTOGRAPH` | Images are record data, not decoration / 图片完整显示 |
| `NOCODE_DERIVED_OBJECT_UNREAD` | A field the product computes is `derived`, not an input |
| `NOCODE_REQUIRE_FIELDS_DERIVED` / `NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID` | `requireFields` 只认存进库的列 / A terminal edge may require the column that explains it |
| `NOCODE_AMOUNT_CEILING_UNSAID` | A child row that spends a parent budget |
| `NOCODE_AUDIT_ENTITY_INSTEAD_OF_ACTIVITY` | The audit trail is a view flag, not an entity you declare |
| `NOCODE_LINE_ITEM_VIEWS_DILUTE_NAV` | A line item is reachable without a nav entry |
| `NOCODE_AUTONUMBER_FORMAT_NOT_AN_OBJECT` | `autonumberFormat` 是一个对象，不是一段模板 |
| `NOCODE_TRANSLATION_SLOTS_INCOMPLETE` | 一份译表是十一格，不是文档里列出的那四格 |
| `NOCODE_ASSIGNMENT_STAMPS_RELATION` | `assignment` 盖不到关系列上 |
| `NOCODE_REPEATING_IDENTITY_IS_A_RELATION_TARGET` | A repeating identity cannot be a relation target |
| `NOCODE_RELATION_TARGET_UNREADABLE` | 一个角色能新建的记录，它必填的每一格都要选得出来 |
| `NOCODE_CHILD_CREATE_UNGRANTED` | 一个角色能新建的宿主记录，它的明细谁来建 |
| `NOCODE_MODULE_SHAPED_LABEL` | The label is the product's language; the `name` is the request's |
| `NOCODE_INTEGRATION_KIND_CONTRADICTS_SCAFFOLD` | `integrations[].kind` is what the runtime dispatches on |
| `NOCODE_SUBJECT_READ_NARROWED`, `NOCODE_GRANT_NOT_EVALUABLE`, `NOCODE_OWNERSHIP_SCOPE_MISSING`, `NOCODE_PAGE_SUBJECT_AMBIGUOUS`, `NOCODE_NAVIGATION_UNGROUPED`, `NOCODE_EVAL_SUBJECT_ID_INVENTED`, `NOCODE_INTERACTION_GAP_LIKELY` | First: is the payload already written? (the message itself carries the fix) |
| `NOCODE_ROLE_DENIAL_CONTRADICTED` | 角色表说这个角色做不到的事，payload 不能授给它 |

A code not in this table carries its whole fix in its own `fix` line. The sections are
the judgement behind each code, and they were written after measured runs; none of
them changes the first action of a payload that `derive` accepts.

This is the one authoring turn in the flow, and everything it decides — fields,
`entityPresentation`, `image` fields, `imagery` — is decided here or not at all. Routed
from SKILL.md's progressive context routing table.

**This file is the judgement, not the key list. `nocode payload derive` is the key list** —
forge's own payload contract, printed whole: every key, the field `types`, both `roles`
spellings, and the `actions` / `workflows` / `queries` grammar, including the four things
this file does not state anywhere below (an action's `type` and `workflowId`, a
`set_state` step's `field` and `to`, the `permissions` shape inside a list-form role, and
the legal View `type` names). Type it first; it costs no round trip and touches no root.
A measured run could not — the command did not exist, this file was what `derive --help`
pointed at, and the four answers were read out of `derive-domain.mjs` and
`contract-commands.mjs` instead: eight minutes of `rg` before the authoring turn it was
supposed to precede, on a run whose whole pipeline cost two.

## First: is the payload already written?

A generated PRD states its own domain in tables — `### <label> · \`entity-x\`` sections with
a `| 字段 | 类型 | 必填 | … |` table under each, §9's state machines, §4's personas and the
entities §5 routes to them. `nocode prd-payload <prd.md> --out domain.json` compiles those
into a payload, and on the 59-module 宴请酒店 PRD below that is 38 entities, 791 fields, 30
state machines, 8 roles and 95 lifecycle actions, in under a second, with nothing to
transcribe. It refuses a prose request outright (`NOCODE_PRD_NOT_TABULAR`) rather than
producing an empty domain, so trying it costs nothing.

**A prose request states its domain too, and `--draft` reads it.** `prd-payload` refuses
prose because a payload compiled from a document that states no domain is a domain quietly
missing 38 entities — that reasoning holds, and it left every request a person actually
writes with no deterministic path at all. Measured over the eight PRDs of one evaluation
set (医疗实验室 / 经销商销售 / 事件上报 / 健身教练 / 个人预算 / 家庭开支 / 数字纪念馆 /
车辆安保 — seven industries, four locales): `prd-payload` refused **7 of 7** readable
documents, and each run's own `forge/nocode-flow.log` puts the gap before its first `derive`
at **7.9–10.6 minutes** (64.2 across the eight), against 73.8 minutes of pipeline command
time for all eight runs put together.

`nocode prd-payload <prd.md> --draft --out draft.json` reads the three sections that family
of requests writes machine-readably without writing them as tables:

* **核心对象与关系** — `<label>：<field>、<field>、…`, in any of four shapes: a plain line, a
  bulleted `- **客户（Client）**：包含全名、年龄、…`, one run-on sentence naming every object,
  or a bold label with its fields on the bullets beneath it. All four are in the eight, and
  all eight read: 63 objects, 141 stated fields.

  这一节的**标题**还认人写的评审稿的措辞:业务概念(与关系) / 核心概念 / 概念与术语 /
  术语与概念 / 概念模型 / business concepts / concepts and relations / glossary。生成的
  PRD 一律写「核心对象与关系」;真人写的评审稿写「概念」,同一份文档因此整份读不出域。

  **第五种形状,只在这一节里:两列概念表。**

  ```
  | 概念 | 业务定义 |
  | --- | --- |
  | 商户（Merchant） | 签约主体，一个商户对应一份合同与一份账单口径 |
  ```

  第一格是一个候选对象(括号里的拉丁别名留着,`entityNaming` 从那里读 ascii 名),第二格是
  **定义**不是字段 —— 概念表只长对象不长字段,字段仍从 §5 之类的 elaborating 段补。表头
  的第一格认 概念/名词/术语/对象/实体/名称/concept/term/entity/object/name,第二格认
  业务定义/定义/说明/含义/口径/描述/释义/definition/description/meaning;**必须是两列**,
  所以 `| 角色 | 职责 | 数据范围 |` 与 `| 字段 | 类型 |` 都不开火。

  标定见 `docs/verification/justice-loop/prd-declaring-section-shape/`:正样本
  **精确率 9/12 = 75.0%、召回 9/17 = 52.9%**,三个假阳性(平台方 / 数据范围 / 业务角色)
  都是**契约概念不是记录**,而且都会以 `Entity<n> ←` 出现在草稿报告的 `toAuthor.entityNames`
  里等作者复核。负样本 17 份生成的 PRD 逐份零变化。
* **§6's `<label>状态：a、b、c`** — one lifecycle per line. Five of the eight state at least
  one, and all five match the states the delivered payload shipped. Transitions are the
  declaration order read as a chain, which is a guess; the report names every entity that
  got one.
* **the access-contract table** — the role's label, the id its login's local part spells
  (`eval.technician@` → `technician`, which is what 13 of the 17 delivered roles are called),
  and the page the request says it lands on.

Measured end to end on all eight: the draft compiles in **0.12–0.35s** and `derive` accepts
it in **0.5–1.25s**, `status: ok` every time. That is the point of it — not that the draft is
the payload, but that `derive` can run on it at t=0, so the authoring turn begins holding
`WARNING_PREDICTABLE_REFUSALS`, `unpresentedEntities`, `photographs` and the rest instead of
producing them. Across the eight runs the *second* `derive` of each cost 0.5–1.3 minutes of
model time against 7.9–10.6 for the first, and the difference is exactly that: the second
one had the list.

## 原始文案：`--draft` 读不出骨架时，这一节就是那一步

`--draft` 以 **`NOCODE_PRD_NO_OBJECT_SECTION`** 退出 1、并且报错里写着
`Candidate sections found: none` 的时候，这份文档不是「写错了」，是**还没有域**。它是用户
原始文案（`meta.json` 的 `prd_source_field: 用户原始文案` 是这种来源的标记），全文是若干行
散文加一个访问契约小节，**一个 `##` 域小节都没有**：没有 §3、没有字段表、没有实体清单。

**这一节要求你做的那件事，就是把文案翻成域骨架 —— 手写，不是让工具猜。**

### 为什么不自动读（量过，拒掉了，不要再试）

把整份文案当作声明段喂给对象读者（`prdProseObjects` 加一个伪造的 `## 核心对象与关系` 标题），
在 `internal-admin-system-base` 上读出 **11 个「实体」，其中 0 个是实体**：

```
首页工作台可视化展示(4 字段)  费用与成本页面(5)  采购与库存(4)  核心展示逻辑(4)
数据统计规则(0)  流转规则配置(2)  版本管理规则(0)  附加功能配置(3)
权限与登录(0)  操作与通知(4)  自动化配置(0)
```

**精确率 0/11。** 每一个都是页面要求或者一条规则，不是业务对象。它们会带着
`首页工作台可视化展示名称` 这样的主键进路由表、进数据库、进每一个生成页面 —— 而后面每一道
门都拿**产物比载荷**，载荷自己就是这么说的，所以**全绿**。一份看起来是对的 11 表产品比一次
退出 1 更难查。同一个方向在结构化 PRD 的 §5/§7 上也量过：41 个候选里 0 个是实体（见
`prd-prose.mjs` 的 `ELABORATING_HEADINGS` 注释）。

所以这一步没有确定性捷径，它是一次**授权**：读文案，判断哪些名词是**记录**（会存很多行、
每行有自己的字段和生命周期），哪些只是页面或规则。

### 逐维度：要哪些键、每个键取什么型式

九个维度，按这个顺序写。**前四个是骨架的最小集，缺任何一个 `derive` 都答不出产品**；
后五个是这份文案明确点名了才写。每个键的完整取值说明用 `nocode payload derive` 打印
（那是键表的唯一权威，这里只说**怎么判断**）。

| # | 维度 | 键 | 型式 | 从文案里怎么认出来 |
|---|---|---|---|---|
| 1 | 产品身份 | `name`, `subtitle`, `audience`, `locale`, `currency` | `name` 串；`audience` 是 `"tob"` \| `"toc"`；`locale` 是 BCP-47；`currency` 是 ISO 4217 | 内部系统、要登录、有指定账号 ⇒ `tob`。`subtitle` 一句话说这是什么，不是功能清单 |
| 2 | 实体 | `entities[].name` / `.label` / `.primaryField` | `name` 是 PascalCase ascii；`label` 是文案自己的词 | **只收「会存很多行的记录」**。「每月在职人数」是记录（一月一行），「首页工作台可视化展示」是页面，「数据统计规则」是规则 |
| 3 | 字段 | `entities[].fields[]`：`name`/`label`/`type`/`required` | `type` 取 `text\|longText\|number\|currency\|percent\|date\|datetime\|boolean\|email\|url\|phone\|status\|relation\|file\|image\|video` | 文案里每个被「展示/录入/统计」点名的量都是一列。钱是 `currency` 不是 `number`；「上传 PDF/Word 合同原件」是 `file` 不是 `url` |
| 4 | 关系 | `type: "relation"` + `relationEntity` | `relationEntity` 是本载荷里另一个实体的 `name` | 「每个员工的资产」＝资产指向员工；「按部门维度统计」＝预算指向部门 |
| 5 | 生命周期 | `type: "status"` + `options[]` + `transitions[]` | `options` 是 `[{value, category}]` —— **`category` 不是可选的**，见下；`transitions` 是 `[{from,to,label,sideEffects?}]` | 文案点名了**固定审批路径**就照抄成一条链：业务方提交→法务审核→业务确认→财务操作 |
| 6 | 派生量 | `derived: true` + `rollup{}` 或 `formula` | `rollup` 是 `{entity,via,aggregate,field,where?}`；`formula` 是本记录列名的 `+ - * /` 表达式 | 「自动计算超支/结余」＝`formula`；「总花费」＝`rollup` 求和。**文案说「自动计算」的，一个都不要留给人填** |
| 7 | 角色与门 | `roles[]`, `evalAccess{}` | `roles[].permissions` 是 **`{ "<实体>": ["read","create","update","delete"] }`** —— **动词字符串数组，`"*"` 是全部；不是 `{read:true}` 那种对象**；`evalAccess` 从访问契约小节照抄 | 访问契约小节里的 `login_identifier` / `password` / `role` 就是 `evalAccess.accounts[0]` |
| 8 | 页面 | `views[]`, `navigation[]`, `roleLandingViews{}` | View 的键是 **`id`（kebab-case ascii，同时就是路由）不是 `name`，也没有 `route` 键**；档型键是 **`type`** 不是 `kind`：`EntityList`/`EntityDetail`/`EntityForm`/`KanbanBoard`/`CalendarView`/`Dashboard`。`navigation`/`roleLandingViews` 引的都是这个 `id` | 文案里每个「XX页面 / XX模块」是一个 View，**不是**一个实体。`expected_landing` 就是 `roleLandingViews` |
| 9 | 集成与提醒 | `integrations[]`, `reminders[]` | `integrations` 是 `[{id,kind,label}]`，`kind` 取 `feishu_todo\|webhook\|mock`；`reminders` 的 `{{field}}` 是**双花括号** | 「飞书自动推送待办」＝`integrations`；「到期自动飞书提醒」＝`reminders` |

**四条 `derive` 真的会拒绝你的**（下面每一条都是实测撞上来的，不是推测出来的 —— 一次真实的
作者往返在这四处各卡了一次，见 `reports/R18-C.md`）：

* **`status` 的每个取值都要 `category`。** 声明了 `transitions` 而 `options` 一个 `category`
  都没带，`derive` 以 `NOCODE_DECLARATION_STRUCTURAL_GAP` **拒绝**（这四类里只有它拒绝，
  因为它在 417 个出厂 pack 上的误报率只有 1%）。取值是
  `positive|negative|warning|pending|info|neutral`。渲染器没有极性时**按声明下标取色**，
  「已取消」排第三就渲染成第三种颜色。真的没有极性（城市、型号、部门）才用
  `--allow-unstated-polarity`，别拿它当默认开关。
* **`permissions` 是动词数组，不是布尔对象。** 写 `{"Department": {"read": true}}` 会以
  `DERIVE_INVALID: ... is not a verb string` 退出。写 `{"Department": ["read","create"]}`
  或 `{"Department": ["*"]}`。
* **View 的主键是 `id` 而且是 kebab-case ascii，没有 `route` 键。** `id` 自己就是路由路径与
  生成的页面文件名；CJK 的 `id` 会被拒绝（那些字属于 `title`）。`navigation[].view` 与
  `roleLandingViews` 引的都是这个 `id`。一个不带 `entity` 的 View（比如 Dashboard）如果
  没有 `id`，它的名字会是**空串**，于是 `navigation` 报 `points at view "..." which this
  payload does not declare`。
* **Dashboard 不写 `metrics` 是这张表上唯一「缺了也看不见」的键。** 不写它 Dashboard 照样
  渲染 —— 拿每个实体第一个货币列求和。文案点名了 总花费 / 在职人数 / 人均月花费 / 各项占比
  的时候，那就是**正确标题底下的错误数字**：一个实测的成本台因此领着
  `饮料总价 合计 ¥62,215`，需求匹配被打 4/20。每个图一条
  `{id,label,entity,field,aggregate}`，`aggregate` 取 `count|sum|average`。

**两条最容易写漏的**（R14 量过：`payload-help` 早就详述了 `rollup`/`formula`，一份 61 字段的
载荷照样只写了 1 个声明键）：

* **维度 6 不是可选的。** 文案说「自动计算」「占比」「人均」「余额」「差异对比」的每一个量，
  都必须带 `derived: true` 加上 `rollup` 或 `formula`。留给人填的派生列在产物上是一个空格子，
  而没有任何一道门会说它错 —— 载荷说它是个普通输入列，产物就是个普通输入列。
* **维度 8 里的 View 不许变成实体。** 「首页工作台」是 `type: "Dashboard"` 的一个 View，
  它没有表、没有主键。把它写成 `entities[]` 的一员就是上面那个 0/11。

### 先 `cp` 走那 40 行样板：`references/payload-helpers.mjs`

十个实体以上的载荷，手写的开头是与领域无关的构造函数（`text` / `currency` / `relation` /
`status` / `entity`）加一段 View 与 navigation 的推导。实测一份 49 实体的载荷 736 行里
这部分约 40 行，每跑重打一次。

```bash
cp "$SKILL_ROOT/references/payload-helpers.mjs" ./app/forge/
```

它带的不只是构造函数，还有**在写盘前就报**的三道检查——每一道挡的都是一次真实发生过的
`derive` 退出：保留列名（`createdAt` 等六个系统列）、`status` 取值缺 `category`、命令的
目标状态没有 transition 到得了。加上 `auditDomain()` 还会报「action 没有任何 View 画它」
和「defaultRole 持有全部动词」。一次 derive 往返是 20~40s 加一个模型回合，这里报出来是 0s。

`writeDomain(domain, out)` 在通过检查后落盘，并从每个 View 的 `__group` 生成
`navigation`（超过 12 个目的地时 `derive` 会因为没有 `group` 而告警）。**它是生成脚本的
最后一句，摘要行（实体 / 视图 / 角色 / 导航条数）由它自己打印，后面不要再写
`console.log`。** 实测 2026-09-08：一份脚本在 `writeDomain` 之后补了一行
`console.log(…, roles.length, 'roles')`，`roles` 只在 `domain` 字面量里出现过，
`ReferenceError` 落在写盘之后，`node build-domain.mjs && nocode payload-lint …` 这条链
文件已落盘、lint 一次没跑。摘要要什么数，从 `writeDomain` 的返回值上读。

### 一份最小完整例子

照着这个形状写，不是照着这个内容写 —— 它是**别的产品**（一个两实体的报销台），
故意小到能整段读完，九个维度每一个都在里面出现恰好一次：

```json
{
  "name": "部门报销台",
  "subtitle": "把每一笔部门支出记到人、记到月、记到预算上",
  "audience": "tob",
  "locale": "zh-CN",
  "entities": [
    {
      "name": "Department",
      "label": "部门",
      "primaryField": "name",
      "fields": [
        { "name": "name", "label": "部门名称", "type": "text", "required": true },
        { "name": "headcount", "label": "在职人数", "type": "number", "required": true,
          "validation": { "min": 0 } },
        { "name": "budget", "label": "月度预算", "type": "currency", "required": true },
        { "name": "spent", "label": "已花费", "type": "currency", "derived": true,
          "rollup": { "entity": "Expense", "via": "department", "aggregate": "sum",
                      "field": "amount", "where": { "field": "status", "notIn": ["已驳回"] } } },
        { "name": "remaining", "label": "结余", "type": "currency", "derived": true,
          "formula": "budget - spent" },
        { "name": "perCapita", "label": "人均月花费", "type": "currency", "derived": true,
          "formula": "spent / headcount" }
      ]
    },
    {
      "name": "Expense",
      "label": "费用单",
      "primaryField": "title",
      "fields": [
        { "name": "title", "label": "费用摘要", "type": "text", "required": true },
        { "name": "department", "label": "所属部门", "type": "relation",
          "relationEntity": "Department", "required": true },
        { "name": "amount", "label": "金额", "type": "currency", "required": true,
          "validation": { "min": 0 } },
        { "name": "incurredOn", "label": "发生日期", "type": "date", "required": true },
        { "name": "invoice", "label": "发票原件", "type": "file" },
        { "name": "status", "label": "状态", "type": "status",
          "options": [ { "value": "待审", "category": "pending" },
                       { "value": "已通过", "category": "positive" },
                       { "value": "已驳回", "category": "negative" } ],
          "transitions": [
            { "from": "待审", "to": "已通过", "label": "通过",
              "sideEffects": { "approvedAt": "{{ $now }}" } },
            { "from": "待审", "to": "已驳回", "label": "驳回",
              "requireFields": ["rejectReason"] }
          ] },
        { "name": "approvedAt", "label": "通过时间", "type": "datetime" },
        { "name": "rejectReason", "label": "驳回原因", "type": "longText" }
      ]
    }
  ],
  "roles": [
    { "id": "admin", "label": "管理员",
      "permissions": { "Department": ["*"], "Expense": ["*"] } },
    { "id": "staff", "label": "员工",
      "permissions": { "Department": ["read"], "Expense": ["read", "create"] } }
  ],
  "views": [
    { "id": "overview", "title": "首页工作台", "type": "Dashboard",
      "metrics": [
        { "id": "total-spent", "label": "总花费", "entity": "Expense",
          "field": "amount", "aggregate": "sum" },
        { "id": "expense-count", "label": "费用单数", "entity": "Expense",
          "aggregate": "count" }
      ] },
    { "id": "departments", "title": "部门预算", "type": "EntityList",
      "entity": "Department", "actions": ["create", "update", "delete"],
      "columns": ["name", "headcount", "budget", "spent", "remaining", "perCapita"] },
    { "id": "expenses", "title": "费用单", "type": "EntityList",
      "entity": "Expense", "actions": ["create", "update", "delete"],
      "columns": ["title", "department", "amount", "incurredOn", "status"],
      "colorField": "status" }
  ],
  "navigation": [
    { "view": "overview" }, { "view": "departments" }, { "view": "expenses" }
  ],
  "roleLandingViews": { "admin": "overview", "staff": "expenses" },
  "integrations": [
    { "id": "feishu", "kind": "feishu_todo", "label": "飞书待办" }
  ],
  "reminders": [
    { "id": "expense-due", "entity": "Expense", "dateField": "incurredOn",
      "offsetDays": 7, "integration": "feishu", "title": "费用单待审：{{title}}",
      "body": "金额 {{amount}}", "unless": { "field": "status", "values": ["已通过", "已驳回"] } }
  ],
  "evalAccess": {
    "passcode": "EvalOnly!2026",
    "accounts": [ { "identifier": "eval.admin@verdent.local", "role": "admin" } ]
  }
}
```

写完直接 `nocode derive <root> --stdin < payload.json`，然后照 `toAuthor` 那份账迭代。

**Read the `toAuthor` block, all of it.** It is not a summary, it is the agenda:

* `entityNames` — every entity whose ascii name is `Entity<n>`. The request's own
  parenthetical and the corpus's 1,137 label→name pairs resolve about half; the rest reach
  the route table, the database and the contract as `Entity3` unless you rename them.
* `entitiesWithoutStatedFields` — the request names the object and states no fields, so it
  carries one identity field and nothing else.
* `rolesHoldingOnlyRead` — every non-administrator role holds `read` and no write verb.
  That is deliberate: an *empty* grant map is what `derive` reads as unrestricted, so a
  draft that left grants out would ship a product with no permission boundary and no gate
  would say so. Under-granting fails loudly instead — `capabilities` and `smoke` both report
  a verb no role can reach.
* `pagesWithoutEntity` — every page the request lists that no declared entity answers.
  Each one is either an entity §3 never stated (add it) or a surface this renderer has no
  kind for — a login door, a layout note, a section of another page (leave it).
* `pagesSharingASurface` — a second page over the same entity in the same shape. The draft
  draws one; the reading the request wanted for the other is still yours to write.
* `keyedByRegistrationNumber` — an entity whose stated key the request says may repeat, and
  the `autonumber` it was given instead. Review both: the request may name a second column
  that *is* unique, and that one is the better identity.
* `unwritten` — no actions, no workflows, no queries, no `entityPresentation`, no
  `imagery`. `derive` reports all of them.

**`views` and `navigation` are written for you now — edit them, do not re-enumerate them.**
The draft reads the page list §5 and §7 state: each page's own title, the route where it
gives one, the shape it names out loud (read with `verify`'s own `surface-kind` vocabulary,
so a page the request calls a 仪表盘 arrives as a `Dashboard` rather than as the fourteenth
table), the grouping its indentation states, and columns filtered to the fields the seeder
will actually fill. A page that binds to no entity is reported rather than drawn over an
invented subject, and **every entity keeps a surface whether or not a page named it** —
declaring any `views` turns `derive`'s per-entity synthesis off entirely, so the draft's set
is a superset of what `derive` would have produced alone. Across eight measured runs the
payloads carried 126 hand-written Views and 126 navigation entries, 18.6% of their bytes,
and one of those runs paid a second authoring turn plus a `redomain` because its first
`verify` failed `surface-kind`.

It also compiles the page tree from tables, where the document states one that way. §6's
route table gives each page its URL, and §5's module blocks give it a title, the Personas
that may open it, the entity it is about and its field set — so a `route` reaches `App.tsx` verbatim rather than
being flattened into one slug, and a report page carries the columns the request named
rather than whatever `derive` would infer. Measured on the 宴请酒店 PRD: 59 routes, 56 joined
to a module, 55 multi-segment paths in the shipped shell, 56 modules scoped to the Personas
§5 routed to them (`surfaces.gated`), and the routes §6 writes as prose reported rather than
guessed at. Read `surfaces.unjoined` in the report; those pages fall back to a plain list.

**A read grant can be scoped to the acting person, and usually nothing tells you so.** A
grant is not only `true` or `false`. `allowed()` in the generated server resolves reads
**per row** — the list endpoint filters through the same function the mutations use — and
each row leaves stamped with `_canUpdate` / `_canDelete`, which is what every surface asks
before it draws 编辑 or 删除 on that row. 374 read grants across the 416 shipped packs are
written this way. Three spellings work:

```jsonc
{ "read": true }                                 // every row, including other people's
{ "read": true, "scope": "own" }                 // the actor's own rows, matched on the
                                                 // `_ownerId` the server stamps at create —
                                                 // needs no field on the entity
{ "read": "record.clientId == user.id" }         // scoped by a relation the entity declares
```

`scope` also takes `"tenant"`, and the expression form accepts `||`-separated clauses and a
literal right-hand side (`record.status == "Published" || record.author == user.id`).

三种拼法收窄的都是**行**。要收窄的是这一行里的某几列时，见下面的「一整行给他看，还是这一行里的
某几列」——那是另一个键，而混淆这两件事被判过一次 D0。

**What the third spelling actually compares.** A relation field holds the *target record's*
identity — `"李婷"` from the fixtures, or that row's id where the server binds it — and
`user.id` is the acting identity (`persona-client` in the demo, an OAuth subject in
production). Those are never equal, so the value comparison alone matches nothing: a grant
written this way used to ship a page that was empty for every row, which one acceptance
review scored 「客户登录后所有个人数据为空」 / 「Client 主旅程可能完全断裂」 as its P0 while
every static gate stayed green. What resolves it is ownership: any grant naming `user.id`
also admits a row whose `_ownerId` is the actor — stamped at create for what this person
made, and at boot for the demo personas, where `personaScopedOwnership` hands each
row-scoped role half of that entity's seeded rows (at least one, never all, so the filter
can be *seen* working). So a relation-scoped read is a real filter and its demo is
non-empty, and `nocode verify`'s `row-visibility` gate counts the rows each role can
actually read at boot rather than trusting the contract's word for it.

**Tenant scope is the other spelling, and it now has both halves.** `record.tenant ==
user.tenantId` resolves against the scope value the server stamps on each row
(`initialDataAuthority`) and the scope the acting identity carries. The row half was always
there; the actor half was not — a persona
is bound as `persona-<role>:<role>`, whose third segment is the tenant, and nothing wrote
one. Measured: 12 such grants in the corpus, and the one delivered product using them showed
its `operator` role four all-empty pages. `router.ts` now binds a tenant-scoped persona to
the tenant most of the seeded rows are in (`personaTenantPlan`), a scope field seeds two
distinct values, and a header that names a tenant outright
(`x-manus-test-persona: persona-operator:operator:T-2075`) still wins — which is how a QA
pass watches the filter *exclude* the other tenant's rows.

### 一整行给他看，还是这一行里的某几列

`scope` 收窄的是**哪些行**。收窄**哪几列**是另一个键，而它在这份文档里一直没有：

```jsonc
{ "read": true, "readFields": ["fullName", "sessionDate"] }   // 只回这几列
{ "read": true, "updateFields": ["temporaryNote"] }           // 只让改这几列
```

`readableFieldsFor()` 在服务端把 `readFields` 之外的列**删掉**——在公式、导出和响应元数据成形
之前——所以客户端拿不到那个值，不是拿到了再藏起来。`readFields` 需要同时有 `read: true`（或一个
读 scope），它自己不授予实体访问；不写这个键就是照旧全列可读。

不写它的代价刚被判过一次。一份健身教练产品被判 **major 核心访问控制错误**（D0，multiplier
0.8）：「客户可读取本应仅教练可见的私密备注」。那条备注列就在客户读得到的那张实体上，而客户的
授权是 `{ "read": true }`——一行都没多给，却把这一行的每一列都给了。

会写成这样的原因是这份文档:上面那一整节讲的是 `scope`，也就是**行**，而两种收窄读起来像同一
件事。判断哪一种：请求说「客户看不到别人的预约」是行，说「这条备注只有教练能看」是列。两句话
同时出现时两个键都要写——`scope` 把别人的行挡在外面，`readFields` 把这一行里不该给的列挡在
外面，少任何一个都会漏。

`sensitive: true` 是第三件事，别拿它替代这个键：那是「谁都读不回来」（密码、密钥），而私密备注
是**教练要读的**。把它标成 `sensitive` 会连教练自己也看不见。

### The scope column is a plain `text` column, never a relation

A column named `tenant` / `tenantId` is what the runtime stamps the actor's tenant into on
every create (`resolveCreateAuthority` / `applyCreateAuthorityFields`). Declare it as a
`relation` and that stamp is a reference to a row that does not exist -- every create
answers `reference is unavailable`, `product-tests` and every `smoke` create flow go red
while the static gates stay green. So the scope dimension is a **plain `text` column**
(not required, no options) and the business relation keeps its own name (`charity`,
`company`, `merchant`, `account`); `derive` refuses the relation spelling outright
(`NOCODE_TENANT_NAMED_RELATION`). Grant with `record.tenant == user.tenantId`; the seeder
gives the column two distinct values, and `fixtures --review` may rename them to match the
relation's labels.

**Name the column that carries this dimension; do not rely on calling it `tenant`.** Write
it on the role's `subject` as `tenantField`, and the runtime reads the scope out of *that*
column:

```json
"roles": {
  "Yönetici": {
    "subject": { "entity": "Personnel", "roleField": "role", "tenantField": "branch" },
    "entities": { "Sale": { "read": "record.branch == user.tenantId" } }
  }
}
```

This is not optional decoration when the dimension has a domain name. A contract that
expressed it as a relation called `branch` — and wrote every row-scoped grant it had as
`record.branch == user.tenantId` — without declaring `tenantField` had `initialDataAuthority`
stamp `_tenantId: null` on all 106 seeded rows, because the stamp was guessing at
`tenantId`/`tenant`. Everything downstream then failed together: `personaTenantPlan` returned
an empty map, `actor.tenantId` stayed null, and all eight row-scoped read grants matched
**0 rows of 0 entities**. Both directions break at once — the branch manager could not read
its own branch, and the child entities nobody scoped stayed readable across branches. With
`tenantField: "branch"` declared, the same fixtures stamp 70 of 106 rows and those eight
grants read their own scope and only their own scope (measured: 4/16 `Sale`, 3/12
`Customer`, 0 cross-scope rows). `tenantId`/`tenant` remain the fallback for contracts that
do spell the column that way, so declaring nothing keeps working — it just leaves the
runtime guessing.

Two things it does not do. An entity whose records carry no scope value has none to
stand in, so a tenant-scoped role over it still reads nothing — `row-visibility` reports
that, and the fix is a scope value on the records or an ownership scope instead. And real
logins are untouched: `actorFor`'s OAuth branch carries no tenant, so this spelling reads
nothing in production unless the identity provider supplies one. Scope by ownership
(`scope: "own"`, `record.<relation> == user.id`) is the one that works in both.

**With one qualification, and it decides what to promise in a handover.** Ownership is
always the *creator's*: `resolveCreateAuthority` stamps `owner_id` with `actor.id` on every
create, and `applyCreateAuthorityFields` writes that same id into `ownerId` / `owner` /
`createdBy` wherever the entity declares them. No payload declaration makes a row belong to
a third person. So a relation-scoped read delivers the first two of these three cases and
not the third:

* **The demo and the eval path work.** These products sign in through `EvalSignIn`'s
  persona door — what `/login` routes — and `personaScopedOwnership` hands the role its
  share of the seeded rows. Measured on a live server, a coach/client console whose client
  role holds `read: "record.clientId == user.id"`: **1 row for the client persona with the
  ownership branch, 0 without it**, against 2 for the coach either way.
* **A person reads back what they created**, in the demo and in production alike, because
  they own it.
* **A record an operator creates *for* someone stays invisible to that someone in
  production.** With `MANUS_TEST_PERSONAS` off, `demo-seed` releases every persona claim
  back to `system-initial-data` (measured: all four seeded rows of that same console), and
  a 训练计划 the coach wrote for 李婷 is owned by the coach — so her grant matches no row,
  while the demo of the same product shows her exactly hers.

Nothing in a payload closes that last case, because nothing binds a record to a login: the
generated app's real identity is Manus OAuth and its Client rows are created by an operator.
If a product genuinely needs client self-service sign-in over operator-created records, the
domain needs an identity field on that entity — a `userId` the account-creation flow stamps
— and a grant naming it (`read: "record.userId == user.id"`, which is then a value
comparison that can actually be true). Otherwise say it in the handover: the role boundary
is real and enforced per row, and the identity it resolves through is the persona door.

Two spellings do **not** work, and neither is a syntax error anywhere:

* `{ "read": "own" }` — what somebody writes after seeing `scope: "own"`. It matches neither
  the `owner`/`tenant` substring branch nor the expression grammar, so it evaluates false for
  **every** row: the role cannot read its own records either, and the page ships empty with
  every static gate green.
* `{ "read": true, "scope": "self" }` — an unrecognised `scope` is ignored in silence and the
  grant stays as wide as it was written.

`nocode derive` reports both (`NOCODE_GRANT_NOT_EVALUABLE`), and reports an unscoped
`read: true` on a role whose records the request describes as one person's
(`NOCODE_OWNERSHIP_SCOPE_MISSING`). Both are warnings: an operator, an auditor and an admin
legitimately read every row, and only the request can say which this role is. Two acceptance
reviews scored the unscoped default — 「客户可以读取全部训练、营养计划，未严格限定为自己的
计划，存在隐私边界问题」 and 「客户却能看到排班、客户、账号、后台仪表盘等不属于自己的入口」.

**`access: "*"` is not a place a `scope` can live.** A wildcard role grants every verb on
every entity and carries no row limit, so an entity *no role writes a grant for* is reachable
only by the wildcard roles — and reachable in full. A dealer console shipped 报价存档 that way
after its own PRD said 「报价存档仅属于创建者」: two different accounts read the same 12 rows,
`identicalSets: true`, and writing two different owners into the seed changed nothing, because
nothing in the contract asked the server to compare them. If an entity is one person's, it
needs an **explicit** grant under that role's `entities` for a `scope` to sit beside:

```json
"Kurucu": { "access": "*", "entities": { "QuoteArchive": { "read": true, "create": true, "scope": "own" } } }
```

`NOCODE_OWNERSHIP_SCOPE_MISSING` now names these entities (`entitiesRequestNamesAsOnePersons`,
and `andNoRoleScopesThese` for the ones no role scopes at all) instead of skipping every
wildcard role. It names only the entities the request itself places inside an ownership
statement, which is deliberate in one direction: **do not** add `scope: "own"` to a shared
catalogue to quiet the warning. `scope` matches the `_ownerId` the server stamps at create and
seeded rows carry `system-initial-data`, so a catalogue scoped that way ships an **empty** list
with every static gate green — the same failure shape as `read: "own"`, and worse than not
narrowing at all.

**A navigation entry carries no `roles`.** Reachability is the entity grants, and only the
grants. §5 states its personas per *module* while the grant it implies accumulates per
*entity* across every module naming that persona, so the two say different things about the
same role — and `viewReachableBy` asks the entry's `roles` before it asks any grant, so the
narrower half wins wherever a list exists. Measured on this document, the role the product
opens as reached **23 of 60** destinations while holding `read` on all of them.

Widening the list to match the grants was tried and is not enough: it makes the list say
what the grants already say (per role, 30/30, 25/25, 25/25, 12/12, 25/25, 13/13, 17/17,
15/15 — no difference), and `derive` then widens the grants *again* after this compiler has
run, leaving the lists pinned to the old ones. Replayed on this document, the widened lists
hold the default role to 30 of 60 where no list reaches all 60. §5's routing survives as the
reason each entry exists. What none of this can fix is a page §5 routes to nobody with a
read grant — that is the request's own role model, and `nocode verify`'s `navigation-access`
gate reports the split either way.

What it does not author is the rest of this file: `entityPresentation` and `imagery`. Read
the payload it wrote, add those, then `nocode derive`. The rule below about never capping
fields still applies to anything you add by hand.

### 角色表说这个角色做不到的事，payload 不能授给它

请求的角色表是这份产品的授权原文：「HR User（HR 专员）｜…；不可审批 Offer」「Interviewer｜仅可读
被分配的面试」「Employee Self Service｜仅本人请假单的创建与查看」。`payload-lint` 逐行读它
（`NOCODE_ROLE_DENIAL_CONTRADICTED`），只看**否定与收窄**的子句，对着 `roles` 查三件事：

- **不可审批 X**：X 的状态列上通向「已批准/审批通过」的每一条 `transitions`，这个角色都走不通 ——
  边上 `allowedRoles` 没列它，或该角色在 X 上的 `transitions` 是只列它能走的边标签的**数组**。
  `transitions: true` 授的是全部边，「提交审批」那条送审的边不算审批边。
- **仅可读 X / 只读**：该角色在 X 上没有 create / update / delete。
- **仅本人 X**：该角色在 X 上的 `read` 是表达式（`record.<关系> == user.subjectId`）或 `scope: "own"`；
  角色声明了 `subject` 且 X 有关系列指向主体实体时，`read: true` 会被编译器收窄，不算矛盾。

只报不拦。理由和上一节一样：请求的表可能写错，而作者比这条规则更清楚。但 scaffold 之后
`semantic-proof` 用**同一份解析**再问一遍，被授了的那一条会以 `needs-ai` 留在账上、把
`judge --business` 判成 disqualified，而授权族在 AI 修复轮里没有任何可接受的回答形状。实测一份
HR 交付：请求写「不可审批 Offer」，payload 给了 hr-user 的 JobOffer `transitions: true`，HR 专员
按得动「批准」，二十几道门全绿。

一个公开的门户角色要能**新建**投递却不能读任何一条（候选人自助投递）：写 `create: true`、不写
`read` 就够了 —— 只建不读的 `EntityForm` 页按 create 投影到这个角色（运行时、导航门与
`contract-defects` 三处读的是同一条规则）。不要用 `read: "record.id == '__public-none__'"` 这类
永远不成立的谓词去凑一个 read：`row-visibility` 认得出常量谓词是「有意不读」，但它多一条没人读的授权。

反过来，一行角色陈述**全部**被契约兑现时，判据把它记成 proved（family `authorization`），不再向
它索要 allow/deny 两侧的运行时回执；同一节里的状态链（「草稿→审批→招聘中→暂停→关闭」、
「**JobOffer**：Draft → Pending Approval → …」）按实体状态列的 `options` 与 `transitions` 认，
链旁点名了审批角色（「审批角色 HR Manager」）而审批边对谁都开放的仍是 needs-ai —— 补 `allowedRoles`。

### 角色**是**这张表里的一行时，它自己那一格不会被替你收窄

声明了 `subject: { entity: "User", … }` 的角色，编译器会把**带关系指向 `User` 的表**上的
`read: true` 改写成 `record.<字段> == user.subjectId`（这是 `NOCODE_SUBJECT_READ_NARROWED`
在说的那件事）。唯独 `User` 自己那一格不改写，而且是有意的：`scopeSubjectRoleReads` 在函数
末尾补的是「**没有**声明这张表的授权时给一句 `read: 'record.id == user.subjectId'`」——
少了它，每个引用主体实体的关系标签都要 403（一份外卖平台交付时刷了十三条同样的控制台报错）；
而**声明了**的授权原样保留，因为「公开通讯录」是个正当的产品决定，平台不替作者推翻它。

于是这一格的两种意思写出来一模一样，中间差着整张表的私人数据：

```json
"member": { "subject": { "entity": "User", "roleField": "role" }, "entities": {
  "User": { "read": true }                                 // 每个人读到所有人的行
} }
"member": { "subject": { "entity": "User", "roleField": "role" }, "entities": {
  "User": { "read": "record.id == user.subjectId" }        // 每个人只读到自己那一行
} }
```

实测一份 AI SaaS 交付两个角色都写了前者：游客打开 `/users` 读到全部 10 个人的邮箱与积分
余额。三道门全绿 —— 契约自洽（作者确实这么声明了），`smoke` 按契约验权也是对的，
`judge --business` 同理，没有一处会说「你可能不是这个意思」。所以 `derive` 只报不拦
（`NOCODE_SUBJECT_SELF_READ_UNSCOPED`，warn，并数出这张表会暴露哪些列）：一个 `read: true`
的员工通讯录是对的，一个 `read: true` 的账号表不是，而这两者的区别只有作者知道。

三条出路，按意图挑：只读本人写 `record.id == user.subjectId`（`update` / `delete` 同理，
运行时 `recordPermissionExpressionMatches` 的 `user.subjectId` 分支同时认行 id 与播种写的
标识串）；确实是公开目录就保留 `read: true`，那条 warn 就是它的记录；整个角色都不按本人
收窄则给 `subject` 加 `"bindRelations": false` —— 注意它是总开关，关掉之后指向主体实体的
那些表也不再自动收窄，要收的得自己写表达式。

### The hero's one sentence is `subtitle`, or it is a regex over your requirements

`subtitle` at the payload's top level is the line under the product name. On a `toc`
landing page it *is* the hero subtitle and it wins outright — `toc-landing-view.tsx`
reads `CONTRACT.subtitle ?? PRODUCT_PROMISE` — and on `tob` it is the second line under
the brand in the sidebar rail.

**Declare it on every `toc` product.** What fills the gap otherwise is not copy anybody
wrote: `readProductPromise` (`render-app.mjs`) walks `industry/requirement-baseline.json`
and takes the first *requirement leaf* that carries a capability verb
(`支持`/`展示`/`提供`/`可`/`必须`…), carries no negation (`不得`/`只能`/`禁止`… disqualify a
leaf outright), and binds to the fewest contract keys. That is a reasonable fallback and a
terrible thing to steer. Measured on a 蕉庭 restaurant run whose payload left the key out:
the delivered landing page led with 「用户使用手机号和验证码登录」 under the restaurant's own
name — a login rule printed as the brand promise. Answering it cost three rewrites of the
*request text* to move that regex, roughly fifteen minutes, every one of them after
`judge` had already scored the page 100. The key was there the whole time and neither
`nocode payload derive` nor this file said so.

```jsonc
{ "name": "蕉庭", "subtitle": "上海弄堂里的庭院晚餐小馆，一进院门就慢下来", "audience": "toc" }
```

A brand sentence, not a feature list: what this place is, in one line a visitor reads
before anything else. Keep it under ~150 display columns (wide characters count double) —
past that the hero is a paragraph.

### A field the product computes is `derived`, not an input

Public content can explicitly declare these additional behaviors:

* `valueTemplate` computes a string on each read using the workflow template vocabulary.
  Use it for deployment-dependent links or QR image URLs instead of persisting a host
  in a create/update workflow. For example:
  `"valueTemplate": "https://api.qrserver.com/v1/create-qr-code/?data={{ $app.publicUrl | urlencode }}%2Fpeople%2F{{ $record.slug | urlencode | urlencode }}"`.
  The inner path segment and outer query parameter each need URL encoding. The field
  is automatically derived and absent from editable forms. Sources are the actor's
  readable record fields; missing/private sources or missing public URL produce null.
  Templates cannot depend on other template fields. Set `APP_PUBLIC_URL` to the public
  HTTP(S) base URL in production; split public/admin servers must share that setting.
  A single development server defaults to its actual bound loopback URL. Existing
  records follow configuration changes without database rewrites. This environment
  value is deliberately public; arbitrary environment variables are not accessible.
* `trackVisits: true` on one `number` or `integer` field counts public Detail record
  openings. The server enforces read access, deduplicates request retries, starts at
  zero, and preserves the counter across ordinary edits. List reads and administrative
  detail rendering do not count as public visits.
* `batchUpload: true` on one `image` field allows a create form to select up to eight
  images. Each becomes a separate related record in one transaction, so galleries,
  rollups and individual deletion retain their ordinary meaning. Editing a record
  replaces its single image. Every image still receives normal upload validation.
* An `image` field accepts an existing or generated image URL, not only an upload. Left
  undeclared, any HTTPS origin is permitted — the address must be `https:` and carry no
  credentials, and this applies to `image` fields only (a `file` field must hold the bytes
  this server received, never an address it would have to fetch). Declaring
  `validation.remoteOrigins: ["https://images.example.test"]` *narrows* the field to those
  exact HTTPS origins; other hosts, other ports and HTTP are then refused. Absence used to
  mean "no address is acceptable", which made the allow-list the only way to permit one and
  left the capability unreachable, since nothing in the generator emits it; declare
  `remoteOrigins` when you want the restriction, not to unlock the feature. Uploads still
  require their ordinary content, MIME, extension, digest and size checks.

For configured sign-in accounts, `evalAccess.passcodeHash` accepts the salted
`scrypt-v1` format produced by `hashAccountPasscode` in the local SQLite adapter.
Use it instead of a plaintext `passcode`; the compiler retains the hash unchanged,
and the runtime verifies the entered password against it. Keep the known synthetic
evaluation credential in the task's test inputs, not in the generated runtime plan.
Older browser automation that reads only `evalAccess.passcode` cannot recover it
from the hash and needs the actual credential supplied by its caller.

`"derived": true` on a field says the server writes it on every save. The create form stops
asking for it, the update form prints the computed value read-only, and every table, card
and detail surface still shows it — it is a real value to read, it is simply not one to
type.

The dialog this comes from had nineteen fields in it, of which 在职人数 was the only one a
person is meant to set:

```
在职人数  [ 64 ]      人均月花费 [ 331 ]     总花费 [ 145117 ]     环比变化 [ -69.88 ]
```

Three of those four are recomputed by the product the moment the dialog is saved, so the
boxes collected values that were discarded. 错误预防 **1/4** in the acceptance review, under
「允许手动修改19个计算及汇总字段」.

Keep the real type — `currency` stays `currency`. Typing the column `formula` reaches an
older drop in the renderer and would cost the money formatting, the numeric alignment and
the list column that make 总花费 readable. What the value *is* and who *writes* it are two
facts, and this key is the second one:

```jsonc
{ "name": "totalCost",   "label": "总花费",   "type": "currency", "derived": true }
{ "name": "totalPerCapita", "label": "人均月花费", "type": "currency", "derived": true }
{ "name": "activeHeadcount", "label": "在职人数", "type": "number" }
```

It is declared rather than inferred for the same reason `filledBy` is: 总花费 and 饮料总价
are the same type, the same optionality and the same shape, so any rule that dropped the
first would drop the second. And it is not `generatedOnCreate` — that one is freed again on
update, because the create workflow does not run a second time; this one never is.

Formatted autonumbers may declare `autonumberFormat.scope` to share an allocation
sequence across entities. Issued identifiers remain reserved after permanent deletion;
allocation and record creation share the same transaction. Existing seed identifiers
are included when choosing the next value.

A text field may declare `translation:{source:"originalName",language:"English",
style:"name"}` (`style:"text"` for ordinary translation). The form requests a suggestion
after typing stops, preserves manual edits, and lets the person review it before saving.
The server requires write permission. Arabic-to-English `style:"name"` requests first
use a local transliteration suggestion, which the user should review for preferred spelling.
Other requests use the configured LLM provider (`BUILT_IN_FORGE_API_URL` and
`BUILT_IN_FORGE_API_KEY`); missing configuration is reported. Provider-stub tests prove
protocol and access control only, not real translation quality.

An editable text field can declare
`templateSource:{entity:"ResultTemplate",fileField:"file",selectionField:"template"}`.
Declare `template` as a relation to the source entity and grant the intended role access.
The shared form applies the selected uploaded DOCX/TXT's text, asks before replacing
existing content, then lets the user edit and save normally. Word formatting/macros are
not imported. Use real DOCX/TXT demo files; RTF placeholders are not accepted. The server
checks source visibility, target write permissions, file integrity and extraction limits.

### Record documents, reports and post-save navigation

`documents` is an array of `{id,entity,label,kind:"receipt"|"label",fields,
parent?,groups?,summary?,barcode?,pageMm?}`. A field is `{label,field,from?,currency?}`;
`from:"parent"` reads the declared `parent` relation. Dotted paths follow declared
relations through authorized reads. Groups declare `{entity,via,reference?,label,fields,
where?,optional?}`; `reference:"parent"`, `where:{field,notIn:[...]}` and
`optional:"includeFamily"` select their records. Barcode fields use the same origin
selection. Dimensions are millimetres. The detail dialog offers custom title, note,
dimensions, PDF download and system printer selection. Printing uses the generated PDF;
custom label dimensions are saved per application/layout in the current browser.

`reports` declares protected monthly/yearly reports as `{id,label,roles,currency,
sources,columns,snapshots?}`. Each source declares `{key,entity,field,dateField,where?}`;
columns declare `{key,label,formula?}` over source totals. Snapshot sources have no
date and are explicitly current balances, not historical balances. A report View uses
`systemResource:"report",reportId:"..."`. Amounts are summed in cents; absent amounts
or business dates fail explicitly. The server enforces the report's roles and source
read permissions. A View may set `afterCreate:{openRelated:"relationField"}` to reopen
the saved record's related form; field `tone:"danger"` keeps its displayed value red.

Workflow steps may declare `bindings:{alias:{via:"relation",field:"field"}}` and
`requires:[{field:"alias",operator:"==",value:0,message:"..."}]`. Bindings use live,
authorized related reads and only exist while the step executes. `update_record.values`
and `notify.payload` can consume `$record.alias`. A notify step's `requireConfigured:true`
refuses unconfigured channels and prevents retries from silently falling back to mock
delivery. SMTP `config.recipientFromPayload:true` uses one validated `payload.to` email;
SMTP secrets remain environment variables. Queue acceptance is not delivery confirmation.

### An archive is `readOnly`, and it cannot be spelled `actions: []`

A View that reads records somebody else maintains — 历史订单, 历史宴会订单, 无效客户 — declares
`"readOnly": true` and no `actions`. Its create, edit and delete controls stay off, the records
stay readable, and the surface stays a table rather than being handed a board's columns.

The obvious spelling does not work and the reason is worth knowing before trying it: `actions:
[]` means *undecided* to `view-actions.mjs`, which fills an empty list in from the role grants.
Measured over the 416 shipped packs — 67 Views declare an empty list and **66 of them are filled
in today** (`*-mine`, `moderation-queue`, `*-management`), so re-reading the empty array as
read-only would ship 66 pages with no way to add or change a record.

`prd-payload` writes this itself for a page whose title says 历史 / 归档 / 无效 / 失效 / 作废 —
**only when another page maintains the same entity**. An archive that is its entity's only
surface is that entity's maintenance page whatever the title says, and demoting it would leave
the records unreachable with `capabilities.unsurfaced` as the only trace. The report names every
page it demoted under `surfaces.readOnly`.

It takes the *state moves* away too, and that half needed the renderer rather than the payload:
`banquet-order-to-signed` and the rest are granted per role, not per surface, so nothing in
`actions` describes them and an archive drew all four. `projectContract` now carries `readOnly`
into `contract.ts`, and `ViewRenderer` declares the whole page a read-only surface —
`usePermissions` answers `canRead` and empties every write authority under it, so the row menu,
the lifecycle stepper and any dialog opened from the page inherit it. Measured on the same pair,
same entity, same role, same seed: the live board draws `create 1 / update 12 / delete 12` and 12
draggable cards; the archive draws **no business action at all** and 12 readable records.

### A Dashboard's figures are declared, or they are guessed

`metrics` on a View is the list of numbers its home page leads with — one entry per figure,
`{ id, label, entity, field, aggregate }`, `aggregate` one of `count` / `sum` / `average`
and `field` omitted for a count. They may read entities other than the View's own subject;
that is the point of naming them.

**A Dashboard without it still renders figures.** It takes each entity on the page and sums
the first money column that entity declares. That is a real number and it is the wrong one
the moment the request named its own, because the tile prints the *entity's* label over it:

```
月度费用汇总 · 饮料总价 · 合计     ¥62,215
```

— the first `currency` column of an entity that also declares 总花费, on a page whose
request opened with 「重点展示总花费、每月在职人数和人均月花费和趋势，以及各项人员月花费
占比」. Three of those four figures were not on the page at all and the fourth was a
different column. The acceptance review scored 需求匹配 **4/20**, and nothing upstream was
broken: every gate was green, the arithmetic was right, and no one had written the figures
down. `headlineMeasureOf` now prefers a grand total over a per-category one, which fixes the
*wrong column* and cannot invent the three missing figures — only this key can.

```jsonc
{ "id": "workspace", "type": "Dashboard", "title": "首页工作台",
  "entities": ["MonthlyCostSummary", "ExpenseRecord"],
  "metrics": [
    { "id": "total-spend",   "label": "当月总花费",   "entity": "MonthlyCostSummary", "field": "totalCost",       "aggregate": "sum" },
    { "id": "headcount",     "label": "当月在职人数", "entity": "MonthlyCostSummary", "field": "activeHeadcount", "aggregate": "average" },
    { "id": "per-capita",    "label": "人均月花费",   "entity": "MonthlyCostSummary", "field": "totalPerCapita",  "aggregate": "average" },
    { "id": "expense-lines", "label": "费用条目",     "entity": "ExpenseRecord",                                  "aggregate": "count" }
  ] }
```

It survives every hop — `derive` spreads the whole View, the local pack keeps it,
`shipped-contract.mjs` projects it, and `MetricTiles` draws it instead of the guess. 88 of
the 416 shipped packs declare `metrics`; **no derived contract ever had**, because until now
neither `forge derive --help` nor this file said the key existed. `nocode verify` reports
`dashboardFigures` when a request names figures and no View declares any.

Two things it is not. It is not a chart, and the three chart-shaped readings a dashboard can
show do not come from here:

* **A trend** is `TrendCard`, drawn from the entity's own timeline. It needs a date column —
  or, since a 月份 column is honestly `text`, one whose *values* are months; see
  `isPeriodColumn`. Nothing is declared for it.
* **A share of a total** is `CompositionCard`, drawn whenever an entity carries several
  per-category money columns beside a grand total (饮料总价 / 零食总价 / 团建总价 beside
  总花费). Nothing is declared for that either — the columns already say it.
* **Declared charts** can appear on a `Dashboard` or a `Chart` View. Each `charts` entry
  specifies `id`, `title`, `entity`, `xField`, `chartType` (`bar`, `pie`, `donut`, or `line`)
  and `aggregate` (`count`, `sum`, or `average`); numeric measures also specify `yField`.
  Date dimensions group chronologically by month. Relation dimensions resolve stored IDs
  and fixture identities to the same category.

`filterFields` declares the fields offered as combined filters. Closed values and relations
use selectors; dates use inclusive from/to inputs. Dashboard figures, declared charts and
recent records share the filter set. List exports include every matching authorized row;
`pageSize` limits visible rows with previous/next controls without limiting the export.

And it is not a substitute for the entity carrying the number — a metric names a `field`, so
a figure the domain does not store has to be a field somewhere first.

### `dashboardTables` 写错过去是一页空白，现在不是

同一张 Dashboard 上还有一个键：`dashboardTables`，说这页在自己的读数**下面**整张嵌进哪几个
列表。写实体名，或者写那个实体列表页的 View id，两种都认得出来：

```jsonc
{ "id": "workspace", "type": "Dashboard", "title": "首页工作台",
  "entities": ["MonthlyCostSummary", "ExpenseRecord"],
  "dashboardTables": ["ExpenseRecord"] }
```

两种都认是新的。这个键从前只按 **View id** 查，而 forge 的 `derive --help` 把它记作
`[<entity>]`；照着那一行写的作者一个都对不上，而对不上的后果不是少一张表——那一页剩下的只有
一个 `<h1>`。判官给这条缺陷起的名字就是 `dashboard-table-id-contract-mismatch`：「三个关键
dashboard 型页面仅显示标题，阻断首页概览、费用导入与预算差异主流程」，按 blocker 算，整份交付
的 D0 拿到 0.5 乘数，首页汇总、费用导入、预算差异、信息架构一串条目跟着一起判 0；另一份交付是
同一个形状——「管理驾驶舱未实现；老板审批工作台、系统管理和多个领域总览只显示页面标题」。

通向那一页空白的路不止一条：空数组也是真值，所以 `"dashboardTables": []` 一样只画标题；声明的
id 存在但不是列表页时一张也不剩；逐角色的可达性过滤同样能把它清空，于是同一页对老板是空白、
对报价员不是。

**现在这个键写成什么样都不会让页面变空。** 一张都解不出来时，Dashboard 退回画自己的内容——瓦片、
趋势、占比、实体卡——和一份根本没声明 `dashboardTables` 的 Dashboard 同一个结果。所以它是个纯
加法：想让某个实体在首页上是一张完整的列表（带筛选、导出、行内动作）时才写，不写不少东西。

### A line item is reachable without a nav entry

A sale's items and payments, a patient's tests and charges — these already appear inside the
parent. `record-detail-dialog` mounts `RelatedRecords` unconditionally, and it derives the
inbound relations from the contract with `inboundRelationsTo()`, so clicking any row of any
List, Board, Calendar or Gallery shows that record's children. Nothing declares this.

So a line item — an entity with exactly one relation into a parent and no state machine of its
own — does not need a top-level view. Giving it one is the signature no-code shape (one entity,
one view, one nav item) and it is what D8.1 penalises in 22 of 24 judged runs: *"销售 42 页、
老板 67 页的实体级菜单过长，核心旅程入口被大量基础表页稀释"*, *"25-39 项长侧栏偏实体目录化"*,
*"销售明细、支付记录、报价明细等底层实体入口过多，核心工作被拆散"*. Of 193 line-item entities
in the 417 shipped packs, 174 were promoted to their own view.

A cross-parent reconciliation page is a different thing and is legitimate — "all payments due
for settlement" answers a question no single sale's detail can. Give it a `where` that says
which slice it answers, rather than shipping the whole table under the entity's name. `derive`
warns with `NOCODE_LINE_ITEM_VIEWS_DILUTE_NAV` only once the nav is actually diluted (more than
12 views and at least 3 line-item entries), which spares the single reconciliation page by
design. Grouping the entries under nav headings is not a fix: a 42-item sidebar split into six
groups is still 42 items.

### The audit trail is a view flag, not an entity you declare

`{"id": "audit", "title": "操作审计", "activity": true}` renders the real ledger. `activity: true`
mounts `ActivityFeed`, which reads the server's `manus_audit` table over
`trpc.manusDomain.activity` — every insert, update and transition the runtime performed, with
actor, action and timestamp, polling every 15s, deduplicated by id, and with `actor_id`
(`persona-<role>` / `eval:<account>` / `account:<entity>:<id>`) already resolved to a display
name server-side. Nothing needs to be declared for it to be *written*; the runtime has always
recorded it. The flag only decides whether a page shows it.

**Do not declare an `AuditLog` entity.** It is the single most repeated defect in this Skill's
evaluations: 21 of 24 judged runs lost D4.1 "操作审计持久化" and the judgment is the same
sentence twice over — *"服务端 manus_audit 确实持久化责任人、动作和时间，刷新后 activity API
可读；但『全流程操作审计』页面仍只显示 12 条预置 AuditRecord，没有本轮操作，追溯需要绕过页面
调用 API"* and *"底层系统账本确实持久记录责任人、动作和时间，但『操作审计』页面展示的是固定
AuditLog 业务记录，未呈现本次真实操作"*. An audit entity is a table you have to write to
yourself, so it holds exactly the rows the seed put there and nothing the grader did. 19.2% of
the 417 shipped packs declare one (78 of them named `AuditLog` verbatim).

It also fails the other half of that criterion. A declared entity gets ordinary CRUD grants, so
the audit becomes editable and deletable — graded as
`defect_key=audit.trail.incomplete-mutable`. `manus_audit` has no write surface at all, which
is the property an audit trail is supposed to have.

If a domain genuinely owns a business-level review record — an insurance claim audit with a
reviewer, findings and a decision — that is a domain entity and keeps its own name
(`ClaimReview`), and it is not what "操作审计" in the navigation means. Declare `activity: true`
for that, and keep the two separate.

### A View may state the URL it answers at

`route` on a View is the path, verbatim — `{"id": "report-reserve", "route": "/report/reserve"}`
answers at `/report/reserve`. Separate from `id` because the id is also the page filename and
the component name, and both want one segment; only the URL is a tree. Refused rather than
repaired, with the reason printed under `WARNING_ROUTES_REFUSED`: a parameterised path
(`/orders/:id`) is a detail route no gate can check as a destination, a non-ascii segment is
percent-encoded by the time it reaches a log, `/` and `/sign-in` are answered by the shell,
and a duplicate leaves the second View unreachable. A refused route costs the URL and never
the page — that View answers at `/<id>`, which is where it would have been anyway.

### The shapes `derive` refuses, before you send it

None of these are in `forge derive --help` and none were in this file, so the only way to
learn them was to be refused. A measured run authored a 4-entity payload with Chinese entity
names, met `EXTEND_INVALID: entity name "车辆" must be PascalCase` ×4, and rewrote the whole
payload — 65 seconds and one full re-authoring for a constraint one line states:

* **`name` is `PascalCase` ascii** (`/^[A-Z][A-Za-z0-9]*$/`) — `Vehicle`, `CsvImportBatch`.
  The product's own word goes in `label`, which is unconstrained. This is the one that
  bites, because the section above tells you the `name` carries the request's language and
  does not say it must also be spellable this way.
* **`field.name` is `camelCase` ascii** (`/^[a-z][A-Za-z0-9]*$/`), unique within its entity,
  and carries a `label`.
* **A state field declares `options`**, and every `from`/`to` in its `transitions` is one of
  them.
* **A `relation` names a `relationEntity` the payload or the pack declares.**
* **A View's `query` is declared in `queries`**, and `scaffold` refuses one that is not.
* On `extend` (not a first `derive`): a field that already exists **may not change type**.

Every problem is reported in one refusal rather than one per round trip, so read the whole
list before rewriting anything.

* **`evalAccess` is `{ passcode, accounts: [{ identifier, role, subject? }] }`** — `identifier`, not
  `id`; `passcode` on the block (or per account), not `password`. The compiler rebuilds this
  block key by key and drops what it does not recognise, so a row written as `{ id, password }`
  silently ceases to exist: the login page answers 401 to every identifier the handover
  promises, while verify, smoke and judge stay green because they enter through the persona
  header. `NOCODE_EVAL_ACCESS_SHAPE` refuses it at derive and names the keys it saw.

### The label is the product's language; the `name` is the request's

`derive` refuses a payload whose entity labels reach nothing in the request (`DERIVE_INVALID
… % echo, floor 25%`), because a payload authored for a different product scaffolds and
verifies cleanly and ships the wrong domain. It reads **both** an entity's `label` and its
`name`, which is what makes a translated product expressible: an English PRD for a
Portuguese-speaking barbershop declares `{"name": "Appointment", "label": "Agendamento"}`
and echoes through the name.

**Never rewrite a label to get past that check.** A measured run met the refusal three
times and answered it by renaming — first bilingually (`Barber / Barbeiro`, which scores
*worse*: the match is a whole-label substring, so an enriched label is a substring of
nothing), then to bare English fragments. It derived, it scaffolded, every static gate
passed, and the delivered Portuguese console printed `service` and `notifications` as the
names of its own tables, because a label is what every page, form heading and column prints.
Nothing downstream can see that defect.

**When the request's language is not the product's, `requestTerm` is the answer.** A
Chinese PRD for an Iraqi laboratory, requiring 阿拉伯语和英语双语界面 in so many words, has
no correct label that can echo it — the labels are English and Arabic and the request is
Chinese. Two runs of that one PRD met the refusal: the first deleted the Arabic half of
every label, the second prefixed the request's own Chinese word to all fourteen, and the
delivered `en-US` console printed `测试订单 · Ordered tests · الفحوصات المطلوبة`. Both were
cheaper than the escape offered at the time — renaming the entity `name`, which costs every
`relationEntity`, view, role, action, workflow, query, navigation entry and rule that names
it, a four-hundred-line rewrite against a one-line `perl -0pi -e` on the labels. So declare
the request's own word beside the label instead:

```json
{"name": "OrderedTest", "label": "الفحوصات المطلوبة", "requestTerm": "测试订单"}
```

The echo check reads it, nothing else does, and `derive` strips it before the pack is
written — it reaches no contract and no page. The entities that pass this way come back
under `requestTermsByDeclaration` so the words can be read against the entities they sit on.
`name` still works and is still matched; it is simply the expensive door.

**And one label may not hold two languages.** `Patients · المرضى` on every entity is the
other way a run answers a bilingual request, and it is refused (`DERIVE_INVALID: N of M
labels in this payload write two languages side by side`) once a third of the labels do
it. There is one `locale` per product and it decides direction, month names, numbering
system and currency format for every page, so a paired label does not ship a bilingual
console — it prints each heading twice, in whichever direction the declared locale picked.
Calibrated over the 416 shipped packs: 15 of 29,961 labels pair two scripts (0.05%, one
pack at most 10.3%), and they are `车架号/VIN`, `OKR / 目标`, `起拍价（元/kg）` — glosses and
units, not a label written twice. The second language belongs in the data, which is where
this PRD wanted it: an `arabicName` beside an `englishName`.

**The direction is decided here, and the request usually decides it for you.** A request
naming a right-to-left interface language (`ar` / `he` / `fa` / `ur` …) and a payload
declaring a left-to-right `locale` is refused, not warned about: `main.tsx` sets
`documentElement.dir` from `CONTRACT.locale` and nothing else does, so the direction is the
half a delivered console cannot be given later — the one that shipped LTR was scored
「阿拉伯语缺少 RTL、lang 和真正的语言切换」. Two runs of this same PRD drafted `ar-SA` and one of
them rewrote it to `en-US`; both scaffolded and verified green. There is no flag for the
other answer: one existed for a day, a run took it, and the console it delivered was English
with a Chinese subtitle and not one Arabic character.

**Declaring the locale is half the work.** `derive` also refuses a payload whose labels read
as another script than its own `locale` is written in (measured: all 158 packs declaring a
locale agree with their labels, zero exceptions), and a `subtitle` or `name` carrying a
script none of the product's languages uses — that key prints under the brand on every page,
and a delivered `en-US` console had the Chinese request sitting in it.

**And the prefix is now refused by name.** `derive` reports `DERIVE_INVALID: N of this
payload's labels carry Han script` when a minority of one script — one none of the
languages the product declares is written in — is mixed into labels that are otherwise in
the product's own. Calibrated over the 416 shipped packs: not one of them mixes two
non-Latin scripts in its labels, so this refuses no product that was authored rather than
fitted.

### What no payload can state: a per-module API

A PRD of this family also states an API boundary per module — `Tenant-scoped API
/api/v1/module-094dfc0c`. Nothing here produces that, and nothing here will: the generated
app is one tRPC service over a generic domain router (`/api/trpc`), which is what makes the
whole flow deterministic — one server, one permission layer, one audit path, whatever the
domain. A review that scores conformance to a module-scoped REST surface is scoring
something this pipeline does not build, and the honest answer is to say so rather than to
fabricate route names that resolve to the same handler. Say it in the handover: the routes,
the field sets, the Personas and the lifecycle all come from the document; the transport
does not.

## The pack has to carry the request, and often does not

Measured on a real 59-module hotel operations PRD: `brief` resolved
`tob/restaurant-management`, which accounts for 115 of the request's 1,051 business
nouns (11%) and declares 9 entities against the request's 44. `scaffold` then refused —
the pack has no surface for capabilities the request names outright, so the product it
would build is not the one that was asked for. That is forge's own gate, inherited here
and correct; what was missing was any way for *this* flow to answer it, since the
documented commands stopped at `brief` and `scaffold`. `nocode derive` is a passthrough
to `forge derive`, which writes a local pack from the domain you author and briefs from
it in one step. Scaffolding the same request through it produced 44 entities, 11 state
machines, 8 roles and 59 routed Views.

`derive` is the one place in this flow a model still authors something. It is a domain,
not pages: entities, their fields, their state machines, the roles and their grants —
written once, for the whole product, not once per page. Everything downstream of it is
still deterministic.

**Declare every field the request declares. `derive` now refuses a payload that caps them.**
A dropped field is gone from the schema, the API, every form and every column, and nothing
downstream reports it: the contract compiles and every static gate passes on the fields that
remain, because each of those gates measures the product against the payload rather than
against the request. Measured on the same 59-module PRD: it declares **898 fields across 38
entity sections** — `客户回访` alone declares 23 — and a payload scripted from it carried
twelve per entity, because the loop that built it ended `if (fields.length >= 12) break;`.
The delivered console was scored 「客户回访核心字段未完整落地（评分、投诉、处理链路等）」;
those are fields 13 through 23 of that entity.

So `nocode derive` reads the request `brief` wrote to `forge/user-prompt.md` — the same text
`derive`'s own `domainEcho` already reads to refuse a payload whose *entity labels* the
request never mentions — and asks the opposite question. Two findings:

* **`NOCODE_FIELDS_TRUNCATED` — blocks.** Several entities stop at one field count, that
  count is the largest in the whole payload, and the request declares more for at least
  three of them. That is a `break` in the loop that built the payload, not a domain:
  unrelated entities do not independently stop at one number. Renaming a field cannot
  produce this shape, which is why this one is allowed to block. Declare the fields and
  derive again; `--allow-field-loss` records that an omission was a decision rather than a
  cap, and still prints the report below.
* **`NOCODE_REQUEST_FIELDS_UNDECLARED` — reports.** Field names the request writes into an
  entity's own field table that reach no field on that entity here. An author who declares
  售价 as `price` has dropped nothing and this cannot tell that apart, so it is a list to
  read rather than a count to drive to zero. What it must not contain is a fact the product
  is supposed to record.

Both are silent unless the request literally enumerates fields in a table whose first column
says `字段`/`field`/`属性`/`参数`. That is precision by construction rather than by tuning:
across every request text in this repo the PRD above yields 38 such tables and every other
one yields zero, so a prose request has nothing to compare against and is never blocked. The
scraped chrome such a document records beside its fields — `操作`, `页码`, a search box's
placeholder, the seven weekday headings of a grid — is excluded, because a check that cannot
be satisfied is a check that gets routed around.

### `NOCODE_DECLARATION_STRUCTURAL_GAP` — the second gate that refuses, and `--allow-unstated-polarity`

The first `derive` gate above reads the *request* and asks whether the payload dropped
something. This one reads only the **payload**, and asks the opposite question: which
capabilities this domain's own structure already establishes, and no declaration says out
loud. It is the second gate in this flow allowed to refuse, and until this section existed
the only place its release flag was written down was the `fix` field of its own block
message — so whoever met it had to read `scripts/lib/declaration-gap.mjs` to get past it.

It reports four kinds and **only `category` blocks**:

| kind | criterion, read off the payload only | verdict |
|---|---|---|
| `category` | a field declares `transitions` **and** `options`, and not one option carries `category` | **blocks** |
| `rollup` | a child entity holds a relation to a parent and carries its own `currency`/`money` column (or ≥4 countable ones), and no field on the parent rolls that edge up | reports |
| `formula` | one entity carries ≥2 `date`/`datetime`/`timestamp` columns and no `formula` anywhere on it | reports |
| `colorField` | a view groups by a closed-value field (`stateField`/`groupBy`/`groupField`), and **neither** the view declares `colorField` **nor** that field's options carry `category` | reports |

**Why `category` is the one that refuses, and it is a false-positive rate rather than an
importance judgment.** Measured across the 417 shipped packs: of 882 fields that declare
`transitions`, only 16 across 5 packs (1%) carry no `category` — the authors already write
this key, so a payload missing it is an outlier rather than a norm. The other three land on
12% / 15% / 18% of packs, and a domain without them *works*; it is merely missing an
optional capability. Trading a 12–18% false-red for that is how a gate gets permanently
routed around — the flag gets set on the first encounter and never unset, and what remains
is friction.

**What the missing `category` actually costs.** With no polarity declared the renderer
colours option chips and board column headers by **declaration index**: 「已取消」 sitting
third renders as the third colour. That produces a page which compiles, passes every static
gate, and is wrong in a way no reader can detect. `derive` is the last moment the key can
still be added — after `scaffold` the value is already in the contract, the fixture plan and
the seeded records, and `derive` refuses to run on a scaffolded root, so the only remaining
route is a whole round over again.

**How to answer it.** Write one `category` on each `options[]` value the block names, from
the six-word vocabulary — `positive` / `negative` / `warning` / `pending` / `info` /
`neutral` (see *A closed list's values carry their polarity* below for what each one draws)
— and derive again.

**`--allow-unstated-polarity` when the omission is a decision.** Some option sets genuinely
have no polarity: a city, a model number, a department is neither good nor bad. Rerun
`nocode derive <root> --stdin --allow-unstated-polarity` and the finding still prints, now
carrying `acknowledged: true`, and stops blocking. This is the same shape as
`--allow-field-loss` above and exists for the same reason: *「omitting this was a decision」*
and *「omitting this was an oversight」* have to look different on the board.

**Do not use it as a default switch, and do not guess a value to quiet the gate.** A guessed
`category` renders 「已取消」 green, which is worse than the grey it renders today, because
grey reads as unstyled and green reads as correct. The gate tells you *where* a sentence is
missing; only the author knows what the sentence says.

**It persists, and it counts attempts.** The whole list is written to
`forge/declaration-gap.json` beside the payload, and the next `derive` on the same root
reads it back. A gap reported a second time increments `attempt`, which is the signal that
the previous round's answer did not land on *this* position — the number is there so that a
second identical refusal is legible as a second one rather than as a first.

### A closed list's values carry their polarity, and a view says which column colours it

Ten declaration keys are known to reach pixels, each one verified in a real Chromium session
against a domain whose numbers can be checked by hand. Copy the shapes; the arithmetic beside
each is the evidence that the key is wired end to end rather than merely accepted.

```jsonc
// On a field. Both are computed on read; keep the real type.
{ "name": "leadDays",   "type": "number",   "derived": true,
  "formula": "dateDiff(startDate, orderedAt)" }        // → 30 / 10 / 298, exact day counts
{ "name": "overdue",    "type": "number",   "derived": true,
  "formula": "dateDiff($now, dueDate) > 0" }           // → 0 / 1

// On the parent of a relation edge, over the child's own money column.
{ "name": "billedTotal", "type": "currency", "derived": true,
  "rollup": { "entity": "Invoice", "via": "project", "aggregate": "sum", "field": "amount" } }
//   four child rows 8000 + 1200 + 6000 + 900        → ¥16,100
{ "name": "liveTotal",   "type": "currency", "derived": true,
  "rollup": { "entity": "Invoice", "via": "project", "aggregate": "sum", "field": "amount",
              "where": { "field": "status", "notIn": ["void"] } } }
//   the same four with two voided rows filtered out → ¥9,200
{ "name": "largeCount",  "type": "integer",  "derived": true,
  "rollup": { "entity": "Invoice", "via": "project", "aggregate": "count",
              "where": { "field": "amount", "gte": 5000 } } }
//   8000 and 6000 clear the floor, 1200 and 900 do not → 2

// On a relation field's target, to bring one of its columns onto this row.
{ "name": "rateApplied", "type": "number",   "derived": true,
  "lookupField": { "entity": "RateCard", "via": "rateCard", "field": "rate" } }
//   → 12.5 / 7.25 / 33 / 21, the four target rows' own values

// On a field a person reads a paragraph out of, not a line.
{ "name": "remarks", "label": "备注", "type": "longText" }
//   → truncated in the table, expanded in full in the record dialog
```

**函数一族与表单实时预览**（2026-09-06，短信面板实测）：`len(textField)`（字符数，按码点）、
`ceil / floor / round / abs(x)`、`min / max(a, b, …)`、`if(cond, a, b)`，与 `+ - * /`、比较、
`dateDiff` 同一门语言。带 `formula` 的派生列在**新建与编辑表单上实时预览**（读的人一边打字
一边看到数，`data-formula-preview`），rollup 仍只画一句「由系统自动维护」（它要别的行）。

```json
{ "name": "charCount",  "label": "字符数",   "type": "number", "derived": true, "formula": "len(body)" },
{ "name": "segments",   "label": "分段数",   "type": "number", "derived": true,
  "formula": "if(len(body) <= 70, 1, ceil(len(body) / 67))" },
{ "name": "creditCost", "label": "预计扣除", "type": "number", "derived": true,
  "formula": "if(len(body) <= 70, 1, ceil(len(body) / 67))" }
```

同一门语言还驱动 **`requiredWhen`**（条件必填）：`{ "name": "confirmDeduction", "type": "boolean",
"requiredWhen": "len(body) > 70" }` —— 条件成立时该列必填（复选框即「必须勾上」），表单随输入
把它标成必填并在提交时拦下，服务端 `normalizeData` 对绕过表单的写同样拒绝
（`SmsMessage.confirmDeduction is required when len(body) > 70`）。「用户确认前不得发送」「失败
原因在失败时必填」都这样声明，不再需要手写规则；一个恒为 1 的表达式与 `required: true` 等价。

```jsonc
// On a closed list's values. Six words, no others.
{ "name": "status", "label": "状态", "type": "status",
  "options": [
    { "value": "settled",   "label": "已结清", "category": "positive" },
    { "value": "void",      "label": "已作废", "category": "negative" },
    { "value": "overdue",   "label": "已逾期", "category": "warning"  },
    { "value": "submitted", "label": "已提交", "category": "pending"  },
    { "value": "draft",     "label": "草稿",   "category": "info"     },
    { "value": "archived",  "label": "已归档", "category": "neutral"  }
  ],
  "transitions": [ { "from": "draft", "to": "submitted", "label": "提交" } ] }
```

Six values, six distinguishable cell backgrounds. **`positive` / `negative` / `warning` take
the semantic palette; `pending` / `info` / `neutral` fall to the categorical one, and that is
deliberate** — `status-tone.tsx` argues it at length: only three of these six carry a
judgment a reader is entitled to read as one, and painting the other three in judgment
colours makes 「草稿」 look like a verdict. Do not file the palette difference as a defect.

Without `category` the renderer colours by **declaration index**: 「已作废」 sitting second
renders as the second colour, whatever the second colour happens to mean. That is what the
gate above refuses over, and it is also why guessing is worse than the grey: a wrong
`category` renders 「已作废」 green.

```jsonc
// On a view. `type`, not `kind`.
{ "id": "invoice-board", "type": "KanbanBoard", "title": "账单看板", "entity": "Invoice",
  "stateField": "status", "colorField": "status" }
//   → column headers tinted by polarity, and the same chip colour in the table beside it

{ "id": "invoice-calendar", "type": "CalendarView", "title": "计划账单日历", "entity": "Invoice",
  "schedule": { "dateField": "dueDate", "amountField": "amount", "maxItemsPerDay": 6 } }
//   → month grid, the amount inside each cell, and a 「+N」 on a day holding more than six
```

**The view key is `type`, and its values are `EntityList` / `EntityDetail` / `KanbanBoard` /
`CalendarView`.** Writing `kind: "calendar"` is **silently ignored** — nothing refuses it,
the page degrades to a `ChartView`, and the whole `schedule` block lands on a surface that
never reads it. That failure has no error message anywhere in the pipeline, which is the only
reason it is worth a paragraph.

`schedule.amountField` names a **quantity** — `currency`, `number`, `integer`, `decimal`,
`duration`, `percent`. It is read as a number. A `datetime`, `text` or `status` column is not
one: a NightPOS shift calendar declared `amountField: "startAt"`, `Number(<ISO 串>)` is NaN,
and all 12 records on the desktop grid printed a literal `NaN` — a `judge --url` blocker,
with typecheck, build, the contract gates and `smoke` all green. `payload-lint` now refuses
it as `NOCODE_SCHEDULE_AMOUNT_NOT_NUMERIC`, and the renderer keeps a non-quantity column out
of the amount slot, so past that gate the key merely does nothing. **A calendar that wants
the start time in each cell is not asking for this key.**

`schedule.dateField` names a `date` column, or a `dateRange` one where that is the only
dated column the entity has — `prdSchedule` reads those two types and nothing else. A
`datetime` is an audit stamp far more often than a planned-on day, and `occurrences` buckets
by calendar day, so an axis on one keys the grid on the wrong thing.

**A `dateRange` axis currently draws an empty grid.** Its stored value is the ISO 8601
interval scalar `2026-08-15/2026-08-19`, and `@shared/recurrence`'s `dayKey` — which
`occurrences` buckets with — reads only `YYYY-MM-DD` or something `new Date()` parses.
`new Date('2026-08-15/2026-08-19')` is `Invalid Date`, so every record returns no
occurrences. The page still binds to the right entity and mounts the real calendar
component, which is strictly better than the list it used to degrade to; the cells fill in
once `dayKey` reads an interval's start. Tracked by
`tests/schedule-daterange-axis.test.mjs`, whose last case asserts the gap rather than the
fix, so closing it turns that test red on purpose.

**A field the server fills is declared, not left to the operator.** The renderer already
draws one: `entity-form.tsx` prints 「保存时自动生成」 / "Generated automatically on save" in
place of the control whenever the contract marks a field `generatedOnCreate`. Nothing in a
payload has to invent that, and nothing in this file used to say it existed — which is how
a delivered memorial shipped a create form asking its administrator to type the Slug and
upload the QR code the request says are generated on save, beside six counters
(访问量/蜡烛/鲜花/照片/记忆/评论) that a person could edit by hand. The review recorded it as
「自动生成规则未实现」; the rule was implementable and unmentioned.

Two declarations produce the mark, and `projectContract` reads both:

* `"sourceType": "autonumber"` on the field — a serial the server allocates.
  For an explicit document format, also declare `"autonumberFormat":
  { "prefix": "INV", "date": "YYYYMMDD", "padding": 4 }`. The date is UTC;
  `YYYYMM` and `YYYY` are supported, and omitting `date` keeps one sequence.
  Allocation works on an empty database and ignores client-supplied values for
  formatted fields. Padding is 1–12 digits; the sequence grows rather than wraps.

Related-record validation is explicit under `rules.validation`: use
`{ "type": "validation", "entity": "Adjustment", "effect": { "related":
{ "via": "order", "field": "status", "equals": "canceled" }, "message": "Cancel the order first" } }`.
To require matching ownership, replace `equals` with `"matchesRecord": "customer"`;
the related order's `customer` must match this adjustment's `customer`. Relation
identities and database IDs resolve to the same record. Missing related records or
malformed explicit rules refuse the write. Declare one rule per requirement; no
ownership relationship is inferred from names. `total` limits read the parent's
current rollups/formulas, and create/update validation runs in the write transaction.

Three further `effect` shapes are executed by the same compiler, and they exist because
they are the rules deliveries kept hand-writing into `business-rules.ts` — a file this
flow never writes. Measured: round-32 moved one product from Final 0.6449 to 0.7468 with
five such rules, while 9 of that batch's 14 deliveries shipped a `business-rules.ts`
byte-identical to the template.

* `"requireParentState": { "via": "store", "field": "status", "values": ["营业中"] }` —
  refuses (400) when the parent reached through this entity's own relation field is not
  in one of those states. 门店停业时不能开台. **Asked on create only**; add `"onAdvance": true`
  to ask again when an update moves the record into a non-initial state. That default is not
  a convenience: 「已结账」 is a later state, so asking on advance locks every order opened
  before the store paused, and the PRD that motivated this rule says in as many words that a
  paused store must still be able to settle what is already open. An unresolvable parent
  passes, a resolved parent with that column empty is refused.
  For a **threshold** on the parent instead of a membership test, replace `values` with
  `"operator"` + `"value"`: `{ "via": "patient", "field": "balance", "operator": "<=",
  "value": 0 }` — 患者结清了才能交付. The operators are the four ordered ones from
  `transitions.condition` (`<` `<=` `>` `>=`) and they run the *same* comparator, so
  `balance` being empty is not 0: an unfilled balance is refused, not waved through as
  settled. Declare `values` or `operator`+`value`, never both. This shape exists because
  it used to fall between two gates — an edge's `condition` compares but reads only its
  own row, while `requireParentState` crosses the relation but only matched an enum — and
  the delivery that landed in that gap shipped goods against an unsettled balance
  (`complex-saas-01`, D0=0.1 multiplying that product's final down to 0.031).
* `"freezeAfter": { "states": ["已结账"], "fields": ["total", "snapshot"] }` — refuses (400)
  an update that changes one of those columns while the record *already stood* in one of
  those states. The state is read from the row before the write, so the settling write
  itself (state + amount in one go) is not refused. Add `"field"` to name the state column
  when the entity has more than one lifecycle.
* `"noOverlap": { "subject": "employee", "start": "startsAt", "end": "endsAt",
  "when": { "field": "status", "values": ["已发布"] } }` — refuses (409) a write whose
  `[start, end)` interval intersects another row with the same subject. Half-open, so
  abutting intervals do not clash; `when` is asked of both sides, so a draft neither blocks
  nor is blocked, and publishing it is the write that is refused. Updates never collide
  with themselves.

All three name columns of this entity except `requireParentState.field`, which names a
column on the entity the relation points at. A reference to a column the contract does not
declare makes the whole rule vanish silently at compile time — `derive` reports that as
`validation-rule-names-unknown-column` while the payload is still the only thing to change.

For a password-and-PIN entrance, declare `evalAccess.pin: "per-account"`,
`idleMs: 120000`, and `credentialAdminRoles: ["admin"]` using actual declared role IDs.
`derive` gives every account its own PIN (derived from its identifier, stable across
runs), compiles only the `scrypt-v1` hash into `accounts[].pinHash`, and the handover
prints the plaintext per account — so the audit trail can tell the reviewers apart.
A shared `evalAccess.pinHash` (one salted `scrypt-v1$salt$digest` from
`hashAccountPasscode`) is still accepted and means one PIN for every account.
Do not put a plaintext PIN in the domain. The server persists hashed credentials,
requires both values at sign-in, locks idle sessions independently of background
reads, and permits PIN unlock only within the original session's absolute lifetime.
The generated entrance asks for PIN; an idle lock hides the product until unlocked.
Authorized managers can change passwords/PINs; changes revoke that account's sessions.
The credential audit records who changed which account and when, never the secret.

Opt an entity into recoverable deletion with `"deletion": { "mode": "soft",
"managerRoles": ["admin"] }`. Ordinary delete grants still control moving a record
to trash. Only the named manager roles may list, restore or permanently delete its
snapshot. Restoring rechecks current validation rules and increments the version.
For the review surface, declare `"systemResource": "trash"` on a routed list View
restricted to those manager roles. It shows real deleted records, actor and timestamp,
file downloads, restore and permanent-delete controls. Permanent deletion clears the
snapshot and its audit payloads while retaining actor/time/action metadata.
* a workflow that stamps it after the record exists:

  ```json
  { "id": "stamp-memorial-identity", "label": "生成 Slug 与二维码", "enabled": true,
    "trigger": { "type": "record_created", "entity": "MemorialDeceased", "phase": "after_save" },
    "steps": [{ "id": "stamp", "type": "update_record",
                "values": {
                  "slug": "{{ $record.name | slug }}",
                  "qrCodeUrl": "https://api.qrserver.com/v1/create-qr-code/?size=240x240&data={{ $app.publicUrl }}/memorial/{{ $record.name | slug }}"
                } }] }
  ```

  **Build the value; do not point a field at `$record.id`.** A step's `values` may carry
  `{{ … }}` holes — text outside a hole is literal, and inside it names `$record.<field>`,
  `$app.publicUrl`, `$now`, `$user.id`, `$tenant.id` or a literal, optionally through a
  filter such as `| slug` or `| date`. A bare `$record.id` resolves to the row's UUID, which
  is the right value for nothing a person reads: a delivered memorial wrote both `slug` and
  `qrCodeUrl` that way and shipped `/memorial/8f3a…` where the request asks for
  `/memorial/joao-batista-da-silva`, with a UUID sitting in an image field that rendered as
  a broken image on every record created through the form — so its administrator could not
  create a usable memorial at all. An image or URL field needs an *address*; give it one.
  The same mistake stamps a UUID into a `referenceNumber` an audit trail quotes.

  Every field named in a `update_record` step's `values` is marked, so one workflow covers
  a whole entity's generated set. `set_state` steps are deliberately excluded: an opening
  state is a value an operator may still have a say in.

A counter is the same question asked about a number: if the product derives it, stamp it
and let the form stop collecting it. If nothing stamps it, it is an ordinary field a person
maintains, and shipping it as an editable input is then correct rather than a defect —
which is the distinction the payload is what decides.

**Author `entityPresentation` in the same payload.** It is per-entity, not per-page, so it
belongs to exactly the pass that already holds the whole domain, and it costs no extra
round trip. One entry per entity — `{ entityName, preferredPattern, rationale }` — naming
the shape that entity's records want: `Schedule-aware list or timeline with temporal
grouping`, `Protected document envelope with party rail`, `Compact media-assisted grid
with status and inventory context`.

Every one of the 416 shipped packs carries this per entity and a derived pack carries only
what you write, which makes a derived product the one kind whose pages were never told how
any of its records want to be laid out. Do not skip it on the assumption that the fields
imply it: the rule that reads a lifecycle field and concludes "status queue" was built,
measured against all 1,086 shipped entries, and deleted — it agrees with the catalogue on
205 and contradicts it on 568, because the catalogue reads the same lifecycle and still
answers `Protected document envelope with party rail` for a signing request. Entities you
leave out come back as `unpresentedEntities`; a product missing them still renders, its
pages just render alike.

### Images are record data, not decoration

**Declare `image` on every entity a person looks at, and say what the pictures are for.**
A photograph is a field before it is a picture: `fixtures --apply` seeds one only into a
field typed `image`, so an entity that declares none can never show one, on any surface,
whatever else is right. The renderer is already waiting for it — `RecordThumb` draws in
the table, the card grid, the board cover and the dashboard row, and `media: 'grid'` turns
a list into a catalogue *only* when the entity has a picture to put on the cards.

Measured: **174 of the 416 shipped packs (42%) declare an image field**, and a derived
domain declares one only when the payload says so. A 35-entity, 59-View product shipped
without a single `<img>` for exactly this reason — nothing was broken, no field asked for
a photograph.

So: `{"name":"photo","label":"照片","type":"image"}` on the listing, the dish, the room,
the property, the vehicle, the person, the exhibit — anything a reader looks at rather
than reads. Then set `imagery` at the payload's top level to say what those pictures are
of and how they should be treated (`{ role, treatment, fallback }`); it is the same slot
all 416 packs carry, and it is what tells a page whether a photograph is the subject or a
thumbnail beside one. Omit `imagery` and a sensible default is written from the fields you
declared; omit the fields and `derive` reports `photographs: { fields: [] }` with the
sentence that gets one added.

**What this is not**: filling empty space with pictures. The catalogue rejects that in 124
of its 1,387 `antiPatterns` — "decorative furniture", "decorative particle effects",
"a generic pastel spa hero" — and it is right to. A photograph earns its place by being
*this record's*, which is why it is a field and not a layout decision.

### Durable state-change records

Use `trigger: { type: "record_transitioned", entity: "Incident", field: "status", to: "resolved" }`
with `create_record` steps for durable notifications or related records after a state change.
`field` defaults to the entity state field; `from` and `to` are optional values or arrays.
Direct transitions, state edits, commands and approval moves run these effects in the same
transaction. If an effect fails, the state change and audit roll back. Unchanged states do
not emit effects. This creates local records; it does not imply push delivery.

A `create_record` step may explicitly set `onInsertError: "log_and_continue"` for an
optional local insertion. The default remains full rollback. Only native SQLite physical
storage failures at that target INSERT (BUSY, LOCKED, READONLY, IOERR, FULL) can continue,
after a savepoint restores all work in that effect. Invalid input, permission/state/version
refusals, integrity constraints and audit failures still abort. Other step types and policy
values are rejected. A failure emits `console.error('record_insert_failed', …)` with source
and effect identifiers, not payload values, and creates no target record. This log describes
an attempted effect, not a committed posting or a retry queue; a later required step can
still roll back the whole operation. Authored multi-write effects can use the provider's
`executeInsertEffect(context, synchronousCallback)` to include the entire replacement in
one savepoint. Its failed result has no record/id. Recovery requires checking actual
records and an authorized, idempotent repair; do not replay a completed business command.

For an explicitly mobile shell, declare `layout: { type: "bottom-tabs", views: ["home", "inbox", "profile"] }`.
The named destinations remain subject to the actor's permissions and reserve space above the mobile safe area.

When several roles share one account entity, declare `subject: { entity: "User", roleField: "role" }` on each role.
The stored role field controls account login and evaluation-fixture identity; its values must match role ids.
For privileged staff who choose relationships and operate across records, add `bindRelations: false`.
This retains their explicit entity grants instead of inferring subject row scopes or binding every relationship to the staff account.

For a discussion whose visibility follows a parent, declare an entity grant such as
`Comment: { read: true, create: true, parentScope: "incident", actorFields: ["author"] }`.
`parentScope` names a relation field and requires read access to its referenced record for
each child read or write. `actorFields` binds only declared relations to the account subject,
including when the role otherwise uses `bindRelations: false`. A subject `labelField` names
the non-sensitive account field used for audit names; audit changes retain field permissions.

### A declared ceiling needs a rule that reads it

A numeric column whose name ends in `Limit` / `Quota` / `Allowance` / `Cap` (or 上限 / 额度 /
配额 / 限额) is a promise to refuse something. Declaring the column is not the refusal. One
pressure delivery carried `Merchant.storeLimit = 10`; opening the 8th through 11th store
returned `200` seven times in a row and read back 11 stores. Another named the same column
`storeQuota`, with the same result. Both were judged D0, and D0 multiplies the whole score.

The runtime has enforced this from the start — `totalConstraintsOf` / `totalConflict` in
`record-invariants.ts`. What was missing is the declaration. Across 417 factory packs, 9 carry
a numeric ceiling column and only 1 declares a rule that reads it.

Count children against a number on the parent:

```json
{"kind":"rule",
 "definition":{"type":"validation","entity":"Store",
   "effect":{"total":{"via":"merchant","aggregate":"count"},
             "refuse":"> parent.storeLimit",
             "message":"This merchant has reached its store limit."}}}
```

Sum a column instead of counting rows by naming `field` and using `sum`:

```json
{"kind":"rule",
 "definition":{"type":"validation","entity":"OrderLine",
   "effect":{"total":{"via":"order","field":"amount","aggregate":"sum"},
             "refuse":"> parent.creditLimit"}}}
```

`effect` sits **inside** `definition`, and `kind` is `"rule"` — `totalConstraintsOf` reads it
there and skips anything else. `via` is the child's relation field pointing at the parent;
`refuse` compares the aggregate to a column on that parent with `>`, `>=`, `<` or `<=`.
`aggregate: "count"` needs no `field`; `sum` requires one. The check runs inside the write's
transaction, so a refusal leaves nothing behind.

Not every ceiling is an aggregate. `Berth.maxLoa` bounds one vessel's length, not the sum over
vessels — that is a per-record validation on the child, not a `total`. And some columns that
read like ceilings are not: a sales `quota` is a target you are meant to exceed, so refusing
past it inverts the feature. The precheck only reports that **nothing reads the column**; which
of the three it is, is yours to decide. If the column is display-only, say so in its
description.

### A subject role's row scope reaches one hop, and detail tables usually sit two

Declaring `subject` makes the compiler rewrite that role's `read` / `update` / `delete` from
`true` into `record.<relation> == user.subjectId`, and `<relation>` is a column pointing
**directly** at the subject entity. A detail table points at its host instead, so nothing is
rewritten and the bare `true` ships as read-the-whole-table. Nothing downstream corrects it:
`allowed()` short-circuits on `value === true`, and `scopeConflict` — the check written to
close exactly this hole — only stands up for a role that declares `tenantField`.

Measured as a D0 blocker on a delivered personal-training SaaS: the client's `/routines` and
`/nutrition-plans` answered "no access" while `/routine-items` listed twelve rows of three
other clients' plans. The host layer was sealed and the plans themselves were in the detail
table. Contract, seed, `smoke` and `judge --business` were all green — every one of them
verifies against the contract, and the contract said `true`.

Two spellings fix it. Follow the host with
`RoutineItem: { read: true, parentScope: "routine" }`, which resolves each child read through
its host row and therefore needs the host's own grant to be present — a sealed host makes the
detail table equally empty, which is the other half of the blocker above. Or give the detail
table a column the compiler can reach: a `required`, `assignedOnCreate` relation straight to
the subject entity, which the form never asks for and creation stamps. A table every role
legitimately reads whole — a public catalogue, a shared ledger — keeps `read: true`, and
`NOCODE_SUBJECT_READ_UNNARROWED_VIA_HOST` is the record of that decision.

Translations may supply `roles`, `actions`, `transitions` (keyed by the original label),
`metrics` and `queries` (original labels), `charts` (chart IDs), and per-entity `optionLabels`
(`field -> stored value -> label`). These change presentation labels while preserving
stored values, transition targets and permission keys.

### A terminal edge may require the column that explains it

An edge may declare `requireFields: ["cancelReason"]`. The move is then refused unless those
columns arrive with it, and the refusal names them. Enforcement already exists on every path
that moves a record — the transition control, a command's `set_state`, an approval move and a
plain state edit all run `evaluateTransitionConstraints()` — so this key is a declaration, not
a feature request.

Declare it on the edges that end a record, where nothing later can fill the gap. Without it,
`cancel` succeeds with no reason attached and the seeder fills that column with a sentence it
invented, which reads like business data in the delivered product. Do not reach for
`required: true` on the column instead: that demands it on every path, including the create
and the ordinary updates that never reach the terminal state. A column that exists for one
edge should be required by that edge only.

`derive` reports `NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID` when a machine has exactly one
terminal state, two or more states funnel into it, the entity carries an optional free-text
column, and `requireFields` appears nowhere on that entity. Those four together mean the
outcome is encoded neither in *which* end state was reached (there is only one) nor in the
path (several converge) — so it can only live in a column, and none is asked for. Writing the
key once anywhere on the entity ends the question. Calibrated at 21 of 417 packs.

`NOCODE_CANCELLATION_REASON_UNCOLLECTED` 判的是同一件事上那条判据够不到的一半。它问的形状更硬：
这张表上有一列，名字**同时**说了「原因」和「取消 / 驳回 / 作废」这个具体动作 —— `cancelReason`、
`rejectReason`、`Motivo da suspensão` —— 而**走进**那个状态的边没有把它写进 `requireFields`。这样
一列只为那一次动作存在，边不要它，对话框就直接跳确认：点完记录已经取消，原因那一格从头到尾没
出现过，那一列在库里永远是空的。

上面那条判据看不见它有两个原因，都是量出来的：它要求终态**只有一个**（一份定制家具订单的终态是
`Delivered` 与 `Cancelled` 两个，于是整个实体被跳过），也允许作者在任意一条边上写过一次
`requireFields` 就整个实体放行。**离开**取消态的边不被问 —— `已驳回 → 草稿`「退回修改」是一条
恢复边，理由在走上一条边时就收过了。

要是取消原因本来是「选一个 + 选了其他再填文本」：契约表达不了「选了其他才必填」，所以声明两列，
把带 `options` 的那一个闭集放进 `requireFields`，另一列自由文本承接「其他」。三版判据的语料标定：
「凡是取消边都得要原因」在 808 条边上报 792 条（98%，噪音）；「表上有『原因』列的取消边」报 22 of
38（58%，`备注`/`说明` 被当成理由）；现在这条 13 条边命中 1 条，出厂 pack 命中 0 条。

### 联动的两级，要么两级都是闭集，要么提成一张表

一对「省 → 市」这样的输入，契约里**没有任何键**能表达「B 的取值集合由 A 决定」：`fields[]` 上没有
`dependsOn` / `parentField`，`field-render.tsx` 与 `record-form-dialog.tsx` 也不读这样的键。所以一旦
粗的那一级写成闭集、细的那一级写成开放文本，两级之间就只剩「同一张表上相邻」这一个巧合 —— 粗的
那一格选完，细的那一格既不收窄也不校验，一条 MS 省的记录填得进另一个省的城市。

`derive` 报 `NOCODE_ADMINISTRATIVE_CASCADE_LOST`。两条路能真的把关系留住：把细的那一级也声明成闭集，
取值里带上它属于哪一个粗级（`"MS / Campo Grande"`），一格同时说清两级；或者把细的那一级提成自己的
实体、`relation` 指过去，并在那张表上放一列指向粗级的 `relation` —— 关系边是这份契约唯一能表达从属
的东西。要是这一对本来就不联动，把粗的那一级的 `options` 也去掉，让两格一样松：现在这个形状的问题
正是**看起来**联动。

两级都是闭集时不报（每一格都拦得住非法值，欠的是渲染器而不是契约），两级都是自由文本时也不报
（缺的是闭集本身）。带 `transitions` 的那一列是这张表的状态机、不可能是行政区划，先排掉 ——
语料里 `Estado` / `State` 出现 29 次**全部**是生命周期，真的是联邦州的那三列作者写的是 `UF` /
`州（UF）` / `州`。标定：2075 个实体里满足「同表同时有粗细两级」的 1 个，命中 1 个，出厂 pack 0 个；
不排 `transitions` 是 3 个命中 2 个误报。

### 审批是自己的一条边

请求写「结果需医生批准」「经主管核准后付款」「由商户管理员审批」，说的是这个动作要**别人签字**。
它在契约里有自己的位置，而作者最常犯的错是把它并进下一条边——交付、发放、结算——于是审批
角色的看板上只剩下一个「交付」按钮，「谁批准的」变成交付对话框里的一个文本框，审批时间永远为空。

实测一份检验科交付（Pioneer）：PRD 写「结果需医生批准。当余额为零且结果已交付，可发送通知」。
载荷只有一条边 `已完成 → 已交付`，`requireFields: ["approvedBy"]`，`approvedBy` 是 `text`。
医生对一条未审批的记录只看得到「交付结果」；对话框要求填「Approved by doctor」，输入医生的名字
或邮箱都被拒（那条边上还挂着一个 `recipients` 写错的通知，见上一节）；记录保持已完成且未审批。
验收判成 D0 的 blocker：「指定医生审批并交付结果的黄金流程无法完成」，整份分数乘以 0.5。

正确的形状是**两条边、两道门**：

```json
{ "from": "已完成", "to": "已批准", "label": "医生批准", "allowedRoles": ["doctor"] },
{ "from": "已批准", "to": "已交付", "label": "交付结果",
  "condition": { "field": "balance", "operator": "==", "value": 0 } }
```

- 审批边只给审批角色（`allowedRoles`），或者更完整地写 `rules.approval` 配工作流的
  `approval_gate`；**指定**某位医生才能签，写 `effect.approverField`，指向一条到医生账号实体的
  关系列——不是那个人的名字，是那条关系。
- 谁批准的、什么时候批的，由服务端从当前登录人盖下来：
  `record_transitioned { "to": "已批准" }` → `update_record { "approvedBy": "$user.id", "approvedAt": "{{ $now }}" }`。
  不要用 `requireFields` 的文本列让操作者自己打字——一个自由文本列证明不了任何身份。
- 余额为零这类门（`condition`，或跨实体时 `business-rules.ts` 的 `beforeTransition`）挂在
  **交付**那条边上，不挂在审批边上：医生先签，收银再交。

`derive` 报 `NOCODE_APPROVAL_STATED_NOT_DECLARED`：请求有句子说要审批/批准/核准，而 payload 既没有
`rules.approval`、没有 `approval_gate`，状态机里也没有「已批准」这样的状态或边（「审批中」「待审批」
不算——那是送审，不是签字）。报 `NOCODE_APPROVER_COLLECTED_AS_TEXT`：某条边的 `requireFields` 里放了
一个叫审批人的文本列。本机 69 份真实运行标定：11 份请求说了审批，2 份载荷没做，其中一份就是那次
blocker 的同题；其余 9 份三种形状各有。

### 审批那条边要说得出谁来批

有那条边不等于有审批。`allowedRoles` 空着的时候，那条边对**每个**持有 `transitions` 授权的角色
都开；`rules.approval` 的 `approverRoles` 空着的时候，服务端自己写明「空的 `approverRoles` 放行
任何人」。两种空法的结果一样：提交的人自己就能批自己那一条。

实测 pt-comex 那一份：以 报价人员 登录，「老板资料复核通过」这个动作可见、点下去返回 HTTP 200，
审计记录里 `actor_id=persona-quote`。步骤名里明明写着「老板」，而那份契约一个字都没说只有老板
能走。它连同另外三条门禁绕过一起被判成 blocker，D0=0.1 —— D0 是乘数，那一份 final 只剩 0.225。

所以请求说了要别人签字时，审批边上必须有一句话说得出「别人」是谁。四种写法任选：

```json
{ "from": "待复核", "to": "已复核", "label": "老板资料复核通过", "allowedRoles": ["owner"] }
```

或 `rules.approval` 的 `effect.approverRoles` / `effect.approverField`（指定某一个人时用后者，
指向一条到身份表的关系列）、工作流 `approval_gate` 点名审批角色、或者在角色那一侧把
`transitions` 单独授给审批角色。

`derive` 报 `NOCODE_APPROVAL_DECIDER_UNNAMED`：请求有句子说要审批，payload 也确实有审批决定边，
但没有一条说得出谁来批。判据的收窄全在请求那一侧 —— 417 个出厂包里 116 包有审批决定步骤，其中
115 包没指定任何审批人，光看载荷是一张墙纸；请求说了要别人签字，才有「别人」是谁这个问题。

### A child row that spends a parent budget

When child rows each carry money and a parent record carries the total they add up against,
the ceiling is a declaration, not arithmetic the UI can be trusted to do. Write it in
`rules[]` on the **child** entity:

```json
{
  "entity": "Payment",
  "effect": {
    "total": { "via": "sale", "field": "amount", "aggregate": "sum" },
    "refuse": "> parent.totalAmount",
    "message": "收款合计不能超过该销售的总额"
  }
}
```

`via` is the child's relation column pointing at the parent, `field` is the column being
summed, and `refuse` writes only the right-hand side — the left is always the running total,
so a full expression would wrongly suggest the left side is yours to choose. Use
`"aggregate": "count"` and omit `field` to cap the number of rows instead of their sum.
Enforcement already exists: `totalConstraintsOf()` compiles this into a guard that runs on
every child write, so this key is a declaration, not a feature request.

Do not reach for `max` on the child's amount column instead. `max` bounds a **single** row,
and the failure here is the **sum**: a ₺140,000 sale paid 40,000 + 100,000 + 1 overshoots by
₺1 with no individual payment anywhere near any per-row bound. Prose in `condition` does not
work either — only `effect.total` is compiled, so an unparseable sentence leaves the gate
green and the money wrong.

`derive` refuses with `NOCODE_AMOUNT_CEILING_UNSAID` when a child entity has exactly one
relation into a parent, both the child's summed column and the parent's ceiling column are
`currency`, their names read as an instalment and a total respectively, and the parent carries
a state machine — yet no rule anywhere declares `effect.total`. The name reading is deliberate
and is the only signal for *commensurability*: measured on the shipped corpus, "both sides
numeric" matches 105 of 417 packs and pairs `Category.sortOrder` with `Resource.viewCount`,
while this shape matches 7 and pairs `BookingOrder.totalAmount` with `Payment.amount`.
There is a second, equally valid route: give the parent a `rollup` column over the child
(`{"name": "paidTotal", "rollup": {"entity": "Payment", "via": "sale", "aggregate": "sum",
"field": "amount"}}`) and declare a record invariant that references it
(`record.paidTotal > record.totalAmount` → refuse). The invariant is re-checked from the
child side, because inserting a child changes the compared value without writing a single
byte to the parent row — that side used to be blind, and a 140,000 sale with one payment of 1
persisted with a gap of 99,998. The rollup alone is not enough: it displays a number, it does
not refuse anything.

Declaring either route once ends the question; if there genuinely is no ceiling, the
parent's column should not be named as a total.

### `integrations[].kind` is what the runtime dispatches on

`kind` selects the adapter. An integration that sends mail must say `kind: "smtp"`; one that
posts to a URL says `kind: "webhook"`. The word is not a label — nothing reads the `id` or
the description to decide how to deliver.

So installing a mail client and declaring `kind: "webhook"` produces a product that cannot
send a single message while every static gate stays green: the dependency resolves, the
contract compiles, the button renders. `derive` reports
`NOCODE_INTEGRATION_KIND_CONTRADICTS_SCAFFOLD` when `generated-app/package.json` carries a
mail client (`nodemailer`, `@sendgrid/mail`, `resend`, `postmark`, `mailgun.js`) and no
integration declares a mail `kind`. Fix the word, or drop the dependency if the product does
not send mail. Adding sending code elsewhere does not help — the declared `kind` still decides
which adapter runs.

### 图片完整显示

图片字段（`image`）可声明 `imageFit: "contain"`，完整显示二维码、图表、地图或标识；`"cover"` 保持照片铺满裁切，未声明时默认 `cover`。该字段显示约定应用于详情、列表、卡片和关联图片，不通过字段名或图片地址猜测用途。大图查看始终显示完整图片。

An `EntityList` can declare `inbox` to present received notifications with language-specific
content, unread filtering, persisted read acknowledgements and links to the referenced record:

```json
{"inbox":{"titleFields":{"ar":"title","en":"titleEn"},"bodyFields":{"ar":"bodyAr","en":"bodyEn"},"readField":"isRead","dateField":"createdAt","targetField":"incident","targetView":"incident-detail"}}
```

The named fields must be declared and readable. `targetField` must relate to the entity of
the named Detail view. A read acknowledgement uses the record's update permission and
version; errors retain the unread state. Refresh retrieves records from the server. This
presentation does not itself add a real-time transport or device push.

A `create_record` workflow step may declare `recipients: { role: "security", field: "recipient" }`
to create one record per currently active account in that role. The role must declare a
subject entity and `roleField`; the target field must relate to that subject entity. When
the source has a tenant, recipients stay within that tenant. Recipient selection and writes
share the source transaction, and malformed declarations fail instead of silently using a
sample account. This creates local notification records, not external delivery receipts.

**A malformed `recipients` refuses the move, not the notification.** The server resolves it
inside the transaction of the transition that fired the workflow, so a role without
`subject`, or a `field` that is not a relation into that subject entity, answers the *transition*
with 400 (`Workflow recipients must name an account role and a matching recipient relation`)
and the record stays where it was. A delivered laboratory console lost its golden path this
way — the 已完成 → 已交付 edge named a text column as the recipient, and delivering a result
became the blocker that halved the score. `derive` now refuses the shape on the payload as
`workflow-recipients-unresolvable`, `payload-lint` reports it as
`NOCODE_WORKFLOW_RECIPIENTS_UNRESOLVABLE`, and `verify`'s `contract-defects` gate fails on it.

### 产品自己的调色板与字体：`visualSystem`

请求说了风格，载荷就有地方回答它——而这个键此前没有出现在 `payload derive` 里，
所以没有任何一份作者写的领域用过它。

```json
"visualSystem": {
  "colorTokens": [
    { "token": "canvas",  "value": "#1c1410" },
    { "token": "surface", "value": "#2a1f18" },
    { "token": "text",    "value": "#f4e9dc" },
    { "token": "accent",  "value": "#c9962c" },
    { "token": "border",  "value": "#5b4632" }
  ],
  "typography": [
    { "role": "display", "family": "\"Playfair Display\", \"Noto Serif SC\", ui-serif, Georgia, serif" },
    { "role": "body",    "family": "\"Inter\", \"Noto Sans SC\", ui-sans-serif, system-ui, sans-serif" },
    { "role": "utility", "family": "ui-monospace, SFMono-Regular, Menlo, monospace" }
  ],
  "density": "spacious",
  "radius": "medium"
}
```

五个 `colorTokens` 一个都不能少，每个都是 `#rrggbb`；三个 `typography` 角色是
`display` / `body` / **`utility`**——不是 `mono`，那是 `resolveVisualSystem` 内部对同一条
字体栈的叫法，写进载荷会被编译器拒掉。`density` 取 `compact|spacious|airy`，
`radius` 取 `sharp|small|medium|soft`。

**不写它才是常态。** 缺省时 `resolveVisualSystem` 来决定：受众定密度、给色相定向，
产品名字的稳定哈希在那个范围里抽一个，每个颜色再按它将被阅读的对比度**解**出来——
是个好默认，而且是**有种子**的，两个产品不会撞色。它还会读请求里明说的色彩家族
（温暖 / 冷 / 大地 / 中性 / 低饱和 及其英文写法）并把抽签范围收窄到那一族，所以请求里
写了这些词的，这里什么都不用写。

**要写的是这一种**：请求点名了一个那几个家族词表达不了的样子——非洲中心、皇家、
art-deco、赛博朋克，或者品牌自己的十六进制值。实测一份个人品牌站写着
「非洲中心或皇家风格」：两个词都不在家族表里，于是调色板来自名字哈希，而验收评审
按那个观感给品牌分。

**写错的代价是整块调色板静默消失。** `create-vite-app.mjs` 在 `try` 里编译它，
而 `catch` 只在 `compile-tokens` 模式下重抛；派生包是 `recommendation-advisory`，
于是异常被吞掉，`client/src/business-theme.css` 根本不写——`--business-color-*` 那五十个
变量全部未定义，`scaffold` 退出 0，每一道静态门都是绿的。实测就是一个角色名写成
`mono` 造成的。`derive` 现在先替你编一遍，编不过就报 `NOCODE_VISUAL_SYSTEM_UNCOMPILABLE`
并把编译器的原话带出来——这是写这个键还算安全的唯一理由。

### 一份译表是十一格，不是文档里列出的那四格

`translations` 按语言给一份译表。`contract-translation.ts` 读的是**十一个槽位**，而这份
文档此前的多语言拒绝信只列了四个、`payload derive` 一个都没列——照着那四个写出来的译表
必然是半份，切过去的读者会同屏看到两种文字。

一份完整的译表是这个形状：

```json
{"name":"…","subtitle":"…","entities":{"<E>":{"label":"…","fields":{"<field>":"…"},"optionLabels":{"<field>":{"<value>":"…"}}}},"views":{"<viewId>":"…"},"navigation":{"<viewId>":"…"},"navigationGroups":{"<分组名>":"…"},"metrics":{"<瓦片 label>":"…"},"roles":{"<roleId>":"…"},"actions":{"<actionId>":"…"},"transitions":{"<边的 label>":"…"},"charts":{"<图表 id>":"…"},"reports":{"<reportId>":{"label":"…","columns":{"<列>":"…"}}}}
```

`metrics` 与 `transitions` 用的是**原文标签**作键，不是 id——渲染器就是这么查的。

状态值本身不翻：它是服务端存的字符串，换语言不该改数据。要让读者看到译文，用实体下的
`optionLabels`，那一层只换显示。

`derive` 报 `NOCODE_TRANSLATION_SLOTS_INCOMPLETE`，并逐语言列出缺的格。

### 「增减」「加一个印章」写在 `update_record` 的值里，不写进 `business-rules.ts`

`update_record` 步骤的 `values` 原来只收字面量和整列照抄（`$record.<field>`），于是
「库存管理模块：支持增减操作」「标记交付时客户印章 +1」在契约里说不出来，只能落到
`business-rules.ts` —— 而那里的规则 `verify` 一个字都看不见。现在一列一个运算一个字面量
的算术是这门语言的一部分：

```jsonc
{ "id": "sumar-uno", "type": "update_record", "values": { "cantidad": "$record.cantidad + 1" } }
{ "id": "restar-uno", "type": "update_record", "values": { "cantidad": "$record.cantidad - 1" } }
```

整串匹配：一个列名、一个 `+`/`-`、一个非负字面量；别的形状都不是算术，按原来的整列照抄读。
空列从 0 起算；列上声明的 `validation: { min: 0 }` 照旧拒绝会越线的那一步——「数量不能变为负数」
不必再写一条规则。一趟洗车店实测：两个动作按下去 12 → 13 → 12，smoke 的「按了要有变化」判据
拿到的正是这一格。

### `queries` 是平的，不要自己写 `definition`

```jsonc
// ✓ 文档的形状：查询的每一部分都和 id、label 并排
{ "id": "bekleyen", "label": "待处理请求", "source": "Budget", "where": "status == \"pending\"",
  "measures": [{ "id": "toplam", "field": "total", "aggregate": "sum" }] }
// ✗ 自己包一层：编译器还会再包一层，`where` 落到 definition.definition
{ "id": "bekleyen", "label": "待处理请求", "definition": { "source": "Budget", "where": "…" } }
```

编译器把每条查询包成 `{ id, definition: {…} }`。作者自己写的 `definition` 因此落到
`definition.definition`，运行时读 `definition.where` 得到 `undefined` —— **这条查询匹配所有
行**，声明的 `measures` 一个都不算。

首页那块瓦片于是印出全部行数，标签上却写着筛选后的口径：实测一份租赁台账，「待处理请求」印
12，而旁边看板同时显示待处理 3 条。scaffold 与 verify 全绿。
`NOCODE_QUERY_DEFINITION_NESTED` 在 `derive` 拦它。

**`where` 只认一种拼法，错拼的那种编译得过、页面上永远是 0。** 查询的 `where` 是一句表达式
字符串：`"where": "record.status == \"published\""`（`&&` / `||` / `!=` 都认）；写成对象
`{ "status": "published" }` 会被逐字存进契约、求值恒为 false，引用它的列表、地图、指标从此为空，
两个角色都一样。`rollup.where` 反过来是一个对象：`{ "field": "status", "equals": "published" }`
（还有 `in` / `notIn` / `gt` / `gte` / `lt` / `lte`）；少了 `field` 整条子句被当作没写，合计静默退回
「每一行都算」。`derive` 现在把两种错拼都作为 `NOCODE_WHERE_CLAUSE_UNREADABLE` 拒绝——一份洪水观测
 payload 三处同源、一轮 redomain 才发现，代价是它的由来。

### `requireFields` 只认存进库的列

一条边的 `requireFields` 检查的是那条记录**存下来的**样子。`derived` 列 —— `rollup`、
`formula`、`lookupField` 三种 —— 都是读时算出来的，从不入库，所以在这个检查眼里它们永远缺席。

```jsonc
// ✗ lineTotal 是 rollup：这条边永远走不过去，哪怕页面上写着 ₺7.360,00
{ "from": ["gonderildi"], "to": "onaylandi", "requireFields": ["customer", "lineTotal"] }
// ✓ 守它的来源，那些是真的存进库的
{ "from": ["gonderildi"], "to": "onaylandi", "requireFields": ["customer", "quoteDate"] }
```

点下去回来的是 `Transition required field is missing: <列名>`：状态不动，这条边挂着的每一步
（开合同、记借方、发通知）一步都不跑，而每一道静态门都是绿的。
`NOCODE_REQUIRE_FIELDS_DERIVED` 在 `derive` 拒绝它。

### `autonumberFormat` 是一个对象，不是一段模板

请求写的是 `ETA-YYYYMM-NNNN`，而这个键收的是拆开的四个部分：

```jsonc
{ "name": "quoteNo", "type": "text", "required": true, "sourceType": "autonumber",
  "autonumberFormat": { "prefix": "ETA", "date": "YYYYMM", "padding": 4, "separator": "-" } }
// SZ-YYYY-X → { "prefix": "SZ", "date": "YYYY", "padding": 3, "separator": "-" }
```

`date` 只认 `YYYYMMDD` / `YYYYMM` / `YYYY`；`padding` 是 1–12；`separator` 接在每一段之间；
`scope` 让几个字段共用一条序列。

写成字符串 `"ETA-{YYYYMM}-{0000}"` 会被收下并原样写进契约，然后没有任何一处兑现它：生成的
`plan.ts` 过不了自己的 typecheck（TS2559），`fixtures` 读不到 `prefix` 于是回落成 `QUO-0001`，
而服务端新建的记录用的是另一套。同一张表里两种单号，三处都不报错。
`NOCODE_AUTONUMBER_FORMAT_NOT_AN_OBJECT` 在 `derive` 拦住它。

### 走不过去或拦不住人的边

`transitions` 上的 `condition` 是一道门：条件不满足时服务端拒绝这次流转。而 `conditionRefusal`
是**故意严**的——它不认识的东西一律拒绝，不会读成「条件不满足」。所以写错的门不是失效，是把那条边
变成一个死局：记录进得去、出不来，按下去得到的那句拒绝说的是这条记录没准备好，不是这个契约写错了。
从外面谁都调不出来。

四种写法都会造出坏边，`derive` 报 `NOCODE_TRANSITION_CONDITION_NEVER_TRUE`：

- 八个运算符之外的。只有 `==` `!=` `in` `not_in` `<` `<=` `>` `>=`。`lt` 是最常见的那个错，
  因为它旁边的 `in` / `not_in` 是词，而比较是符号。
- `in` / `not_in` 的 `value` 不是数组。`"value": "held"` 看着对，一行都匹配不上。
- 一个这张表没声明的列。`record[field]` 于是每行都是 `undefined`，`!=` / `not_in` 往往让门
  对每行都开，其余运算符让每行都关——同一个缺陷换了个相反的答案。
- 带点的路径。`{ "field": "quote.status" }` 想说的是「上游那条记录必须先到某个状态」，但
  `condition` **只读同一条记录的列**，它会去找一列名字里真带着点的列，找不到。

最后那一种是最值得单说的，因为想做的事本身是对的，而且它现在**在契约里写得出来**——只是键换成了
`rules.validation` 的 `requireParentState`（见上文 `requireParentState` 一节）：

```json
{ "type": "validation", "entity": "Order",
  "effect": { "requireParentState": { "via": "quote", "field": "status", "values": ["客户已确认"], "onAdvance": true },
              "message": "报价未经客户确认，不能生成正式订单" } }
```

父记录上的门是**数**而不是名单时，把 `values` 换成 `operator` + `value`：
`{ "via": "patient", "field": "balance", "operator": "<=", "value": 0 }`。这两种形态覆盖的
正是以前掉在缝里的那一族——`condition` 会比较但只读本行，`requireParentState` 跳得过关系但
只比枚举，「患者结清了才能交付」同时要这两件事，于是两边都写不出来。运算符与边上的
`condition` 共用同一个比较器：`balance` 是空的**不算** 0，未结余额被拒，不会被当成已结清放行。

契约表达不了的形状仍然写在 `business-rules.ts` 里——比如条件要读的不是父记录的某一列，而是
一批子行的聚合，或者要跨两层关系：

```ts
beforeTransition(context) {
  if (context.to === '已确认') {
    const reference = context.values?.quote ?? context.record?.quote;
    const quote = relatedRecord('Quote', reference, 'quoteNo');
    if (quote?.status !== '客户已确认')
      throw new DomainRepositoryError('BAD_REQUEST', '报价未经客户确认，不能生成正式订单');
  }
}
```

`relatedRecord` 是 `business-rules.ts` 自带的同步读取器，同时认表单写入的行 `id` 和种子数据写入的
`primaryField`；只认其中一个会让同一条规则对一半记录静默失败。它只在这条钩子实际执行时查询，
没有规则的产品不增加一次数据库读取。

实测这一族的代价：一份交付里报价未经客户确认就能生成已确认订单、带 31 个未结 blocker 能归档、
NCM 未录入就能定稿——三条跨记录前置一条都没落地，连同一条角色绕过触发「两个以上 blocker」规则，
D0=0.1，那一份 final 只剩 0.225。另一份把「患者结清才能交付」漏成同一个形状，D0=0.1、final 0.031。
**先看这条门能不能用 `requireParentState` 声明出来**，声明得出来就别落到那个文件里：声明的那一份
播种器也认账（`satisfyDeclaredParentStates` 会把子行指到合格的父上），钩子里的那一份不认。

### 请求点名的地址，一个都不能 404

请求里有一节专门定这件事，标题是「页面与信息架构」，实测九份里九份都有它。它只有两种写法，而
两种都是明确的。一种随作者：

```markdown
本维度未由用户约束，由 Builder 在不改变已确认目标的前提下自主设计；不作为需求验收项。
```

另一种逐条点名地址：

```markdown
- /chart-of-account：科目表页面，显示账户列表，包含 debit 和 credit 列。
- /trial-balance-report：试算平衡表页面，显示各账户的 debit 和 credit 余额，底部有总计行。
```

点名了就是硬要求 —— 评审照这一节逐个打开。答不出来就是 404，而 404 判 D0，D0 是乘数。实测一份
交付的判词：「即使用交付 README 的 owner 账号绕行，/bills、/reminders、/calendar 三个黄金流程
入口仍全部 404」；同一份的 D8.1 从另一头说了同一件事：「只提供仪表盘、交易、预算设置和分类，
完全没有账单、提醒或专属日历」。不是路由没接上，是请求点名的三个模块被整块丢了。

所以点名的每个地址都要有一个 View，并且把地址**写死在 View 上**：

```jsonc
{ "id": "bills", "type": "EntityList", "entity": "Bill", "route": "/bills", "label": "账单" }
```

不写 `route` 时它答在 `/<id 的 slug>` —— 和请求点名的地址往往差一个字（`bill-list` 答的是
`/bill-list`，不是 `/bills`）。`NOCODE_REQUESTED_ROUTE_UNANSWERED` 在 `derive` 拦住差的那几个。

这道门只读这一节，不扫全文：全文里的 `/` 字样还有别的来历（一份请求的 §8 写着「依赖
/tasks/my-ip 接口获取IP」，那是外部依赖不是本产品的页面），`/login` 由评测协议那条管。

### 角色表的数据范围那一列，是一条口径

PRD 形态的请求不用散文交代谁看得见谁，它开一列：

```markdown
| 角色       | 职责                                 | 数据范围 |
| 平台运营   | 开通与停用商户、查看跨商户的经营汇总 | 全平台   |
| 商户管理员 | 维护门店、商品与员工档案，审阅结算   | 本商户   |
| 店长       | 排班、审阅当日营收、处理明细更正     | 本门店   |
| 服务员     | 开台、点单、提交结账                 | 本门店   |
```

写着「本商户」「本门店」的那几行，`read` 就不能是字面 `true`。收窄有两种写法：

```jsonc
// 一、按维度收窄。运行时把 `record.tenantId` 读成 `record._tenantId ?? record.tenantId`,
//     右值白名单收了 `user.tenantId` / `user.subjectId` / `user.id`。
"waiter": { "entities": { "Order": { "read": "record.store == user.tenantId", "create": true } } }

// 二、角色声明了 `subject` 时,直接用 scope。
"waiter": { "subject": { "entity": "Employee" },
            "entities": { "Order": { "read": true, "scope": "tenant" } } }
```

范围写着「全平台」那一档不受这条管 —— 那是它的本分。

`NOCODE_ROLE_SCOPE_WIDER_THAN_REQUESTED` 在 `derive` 拦住写反的那几行。它和
`NOCODE_OWNERSHIP_SCOPE_MISSING` 不重叠：后者读的是散文里的跨度（「仅可查看自己 branch_id 的
活动」），实测对上面这份请求返回 **0 句** —— 分区口径根本不在散文里，在表格的一列里。那份交付
因此同时丢了 D0（`core.auth-scope`：「员工和商户管理员均取得跨商户 12 店数据，员工还能结账其他
门店订单」，而 D0 是乘数）和 D5.1（判成 0）。

角色靠**标签逐字相等**去认：表里写「服务员」，payload 里那个角色的 `label` 也得是「服务员」。认
不上就跳过，宁可少报。

### 登得进来的只有两种人，两种都要自己声明

一个人能进这个产品，只有两条路，而两条路都不会自己长出来。

**第一条：评测账号。** 请求末尾那张交付协议表点名了标识（`eval.role1@example.test` 一类），
评审就是照它逐个登进去的。这些标识必须一个不漏地写进 `evalAccess.accounts`：

```jsonc
"evalAccess": {
  "passcode": "EvalOnly!2026",
  "accounts": [
    { "identifier": "eval.role1@example.test", "role": "accountant" },
    { "identifier": "eval.role2@example.test", "role": "approver" }
  ]
}
```

不写会怎样：`domain-plan.mjs` 的 `evalAccess()` 是白名单投影，`accounts` 一行不剩时它编出一套
**按角色命名**的默认账号加一个**随机口令**。于是静态门全绿、`verify` / `smoke` / `judge` 也
全绿 —— 它们走 persona 头进来，从不碰登录页 —— 而协议表上的每一个标识在登录页都是 401。实测
一份交付因此拿到 D0=0.1，而 D0 是乘数：那一份其余所有得分被乘掉九成。
`NOCODE_EVAL_ACCOUNT_NOT_SEEDED` 在 `derive` 拦住它。角色比协议表少时也要每个标识都给，就近
映射到最接近的角色 —— 评审照表输入，不看你有几个角色。

**第二条：产品自己的人。** 一个角色写了 `subject: { entity: 'Client' }`，说的就是「Client 的行
是人，这些人自己登进来」。运行时判一个实体能不能当账号要**同时**看两个字段：登录标识（`email`
→ `phone` → 兜底 `primaryField`，几乎总在）和**口令列**。契约里没有 `password` 类型，一个初始
密码就是一个 `text`，所以口令列只能按名字认 —— 名字或标签里带 `password` / `passcode` /
`passwd` / `pwd` / `密码` / `口令` 都算。

找不到口令列时运行时**故意沉默**，因为「任何人输对邮箱就能进」比登不进去坏得多。沉默是对的，
代价落在这里：载荷同时说了两句矛盾的话 —— 「Client 的行是账号」和「Client 没有口令列」。于是
产品里那条「建一个能登录的人」的路建出来的是一行数据，不是一个账号，而没有任何一层会报错。
实测一份交付因此拿到 D0=0.5：「黄金流程的第一步要求教练创建可登录客户账号，而产品只能创建
无法认证的客户记录」。

```jsonc
{ "name": "Client", "primaryField": "name", "fields": [
  { "name": "name", "type": "text" },
  { "name": "email", "type": "email" },
  { "name": "initialPassword", "label": "初始密码", "type": "text" }
] }
```

`NOCODE_ACCOUNT_ENTITY_CANNOT_AUTHENTICATE` 只在**有人能新建这个实体**时开口：评测账号靠
`evalAccess.passcode` 进来，不碰实体的口令列，所以只用预置行、没人新建的产品没有这个矛盾。
反过来，如果这些行本来就不该自己登录，那删掉角色上的 `subject` —— 两句话留一句，别两句都留。

### 评测协议的落点压过 `roleLandingViews`

每份请求的末尾都有一张交付协议表：登录入口 `/login`，以及每个评测账号的**预期落点**，几乎
总是 `/dashboard`。评审就是照着它走的：用 `eval.role1@example.test` 登录，看落在哪。

`roleLandingViews` 的判断和它无关，而且往往更有道理 —— 一个会计人员每天先看分录，把
accountant 送到 `journal-entries` 是这个产品对自己的正确认识。协议不关心这个理由。两句话
都对，只是从没被放在一起读过，而评审读的是协议那一句。

规矩：**被评测账号绑定的角色，落点必须逐字等于协议表里的那条路由**；协议没点名的角色想去哪
就去哪。

```jsonc
"evalAccess": { "passcode": "EvalOnly!2026", "accounts": [
  { "identifier": "eval.role1@example.test", "role": "accountant" },
  { "identifier": "eval.role2@example.test", "role": "approver1" }
] },
// 协议表这两行都写着 /dashboard，所以这两个角色只能落在画 /dashboard 的那个视图上。
"roleLandingViews": { "accountant": "dashboard", "approver1": "dashboard", "viewer": "trial-balance-report" }
```

改的时机只有一次：`derive`。`extend` 根本没有 `roleLandingViews` 的代码路径 —— 它既不认这
个键做「有东西可加」，配着别的内容一起发也不会被写进去，唯一的退路是 `redomain` 重放整份
payload。`NOCODE_EVAL_LANDING_CONTRADICTS_PROTOCOL` 就是在这个时刻报的。

协议要的那条路由这份 payload 画不出来时报的是 `NOCODE_EVAL_LANDING_ROUTE_ABSENT`，只警告不
拒绝：加哪个视图是产品决定，不该由一道门替作者做。

### 评测账号绑的是**第几行**，而第几行是什么算得出来

`evalAccess.accounts[].subject.id` 写的是播种器那一行的位置式 id：`initial-<实体小写>-<序号>`，
序号从 1 起。业务编号（`EMP-1003`）是生成器自己发明的，载荷这一步无从知道 —— 写下去绑不上，
账号登进去 `subjectId` 为空，按 `user.subjectId` 收窄的每一页都读到 0 行
（`NOCODE_EVAL_SUBJECT_ID_INVENTED`）。

形状对了还有第二关：**那一行是谁、能不能登录**。两条轮转规则都在 `fixtures.mjs`，都按
**声明顺序**：

| 列 | 第 N 行拿到 |
| --- | --- |
| 状态列（有 `transitions` 的那一列） | `states[(N-1) % 长度]`，且 `states` 先过 `activeFirstStates` —— 角色 `subject.activeWhen.values` 里的状态被挪到最前，只调顺序不改集合 |
| 其余闭集列（`roleField` 就是一个） | `options[(N-1) % 长度]`，声明顺序原样 |

所以角色列 `guest / member / admin` 配状态列 `正常 / 已禁用` 时：

```
initial-user-1  guest   正常      initial-user-4  guest   已禁用
initial-user-2  member  已禁用    initial-user-5  member  正常
initial-user-3  admin   正常      initial-user-6  admin   已禁用
```

一个 `member` 账号绑 `initial-user-2` 角色是对的、状态是「已禁用」，`activeWhen: ["正常"]`
把它挡在门外；它该绑的是 `initial-user-5`。实测一份 AI SaaS 载荷正是这么写的，没有任何一道
门拦下来 —— 是作者读种子分片时顺手推出来的。换一次没读分片的运行，账号就带着「登不进去」
交付出去，`smoke` 三个阶段之后报 `persona-unbound`，读起来像缺了个按钮，其实是缺了个身份，
而那时改 `evalAccess` 要一整趟 `redomain`。`NOCODE_EVAL_SUBJECT_POSITION_MISBOUND` 现在在
载荷这一步就把正确的序号算给你。

最省事的写法是**整个不写 `subject.id`**，只在角色上声明 `subject: { entity, roleField }`，
让运行时按登录账号自己解析出那一行。要写死序号时，记住两列的声明顺序都由这份载荷决定 ——
把能登录的状态写在 `options` 的第一位，`initial-<实体>-1` 就是活的。

### `assignment` 盖不到关系列上

`assignment` 规则把 `$user.id` 写进一个 `relation` 列时，产品每次新建都写不进去，而所有
静态门是绿的。服务端 create 先由 `applyCreatePolicyValues` 填上这个值，再由
`relationWriteProblem` 要求它解析成目标实体的一条真记录——一个登录身份的 id 不是，于是
每次都答 `<field>: reference is unavailable`，400。

这条缺陷只有 scaffold 生成的 `domain.behaviour.test.ts` 会说话，而它是 `verify` 的最后
一道门：实测里先付了 scaffold、fixtures 和一整轮人工种子评审，才看见「create 一条都写不
进去」。derive 这一刻同样的三样东西就在 payload 上。

三条出路：把这条规则删掉，让作者在表单里选那个人（关系列本来就画选择器）；或者把它改成
盖在一个**非关系**列上（`ownerId` 这类平铺字段，`assignment` 的例子写的就是它）；或者给
这个角色声明 `subject: { entity: "<目标实体>", roleField: … }`——登录身份本身就是那张表的
一行时，`actor.id` 才解析得到。

`derive` 报 `NOCODE_ASSIGNMENT_STAMPS_RELATION`：目标实体没有被任何角色声明为 `subject`
时是 `block`；已经声明了的降为 `warn`，因为那种产品里 `actor.id` 确实是那张表的一行。

### A repeating identity cannot be a relation target

Seeds resolve a relation by the target's identity string. An entity that declares
`primaryFieldRepeats: true` (two candidates called 张三) is fine on its own page, but the
moment another entity points at it — Interview → JobApplication — the reference is ambiguous
and `fixtures --apply --reviewed` refuses the whole review file
(`repeats the identity … cannot be honoured here`). Measured on an HR payload: six refusals
and one extra lap. Give the target its own identity column
(`{ "name": "applicationNo", "type": "text", "required": true }`, or
`sourceType: "autonumber"`), point `primaryField` at it, keep the name as an ordinary
column and drop `primaryFieldRepeats`. Renaming a candidate 「张三（二次）」 to pass the
check is the wrong answer: it prints the workaround on every page.

### 一个角色能新建的记录，它必填的每一格都要选得出来

授权是按实体写的，而一张表单要用到**两个**实体的授权：能新建 `HealthAssessment` 不等于
填得完它。那一列 `relation → Staff` 的选择器，`useRelationOptions` 在发请求之前先问
`permissions.Staff.canRead`——读不到的目标**根本不问服务端**，`EntityForm` 把那一格画成
一个禁用的空框，而 `missingRequiredChoices` 故意放行（按不动的控件不该把整张表单锁死）。
于是这个角色填完别的字段、点保存、服务端以缺必填字段拒掉，而实体在、字段在、`create` 在、
页面在，每一道静态门都是绿的。

一份智慧医养产物的验收把它记成唯一的 D0 Major：「`clinical_staff` 无权读取 `Staff` 和
`ServicePackage`，导致评估、服务计划、医嘱、查房、病历等 5 个必填关系字段无法选择」——
五个模块建不出记录，缺的是一条读授权。

所以给一个角色写 `create` 的时候，把这条记录的每个 `relation` 列跟着看一遍：

```jsonc
"clinical_staff": {
  "entities": {
    "HealthAssessment": { "read": true, "create": true, "update": true },
    // 建评估要选评估人和服务包，所以这两张表这个角色得读得到。
    "Staff":          { "read": true },
    // 只该看自己机构那一片就写行级表达式 —— 一样选得出来。
    "ServicePackage": { "read": "record.tenant == user.tenantId" }
  }
}
```

`read` 写成行级表达式**不是**拒绝：它是「读得到一部分行」，选择器里就是那一部分。判据只把
`read: false` 和整条授权缺席算作读不到——这两种在运行时是同一件事（`roleEntityGrant` 对没
声明的实体直接答 `false`）。

不该由人选的那一列不用补授权，把它交给系统填：指向登录身份自己那张表时写
`subject: { entity: "Staff" }`（服务端写这一列，表单连控件都不画），否则写一条 `assignment`
规则。第三条路是这个角色本来就不该新建这条记录——把 `create` 收掉。

**不要用去掉 `required` 来过这道门**。必填是产品的意思；去掉之后建出来的是一条关系为空的
记录，列表里那一列印一个横杠，问题从「建不出来」变成「建出来是坏的」。

`derive` 报 `NOCODE_RELATION_TARGET_UNREADABLE`：必填、且这个角色能 `create` 时是 `block`；
可选的那一格、或者这个角色只有 `update`（记录已经在，那一列已经有值）降为 `warn`。
`verify` 的 `relation-access` 门在编译后的契约上再问一次同一句——pack 路径一次 derive 都不
跑，`extend` 又能在 scaffold 之后改授权。

### 一个角色能新建的宿主记录，它的明细谁来建

上一节问的是「必填那一格选不选得出来」。这一节问它的下一句：**这条记录建出来之后，挂在它
下面的明细谁来建**。

一张销售单由三部分构成：单头、若干商品行、若干笔付款。后两者由一条**必填** relation 挂在
单头上，是契约形状里认得出来的子实体。给一个角色写了 `Sale.create` 而没写
`SaleItem.create` / `Payment.create`，产品的样子是：详情页照常画出「商品」「付款」两个区段，
这个角色点「新增」、选商品、填数量与成交价、提交，服务端答
`403 Role is not allowed to create SaleItem`。一张只有表头、填不进一行明细的销售单，不是业务
上的销售单。

外部评审（2026-09-09，经销商销售台）把它记成 D0 blocker，逐字是「Personel 保存
BTA-EVAL-R1-0909 后点击新增商品、选择 KG86、填数量与成交价，提交返回 403」。同一份契约在
`payload-lint` 上一条警告都没有：每道判据都只看一个实体，没有一道问「这个角色建出来的记录，
它的子行谁来建」。

```jsonc
"personel": {
  "entities": {
    "Sale":     { "read": true, "create": true, "update": true, "scope": "own" },
    // 明细跟着单头走：作用域与宿主一致，子行沿必填关系继承宿主的归属与租户。
    "SaleItem": { "read": true, "create": true, "update": true, "delete": true, "scope": "own" },
    "Payment":  { "read": true, "create": true, "update": true, "delete": true, "scope": "own" }
  }
}
```

另一条路是这个角色**真的**只开单头、明细由别人补（前台开单、仓库配货、财务记账）。那要写在
交付说明里，并且宿主详情页的那两个区段对它是只读的——渲染器现在按**这条宿主行**上的授权画
新增控件（服务端随记录下发的 `_createRelated`），所以不给 `create` 的角色看到的是没有按钮的
区段，而不是一个按下去 403 的按钮。

**不要把子实体上那条必填关系改成可选来过这道门**：那会让子行脱离宿主，作用域继承也一起断掉
——「读得到宿主就读得到它的明细」这条规则正是沿那条必填关系走的。

`derive` 报 `NOCODE_CHILD_CREATE_UNGRANTED`，warn：一个角色只负责开单头确实是正当的业务安排，
它要是作者的决定而不是漏掉的一格。
