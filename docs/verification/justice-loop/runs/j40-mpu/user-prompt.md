# MPU OS - 企业内部操作系统

## 1. 产品目标与范围
构建一个企业级内部操作系统，整合 CRM、ERP、工作流、文档管理、权限治理、运行时监控与 AI 辅助决策，支持多分支机构、租户隔离、安全合规，通过 AI 助手实现模块化升级和架构治理，最终发展为可配置的模块化企业操作系统。

## 2. 用户、场景与交付形态
超级管理员（ULTRA_ADMIN）、管理员（SUPER_ADMIN）、域管理员（DOMAIN_ADMIN，如销售、治疗、教育、财务、审计、修订）、团队领导（TEAMLEITER）、标准用户（STANDARD_USER，如销售员、治疗师、教育者、财务、审计员、修订员）、客户门户（KUNDENPORTAL）、AI 系统（KI_SYSTEM）；以及更细分的销售（Sales）、闭单（Closer）、履行（Fulfillment）、治疗师（Therapeut）、财务（Finanzen）、总经理（GF）、合作伙伴（Partner）等角色。

## 3. 核心对象与关系
核心实体：Customer（客户，含状态、分支、租户）、Lead、Auftrag（合同）、Document（文档，含版本、类型、客户关联）、ModuleInstance（模块实例）、TimelineEvent（时间线事件）、ActivityLog（活动日志）、InternalComment（内部评论）、FollowUpTask（跟进任务）、WeeklyCareStep（每周护理步骤）、ProgramDurationProfile（程序时长配置）、AbstinencePhase（禁欲阶段）、Payment（支付）、Location（地点）、User（用户，含角色、分支、主体类型）、PermissionMatrix（权限矩阵）、AuditEvent（审计事件，不可变）、Consent（同意，版本化）、WorkflowDefinition（工作流定义）、AutomationRule（自动化规则）。敏感度级别：OEFFENTLICH、INTERN、VERTRAULICH、ART9_SENSITIV、KRITISCH。

## 4. 端到端核心流程
MPU 核心流程：Lead → Auftrag → Vollmacht → Aktenanforderung → Aktenanalyse → Maßnahme → Therapie/Beratung → Abstinenz → MPU Prüfung → Nachsorge。支持四种接入路径：Lead Intake、Direktabschluss Vertrieb、Bestandskunden Import、Social/Ads Intake。文档生命周期：上传→存储→元数据→权限→版本化→审计→预览/下载。权限治理配置：角色分配、分支分配、可见性矩阵、资源访问控制。AI 操作助手识别瓶颈、优化流程。

## 5. 功能模块
用户登录与仪表盘、CRM 客户管理、管道/Kanban、任务管理、日历/资源智能、知识库、审计日志、角色与权限管理、设置、运营 UX 整合（FocusMode、AdaptiveWorkspace 等）、语义搜索与运行时搜索、文档操作层（上传、版本、OCR、AI 摘要、缺失检测）、AI 操作助手（瓶颈检测、流程优化、团队负载分析）、性能与可扩展性优化、多地点/组织管理、生产安全与运维（备份、恢复、事件日志、环境隔离）、移动运维体验、系统健康检查、生产安全中心、权限治理构建器（视觉矩阵、无代码配置）、工作流引擎、自动化引擎、客户域模块（Lead、Auftrag、Fulfillment、Aktenstatus、Maßnahme、Therapie、MPU Beratung、Abstinenz、Finanzen、Nachsorge）、包工作室（Package Studio）、AI 模式与代理角色基础。

## 6. 状态、规则、权限与异常
核心实体：Customer、Lead、Auftrag、Document、ModuleInstance、TimelineEvent、ActivityLog、InternalComment、FollowUpTask、WeeklyCareStep、ProgramDurationProfile、AbstinencePhase、Payment、Location、User、PermissionMatrix、AuditEvent、Consent、WorkflowDefinition、AutomationRule。敏感度级别：OEFFENTLICH、INTERN、VERTRAULICH、ART9_SENSITIV、KRITISCH。所有操作需持久化并产生审计事件；文档版本化，权限控制；风险升级按级别触发不同动作；客户门户可见性规则过滤内部数据。

严格 RBAC/ReBAC，角色层级明确，权限原子覆盖位置、域、资源、动作、可见性、工作流、自动化、KI。租户隔离通过 JWT 强制，客户门户 session-bound，零枚举。敏感数据需额外同意与审计。

## 7. 页面与信息架构
本维度未由用户明确约束，由 Builder 在不改变已确认目标、角色、对象、流程和规则的前提下自主设计；不作为需求验收项。

## 8. 非功能、体验与外部依赖
德语优先；重启稳定、持久化；幂等种子；回归测试基线严格；性能优化；安全规则不可变；架构不可变，加法迁移；真实证据驱动验证；单任务、单次提交。

## 9. 验收场景与评测入口
本维度未由用户明确约束，由 Builder 在不改变已确认目标、角色、对象、流程和规则的前提下自主设计；不作为需求验收项。

## 评测交付协议（非业务需求）
以下账号仅用于确定性评测，不属于用户新增业务诉求。交付时必须预置账号与对应 mock 数据。

登录入口：`/login`

| 角色 | 登录标识 | 密码 | 预期落点 | 演示数据 |
|---|---|---|---|---|
| 评测用户 | `eval.role1@example.test` | `EvalOnly!2026` | `/dashboard` | 预置仅用于验收的 评测用户 mock 数据，覆盖本题核心流程；不含真实个人或生产数据 |
