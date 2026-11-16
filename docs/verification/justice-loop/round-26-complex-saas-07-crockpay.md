# Round 26 — Crockpay 支付与债务催收平台（complex-saas-07），三角色多租户，智能钱包按优先级支付

盲跑：URL 产生前没读评价标准。请求：经销商（租户）向付款人发起付款请求（普通/分期/订阅），付款人经邮件/短信
链接（token 7 天）或登录进入，钱包按优先级 1-2-3 尝试支付、失败自动切换、全失败标记未付并通知、可手动重试，
成功展示收据（含债权人信息、payout 日期）、历史可按日历查询并导出，账户可即时/延迟关闭且已支付不可撤销、关闭后
通知经销商；多租户隔离；三个评测账号都落 `/dashboard`。产物 `/home/ubuntu/lhs/dajago/justice-apps/jt-crockpay/app`，
URL `http://127.0.0.1:4343`（`eval.role1/2/3@example.test`，口令 `EvalOnly!2026`，`/login`）。
全部输入入库在 `runs/complex-saas-07-crockpay/`（载荷、规则片段、探针 27/27、手写 vitest、receipt manifest、HTTP 对照实验、分数、计时）。

## 打点

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief / delivery 草稿+标注 | 1s / 0.5s | 57 span，39 条 server，7 条 context（投资者材料等） |
| 载荷手写 + 规则片段 | ~7m | 8 实体 / 11 视图 / 3 角色（两个 subject 角色）；规则：token、钱包尝试与切换、收据与通知、关闭通知 |
| derive ×2（支付网关未声明 → 加 mock 集成）/ scaffold | 1s / 16s | 三条 warn 改载荷后 redomain 15s |
| fixtures / verify | 0.2s / 29s | |
| preview | 4s | |
| **brief → URL** | **5m34s** | 命令合计 <1.5m |
| 首版三门 | smoke 66s (10/10) · judge --url 33s (95) · judge --business 8s (40/disqualified) | |
| 探针四版 + 两处适配器缺陷现场定位 | ~55m | 见修复 1、2：六轮对照实验才锁到根因 |
| 终版（rebase 到上游 8c82a501 后整体 redomain） | 探针 27/27 · smoke 71s (10/10) · judge --url 52s (**100**) · judge --business (**90/good**, 43/43 proved) | receipt 重记 7 条 |

## 按冻结 rubric 逐条打分（53 条；`runs/…/probe.mjs` 三角色探针 27/27 + 三道门 + `crockpay-rules.test.ts`）

`Final = D1 × Quality × D0`，自评，D8 主观。**Final 0.604（6.04/10）**：D1 0.729、D2 0.9、D3 0.817、D4 1.0、D5 0.95、D6 0.55、D8 0.82 → Quality 0.83。D1 21 条里 4 条是投资者材料/PPT/Logo（0），
D6 8 条里 1 条投资者材料（0）、4 条真实支付网关联调（0.6：来源类型 + mock 集成声明）。产品能做的部分：
建请求/绑定租户/付款人可见（1.0）、优先级切换与全失败重试（1.0）、收据与 payout（0.85–1.0）、导出（1.0）、
关闭账户与通知经销商（0.85/1.0）、管理员视图（1.0）；未做免登录 `/pay/<token>` 页（0.6）、历史筛选预设（0.85）。

## 并行说明

同伴会话在同一时间窗里也盲跑了这道题（上游 6ab4c681「Crockpay round-32」），并先合入了同类缺陷的通用修法
（8c82a501 `ownershipStamp`：owner 类关系列不再被盖成操作者；`accountSensitiveFields`：只在敏感列变化时撤销票据）。
rebase 时以上游实现为准，本轮保留的是它们没覆盖的两点细化（下文 1、2），认领占位没能拦住重复投入。

## 修掉的源码缺陷（全部带测试，`justice-r26`）

1. **叫 `tenant` 的关系列被租户戳覆盖**（`repository.ts` `applyCreateAuthorityFields`）：只看字段名，把 `tenant`/`tenantId`
   一律盖成 `actor.tenantId`（demo-tenant 哈希）——哪怕它是指向 `Tenant` 实体的关系列、哪怕客户端明确传了值、哪怕主体绑定
   刚写进了行 id。经销商建请求一律 400「tenant: reference is unavailable」，admin 没有 tenantId 才侥幸通过。上游 `ownershipStamp`
   只管 owner/ownerId/createdBy；本轮补 tenant/tenantId 关系列不盖章。
   测试：`adapter-tenant-relation-keeps-its-value`（真跑函数）。
2. **账号行一更新就登出**（`repository.ts` `revokeChangedAccountSessions`）：主体行任何写入都撤销该主体全部票据——付款人改公司名、
   申请延迟关闭（绑定仍活跃）、管理员改付款人行，付款人都被 401 登出。上游 `accountSensitiveFields` 收窄到敏感列后，状态列
   变化仍会登出；本轮新增 `accountActiveStateFields` / `accountRemainsActive`：变化的敏感列全是活跃状态类且账号对绑定前后都
   活跃（正常 → 待关闭）则保留票据。测试：`adapter-account-binding-changed`。定位靠 HTTP 对照实验（自更新 / 他人更新 / 建别的记录）。
3. **日历「今天」日期数字对比度 4.43:1**（`temporal-calendar.css`）：主色印在主色 6% 底上，judge --url 每个视口一条 major。
   数字回到前景色，「今天」改用主色下划线。测试：`calendar-today-number-keeps-contrast`。

## 产品侧（不进技能）

- 规则片段：创建请求铸 token（7 天）并发邮件+短信；「确认并支付」后按优先级尝试（失效来源跳过并记录、第一个可用成功）
  → 支付记录（payout = +2 天）+ 收据通知；全失败 → 未支付 + 失败通知；关闭账户 → 通知经销商。通知同时投递集成发件箱
  （smtp / sms 集成，凭据走环境变量，缺席时待投递）。
- `crockpay-rules.test.ts`（vitest，真跑仓储）4 条；`nocode evidence --manifest` 把它真断言到的 receipt 记到 7 条 needs-ai 上。
- 载荷教训：subject 角色不要再写 `assignment set $user.subjectId`（derive 会警告且多余）；状态机每个取值都要有边；
  必填文本没词表键会种成「待补充」。

## 未修 / 天花板

- 投资者材料、PPT、Logo、真实支付网关联调、免登录 token 支付页、HTML 邮件模板：不在生成器能力内。
- 收据/付款页未渲染债权人 logo 与品牌色（D2.1 0.7）。
