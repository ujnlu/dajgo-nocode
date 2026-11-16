# Round 18 — 销售管理系统 Sistema de Vendas（frappe-complex-07）

盲跑：URL 产生前没读评价标准。产物 `/tmp/jt-vendas/app`，URL `http://127.0.0.1:4330`（`eval.role1@example.test`
= 管理员；另有 `eval.admin@` / `eval.vendedor@` / `eval.caixa@vendas.test`，口令 `EvalOnly!2026`），交付说明 `HANDOVER.md`。
产品语言 pt-BR、货币 BRL（请求全是巴西的支付与证件词：PIX、CPF/CNPJ、CEP、R$、sangria）。
`brief` 把 locale 推成 `zh-BR`（中文文案 + 巴西线索拼成的一个不存在的 locale），载荷里显式给 `pt-BR` 就绕过了；记在这里，没修。

## 打点（主干 nocode `9d955c00`）

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief | 1s | pack `tob/saas-dashboard` 23% → derive；`--draft` 骨架把「销售历史」「关账」都当实体，没用 |
| delivery + 载荷手写 | ~2m | 6 实体、3 角色、1 命令、2 条 validation、1 份收据、2 份报表、1 条查询 |
| derive ×2 | 0s+1s | 第一次被 `NOCODE_STRUCTURAL_VIEW_GAP` 拒（销售七步流程）；`--allow-flattened-journey` 记成决定 |
| scaffold / redomain | 13s / 17s | redomain 为了把库存状态从 derived 改成规则写入、补一条命令 |
| fixtures + 手写种子 | ~3m | 12 产品 / 6 客户 / 3 员工 / 12 销售 / 12 条目 / 6 提现；SaleItem 计划只有 6 条，改 `fixture-plan.json` 扩到 12 |
| 手写 `business-rules.ts` | ~3m | 库存状态、扣/补库存、混合支付去重、现金收款校验 |
| verify → blocked → extend ChartView → verify | 31s + 1s + 33s | `surface-kind`：请求点名 4 处 Chart，兑现 0 处 |
| **brief → URL** | **8m08s** | 命令 ~1.5 分钟，其余是手写与两次返工 |
| smoke / judge --business / judge --url | 40s / 12s / 54s | 2 flows ok（QA 假值被规则拒 → skip）· 75（1 条散文）· 99 |
| evidence（vitest 3 条：编号+低库存+负库存拒、销售员删单被拒、销售员建用户被拒） | 2s | needs-ai 4 → 1；evidence 会撤销 smoke 的回执，之后要再跑一次 smoke |

## 按冻结 rubric 逐条打分（探针 `/tmp/jt-vendas/probe*.mjs`）

D1 是 26 条等权（各 0.0385）。

| 条目 | 分 | 证据 |
|---|---|---|
| 1.1 登录进主界面 · 1.26 可达 | 1.0 · 1.0 | `/dashboard`，13 项导航 |
| 1.2 添加用户+逐功能权限 | 0.6 | 用户页可增删、有角色列；权限按角色不按功能 |
| 1.3 删除用户后不能登录 | 0.3 | 用户表不是账号表 |
| 1.4 非管理员隐藏菜单 | 1.0 | 销售员导航无「Usuários」，行内只有 create/update |
| 1.5 自动编号+总数 | 1.0 | `PRD-00014`，「14 registros」 |
| 1.6 · 1.7 改库存 · 删产品 | 1.0 · 1.0 | smoke delete 12→11 |
| 1.8 库存不足警报 | 1.0 | 库存 3/最低 5 → 「Estoque baixo」chip + 「Alerta de estoque」页 |
| 1.9 · 1.11 · 1.12 客户新建/快查/修改 | 1.0 · 1.0 · 0.85 | CEP 按 pattern 校验；搜索 1 行命中 |
| 1.10 CEP 自动填充 | 0 | 外部地址服务，未做 |
| 1.13 选客户或散客 | 1.0 | 客户可空 |
| 1.14 输入代码定位产品 | 0.85 | 修复 1 之后选择器按 `PRD-00003` 搜得到，选项印代码 |
| 1.15 · 1.16 四种支付 · 三种混合 | 1.0 · 1.0 | 三槽位；VND-000014 三种支付入库 |
| 1.17 找零 | 0.85 | `change = cashReceived − amount1` 保存后显示，不在表单里实时算 |
| 1.18 收据 PDF | 0.85 | 详情弹窗「Baixar PDF」，收据含条目分组 |
| 1.19 取消销售 | 0.85 | 迁移带原因必填；命令走产品自己的确认框 |
| 1.20 · 1.21 日期时间 · 按日/月/年过滤 | 1.0 · 0.6 | 日历按月；无独立日/年过滤器 |
| 1.22 提现原因必填 | 1.0 | 契约 required + refuse |
| 1.23 现金流只算现金 | 0.85 | 关账报表「Caixa (dinheiro − sangrias)」 |
| 1.24 关账按支付方式 | 1.0 | 月度报表四列 + 提现 + 总计 |
| 1.25 报表总额与图表 | 0.85 | ChartView 按月/按支付方式；自定义区间只到月/年 |
| **D1** | **0.856** | |
| D2 | 白+浅蓝 0.6（默认主题白底蓝主色，侧栏深色）· 视觉完成度 1.0 · 响应式 1.0（390px 零溢出） | 0.867 |
| D3 | 模块化 1.0 · 交付说明 1.0 · 真实断言 1.0 | 1.0 |
| D4 | 50 台并发 0.6（未测）· 稳定 1.0 · 失败路径 0.85 | 0.817 |
| D5 | 三账号落点 1.0 · 越权 0.85（服务端拒销售员删单/建用户，有 vitest）· 无凭证 1.0 · 非法输入 0.85 · 评测账号 1.0 | 0.94 |
| D6 | CEP 0 · 收据 PDF 0.85 · 50 台 0.6 | 0.48 |
| D8 | 0.75 · 0.85 · 0.75 · 0.5×4 · 1.0 · 0.85 · 0.75 | 0.77 |

Quality ≈ 0.795，D0 = 1.0 → **Final ≈ 0.68**。D6 三条里两条（CEP 外部服务、50 台并发）结构上给不了，天花板约 0.75。

## 修进 skill 的（`justice-r17-bolao` 分支后半，全部带测试）

1. **关系选择器按标识可搜**（`records.ts` `useRelationOptions` 带 `identity`；`entity-form.tsx` 名字或代码都过滤，代码印在名字旁）：
   「输入产品代码快速定位」此前搜 `PRD-00003` 得 0 项。
2. **请求点名图表、载荷无 ChartView 时 derive 就预警**（`derive-precheck` `NOCODE_CHART_REQUESTED_UNDECLARED`）：
   此前要 scaffold 40s 后 verify 才 blocked，再 extend、再 verify。
3. **extend 的导航条目回落到标题**（`extend-contract.mjs`）：`graficos` 在侧栏印成 id。

## 没做、记在这里的

* CEP 自动填充（外部地址服务）、50 台并发、逐功能的用户权限配置、删除用户即禁登录：契约与运行时都表达不了。
* `stockStatus` 在表单里仍是必选（规则会覆盖）；`derived: true` 会让 derive 报「nothing writes」，规则写入的列没有第三种声明。
* judge --business 剩 1 条「白色和浅蓝色调」散文；`visualSystem` 能声明调色板，这一轮没为它 redomain。
* `brief` 推出 `zh-BR` locale 未修。
