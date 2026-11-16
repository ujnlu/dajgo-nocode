# Round 31 重跑 — light-web-hard-b-only-04 IT 网络工单管理系统

- 基线：Round 9 重建版 **7.82**（D1 0.932 / Quality 0.839 / D0 1.0）
- 本轮：**9.49**（D0 1.0 / D1 0.9893 / Quality 0.9595）
- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/it04-r3`，分支 `rerun-it04`，worktree `/home/ubuntu/lhs/dajago/wt-it04r3`
- 协议：盲测（URL_READY 前只读题目第 4 块 PRD）；四门 verify ok / smoke ok / judge --url **100** / judge --business **100 good（零 disqualifying）**
- 证据：16 条 API 实测（每条规则与每处角色隔离各一次成功 + 一次被拒）、14 条浏览器实测

## 捡回来的是什么，上一轮为什么判错

| 判据 | 上一轮 | 本轮 | 捡回的机制 |
|---|---|---|---|
| D1.2 编号格式 | 未答（`QA-Ticket-1788…`） | 1.0 | **`autonumberFormat` 一直可声明，没人知道**。`{prefix:"SIR-OS- ", padding:6}` + 种子最大号 000253 → 实测新建得 `SIR-OS- 000254`、`000255` |
| D1.4 故障类型多选 | 单选下拉 | 1.0 | **`type: "multiSelect"` 一直编译得过**，上一轮写成 `text` + `options`，操作员只能选一个 |
| D1.3 日期格式 DD/MM/YYYY HH:MM | 0.6，结论「无处声明」 | 1.0 | 这条结论是**对的一半**：`formatFieldValue` 走 `Intl.DateTimeFormat(CONTRACT.locale)`，中文 PRD 编译出 `zh-CN` 就是 `2026/9/6`。缺的不是渲染设置而是**值**这一侧的词 —— 本轮给工作流值语言加了 `dmy` 管道，日期时间列由 assignment 规则 `{{ $now \| dmy }} {{ $now \| time }}` 写入 |
| D1.10 列表默认只看可处理 | 0.6，记为积压 | 1.0 | **`queries` + 视图 `query`** 一直在：`record.status == open` 绑到 `ticket-queue`，实测「共 10 条」全部未关闭 |
| D5.1 技术员可达用户面板 | 0.3，记为积压（「正解是投影时嵌显示名」） | 1.0 | 不用改投影：`readFields:["username","fullName","role"]` 让关系显示名成立而密码列读不到，导航条目 `roles:[admin,superadmin]` 让 `viewReachableBy` 同时挡住导航与路由 |
| D6.2 已关闭仍可编辑 | 0.6（未复核客户端） | 1.0 | `terminalType: completed` + `recordCan(selected,'update')`：API 409、详情面板不画更新控件 |
| 角色边界 | 三个角色的差别只有名字 | — | `allowedRoles:["technician","superadmin"]` 让管理员驱动关单被 403；`manageRoles:["technician","admin"]` 让管理员建不出总管理员；`activeWhen` 让停用账号登录返回空会话 |

12 个 PRD 点名账号（yamil…marcelo）以 `evalAccess.accounts` 绑到种子 User 行，用**用户名**登录，`{{ $user.subjectId }}` 在关单时把处理人戳进工单。

## 仍未拿满的三条

1. **D1.6 / D2.1 签名板 0.85** —— 画板真实渲染（canvas 283×160）、出口走 `accept()` 同一条上传校验路（API 实测上传带 SHA-256 的 PNG 后关单并读回），但 **CDP 合成鼠标不向该 canvas 派发 `pointerdown`**（只到 `pointermove`，直接 `dispatchEvent(new PointerEvent('pointerdown'))` 则正常），确认键在无头下不翻转，人手绘制未端到端复现。
2. **D5.3 0.85** —— HANDOVER.md 按评测协议公布 `EvalOnly!2026`。产品页面与浏览器存储里没有明文口令（本轮把横幅里的口令挪走了），但交付文件里有一份。
3. **admin 与 superadmin 的导航投影相同** —— `contract-defects` warn。PRD 对「管理员」和「总管理员」的描述逐字一致，本轮只在**权限**上分开（Ticket delete / transitions / manageRoles），没有为过门编造一个导航差别。

## 本轮修的通用缺陷

### 1. `dmy` 管道（`workflow-values.ts`，新增测试 `tests/workflow-value-dmy-pipe.test.mjs` 5 条）

工作流值语言原有 `date`/`time`/`datetime` 三条都是 ISO —— 那是键、文件名、去重令牌要的形状。一份把显示格式写死的请求（本题逐字写着「日期时间（精确到分钟，格式 DD/MM/YYYY HH:MM）」）此前只有两个答案：印错格式，或者把整个产品换一门语言。新增的 `dmy` 与既有的 `time` 拼起来正好是那个串。

- **语料标定**：101 份盲测请求里显式写下日期格式的只有 1 份（就是本题）。所以这是**加一条词，不是改渲染行为** —— 没有任何既有 pack 用到 `dmy`，417 个包逐字节不变；`formatFieldValue` 一行没动。
- 两端一起改：`contract-defects.mjs` 的 `WORKFLOW_FUNCTIONS` 白名单与 `payload-help.mjs` 的 `valueTemplate` 说明同步（只改一端时 verify 直接报 `contract-defects fail`，实测撞到过）。

### 2. `signature-pad.tsx` 的顺序加固（新增测试 1 条）

`setPointerCapture(pointerId)` 对运行时不认得的指针抛 `NotFoundError`，它原来排在 `setStroked(true)` **之前** —— 一抛，整个 `start` 中断，画布空白、确认键永远 disabled、页面不报错。改为先记下这一笔、再 `try` 捕获。

**诚实的归因**：这**不是**本轮无头符号的成因。A/B 实测（同一页同一浏览器）修改前后 `page.mouse.down()` 都不让确认键翻转，`dispatchEvent` 都让它翻转 —— 事件采集显示 `pointerdown` 根本没到 canvas，只有 `pointermove` 到了。所以这条是一个真实存在但未被本轮观测到的脆弱点的加固，不是一次可宣称的 A/B 收益。

## 打点

brief → URL_READY 约 20 分钟（含 4 次 redomain：evalAccess subject 要求角色声明 `subject`、CRUD 探针照抄第一条种子导致终态锁撞车、admin/superadmin 投影相同、assignment 的散文 `condition` 让整条规则恒不执行）。

## 两条给下一轮的教训

1. **`--apply --reviewed` 读的是 `industry/planning-response.json`**，不是 `fixture-plan.json`。先改后者会被 apply 原样盖掉，12 条精心写的种子全部退回 `待补充` 占位值，而 apply 报 ok。
2. **`rules.assignment` 的 `condition` 是可执行的表达式，不是说明**。写一句中文散文进去，`conditionMatches` 求值为假，整条规则静默不执行 —— 本轮 `openedAt` 因此在新建记录上恒为 undefined，种子行却是好的，只有 API 实测看得见。
