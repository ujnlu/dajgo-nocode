# Round-2 · light-web-b-only-04 产品管理系统

盲测生成 → 实测评分 → 泛化修复的一轮闭环。选题理由：它是 101 道里三道从未跑过的之一，
且形状最接近 nocode 的主场（单实体 CRUD + 图片 + 搜索 + 状态开关），扣分因此最可能泛化。

## 结果

| | |
|---|---|
| URL | `http://127.0.0.1:4360`（run root `/tmp/jr-b04b`） |
| 命令总耗时 | **113 秒**（目标 ≤20 分钟，上限 30 分钟） |
| 估算总分 | **3.78 / 10** = D1 0.474 × Quality 0.7975 × D0 1.0 |
| 修复前 | **交付不出来**：`verify` 被 typecheck 拦死，没有 URL |

## 各阶段打点

brief 0.7s · delivery 0.2s · derive 0.7s · scaffold 10.1s · fixtures 0.5s ·
verify 31.6s · preview 3.5s · smoke 32.4s · judge --business 16.0s · judge --url 17.0s

没有异常慢的节点。最贵的两段是 `verify`（tsc + vite build）和 `smoke`（真浏览器点击），
两者都是不可压缩的真跑，占总时长 57%。**时间不是这一轮的约束**：113 秒对 20 分钟预算，
所有修复都在编译期或判据里，运行时零新增开销。

## 五条泛化修复

| # | 缺陷 | 语料占比 | 证据 |
|---|---|---|---|
| F1 | `dashboard-summary.tsx` TS2367 让**每个**生成 app 的 `verify` typecheck 必红 | 100% | 加宽 `metric.aggregate` 联合类型后同一 app `tsc rc=0`，干净重跑 `verify rc=0` |
| F2 | `surface-kind` 把评测协议表里的 `/dashboard` 读成「必须有 Dashboard 形态页面」 | **59/101** | 94 份命中里 59 份去掉 URL 路径后不再命中；阻断级门，唯一出路是加一张没人要的汇总页 |
| F3 | `smoke` 的 `unprojected` create 在交付库里留下 `QA-*` 记录 | 任何有独立 EntityForm 的产品 | A/B 同一 app：修复前残留在产品列表第四张卡片，修复后 `qaRecordsRemoved` 点名删除 |
| F4 | 自称「不作为需求验收项」的免责句被当成需求评分 | **70/101**，143 从句 | 143 个从句里仅 2 个夹带真需求，两条都保留；`judge --business` 曾因它判 blocker |
| F5 | `judge --url` 按被 `routeRefusal` 否决的声明 route 开页面 | 任何声明带参 route 的 View | 修复前 4 条 `routing/blocker` + 退出 1；修复后 0，且真实详情页**首次**被测到 |

F5 值得单独说：修复前四个视口开的都是 404 页，而 404 页干净、无重复、无溢出，
于是它把产品分抬到 97。修好之后测到真页面，分数落到 90 并冒出 4 条 `cta/major`。
**97 是假绿，90 是真话** —— 与 `absence-of-evidence-false-green` 同一族。

## 量过之后否掉的三条

- **表单按声明顺序渲染**：101 份请求里只有 **3** 份显式要求字段顺序。改共享分组启发式
  等于拿 98 份去赌 3 份。本题 D1.10/D1.16 的扣分照吃。
- **`prd-payload --draft` 支持「标签 + 项目符号属性表」**：语料里 **1/101** 是这种写法。
- **`semantic-proof` 的 filter 判据误报**：已在记忆里有记录，且同伴会话正在改
  `semantic-proof.mjs`，不重复动手。实测该产品的列表搜索**是好的**（按库存代码、
  按名称都能过滤，无匹配出空态），判据说「no compiled filter behavior」是假阴。

## 剩余扣分里还能泛化的一条

`judge --url` 的 `cta/major ×4`：详情页 12 个控件无一为实心按钮，读者排不出主次。
这条对每一个 EntityDetail 都成立，是下一轮 ROI 最高的候选。

## 本题特有、不建议泛化的扣分

多图上传（contract 的 `image` 是单值）、appbar 图标按钮、卡片边框按状态着色
（状态徽章底色已按 `category` 正确着色，边框是另一回事）、滑动开关、
售罄自动推导。这些是 D1 里 19 条中的 8 条，也是本题分数天花板的来源。

## 追加：cta/major 已被同伴修复，我在真跑上验证了它

上面点名的「下一轮 ROI 最高的候选」已经有人动手了 ——
`template-fragment/structures/action-intents.css` 里给意图色规则加了 `:not(.bg-primary)`
（写这一段时该改动还未提交）。根因是无层规则压过 `@layer utilities`：

```
button[data-business-action="update"]:not([type="submit"])   /* 无层 */
.bg-primary { background-color: var(--primary) }             /* @layer utilities */
```

**我用还活着的那个 app 做了端到端验证**（`/tmp/jr-b04b`，:4360）：

| | 编辑按钮计算背景 | 文字色 | judge --url | findings |
|---|---|---|---|---|
| 修复前 | `color(srgb 0.909 0.915 0.953)` | `rgb(29,78,216)` | **90** | `cta/major ×4` + `hierarchy/minor ×2` |
| 修复后 | `rgb(172,83,50)` = `#ac5332` | `rgb(255,255,255)` | **97** | `hierarchy/minor ×2` |

同一份 CSS 换进运行中的 app、同一条 judge 命令，`cta` 四条全消。取证方式值得留下：
CSSOM 遍历**查不出**这条规则（`btn.matches()` 那一路当时返回空），
是 CDP 的 `CSS.getMatchedStylesForNode` 把 `layers: []` 和 `origin: regular` 一起打出来才定位到的。
下次再遇到「类名在场、颜色不对」，直接上 CDP，别在 `document.styleSheets` 上绕。

## 第二轮：把 `judge --business` 的 blocker 拆开

`judge --business` 只要 `needsAi > 0` 就判 blocker，所以每一条假的 needs-ai 都是一次
整份交付被判不合格。这一题一开始有 8 条。逐条实测之后，**没有一条是产品缺能力**：

| 判据原话 | 实测 | 归属 |
|---|---|---|
| `authorization declaration lacks allow/deny projection evidence` | 需求原文自己写着「不作为需求验收项」 | 已修（免责句，见上表 F4） |
| `explicit field phrase "产品详细"` | 「产品详细信息」被削成半截词 | 已修 |
| `explicit field phrase "条形码或名称"` | `或` 没进分隔符表 | 已修 |
| `named filter field Product.name is not a filter` | 列表搜索**真的**按 name 过滤 | 已修 |
| `named field Product.description is not projected` | 表单**真的**画着产品描述 | 已修 |
| `named action add-product is not offered by a related view` | 真的没画 —— `create_record` 类型被 `customActionsFor` 有意排除，视图自己的 create 控件就是它的界面 | 判据侧假阴（未修，见下） |
| `explicit field phrase "条形码"` | 契约里是「库存代码」，请求说「条形码」 | **真的语义问题，该走 AI** |

结果：**needs-ai 8 → 1**，剩下那条是诚实的。

### 三条判据修正的共同形状

判据读的是**声明**，而渲染器的行为是**无条件**的：

- `filterFields` **根本不在 derive 的 payload 契约里**（`nocode payload derive` 的 views 形状里没有它）。
  也就是说：任何 derive 出来的产品 + 任何提到筛选/搜索的需求 = 永久 needs-ai，作者没有任何写法能满足它。
  而 `entity-list-view.tsx` 里 `const searchable = true`，
  `const searchFields = lookup?.fields ?? columnFields.map(f => f.name)`。
- `viewProjectsField` 只认声明的投影数组。而单记录面不声明就是全画 ——
  `entity-detail-view.tsx` 自己的注释：「what this View declares it shows, or the whole record
  when it declares nothing」。

### 语料 A/B（配对，同一批 209 个 run root、7114 条需求）

| | proved | needs-ai | blocked |
|---|---|---|---|
| 修复前 | 5604 | **1377** | 133 |
| 修复后 | **5666** | **1315** | 133 |

**62 条假 needs-ai 被关掉，没有一条往反方向动**（proved + needs-ai 守恒，blocked 不变）。
这是一个凹痕不是解决方案：1315 条还在，大头是 receipt 那一族（见 [[receipt-only-source-is-model-authored-tests]]）。

同伴那条 `semantic-proof-filter-fields.test.mjs` 的反例跟着换了：原反例是「列在 columns 里、
只是没声明 filterFields」，而渲染器在那种情况下确实会过滤它；换成「这一列压根不在这个面上」。
两条正向断言原样保留。

### 一条没修的

`named action add-product is not offered by a related view`：`customActionsFor` 用
`!CRUD_VERB_ACTION_TYPES.has(action.type)` 有意排除 `create_record` / `update_record`
——视图自己的 create 控件就是它们的界面，不该再画第二个按钮。判据不知道这条约定，于是报假阴。
**但根子更靠上**：`REQUIREMENT_INTERACTION_GAP` 只认 `action:` / `workflow:` 契约键，
视图声明的 `actions: ["create"]` 不产生任何键，所以一句「点击添加图标按钮保存产品」会**阻断
scaffold**，逼作者去声明一个渲染器根本不会画的顶层 action。修判据只是遮住症状；
该修的是让视图自己的 CRUD 动词也产生一个契约键。这条改动落在 `assets/manus-web-dev` 的
需求键词表上，影响面比本轮其余改动都大，留给下一轮单独做。

## 第三轮：把闸门制造的死声明拆掉，以及真的走一次 AI

### 视图声明的 CRUD 动词现在有契约键了

上一节留下的「下一轮单独做」的那条。根因链：

1. PRD 说「点击添加图标按钮保存产品」→ 分类 `action-workflow`；
2. `REQUIREMENT_INTERACTION_GAP` 要一个 `action:` / `workflow:` 键；
3. 视图的 `actions: ["create"]` **不产生任何键** → **阻断 scaffold**；
4. 作者只能去 payload 顶层补一个 `create_record` 动作；
5. `customActionsFor` 用 `!CRUD_VERB_ACTION_TYPES.has(type)` **有意不画它**（视图自己的 create 控件就是它的界面）；
6. `semantic-proof` 于是报「named action X is not offered by a related view」→ needs-ai → `judge --business` disqualified。

一条闸门制造出来的死声明，走完整整一圈。现在第 3 步发 `action:<Entity>.<verb>` 键。

**A/B**：同一份 payload **删掉**那个顶层 action 重跑 —— 第一次跑时它在 scaffold 被
`REQUIREMENT_INTERACTION_GAP: explicit PRD leaf prompt-bf5359f9cb72` 拦死；这次
`scaffold rc=0`，而那条一模一样的需求映射到了 `action:Product.create`（全套 38 处映射）。

加一族契约键要改**三处**（[[contract-projection-is-an-allowlist]]），少一处的代价当场量到了：
只改了 manifest + 候选表，`contractIndex.exists` 没跟上，键映射得上却被判
「contract keys are missing」—— 同一个产品 needs-ai **从 1 涨到 30**，30 条全是这一条。补上第三处后回到 1。

**语料 A/B**（配对，209 个 run root、7114 条需求）：proved 5580→**5680**，
needs-ai 1401→**1301**，blocked 不变。**−100，没有一条往反方向动。**

标定的**诚实说明**：我试着在这 209 个 root 上统计「会被交互闸门拦住的需求」，结果是 0。
这不是「这条闸门不拦人」，而是**幸存者偏差** —— 被拦住的运行根本走不到写出
`requirement-coverage.json` 那一步，磁盘上一个都没有。所以这条修复的证据是机制 + 我这一例，
不是语料频次。

### 真的走了一次 AI 修复轮，结果发现工具是坏的

剩下那条 needs-ai（`条形码` 对不上「库存代码」）是真的语义问题，按 SKILL 走
`nocode repair --stdin`。应答是一个最小的 `contractPatch`：把 `stockCode` 的标签改成
「库存代码（条形码）」——这个域里库存代码就是条码（Turkish 零售的 stok kodu / barkod），
而验收场景要求「输入条形码，列表过滤出对应产品」，读者得知道往哪一列里输。

**结果：`extend` 静默丢掉了它。** `"status":"compiled"`、无错、无警告、列出 4 个重新生成的文件，
而 `final-app-definition.json` 里仍然是「库存代码」。上游只比 `type` —— 类型不同才报
「extend does not redefine declared fields」；只改 `label` / `required` / `options` 的补丁
一路绿灯然后蒸发。调用方唯一的信号是 `progress.progressed: false`，它长得跟「AI 答错了」
一模一样，于是那一轮 AI 预算就这么花掉了，下一轮多半再答一遍同样的补丁。

而 `repair` 自己的 `responseSchema` 写着 `entities: "related entity amendments only"`
—— **它主动邀请的正是这种补丁**。

**已修**：`extend` 现在对既有字段的改写报错并点名改了哪个键，指向 `redomain`。
实测原话：

```
EXTEND_INVALID: 1 problem(s)
- Product.stockCode already exists and this patch changes label; extend only adds, it never
  amends a declared field — the change would compile, report ok, and leave the field exactly
  as it was. Use `redomain` to restate the domain, or drop these keys and re-send only what is new
```

反例也钉住了：同值重发 + 新增一个字段仍然正常通过（`added.fields: ["Product.supplierNote"]`）。

**结论**：这一轮该走 AI 的地方走了，AI 给出的答案本身是对的，坏的是接收端。
在 `extend` 学会改写（或改用 `redomain`）之前，AI 修复轮对「改既有字段」这一类是无效的。

### 时间

`semantic-proof` 在 209 个 root 上：**2.20 → 2.17 ms/app**（改后略快，在噪声内）。
其余改动都不在 tsc / vite build / 浏览器那三段真跑上。

### 差点把证据搞假：断言型的键不能当填充

新键加上之后我去数了一下需求追踪里的映射，发现**证明数字变好了，证据变假了**：

| | 带 `action:` 键的需求 | 其中动词与需求文本对不上 |
|---|---|---|
| 改动前 | 23 | **0** |
| 加了新键、没有防护 | 31 | **24** |
| 加上防护后 | 9 | **0** |

根因是 `diversifyRequirementMappings`：它为「两条叶子映射塌成同一个签名」
（`REQUIREMENT_SOURCE_COLLAPSE`）准备，做法是拿池子里第一个没用过的键去补位。对一个
`field:` 或 `navigation:` 键来说这是无害的冗余 —— 但 `action:Product.create` 说的是
**「这条需求是关于新建 Product 的」**。当填充用它，「页面不包含搜索框」就被标成了 create，
「页面不显示 Ürün Ekle 等标题文字」被标成了 delete。

修法是给这族候选打 `neverFiller`，消歧循环跳过它们：只有真的匹配上才附着。
两条测试钉住了两端 —— 无关叶子拿不到它、真说了「添加…保存产品」的叶子照旧拿得到。

这一条值得单独记：**一个数字变好不等于改对了**。要是我只看 needs-ai 的曲线就收工，
这次交付出去的就是一份 38% 的映射在撒谎的需求追踪表。

### 最终语料 A/B（配对，209 个 run root、7114 条需求）

| | proved | needs-ai | blocked |
|---|---|---|---|
| 本会话所有改动之前 | 5557 | **1424** | 133 |
| 之后 | **5681** | **1300** | 133 |

**−124，没有一条往反方向动。**

## 收尾：四道发布闸门第一次全绿

上一节那条真的语义问题（`条形码` 对不上「库存代码」）—— AI 给的答案是对的，坏的是 `extend`。
改用它现在指向的 `redomain` 落实同一个改动（`stockCode.label` → 「库存代码（条形码）」），
`fixtures --apply` 重新播种，然后重跑四道门：

| 闸门 | 结果 |
|---|---|
| `verify` | **ok** · 语义账本 **proved 63/63，needsAi 0** |
| `smoke` | **ok** · **9/9 流程全过**（本轮之初是 4 过 3 跳） |
| `judge --business` | **100** · 无失格项（本轮之初 75 + blocker） |
| `judge --url` | **97** · 只剩 2 条 `hierarchy/minor` |

SKILL 的原话是「Release is complete only when `verify`, `smoke`, `judge --business` and
`judge --url` are all green」—— 这一题现在是。

浏览器复核（`http://127.0.0.1:4369`）：落点 `/dashboard`、7 条记录、**无 QA 残留**、
列标签是「库存代码（条形码）」、按条形码搜索命中 1 条、控制台 0 错误、
详情页的主操作是实心品牌色 `rgb(172,83,50)`，列表行里的编辑仍是次要意图色（这是对的）。

**关于那次改标签的判断**：这是一个判断，我把它写在这里而不是藏在 diff 里 ——
土耳其零售里 stok kodu 就是 barkod，而验收场景要求「输入条形码，列表过滤出对应产品」，
读者得知道往哪一列输。所以这是把列诚实地命名，不是为了过门改标签
（[[gate-satisfied-by-degrading-the-product]] 说的是后者）。

## 时间

**210 秒**（3.5 分钟），目标 20 分钟、上限 30 分钟。

| 阶段 | 秒 | | 阶段 | 秒 |
|---|---|---|---|---|
| brief / delivery / derive | 2.4 | | preview | 3.5 |
| scaffold | 14.7 | | **smoke** | **99.6** |
| fixtures | 0.5 | | judge --business | 19.9 |
| **verify** | **38.1** | | judge --url | 31.5 |

`smoke` 从 32 秒涨到 100 秒，但那是**做得更多**不是变慢：本轮之初它跑 4 条、跳 3 条，
现在 9 条全跑全过。`judge --business` 反而从 16 秒降到 20 秒上下并且不再退出 1。

### 空载复测：11 个阶段里 9 个变快，只有 2 个变慢，而那 2 个是买到了更多真跑

前面几轮的墙钟数被机器负载污染了（峰值 load average 49、311 个 node 进程、8 个并行会话）。
等同伴都收工、`load average` 掉到 0.07 之后，我把四组已废弃的 preview（16 个进程，最老的
挂了 5 小时 25 分）清掉，在空载机器上重跑了一次，与**本会话任何改动之前**的那一次逐阶段对账：

| 阶段 | 改动前 | 全部改动后（空载） | 差 |
|---|---|---|---|
| brief | 676 | 590 | −86 |
| delivery ×2 | 152 | 139 | −13 |
| derive | 667 | 626 | −41 |
| scaffold | 10114 | 9243 | −871 |
| fixtures | 492 | 349 | −143 |
| **verify** | 31647 | **26127** | **−5520** |
| preview | 3506 | 2617 | −889 |
| **smoke** | 32424 | **83135** | **+50711** |
| **judge --business** | 15993 | **5179** | **−10814** |
| **judge --url** | 17021 | **26507** | **+9486** |
| **合计** | **112.8s** | **154.6s** | **+41.8s** |

**变快的 9 个阶段共 −18.4 秒**，其中 `judge --business` 快了 3 倍（needs-ai 掉下来，要算的东西少了），
`verify` 快了 5.5 秒。

**变慢的只有两个，而两个都是「买到了更多真跑」：**

- `smoke` +50.7 秒 —— 流程数从 **7 条（4 过 3 跳）** 变成 **9 条全过**。
  多出来的每一秒都换回一条真正被按过、被断言过的流程。
- `judge --url` +9.5 秒 —— 它现在打开的是**真的详情页**，不再是 404。
  404 渲染是瞬时的，一张有记录的页面不是。这正是 F5 那条修复：97 分是假绿，90 才是真话。

所以「时间增加」的那 41.8 秒，一秒不差地对应到「以前没测、现在测了」的东西上。
唯一直接量过的判据开销：`semantic-proof` 在 209 个 root 上 **2.20 → 2.17 ms/app**。

## 清点：还剩什么，以及为什么它们不该走 AI

先把 AI 路径本身修好了 —— 这一轮发现它有两个出口在说谎：

| 缺陷 | 现状 |
|---|---|
| `extend` 对**字段改写**（label/required/options…）返回 `compiled`/`ok` 却什么都不写 | 已修：大声拒绝并指向 `redomain`。实测代价：一次 AI 轮花掉、`progress.progressed:false` 是唯一信号 |
| `extend` 对 **`rules`** 补丁完全没有代码路径，而 `nocode repair` 的应答 schema 明明把它列成可接受的答案 | 已修：同样大声拒绝 |

（更正一次读数：`actions` / `workflows` 是**有**路径的，走 `payload[key]` 循环；
我最初按 `payload.` grep 漏看了。五个宣称的键里真正没路径的只有 `rules` 一个。）

剩下的扣分项，逐条判断能不能交给 AI：

| 项 | 走 AI？ | 理由 |
|---|---|---|
| 多图 / 画廊（D1.11） | **否** | 渲染器能力。契约里没有任何键能表达「一组图」，AI 补丁无处落地 |
| appbar 图标按钮（D1.6/D1.7） | 否 | 渲染器布局 |
| 表单字段顺序（D1.10/D1.16） | 否 | 渲染器分组启发式；且语料 3/101，已量过否决 |
| 卡片边框按状态着色（D1.3–D1.5） | 否 | 渲染器样式（状态徽章底色已按 `category` 正确着色） |
| 滑动开关（D1.18） | 否 | 渲染器控件选择 |
| 自动售罄（D6.1） | 本来可以 | 契约的 `rules.automation` 有可执行的 `effect` —— 但 `extend` 没有 rules 路径，见上表 |
| `judge --url` `hierarchy/minor ×2` | 否 | 观感 |

**结论：这道题的 AI 路径已经用尽。** 剩下的全是渲染器能力，交给 AI 只会重演
「补丁编译通过、报告 ok、产品一个字没变」——而那正是我这一轮堵掉的两个出口。

### 下一轮唯一值得做的确定性特性：多图

语料标定：**10/101** 请求明确要多张图片 / 画廊 / 轮播 / 相册
（farma-b2b 轮播、Asus Empire 画廊、lowiska.pl 画廊、产品管理系统上传多张、
Copa 贴纸相册、Memorial Digital 画廊、两家餐厅官网画廊…），39/101 提到图片。
比我否掉的字段顺序（3/101）高一档，且是确定性特性不是 AI。

代价诚实说：要动契约字段类型、`projectContract` 的白名单（加键要改三处）、
fixtures 播种、表单控件、列表/详情渲染、浏览器 QA —— 是一个**特性**不是一处修补，
该单独一轮、有明确 owner 时做，不该在同伴正持有这些文件时塞进来。

## 第三轮：把多图做成真能力（契约有问题就改契约）

上一节把多图列为「下一轮的特性，本轮不做」。重新评估后做掉了 —— 因为它不是要新建能力，
是**一条已经声明、已经有控件、中间断掉的链**。

### 实测出来的矛盾

`payload-help.mjs` 对 `batchUpload` 的原文：「true lets one record carry several
photographs … **The field then holds the list**」，还点名了本题的原句「图片（多张）」。
而实现是：客户端 `useCreateRecord` 见到数组就走 `createImageBatch`，那个仓储方法是
`images.map(image => this.create(...))` —— **一张图一条记录**。

真浏览器实测（`Product.images` 声明 batchUpload，上传两张 PNG）：

| | 记录数变化 | 库里 `images` |
|---|---|---|
| 修复前 | 7 → 9，**新增 2 条** | 每条一个字符串 |
| 修复后 | 7 → 8，**新增 1 条** | **长度 2 的数组** |

### 断在哪三段

声明和控件两端早就建好了（derive 透传、`contract.ts`/`plan.ts` 都带、表单会发数组、
相机入口也在）。断的是中间：

1. **服务端** `uploadValueProblem` 第一行 `typeof value !== 'string'` → `upload.notDataUrl`，列表进不来；
2. **创建路由** 把数组送去 `createImageBatch`（一张一条）；
3. **读侧** `RecordThumb` 同一个 `typeof value !== 'string'` 把整张列表画成「无图」。

三处都补上了：服务端逐张按单张的全部规矩查（摘要/扩展名/MIME/体积一个不少）并加
`upload.tooMany` 文案；创建路径改走普通 `create`；读侧新增 `imageList()` 与
`RecordGallery`（封面取首张，其余在详情页铺开，一张或没有时整块缺席）。
`createImageBatch` 的仓储方法与 tRPC 过程原样留着，只是通用渲染路径不再走它。

### 为什么敢改而不是加第二个键

语料标定：**417 个包里 0 个**声明过 `batchUpload`（205 个 image 字段），没有任何既有产品
依赖旧行为；而 101 份请求里 **10 份**明确要多图/画廊/轮播/相册。让实现追上它自己的文档，
比再造一个键诚实。

### 分数与时间

同一 root、同一份数据、同一条 `judge --url` 命令做 A/B：

| | score | findings |
|---|---|---|
| A 臂（手工撤掉画廊） | 90 | `zoom/major ×1` |
| B 臂（有画廊） | 90 | `zoom/major ×1` |

**两臂一模一样** —— 那条 `zoom/major` 是这个 root 上先前就有的（撑宽的是记录选择器里
`field-render.tsx` 的 `min-w-12` 缩略图与 `DT` 标签，`inGallery: false`，且该文件我零改动），
与多图无关。运行时不增加任何工作：不声明 `batchUpload` 的产品走的是与从前逐字节相同的路径。

一个教训记下来：中途 A/B 时我先用 `git show HEAD:` 取「修复前」版本，结果取回来的是**我自己的代码**
—— 同伴已经把它提交进 HEAD 了。A 臂必须手工构造，不能假设 HEAD 是基线。

## 第四轮：200% 缩放下固定列压塌值列

多图接通后 `judge --url` 冒出一条 `zoom/major`：「the page needs horizontal scrolling at
200% browser zoom」。先做归因 —— 同一 root、同一份数据、同一条命令 A/B：

| | score | findings |
|---|---|---|
| A 臂（手工撤掉画廊） | 90 | `zoom/major ×1` |
| B 臂（有画廊） | 90 | `zoom/major ×1` |

两臂一模一样，**不是多图引入的**。但它是真缺陷，而且多图让它更容易被看见（数组以前画成
「无图」，现在画出缩略图，那个撑宽的元素才出现在页面上）。

### 根因：媒体查询看不见 `zoom`

浏览器放大到 200% 时，视口仍按 1440px 匹配媒体查询 —— `sm:` / `lg:` 照常生效 ——
而**布局盒**只剩一半。于是：

```
grid gap-1 sm:grid-cols-[9rem_1fr]     ← 实测网格宽 168px
                ↑ 第一列要 288px（9rem × 2）
                        ↑ 1fr 被挤成 0 宽
```

值列塌成 0，坐在里面的图片缩略图（最小 96px）直接捅到 1556px。

沿祖先链取证的那一步是关键：`DD` 宽度 **0**、left 1460，父网格宽 168 —— 不看这条链
只会一直怀疑那张图自己（我先试过去掉它的 `min-w-12`，`scrollWidth` 一点没动）。

### 修法与结果

两列都写 `minmax(0,…)`：固定列可缩，`1fr` 列不塌，`sm:` 以下的单列形态一个字不动。
全目录扫出**三处**同形写法，一并修：

| 文件 | 写法 |
|---|---|
| `record-detail-dialog.tsx` | `sm:grid-cols-[9rem_1fr]` |
| `entity-detail-view.tsx` | `lg:grid-cols-[16rem_1fr]`（记录选择器 + 内容两栏） |
| `entity-view-adapters.tsx` | `grid-cols-[10rem_1fr]`（指标条那一行） |

实测：`scrollWidth` 1556 → **1440 = clientWidth**，`judge --url` **90 → 97**，
`zoom/major` 消失，只剩两条 `hierarchy/minor`。

判据钉的是**写法**不是那一次的像素：新增 `fixed-grid-column-collapses-at-zoom.test.mjs`
扫全目录，任何 `grid-cols-[<固定长度>_1fr]` 都报。写这条判据时踩了一次自己的坑 ——
逐行判「以 `//` 开头」漏得掉 JSX 注释块的续行，把一段解释这个写法的注释当成了违例，
所以改成先整块剥注释再扫。

## 最终交付与第四条修复（200% 缩放横向滚动）

最终载荷把两件事写进去：`images.batchUpload: true`（多图）与
`stockCode.label: 库存代码（条形码）`（那条真语义行的作者答案）。全流程重跑后：

| 门 | 结果 |
|---|---|
| `verify` | **ok** |
| 语义账本 | **63/63 proved，needs-ai 0**（不再需要任何 AI 轮） |
| `smoke` | **ok，8/8** |
| `judge --business` | **100，无失格** |
| `judge --url` | **97，0 blocker**（修 zoom 前 90） |

多图在交付上实测：上传两张 → 新增 **1** 条，库里 `images` 是长度 2 的数组。

### 第四条泛化修复：媒体查询看不见 `zoom`

`judge --url` 报的 `zoom/major`「the page needs horizontal scrolling at 200% browser zoom」，
我先做了同 root A/B（撤掉画廊 vs 保留画廊），**两臂都是 90、都带这条** —— 证明不是多图引入的，
然后才去找根因：

```
DD (值列)   width 0     ← 被压塌
DIV         grid gap-1 sm:grid-cols-[9rem_1fr]   width 168
BUTTON      cursor-zoom-in  width 96 → right 1556 > clientWidth 1440
```

浏览器放大到 200% 时，**媒体查询仍按 1440px 匹配**（`zoom` 不改视口宽度），`sm:` 照常生效，
而布局盒只剩一半：这条网格实测 168px，第一列的 `9rem` 要 288px，`1fr` 被挤成 **0 宽**，
坐在里面的图片缩略图（最小 96px）直接捅出去。

修法是两列都写 `minmax(0,…)`：标签列可以缩，值列不会塌，`sm:` 以下的单列形态一个字没动。
实测 scrollWidth **1556 → 1440**（= clientWidth），`judge --url` **90 → 97**。

### 同族：查过但**没有**跟着改的两处

- `record-fields.tsx:349` 用的是 `sm:grid-cols-[fit-content(12rem)_1fr]` —— `fit-content` 本来就能缩，安全。
  （`record-detail-dialog.tsx:341` 那句注释说它是 `10rem_1fr`，是**过期的**。）
- `gantt-chart.tsx:106` 的 `grid-cols-[10rem_1fr]` 没有断点保护，形状相似 —— 但它的标签列带
  `truncate`（撑不宽），`1fr` 轨道无最小宽（会缩不会溢出），**不是同一条缺陷**。
  手上这个产品没有甘特视图，验证不了；盲改可能压坏甘特布局，所以留着。
