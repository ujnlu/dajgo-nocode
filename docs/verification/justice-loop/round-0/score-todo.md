# Round-1 提分 TODO：在不增加时间的前提下

配套文件：同目录 `triage.md`（缺陷归纳）。本文只回答一个问题——
**同样的 wall clock 下，改哪几处能把 3.257/10 抬起来。**
所有数字来自 61 次真实运行的 `forge/nocode-flow.log`、43 份 `.manus/semantic-proof.json`、
30 份 `judge-business-report.json`、28 份 `judge-url-report.json`，不是估计。

## 一、分数是乘法，不是加法

Rubric schema 1.9 的 `scoring_protocol`：

```
final = D1.dimension_score × quality_score × D0.bug_penalty
D0: blocker ×0.5 / major ×0.8 / minor ×0.95（minor 下限 0.8）
≥2 个 blocker → final = D1 × 0.1     ← quality 整个作废
```

Round-0 的低分样本全部落在这条塌缩规则里：`09=0.35` 就是 `D1=0.35 × 0.1`，
`13=0.38`、`16=0.454`、`01=0.511`、`08=0.605` 同形。它们不是"做得差"，
是**被两个 blocker 乘没了**。

只把这 5 个 case 的 blocker 清到 0、其余不变（取 quality≈0.62）：
17 题均分 3.257 → **约 3.96**。这是算术诊断，不是承诺。

**结论：D0 blocker 是第一杠杆，quality 是第三杠杆。先杀 blocker。**

## 二、时间去哪了：92% 是模型回合，不是命令

61 次运行合计：命令 35,933s，模型 gap 409,353s。**单次运行命令约 10 分钟，
模型回合约 112 分钟。**

| 命令 | 调用数 | 失败 | gap 合计 | gap/次 |
|---|---:|---:|---:|---:|
| repair | 107 | 28 | 73,269s | **685s** |
| verify | 208 | 75 | 51,506s | 248s |
| derive | 168 | 27 | 41,367s | 246s |
| fixtures | 323 | 50 | 38,450s | 119s |
| delivery | 167 | 8 | 24,362s | 146s |
| judge-business | 72 | **72** | 21,797s | 303s |
| smoke | 101 | 42 | 19,120s | 189s |

**`judge --business` 72 次调用 72 次退出 1。30/30 份报告的判决都是
`disqualified`，唯一共同原因是 `requestSemanticRepairNeeded`。**
它把每次运行推进 `repair`，而 `repair` 平均要 685s 的模型回合。

所以"不增加时间"这个约束其实是宽松的：**把这条循环拆掉，等于每次运行退还
15–25 分钟**，这些时间可以留给真正需要 AI 的产品能力，总时长仍然下降。

## 三、needs-ai 里 2/3 根本不需要 AI

43 份 `semantic-proof.json`，1,926 条需求：proved 1,571、**needs-ai 352**、blocked 3。
`judge --business` 对 needsAi>0 一律判 disqualified，所以平均每次运行的 8 条
needs-ai 就是那 30/30 的全部原因。

按理由拆开：

| 理由 | 条数 | 能否确定性关闭 |
|---|---:|---|
| workflow prose is not backed by an executable action outcome | 70 | **能**（要 runtime receipt，不是要模型） |
| authorization declaration lacks allow/deny projection evidence | 62 | **能**（同上） |
| compiled capability has no requirement-owned runtime evidence | 41 | **能** |
| request prose has no contract mapping | 41 | 一半是噪声，一半是真缺口 |
| business sentence has no executable invariant | 28 | 部分（要授权规则时走 AI） |
| executable invariant is missing refusal or success evidence | 24 | **能** |
| explicit field phrase "搜索/状态/标签/公司/级联/年时段" 不映射到字段 | ~30 | **能**（纯分词误报） |
| transactional behavior lacks atomicity evidence | 7 | **能** |

根因在 `scripts/lib/semantic-proof.mjs`：`authorization` 家族要求 receipts 里出现
`allowed/denied/masked/projected`，`workflow` 家族要求 `success-persisted`，
而**全流程里唯一写 receipt 的入口是 `nocode evidence`，它要求模型在生成的 app 里
逐条需求手写一个 `.test.ts` 并跑通**。61 次运行里 `evidence` 只被调用了 20 次。

**判据要的是运行时证据，而管线里没有任何确定性阶段在产出运行时证据。**
于是 needs-ai 是结构性必然，AI 回合被用来补一个探针本该自动补上的东西。

另一半是抽取噪声：AI 修复包里实际躺着这样的"需求"——

- `角色：登录标识：密码：预期落点：演示数据`（这是评测账号表的**表头**）
- `产品目标与范围 构建一个企业级内部操作系统，整合 CRM、ERP…`（章节标题）
- `核心对象与关系 核心实体：Customer（客户…）、Lead、Auftrag…`（实体清单段落）

模型要为一个列出 20 个实体的段落造"证据"，这就是 685s/次和 28/107 失败的来源。

## 四、TODO

顺序即优先级。每条都标了"是否新增时间"和"是否走 AI"。

### P0-1　把 receipt 变成确定性产物（不走 AI）

写一个 receipt 探针，复用 `smoke` 已有的机器（它已经会伪造 persona、按契约
排流程、断言"确实改了东西"），对**每条 request-owned 需求**跑对应家族的探测：

- authorization → 用被授权角色和未授权角色各请求一次，记 `allowed` / `denied` / `masked`
- workflow → 触发声明的 action/transition，readback 后记 `success-persisted`
- invariant → 送一个反例记 `refused`，送一个合法值记 `success-persisted`
- transaction → 触发一个中途失败的多步命令，断言前一步没留下，记 `atomic`

写进 `.manus/semantic-evidence.json`，来源标记为 `prober` 而不是 `test`。
`evidence` 现有的"模型手写测试"入口保留，作为探针够不着时的补充。

- **时间**：命令时间 +60~120s；换掉的是 685s/次的 repair 回合和 303s/次的
  judge-business 回合。**净减少。**
- **预期**：352 条 needs-ai 里约 232 条（66%）转为 proved，
  30/30 的 disqualified 大部分消失。
- 落点：新增 `scripts/lib/receipt-prober.mjs`，`smoke.mjs` 调用，
  `semantic-proof.mjs` 只需接受新来源。
- **反验**：必须先造一个真的没实现 notify 的 app，确认探针报 needs-ai 而不是
  一路放行——否则就是把 disqualified 换成假绿（`assert-the-mechanism-not-its-output`）。

### P0-2　统一 workflow step executor（不走 AI）

`repository.ts` 现在有三个执行点，覆盖矩阵不一致：

| 执行点 | create_record | notify | update_record | set_state | navigate_view | requires |
|---|---|---|---|---|---|---|
| `runAction` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `runTransitionedRecordWorkflows` | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| `runCreatedRecordWorkflows` | ✓ | **✗** | ✗ | ✗ | ✗ | ✗ |

triage 的 P0-1（transition 跳过 notify）和 P0-2（声明了审计日志但生命周期不追加）
是同一个洞的两个出口。把三处收敛到一个 step executor，三个入口只是不同的
trigger 匹配。

- **时间**：0（运行时改动，不进生成路径）。
- **预期**：直接消掉 D0 里的"命令半执行/日志不写"一族；同时让 P0-1 的
  workflow receipt 有东西可测。
- **反验**：`record_created` 带 notify、`record_transitioned` 带 update_record
  各一条失败复现测试，先红后绿。

### P0-3　fixtures 必须过运行时校验器（不走 AI）

已实测的一个 D0：12 条出厂 Ticket 因为 `(plate, passage)` 复合唯一被自己的种子
数据撞满，**任何字段更新、打印、作废全部 409，产品永久只读**。
`scripts/fixtures.mjs` 只保证主字段唯一，不读契约的 `validation` 规则。

- 让 fixtures 在写盘前跑一遍 `assertCrossRecordInvariants` 的同一套判据。
- **时间**：0（fixtures 命令本身 0.2–0.5s）。
- **预期**：这一条就是 blocker 级，且它同时是 `fixtures` 那 5.3 次/运行、
  119s/次循环的一部分。
- 注意：`scripts/fixtures.mjs` 与 `fixture-relation-coherence.mjs` **同伴会话正在改**
  （已暂存），动手前先 `git status`，换不重叠车道。

### P0-4　需求抽取先剔掉非需求（不走 AI）

章节标题、实体清单段落、角色表、评测账号表头不应进入证明账本。
按仓库自己的 1,097 条语料 + 20 份 PRD 标定，别凭直觉加规则
（`calibrate-scanners-against-the-corpus`）。同时给 `explicit field phrase`
加一份按语料标定的停用词表——`搜索`/`状态`/`标签`/`公司`/`级联`/`年时段`
这些是分词误报，不是缺失字段。

- **时间**：0。
- **预期**：约 71 条 needs-ai 消失，AI 修复包从 30KB 降到只剩真缺口。
- **反验**：标定只看两个数——丢失的真需求数、改判的条数
  （`vocabulary-widening-calibration`）。

### P1-1　judge --url 的分数要对自己的发现负责（不走 AI）

28 份报告平均 **97.4/100，28/28 判 ok，disqualifying 恒为空**——
但同一批报告里躺着 274 条发现，含 **9 条 blocker**、44 条 overflow、15 条
200% zoom 横向溢出。

`visual-score.mjs` 的 `scoreApp` 对每个 view 取最差视口，然后**在 view 之间取平均**。
30 个页面里 3 个坏页被 27 个好页稀释掉，于是外部 rubric 扣的分我们自己看不见。

改成 p10 / 最差分位，或对 major 条数设闸；分数下降不是回归，是**测量恢复灵敏**。

- **时间**：0。
- 这一条不直接提分，它决定 P1-2 有没有信号可用。

### P1-2　按 triage 的 P0-4 / P0-5 修可见缺陷（不走 AI）

- 结构件统一记录交互契约：`data-record-id` + 键盘 focus + 详情 click/Enter。
  kanban 已由同伴补上，Timeline / Calendar / Board 其余适配器待办。
- 右下角两个 fixed 控件**共用同一个锚点**：
  `new-sKills/templates/web-db-user/client/src/business/actor.tsx:333`（`bottom-4 end-4 z-40`）
  与 `no-code/dajgo-nocode/template-fragment/structures/app-support.tsx:37`（`bottom-5 end-5 z-40`）。
  两者重叠，点击被劫持。要一个共享的浮层 stack，不是各自挪位置。
- 320px 溢出与 200% zoom reflow 进测试。

### P1-3　把省下的时间还给真正需要 AI 的部分（走 AI）

P0-1/P0-4 之后，AI 修复包里剩下的应该只有两类，这两类**本来就推导不出来**：

1. 请求里存在、契约里没有对应机制的业务规则
   （"工地置为 planifié 后自动生成本周时间表"这种）。
2. 需要人判断的业务不变量（金额守恒、跨实体库存）。

给它们**一轮**有界的 AI，输入是探针关不掉的那几条，输出是 payload 补丁而不是
测试文件。用退还的 15–25 分钟里的一小部分，总时长仍然低于现在。

## 五、不要做的

- 不要为了过闸门改标签或删能力（`gate-satisfied-by-degrading-the-product`）。
- 不要给所有实体加汇总字段来绕过字段过滤缺陷。
- 不要把题目名、行业名、阈值写进公共实现。
- P1-1 之后分数会掉，**不要把它当回归调回去**。

## 六、验证顺序

1. 先写失败复现测试（P0-2、P0-3 各自的反例），确认先红。
2. 改源码，跑相关单测 + `doctor` + skill validator。
3. 用同一批 PRD 重新生成，**必须删 `.manus/gate-baseline.json`**
   否则两臂读同一份缓存（`gate-baseline-replays-results`）。
4. 记录 round-1 的分数、扣分项、均值/中位数，以及
   **`nocode budget` 的 cmd/gap 拆分**——提分但变慢不算数。
