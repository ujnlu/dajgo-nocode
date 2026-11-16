# Round 31 · complex-saas-03 · MPU OS 企业内部操作系统

试题：`temp/justice/complex-saas-03__MPU_OS_-_企业内部操作系统.txt`（PRD 2637 字，rubric 58 条，D1 19 条）。
盲做：URL 出来之前没有读 rubric。德语界面（PRD「德语优先」）：18 实体 / 22 视图（含 1 个 TimelineView）/ 7 角色 / 1 报表 / 2 文档 / 4 命令工作流；MPU 十阶段流程作为 Customer 的状态机。

## 时间线（brief → URL 10m33s）

| 阶段 | 用时 | 说明 |
| --- | --- | --- |
| brief / delivery / derive | 3s | derive 拦下保留字段名 `version` 与终态缺 `requireFields` |
| scaffold | 15s | |
| 审校脚本 | ~2 min | 德国标点、三家 Mandant、20 位客户分布在十个阶段 |
| 业务规则 + 8 条验收测试 | ~4 min | 审计不可变、阶段留痕、Art.9 同意、逾期、风险升级、缺文档检测、治疗师冲突、缺席模式 |
| verify / preview / smoke / judge --url | 28s / 30s / 93s / 123s | ok / ok / 90 |
| judge --business 首跑 | 8s | 50 disqualified：`ki_system` 5 个授权页面没有导航；请求点名的 Timeline 形态被 List 顶替 |

三次 redomain（13–15s）后：`ki_system` 补导航、`timeline` 视图改 `TimelineView`（渲染器真有 Timeline 种类，surface-kind 2/2 兑现）、报表引擎修复。最终 verify ok、smoke ok、judge --url 90（三处 major 都是「首屏下半空白」——评论 6 条 / 任务 6 条 / 线索 10 条的薄页，minor 是 Timeline 条目按钮被数成主按钮）、judge --business 100/good、handover 生成。

## 按 rubric 自评（D1 × Quality × D0）

D1（19 条等权）：登录与角色仪表盘 1、FocusMode 0、AdaptiveWorkspace 0、必修状态强制经过 1、会话状态进时间线 0.85、治疗师反馈 0.6、QM 批准 0.3、冲突检测（治疗师同日双占）0.85、自动预约建议 0、缺席模式识别（两次 Versäumt 自动标记）0.6、文档缺失检测（Aktenanalyse 前必须有 Führerscheinakte）0.85、文档上传存储 1、预览/下载 0.6、文档审计 0.6、语义搜索 0、运行时搜索 0.3、日历与资源 0.6、多地点 0.6、可启动 1 → **10.75/19 = 0.57**。
Quality：D2 0.85、D3 1.0、D4 0.925、D5 0.97、D6 0.78（核心流程 1 / 文档闭环 0.6 / 数据模型 1 / AI 助手 0.3 / UX 组件自动 1.0）、D8 ≈0.9 → **0.89**。D0 = 1。
**估算总分 ≈ 0.51**。天花板：FocusMode / AdaptiveWorkspace、语义搜索、自动预约、AI 助手——都是这份 PRD 点名的产品级组件，不是契约能声明的。

## 这一轮修掉的生成器缺陷

- **报表引擎把「缺业务日期的行」当成坏报表**（adapter `period-report.ts`）：Lead 计数按 `contactedAt` 分期，状态 Neu 的线索没有该日期，整张月报 500，页面只剩年份选择器。改为跳过空值、仍拒绝格式错误的日期；测试在 `no-code/dajgo-nocode/tests/period-report.test.mjs`。

## 载荷层学到的

- `TimelineView` 是渲染器支持的视图类型（archetype 映射到 Timeline 种类）；请求点名「时间线」时不要用 EntityList 顶替，surface-kind 会记未兑现并让 judge --business 直接 disqualified。
- 系统角色（KI_SYSTEM）也要有导航：`roleLocked` 按「授权页面 / 可达页面」算，一个没有入口的角色就是一条 blocker。
- 手写行级范围用 `record.x == user.subjectId` + `subject.bindRelations:false`（延续上一轮）：Vertrieb 账号登录只看到自己的 3 位客户，Kundenportal 只见自己的 1 份 Auftrag / 1 份文档。

## 测试

- 产品：verify 全绿；vitest 8/8；smoke ok；judge --url 90；judge --business 100。
- 生成器：period-report 3/3；两族全量测试见提交说明。

输入归档：`docs/verification/justice-loop/inputs/complex-saas-03-mpu-os/`。
