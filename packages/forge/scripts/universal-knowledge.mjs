// The sentences that stopped being industry knowledge once they were said 74 times.
//
// 416 packs carry 20,322 prose facts, and 37% of them are sentences appearing in more
// than two packs. `roles` holds 1,373 facts written 111 different ways; `authorityChecks`
// holds 402 written 29 ways. A rule that holds for a hotel, an audit log and a personal
// blog alike is not what an industry pack is for, and 74 copies of it crowd out the
// sentences that are.
//
// The 72 below appear in 15 to 74 packs each and account for 3,823 facts. Every one of
// them is now stated once in `renderInvariant`, which every run reads and which the
// `derive` path -- whose packs carry no prose at all by construction -- inherits for
// free. They are filtered out of forge's bundles here rather than deleted from
// `knowledge.json` or from the shared index, because `search-business-fragments.mjs` in
// manus-web-dev reads that same index and has no `renderInvariant` to inherit from:
// stripping it there would remove the rules without replacing them.
//
// What is NOT here is anything naming a pack's own views, entities, roles or rule ids.
// A sentence is only universal if it survives being read in someone else's domain, so
// `角色 admin 的职责...`, `\u201c首页\u201d 负责...`, `rule_AuditLog_assign_current_user` and the
// per-pack typography lines all stay in their packs however often they repeat. Four
// exclusion rules do that, and `tests/universal-knowledge.test.mjs` runs them over the
// corpus rather than trusting the list was curated correctly once.
export const UNIVERSAL_KNOWLEDGE = new Set([
  'acceptanceCriteria.applicationStates :: 加载状态应保留页面任务上下文。',
  'acceptanceCriteria.applicationStates :: 必须验收 empty 状态，保持业务上下文并给出符合权限的下一步。',
  'acceptanceCriteria.applicationStates :: 必须验收 empty 状态，保持当前业务上下文并提供符合权限的解释、恢复方式或下一步。',
  'acceptanceCriteria.applicationStates :: 必须验收 error 状态，保持业务上下文并给出符合权限的下一步。',
  'acceptanceCriteria.applicationStates :: 必须验收 error 状态，保持当前业务上下文并提供符合权限的解释、恢复方式或下一步。',
  'acceptanceCriteria.applicationStates :: 必须验收 loading 状态，保持业务上下文并给出符合权限的下一步。',
  'acceptanceCriteria.applicationStates :: 必须验收 loading 状态，保持当前业务上下文并提供符合权限的解释、恢复方式或下一步。',
  'acceptanceCriteria.applicationStates :: 必须验收 permission-denied 状态，保持业务上下文并给出符合权限的下一步。',
  'acceptanceCriteria.applicationStates :: 必须验收 permission-denied 状态，保持当前业务上下文并提供符合权限的解释、恢复方式或下一步。',
  'acceptanceCriteria.applicationStates :: 必须验收 ready 状态，保持业务上下文并给出符合权限的下一步。',
  'acceptanceCriteria.applicationStates :: 必须验收 ready 状态，保持当前业务上下文并提供符合权限的解释、恢复方式或下一步。',
  'acceptanceCriteria.applicationStates :: 权限拒绝必须明确且不能泄露受保护记录。',
  'acceptanceCriteria.applicationStates :: 核心业务区必须覆盖加载、空、失败和可用状态；每种状态说明当前发生了什么、保留哪些上下文以及可执行的下一步。',
  'acceptanceCriteria.applicationStates :: 空状态必须说明下一步。',
  'acceptanceCriteria.applicationStates :: 错误状态应说明原因和恢复方式。',
  'acceptanceCriteria.authorityChecks :: Navigation visibility, record access, mutation actions, and transitions must each resolve from the declared role contract.',
  'acceptanceCriteria.authorityChecks :: 切换游客、登录用户与运营角色，核对导航、记录范围、动作和状态流转均与声明权限一致。',
  'acceptanceCriteria.authorityChecks :: 切换游客、登录用户及声明角色后，逐项核对导航可见性、记录范围、字段读写、Action 和 transition；拒绝必须来自真实权限检查。',
  'acceptanceCriteria.authorityChecks :: 切换游客、登录用户和运营角色，逐项核对导航、记录范围、字段读写、动作与状态转换；权限拒绝须来自真实检查。',
  'acceptanceCriteria.authorityChecks :: 逐项验证所有记录读取、修改、状态迁移和 Action 均符合登录状态、角色、组织或本人归属范围。',
  'acceptanceCriteria.authorityChecks :: 逐项验证所有记录读取、创建、编辑、状态迁移和批量动作均符合登录状态、角色权限与本人归属范围；仅隐藏按钮不能算通过。',
  'acceptanceCriteria.criticalFlows :: A default role and an administrator role are present with explicit access rules.',
  'acceptanceCriteria.criticalFlows :: Each business-rule group is explicitly present even when the group is empty.',
  'acceptanceCriteria.criticalFlows :: Navigation points to declared views and administrative entries are role restricted.',
  'acceptanceCriteria.desktop :: 桌面端用真实鼠标和键盘完成关键流程，并检查任务密度、弹层、权限反馈与横向溢出。',
  'acceptanceCriteria.desktop :: 桌面端用鼠标和键盘完成关键旅程，检查层级、详情、弹层、焦点、错误恢复和跨页面上下文。无公开 Demo 时使用有下一步动作的业务空态。',
  'acceptanceCriteria.mobile :: 在 390 × 844 视口用真实触控完成关键流程，并检查折叠顺序、可达动作、弹层和横向溢出。',
  'acceptanceCriteria.mobile :: 在 390 × 844 视口用触控完成同一旅程，检查折叠顺序、固定动作、弹层、表单、返回路径和横向溢出。',
  'acceptanceCriteria.mobile :: 在 390 × 844 视口通过触控完成同一关键流程，检查折叠后的阅读顺序、固定动作、弹层、表单、返回路径和横向溢出；不能只依赖缩放后的桌面布局。',
  'designGuidance.industryAntiPatterns :: Do not expose administrative tables, synthetic personal records, or transaction histories on the public journey.',
  'designGuidance.industryAntiPatterns :: Do not lead with a giant marketing hero, empty KPI cards, or a generic dashboard detached from the work queue.',
  'designGuidance.industryAntiPatterns :: Do not use presentation to bypass owner scope, hidden actions, role checks, or declared state transitions.',
  'designGuidance.industryAntiPatterns :: 与行业任务无关的装饰指标',
  'designGuidance.industryAntiPatterns :: 内部实体名、字段名和 UUID',
  'designGuidance.industryAntiPatterns :: 通用 SaaS 仪表盘换色',
  'designGuidance.industryAntiPatterns :: 避免 通用 SaaS 仪表盘换色；与行业任务无关的装饰指标；内部实体名、字段名和 UUID；用统一 Hero、指标卡和通用列表替代行业任务拓扑；只换配色和字体却保留同一页面骨架。',
  'designGuidance.industryAntiPatterns :: 避免 通用 SaaS 仪表盘换色；与行业任务无关的装饰指标；内部实体名、字段名和 UUID；统一品牌栏加大标题首屏加指标卡加通用列表；只换颜色和字体却复用同一页面拓扑。',
  'designGuidance.industryAntiPatterns :: 避免展示不能支持业务判断或下一步动作的装饰指标。',
  'designGuidance.industryAntiPatterns :: 避免把内部对象名、字段名、标识符或权限表达直接暴露给最终用户。',
  'designGuidance.industryAntiPatterns :: 避免装饰性指标、空卡片、内部字段名和无业务下一步的占位内容。',
  'designGuidance.industryAntiPatterns :: 避免：与行业任务无关的装饰指标',
  'designGuidance.industryAntiPatterns :: 避免：内部实体名、字段名和 UUID',
  'designGuidance.industryAntiPatterns :: 避免：通用 SaaS 仪表盘换色',
  'designGuidance.responsivePrinciples :: Convert split workspaces into queue-first drill-in navigation while preserving filters and active state.',
  'designGuidance.responsivePrinciples :: Convert wide catalog or editorial regions into a single reading order without separating the primary action from its subject.',
  'designGuidance.responsivePrinciples :: Move secondary actions into an overflow menu while keeping the next authorized action visible.',
  'designGuidance.responsivePrinciples :: Turn dense tables into prioritized rows or cards; do not rely on horizontal scrolling for core fields.',
  'designGuidance.responsivePrinciples :: 宽屏可增加叙事与信任信息，但不得稀释主要内容和转化动作。',
  'designGuidance.responsivePrinciples :: 宽屏应同时保持工作负载、异常、记录上下文和下一步动作可见，避免大面积空白降低运营效率。',
  'designGuidance.responsivePrinciples :: 桌面端应利用宽度呈现任务上下文与相关对象，但核心字段和动作不能依赖横向滚动才能访问。',
  'designGuidance.responsivePrinciples :: 移动端保持发现、信任与转化动作在单一阅读顺序中，个人或交易入口必须先完成认证。',
  'designGuidance.responsivePrinciples :: 移动端将多栏工作台折叠为队列优先的钻取流程，保留筛选、当前状态和下一项获准动作。',
  'designGuidance.responsivePrinciples :: 窄屏应从任务队列进入详情，保留筛选、当前状态和下一项授权动作，核心字段不得依赖横向滚动。',
  'designGuidance.responsivePrinciples :: 窄屏应把发现、比较与转化保持为单一阅读顺序，主体内容和主要动作不得分离。',
  'industryKnowledge.businessRisks :: Presentation must not widen entity visibility, owner scope, action authority, or declared state transitions.',
  'industryKnowledge.businessRisks :: 主要风险是跳过状态守卫、必填证据、角色限制或关系完整性；所有变更必须通过声明动作和状态流转执行，并保留失败原因。',
  'industryKnowledge.businessRisks :: 字段校验、唯一约束、状态迁移条件、Action 权限和 workflow 副作用必须共同成立，不能只实现可视层流程。',
  'industryKnowledge.businessRisks :: 状态流转、关键字段校验和关系完整性必须由业务合同约束，不能仅依赖页面按钮是否可见。',
  'industryKnowledge.businessRisks :: 重点防止越权访问、重复提交、绕过状态转换、关系上下文丢失，以及把演示内容误当真实个人或交易数据；失败要保留上下文并可恢复。',
  'industryKnowledge.permissions :: 公开浏览与受保护提交分离；本人记录按 owner scope，运营动作按角色授权，不能以隐藏按钮代替真实权限检查。',
  'industryKnowledge.permissions :: 认证和读取范围以 app.auth、app.roles 与 app.rules 为事实源，前端可见性不能替代服务端授权。',
  'industryKnowledge.permissions :: 读取、创建、修改、删除、状态流转和导出必须由认证、角色、记录范围与业务规则共同裁决；隐藏入口不能替代权限检查。',
  'industryKnowledge.privacy :: Operational records require authenticated roles and preserve declared record and action authority.',
  'industryKnowledge.privacy :: Public discovery remains read-only; submitted or personal records require create-only or owner-scoped grants.',
  'industryKnowledge.privacy :: 公开目录与个人提交必须分开：公开内容默认只读，个人、预约、订单、申请或交易记录在登录后按本人范围访问，演示数据不得伪装成真实个人记录。',
  'industryKnowledge.privacy :: 公开目录默认只读；个人、预约、订单、支付、患者和其他交易记录必须登录后按本人归属范围读取。',
  'industryKnowledge.privacy :: 公开目录默认只读；个人资料、预约、订单、申请、支付和消息不预置虚假记录，也不默认公开。搜索、详情和导出沿用字段与记录级权限。',
  'industryKnowledge.privacy :: 公开目录默认只读；预约、申请、订单、个人资料等记录必须在登录后按本人范围读取和变更。',
  'industryKnowledge.privacy :: 即使没有显式敏感字段标注，也不得把个人、预约、订单、支付或运营审计记录默认公开；公开目录与本人数据应分开建模。',
  'industryKnowledge.privacy :: 演示记录仅用于隔离验收；真实交付必须按数据分类、角色与记录范围保护个人、交易、合规和运营敏感信息。',
  'industryKnowledge.privacy :: 运营记录应按组织、团队、角色和记录范围授权，导出中的演示数据仅用于离线参考。',
  'industryKnowledge.roles :: Content Manager承担与其职责相符的查看、处理和协作任务。',
]);

/** Whether a prose row is one of the rules `renderInvariant` now states once. */
export function isUniversalKnowledge(section, text) {
  return UNIVERSAL_KNOWLEDGE.has(`${section} :: ${text}`);
}
