# Round 36 · Farma B2B 药品分销商电商平台（葡语，frappe-complex-09）

盲测：只读 `temp/justice-run/blind/` 的题面；在 `temp/justice-run/claims/` 认领。

## 打点

| 阶段 | 时刻 / 耗时 |
|---|---|
| brief | 06:06:19 |
| 载荷 + derive ×3（第一次被 `NOCODE_DECLARATION_STRUCTURAL_GAP` 挡：3 个状态列没有 `category`、7 处 rollup、2 处 formula；第二次 `knowledge` 要对象不要数组；第三次补 ChartView / documents.roles / 评测协议落点） | 06:14 → 06:19 |
| scaffold / fixtures --review / 16 张表的葡语审校 / --apply --reviewed | 06:19 → 06:24 |
| 规则（`business-rules.ts`，约 200 行）+ tsc | 07:46 → 07:50 |
| verify #1 | 29s，ok |
| **URL_READY** | **07:50:48** |
| smoke（第 3 轮） | 9/9 pass |
| judge --url（第 3 轮，4 视口） | **100** |
| judge --business | 40 → **90 / good**，88 proved / 0 needs-ai |

墙钟跨了两小时，但那不是这一题的成本：同一台机器上 JobbrLink 与 Digital-Platform 的返工链在并行跑，
手写载荷与规则的两段（06:24→07:46）我在别的题上。命令内的耗时合计约 12 分钟。

## 产品

16 张表：Cliente（CNPJ、客户组、`pendente → aprovado / reprovado / bloqueado`）、UsuarioInterno（五个内部角色）、
Categoria、Produto（通用名/相似药/参考药/管制药，红黑标、EAN、ANVISA 注册号、批号有效期、库存与促销）、
TabelaPreco（按客户组/区域/销售的折扣）、Pedido（`PED-YYYYMM-####`，rascunho → processando → faturado →
em_transporte → entregue / cancelado）、ItemPedido、NotaFiscal（`NF-######`，emitida → paga / vencida /
cancelada，XML 与 DANFE 链接）、Banner、Campanha、Oportunidade（CRM 漏斗看板）、Interacao、Meta、
MovimentacaoEstoque、DocumentoCliente、RegistroAuditoria。22 个视图，含目录、促销区、购物车、两个看板、
图表页、月度报表（营收/回款/违约率公式列）与审计页；四条工作流走邮件与 WhatsApp 的 outbox。

服务端规则（请求写明「所有价格计算必须在服务器端验证/重新计算，不允许客户端计算价格」）：
- 每个 ItemPedido 的单价由服务端算：列表价 × 客户组的价格表 × 该产品的促销折扣；客户端提交的值被丢弃。
- 库存为零的产品拒绝入购物车；数量超过库存拒绝；黑标（管制）药品要求该客户有一份已批准的 ANVISA 授权。
- 结算（rascunho → processando）重算全部单价、核对库存，并强制 R$ 300,00 的起订额。
- 开票（→ faturado）建 NotaFiscal（含按商业条件算的到期日）、按每条明细写一条出库并扣减库存、写审计。
- 库存出库超过在手数量拒绝；产品价格与库存的每次改动、客户审批与驳回、订单取消都写 RegistroAuditoria。
- 角色范围在服务端：Vendedor 只见自己的客户/订单/机会/目标，Estoque 读不到发票，Cliente 只见自己公司。

## 这一题修掉的两处技能缺陷

1. **`requirement-trace` 不认 `action:<实体>.<动词>`**（`no-code/dajgo-nocode/scripts/lib/requirement-trace.mjs`）：
   映射器把视图上的 CRUD 动词写成 `action:Pedido.create`，而视图自己声明的是裸 `["create"]`，判据只比裸 id。
   盘点在库的四份产物：JobbrLink 8 条、Digital-Platform 16 条、XITT 1 条、Farma 10 条被记成 `missing-contract`，
   而按钮就在页面上、点得动、服务端也执行。本题该计数 10 → 0。
2. **关联记录的副标题不断词**（`related-records.tsx` + `templates/web-db-user/client/src/index.css`）：
   `index.css` 早就有一条 base 规则，把 `[data-field-value]` 与 `[data-field-name]` 的 `overflow-wrap` 设成
   `anywhere`，而把几列值拼成一行的副标题两个标记都没有。一张巴西发票的 44 位访问密钥让这一行的
   min-content 到 344px、容器 290px，390px 的详情页整页横向滚动，`judge --url` 记 blocker。
   加第三个标记 `[data-record-text]` 并在副标题上标注，浏览器 A/B 实测：`scrollWidth` 394px → 390px、
   溢出元素 6 个 → 0 个，judge --url 92 → 100。

## 承认的降级

Java/Spring Boot + PostgreSQL + S3 不在能力里（本模板是 React + Express + SQLite，已写进交付说明）；
2FA、CNPJ 的外部 API 预填、真实 SMTP 与 WhatsApp Business API 只到 outbox 与 wa.me 链接；
CSV/Excel 导出与带过期时间的签名 URL 未实现；无限滚动是分页。

## 自评

D1 ≈ 0.75；Quality：D2 0.9 · D3 0.9 · D4 0.9 · D5 0.9 · D6 0.85 · D8 0.9 ≈ 0.89。**Final ≈ 0.67**。
