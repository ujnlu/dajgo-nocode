# 重新评估：之前的路线选错了维度

> **2026-09-07 更正**：第十三节「还没做的」三件——接进 `smoke`、按需求逐条跑、写
> `.manus/semantic-evidence.json`（schemaVersion 2）——已全部落地（`smoke.mjs` 三处动态 import
> `receipt-prober.mjs`；写入方在 `semantic-proof.mjs` 约 1670–1707 行）。第十四节「字段级遮蔽机制从未
> 被使用」的前半已不成立：运行时在 `repository.ts` 约 2088–2201 行；仍成立的是手写 payload 路径没有
> 这两个键的供给，2026-09-07 已在 `payload-help` 补文档。

> 约束只有两条：**时间不增加、效果不下降**。之前所有契约作废。
> 本文的每个数字都来自 round-1 的产物，不是估计。

## 一、分数是乘法，而我们一直在优化乘不动的那一项

```
final = D1 × Quality × D0
```

round-1 里有两个 case 的结果带了结构化维度，它们推翻了之前的判断：

| case | D0 | D1 | Quality | final |
|---|---|---|---|---|
| 05 | **1.0** | **0.2833** | 0.63 | 1.77 |
| 08 | 0.8 | **0.343** | 0.64 | 1.75 |

**05 的 D0 是满分** —— 零 console error、零失败 HTTP、两个 eval 账号都能登录。
它仍然只有 1.77/10，因为 D1 是 0.2833。

- Quality 已经 0.63，提到 0.80 只能把 1.77 变成 2.25。
- D1 从 0.30 提到 0.60，1.77 直接变成 3.54。

**D1 是唯一有量级空间的维度。** 之前几轮（含我今天做的五道门）都在 D0 和
「不再假装」上，那些是对的，但它们乘不动分数。

## 二、D1 丢在哪：业务规则

rubric 的 D1 criteria 逐条问的是**业务规则**。case 11 的 20 条 D1 明细里 14 条是 0 分，
条目原文：已交付订单不可更改、序列号重复要警告、变体创建要查库存、完工自动建子工单、
缺料自动入切割队列、幻影配方模板、`isCutting` 标志……

它们的 `rootCause` 反复指向同一个地方：`business-rules.ts` 里没有对应的钩子。

## 三、决定性证据：64% 的产品，业务规则是同一份模板

对 round-1 落盘的 14 个生成产物取 md5：

```
e83095bf  92 行   × 9 个 app   ← 与仓库模板 assets/…/business-rules.ts 字节相同
142eef81 180 行   06 MANERVA
d1726e82 176 行   20 LifeHelper
34b6785a 138 行   01 Pioneer
cb554198 138 行   11 Niro
25bbf594 125 行   12 HydroTomate
```

**9 个产品的 `business-rules.ts` 与模板一字不差 —— 一条属于自己的规则都没有写。**

对照分数：

- 模板原样的 9 个：**0.81 / 1.75 / 2.5 / 3.0 / 4.0 / 4.4 / 7.0**（另 2 个 failed）
- 写了自己规则的：**4.3 / 5.0 / 8.0**（另 1 个 failed）

## 四、为什么会这样：一个没人管的文件

`business-rules.ts` 是留给模型手写的文件。而它自己的注释第 23 行写着：

> A rule written here is invisible to `verify`, so a rule the contract could have carried
> is one the gates stopped seeing.

**一个对分数影响最大的文件，既没人强制写，写了也没人检查。**
每一道静态门都绿着，产品少了它全部的业务逻辑。

## 五、抽取不是问题：PRD 自己有一章写着规则

试过词法抽取，样板句污染严重 —— 6 题命中的都是「交付时必须预置账号与对应 mock 数据」
这句评测模板固定文本（和之前 `builder` 命中 20/20、`Fi[rest]ore` 命中 REST 是同一族错误）。

正确做法是**读结构不读词**：这批 PRD 有固定章节，
第 6 章就叫「**状态、规则、权限与异常**」。

实测 20 题共 **161 条，平均每题 8.1 条，没有一题是空的**。

**所以「抽不出来」永远不该是借口。** 请求把规则写得清清楚楚，产品 64% 的情况下一条没实现。

## 六、这一轮做的

`scripts/lib/stated-rules.mjs` + verify 的 `statedRules` 报告：

- 按章节抽出请求写下的规则（滤掉两句评测模板固定文本）
- 判据是生成的 `business-rules.ts` 与模板**字节相同** —— 零误报，也不需要判断哪条该写
- 只报不拦：一个产品可以合理地没有业务规则，由读的人决定
- 报告把那一章**逐条还给读者**，不要凭印象对照
- `decide` 里定了优先级：**能进契约的先进契约**（`validation.refuse`、`transitions.guard`、
  `workflow`、`formula`/`rollup`）—— 那些 `verify` 看得见；契约表达不了的才写进
  `business-rules.ts`

## 七、修正之前的判断

| 之前说的 | 现在的证据 |
|---|---|
| 「D0 blocker 是第一杠杆」 | 错。05 的 D0=1 仍只有 1.77 分 |
| 「形态比细节值钱，先建 wizard」 | 部分错。wizard 只影响 1/20 题；业务规则影响 64% |
| 「i18n / REST / pricing 是主线」 | 它们各影响 8/2/7 题，但都不是 D1 的主体 |
| 「judge 判据失明是关键」 | 仍然对，但它是**测量**问题，不直接乘分数 |

**唯一没被推翻的**：不走 AI 的那部分要确定性做。而业务规则里，
能进契约的那些**可以确定性派生**（第 6 章 → validation/guard/workflow），
契约表达不了的才是图1「走 AI」清单的第一条 —— 那一条现在有了明确的输入和落点。

## 八、下一步（按 D1 的量级排，不按之前的清单）

1. **第 6 章 → 契约的确定性派生**：状态机、唯一性、格式、权限、必填 —— 这些
   契约都有表达位置（`transitions` / `validation` / `unique` / `roles`），
   现在没人把它们从那一章翻译过去。**不走 AI，不增加时间。**
2. **剩下的进 `business-rules.ts`**：跨实体不变量、需要人判断的守恒 —— 走 AI 那一轮，
   输入就是本报告列出的条目，输出是规则代码而不是测试文件。
3. wizard / REST / 支付：保持已落的阻断，能力本身**降级到 D1 主体之后**。

---

## 九、四个假设，全部被自己的数据否掉

重新评估之后我继续找「改了就能提 D1」的单点机制。四次假设，四次被否，逐条记下来，
免得下一轮有人再走一遍：

| 假设 | 量出来的 | 结论 |
|---|---|---|
| D0 blocker 是第一杠杆 | case 05 的 **D0=1.0** 仍然只有 1.77 分 | 否 |
| PRD 的规则没进契约 | PRD 第 6 章 126 条 → 契约 217 条，**转化率 172%** | 否 |
| `unique` 与条件触发全是 0 | `unique` 有 8 条具名规则；39 个 trigger 里 **7 个**带条件 | 否（我预设键名太窄） |
| 顶层 `stateMachines` 全空导致 Board 被降级 | 275 个视图只有 **2 个**降级（1%） | 否 |

第三条错得最有教训：我先用 `field.unique` 数，得 0，差点据此写一道门；
全文按 `/uniq|dedup|distinct/` 再搜才看到 `product-variant-unique`、`same-day-payment-unique`
这些**具名规则**。**「按我猜的键名没搜到」不等于「不存在」** ——
这是 `absence-of-evidence-false-green` 的第二次现形。

## 十、所以：D1 的失分是分散的，没有单点杠杆

case 11 的 20 条 D1 明细里，evidence 各不相同：

- `D1.4`：`grep -in "serial" final-app-definition.json returned zero matches` —— 字段就不存在
- `D1.10`：`'material-availability' 视图与 'lots' 视图字节相同` —— 两个视图渲染同一个东西
- `D1.18`：`dashboard view schema keys 恰好是 ['id','type','title','entities','metrics']` —— 没有时间维度的位置
- `D1.11/12/15`：`business-rules.ts 没有 afterCreate/afterTransition` —— 没有反应式写入

**四种不同的机制，没有一个能覆盖另外三个。** 这与 rubric 的性质一致：
它是逐条列的产品功能清单，不是某个系统性缺陷。

（其中「视图字节相同」看着最像通用缺陷，但它在语料上已标定否决过 ——
`indistinct-views-check-rejected`，46% 命中，两臂都失败。不要再推导一次。）

## 十一、这个结论本身决定了做法

失分分散 → **没有一个确定性修复能提 D1 一个量级**。
能提的只有「每一条需求的实现率」，而那正是有界 AI 那一轮的活。

所以今天做的事在方向上是对的，只是它的价值不在「自己提分」：

- 编译层做**能确定性做的**：抽出请求写下的规则（161 条）、分类到契约落点（28%）、
  检查产物有没有回应（与模板字节相同即报）
- **把这些交给那一轮 AI**：packet 现在带 `statedRules` + `kinds` + 落点优先级，
  而在这之前它只带 semantic-proof 从整篇 PRD 抽出的、含章节标题噪声的 needs-ai 行

**同一轮 AI、同一个 packet、不增加时间，但它看到的东西准得多。**

## 十二、我认为真正的下一步

不是再找一个杠杆 —— 找了四次，没有。是让那一轮 AI 的产出**可验证**：

1. **receipt 探针**（`score-todo` 的 P0-1，至今未做）。它是唯一一个既有明确机制、
   又有量化预期（352 条 needs-ai 里约 66% 可转 proved）、又从未被否决的项。
2. 但它**必须先有反验能力**：造一个真的没实现 notify 的 app，确认探针报 needs-ai
   而不是一路放行。没有这一步，它只是把 disqualified 换成假绿
   （`assert-the-mechanism-not-its-output`）。**所以它需要一个真实 app 环境，
   不是一个可以半做的东西。**

---

## 十三、receipt 探针：机制已在真实产物上验通

不再猜机制，改成起一份真产物验路径。用 round-1 落盘的 `complex-saas-17`
（8 个实体、2 个评测角色，`node_modules` 与 `app.sqlite` 都在），复制到独立 scratch 后
用 `tsx` 起 dev 服务。**验通的三步**：

1. `POST /api/trpc/manusDomain.evalSignIn` 带 `{identifier, passcode}` → `{role, session}`，
   `session` 是一个 JWT。
2. 之后每个请求带 `authorization: Bearer <session>`。
   **不是 cookie** —— 用 `-c/-b` 存取 cookie 时服务端照旧答 401，
   因为 `evalSessionValue` 读的是 `req.headers.authorization`。这一步卡了两轮。
3. `GET /api/trpc/manusDomain.list?input=<urlencoded>` →
   授权身份 `{result:{data:{json:[…]}}}`；匿名 `{error:{…code:"UNAUTHORIZED",httpStatus:401}}`。

**实测三方对比**：`agent` → ALLOWED 2 行、`manager` → ALLOWED 2 行、匿名 → DENIED。
那次匿名 401 是这个仓库里**第一条由确定性阶段产出的 `denied` 回执**。

固化成 `scripts/lib/receipt-prober.mjs`（+ 5 条测试）。其中最要紧的一条是反验：

```
两次请求都 allowed → authorizationProved() 必须返回 false
```

一个没有实现任何授权的 app 正是这个形状。少了这条，探针只是把 disqualified 换成假绿。
`500` 也不算 `denied` —— 崩掉的服务端不证明授权在工作。

**还没做的**：把它接进 `smoke`，按需求逐条跑，写 `.manus/semantic-evidence.json`
（schemaVersion 2，写入方必须用 `requirementScopeDigest` 与 `semanticEvidenceIdentity`，
否则回执写下就是 stale）。HTTP 那一层已经通了，剩下的是绑定与落盘。

## 十四、第五次假设，也被否

「多角色产品的角色授权其实是一样的」—— 量了 16 个产物：
**15 个多角色产品的授权全部互不相同（0% 相同）**。17 号的 2 个角色在 read 上确实没差别，
但它们的声明整体不同，差异在别的维度。

**唯一至今没被否掉的观察**：16 个产物里 **sensitive/restricted 字段总数为 0**。
字段级遮蔽机制（`publicRecord` 的那一层）在全部产物上从未被使用过，
因而 `masked` 这一类回执永远产不出来。这条值得下一轮查，但要先确认
「PRD 是否要求某些字段受限」，否则又是一个没有真阳性的门
（`capability-required-tier-measured` 的教训）。

---

## 十五、把规则清单提前到 brief（2026-09-05 续）

`statedRules` 原先只出现在两个**太晚**的地方：`verify`（产品已经生成完）和 repair 的 packet
（更晚）。**作者写 payload 的那一刻看不到它** —— 而 `transitions` / `validation` / `unique` /
`generatedOnCreate` / `roles` 全都只能在 `derive` 时声明，scaffold 之后契约就定了。

这一条不是推理出来的：这一天我自己手写了两份 payload，两次都是**先去读请求第 6 章**
才把状态机、`requireFields`、`category` 表达进契约的。`brief` 不给这份清单，
下一个作者要么自己去读，要么漏掉。

新增 `reportStatedRules(root)`，在 `brief` 的 `reportRequestStack` 之后打出 `STATED_RULES`：
条数、已认出契约落点的条数、每条的 `kinds`，以及「契约表达得了的先进契约」这条落点优先级。
读的是已经在盘上的 `forge/user-prompt.md`，**不新增任何 I/O 或模型回合**。

### 在真实请求上暴露了分类器的两个缺陷

第一次跑就发现分类在那道题上几乎全错：4 条该认的没认出、1 条认错。按语料重新标定后改了两处：

- **两值状态枚举**。原判据要求 `状态：` 后至少两个顿号，于是
  「计划状态：draft（草稿）和 published（已发布）」不被认出 —— 而那是那份请求的**全部**状态机。
- **交付约束不是业务规则**。「不得修改认证页面、管理页面、RLS 和布局结构」带着「不得」和
  「修改」，被认成 `terminalLock`（记录不可更改）。一条误报会让作者去给某个实体加终态锁定，
  而请求要的是别碰某几个文件。

**标定（101 份语料、870 条规则）**：认出率 145 → 152，**新增 8 条真阳性、丢失 1 条**，
而丢失的那一条正是上面那个误报。两条都进了测试。

> 20 份 `complex-saas` 上净变化为 0 —— 那批题不含这两种形状。
> **只在 20 份上标定会看不见这次改动的全部收益**，101 份才看得见。
