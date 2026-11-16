# round 9 · frappe-complex-03（Siemens Bayi Takip 西门子经销商跟踪系统）

`COMPLEX_SAAS_STRESS` 档，62 条 rubric / 29 条 D1，四个角色、11 个实体。选它是因为它在
[round-8 的能力普查](round-8-corpus-capability-survey.md)里属于「零能力族」的 18 份里最难的
一档 —— 不是挑软柿子。生成前没有读评分标准；下面的评分是生成之后按冻结的 rubric 逐条取证的。

## 打点

`nocode flow` 自己的计数：**命令内 8m01s**，命令之间 26m03s。后者是我读输出、改载荷的时间，
不是流水线时间。

| 阶段 | 用时 | 阶段 | 用时 |
|---|--:|---|--:|
| brief | 0.7s | fixtures（每次） | 0.5s |
| delivery | 0.1s | verify | 43–53s |
| derive | 1.0s | preview | 9s |
| scaffold | 28s | smoke | 29s |
| redomain ×7 | 4–29s | judge --business | 15s |
| | | judge --url（4 视口 × 24 视图） | 1m50s |

七次 redomain 里有五次是我自己改载荷，两次是被门拦下（字体栈、单据 summary 形状）。

## 门说了话、我照着改的七处

| 发现 | 谁发现的 | 处置 |
|---|---|---|
| §7 点名的「销售添加页」「报价存档页」两个 form 一个都没有 | derive `CORE_JOURNEY_UNCOVERED` | 补 `sale-new` / `quote-new` |
| 报价存档「仅属于创建者」形同虚设 | derive `OWNERSHIP_SCOPE_MISSING` | 收窄到 `record.owner == user.subjectId` |
| 四个仪表盘域签名相同 | derive `DUPLICATE_SURFACES` | 各给实体与列投影 |
| 员工提交不了销售表（`salesperson` 必填而他读不到 StaffAccount） | verify `mutation-readiness` | 授予按门店的读 |
| 导出按钮点了没产物（装了 pdf-lib/xlsx，`documents`/`reports` 一条没声明） | derive `EXPORT_SURFACE_UNDECLARED` | 声明销售单 PDF + 月度报表 |
| PDF 下载答 500（`summary` 写成了字符串） | verify `contract-defects` | 改成 `{label, field}` 行 |
| 视觉风格整段没落地（`Geist` 不是合法字体栈） | derive `VISUAL_SYSTEM_UNCOMPILABLE` | 补成以通用族收尾的完整栈 |

我自己写坏又自己发现的一处：取消原因那条规则先写成
`effect.refuse: "record.status == \"已取消\" || record.cancelReason == \"\""`。`refuse` 只支持
`||`，这个表达式会拒掉**每一次**写入 —— 合取写不出来。降级成散文。

## 评分（Schema 1.9，`Final = D1 × Quality × D0`）

**D0 = 1.0**。按 `single_appearance_rule`，一个缺陷只记一次；行范围泄漏与取消原因未强制各自
有专属 D1 条目，不在 D0 重复扣。核心流程实测走通。

**D1 = 0.666**（29 条中 D1.10「会话刷新后保持」未在浏览器验证，按 `unverified_rule` 排除，
其余 28 条重新归一）。逐条证据由 `rubric-probe.mjs` 跑真账号取得：

- **1.0**：D1.9 错口令 `UNAUTHORIZED` 后正确口令即进 · D1.12 删账号后销售 13→13 ·
  D1.15 四角色名且 Kurucu 与 Developer 同权 · D1.26 备注详情可读 · D1.29 启动与入口
- **0.85**：D1.7 拆分支付（现金 10000 + 信用卡分期 27980 = 37990，四种方式齐）· D1.13 状态流
  （回读「已交付」）· D1.19 独立取消（员工 `FORBIDDEN` / 管理员 200）· D1.2/3/5/21/22/23
- **0.6**：D1.1 成交价（`totalAmount` 是存的，改单价不会跟着动）· D1.4 一次提交多商品 ·
  D1.11 省市级联 · D1.16/18/25/28
- **0.3 及以下**：D1.6 交付前一周通知 **0**（没有调度器）· D1.8 表单内动态增删行 ·
  D1.14 个人资料改密 · D1.17 跨门店归属 · D1.20 取消原因未强制 · D1.24 代其他门店录入 ·
  D1.27 姓名大写与邮箱 @

**Quality = 0.756**：D2 0.80 · D3 0.85 · D4 0.80 · D5 0.60 · D6 0.70 · D8 0.75
（`judge --url` **87**，最差十分位；均值 98、无 disqualifying；6 minor hierarchy + 4 fill + 2 cta）

**Final ≈ 0.666 × 0.756 × 1.0 = 0.50**

### 为什么 0.75 在这道题上够不到

D1 的 29 条等权，每条 3.4%，而 D1 是乘数。在 Quality 0.756 的前提下要 Final > 0.75，D1 得
>0.99。其中「交付前一周推送」「省选完只显示对应市」「姓名自动转大写」「表单内动态增删商品行」
「个人资料页改密」五条没有一条是通用渲染器能泛化出来的，合计已把 D1 的天花板压到 ~0.83。
这与 [[eval-rubric-is-multiplicative]]、[[justice-rubric-is-literal-ui-tweaks]] 记的是同一件事。

## 这一轮挖出来的 skill 缺陷，以及修了什么

### 一、整页新建表单谁都提交不了（已修，两处叠加）

销售添加页在真浏览器里：`checkValidity()` 为 true、保存键可点、**一个 create 请求都没发出去**，
页面只有一句「请先选择销售员。」—— 而销售员那一列页面**故意不画控件**，因为服务端从操作者
自己那条账号记录写它。typecheck、build、verify 的 22 道门、`judge --business` 全绿：没有一样
会提交表单。`smoke` 看见了，但它只能说「按了保存，没有 create 发出去」。

拆开是两个缺陷，串在一起：

1. **豁免只写了一端。** `missingRequiredChoices` 有一个 `bound` 参数，注释里写得很清楚它就是
   为这种「服务端写的关系列」准备的。对话框那条路一直传着它，两处**整页表单传的是
   `undefined`**。→ `entity-view-adapters.tsx` 两处补上 `relationStates`。
2. **范围列是关系时，id 与名字被当成两个范围。** 拆掉①之后 create 发出去了，答 403。
   隔离到最小对照：同一身份、同一份数据，关系列写目标行的**名字**是 200，写它的 **id** 是 403
   —— 而浏览器只会写 id，所以每一个整页新建表单在按租户收窄的产品上都是 403，而每一条 API
   与播种路径都正常。`scopeConflict` 把声明的范围列原样跟 `actor.tenantId` 比，比的是拼写不是
   引用。→ 新增 `scopeReferenceIdentity`，用 `inheritedScopeOf` 走宿主的同一对
   `read` / `readByIdentity` 把引用解析到目标行的身份。

   **第一版我自己踩了同一类坑**：助手读 `relationEntity`，而计划里那个键叫 `relation`，于是它
   静默什么都不做，A/B 两臂完全一样。两个键名现在都认，测试钉住这一条。

   **既有的判据接住了这条改动**，而且比我自己写的更严：`scope-conflict-projected-row` 与
   `cross-scope-write` 两个文件把 `scopeConflict` 从源码里抽出来在沙箱里真跑，一开始因为没装载
   新助手报 `ReferenceError`（12 条红）。补上装载之后，其中一条逼我改了实现：一个**悬空引用**
   （宿主没了、或身份串在目标表里不唯一）我原先把原值还回去，而 id 形状的原值会原样通过归一，
   与身份侧永不相等 —— 那是把「永真的拒绝」换了个位置。按这个文件自己写的第二条边界
   「沉默不是拒绝」，改成返回 undefined、落到 `inheritedScopeOf`、问不出来就放行。

   实测 A/B（同一份产物，只换服务端文件）：

   | | 关系写名字 | 关系写 id | 浏览器提交表单 |
   |---|--:|--:|---|
   | 修前 | 200 | **403** | 一个 create 都没发出去 |
   | 修后 | 200 | **200** | `POST <- 200` |

### 二、`tenantField` 的两个后果都没写在 payload-help 上（已修文档）

`subject.tenantField` 不只是身份，它是**对每一次读的过滤**，且对 `read: true` 的实体同样生效
（`scopeConflict` 存在的理由就是补上裸 `true` 留下的洞）。唯一豁免是 `access: "*"`，而且不能靠
去掉这个键拿到 —— 共用一张账号表的角色必须共享同一个 `tenantField`，否则计划被
`DOMAIN_PLAN_UNSUPPORTED` 拒绝。实测代价：老板的全局仪表盘只剩 13 笔里的 3 笔、全局活动流
12 条里的 3 条，**所有静态门全绿**，是靠逐个账号登录数行数才发现的。

`bindRelations: false` 是另一半、另一个开关（只关掉「把 `true` 改写成
`record.<relation> == user.subjectId`」这一步，租户过滤照旧），此前只写在
`references/derive-payload.md:1160`，不在 `nocode payload derive` 打印的 `roles` 段里。
两者现在都写进去了，并说明必须一起读。

### 三、`FIXTURE_PLAN_INVALID` 的指引指错方向（已修文案）

旧文案：`<E> uses a sensitive primary field ... use empty-state`。对一张后台账号表这是错的 ——
照做只会把「一张空表」变成「一张声明为空的空表」，而指向它的四个关系列一个都没修好，
`seed-coverage` 照旧 fail。真正的修法是把身份列换成一个 provider 不剥离的列（姓名、工号），
`email` 作为登录标识照旧入库。新文案给出两条出路并说清各自适用于哪种表。

### 四、夹具审校两条路的契约不一样（已修文档）

`--split` 的分片是**位置性的、条数锁死**；直接改 `planning-response.json` 没有条数检查，而且
那是**唯一**能改 `mode` 的地方（`empty-state` 的实体根本没有分片）。两者同时存在时分片胜出。
这一段现在写在 `references/fixture-review.md` 里。

## 报了但没修的

- **`smoke` 在口令门产品上把 persona 伪造探针报成未绑定**：那是它该报的（探针本来就该绑不上），
  但同一份输出里 `create` 的失败此前也长这样，读的人分不开。① 修好之后 `create` 不再命中。
- **`judge --business` 因 18 条 needs-ai 判 disqualified（65 分）**：`receipt` 只有模型手写测试
  一个来源，是 [[judge-business-was-structurally-unprovable]] 那条已知结构问题，不是产品缺陷。
- **报价存档「仅属于创建者」对老板与管理员不成立**：`access: "*"`（全局可见，PRD 说了三遍）
  与按创建者收窄在当前契约语言里互斥，我选了前者。这是产品决策，不是缺陷。

## 复评（修完之后重跑，并纠正上一版的评分方法）

**先纠正我自己**：上一版写 D0 = 1.0，理由是「核心流程实测走通」—— 而那是**用 API 走通的**。
这一轮修掉的缺陷恰恰是「API 通、界面不通」：员工在浏览器里根本提交不了销售单，而这道题
`golden_flow` 的第一步逐字就是「Personel 登录并从新建销售选择客户类型、客户、商品和成交价」。
评审打开的是浏览器。按 rubric 自己的 D0 定义（核心流程完全不通 = blocker，×0.5），
**修前的诚实分是 0.24，不是我报的 0.50** —— 我按 API 记分，等于替产品把它做不到的那一步做了。

从 skill 重新生成一遍（不用手工拷进去的文件），只问界面重新取证：

| | 证据 |
|---|---|
| 主动线 | 员工在界面上建出一笔销售，`create 200`，页面回「已提交。」 |
| D1.2 商品检索 | 「Ankastre」7→2 ·「iQ700」7→2 ·「SN-0004」7→1；声明的类别过滤器 7→2 |
| D1.18 区域过滤 | 13→4（选 Marmara） |
| D1.3 列表→详情 | 12 行 → 详情 40 个字段 |
| D1.10 刷新后会话 | `data-active-role=developer`，登录控件 0 —— 此前按 `unverified_rule` 排除，现在可计分 |
| D1.19 取消入口 | 员工只见 create/update；管理员见 deliver-sale/cancel-sale/delete |
| D1.29 员工仪表盘 | 3 个瓦片 + 待办与风险 + 经营日历 + 走势 |
| smoke | 由 `blocked` 变 `ok`，4 执行 4 通过 |

**我自己的探针先报了两条假红**：仪表盘我数 `[data-metric-id]` 和 `tbody tr`，那一页用的是卡片，
两个选择器都不存在；产品搜索我填的是页面上 5 个 `input[type=search]` 里的第一个（导航的
「搜索页面」）。这是 `absence-of-evidence-false-green` 的镜像 —— 没先确认观察手段本身有效，
而假红更隐蔽，因为它看起来像尽职。

### 五、单据的条码键写成字符串 → 下载 PDF 是 500（已修，两端）

`smoke` 的回执探针报的：`Sale/sale-receipt: 服务端答 INTERNAL_SERVER_ERROR` —— 而 `verify` 的
`contract-defects` 当时是绿的。`barcode` 不是一列，是**一个** `{ field }`，我按最顺手的写法写成
了字符串，运行时取 `spec.barcode.field` 得 `undefined`，`valueOf` 第一句 `path.split('.')` 抛。

这个坑**已经被修过一次**：紧挨着的 `summary` 上有一段注释记着同一件事（写成一句话时下载是
500）。那次修完 `summary`，`barcode` 原样留着 —— 又一处「豁免只写了一端」。这次两端一起：
门在 verify 时说清并给出正确写法，运行时把字符串按 `{ field }` 收下、说不出字段名的形状跳过。

修后 `document` 答 200：标题、文件名、条码 `BTA-2026-0001`、两组明细（产品 2 行、支付 2 行）
与三行合计（销售金额 / 已收 / 支付差额 0.00）全在。

### 复评后的分

**D1 = 0.686**（29 条全部可计分，D1.10 不再是 `unverified`；D1.29 由 0.3 升到 1.0，
D1.25 由 0.6 升到 0.85 —— 备注确实印进了导出）

**Quality = 0.775**：D2 0.80 · D3 0.85 · D4 **0.85**（500 没了）· D5 0.60 · D6 **0.75**（导出真的能出）
· D8 0.75（`judge --url` 仍是 87 / 均值 98 / 无 disqualifying）

**D0 = 1.0**：核心流程在浏览器里走通，单据能打印，`smoke` 由 blocked 变 ok。

| | D1 | Quality | D0 | Final |
|---|--:|--:|--:|--:|
| 修前（诚实重算） | 0.641 | 0.756 | **0.5** | **0.24** |
| 修后 | 0.686 | 0.775 | 1.0 | **0.53** |

差距主要不在 D1 涨了多少，而在 **D0 从 0.5 回到 1.0** —— 一个 blocker 在乘法里值一半的分。
这也是为什么「只按 API 取证」是危险的：它把一个 ×0.5 直接读成了 ×1。

### 仍然没修的

`judge --business` 65/disqualified（18 条 needs-ai），是 [[judge-business-was-structurally-unprovable]]
那条已知结构问题；`row-visibility` 2/6（员工的行范围回落到 `_ownerId` 而不是声明的
`salesperson`）—— 这条是真缺陷，记在 D1.17，没修。
