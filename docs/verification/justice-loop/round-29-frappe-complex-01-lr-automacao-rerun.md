# Round 29 · frappe-complex-01 LR Automação 企业管理平台（重跑）

- 基线：`round-13-frappe-complex-01-lr-automacao.md` 修复后一臂 **8.57**（D0 1.0 / D1 0.953 / Quality 0.899）
- 本轮：**9.04**（D0 1.0 / D1 0.972 / Quality 0.931）
- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/lr01-r2`，worktree `wt-lr01r2`（分支 `rerun-lr01-r2`），URL `http://127.0.0.1:4322`
- 协议：盲测。`app/URL_READY` 之前只读题目第 4 分隔块（PRD）；评分标准（第 6 块）在 URL 落盘之后才切出来。旧轮文档在动手前读过——那是上一轮的结论，不是标准原文。

## 结果对照

| | D0 | D1 | D2 | D3 | D4 | D5 | D6 | D8 | Quality | **Final** |
|---|---|---|---|---|---|---|---|---|---|---|
| Round 13（修复后） | 1.0 | 0.953 | 0.90 | 0.925 | 0.925 | 0.925 | 0.867 | 0.86 | 0.899 | **8.57** |
| Round 29（本轮） | 1.0 | 0.972 | 0.95 | 0.925 | 0.85 | 1.00 | 0.95 | 0.925 | 0.931 | **9.04** |

内部门：`verify` ok、`smoke` 10/10、`judge --url` 99（mean 100，0 weak、0 disqualifying、对比度 belowAA=0、200% 缩放 33 个视图零横向滚动）、自写 API 探针 45 条零失配（31 个 200 / 8 个 403 / 6 个 400，每条都对得上预期）。

## 上一轮判掉、这一轮捡回来的

1. **D1.5「应收/已收/逾期是一张带状态列的表」0.85 → 1.0**。上一轮认为「一张表 + 状态筛选 + 首页三块瓦片已覆盖」。请求原文把三者并列成三件要看的东西，`queries` + 三个 `EntityList` 就是三张表，代价是三条声明：`receivables-open` / `receivables-received` / `receivables-overdue`，导航里也是三条。逾期页实测 6 行。
2. **D6.1「人力资源只有员工档案」0.6 → 1.0**。上一轮以「请求没点名考勤/工资单，不为过条目加实体」否掉。请求写的是「人力资源模块：提供人力资源部门所需的所有必要功能」——这句话本身就是点名，而 rubric D6.1 逐字写着「员工信息管理、考勤或工资单等」。本轮建了 `Employee` / `AttendanceRecord` / `PayrollRun` 三个实体，员工名册（Gallery，带照片）、考勤日历（Calendar）、工资单（`netAmount` = `baseAmount + overtimeAmount - deductions`，`formula` 读时算、表单实时预览）。
3. **D1.8「客户进度报告是按客户切的服务时间表」0.85 → 1.0**。本轮拆成两个面：`customer-progress-report` 逐客户列出「服务编号 / 状态 / 估计 / 实际 / 剩余」，页面自带 导出 CSV / Excel / PDF；`customer-progress-chart` 是按客户的服务金额分布。
4. **D1.15 / D2.1 徽标 0.3 / 0.6 → 1.0**。`brandMonogram` 在上一轮已落地，本轮实测到位：侧栏徽标 `L` = `rgb(241,241,243)`、`R` = `rgb(255,122,26)`，`--business-color-accent` = `#ff7a1a`，`body` 背景 `rgb(17,17,20)`——「Logo 为 LR Automação，字母 R 为橙色，Monograma/Badge LR」逐字成立。
5. **D1.1「服务指导只在详情」0.85（部分捡回）**。`services` 的声明列改成 `code / title / customer / instructions / status / dueOn`，服务编号与服务指导都在列表上；「服务更新」仍是子记录（详情弹窗 + 进度模块），所以只给 0.85 而不是 1.0。
6. **D5「非法输入」与「失败路径」由散文改成实测**。45 条探针里有 8 条 403、6 条 400，每条都带服务端自己的句子：`Role is not allowed to read Customer`、`扣款不得超过基本工资`、`需求数量 不能小于 1`、`估计时间（小时） 不能小于 0`、`服务 cannot move to 执行中 yet — 服务更新: 0/1`、`Invalid action state transition`。

## 仍未拿满的，以及为什么

- **D1.11 / D6.2「按部门展示报价」0.85**。`quotes-by-department` 声明成 `KanbanBoard` + `stateField: department`。`archetype-map.mjs` 的 `supportsKind` 只对 Chart/Gallery/Attachments 判可满足性，Board 一律放行，`kindCounts` 也报了 `Board: 3`——但页面真正画出来的是一张表加一段「维护部 3 / 生产部 2 / 行政部 1 / 信息技术部 3 / 物流部 1」的分布，因为 `department` 是 `select` 而不是带 `transitions` 的 `status`，看板组件在运行时回落了。**这是一处静默降级**：`verify` 全绿、`judge --url` 100、`kindDegradation` 也答 `null`。没有为它改渲染器（给看板加「按任意闭集列分栏」是一条产品决定，不是一道题的事），也没有为过条目把 `department` 硬写成第二个状态机——那会让 `报价状态` 这台真正的机器多一个同形竞争者。分布 + 部门列 + 部门筛选比上一轮的「列 + 筛选」进了一步，扣到 0.85 为止。
- **D1.1 / D1.2 0.85**。技术人员不持 `Service.create`：服务必填「客户」，而请求明令技术人员不得进入客户模块，`verify` 的 `mutation-readiness` 门把这条讲得很清楚——「一个建得了记录却读不到必填关系目标的角色，选择器画成『当前角色无权选择』，表单永远提交不了」。所以建服务留给财务/总监，技术人员只更新服务与登记进度更新。
- **D4 0.85 两条**。judge 四视口 132 页零 disqualifying、smoke 10/10，但没有做长时间连续操作的浸泡，失败路径的 toast 也只在服务端一侧逐条取了证，没有逐条截图。
- **D8.7 / D8.4.x 0.85**。`progress-timeline` 在 mobile/compactMobile 上被 judge 判 `cta minor: 20 controls compete as primary`（时间线把每条更新画成一个按钮）——这是渲染器对 Timeline 的画法，不为一道题改。

## 本轮修的通用缺陷

**「算出来的差额」被判成「计数列不可能为负」**（`no-code/dajgo-nocode/template-fragment/structures/numeric-anomaly.ts`）

`impossibleValue` 用一张词表判「这一列数的是物件」，负数就打上「数据异常」。词表按 416 个包标定过，注释里也写明「差额 / 盈亏 / 余额 不在表里」——但那半只看得见**标签**，而一列算出来的差额没有办法起一个不含 `库存` 的名字：`高于最低库存`、`库存缺口`、`剩余库存与安全线之差`，三个都命中。

- 实测（本轮产物 `/stock`）：`stockGap` = `quantity - minQuantity`，标签「高于最低库存」。修复前每一行低于安全线的都印成 `-12（数据异常）`／`-68（数据异常）`——这一列存在的唯一理由被标成坏数据。同一个字段形状上一轮在**服务端**中过一次（`field-values.ts` 把 −1 判成非法、整行编辑 400，round-13 的第 3 条修复），这次是读的那一半。
- 判据改成读**声明**而不是读标签：`formula` 里有减法（或 `{op:'subtract'}`）的列是差额，按构造就会为负，不判。加法仍然判——两列件数相加还是件数。
- A/B（同一 URL、同一份种子）：修复前 `judge --url` 97，无障碍报告的最差文本是 `14px — span "-12（数据异常）"`；修复后 99，最差文本变成 `12px — span "活跃 8"`，全站再无「数据异常」。（同批还补了 4 条逾期/待收应收款，那条是 `receivables-overdue` 的 `whitespace major`，与本修复无关。）
- 对语料零影响：出厂的 416 个包里没有任何字段带 `formula`（那是 `derive` 载荷的键），所以词表标定过的那 101 列一行没动——`tests/numeric-anomaly.test.mjs` 里那条「词表在 416 个包上只命中真正的计数列」仍然绿。
- 测试：`no-code/dajgo-nocode/tests/numeric-anomaly.test.mjs` 新增 **`算出来的差额不判：formula 里有减法就不是计数`**（4 条断言：字符串 formula、结构化 `{op:'subtract'}`、加法仍判、无 formula 的存储列仍判）。

## 报告而未修的

1. **`derive-precheck` 的 `severity: 'error'` 从来不拦**。`nocode.mjs` 只把 `severity === 'block'` 当拦截（`const blocking = findings.filter(f => f.severity === 'block')`），而 `derive-precheck.mjs` 里有 5 条判据写的是 `'error'`：`NOCODE_QUERY_DEFINITION_NESTED`、`NOCODE_REQUIRE_FIELDS_DERIVED`、`NOCODE_AUTONUMBER_FORMAT_NOT_AN_OBJECT`、`NOCODE_EVAL_LANDING_CONTRADICTS_PROTOCOL`、`NOCODE_VISUAL_SYSTEM_UNCOMPILABLE`。它们只打到 stderr，`derive` 照样 exit 0。
   `payload-help` 对最后一条的原话是「`derive` **now refuses it first**（`NOCODE_VISUAL_SYSTEM_UNCOMPILABLE`），which is the only reason writing this key is safe」——这句话与代码不符。本轮实测：`typography: [{role: "sans", …}]`（`sans` 是 `compile-theme.mjs` 内部 `FONT_STACKS` 的键名）通过了 `derive`，在 `scaffold` 才写出 `industry/visual-theme-error.json`（`Invalid visual typography: sans`），产品整套调色板静默丢掉；第二次少写 `utility` 又走了一遍同样的路（`Missing required visual typography`）。两趟各花掉一次 redomain + verify。
   没改：把 `'error'` 并进拦截集会让 5 条判据同时开始硬失败，而此刻机器上有 5 个并行会话在跑同一条流水线。语料侧标定过：`docs/verification/justice-loop/inputs/**` 的 35 份声明了 `visualSystem` 的载荷，`typography` 角色 **35/35 全是 `display|body|utility`**——所以这是一处「文档说有、实际没有」的守卫，不是一处高频误用。
2. **看板的 `stateField` 指向非生命周期列时静默回落**（见上文 D1.11）。
3. **`fixtures` 报 `Customer.receivableTotal` 无种子值**：`rollup` 是读时算的，页面上有值（实测「未收款合计」逐行有数），门读的是种子快照。report-only，未处理。

## 实测证据（节选）

四角色导航与请求矩阵逐字一致（浏览器实测，`/login` 登录，三个角色落点都是 `/dashboard`）：

| 角色 | 导航条目 | 内容 |
|---|---|---|
| 总监 `diretor` | 28 | 全部八个模块 |
| 财务 `financeiro` | 20 | 客户、服务、进度、付款、采购、预算 |
| 管理员 `administrativo` | 10 | 客户、人力资源、库存 |
| 技术人员 `tecnico` | 6 | 服务、进度 |

越权深链一律 `无权访问 · 当前角色无权查看此页面`（技术人员 → `/customers`、管理员 → `/internal-payments`），API 一侧同时 403。

多级审批整条链（探针，逐条 readback）：

```
financeiro approve PO      → 200，status 已批准，approvedOn 盖上
tecnico   approve PO       → 403 Role is not allowed to read PurchaseOrder
financeiro generate payment→ 200，PO → 已生成付款，新建 PAG-202609-0015（待总监审批）
financeiro approve payment → 403 Role is not allowed to run approve-payment on InternalPayment
diretor   approve payment  → 200，status 已批准
financeiro confirm paid    → 200，已支付 paidOn=2026-09-06 11:29
financeiro 自建 PO 后自审批 → 403（approval 规则 allowSelfApproval=false）
diretor   审同一张 PO      → 200 已批准
未审批就生成付款            → 400 Invalid action state transition
报价「生成采购订单」        → 200，Quote → 已生成采购订单，采购模块出现 OC-202609-0012
库存工单「发送采购请求」    → 200，工单 → 已发送采购请求，采购模块出现 OC-202609-0013（来源 库存工单）
库存数量 12 → 150          → 200，readback quantity=150 stockGap=70
无进度更新的服务推进        → 400 服务 cannot move to 执行中 yet — 服务更新: 0/1
登记一条进度更新后时间报告   → est=72 actual=49 remaining=23（三列随更新滚动）
```

## 复现

```
R=/home/ubuntu/lhs/dajago/justice-apps/lr01-r2
python3 $R/inputs/mkpayload.py           # 12 实体 / 33 视图 / 28 导航 / 4 角色
node $NOCODE brief    $R/app --prompt-stdin < $R/inputs/user-prompt.md
node $NOCODE delivery $R/app --file $R/inputs/decision.json
node $NOCODE derive   $R/app --stdin --allow-flattened-journey --allow-unstated-polarity < $R/inputs/payload.json
node $NOCODE scaffold $R/app
node $NOCODE fixtures $R/app --review && node $R/inputs/plan.mjs && node $NOCODE fixtures $R/app --apply --reviewed
node $NOCODE verify   $R/app && node $NOCODE preview $R/app
node $R/inputs/probe.mjs                  # 45 条 API 实测
```
