# Round 27 — 内部行政管理系统（internal-admin-system-headers，Mock 表头版）

盲跑：URL 产生前没读评价标准。产物 `/tmp/jt-fable-adminh/app`，URL `http://127.0.0.1:4322`
（`eval.admin@verdent.local` / `EvalOnly!2026`，落点 `/dashboard`）。与第 25 轮同一份散文加一份 CSV 表头清单；
载荷以第 25 轮为底按表头扩出：20 实体 / 7 状态机 / 单管理员 / 25 视图（费用明细按类目、健身房、雪糕品类、电脑标准价格、
设备采购批次、办公资产（GalleryView）、礼品库存/领取、领取心愿看板、月度统计补齐各项人均与 4500 控制线）。

## 打点

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief / delivery | 1s / 0s | pack hr-core 19% → derive |
| 载荷扩写（脚本从第 25 轮载荷生成）| ~1m30s | |
| derive / scaffold | 1s / 13s | 能力自动开 import.ocr + import.xlsx |
| redomain ×1 | 12s | 费用备注列投影 + 重生成领域测试 |
| fixtures apply / review / apply --reviewed | 1s 级 | 审校脚本扩到 20 个实体 |
| verify ×2 | 22s / 19s | 第一次红在 product-tests（见下），第二次绿 |
| **brief → URL** | **11m13s** | 命令 1m10s，其余是模型往返（含一次生成器修复）|
| smoke / judge --url / evidence / judge --business | 64s / 131s / 1s / 10s | ok 10/10 / 100 / 4 条绑定 / 90 good → 补三列种子后 **100 good** |

## 四门

verify ok · smoke ok 10/10（2 skip：月份格式哨兵、通知观察）· **judge --url 100 / mean 100** · **judge --business 100 good**（40/40 proved）。

## 自评（rubric 与第 25 轮同形，多一条 D6.10「按附件表头生成字段与 mock 数据」）

D1 ≈ 0.91（同第 25 轮；D1.4/1.5/1.6 由导入对话框承接：accept 含 png/jpeg/webp、xlsx/xls、csv，`data-import-capabilities="xlsx,ocr"`）·
D2 0.925 · D3 0.925 · D4 0.95 · D5 0.97 · D6 ≈ 0.86（D6.10 1.0：每张表头都有对应实体与列）· D8 0.8 → Quality ≈ 0.90 ·
D0 1.0 → **Final ≈ 0.82**。首页「在职人数」瓦片按月份口径读到 0（员工按入职月过滤），是共享仪表盘的月份口径，没为本题改。

## 抓到并修在 skill 里的

* **生成的领域测试给带格式的标识列加后缀**：`probeRelated` 造「月度在职人数」时写 `"2025-09" + probeSuffix()` → `2025-09-pmf3k0`，
  服务端按 `^\d{4}-\d{2}$` 拒，`keeps Budget.actualSpend equal to the Expense rows it sums` 红，product-tests 门整份 blocked。
  生成器在 `assets/manus-web-dev/scripts/compile-database-provider.mjs`（不在 new-sKills 也不在 nocode）：列声明 `validation.pattern`、
  样本含数字且抬 1/2/3 后仍匹配时改发 `probePatternVariant(sample, pattern)`（运行时按计数抬最后一段数字、保宽度、回验正则）；
  否则仍走后缀。`bumpLastDigitRun` 导出，新测试；forge 1349/1350（余一条基线红）。

## 没修、记在这里的

* 首页瓦片的月份口径让「在职人数」在当月读 0；第 25 轮已记。
* 费用页顶部摘要条仍是「数量 · 合计」。
