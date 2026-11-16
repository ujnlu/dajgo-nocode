# Round 36 · frappe-light-c-only-01 个人任务计划器（ru-RU）

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-tasker`；分支 `justice-tasker`；盲测
- 结果：**5.35 / 10**；judge --url 100；smoke 12/12
- 墙钟：brief 08:49 → URL_READY 08:55（6 min，含一次补详情页、一次补俄语文案）；阶段合计 2.4 min

## 本轮修的通用缺陷：俄语 chrome 文案缺最后 3 条

`verify` 的 `interface-copy` 门量出「渲染器只有 391/394 条界面文案写成了 ru-RU；其余 3 条会逐条退回英文」。补齐的三条：`record-detail-dialog.tsx` 的「Демоданные загружены」、`record-filter-controls.tsx` 的「Да」「Нет」。俄语因此成为第 13 种整篇可用的界面语言（此前 12 种）。这道门是唯一能看见这种半英半俄的检查——每一条都在拥有它的文件里，没有注册表。

## 实测证据

| 探针 | 结果 |
|---|---|
| 普通用户读日历 / 建日历 | 读到 5 条；建被拒「Role is not allowed to create Calendar」 |
| 管理员建日历 | 成功（探针行已清理） |
| 勾选任务 Не выполнена → Выполнена | план 的 doneCount 2 → 3（rollup 带 where 条件） |
| 目标进度公式 | 8/12→67、143/200→72、500/500→100、0/1→0 |

## 扣分项与归因

题目是 Telegram WebApp + Vanilla JS + 周历时间网格：D3.1（Vanilla JS）、D3.3（既有 localhost:8090 端点）、D6.1（Telegram SDK）三条结构上为 0；D1.6/D1.7/D6.3（周历 8:00–23:00 垂直网格、按时长成比例的事件块）用 CalendarView 月视图承接，给 0.3–0.5。可表达的部分都满：权限隔离、勾选回写、进度公式、深色主题与 PRD 指定的色值/字体。
