# Round 29 · frappe-complex-06 桌椅租赁管理系统（重跑，pt-BR）

- 基线：`round-15-frappe-complex-06-rental.md` 修复后一臂 **8.82**（D0 1.0 / D1 0.929 / Quality 0.949）
- 本轮：**9.44**（D0 1.0 / D1 0.982 / Quality 0.961）
- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/rental-r2`，worktree `wt-rentalr2`（分支 `rerun-rental-r2`）
- 协议：盲测；评分标准在 `URL_READY` 之后才切出来

基线本来就很高，这一轮的空间只在上一轮明确记下的四条 0.7/0.85 上。

## 捡回来的

1. **D1.5「库存报告与低库存警报」0.7 → 1.0**。上一轮只有「高于最低库存」的负数异常标记。本轮给 `Produto` 加了一个 `nivelEstoque`（Normal / Baixo / Esgotado）闭集列，由 `business-rules.ts` 在每一次库存移动之后按 `saldo <= 0 ? Esgotado : saldo <= mínimo ? Baixo : Normal` 重算，配一张 `estoque-baixo` 查询、一页「Alertas de estoque」和一块首页瓦片。实测：把「Capa de cadeira com laço」出库 150 件，`0 → Esgotado`；首页瓦片从 2 变 3。
2. **D1.13「报告 PDF 与 Excel」0.7 → 0.85**。`reports` 要一个 `systemResource: "report"` + `reportId` 的视图才画得出来。本轮 `fluxo-de-caixa` 按月分列 Receitas / Despesas / Saldo do período（算式列），带年份与月份选择、全年十二行和「Baixar relatório em PDF」；列表面另有 CSV / Excel / PDF 三个导出。仍不是 1.0：报告是按财务口径的一张表，不是「覆盖客户、产品、库存、预算、合同、事件」的报告集。
3. **D1.3「产品搜索与筛选」0.85 → 1.0**。上一轮产品页是卡片网格，探针按 `tbody tr` 核不到行。本轮产品是 `EntityList`（表格，带 categoria / status / nivelEstoque 三个筛选器）+ 另一页 `GalleryView` 图册，两种读法都在。
4. **D1.9 / D1.10 各 0.85 → 1.0（部分）**：`documents` 声明了两份可打印单据（`orcamento-pdf` 带明细分组、`contrato-pdf`），`support.feedback` 是全站右下角的 WhatsApp 浮动按钮。合同签署的 `requireFields: ["assinaturaDigital"]` 这次用 API 实测到了拒绝（`Transition required field is missing: assinaturaDigital`），上一轮是探针没抓到对话框。

## 仍未拿满

- **D1.13 0.85**：见上，只有财务口径的月报。
- **D1.9 0.85**：PDF 与 WhatsApp 浮动按钮都在，但「通过邮件发送预算」没有真实出口（没有 SMTP，也没有 outbox 通知步）。
- **D3.1 0.85**：后端是生成的 tRPC 单入口 + repository，分层清楚但不是请求描述的「路由/控制器/服务/数据访问层」四层。
- **smoke 2 条红**（见下），按 D3.3 / D4.2 各记 0.85。

## smoke 与公共写入面

第一次跑 `smoke` 时它和 `judge` 同时开着浏览器，两条在 `/solicitar-orcamento` 上红了
（`role-tamper-unreadable` 与 `persona-unbound`）；单独重跑之后是 **ok（8 过 2 跳）**，跳的两条是

```
mutation create /solicitar-orcamento administrador → skip
withheld create /solicitar-orcamento funcionario  → skip
```

即「在公共表单这一页上，登录身份不生效」。`evalAccess.scope: "elevated"` 的语义就是**地板对陌生人开着**——公共路由服务的是 `roles.defaultRole`（`visitante`），登录过的 persona 在这一页不绑定，所以 `smoke` 没法在这一页上以某个角色的身份评级。

产品这一半是通的，用 API 实测过：**无会话**（不带任何 Authorization 头）`POST manusDomain.create` 建 `SolicitacaoOrcamento` 得 200，回读 `SOL-2026-0011 / Pendente`；同一个无会话身份读 `Cliente`、`Orcamento` 都是 403，只读得到 `Produto`（公共目录）。

试过把这两条公共导航加 `roles: ["visitante"]` 让它们只对访客可见——`contract-defects` 门立刻拒绝：`solicitar-orcamento` 在 `app.navigation` 里而不在任何角色的投影里（`visitante` 只有 `create`、没有 `read`）。给访客补 `read` 就是让任何人读到所有人的预算请求，所以回退了。记在这里：**`scope: "elevated"` 的公共写入面，`smoke` 结构上没法评级**。

## 本轮修的通用缺陷

**引用完整性的拒绝写死成中文**（`assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts` + `upload-values.ts`）

round-15 给 `removeRecord` 加的引用完整性判据是对的，说给读者听的那半是一句中文字面量。实测本轮这份 pt-BR 产品：删一个带 2 份合同、1 个活动、3 份预算的客户，服务端答

```
还有 6 条记录引用它（Contrato 2、Evento 1、Orçamento 3），先处理这些记录再删除
```

同一个目录里 26 句拒绝早就有一张按 `domainPlan.locale` 取的表（`upload-values.ts` 的 `REFUSALS`，`refuse(key, values)` 是它唯一的出口，`{label} tem um formato incorreto` 就是从那里来的）。新增键 `record.stillReferenced`（11 门语言），`repository.ts` 改成问那张表。

- A/B（同一条删除、同一份种子）：修前中文，修后 `Ainda há 6 registro(s) que fazem referência a este (Contrato 2, Evento 1, Orçamento 3). Resolva-os antes de excluí-lo.`
- 中文产品拿到的仍是原来那句话（测试里钉住了）。
- 测试：`new-sKills/tests/referential-refusal-locale.test.mjs` —— `the still-referenced refusal is spoken in the product's own language`（pt / tr / en / zh 四门 + 引用清单要带过去）与 `repository.ts asks the table instead of carrying the sentence itself`（钉住字面量不再回来）。

顺带：本轮产物是「算出来的差额不判计数」那条修复（round-29 lr01）的第二个受益者——`folga = quantidadeEstoque - quantidadeMinima` 在「Alertas de estoque」页上印 `-50`、`-12`，修复前每一行都会挂上「数据异常」。

## 内部门与最终分

`verify` ok；`smoke` **ok（8 过 2 跳）**；`judge --url` **100**（mean 100、0 finding、0 weak、0 disqualifying、对比度 belowAA=0、200% 缩放 24 视图零横向滚动）；自写探针 **38 条零失配**。

| | D0 | D1 | D2 | D3 | D4 | D5 | D6 | D8 | Quality | **Final** |
|---|---|---|---|---|---|---|---|---|---|---|
| Round 15（修复后） | 1.0 | 0.929 | 0.963 | 0.90 | 1.00 | 0.936 | 1.00 | 0.86 | 0.949 | **8.82** |
| Round 29（本轮） | 1.0 | 0.982 | 1.00 | 0.90 | 0.95 | 0.979 | 1.00 | 0.918 | 0.961 | **9.44** |

D4 比上一轮低 0.05：上一轮把「连续操作稳定」记了 1.0，本轮按同一条纪律记 0.85（没有做长时间浸泡）。

## 实测证据（探针 38 条零失配）

```
无会话读 Produto → 200，12 行（公共目录）；读 Cliente / Orcamento → 403
无会话提交预算请求 → 200，SOL-2026-0011，状态 Pendente
funcionario 建 Orcamento → 403 Role is not allowed to create Orcamento；administrador 建 → 200
两条明细（100×14 与 10×45）→ subtotal 1850、frete 150、impostos 80、total 2080（读时算）
desconto 99999 → 400「O desconto não pode ser maior que o subtotal do orçamento.」
Orcamento Rascunho→Aprovado（跳级）→ 400 Invalid state transition
Solicitação Pendente→Aprovada（跳级）→ 400；Pendente→Em análise → 200
Em análise→Respondida 不填 resposta → 403 Transition required field is missing: resposta
「Gerar orçamento」命令 → 200，从请求生出一张 Rascunho 的预算
出库 200 → 库存 900→700；出库 99999 → 400「Estoque insuficiente … não pode ficar negativa」，库存仍 700
入库 200 → 700→900；出库 150 使 Capa 归零 → nivelEstoque 变 Esgotado
合同不填 CPF → 400；CPF 写 12345 → 400「CPF do contratante tem um formato incorreto」；111.222.333-44 → 200
未填数字签名就签署 → 403 Transition required field is missing: assinaturaDigital
funcionario 读合同 → CPF 脱敏为 111****3344
删除有引用的客户 → 409（葡语，见上）
funcionario 读财务月报 → 403 This report is restricted
XSS / SQL 注入串按文本存储，表仍在，12 行产品未损
```
