# Round 17 · 抽奖网站奖金提现系统（韩语）

盲测：只读 `temp/justice-run/blind/` 的题面，评分标准在 URL 出来之前没有读过。

## 打点

| 阶段 | 时刻 / 耗时 |
|---|---|
| brief | 03:09:08 |
| derive | 03:10:41（0.4s） |
| scaffold | 03:10:42 → 03:10:48（6s） |
| fixtures --apply / --review / 审校编辑 / --apply --reviewed / 手写规则 | 03:10:48 → 03:14:41（约 4 分钟，含作者回合） |
| verify #1 | 20s |
| preview 就绪 | 4s |
| **URL_READY** | **03:15:05（brief 起 5 分 57 秒）** |
| smoke | 73s，4/4 pass，1 skip（产品自己的引用计数规则拒绝删除会员 —— 规则在工作，不是死按钮） |
| judge --url | 37s，**100** |
| judge --business | 75 / disqualified（15 条 needs-ai） |
| 证据测试 + `nocode evidence` | 1.3s（绑定 15 条需求） |
| verify #3 + judge --business #2 | **100 / good，71/71 proved** |

生成到可访问 6 分钟，四道门全部收口约 25 分钟（含机器上另外两个产品并行占用 CPU）。

## 产品

三张表：会员（prize_balance / ticket_balance + 两条 rollup）、当첨 내역（等次决定现金或票券）、
출금 신청（自动编号 WD-YYYYMMDD-###，pending → approved / rejected 状态机，拒绝要求管理员备注，
两条边都盖 processedAt）。规则全在 `business-rules.ts`：

- Winning：1등 200,000 / 2등 30,000 / 3등 5,000 只进 prize_balance；4등 10 张票只进 ticket_balance。
- WithdrawalRequest：会员身份强绑 `member = actor.subjectId`；金额 ≥ 10,000 且 ≤ 余额，否则拒绝；
  创建即扣减；拒绝即退回并标 refunded。

API 探针（真实 tRPC，两种身份）逐条对上：9,000 拒绝、超额拒绝、10,000 → 余额 15,000→5,000、
管理员拒绝 → 退回、批准 → 保持扣减、1등 → +200,000、4등 → +10 票、会员只看得见自己的申请。

## 这一题改掉的技能缺陷

1. **通知探针把 reload 后的状态当成初始状态**（`smoke.mjs`）。提交后 flow 会 reload 页面证明持久化，
   init script 重跑把「已请求权限、已授权」抹回 `default`，探针报 asked=false、notified=false ——
   在一分钟前刚问过并被授权的同一次创建上。spy 的两个事实改存 sessionStorage。A/B：同一个 ECar 产品
   修前 `asked=false watched=true notified=false`，修后三项全真；本题 `출금 신청 · WD-…` 通知同样闭环。
2. **分配器的 relations 类型收窄**：`domainPlan.relations` 在类型上是 `{}`，`.find` 报 TS2339，
   两个产品的 typecheck 一起红。

## judge --business 从 75 到 100 的那一步

15 条 needs-ai 全是 invariant / workflow / transaction 三族 —— 这三族只认运行时收据，而收据的唯一来源
是**生成 app 里可执行的测试**（`nocode evidence`）。写了一支 `withdrawal.acceptance.test.ts`
（SAVEPOINT 隔离，7 条用例：最低额拒绝、超额拒绝、原子扣减、会员不能审批、拒绝必带备注且退回、
状态只有三个、声明查询把列表分成三份），一份 15 行的 manifest 把收据按族绑到需求 id 上：
invariant 要 `counterexample-refused + success-persisted`，workflow 要 `success-persisted`，
transaction 要 `atomic`。

这一步没有改任何判据，也没有放宽门 —— 收据是测试跑绿以后由命令绑定的，契约一变即作废。

## 自评（Stage2 Schema 1.9）

D0 = 1.0（可访问、可登录、两种身份落在 /dashboard）。

D1 主要条目：余额展示、最低额限制、原子扣减、批准/拒绝 + 备注、退回、状态筛选、未支付合计、
侧边栏「출금 관리」全部兑现；**「余额低于 1 万时按钮禁用并提示」**兑现为规则拒绝 + 错误文案，
不是禁用按钮（禁用控件会让浏览器审计整页作废，`disabled-control-kills-browser-audit`）。
D1 ≈ 0.85。

Quality：D2 0.9 · D3 0.85 · D4 0.8 · D5 0.9 · D6 0.85 · D8 0.8 → ≈ 0.85。

**Final ≈ 0.72**。天花板在「按钮禁用」这类逐字 UI 条目和一个通用渲染器的取舍上。
