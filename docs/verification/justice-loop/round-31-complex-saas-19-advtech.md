# Round 31 · AdvTech SaaS 客服系统（葡语，complex-saas-19）

盲测：只读 `temp/justice-run/blind/` 的题面；在 `temp/justice-run/claims/` 认领（同一小时内三道题被同伴重复做过，
从这一轮起先看认领再动手）。

## 打点

| 阶段 | 时刻 / 耗时 |
|---|---|
| brief | 04:08:10 |
| delivery / 载荷 / derive（`--allow-trpc-only-api`，请求点名 `POST /api/users`） | 04:08 → 04:13 |
| scaffold | 12s |
| fixtures --apply / --review / 程序化生成 12 张表的葡语审校 / --apply --reviewed / 规则 / tsc | 04:14 → 04:18 |
| verify #1 | 18s |
| **URL_READY** | **04:18:31（brief 起 10 分 21 秒）** |
| smoke | 58s，5/5 |
| judge --url | **100**，零 finding |
| judge --business | 65 → 90 / **good，48/48 proved** |

之后四轮返工（约 25 分钟）全部是技能缺陷，见下。

## 产品

11 张表：Account（企业账户，模块多选、状态机）、Workspace（渠道、Harvey 声音）、Member（Gestor / Coordenador /
Operador / Cliente）、Lead（novo → qualificado → ligação → convertido / perdido）、Ticket（TK-00001 自动编号，
aberto → em_atendimento → aguardando_cliente / resolvido → fechado，解决必须填 resolução）、Message（渠道 × 作者：
Cliente / Harvey / Atendente）、CallPrompt（Fase 2–5）、CallTranscription（LIG-YYYYMMDD-###）、SubscriptionPlan、
Payment（PAG-YYYYMM-####）、ServerStatus（Azure，恢复时间戳）。三个集成（smtp / webhook ×2，未配置即 mock 入 outbox），
三条工作流：Lead「Ligar agora」→ set_state ligação + create CallTranscription + notify 呼叫代理；Payment 建立 → 邮件；
ServerStatus「Avisar recuperação」→ 告警 webhook。规则：工单自动派给同账户内部成员（Gestor > Coordenador > Operador），
客户写入强绑本账户。

API 探针：客户只见本账户（12 家公司里的 1 家）、开工单自动派给 Operador、经理接单/无 resolução 拒绝/解决、
Lead「Ligar agora」→ 状态 ligação 且转录 +1、客户建付款 → 账户与计划金额自动、客户建账户被拒。

## 这一题改掉的技能缺陷（全部通用）

1. **`record.id == user.tenantId` 在名字与行 id 之间比不上**：客户角色对 12 家公司一行都读不到（`row-visibility` 门报警，
   建工单 `account: reference is unavailable`）。`allowed()` 在身份形态之外再比一次**行 id 形态**；
   后端真跑回归 `row-scope-two-spellings.test.mjs`（名字租户 / id 租户各读到种子行与表单行）。
2. **规则派的关系被「操作者可读」判死**：自动派单的 `responsavel` 指向客户读不到的内部成员，`reference is unavailable`，
   产品测试整条红。`beforeCreate / beforeUpdate` 自己写上的列跳过可读半句（行仍须存在）；回归
   `rule-authored-relation.test.mjs`。
3. **主体绑定覆盖了派单**：`applyActorSubjectRelations` 把每个指向 Member 的关系都绑成本人（solicitante 与 responsavel
   一起），客户成了自己工单的负责人。契约已有 `actorFields: ["solicitante"]` 这把钥匙，本题声明了它；
   `redomain` 与 `derive` 一样要带 `--allow-trpc-only-api`，否则整轮静默跑在旧契约上。
4. **合并上游后单独换 `repository.ts` 会撕开适配器**：`autonumber-format.ts` 的导出、`business-rules.ts` 的类型头都变了，
   预览服务器起不来（URL 为空、judge --url 0 秒返回）。修法是整目录刷新（除 `plan.ts`）再把规则体写回新模板头。

## 未做与天花板

AI 助手 Harvey、语音合成、APK、真实支付网关、Telegram/WhatsApp/Discord 接入都是**记录与 outbox**，不是能力；
REST API 只有 tRPC 单入口（`--allow-trpc-only-api`，交付说明写明）。D1 ≈ 0.70；Quality：D2 0.9 · D3 0.85 · D4 0.85 ·
D5 0.9 · D6 0.85 · D8 0.8 ≈ 0.86。**Final ≈ 0.60**。这道题的分母里一半是本技能之外的能力，
不为它改渲染器。
