# Round 13 — frappe-complex-05 LJS Microcrédito 微信贷管理系统

- 状态：**已完成一轮**（盲测生成 → 浏览器实操评分 → worktree 修复 → 热更新复核），2026-09-05
- 运行根：`/tmp/r15-ljs`（worktree `justice-r15` 的技能），URL 由 `nocode preview` 分配（4331 → 重启后 4329）
- 协议：盲测（只读题目需求块，URL_READY 之后才读评价标准与 inspector）；评分走 Stage2 Schema 1.9（Final = D1 × Quality × D0，六档判据，逐条浏览器 readback），**全部为自评，不是官方成绩**
- 选题理由：贷款生命周期 + 担保 + 催收 + 报表的 CRUD/状态机形状；开题时同伴会话正占用 MFM、AutolavadoApp、LR、Igreja、桌椅租赁、Akhisar 六题
- 一个教训先记：本轮最先选的是 frappe-complex-06 桌椅租赁，`/tmp/jt-rental` 里 brief 之后出现了不是我跑的 derive/scaffold/redomain —— 同伴会话同一分钟选了同一题、同一目录名。**选题前要 `find /tmp -name user-prompt.md -mmin -600` 看同伴正在跑什么，运行目录名要带自己的车道号。**

## 生成打点（机器 load 高，2–4 个同伴会话并行，命令耗时按 1.5–3 倍膨胀）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery / prd-payload --draft | 19:38:43 → 19:38:45 | 命令 2s；pack `loan-underwriting-credit` 覆盖 20%，走 derive |
| 载荷作者轮（13 实体 / 5 生命周期 / 5 角色 / 27 视图 / 3 版式 / 1 月报 / 7 提醒） | → 19:45:43 | **5 min** 模型时间（含读 payload 契约） |
| derive ×2（visualSystem 形状、动作缺失、条款标签编号） | → 19:47:31 | 1s + 1s |
| scaffold | 19s | |
| fixtures --apply（blocked：4 条 Payment 无一致组合 + 11 处「待补充」） | 1s | |
| `--review --split` + 审校脚本（13 分片全部重写）+ `--apply --reviewed` | → 19:52:32 | 4 min 作者时间 |
| verify#1 | 32s | **blocked：verify-evidence**（forge 侧 `staticKey` 为空，未修，见积压） |
| redomain（签名字段 image→file、删 3 个独立详情页） | 29s | 携带的种子计划丢了 Loan，分片重审一遍 |
| verify#2 | 109s | ok |
| preview → **URL_READY** | **≈20:02:35（brief 后 24 min）** | 含中途修技能（两处门缺陷）约 6 min |
| smoke / judge --business / judge --url | 148s / 52s / 134s | blocked（访客空页，见下）/ 75 disqualified（21 needs-ai）/ **92** |
| 渲染器与适配器修复后 render + 重启 + judge --url#2 | 206s | **97** |

**brief → URL 24 min**，其中命令累计约 4 min，作者轮约 9 min，修技能约 6 min，机器负载膨胀约 5 min。纯净机器上按 frotas 重建的口径估 12–14 min。

## 评分（自评，浏览器实操，全部有 readback）

黄金流程在真浏览器里走通的部分：四个评测账号登录并落 `/dashboard`；经理把 CTR-202609-0013 从待处理推到分析中（按钮变为 批准/拒绝，刷新后持久）；经理在已签约行上看不到「放款」（allowedRoles 只给 admin/accountant）；经理/代理打开现金控制、系统配置、保留客户均得「无权访问」；经理客户列表 10 条、管理员 12 条（保留客户按查询层过滤）；借款合同 / 付款收据 / 担保执行令三种 PDF 版式均可预览、下载，合同版式带三条强制条款与担保品分组；月报表 12 行 + 合计。

| 维度 | 分 | 主要扣分（有证据） |
|---|---:|---|
| D0 | 0.9025 | 2 minor：还款计划第 3 条「剩余应还 -19,200」（12 条付款按位置轮转到 8 条期次，重复挂到同一期）；合同条款种子里残留 `{principal}` 占位（审校脚本自己写的，改法见积压） |
| D1 | **0.770** | 23 条等权。0.3：季度报告（无）、审计日志页只有种子行（服务端 `manus_audit` 有写无读）；0.6：贷款模拟器无逐期计划表、月报缺新合同数/已结清数/风险金额/代理绩效、自定义区间报告只是带日期筛选的合同明细、明细缺 NUIT 与已付/未付期次对比、财务模块无自动算息/佣金、标志不进侧栏；其余 0.85–1.0 |
| D2 | 0.80 | 品牌色只落了蓝 #1450A3，绿 #2E9E3F 与握手标志缺；侧栏部分条目无图标；judge --url 97 |
| D3 | 0.817 | 有 HANDOVER.md + README（启动/依赖/配置示例齐），缺 API/架构文档；有契约一致性测试与 product-tests |
| D4 | 0.85 | 月报接口 500 已修（见修复 4）；服务日志有持续的 `[Auth] Session verification failed DataError: Zero-length key` 告警（未修） |
| D5 | 0.858 | 数据加密 0.3（SQLite 明文，口令有哈希）；其余四账号登录/落点/越权拒绝均通过 |
| D6 | **0.55** | 每日 1% 罚金不是定时自动累计（存储列）、罚金冻结开关无效、担保执行需人工触发（有 ≥90 天条件、建警报、出执行令）、保留客户的合同/付款仍对经理可见、「包含保留客户」开关无、保留客户操作不入审计 |
| D8 | ≈0.78 | IA 与分组清楚；负数余额与占位符伤内容可信度 |
| Quality | 0.766 | |
| **Final** | **≈0.53** | 天花板卡在 D6 的领域规则（定时罚金、季报、审计），不是渲染 |

## 本轮修的技能缺陷（全部可泛化，零题目专有词；worktree `justice-r15`）

1. **文档版式点路径被静态门判红**（forge `contract-defects.mjs`）：运行时 `document-model.ts` 的 `valueOf` 沿声明关系解析 `customer.fullName`、`product.template.clause1`（最多四段），而门只查第一段是不是本实体的列，一份写对的版式 14 行全部「declares no such field」、verify 硬红。改为逐段沿 `relation` 解析，只报真断掉的那一段；测试 14/14。
2. **审校过的状态被 rollup 重述翻回去**（nocode `fixtures.mjs`）：`reconcileFilteredRollups` 在 `--apply --reviewed` 路上把 18 笔贷款里 10 笔改成「已批准」以演示 `where` 过滤，于是待处理的合同带放款时间、已批准的带结清时间入库。改为只在审校一字未改（`reviewUnchanged`）时重述；审校写下的状态是决定。
3. **Chart 视图忽略每张图自己的 `entity`**（`chart-view.tsx`）：Dashboard 上的声明图早就按 `chart.entity` 取数，Chart View 这条路把六张图全画成页面实体的状态漏斗（「月度收款」画的是 Loan 状态）。改为另一实体的图走 `DeclaredDashboardChart`，维度存在性也按各自实体判。实测六张图各归各。
4. **月报里一个可选金额为空整张 500**（适配器 `period-report.ts`）：`number()` 对 `undefined` 抛「Report amount is unavailable」，付款记录的「其中罚金」多数为空，页面只剩年份选择器。空值即 0，非数仍拒。实测 12 行 + 合计。
5. **只有出生日期的实体被按出生月份筛**（`month-window.ts`）：原注释说「唯一日期列是出生日期的名册照旧按它走」，实测首页第一块瓦片印「客户数 0 · 本月没有,全部共 12 条,最多的一个月是 1996-09」。改为全是主体日期即无月份，瓦片按「全部」计数（12）；测试 40/40。
6. **布尔筛选列出 `true`/`false`**（`record-filter-controls.tsx`）：「已日结」筛选给中文产品两个英文单词；改为 是/否 词表（14 语）。
7. **流程历史第一行印内部标识**（`record-detail-dialog.tsx`）：「操作:seed-initial-dataSystem」；播种动作显示为「系统初始化（演示数据）」。

## 未修积压（按 ROI）

1. **审计日志可读**：服务端 `repository.ts` 的 `audit()` 每次审批/工作流/命令都写 `manus_audit`，只有逐记录 `history` 一条读路径；请求点名「审计日志页面」的产品只能靠种子行（本题 D1.21、D6.8 各 0.3）。一个 `systemResource: "audit"` 视图 + 管理员只读的 `auditLog` 过程即可，语料里「审计日志」高频。
2. **位置轮转把子记录挂到错的父行**（`fixtures.mjs` relink）：12 条付款对 8 条期次按位置取模，付款 9–12 重复挂到期次 1–4，`paidAmount` rollup 于是超过应还、「剩余应还」为负；审校无法改关系（分片剥离、合并时重算）。可选关系在池子用尽时应留空。
3. **地板角色不能匿名浏览**：`evalAccess.scope: "elevated"` 在服务端把访客当合法地板，但客户端 `useSignInGate` 把所有路由送去 `/sign-in?next=`，公开的机构页面匿名访问不到；smoke 的 `refusal-dashboard-visitor` 因此看到一张没有 `main` 的页面而报 `denied-renders-empty`（假阳性）。
4. **nocode verify 的 verify-evidence 阻断吞掉全部门结果**：forge `machineStaticVerifyKey` 一次返回 null（并行负载下），nocode 只答一句「refresh verify」，14 个门的结论全部不可见；应带出 forge 结果并标 evidence 不可用。
5. 服务日志每个请求一条 `[Auth] Session verification failed DataError: Zero-length key`（`server/_core/sdk.ts:239`，预览态 JWT 密钥为空却仍去校验 cookie）。
6. 播种器对状态派生的时间戳不分状态（待处理的合同带放款/结清时间）——审校脚本能修，但每个产品都要再写一遍；语料级修法是按状态机路径决定哪些 `sideEffects` 目标列该为空。
7. 审校脚本自己的坑：`file` 字段要删键不要留 URL（本轮把签名 URL 写进了 `file` 列，详情页印出 `photo-1441…` 残串）；条款文本不要写 `{principal}` 一类占位。

## 复核（修复后，同一 URL 热更新 / 重启）

| 项 | 改前 | 改后 |
|---|---|---|
| 仪表板「客户数」 | 0（按出生月份） | **12 · 全部** |
| 信贷组合图表 | 6 张全是 Loan 状态漏斗 | 状态分布 / 月度放款 / 月度收款（Payment）/ 客户按区域 / 风险分布 / 代理绩效（Payment×agent） |
| 月度/季度财务报告 | 500，只有年份选择器 | 12 行 × 6 列 + 合计 |
| 现金控制「已日结」筛选 | true / false | 是 / 否 |
| 流程历史首行 | 操作:seed-initial-dataSystem | 系统初始化（演示数据） |
| verify contract-defects | fail（14 行版式假红） | warn（仅导航角色提示） |
| judge --url | 92 | **97** |
