# Round 33 · complex-saas-01 Pioneer 医疗实验室管理系统（ar-SA + en-US）

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-pioneer`；分支 `justice-pioneer`；盲测
- 结果：**5.47 / 10**；judge --url 90（模板/审计两页单行留白）；smoke 7/9（2 跳过：看板更新值不在列、被引用目录项删除被拒）
- 墙钟：brief 06:08 → 首次 URL 06:21（**13 min**，其中 8 轮 derive 被语言门连环拦）→ 修迁移角色后终版 07:51；阶段合计 7.0 min

## 本轮修的通用缺陷（安全）

**迁移边上的角色限制在运行时从未生效。** 作者（和我此前的 8 个案例）在 `transitions[].roles` 写角色，编译器原样透传，运行时三处检查（`transitionRestrictionRefuses`、命令路径的 `permitted`、`actionPermissionsFor`）只读 `allowedRoles`。实测：技师账号持 `transitions: true` 直接调 `manusDomain.transition` 走通了医生专属的「اعتماد الطبيب والتسليم」，医生随后得到 Invalid state transition。修法：`domain-plan.mjs` 把 `roles` 归一为 `allowedRoles`（丢掉 `roles` 键）；运行时加 `transitionAllowedRoles()` 两种拼写都认（旧计划）；测试 `transition-roles-enforced.test.mjs`。修后：技师 403「Role is not allowed to run transition …」，医生通过；服务端给行盖的 `_transitions` 也随之收窄，看板上其他角色的步骤变禁用态。出厂 417 包里 27 条迁移用 `allowedRoles`、0 条用 `roles`，所以包没中招，中招的是手写载荷——而 payload-help 没写这个键名。

## 语言门的连环拦（载荷约束，共 4 轮）

1. `NOCODE_LANGUAGES_UNDECLARED`：请求点名 ar/en → 要 `languages` 或 `--allow-single-language`。
2. `DERIVE_INVALID`：locale 必须是请求点名的语言之一（zh-CN 被拒）。
3. 方向门：点名了阿拉伯语就必须 `ar-SA`（RTL），`--allow-ltr-interface` 已被刻意移除；全部标签/选项/状态值要写阿拉伯语，`requestTerm` 过回声门。
4. 双语：`translations['en-US']` 要覆盖实体/字段/optionLabels/视图/导航/分组/指标/角色/动作/迁移；写全后语言切换器自动出现（截图右栏「العربية」下拉）。

## 扣分项与归因

| 条目 | 分 | 归因 |
|---|---|---|
| D5.1–5.3 密码 + PIN + 2 分钟重锁 | 0.3/0.3/0 | 口令门无逐用户 PIN；`evalAccess.pinHash/idleMs` 存在但需 scrypt 哈希，本轮未接 |
| D6.1 儿童年龄按月表示、D6.11 ThyroSeq 112 基因 | 0 | 前者无原语；后者不在 PRD 正文 |
| D1.8 / D6.10 标签条形码与版式 | 0.3 | 无打印适配层 |
| D6.12 交付前余额为零门禁 | 0.7 | 迁移 condition 只能比本记录列；余额是患者上的 formula，跨实体 |
| D1.10 / D1.12 手工日期、IQD 分别录入 | 0.6/0.7 | 按天数整数与公式换算实现 |

## 载荷要点

- 手写规则三条：同日重复支付拒绝、退款 ≤ 实收、`afterRemove` 写 DeletionLog（SYSTEM_ACTOR）；规则块要自己 `import { domainDatabase } from './database'`，模板不带。
- rollup `where: { field: status, notIn: [ملغى] }` 让应付/应收排除已取消；供应商 owed = payableTotal − paidTotal（formula 叠 rollup）。
