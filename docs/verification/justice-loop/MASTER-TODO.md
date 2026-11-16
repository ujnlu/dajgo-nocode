# 当前待办（2026-09-07 改写）

> 上一版停在「Round-1、20 题」，而循环已跑到 round-44、范围是 101 题；它的 P1 清单 18 条里
> 8 条早已做完、10 条只做了一半，照着它干活会重修一遍。2026-09-07 把三份积压文档
> （本文件、`docs/nocode-evaluation-deductions-2026-09-05.md`、`renderer-backlog.md`、
> `reassessment-2026-09-05.md`）逐条对源码核过一次，只留核实后仍开着的条目。
> 旧版的流程约定（并发、tmux、评分闭环）搬到文末「历史约定」。

评估口径：`final = D1 × Quality × D0`，D1 每条判据约占 1/20 到 1/29。时间只看会不会多一个
模型回合或多一道流水线阶段，确定性代码改动记 0。题数用 `node bench/score-summary.mjs`
从 `temp/justice-run/results/*.json` 算，不手抄。

## 已做（2026-09-07 这一轮）

| # | 条目 | 落点 |
|---|---|---|
| 1 | 根测试套件 15 红清零：4 条生成测试断言过期、locale 两条断言过期、文档权限两条断言过期、样式/门语义/geo 依赖/打包缓冲各一 | `tests/*`，源码零改动；`geo-*` 要先在仓库根 `npm ci` |
| 3 | transition `allowedRoles` 投影到客户端并按角色收窄画边 | `open-shell.mjs` 投影、`types.ts`、`records.ts availableTransitions(…, role)`、`entity-list-view.tsx` 逐行传 role；`transition-allowed-roles-projection.test.mjs` |
| 8 | 四个结构补 `data-record-id`：periodic-grid、related-records、reminder-inbox、activity-feed | `record-markers-on-secondary-structures.test.mjs`；`catalog-views` 委托 List 已标，`record-agenda` 默认关是刻意的（与日历格重复计数） |
| 16 | `extend` 接受 navigation-only 载荷，并校验它指向的 View 存在且未重复 | `extend-contract.mjs`，`extend-navigation-only.test.mjs` |
| 17 | Actions 表头挂 `data-column-role="actions"`（nocode 与 forge 两份模板） | 采集器那一端早就在读它 |
| 19 | 周期任务加 `schedule: { every: day\|week\|month, at, dayOfMonth, dayOfWeek }`，到点跑一次、错过补一档、账本去重 | `scheduled-jobs.ts`、`scheduled-jobs-sqlite.test.mjs` 23 条；`payload-help` 与 `handover` 文案 |
| 25 | teardown 前缀表补 `justice-* / rerun-* / fable-*`，加 `--prefix=` | `scripts/worktree-teardown.mjs`；`--apply` 要由人跑 |
| 26 | 删掉被跟踪的三个空文件 `probe.*` | |
| 27 | 三份过期文档顶部加更正块；本文件改写 | |
| 28 | 评分汇总脚本 | `bench/score-summary.mjs`，会列出 `final10` 与乘积对不上的题 |

## 本轮后半段已做

| # | 条目 | 落点 |
|---|---|---|
| 4 | `record_transitioned` 三种步骤运行时早就在跑；补 `payload-help` 触发器文档与 `open-shell` 对它盖章列的投影 | `transition-owned-fields-projection.test.mjs` +1 |
| 6 | 字段级 `sensitive` / `restricted` 写进 `payload-help`（只写实测到的行为） | 语料 3/101，不做 brief 提示 |
| 9/10 | dashboard、chart、period-report 三个聚合面 CSV/XLSX 导出（`tabular-export.tsx`）；导入导出全走 `command-outcome.ts` 的 `reportExport` / `reportImported` | `aggregate-surfaces-export-and-outcome.test.mjs` |
| 11 | PDF iframe 内联、文本可展开预览、外链 `download`，详情弹窗与详情页两个调用点 | `document-preview.ts`、`document-preview-on-detail-surfaces.test.mjs` |
| 15 | 读时派生列（rollup/formula/valueTemplate/derived）在造数五个写入出口一律不生成，回执 `derivedSkipped`；autonumber 与 workflow 写的列刻意保留 | `seed-derived-columns.test.mjs` |
| 24 | `fixture-value-realism.test.mjs` 合入 13/13：U12 留空默认、U23 守恒上限、U27 公差已修；U22 现状已绿 | `blankByDeclaredDefault` / `conservationCeilings` / `evalAccessPins` |

## 已收尾（2026-09-07 晚）

- U31 逐账号 PIN：`evalAccess.pin: "per-account"` → `accounts[].pinHash`，四层接通（`b33ec20c`）。
- teardown `--apply` 已跑：撤 50 个 worktree、删 71 条分支；`justice-r9` 与 `wt-nocode-incident-ef` 逐行证实并入后打包（`~/lhs/dajago/tombstones-2026-09-07.bundle`）删除。
- `temp/feishu.env` 移到 `~/.config/dajago/feishu.env`。

## 第二轮收尾（2026-09-07 晚，「做」之后）

- `documents[].roles`：`tests/document-roles-enforced.test.mjs` 落地，真 tRPC caller 过真 router，两半都钉。
- 列表页 Excel/PDF 导出去掉 `disabled`，重入在处理函数开头拒绝。
- `preview.mjs doorFor` 预填带逐账号 PIN；共享 pinHash 时印一句另行交付。
- forge.test「package tree」：迷你树补锁文件，`package-tree` 对空 `node_modules` 容错。
- 符号链接环：删掉 `assets/manus-web-dev/node_modules/node_modules`；它在 15:50–16:01 间被人手工重建过一次，
  根 `build.mjs` 现在遇到包里任何符号链接直接拒绝（`BUILD_SYMLINK_IN_PACKAGE`）。
- 两个包都在干净树上重打：nocode 14.5MB，安装态 3689 通过 0 失败，doctor 12/12；根包 10.6MB / 3,046 项
  （原 32.2MB / 9,906），playwright-core 一份。

## 仍开着

- **浏览器 QA 采集器 `bindRoleWithoutSwitcher` 只读共享 `NOCODE_EVAL_PIN`**：在 assets 层引不到派生函数，
  接的话是第三份 `evalAccessPins` 副本；nocode 主线不跑浏览器 verify。

## 核实后不改

- **12 视口填充。** `visual-score.mjs fillMetrics` 数的是截图里有墨迹的行占比，占位 `min-h` 只加边框
  不加墨迹；nocode 外壳 `<main className="flex-1">` 没有居中；详情页已接 `RelatedRecords`。剩下的只有
  内容密度，那是逐题的事。
- **5 非表单防双击。** 1/101，排在所有 P1 之后。
- **14 semantic-proof 的 provenance 与 report 通道。** 纯测量工具，外部 rubric 不读。
- **18 运行时语言切换。** 5/101，但第二语言是全篇的事（209 处 chrome 文案 + 标签 + 种子），每题多一个
  AI 回合，落进耗时长尾。
- **20 入站 webhook。** 2/101，做出来也只能是 mock。
- **21 五条 `fable-*` 车道。** detail-tabs 1、时间格 2、自助注册 1；车道已随 teardown 撤。
- **22 REST、支付、XITT 转 forge。** 保持阻断。
- **23 行业包修正。** 评测题走 derive 不碰包，对得分 0。

## 量过判不做（101 份请求原文，剪掉评测样板段后人工逐句判）

- **7 归属列只读**：0/101 写「不可改」；运行时更新时已用库存值盖回 `ownerId/createdBy/tenant`。
- **13 级联关系**：明确写父子删除策略 4/101，其中真级联删除 1 份、要求拒删/保留 3 份，阻断会把三份判反。
- **13 pending-only lifecycle**：语料 0/101；417 包 1207 个 status 字段里「只有一个状态」0 个（transitions 为空的 325 个全是被打成 status 的分类枚举）。
- **13 缺 default 升 block**：不升，每次 block 是作者一次重来。

## 清单之外的三条主线

逐题手写落地页 19 题平均 +2.69；夹具审校 1.3 秒换 D1 +0.095；请求第 6 章的规则接进 AI 修复包。
上面这些条目做完的意义是让主线跑在一个不假红、不假绿、不 OOM 的地板上。

## 历史约定（保留，勿删）

- 生成 App 放在 `/tmp/justice-nocode-runs*` 或 `/home/ubuntu/lhs/dajago/justice-apps/`，不混入主工作区。
- 修改前重新读当前代码和 `git status`，保留其他会话已完成的改动；多个会话不得同时改同一文件。
- 评分不是静态猜测，必须基于已生成 URL 的真实页面和 inspector 证据；`URL_READY` 后才可评分。
- 区分 `ETIMEDOUT`、`529 Overloaded`、`exit 0 无结果`、`exit 143` 和真正的业务失败；失败自动补跑，结果不覆盖旧轮。
- 每轮保存 score、dimensions、criteria、timings、截图与日志；`disqualified` 必须列 blocker。
- 单个 App 的 AI 修复最多两轮；规则化修复先过回归测试再构建 skill。
- 合入 `use-no-code` 之后同一次操作里 `npm run teardown -- --apply` 拆台。
