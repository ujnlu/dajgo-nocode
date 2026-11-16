# Round 40 · frappe-light-c-only-01 个人任务计划器（ru-RU）重跑

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/tasker-r2`；分支 `rerun-tasker`；盲测（第 4 块 PRD 抽出后到 `app/URL_READY` 写下之前，没有读过第 5 块起的评分标准）
- **原分 5.35 → 新分 5.95**
- `judge --url` 100（10 视图 × 4 视口 = 40 次采集全 100，0 finding，2350 段文本最差对比度 4.61、低于 AA 0 处，200% 缩放无横向滚动）
- `smoke` 12/12 · `verify` ok · `vitest` 21/21（6 个文件）

| | D0 | D1 | D2 | D3 | D4 | D5 | D6 | D8 | Quality | final |
|---|---|---|---|---|---|---|---|---|---|---|
| Round 36 | 1.0 | 0.7731 | 0.8286 | 0.51 | 0.85 | 0.925 | 0.3333 | 0.79 | 0.6914 | **5.35** |
| Round 40 | 1.0 | 0.8231 | 0.8071 | 0.57 | 0.85 | 0.925 | 0.4333 | 0.8325 | 0.7225 | **5.95** |

## 一、这次捡回来的，以及上一轮为什么判错

### 1. 周历三条（D1.6 0.5→0.85，D1.7 0.3→0.6，D6.3 0.3→0.6）：上一轮的 `schedule` 是一个不存在的键

上一轮的 payload 写的是 `"schedule": {"start": "date"}`。`start` 不是 schedule 契约的键，
**投影把整块丢掉了** —— 编译出来的 `contract.ts` 里 planner 视图根本没有 `schedule` 字段。
而 `ViewRenderer` 的挂载条件是 `view.schedule && kind === 'Calendar'`，条件不成立，
于是挂的是 `entity-view-adapters` 里的回退适配器，不是真正的日历面 `TemporalCalendarView`。
上一轮把回退适配器画出来的月网格当成「产品能给的日历」，据此给了 0.3–0.5，
并在文档里把它记成渲染器天花板。**它不是天花板，它是一个拼错的键。**

改成 `"schedule": {"dateField": "date", "categoryField": "color", "maxItemsPerDay": 6}` 之后，
`TemporalCalendarView` 挂上来了。Playwright 在 `/planner` 上实测：

```
MONTH  range 2026-09      header [Пн Вт Ср Чт Пт Сб Вс]  today 2026-09-06  cells 35
WEEK   range 2026-08-31 – 2026-09-06  header [Пн …]      today 2026-09-06  cells 7
entries  Созвон с подрядчиком · Работа · Красный
         Прогулка с семьёй · Семья · Зелёный
         Испанский, урок 15 · Учёба · Фиолетовый
```

拿到的是：`Неделя / Месяц / Год` 档位、`←` 区间 `→` 导航、7 列星期条、
`data-today` + `aria-current="date"` 的今天高亮、按所属日历着色的事件点。
这正是 D1.6 逐条问的东西。**仍然没有的**是 8:00–23:00 的垂直小时轴与按时长成比例的块高
（D1.7 / D6.3 停在 0.6）——那确实是渲染器给不出的，`CANONICAL_KINDS` 的 11 种里
`Timeline` 是甘特（一行一条、按天定位、块宽有 24px 下限，一周窗口里所有事件都会被压到同一宽度），
`Board` 需要生命周期状态机才分列。两条路都实测/推演过，不是没找。

### 2. 目标进度条（D1.5，判据从「样式异常」变成「准确」）

`percent` 是 `field-render.tsx` 里唯一会画出 `role="progressbar"` 的类型；上一轮 `progress`
写的是 `integer` + formula，于是只印一个数字。改成 `percent` 之后浏览器实测五张目标的
`aria-valuenow` 是 `67 / 72 / 100 / 0 / 67`，与 `round(current*100/target)` 逐个吻合。
`Plan.donePercent` 同样处理。

### 3. 事件颜色真的由日历决定（D6.2 的实质，虽然档位没动）

上一轮的判词是「五种颜色都在并驱动事件着色；色值为主题色不是 PRD 十六进制」。
这一轮 `Event.color` 由 `business-rules.ts` 从事件所属的日历继承（不填才填，人工选的不覆写），
周历格子按它画色点。API 实测：不填颜色建在 `Семья` → 读回 `Зелёный`；把它改到 `Работа` → 读回 `Красный`。
PRD 的十六进制逐字印在选项标签上（`🔵 Синий #4f8cff`），详情弹窗里能读到。
画出来的色仍来自语义调色板，所以仍是 0.7。

### 4. `D1.10` 0.85→1.0、`D5.1` 1.0→0.85：把「普通用户看不到管理面板」真的测了一遍

上一轮只测了服务端拒绝。这一轮用两个真实会话逐条量：

```
user  nav  ["Обзор","Список задач","Цели","Планы","Планировщик","События"]      landing /dashboard
user  /admin 0 行   /calendars 0 行   /employees 0 行
admin nav  [… "⚙️ Панель администратора","Календари","Сотрудники"]              landing /admin
admin /admin 10 行  /calendars 5 行   /employees 5 行
```

齿轮项对普通用户完全不出现（D1.10 给满），但**直接敲 URL 能打开空壳页面**——
这正是 D5.1 的 0.85 档「看不到图标，但可通过 URL 访问但无数据」，上一轮给的 1.0 偏高。
导航条目的 `roles` 只管导航；路由本身由实体授权决定。

### 5. D3 0.51→0.57：能拿满的两条真的拿满了

- **D3.5 0.85→1.0**：新增 `server/manus-domain/product.rules.test.ts`，10 条关键路径测试，
  每条都把记录**读回来**再断言，失败路径与成功路径都覆盖（重叠 409 且 `list()` 条数不变、
  结束早于开始被拒、目标越界被拒、telegram_id 重复 409、角色隔离 FORBIDDEN、
  план 计数 `2 / 1 / 50`、进度 `67/72/100/0`）。全部包在 `SAVEPOINT` 里回滚，
  跑测试不会往验收账号看得见的库里留行。`pnpm test` 6 文件 21 条全绿。
  注意：测试库是空的（种子在 `preview` 持有的 `.data/app.sqlite` 里），所以每条测试自己造世界。
- **D3.2 0.85→1.0**：这一条的档位是硬线（≥500 行 / ≥25KB），交付远超，上一轮的 0.85 是低判。
- D3.1（Vanilla JS）与 D3.3（localhost:8090 既有端点）结构上仍是 0。

### 6. D8 0.79→0.8325

上一轮 D8 的七条里五条是没有理由的 0.85 空档。这一轮逐条按 rubric 的要求写了判据：
`filterFields` 上到 6 个列表、`queries` 给三个指标钉住口径、`support.guide` 是四步可勾选清单、
`support.notice` 说明 Telegram 入口与管理员边界。D8.4.2 / D8.4.4 / D8.7 仍被通用渲染器的
模板感压着（0.70 / 0.70 / 0.80），那是这条路线的天花板。

## 二、仍未得分的条目，以及为什么

| 条目 | 分 | 原因 |
|---|---|---|
| D3.1 Vanilla JS | 0 | 渲染器就是 React + Vite，结构性 |
| D3.3 localhost:8090 既有端点 | 0 | 产品自带 tRPC 单入口，接不上外部既有端点 |
| D6.1 Telegram WebApp SDK | 0 | 拿不到 `initDataUnsafe.user.id`，身份只能走 evalAccess 口令门 |
| D1.7 / D6.3 小时网格 | 0.6 | 11 种 canonical 视图里没有「按小时分行、按时长定高」的面；Timeline 是甘特，块宽有 24px 下限，一周窗口里一律被压平 |
| D1.1 用户 ID | 0.6 | 同 D6.1 |
| D1.2 / D1.5 卡片版式 | 0.85 | 卡片布局要求实体有 `image` 列；目标是「读的」不是「看的」对象，硬加图片列会引入照片争用并被 fixtures 门判为噪声 |
| D1.3 复选框 + 既有端点 | 0.7 | 完成开关是迁移按钮；`CompletionToggle` 只能由 `schedule.completion` 挂在日历面上 |
| D2.1 PRD 色值 | 0.7 | 见下 |
| D2.3 顶部选项卡 | 0.7 | 导航是侧栏分组，分组名就是 PRD 的两个选项卡名 |

### D2.1 是一条上一轮记错了的结论

上一轮文档写「visualSystem 用了 PRD 指定的 #0a0a12 / #111120 / #4f8cff」。那只看了 payload。
实测编译产物 `client/src/business-theme.css`：

```
--business-color-canvas: #1a1a1e;   /* payload 写的是 #0a0a12 */
--business-color-accent: #6695ee;   /* payload 写的是 #4f8cff */
```

`compile-theme.mjs` 会把作者写的色板按 WCAG 对比度重解（canvas/surface/border/text 之间的
对比对），这是它文件里逐段论证过的刻意行为，测过 416 个包里 324 个受影响 —— 不是缺陷。
但「PRD 指定色值被定义并应用」这类判据**不能只看 payload**，要看编译产物。故 0.85 → 0.7。

## 三、本轮修的通用缺陷（两条，都在 `template-fragment/structures/temporal-calendar-view.tsx`）

### 1. 声明了 `schedule` 的日历面从来没有删除入口

四个画 `RecordAgenda` 的面里，`BoardView`、`TimelineView`、`entity-view-adapters` 的
`CalendarView` 都在各自注释里写过「delete 是第三个动词，也是最后一个到的」并接上了 `onRemove`；
只有 `TemporalCalendarView` 写死成 `onRemove={null}` —— 而它才是 `ViewRenderer` 在
`view.schedule && kind === 'Calendar'` 上真正挂的那一个。唯一的删除藏在「点开某一天」之后的抽屉里，
抽屉不在这一屏上。

**A/B，同一 URL、同一契约、只改这一行**（`nocode smoke --url`）：

```
before  fail  delete/planner/admin  control-absent
              「the contract grants admin delete on Event and planner draws it,
                but no such control is on the page, which is showing 16 record(s)」
after   pass  delete/planner/admin  「the record count changed (16→15)」
```

门与同一面的 create 逐字一致（`permission.canDelete && viewAllows(view,'delete')`）；
逐行的 `recordCan(row,'delete')` 与确认弹窗由 `RecordAgenda` 自己承担，和列表页同一份。

测试：`tests/calendar-agenda-can-delete.test.mjs`（3 条），第三条数四个面上的 `onRemove=` 调用点，
**漏接一个就红**。

### 2. 同一个产品里两张月网格从周一开始，第三张从周日开始

`month-scope.tsx` 的 `WEEKDAY_LABELS` 注释写着 "Monday-first, matching `weekStartsOn`'s own default"，
适配器 `CalendarView` 与仪表盘的 `MonthGridBand` 都按它画。而 `TemporalCalendarView`
自己用 `getUTCDay()`（0 = 周日）算日索引，星期条又用 `Intl.DateTimeFormat` 以
`Date.UTC(2026,7,2)`（周日）为锚现拼一份。于是同一个产品显示两种周，
而**真正的日历显示的是那种在这个渲染器支持的 12 种语言里只对英美一种成立的周**。

改法：与另外两张网格共用同一个数组，日索引改成 `(getUTCDay()+6)%7`。

**A/B，同一 URL（Playwright 读 `/planner`）**：

```
before  weekdayHeader ["вс","пн","вт","ср","чт","пт","сб"]  неделя 2026-09-06 – 2026-09-12
after   weekdayHeader ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"]  неделя 2026-08-31 – 2026-09-06
```

（2026-09-06 是周日：修好之后它落在本周最后一列，而不是把下一周整个拉过来当本周。）

测试：`tests/calendar-week-starts-monday.test.mjs`（4 条），含一条纯算术断言
（周一→0、周日→6，且 2026-09-06 所在周从 2026-08-31 起），不钉源码形状。

两个改动都跑过既有的日历族测试（8 个文件 34 条，0 红）与 `verify`（typecheck / build 全过）。

## 四、每条规则的实测证据

服务端拒绝，不是前端隐藏按钮。全部走 Bearer + `/api/trpc`，探针脚本在
`<运行根>/inputs/probe.sh`，创建的行当趟删干净。

| 规则 | 写在哪 | 成功 | 被拒 |
|---|---|---|---|
| календарь 只有管理员能建 | `roles`（契约） | admin → 200 | user → 403 `Role is not allowed to create Calendar` |
| 事件颜色跟随其日历 | `business-rules.ts` | 不填颜色建在 Семья → 读回 `Зелёный`；改到 Работа → 读回 `Красный` | —（只补值，不拒） |
| 同一日历同一天不重叠 | `business-rules.ts` | 09:00–10:00 接在 08:00–09:00 之后 → 200 | 08:00–10:00 压住已有 → 409 `уже занято 08:00–09:00: Проба цвета` |
| 结束必须晚于开始 | `rules.validation.effect.refuse` | 09:00→14:00 → 200 | 14:00→09:00 → 400 |
| 目标当前值不超过目标值 | `rules.validation.effect.refuse` | 10 / 4 → 200，`progress=40` | 10 / 11 → 400 |
| 员工 telegram_id 唯一 | `rules.validation.effect.unique` | 空闲 id → 200 | 重复 `164179929` → 409 |
| 任务勾完推高计划计数 | `rollup.where` | vitest：`taskCount 2 / doneCount 0→1 / donePercent 0→50` | — |

非法与越界输入（同一趟，表结构与 17 条演示事件全部完好）：

| 提交 | 结果 |
|---|---|
| `startTime: "08:00'; DROP TABLE manus_records;--"` | 400 `Начало не входит в число доступных вариантов` |
| `target: "abc"`（数值列） | 400 `Целевое значение должно быть числом` |
| `current: -5`（`validation.min 0`） | 400 `Текущее значение не может быть меньше 0` |
| `status: "Взломано"`（状态机外） | 400 `Статус не входит в число доступных вариантов` |
| `calendar: "нет-такого"` | 400 `calendar: reference is unavailable` |

## 五、下一个人会踩的三个坑

1. **`preview` 起的是 `tsx`，不是 `tsx watch`。** 改完 `business-rules.ts` 必须重启 preview。
   本轮踩过一次：第一趟探针里颜色为 `null`、重叠被放行，看起来像规则写错了，其实是服务端还没加载它。
2. **`schedule` 只有 `dateField` 这一个入口，写错键不会有任何报错**（投影静默丢整块，
   `derive`/`scaffold`/`verify` 全绿）。判断「日历面到底挂上没有」要去编译出来的
   `contract.ts` 里搜这个视图有没有 `schedule` 键。
3. **`nocode payload derive` 的 `shape` 里没有 `queries`，但 `commands.queries` 是真的。**
   本轮四个 `queries` 都被采纳了（`derive` 没有报 `metric-query-undeclared`），
   指标因此带上了口径标签。
