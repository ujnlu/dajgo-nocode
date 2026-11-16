# Round 31 — complex-saas-06 MANERVA 建筑行业项目管理平台 重跑

- 状态：**已完成**，2026-09-06；车道 `justice-r14`；运行根 `/tmp/j31/app`，产物在 `docs/verification/justice-loop/runs/j31-manerva/`
- 重跑理由：首轮（round-13j）**≈0.45**，D1 0.60。20 条等权里 0 分与 0.3 分的九条**全部**是渲染器画不出的形态：多层级范围（WBS）、OL/SL 导入与差异预览、PL 保存回、时间线依赖/关键路径/进度滑块、Feed 卡片快速操作、市场视觉搜索、三级联系人。
- 手段：首轮那份载荷 + **五张手写页**（`pages/views/` + `guard-pages --apply`）+ 六条 `business-rules.ts` 规则。这是最大的一道 complex-saas（13→18 实体、23 视图、7 角色）。

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 10:51:41 → 10:52 | 交付决策按 §6「租户隔离/RLS」与「数据隔离」两条标 server |
| 载荷增补（5 实体 / 5 手写页视图 / 5 actions / 18 条 entityPresentation） | → 10:54 | 首轮载荷可复用，省掉整个作者轮 |
| derive（两回合：先按它点名的 5 件事补，block 2→0） | 10:53:47 → 10:54:30 | 0.5s / 0.4s |
| scaffold | 10:54:29 | **15.5s** |
| 手写页 + guard-pages + 播种审校 | → 11:07 | 审校回填三类：自环关系、7 处占位、生成器不产值的列 |
| verify → preview → **URL_READY** | **11:10:01** | **距 brief 18m22s** |
| 业务规则 6 条 + 测试 9 条 + 两处技能修复 | → 11:40 | 见下 |
| 终版 smoke / judge --business / judge --url | 1m06s / 6s / 4m07s | **ok 9 检查** / **97 good（proved 53、needsAi 0）** / **96（四视口，mean 99）** |

单阶段成本：scaffold 15.5s、redomain 13s、verify 19s、smoke 66s、judge --business 6s。三次 redomain 各要重放一次「装页 + 守卫 + 夹具」，做成了 `install-pages.sh` 一条命令。

## 五张手写页

| 页 | 兑现了首轮扣掉的 | 关键实现 |
|---|---|---|
| `wbs.tsx` | 多层级范围（0.3）、范围独立数据 | 深度优先展开的范围树；导出 `rollUp()` —— 父节点的成本是子树汇总，不是存下来的一列 |
| `library-sync.tsx` | OL/SL 导入（0.3）、PL 保存回与差异预览（0） | 两栏：可选导入的库 + 项目库逐行「旧值 / 新值 / 差异（含百分比）」；导出 `diffOf()`；「保存回」把库的现价接受为快照 |
| `progress-board.tsx` | 时间线依赖 / 滑块（0.6）、进度滑块（D2 0.3） | 甘特条按日期算宽窄；导出 `criticalPath()` —— 关键路径由依赖图**算出来**（带环保护），不读那一列；进度滑块写回记录 |
| `card-feed.tsx` | 卡片快速操作（D2 0.6） | 已读/未读/已处理是记录上的一列（换台设备仍然一致），不是浏览器偏好；按角色过滤 |
| `marketplace.tsx` | 视觉搜索（0.6）、WhatsApp 联系 | 导出 `visualSimilarity()`：按图片自己的视觉标签做 Jaccard —— 没有向量索引时「以图搜图」的诚实形态；无收件箱，联系走 `wa.me` |

## 六条业务规则（`business-rules.ts`，9 条测试全过）

项目代码「最多 4 位数字、自动生成、唯一」（并把契约的 autonumber 前缀从 `P-` 去掉）；防超付；变更单自算「旧值/新值/差异」第三项；变更单落库后把新值搬到它记的那条 BOQ 行；锁定的 BOQ 行拒绝直接改数量；批准报价 → 同项目 BOQ 行随即锁定 + 同项目唯一批准。

## 本轮修的技能缺陷（两条，都可泛化）

**一、一个撇号让整页的授权判据归零**（`scripts/capability-coverage.mjs`）。`liveCode` 遇到 `'` 就一路扫到下一个 `'`，不管跨多少行 —— 而 JSX 正文里的撇号写起来与字符串定界符一模一样：`<p>A parent's figure is the sum of the …</p>`。那一个 `'` 从这里吞到文件后面的下一个引号，连同中间的活代码一起。整页因此读不出它自己的守卫：`pageGuards` 两问全 false，`judge --business` 记 `authorizationGuardMissing` blocker，整份 disqualified —— 而 `viewReachableBy` 与 `<ReadGate>` 一个字没少。本轮三张页同时中招，业务分 **0**。

单引号与双引号字符串**不能跨行**（未转义的换行在两者里都是语法错误），所以没闭合就不是字符串 —— 与这个文件对正则的处理同一条道理，它的注释早就写过「扫描停在换行，一处歧义只损伤自己那一行」。反引号照旧跨行。全树标定（758 个 `.tsx`）：输出改变 6 个文件，方向**全部**是改动后多保留活代码（465 到 12,371 字符，`ComponentShowcase.tsx` 最多），没有一个反向。修完业务分 0 → 72。`tests/jsx-apostrophe-hides-guards.test.mjs` 3 条。

**二、`guard-pages` 写出用了 `pick` 却没导入 `pick` 的页面**（`scripts/guard-pages.mjs`）。同一种病：`binds(code, name)` 问的是 `\bname\b` 出现过没有，而出现这些名字最常见的地方正是页面自己的散文 —— `<p>… or pick a listing and see what looks like it</p>`。那个 `pick` 让导入注入认定这页已有 `pick`，于是不写那行 import，而它接着生成的守卫正要调用 `pick({...})`：`TS2304: Cannot find name 'pick'`，typecheck 红，工具报告的却是「已守卫」。

改为只认绑定的四种写法（import 名单、`const`/`let`/`var`/`function`/`class` 声明、解构、形参）。原注释「一页把这些名字绑给了别的东西时不能靠加 import 修好」的意图仍然成立 —— 那是绑定，不是提及。`tests/guard-pages.test.mjs` 增 2 条（8/8）。

## 载荷层记下的坑（不是技能缺陷）

- **`actions` 的键是 `type` 不是 `kind`**：写成 `kind` 编译出 `type: "undefined"`，`contract-defects` 把五条命令全判成「服务端没有可执行的一步」。
- **`ChangeOrder.changedField` 是给人读的闭集**（「Quoted quantity」/「Unit cost」），不是列名 —— 规则按列名匹配它永远不成立，静默地什么都不做。规则里放一张映射表。
- **审校是增量的**：只有这一轮变化过的实体进分片，其余留在 `industry/fixture-plan.json`。回填脚本对缺席的表要退化为空表，不能当错误。
- **词表要长过记录数**：`LISTING[index % LISTING.length]` 在记录数涨到 6 而词表只有 5 时让两行共用一个标识，`fixtures` 唯一性门直接判红。改为越界即报错，不取模。
- **自环关系**：生成器把 `parentScope` / `dependsOn` 指回记录自己，于是范围树全是根、依赖图没有边。空关系要**删键**，写 `''` 会被判成「没有记录叫这个名字」。
- **`phone` 型的种子被无条件剥离**：`--apply` 的 surfaceProjection 把 contacts 的电话列整根摘掉。展示用的联络号码写 `text`。
- **`update(entity, id, input, expectedVersion, actor)`** 是五个参数；漏掉 `expectedVersion` 时 actor 落在它的位置上，报 `Cannot read properties of undefined (reading 'role')`。
- **vitest 用 `:memory:` 库**（`database.ts` 读 `process.env.VITEST`），种子数据不在那里 —— 每条测试自己把要问的行建出来，走真的仓储与真的授权。
- **`redomain` 会用默认渲染重写 `pages/views/`**：手写页每次重派生后都要重放，做成 `install-pages.sh`。

## 视觉分的四轮（79 → 87 → 87 → 87 → **96**，mean 99）

`judge --url` 头一次 79 分、12 条发现，全部落在手写页上 —— 声明式渲染器替作者挡掉的那些事，
自己写页面就要自己负责。四轮各修掉什么记在这里，因为中间**两轮什么都没修掉**，而误读这件事
本身比那两条 finding 更贵：

1. **79 → 87**：progress-board 六个 `Save` 都是主按钮（改次级）、甘特两列在窄屏叠成一列、
   card-feed 平板首屏空 65%（补一条统计带）。
2. **87 → 87，findings 一字未变**。第一反应是「判据缓存了」，取证否掉了它：把
   `min-w-[42rem]` 加到表格上再跑，报的数字从 `426px` 变成 `679px` —— 判据每次都在读新页面。
   数字会动，才说明改动进了浏览器。
3. **87 → 87**。真正的原因是**改的地方不是它说的地方**，有两处：
   - `[&>label]:min-w-0` 是 Tailwind 的任意变体；而 `<select>` 的固有宽度由它最长的那条
     option 决定，父级压不住。改成写在元素自己身上的常规类。
   - card-feed 那两个新区块渲染不出来，因为它们挂在 `mine.length > 0` 上，而 `mine` 是空的：
     `audience` 存的是人从闭集里挑的**标签**（「Project manager」「Administrator」），
     `role` 是 **id**（`pm`、`admin`）。这两个角色打开就是一张空页。比对改为同时认角色的
     label 与它按 `/` 分开的每一段。
4. **96 分，mean 99**（四视口；单跑 mobile 99）。overflow blocker 全部消除。前三轮都没承认的事实：**七列的表在 390px 下无论
   怎么放都比视口宽**。`overflow-x: auto` 那层判据不认 —— 它读的是 `documentElement.scrollWidth`，
   而 `visual-probe.mjs` 里那条豁免只写在**元素采集**一侧（见未决项）。窄屏干脆不出表格：
   同一批数据画成卡片，列名跟在值旁边。这是响应式该做的事，不是为过判据的迁就。

两个方法论上的教训：**同一条 finding 连着不动，先让证据里的数字动一下**（改一个必然改变它的量，看报告跟不跟）—— 分不清「判据没看见」和「改错了地方」时，这一步最便宜。以及**inline style 探针**（`overflow-x: hidden` 直接写在 style 上）能在一次跑里排除「Tailwind 没生成这个类」这一整类可能。

## 未决（判据侧，有实证但这一轮不改）

`visual-score.mjs` 的 overflow 判据读 `documentElement.scrollWidth`，而它自己给的 fix 写着
「give the widest element a min-width of 0 **(or `overflow-x: auto` on its own scroller)**」；
`visual-probe.mjs` 里那条「祖先里有没有一个真的能横向滚的盒子」的豁免（`inOwnScroller`）只
作用在 `overflowing` 元素列表上，不作用在这条整页判据上。照着提示把宽表放进自己的滚动区，
整页判据照旧报 blocker。同一个文件的注释已经承认过这个矛盾并只修了一半 —— 与
[[exemption-written-one-end-only]] 同形。没有在这一轮改，是因为改它要重新标定「什么算整页
横滚」，而本轮已有的证据只够说明矛盾存在，不够定新阈值。

## 剩余的 6 条

- **4 条 `timeline|cta|minor`**：内置 Timeline 视图把每个条目画成「争主操作」的控件。条目用的是
  `RECORD_LINK`（链接样式）而非 `PRIMARY_ACTION`，所以判成主按钮要靠 computed style 才能定性 ——
  不是这一轮引入的，也不在手写页里。没有据此改渲染器（[[justice-rubric-is-literal-ui-tweaks]]：
  别为过条目改坏渲染器），记在这里。
- **2 条 `card-feed|whitespace|major`**（desktop / tablet 首屏下方空一半）：`audience`↔`role`
  的比对已修（见上），统计带与「按项目」两个区块也补了，但两个宽视口下这一页的内容仍撑不满
  首屏。这一页本来就只有四张卡片 —— 再往下堆是填充物，不是内容。

## 结果

首轮 ≈0.45 →

| 门 | 结果 |
|---|---|
| `judge --business` | **97 / good** · proved 53 · repairable 0 · **needsAi 0** · 零 blocker |
| `judge --url`（四视口） | **96** · mean 99 · 0 blocker |
| `smoke` | ok · 9 检查 |
| `verify` / typecheck | ok / pass |
| 业务规则测试 | 9/9 |
| URL_READY | 距 brief **18m22s** |

剩余差距在 S3 上传管线、数据库 RLS 触发器、真离线同步这类需要外部服务的条目上，属交付形态之外。

## Round 31 · 评分（2026-09-07 02:04–02:45，score-only，非作者会话）

按 `restart-rerun-plan` P1：复用 `/tmp/j31/app`（不重建、不改源），从 `wt-justice-r14` 起 `preview --port 4323`（3.8s 就绪），按 rubric `8bcdd72d…`（Schema 1.9，D1 20 条等权 0.05）逐条实测。探针脚本、原始结果与四张证据截图在 `runs/j31-manerva/score-probe/`；逐条分与理由在 `temp/justice-run/results/complex-saas-06__MANERVA_建筑行业项目管理平台.json`。

| 维度 | 分 | 主要依据 |
|---|---|---|
| D0 | 1.00 | 23 路由 × 六账号零 pageerror/console error、无错误边界、无越权读写；三处候选缺陷按 dedupe 各记在 D1.8 / D1.6 / D2.8 |
| D1 | **0.6475** | 满分 2 条（项目代码、可启动）；0.85 ×6；0.7 ×1（库导入）；0.6 ×5（报价唯一批准、锁行、VO 时机、进度、角色/导航）；≤0.45 ×6（WBS 0.4、保存回 0.3、联系人 0.4、租户 0.3、离线 0.3、文件管线 0.45） |
| D2 | 0.79 | 手机端建交货 1.0、卡片按钮 1.0、响应式 1.0；滑块 0.3（假成功）；时间线过滤/报价编辑 0.6 |
| D3 | 0.60 | 租户/审计触发器/S3 三条 0.3；项目码逻辑 1.0；测试 0.6（走的不是 UI 那条路） |
| D4 | 0.6571 | 超付 0.85、持久化 1.0、稳定 1.0、失败路径 0.85；离线 0；付款箱 0.6（管理员可改删）；租户 0.3 |
| D5 | 0.95 | 六账号落点与刷新 1.0；无泄露 1.0；非法输入 0.85（unit 超选项集被收） |
| D6 | 0.60 | 锁行拒改有据，但锁可勾掉、批准不落锁、未锁可手改、VO 批准前已写 |
| D8 | 0.575 | 可读性/响应式 0.75；IA/旅程 0.5；数据可信 **0.25** |
| Quality | 0.6865 | 0.20·D2 + 0.15·D3 + 0.18·D4 + 0.12·D5 + 0.20·D6 + 0.15·D8 |
| **Final** | **0.4445 → 4.45 / 10** | D1 × Quality × D0；前值 round-26 6.3（扣分表）/ round-13 4.5（ALL-101）|

作者轮写的 **97 / 96 / ok** 是结构闸与视觉闸的分，rubric 逐条实测落在 **4.45**。差距全在闸门看不见的地方，六条按证据强弱排：

1. **手写页把关系值当 id 比，对下发数据失效。** 服务端把 `parentScope / dependsOn / scopeNode / project` 按主字段下发（`SN-0001`、`Site mobilisation`、`P-0001`），四张页却与 `row.id` 比。结果：WBS 12 条种子范围全画成 Level 1、Own cost 全「—」、Rolled up 全 **$0**（`score-probe/admin-wbs.png`）；进度板六条 sprint 的「after」全空、关键路径只剩最后一条（`pm-progress-board.png`）；库同步在 12 个项目下都是「Every line matches the library」，而种子里 6 条 PL 行在漂移（`admin-library-sync.png`）；卡片项目名显示 No project。页面自己建的记录（存 id）是好的——这就是作者轮为什么没看见。与 [[business-rules-relation-lookup-needs-both-keys]] 同根，客户端也要两个键都认。
2. **五角色打不开两张核心页。** 承包商/工头/PM/会计/供应商开 `/wbs`、`/library-sync` 都是 No access——round-31 新加的 ScopeNode / LibraryItem / ProjectLibraryItem / Contact 只给了 admin 读权限（API 403 佐证），导航却对这些角色照常列出。黄金流程第 2、3 步的执行者是承包商。
3. **报价规则不在 UI 走的路径上。** `afterUpdate` 里的「同项目唯一批准 + 批准锁行」只在 `update()` 触发；UI 的「Approve (locks BOQ)」是 transition（`records.ts:1416`），`repository.transition` 只触发 before/afterTransition。实测同项目两版报价先后批准都成功，批准后 BOQ 行 `locked` 仍是 undefined。vitest 9 条走 `update()` 全绿——[[declared-but-never-executed]] 的镜像。
4. **VO 落库即写回。** `afterCreate` 把 newValue 搬进 BOQ：VO 还是 Pending 时 BOQ 已变，PM 拒绝后也不回滚；迁移标签「Approve (writes back to BOQ)」本身什么都不写。
5. **滑块假成功。** `percentComplete` 是公式列，update 200 但值不变；页面据 UI 状态报「is now 75% complete.」，刷新回 40%。
6. **数据可信度。** 项目名是人名、预算 1200 对 BOQ 成本 49770、发票 Unpaid 却 balance 0、PO Sent 却已交齐、Sprint 100% 却 Planned、市场钢筋/脚手架配汽车照片（`visitor-marketplace.png`）、服务端拒绝文案是中文。

实测成立的部分（没扣或少扣）：项目代码自动发号与查重、超付两次被拒、PO 状态只前进（三条路都 400）、字段级授权（工头只能改 quantityActual）、行级 FeedCard 授权、锁定行拒改并在表单里挡下、手机端 390px 带照片建交货并持久、四视口零溢出、六账号落点与刷新、零控制台错误、vitest 22/22。

其它：`payload.actions` 五条没编进 `plan.actions`（`action` 过程 404，UI 也不画）；`remove` 在无 `deletion.managerRoles` 时是硬删（trash 表为空，trash/restore 对所有角色 restricted）；`transition` 批准要 `approvalNote`（requireFields），探针第一轮因此全 403，第二轮补上后才测到第 3 条。

清理：探针创建的记录全部删除（live 记录含 J31Q = 0，`manus_trash` 0 行，指向已删记录的 131 条审计行已清），被改过的种子行（sprint-2/4 `confirmedBy`、feedcard-4 `readState`、BI-0002 `quantityQuoted` 同值写回）已还原；实体计数回到种子数。4323 的 preview（pid 3384363）留着给主会话复核，不用时 `kill 3384363`。

**Final：4.45 / 10**（round 31，2026-09-07，branch justice-r14，prior 6.3）。
