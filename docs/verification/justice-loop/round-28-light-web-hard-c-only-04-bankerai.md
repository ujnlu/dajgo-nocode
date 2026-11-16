# 第 28 轮 · light-web-hard-c-only-04 BankerAi 金融计算器

- 盲跑：只读 PRD（第 4–5 个 `====` 之间），URL 就绪后才读标准
- 选题理由：未跑过、未被占用；土耳其语银行报价工具（多类型计算、当前/手动费率二选一、动态费用项、自定义标志、PDF 报价导出、行业新闻），手写页面通道第四次实测
- 运行输入：`runs/j28-bankerai/{prd.md,decision.json,payload.mjs,payload.json,plan.mjs,dashboard.tsx}`

## 生成打点（brief 08:20 → preview 08:31，约 11 min，含 4 轮 verify 修复）

| 阶段 | 说明 |
|---|---|
| brief / delivery | 包 `tob/operations-backoffice` 只盖部分 → derive |
| 载荷作者轮 | tr-TR / TRY；3 实体（Güncel oran / Haber / Teklif）；`dashboard` 作计算器页、`news` 画廊、`quotes`/`rates` 列表；`support.notice` 放设计者署名；暗色绿 visualSystem |
| derive ×2 | #1 被 `NOCODE_COMPUTED_AMOUNT_MISSING` 拒：请求说「系统根据输入参数和费用项计算」，而三个实体没有一列是算出来的 → `totalPayment` 声明成 `formula: 'monthlyPayment * termMonths + feeTotal'`（月供是等额本息，含幂运算，formula 表达不了，留给页面算） |
| 手写计算器页 | 5 种计算类型；当前费率（从 Rate 记录按类型过滤）/ 手动费率单选互斥；费用项可增删改；等额本息月供 `P·i·(1+i)ⁿ/((1+i)ⁿ−1)`；自定义标志上传并显示在报价区；一键生成 PDF（无依赖、手工构造）并落库为 Teklif 记录；署名两处 |
| verify ×4 | ① fixtures：Teklif 的 `logo` 全空 → 种子加占位标志；② fixtures：5 条共用 1 张图 → 每条不同的 SVG 标志；③ **data URL 缺 `name`+`sha256`，PDF 与 logo 写不进库**（已知约束，见 memory）→ 用 `crypto.subtle` 算摘要拼三段式；④ typecheck：`digest` 的 BufferSource 类型 → `bytes.slice().buffer as ArrayBuffer` |

## 技能修复

本轮无技能代码改动。三条已有 memory 直接命中并省下排查：可存 data URL 三段式、`--stdin` 要接管道、手写页四道门。

## 门链

| 门 | 结果 |
|---|---|
| verify | ok（第 6 次） |
| smoke | ok · 10 项 · 5 of 13 flows |
| judge --business | **100 / good** · proved 40 · needs-ai 0 |
| judge --url | **100**（四视口；390 无溢出） |
| 计算器实测 | 住房 250 万 / 120 期 / 当前费率 2.19% → 月供 **59 144,47 TL**，与等额本息公式逐位吻合；切手动费率 1.50% → 月供 45 046,30 TL 即时更新；加第二个费用项 → 费用合计 12 500 → 20 000、总额同步；上传 PNG 标志 → 报价区显示；「PDF teklif oluştur」→ 生成 `%PDF-1.4…%%EOF`、含客户名/月供/署名，落库为 TKF-10006 并可下载；报价单列表 6 行、新闻 6 条 |

## 评分（按 Stage2 Schema 1.9 / product-ui-score 1.2.0，浏览器实测）

**D1 ≈ 0.92**：新闻列表 1 · 五种计算类型 1 · 参数输入 1 · 当前/手动费率互斥 1 · 动态费用项 1 · 计算结果 1 · PDF 导出 1 · 自定义标志 0.9（上传即用，不持久到下一次会话）· 署名 1 · 可启动 1；扣分在「当前费率来源」只有预置静态数据（请求允许）与标志的持久化。

**质量分 ≈ 0.83**：D2 0.85 · D3 0.80 · D4 0.85 · D5 1.0 · D6 0.85（金融计算正确性实测吻合；PDF 报价单内容完整）· D8 0.78

**D0 = 1.0**。**Final ≈ 0.92 × 0.83 ≈ 0.76**

## 积压

- **自定义标志的持久化**：现在只在本次会话内有效（保存进 Teklif 记录，但下次打开计算器不会自动带回）；需要一个「产品级设置」实体或 localStorage。
- **等额本息不可声明**：`formula` 只有四则运算，月供这类金融公式必须落在手写页或 business-rules；可考虑给 formula 加 `pow`。
