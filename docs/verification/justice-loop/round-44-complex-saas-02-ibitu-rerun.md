# Round 44 · complex-saas-02 Ibitu Budget 重跑（原 Round 5）

- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/ibitu-r2`；分支 `rerun-ibitu`；盲测（URL_READY 前只读 PRD 块）
- **5.20 → 7.22 / 10**（D1 0.72 → 0.803 · Quality 0.74 → 0.899 · D0 = 1.0）
- judge --url **100 / mean 100 / 116 of 116 · 0 findings**（6675 段文字 0 段低于 AA、29 个视图 zoom200 全过、四视口 0 横向溢出）
- smoke **5/5 流程 · 10/10 检查** · verify ok · 产品自带 vitest 14/14
- pt-BR / BRL · 14 实体 · 29 视图 · 6 角色 · 1 张报表 · 12 条查询 · 3 条命令 · 2 条提醒

## 上一轮判错在哪

Round 5 的结论是「D1 是 18 条极具体的界面行为，通用渲染器表达不出其中大半」，并列了 8 条
「拿不到的条目」。**其中 5 条是能声明的**，另有 2 条是上一轮自己漏做的。

| 条目 | 上轮 | 本轮 | 上一轮为什么判错 |
|---|---|---|---|
| D1.13 用户管理访问范围 | 缺 | **1.0** | 上一轮自己写着「我没建 Usuario 实体 —— 这条是我的漏」。建实体 + 列表 + 详情即可；实测只有 admin 能建能读 |
| D1.15 / D2.2 %偏差列与状态灯 | 0.0 | 0.6 / 0.85 | 「跨实体的投影列不可声明」是误判：`rollup` 带 `where` 把子行按条件汇总，`formula` 再读那个 rollup —— 偏差、%偏差、绝对偏差、已justificado 金额全是这样来的；状态灯是 `status` 的 5 个 `category`。仍缺的是「把 justificativa 的**状态**印进 desvios 表」，rollup 带不了字符串 |
| D1.7 / D6.2 年度趋势只算 Save/Estouro | 0.5 | **1.0** | 「按类别过滤的聚合不可声明」是误判：`rollup.where.notIn` 就是它。实测 RC-2026-07-P3 的 `tendenciaAnual=0` 而 `ajustesPostergados=7200`，同一张表里两个数不同 |
| D6.3 Reunião de Custos 是三列平表 | 0.3 | 0.85 | YTD orçado/realizado/desvio/%、tendência anual、ajustes diferidos、fechamento projetado、已批准理由计数、决策文本，加 5 个筛选器——全部是 rollup + formula + filterFields |
| 报表页只有 PDF、没有 Excel | major | 0.85 | 把「报表」做成一张带 `filterFields` 的 **EntityList**，渲染器自带 CSV / Excel / PDF 三个导出按钮；`systemResource: "report"` 的表格页才是只有 PDF。两种页面都交了 |
| 无未来日期校验 | minor | **1.0** | `rules.validation.effect.refuse` 支持 `$today` / `$now`。实测：solicitação 未来日期 400、lançamento 未来日期 400 |
| 无月份锁定 | minor | 0.6 | `MesOrcamentario` 实体 + 三态机 + `business-rules.ts` 的 `beforeTransition`。实测 400「O mês 2026-01 está «Fechado»」。按钮本身仍不是禁用/缺席态 |
| 种子数据零负偏差 | minor | 修掉 | 手写数据集，偏差在两个方向都是真的（+32.400 到 −78.700），配色与语义才有东西可看 |

**真天花板（保持低分）**：D1.1 层级树的展开折叠、D1.11 级联筛选、D1.16 零值条目隐藏、
D1.17/D2.4 列改名与 R$千括号负数——货币格式是 locale 决定的，不能按列改写。

## 实测证据（`inputs/probe-evidence.txt`，每条一次成功 + 一次被拒）

| 规则 | 被拒 | 成功 |
|---|---|---|
| 按包/按实体的访问范围 | gestorPacote 读 Entidade = 0 行 | 8 张表逐张计数：gestorPacote 8/12 desvios、3/6 pacotes、4/6 centros；gestorEntidade 6/12 desvios、3/6 entidades；admin/financeiro/analista/visualizador 全量 |
| 模块级 RBAC | visualizador / analista / gestorPacote 建 Usuario 403；visualizador 读 Usuario 403 | admin 建、读 200 |
| 类别 × 目标月份 | POSTERGAÇÃO 无目标月 400 · ANTECIPAÇÃO 无目标月 400 · SAVE 带目标月 400 | POSTERGAÇÃO 带目标月 200 |
| 月份未开放 | 在 2026-01（Fechado）提交 400，附月份与状态 | 在 2026-08（Aberto）提交 200 |
| 审批权限 | analista 走迁移 403 · analista / visualizador / gestorPacote 走 approval_gate 403 | financeiro 走 approval_gate 200 → Aprovada |
| 调整上限 | 超过本行 teto 400 | teto 由 business-rules 在每次落库时重算：32.400 → 57.400 |
| 完整性 | 未来日期 ×2 400 · 非数值 400 · 同一 desvio 同类别重复 409 | — |
| 供应商有交易 | — | 新增一笔 lançamento 后「Cemig Distribuição」的 comMovimento 由「Não」翻成「Sim」，报表随即收录 |
| 年度趋势排除 | — | 四场会议逐场对账：tendenciaAnual 只累 SAVE/ESTOURO，ajustesPostergados 只累 POSTERGAÇÃO/ANTECIPAÇÃO |
| 报表与记录一致 | agente 类角色按 `reports[].roles` 受控 | 落一笔 R$ 25.000 后报表 2026-01 行由 512.400 变 537.400、desvio 由 32.400 变 57.400，与 desvio 行逐字相同 |

## 本轮修的一条通用缺陷（带 A/B 与测试）

**`unique` 规则覆盖一列闭集时，行为探针给它拼后缀，产品被自己的 verify 判死。**
`compile-database-provider.mjs` 的 `sampleValue` 对「在 `unique` 规则里的字符串列」一律
`"SAVE" + probeSuffix()`，而闭集列拿到 `SAVE-pmf3k0` 会被 `field-values` 按契约拒绝
（「Categoria não é uma das opções disponíveis」）。于是一份声明了
「uma justificativa por desvio e categoria」的契约——**而大多数唯一性成对的第二列就是枚举**
（每天每类一个班次、每产品每渠道一个价格）——在 `verify` 的 `product-tests` 门上必红，
作者唯一的出路是删掉一条正确的规则。
同一函数里已经有两处同形的逃逸（`validation.pattern` 与 `date`），各自都是被同一种实测红逼出来的；
这是第三处。改为**从该列声明的选项里挑另一个**：成对仍然不同，而值是这一列真的接受的。
A/B 同一运行根、同一份载荷：修前 `product-tests` 红在
`Error: Categoria não é uma das opções disponíveis`，修后探针写的是 `"categoria": "ESTOURO"`，
该断言通过。语料标定 0/417——出厂包里只有 1 个声明了 `validation` 规则，0 个把 `unique` 落在闭集列上，
所以这条只在 derive 路径上出现，暴露面是 100%。

## 记在这里、没改渲染器的三条

1. **在一台状态机的任意一条边上写 `allowedRoles`，编译器就把该角色的整块 `transitions` 授权
   换成「只有被点名的那几条边」的白名单。** 未点名的边对除 `admin` 外的所有人 403，
   而报错文案是通用的「Role is not allowed to run transition …」，看不出是这个原因。
   本例 `Rascunho→Submetida` 没写 `allowedRoles`，于是分析师连提交都做不到——
   `financeiro` 也不行，因为它的白名单里只有它被点名的「Aprovar / Rejeitar」两条。
   角色级的 `"transitions": true` 在编译后是 `None`，不参与这个决定。
   处置：**逐边都写 `allowedRoles`**，把授权模型写进契约本身。
2. **`effect.total ... refuse "> parent.<derived>"` 对行为探针恒不可满足。**
   探针造一个没有任何子行的父记录，父的 rollup 因此为 0，第一条子行就越界。
   改为比一个**存储**列（`tetoAjuste`），由 `business-rules.ts` 在每次 `Orcamento` / `Lancamento`
   落库时重算——既不会陈旧，也让探针有一个可用的父记录。
3. **`fixtures --review` 读的是当前数据库。** 探针跑完再 review + apply，基线会被写成探针后的状态。
   交付前用干净的 `plan.mjs` 重播一次、删掉 `.data/app.sqlite*` 再起 preview。

## 顺带实证

报表的比率列在 2026-10 / 2026-11 两行（组合为零）是**空单元格**而不是 500——
本批次先一步合入的 `period-report` 除零修复（round 41）在这份产品上再次生效。
