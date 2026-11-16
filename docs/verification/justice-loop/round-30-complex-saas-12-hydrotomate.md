# Round 30 · complex-saas-12 · HydroTomate 农业管理SaaS — 8.5 / 10

盲跑 PRD（`temp/justice-run/blind/complex-saas-12__HydroTomate_-SaaS.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；评分标准在 URL 出来之后才读。
运行根 `/home/ubuntu/lhs/jt-runs/hydro12`，产物在本目录 `runs/j30-hydrotomate/`（载荷、decision、审校脚本、business-rules、验收测试、探针与取证 JSON、计时）。

## 产品形状

16→17 个实体（Estufa/Plantio/AplicacaoCalda/Colheita/Produto/MovimentoEstoque/Cliente/Loja/Pedido/NotaVenda/ItemNotaVenda/NotaCompra/ParcelaCompra/LancamentoCaixa/ImportacaoExtrato/ImportacaoNfe/ImpostoMensal）、21 个视图、pt-BR/BRL、单角色 `gestor`。
契约说不出来的 7 组规则写在 `business-rules.ts`：客户付款规则→到期日（半月/45 天调 10 或 25/次月 10 日，周末顺延）；门店 5%/15% 折扣与 2% 月息提前付款折扣（付款即入现金流）；NF-e XML 解析（nNF/chNFe/dhEmi/vNF/xNome/xPed）+ chNFe 去重 + 自动生成发票行并按订单号挂到 Pedido；采购 XML→应付+分期，付清最后一期自动结清；库存=进出库之和、零库存/超量出库拒绝、低库存标记；按公司/竞争月重算 Simples 4% 或 PIS/COFINS/IRPJ/CSLL（取消发票排除，到期日调工作日、季度末次月最后工作日）；OFX/CSV 对账单→现金流明细。
11 条 vitest 真跑仓储（SAVEPOINT 包裹），`nocode evidence --manifest` 绑定 2 条回执。

## 阶段计时（`runs/j30-hydrotomate/timing.txt`）

| 阶段 | 用时 | 说明 |
|---|---|---|
| brief → delivery → derive → scaffold（16 实体） | 14s | 首轮；derive 提示 3 条手写关系、3 个孤立实体、无 actions |
| redomain（关系改成 relation）+ fixtures --apply / --review --split | ~1s | 增量 |
| 审校脚本 + `--apply --reviewed` + verify | 3 次被挡（review-carrier / Loja 两行同形 / 旧测试） | 计划文件不能手改，只能改分片；见下 |
| 首次四门全绿（verify3 → smoke ∥ judge --url） | 04:15:09，距 brief 17.5 分钟 | 含手写规则与审校脚本的时间 |
| 第二轮 redomain（排序查询、Calda 产品过滤、XML 优先）→ 全门 | 2m22s | 全自动链 |
| 第三轮 redomain（ImportacaoNfe、采购 XML、税收分表）→ 全门 | 增量重规划炸掉，全量重建后 2m16s | 见记忆 incremental-fixture-replan-breaks-dependents |
| 探针取证（3 次，每次 ~1m40s） | — | 登录/各页/付款/分期/XML 批量导入与去重/CSV 导入/三视口 |
| 从 T0 到打分完成 | 48 分钟 | 三轮迭代含在内；交付产品的最终链 2m16s |

## 四道门（最终）

verify ok（28 proved / 1 needs-ai：「温室按钮布局，显示活跃种植，过滤产品类型」这句散文没有契约映射）· smoke ok 10/10 · judge --url 100（0 finding，21 视图 × 4 视口，对比度 AA 全过，200% 缩放无横向滚动）· judge --business 72 disqualified（只因那 1 条 needs-ai）· product-tests 11/11。

## 评分（rubric `product-ui-score 1.2.0`，Final = D1 × (0.20·D2 + 0.15·D3 + 0.18·D4 + 0.12·D5 + 0.20·D6 + 0.15·D8) × D0）

D0 = 1.0（无核心 Bug：登录落点、核心流程、写入、无白屏/控制台错误均实测）。
D1 = 17.9/20 = 0.895：13 条 1.0；D1.7/1.13/1.15/1.18 = 0.85（解析在服务端、采购 XML 只由测试证明、期初余额没有显式展示、导出按钮在但未下载验证）；D1.2/1.8 = 0.6（温室不是按钮布局、详情列出的种植没按活跃过滤；取消发票没有降透明度、列表合计未排除）；D1.19 = 0.3（原生 date 输入，无多格式/自动选中）。
D2 1.0 · D3 0.925 · D4 0.95 · D5 0.95 · D6 0.9625 · D8 0.9 → Quality 0.951。
**Final = 0.895 × 0.951 × 1.0 = 0.851 → 8.5/10。** 取证：`runs/j30-hydrotomate/rubric-evidence.json`、`probe3.log`。

## 这次改进了技能什么（通用，各带测试）

- `temporal-calendar-view.tsx`：`schedule.amountField` 按列声明类型印，不再无条件按货币（18 箱 → 曾印成 R$ 18,00）。
- `upload-values.ts`：`.ofx` / `.qif` 文本上传放行（浏览器给的 MIME 是空串或 octet-stream），OFX 那一半需求原来在解析器看到之前就被拒。
- `demo-fixtures.ts`：关系覆盖链接不再改写记录自己已写好的关系值 —— `primaryFieldRepeats` 实体的后一条同名记录曾被指到前一条的父记录（订单已发 850/缺口 −450）。真跑 `buildDemoFixtures` 的两条测试。

## 没做 / 做不到（写进交付说明的那类）

- 「无需登录」与评测协议冲突，按协议做了 `/login` + 单角色；「客户端解析 XML」做成服务端解析（结果一致，安全性更高）。
- 取消发票的透明度、DateTextInput 多格式解析、温室按钮布局：都是单产品界面口味，不进渲染器。
- 「温室按钮布局」散文无契约映射 → judge --business 仍 disqualified；映射器（forge 侧 requirement 分配 contractKeys）不读 `requestTerm`，这题不追。
- 增量重规划（redomain 后只重规划变了的实体）会让入边关系 unknown target；本轮用全量重建绕过，种子器侧未修。
