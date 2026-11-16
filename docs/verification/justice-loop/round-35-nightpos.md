# Round 35 · nightpos-pressure-plus · NightPOS（夜间娱乐场所多门店经营系统）— 7.6 / 10

盲跑 PRD（`temp/justice-run/blind/nightpos-pressure-plus__NightPOS_-.md`，46KB、13 章流程、67 条「必须/不得」），只用 `no-code/dajgo-nocode/nocode.mjs`；评分标准在 URL 出来之后才读。
运行根 `/home/ubuntu/lhs/jt-runs/nightpos`，产物在 `runs/j35-nightpos/`。

## 产品形状

17 个实体（Merchant/Invoice/Store/Employee/Employment/Table/Product/Referrer/Customer/Order/OrderLine/Correction/StockMovement/Transfer/BottleKeep/Attendance/Payroll）、26 个视图、5 个角色，落点按评测契约：`/platform/merchants`、`/merchant/overview`、`/region/overview`、`/store/dashboard`、`/pos/floor`（桌台看板）。zh-CN / JPY。
`business-rules.ts` 八组规则：开台（门店营业中、商户正常服务、桌台空闲、推荐人启用且属本店；保存税率/服务费率/推荐人费率快照，桌台占用）；点单（订单营业中、商品在售属本店、名称/单价快照、库存不足整批失败、销售流水）；更正（保留原明细、新增更正事实、恢复库存流水）；结账（支付合计/现金实收/找零校验，一次完成顾客累计与积分、推荐人佣金按快照费率、桌台释放，终态不可改）；取消（原因必填、库存恢复、桌台释放）与并桌（同店营业中、明细并入、客人数守恒）；移桌（目标空闲同店、状态互换）；桌台被占用不得停用/删除；库存余额 = 流水之和，调拨在途扣转出、验收入转入、数量不一致进差异处理、取消逆向；寄存扣库存/归还回库；勤怠（有效任职、无未关闭班次、跨店时间重叠阻止）；工资（归属销售额 × 提成，确认后锁定）；门店额度、账单确认后计费依据冻结。11 条 vitest 全过（含通用 CRUD 行为测试）。

## 阶段计时（`runs/j35-nightpos/timing.txt`）

| 阶段 | 用时 | 说明 |
|---|---|---|
| brief → derive → scaffold → fixtures --apply / --review --split（17 实体、46KB PRD） | 4m00s | 一次通过；derive 报 duplicate surfaces（两个总览、两个顾客页） |
| 审校入库 | 被挡三次：Table/Product 同名跨店（改成门店代码前缀）、Customer 两行同形、中途会话中断 | 见记忆 niro-three-payload-blocks |
| 首次全绿（verify/smoke/judge 100） | 07:52 → 07:54（第五轮，2m26s）| 含新字段 referrerRateSnapshot 与三条新规则 |
| 探针（三次，最后一次 1m56s） | 五角色落点、开台/重复开台拒绝/库存不足拒绝/点单扣库存/结账三段校验/顾客积分/调拨转出/账单确认支付/门店恢复/两视口 | |
| 有效工作时间 | ≈55 分钟（不含会话中断的空档） | |

## 四道门（最终）

verify ok（490 proved / 49 needs-ai）· smoke ok 10/12（2 条 skip：通知 spy、Store 删除）· judge --url 100（0 finding）· judge --business 75 disqualified（needsAi 49：跨店权限隔离/切换、拆桌、并发、套餐变更生效日、寄存跨店等）· product-tests 11/11。

## 评分（rubric `product-ui-score 1.2.0`，7 条 D1 等权）

D0 = 1.0。D1 = 6.3/7 = 0.90：两家门店独立 1.0、停业不能开台 1.0、商户暂停全店停新业务 1.0、重复结账幂等 0.85、拆并桌守恒 0.6（只有并桌）、调拨守恒与双方流水 0.85、黄金流程 1.0。
D2 0.81（无全局当前门店选择器，对话框式点单不是触屏 POS）· D3 0.925 · D4 0.968（14 条里 11 条 1.0）· D5 0.55（没有按门店的数据范围隔离与切换，6 条 0.3）· D6 0.79（寄存无门店校验）· D8 0.95 → Quality 0.841。
**Final = 0.90 × 0.841 = 0.757 → 7.6/10。** 天花板：D5 的门店级数据范围（subject 绑定 + 行级授权）和拆桌/触屏 POS 布局。

## 技能侧

没有代码改动（本题只有载荷/规则/种子）。学到的：`primaryFieldRepeats` 实体被引用时种子标识必须唯一（门店前缀）；生成的通用 CRUD 行为测试会新建没有流水的商品，库存拒绝要以「有账」为前提；`referrer` 在 `refuse()` 之后 TS 不收窄，用可选链。
