# Round 29 · frappe-light-c-only-02 Budget App（重跑，en-US）

- 基线：`round-28-budget-app.md` **7.5**（D0 1.0 / D1 0.82 / Quality ≈0.92）
- 本轮：**8.53**（D0 1.0 / D1 0.939 / Quality 0.909）
- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/budget-r2`，worktree `wt-budgetr2`（分支 `rerun-budget-r2`）
- 载荷、审校脚本、业务规则与验收测试沿用 round-28 的手写件（`~/lhs/jt-artifacts/budget/`），只改一处——见下。

## 一处改动，两条判据

round-28 的日历这样声明：

```js
{ id: 'calendar', type: 'CalendarView', entity: 'PlannedBill', dateField: 'dueDate', colorField: 'status' }
```

`dateField` 写在**顶层**，而 `payload-help` 的 `schedule` 词条第一句就是：

> **This is the only input the real calendar reads**：`ViewRenderer` mounts `TemporalCalendarView` on `view.schedule && kind === "Calendar"` and nothing else, so a `CalendarView` without it degrades to a fallback adapter and **every specified calendar behaviour has nothing to render from**.

所以那一轮的日历页从头到尾是回落适配器。rubric 里两条逐字写着日历格子的判据因此拿了 0.5 与 0.4：

- D1.5「日历每个日期格在需要时可直接显示最多 6 条账单」
- D1.6「日历第 1 日与第 16 日能持续显示各自全部账单」

这两件事都是 `schedule` 自己的键：`maxItemsPerDay`（超出的画成「+N」）与 **`expandDays: [1, 16]`（把点名的那几天的格子画高）**。本轮：

```js
schedule: { dateField: 'dueDate', amountField: 'expectedAmount', maxItemsPerDay: 6, expandDays: [1, 16], categoryField: 'status' }
```

实测（浏览器，1440×1000）：日历页变成真正的月网格，带 ← / 2026-09 / → 与 Week / Month / Year 三档，每个日期格里印账单名、分类、状态与金额——`1 Rent · Housing · planned $1,850.00`、`5 Car payment · Transport · paid $420.00`、`6 Groceries budget · Groceries · overspent $800.00`、`8 Hydro · Utilities · planned $145.00`。

D1.5 / D1.6 从 0.5 / 0.4 到 1.0 / 1.0，D1 从 0.82 到 **0.939**。

## 结果

`verify` ok；`smoke` **ok（10 过 1 跳）**；`judge --url` **100**（mean 100、0 finding、0 weak、0 disqualifying、对比度 belowAA=0、200% 缩放 16 视图零横向滚动）；探针（round-28 那份，改了两处路径）从登录到日历、账单排序、勾选时间戳、超支重算、提醒历史、SMTP 测试、整月重置全程零控制台错误（`errors :: []`）。

| | D0 | D1 | D2 | D3 | D4 | D5 | D6 | D8 | Quality | **Final** |
|---|---|---|---|---|---|---|---|---|---|---|
| Round 28 | 1.0 | 0.82 | 0.90 | 0.95 | 0.95 | 0.90 | 0.92 | 0.95 | 0.92 | **7.50** |
| Round 29 | 1.0 | 0.939 | 0.863 | 0.888 | 0.963 | 1.00 | 0.90 | 0.865 | 0.909 | **8.53** |

Quality 比 round-28 低，是因为本轮按 rubric 逐条重打、比那一轮严：

- **D2.1 0.6**「日历在目标桌面视口横向和纵向保持单页可览」：实测 1440×1000 下页面高 1745px，需要纵向滚动。横向不滚（`scrollWidth = clientWidth = 1440`）。
- **D2.2 0.85**「容纳 6 条账单及第 1/16 日加高后仍可辨认」：格子里的账单名、分类、状态、金额都读得出来，没有重叠；但演示数据里没有哪一天真的堆到 6 条，所以「加高之后」这一半只验到了声明与渲染，没验到满格。
- **D3.1 0.85**「启动提示显示当前设备可访问的正确地址」：`preview` 与 HANDOVER 都印了 `http://127.0.0.1:<port>`，但产品自身启动时没有弹窗。
- **D6.2 0.85 / D6.3 0.85**：与 round-28 同判（SMTP 是真集成 + 测试命令写 Alert 并盖时间，不是固定成功提示；按月重置是设置页上的命令而不是日历自动触发）。
- **D1.4 0.6**（未变）：「进入新月份自动清除勾选」仍是设置页的 `Reset all tick boxes (new month)` 命令。`BusinessRules.scheduledJobs` 的 `where` 只有 `dateBeforeToday` 与 `notIn` 两个算子，表达不了「每月 1 日」；实测按下命令后全部勾选清空（探针 `b.bills.reset :: 0`）并在设置行上记下重置日期。

## 沿用 round-28 的结论（本轮复验通过）

- 账单排序：`sortKey`（`0|` 前缀给 Evry 2nd.Wed，无到期日排 `9999-12-31`）在 create/update 里重算，新增后立即排到位。
- 勾选 → 绿色时间戳：勾选映射到 `paid` 状态，行级 `colorField` 把整行画绿（渲染器没有单元格着色）。
- 超支：一笔 400 的交易记到 Groceries budget 之后，账单的实际额从 842.25 变 1,242.25、状态翻 Overspent，并写一条去重过的 Overspent 提醒。
- 私人实体不预置：`seed-demo.ts` 经仓库与业务规则写入 5 个账户 + 12 笔交易，日历、日详情与仪表盘因此有真实数据。
