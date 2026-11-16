# Round 29 · complex-saas-19 · AdvTech SaaS 客服系统（pt-BR）

试题：`temp/justice/complex-saas-19__AdvTech_SaaS客服系统.txt`（PRD 2467 字，rubric 34 条，D1 11 条）。
盲做：URL 出来之前没有读 rubric。产品语言葡萄牙语（brief 判定 pt-BR），15 实体 / 18 视图 / 5 角色 / 1 报表 / 2 文档 / 4 命令工作流。

## 时间线（brief → URL 15m20s）

| 阶段 | 用时 | 说明 |
| --- | --- | --- |
| brief / delivery / derive | 3s | 行业包只覆盖 18%；derive 首跑被 `POST /api/users` 那句挡住，`--allow-trpc-only-api` 重跑；工作流建 CallRecord 缺必填 prompt → 放宽 |
| scaffold | 12s | |
| fixtures / 审校脚本（葡语） | ~3 min | 12 家巴西企业、CNPJ、三种角色、线索六态、工单五态、订阅四态 |
| 业务规则 + 验收测试 | ~5 min | 两次 400 逼出两次 redomain（见下） |
| verify / preview | 28s / 30s | 首次 verify 被生成的行为测试挡住（CNPJ 唯一规则，见生成器缺陷 2） |
| smoke / judge --url / judge --business | 58s / 109s / 12s | ok / 100 / 75 disqualified（6 条 needs-ai） |

之后：绑定 6 条验收回执 → judge --business 100/good；三次优化 redomain（报表 500、仪表板月度指标、计数列格式）。最终：verify ok、smoke ok、judge --url 100（4 视口）、judge --business 100/good（48/48 proved）、handover 生成、浏览器无 4xx/5xx。

## 按 rubric 自评（D1 × Quality × D0）

D1（11 条等权）：管理员建账户并分配角色 0.6（建得了，但新账户不能自己登录）、RBAC 三角色 1、实时聊天 0.3（只有会话记录页）、呼叫代理工作流 0.6（ligação 自动生成排程通话、结束即标记转录，无真实电话）、Harvey 语音 0、订阅支付 0.6（计划/订阅/支付台账，支付批准即激活，无网关）、Telegram 0、APK 0、Azure 监控通知 0.6、余额/任务通知 0、可启动 1 → **4.7/11 = 0.43**。
Quality：D2 1.0、D3 1.0、D4 0.925、D5 1.0、D6 0.3（Harvey 0 / 呼叫代理 0.6）、D8 ≈0.9 → **0.83**。D0 = 1。
**估算总分 ≈ 0.36**。天花板题：11 条里 5 条是语音合成、APK、Telegram、实时聊天、推送通知，任何契约都声明不出来。

## 这一轮暴露并修掉的生成器缺陷

1. **报表 `aggregate: count` 直接 500**（adapter `period-report.ts`）。source 不带 `field` 就走到 `valueOf(undefined)`，整张月报 500，页面只剩年份选择器，静态门全绿。加 `aggregate: 'count'`（按期计数）、缺 field 报错点名，服务端给列标 `kind`，`period-report-view.tsx` 把计数列按数字格式化（之前印成 R$ 12,00）。测试：`period-report.test.mjs`。
2. **生成的行为测试认不出 `rules.validation` 的唯一列**（`compile-database-provider.mjs`）。编译计划把规则拼成 `{kind:'rule', group:'validation', definition:{type:'validation'}}`，而 `uniqueColumnsOf` 只看 `policy.kind==='validation'`，于是 CNPJ 原样进了两次探针，被契约自己的唯一规则 409。测试：`generated-probe-values-obey-field-types.test.mjs`。

## 载荷层踩到的坑（未改生成器）

- 关系字段叫 `owner` 会被 `applyCreateAuthorityFields` 盖成操作者 id，指向 Member 的关系立刻 400「owner: reference is unavailable」——改名 `responsible`。
- 客户角色读不到 Account/Workspace，工单上这两列必填就让表单永远提交不了：改为可空，afterCreate 从客户档案补齐（并拒绝没有客户的工单）。
- 客户评测账号要靠种子里一行 Customer.email = `eval.role2@example.test` 才绑得上 subject。
- 导航条目限定角色而视图无实体会被 contract-defects 拦；给报表视图加 `entities` 后限定就成了权限判断。

## 测试

- new-sKills：1374/1374（后台串行）。
- nocode：3248/3420；9 红中 2 条基线（playwright-core 位置、loadChromium），7 条是 rebase 前 worktree 上游那份测试引用未定义的 `scopeIdentityActor`，主工作区最新版本同文件 26/27，剩下那条「repository 不再自带第二份分支结构」（数到 4 处 scopedGrantAllows）来自同伴的 repository.ts 改动，与本轮无关。
- 产品：verify 全绿；vitest 6/6；smoke ok；judge --url 100；judge --business 100。

输入归档：`docs/verification/justice-loop/inputs/complex-saas-19-advtech/`。
