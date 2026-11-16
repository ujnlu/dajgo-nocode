# Round 14–16 积压处置（2026-09-06）

三轮记录（MFM / FinFlow / Household）里写下的积压，逐条给出去向：进技能的带测试与标定，不进的写明理由。

## 已进技能（worktree `justice-r14`，全部带测试）

| # | 积压 | 处置 | 证据 |
|---|---|---|---|
| 1 | `prd-payload --draft` 对「§3 一段散文、一句一个对象」只读出第一个对象（设备台账 14 丢 13，零提示） | `prd-prose.mjs`：一行里两句以上各自像对象声明（带括号别名，或尾巴是至少两项的清单）、或枚举句「实体包括：…」不在句首，就按句拆；拆开后只留像对象声明的句子；`主要实体/核心表/主要表/数据表` 也算枚举引导词 | 101 份请求标定：对象 446 → 499，改变 9 份、全部是真收益（设备台账 1→11/字段 8→45、CRM 1→11/2→36、俱乐部油漆店 1→9、ISG 1→8、预算 1→10、温室 1→5、WhatsApp 1→3、招标 1→3）；用 `字段/规则/时间冒号` 的反例挡住假对象；`prose-run-on-declarations.test.mjs` +3，散文测试族 110/110；实测 `--draft` 对设备台账请求 1 → 11 实体 |
| 2 | `redomain` 后 `--apply` 对契约变过的实体整实体重生成，审校值静默丢（两次） | `fixtures.mjs overlayCarriedValues`：forge 重新索要的实体，按位置把盘上计划里**仍然合法**的值盖回（闭集内、能解析的数、日期形状、布尔、链接；自动编号与派生列不盖；状态不在期望集合的不盖）；结果带 `carriedOver` 回执 | `fixture-carried-values-overlay.test.mjs` |
| 3 | `--review --split` 写下的 `planning-response.json` 在手改计划 + 裸 `--apply` 后残留，forge 门报「authored but never applied」判整份 verify fail | 设置计划的 `--apply` 把它搬到 `planning-response.superseded.json`，结果带 `reviewSuperseded` | `fixture-review-superseded-by-apply.test.mjs` |
| 4 | `extend` 拒绝 documents-only 载荷（「nothing to add」），补一份版式只能 redomain | forge `extend-contract.mjs`：`documents`/`reports` 算作新增；id 重复、实体不存在各自拒绝；合并进定义走同一次 recompile | `extend-layouts.test.mjs` +3；实测家庭开支 app `extend` 一份支出凭证：ok，`actor` 查询暴露 `expense-receipt` |
| 5 | `judge --url` 对 `systemResource: report` 的页报 fill blocker、对 EntityForm 页在手机上报 hierarchy | `visual-score.mjs`：报表页不计 fill/whitespace；表单页两级字号即可 | `visual-score-view-shapes.test.mjs` +2，判据测试族 27/27 |
| 6 | 作者声明浅色 canvas（#f3f8f5）编译成暗色底（#1a1e1c） | 根因：脚手架从请求原文抽样式指令，「支持浅色/深色主题切换」被 `DARK_PATTERN` 读成「要暗色主题」，整套调色板换成暗色派生。`visual-directives.mjs darkDirective`：同一句里有浅色/亮色/light/切换/toggle/点击/激活/可选 就不是指令 | 101 份标定：命中 8 → 5，去掉的 3 份全是切换/激活句（FinFlow、理发店、ANPR 夜间模式），留下的 5 份全是真暗色（登录页暗色、Dark Mode 方案、深色主题+CSS 变量、暗色风格 ×2）；`visual-directives-dark-toggle.test.mjs` +2 |
| 7 | 上游 `nocode.test` 命令行钉死断言红（`customActions.length > 0` 不在了） | 列表页改成把无记录清单交给 `record-cards.tsx`、那边按 `availableCommands(customActions, record, …)` 逐记录筛；断言接受这一种写法 | 该用例 1/1 |

## 不进技能（理由）

| # | 积压 | 理由 |
|---|---|---|
| 8 | 单例实体（系统设置）被播成多行 | forge 校验要求每实体 ≥2 条初始记录（`FIXTURE_PLAN_INVALID: requires at least two`）；载荷没有「单例」声明。改这条要动 forge 的计划校验与 nocode 的计数规则两处，收益只在「设置」一类实体，暂不做；作者可在计划文件里把第二行写成备份存档 |
| 9 | 种子关系配对轮转，审校方改不了 pairing | 关系列由 `pairing` 按位置回填是审校合并的设计（标题可改、关系不可改，避免审校写坏关系）；本轮用 `realign` 把标题对齐配对，已够用 |
| 10 | 首页月份范围把库存量筛成「本月」 | `recordDateField` 只降出生日期（语料 2/983），安装/投用日期与 `fixtures.mjs BIRTH_DATE` 钉在一起（同一词表、同一测试），单边扩会让播种把安装日期当生日往前推几十年；留待整体的「库存量 vs 流量」时间模型 |
| 11 | 派生 percent 在 API 上不四舍五入（16.666667） | 列表印 16.7%，表单不编辑派生列；API 精度不是产品缺陷 |
| 12 | 照片池 7 张把支出种子压到 2 条 | `photoContention` 是有意的供给规则；手写计划把整池循环铺满即可过门（门自己写着「整池就够」）；改生成器要动供给分档，暂不做 |
| 13 | 成员对 Expense 的读被收窄成只看自己 | 不是缺陷：`subject` 绑定会把该角色对每个指向主体实体的关系列的 read/update/delete 从 true 改写成 `record.<relation> == user.subjectId`，`bindRelations: false` 关掉它——`payload-help` 写明了；本轮载荷漏写，属作者决定 |
| 14 | 上游 `seeder-workflow-coherence` 红（record_created 工作流的模板值没落进种子） | 被测的是 forge 模板的 `demo-fixtures.ts`（同伴车道），合并前后都红，不在本轮范围 |
