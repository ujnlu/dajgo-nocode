# 这次评测扣分项清单（2026-09-05）

> **2026-09-07 更正（本文自此只作历史记录读）**：文中「剩 9 红」「U8 评估后不修」「`fixture-value-realism`
> 未合」三处已被主干推翻——`bound-relation-backfill`、`seeder-workflow-coherence`、
> `fixture-relation-author-pairing` 三个文件在主干全绿（`00e3a326` 一并修入）；`fixture-value-realism`
> 的三个缺失导出于 2026-09-07 补上并合入（13/13；U31 每账号 PIN 的接线仍待决策）。当前待办见 `docs/verification/justice-loop/MASTER-TODO.md`。

**结论：这一轮共 26 项扣分。已修并合入 `use-no-code` 的 8 项（覆盖 7 道题）；剩下 18 项仍只活在
5 个 `fix/*` 分支上，其中 3 项经评估不建议合。**

题目编号用的是评测的 `U` 号，17 个（U1–U31，非连续）；另有 2 组缺陷没有 U 号，按所属家族列在
下面的表里（transition 拒绝理由、必填绑定关系回填）。

数字口径：每一项都对应一条今天在主干上跑得出红的断言。18 项未合的红灯是 2026-09-05 用当天主干
逐文件实测的（把测试文件拷进主干、跑、再撤），不是从旧报告抄的。

---

## 一览

| 题目 | 扣分项 | 档 | 状态 | 载体测试文件 |
| --- | --- | --- | --- | --- |
| U1 | 私档只被 `access:"*"` 通配触达，`scope` 无处可落，只报 warn | 一 | **已修已合** | `contract-declaration-gaps` |
| U9 | 集成 `kind` 与 scaffold 装的依赖矛盾（装了 nodemailer 而写 `webhook`） | 一 | **已修已合** | `contract-declaration-gaps` |
| U10 | Calendar 不 emit `data-record-id`，抓取器数到 0 条记录 | 一 | **已修已合** | `calendar-record-markers` |
| U13 | 装了 `pdf-lib`/`xlsx` 而 `documents`/`reports` 一条未声明 | 一 | **已修已合** | `contract-declaration-gaps` |
| U14 | 终态边缺 `requireFields`，而强制能力早就在 | 二 | **已修已合** | `contract-declaration-gaps` |
| U15 | `documents[]` 未声明 `roles`，取件路由不按角色 gate | 一 | **已修已合** | `contract-declaration-gaps` |
| U20 | 声明了 `update` 而组件只画 create，编译期没拒绝 | 一 | **已修已合** | `contract-declaration-gaps` |
| U6 | 声明的 `max`/`min` 被归一化成 `sum`，瓦片印「合计」 | 二 | 未合（3 红） | `aggregate-caption-truthful` |
| U8 | 作者手工写对的配对被 relink 打乱；单 relation 实体判据真空 | 二 | 未合（5 红） | `fixture-relation-author-pairing` |
| U19 | `record_created` workflow 在播种器里从来不跑 | 二 | 未合（3 红，与 U21 同文件） | `seeder-workflow-coherence` |
| U21 | 「主体自己的登录标识」被当成「别人的隐私」剥掉 | 二 | 未合（同上） | `seeder-workflow-coherence` |
| — | transition 拒绝理由被折成 `boolean`，文案一律讲「角色」 | 二 | 未合（3 红） | `transition-refusal-reason` |
| — | 必填绑定关系未回填，建单对所有角色返 400 | 二 | 未合（1 红） | `bound-relation-backfill` |
| U12 | 声明了「留空」默认语义的列被硬塞等差斜坡 | 二 | 未合（文件加载失败） | `fixture-value-realism` |
| U22 | 主字段落成 `initial-product-1` id 串，按名称检索 0 条 | 二 | 未合（同上） | `fixture-value-realism` |
| U23 | 金额列不满足契约自己声明的守恒不变量 | 二 | 未合（同上） | `fixture-value-realism` |
| U27 | 造数公差 454 / 90909 / 9090909，量级荒谬 | 二 | 未合（同上） | `fixture-value-realism` |
| U31 | 四个评测账号共用一个 PIN，审计留痕 12/12 同一串遮罩 | 二 | 未合（同上） | `fixture-value-realism` |
| U26 | README 硬编码 `http://localhost:3000`，与实际绑定端口不符 | 三 | **已修已合** | `readme-port-not-hardcoded` |

共同形状：**每一道静态门都是绿的，而产品是坏的。** 依赖装了、契约编译得过、UI 上按钮也在，
只有真按下去才发现什么都没发生 —— 而那已经是交付之后。

---

## 2026-09-05 晚：18 项未合部分的收尾

5 个 `fix/*` 分支的红灯测试当天被补成提交（各 1 个 commit，合计 2056 行）。**主干已含其中
602 行**（`calendar-record-markers`、`contract-declaration-gaps` 逐字节相同），净新增 1454 行。
在最新 HEAD 上逐文件重测，原表 18 项里 **5 项已被 R18/R19 顺带修绿**，剩 13 红。

本轮修掉 8 条，合入 6 个测试文件；剩 9 红连测试一起合入记账。**nocode 入口基线由
2616 pass / 0 fail 变成 2679 pass / 9 fail**，9 条全部落在下面三个文件里，主干原有测试一条没动。
仓库根入口仍 1545 pass / 0 fail。

| 项 | 结果 | 落点 |
| --- | --- | --- |
| U6 `max`/`min` 被归一化成 `sum` | **3 红 → 绿** | `open-shell.mjs` 两处 + `dashboard-summary.tsx` 口径小字 |
| U26 README 硬编码端口 | **2 红 → 绿** | `README.md` / `README.slim.md` 改指服务自己宣布的那一行 |
| transition 拒绝理由折成 `boolean` | **3 红 → 绿** | `repository.ts` 返回 `boolean \| string`，调用点承接 |
| 必填绑定关系未回填 | 1 红（未修） | `bound-relation-backfill` |
| U19 / U21 播种器不跑 workflow | 3 红（未修） | `seeder-workflow-coherence` |
| U8 作者手写配对被打乱 | 5 红（**评估后不修**） | `fixture-relation-author-pairing` |

### U6 的修法与它的实际杠杆

`declaredMeasures` 查的是 `MEASURE_AGGREGATES`（五个词），而 `declaredMetricMeasure` 是一条
「接住 `count` 和 `avg`、其余 `: 'sum'`」的三元链 —— 它上面那句注释写着自己应用的是「same
normalization」，**那句注释是假的**。于是一条声明 `max` 的 measure：服务端
（`contract-runtime.ts:142-148`）按最大值算、`MeasureTile` 印「区间」、`MetricTile` 印「合计」。

三处一起改，否则只是把谎话往后挪一站：

1. `declaredMetricMeasure` 换成一张显式映射表（两侧只差 `avg`/`average` 一个词），未知 aggregate
   **throw 并带上那个词**。
2. `MetricTile` 的口径小字补 `min`/`max` → `COPY.range`，与 `MeasureTile` 同词。
3. 裸 metric 那条路（`open-shell.mjs:794`）原本是 `['count','sum','average'].includes(…) ? … : 'count'`，
   把「没写」和「写错」判成同一件事。拆开：缺席仍是 `count`（220 条里 209 条靠这个默认），
   认不出来的词 throw。顺带修掉「aggregate 缺席却仍带 field」——判据读的是原始键，`undefined
   !== 'count'` 为真。

**升成硬错误的放行条件是实测过的**：417 个出厂包、224 条裸 metric、2 条 measure，两个新 `throw`
**一个包都不拒**。同时语料里 `min`/`max` 出现 **0 次** —— 所以这一条修的是真实性，
**当期评测分数预计不动**，杠杆在此后任何写了 `min`/`max` 的载荷。

### 为什么 U8 评估后不修

`fix/seeder-workflow-coherence` 那 39 行 `fixture-relation-coherence.mjs` 改动确实把
`fixture-relation-author-pairing` 从 5 红修成全绿，但同时打红主干已绿的
`fixture-relation-coherence` **2 条**，而那两条守的是数据一致性：一条 refund/payment/order
不再落在同一个账户上（`'C' !== 'A'`），另一条从 `changed:1` 变成
`changed:0 + unresolved:['Assignment:Task has no coherent combination of related seed records']`。

5 换 2 条一致性回归不值 —— 被判「关联记录凑不出一致组合」比「作者配对被打乱」更重。
正确修法是让它既尊重作者写定的配对、又不整体关掉 relink，那是另一轮的工作。
**测试文件合入记账，脚本改动不合。**

### 仍不建议合的两项

- **`fixture-value-realism`（1 红）** 判断不变：它 `import { blankByDeclaredDefault }`，主干没有
  这个导出，整个文件加载失败。**未完成品，不是红灯**，U12/U22/U23/U27/U31 五项因此仍未真正跑过。
  这一轮**没有合入这个文件**。
- **`use-design-image`（3 个提交、416 份 `prd.md`）** 按 `AGENTS.md` 的记载，产品所有者已决定不合。

---

## 一档：有直接评测杠杆（7 项，全部已修已合）

### U1 —— 私档的 `scope` 无处可落

`access:"*"` 通配能触达这张表，但没有任何角色在它上面声明行级 `scope`，于是每个角色读到所有人的行。
**实测被判一条 D0 major**：两个账号读到同一批 12 行，`identicalSets: true`，把两个不同的 owner
写进种子什么都没变。

修法不是把 warn 改成一律 block —— 作者写了 `read: true` 可能正是对的（小团队共享账本）。
只有 `unsaid` 那一档升成 block：这个实体上**一条 grant 都没有**，契约对「谁的行」一个字都没答。
这一档拦得住也过得去，补一条 `{"read": true, "scope": "own"}` 即可，而那本来就是作者要做的事。

### U9 —— `integrations[].kind` 与实际依赖矛盾

`generated-app/package.json` 里装了 `nodemailer`，而契约里那条集成的 `kind` 写的是 `webhook`。
`kind` 是运行时挑适配器的依据，写着 `webhook` 的集成不会走发信那条路 —— 一封邮件都发不出，
而依赖、编译、按钮全绿。差的是一个词。

### U10 —— Calendar 不 emit `data-record-id`

抓取器数「这一页有几条记录」只认 `data-record-id`。实测 3 个视口下一张画满记录的月历数到
**50 个字段标记、0 个记录标记** —— 在它眼里这一页是空的。同族的 `record-table.tsx` 与
`record-cards.tsx` 早就在挂，这里是同一族里漏了一个。

### U13 —— 装了导出库而没声明导出面

装了 `pdf-lib` / `xlsx`，UI 上导出按钮也在，而契约里 `documents` / `reports` 一条都没声明。
生成器照这两个键生成路由与取件过程，一条都没有就一个产物都没有 —— 点了没东西。

### U15 —— `documents[]` 未声明 `roles`

同一份契约里 `reports` **每条**都声明了 `roles`，而 `documents` 一条都没有。取件路由对没有
`roles` 的布局只按实体读权限判，于是每个读得到这张表的角色都取得到那张**带金额的收据**。
判据用的是同族键之间的不对称，不是业务判断。

### U20 —— 声明了组件画不出来的动词

`FormView` 一页只画一个动词。一个 `Form` 同时声明 `create` 与 `update`，画出来的是 create，
`update` 是一句空声明 —— 而 brief 会把它印出来当能力、浏览器门会去按它。
`verify` 早就在报，但它跑在 scaffold 之后：那时契约、fixture plan 与种子记录都已按这份声明生成完了。
所以这一条改成 `derive` 的 block —— 声明还能被改的最后时刻。

---

## 二档：口径、状态机与播种器（16 项，1 项已合、15 项未合）

### 状态机与拒绝理由

- **transition 拒绝理由被折成 `boolean`（3 红）**。`transition-condition.ts` 的 `conditionRefusal`
  会说清「余额是 0，这条边要求 > 0」，而 `repository.ts` 的 `transitionRestrictionRefuses` 返回
  `boolean` —— 五个各不相同的约束（`allowedRoles`、`ownerOnly`、不认识的 `guard`、`guard` 不满足、
  `condition` 不满足、审批门）全折成同一个 `true`。于是调用点只剩一句话可说，而那句话讲的是**角色**。
  用户去找管理员要权限，要来了还是走不通 —— 要改的是那一列。
  **实测形态：一个诊所控制台的「余额未结清不得交付」被判 D2.2**，拒绝文案讲角色，
  而契约里那条边写的是 `condition: { field: balance, operator: '<=', value: 0 }`。
- **U14 终态边缺 `requireFields`（已修已合）**。强制能力早就在 —— `evaluateTransitionConstraints()`
  每次移动都读它，缺的只是声明。后果不是「少一个校验」：取消不带原因也返 200，而那一列被播种器
  填成一句编出来的话，交付出去看起来像业务数据。

### 口径不实

- **U6 声明的 `max`/`min` 被归一化成 `sum`（3 红）**。瓦片底下那句口径小字印「合计」，
  而服务端算的是 max。认不出来的 aggregate 也应该响亮报错，而不是默默印成「合计」。

### 关系与绑定

- **必填绑定关系未回填（1 红）**。实测（`frappe-complex-03`）：逐字段补齐 16 轮，
  `sent` 从第 4 轮起**连续 13 轮停在 10 一字不变**，每一轮都报 `Sale.salesperson is required`。
  `sent` 不涨就是这条缺陷的签名 —— 探针每轮都送了这个键，而它在到达必填校验之前就被摘掉了。
  任何值都过不了，建单对**所有角色**返 400。
- **U8 作者手写配对被打乱（5 红）**。实测记在 internal-admin 的 T10：`relinked:124`，
  其中作者手工配对**写对的 8 条**被打乱成 5/8 不一致。作者显式写定的配对是一句陈述，
  不是一个待优化的初值。另一半是判据真空：单 relation 实体在 `relations.length < 2` 时直接
  `continue`，于是一条指向种子里根本不存在的目标记录的关系，过去连一句 `unresolved` 都没有。

### 播种器与作者意图

- **U19 `record_created` workflow 在播种器里从来不跑（与 U21 合计 3 红）**。
  workflow 该赋值的列留着造数兜底值。
- **U21 主体自己的登录标识被当成别人的隐私剥掉**。后果是**评审照着纸输的账号在库里根本不存在**。
- **U12 声明了「留空」默认语义的列被硬塞斜坡**。`sortRank` 被播成 12, 22, …, 102，与 `cadence` 无关，
  却是 `bills-by-due-order` 的主排序键。
- **U22 主字段落成 id 串**。`initial-product-1` / `initial-product-2`，按名称检索 0 条。
- **U23 金额列不满足契约自己声明的守恒**。种子 `paidTotal 2830 / totalAmount 1200`、`6110/4470` ——
  多数单被支付守恒挡住，不可编辑。
- **U27 造数公差量级荒谬**。默认公差 454 / 90909 / 9090909 —— 4,995 人、单笔 ¥9,090,909。
- **U31 四个评测账号共用一个 PIN**。审计留痕 12/12 全是同一串遮罩。

> 注：U12/U22/U23/U27/U31 这五项装在 `fixture-value-realism.test.mjs` 一个文件里，
> 而这个文件今天在主干上**加载都加载不了**（见下）。

---

## 三档：不建议合（3 项）

- **U26 README 硬编码 `localhost:3000`（2 红）**。服务端按 `PORT` 绑定并宣布实际端口，README 没照着说。
  纯文档问题，没有评测杠杆。
- **`fixture-value-realism` 的文件级失败（1 红）**。它 `import { blankByDeclaredDefault } from
  '../scripts/fixtures.mjs'`，而主干**没有这个导出**（已验证 0 处），所以整个文件加载失败。
  配套的 `fixtures.mjs` 改动不在任何工作区 —— 这是**未完成品，不是红灯**。
  上面 U12/U22/U23/U27/U31 五项因此一条都没真正跑起来过。

**也不建议把已知缺陷塞成 `skip` 直接合。** 这个仓库的 `skip` 用在 20 个文件里清一色是
「环境未验证」（`NOT VERIFIED: set NOCODE_TSX_RUNTIME to an installed app`），`todo` 用了 **0 次**。
把已知缺陷塞成 skip 会毁掉这个唯一含义明确的信号。

---

## 未合部分在哪

18 项红灯的测试文件只活在 5 个 `fix/*` 分支上（都已 push 到 origin，内容有两份）：

| 分支 | 红灯文件 | 红 / 绿 |
| --- | --- | --- |
| `fix/oneline-batch` | `aggregate-caption-truthful` | 3 / 0 |
| `fix/oneline-batch` | `readme-port-not-hardcoded` | 2 / 1 |
| `fix/refusal-and-relations` | `bound-relation-backfill` | 1 / 11 |
| `fix/refusal-and-relations` | `transition-refusal-reason` | 3 / 7 |
| `fix/seeder-workflow-coherence` | `fixture-relation-author-pairing` | 5 / 1 |
| `fix/seeder-workflow-coherence` | `seeder-workflow-coherence` | 3 / 2 |
| `fix/fixture-value-realism` | `fixture-value-realism` | 1（加载失败） / 0 |

`npm run teardown` 现在一个 worktree 都撤不了，这是对的：这些分支还带着上面这 18 项，
「未并入」判据把它们全留住了。
