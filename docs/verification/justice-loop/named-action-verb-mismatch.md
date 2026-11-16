# `named action … is not offered by a related view` 的真因（2026-09-05 实测）

> **未修**：`scripts/lib/semantic-proof.mjs` 是同伴车道（工作区 `M`），本文只交证据与验过的改法。

## 判据与契约在两种拼法上对不齐

`semantic-proof.mjs` 的 `namedSurfaceActionGap`（约 838 行）对 CRUD 类具名动作这样判：

```js
const verb = CRUD_ACTION_VERB[String(action?.type ?? '').toLowerCase()];   // create_record → 'create'
views.some(view => view.entity === actionEntity
  && (view.actions ?? []).map(name => String(name).toLowerCase()).includes(verb))
```

`action.type` 那一侧过了 `CRUD_ACTION_VERB`（795 行，`create_record: 'create'`），
**`view.actions` 那一侧没过**。而契约里视图写的正是 `create_record`：

```
session-list (PlanSession) ["create_record","update_record","addsession"]
plan-list    (WeeklyPlan)  ["create_record","update_record","createplan"]
team-list    (Team)        ["create","update","delete"]     ← derive 自动补的
```

`includes('create')` 对前两行为假、对第三行为真。**结论是反的**：

| 视图写法 | 渲染器 | 这条判据 |
|---|---|---|
| `create_record` | 认，按钮能用 | **报缺** |
| `create` | 裸动词，`crud-verb-actions-are-inert-buttons` 记的死按钮 | 通过 |

## 实测

一份土耳其语训练计划产品（`frappe-light-b-only-03`），`session-list` 契约里
**确实画着 `addsession`**，判据仍报 `named action addsession is not offered by a related view`。

在 worktree 里把 `view.actions` 那一侧也过同一张表：

```js
(view?.actions ?? []).map(name => CRUD_ACTION_VERB[String(name).toLowerCase()]
  ?? String(name).toLowerCase()).includes(verb)
```

**`needs-ai` 10 → 7，关掉 3 条**，且剩下 7 条全是另外两类理由
（`workflow prose is not backed by…` / `request prose has no contract mapping`），
没有一条还是 `named action … not offered`。

## 为什么这条值钱

`judge --business` 对 `needsAi > 0` 一律判 disqualified。一个**按渲染器的正确拼法**
声明了具名动作的产品，会被这条判据判成「动作没有被任何视图提供」——
而改成能通过判据的写法（裸动词）恰恰会画出死按钮。

同族：`crud-verb-actions-are-inert-buttons`、`view-crud-verbs-are-contract-keys`、
`declared-but-unread-keys`。
