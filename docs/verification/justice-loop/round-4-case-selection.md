# 第四轮：选题筛法，以及两道新题

## 起因：一道题的天花板由需求形状决定，不由做得多好决定

`complex-saas-13__ANPR_Garage`（历史 0.38）跑完之后，逐条判它的 24 条 D1
「这个 skill **结构上**做不做得到」——不是「我做没做」：

| | 条数 | 例子 |
| --- | --- | --- |
| 结构上做不到 | **11** | VFD 硬件显示屏、扫描主票的条码枪、IIS FTP 用户目录隔离、轮班结束连 FTP 比对 `costanti.tct`、扫文件夹解析车牌图生成 Excel 再 SMTP 发送、远程配置编辑器读写 `costanti.txt`、配置文件驱动的动态价格档次 |
| 只能做一半 | 9 | 计费规则(4 分钟容忍 / 超 5 小时按全天)是**计算**不是存储列；操作员编码要对 `costanti.txt` 验证 |
| 能做好 | 4 | 轮班摘要、余额<20€ 警报、唯一性约束、启动可达 |

```
D1 天花板(做不到=0,半条=0.6,能做=1.0) = 0.392
Quality 就算 0.90，Final 天花板 = 0.352 → 3.5/10
```

历史那个 0.38 不是当时做砸了，**是这道题本身就在 0.35 附近封顶**。

## 筛法：1 秒的前置过滤

跑 `brief`（1 秒），数请求里硬件/外部系统/文件系统的行数占比。实测：

```
frappe-light-b-only-01  实体=9  覆盖=ok   硬件/集成行=0(0%)   ← 选中
complex-saas-02         实体=8  覆盖=21%  硬件/集成行=0(0%)
frappe-light-b-only-09  实体=4  覆盖=12%  硬件/集成行=1(2%)  OCR
complex-saas-24/22/11   —                硬件/集成行=0(0%)
```

按「历史分最低」选题会**系统性地选中做不到的题** —— 分低的原因往往正是结构不可达。
筛法脚本在 `/tmp/screen.mjs`，判据是请求原文，不读评价标准。

## ANPR（complex-saas-13）

**brief → URL 13 分钟**，derive 零 refusal，**`verify` 第一次就绿**（纹身题当时要四遍 ——
省下的正是本轮修的 `MetricSpec.aggregate` 类型与探针创建者角色）。

```
verify           ok
smoke            ok 9/9
judge --url      100 / mean 100 / 60-60 全覆盖 / 零扣分
judge --business 75 disqualified（卡在 VFD 与 SMTP 那两条做不到的）
```

种子审校抓到并改掉：€1200 的停车费（→ €1.5–9）、入场 10:30 出场 11:30 却记 44 小时停留、
`待补充` 的持卡人与操作员、`PLA-0001` 式假车牌（→ `AB 412 CD`）、4 天的月订阅、
一个实体上多出来的 `shift` 键。`business-rules.ts` 落了两条契约表达不了的：
同一车牌同一入场时间只能出一张票（含「预付卡例外」），充值真的加到卡上并跨过 20€ 告警线。

### 路上修的通用缺陷：日历页面没有记录级控件

编辑删除全躲在点开某一天之后的抽屉里。先试着把格子标成 `select-record`，判据按下去
等来的是抽屉不是表单，还把抽屉里重复的 id 数成 10→12。**根因不是标记选错，是那一屏
真的没有那个控件。** 改成月份议程在任何宽度都画：手机端 4 条 `emptyState` 与桌面端
这条 `control-absent` 一起消失。纹身题因此拿到 **judge --url 100 / mean 100 / 零扣分**。

## 事件管理系统（frappe-light-b-only-01）

**brief → URL 11 分钟。** derive 的三道闸各抓到一个真问题，全在 scaffold 之前：

1. `NOCODE_LANGUAGES_UNDECLARED` —— 请求写着「界面可在阿拉伯语和英语之间切换，阿拉伯语使用 RTL」，
   payload 只声明了 `ar-SA`。不补就交出一个单语产品。
2. `NOCODE_TRANSITION_GRAPH_DEFECT` —— `مدير النظام`（系统管理员）是转移图上的孤立点：
   下拉框里画得出，没有任何一条边能走到。
3. `NOCODE_CORE_JOURNEY_UNCOVERED` —— 请求 §7 第 72 行点名「创建事件：表单」，12 个视图里没有 form 形状。

`surface-kind` 之后又指出第 4 处：请求点名 8 处页面形态、产物兑现 6 处，**缺的两处都是 Timeline**
（「详情页显示完整信息、时间线、评论」「事件管理：…详情页（时间线、评论、操作按钮）」）。
已补 `TimelineView`，并**写回 derive payload**——`extend` 不写 local pack，重建会丢。

### 文档缺口：译表的 13 个槽只文档化了 4 个

`contract-translation.ts` 读 **13 个槽**（name / subtitle / entities / views / navigation /
navigationGroups / roles / actions / transitions / metrics / queries / charts / reports），
而 `derive` 的多语言拒绝信只列了 4 个，`payload derive` 一个都没列。
**照文档写出来的译表必然是半份** —— 切到英语会同屏看到两种文字。
我是从源码里数出来才补全的。`payload-help.mjs` 当前由并行会话持有，只记录未动手。

### 待观察：`cta` 扣分与我的实测不一致

`judge --url` 在 incident-detail 的四个视口各报一条 `cta major`：
「19 page control(s), none filled against the page background」。而我自己量同一页：
23 个控件里 `تعديل`(编辑) 的背景是 `rgb(36, 122, 94)` —— 就是主色实心。
两边对不上，**没有定论前不改渲染器**；纹身题最终 judge 对同形状的详情页零扣分，也说明
这不是 EntityDetail 的普遍缺陷。

---

# 判据本身的两个缺陷（一个假红、一个假绿）

同一份渲染器跑两道形状不同的题，才让这两个显形。

## 一、200% 缩放用 CSS `zoom`，媒体查询不重算 —— **假红**

`visual-judge.mjs` 用 `root.style.zoom = '2'` 模拟缩放。CSS `zoom` 缩放布局却把视口宽度留在原处，
媒体查询仍按 1440px 求值，于是 `lg:` 的两栏详情页保持两栏、把可用宽度撑破。
真实浏览器 200% 给的是 720px CSS 视口，`lg:` 失效、塌成一栏，根本不溢出。

```
/appointment   1440+CSSzoom2 → 溢出 36px   | 720 视口 → 0 | 720+dsf2 → 0
/composition   1440+CSSzoom2 → 溢出 116px  | 720 视口 → 0 | 720+dsf2 → 0
/artwork       三种量法都是 0
```

已改为**把视口宽高各减半再量**。三条 `zoom major` 是假的，**每一个有两栏详情页的产品都在白吃**。

## 二、`parseColor` 只认 `rgb()` —— **假绿**

探针的取色是 `/^rgba?\(([^)]+)\)$/`。产品色板经 `oklch` / `color-mix` 求值后，
Chrome 回的是 `color(srgb 0.90149 0.92223 0.956471)` —— 匹配不上返回 `null`。

后果分两层。表层是主按钮被数成零（`primaryControls` 要求 `filled && backgroundDistance>=60`）；
**深层是对比度**：`parseColor` 同时喂着前景色，解析不出来的文字**根本不进统计**。

| | 坏探针 | 修好后 |
| --- | --- | --- |
| 纹身 · 文本段 / belowAA / score | 2071 / **0** / **100** | 2435 / **36** / 85 |
| 事件 · 文本段 / belowAA / score | 2477 / **0** / 94 | 2807 / **54** / 85 |

**我先前报的「judge --url 100 / mean 100 / 零扣分」是假绿。** 一个从不报错的门等于没有门；
假红会被人追查，假绿不会有人来问。修它让分数掉了 9～15 分，方向是对的。

（同时纠正：我一度把 6 条 `cta major` 也归给取色 —— 错了，修完一条没少，`cta` 的成因仍未定论。）

# 对比度的两个来源

量到具体元素后，`belowAA` 是两件事叠在一起：

## 真缺陷：分组标题穿着页面的颜色画在深色导轨上

```
导轨底色         #171c1c
分组标题现用     #6c7171  (--muted-foreground，对着浅色页面解的)  → 3.48:1 ✗
导轨自己的弱化色 #8fa3a3  (--business-rail-muted，对着导轨解的)
```

`design-system.ts` 的注释逐字写着这件事（「a dark rail wearing the page's `--muted-foreground`
is a dark box with unreadable writing in it」），`compile-theme.mjs` 的 `deriveRailPalette`
早就解好了 rail 调色板，`RAIL_MUTED_TEXT` 也一直在读 —— **只有 `ViewNav.tsx` 的
`NAV_GROUP_HEADING` 没跟上**。它命中每一个声明了 `navigation[].group` 的产品的每一个视图。

## 假阳性：`sr-only` 文字被算进对比度

探针里 `hiddenFromSight` 判据**已经存在**且注释详尽，但只守着**裁切**那一端；对比度那一端照旧量
`<span class="sr-only">`。一段没人看得见的文字的前景色，和它身后背景的对比度是个没有意义的数。
已把判据抬到两段之前，一个判据两个消费者。

**三次同一个形状：约定写了、另一端没接。** 记忆里那条 `exemption-written-one-end-only`
说的正是这个 —— 写约定时立刻 grep 另一端，两端一起进测试。

## 第三个来源：`--muted-foreground` 的固定配比

前两个来源（导轨调色板没接、`sr-only` 被算进对比度）修完，纹身题 belowAA 36→24、最差
3.48→4.33，事件题 54→41。剩下的全是同一个元素族：列表标题旁的「共 N 条」、chip、hover 行。

坐实：`--muted-foreground` = `color-mix(text 66%, surface)` = `#6c7171`，
`--muted` = `color-mix(border 30%, surface)` = `#ecf1f0`，两者相除 **4.34** ——
判据报的是 4.33，逐位吻合。

`compile-theme.mjs` 第 233 行**早就点名了这一对**，逐字写着
「Stated rather than enforced until it can be measured」，理由是出厂 pack 里没有调色板可标定。
这个前提我先验证过:**417 个包带调色板的是 0 个**（`visual` 是反模式散文，不是颜色）。

### 绕开那个前提

这一对的输入不是作者的调色板，是编译出来的三个色（text / surface / border）。
按它们的取值域扫 280 个合法三元组：

| 做法 | 达标 | 正文↔muted 亮度差 |
| --- | --- | --- |
| 固定 66%（现状） | 54/280 **(19%)** | .152 |
| 固定 70% / 72% / 74% | 101 / 126 / **148 (53%)** | .127 / .115 / **.104** |
| 调浅 `--muted` 那块底 | 120/280 **(43%)** | 不变，但 24 个把底调到与 surface 无分界 |
| **按真实底色给前景加地板** | **280/280 (100%)** | .098，7/280 (2.5%) 被压到接近正文 |

**固定配比是错的杠杆，取哪个数都不行**：提到 74% 也只有一半达标，还把层级压掉三分之一。

### 它没有触碰第 233 行拒绝的那件事

那段注释拒绝的是**压作者的 text**（`tob/immersive-retreat` 的 `#163B3E` → `#081618`，重画身份）。
`deriveMutedForeground` 压的是 text 混出来的**衍生值**，`--business-color-text` 一个字节没改。

发成 `--business-color-muted-text`，映射里带 `color-mix` 回退，与 `--business-rail-*` 同一个写法：
没有编译主题的 app 读不到它，逐字节与从前相同。亮暗各解一次，同 `deriveRailPalette`。

实测这两个 app 的调色板解出 `#696d6d`：对 muted 底 **4.34 → 4.59**、surface 5.24、canvas 4.87，
三块底全过，位移 3 个色阶。
