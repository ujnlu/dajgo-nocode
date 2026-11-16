# Round 21 · complex-saas-27 · 123can.de 在线处方管理平台

盲跑 PRD（`temp/justice-run/blind/complex-saas-27__123can.de在线处方管理平台.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；
评价标准在 URL 出来之后才读。运行根 `/tmp/jt-123can`，URL `http://127.0.0.1:4335`。

## 计时（首个 URL 6m46s）

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief | 1s | |
| delivery（decision.json 标注） | 35s | 人工标注 span 的 purpose/mode |
| payload 编写 | 71s | 7 实体、3 角色、12 视图、4 工作流、1 提醒、1 文档版式 |
| derive | <1s | 报 OWNERSHIP_SCOPE_MISSING / PLACEHOLDER_FIELDS 等 warn |
| scaffold | 17s | |
| fixtures --review --split + 回填 + --apply --reviewed | 84s | 未审校的 `--apply` 被 Pharmacy 重复记录挡住 |
| verify | 32s ×2 → 11s | 第 1、2 次红在 echoesLabel 误判（"Bären-Apotheke"），修 forge 后绿 |
| **URL_READY** | **T0+406s** | |
| smoke | 46s | 首轮 1 fail（delete Patient「页面无变化」），第二轮起全绿 |
| judge --url（4 视口） | 46s | 100 |
| judge --business | 15s | 75 / disqualified（1 needs-ai，见下）；smoke 全绿、judge --url 100 |

修复循环（不计入生成时间）：redomain ×3（stateField、subject 写法两次）、extend ×1、render ×2，每轮重建+闸门约 5–6 分钟。

## 抓到的通用缺陷 → 技能源码修复（commit 2866c254）

1. **一个实体两台状态机只画一台。** Order 有 `paymentStatus`(2 态) 与 `status`(7 态)，载荷没写 `stateField`，渲染器挑了先声明的
   paymentStatus：医生在行内/详情/看板任何面上都找不到「Rezept erstellen」，整条开方链路只剩看板拖拽，静态门全绿。
   - `derive-precheck`：新增 `NOCODE_LIFECYCLE_AMBIGUOUS`（warn）——两个带 transitions 的 status 字段且没写 `stateField`，附处置法。
   - 写了 `stateField: "status"` 之后按钮那一路对了，但列表过滤条、状态芯片、首页「待办与风险」仍拿 paymentStatus：
     `lifecycleOf` 与 `action-queue-band` 各自「挑第一台」。改为同 `lifecycleMachineFor` 一个顺序：视图点名 → 实体 `stateField` → 第一台带迁移的机器。
   - 第二台机器（付款）改用命令驱动：`actions` + `run_workflow` 一步 `set_state`。实测 set_state 触发了 `record_transitioned`
     工作流（邮件只发一次）与 business-rules 的 afterUpdate（自动派医）。
2. **判据把 `at` 当子串命中。** `mentionedFields` 用去空格的 normalized 文本做 `includes`，两个字母的日期字段 `at` 在
   「可按"Alle Status"筛选」的 `st·at·us` 里命中，报 `named filter field Appointment.at is not a filter`。
   拉丁 token 改按词界（只认 [a-z0-9] 为界，「按status筛选」照样命中）。30 个运行根 1488 条需求隔离 A/B（HEAD 副本 vs 工作副本）
   只改变本例 1 条，原因从 `.at` 变成 `.status`。
3. **echoesLabel 把连字符真名判成回声**（上一轮已提交 9d925fee）："Bären-Apotheke" 以标签 Apotheke 结尾被判「值回声标签」。
   连接符后的尾巴只在 head 含数字时才算回声。
4. **建单时第二台状态机逼人选状态**（commit 3a2583ac）。`status` 成为生命周期后，`paymentStatus` 在建单表单里变成必填的整段人生列表：
   「Bitte zuerst Zahlungsstatus wählen.」，而唯一诚实的答案是没有入边的 `zahlung offen`。`bornStatesOf` 把「起点是机器自己说的事实」
   推广到实体每一台带迁移的机器，两处建单面（弹窗、独立建单页）都接；实测建单直接 Hinzugefügt，zahlung offen/WARTEND 自动带上。
5. **评测账号的 subject.id 只认行 id**（commit 1eff7e42）。载荷作者 derive 时手里只有种子名（"Maria Schneider"），行 id 是播种时才生成的；
   `subject: { entity: "Patient", id: "Maria Schneider" }` 编译得过、门全绿、登录 401「That account is not available」。
   `evaluationAccountActor` 现在也认 `primaryField` 标识串（唯一命中才算，两位同名仍不可用，行 id 优先）。
   绑定之后 termin（Patient）只见本人 3 单，/patienten 拒绝；文档表仍全量（Document 只关联 Order，不关联 Patient）。

未修（记录在案）：
- 需求映射器把「管理后台：仪表盘统计、支付确认、订单列表（可按"Alle Status"筛选）、文档管理、医生分配、…」这一句 7 个功能的
  长句整体映射到 `view:termine / entity:Appointment`，于是「Alle Status」被拿去问 Appointment 的过滤器。映射在 forge 的需求抽取器
  （scaffold 时一次写定），改它需要按顿号切句再逐段映射，本轮不动；judge --business 因此停在 75/disqualified，外部评分不受影响。
- extend 加的命令不回写 payload.json，之后的 redomain 会静默丢掉它——已把命令并回载荷并记忆。

## 评分（按冻结 rubric；Final = D1 × Quality × D0）

D0 = 1.0（未发现核心 Bug：创建/流转/角色落点/刷新一致均实测；termin 主体绑定见 D1.14）。

| D1 条目 | 分 | 证据 |
|---|---|---|
| 仪表盘统计 | 0.85 | 真实计数+营收+「待办与风险」，但按月过滤（本月 2 / 全部 16）需读说明文字 |
| Webhook 支付状态 | 0.3 | 无 HTTP webhook 端点与 token；管理员命令「Zahlungseingang bestätigen (Webhook)」→ bestätigt → 自动派医/WARTEND |
| 支付确认邮件 | 0.85 | mock 邮件出站（收件箱可见「Zahlungseingang bestätigt: RZ-…」），只在付款确认时触发；非真实 SMTP |
| WARTEND 不发邮件 | 1.0 | 只有 paymentStatus 迁移触发通知 |
| 医生按容量自动分配 | 0.85 | `freeDoctor()` 按 dailyCapacity 与在办数；无空闲留 WARTEND；无容量分支未在浏览器实测 |
| 处方与药房选择 | 0.85 | 下单自动带首选药房；REZEPT ERSTELLT 前校验药房存在，`clinicConsultation && paperPrint` 跳过；无高亮 |
| PDF 生成（三份） | 0.6 | 详情有「PDF herunterladen」（处方版式）；医生信/用药计划无自动生成 |
| 患者端订单列表+文档数 | 0.85 | termin（Patient）绑定 subject 后 /auftraege 只见本人 3 单，有 DOKUMENTE 计数列；文档数偶尔滞后未验 |
| 支付页副标题+日期列 | 0.6 | EINGANG 日期时间列有；视图级副标题载荷不支持 |
| 「关闭」按钮 | 0.85 | 弹窗均为 Schließen；确认框仍有 Abbrechen |
| Alle Status 筛选 | 1.0 | 修 lifecycleOf 后过滤条为 Alle/WARTEND/…/STORNIERT 七态 |
| 首选药房检查与通知 | 0.6 | 检查+拒绝有；不存在时只拒绝不通知医生 |
| 病历不完整 | 0.6 | 首页「不完整记录」带；无 PDF 附件比对 |
| 角色隔离 | 0.85 | arzt 无管理动作；termin 无 /zahlungen、/patienten 拒绝、订单只见本人；文档表未按患者收窄 |
| 标准化部署 | 0.0 | 无 Dockerfile/compose |
| 带日期备份 | 0.0 | 无备份脚本 |
| 可启动+黄金流程可达 | 1.0 | HANDOVER.md，`npm run dev` |

D1 = 11.65/17 ≈ 0.685。

| 维度 | 分 | 依据 |
|---|---|---|
| D2 UX | 0.96 | judge --url 4 视口 100；导航按角色收窄 |
| D3 技术 | 0.65 | 无容器/备份；锁文件+HANDOVER 可复现；vitest 验收 3 条真断言 |
| D4 可靠 | 0.96 | 刷新一致；PDF 客户端秒出；拒绝有原因 toast |
| D5 安全 | 0.77 | 无 webhook token（0）；评测账号 3 个落点正确；口令仅在 plan |
| D6 领域 | 0.65 | 七态状态机+撤单；容量分配；药房规则缺通知；支付集成仅 mock 无适配层 |
| D8 UI | 0.70 | 渲染器默认水准；工艺/辨识度 0.5 |

Quality ≈ 0.79 → **Final ≈ 0.54**。天花板：真实 webhook 端点、三份 PDF 自动生成、容器化与备份脚本都不是 nocode 契约能声明的。
