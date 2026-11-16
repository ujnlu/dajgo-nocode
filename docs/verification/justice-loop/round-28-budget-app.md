# Round 28 · frappe-light-c-only-02 Budget App 个人预算应用（en-US，单人）

盲测协议：URL 生成前只读 PRD 块；rubric 在 URL_READY 后切出。工作区 `wt-justice-lr01`，产物根 `/tmp/jt-budget/app`，手写件镜像 `~/lhs/jt-artifacts/budget/`。

## 1. 计时

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief + delivery 决策 | 1 min | |
| 手写 payload（8 实体/16 视图/4 动作/5 工作流，含 CalendarView 与 ChartView） | ~2 min | derive **一次通过** |
| scaffold + fixtures 审校（6 分片） | ~1 min | 一次通过 |
| 钩子 + 验收测试 + verify + preview | ~2 min | 验收 7 条一次全绿 |
| **brief→URL_READY** | **6m26s**（09:38:45→09:45:11） | 本轮最快 |

URL 后两轮：评测账号落 `/` 而非仪表盘（默认角色即地板）→ 加 `visitor` 地板；提醒分片扩容后标识重复。

## 2. 盲测与自评（rubric D1 9 条等权 0.111；D6 3 条）

| rubric | 实测 | 自评 |
|---|---|---|
| D1.1 到期日升序，Evry 2nd.Wed 最前，增删改后立即重排 | `sortKey` 在 create/update 里重算（`0\|` 前缀给 Evry 2nd.Wed，无到期日排 `9999-12-31`）；探针新增一条 Evry 2nd.Wed 账单后即排第一 | 1.0 |
| D1.2 提醒页新增提醒账单真的保存并出现在列表 | 独立表单 + `isReminder` 查询页；验收 + 探针 | 1.0 |
| D1.3 每条账单前有复选框，勾选后显示绿色真实时间戳 | 勾选 → 时间戳 + 状态推到 Paid，行级着色（`colorField: status`）把整行画绿 | 0.85 |
| D1.4 进入新月份自动清除勾选与时间戳，账单保留 | 「Reset all tick boxes」命令清空全部勾选并把 Paid 退回 Planned，记下重置日期；**不是**日历自动触发 | 0.6 |
| D1.5 日历格子可显示最多 6 条账单 | 出厂 CalendarView 的格子高度；未改渲染器 | 0.5 |
| D1.6 第 1 日与第 16 日全量显示 | 同上，格子等高 | 0.4 |
| D1.7 提醒页按 1–31 到期顺序 | 同一 `sortKey` 排序 | 1.0 |
| D1.8 新增提醒账单无需重载即插入正确位置 | `sortKey` 在 create 时算好，列表即时重排（探针实测） | 1.0 |
| D1.9 可启动 | HANDOVER + 1 账号，落 `/dashboard` | 1.0 |

D1 ≈ 7.35/9 = **0.82**。D6：D6.1 周频与月日账单同列表稳定排序 1.0；D6.2 SMTP 集成就绪度（真实 smtp 集成 + 测试命令写 Alert 并盖测试时间，不是固定成功提示）0.85；D6.3 按月重置且账单保留 0.9 → D6 ≈ 0.92。D2 ≈ 0.9；D3 ≈ 0.95（9 条验收）；D4 ≈ 0.95；D5 ≈ 0.9；D8 ≈ 0.95。Quality ≈ 0.92；D0 = 1.0。**Final ≈ 0.75**。

内部判据：smoke 5/5；`judge --business` 75/disqualified —— 70 条里 66 条 proved（验收绑 5 条），剩 4 条散文（UI 一致性 ×2、外部依赖清单、日历一屏布局）；`judge --url` 四视口 **100/100** 零 finding。

## 3. 发现

- **`afterAction` 钩子不存在**：`reset-ticks`／`test-smtp` 这类「点一下、扫一遍别的行」的命令，副作用只能挂在工作流那一步触发的 `afterUpdate`／`afterCreate` 上——工作流的 `update_record` 只能改被点的那一行。
- **toc 单角色产品也要地板角色**：`defaultRole: owner` 时评测账号落 `/`（消费站首页，图表 0 张），加 `visitor` 并给每张表 `read:true, scope:'own'`（访客没有记录，看不到任何行）后落 `/dashboard`；这条已在 round-24 记过，这次是第二次踩。
- **私人实体不预置，演示数据靠脚本**：Account 与 Transaction 被判 `empty-state`，日历与仪表盘会空；`seed-demo.ts` 经仓库与业务规则写入 5 个账户 + 12 笔交易，超支标记与提醒随之产生（Groceries 1242.25/800 → Overspent + 1 条提醒）。
- **勾选与状态要一起动**：请求要「勾选后以亮绿色显示时间戳」，渲染器没有单元格着色，但有行级 `colorField`；把勾选映射到 `paid` 状态即得到绿色行。
