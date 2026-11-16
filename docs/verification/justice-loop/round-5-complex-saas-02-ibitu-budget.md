# Round-5 · complex-saas-02 Ibitu Budget 预算管理系统

第三道题，换第三种形状：多模块 SaaS + 钱（巴西葡语、BRL、偏差分析、审批流、报表导出）。

## 结果

`verify` 全通过 · `smoke` **10 pass** · `judge --business` **good / 100 / 41-41 proved** ·
`judge --url` **90，覆盖 60/60**（3 条 contrast/major + 2 条 cta/minor）。

**Final ≈ 4.0 / 10**（D1 = 9.7/18 = 0.539 × Quality 0.740）。

**这道题没到 0.75，而且差得不近。** 原因不在流程 —— 四道门全绿、41 条需求全部有可执行证据 ——
在于 rubric 的 D1 是 **18 条极具体的界面行为**，通用渲染器表达不出其中大半：

| 拿不到的条目 | 为什么 |
|---|---|
| D1.1 层级树按 N1/N2 展开折叠 | 渲染器的十种画法里没有树 |
| D1.3 月份未开放时按钮禁用 | 「按另一实体的布尔值禁用某个动作」不可声明 |
| D1.6 选 Antecipação 时必须选后续月份 | 类别联动的条件必填不可声明 |
| D1.7 / D6.2 年度趋势只算 Save/Estouro | 按类别过滤的聚合不可声明 |
| D1.11 级联筛选（企业→成本中心→分类→供应商→期间） | filterFields 是平的，不级联 |
| D1.15 Desvios 表上显示理由状态列 | 跨实体的投影列不可声明 |
| D1.16 零值条目隐藏 | 列表的行级过滤不可声明 |
| D1.17 ORÇADO 改名 BUDGET、%偏差着色、R$千+负数括号 | 货币格式是 locale 决定的，不能按列改写 |
| D1.13 用户管理设置访问范围 | 我没建 Usuario 实体 —— **这条是我的漏，不是能力缺口** |

**唯一属于我自己的失分是 D1.13。**其余八条都是同一类：请求把界面**逐像素**写死了，
而这套流程的前提是「一个通用 ViewRenderer 画所有页面」。SKILL.md 自己写着这种需求该回
dajgo-forge。

## 这一轮修的五条泛化缺陷

| # | 缺陷 |
|---|---|
| F13b | 上一轮的迁移探针修复只覆盖了「有不带 `requireFields` 的边」。**每条出边都要求填字段**时（「提交必须写理由」是最常见的形状）照旧必红。现在测试自己先填那几列再推 —— 生成器手里本来就有这份清单 |
| F15 | **`--apply --reviewed` 的身份池存原值、查字符串**：`pool.has(String(value))` 对一个 `number` 型 `primaryField`（年度 2026、工号、编号）永远查不到。后果是指向它的**每一条关系**都被判「points at "2026", which no seeded Exercicio record is called」，而那条记录就在同一份文件里。评审者改什么都没用，因为要改的不是值 |
| F16 | `workflow` 族判据的回退只查了「实体有没有生命周期」，而它自己的注释写着「搬动状态的两扇门是 `actions` 和 `transitions`」。用**自定义命令**实现流程的实体，其 workflow 需求恒 needs-ai —— 即便一条跑过的 `success-persisted` 收据就在 `evidence.runtime` 里 |
| F14 实证 | 上一轮加的「导航失败不算完成」这次真的救了一回：预览被端口争抢挤掉时，`judge --url` 报 `incomplete 0/60` 而不是一个假分数 |
| — | 顺带实证：`RAIL_MUTED_TEXT` 在 `design-system.ts` 里存在且正确，`ViewNav` 却用了浅底解出来的 `text-muted-foreground`，于是深色侧栏上的计数与分组标题 3.14:1。**没改**：ViewNav 在侧栏和顶栏两种外壳里都渲染，无差别替换会在浅色顶栏出错，要给组件加上下文才安全 |

## 这道题上现学的两件

- **对比度是配色求解器够不到的地方**：`resolveVisualSystem` 按 AA 解了 `text` 与它的 66% muted 混色，
  但渲染器实际把 muted 画在**求解器没枚举的背景**上，实测 47 段文字低于 AA。
  用正式的 `visualSystem` 键声明一套解过的配色后 **47 → 3**，剩下 3 段全在深色侧栏（见上）。
- **`identity.idleExpiry` 这类能力的 declaration 是 `evalAccess.idleMs > 0`**。请求写着
  「会话超时重新登录」，我没声明 `idleMs`，`judge --business` 就以 `requestOutcomeMissing` 判死 ——
  而 `semanticProof` 同一条是 proved。两个账本各算各的，补上 `idleMs` 后 good/100。

## 三道题放在一起

| 题 | 形状 | Final |
|---|---|---|
| frappe-light-b-only-01 事件管理 | ToB 运营台账 + 生命周期（技能主场） | **7.5** |
| frappe-light-b-plus-c-06 Asus Empire | toc 内容站 | **7.4**（五轮优化后） |
| complex-saas-02 Ibitu Budget | 多模块 SaaS + 逐像素写死的界面语义 | **4.0** |

**分数强烈取决于题目形状，不取决于流程质量** —— 三道题的门是一样绿的。
把「通用渲染器画不出来的界面语义」当成可优化项去追，是把这套流程推向它自己写明不该去的地方。
