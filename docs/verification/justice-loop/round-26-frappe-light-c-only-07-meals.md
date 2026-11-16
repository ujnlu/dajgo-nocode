# Round 26 · frappe-light-c-only-07 · 餐饮记录应用（ko-KR）

盲跑 PRD（`temp/justice-run/blind/frappe-light-c-only-07__-.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；评价标准在 URL 出来之后才读。
运行根 `/home/ubuntu/lhs/jt-runs/meals07-final`（探索轮在 `meals07`），URL `http://127.0.0.1:4326`。载荷、决策脚本、审校脚本、计时、取证在 `runs/j26-meals/`。

## 计时（最终根：brief → 四门全绿 149s；URL 36s）

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief / delivery | 0s / 0s | 包 `tob/restaurant-management` 覆盖 15%，走 derive |
| payload 编写（首轮） | ~3m | Restaurant / MealRecord 两实体、单角色、Dashboard+两张查询列表+CalendarView+列表+Chart、`layout: bottom-tabs`、「이거 먹었어요」= run_workflow → create_record |
| derive | 1s | 首轮被 `NOCODE_EXTERNAL_API_UNSUPPORTED` 拦下（PRD 点名 POST/GET /api/meals），`--allow-trpc-only-api` 重跑并在交付说明披露 |
| scaffold / fixtures（含脚本回放的韩语审校值） | 8s / 1s | ko-KR 无词表，食堂名与记录全靠审校；关系列曾整列错位一格（见修复 3） |
| verify | 21s | 32/32 proved，typecheck 只有模板层两条既有 warn |
| **URL_READY** | **T0+36s** | |
| smoke ∥ judge --url | 104s | 3/12 流程（查询列表上的新建判 unprojected 属预期）；judge --url 100 |
| verify / judge --business / handover | 9s | 100 good |

## 技能源码修复

1. **工作流新建记录的反馈**：`run_workflow` 的 `create_record` 步骤写在别的实体上时，按钮所在行不变、新记录在别的页，200 后界面毫无反应。
   适配器动作结果新增 `createdEntities`，`useRecordCommand` 按实体各弹「已新建 <标签>」（실测：「식사 기록 항목을 새로 만들었습니다」）。
2. **日历**：今天格子 `data-today` + 内描边高亮；日详情面板给带 `image` 列的记录画 48px 方形缩略图。
3. **审校分片认作者写的关系值**：`mergeReviewShards` 原来把记录里的关系列一律丢掉、按位置沿用计划配对——六条餐食记录的「식당」整列错位一格。现在命中目标分片审校后身份的值按作者的来（测试 `review-shard-pins-relation`）。
4. **`NOCODE_CHARTS_NOT_DRAWN` 误报 Dashboard**：`DeclaredDashboardCharts` 早就画、且按页面月份取数；信了警告的作者把「本月分类统计」挪去了不分月的 Chart 页。预检改为 Dashboard 沉默，测试同步。

## 评分（冻结 rubric；Final = D1 × Quality × D0）

D0 = 1.0。D1（10 条等权）= **0.73**：推荐/收藏「먹었어요」保存+toast 0.85×2（走 tRPC 而非 /api/meals）；月历圆点 1.0；日卡片 0.6（有缩略图+餐厅名，无「이거 먹었어요! 🍽️」文案与끼니）；上次餐食可编辑 0.85；本月分类统计 0.85（在仪表板，不在 /records）；历史页顺序 0.3；底部「记录」标签 1.0；`GET /api/meals?month=` 0；可启动 1.0。
Quality ≈ 0.823（D2 0.96、D3 0.85、D4 0.93、D5 0.90、D6 0.60（KST 日界未处理）、D8 0.73）→ **Final ≈ 0.60**。

天花板：两条 REST 端点（0.2 of D1）与 PRD 逐字的单页组合。101 份题只有 4 份点名 `/api/` 路径，未为此建对外 REST 外观（候选：payload `api.resources` → nocode 写 Express 路由，forge 模板留挂载桩）。

## 教训

- `cd … && … && (子任务) &` 会把整条 `&&` 链丢进后台，后面的门在主仓库 cwd 里跑并把 `.out` 写进仓库；门一律用绝对路径。
- 韩语等无词表语言的审校值要连关系列一起写，并靠修复 3 让它生效；否则「按位置配对」在作者换过顺序后必错。
