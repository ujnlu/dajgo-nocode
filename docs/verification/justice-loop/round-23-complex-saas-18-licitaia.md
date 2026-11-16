# 第 23 轮 · complex-saas-18 LicitaIA 招标信息聚合与管理系统

- 盲跑：只读 PRD（第 4–5 个 `====` 之间），URL 就绪后才读标准
- 选题理由：未跑过、未被占用；「按客户配置过滤 → 同步外部 API → 列表 → 生成 PDF → 应用内通知」一条完整的记录驱动链路，正好用工作流 + business-rules 钩子承接
- 运行输入：`runs/j23-licitaia/{prd.md,decision.json,payload.mjs,payload.json,plan.mjs,pdf.mjs,business-rules.ts,business-rules.test.ts}`

## 生成打点（brief 05:30:33 → preview 05:39:24，9 min；其中 3.5 min 是我漏写 `< payload.json` 让 derive 空等）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 05:30:33 → 05:30:34 | 包 `tob/saas-dashboard` 只盖 17% → derive |
| 载荷作者轮 | → 05:32:12 | 7 实体（客户公司 / 用户 / 过滤配置 / 招标机会 / 同步记录 / PDF 报告 / 通知）；admin `*`，client 以 User 为主体、`tenantField: company`；2 工作流（立即同步 → SyncRun + `notify` 到 `alerta` webhook 集成；生成报告 → Report）；6 查询；`integrations` 里 AlertaLicitação 的 URL/Token 走环境变量 |
| derive | 05:32:12 → 05:35:47 | 前两次「无输出」是命令漏了 `< payload.json`（见 memory），第三次 1s 通过（5 条 warn） |
| scaffold / 手写计划 | 05:37:21 → 05:38:42 | 3 公司 / 4 用户 / 4 配置 / 14 机会 / 5 同步 / 4 报告（3 份带真实 PDF 数据 URL，`pdf.mjs` 生成）/ 5 通知 |
| business-rules.ts | — | 同步：按配置 UF 逐州模拟拉取（1 次/秒限速字段）、每州落 1 条命中关键词的新机会、无 UF 拒绝为失败、配置 lastSyncAt 前移、客户用户收通知；报告：渲染单页 PDF（文本 + 表格行 + 特殊字符）存 `file` 列、置已生成、发通知 |
| verify / preview | 05:39:20 / 05:39:24 | 一次过 |
| 读标准后 | 05:45 → 05:47 | 客户角色导航放开公司/用户（judge 报 client 只达 6/8 授权视图）；`documents` 加提案 / 异议两份版式（`summary` 必须是 `{label, field}` 行，字符串会让下载 500 —— verify 的 contract-defects 门当场抓到） |

## 技能修复

本轮无技能代码改动；两条记进 memory：`--stdin` 没接管道会静默空等；探针源码是模板字符串（上一轮）。

## 门链（最终）

| 门 | 结果 |
|---|---|
| verify | ok ×2（含规则测试 3/3 进 product-tests 门） |
| smoke | ok · 12 项 · 5 of 22 flows |
| judge --business | **100 / good** · proved 41 · needs-ai 0（6 条 PDF / 通知 / 客户流程需求由规则测试绑成 success-persisted 收据；`evidence --manifest` 一次绑 6 条）· 两角色各达 8/8 |
| judge --url | **100**（desktop / tablet / mobile / compactMobile；390px 无溢出） |
| 双角色实测 | admin：立即同步 → SYNC-10006（获取 24、新增 2、限速 1）、机会 14 → 16、通知 5 → 7；生成报告 → RPT-10005 带可下载 PDF；client（Paulo）：只见 Horizonte 的 9 条机会、4 份报告、5 条通知，详情弹窗有「下载 PDF」与提案/异议文档 |

## 评分（按 Stage2 Schema 1.9 / product-ui-score 1.2.0，浏览器实测）

**D1 = 16.95 / 21 = 0.81**

| 条目 | 分 | 依据 |
|---|---|---|
| 1.1 登录 / 1.3 会话 / 1.4 登出重定向 | 1 / 1 / 0.7 | 两账号各落 /dashboard；刷新仍在；登出后 /tenders 回登录页（登出入口在角色菜单里） |
| 1.2 登录错误提示 | 0.85 | 错口令有提示 |
| 1.5 密码重置 | 0.3 | 只有登录后「修改我的密码」，无找回流程 |
| 1.6 / 1.7 配置规则 + 校验 | 1 / 0.85 | 管理面板建配置；关键词与 UF 必填 |
| 1.8 手动同步 / 1.9 UF 过滤 / 1.10 限速 / 1.11 错误处理 | 1 / 0.85 / 0.6 / 0.5 | 同步记录写入 UF、新增条数、限速等待；无 UF → 失败并说明；限速与 429 只是记录字段与种子，没有真实网络 |
| 1.12 列表 / 1.13 过滤（州/关键词/模态） | 1 / 1 | 客户只见本公司；三个过滤器 + 组合 |
| 1.14 PDF 生成 / 1.15 下载 | 0.85 / 0.85 | 真实 PDF（Helvetica 单页，标题/表格行/特殊字符），`data:` 下载 |
| 1.16 应用内通知 | 0.7 | 通知列表 + 未读计数瓦片；无弹出提示 |
| 1.17 仪表盘 | 1 | 五个口径瓦片 + 待办 + 趋势 |
| 1.18 / 1.19 提案 / 异议文档 | 0.7 / 0.7 | 招标机会详情上的两份可打印版式 |
| 1.20 第三方集成页 | 0.5 | 同步记录页 + 契约里的 webhook 集成声明；无独立集成页 |
| 1.21 可启动 | 1 | |

**质量分 = 0.82**：D2 0.85 · D3 0.85（规则测试有真断言，HANDOVER）· D4 0.80 · D5 0.94（未登录跳转 / 客户不可达管理页 / 凭据走环境变量 / XSS 转义 / 无泄漏 / 校验拒绝 / 账号落点）· D6 0.75（聚合过滤 0.85 / 流程完整 0.85 / 数据模型 0.85 / PDF 外观 0.6 / API 适配 mock 0.6）· D8 0.75

**D0 = 1.0**。**Final ≈ 0.81 × 0.82 ≈ 0.66**

天花板：真实 AlertaLicitação 适配层、限速与 429 的真实网络行为、Puppeteer 渲染的富 PDF、密码找回 —— 都是集成与运行时能力，nocode 用规则钩子做了可演示的 mock。

## 积压

- **`documents.summary` 的形状**：帮助文档没写它是行列表；写成字符串时 derive 不拦、verify 才报（下载 500）。可在 derive 的 PREDICTABLE_REFUSALS 提前说。
- **应用内通知的弹出**：只有列表与计数，没有 toast；需要「新通知 → 顶栏提示」这一原语。
- **客户可见的公司列表**：`tenantField` 只过滤带公司关系的实体，Company 本身全量可见（只读）。
