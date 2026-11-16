# Round 25 · complex-saas-21 · TAOS（Travel Agency Operating System）

盲跑 PRD（`temp/justice-run/blind/complex-saas-21__TAOS_Travel_Agency_Operating_System.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；
评价标准在 URL 出来之后才读。手写产物入库在 `runs/complex-saas-21-taos/`（payload / seed-values / business-rules / 验收测试 / 两支探针），
运行根 `/tmp/jt-taos`（机器重启清空过一次，用 `pipeline.sh` 从仓库副本 10 分钟重建），URL `http://127.0.0.1:4350`，产品 ar-SA + en 切换。

## 计时（首个 URL 11m08s；重建后 6m55s）

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief | 0s | 包 `toc/booking-platform-admin-portal` 覆盖 30%，走 derive；brief 把 locale 判成 ar-SA |
| delivery（47 span） | ~1m | |
| payload 编写 | ~3m | 12 实体、6 角色（一张 Staff 表承三种租户角色）、17 视图、5 工作流、2 提醒、1 文档 |
| derive | 1s ×4 | block：多语言未声明 → `languages`；`translations` 缺 → 补 en-US 译表（11 槽）；支付网关未接线（预检只读 name/provider，见修复 3） |
| scaffold / redomain | 33s / 33s | 补 actions 授权、客户行级范围、去孤立详情视图 |
| fixtures 回填（阿拉伯语 12 实体）+ apply | ~1.5m | |
| verify | 66s | 首次绿；重启后被同伴新加的日历年视图按钮 + inert 门误伤（修复 4） |
| **URL_READY** | **T0+668s** | |
| smoke / judge --url / judge --business | 73s / 67s / 27s | 1 blocked（见下）/ 94→**100** / 75（2 needs-ai） |

## 抓到的通用缺陷 → 技能源码修复

1. **租户比较读侧裸 `===`**（commit b22fbc68）。评测账号绑出的 `actor.tenantId` 是员工行 tenant 列的原值（租户名），记录的
   `_tenantId` 是 `demo-tenant-<hash>`；写侧 `scopeConflict` 早就两边归一化，读侧 `scopedGrantAllows` 的 tenant 分支、
   `record.x == user.tenantId` 分支与账号侧两处却裸比 —— agencyadmin 登录后 0 单、smoke 报 persona-unbound。
   新增 `sameTenant()` 接到四处；实测本租户 2 单/1 客户/2 佣金/2 审计回来了。
2. **inert 门截取开标签在 `{…}` 里的 `>` 处收口**（同一提交）。`className={cn(…, rows.length>0 ? … : …)}` 后面的 `onClick` 读不到，
   同伴新加的年视图月份按钮让每份带日历的产品 verify 全红；扫描器改为按花括号深度与引号找真正的 `>`。
3. **支付网关预检只认 name/provider**（commit 2407d4af）。载荷帮助给的形状是 `{ id, kind, label, config }`，照着写
   `{ id:"stripe", kind:"webhook", label:"بوابة Stripe" }` 被判「没声明」并 block；改为 id/label 也算。
4. **看板窄容器默认落在空栏**（commit 0f1fad79）。BOARD_FIT 以下只画 `shown` 一栏且默认第一栏；多租户下首栏「مسودة」0 张，
   judge 在 tablet/mobile/compactMobile 各报 major「无记录无空态」。改为默认第一个有卡片的栏，空栏占位挂 `data-empty-state`。judge 94 → 100。
5. **工作流 `create_record` 走钩子**（上一题已修，本题受益）：收款命令建的 Payment 自动派生 SDG 金额与审计。
6. 手写产物入库（commit e6cb95c6）：`/tmp` 随重启清空，30 个运行根一夜没了；每题四份手写件从此进 `runs/<case>/`。

未修（记录在案）：
- smoke 对 `agencyadmin × Tenant(create, withheld)` 报 persona-unbound「登录未生效」，而探针以同一账号登录 `/tenants` 读到
  `data-active-role=agencyadmin`、6 行；smoke 的 setPersona 路径与真实登录不同，本轮未追（工具侧，不影响产品）。
- judge --business 2 条 needs-ai：「流程引擎：状态机、任务引擎、SLA、流转」「管理员可管理订阅计划、租户状态、用户权限」——
  前者是模块名句，后者需授权收据（授权类收据恒空，见记忆）。
- Payment 对 customer 未按客户收窄（Payment 只关联 Booking 不关联 Customer，表达式写不出两跳）；agencyadmin 对 Tenant 只读但见全部。
- 无离线/Outbox、无注册与忘记密码、无角色自定义 UI —— 契约声明不出来。

## 评分（按冻结 rubric；Final = D1 × Quality × D0）

D0 = 1.0（六账号落地 /dashboard、RTL 正确；建单/收款/流转/刷新一致；judge --url 100；smoke 的一条 blocked 是工具侧登录路径）。

| D1 条目（20） | 分 | 证据 |
|---|---|---|
| 航班搜索 | 0.6 | 列表按出发/到达/舱位过滤+搜索；无日期/人数查询表单 |
| 酒店搜索 | 0.6 | 画廊卡片（城市/星级/房型/价格）；无入住日期 |
| 统一预订 | 0.85 | 类型「طيران + فندق」同时关联航班与酒店，凭证 PDF |
| 支付集成 | 0.6 | Stripe/Bankak 以 webhook 集成声明（URL 走环境变量、无凭据即 mock）；收款命令建 Payment+出站消息；无官方字段映射 |
| 客户订单查看 | 0.85 | 客户只见本人预订（`record.customer == user.subjectId`），含支付状态与已付合计 |
| 代理机构管理 | 0.3 | agencyadmin 对 Tenant 只读且见全部 |
| 子代理管理 | 0.6 | agencyadmin 可增改本租户 Staff（role=subagent）；佣金比例在 Tenant 级 |
| 佣金拆分 | 0.85 | 付款成功自动拆分：代理 10%/子代理 40%×/平台 2%（验收测试） |
| 代理预订管理 | 1.0 | 本租户预订列表+看板，改/取消迁移 |
| 仪表盘 KPI | 0.85 | 预订/支付/任务/订阅/佣金瓦片；无「活跃代理数」 |
| 收入图表 | 1.0 | 按出行月的收入柱状 |
| 预订趋势 | 0.85 | 按状态/按代理；无独立时间趋势 |
| 任务队列 | 1.0 | 任务看板四态 |
| SLA 告警 | 0.85 | 提醒 sla-due + 每日超期任务标「متأخرة」+ 首页待办带 |
| 订阅计划配置 | 1.0 | 计划 CRUD |
| 租户订阅管理 | 0.6 | 订阅列表/状态；无自助订阅与账单历史 |
| 角色管理 | 0.3 | 六角色固定在契约，无 UI |
| 默认账号 | 0.85 | 六账号可登录；无改密 |
| 审计报告 | 0.85 | 自动写入（创建/流转），含角色/时间/类型/详情；无 IP |
| 可启动、黄金流程可达 | 1.0 | HANDOVER.md |

D1 = 15.4/20 = 0.77。

| 维度 | 分 | 依据 |
|---|---|---|
| D2 UX | 0.93 | judge --url 100（含 RTL）；流程摩擦少量 |
| D3 技术 | 0.81 | 生成式单体但分层清晰；锁文件+交付说明；4 条真断言验收测试 |
| D4 可靠 | 0.91 | 刷新一致；拒绝有原因；无离线 |
| D5 安全 | 0.89 | 无注册/忘记密码；Payment 未按客户收窄 |
| D6 领域 | 0.68 | 双语+双币、代理网络与佣金、多租户隔离；离线同步 0 |
| D8 UI | 0.72 | 渲染器默认水准 |

Quality ≈ 0.82 → **Final ≈ 0.63**。天花板：离线 Outbox、真实支付网关字段映射、注册/改密、角色自定义都不是契约能声明的。
