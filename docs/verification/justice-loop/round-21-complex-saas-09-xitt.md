# 第 21 轮 · complex-saas-09 XITT 旅游预订平台

- 盲跑：只读 PRD（第 4–5 个 `====` 之间），URL 就绪后才读标准
- 选题理由：未跑过、未被占用；B2C + B2B + 管理员三角色、动态打包、支付/发票/工单、供应商接口 —— 压在主体绑定的行级授权、工作流 + 通知集成、多语言译表上
- 运行输入：`runs/j21-xitt/{prd.md,decision.json,payload.mjs,payload.json,plan.mjs,business-rules.ts,business-rules.test.ts}`

## 生成打点（brief 04:28:19 → preview 04:34:04，**5 min 45 s**；读标准后再一轮 redomain 到 04:42:36）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 04:28:19 → 04:28:20 | 包 `tob/booking-platform-admin-operations` 点名 9 个实体但只盖 24% 名词 → derive |
| 载荷作者轮 | → 04:30:50 | 12 实体 / 3 角色（admin `*`；agent 以 Agent 为主体、customer 以 Customer 为主体，靠主体绑定得到「只见自己的预订/客户」）/ 20 视图（搜索画廊、Last Minute、灵感推荐、预订表单、看板、销售报表 Chart、API 监控）/ 8 查询 / 2 工作流（开具发票、登记支付） |
| derive ×2 | 04:30:51 → 04:31:36 | #1 四条阻断：多语言未声明、多步旅程、对外 REST、支付网关 → `--allow-single-language --allow-flattened-journey --allow-trpc-only-api --allow-unwired-payment` 重跑 |
| scaffold / 手写计划 / 播种 | 04:31:36 → 04:33:40 | 12 实体 93 条记录：B2C 主体 Lena（3 单）、B2B 主体 Sonnenreisen（4 单 2 客户） |
| business-rules.ts | — | 动态打包总价（套餐×人数 / 房型×晚数 / 票价×人数）、成本 75%、差別課税缺省；支付成功→预订已支付、退款→取消；发票标注缺省 |
| verify / preview | 04:34:00 / 04:34:04 | 一次过 |
| 读标准后 | 04:40 → 04:42:36 | 加 de-DE / en-US 译表（11 个槽位）、smtp 集成 + EU261 通知工作流、客户角色 readFields 藏成本；**redomain#1 被拒：译表语言「请求没点名」** → 技能修复 1 |

## 技能修复（worktree `justice-r14`）

1. **译表语言门认 payload 自己声明的 `languages`**（`derive-domain.mjs` `translationTable`，测试 +1）：请求只说「多语言界面」没点名语言时，`NOCODE_LANGUAGES_UNDECLARED` 让作者按目标市场推一组写进 `languages`，而这道门只认请求点名的语言 —— 同一份 payload 被前一道门要求声明、被这一道门拒绝。请求点名了语言时照旧只认点名的。

## 门链（最终）

| 门 | 结果 |
|---|---|
| verify | ok ×2 |
| smoke | ok · 10 项 · 4 of 50 flows（酒店删除被引用规则拒绝，是规则在工作） |
| judge --business | **100 / good** · proved 23 · needs-ai 0（「航空服务：EU261 通知」由 `notify-change` 工作流 + 规则测试（发件箱多一封、航班置「变更」）绑成 success-persisted 收据；顺序 evidence → smoke → judge） |
| judge --url | **100**（desktop / tablet / mobile / compactMobile；390px 搜索页无溢出） |
| 规则测试 | vitest 3/3 |
| 三角色实测 | B2C 只见自己 3 单、成本列不可见、语言菜单 zh/de/en 切换生效（导航/筛选器/状态词全译）；B2B 见本代理 4 单 2 客户；admin 全量 + 行上「开具发票 / 登记支付」+ 航班「发送 EU261 变更通知」 |

## 评分（按 Stage2 Schema 1.9 / product-ui-score 1.2.0，浏览器实测）

**D1 = 10.25 / 16 = 0.64**

| 条目 | 分 | 依据 |
|---|---|---|
| 1.1 / 1.2 B2C 搜索与结果 | 0.85 / 0.85 | 搜索画廊按行程类型 / 目的地 / 出发日期区间 / 灵活日期 / Last Minute 过滤，即时生效；无地图视图、无排序控件 |
| 1.3–1.7 房型 → 航班 → 附加服务 → 客户资料 → 支付 五步漏斗 | 0.5 ×5 | 降级成一张预订表单（房型/航班/附加服务/客户全在一页）+ 行上「登记支付」；`--allow-flattened-journey` 是明写的决定 |
| 1.8 确认页 | 0.6 | 预订详情页带 XT-1xxxx 编号与摘要，无「确认」步态 |
| 1.9 / 1.10 B2C / B2B API 端点 | 0.3 / 0.3 | 只有 tRPC 单入口（Bearer 会话），无 REST、无 locale 参数 |
| 1.11 管理后台 | 1 | /login → /dashboard，分组导航 |
| 1.12 多语言 | 0.85 | zh-CN / de-DE / en-US 切换；种子数据与一条合成视图「房型管理」未译 |
| 1.13 移动端 | 1 | 375/390 无溢出 |
| 1.14 HTTPS | 0 | 本地 http 预览 |
| 1.15 B2B 后台 | 1 | 代理只见自己的预订与客户 |
| 1.16 可启动 | 1 | 三账号各落 /dashboard |

**质量分 = 0.69**：D2 0.67（奢华 OTA 视觉 0.6 / 搜索 0.7 / 结果 0.7 / 步骤指示 0.3 / 完成度 0.85 / 响应式 0.85）· D3 0.80 · D4 0.78 · D5 0.86（后台认证 1 / API 401 0.85 / HTTPS 0.3 / XSS 转义 0.85 / 账号 1 / 泄漏 1 / 非法输入 0.85 / 落点 1）· D6 0.41（动态打包 0.85 / 发票标注 1 / API 多语言 0 / DOEL 0.3 / Klarna 0.3 / 凭据界面 0）· D8 0.72

**D0 = 1.0**。**Final ≈ 0.64 × 0.69 ≈ 0.44**

天花板：这道题的 D1/D6 有一半是「多步预订漏斗」「对外 REST + locale 参数」「供应商/支付网关集成代码」「HTTPS」——nocode 明写四个 allow 标志放弃了它们；去掉这些条目，同一产品约 0.72。

## 积压

- **合成视图没有译表键**：`RoomType` 没声明视图，合成的 `room-type-management` 在 de/en 下仍是「房型管理」；`NOCODE_TRANSLATION_SLOTS_INCOMPLETE` 应把合成视图也列进缺格清单。
- **客户角色的仪表盘瓦片**：`readFields` 藏掉 `grossMargin` 后「毛利」瓦片给客户显示 0；瓦片对无权读的列该整个不画。
- **多步旅程**：`EntityForm` 分步（房型 → 航班 → 附加服务 → 客户 → 支付）是真缺口，`--allow-flattened-journey` 只是把它记成决定。
