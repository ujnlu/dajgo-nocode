# Round 25 · light-web-c-only-01 HabitQuest 多语言习惯追踪游戏化应用（en-US + ar-SA/fr-FR/es-ES）

盲测协议：URL 生成前只读 PRD 块；rubric 在 URL_READY 后切出。工作区 `wt-justice-lr01`，产物根 `/tmp/jt-habit/app`，手写件镜像 `~/lhs/jt-artifacts/habit/`。

## 1. 计时

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief + delivery 决策 + draft | 1 min | brief 选包 toc/app-promo-portal，locale 猜成 ar-SA |
| 手写 payload（5 实体/11 视图/1 动作/1 工作流 + 3 份 11 格译表） | ~8 min | derive 三轮：`languages` 缺席；译表键必须是请求点名的 BCP-47 标签（ar-SA 不是 ar） |
| scaffold + fixtures 审校 | ~3 min | Reward 带 image 时分片只给 2 条（照片供给上限）→ 去掉封面得 4 条；每个 status 值至少一条种子 |
| 钩子 + 验收测试 + verify + preview | ~2 min | Progress 单行「Me」+ 5 条归档行（分片计数不可改） |
| **brief→URL_READY** | **13m29s**（05:13:52→05:27:21） | URL 后两轮 redomain：图表键改成投影认的键 + 两张 ChartView；演示数据重配 |

## 2. 盲测与自评

rubric D1 13 条等权 0.077：

| rubric | 实测 | 自评 |
|---|---|---|
| D1.1 顶部下拉切换语言 | 外壳语言菜单 English/العربية/Français/Español，切换后整站文案随译表更新 | 1.0 |
| D1.2 阿拉伯语 RTL | 探针实测 `<html dir=rtl lang=ar-SA>`，其他语言 ltr | 1.0 |
| D1.3 每日习惯列表带复选框 | 列表行内「Done today」按钮（不是复选框），点击即标记 | 0.7 |
| D1.4 标记后 XP 增加 | XP +10/+25，重复同日被拒 | 1.0 |
| D1.5 XP 达阈值升级 | 每级 250 XP，Progress 行 level 实时重算 | 1.0 |
| D1.6 升级解锁对应奖励 | 2 睡眠指南 / 3 运动计划 / 4 饮食计划 / 5 时间管理，达到即 unlocked + 日期（测试 + 探针） | 1.0 |
| D1.7 顶部进度条 + 已解锁展示区 | 仪表盘指标卡（等级/总 XP/距下一级）+ 「Unlocked rewards」页；不在顶部栏、无进度条控件 | 0.5 |
| D1.8 日/周柱状图 + 完成率环形图 | ChartView：每日柱状、本周按习惯柱状、按习惯份额环形（不是「总完成率百分比」） | 0.7 |
| D1.9 情绪/睡眠折线图 | ChartView 两条折线（按日平均） | 0.9 |
| D1.10 侧边栏 Top 10 | 独立「Top 10 habits」页（按完成次数列，可点列排序），不在侧边栏 | 0.5 |
| D1.11 暗色主题 + 响应式 | 深色 token（canvas #0f172a）；四视口 judge --url | 0.9 |
| D1.12 Android 应用 | 无（PRD 自己说本次不评） | 0 |
| D1.13 可启动 | HANDOVER + 1 账号 | 1.0 |

D1 ≈ 10.2/13 = **0.78**。D2 ≈ 0.85；D3 ≈ 0.95（3 段验收：标记/去重/暂停、升级与解锁/删除重算、健康记录规则）；D4 ≈ 0.9；D5 ≈ 0.9；D6 ≈ 0.9（XP/等级/解锁逻辑测试覆盖）；D8 ≈ 0.85。Quality ≈ 0.88；D0 = 1.0。**Final ≈ 0.69**。

内部判据：smoke 4/4；surface-kind 9/9（加 ChartView 前 4/9，`judge --business` 曾以 requestUnfulfilled 判 blocker）；`judge --business` 75/disqualified —— 73 条里 68 条 proved，剩 5 条散文（响应式 ×3、语言切换 ×2，浏览器实测均成立但没有 vitest 收据可绑）；`judge --url` 四视口 90/98（2 条 major：单行列表桌面端下半屏空白）。

## 3. 发现与通用修复

- **`queries[].where` 只认 `==`/`!=`**（已修，skill 源码）：`record.date >= "2026-08-31"` 原样存入契约，每道门全绿，页面「本周完成 / 本月健康记录」答 0。`contract-runtime.ts` 的 `conditionMatches` 现在认 `< <= > >=`：数值字面量与数值串按数值比，ISO 日期按文本比，null 永不匹配；与 `transition-condition.ts` 的四个运算符对齐，新增测试。
- **Dashboard 的 `charts[]` 键是 `chartType/title/entity/xField/yField/aggregate`**：写成 `groupBy/label/field` 会被投影静默丢掉，页面只剩「猜」出来的图。`ChartView` 是独立视图类型（`type: 'ChartView'` + `charts[]`），`chartType` 认 `bar`（默认）/`line`/`pie`/`donut`；surface-kind 门要的「Chart」形态只有它算数。
- **译表键必须是请求点名的 BCP-47 标签**（`ar-SA` 不是 `ar`），且 `languages` 顶层键必须列出；十一格译表里 `metrics`/`transitions` 用原文标签作键、`charts` 用图表 id。切换语言是「选定并重载」，`<html dir>` 随之翻转（探针实测 ar-SA → rtl）。
- **带 image 的实体分片只给 2 条**（照片供给上限）：Reward 去掉封面后回到 4 条；每个 status 取值至少要有一条种子。单例实体（Progress）拿不到「1 条」的计划，只能在种子里放 1 条「Me」+ 归档行，视图和指标用 `query: record.name == "Me"` 收窄。
- 演示数据走 `tsx seed-demo.ts` 经仓库与钩子写入（XP/等级/解锁一致）；30 天全量会把玩家推到 18 级、全部解锁，改为每级 250 XP、12 天、每天 2–3 项，留下升级空间给评审现场触发。
