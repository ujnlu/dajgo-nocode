# Round 26 · complex-saas-06 MANERVA 建筑项目管理平台（复杂 SaaS-压力，en-US，六角色多租户）

盲测协议：URL 生成前只读 PRD 块；rubric 在 URL_READY 后切出。工作区 `wt-justice-lr01`，产物根 `/tmp/jt-manerva/app`，手写件镜像 `~/lhs/jt-artifacts/manerva/`。

## 1. 计时

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief + delivery 决策 | 1 min | draft 失败（PRD §3 是一行名词串，抽不出对象），全手写 |
| 手写 payload（18 实体/24 视图/1 动作/8 工作流/2 文档；Member 作 subject 带 roleField+tenantField） | ~5 min | derive 两轮：`version`/`entity` 是系统列名；subject.roleField 的取值必须等于角色 id |
| scaffold + fixtures 审校（18 分片，170 条） | ~6 min | 循环出来的记录只差编号被拒：要在数量/日期/加价上有实质差异 |
| 钩子 + 验收测试 + verify + preview | ~5 min | 超级管理员角色（测试搭建者）；租户范围容忍无组织行；surface-kind 硬拦 Timeline → 加 TimelineView |
| **brief→URL_READY** | **15m35s**（05:42:17→05:57:52） | URL 后一轮只换钩子（组织引用两键比较）重起服务 |

## 2. 盲测与自评

rubric D1 20 条等权 0.05；D6 1 条：

| rubric | 实测 | 自评 |
|---|---|---|
| D1.1 项目代码自动生成 ≤4 位唯一 | 钩子生成 1001…、同组织重复被拒；探针新建得 1006（修两键比较后）| 1.0 |
| D1.2 父/子范围多层级 | BOQ 行带 scope + level（1–4）；无独立 Scope 实体与继承 | 0.4 |
| D1.3 范围内 BOQ 含成本/价格/备注/多层 | BOQ 列表：scope/level/单价/成本/价格/备注，成本从 PL 算 | 0.9 |
| D1.4 OL/SL 导入 PL | 「Import into project library」动作复制快照到 PL（snapshotOf/importedOn） | 0.85 |
| D1.5 PL 回存 OL/SL 并显示差异 | 无 | 0 |
| D1.6 报价从 PL 定价、版本跟踪、仅一个可批准 | Q-<code>-vN、subtotal/total 服务端算、批准后其它已批准自动 superseded | 0.9 |
| D1.7 锁定 BOQ 后修改被拒 | 批准报价即锁行；改数量 409（探针）| 0.85 |
| D1.8 VO 旧/新/差异，批准后更新 BOQ | 全部（测试+探针） | 1.0 |
| D1.9 PO 供应商可选、状态生命周期只前进 | 供应商关系；draft→sent→confirmed→partially_delivered→closed（Board） | 0.9 |
| D1.10 多次交货：数量/日期/照片/备注/创建者 | 表单 + 自动日期 + receivedBy 盖章；超量拒绝；PO 自动流转 | 0.95 |
| D1.11 三类发票、付款防篡改、超付冲突 | 三类型；超付 409；收据编号+SHA-256；改金额 403 | 1.0 |
| D1.12 时间线：依赖/里程碑/进度/证据 | TimelineView + 日历 + Sprint 依赖/里程碑/progress%（无滑块、无证据上传列） | 0.6 |
| D1.13 卡片通知按权限过滤、可操作 | Feed 页 + 工作流生成卡片 + 已读/已处理迁移；按 audience 过滤（非按角色自动） | 0.7 |
| D1.14 市场 + WhatsApp 联系 + 以图搜图 | 市场列表 + wa.me 链接列；无以图搜图 | 0.6 |
| D1.15 联系人三级联动/电话匹配/软删除 | Contact 含 org/project/proxyFor；无电话匹配与软删除 | 0.4 |
| D1.16 租户路由校验、跨租户 404 | 行级范围（Nile Build 读不到 Al-Bina 项目，测试+探针 PO-0005 不可见）；直接访问他租户记录 403 | 0.85 |
| D1.17 预设角色权限正确、管理员全权限 | 六角色 + superAdmin，导航/页面/行级三层（探针：现场工程师无发票、供应商无项目） | 0.9 |
| D1.18 移动离线/QR | 无 | 0 |
| D1.19 S3/去重/视频拒绝/配额 | 无（本地上传；配额只是字段） | 0.2 |
| D1.20 可启动 | HANDOVER + 7 账号 | 1.0 |

D1 ≈ 14.0/20 = **0.70**。D2 ≈ 0.85；D3 ≈ 0.95（4 段验收：项目码/租户、BOQ-报价-VO、PO-交货、发票-付款）；D4 ≈ 0.9；D5 ≈ 0.9；D6 ≈ 1.0（quotedQty 只经批准报价/VO 写入，锁行拒改）；D8 ≈ 0.85。Quality ≈ 0.90；D0 = 1.0。**Final ≈ 0.63**。

内部判据：smoke 5/5（授权探针 banked 1）；`judge --business` 65/disqualified —— 54 条里 50 条 proved（验收测试绑 10 条：项目码/租户、报价版本与锁定、VO、PO 通知、Feed 卡片、PM 审批、组织管理员授权），剩 4 条散文（市场以图搜图、Revit/CSV 导入导出、「审批仅记录」、移动端时间线）+ `rowScopeUnproven` major（persona 种子归属，见 round-24）；`judge --url` 四视口 99/100（4 条 minor：时间线页 16 个控件争主按钮）。

另记：`judge --url` 第一次两跑都是 0 分——每个 persona 「did not bind (page reports visitor)」，路由全判 not-found；重起预览进程后再跑即 99。探针+冒烟刚打过 7 个账号的登录，是登录限流不是产品问题（smoke.mjs 注释里写过这条）。审计行的 `String(null)` 曾把「修改前」印成 `null`（judge blocker），改成 `== null` 守卫。

## 3. 发现与通用修复

- **subject.roleField 的取值必须等于角色 id**：Member.role 写成显示串（'Contractor'）时 scaffold 报 `DOMAIN_PLAN_UNSUPPORTED: account accountant must be an option of role`；改成 contractor/fieldEngineer/… 后过，代价是闭集文本列印出 slug。
- **系统列名不能当字段名**：`Quote.version`、`AuditLog.entity` 被 `NOCODE_RESERVED_FIELD_NAME` 拦下（读投影会覆盖存储值）；改 `revision`/`entityName`。
- **租户范围与无主体执行者**：`record.organization == user.tenantId` 让生成的行为测试（无 subject 的角色）创建后读不回自己的行；钩子给无组织执行者写 `organization: ''`，范围写成 `… || record.organization == ""`，真实成员的行永远带组织，隔离不受影响（验收测试：Nile Build 的成员读不到 Al-Bina 的项目）。
- **循环分片记录要有实质差异**：170 条种子里循环出来的报价/采购单/发票只差编号被 `FIXTURE_PLAN_INVALID: repeats one record` 拒绝；每个 cycle 改数量/日期/加价/状态。
- **surface-kind 会硬拦 Timeline**：三条「进度/时间线」需求绑到 List/Dashboard 时 verify 直接 blocked（不像 Chart 只在 judge 里扣）；`type: 'TimelineView'` 取实体前两个日期列作起止，无需额外键。
