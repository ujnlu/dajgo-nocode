# Round 41 · frappe-complex-05 LJS Microcrédito 重跑（原 Round 19）

- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/ljs-r2`；分支 `rerun-ljs`；盲测（URL_READY 前只读 PRD 块）
- **5.30 → 7.68 / 10**（D1 0.62 → 0.863 · Quality 0.845 → 0.890 · D0 = 1.0）
- judge --url **98**（8680 段文字 0 段低于 AA、43 个视图 zoom200 全过、四视口 0 条横向溢出）
- smoke **5/5 流程 · 10/10 检查 · 8 张收据全部落账** · verify ok · 产品自带 vitest 14 条全绿
- pt-BR / MZN · 15 实体 · 43 视图 · 4 角色 · 5 份可打印版式 · 2 张报表 · 12 条查询 · 7 条提醒

## 上一轮判错在哪：把「载荷里能写的键」判成了渲染器天花板

Round 19 的结论是「天花板约 0.6：报表机器、模拟器、模板条款、审计页、警报筛选是这份 PRD 的一半，
共享渲染器给不了」。**这句话里五件事有四件是可以声明的。**

| 条目 | 上轮 | 本轮 | 上一轮为什么判错 |
|---|---|---|---|
| 1.3 贷款模拟器 | 0.3 | 0.6 | 模拟器是一个**实体**：`Simulacao` 的月供/总息/总应付/月摊本/月息全是 `formula`，而 formula 会在建单表单上边打边算。上轮把它读成「没有模拟器原语」。仍缺逐期摊还表，故只到 0.6 |
| 1.6 合同模板可编辑且 PDF 读它 | 0.3 | **1.0** | `documents[].parent` + `from: "parent"` 就是「版式去读模板实体的列」。实测改 `ModeloContrato.clausulaReembolso` 后同一份合同 PDF 的第二条随即变成新文本，改回即复原 |
| 1.13 季报 | 0.3 | 0.6 | `reports[]` 支持多 source + `formula` 计算列 + `snapshots`；季报 8 列（组合演变/违约资本/违约率/息收/罚收/成本/盈利/回收预测）实测 200。仍缺按区域与客户排名 |
| 1.14 自定义区间 | 0.3 | 0.7 | `Relatorio` 实体带 `dataInicio/dataFim/tipo`，明细列表的 `filterFields` 里放日期列会画出**区间控件** |
| 1.15 明细字段 | 0.3 | 0.85 | 那 13 项「必填字段」逐条都是 Contrato 上的列：rollup（已付总额、已付/未付分期数、担保数）、formula（应付息、总应付、欠款余额、累计罚金百分比）、关系（客户、代理）。浏览器实测 16 列 18 行 |
| 1.16 排序筛选后导出 | 0.3 | 0.85 | 同一张 EntityList：11 个筛选控件 + 表头排序 + 「Exportar CSV / Exportar Excel (18) / Exportar em PDF (18)」，按钮自带当前行数 |
| 1.21 审计日志页 | 0.3 | **1.0** | 审计日志是一个**实体**加四个 `business-rules` 钩子（`afterCreate/afterUpdate/afterRemove/afterTransition`）。实测管理员改保留客户后新增一行，带操作人、时间、`clienteReservado=true` |
| 1.11 警报中心筛选 | 0.6 | **1.0** | `filterFields` 这一个键。不写它不但没有筛选器，`semantic-proof` 还恒 needs-ai |
| 1.2 高级搜索按区域 | 0.85 | **1.0** | 同上，`zona` 是 select 型，画出来是下拉 |
| 1.12 月报 | 0.6 | 0.7 | 月报补齐新签/结清/逾期条数——用一列 `formula: "if(valorPrincipal >= 0, 1, 0)"` 当计数源。仍缺按代理绩效与「次月一日自动生成」 |
| 1.18 每日结算 | 0.6 | 0.85 | `FechoDiario` + 带 `where` 的 rollup（Entrada/Saída 分开合计）+ `saldoFinal` formula + 关账要写观察 |
| 1.5 合同 PDF 三项强制条款 | 0.6 | 0.85 | 条款从模板实体读进版式，`groups` 带出担保清单与完整还款计划，`summary` 印合计段 |
| D5.2 催收访问财务/配置被拒 | 0.3 | **1.0** | 上一轮「载荷里给了 read，改成不给要再一次 redomain，这轮没做」。这轮一开始就不给：实测 agente 读现金簿/结算/配置/审计全 403 |
| D6.8 审计关联 | 0.6 | **1.0** | 同 1.21 |
| D3.1 手册与技术文档 | 0.6 | **1.0** | 上轮只有 HANDOVER。这轮写了 `docs/MANUAL-DO-UTILIZADOR.md`（13 节）与 `docs/DOCUMENTACAO-TECNICA.md`（架构/数据模型/tRPC API/授权/规则/运行/备份/每日扫描/容器） |

**真天花板只有一条：1.20「上传标志后侧栏显示新标志」（0.3）。** `logotipo` 是可上传的 image 列，
侧栏画的是产品名首字母，渲染器不读这一列——这是一条逐像素的品牌条目，不值得为它改渲染器。
D5.3「BI/身份证与金额加密存储」（0.3）也仍未得分：只有登录口令在 `manus_credentials` 里是
scrypt 摘要，个人数据在 SQLite 里是明文，交付说明里写明了这条边界。

## 实测证据（`inputs/probe-evidence.txt`，每条一次成功 + 一次被拒）

| 规则 | 被拒 | 成功 |
|---|---|---|
| 每日 1% 罚金 | — | 42000 本金：60 天 → 25200、90 天 → 37800，`saldoDevedor` 同步 71540 → 77000 → 89600 |
| 罚金冻结 | 冻结后 120 天仍停在 90 天的 37800 | 取消冻结后回到 50400 |
| 90 天执行担保 | 47 天 403（transition `condition`）；agente 403（`allowedRoles`） | gestor 95 天 200 → 合同转终态、担保自动转「Em execução」并盖执行日、业务规则开出 Crítica 警报 |
| 审批链 requireFields | 无 `parecerAnalise` 时 403「Transition required field is missing」 | 写了 parecer 后 gestor 200 |
| 审批链 allowedRoles | agente 批准 403 | gestor 批准 200 |
| 保留客户行级隔离 | gestor 建保留客户的合同 403（业务规则）；gestor 改保留客户 403（授权表达式） | admin 建同一条 200，且服务端把请求里的 `reservado: "Não"` 盖成 `"Sim"` |
| 保留客户按角色的行数 | — | Cliente 12/9、Contrato 18/15、Prestacao 24/16、Pagamento 12/9、Garantia 12/9、Alerta 12/8（admin/gestor） |
| 模块级 RBAC | agente 读现金簿/结算/配置/审计 403；contabilista 读客户/担保 403 | contabilista 读现金簿 12 行、结算 6 行 |
| 数据完整性 | 结束日期早于开始 400；资本传 `<script>` 400；同合同同日第二笔付款 409；同合同重复期号 409；对「Pendente」合同收款 400 | — |
| 版式 | agente 下载合同 PDF 403 | 五份版式全部 200；标签版式 70×50mm 带条码 |
| 报表 | agente 读月报 403（`reports[].roles`） | 月报 10 列 12 个月、季报 8 列，均 200 |

## 一条归错的因（事后更正）

上表「agente 下载合同 PDF 403」这一行，我当时写的归因是 `documents[].roles`——**错的，证据就在同一行里**：
服务端答的是 `Role is not allowed to read ModeloContrato`，也就是拒绝来自版式 `parent` 指向的
那个实体的读权限（agente 在这份载荷里对 `ModeloContrato` 没有任何授权），跟 `documents[].roles` 无关。

同批次另一位会话顺着这半句查下去，发现的事实更彻底：**`documents[].roles` 在当时的运行时里根本没有读者**——
`router.ts` 只给 `report` 过程加了角色门，`document` 过程从头到尾只问记录自己的读权限，`DocumentSpec`
类型里连这个键都没有，而 `derive-precheck` 的 `NOCODE_DOCUMENT_ROLES_UNSAID` 一直在建议作者写它。
他做了三臂 A/B（不写 → 200；写了、旧运行时 → 仍 200；写了 + 修复 → 403）并把执行两端补上，
已随 `rerun-123can` 合入（`c91bccdf`）。

所以：这份交付里五条 `documents[].roles` 声明在**它构建的那个时间点**是装饰性的；那条 403 是真的，
但它证明的是父实体的读权限，不是版式授权。本文档上表已改为只陈述观测到的事实。修复合入之后重建的
同一份载荷会真正按 `roles` 挡住取件——但这份交付没有重建，所以不把它算进分数。

## 本轮修的两条通用缺陷（各带同 URL 的 A/B 与测试）

**1. `documents[].groups[].fields` 写成裸字符串 → 整份 PDF 500。**
`valueOf` 第一句 `path.split('.')` 拿到 `undefined`。这是 `document-model.ts` 里**同一类口子的第三处**：
`summary` 写成字符串、`barcode` 写成字符串两处早已修过，注释里写着「一个作者写错的形状不该把整个能力
变成一个崩溃的按钮」。而契约别处（`columns`、`filterFields`）的字段列表都是裸字符串，所以这是作者最
自然的写法。出厂 417 个行业包**一个 `documents[].groups` 都没有**，于是这条路上没有任何产品替后来的
作者踩过它——静态门全绿，只有 `nocode smoke` 的收据检查说了话（「服务端答 INTERNAL_SERVER_ERROR，
没有可打印的内容」）。
A/B：同一 URL、同一份计划，修前 500 `Cannot read properties of undefined (reading 'split')`，
修后 200（24 行合同 PDF，含三项强制条款、担保清单与四期还款计划）。
测试 `tests/document-model-portable.test.mjs`「portable group fields accept a bare field name and keep
the declared label」（含混写与形状说不出的项跳过两条断言）。

**2. 报表的比率列在分母为零的月份 → 整张年表 500。**
`period-report.ts` 的 `calculate` 对非有限值 `throw`，于是一列违约率／毛利率／达成率只要遇到一个
组合为零的月份，另外十一个月好的数字全被带走。而**同一函数上方**已经为「没有业务日期的一行」学过
同一课（MPU OS round-31 的注释就在那里），`derived` 的 formula 也早把除以零画成空单元格。
A/B：同一 URL，季报修前 500 `Invalid report formula`，修后 200，只有 3 个组合为零的月份那一格为空。
测试 `tests/period-report.test.mjs`「a zero denominator empties that one ratio cell instead of failing
the whole report」。

两条的语料标定都是 0/417——因为**出厂包既不用 `documents[].groups` 也不用 `reports`**。
这两个键只在 derive 路径上被用到，所以暴露面不是 0 而是 100%：凡是写了它们的产品都会中。

## 记在这里、没改渲染器的三条

1. **`evalAccess` 只写 `passcodeHash` 会让整个浏览器那一路瞎掉。** 投影是
   `passcodeHash ? {passcodeHash} : passcode ? {passcode}`，赢的那一个把另一个挤掉；于是
   smoke / judge / browser QA 手里没有可以键入的口令，每一页读成 `showing 0 record(s)`——
   「看起来像少了个按钮，其实是少了个身份」。本轮为此白跑了一轮 smoke。请求本身公布了口令，
   改回明文后 smoke 由 2 fail 转 10/10 全过。
2. **`scheduledJobs` 拒绝任何声明了不变量的实体**（`Entity requires repository invariants: Prestacao`），
   而需要每日扫描的恰好是声明了行级隔离规则的那些。改为 `scripts/daily-overdue-sweep.mjs`：
   走 API + 会话，因此穿过同一套权限、同一台状态机、同一份审计。实测两遍幂等
   （第一遍标 6 条、重算 4 个合同；第二遍 0/0）。
3. **`transitions[].condition` 不满足时的拒绝文案指向错了对象**：报的是
   「Role is not allowed to run transition …」，与角色被拒同一句。本例 47 天被拒、95 天同一角色通过，
   分得出来，但读日志的人会以为是权限配错。语料里 3982 条迁移只有 1 条带 `condition`，够不到改渲染器的门槛。

## 载荷要点（可复用）

- 计数源用一列 `derived + formula: "if(valorPrincipal >= 0, 1, 0)"`，`reports[].sources` 就能按月数条数
- `requiresChildren` 会被契约生成的行为探针撞红（探针先建父再迁移，中间不建子），且「无担保信贷」本来就存在——删掉
- 关系字段别叫 `owner`；`Cliente.telefone` 声明成 `phone` 会被播种剥离（改 `text`）
- 实体标签里出现另一个实体名（`Cláusula 3 — Garantias e execução`）会被判成「手写关系」，改词即可
- `documents` 与 `reports` 都要写 `roles`，否则取件路由只按实体读权限判
- 两个报表视图不写 `entity`/`columns` 会被判成同一个域签名（`did not produce a distinct domain result`）
