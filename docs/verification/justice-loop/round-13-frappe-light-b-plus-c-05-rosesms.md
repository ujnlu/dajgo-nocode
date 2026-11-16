# Round 13g — frappe-light-b-plus-c-05 RoseSMS V2

- 状态：**已完成一轮**（盲测生成 → 浏览器实操评分 → 两项技能能力落地 → 从 inputs 重建复核），2026-09-06；车道 `justice-r15`
- 运行根：`/tmp/r15-rosesms/app`；输入在 `docs/verification/justice-loop/inputs/frappe-light-b-plus-c-05-rosesms/`（载荷、审校脚本、business-rules、交付决策），`rebuild.sh` 全量重建 33–36 秒
- 协议：同 round-13；`prd-payload --draft` 读不出对象段（`NOCODE_PRD_NO_OBJECT_SECTION`），载荷手写
- 选题理由：账号表角色（用户只见自己的账户与短信）+ 三条「记录自己列上的算术」（字符数 / 分段数 / 扣费）+ 一条条件确认规则 —— 声明层原本没有槽位的两类需求

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery / draft | 02:59:55 → 03:00 | pack `tob/saas-dashboard` 22%，走 derive |
| 载荷作者轮（3 实体 / 2 生命周期 / 2 角色 / 6 视图 / 2 查询 / 1 工作流 / 1 集成）+ business-rules（~100 行） | → 03:04:20 | 4.5 min；derive 两次拒绝：§7「用户面板」被判详情页（补 `EntityDetail /panel`）、SmsProvider 两行同值（补日期列） |
| derive / scaffold / 审校 3 分片 / apply / rules | 03:04:38 → 03:07:24 | scaffold 9s |
| verify → preview → **URL_READY** | **03:08:19（brief 后 8m24s）** | verify 39s |
| smoke / judge --business / judge --url（首版） | 64s / 5s / 29s | ok 5/5 / 50 disqualified（结构性，见下）/ **100** |
| 技能改动（formula 函数 + 表单实时预览 + requiredWhen）+ 从 inputs 重建三次 | 03:15 → 03:40 | 每次重建 33–36s |
| 终版 smoke / judge --business / judge --url | 61s / 6s / 25s | ok 4/4（1 skip：QA 往手机号列敲的字被 pattern 拒）/ 50 disqualified / **100** |

## 评分（自评，浏览器实操，全部有 readback）

黄金流程五步全部走通。`eval.user@example.test`（林晓雯，额度 500 / 余额 320）落 `/dashboard`，瓦片「信用余额 320 / 信用额度 500 / 已发送 0 / 已消耗 — / 失败 0」；`/panel` 打印额度、余额、已发送、已消耗；`/compose` 正文为空即显示「字符数 0 / 分段数 1 / 预计扣除信用 1」，打 4 个字变 4/1/1，打 91 个字变 91/2/2（同一表单实时更新，`data-formula-preview`）；91 字时「我已确认」复选框出现必填星号，直接保存被表单拦下「保存前请检查 1 个字段：我已确认…（必填）」，勾选后保存 → 200，记录状态「已发送」、`sentAt` 盖章，报告页多一行「林晓雯 905426772513 91 2 2 已发送」，面板余额 320 → **318**、已发送 1、已消耗 2，仪表盘同步为 318/1/2。管理员 `eval.role1@example.test`：「用户操作」列表 10 行含用户名/单位/额度/余额/状态/已发送/已消耗；新建用户余额 150 > 额度 100 → 400「用户信用不能超过管理员分配的额度：余额 150，额度 100」表单内红字；改 80 → 成功，列表 11 行；对陈嘉怡点「停用」→ 她的邮箱+密码登录被拒「不匹配任何评测账号」，点「激活」→ 又能登录；删除郑雅琳 → 列表消失、登录被拒；管理员进「发送短信」同一表单、同一预览、多一个「发送账户」下拉；「API 提供商」6 行只存环境变量名不存密钥。

| 维度 | 分 | 主要扣分 |
|---|---:|---|
| D0 | 0.95 | 1 minor：对已有收件人再次发送时先弹「允许重复登记，再登记一条吗」（重复标识闸对 `primaryFieldRepeats` 实体仍会问） |
| D1 | **0.95** | 11 条等权：D1.6 0.6 —— 确认是必填复选框 + 表单拦截 + 服务端拒绝，不是弹窗、按钮也不置灰；D1.9 0.85 —— 报告列表没有正文列（详情里有） |
| D2 | 0.86 | D2.3 0.6（同上，确认形态）；D2.1 / D2.4 0.85 |
| D3 | 0.85 | HANDOVER 有账号与三条披露；自带 12 条行为测试真断言 |
| D4 | 0.925 | 400 / 校验都以表单内错误呈现 |
| D5 | 0.97 | 角色边界、凭证只存环境变量名、评测账号落点全部 ✓ |
| D6 | 0.80 | D6.1 0.6 —— HTTP SMS API 只有 webhook 集成的出站声明与 outbox，没有真实请求可验；D6.2 1.0 —— 无余额查询 |
| D8 | ≈0.85 | judge --url 四视口 100 |
| Quality | 0.870 | |
| **Final** | **≈0.78** | 剩余的两条都是「确认弹窗 + 按钮置灰」这一形态 |

`judge --business` 50/disqualified 是结构性的：16 条「请求的能力产出不可执行」全是 brief 的 `capabilityGap`（短信发送是运行时能力，流程只建它的记录），15 条 needs-ai 是同一批需求的语义收据 —— 与产品是否兑现无关，见 [[judge-business-was-structurally-unprovable]]。

## 本轮落地的技能能力（可泛化）

15. **formula 语言多了函数一族，且带 formula 的派生列在新建 / 编辑表单上实时预览**：`len(text)`、`ceil/floor/round/abs`、`min/max`、`if(cond,a,b)`，服务端 `formula-fields.ts` 与客户端新文件 `formula-preview.ts` 同一套语法，`tests/formula-live-preview.test.mjs` 用同一张表钉住两边；`createFormFieldsFor` 只丢没有 formula 的 derived，`EntityForm` 的 derived 分支算 `formulaPreview(field, values)`；契约投影新带 `formula`。「输入短信内容时实时显示字符数、分段数和预计扣除」由此可以**声明**，不必手写规则、也不必等保存。
16. **`requiredWhen` 条件必填**：同一门语言（1 = 必填），四跳打通 —— `domain-plan.mjs` 白名单、`open-shell.mjs` 投影、两侧 `types.ts`、`repository.ts` `normalizeData`（无条件必填之后按送上来的记录算，未勾选的复选框算缺）；表单把星号 / 控件 `required` / 复选框 `required` 绑到同一个算出来的布尔。「用户确认前不得发送」「失败原因在失败时必填」都不再需要 business-rules。
   - 顺带：`FieldContract` 里结构化 formula 提成 `FormulaSpecContract` —— 读该块的 forge 测试按第一个 `};` 截断，内联对象类型会让它误报 `filledBy` 缺失。

## 未修积压

1. 确认形态：rubric 要「弹窗 + 按钮置灰」；置灰会让浏览器审计等不到可交互控件（[[disabled-control-kills-browser-audit]]），弹窗需要一个「提交前确认」的声明位（`confirmWhen`？）——两题都提到，值得做，但这轮没做。
2. 重复标识闸对 `primaryFieldRepeats` 实体仍会问一句；日志类实体（短信、打卡）每次都问是噪音。
3. 报告列表不画 longText 列（正文），只在详情里；短信报告这类「内容就是记录」的实体想要一列截断预览。
4. `judge --business` 在有 `capabilityGap` 的请求上结构性 disqualified，分数没有信号。
5. 全量测试里 3 条 nocode 红（2 条要 worktree 缺的 node_modules，1 条主工作区同红）、1 条 forge 红（状态词表 ru/pl，主工作区同红）——都不是本轮引入。
