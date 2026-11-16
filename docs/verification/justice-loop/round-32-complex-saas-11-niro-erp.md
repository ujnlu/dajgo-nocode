# Round 32 · complex-saas-11 · Niro ERP（土耳其制造执行）— 6.8 / 10

盲跑 PRD（`temp/justice-run/blind/complex-saas-11__Niro_ERP.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；评分标准在 URL 出来之后才读。
运行根 `/home/ubuntu/lhs/jt-runs/niro11`，产物在 `runs/j31-niro-erp/`。

## 产品形状

14 个实体（Customer/Product/ProductVariant/WorkCenter/Recipe/RecipeGroup/RecipeOperation/GoodsReceipt/Lot/SalesOrder/WorkOrder/WorkOrderOperation/NestingReport/UnplannedPart）、19 个视图（含看板、图表、切割队列与开放操作两个查询视图）、tr-TR + `languages:['tr','en']`、6 个角色（viewer 为默认只读）。
`business-rules.ts` 六组规则：变体 SKU = 产品码+变体码（产品内唯一、跨产品可重复）与 hasStock；订单序列号重复 → 旗标；工单「Malzeme kontrolü」转换生成物料可用性报告，不足时按零件合并开子工单并退回草稿，只有「yeterli」才允许释放；释放把配方操作（含 phantom 模板扁平化）变成车间任务，切割中心的任务进入切割队列；操作开工前必须有可用 Lot，切割→弯曲→组装顺序、其余并行；嵌套报告「Kesildi」扣减板材、残料并入同尺寸残料批次或新建批次。9 条 vitest（SAVEPOINT）+ `nocode evidence` 绑定 4 条回执。

## 阶段计时（`runs/j31-niro-erp/timing.txt`）

| 阶段 | 用时 | 说明 |
|---|---|---|
| brief → derive | 被挡：`NOCODE_LANGUAGES_UNDECLARED` | 请求点名 en/tr，载荷必须写 `languages` |
| derive2 → scaffold → fixtures --apply / --review --split | 14s | 14 实体 |
| 审校脚本 + `--apply --reviewed` | 被挡：`primaryFieldRepeats` 的变体被 Lot/SalesOrder 引用，标识串歧义 | 改为 `sku` 派生标识（规则填充） |
| 第三轮：redomain + 全量重建 + 两次 split（先补计划留空 23 个可选关系）+ verify | 27s | 见记忆 incremental-fixture-replan-breaks-dependents |
| 首次四门全绿（verify4/smoke/judge-url 90/business 100） | 05:06:52，距 T0 22 分钟 | 含三次修正与手写规则/测试 |
| 第四轮（看板卡片字段收敛）全链 | 2m08s | judge --url 90 → 95 |
| 探针取证（两次，第一次栽在土耳其语按钮「Görüntüle」） | ~1m40s/次 | 六角色登录、物料检查→释放→切割队列、顺序拒绝、会计关单、切割残料入库、三视口 |
| T0 → 打分完成 | 28 分钟 | |

## 四道门（最终）

verify ok（55 proved / 0 needs-ai）· smoke ok 10/10（另 1 条通知 spy 报告行）· judge --url 95（唯一发现：客户页 4 行下半空白）· judge --business good 100 · product-tests 9/9。

## 评分（rubric `product-ui-score 1.2.0`，27 条 D1 等权）

D0 = 1.0。D1 = 20.75/27 = 0.769：15 条 1.0/0.85（关单与不可更改、开始/结束时间戳、变体唯一/跨产品、顺序推进、物料报告、子工单、切割队列、实际板材/残料、残料入库合并、Lot 前置、IsCutting、土耳其字符、黄金流程）；0.6 ×5（变体前库存检查、嵌套利用率/排布、趋势图、phantom 不绑库存、树形展示、卡片复制）；0.3 ×4（发货单按钮跳转、库存移动序列号警告、日/周/年筛选、一键清库）。
D2 0.925 · D3 0.75（SQLite 单机 0.3）· D4 1.0 · D5 0.8625（操作员看得到所有任务）· D6 0.8167（成品批次不回链原料）· D8 0.9 → Quality 0.879。
**Final = 0.769 × 0.879 = 0.676 → 6.8/10。** 天花板：27 条里 4 条是 nocode 结构上没有的东西（一键清库、按钮跳转、右键复制、仪表板时段切换），另 5 条是单产品界面口味（树形 BOM、排布图、趋势图）。

## 这次学到的（技能侧没有代码改动，只有记录）

- `nocode derive` 会因请求点名多语言而阻塞（`NOCODE_LANGUAGES_UNDECLARED`）：载荷写 `languages`。
- `primaryFieldRepeats` 的实体不能被别的实体引用（种子校验按标识串），要给它一个派生的唯一标识（`sku`）并让规则填充。
- 终态锁定要靠转换上的 `terminalType: 'completed' | 'terminated'`（closed-record 只认它）；「已交付不可更改」这种非终态的锁定要写规则。
- 六个角色读授权一致 → `contract-defects` 报 uniformRoleNavigation；「操作员只看自己的任务」需要 subject 绑定，本题没做。

## 没做 / 做不到

一键清空测试数据、发货单按钮跳转仪表板、右键复制库存卡片、仪表板日/周/年切换、操作员按工位过滤任务、i18n 英文切换（只声明了语言）。
