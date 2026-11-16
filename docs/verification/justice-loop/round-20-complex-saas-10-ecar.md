# 第 20 轮 · complex-saas-10 Cotações ECar（汽车零件报价系统）

- 盲跑：只读 PRD（第 4–5 个 `====` 之间），URL 就绪后才读标准
- 选题理由：未跑过、未被占用；多城市隔离 + 三角色 + 计算器推演 + 批量购买 —— 压在租户过滤、自动编号与 business-rules 钩子上
- 运行输入：`runs/j20-ecar/{prd.md,decision.json,payload.mjs,payload.json,plan.mjs,business-rules.ts,business-rules.test.ts}`

## 生成打点（brief 04:00:41 → preview 04:09:46，9 min；含 3 轮 redomain 与手写计划）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 04:00:41 → 04:01:35 | 包 `toc/toc-storefront` 只盖 11/138 → derive |
| 载荷作者轮 | → 04:02:57 | 6 实体（User / Supplier / Quote / QuoteItem / CalculatorScenario / DailySummary）、3 角色（admin/it `access:*`，sales 以 User 为主体、`tenantField: city`）、12 视图、6 查询、rollup ×3 + formula ×2、validation `销售价不得低于成本` |
| derive / scaffold | 04:02:58 / 04:03:27 | derive 一次过（4 条 warn） |
| fixtures | 04:03:27 | 被挡：DailySummary 两行只差标识、login/description 占位 → 手写计划（6 用户 / 8 供应商 / 12 报价单 / 36 项目 / 4 推演 / 5 总结） |
| redomain ×3 | 04:05 / 04:07 / 04:09 | #1 validation `effect.refuse` 要写成字符串；#2 sales 要能读 User 名字（探针「owner: reference is unavailable」）+ 标记已采购工作流；#3 **owner 关系改成文本** —— 关系指向账号主体实体 User 时，创建探针以 admin 身份写 Quote 也报 `owner: reference is unavailable`（运行时把指向主体实体的关系当成要绑定的身份），改成文本列即过 |
| verify#3 / preview | 04:09:42 / 04:09:46 | ok |
| 读标准后再改一轮 | 04:17 → 04:19 | 综合费用率默认 20、最低建议价值列、**按城市分区的编号**（技能修复 1）；verify#4 被自己的规则测试挡（formula 空操作数 → 净利润空）→ 运费/税缺省 0 |

## 技能修复（worktree `justice-r14`）

1. **自动编号按列分区 + 前缀模板**（adapter `autonumber-format.ts` / `repository.ts`，`payload-help`，测试 +1）：同伴同一小时里实现了 `autonumberFormat.scopeBy`（按记录字段分区，关系列按目标归一），合并时取上游实现，叠加本分支的前缀模板 —— `{ prefix: "{city}-", scopeBy: "city" }` 让两个分区各自从 0001 起而主字段值不撞车（`Macaé-0001` / `Piracicaba-0001`）。原来的 `scope` 是「几个实体共用一条序列」——请求「按城市独立编号序列」声明它拿到的是一条全局序列（实测 COT-0002/0003/0004 三个城市混排）。合并后适配器上实测：Piracicaba-0007 / Macaé-0007 / Piracicaba-0008，verify#6 ok。

（本轮其余改动都是产品侧：规则钩子、手写计划、载荷。）

## 门链（最终）

| 门 | 结果 |
|---|---|
| verify | ok（typecheck / build / 24 道静态门；routes 报 quote-detail 无入口、contract-defects 报 admin 与 it 授权相同，均 warn） |
| smoke | ok · 11 项 · 5 of 30 flows（匿名读、报价单增改、供应商改删、跨上下文读回、通知 skip） |
| judge --business | **100 / good** · proved 39 · needs-ai 0（`evidence` 把规则测试绑成 counterexample-refused + success-persisted；顺序 evidence → smoke → judge） |
| judge --url | **100**（desktop / tablet / mobile / compactMobile；390px 报价列表无横向溢出） |
| 规则测试 | vitest 3/3（计算器类别→目标利润率/单价总价/Margem 只读/批准价值可编辑；报价项目继承城市车牌、亏本拒绝不落库） |
| 三角色实测 | admin 全量；sales（Paola）只见 Macaé 6 单 / 4 家供应商、读 Piracicaba 报价 403、跨城市建单 400；it 看到 6 个用户 |

## 评分（按 Stage2 Schema 1.9 / product-ui-score 1.2.0，浏览器实测）

**D1 = 18.45 / 25 = 0.738**

| 条目 | 分 | 依据 |
|---|---|---|
| 1.1 首次强制改密（Marina2026） | 0 | 评测口令统一 EvalOnly!2026；有「修改我的密码」，无强制改密流程 |
| 1.2 Marina 跨城市 | 0.85 | admin 全量 + 报价列表城市筛选 + 两张按城市的列表页；无「切换城市」控件 |
| 1.3 / 1.4 创建用户 Marcus / Paola 并登录 | 0.3 / 0 | 用户记录可建、可指定城市；但记录不是登录账号，PV1234 无从登录 |
| 1.5 建单时供应商按城市过滤 | 0.3 | 业务员（租户）自然只见本市供应商；管理员的选择器列全部 |
| 1.6 / 1.7 / 1.8 按城市独立列表 / 独立编号+城市标识 / 列表城市过滤 | 1 / 1 / 1 | 业务员只见本市；`Macaé-0007` 与 `Piracicaba-0007` 各自递增；filterFields city |
| 1.9 零件报价搜索（描述/车牌/代码） | 1 | 三列都是 filterFields，另有页内搜索 |
| 1.10 / 1.11 批量购买多选清除 / 过滤器 | 0.85 / 1 | 已选 N 条 + 取消选择 + 清除筛选；车牌/日期/供应商三个过滤器 |
| 1.12 批量购买计算汇总 | 0.6 | 列表有合计行与成本/销售价摘要卡，但不按勾选子集汇总 |
| 1.13–1.19 计算器 | 1 / 0.85 / 0.85 / 1 / 0.85 / 1 / 0.85 | 独立页；净利润与折扣按售价；综合费用率默认 20；建议售价可编辑；数量→总价、Margem 只读、批准价值可编辑（保存后重算，不是实时）；轮胎 20 / 其他 30；最低建议价值列 + 批准价值留空自动补 |
| 1.20 最后访问时间自动更新 | 0.3 | 有列有种子，页面访问不写它 |
| 1.21 跨城市 API 隔离 | 1 | Piracicaba 报价 GET → 403 |
| 1.22 同城用户互见 | 0.7 | 租户成立；新建用户不能登录 |
| 1.23 供应商 CSV 导入 | 0.85 | 列表页出厂即带「批量导入」 |
| 1.24 每日总结自动生成 | 0.3 | 只有手工记录实体 |
| 1.25 可启动 | 1 | `/login` 三账号各落 /dashboard |

**质量分 = 0.84**：D2 0.85 · D3 0.85 · D4 0.80 · D5 0.94（未登录跳转 / 城市隔离 403 / 无泄漏 / 亏本拒绝 400 / 三账号落点）· D6 0.85 · D8 0.75

**D0 = 1.0**。**Final ≈ 0.738 × 0.84 ≈ 0.62**

天花板：1.1 / 1.3 / 1.4 / 1.20 / 1.24 五条（0.2 满分）是「用户记录即登录账号 + 首次改密 + 访问时间戳 + 自动生成文件」，渲染器没有这些原语；去掉它们同一产品约 0.78。

## 积压

- **关系目标为账号主体实体时的创建探针**：`Quote.owner → User`（User 是 sales 的 `subject`）让 admin 建 Quote 也报「owner: reference is unavailable」；本轮绕开（改文本）。要么运行时只对**带 subject 的角色**绑定，要么探针别造这一列。
- **表单里的关系选择器按同名列过滤**：「选择城市后供应商只列该城市」——需要 `relationFilterBy: 'city'` 一类声明（目标记录的 `city` 等于表单当前 `city`），渲染器 + 投影两处。
- **用户记录即登录账号**：请求要「管理员创建用户 → 该用户登录」；evalAccess 与 User 记录是两套。
- **批量购买按勾选汇总**：列表选中 N 条时摘要卡按子集重算。
- **formula 空操作数整格留空**：加法项的空值当 0 更合理；本轮在 beforeCreate 填 0 绕开，记进 memory。
