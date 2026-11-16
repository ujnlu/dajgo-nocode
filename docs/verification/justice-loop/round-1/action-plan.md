# Round-1 → Round-2 执行清单

配套：同目录 `score-todo.md`（诊断与 ROI 排序）。本文只回答「**我要怎么做**」——
每条给出改哪个文件、改成什么、用什么命令反验、花多少时间、依赖谁。

**总时间账在 §6。结论先说：整条清单的净时间是负的**，因为它拆掉了
`judge-business → repair` 循环（685s/次）和 7 个空转 worker。

---

## 0. 已完成（本次会话，可立即使用）

### ✅ T1　runner 不再被一次 429 判死

`temp/justice-run/worker.mjs` 已重写。四处改动：

| 改动 | 原状 | 现状 |
|---|---|---|
| 容量错误 | `429` → 立即落盘 `failed` | 退避重试 3 次（30s / 2m / 8m） |
| 失败结果 | 粘性，`existsSync` 让该题永不再被领取 | 容量类归档到 `failed-archive-<stamp>/`，位子让出来 |
| 分片 | 静态 `index += 10`，做完就退出 | 先做自己的分片，再动态领取任意未完成（`claims/*.claim` 原子占位） |
| 起跑 | 直接开打 | `claude -p 'OK'` 健康探测，整批 429 时全体延后 |
| 失败诊断 | 只写 `claude exit 1` | 把 `API Error:` 那行带进结果 JSON |

**反验（已跑，机制级不是形状级）**：从 worker 源码里取出 `reclaimable`/`CAPACITY`
直接判定 round-1 的 19 份真实结果 —— 7 份可重跑、12 份保留、
业务失败（日志无 429）不重跑、已有分数不覆盖。**四条全中。**

> 这一步抓到一个如果不反验就会静默失败的缺陷：那 7 份 JSON 的 `error` 字段
> 只有 `claude exit 1`，429 从来没进过结果文件（API 返回错误，进程只是退出码 1，
> `child.error` 为空）。只读 `error` 的重跑判据会把这 7 题永久判死。
> 现在 `reclaimable` 在证据不足时回落读日志尾部。

**你现在可以做的第一件事 —— 把 round-1 补完（8 题，用本来空转的槽位）：**

```sh
cd /home/ubuntu/lhs/dajago/dajgo-app-template
tmux kill-session -t justice-nocode 2>/dev/null || true
JUSTICE_STATE_DIR=temp/justice-run/round-1 \
JUSTICE_RUN_BASE=/tmp/justice-nocode-round1 \
  node temp/justice-run/launch.mjs
tmux ls | grep justice          # 10 个窗口
```

待补 8 题：`10 12 13 15 16 18 19`（429 判死）+ `20`（从未跑过）。
12 份已有分数的会被 `reclaimable` 挡住，不会重跑、不会被覆盖。

**验收**：`results/` 20 份齐全，`failed-archive-*/` 里有 7 份归档。
按 20 题口径重算均分 —— 这一步单独就把 2.212 抬到 3.5 上下，**且不占新增时间**。

---

## 1. 立刻做：三条编译中断（0 时间，必须在 round-2 生成前收）

这三处都在**同伴会话已暂存的文件**里。按 `dont-write-files-a-peer-is-editing`，
不要另起手改 —— 要么等那条车道收，要么和它的作者确认后由**单一集成者**改。

### T0-1　`chart-view.tsx:219` 引用不存在的 `COPY.loading`

```sh
sed -n '42,58p;219p' no-code/dajgo-nocode/template-fragment/structures/chart-view.tsx
```

`COPY` 只有 `reached / funnelStep / count / by / average`。改法：补一个与同文件其他键
同形的 12 语言 `loading`：

```ts
loading: pick({ in: 'Memuat', zh: '加载中', 'zh-TW': '載入中', pt: 'Carregando',
  en: 'Loading', es: 'Cargando', de: 'Wird geladen', it: 'Caricamento',
  fr: 'Chargement', ja: '読み込み中', ar: 'جارٍ التحميل', ko: '불러오는 중', tr: 'Yükleniyor' }),
```

**不要**删掉 219 行那句 `role=status` —— 它是上一轮为 chart readiness 误判专门加的。

**反验**：`grep -c "COPY.loading" chart-view.tsx` 与 `grep -c "^  loading:" chart-view.tsx`
都为 1；然后跑一次真实 scaffold + `nocode verify`（`verify-by-scaffolding-not-by-unit-tests`：
跨层字段单测看不见）。

### T0-2　`repository.ts:1148` 读 `DomainField` 上不存在的 `required`

```sh
sed -n '1145,1150p' assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts
grep -n "required?" assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/types.ts   # 零命中
```

`DomainField` 有 `nullable: boolean`，没有 `required`，也没有索引签名。
改法是改判据不是改能力：

```ts
if (field.nullable !== false || !isMissingRequiredValue(input[field.name])) continue
```

**反验**：`node --test no-code/dajgo-nocode/tests/created-record-workflows.test.mjs`
（该文件在同伴车道，先 `git status`），再跑一次装机形状的 typecheck。

### T0-3　`no-code/dajgo-nocode/build.mjs` 仍是 `UU`

```sh
git status --porcelain no-code/dajgo-nocode/build.mjs   # UU
grep -n '^<<<<<<<\|^>>>>>>>' no-code/dajgo-nocode/build.mjs   # 文件内已无冲突标记
git add no-code/dajgo-nocode/build.mjs
```

未收尾的 merge 会让 `nocode build` 的脏源拒绝拦下整轮（`nocode-build-refuses-dirty-forge`）。

---

## 2. 第二步：把体温计修准（0 时间，决定后面每一条有没有验收依据）

### T2-1　`visual-score.mjs` 跨 view 平均 → 分位 + 条数闸

```sh
sed -n '625,660p' no-code/dajgo-nocode/scripts/lib/visual-score.mjs
```

629 行「view 内取最差视口」是对的，641 行**跨 view 取平均**不是。
223 个 view 里 3 个坏页被 220 个好页抹平：13 份报告平均 98.5、`disqualifying` 0/13，
而同一批报告里有 **3 blocker + 79 major + 26 minor**，外部 rubric 给同一批 app 打 2.2。

改法：

1. `scoreApp` 的总分取 **p10**（或最差 10% 的均值），不取算术平均。
2. 增加条数闸：`blocker ≥ 1` 或 `major ≥ 5` → 直接进 `disqualifying`。
3. 报告里同时保留旧的算术平均，命名为 `meanScore`，**只作对照不作判据**。

**反验（A/B，必须删缓存）**：

```sh
rm -f .manus/gate-baseline.json          # gate-baseline-replays-results
# 用 round-1 已有的 13 份报告离线重算,不需要重跑浏览器
node -e '……读 judge-url-report.json,新旧两套打分并排打印'
```

**验收标准**：round-1 那 13 份的分数应从 98.5 掉到 70 上下，且至少 3 份进
`disqualifying`。**分数下降就是这一步的成功信号，不要调回去。**

---

## 3. 第三步：确定性产品修复（不走 AI，按 round-1 自检频次排）

13 份报告 108 条 findings 的分布，即为下面的排序依据：

```
emptyState:major 19 │ blankColumn:major 17 │ markers:major 15
fill:major 15 + blocker 3 │ overflow:major 11 │ hierarchy/cta 16
```

### T3-1　统一 workflow step executor　【最高频，0 运行时开销】　—— **notify 那一半已做（2026-09-04）**

```sh
sed -n '1295,1338p' assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts
```

实读确认的覆盖矩阵：

| 执行点 | 行 | create_record | notify | update_record | set_state | requires |
|---|---:|---|---|---|---|---|
| `runAction` | — | ✓ | ✓ | ✓ | ✓ | ✓ |
| `runTransitionedRecordWorkflows` | 1315 | ✓ | ✓ | ✗ | ✗ | ✗ |
| `runCreatedRecordWorkflows` | 1295 | ✓ | **✗** | ✗ | ✗ | ✗ |

`runCreatedRecordWorkflows` 循环体第一行就是
`if (step.type !== 'create_record' || typeof step.entity !== 'string') continue`。
**声明 `record_created → notify` 的工作流 100% 是死的，服务端静默 200。**
case 01（WhatsApp/email 通知从不触发）、07（原文记了这条）、14（资质提醒邮件）
是同一个洞的三个出口。

改法：抽一个 `runWorkflowStep(step, actor, record, entityName, workflowId)`，
三个入口只做 trigger 匹配，步骤分派共用。

**反验（先红后绿，两条各一）**：

```sh
# 1) record_created 带 notify → 断言 outbox 里出现一条
# 2) record_transitioned 带 update_record → 断言目标字段真的变了
node --test no-code/dajgo-nocode/tests/created-record-workflows.test.mjs
```

先在**未改的**代码上跑，确认这两条是红的；再改，确认转绿。
只看「改完是绿的」不构成证据（`assert-the-mechanism-not-its-output`）。

**已完成的那一半**：`runCreatedRecordWorkflows` 现在与 `runTransitionedRecordWorkflows`
形状一致地执行 `notify`。A/B 用校验和验过：旧写法红、新写法绿。

**剩下的一半为什么没一起做**：`set_state` / `update_record` **不能照搬进触发器路径**。
`applyStateMove` 自己会回调 `runTransitionedRecordWorkflows`（`repository.ts:1452`），
一条自带状态步骤的触发器工作流会**自激递归**。这一半要先有一层「正在执行的 workflow 链」
防护才能收敛，属于单独一个改动，不该混在 notify 这一条里。

### T3-2　receipt 探针　【拆掉 685s/次的循环，净减少时间】

```sh
ls no-code/dajgo-nocode/scripts/lib/ | grep -i receipt   # 空 —— round-0 的 P0-1 一行没落地
```

`judge --business` 对 `needsAi > 0` 一律 disqualified，而全流程里唯一写 receipt 的
入口是 `nocode evidence`，它要求模型在生成的 app 里逐条需求手写 `.test.ts`。
**判据要运行时证据，管线里没有任何确定性阶段在产出运行时证据** —— 所以
needs-ai 是结构性必然，AI 回合被用来补一个探针本该自动补上的东西。

新增 `scripts/lib/receipt-prober.mjs`，复用 `smoke` 已有的机器（伪造 persona、
按契约排流程、断言确实改了东西），对每条 request-owned 需求按家族探测：

| 家族 | 探测 | 写入 receipt |
|---|---|---|
| authorization | 授权角色 + 未授权角色各请求一次 | `allowed` / `denied` / `masked` |
| workflow | 触发声明的 action/transition，readback | `success-persisted` |
| invariant | 送反例 → 送合法值 | `refused` + `success-persisted` |
| transaction | 中途失败的多步命令，断言前一步没留下 | `atomic` |

写进 `.manus/semantic-evidence.json`，`source: 'prober'`；
`semantic-proof.mjs` 只需接受新来源，判据本身别放宽。
`nocode evidence` 保留，作为探针够不着时的补充。

> receipt 是**封闭的 7 值枚举**（`evidence-receipts-fixed-vocabulary-and-frozen-contractkeys`），
> 不要新造词。

**反验（这条最容易变成假绿）**：

```sh
# 造一个真的没实现 notify 的 app —— 把 workflow 的 notify step 删掉再跑探针
# 期望:探针报 needs-ai,不是一路放行
```

**如果这个反例被判 proved，就是把 disqualified 换成了假绿，必须回退。**

### T3-3　空首屏与缺失空态　【19 + 18 条 major/blocker】

两个不同的根因，别混：

- **缺空态**（19 条）：`no [data-empty-state] node in the page`。渲染器漏接，
  是 `helper-written-then-wired-to-two-of-seven` 的同形。
  枚举 `template-fragment/structures/` 下每个呈现记录集合的结构件，**数调用点**，
  缺一个就红的结构级测试。
- **首屏 0 条**（7 个 view）：`0 record(s) rendered, surface 900px tall in a 900px viewport`。
  典型是按 `new Date()` 取当前月而种子落在别的月（case 06 原文：
  「财务报表默认当前无数据月份，首屏为空；底层报表公式本身正确」）。
  改法：期间/月份类默认值**从种子数据的实际分布推导**。
  这是渲染器的默认值问题，不是给报表补数据。

**反验**：改完重跑 `judge --url`，`emptyState` 与 `fill` 两个 dimension 的 major 条数
应显著下降；用 T2-1 修准后的分数看，不看旧的 98.5。

### T3-4　`data-record-id` 补齐剩余结构件　【markers:major 15】

round-0 已补 Kanban / Calendar / Agenda，本轮**仍有 15 条**。
枚举所有 archetype 适配器，统一 `data-record-id` + 键盘 focus + 详情 click/Enter。
按 `exemption-written-one-end-only`：约定要**两端一起进测试** ——
写下约定的同时立刻 grep 另一端。

**反验**：一条遍历全部 archetype 的结构级回归测试，缺一个就红。

### T3-5　320px 溢出　【overflow:major 11】

```sh
sed -n '294,317p' no-code/dajgo-nocode/template-fragment/structures/record-table.tsx
```

`stack` 默认为真，表格在窄屏是堆叠的 —— **所以溢出源不是表格，别去改它**。
`visual-probe.mjs:139` 的 `overflowing[]` 已经记了越界元素
（且 `style.position !== 'fixed'` 排除了浮层）。

```sh
# 先把 13 份报告里的 overflowing 按选择器聚类,改命中最多的那一两个容器
node -e '……聚合 judge-url-report.json 的 overflowing[].selector'
```

**凭直觉改容器 = 白改一轮。先聚类。**

### T3-6　右下角两个 fixed 控件共用同一个锚点

```
new-sKills/templates/web-db-user/client/src/business/actor.tsx:333    fixed bottom-4 end-4 z-40
no-code/dajgo-nocode/template-fragment/structures/app-support.tsx:37  fixed bottom-5 end-5 z-40
```

相距 4px、同 z-index，点击互相劫持。case 01/06/15/19 都记了，**本轮实读仍未修**。
要一个**共享的浮层 stack**，不是各自挪位置 —— 挪一次，下一个浮层进来又重叠。

**反验**：`elementFromPoint` 取证（`fixed-widgets-share-one-anchor` 里用过这个办法），
断言两个控件的命中矩形不相交。

### T3-7　relation 主字段显示成原始 id

case 01 三个独立现场 + notify 模板正文，case 04 的 `KAYNAK NO` 列。
`identity-is-not-display` 修过一次（9734e53），**通知模板这一端没接上** ——
占位符解析走的是另一条路径。同 T3-4 的纪律：写完 helper 要数调用点。

### T3-8　需求抽取先剔掉非需求

章节标题、实体清单段落、评测账号表头仍在进证明账本（约 71 条）。
`explicit field phrase` 的停用词表（`搜索`/`状态`/`标签`/`公司`/`级联`/`年时段`）同批做。

**标定只看两个数**：丢失的真需求数、改判条数（`vocabulary-widening-calibration`），
按仓库自己的 1,097 条语料 + 20 份 PRD 跑，**不凭直觉加规则**
（`calibrate-scanners-against-the-corpus`）。

### T3-9　Dashboard 的时间模型与下钻

case 11 的 `D1.18 历史趋势 / D1.19 下钻 / D1.20 时间筛选` **三项全 0**，
证据是「dashboard view schema keys 恰好是 `['id','type','title','entities','metrics']`」——
契约里根本没有表达时间范围的位置（`dashboard-has-no-time-model`）。
给 dashboard 契约加 `timeRange` 与 metric→view 的下钻目标，渲染器出筛选条与趋势序列。
**影响面：几乎每个 PRD 都要 dashboard。**

### T3-10　生成应用自带黄金流程测试（rubric D3.2，权重 0.15）

case 14「No app-level automated test suite ships inside generated-app」、
case 17 D3.2 = 0.3、case 11 D3.1 = 0。**工具自己的测试不算应用的测试。**
从契约的 golden flow 确定性生成几条 `.test.ts` 放进 `generated-app/`，
断言真实调用而不是形状。这条同时给 T3-2 的探针提供落点。

---

## 4. 第四步：走 AI（每个 app 最多一轮，有界）

T3-2 和 T3-8 之后，AI 修复包里应当只剩两类**本来就推导不出来**的东西。
固定流程，**禁止「失败 → AI 分析 → 全量 verify → 再失败 → AI 再分析」的循环**：

```
读取需求 → 一次输出 domain/view/workflow/acceptance 补丁 → 静态校验
→ 确定性生成 → 只重跑受影响的验证
```

- [ ] **T4-1** 请求里存在、契约里没有对应机制的业务规则
      （「工地置为 planifié 后自动生成本周时间表」「逾期自动升级」）。
      输出是 **payload 补丁，不是测试文件**。
- [ ] **T4-2** 领域计算公式与跨实体不变量（停车计费、预算差异、金额守恒、库存冲突）。
- [ ] **T4-3** 多步 journey / wizard。

**T4-3 必须分层，否则每份 PRD 都要重付一次：**

| 层 | 归属 | 内容 |
|---|---|---|
| wizard **runtime** | **编译进 skill** | 步骤可达、上一步/下一步、分步校验、金额由规则算、端到端 smoke |
| 这个 PRD 的**步骤序列** | AI | 受约束的 capability contract：`{steps:[...], fieldsPerStep:{...}}` |

case 09（XITT）的 `D1 = 0.172` 几乎全在这一条：8 步预订流程
（search→results→room→flight→extras→customer→payment→confirmation）整条不存在，
只有一张扁平的 `BookingOrder` CRUD 表单。同一套 wizard runtime 之后能覆盖
电商、保险投保、开户、结算这一类 PRD。

**把 wizard runtime 交给 AI 临时拼，下一份 PRD 还要再付一次。**

---

## 5. 需要你拍板的一条

`blankColumn:major` **17 条**，是自检里第二多的 major。
产品此前已明确决定「列上去，内容为空就为空」（`empty-columns-stay-on-the-page`，
三处规则一起翻转过）。但外部 rubric 在**扣这个分**（case 02 原文：
「1 declared column is empty on every seeded record」）。

**这是产品决策与评分标准的冲突，不是实现缺陷。** 两条路：

- **(a)** 维持决策，接受这 17 条扣分。
- **(b)** 对**完全无法填充**（0/N）的列在渲染时收起，保留声明。

建议 (b) 且只收起 0/N 的列。**但这是翻一个已经做过的决定，需要你点头，我不替你翻。**

---

## 6. 时间账：为什么这些是净减少

round-0 的 61 次运行：命令 35,933s，模型 gap 409,353s（**92% 是模型回合**）。

| 项 | 现在 | 清单之后 |
|---|---:|---:|
| `repair`（107 次调用，28 次失败） | 685s/次 | T3-2 后大部分不再触发 |
| `judge-business`（72 次调用，**72 次退出 1**） | 303s/次 | 30/30 disqualified 的唯一共因被拆掉 |
| 7 个 429 worker | 空转到本轮结束 | 退避重试后继续领活 |
| receipt 探针 | — | **+60~120s/次（命令时间）** |
| T0/T2/T3 其余 | — | 0（编译期/渲染期改动） |
| T4 有界一轮 | — | 用退还时间的一部分 |

**每次运行净退还 15–25 分钟。** 所以「不增加时间」这个约束是宽松的 ——
真正的风险不是超时，是把退还的时间又花回一个无界的 AI 循环里。

**若 T4 让单次运行变慢，先砍 T4，不砍 T3。**

---

## 7. 执行顺序（依赖图）

```
现在  ├─ [已完成] T1 runner  ──→  补跑 round-1 那 8 题  ──→  按 20 题口径重算基线
      │
今天  ├─ T0-1 / T0-2 / T0-3   （必须在 round-2 生成前收，否则每个 app 带伤出生）
      │
      ├─ T2-1 判据修准         （不提分,但 T3 全部依赖它给信号）
      │
本周  ├─ T3-1 workflow executor ──┐
      ├─ T3-2 receipt 探针  ──────┤ 这两条互为对方的落点,一起做
      ├─ T3-3 空态/空首屏         │
      ├─ T3-4 markers             ├─→ 装机形状测试 ─→ 打包 skill
      ├─ T3-5 溢出（先聚类）       │
      ├─ T3-6 浮层 stack          │
      ├─ T3-7 / T3-8 / T3-9 / T3-10 ┘
      │
之后  └─ T4 有界 AI  ──→  round-2 全量重生成 ──→  按 20 题口径对比
```

## 8. round-2 开跑前的检查单

- [ ] `rm -f .manus/gate-baseline.json`（否则两臂读同一份缓存）
- [ ] `git status` 确认没有同伴未收的暂存改动
- [ ] 装机形状测试（`FORGE_OWN` 是手写数组，漏目录只在包里报红）
- [ ] `results/` 用**新目录** `round-2/`，不覆盖 round-1
- [ ] 记分**按 20 题口径**（失败计 0），同时记 `nocode budget` 的 cmd/gap 拆分 ——
      提分但变慢不算数
