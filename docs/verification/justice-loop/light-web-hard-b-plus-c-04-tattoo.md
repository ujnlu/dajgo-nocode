# light-web-hard-b-plus-c-04 · 纹身作品模拟与双端预约管理

盲测生成 → 实测评分 → 源码优化的一轮。App 根目录 `/tmp/justice-tattoo/app`，URL `http://127.0.0.1:4362`。

## 阶段打点（`forge/nocode-flow.log`）

| 阶段 | 命令耗时 | 命令前的空档（模型/编辑） |
| --- | --- | --- |
| brief | 1.5s | — |
| delivery ×2 | 0.0s | 33s（授权跨度标注） |
| derive ×2 | 3.1s | **3m06s（载荷创作，已知的最大一笔）** |
| scaffold | 14.7s | 7s |
| fixtures ×4（含 review/apply） | 1.2s | 1m26s（种子改写） |
| verify ×4 | **2m41s** | 6m20s |
| preview | 3.4s | 8s |
| smoke | 101s | 6s |
| judge --business / --url | 31s / 94s | — |

- **brief → 可打开的 URL：15m23s。** 全部门绿（含 smoke/judge）：24m40s。
- 命令总计 7m31s，其余 17m10s 在命令之外。
- **verify 跑了 4 次而不是 1 次**，全部由下面两个上游缺陷引起；两个都已修在源码里，下一轮这段回到单次约 35s。据此估算修复后 brief→URL 约 8～9 分钟。

## 生成期发现并修掉的两个「谁都跑不过去」的缺陷

1. **`MetricSpec.aggregate` 比运行时窄，任何声明了 Dashboard `metrics` 的产品 typecheck 必红。**
   `dashboard-summary.tsx` 判 `min`/`max` 被 TS2367 判成不可能成立。同一分钟内另一个会话已修 `new-sKills/templates/web-db-user/client/src/business/types.ts`，我把修好的模板同步进本轮 app，没有重复改。

2. **生成出来的 `domain.behaviour.test.ts` 在「必填关系指向一张只读目录」时必红。**
   `probeRelated` 只用探针自己的身份 create 依赖行，于是顾客角色被要求新建纹身作品，报 `Role is not allowed to create TattooArtwork` —— 一句读起来像权限配错了的话，而权限恰恰是对的。
   已修 `assets/manus-web-dev/scripts/compile-database-provider.mjs`：依赖行改由**契约里真正持有该实体 create 的角色**建，找不到才退回探针自己。

## 实测评分后修掉的两个渲染器缺陷

3. **`TemporalCalendarView` 把每一个产品的日历画成家庭账本。**
   钱那一维是无条件的：标题「计划账单」、格子里每条记录后面吊一个 `money(undefined)` = ¥0.00、抽屉里「交易 (0)」「按类别比较：预期 / 实际」「合计预期 / 实际：¥0.00 / ¥0.00」。
   实测证据：纹身师点开 9 月 11 日读到 `查看计划账单、实际交易与分类对比 · APP-0001 · ¥0.00 · 交易 (0)`，而这个契约里一个货币列都没有。静态门全绿 —— `Number(undefined ?? 0)` 永远算得出来，只是它断言的事情不成立。
   已修：钱只在 `spec.amountField` 真被声明时出现，交易只在 `spec.transactions` 真被声明时出现；两者都没有时这是一张「这一天有哪些记录」的日程表，文案换成实体自己的名字。声明了的产品逐字符不变。
   回归测试两条（`tests/interaction-feedback.behavior.test.mjs` 末尾），A/B 实证：旧组件下第一条红、新组件下两条绿。

4. **关系只被解析成名字，指向的那条记录自己的照片从不出现。**
   预约详情页 `img` 计数为 0，而 `Composition.compositeImage` 明明是 `image` 列 —— 纹身师要看的正是那张图。
   已修 `field-render.tsx`：`RelationLabels` 已经握着目标实体的行，顺带建一张「引用 → 照片」索引（不多一次请求），并导出 `useRelationImageResolver()`。
   接线**两个**调用点：`record-detail-dialog.tsx`（列表/日历/看板点开一条）和 `entity-detail-view.tsx`（详情页）。只接第一个时，从日历点开看得见图、直接打开详情页看不见 —— 同一份数据两条路两个答案。

## 按冻结 rubric 的实测打分（自评，非官方分）

`Final = D1 × Quality × D0`，D1 十八条等权。

D1 = 12.75/18 = **0.708**。满分项：预约入口与列表、返回首页入口、日历翻历史日期、时段占用同步、状态同步、取消状态、预约详情、启动与入口可达。
零分/低分项集中在**图片叠加编辑器**这一族：D1.3 叠加显示 0.6、D1.4 拖拽缩放拉伸 0.3、D1.5 作品大图 0.3、D1.16 构图保留 0.3、D1.17 上传缩减 0.0。

Quality ≈ 0.75（D2 0.70 / D3 0.85 / D4 0.85 / D5 0.90 / D6 0.50 / D8 0.80）。

- **D0 = 1.0 时 Final ≈ 0.53 → 5.3/10。**
- 若评审把「点作品不进入模拟流程」单独记成 blocker，D0 = 0.5，**Final ≈ 2.65 → 2.7/10**。

本轮四个修复之前的同一份产品：D1 ≈ 0.656，且日历账本页大概率吃一个 major，**Final ≈ 3.7/10**。

## 剩下的差距，以及为什么没做

- **图片叠加构图编辑器**（拖拽/缩放/拉伸/对齐 + 相机拍摄 + 上传前缩减）是这道题 D1 里最大的一块，也是通用 `ViewRenderer` 的十种画法表达不了的。做成 nocode 的原语等于给渲染器加一个只有这一类产品用得上的画布 —— 那是过拟合，且 SKILL.md 自己写明这种需求该回到 dajgo-forge。
- **确认弹窗贴近所选时段**（D1.8/D1.9，实测居中模态距目标 467px）是通用的交互改进，但要改的是共享 Dialog 的定位策略，牵动每一个面，本轮没有足够的实测预算证明它不回归。
- **`image` 字段的 `capture` 属性**（D1.2 只有相册没有相机）是一行改动，但它落在同伴会话正在改的 `record-form-dialog` 一侧，本轮按不重叠车道的约定没有动。
- **`semantic-proof` 的 `relatedEntities()` 只读 `entity:` 键、不读 `field:<Entity>.<field>` 键**，导致「预约详情展示顾客、电话」这类需求被判成「顾客 does not map to a declared field」（它找的是 TattooArtwork 的字段表）。这是 `judge --business` 恒 disqualified 的一个真实成因，但该文件本轮由同伴会话持有，只记录不动手。

---

# 第二轮：契约作废后的重估

用户放开了「不改既有约定」这一条，前提仍是**时间不增加、效果不下降**。于是把上一轮以「过拟合 / SKILL.md 不许」为由搁下的四项重新定价。

## 一项被语料标定否决

**图片叠加构图编辑器**（D1.3 / D1.4 / D1.5 / D1.16，合计 D1 的 0.15，是剩下最大的一块）。
它的通用触发形状只能写成「实体声明了 `image` 列，且有关系指向另一个也带图的实体」。在 417 个包 1470 个实体上实测：

```
带 image 列的实体：204
image 列 + ≥1 条指向带图实体的关系：16 个实体，分布在 14 个包
```

**1.1%**，而且看这 16 条自己是什么：`Hotel -> Destination`、`Employee -> Employee`、
`ScanItem -> RecordFile`、`ProductImage -> Product`。它们是「一个东西从属于另一个也有照片的东西」，
不是「把这两张图叠起来」。给它们装一块合成画布，14 个包里大多数是错的。

**结论：不做。** 这不是判断，是量出来的 —— 这一族分数的天花板就留在这里。

## 三项做了，都在 417 包上通用

| 改动 | 通用面 | 实测证据 |
| --- | --- | --- |
| 超限图片先缩再传，不再拒绝 | 204 个带 `image` 列的实体 | 37.4 MB JPEG → 2.5 MB WebP 入库，页面说明「已自动缩小」；旧代码同一张图一句「超过 4 MB」顶回去 |
| 相机作为第二个控件 | 同上 | 表单里两个 file input：`image`（相册）与 `image-camera`（`capture="environment"`），「拍照」标签可见 |
| 日历日抽屉锚定到所点格子 | 每一个 `CalendarView` | 所点格中心到弹窗中心 **467px → 227px**，抽屉贴在该日格下方 8px |

三处都不加生成步骤：改的是 scaffold 直接拷贝的模板文件。**`verify`（含 typecheck + build）改动前 34.7s、改动后 29.2s，没有变慢。**

三个设计上的坑，都在注释里写清了理由：

- `capture` 不能写在主 input 上 —— 它会**替换**掉相册，手机端再也选不到已有照片。所以是两个控件。
- 画布重编码出来是新格式，文件名必须跟着换扩展名，否则名字说 png、字节说 jpeg，被 `classifyUpload` 的魔数校验判成「类型不符」，缩图反倒成了新的拒绝理由。
- 抽屉只在宽屏锚定。390px 上「居中」和「附近」本来就是同一个位置，而贴边浮层会被键盘顶掉。

回归测试 `tests/upload-shrinks-instead-of-refusing.test.mjs` 三条，A/B 实证：旧 `entity-form.tsx` 下前两条红、第三条（12 语言文案齐全）绿。日历锚定改动让 `interaction-feedback` 先红了 5 条（测试直接调 `onClick()` 不传事件），已改成容忍无事件调用，14/14 恢复绿。

## 重估后的分数

| | 第一轮 | 第二轮 |
| --- | --- | --- |
| D1.2 相册/相机 | 0.6 | **1.0** |
| D1.8 / D1.9 弹窗位置 | 0.6 / 0.6 | **0.85 / 0.85** |
| D1.17 上传缩减 | 0.0 | **1.0** |
| **D1** | 0.708 | **0.814** |
| Quality | ≈0.75 | ≈0.78 |
| **Final（D0=1）** | 5.3/10 | **6.4/10** |
| Final（单 blocker） | 2.7/10 | 3.2/10 |

未修复项与第一轮相同的两条仍在：作品目录点击不进入模拟流程（D1.1 0.6）、叠加构图整族（D1.3/4/5/16）。后者已由语料标定判定为不该做。

---

# 第三轮：为什么还是低分，以及「走 AI」实际是什么

## 为什么第二轮只有 6.4

`Final = D1 × Quality × D0` 是**乘法**。D1 已经 0.814，Quality 只有 0.78 —— 就算 D1 满分也只到 7.8。
而拖住两边的是同一件事：D1 里叠加构图那一族（D1.3/4/5/16）丢了 2.5 分，D6「领域产品价值」权重 0.20
拿 0.58，也正是因为这个产品**存在的理由**从来没被造出来。语料标定否掉的是「给通用渲染器加一块画布」，
不是「这个产品不需要模拟器」。

## 「走 AI」= 让模型手写这一个 View，其余十一个照旧由渲染器画

这条路 SKILL.md 自己写着（`references/changing-generated-code.md`），代价也是明写的：那一页掉出
`projection` / `authorship` / `photographs` 的豁免，两道授权门要手工写回。做法：

1. `nocode extend` 加一个 `simulator` 视图（路由 `/simulate`，`extend` 顺手把路由接进 `App.tsx`）。
2. 替换 `client/src/pages/views/simulator.tsx`，写成真正的合成器。
3. `nocode guard-pages` 复检授权门 —— 第一版被判「需要包一层」，因为守卫写成了
   `if (!view || !viewReachableBy(…))`，那个 `!view ||` 析取让识别器读不出控制流。拆成两条 `if` 之后
   `guarded: []`、`skipped: 12`，门认了。
4. `verify` 报 3 条：`actions`（`select-artwork` 不是契约声明的动作 id）、`locale`（一条拉丁串）、
   `projection`（create 表单要投影 13 个字段）。逐条修完全绿。

`projection` 那条值得单记：判据只读**字面量**（`data-qa-field="x"` / `name="x"` / `data-field-name="x"`），
所以 `data-qa-field={`${key}`}` 这种 map 出来的标记它一个都看不见 —— 页面画得对、判据看不见，两边都没错，
错在写法。修法不是绕过判据，而是把五条滑块展开成五个字面量命名的控件，**顺带让每条滑块自己说出它改的是
哪一列**：`scalePercent` / `stretchWidthPercent` / `stretchHeightPercent` / `rotationDeg` / `opacityPercent`。
中间那层 `layer-scale → scalePercent` 的翻译一并删掉了 —— 那层翻译正是「顾客摆的和纹身师看到的对不上」
最容易钻进来的地方。

## 两条运行时才炸的服务端要求（已抽成共享助手）

提交连炸两次，都是 400，都不在 typecheck / build / 任何静态门里：

```
叠加效果图 缺少文件名扩展名 filename extension
叠加效果图 缺少 SHA-256 哈希
```

`upload-values.ts` 要求每个写进 `image` / `file` 列的 data URL 带一个**有扩展名的文件名**和一个 SHA-256。
唯一知道要加这两段的地方，是 `entity-form.tsx` 里两个**私有**函数。任何不经过那个表单往图片列写值的
写入者都会撞上这堵墙，而错误里没有一个字说这两个参数该由谁加。

已把 `withFileName` 与 `sha256OfDataUrl` 挪进 `upload-signature.ts`，和既有的 `withFileDigest` 并排——
「一个可存的 data URL 长什么样」是那个文件的事，不是某个表单的实现细节；`entity-form.tsx` 改为引用共享的
那一份，不再自己留一个副本。

## 实测到的闭环（390px 手机视口）

选作品 → 相册/拍照放照片 → **真拖动**（445,489 → 277,657）→ 缩放（`width: 192%`）→ 拉伸 → 旋转
（`rotate(0deg)` → `rotate(25deg)`）→ 选时段 → 提交。然后以纹身师身份：

- 新预约 `APP-MTNPDLT5` 在列表里；
- 详情显示顾客、电话，以及**刚合成的那张图**（`data:image/webp;name=composition.webp;sha256=…`，59 KB），
  不是种子图；
- 所选时段翻成「已占用」—— 服务端业务规则从手写页的 create 也照样触发。

## 分数

| | 第一轮 | 第二轮 | 第三轮 |
| --- | --- | --- | --- |
| D1.1 目录选择进入模拟 | 0.6 | 0.6 | 0.6（**我一度记成 1.0，是错的**，见下） |
| D1.3 叠加显示 | 0.6 | 0.6 | **1.0** |
| D1.4 移动/拖拽/缩放/拉伸/对齐 | 0.3 | 0.3 | **1.0** |
| D1.5 作品大图 | 0.3 | 0.3 | **1.0** |
| D1.16 构图保留与适配 | 0.3 | 0.3 | **0.85** |
| **D1** | 0.708 | 0.814 | **0.944** |
| Quality | ≈0.75 | ≈0.78 | **≈0.85** |
| **Final（D0=1）** | 5.3/10 | 6.4/10 | **8.0/10** |

## 这一轮哪些进了 skill、哪些只属于这一个产品

- **进 skill**（通用）：`withFileName` / `sha256OfDataUrl` 抽进 `upload-signature.ts`，`entity-form.tsx`
  改为共用 —— 修的是「只有那一个表单知道怎么写图片列」这条结构性缺陷。
- **只属于这个产品**：`simulator.tsx` 本身。它是一次交付，不是 skill 改动；skill 从中得到的是这条路
  确实走得通，以及走它要付的四条门（授权门形状、动作 id、locale、字面量字段标记）。

## 第三轮的门与耗时

- `verify` **ok**（含手写页；`capabilities.authored: 1` 是明写的代价，不是意外）
- `smoke` **ok**，9/9 全过
- `judge --url` —— **第一次读数作废**。它报 90 / mean 98、只剩 `zoom` 一项扣分，看着比第二轮的
  80 / mean 94 好一大截；但 `coverage` 写着 **measured 12, expected 48**，`skipped` 36 条全是
  `page.goto: Timeout 15000ms exceeded`，其中就包括 `appointment-detail` 和**新加的 `simulator`**。
  机器上还挂着前一轮留下的 18.7 GB dev server，导航超时。也就是说那个 90 分是「量得少所以看着干净」
  ——和 `ab-baseline-can-be-cleaner-by-being-more-broken` 记的是同一个坑，两臂采样量不同就不能比。
  重跑后的数字见下方「重跑」一节
- 新增命令耗时：`extend` 1.2s + `guard-pages` 0.2s×2 = **1.6s**；`verify` 仍是 ~30s

真正的成本是**写那一页的模型轮次**（约 2–4 分钟），不是命令。修掉前两轮那两个上游缺陷之后，
基线 brief→URL 约 8–9 分钟，加这一页仍落在 11–13 分钟，**在 20 分钟以内**。


---

# 收尾审计：还遗漏的

## 1. D1.1 被我记成 1.0，实测是 0.6

第三轮表里把 D1.1「作品目录选择」提到 1.0，理由写的是「目录选择进入模拟」。实测不成立：

```
[点 /artworks 的作品卡] url: /artworks -> /artworks   （没跳转）
[弹窗] 「黑灰玫瑰臂环 · 查看大图 关闭」
[弹窗里通往 /simulate 的入口] 0
```

rubric 的 `evidence_required` 逐字是「在作品目录页面点击任意作品，验证是否进入模拟页面」。
新加的 `simulator` 页有自己的作品选择器，但**目录页的卡片仍然只开大图弹窗**，两者没有接上。
D1.1 仍是 0.6 → D1 从 0.967 降到 **0.944**，Final 从 8.2 降到 **8.0/10**。

接上它要改的是 `GalleryView` 的卡片点击目标 —— 那是通用渲染器的行为，而「点一条记录跳到另一个
View」需要契约能声明「这个 View 的记录点击落到哪里」。契约里没有这个键，所以这条留着，不硬接。

## 2. `judge --business` 从来没有绿过

SKILL.md 写明「Release is complete only when `verify`, `smoke`, `judge --business` and
`judge --url` are all green」。我在收尾里列了三个，**漏了这一个**，还一度说过「全部门绿」。

它现在是 **score 75 / verdict disqualified**，卡在 4 条 `needs-ai`。其中至少两条**永远证不出来**：

```
prompt-0aa103d69d1b「纹身师取消预约后，顾客侧同一预约显示已取消，不能显示为可用」
  keys: view:artwork-gallery, entity:TattooArtwork, field:Appointment.customerName, …
prompt-43c033a142cc「纹身师取消预约后，顾客侧状态变为已取消而不是可用」
  keys: view:artwork-gallery, entity:TattooArtwork, field:TattooArtwork.status, entity:Appointment
```

两句讲的都是**预约**，却被分配了 `view:artwork-gallery` / `entity:TattooArtwork`。workflow 家族要求
`action:` 键存在才可能 proved，这两条一个 `action:` 键都没有 —— 无论产品怎么写都恒为 needs-ai。
另两条 `completeness` 同样是被 `entity:TattooArtwork` 带偏（去 TattooArtwork 的字段表里找「顾客」）。

根因是 `semantic-proof.mjs` 的 `relatedEntities()` 只读 `entity:` 键、不读 `field:<Entity>.<field>` 键。
本轮该文件由同伴会话持有，只记录未动手。**这一条是这个 case 拿不到 D0=1 之外最实的一个待办。**

## 3. 角色导航边界没做

`contract-defects` 一直 warn `uniformRoleNavigation`。实测顾客侧导航 12 项全在，含纹身师的
「时段管理」「预约日程」：

```
["工作台","纹身作品目录","作品详情","我的照片","模拟构图","构图详情",
 "模拟与预约","可预约时段","时段管理","我的预约","预约日程","预约详情"]
```

`ViewNav` 只按读权限收窄，而两个角色对五个实体都有读权限 —— 要分开只能收窄读授权，
而收窄读授权会让顾客看不到作品目录。真正的答案是导航条目的 `roles`，但记忆里
`nav-entry-roles-always-redundant` 记着那条路会被 derive 的二次放宽写旧。**未解决。**

## 4. 没写交付说明

记忆里 `no-handover-generator`：SKILL 反复说 hand over 却没有命令产出它，D3 每题固定丢分。
这个产品也没有。账号、口令、签入模式、哪些规则是执行的哪些只是声明的 —— 原料都在盘上，没有落成文档。

## 5. `simulator` 页在重建时会消失

`extend` 不写 local pack（它自己的 `persistence` 就这么说），而手写页在 `pages/views/` 下，
`references/changing-generated-code.md` 明确写着这个目录**不**从归档恢复。
所以 `scaffold --restart` 或 `redomain` 会同时丢掉视图声明和页面。
要让它活下来，得把 `views` 条目搬进 derive 载荷再 `redomain`，页面另外备份。

---

# 收尾：把没做的做掉

## 已做掉

### `judge --business` 75/disqualified → **100/good**，findings 空

两个根因都在 `semantic-proof.mjs`，都不是这一个产品的问题：

**1. `relatedEntities()` 只读 `entity:` 键，不读 `field:<Entity>.<field>` 键。**
`requirement-trace` 分配的键是有噪声的：「预约详情展示顾客、电话和完整模拟构图」拿到
`view:appointment-detail, entity:TattooArtwork, field:Appointment.composition,
field:Appointment.customerName, field:Appointment.phoneNumber` —— 三个 `field:` 键全指着
Appointment，唯一的 `entity:` 键却是 TattooArtwork。于是判据拿着「顾客」去 TattooArtwork 的字段表里找，
报 `explicit field phrase "顾客" does not map to a declared field`，而 Appointment 上 `customerName`
的标签逐字就是「顾客」。已改为两种键都收 —— 只会扩大集合，不会缩小。

**2. workflow 家族要求 `action:` 键存在，而生命周期迁移永远不产生这种键。**
契约里搬动状态的两扇门是 `actions` 和字段自己的 `transitions`，`requirement-trace` 只会发 `action:`。
所以一个用迁移（而不是自定义命令）实现状态流转的产品，它的每一条 workflow 需求都 `hasAction === false`，
**无论跑出多少运行时证据都判 needs-ai**。实测样子：「纹身师取消预约后，顾客侧同一预约显示已取消，
不能显示为可用」—— 可执行测试真跑过（取消、换身份读回、断言不是「可用」），回执
`success-persisted` + `counterexample-refused` 都在，判据照旧说「没有可执行的动作结果」。
已改为：没点名任何动作时，退到「这些实体确实声明了状态机」；「有没有真的发生」仍旧由回执回答，后半句没松。

**3. 「一致状态」被当成字段名。** 第一条抽取规则（`列表…呈现`）在
「同一预约需在顾客预约列表和纹身师日程中呈现一致状态」上命中，捕获到「一致状态」——
一句关于两侧读数相同的话，不是一列。在 417 个包的 **5,509 个字段名与标签**上标定：含「一致」「相同」
「同样」的 **0 个**（「统一」只出现在「统一社会信用代码」里，是词的一部分不是打头的修饰词，不收）。
已按 `NON_FIELD_TARGET` 同族的写法剪掉。

三处合起来：`semanticProof` 从 `needsAi 4` 到 **`proved 66 / needsAi 0`**。
六个 `semantic-*` 测试文件 61 条全绿；`semantic-repair-closure` 有 1 条红，**A/B 确认它在 HEAD 上同样红**，
不是这次引入的。

### 交付说明已生成

`nocode handover <root>` **存在**（本轮由并行会话落地，我的记忆里那条 `no-handover-generator` 已过期）。
一条命令写出 `app/HANDOVER.md`：地址、启动命令、四个账号与口令、签入模式、两条披露。

### `simulator` 的存活

`views` / `navigation` 条目已搬进 `domain.json`，页面另存为 `simulator.tsx.authored`（21,624 字节）。
重建路径是 `redomain` + 手工放回页面 —— `extend` 不写 local pack，而 `pages/views/` 明确不从归档恢复。

## 没做掉，以及为什么

### 角色导航边界（`contract-defects` 的 `uniformRoleNavigation` warn）

顾客侧导航 12 项全在，含纹身师的「时段管理」「预约日程」。想用 `navigation[].roles` 收窄，撞上两件事：

1. `extend` 拒绝纯 navigation 载荷 —— `nothing to add: pass at least one entity, view, action,
   query, workflow or role grant`，而 `navigation` 明明在第 529 行被应用。这正是既有记录里的
   `extend-rejects-navigation-only-payload`。
2. 就算放行也不够：第 529–530 行是 `app.navigation = [...app.navigation, entry]` —— **纯追加**。
   给一个已有条目的 View 再发一条，结果是导航里出现两条，而不是把原来那条收窄。

而 `new-sKills/scripts/extend-contract.mjs` 当前由并行会话持有，其 staged 改动就落在第 70–85 行 ——
正是这个空载荷判据所在的那一段。按不重叠车道的约定没有动它。

另一条路（收窄读授权）会让顾客看不到作品目录，是把产品改坏来过门。

### D1.1 目录卡片点击进入模拟流程

需要契约能声明「这个 View 的记录点击落到哪个 View」。这样一个键要同时改载荷文档、编译器与渲染器三处
（`projectContract` 是白名单），而 `view-destinations.ts` 管的是「查看全部」面板的去向，不是单条记录的点击。
是一个真功能，不是一处修补，本轮不做。D1.1 保持 0.6。

## 四道门的最终状态

```
verify          ok    · semanticProof proved 66 / needsAi 0
smoke           ok    · 9/9 全过
judge --business 100  · verdict good · findings []
judge --url      90   · mean 96 · 无 disqualifier · 覆盖 48/48
```

---

# 逐条评分（D2–D8 补齐）与照片修复

## 评分方法的边界

D1 十八条是逐条读 `requirement` / `evidence_required` / 五档 `levels` 打的。D2–D8 这一轮补齐：
25 个条目全部读原文、逐条找本次运行的证据。执行了 rubric 自己的两条规程：

- **`unverified_rule`**：**D3.1「交付可复现与配置分离」标 unverified** —— 它要求「在干净环境执行安装与启动」，
  我没做。按规程从分子分母一起剔除并归一化，于是 D3 只由 D3.2 决定（=1.0）。
  这个 1.0 **不代表可复现性已验证**，只代表它被排除了。
- **`dedupe_rule`**：每个缺陷只记一次。空态缺失记在 D2.1（D8.3 因此不再扣）；浮层遮挡记在 D2.3
  （D8.4.1 因此不再扣）；种子照片主题错记在 D6.1（D8.6 因此不再扣）。

`verdent-evaluation-inspector` 只用了它的评分公式与证据阶梯两段；它的主体是按 Run ID 查 DC/ADS 数仓，
本地 URL 在那个仓里没有 Run，那条路一次都没走。**所以这是自评，不是 inspector 出的分，也不是官方分。**

## 逐条打分只有靠截图才能发现的两条

1. **`修改我的密码` 固定浮层压住行内操作**（D2.3 → 0.6）。`position:fixed; z-index:40`，
   1440×900 下位于 (1306, 840)，118×44。把它 `display:none` 之后在同样三个点做 `elementFromPoint`，
   底下是 `BUTTON:取消预约并通知顾客` 与 `BUTTON:删除` —— 它盖住的是某一行的命令与删除。
   （Playwright 的 trial click 说「可点击」，因为它会先把元素滚进视口；不滚动的人看到的是被盖住。）
2. **作品目录的图片是人像**（D6.1 → 0.6）。见下。

## 照片修复：中性图对一个图案目录是错的

`photo-library.mjs` 是 18 个「行业关键词 → unsplash id」的表，匹配不上时按设计回落 `NEUTRAL_PHOTOS`，
文件自己写着「未匹配的主题宁可给中性图也不要给错的」。**这条前提在这里不成立**：
`纹身作品` 匹配不到任何键，目录里「黑灰玫瑰臂环」被画成一张男性肖像，构图是人像叠人像 ——
而「纹身图案的复杂度是否可辨」正是 D6.1 唯一在问的事。

两级都修了：

- **skill**：补了 `纹身/刺青/文身/身体艺术/tattoo/body art/ink` 类目 + 8 个 id，声明在表首
  （和咖啡同一个理由：主题词不能被「店/课/预约」这类场所词抢走）。
  取 id 的办法是 `WebFetch` unsplash 搜索页 → 逐个 `curl` 验 200 → **肉眼看图确认主题**
  （第一次正是没看图才把人像当纹身）→ `verifyPhotos()` 全库复验 **145/145**。
  `photo-subject-coverage` / `photo-subject-split` 两个测试仍绿；咖啡等既有类目匹配不变。
- **产品**：`fixtures --review` 把 2 张作品图与 3 张构图图换成验证过的纹身照片，`--apply --reviewed`。

修完实测：目录两张卡分别是颈部曼陀罗与纹身机作业上臂；构图页三张库存纹身照 + 1 张真合成图。

## 两个操作事故，都记下了

- **重启 preview 把端口让给了别的会话**。为让新种子生效 kill 了 `preview.out` 记的 pid，那只是包装进程，
  真正监听的子进程还活着占着 4362，新 preview `PREVIEW_SERVER_TIMEOUT`。等再查端口时
  **4362 已被 `/tmp/jr-inc01` 的 app 占走** —— `curl` 仍 200，但那 200 来自别人的产品。
  已改用 `--port 4471` 重启，并通过页面上的产品名确认归属后才继续取证。**新 URL 是 `http://127.0.0.1:4471`。**
- **撞了同伴的 run root**（另一题）：见上一节。

## 还剩的、这次看见的

- `建议宽度(厘米)·合计 22` —— Gallery 的汇总条把「建议宽度」求和印成一个数，22 厘米不表示任何东西。
- 目录只有 2 件作品（`photoContention` 的 cap），对一个靠浏览选款的产品偏薄。

## 换图后的四道门与最终分

URL：**http://127.0.0.1:4471**（4362 已被别的会话占走，见上）

```
verify           ok    · semanticProof proved 66 / needsAi 0
judge --business 100   · verdict good · findings []
smoke            ok    · 9/9 全过
judge --url      90    · mean 96 · 无 disqualifier · 覆盖 47/48 · dims {zoom:3, emptyState:4}
```

**D6.1 的证据按 rubric 指定的路径重取**：纹身师打开 `/appointment` → 构图图 112×80 →
点击放大到 462×308，画面是一条正在被纹的手臂，图案清晰可辨（换图前这里是一张男性肖像）。
判 **0.85** 而不是 1.0：种子构图仍是库存纹身照，只有经模拟器产出的那一张是顾客真实叠加的结果。

**导航边界实测**：顾客 12 项、纹身师 11 项 —— 纹身师看不到「模拟与预约」。
两个角色的导航第一次不同了（simulator 视图的实体权限天然把纹身师排除在外），
但顾客仍看得到「时段管理」「预约日程」，D5.3 维持 0.85。

| | 逐条评分（换图前） | 逐条评分（换图后） |
| --- | --- | --- |
| D1 功能 | 0.944 | 0.944 |
| D2 体验 | 0.863 | 0.863 |
| D3 技术（D3.1 unverified 剔除） | 1.000 | 1.000 |
| D4 可靠 | 0.925 | 0.925 |
| D5 安全 | 0.900 | 0.900 |
| **D6 领域价值** | 0.725 | **0.850** |
| D8 UI Score | 0.775 | 0.775 |
| Quality | 0.858 | **0.883** |
| D0 | 1.0（无核心 Bug） | 1.0 |
| **Final** | 8.1/10 | **8.3/10** |
