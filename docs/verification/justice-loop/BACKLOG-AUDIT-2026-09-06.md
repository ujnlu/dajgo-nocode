# 「未修积压」核对：85 条逐组对当前源码

各轮文档的「未修积压」一节共 85 条。**全部写于 round-12 到 round-16**，round-17 之后一条
都没有——而循环跑到了 round-40+。这份清单因此在误导人（我自己就被它误导了一次，据它说
「跨题 ROI 最高的三块还躺在积压里」，其中两块早就做完了）。

核对方法：按内容归并成 20 组（覆盖 41 条），逐组对当前源码定位实现点；剩 44 条是单题特有，
不该进技能。**「关键字命中」不算数**——每一条都追到真正决定行为的那一行。

## 已修（8 组）

| 组 | 当时的说法 | 现在的实现 |
|---|---|---|
| 审计日志可读 | 只有逐记录 `history` 一条读路径 | `repository.activity()` 是带**行级过滤的键集分页**读路径；router 有 `activity` 端点；`ActivityFeed` 由 `ViewRenderer` 按 `view.activity` 分派 |
| 公开页被登录门挡住 | `useSignInGate` 把所有路由送去 `/sign-in?next=` | `required: doorScope() === 'all'`——声明 `scope: "elevated"` 时 `required` 为假，门不再重定向 |
| xlsx 解析 | 「`csv-import` 有意不解析，值得评估引入 SheetJS」 | `structures/xlsx-import.ts` 有真解析器（`read` + `sheet_to_json`） |
| Dashboard 无时间模型 | 全量汇总、无日/周/月 | `dashboard-view.tsx` 有 `MonthScopeBar` / `monthScope` 月份窗口 |
| outbox 可读 | 「notify 只进 outbox，评审看不到」 | `reminder-inbox.tsx` 消费 `useOutbox()` |
| 整页 PDF | 「报告页是图表，无整页 PDF」 | `structures/record-pdf.ts` / `record-pdfa.ts` |
| inert 扫描器读不到长属性列表 | 门本身的缺陷，绕过未修 | `rawControls` 的括号感知扫描（round-24 修，两个会话同形修复） |
| toc 播种器只播访客可读实体 | 后台全空 | `fixtures.mjs` 读 `evalAccess` |

## 仍开但**测量说不该修**（1 组，本次新量）

**种子 rollup 溢出**（G4/G5，5 条）。当时的说法：位置轮转把子记录挂错父行，`paidAmount`
超过应还、剩余为负。

核对结果：`reconcileFilteredRollups` 确实**只处理带 `where` 的 rollup**（`!rollup.where`
直接 `continue`），无过滤的 `sum` 没人对账，子行挂父行也仍是 `(index + slot) % pool.length`。
所以机制上的缺口是真的。但量下来不成立：

| 量的东西 | 结果 |
|---|---|
| 69 个 run 里的 `sum` rollup | 88 个，其中 56 个无 `where` |
| 合计超过父行某个货币列的行 | 71 行——**但这不是缺陷**：预算就是用来超的 |
| 产品**自己声明**了关系的（`formula: 上界 − rollup列`） | 15 个派生列 |
| 其中播成负数的行 | **3 行，全在同一个 run**（家庭记账的个人预算），而个人超支本来就合理 |

判「超过某个货币列就是错」会把合法的超支报成缺陷；判「余额为负」在语料上只剩 3 行且语义
正确。**没有可用的判据，因此不做**——同 [[composition-check-rejected]]、
[[identifier-primary-fields-are-free-text]] 那一族。

## 仍开、是设计决定（2 组）

- **`judge --business` 对 capabilityGap 结构性 disqualified**（8 条）。`DISQUALIFYING`
  集合含 `requestCapabilityMissing` 等九条，任一非零即 disqualified。这是**刻意的**：
  它是结构门不是评分器，文档里写着「这个数不该单独引用」。外部 rubric 读的是活的 URL，
  不读它，所以它不影响分数；代价是我们自己每题要人工分诊。要改的话是加一个「条件分」而
  不是放松门，属于测量工具的改进，不是产品改进。
- **授权类需求永远 needs-ai**（2 条）。已记在 [[authorization-receipts-never-bank]]：
  探针 POST 打 query 得 405、passcode 态绑不上 persona 头，跑了和没跑一样。

## 仍开、已量（4 组）——**都判不做**

原本记的是「缺一个声明位」。按语料量频次（PRD 段，剔除评分标准），并对每个 0 值做阳性对照：

| 组 | 语料频次 | 判定 |
|---|---|---|
| 确认弹窗 | **4/101** | **已经有了**，而且是契约驱动的：`confirmIrreversibleTransition` 在「目标状态没有任何出边」时弹（`transitionIsIrreversible`），删除同形。刻意不是每步都问——「一个每步都要确认的看板等于没有确认，读的人学会闭着眼按下去」 |
| 自定义校验文案 | **0/101** | 不做 |
| 不满足时禁用提交 | 3/101 | 不做，且与 [[disabled-control-kills-browser-audit]] 直接冲突：禁用控件会让浏览器审计等不到可交互元素，5 秒超时 |
| 分组列表 `groupBy` | **0/101** | 不做 |
| 辅助品牌色 | **0/101** | 不做 |

两个 0 值都做了阳性对照，确认不是正则太窄：

- `groupBy` 的来源是 LR Automação 的「预算模块**按部门进行所有必要的报价**」——那是「每个
  部门各自报价」，不是「把列表按部门分组」。当时的条目自己就写着「本轮没量，不做」。
- 辅助品牌色的来源是 Brainy Bloom，而那份 PRD 只写了**一个**颜色：「主色调为深蓝 #2E3A8C」。
  第二、第三色是条目作者的设计意愿，不是请求。

## 撤掉的第五件：handover 里那一行

原打算补一句「关系选择器在目标超过一定条数时会变成搜索框」。查下来**前提不成立**：
「输入至少两个字符开始搜索」这句文案属于 `record-search.tsx`，也就是页眉那个**全局跨页
搜索**，不是关系选择器。积压条目把两者混了。前提证不实，这句话就不能写进交付说明——
一份指错地方的说明比没有更糟。

## 结论

- **8 组已修、5 组量过判不修、2 组是设计决定**；44 条单题特有不进技能。**没有一组需要新建**。
- 这份清单本身应当被当作**历史记录**读，不是待办：它停在 round-16，后面几十轮的做法改成了
  「当轮发现、当轮修进源码」，所以积压才归零。
- 教训与 [[transcript-defect-may-be-already-fixed]] 同形：**照着旧清单干活之前先查源码**。
