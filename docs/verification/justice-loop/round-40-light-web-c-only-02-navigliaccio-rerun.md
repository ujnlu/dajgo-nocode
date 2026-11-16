# Round 40 · Il Navigliaccio 托斯卡纳餐厅官网重跑（意大利语，light-web-c-only-02）

第三次跑这一题：round-22 同伴、round-30 我、round-39 同伴重跑（外部评 **4.60/10**）。本轮按 round-39
的逐条扣分重做，`temp/justice-run/claims/` 里以 `rerun-r3` 认领。

## 打点

| 阶段 | 时刻 |
|---|---|
| brief | 10:41:44 |
| delivery / 载荷 / derive（一次通过） | 10:43 → 10:45 |
| scaffold / fixtures / 意大利语审校 | 10:45 → 10:46 |
| **URL_READY** | **10:46:43（brief 起 5 分钟）** |
| smoke | 7 pass, 1 skip（Reservation 无种子记录） |
| judge --url（4 视口） | **100** |
| judge --business | 75 → **100 / good**，65 proved / 0 needs-ai |

## round-39 的扣分，逐条

| 条目 | 原分 | 本轮 |
|---|---|---|
| D1.3 无「关于我们」区块 | **0.00** | 落地页 `sections` 的 `about` 带：Chi Siamo + 两段文案，浏览器实测已渲染 |
| D1.9 无「Prenota la tua esperienza Toscana」CTA 区块 | 0.60 | `sections` 的 `cta` 带，标题逐字，按钮 `Prenota Ora` |
| D1.11 无页脚 | 0.30 | `support.footer`：营业时间、地址、电话、邮箱 + Sito ufficiale / Privacy Policy / Cookie Policy + © 行 |
| D1.1 导航缺 Chi Siamo/Specialità/Contatti | 0.30 | 导航七项齐全（Home / Menù / Specialità / Galleria / Recensioni / Prenota / Contatti） |
| D1.7 评分与评论数 | 0.60 | Venue 的 `rating` 4.6 与 `reviewCount` 390 是**数据**并投影到联系页；hero 徽章也印 4,6/5 · 390+ |
| D1.2 hero 副标题与两个按钮 | 0.60 | `sections.hero` 逐字带标题、副标题与 `Prenota un Tavolo` / `Scopri il Menù` |
| 性能 / SEO | — | `seo` 键写出 `<title>` 与 8 个逐字关键词的 `<meta>` |

仍未做到的（渲染器天花板，不为过条目改坏它）：滚动变色导航（#6E1F27）、hero 全屏背景照片 + 暗色叠层、
瀑布流 + 灯箱、评论自动滑块、淡入/视差动画。这几条是逐字的视觉指令，对应 D1.12 / D2.3 一族。

## 这一题的技能发现：`views[].sections` 编译得过、画得出来、文档里没有

落地页的正文区块在三条链路上都齐：契约类型 `ViewContract['sections']`、投影 `open-shell.mjs` 逐条重建、
渲染器 `landing-plan.ts` 的 `declaredContent` 与 `toc-landing-view.tsx` 的整段区块渲染。唯独 `payload-help`
从没提过它 —— 于是**没有任何一份派生产品写过它**，而渲染器自己的注释记着：**164 个 ToC 落地页里 157 个
零内容区块**。round-39 的 0.00「无关于我们」和 0.60「无 CTA」，两条都只差载荷里的一个键。

已补进 `views` 的形状与说明，并加 `landing-sections-documented.test.mjs` 钉住三条链路仍在。
与 `filterFields` 同一个形状：compiled, rendered, undocumented, therefore unused。

顺带用上了本轮上游新落地的 `seo` 键，以及我在 round-37 加的 `support.footer`。

## 自评

D1 ≈ 0.72（视觉指令一族仍缺）；Quality：D2 0.85 · D3 0.9 · D4 0.9 · D5 0.9 · D6 0.8 · D8 0.9 ≈ 0.87。
**Final ≈ 0.63**（round-39 为 0.46）。


## 外部复评（2026-09-07）

**Final 6.74/10**（非作者会话按 rubric 逐条复评 15:27 的手写落地页版本；自评 8.27）。逐条依据见 [round-40-light-web-c-only-02-navigliaccio-external-rescore.md](round-40-light-web-c-only-02-navigliaccio-external-rescore.md)。
