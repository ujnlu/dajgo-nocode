# Round 15 — Pilates 课程取消与例外管理（light-web-hard-b-plus-c-05）

盲跑：URL 产生前没读评价标准。产物 `/tmp/jt-fable-pilates/app`，URL `http://127.0.0.1:4324`
（`eval.role1@example.test` 学生 / `eval.role2@example.test` 教师 / `eval.role3@example.test` 管理员，
另有 `student@test.com` / `teacher@test.com` / `admin@test.com`，口令 `EvalOnly!2026`）。
交付说明 `HANDOVER.md` 由 `nocode handover` 生成。用的是 `wt-justice-rental` 里的 nocode（含本轮修复）。

先记一笔走错的路：本轮最初选的是 frappe-complex-06（桌椅租赁），跑到 verify 时发现另一个会话在同一个
`/tmp/jt-rental` 上做同一道题，双方互相覆盖了 15 分钟。留了 `PEER-NOTE` 换题；那一段里修掉的
`documentLayoutDefects` 的 `parent` 解析缺陷保留在本分支。

## 打点（机器同时有 6 个同伴会话，load 1.4 起步）

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief | 1s | pack 10% → derive 路径；`prd-payload --draft` 只画出 Entity1…Entity6 与一个字段 |
| 载荷手写（7 实体 / 6 状态机 / 3 角色 / 16 视图）| ~3m30s | 全是模型时间 |
| derive ×3 | 1s 各 | 第一版 20 视图；按导航闸门重构成 11 视图（见下） |
| scaffold | 15s | |
| redomain ×2 | 12s + 27s | 取消记录去掉报名关系；视图重构 + 密钥改文本码 |
| fixtures apply / review / apply --reviewed | 1s 级 | 审校是一个确定性脚本（`review-seeds.mjs`），不是 AI |
| verify ×3 | 51s / 53s / 92s | 第一次红在 navigation-access（学生 5/16） |
| preview | 11s | |
| **brief → URL** | **16m26s** | 命令 1m20s，其余是模型往返（含一次结构重构） |
| smoke / judge --url / judge --business / evidence | 124s / 97s / 35s / 2s | 首轮 blocked / 94 / 75 disqualified |
| 第二圈（判据修复、种子分布、关系标签、弹窗迁移门、探针）| ~45m | |

## 分数（`Final = D1 × Quality × D0`，六档制）

| 门 | 首轮 | 修后 |
|---|---|---|
| verify | ok | ok |
| smoke | blocked（Enrollment update 409）| ok 8/8（1 skip） |
| judge --url（4 视口）| 94 / mean 99 | **99 / mean 100**（剩 teacher-register 两条 hierarchy minor）|
| judge --business | 75 / disqualified（needs-ai 22→5）| **97 / good** |

按冻结 rubric 逐条自评（真浏览器探针 `score-probe.mjs` / `detail-probe2.mjs` + 运行时验收测试 `acceptance.pilates.test.ts` 6/6）：

* D1 19 条等权：1.1 取消（35h 课 → 已取消，自动生成取消记录 CX-202609-0013）1.0；1.2 不足 24h（10h 课）被拒、
  提示「不可取消也不可补回」1.0；1.3/1.4 例外补回与不可补回 0.85（规则在测试里证，UI 路径没逐步点）；
  **1.5/1.9 周/月/年视图 0.3（只有月历）**；1.6 个人资料 1.0；1.7 密钥 1.0；1.8 凭密钥注册 0.85；1.10 教师课程详情 0.85；
  1.11–1.16 管理员改课/改学生/改教师/撤销例外/移动学生/多角色一致 1.0；1.17/1.18 首页↔面板 0.85（靠导航分组）；1.19 1.0
  → **D1 ≈ 0.88**
* D2 0.90（视图切换 0.6）· D3 0.925 · D4 0.95 · D5 0.96 · D6 0.96 · D8 0.80（共享渲染器）→ Quality ≈ 0.92
* D0：没找到 blocker；学生弹窗里还画着一个 disabled 的「标记逾期未取消」（admin 专属边）算 1 个 minor → 0.95
* **Final ≈ 0.77**（D0 取 1.0 则 0.81）。天花板在周/年视图与共享渲染器的 D8。

## 抓到并修在 skill 里的（全部带测试，`justice-rental` 分支）

1. **`documentLayoutDefects` 把 `documents[].parent` 解析成「全应用第一个有同名字段的实体」**（`new-sKills/scripts/contract-defects.mjs`）。
   Budget 版式 `parent: "customer"` 落到先声明的 Event 上，父行的 `phone` 被报「Event declares no such field」，verify 红，
   而运行时 `document-model.ts` 按本实体关系目标解析、PDF 印得好好的。改为同一种解析。
2. **只授 `{ read, transitions }` 的角色在详情弹窗里没有迁移按钮**（`record-detail-dialog.tsx` 三处只问 `canUpdate`）。
   学生行只有「查看」，弹窗里「取消课程」disabled——整条核心流在页面上不存在，verify/smoke/judge 全绿。改为 `canUpdate || transitions`。
3. **角色读不到关系目标表时关系列印 6–8 秒空白**：tRPC 默认重试让 403 停在 pending，`FieldValue` 的 awaitingName 期间印 `—`，
   judge 截图正落在窗口里（course-calendar「teacher (0/4)」×4 视口 major）。三处一起改：QueryClient 对拒绝类错误不重试；
   `useRelationLabelSources` 的 answered 认 isError / failureCount>0 / idle；`useListsAcross` 的 memo 键纳入 failureCount。
   同一条理由，拒绝类查询错误从 console.error 降为 warn。judge --url 94→99。
4. **semantic-proof 的 workflow 判据只看映射实体自己的状态机**：4 条需求按名词落到只读的 `Cancellation` 账上，
   带 `success-persisted` 回执照样 needs-ai。加第三扇门：映射实体没有状态机/命令时看一跳相邻实体，**且只在回执里有
   success-persisted 时才走**。判据 75/disqualified → 97/good。

## 没修、记在这里的

* **连接实体播种塌到同一父记录**：Enrollment 10 行全是「林小雅」，(学生,课程) 成对重复触发 `unique` 规则 409，smoke update 假红。
  `valueForField` 单测里轮转正常，问题在后面的配对阶段，没追到。本轮改 `planning-response.json` 的关系值绕过（分片不含关系键，
  删掉 fixture-review/ 再 `--apply --reviewed`；重播种后要重启 preview）。
* 周/月/年视图：`TemporalCalendarView` 只有月；rubric 两条 D1 + 一条 D2 直接封顶，通用价值不大，没做。
* `EntityForm` 页在 320/390 只有两档字号（hierarchy minor ×2）。
* 学生弹窗里 admin 专属边「标记逾期未取消」画成 disabled 而不是缺席（`lifecycle-stepper` 的既有行为）。
* 全量套件：nocode 3274 条里红的只剩干净基线上同样红的那几条（命令行过滤、playwright-core 位置、seeder workflow、loadChromium、月范围同源）；
  弹窗改动付了 nocode.test.mjs 里 3 处钉死断言；forge 1311/1312（那条 ru 状态词表在基线上同样红）。

## 后续处理（同日第二个会话，`justice-fable2`）

上面「没修、记在这里的」四条里处理了三条，第四条是既有设计：

* **连接实体播种塌到同一父记录** —— 插桩三处（生成后 / 配对后 / 补空列后）定位到 `fixture-relation-coherence.mjs` 的
  `choose`：生成阶段 6 名学生轮转正常，配对阶段把生成器没填的**可选**关系 `exception`（Exception 在 Enrollment 之后生成，
  池为空）排在第一位、绑到第一条例外，再把 `student` 拖成同一人。改三处：可选且未填的关系不参与绑定；必填未填的按行号
  轮转（单关系分支的 `pool[0]` 同样改为轮转）；`rules.validation.unique` 的关系元组在配对后去重。真实生成器复现：
  10 行报名 6 名学生轮转、(学生,课程) 零重复、unresolved 10→2。四条新测试。
* **日历只有月视图** —— `TemporalCalendarView` 加周/月/年三种范围（`data-calendar-mode` 按钮，默认月不变；年模式是
  12 个月卡带计数与前三条，点进月；周模式 7 格；议程、空态、翻页按范围走）。真浏览器 1440/390：月 35 格、周 7 格、
  年 12 卡、年→月跳转、零溢出、零控制台错误。rubric 的 D1.5/D1.9/D2.1 由 0.3/0.3/0.6 可提到 1.0，Final ≈0.77 → ≈0.86。
* **表单页手机上只有两档字号** —— 小屏 `--text-xs` 被抬到 14px，帮助句进不了第三档；独立表单页没有分节时用实体名做
  唯一的一节（16px）。judge --url 99 → **100**（mean 100，零扣分）。
* **学生弹窗里画着 disabled 的 admin 专属边** —— 既有设计（`lifecycle-command-availability` 测试：「a refused step is
  drawn and marked, never dropped」，缩短的生命周期比灰按钮更误导），保留。
