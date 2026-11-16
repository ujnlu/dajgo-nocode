# Round 23 · frappe-complex-09 farma-b2b 药品分销 B2B 电商（pt-BR）

盲测协议：URL 生成前只读 PRD 块；rubric 在 URL_READY 后切出。工作区 `wt-justice-lr01`，产物根 `/tmp/jt-farma/app`，手写件镜像 `~/lhs/jt-artifacts/farma/`。

## 1. 计时

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief + delivery 决策 + draft | ~3 min | delivery 决策两次被拒（证据段 purpose/mode 规则），第三次存上 |
| 手写 payload（16 实体/34 视图/2 动作/6 工作流/2 文档，葡语） | ~7 min | derive 三轮：外部 REST 需 `--allow-trpc-only-api`；`avg`→`average`；视觉 token 名 |
| scaffold（redomain）+ fixtures 审校 16 分片 | ~8 min | `--apply --reviewed` 被 **校验器假阳性** 挡住（见 §3.1） |
| 钩子 + 验收测试 + verify + preview | ~4 min | vitest 内存库无种子，测试改为自建数据 |
| **brief→URL_READY** | **24m54s**（03:50:53→04:15:47） | 超过 20 min 目标、在 30 min 上限内 |

## 2. 盲测与自评（rubric D1 23 条等权 0.0435）

| rubric | 实测 | 自评 |
|---|---|---|
| D1.1 注册→CNPJ 校验→待审批→通知 | 服务端校验 CNPJ 校验位、LGPD 必选、创建即 pendente + 邮件通知 + 审计（测试）；**访客打不开注册页**（见 §3.2，未修） | 0.5 |
| D1.2 审批后可登录浏览；未登录看不到产品 | 审批迁移 + 通知；未登录只有 Destaques | 0.85 |
| D1.3 卡片目录：图/名/规格/实验室/价/促销/库存徽章 | 表格列表含图片、促销价、可用性徽章；不是卡片栅格 | 0.6 |
| D1.4 六维筛选 | 治疗类别/实验室/类型/分级/促销/可用性下拉，无价格区间 | 0.8 |
| D1.5 搜索自动补全（名/成分/EAN） | 列表搜索覆盖文本列；无自动补全 | 0.5 |
| D1.6 详情：说明书/ANVISA/规格/批号/有效期/折扣价 | 详情弹窗 + `/produto/:nome` 全部字段；客户折扣价只在购物车项体现 | 0.7 |
| D1.7 购物车持久化 + 最小订单 | 服务端购物车（Pedido carrinho），R$300 最小额拒绝（探针+测试） | 1.0 |
| D1.8 管制药品额外文件 + 合规警报 | 无已批准 AFE 的客户加入 Rivotril 被拒并提示（测试） | 0.9 |
| D1.9 首页轮播横幅由后台管理 | Banner 实体 + Destaques 图片列表；无轮播 | 0.6 |
| D1.10 促销区域 → 折扣规则 | Promoções 页 + Promocao 规则实体 | 0.8 |
| D1.11 类别内二级横幅 | Banner.posicao=「Secundário na categoria」+ 类别；不在类别页内渲染 | 0.4 |
| D1.12 浮动 WhatsApp wa.me 按钮 | 只有 support 文案里的 wa.me 链接文本 | 0.2 |
| D1.13 资料页公司数据 | Dados da empresa 一行全字段 | 1.0 |
| D1.14 发票历史 + XML/DANFE 下载 | Faturas 列表含 xml/danfe file 列；种子无文件 | 0.6 |
| D1.15 订单历史 + 状态 + 追踪 | Meus pedidos：状态/运输商/追踪码 | 1.0 |
| D1.16 支付数据：条件/未付/额度 | 资料页 limite / faturas em aberto(rollup) / crédito disponível(formula) | 0.9 |
| D1.17 上传必要文件 | Documentos 页新增（file 字段） | 0.85 |
| D1.18 收藏 / 重复订单 | Favoritar 动作 + 复购清单标记；无「重复上次订单」 | 0.6 |
| D1.19 改密 / 多用户 | 改密控件出厂有；无多用户 | 0.3 |
| D1.20 销售报告 | Painel：畅销（unidadesVendidas）、ticket médio、按类别图 | 0.7 |
| D1.21 销售人员绩效 | Metas（目标 vs 实际 + 达成率）+ 按销售员销售图 | 0.7 |
| D1.22 财务报告 | 收入/违约金额指标；无平均收款期 | 0.6 |
| D1.23 可启动 | HANDOVER + 6 账号 | 1.0 |

D1 ≈ 15.9/23 = **0.69**。D2 ≈ 0.85；D3 ≈ 0.95（4 条验收：CNPJ/LGPD/审批审计、购物车定价/断货/管制、结算重算/最小额/库存/开票/付款、销售员数据范围/角色拒绝/价格审计）；D4 ≈ 0.9（六个角色，服务端行级范围）；D5 ≈ 0.85；D6 ≈ 0.7；D8 ≈ 0.9。Quality ≈ 0.87；D0 = 1.0。**Final ≈ 0.60**。

内部判据：smoke 2/2（授权探针 banked 11）；`judge --business` 75/disqualified —— 88 条里 85 条 proved（验收测试绑 19 条：注册/审批 5、订单流转 3、角色授权 9、管理操作 1、目录 1），剩 3 条无法用测试证明的散文：「响应式 Web 商店 + 管理面板」「导出 CSV/Excel + 图形化」「界面干净、大量产品图」；`judge --url` 四视口 98/100（唯一 major：「Dados da empresa」桌面端只有一行，下半屏空白）。

## 3. 发现与通用修复

### 3.1 校验器把「Ativo no catálogo」当图片列（已修，skill 源码）
`generation-governance.mjs` 的 `IMAGE_FIELD` 无词界，`catálogo` 里的 `logo` 命中，布尔列全 `true` 被判「requires distinct media across initial records」，报错还指着布尔列。改为 `(?<![\p{L}\p{N}])…(?![\p{L}\p{N}])`（JS 的 `\b` 只认 ASCII，`á` 前也算边界，所以不能用 `\b`），补 imagem/imagen/foto/bild 等词，声明为非媒体类型的列一律不算，`image` 类型直判。新增测试 `image-field-name-needs-boundaries`。

### 3.2 自助注册在评测态不可达（协议使然，报告）
评测交付协议要求 `/login` 登录，passcode 态下匿名访问任何路由都 302 到 `/sign-in`（匿名探针实测 `/cadastro` `/destaques` `/catalogo` 三条都跳转），所以 `visitante` 角色和它的 `cadastro` 表单根本轮不到；探针里看到的「Sem acesso」其实是上一个 cliente 会话的 cookie 没清干净——cliente 对 Cliente 没有 create，被 `viewReachableBy` 正确拒绝。产品层面注册只能由内部用户（administracao/diretoria）代建并审批；rubric D1.1 因此记 0.5。候选改动：passcode 态放行 `defaultRole` 可见的 create-mode 表单（自助注册/线索表单是消费站常见形状），需要服务端 sign-in 闸门配合，本轮不动。

### 3.3 其它
- `queries[].where` / `roles` 包装 / `avg`→`average` / 视觉 token 名（canvas/surface/text/accent/border）这些载荷硬约束再次各花一轮；`payload-help` 已记 token 名，`average` 未记。
- vitest 的内存库**不带种子**：验收测试必须自建数据（上一题的测试只用相对计数所以没暴露）。
- `NO_REQUIREMENT_STATED` 新增「建议技术栈」「不改变业务语义」两句样板（语料各出现数十次）。
