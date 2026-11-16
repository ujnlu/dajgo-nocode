# Round 15 — frappe-light-c-only-06 FinFlow SaaS（个人财务台）

- 状态：**已完成一轮**（盲测生成 → redomain ×2 → 手写计划种子 → 规则+测试 → 浏览器/API 评分 → 技能修复），2026-09-05
- 运行根：`/tmp/j15`（http://127.0.0.1:4336；账号 `demo@finflow.com` / `eval.role1@example.test`，口令 `EvalOnly!2026`）
- 协议：盲测（只读题目第 5 分隔块；URL_READY 之后才读评价标准）；评分走 Stage2 Schema 1.9
- 选题理由：未跑过；ISG Arşiv / TAOS 在筛查时已被同伴占用；Fluxo 是单页网络工具、Ja Era 要真实注册，FinFlow 是 CRUD + 仪表盘 + 图表的形状

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| doctor / brief / delivery / draft | 20:47:36 → 20:47:41 | 5s；`--draft` 6 个实体里 5 个是 `Entity2…6` 占位 |
| 载荷作者轮（4 实体 / 1 生命周期 / 1 角色 / 7 视图 / visualSystem 祖母绿） | → 20:49:34 | 1.9 min |
| derive ×2（`no-actions` 预检 → 加命令；`NOCODE_CORE_JOURNEY_UNCOVERED` → 加 EntityForm 交易登记页） | 20:50:18 | 1s |
| scaffold / fixtures / verify | 26s / 1s / 52s | verify 全绿 |
| **URL_READY** | **20:51:43（brief 后 4m04s）** | |
| redomain#1（账户实体：余额=期初+收入−支出；目标进度 %） | 29s | 首页原本没有「余额」 |
| 手写计划种子（6 分类 / 4 账户 / 24 笔交易 8–9 月 / 4 目标 / 8 存入） | → 20:57 | 分片是 6 条一实体的计数器名，直接写 `fixture-plan.json`（条数自由） |
| business-rules.ts + 4 条 vitest | → 21:00 | 存入不超尚缺、存满自动达成、已放弃/已达成拒绝存入、金额正数 |
| redomain#2（月度图表声明 `charts[].xField/yField`） | 11s | 原来按收支类型画两根柱，改成按月 |
| 最终四门 | 21:02 → 21:07 | verify ok / smoke 10/10 / judge --business 75 disqualified（1 条 needs-ai：「列表展示历史交易」被读成字段短语「历史交易」）→ 判据修后 **100 good** / judge --url **97**（mobile 交易登记表单 hierarchy 2 处 minor，均值 100，对比度 0 处低于 AA，200% 缩放无横滚） |

## 评分（Stage2 1.9；证据 = API 读回、vitest 4/4、真浏览器）

黄金流程：`demo@finflow.com` 登录落 `/dashboard`（错误口令被拒）→ 首页 余额 ¥47,997.50 / 本月收入 ¥1,200 / 本月支出 ¥4,396.20 / 交易笔数 / 进行中目标 / 目标已存入 → 交易登记表单页录入 → 交易历史 24 条 → 月度图表按 2026-07/08/09 三根柱 → 分类管理 → 财务目标 进度条 40%/30%/100%/16.7% → 主题切换后刷新保持（修后）→ 375px 表单无溢出 → 零元/负数交易 400、未登录 401。

| 维度 | 分 | 逐条 |
|---|---|---|
| D0 | 1.0 | 无核心缺陷 |
| D1 | **0.97** | D1.1–D1.8、D1.10–D1.12 各 1.0；D1.9 主题切换 1.0（修 `theme.ts` 键之后；修前刷新丢失 → 0.6） |
| D2 | 0.94 | D2.1 祖母绿 1.0（accent #51ecb8 深色底）；D2.2 层级 0.85；D2.3 375px 1.0；D2.4/D2.5 1.0 |
| D3 | 1.0 | 交付说明+密钥外置；4 条 vitest 真断言 |
| D4 | 1.0 | 零 pageerror；失败 toast 可恢复 |
| D5 | 1.0 | 错口令拒绝、无泄密、非法输入拒绝、账号落点 |
| D6 | 0.925 | D6.1 计算准确（余额/进度按分算；进度 16.666667 未四舍五入 → 0.85）；D6.2 完整性 1.0 |
| D8 | 0.83 | 结构/旅程/反馈 0.85；审美 0.7×3+0.6；可读性 0.85；内容 0.85；一致性 0.85 |
| Quality | 0.93 | |
| **Final** | **≈0.90** | 0.97 × 0.93 × 1.0 |

## 技能修复（worktree `justice-r14` 续用）

2. **以实体标签收尾的短语不是字段**（`semantic-proof.mjs unmappedExplicitField`）：「交易历史页：列表展示历史交易」的锚点（列表…展示）捕获到「历史交易」，而「交易」正是这条需求所关于的实体标签；原判 needs-ai → judge --business disqualified。只认「以相关实体标签收尾」一种形状（「交易金额」照旧查字段表）。本产品 needs-ai 1→0，judge --business 75/disqualified → 100/good。
1. **主题切换刷新后丢失**（`theme.ts`）：外壳 `ThemeProvider` 读 `localStorage.theme`，nocode 的切换器存 `manus.theme`；刷新时本模块贴上 dark、外壳按「没存过 → light」摘掉，存的是 dark 页面是浅色。改为共用 `theme` 键、旧键只读。测试：`theme-switch-and-list-tooling` +1（读 forge 模板的 ThemeContext 对同一个键）。

## 积压

1. `visualSystem` 给的是浅色 canvas（#f3f8f5），编译出来的 `business-theme.css` canvas 是 #1a1e1c（暗色底）；toggle 仍可切，但「默认浅色」没兑现，未追根因。
2. 派生 percent（`savedAmount / targetAmount * 100`）在 API 上是 16.666667，列表印 16.7%；表单/详情是否四舍五入未核。
3. `--draft` 对「核心对象包括：A、B、C」一句话的 §3 只给出 `Entity2…` 占位实体，和 round-14 的散文 §3 是同一类缺口。
