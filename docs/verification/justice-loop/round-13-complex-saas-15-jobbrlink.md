# Round 13l — complex-saas-15 JobbrLink 求职与工地管理 SaaS

- 状态：**已完成一轮**（盲测生成 → 五角色浏览器实操评分 → 一处生成器缺陷修复），2026-09-06；车道 `justice-r15`
- 运行根：`/tmp/r15-jobbr/app`；输入在 `docs/verification/justice-loop/inputs/complex-saas-15-jobbrlink/`，`rebuild.sh` 全量重建 40 秒
- 协议：同 round-13；**法文界面**（请求点名 fr/en）+ `translations["en-US"]`（上游同晚新增的门要求：声明 `languages` 就要带全量翻译），载荷手写（12 实体 / 9 生命周期 / 5 角色 / 13 视图 / 1 份 PDF 版式）
- 选题理由：五个评测角色（三个账号表角色分别落在 Employee / Subcontractor / Contact 三张表上）+ 一条「签名后自动算收件人并模拟发送」的跨实体规则 + Kanban 形态

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 05:19:33 → 05:20 | pack `tob/saas-dashboard` 20%，走 derive，locale 猜成 fr-FR ✓ |
| 载荷作者轮（法文）+ business-rules（~120 行） | → 05:22:30 | 3 min |
| derive 两次拒绝 → 修正 | 05:23 → 05:24:18 | ① `languages` 声明了却没有 `translations`（新门，给出形状）→ 90 条标签字典化译成英文；② 翻译键要用请求点名的标签 `en-US` 而不是 `en` |
| scaffold / 播种 / 审校 11 分片 | → 05:26:30 | Invitation 因 email 必填不播种（空态） |
| verify → preview → **URL_READY** | **05:27:19（brief 后 7m46s）** | verify 当时两门红：fixtures（公司两列同值）、product-tests（生成器给日期标识加后缀） |
| 生成器修复 + 种子修正 + 重建 | → 05:33 | 见下 |
| smoke / judge --business / judge --url | 64s / 9s / 65s | **ok 5/5**（38 条流程抽 5）/ 50 disqualified（结构性）/ **100** |

## 评分（自评，五角色浏览器实操，全部有 readback）

黄金流程十步里能走通的：**Manager**（Luc Bergeron）落 `/dashboard`，语言切换器可见（fr / en）；「Chantiers」新建 → 客户、地址、日期，contremaître 自动绑定为本人，状态 brouillon（有 Supprimer）→「Planifier」→ planifié（Supprimer 消失，只剩 Terminer / Annuler / Archiver）；「Feuilles de temps」FT-0001（Prête à signer）→「Signer (client)」→ 必填签名人姓名 + 邮箱 → 状态直接到 **Envoyée**、签名时间与发送时间盖章，「Envois de relevés」多一条：`Client · Marie-Ève Tremblay <…> (défaut) / Administrateur · direction@belvedere.ca / Sous-traitant · Plomberie Dubois & Fils <…>`（Beta：只显示不发送）；FT 详情「PDF」两步对话框含逐日明细与工人分组。**Employé standard**（Amélie Roy）：导航只有 5 项，开 `/clients` 被拒；新建日工时 → 记录落地。**Contact client**（Marie-Ève）：只见工地与工时表，可对 Prête à signer 的 FT-0012 签名。**Sous-traitant**（Plomberie Dubois）：只见工时表、发送记录、外包员工、自己的档案。**Owner**：Kanban 四列 A faire 3 / Temporaire 1 / En cours 2 / Terminée 2，卡片带 Commencer / Mettre en attente / Terminer；企业设置 4 家。

| 维度 | 分 | 主要扣分 |
|---|---:|---|
| D0 | 0.95 | 1 minor：Invitation 页面开局空态（email 必填实体不播种） |
| D1 | **0.67** | 23 条等权：0 —— 反馈表单、Guide bêta 清单；0.3 —— 公共注册页、planifié 自动生成周次工时表、移动端图标网格、Beta 横幅 + 浮动按钮、Owner 自动成为员工；0.6 —— 翻周、工时网格 / 批量应用、邀请链接 |
| D2 | 0.79 | 图标网格仪表盘、工时网格是渲染器没有的形态 |
| D3 | 0.85 | HANDOVER 五账号；自带测试真断言（本轮修好） |
| D4 | 0.96 | |
| D5 | 0.97 | 员工开客户页被拒、五账号落点 ✓ |
| D6 | 0.89 | 工地状态机 ✓、签名 → 收件人 → 模拟发送 ✓、关系正确 ✓；邮件适配层只有 MailLog |
| D8 | ≈0.85 | judge --url 四视口 100 |
| Quality | 0.88 | |
| **Final** | **≈0.56** | 剩余在公共注册、周次自动生成、Beta 支撑件三处 |

## 本轮修的技能缺陷（可泛化）

19. **生成的行为测试给日期标识列加后缀**（`compile-database-provider.mjs`）：`primaryFieldRepeats` 的 `workDate`（date）被写成 `"2026-08-03" + probeSuffix()`，`field-values` 按类型拒「Date doit être une date」，rollup 探针红在一份算术正确的产品上；`product-tests` 门整份红。现在 date / datetime / timestamp 标识按天步进（`probeDateStep`），仍是合法 ISO 日期。`new-sKills/tests/generated-probe-values-obey-field-types.test.mjs` 增一条。

## 载荷层记下的坑

- `languages` 现在要求 `translations`（`{ <tag>: { entities: { <E>: { label, fields } }, views, navigation } }`），键用请求点名的标签（`en-US`，不是 `en`）；90 条标签的英文字典 3 分钟写完。
- 关系列的**显示字段**按「名字样」启发式选：Timesheet 的 `signerName`（标签「Nom du signataire」）压过了编号 `number`，MailLog 里「Feuille de temps」一列印出签名人；改标签为「Signataire (client)」并把字段名改成 `signedBy` 即可（[[identity-is-not-display]] 一族）。
- 邮件必填的实体（Invitation）不播种 → 页面空态 + mutation-readiness 警告；需要种子就别把 email 设必填。
- 种子里 `ownerEmail == adminRecipients` 会被 fixtures 门判「一个值抄进两列」。

## 未修积压

1. 公共「Créer un espace entreprise」注册页与首用户成为 Owner：账号表角色没有自助注册 / 建租户的声明位。
2. planifié 时自动生成周次工时表：需要 `record_transitioned` 工作流的「按日期区间循环创建」步骤。
3. 工时网格（行 = 工人、列 = 日）与批量应用：渲染器形态之外。
4. `judge --business` 在有 capabilityGap 的请求上结构性 disqualified（同 13g–13k）。
