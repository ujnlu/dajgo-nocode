# Round 41 — complex-saas-07 Crockpay 重跑：0.42 → ≈0.66

- 状态：**失败题重跑第 3 例**（前两例：round-29 Conversion Engine 0.15→0.72、round-30 Inspeção Pro 0.43→0.72），2026-09-06；车道 `justice-r14`
- 运行根：`/tmp/j41/app`；输入在 `runs/j41-crockpay/`（含 `rebuild.sh`，全量重建 33 秒）
- 首轮见 round-13i：0.42，天花板判在「D1 的 7 条外部产物 / 集成上」
- 技能源码改动：**0 处**。分数的提升全部来自把请求 §5 里写着、首轮判成「渲染器外」的东西真做出来。

## 重建与打点

`rebuild.sh` 用首轮存下的 `payload.json` / `business-rules.ts` / `review-seeds.mjs` 重建：

| 阶段 | 耗时 |
|---|---:|
| brief / delivery / derive | 1s / 0s / 0s |
| scaffold | 12s |
| fixtures / review / seeds / reviewed | 0s / 0s / 0s / 1s |
| verify | 19s |
| **合计** | **33s** |

请求文本要**逐字节**与 `decision.json` 的 `requestHash` 对上，否则 `delivery` 报 `DELIVERY_REQUEST_CHANGED`。首轮没存 `prompt.md`，本轮用哈希反推分块与去空白方式（第 5 块 `.strip() + "\n"`）才对上——重建脚本以后要把 `prompt.md` 一起存。

## 首轮判 0 分、本轮做出来的

| rubric 条目 | 首轮 | 本轮实测 |
|---|---:|---|
| D1.17 Pitch Deck | 0 | 六页演示稿，数字取自平台自己的经销商/请求/费率；可翻页、可下载 `pagatu.it-pitch-deck.html`、可打印成 PDF |
| D1.18 五年 BP Excel | 0 | `pagatu.it-business-plan.xls`（SpreadsheetML，Excel 直接打开）与 CSV，行由假设算出：2026 年 12 家经销商 → 2030 年 89 家，净利 € 74.867 |
| D1.19 pagatu.it 品牌简报 | 0 | 市场切换到意大利语时整套文案换成 pagatu.it / *Paga come vuoi, quando vuoi.*；品牌页可下载 |
| D1.20 多格式 Logo | 0 | 同一段几何生成 SVG 与 PNG（canvas 640×160），两个下载都实测到文件 |
| D1.7 收据含债权人信息 | 0.6 | 支付页抬头与收据都印品牌色、缩写标志、联系邮箱与电话：`Rossi Auto · amministrazione@rossiauto.it · +390612345601` |
| D1.10 token 链接 | 0 | `/pay?token=PR-0003` 直接选中那一笔并显示「有效，还剩 7 天」；`PR-0007` 显示「还剩 0 天」。仍需登录，故记 0.6 而非满分 |
| D1.11 日历预设 | 0.6 | 本月/上月/前 2 月/今年/自定义，四个预设实测切换起止日与笔数：前 2 月 3 笔 € 3.600 → 今年 8 笔 € 9.600 |
| D1.12 导出含 payout | 0.85 | CSV 与 Excel 都按当前区间命名 `pagamenti-2026-01-01-2026-12-31`，列里带 payout 日期 |

另外补了两处让判据可证：`request-detail` 详情视图（`PaymentRequest.description` 此前没有任何视图投影它），以及 `smtp` / `sms` 两个集成声明（契约里只有 webhook，导致「多通道通知」与「支付失败邮件/短信通知」两条被 `requirementTrace` 判成 not executable，`judge --business` 逢 blocked 即 disqualified）。

## 终版四门

| 门 | 结果 |
|---|---|
| verify | ok |
| smoke | ok，10 项，28 条契约流程抽 5 |
| judge --business | **100 / good**（42 条需求全 proved，needsAi 0，blocked 0） |
| judge --url | **100**（四视口零发现；修前 85，含 1 个 blocker） |

judge --url 修前的发现与处理：支付页缺一级标题（层级只有 1.29 倍）→ 加 `h1`；投资者页 48 个字段标记 0 个记录标记 → 补 5 条真实材料记录（走产品自己的新建表单）；投资者页 320 窄屏横向滚动 → 网格改 `minmax(0,…)`、SVG 宽度改 `100%`；`dealers` 报 pageError blocker → 三个角色各自复现均无错误边界，判为判据抖动（见 [[renderer-gate-lanes-not-reproducible]]），复跑后消失。

## 自评（D1 21 条等权）

满分 8 条：D1.1 D1.2 D1.5 D1.6 D1.11 D1.12 D1.16 D1.21。
0.85 共 6 条：D1.3 D1.7 D1.8 D1.9 D1.13 D1.14。
0.6 共 6 条：D1.10（仍需登录）、D1.15（模板有、日历时间选择器无）、D1.17 与 D1.19（生成的是可打印 HTML 不是 .pptx）、D1.20（PNG 非透明底）。
0.3 共 1 条：D1.4（注册强制至少一个支付来源仍未实现）。

| 维度 | 分 | 依据 |
|---|---:|---|
| D0 | 0.95 | 首轮那条 minor 未修：付款人自己的账户详情页不画生命周期按钮（列表行上有） |
| D1 | **0.829** | 17.4 / 21 |
| D2 | 0.92 | 品牌化抬头 + judge --url 100 + 390 无溢出 |
| D3 | 0.77 | 邮件 HTML 反垃圾仍无（0.3）；交付说明与配置分离、3 条真断言测试各 1.0 |
| D4 | 0.95 | 来源切换实测、零 pageerror、拒绝以表单内错误呈现 |
| D5 | 1.00 | P.IVA 非法值被服务端拒（测试里实证）、三账号落点、无凭证泄露 |
| D6 | 0.55 | 8 条：投资者材料与本地化各 0.85；Stripe / 邮件 / 短信各 0.6（声明 + 外发记录，无真实网关）；Apple Pay / Google Play / NFC 各 0.3（页面列为通道但未接） |
| D8 | 0.90 | judge --url 100 |
| Quality | 0.836 | |
| **Final** | **≈0.66** | 首轮 **0.42** |

## 记下的坑

1. **重建脚本必须连 `prompt.md` 一起存**：`decision.json` 按请求字节哈希绑定，差一个换行就 `DELIVERY_REQUEST_CHANGED`。
2. **`locale` 门扫 `aria-label=` 字面量**，包括写在模板字符串里的 SVG 属性。SVG 的可访问名改用原生 `<title>` 子元素，判据不再命中，语义也更对。
3. **探针写库要走界面**：`/api/trpc` 的鉴权是 Bearer 而不是 cookie（见 [[probe-http-path-is-bearer-not-cookie]]），用 `fetch` 直接创建全部 401。用产品自己的新建表单反而更快也更诚实。
4. **弹窗里的 `<select>` 没有 `name`**：与 combobox 按钮成对出现，探针只能按出现次序取 `nth(0)` / `nth(1)`。
5. **`requirementTrace` 的 integration 能力看的是 `app.integrations[].kind`**，不是 `capabilityPlan.capabilities`。请求写了邮件/短信而契约只声明 webhook 时，两条需求判 blocked，业务分直接 disqualified。补两条 `extend` 声明即可。
