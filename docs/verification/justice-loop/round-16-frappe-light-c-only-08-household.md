# Round 16 — frappe-light-c-only-08 Household Expense Tracker（家庭开支追踪）

- 状态：已完成一轮（盲测生成 → redomain → 手写计划种子 → 规则+测试 → 门链 → 评分），2026-09-05
- 运行根：`/tmp/j16`（http://127.0.0.1:4329；`eval.owner@household.example.test` / `eval.member@household.example.test` / `eval.admin@household.example.test`，口令 `EvalOnly!2026`）
- 协议：盲测；Stage2 Schema 1.9
- 选题理由：未跑过、未被占用；ISG/TAOS/俱乐部油漆店在筛查时已被同伴占用；BVS 要 Supabase+Asaas，Ja Era 要真实注册

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery / draft | 21:13:04 → 21:13:05 | 1s；`--draft` 9 个实体各 1 个字段 |
| 载荷作者轮（9 实体 / 4 生命周期 / 3 角色 / 12 视图 / 1 命令工作流） | → 21:15:19 | 2.2 min |
| derive#1 被 `NOCODE_PAYMENT_GATEWAY_UNWIRED` 挡：请求里的「类似 Linear、Notion、**Stripe Dashboard** 和 Arc Browser 的产品感」被读成收款需求 | 21:15:19 | 技能修复 1 |
| derive#2（`--allow-unwired-payment`）/ scaffold / fixtures / verify | 1s / 15s / 1s / 31s | |
| **URL_READY** | **21:16:48（brief 后 3m44s）** | |
| redomain（粘贴短信实体 + 审核后生成支出工作流 + 月度报告） | 16s | |
| 手写计划种子（1 家庭 / 5 成员 / 8 默认类别 / 10 供应商 / 23 笔支出 7–9 月 / 6 预算 / 4 收据 / 7 通知 / 8 活动 / 4 短信） | → 21:23 | 分片只有 2 笔支出（照片池 7 张） |
| business-rules.ts + 4 条 vitest | → 21:23 |
| 最终四门 | 21:32 → 21:36 | verify ok（fixtures 门先后因 `planning-response.json` 残留与收据图片重复各挡一次，手写计划要自己清掉 `--review` 写的文件、图片按池子全部铺满）/ smoke 10/10 / judge --business 40 disqualified（12 条 needs-ai 全是 Gemini/OCR/PWA/离线一族，结构上不可证；1 条 outcome 缺）/ judge --url 86（均值 98；三张表单页在 390/320 的 hierarchy 与报告页 fill 各扣一次，见积压 4） | 预算已用自动汇总/≥80% 接近上限/超支通知所有者、大额购买通知、活动流、成员只改自己、短信/收据本地解析只填建议列、审核后才生成支出 |

## 评分（Stage2 1.9；证据 = API 读回 14/15、vitest 4/4、真浏览器截图）

黄金流程：owner/member/admin 三账号登录落 `/dashboard`（错口令被拒）→ 首页 本月总支出 ¥6,063.50 / 支出笔数 / 平均单笔 / 上传收据 / 待审核 / 已超支预算 + 待办与经营日历 → 手动添加费用（表单页）→ 费用管理（搜索/筛选/导出 CSV/Excel/PDF/批量）→ 粘贴短信：本地规则识别金额/日期/供应商填建议列、置信度 90–100%，**不自动生成支出**，「审核并生成支出」后才多出一笔待审核支出 → 预算：已用/剩余/已用比例/月末预估自动算，大额支出后转「已超支」并给所有者发「预算超支」「大额购买」通知，活动流多一条 → 成员改别人的支出 403 → 报告页按月合计与「下载报表 PDF」→ 375px 无溢出、默认浅色、可切深色。

| 维度 | 分 | 逐条 |
|---|---|---|
| D0 | 0.95 | 1 minor：成员对 Expense 的读被 derive 收窄成「只看自己」，成员首页「本月总支出」只算自己（请求写的是「查看家庭统计信息」） |
| D1 | **0.61** | D1.1 纯前端边界 0.3、D1.2 本地 JSON 0.3（全栈交付，数据在 SQLite；「模拟数据」有标识）；D1.3 摘要 0.7（缺日均/周均/最大类别/最大商户）；D1.4 近期支出 0.7（经营日历与列表，无缩略图列）；D1.5 1.0（查看/编辑/删除/复制）；D1.6 收据文件 0.7（图片上传有，PDF/HEIC/拖放未验）；D1.7 短信 1.0；D1.8 1.0；D1.9 0.85（归档布尔有，归档后仍可选）；D1.10 0.85（搜索/筛选/导出/批量删除有，批量编辑无）；D1.11 0.7（月度报告+PDF，季度/年度/自定义无，CSV/Excel 在列表）；D1.12 0.6（页内搜索非全局）；D1.13 0.6（家庭与设置有货币/名称/语言/通知偏好，主题在侧栏，AI 偏好无）；D1.14 1.0 |
| D2 | 0.83 | D2.1 快速入口 0.7（侧栏三入口，首页无三个大按钮）；D2.2 0.85；D2.3 0.85；D2.4 1.0；D2.5 1.0 |
| D3 | 0.77 | D3.1 指定前端栈 0.3（React/TS/Vite/Tailwind/TanStack Query/Zod 有，非 Cloudflare Workers 纯前端）；D3.2 1.0；D3.3 1.0 |
| D4 | 0.78 | D4.1 离线/PWA 0.3；D4.2 1.0；D4.3 1.0；D4.4 0.85 |
| D5 | 1.0 | 虚构数据有标识、无泄密、非法输入拒绝、账号落点 |
| D6 | 0.83 | D6.1 收据审阅后保存 0.6（收据实体有识别文本与状态，但从收据到支出要手动建）；D6.2 短信审阅后保存 1.0；D6.3 预算计算与预警 0.9 |
| D8 | 0.82 | |
| Quality | 0.84 | 0.20×0.83+0.15×0.77+0.18×0.78+0.12×1.0+0.20×0.83+0.15×0.82 |
| **Final** | **≈0.49** | 0.61 × 0.84 × 0.95 |

天花板说明：这份 rubric 的 D1.1/D1.2/D3.1/D4.1 是「第一阶段纯前端 + 本地 JSON + Cloudflare Workers + PWA」口径（来自原始需求 R002/R004/R021/R029），我读到的请求正文只写「响应式 Web 应用」「使用模拟/本地 JSON 数据」；全栈交付在这四条上封顶 0.3。按请求正文能做到的上限约 0.65。

## 技能修复（worktree `justice-r14` 续用）

1. **设计参照里的 Stripe 不是收款需求**（`payment-gateway.mjs namedGateways`）：网关名后面紧跟 Dashboard/UI/风格/式/设计/界面，或前 16 字内有 类似/像/如同/参照/参考/风格/like/similar/inspired，都视为设计参照；「用 Stripe 收款」照旧拦。测试 +2。

## 积压

1. `extend` 只认 entity/view/action/query/workflow/role，`documents` 单独发被拒「nothing to add」——想给 pdf-lib 一个版式只能 redomain（本轮未做，交付说明写明）。
2. 派生成员对 Expense 的读授权被 derive 收窄成 `record.spender == user.subjectId`（载荷写的是全读）；成员首页「本月总支出」因此只算自己的，与「查看家庭统计信息」相悖，未追。
3. 照片池 7 张把支出种子压到 2 条；手写计划绕过，生成器侧未改。
4. `judge --url` 对 EntityForm 页在移动端报 hierarchy、对 `systemResource: report` 的视图报「0 record(s) rendered」（报告页画的是月度合计表不是记录）；两条都是判据对页面形态的误读，未追。
