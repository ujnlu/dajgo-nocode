# 打分处方 —— 把 261 条 criterion 接到采集器的字段上

**这份文档不假装自动。** 它做的是把「看什么」和「什么算几分」写死，让下一轮复评不必
重新发明尺子。判断仍然是人做的；这里只保证**两个人拿同一份采集器输出，会在同一条
criterion 上给出同一个分**。

配套三个脚本：

| 脚本 | 干什么 | 自动程度 |
| --- | --- | --- |
| `bench/score-evidence.mjs` | 采一份客观事实 JSON | **完全自动** |
| `bench/score-total.mjs` | 从 criterion 分数表算 `final_total` | **完全自动** |
| `bench/score-coverage.mjs` | 划自动/人工的界线并算权重 | **完全自动** |
| 这份文档 | criterion → 字段 → 档位 | **人在读，人在判** |

---

## 为什么要有它

R16 Lane E 在 `internal-admin-system-base` 上报了 6 条 criterion 变化，`final_total`
从 0.688 抬到 0.747。它自己的报告写着：其中 **4 条是它把 R13 的测量口径纠正过来**，
只有 2 条是 R16 的代码效果。也就是说那 +0.059 里超过一半是尺子晃动。

四条晃在哪儿，逐条看：

| criterion | R13 怎么量的 | 错在哪 |
| --- | --- | --- |
| `D1.2` | `rg client/src` 搜 recharts 消费端，搜不到判「图表没挂」 | **源码 grep 判渲染结果**。活 DOM 上两个 build 都是 `rechartsWrapper:3, bars:13, pieSectors:11` |
| `D1.16` | 说 `{{$now}}` sideEffects 没盖章 | **探针写错**。换一个先建 ContractVersion 的脚本，两个 build 都盖章 |
| `D4.3` | 把 `smoke` 的 `file-field-save-refused` 当产品缺陷扣到 0.3 | **工具假 blocker**，真浏览器复现不出来 |
| `D8.4.3` | —— | 这条才是真代码效果（`02eeffa8` 的 alias 表） |

**四条全部落在「机器能判」那一堆里**（`bench/score-coverage.mjs` 验证过）。也就是说
人工在机器该管的地方犯错，而机器管不了的地方反倒没人复核。处方要解决的正是这件事。

---

## 用法

```bash
# 1. 采证据（app 已生成、预览已起）
node bench/score-evidence.mjs \
  --app /tmp/r18-x/out/internal-admin-system-base \
  --instance internal-admin-system-base \
  --url http://127.0.0.1:4313 \
  --data-dir /tmp/r18-x/out/internal-admin-system-base/generated-app/.manus/data \
  --shots /tmp/nocode-eval-r13/shots/internal-admin-system-base \
  --out /tmp/evidence.json

# 2. 人照下面的表填 criterion 分数，存成 scores.json，然后算总分
node bench/score-total.mjs --scores /tmp/scores.json \
  --rubric /tmp/nocode-eval-r13/cases/internal-admin-system-base/rubrics.json

# 3. 复现历史分（回归用，五题必须全绿）
node bench/score-total.mjs --replay-history /tmp/nocode-eval-r13/reports \
  --cases /tmp/nocode-eval-r13/cases

# 4. 看这一轮至少要花多少人工
node bench/score-coverage.mjs --cases /tmp/nocode-eval-r13/cases
```

`scores.json` 的形状：

```json
{
  "instance": "internal-admin-system-base",
  "criteria": { "D1.1": 1.0, "D1.2": 0.85, "D2.1": 0.6 },
  "unverified": ["D1.8"],
  "defects": [{ "defect_key": "entities-declared-with-one-field", "severity": "blocker" }]
}
```

---

## 阈值从哪来

**阈值不是调出来能复现历史分的那个值。** 那是过拟合。每一档的理由都来自 Rubric 原文
`requirement` / `evidence_required` 的措辞，与历史分无关；复现是**验证**，不是目标。

`scale` 只有五个值（`[1, 0.85, 0.6, 0.3, 0]`），Rubric 自己没给每一档的语义，所以下面
这套语义是从 261 条 `requirement` 的写法归纳出来的，**全局统一**：

| 档 | 语义 | 判据形状 |
| --- | --- | --- |
| `1` | 要求逐项达成，无例外 | 该条要求列举的**每一项**都在证据里对上 |
| `0.85` | 达成，但有一处不影响使用的偏差 | 主干对上，**一处**次要项缺失或走形 |
| `0.6` | 达成一半，或达成了但要绕 | 要求列举的项**过半**对上；或路径通但需额外步骤 |
| `0.3` | 只有形状，没有实质 | 界面/声明在，但**行为不产生要求所述的结果** |
| `0` | 不存在，或存在但完全不工作 | 路由 404、字段没有、调用必然报错 |

`0.3` 与 `0` 的界线是这套 Rubric 里最常争的一条，所以单独说清：**`0.3` 要求「壳在」**。
路由能打开但表格永远空 → `0.3`；路由正文是 404 标记 → `0`。理由是 Rubric 反复用
「显示 / 呈现 / 可见」描述要求，壳存在意味着至少满足了「可见」那一半。

---

## D1 产品功能（61+54+39+45+62 里最重的一维，且是独立乘数）

D1 不进 quality，它**直接乘**在 final 上。所以 D1 的每一条都值 `weight × 1.0` 的
final 份额 —— 是 quality 里同权重条目的 5～8 倍。四道题被压住的原因全在 D1。

| criterion 形状 | 看采集器哪个字段 | 档位 |
| --- | --- | --- |
| 「某页显示某些指标」 | `routeProbe.routes[]` 找该路由 → `has404` / `markers` / `sameLengthAsBaseline` | `has404=true` → `0`；否则看指标是否齐 |
| 「某实体可创建/编辑」 | `smoke.byStatus` + `sqlite.recordsByEntity[entity]` | flow `pass` 且行数增长 → `1`；flow `blocked` 先查 `smoke.smokeFileFieldTrap` |
| 「某字段参与计算/汇总」 | `declarations.contractTs.rollup` / `.formula` | 计数 `0` → `0`（没声明就不可能算）；有声明再看运行时值 |
| 「选项集限定在某几个值」 | `sqlite.optionSetViolations.total` | `0` → `1`；`>0` 且越界行少数 → `0.6`；多数越界 → `0.3` |
| 「实体字段足够承载业务」 | `entities.perEntity[].fieldCount` / `singleFieldEntities` | 见下方专条 |
| 「某报表/回收站可用」 | `trpc.reports[].code` / `trpc.trash.code` | `BAD_REQUEST` → `0`（没声明）；`FORBIDDEN` → 看角色是否**应该**能访问 |

### 字段数那一条单独说

`frappe-complex-03` 的 blocker 是「9 个实体只有 10 个字段、7 个实体各只有 1 个字段」。
一个只有 `name` 的「销售单」没有金额、没有客户、没有日期。阈值：

- `fieldCount == 1` 且该实体承载业务单据 → 该实体相关的 D1 条目 `0`，并进 D0 `blocker`
- `fieldCount <= 3` 且要求列举的字段过半缺失 → `0.3`
- 要求列举的字段齐 → `1`

理由来自 Rubric 的写法：`requirement` 会逐项列出字段（「长度、大小写、数字和特殊字符
要求逐项实时更新」），所以「逐项」就是判据 —— 少一项就不是 `1`。

### `trpc` 的 DENY 不等于缺陷

`manusDomain.trash` 四个角色全 `FORBIDDEN`、`manusDomain.report` 四个 id 全
`BAD_REQUEST` —— 这是 R17 在 `complex-saas-01` 上量到的。**两者含义相反**：

- `BAD_REQUEST` → 引擎在、**契约没声明这个 id** → 对应 D1/D6 条目 `0`
- `FORBIDDEN` → 声明在、**这个角色没授权** → 若该角色本就不该访问，这是**正确行为**，`1`

分不清这两个，就会把正确的越权拒绝记成缺陷。

---

## D2 用户体验（quality 权重 0.20）

D2 是**人工占比最高**的一维：六条里通常 2～3 条是纯审美。

| criterion 形状 | 字段 | 档位 | 谁判 |
| --- | --- | --- | --- |
| 「无横向溢出 / 不裁切 / 可触达」 | `visual.zoom200`、`visual.bySeverity` | 无 `blocker`/`major` → `1`；有 `major` → `0.6`；页面级溢出 → `0.3` | **混合**：采集器给数，临界人看 |
| 「对比度可读」 | `visual.contrast.worstRatio` / `belowAA` | `belowAA == 0` → `1`；`1-2` 处 → `0.85`；正文级不达标 → `0.3` | 自动 |
| 「重点层级 / 信息主次」 | 截图 | —— | **人**，无字段可依 |
| 「视觉语言 / 庄重 / 优雅」 | 截图 | —— | **人**，无字段可依 |

对比度阈值来自 WCAG AA（正文 4.5:1、大字 3:1），不是自己定的数。

---

## D3 / D4 / D5（quality 0.15 / 0.18 / 0.12）

| 维 | 主要判据 | 关键字段 |
| --- | --- | --- |
| D3 数据与状态 | 写入后读回一致 | `sqlite.recordsByEntity`、`smoke.byStatus` |
| D4 健壮性 | 边界输入不炸、必填拦得住 | `smoke.failed[]`、`smoke.smokeFileFieldTrap` |
| D5 权限与安全 | 越权被拒、审计留痕 | `trpc.*.code`、`sqlite.probes.manus_audit` |

**D4 的坑最深**，因为 `smoke` 的 `blocked` 有两个来源：

1. **产品真的拦不住/存不下** → 缺陷，扣分
2. **工具自己造的** → 不扣分

`ff860498`（R17 Lane C）修的是 **`fixtures.mjs` 播种侧**：占位文件缺 `;sha256=` 过不了
服务端 `uploadValueProblem` 倒数第二关。它**没有碰 `smoke`**，因为 smoke 那条路本来
就是好的 —— `browser-qa-collector.mjs` 的 `mutationFileAttachment()` 通过
`setInputFiles` 把真 PNG 字节塞进 `<input type="file">`，摘要由客户端 `entity-form.tsx`
自己算。

所以带必填 file 字段的实体上报 `blocked` 时，照 `smoke.smokeFileFieldTrap.verdict` 走：

- 该实体 `sqlite.recordsByEntity` 行数为 `0` → 缺陷在**播种侧**（`ff860498` 修过，
  若仍为 0 是回归），不是产品缺陷，**D4 不扣**
- 行数正常 → smoke 的 `setInputFiles` 路径是好的，这是**真实产品缺陷**，按档扣

---

## D6 声明与实现一致（quality 0.20，与 D2 并列最重）

D6 问的是「契约里写的，运行时是否真的做到」。它有一个**极便宜的判据**：

```
declarations.contractTs[key] == 0  →  该 key 相关的 D6 条目 = 0
```

理由：契约里 0 声明，运行时就不可能按声明行事。R17 在 `complex-saas-01` 上量到
报表/回收站/自动编号/rollup/PIN **全部**是这个形状 —— D6 拿到 0.146。

反过来**不成立**：有声明不等于生效。声明数 `>0` 时必须再看运行时：

| key | 运行时探针 |
| --- | --- |
| `reports` | `trpc.reports[].code` != `BAD_REQUEST` |
| `deletion` | `sqlite.probes.manus_trash` > 0 |
| `autonumber` | `sqlite.probes.manus_autonumber_reservations` > 0 |
| `rollup` / `formula` | 该字段在 `sqlite` 里的值非空且随依赖变化 |
| `optionCategories` | `sqlite.optionSetViolations.total == 0` |

**「表在但空」与「表不存在」不同**：前者是声明了没用上（`0.3`，壳在），后者是连引擎
都没接（`0`）。`sqlite.tables` 里有键但值为 `0` 就是前者。

`declarations` 两份都读是有理由的：R13 在 `internal-admin` 上量到 `optionCategories`
在 `domain-plan.json` 里是 `0`、在 `contract.ts` 里是 `6` —— 声明到了浏览器但没被消费。
**差集本身就是「写了但漏在管道」的证据**，这种缺陷只能靠两份对比看出来。

---

## D8 product-ui-score v1.2.0（quality 0.15）

D8 十条里 **7 条必须人看**，是人工密度最高的一维。

| criterion | 谁判 | 依据 |
| --- | --- | --- |
| `D8.1` 产品逻辑与信息架构 | **人** | 信息架构是判断 |
| `D8.2` 核心旅程与任务成功 | 自动 | `smoke.byStatus`、`smoke.failed[]` |
| `D8.3` 交互、状态与反馈 | 自动 | `smoke` 的空/错/载入态 flow |
| `D8.4.1`–`D8.4.4` 设计四子分 | **人** | 统一/变化/配色/做工，审美范畴 |
| `D8.5` 可读性、可达性、响应式 | **人** | 含排版判断（对比度那一半可自动） |
| `D8.6` 内容与数据可信度 | 自动 | `sqlite.placeholders[].placeholderRatio` |
| `D8.7` 一致性与组件纪律 | **人** | 组件纪律是判断 |

### `D8.6` 的阈值

占位串比例服务的就是这一条。`internal-admin` 上人工看出来的三件事 ——「每张资产卡的
标题都是 `待补充`」「19/25 份合同 `对方主体` 为空」「类目名是 `库存类目N号`」——
在采集器里是 `placeholders[entity].byField[field].ratio`：

| `byField[].ratio` | 档 | 理由 |
| --- | --- | --- |
| `0` | `1` | 无占位 |
| `<= 0.1` | `0.85` | 个别行没填，不影响可信度 |
| `0.1 - 0.5` | `0.6` | 过半真实，但明显有洞 |
| `> 0.5` | `0.3` | 多数是占位，壳在数据不在 |
| `== 1.0` | `0` | 该字段**全部**是占位，等于没有这个字段 |

**逐字段比例才有用**，不能用实体级平均：「每张卡的标题都是待补充」（某字段 `ratio=1.0`）
比「3% 的单元格是占位」（实体级 `0.03`）severe 得多，而后者正是前者被平均掉之后的样子。

`D8.4.3` 值得单独一句：它能被**证伪**（声明 positive 渲染成粉红是客观错误，
`02eeffa8` 修的就是这个），但不能被**证成**（三块看板颜色都对不等于配色好）。
**可证伪不可证成的条目归人工**，因为分档要的是后者。

---

## D0 缺陷惩罚（乘数，不是维度）

```
bug_penalty = Π(blocker=0.5, major=0.8, minor=0.95)   # 先按 defect_key 去重
minor 合并乘子最低 0.8
blocker >= 2  →  final = D1 × 0.1   （不走常规乘积）
```

三处容易错，`bench/score-total.mjs` 都实现了：

1. **`minor` 的 floor 施加在 minor 的合并乘子上**，不是最终乘子上。若加在最终乘子上，
   一个 `blocker`（0.5）会被托回 0.8 —— 把最重的缺陷变成最轻的。
2. **1 个 blocker 不走特例**。`frappe-complex-03` 是 1 个 blocker，走常规乘积乘 0.5，
   得 0.049。走特例会得 `0.205 × 0.1 = 0.021`，差 0.028。
3. **去重按 `defect_key`**，同一实际问题只算一次，且不得在 D1–D8 再次扣分（`dedupe_rule`）。

severity 定级**是人做的**，`bench/score-coverage.mjs` 把 D0 归进人工那一堆。

---

## 取整：`rounding: 3` 没规定在哪一层取整

这是复现历史分时挖出来的一条真问题，记在这里免得下一轮再撞：

| 题 | 历史报告印的算式 | 全精度 | 逐层取整 | 历史取了 |
| --- | --- | --- | --- | --- |
| `internal-admin-system-base` | `0.894 × 0.836 × 1.000` | 0.748 | **0.747** | 逐层取整 |
| `frappe-light-c-only-02` | `0.472223 * 0.632125 * 1.000` | **0.299** | 0.298 | 全精度 |

**同一批人、同一份 PROTOCOL、相隔一天，两道题用了相反的口径。** 不是谁算错了 ——
`rounding: 3` 只规定报几位，没规定在哪一层取整，而这两题的乘积恰好都落在 0.0005
之内（0.747576 与 0.298504），于是口径选择直接改变第三位。

`bench/score-total.mjs` 因此**两个口径都算、都报**，并在两者相差 ≥0.001 时把
`rounding_boundary` 置 true。**落在边界上的题，报告必须同时印出两个数**，不要假装
只有一个。要收敛的话得改冻结 Rubric 的 `rounding` 措辞，那超出 R18 Lane E 的范围。

---

## 复现结果

```
$ node bench/score-total.mjs --replay-history /tmp/nocode-eval-r13/reports \
    --cases /tmp/nocode-eval-r13/cases
reproduced: true
```

五题逐位复现，全部 261 条 criterion、每一个维度分、每一个 quality、每一个 final
差值均为 `0`。抽取器在这个过程中被历史数据否掉两次，两次都是**抽取器少认一种表格
形状**，不是历史错了：

1. `light-web-b-plus-c-03` 的 D8 表**多一列权重**（`| D8.1 … | 0.15 | **0.3** |`），
   权重被当成分数读走 → D8 读成 0.130 而历史是 0.540。
2. `frappe-light-c-only-02` 的 R16 表用 `| **D1.1** | **0.6** ⬆ |`，分数后跟变动箭头，
   不认 `⬆` 就读到 R13 的 0.0 → final 停在 0.233（正是该题 R13 基线，看起来像
   「R16 没有效果」）。

---

## 自动 vs 人工：每轮的人工下限

```
$ node bench/score-coverage.mjs --cases /tmp/nocode-eval-r13/cases
题目                            条数  自动  混合  人工   自动权重   人工权重     人工占比    占quality
complex-saas-01                  61    49     3     9     1.6649     0.0825    4.1-16.8%     8.3-28.3%
frappe-complex-03                62    48     2    12     1.7508     0.1825    9.1-12.5%    18.3-24.9%
frappe-light-c-only-02           39    27     3     9     1.7675     0.0825    4.1-11.6%     8.3-23.3%
internal-admin-system-base       54    41     2    11     1.7842     0.1492    7.5-10.8%    14.9-21.6%
light-web-b-plus-c-03            45    32     3    10     1.7575     0.1225    6.1-12.1%    12.3-24.3%
合计                              261   197    13    51     8.7249     0.6192    6.2-12.8%    12.4-24.4%
```

**261 条 = 197 自动 + 13 混合 + 51 人工。**

人工占比给的是**区间**而不是点估计：下限 = `manual` 独扛（`mixed` 全由采集器判掉），
上限 = `manual + mixed` 全部要人看。真实成本落在两者之间，取决于产物有多少条踩在临界上
—— 那个数每轮不同，给点估计会让人以为它是常数。

人工那 51 条按维度：**D8 35 条、D2 6 条、D0 5 条、D7 5 条**。全部集中在
「视觉质量 / 文案地道 / 信息层次 / 缺陷定级」这四类，与直觉一致。

**结论：以后每轮复评的人工下限是 51 条（约 6% 的 final 权重、12% 的 quality 权重），
上限 64 条（约 13% / 24%）。剩下 197 条应当由 `bench/score-evidence.mjs` 的输出机械
判定。** 把那条 lane 的时间从「均匀摊在 261 条」改成「51 条深看 + 197 条核对采集器」，
是这一轮想换到的东西。

`D7` 那 5 条虽然归人工，但 **weight 0**，不进 `final_total` —— 时间紧时先砍它。
