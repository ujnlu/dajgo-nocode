# Round 33 · XITT 旅游预订平台（德语，complex-saas-09）

盲测：只读 `temp/justice-run/blind/` 的题面；在 `temp/justice-run/claims/` 认领。

## 打点

| 阶段 | 时刻 / 耗时 |
|---|---|
| brief | 04:52:50 |
| delivery / 载荷 / derive ×3（`--allow-trpc-only-api --allow-unwired-payment --allow-flattened-journey`；`languages` 必须声明；知识句不得点名 DeltaPax） | 04:53 → 05:04 |
| scaffold / fixtures --apply / --review / 12 张表的德语审校 / --apply --reviewed / 规则 / tsc | 05:04 → 05:09 |
| verify #1 | 04:59 → 05:10，约 30s |
| **URL_READY** | **05:10:32（brief 起 17 分 42 秒）** |
| smoke | 108s，4/4 pass，1 skip（引用计数规则拒绝删除酒店） |
| judge --url | **90**（9 条：目的地首屏下半空、`stornogrund` 在客户/代理详情的关联表里整列空） |
| judge --business | 65 → **90 / good，23/23 proved**（两条 EU261/合规行绑定 `reisen.acceptance.test.ts`） |

一次通过，没有返工；API 探针 15 条全对。

## 产品

12 张表：Destination、Hotel、Flight（planmäßig → geändert (EU261) / annulliert，改动必填提示）、TravelPackage
（`marge = preisProPerson - einkaufspreis` 公式列，Last-Minute 标记）、Customer、Agency（B2B，佣金 %）、
Booking（XITT-YYYYMM-####，角色绑定：b2c 绑 customer，b2b 绑 agency，`actorFields` 各一；angefragt → bestätigt →
bezahlt → abgeschlossen / storniert）、Invoice（RE-YYYY-#####，§25 UStG 边际税基与「Sonderregelung für
Reiseleistungen」提示）、Payment（PayPal/Stripe/Klarna 沙箱标记）、SupportTicket（SLA 按优先级）、SupplierStatus
（DOEL/DeltaPax/支付网关 SOAP/REST 监控）、Faq/Magazin。四条工作流：预订 → 确认邮件；「Rechnung erstellen」→
create Invoice + 邮件；「EU261-Hinweis versenden」→ 邮件；支付 → 网关沙箱 webhook。规则：佣金 = 总价 × 代理佣金率；
返程不得早于出发；发票从预订取客户/边际并打 §25 标记；SLA 缺省按优先级。

## 承认的降级

`NOCODE_STRUCTURAL_VIEW_GAP`：请求要的是搜索 → 结果 → 房型 → 航班 → 附加 → 客户 → 支付 → 确认的**漏斗**，
这个渲染器只有记录集合的 16 种形态；本轮以 `--allow-flattened-journey` 把它降成「一张预订表单 + 状态机」，
并把这个决定写进交付说明。同样承认：真实 .NET/SOAP 后端、DOEL/DeltaPax 真实接入、CI/CD、Hetzner 部署、
APK 都不在能力里。

## 这一题没有新的技能改动

前两题（AdvTech、Crockpay）修掉的四处 —— 行 id 形态授权、规则派单豁免、身份唯一性守卫、整目录刷新适配器 ——
在这一题上全部一次通过；`languages` 与 `--allow-flattened-journey` 两道门都按设计报出，没有需要改的判据。

## 自评

D1 ≈ 0.62（漏斗降级、真实供应商/支付/部署不在）；Quality：D2 0.85 · D3 0.85 · D4 0.85 · D5 0.9 · D6 0.85 ·
D8 0.85 ≈ 0.86。**Final ≈ 0.53**。
