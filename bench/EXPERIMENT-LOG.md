# dajgo-nocode 端到端基准与优化实验日志

目标：从一段 PRD 到「视觉可交付、业务可用」的生成应用，**10 分钟墙钟以内**。

所有计时用 `process.hrtime.bigint()`（`bench/run.mjs`），不用 `date +%s`。
所有应用生成到 `/tmp/dajgo-bench/*`，不进仓库（Tailwind v4 会向上扫到最近的 `.git`，
仓库内的生成应用会把并行会话的写入当成源文件变更）。

---

## 素材

| PRD | 类型 | 实体 | 页面 | 角色 |
|---|---|---|---|---|
| `bench/prds/toc-coffee-brand.md` | ToC 品牌落地 | 8 | 14 | 4 |
| `bench/prds/tob-coldchain-ops.md` | ToB 运营 | 12 | 14 | 6 |
| `bench/prds/mixed-furniture-catalogue.md` | 混合目录/工作流 | 12 | 19 | 6 |

---

## E0 — 纯 pack 路径基线（2026-08-27）

`nocode brief` → `nocode scaffold`，不写 derive payload。

| PRD | 结果 | 墙钟 | 命中 pack |
|---|---|---|---|
| toc-coffee-brand | **scaffold 被拒** | 2.1s | `toc/toc-storefront` |
| tob-coldchain-ops | **scaffold 被拒** | 2.6s | `tob/cold-chain-warehouse-operations` |
| mixed-furniture-catalogue | **scaffold 被拒** | — | `tob/monday-vibe-contact-book`（错配，见 D1） |

**结论：三个真实 PRD 没有一个能走通纯 pack 路径。** 全部卡在
preflight `REQUIREMENT_DOMAIN_GAP`。真实路径必然是
brief → **模型撰写 derive payload** → scaffold → …，
所以 10 分钟花在哪里，取决于**往返轮次**，不取决于 scaffold 的 CPU。

---

## E1 — 第一次全绿端到端（`probe-one-action`）

手写 payload `bench/payloads/tob-coldchain-ops.json`（12 实体 / 18 视图 / 6 角色 /
8 条状态机 / 12 条 entityPresentation），加**一条** action。

```
{"label":"probe-one-action","status":"ok","totalMs":51971,"totalS":52,
 "stages":["brief=1.5s","derive=0.6s","scaffold=22.6s","fixtures=0.4s",
           "verify=18.7s","preview=8.2s"],
 "verify":"blocked","previewUrl":"http://127.0.0.1:4328"}
```

### 分阶段计时（首次实测）

| 阶段 | 墙钟 | 占比 |
|---|---|---|
| brief | 1.5s | 3% |
| derive | 0.6s | 1% |
| **scaffold** | **22.6s** | **43%** |
| fixtures --apply | 0.4s | 1% |
| **verify（静态）** | **18.7s** | **36%** |
| preview（到 URL 可用） | 8.2s | 16% |
| **合计** | **52.0s** | |

**机械管线 52 秒，10 分钟预算里还剩约 9 分钟。**
所以瓶颈不是管线，是往返：每一次 preflight 被拒 = 一个模型撰写回合。

### verify 判据（静态门）

20 个门：18 pass/skip、`routes` warn、`fixtures` **fail**。

- `routes` warn：`outbound-detail`、`exception-detail` 两个详情页
  「只有手敲 URL 能到」——payload 声明了视图却没有任何入口。
- `fixtures` fail：`Consignor.phone` 是 `phone` 类型，本地 provider 一律不填，
  而 `consignors` 视图把它放进了列 → 每行都是空列。

两个都是 **payload 撰写侧**的缺陷，不是平台缺陷。

---

## D1 — 缺陷：受众匹配器允许多词跨距匹配

`assets/manus-web-dev/scripts/resolve-industry-prompt.mjs` 的 `containsTerm()`
对拉丁多词术语逐词搜索，每个词只从上一个词的结尾继续找，**词间距离不限**：

```js
offset += match.index + match[0].length;   // 允许任意跨距
```

同文件的 `termOffsets()` 却要求相邻（`join('\\s+')`），
而 `containsPositiveTerm()` 在两者不一致时静默判为「已声明」：

```js
if (offsets.length === 0) return true;   // containsTerm 说有、termOffsets 说没有 → 算有
```

**真实 PRD 上的证据**（`mixed-furniture-catalogue.md`）：
`to`@209（"made-to-order"）+ `b`@1652 / `c`@1654（"price tier (A/B/C)"），
相距 1443 字符，同时让 `'to b'` 和 `'to c'` 命中 → `audience: 'hybrid'`。

最小复现：`promptDeclaresAudience("We need to deliver this. Grade B is fine.")` → `'tob'`。

**后果**：家具 PRD 落到 `tob/monday-vibe-contact-book`（5 实体、5% 覆盖），
而不是任何目录类 pack。

修法是让 `containsTerm` 用 `termOffsets` 已有的相邻模式。
**416 个 pack 的关键词爆炸半径尚未测量，未测量前不改。**

---

## D2 — 缺陷：preflight 每个错误码只报一条需求

`assets/manus-web-dev/scripts/manus-app-workflow.mjs` 的 `compactPreflightReport()`
按错误码 group，每组只留**一个** `example`：

```js
const entry = grouped.get(code) ?? { code, count: 0, requirementIds: [], example: ... };
```

`requirementIds` 最多收 2 个，而 `new-sKills/scripts/stages.mjs:86` 的
`requirementGapRecovery()` 只从 `example` 字符串里正则抽**一个** `prompt-xxxx`。

**证据**：盘上的 report `errors` 有 4 条 `REQUIREMENT_INTERACTION_GAP`
（`prompt-007e49e42933` / `prompt-0ab545106098` / `prompt-061bcdcb16ce` /
`prompt-2a49ba1da877`），返回的 `recovery.requirements` 长度为 **1**。

**后果**：N 次串行「改 → 重跑 scaffold」，每次 22.6s + 一个模型回合。
直接落在 10 分钟关键路径上。

---

## D3 — 发现：`actions: []` 单独造成整片 INTERACTION_GAP

`assets/manus-web-dev/scripts/selection-draft.mjs:314` 有一条无条件兜底：

```js
?? (actionIntent ? candidates.find(candidate => candidate.kind === 'action') : undefined);
```

只要合约里**存在任意一条 action**，`action-workflow` 类需求就一定拿得到
`action:*` 映射，`REQUIREMENT_INTERACTION_GAP` 就不可能触发。

**实验**：在 payload 里只加一条 action（`approve-exception`），其余不动。
→ 4 条 INTERACTION_GAP **全部同时消失**，scaffold 通过（E1）。

**因此 D2 对 INTERACTION_GAP 这一码是无害的**（一条改动关掉全部），
但对 DOMAIN_GAP / VIEW_GAP 仍然是真实的串行成本。

**更重要的推论**：`forge derive` 手里已经有 payload，也能算出合约。
「你一条 action 都没声明，所有 action-workflow 叶子都会挂」这句话，
本可以在 **derive 时**（0.6s）说出口，而不是在 scaffold 22.6s 之后
再花一个模型回合。同理 `Consignor.phone` 那条 fixtures 失败也可预测。
这是目前看到的最高杠杆优化点。

## V1 — 390 下导航占据 45% 首屏（已量测，判定为「按设计」，不改）

看 `shots-varC/390-ops-overview.png` 时，导航条目在底边被拦腰切断，第一反应是裁剪缺陷。**这个第一反应是错的**，记下纠错过程本身：

第一次探针用「元素中心点的 `elementFromPoint` 是不是它自己」判断可达性，得到 17 条里只有 4 条可达。这个数字是假的——滚动容器内被滚出可视区的元素本来就不在自己的中心点上。改用 `scrollIntoView` 后重测：最后一条 `inbound-detail` `nowHits: true`。导航完全可达。（同 memory `browser-script-selector-measures-wrong-element`。）

真正量到的是布局比例，机制精确：

| 量 | 值 |
|---|---|
| 视口 | 390×844 |
| `aside` 类 | `max-h-[45vh]` （md 以下） |
| 45% × 844 | 379.8 |
| 实测 `main` 顶边 | **380** |
| 导航滚动区 | `clientH 190 / scrollH 808`，`overflow-y:auto` |
| 首屏可见条目 | 17 条中 4 条 |
| 滚动条宽度 | 0（平台叠加式滚动条，无常驻提示） |

即：**手机首屏 45% 是导航，任何业务内容之前**。来源是 `no-code/dajgo-nocode/scripts/render-app.mjs:409` 的确定性模板，不是模型每次现写。

**不改的理由**（先读论证再动手）：`tests/nocode.test.mjs:1042` 已经把这个类钉死，并写明取舍——「小屏是有界滚动区，不是抽屉」，而抽屉被显式排除，因为第二个 `data-navigation-toggle` 会让浏览器 QA 点错（它点找到的第一个）。所以抽屉方向已被封死；剩下唯一的自由度是把 45vh 调小，而我没有任何证据说明哪个数更好——把 4 条可见换成 2.7 条可见，去换 130px 首屏，两边都还是「要滚动才看得全」。在没有实测依据时改这个数，正是 `nav-large-count-vs-width-not-fixed` 记下的那类猜数。

**留作条件性线索**：45vh 是与目的地数量无关的固定比例。若后续拿到「导航条目数 × 首屏内容量」的真实对比数据，这是一个有依据可改的点；现在不是。

## D5 — nocode 的 `derive-precheck` 在首次运行时结构性失效（已诊断，未改）

找 D3 的最高杠杆修法时，发现 `no-code/dajgo-nocode/scripts/derive-precheck.mjs` 已经存在，注释写的正是同一个目的（「在 derive 时回答那个否则要花整个 scaffold 轮次的问题」），并且直接调用它是**有效的**：

```
selection.json requirements: 34 条，kind 分布 {surface-capability:25, action-workflow:4, domain-rule:5}
payload actions 数: 0
precheck 结果: NOCODE_INTERACTION_GAP_LIKELY
```

那个 **4** 与我在 scaffold 实测到的 4 个 `REQUIREMENT_INTERACTION_GAP` 完全对上。

但它在我全部 benchmark 运行中**一次都没触发过**。原因是文件时序，不是逻辑：

| 文件 | 时间 |
|---|---|
| `brief.out` | 19:51:41 |
| `derive.out` | 19:51:42 |
| **`app/selection.json`** | **19:51:43** |
| `scaffold.out` | 19:51:44 |

`selection.json` 由 **scaffold** 写出（`new-sKills/scripts/stages.mjs:472`），而 precheck 在 **derive 之前**读 `<root>/selection.json`。`readJson` 读不到就返回 `null`，于是 `requirements=[]`，于是静默返回 `null`——一次首轮运行里，它要读的文件还不存在。

它只能在**二次 derive** 时触发（此时上一轮 scaffold 已留下 selection.json），而 `forge derive` 在 scaffold 之后需要 `--force`。也就是说：**它覆盖的是重跑，覆盖不了首轮，而首轮正是那个要付出往返代价的轮次。**

`forge/brief.json` 的顶层键是 `schemaVersion, authoringContract, domain, knowledge, componentMenu, budget`——没有 `requirements`。所以它那种「点名具体需求」的精度在首轮确实拿不到，不是接错了文件的问题。

未改动它：修法要么让 brief 提前写出需求清单（跨阶段改动），要么降精度，两者都超出当前证据能支持的范围。改为在 forge 侧补一条只依赖 payload 的粗规则（见 E4），并在代码注释里写明二者分工。

## E4 — derive 时 payload lint：四类可预测拒绝（已实现 + 回归测试）

`new-sKills/scripts/derive-domain.mjs` 新增 `predictableRefusals()`，输出 `WARNING_PREDICTABLE_REFUSALS`（在 `authored` 键下）。四条规则，每条都指名它预测的**下游那一行代码**，不是「好域长什么样」的启发式：

| 规则 | 预测的下游代码 | 实测后果 |
|---|---|---|
| `no-actions` (block) | `selection-draft.mjs` 无条件兜底 | scaffold 4×`REQUIREMENT_INTERACTION_GAP` |
| `entity-seeds-nothing` (block) | `demo-fixtures.ts:255` | 整实体 0 条种子数据 |
| `column-always-blank` (degrade) | `demo-fixtures.ts:262` | fixtures 关卡失败 |
| `single-entity-dashboard` (degrade) | 单面板渲染 | 1440 首屏填充 5.0% |
| `detail-view-nothing-opens` (degrade) | `route-reachability.mjs:142` | routes 告警 |

可判定性的依据是 `domain-plan.mjs:94-96`：`sourceType` 就是 payload 的 `type` 原样，`nullable` 就是 `field.required !== true`。所以两条 fixtures 规则不是在猜映射，是在读映射。

**回溯验证——三个 payload、六项预测，全部与实测对上（触发侧与不触发侧都对）：**

```
原始 payload   -> blocks=[no-actions] degrades=[single-entity-dashboard:ops-overview,
                  detail-view-nothing-opens ×3, column-always-blank:consignors.phone]
   实测：scaffold 4×INTERACTION_GAP + fixtures 失败 + foldFill 0.05 + routes 告警 ✓
payload-A      -> blocks=[] degrades=[single-entity-dashboard:ops-overview,
                  detail-view-nothing-opens:inbound-detail]
   实测：verify ok（无 block 误报）+ foldFill 0.05 + 残留 1 条 routes 告警 ✓
payload-C      -> blocks=[] degrades=[detail-view-nothing-opens:inbound-detail]
   实测：verify ok + foldFill 0.167（dashboard 规则如期消失）✓
```

**一处修正**：我先前把 fixtures 失败记成「敏感字段被逐条清空导致列为空」。读代码后是**两条不同规则**：`:262` 逐字段清空（列空、行在），`:255` 整实体不种数据（表空）。实测那次 `Consignor.phone` 是 `required: false`，走的是前者。两条严重程度不同，lint 分开报，且互斥——把「表是空的」说成「删掉这一列」会把人指向错的地方。

全部告警不拒绝。四条各自都有合法场景（只读产品无 action、通讯录以 phone 列为主、单实体 Dashboard、由本 payload 未建模的链接打开的 Detail），代价是一行文字，而拒绝的代价是作者表达不出自己的域。

**测试**：`new-sKills/tests/derive-predictable-refusals.test.mjs`，7 例。最后一例是关键——它对着**真实文件**断言这四条规则所依赖的前提（`demo-fixtures.ts` 的两个谓词、`domain-plan.mjs` 的两行映射、`route-reachability.mjs` 的告警文本、`selection-draft.mjs` 的兜底）。前提一旦变了，测试报错并指出是哪条前提死了。一个还在预测已无人执行的规则的 lint，比没有 lint 更糟：它在拿读者的注意力换一个不存在的问题。

三套测试全绿：new-sKills 365 / 根 914 / nocode 107。

---

## E5 — 样本外预测检验：lint 说对了结果，说错了原因

E4 的六项预测全部命中，但那三个 payload 都是同一个 tob 冷链域的变体——规则是从它身上长出来的，再拿它验证只能证明没写错，证明不了能外推。所以换一个完全没参与设计的域做样本外检验：ToC 咖啡品牌，9 实体 / 15 视图 / 13 导航 / 9 动作 / 7 工作流，`audience: 'toc'`，`locale: 'zh-CN'`。payload 按 PRD 自然撰写，没有为了迎合 lint 而回避任何字段——`Order.phone` 就是 `{type:'phone', required:true}`。

**预测在 scaffold 之前落盘**（`/tmp/toc-predict/PREDICTIONS.txt`），然后跑完整管线：

```
{"label":"toc-oos","status":"ok","totalMs":32985,"totalS":33,
 "stages":["brief=0.8s","derive=0.9s","scaffold=16.5s","fixtures=0.3s","verify=11.3s","preview=3.1s"],
 "pack":["toc/toc-storefront"],"verify":"ok"}
```

33s，端到端绿。预测 vs 实测：

| 预测 | 实测 | |
|---|---|---|
| `entity-seeds-nothing` Order（因必填 phone） | `Order:empty-state` | 结果对，**原因错** |
| — | `StoreVisit:empty-state` | **漏报** |
| `detail-view-nothing-opens` bean-detail / story-detail | routes 告警 | ✓ |

### 归因：清空发生在我以为的那行代码之前

`fixture-plan.json` 自己写了理由：「the local provider does not seed this entity — it holds submitted personal or transactional records」。这句话不在 `demo-fixtures.ts` 里，在 `assets/manus-web-dev/scripts/generation-governance.mjs:245`。真正决定种子模式的是 `fixtureModeConstraint()`，`forge scaffold` 调它写 `fixture-plan.json`；`demo-fixtures.ts` 的必填敏感字段检查在 toC 路径上**根本走不到**。

拿真实定义逐实体跑真函数（不是读代码推断）：

```
Order       | mode=empty-state | primary=orderNo:text | blockedPrimary=false | providerBlocks=true
StoreVisit  | mode=empty-state | primary=code:text    | blockedPrimary=false | providerBlocks=true
其余 7 个    | mode=initial-data
```

`blockedPrimary=false`——**phone 字段从头到尾没被读过**。命中的是 `TRANSACTIONAL_ENTITY` 正则匹配 `name + label`：`Order 订单` 命中 `Order`，`StoreVisit 到店预约` 命中 `预约`。我的规则说对了「Order 会是空的」，给的理由却是一个从未参与决策的字段；照着它去改，把 phone 设成可选，Order 依然空。

这正是 `assert-the-mechanism-not-its-output` 描述的那类失败：检查在失败情形下仍然为真。

### 附带发现：`defaultRole` 是一个没人说出口的开关

`providerBlocksDemoFixtures` 第一个判断是「默认角色能不能读到它」。本 payload 未声明 `defaultRole`，derive 取 `Object.keys(roles)[0]` = `admin`（`access:'*'`），于是 9 个实体全部算「公开可读」，只有正则那条能触发。A/B（同一定义，只改 `defaultRole`）：

```
defaultRole=admin(现状)   空状态:Order, StoreVisit
defaultRole=visitor       空状态:RoastBatch, Order, Member, MemberSubscription, StoreVisit
```

只是把 `visitor` 写在角色列表第一位——对一个品牌站是完全自然的写法——三个面从「有数据」变成「空的」。payload 里没有任何一处说出了这件事。

### 修法：调用真规则，而不是复述它

第五条规则 `toc-entity-seeds-empty`（`providerSeedRefusals`）直接 import `fixtureModeConstraint` 跑一遍。它不是第五个启发式，它就是 scaffold 将要给出的答案，提前 16s 拿到。

两种成因需要两种回答，用**反事实**而非复制正则来区分：把默认角色提权为 `access:'*'` 再问一次同一个谓词。翻转的是授权成因（可修），不翻转的是名称成因（改权限没用）。把 `TRANSACTIONAL_ENTITY` / `STRICTLY_PRIVATE_ENTITY` 抄进 derive 也能得到同样答案，然后在上游第一次改动时开始漂移——`entity-scoping-bug-duplicated-3-files` 就是这么来的。

同时给 `entity-seeds-nothing` 加互斥：planner 已经拒绝的实体，字段级规则不得重复认领。

**验证（真实 payload 跑 derive，非单测）：**

```
修复前:[BLOCK] entity-seeds-nothing Order phone   ← 归因错
       (StoreVisit 无)                            ← 漏报
修复后:[DEGRADE] toc-entity-seeds-empty Order      cause=name
       [DEGRADE] toc-entity-seeds-empty StoreVisit cause=name
```

与实测 `applied` 完全一致（两个 empty-state，其余七个 initial-data），phone 的错误归因消失。把 `visitor` 挪到首位重跑，得到 5 个、3 个 `authorization` + 2 个 `name`，与离线 A/B 逐项对上。

**测试**：4 例新增（共 11）。含 toB 不受影响、互斥、以及对 `generation-governance.mjs` 函数签名与 `fixtures.mjs` 仍在调用它的前提断言。**变异检验**——三处分别打断（去掉反事实提权 / 去掉互斥 / 规则整体哑火），测试各自变红 1/1/2 例，还原后全绿。绿灯本身不是证据，能变红才是。

三套测试全绿：new-sKills 369 / 根 914 / nocode 107。

**仍未做**：浏览器 QA 一次都还没跑过；硬性通过标准（时间+构建+业务行为+视觉证据）尚未定义；第三个 PRD（混合目录/工作流）未撰写。

---

## E6 — 把浏览器验证从「每个 app」前移到「每次模板变更」（2026-08-28）

起点是一个问题：nocode 不跑浏览器 QA 会不会有问题、能不能把问题收敛进技能。

### 一、静态全绿 ≠ 浏览器绿，本仓库自己的泳道就是反例

`toc-coffee-brand`，同一个 app：

```
bench.json           verify: ok，20 道静态门 16 pass / 2 warn / 0 fail
browser-observation  status: failed，14 条 routeStateFailures + 1 条 formProjectionFailure
```

所以答案的前半是明确的：**不跑浏览器确实会漏，而且漏的不是边角**。

### 二、但那 15 条一条都不是渲染器缺陷 —— 是三条规则当面顶牛

15 条全部落在 `my-orders` / `order-processing` / `visit-processing`，全部形如
`did not render/bind declared field X`。追到底：

```
fixtureModeConstraint(Order) -> initial-data
    「一个不是公开角色的角色读它并被授予了它的状态迁移：它渲染的看板或队列
      开局没有任何行，任何已声明的迁移都无法被走一遍」
demo-fixtures.ts             -> 名字里有「订单」+ audience=toc，整个实体丢掉
fixtureProblems              -> modeRequired 是 initial-data，于是也不许标 empty-state
```

三条规则，没有任何一种 mode 能同时满足。第一次尝试的修法（在 `nocode fixtures`
里把这些实体改成 `empty-state`）被 forge 当场拒绝，A/B 的 fixed 臂整个 fixtures
阶段挂掉 —— 这个失败本身是有用的，它证明方向错了。

**根因**：计划侧 `providerBlocksDemoFixtures` 里有一条 `operatorManaged` 豁免，注释
写得很清楚（后台工作队列不是访客的私人档案，隐私由字段级剥离保证），**那条豁免
从来没有到达运行时那一份**。补上它（`demo-fixtures.ts` 的 `isOperatorManagedEntity`，
与计划侧逐条对齐：非公开角色读它 / 被授予 transitions 或 actions / 实体确实有状态机，
且「一个人自己的档案」仍然压过它）。

### 三、A/B（两臂只差这一处，完整管线 + 真浏览器）

| | 计划 | 浏览器 |
|---|---|---|
| base | 9 个实体全 `initial-data` | **failed，15 条发现** |
| fixed | 同上，一字不差 | **failed，1 条发现** |

计划两边完全相同，只有播种器的判据不同 —— **15 → 1**。剩下的 1 条是真的渲染器缺陷：
`visit-processing`（Calendar）首屏只有月份网格，没有任何业务面。留给基线，未修。

### 四、收敛进技能的两件东西

1. **`nocode verify` 新增 `seeding` 静态门**（`scripts/lib/seed-agreement.mjs`）。
   它导入**应用自己那份** `demo-fixtures.ts` 跑真的 `buildDemoFixtures`，毫秒级回答
   「计划声明了记录、运行时会不会播种」。抄一份判据进来今天也能变绿，然后在上游第一次
   改动时开始漂移 —— 而这个缺陷本身就是两份判据漂移的产物。
   缺证据一律判 fail 并说明原因，不判 pass。10 例测试，含 audience 翻转的变异检验。

2. **`bench/renderer-gate.mjs`**：指纹渲染器面（36 个文件），一致就秒回；变了才跑三条
   泳道 + `verify --browser`，并且报**相对基线新引入了什么**。已知欠账进基线，
   而不是每轮重列一遍 —— 一道每次都报同样七条的门，第二次就没人读了。
   9 例测试，含归一化的校准语料与「不认识的桶必须点名」。

### 五、结论

浏览器验证可以前移，成本从 O(应用数) 变成 O(模板改动数)，**但前提是真的有人跑那一次**。
`nocode corpus` 是静态的，`bench/run.mjs --browser` 一直存在却不是任何东西的门 ——
缺的从来不是能力，是接线。

仍然只能靠每 app 浏览器兜底的残余风险（合同/数据决定，渲染器无关）：默认角色的导航
可达性、实体空种子的归因、视图类型单调、fixture 值的业务合理性、手写页面。

---

## 8-PRD 验收门：三个采集缺口与一个被否掉的扫描器（2026-08-30）

`bench/suite.mjs`。语料是 `/tmp/nocode-prd8` 的 8 次真实 PRD 生成：墙钟 41–76 分钟，
合计 **429.5 分钟 / $161.77 / 1,144 轮**，管线命令只占其中 **13.6%–25.4%**。

### 一、被度量的东西自己不落盘

`judge` 一直写 `.manus/visual-judge.json`；`verify` 和 `smoke` 什么都不写。8/8 个 app
带 judge 报告，**0/8** 带 verify 或 smoke 报告。25 道静态门和 5 条被按过的流程，唯一的
留存是 6–14 MB 转录里的一行 stdout，以及事后模型给自己写的中文小结 —— 而
ANTI_OVERFIT 恰好禁止拿那份小结计分。已修：`scripts/lib/run-report.mjs`，
`verify` / `smoke` / `scaffold` 各写一份 `.manus/<command>-report.json`，
verdict 原样存放，信封另记 `recordedAt` / `generatedBy` / `checkedBy`。

### 二、两个臂在自己的产物里长得一模一样

源码检出的 `installedSkillIdentity` 只在**安装包**里有 `build`。8/8 个 app 的
`.manus/skill-build.json` 都是 `{"version":"1.64.0","build":null,"source":"source-checkout"}` ——
基线 worktree 和候选 worktree 生成的 app 无法区分，而这正是 A/B 唯一要回答的问题。
已修：源码检出按 `commit`（脏树再加内容摘要）取 build id，并把 `dirty` 一起记进 app。
`--expect-build` 因此可以拒绝给不是本臂生成的 app 计分。

### 三、`verify` 会静默重放缓存

真机复验：同一个 app 第二次 `verify` 返回 `status:"ok"`，`results` 里**只有 6 条**，1.3 秒
跑完；另外 20 条从 `gate-baseline.json` 里带出来。只数 `results` 会看成掉了 20 道门，
只信 `ok` 会看成满分通过，两者都不是发生过的事。采集器改为合并「本轮重算」与
「基线带出」，并把 `replayed` 说出来；当 `generatedBy ≠ checkedBy` 时判 blocked ——
带出来的门是**另一个 build** 的答案。

### 四、被否掉的：Skill 源码里的 PRD 字面量扫描器

从 8 份合同取实体名/标签/应用名，取「只在一个 PRD 出现且长度 ≥4」的 118 个词，
扫 158 个源文件：**26 命中；剥掉注释后 16 命中；16 条全是误报** —— `Account`、
`Customer`、`Product`、`Role`、`Receipt`、`Testimonial` 这类领域建模技能本就该带的通用
词汇，外加一条落在字符串里的散文示例。精度 0/16，不发布。记在这里免得再推一遍。

留下的过拟合信号是**跨泳道的**：豁免门集合是 Skill 的属性不是请求的属性，8/8 完全相同
（`authorship` / `photographs` / `projection`），所以多豁免了一道门的那次运行是放宽门禁，
只有把同一套里的运行摆在一起才看得出来。`applyWaiverDivergence` 按语料自己的众数判，
不带任何门名清单。

### 五、时钟

三个时钟必须一起报：`started/finished-at`、`/usr/bin/time` 的 Elapsed、转录 `result` 的
`duration_ms`。8 次运行三者一致在 **0.1%** 以内，所以运行台架可信；但 flow log 自己的
`totalMs` 只跨「第一条命令到最后一条命令」，把首命令之前和末命令之后的模型时间全丢了 ——
实测 **193–487 秒/次，占墙钟 6.7%–15.5%**。用量只能读转录里那一行 `result`：
`--include-partial-messages` 让每个流式分片都带一份 `usage`，逐行相加会按分片数倍增
（实测一次运行 1,701 条 `stream_event` 对 54 条 assistant 消息）。
