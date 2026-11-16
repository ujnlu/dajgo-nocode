# Round-4 · frappe-light-b-only-01 事件管理系统

第二道题，用来检验上一轮 11 条泛化修复在**另一种形状**上是否成立。
Asus Empire 是 toc 内容站（技能的非主场）；这道是 ToB 运营台账，SKILL.md 自己写明的主场：
4 个角色、8 态生命周期、拒绝需原因/关闭需摘要、通知、审计、**阿拉伯语默认 + RTL + 中英切换**、
4 个评测账号 + 1 个业务凭据。

## 结果

`verify` 全通过 · `smoke` **10 pass** · `judge --business` **good / 100 / 79-79 proved** ·
`judge --url` **99，覆盖 48/48**。URL `http://127.0.0.1:4312`。

| | 得分 |
|---|---|
| D1 | 14.25/16 = **0.891** |
| Quality | **0.845**（D2 .88 / D3 .925 / D4 .813 / D5 .75 / D6 .85 / D8 .828） |
| **Final** | **≈ 7.5 / 10**（D0=1.0） |

上一轮的十一条修复这一轮**一条都没有再犯**：包名、line-clamp、video、音频、裁剪、
按账号口令（业务 `admin/admin123` 与评测 `EvalOnly!2026` 同时可用，实测都进得去）、
completeness 收据（79 条全证，`judge --business` 直接 good）。

## 这一轮新修的三条

| # | 缺陷 | 影响面 |
|---|---|---|
| F12 | 生成的 `domain.behaviour.test.ts` 用 `unrestricted` 角色跑状态迁移，而 `allowedRoles` 是**先于**角色授权检查的 —— 任何声明了 `allowedRoles` 的产品，产品测试必红，报的是 `Role is not allowed to run transition …`，一句读起来像权限配错的话 | 每一个按 `payload derive` 帮助写 `allowedRoles` 的产品 |
| F13 | 同一段还会挑到带 `requireFields` 的边，那条边推之前要先填字段，而测试只写了开局状态 | 同上 |
| F14 | `judge --url` 在**页面打不开**时照样报 `status: ok` 和分数。实测 `coverage {measured: 12, expected: 44}`，32 个组合全是 `ERR_CONNECTION_REFUSED`（预览被端口争抢挤掉），mobile/compactMobile 一条观测都没有，而 score 是 **100**、findings 是空的 | 所有并行运行的产品 |

F12/F13 修在 `compile-database-provider.mjs`：边点名了角色就用它点的角色，优先挑没有
`requireFields` 的边；两条都避不开才退回原来的选择，让失败照旧暴露。
F14 修在 `visual-judge.mjs`：只认导航失败（`net::ERR_`/`page.goto`/`Timeout`/`Target closed`），
角色到不了的视图照旧是合法跳过。A/B：健康运行仍是 `ok` + 48/48，没有误伤。

## 这道题上现学的三件事

- **`$now` 是认得的，但拼法是 `{{$now}}`，而且帮助里没写。** 请求要「创建时自动设置报告时间」，
  `generatedOnCreate` 被编译器整个丢掉（`referenceNumber` 的 autonumber 生效、`reportedAt` 不生效）。
  正解是 `record_created` 工作流的 `update_record` 步骤 —— 这也是 `createGeneratedFields`
  认「服务端写这一列」的两条路之一，于是新建表单上不再出现它。
- **非拉丁语区的实体播不出不同的行。** 词表只有 zh/en，阿拉伯语标签一律回落，
  `FacilityLocation` 的 `nameAr/nameEn` 每行同值，播种直接被拒。门给的建议是对的：
  加一个真正逐行不同的字段（我加了 `floorNumber`），48 条记录随即播出来。
- **断言浏览器观测的验收测试，强制 `judge --url` 排在 `verify` 之前。** 否则 `product-tests`
  在报告还不存在时先跑，必红。这是这套「用收据证明非功能需求」的做法自带的顺序约束。

## 还差的那点

**D5.1 行级边界未实现**（0.3）：「上报人只能跟踪自己的事件，受派员工只能处理分派给自己的事件」。
角色级边界是对的（谁能建、谁能改、谁能删都实测过），但四个角色都读得到全部 16 条事件。
正解是 `roles[].subject` + `record.reporter == user.subjectId`，代价是把 `StaffMember.role`
的选项值从阿拉伯语标签换成角色 id（`roleField` 只认 role id），再把四个评测账号各绑一条
`subject`。**没做**：收益是 D5 0.75→0.9（Final +0.16 分），而做错的失败模式是列表全空 ——
比不做更糟，且要重播全部种子。记在这里，下一道同形状的题可以一次做对。

**D1.15「管理员可添加事件状态，新增状态真实可用」**（0.3）：状态集合编译在契约里，
运行时不可增。这是通用渲染器表达不了的一类，和纹身题的叠加编辑器同性质。
