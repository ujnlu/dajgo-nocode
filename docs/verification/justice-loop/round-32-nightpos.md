# Round 32 · nightpos-pressure-plus · NightPOS 夜间娱乐场所多门店经营系统

试题：`temp/justice/nightpos-pressure-plus__NightPOS_夜间娱乐场所多门店经营系统.txt`。
这是目前跑过的最大一份 PRD：**18,858 字**（普通题的 7 倍），20 章、19 条 FLOW、40+ 条 BR/AC 编号规则、5 个评测角色各带自己的落点路由。
盲做：URL 出来之前没有读 rubric。产物 23 实体 / 27 视图 / 5 角色 / 1 报表 / 2 文档 / 3 命令工作流，中文界面，金额为整数日元。

## 时间线（brief → URL 44m53s，超出 30 分钟上限）

| 阶段 | 用时 |
| --- | --- |
| brief / delivery / derive | 4s |
| 载荷编写（23 实体、门店级 tenant 授权、5 条落点路由） | ~20 min（人工） |
| scaffold | 14s |
| 审校脚本（23 个实体的中文夜店语料，订单金额按 §14.2 公式自洽） | ~14 min（人工，含 4 次回填被拦） |
| 业务规则 + 6 条验收测试 | ~10 min（人工） |
| verify | 23s |
| preview 首次 | 失败：4310-4369 全部 60 个端口被占（含本会话前几轮遗留的 6 个预览） |
| preview / smoke / judge --url / judge --business | 3s / 73s / 148s / 7s |

超时的三个来源，按贡献排序：**PRD 体量**（读完 + 覆盖 19 条 FLOW 的载荷与种子）、**审校脚本被拦 4 次**（日文文案撞语言门、选项值用了日文汉字、缺状态、记录雷同）、**端口耗尽多花 3 分钟**。产品本身的机器时间只有 ~5 分钟（4s + 14s + 23s + 3s + 73s + 148s + 7s）。

最终：verify ok（29 门）、smoke ok、judge --url 90、judge --business 90/good（539 条需求全证）、handover 生成。五个评测账号各自落在 PRD 指定的路由：平台 `/platform/merchants`、商户 `/merchant/overview`、区域 `/region/overview`、门店管理员 `/store/dashboard`、门店员工 `/pos/floor`；平台账号打开订单页得到「无权访问」。

## 按 rubric 自评

rubric 段落未在本文件展开（评分标准冻结在试题里）。按 D1 × Quality × D0 的口径粗估：核心营业闭环（开台 → 点单 → 更正 → 结账 → 释放桌台）、金额公式、库存流水守恒、跨店调拨、寄存、排班勤怠工资、多门店汇总与门店隔离都在产品里跑得通；缺口是 PRD 里那些「产品级组件」——移桌/并桌/拆桌的交互、离线与「结果确认中」、语义搜索、审计的自动写入面。**估算 D1 ≈ 0.6，Quality ≈ 0.88，总分 ≈ 0.53**。

## 这一轮修掉的检查器缺陷

1. **`explicitFieldPhrases` 把「其他允许条件」当成字段名**（`semantic-proof.mjs`）。「员工先按姓名、电话或其他允许条件检索顾客」——切完连接词剩下的泛指短语指的是一族没有列举的判据，没有任何契约能声明这样一个字段。539 条需求全证之后，就剩这一条把整份产品判成 disqualified（65 分）。两侧都标定过：101 份请求抽出的 201 个字段短语命中 1 个（就是它），417 个出厂包的 23,201 个字段标签命中 0 个。修完 judge --business 65 → 90/good。
2. **`derive-precheck.mjs` 的 `NOCODE_SUBJECT_READ_NARROWED` 缺文档引用**，且它的 `rows` 键排在 `fix` 之后，让「引用必须是 fix 最后一句」那条测试永远看不到句尾。补引用并把 `rows` 移到 `fix` 之前，两条测试都绿。

## 载荷层学到的

- 一份中文 PRD 描述的日本业务，种子仍要用**中文**：产品声明 `zh-CN`，日文假名与汉字混排会被 fixtures 的语言门硬失败；日式店名保留罗马字（LOUNGE NOIR）不影响判定。
- 选项值必须逐字用契约里的那一个：契约写「店长」，种子写日文「店長」会被 `--apply --reviewed` 逐条拒绝。
- `judge --business` 的 `roleLocked` 与 `requestUnfulfilled` 会因为**一个角色少一个导航入口**或**一处页面形态没兑现**直接 blocker；`TimelineView` 之外，这轮撞到的是 `DiningTable.占用` 在转移图里是孤立点（渲染器画得出、没有边能到达）。
- 预览端口池只有 60 个：跑完一轮要按 `ps` 杀掉自己的预览进程，否则第 N 轮直接 `PREVIEW_PORT_UNAVAILABLE`。

## 已知偏差（未修）

`row-visibility` 与 judge --business 各报一条：门店管理员读 Assignment 时，种子把哪几行判给这个 persona 与行自身写的门店无关（播种器的 persona 归属，不是授权拼错）。授权表达式本身是对的，`store_admin` 只读得到自己 tenant 的行。

## 测试

- 产品：verify 29 门全绿；vitest 6/6；smoke ok；judge --url 90；judge --business 90/good。
- nocode 测试族：3276 通过 / 3 失败 → 修掉其中 1 条（fix 引用），余 2 条是基线已知的 playwright-core 位置问题。

输入归档：`docs/verification/justice-loop/inputs/nightpos/`。
