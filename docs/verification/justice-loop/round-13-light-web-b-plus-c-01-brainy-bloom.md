# Round 13e — light-web-b-plus-c-01 Brainy Bloom Club 试听课预订

- 状态：**已完成一轮**（盲测生成 → 浏览器实操评分 → 两处技能修复 → 从已提交的输入重建复核），2026-09-06；车道 `justice-r15`
- 运行根：`/tmp/r15-bloom`（同伴的测试清理曾把整个 `/tmp/r15-*` 扫掉，本轮起 **载荷 / 审校脚本 / 业务规则 / 交付决策都进仓库**：`docs/verification/justice-loop/inputs/light-web-b-plus-c-01-bloom/`，48 秒即可重建）
- 协议：同 round-13；`prd-payload --draft` 只读出 4 个占位实体，载荷手写；旅程门以 `--allow-flattened-journey` 放行（一张表单 + 状态机就是这条旅程的诚实形态）
- 选题理由：B+C 里最典型的形状 —— 公众不登录填一张表单，管理员登录看名单；正是此前三题都撞上的「地板角色被送去登录页」缺口

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery / draft | 00:42:21 → 00:42:23 | pack `tob/saas-dashboard` 16%，走 derive |
| 载荷作者轮（4 实体 / 3 生命周期 / 2 角色 / 9 视图 / 3 查询 / 1 工作流） | → 00:45:00 | 2.5 min |
| derive ×3（落点协议、旅程门、`readFields` 必须含标识列） | → 00:47:31 | 每次 1s |
| scaffold / fixtures / 审校 4 分片 / apply | → 00:51:52 | 审校校验挡回两次（日期拼错、12 条设置行只差名字） |
| business-rules.ts（月度上限 + 时段约束） | 与审校并行 | 手写 ~90 行 |
| verify → preview → **URL_READY** | **00:54:03（brief 后 11m42s）** | verify 124s（机器负载） |
| 修两处技能 → `/tmp` 被清 → 从 inputs 重建 → URL | 02:28:40 → 02:29:28 | **48s** |
| smoke / judge --business / judge --url | 37s / 4s / 34s | 首次 blocked（假阳性，修复 12 后 **ok 4/4**）/ 75 disqualified（15 needs-ai）/ **97** |

## 评分（自评，浏览器实操，全部有 readback）

黄金流程六步全部在真浏览器走通，且**第一步是陌生人不登录完成的**：打开 `/dashboard`、`/book` 直接进入（导航只有 Dashboard / Book Free Trial / Available time slots / Join Waitlist）；表单含 Child's name、Child's age、Parent email、Course（Scratch/HTML/Python）、Preferred time slot（六个周五/周六 09:00–17:00 内的时段）、Notes；第 10 单提交 → 「created」，管理员端瓦片「Bookings this month 10」；第 11 单 → 服务端 409 `Fully Booked — Join Waitlist`，表单内红字同文案；`/join-waitlist` 提交后管理员候补名单 6→7；`eval.role1@example.test`（家长）与 `eval.admin@example.test` 登录均落 `/dashboard`；管理员 `This month's bookings` 13 行，「Mark as completed」→ 刷新后 Completed。

| 维度 | 分 | 主要扣分 |
|---|---:|---|
| D0 | 0.9025 | 2 minor：满员时表单仍先显示、提交后才出现 Fully Booked 文案；仪表板只有「本月预订 10」没有「剩余名额 0」 |
| D1 | **0.90** | 17 条等权：0.6 —— 满员前置提示（D1.11）、剩余名额数（D1.14）；0.85 —— 五条空值/格式拒绝只实测了邮箱格式与月度上限，其余靠 required/number/pattern 控件 |
| D2 | 0.79 | 主色 #2E3A8C ✓，辅助绿 #27AE60 / 橙 #F39C12 未用；judge --url 97（手机端字号层级 minor） |
| D3 | 0.925 | |
| D4 | 0.90 | 409 以表单内错误呈现，不冒充成功 |
| D5 | 0.90 | 服务端邮箱正则与年龄范围拒绝 ✓；两账号落点 ✓ |
| D6 | 0.70 | 上限/满员/候补/时段规则 ✓（`business-rules.ts`，含每月自然重置）；确认邮件、管理员通知、Google 表格三条都只到 outbox/webhook 队列，不可证送达 |
| D8 | ≈0.85 | |
| Quality | 0.834 | |
| **Final** | **≈0.68** | 剩余三条是外部投递（邮件 ×2、表格）与两条 UI 前置提示 |

## 本轮修的技能缺陷（可泛化）

10. **作者声明的 `evalAccess.scope: "elevated"` 被编译器改写成 `all`**（`assets/manus-web-dev/scripts/domain-plan.mjs`）：门挡多宽由「有没有公众读者」推导，而 `hasPublicReader` 对 `tob` 一律答否 —— 一个带公开表单的后台，陌生人打开 `/book` 看到的是登录页。LJS 机构页、健身落地页、Leripe 公开页都是这样丢的。现在作者声明在**地板长得像公众**（不全权、不删不改）时生效，仍开不了通向管理员的门；forge 三个门测试 21/21、nocode 两个 18/18。
11. **新建表单按读投影裁字段**（`entity-view-adapters.tsx` `CreateFormView`）：家长角色 `readFields` 去掉了别人家的年龄与邮箱，公开预约表单跟着丢了这两个必填列，提交必 400。改为可创建时字段全集来自声明（与 `record-form-dialog.tsx` 同一条规则）。
12. **smoke 把有账号的地板角色当被门挡的角色**（`smoke.mjs` `gatedRolesOfPlan`）：协议表给家长印了账号，elevated 门下 smoke 判陌生人「拿到被门挡的 parent」→ blocked。地板角色永远不在门后面。

## 未修积压

1. 满员的**前置**判断：表单页需要一个「本月已满」查询把表单换成提示；`queries` 里没有「当前月」字面量，规则只能在提交时拒绝。
2. 仪表板「剩余名额 = 上限 − 本月计数」：metric 只有 count/sum/average，无减法；需要一个 `formula` 型 metric。
3. 三条外部投递（smtp ×2、webhook）只有 outbox 记录；「审计日志 / outbox 可读」仍是跨题最高 ROI 的能力（见 round-13 积压 1）。
4. 辅助色（第二、第三品牌色）在 `visualSystem` 里没有槽位。
