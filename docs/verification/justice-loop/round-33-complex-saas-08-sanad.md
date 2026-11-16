# Round 33 · complex-saas-08 · SanadPlatform（沙特农业 ERP，阿拉伯语 RTL）— 5.3 / 10

盲跑 PRD（`temp/justice-run/blind/complex-saas-08__SanadPlatform_-ERP-.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；评分标准在 URL 出来之后才读。
运行根 `/home/ubuntu/lhs/jt-runs/sanad08`，产物在 `runs/j33-sanad/`。

## 产品形状

PRD 列了 50 多张表（拍卖引擎、任务责任链、会计、集市、通知、农业智能、农场布局编辑器、市场策略……）。nocode 取了 16 个实体、24 个视图、`ar-SA` + `languages:['ar']`、6 个角色（buyer 为默认只读）：
Farm/FarmMember/Task（DORMANT→ACTIVE→OVERDUE→AWAITING_CONFIRMATION→CRITICAL_CONFIRMATION→COMPLETED/CANCELLED）/Category/Market/MarketPolicy/Broker/Auction/AuctionLot/Bid/Account/JournalEntry/JournalLine/BazaarListing/Notification/GreenhousePlan。
`business-rules.ts` 六组规则：佣金四级回退（سوق+فئة ← سوق ← فئة ← عام）与延期支付受市场政策约束；出价只在开放拍卖上且必须高于当前最高；关闭拍卖按最高价落锤、结算算佣金 + 15% VAT 并自动生成平衡分录（现金 / 农民应付 / 佣金收入 / VAT）并刷新科目余额、发通知；分录反转生成镜像；任务证据必填、升级加级并通知、`scheduledJobs` 每日 06:00（Asia/Riyadh）把过期任务自动置 OVERDUE；饱和度 = 进行中计划产量 × 置信度 ÷ 品种需求目标，附建议文案。7 条 vitest + `nocode evidence` 绑 5 条回执。

## 阶段计时（`runs/j33-sanad/timing.txt`）

| 阶段 | 用时 | 说明 |
|---|---|---|
| brief → derive → scaffold → fixtures --apply / --review --split（16 实体） | 3m28s（含 brief 首跑） | 一次通过 |
| 审校脚本（先 `--patch-plan` 留空 23 个可选关系，再 split，再审校）+ `--apply --reviewed` | 被挡两次：AuctionLot 缺「غير مباع」状态；Task.evidence 空值被 fixtures 门判成硬失败 | 见记忆 media-field-must-be-filled-on-every-seed |
| 首次四门（verify/smoke/judge 90/business）| 05:36:44，距 T0 15 分钟 | |
| 修日历今日数字对比度（模板级）后重跑全链 | 2m48s | judge --url 90 → 97 |
| 探针（两次，第一次栽在对话框里的关系选择器） | ~1m50s/次 | 六角色登录、买家出价（拒绝/接受）、دلّال 关闭落锤、财务查账、工人交证据/农民升级与确认、通知、饱和度、延期支付拒绝、两视口 |
| T0 → 打分完成 | 22 分钟 | |

## 四道门（最终）

verify ok（37 proved / 6 needs-ai：农场布局编辑器 ×2、铃铛/偏好/声音、事务一致性 ×2、农民能力总句）· smoke ok 9/11（2 条 skip）· judge --url 97（唯一发现：دلّالون 页 2 行留白）· judge --business 75 disqualified（needsAi 6）· product-tests 7/7。

## 评分（rubric `product-ui-score 1.2.0`，19 条 D1 等权）

D0 = 1.0。D1 = 12.15/19 = 0.639：1.0 ×5（创建拍卖/拍品、证据上传→待确认、管理员配市场与策略、黄金流程）；0.85 ×6（逾期升级与通知、自动分录/反转、集市广告、买家视图、品类佣金、任务筛选）；0.6 ×5（轮次/分配/损坏只有字段、关闭≠结算且按钮文案不同、责任链只有两级、通知无铃铛、分析无模拟器）；0.3 ×3（无自助注册、无喷灌/护理日历、触发器只有字段）；0 ×2（农场布局编辑器、品种审核）。
D2 0.775 · D3 0.9 · D4 0.825（不压缩图片）· D5 0.8（无农场级隔离）· D6 0.78 · D8 0.92 → Quality 0.829。
**Final = 0.639 × 0.829 = 0.53 → 5.3/10。** 天花板：19 条里 2 条是画布编辑器/审核工作流，另 6 条是拍卖现场引擎、铃铛组件、触发器引擎这类需要专门前端的东西。

## 技能侧改动（通用）

- `temporal-calendar.css`：今日格日期数字从 `var(--primary)`（浅底 4.48:1）改为前景色加粗，AA 过线；源码断言进 `calendar-amount-declared-type.test.mjs`。

## 学到的

- fixtures 门把 image 列的空值判成硬失败，业务上「尚未交付的证据」也必须给图；删过键的分片合并进计划后，后续 split 不再带那列，审校脚本要显式写回。
- 只有 `transitions` 没有 `update` 的角色在列表里看不到状态按钮（finance 看不到「تسوية」，dalal/admin 能）；给需要按按钮的角色 `update: true`。
- `scheduledJobs` 是声明式的（dailyAt/timezone/where[dateBeforeToday|notIn]/set），逾期自动升级不用写代码。
