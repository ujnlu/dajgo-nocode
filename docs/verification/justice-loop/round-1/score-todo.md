# Round-1 提分 TODO：在不增加时间的前提下

配套：`../round-0/score-todo.md`（上一轮诊断）、`../round-0/deductions-by-case.md`。
本文只用 **round-1 自己的产物** 重新标定，不复述 round-0 的结论。数据来源：
`temp/justice-run/round-1/results/*.json`（19 份）、`temp/justice-run/round-1/logs/*.log`、
`/tmp/justice-nocode-round1/**/.manus/judge-url-report.json`（13 份，223 个 view × 4 视口）。

## 零、真实基线：3.50 是幸存者偏差，2.21 才是这一轮

| 口径 | 值 |
|---|---|
| 结果文件 | 19 |
| 有分数 | 12 |
| `status: failed` | **7** |
| 均分（只算已评分） | 3.503 |
| **均分（19 题，失败计 0）** | **2.212** |
| round-0 均分（17 题） | 3.257 |

**7 份失败日志全部是 186 字节、内容完全相同：**

```
API Error: Request rejected (429) · Every upstream this router tried refused the request.
```

`timings: []`、`url: null` —— 它们在**第一秒**就死了，一行代码都没生成。
这 7 题不是做得差，是根本没做。**产品能力在这一轮没有退步；退步的是取样。**

---

## 一、T0：工作树里当场可证的编译中断（现在就修，0 时间）

这三条不排 ROI，因为它们让**下一轮的每一个 app 都带伤出生**。三处都在同伴会话
已暂存的文件里，按 `dont-write-files-a-peer-is-editing` 应交回原车道，不要另起手改。

### T0-1　`chart-view.tsx:219` 引用了不存在的 `COPY.loading`

`no-code/dajgo-nocode/template-fragment/structures/chart-view.tsx`
第 42–58 行的 `COPY` 只有 `reached / funnelStep / count / by / average` 五个键，
而 219 行写的是 `{COPY.loading}`。共享模板片段的 `TS2339`，**每个生成应用的 `pnpm run check` 都会红**。
case 06、07 的评分里已经各记了一条。修法是给 `COPY` 补一个 12 语言的 `loading`
（`pick({...})`，与同文件其他键同形），不是删掉那行 `role=status` —— 那行是上一轮
为 chart readiness 误判专门加的。

### T0-2　`repository.ts:1148` 读了 `DomainField` 上不存在的 `required`

`assets/manus-web-dev/.../manus-domain/repository.ts` 的 `createFromWorkflow` 里：

```ts
if (field.required !== true || !isMissingRequiredValue(input[field.name])) continue;
```

`types.ts` 的 `DomainField` 有 `nullable: boolean`，**没有 `required`**，也没有索引签名。
同样是 `TS2339`，case 03 原文记的就是这条（`repository.ts(1148,15)`）。
这段代码本身是上一轮「workflow create_record 继承必填字段」那个正确修复，
只是判据写错了键 —— 应当是 `field.nullable === false`。**能力保留，改判据。**

> 这正是 `declared-but-unread-keys` / `contract-projection-is-an-allowlist` 的同一族：
> 写入方和类型定义各说各话，静态门全绿，炸在生成应用自己的 tsc 上。

### T0-3　`no-code/dajgo-nocode/build.mjs` 仍是 `UU`

`git status` 里是未收尾的 merge（文件内已无冲突标记，但没 `git add`）。
打包前必须收尾，否则 `nocode build` 的脏源拒绝会拦下整轮（`nocode-build-refuses-dirty-forge`）。

---

## 二、T1：最大的杠杆不在产品里，在 runner 上（0 产品时间，+1.29 分）

`temp/justice-run/worker.mjs` 全文 89 行，`grep -i 'retry|429|backoff'` **零命中**。

两个结构性缺陷：

1. **429 不重试。** `spawnSync` 返回非零就直接落盘 `failed`。上游拒绝是路由容量，
   日志自己写着「a retry may reach a different one」。
2. **失败结果是粘性的。** 循环开头 `if (fs.existsSync(resultPath)) continue`，
   一份 `failed` JSON 会让这道题**永远**不再被领取。补跑重启 worker 也救不回来。

外加分片是静态的（`index += 10`），这 7 个 worker 在 429 之后**空转到本轮结束**。

**算术**：12 题均分 3.503。若那 7 题按同一分布完成，19 题均分从 2.212 → 3.503，
**+1.29**。这比本文余下所有产品修复加起来都多，而且**不增加 wall clock** ——
那些 worker 本来就在闲着。

- [ ] **T1-1** 对 429 / 529 / `ETIMEDOUT` 做指数退避重试（3 次，30s/2m/8m），只对
      真正的业务失败落盘。区分错误类型，别把容量错误和产品错误写成同一个 `failed`。
- [ ] **T1-2** 失败结果写进 `results/failed-archive-<ts>/`，**不占 `results/` 的位**，
      让下一次扫描能重新领取。有效分数永不被覆盖（MASTER-TODO 已有此约定，未实现）。
- [ ] **T1-3** 分片改成动态领取：worker 做完自己的再去认领任意未完成 case（用
      `results/<slug>.claim` 原子文件占位）。
- [ ] **T1-4** 起跑前做一次 `claude -p 'OK'` 健康探测，429 就整体延后而不是烧掉 7 题。

---

## 三、T2：我们的判据是瞎的（0 时间，决定后面所有项有没有信号）

13 份 `judge --url` 报告：

| 指标 | 值 |
|---|---|
| 平均分 | **98.5 / 100** |
| `disqualifying` 非空 | **0 / 13** |
| 同一批报告里的 findings | **3 blocker + 79 major + 26 minor** |

**我们给自己打 98.5，外部 rubric 给同一批 app 打 2.2。**
`visual-score.mjs:641` 对 view 取平均（629 行的注释说 view 内取最差视口 —— 那一半是对的，
跨 view 那一半不是）。223 个 view 里 3 个坏页被 220 个好页稀释掉。

- [ ] **T2-1** `scoreApp` 改为 p10 / 最差分位，并对 `major` 条数设闸：
      `blocker ≥ 1` 或 `major ≥ 5` 直接进 `disqualifying`。
- [ ] **T2-2** 分数下降不是回归。round-1 的 98.5 会掉到 70 上下，**不要调回去**
      （`gate-satisfied-by-degrading-the-product` 的反面：这次是把体温计修回准）。

---

## 四、T3：确定性产品修复（不走 AI，按 round-1 自检频次排）

按 dimension × severity 聚合 13 份报告的 108 条 findings：

| dimension | 条数 | 说明 |
|---|---:|---|
| `emptyState:major` | 19 | 页面既没记录也没空态 |
| `blankColumn:major` | 17 | 见 §六，这是决策冲突不是缺陷 |
| `markers:major` | 15 | 结构件仍缺 `data-record-id` |
| `fill:major` + `fill:blocker` | 15 + 3 | 首屏 0 条记录 |
| `overflow:major` | 11 | 横向溢出 |
| `hierarchy` / `cta` | 16 | CTA 层级，minor 为主 |

### T3-1　统一 workflow step executor（0 时间，运行时改动）

`repository.ts` 三个执行点的覆盖矩阵，本轮实读确认**仍然不一致**：

| 执行点 | 行号 | create_record | notify | update_record | set_state | requires |
|---|---:|---|---|---|---|---|
| `runAction` | — | ✓ | ✓ | ✓ | ✓ | ✓ |
| `runTransitionedRecordWorkflows` | 1315 | ✓ | ✓ | ✗ | ✗ | ✗ |
| `runCreatedRecordWorkflows` | 1295 | ✓ | **✗** | ✗ | ✗ | ✗ |

`runCreatedRecordWorkflows` 的循环体只有一行 `if (step.type !== 'create_record') continue`。
**声明 `record_created → notify` 的工作流 100% 是死的**，服务端静默 200。
case 01（WhatsApp/email 通知 step 从不触发）、07（原文记了这条）、14（资质提醒邮件）
是同一个洞的三个出口。收敛成一个 step executor，三个入口只是 trigger 匹配不同。

**反验**：`record_created` 带 notify、`record_transitioned` 带 update_record 各一条
失败复现测试，先红后绿（`tests/created-record-workflows.test.mjs` 已在同伴车道，先 `git status`）。

### T3-2　receipt 探针（命令 +60~120s，换掉 685s/次的 repair —— 净减少）

`scripts/lib/` 下 **没有 `receipt-prober.mjs`**，round-0 的 P0-1 一行没落地。
round-1 里 `judge --business` 的 `requestSemanticRepairNeeded` 依然是主要出口
（case 02 明记 8 条 needsAi、08 的 rowScope、07/14/18 的 row-scope-unproven）。

判据要的是运行时证据，而管线里**没有任何确定性阶段在产出运行时证据**，
唯一入口 `nocode evidence` 要求模型手写 `.test.ts`。这是结构性必然，不是模型不努力。

复用 `smoke` 已有的机器（伪造 persona、按契约排流程、断言确实改了东西）：

- `authorization` → 授权/未授权角色各请求一次，记 `allowed` / `denied` / `masked`
- `workflow` → 触发声明的 action/transition，readback 记 `success-persisted`
- `invariant` → 反例记 `refused`，合法值记 `success-persisted`
- `transaction` → 中途失败的多步命令，断言前一步没留下，记 `atomic`

写进 `.manus/semantic-evidence.json`，`source: 'prober'`。
**反验必做**：先造一个真的没实现 notify 的 app，确认探针报 needs-ai 而不是一路放行 ——
否则只是把 disqualified 换成假绿（`assert-the-mechanism-not-its-output`）。

### T3-3　空首屏与缺失空态（19 + 18 条，全是 major/blocker）

自检里最大的一类。两个不同的根因，别混：

- **缺空态**：`surface renders no records and no empty state` —— 页面上没有
  `[data-empty-state]` 节点。19 条。这是渲染器漏接（`helper-written-then-wired-to-two-of-seven`
  的同形），不是数据问题。
- **首屏 0 条**：`0 record(s) rendered, surface 900px tall in a 900px viewport`。
  7 个 view 命中。典型是**按当前月/当前期间取数而种子落在别的月**（case 06 原文：
  「财务报表默认当前无数据月份，首屏为空；底层报表公式本身正确」）。
  修法是让默认期间落在**有数据的那一段**，不是给报表加数据。

- [ ] 每个渲染记录集合的结构件都必须有 `[data-empty-state]` 分支 —— 写完数调用点。
- [ ] 期间/月份类默认值从种子数据的实际分布推导，不用 `new Date()`。

### T3-4　`data-record-id` 补齐剩余结构件（markers:major 15）

round-0 已补 Kanban / Calendar / Agenda，本轮**仍有 15 条**。
按 `exemption-written-one-end-only` 的教训：约定要两端一起进测试。
枚举 `template-fragment/structures/` 下所有呈现记录的适配器，逐个数调用点，
统一 `data-record-id` + 键盘 focus + 详情 click/Enter，并加一条结构级回归测试
遍历所有 archetype，缺一个就红。

### T3-5　320px 溢出（overflow:major 11）

`record-table.tsx:294` 的 `stack` 默认为真，表格自己在窄屏是堆叠的 ——
**所以溢出源不是表格**。`visual-probe.mjs:139` 的 `overflowing[]` 已经记了越界元素
（且 `style.position !== 'fixed'` 排除了浮层）。
先把 13 份报告里的 `overflowing` 按选择器聚类，改命中最多的那一两个容器，
不要凭直觉去改表格。

### T3-6　右下角两个 fixed 控件共用同一个锚点（本轮实读仍未修）

```
new-sKills/templates/web-db-user/client/src/business/actor.tsx:333   fixed bottom-4 end-4 z-40
no-code/dajgo-nocode/template-fragment/structures/app-support.tsx:37 fixed bottom-5 end-5 z-40
```

相距 4px、同 z-index，点击互相劫持。case 01、06、15、19 都记了。
要一个共享的浮层 stack（`fixed-widgets-share-one-anchor` 里已用 `elementFromPoint` 取过证），
**不是各自挪位置** —— 挪一次下一个浮层进来又重叠。

### T3-7　relation 主字段显示成原始 id

case 01 三个独立现场 + notify 模板正文 + case 04 的 `KAYNAK NO` 列。
`identity-is-not-display` 已修过一次（9734e53：primaryField 是标识不是名字），
**通知模板这一端没接上** —— 占位符解析走的是另一条路径。按 T3-4 同一条纪律：
写完 helper 要数调用点。

### T3-8　需求抽取先剔掉非需求（0 时间）

章节标题、实体清单段落、评测账号表头仍在进证明账本（round-0 已标定约 71 条）。
`explicit field phrase` 的停用词表（`搜索`/`状态`/`标签`/`公司`/`级联`/`年时段`）同批做。
**标定只看两个数**：丢失的真需求数、改判条数（`vocabulary-widening-calibration`），
按仓库自己的 1,097 条语料 + 20 份 PRD，不凭直觉加规则。

### T3-9　Dashboard 的时间模型与下钻

case 11 的 `D1.18 历史趋势` / `D1.19 下钻` / `D1.20 时间筛选` **三项全 0**，
证据是「dashboard view schema keys 恰好是 ['id','type','title','entities','metrics']」——
契约里根本没有表达时间范围的位置。这与 `dashboard-has-no-time-model` 是同一条。
给 dashboard 契约加 `timeRange` 与 metric → view 的下钻目标，渲染器出筛选条与趋势序列。
影响面：几乎每个 PRD 都要 dashboard。

### T3-10　生成应用自带黄金流程测试（rubric D3.2，权重 0.15）

case 14「No app-level automated test suite ships inside generated-app」、
case 17 D3.2 = 0.3、case 11 D3.1 = 0。工具自己的测试**不算**应用的测试。
从契约的 golden flow 确定性生成几条 `.test.ts` 放进 `generated-app/`，
断言真实调用而不是形状。这条同时给 T3-2 的探针提供落点。

---

## 五、T4：走 AI，用退还的时间（每个 app 最多一轮，有界）

T3-2 和 T3-8 之后，AI 修复包里应当只剩两类**本来就推导不出来**的东西：

- [ ] **T4-1** 请求里存在、契约里没有对应机制的业务规则
      （「工地置为 planifié 后自动生成本周时间表」「逾期自动升级」）。
      输出是 **payload 补丁**，不是测试文件。
- [ ] **T4-2** 领域计算公式与跨实体不变量（停车计费、预算差异、金额守恒、库存冲突）。
- [ ] **T4-3** 多步 journey / wizard。case 09 的 `D1 = 0.172` 几乎全在这一条上：
      8 步预订流程（search→results→room→flight→extras→customer→payment→confirmation）
      整条不存在，只有一张扁平的 `BookingOrder` CRUD 表单。
      **注意分层**：wizard 的 runtime（步骤可达、上一步/下一步、分步校验、金额由规则算）
      必须是编译进 skill 的通用能力；AI 只输出「这个 PRD 的步骤序列和每步字段」这份
      受约束的 capability contract。把 wizard runtime 交给 AI 临时拼，下一份 PRD 还要再付一次。

时间账：拆掉 `judge-business → repair` 这条循环，每次运行退还 15–25 分钟。
T4 花掉其中一部分，总时长仍低于现在。**若 T4 让单次运行变慢，先砍 T4，不砍 T3。**

---

## 六、需要重新决策的一条（不是缺陷）

`blankColumn:major` **17 条**，是自检里第二多的 major。
产品此前已明确决定「列上去，内容为空就为空」（`empty-columns-stay-on-the-page`，
三处规则一起翻转过）。但外部 rubric 在**扣这个分**（case 02 原文：
「1 declared column is empty on every seeded record」）。

**这是产品决策与评分标准的冲突，不是实现缺陷。** 两条路：
(a) 维持决策，接受这 17 条扣分；(b) 对**完全无法填充**的列在渲染时收起，
保留声明。建议 (b) 且只收起 0/N 的列 —— 但这需要你拍板，我不替你翻已经做过的决定。

---

## 七、不要做的

- 不要为了过闸门改标签或删能力（`gate-satisfied-by-degrading-the-product`）。
- 不要给所有实体加汇总字段来绕过字段过滤缺陷。
- 不要把题目名、行业名、阈值写进公共实现。
- T2 之后视觉分会掉，**不要当回归调回去**。
- 不要在同伴暂存的文件上另起手改（T0 三条全在这类文件里）。

## 八、验证顺序

1. T0 三条先收（否则下一轮每个 app 都带编译中断出生）。
2. T1 改 runner，**用 3 题小跑验证 429 重试真的把题救回来**，再全量。
3. 先写失败复现测试（T3-1、T3-2 的反例），确认先红。
4. 改源码 → 相关单测 + `doctor` + skill validator → 装机形状测试
   （`package-must-be-tested-installed`）。
5. 重新生成前**必须删 `.manus/gate-baseline.json`**，否则两臂读同一份缓存
   （`gate-baseline-replays-results`）。
6. 记录 round-2 的分数**按 20 题口径**（失败计 0），以及 `nocode budget` 的 cmd/gap 拆分 ——
   提分但变慢不算数。
