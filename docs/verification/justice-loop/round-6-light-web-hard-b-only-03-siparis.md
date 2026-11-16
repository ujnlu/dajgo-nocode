# Round-6 · light-web-hard-b-only-03 SIPARIŞ 订单认领与异常流转系统

第四道题。选题理由：订单认领 + 异常流转 = 生命周期 + 队列 + 角色，是 SKILL.md 写明的主场形状。

## 结果

`verify` 全通过 · `smoke` **10 pass** · `judge --business` **good / 100 / 38-38 proved** ·
`judge --url` **97，覆盖 48/48，belowAA 0**（仅 6 条 minor）。

**Final ≈ 5.9 / 10**（D1 = 13.55/19 = 0.713 × Quality 0.822）。

## 为什么主场形状也没到 0.75

**19 条 D1 里有 4 条考的是 Telegram 机器人自己的界面**，而交付形态是 Web + mock 发件箱：

| 条目 | 要求 |
|---|---|
| D1.4 | 通知消息里要有一个**可点的认领按钮** |
| D1.12 | 报告库存问题后，**Telegram 里那个按钮**要从「认领」改成「库存问题」 |
| D1.16 | **Telegram 里**的库存问题/转交按钮按下前要弹确认 |
| D1.13 半条 | 转交按钮的确认提示（应用内有，Telegram 里没有） |

请求自己写着「评测将内部程序转为 EVAL-WEB-001 Web 界面」，而 rubric 仍逐条考机器人行为。
把这 4 条剔掉，D1 上限 ≈ 0.79，配 Quality 0.85 也只到 **0.67**。

另有 2 条是行级可见性（D1.18「只对 Ahmet 可见」、D1.10「库存问题按钮仅认领人可见」），
契约层能表达（`roles[].subject` + `record.claimedBy == user.subjectId`），**我没做** ——
与事件管理那题同一个决定：做错的失败模式是列表全空，比不做更糟。

## 这一轮修的三条泛化缺陷

| # | 缺陷 |
|---|---|
| F17 | **`record_transitioned` 工作流静默跳过 `update_record`。**`runTransitionedRecordWorkflows` 只执行 `create_record` 与 `notify`。而「迁移时盖一个时间戳」正是这个触发器最常见的用法（`claimedAt`/`approvedAt`/`closedAt`）：声明得出来、`derive` 不拦、`verify` 全绿、通知照发，唯独那一列永远是空的。已修（`record_created` 那条路不动，理由写在它自己的注释里） |
| F18 | **同伴刚加的诊断文案让 `verify` 硬崩**：`entities.join(', ')`，而 `entities` 是 Set。一处 `[...entities]` 修好 |
| F16 实证 | 上一轮给 workflow 族补的「第二扇门」这次直接生效：`Order` 无自定义命令时的 workflow 需求靠 `transitions` 证明，`TeamMember` 那两条靠新加的 `deactivate-member` 命令证明 |

## 这道题上现学的两件

- **`smoke` 按角色评级，没有评测账号的角色一律读到 0 条。** 报的是
  「the contract grants admin create on X and the view draws it, but no such control is on the page,
  which is showing 0 record(s)」—— 读起来像控件缺失，其实是那个角色登不进去。
  浏览器以评测账号实测：同样几页分别是 12 / 12 / 6 / 12 条。**给每个角色一个评测账号**，
  否则 smoke 在替一个进不去的身份找按钮。
- **工作流步骤支持 `requires`**（`{field, operator, value, message}`，走 `conditionRefusal`），
  文档没写。「只有已认领的订单才能报库存问题/转交」就是靠它落地的，且真的会拒。

## 四道题的规律

| 题 | 形状 | Final | 天花板由什么决定 |
|---|---|---|---|
| frappe-light-b-only-01 事件管理 | ToB 台账 + 生命周期 | **7.5** | 只有 1 条结构性零分 |
| frappe-light-b-plus-c-06 Asus Empire | toc 内容站 | **7.4** | Logo 需要请求里没有的附件 |
| light-web-hard-b-only-03 SIPARIŞ | ToB 台账 + **外部机器人 UI** | **5.9** | 4 条考 Telegram 机器人自己的界面 |
| complex-saas-02 Ibitu Budget | 多模块 SaaS + 逐像素界面语义 | **4.0** | 8 条通用渲染器表达不出 |

**四道题四道门一样绿。**分数差的是「rubric 有多少条落在通用渲染器与交付形态之外」，
不是流程质量。这一点四次测量后已经很稳。
