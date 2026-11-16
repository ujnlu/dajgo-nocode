# Round 13d — frappe-light-b-plus-c-07 App Leripe · Gestão de Dependentes

- 状态：**已完成一轮**（盲测生成 → 浏览器实操评分），2026-09-05；车道 `justice-r15`
- 运行根：`/tmp/r15-leripe`，URL `http://127.0.0.1:4334`
- 协议：同 round-13；`prd-payload --draft` 拒绝（§3 没有「对象：字段」行），载荷手写
- 选题理由：持有者 / 依赖人两类账号表角色 + 依赖人只见自己一行（Dependent 没有指向自身的关系，用 `record.name == user.subjectId` 表达）+ 会话 180 分钟（`evalAccess.idleMs`）
- 产品语言：请求是中文写的巴西应用，验收句里全是葡语界面词（Adicionar Dependente / Meus Dependentes / Política de Privacidade & LGPD…），载荷用 **pt-BR 标签 + `requestTerm` 中文**，所有页面词表走 pt

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery / draft（拒绝） | 21:49:24 → 21:49:26 | pack `toc/app-promo-portal` 3% |
| 载荷作者轮（6 实体 / 3 生命周期 / 2 角色 / 8 视图 / 2 查询 / 2 工作流） | → 21:51:36 | 2 min |
| derive / scaffold / fixtures / 审校 6 分片 / apply | → 21:53:08 | scaffold 15s |
| verify → preview → **URL_READY** | **21:53:50（brief 后 4m26s）** | verify 37s |
| 补「我的资料」视图（Holder 无面 → judge 会判 unbuilt）→ redomain（种子携带）→ verify | → 21:55:23 | |
| 两个枚举列去掉 required + CPF 正则 → redomain ×2（第一次正则被 shell/JSON 双重转义写坏） | → 22:02:05 | |
| smoke / judge --business / judge --url | 39s / 17s / 36s | **ok 3/3** / 75 disqualified（6 needs-ai）/ **100** |

**brief → URL 4m26s**，全程含三次 redomain 约 13 min。

## 评分（自评，浏览器实操）

走通：`eval.role1@example.test` 登录落 `/dashboard`，瓦片「Meus Dependentes · 2」按查询计数、每页顶部横幅「Você pode adicionar de 0 a 5 membros…」；「Novo Dependente」表单含 Nome*、CPF*、Data de nascimento、E-mail、两个复选框（Usuário não possui email / Vincular ao meu perfil）、Titular 自动绑定本人；CPF 填 `12345` → 400「CPF tem um formato incorreto」表单内红字；填 `123.456.789-00` → 保存成功，行出现 `DEP-000007 · Inativa`，瓦片 2→3；同一 CPF 再建一位 → 允许（瓦片 4）；行内「Remover dependente」→ 确认 → 列表少一行、「Quarentena」页 1 行（status = Removido，`removedAt` 盖章）。依赖人 `eval.dependente@example.test`：导航只有 Painel / Minha carteirinha / Tabela de descontos / Rede credenciada / Política；「Minha carteirinha」只有自己一行（DEP-000001、持有者 Mariana Souza Lima）；`/lericoins`、`/dependents`、`/quarantine` 全部「Sem acesso」；隐私政策页 6 条文档。

| 维度 | 分 | 主要扣分 |
|---|---:|---|
| D0 | 0.857 | 3 minor：新建按钮叫「Novo」不叫「Adicionar Dependente」；计数是「4」不是「4/5」；仪表板默认停在有数据的 8 月 |
| D1 | **0.858** | 20 条等权：0.3 —— 复选框下的小字提示（无处声明）；0.6 —— 邀请邮件只进 outbox 不可见文案、数字卡新建后为 Inativa 需持有者手动激活（请求要「Nome+CPF 填完即激活」）、会话过期文案是通用句而非「Tempo expirado…」；其余 0.85–1.0 |
| D2 | 0.90 | judge --url 100 |
| D3 | 0.925 | |
| D4 | 0.90 | |
| D5 | 0.957 | 180 分钟由服务端 `idleMs` 强制；依赖人无邀请/无 Lericoins（403）；CPF 格式服务端拒绝、重复放行 |
| D6 | 0.86 | 数字卡不是「蓝色卡片」视觉，是表格行；隔离区是状态而非独立表（可追溯 ✓） |
| D8 | ≈0.85 | |
| Quality | 0.896 | |
| **Final** | **≈0.66** | 剩余是三条 UI 逐字项（按钮文案、N/5 计数、卡片视觉）与一条自动激活规则 |

## 本轮没有新的技能修复，但有两条可泛化的载荷教训

- **枚举列不要写 `required`，除非请求要求用户必选**：`dataStatus` / `inviteStatus` 写了 required，表单没有默认值，「仅填 Nome+CPF 保存」被自己的校验挡住（黄金流程第一步）。这类「系统维护的状态类枚举」应该 `required: false`，或由 workflow 盖章。
- **`validation.pattern` 在 shell → node → JSON 三层转义下极易写坏**：`\\\\d` 落到文件里成了字面反斜杠，服务端把所有 CPF 都拒了；用 `String.raw` 写再 JSON.stringify。

## 未修积压

1. 按钮文案 / 计数格式 / 卡片视觉这类逐字 UI 项没有声明位（`views[].createLabel`、metric 的 `of` 分母、EntityDetail 的「卡片」呈现）。
2. `record_created` 的 notify 只进 outbox，评审看不到邮件文案；`reminders`/`notify` 的 outbox 需要一个可读页面（与「审计日志可读」同族）。
3. 「Nome+CPF 填完即激活」：创建即到达某状态的规则，只能靠 `record_created` workflow 的 `set_state`，本题为保守没加（smoke 会对新建记录立即改状态敏感）。
