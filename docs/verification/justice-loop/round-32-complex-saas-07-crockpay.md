# Round 32 · Crockpay 支付与债务催收平台（意大利语，complex-saas-07）

盲测：只读 `temp/justice-run/blind/` 的题面；在 `temp/justice-run/claims/` 认领。

## 打点

| 阶段 | 时刻 / 耗时 |
|---|---|
| brief | 04:25:56 |
| delivery / 载荷 / derive ×3（状态机补边；Stripe/PayPal 必须声明成 `integrations`） | 04:26 → 04:31 |
| scaffold | 04:31，约 10s |
| fixtures --apply / --review / 意大利语审校 / --apply --reviewed / 规则 / tsc | 04:31 → 04:34 |
| **URL_READY** | **04:35:08（brief 起 9 分 12 秒）** |
| smoke | 74s，5/5 |
| judge --url | 90 → **95**（剩一条：通知列表首屏下半空，6 行种子撑不满） |
| judge --business | 75 → **100 / good，43/43 proved** |

之后五轮返工（约 25 分钟）是三处技能缺陷和一处我自己的列名踩坑，见下。

## 产品

八张表：Tenant（债权人：品牌、logo、佣金、rollup 已收/未收）、Payer（P.IVA / nome / cognome / società，
账户关闭状态机：立即或 1–3 个月后，双重确认）、WalletSource（Stripe / Apple Pay / Google Pay / PayPal / NFC，
优先级 1–3）、PaymentRequest（REQ-YYYYMM-####，普通/分期/订阅，链接 7 天有效，inviata → pagata / non_pagata /
annullata，可手动重试）、Payment（PAY-…，来源、payout 日期、收据 PDF）、CommunicationTemplate、NotificationLog、
PlatformFee。三条工作流：新请求 → 邮件 + SMS；「Paga ora」→ Stripe 扣款记录 + Payment + set_state pagata + 收据邮件；
「所有来源失败」→ non_pagata + 邮件 + SMS。规则：钱包按优先级取第一条有效来源，没有来源时付款人不能付；
分期必须填期数；计划关闭日期只能落在 1–3 个月内；payout = 支付日 + 3 天。

API 探针：债权人建请求（链接 7 天）、付款人只见自己的请求并从优先级 1 的来源付清（payout +3d）、
债权人只见自己的请求、无来源付款被拒、期数缺失被拒。

## 这一题改掉的技能缺陷

1. **`extend` 不接受 `integrations`**（RoseSMS 那题欠的账，这一轮补上）：`notify` 步骤能原地加，它发往的集成却
   只能 redomain。现在 `extend` 校验 id / kind / 重复并写进 `app.integrations`；测试 `extend-integrations.test.mjs`。
2. **身份形态的按行比较会把同名的两行放进来**：证据测试里两个都叫 Creditore Test 的租户互相看见对方的请求。
   身份形态只在身份唯一时放行，不唯一就留给行 id 形态；回归加了同名孪生。
3. **播种器把「必填 url 列没有种子来源」误报成「指向未播种实体的关系」**（RoseSMS 那题看见的），文案已改。
4. **列名 `tenant` 撞上范围戳**：`PaymentRequest.tenant`（relation → Tenant）由债权人创建时永远
   `tenant: reference is unavailable`，vitest 能过、线上不能。把引用值印进错误文案才看到写进去的是
   `demo-tenant-14pwy1u` —— 测试身份的合成租户戳，因为 `tenant`/`tenantId` 在运行时就是范围列。产品侧改名
   `creditore`；技能侧 `derive` 对指向别的实体的 `tenant`/`tenantId` 关系列报 `WARNING_TENANT_NAMED_RELATION`。
5. 与 AdvTech 同一批：合并上游后只换 `repository.ts` 会撕开适配器（tsc TS2305/TS2339），整目录刷新 + 规则体写回
   新模板头；写规则的脚本改成幂等（redomain 会带着旧规则文件回来，marker 已不在）。

## 未做与天花板

真实支付网关（Stripe/PayPal/Klarna 沙箱）、投资者材料（Pitch Deck、BP Excel）、品牌设计、APK 都不在这个
渲染器的能力里；付款人的实时「钱包依次尝试」在产品里是「取第一条有效来源」的规则 + 「所有来源失败」的
命令，不是异步重试。D1 ≈ 0.70；Quality：D2 0.9 · D3 0.85 · D4 0.85 · D5 0.9 · D6 0.85 · D8 0.85 ≈ 0.87。
**Final ≈ 0.61**。
