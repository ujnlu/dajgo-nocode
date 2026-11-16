# Round 25 — 内部行政管理系统（internal-admin-system-base，初始文案版）

盲跑：URL 产生前没读评价标准。产物 `/tmp/jt-fable-admin/app`，URL `http://127.0.0.1:4312`
（`eval.admin@verdent.local` / `EvalOnly!2026`，落点 `/dashboard`），交付说明 `HANDOVER.md` 由 `nocode handover` 生成。
用的是 `justice-fable3` 里的 nocode。请求是 973 字的纯散文（没有对象节），`prd-payload --draft` 拒绝，载荷全部手写：
12 实体 / 6 状态机 / 单管理员角色 / 17 视图 / 1 报表 / 2 提醒 / 2 命令。

## 打点（同机 6 个同伴会话并行）

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief / delivery | 1s / 0s | pack 21% → derive 路径 |
| 载荷手写 | ~2m30s | 全是模型时间 |
| derive / scaffold | 1s / 14s | |
| redomain ×3 | 17s / 12s / 13s | 去掉付款审批的部门关系（配对无解）、补报表与 rollup、团建计入预算 |
| fixtures apply / review / apply --reviewed | 1s 级 | 审校是确定性脚本（12 个分片） |
| verify ×4 | 21s / 27s / 21s / 20s | 第一次红在 inert（见下），第三次红在我自己的验收测试 |
| preview | 4s | |
| **brief → URL** | **9m23s** | 命令 1m10s，其余是模型往返 |
| smoke / judge --url / evidence / judge --business | 65s / 93s / 1s / 38s | 首轮即 ok / 100 / 3 条绑定 / 97 good |
| 第二圈（团建计入预算、差异对比页去掉过滤、停用拒绝、重跑四门）| ~8m | |

## 四门与自评

| 门 | 结果 |
|---|---|
| verify | ok |
| smoke | ok 9/9（1 skip：月份格式列的哨兵值被产品自己的规则拒绝，不是死按钮）|
| judge --url（4 视口）| **100 / mean 100**，零扣分，对比度 belowAA 0，200% 缩放零溢出 |
| judge --business | **97 good**（needs-ai 0/20；minor：两列种子全空）|

按冻结 rubric 逐条自评（真浏览器探针 `score-probe.mjs` + 运行时验收测试 `acceptance.admin.test.ts` 6/6）：

* D1 17 条等权：首页总花费+在职人数 0.85；人均趋势/占比 0.6（月度表有人均，图表按金额不按人均）；改在职人数后人均重算 1.0（测试）；
  图片/CSV/Excel 批量录入 0.85/1.0/0.85（导入对话框 `accept` 含 png/jpeg/webp、xlsx/xls、csv，`data-import-capabilities="xlsx,ocr"`，
  映射与复核表齐全；图片 OCR 没实测上传）；库存存量/剩余 1.0；员工数/派出/剩余 0.85；员工名下资产 0.85；设备状态刷新一致 1.0（测试）；
  预算人数×人均 1.0；团建按人数计入预算 1.0（规则镜像成一笔团建费用，测试）；历史数据 0.85；独立差异对比页 0.85；
  合同固定路径不能跳节点 1.0（状态机+规则+测试）；审批后列表/看板一致 1.0；交付说明与黄金流程 1.0 → **D1 ≈ 0.91**
* D2 0.925 · D3 0.925 · D4 0.95（每条记录有「流程历史」含操作人与时间）· D5 0.97（匿名访问被送去 sign-in、单角色）·
  D6 ≈ 0.85（飞书待办/到期提醒声明为 `feishu_todo` 集成+`reminders`，无凭证时走 mock 适配器：是「可接入能力」不是已接入；
  费用页顶部没有人数）· D8 0.80 → Quality ≈ 0.90
* D0：没找到 blocker/major → 1.0
* **Final ≈ 0.82**（D0 取 0.95 则 0.78）。天花板在费用页顶部人数、按人均画的趋势图、飞书真接入。

## 抓到并修在 skill 里的（`justice-fable3`）

1. **日历年模式月卡按钮让 inert 门假红**（我上一轮合并的回归）：`className={cn(..., rows.length>0?...)}` 里的 `>` 让扫描器提前收口标签、
   看不到后面的 `onClick`，**每一个带日历的产品** verify 都会红在 inert。改写属性表达式并把 onClick 前置；新增
   `tests/structures-have-no-inert-controls.test.mjs`：对 template-fragment/structures 全量跑同一把扫描器，改结构件时本地就知道。
2. **unique 去重后处理把文本列的重复报成 unresolved，挡住 `--apply`**（上一轮的修复过宽）：`MonthlyHeadcount.month` 是按格式采样的文本列，
   12 行里有重复，审校还没跑就被拦。现在只有含关系列的元组归这一步管；文本列留给生成器和审校。新测试。

## 没修、记在这里的

* 费用与成本页顶部的摘要条选了「数量 · 合计」而不是「金额 · 合计」+ 人数（CollectionSummary 选列规则），rubric D6.1 直接问这个。
* 首页没有「人均月花费趋势」（TrendCard 按金额），各项占比图按金额不按人均。
* 团建费用镜像成费用记录是 afterCreate 单向：改团建活动金额不回写那笔费用。
* `NOCODE_DECLARATION_STRUCTURAL_GAP` 还剩 5 处 formula 提示（日期差），本题没有这种量。
