# Round-9 · light-web-hard-b-only-01 EXPCONTROL 律所案件管理

选题：案件阶段 + 待办到期的**应用内提醒** —— 第一次压 `reminders` 与 `integrations` 两个契约键。

## 结果

| 门 | 结果 |
|---|---|
| `verify` | **ok** |
| `smoke` | blocked（9 过 1 红，见下） |
| `judge --business` | 75（14 条 needs-ai） |
| `judge --url` | **97**（24/24，只剩 4 条 hierarchy/minor） |
| 一次成功路径命令耗时 | **337 秒** |

URL：`http://127.0.0.1:4315`

## 新发现一：`in_app` / `smtp` / `sms` 三种集成能用但没文档

`payload-help` 写的是 `kind: "feishu_todo"|"webhook"|"mock"` 三种，而适配器的
`IntegrationKind` 是 **六种**：`'feishu_todo' | 'webhook' | 'smtp' | 'sms' | 'in_app' | 'mock'`。

本题按 `kind: "in_app"` 声明，`derive` 接受、`domain-plan.json` 里原样落地
（`{"id":"in-app","kind":"in_app","label":"应用内通知"}`），两条 `reminders` 也都编译进去了
（`offsetDays: 0` 与 `-3`，带 `unless` 跳过已完成/已取消）。

**能用、从未被文档化，于是没人声明** —— 与同伴刚补的 `autonumberFormat` / `multiSelect`
是同一族（`046b6f0a` 的提交信息里点名了那两个）。请求要「产品内通知提醒」，
而文档里三种 kind 没有一种叫「应用内」，作者只会退回 `mock`。

## 新发现二：`derive` 会把视图声明的 actions 重新放宽

`smoke` 报 `control-absent`：契约说 `dashboard`（CalendarView）draws delete，页面上没有。
实测日历顶层只画 `create` + `update`，**`delete` 要点开某一天才出现**。

我按实情把 payload 改成 `actions: ["create","update"]` —— 编译出来的契约仍是
`["create","update","delete"]`。**窄声明被二次放宽压过**，于是一个诚实描述自己的视图
没有办法说「我不提供这个动词」。与记忆里「导航条目 roles 恒冗余」同形。

留着没修：改动落在 `derive` 的权限合成上，影响面大，且这一轮已经在别处回退过一次。

## 新发现三：夹具词表认不出的文本字段整列空着

`PendingTask.assignee`（标签「负责成员」）6 条全空 → `judge --url` 报 4 条
`blankColumn/major`。改标签为「负责人」再 `--apply --replan`，仍然 0/6。

而**审校那条路走不通**：`--review` 的分片里根本没有这个键（生成器没填的键不出现），
而分片规则明写 `doNotChange: the field names on a record` —— 不许新增字段名。
所以这一列既不能自动生成、也不能人工补。

顺带确认了审校能做什么：`description` 与案件的 `client` / `opposingParty` / `court`
都成功改写成律所内容（「向法院提交举证材料清单」「市中级人民法院 民二庭」），
`judge --url` 因此从 90 回到 **97**。

## 估分

D1 十一条：登录、日程视图、案件详情全字段、阶段流转、待办增改、到期提醒声明、
多成员访问都兑现；提醒的**实际触发**没有运行时证据（需要 `nocode evidence`），
`assignee` 空列是可见瑕疵。估 D1 ≈ 0.80，Quality ≈ 0.80，**总分 ≈ 0.64**。
