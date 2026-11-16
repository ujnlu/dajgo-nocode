# 第 22 轮 · light-web-c-only-02 Il Navigliaccio 餐厅网站

- 盲跑：只读 PRD（第 4–5 个 `====` 之间），URL 就绪后才读标准
- 选题理由：未跑过、未被占用；纯营销站（Hero / 特色菜 / 体验 / 画廊 / 评论 / 预订 CTA / 联系地图），意大利语界面 —— 压在 toC landing 的 `landing.collections`、Map 视图、toC 播种治理与 hero 照片上
- 运行输入：`runs/j22-navigliaccio/{prd.md,decision.json,payload.mjs,payload.json,plan.mjs}`

## 生成打点（brief 04:52:23 → preview 05:03:56，11.5 min；其中 3.7 min 是我漏写 stdin 重定向让 derive 空等）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 04:52:23 → 04:52:24 | 包 `toc/toc-restaurant` 只盖 4% → derive |
| 载荷作者轮 | → 04:55:26 | it-IT；6 实体（Piatto / Esperienza / Foto / Recensione / Prenotazione / Sede）；`home` 为 Dashboard + `landing: { entity: Reservation, ctaLabel: 'Prenota un Tavolo', browseView: menu, collections ×5 }`；Map 视图（GeoJSON 点）；`support.notice` 顶栏放评分/地址/电话；Playfair + Inter、波尔多/奶油 visualSystem |
| derive | 04:55:26 → 04:59:06 | 3m40s 无输出——**是我漏了 `< payload.json`**，`--stdin` 在等终端；重跑 0.2s（结构性旅程门要 `--allow-flattened-journey`）。下一轮又犯了一次才查明，不是技能缺陷 |
| scaffold / 手写计划 | 05:02:14 → 05:02:22 | 16 菜品（8 道特色）/ 3 体验 / 12 张画廊 / 6 条评论 / 4 条预订 / 2 处场地 |
| verify#1 | 05:02:40 | **seeding 门**：toC 治理把带生命周期的 Prenotazione 挡在播种外（admin 是 `access:*` 而非逐实体授权）→ admin 改逐实体 + `transitions: true` → redomain 17s → verify#2 ok |
| preview | 05:03:56 | 首页 / 菜单 / 画廊灯箱 / 预订表单（访客提交 200）/ 地图 |
| 读标准后 | 05:10 → 05:24 | Map 加 `styleUrl`（OpenFreeMap 底图）；三处技能修复 + 一次 `render` |

## 技能修复（worktree `justice-r14`）

1. **landing 区块尊重 `collections[].limit`**（`toc-landing-view.tsx`）：请求点名 8 道特色、声明 `limit: 8`，首页只画 6（写死的 `slice(0, 6)`）；现在按声明取，12 封顶。实测 6 → 8。
2. **hero 照片按请求原文匹配**（`render-app.mjs` `readPageHeroPhoto`）：契约词是意大利语（Piatto / Recensione / Sede），照片库标签一个对不上，hero 空白；请求原文写着「餐厅 / 托斯卡纳 / 牛排」。现在把 `forge/user-prompt.md`（运行根，`generated-app` 上一级）前 4000 字一起送去匹配。实测 `PAGE_HERO_PHOTO` null → 有。
3. **judge 豁免地图库署名**（`visual-probe.mjs`）：MapLibre 的「OpenFreeMap · © OpenMapTiles · OpenStreetMap」14px 链接与「Data from」文字被记成 3 处触控目标 + 4 处小字，judge --url 97/99；署名是库的版权文字不是产品控件。实测 → 100。（顺手踩坑：探针源码是模板字符串，注释里一个反引号让 judge 静默崩成空输出。）

测试：`landing-collection-limit-and-hero-prompt.test.mjs`（3）；`visual-judge`、`landing-plan`、`link-field` 族回归绿。

## 门链（最终）

| 门 | 结果 |
|---|---|
| verify | ok ×3 |
| smoke | ok · 10 项 · 5 of 27 flows（匿名读菜单、站长增改删、跨上下文读回） |
| judge --business | 75 / disqualified · proved 59 · needs-ai 6 —— 全是视觉散文（瀑布流/灯箱动画、导航透明变色、页脚元素清单、视觉风格、评论滑块）与「Venue.reviewCount 未投影到相关视图」，契约无键可表达 |
| judge --url | **100**（desktop / tablet / mobile / compactMobile；390px 首页无溢出） |
| 实测 | Hero 标题/副标题/「Prenota un Tavolo」；8 张特色卡；三列体验；画廊 12 张 + 分类筛选 + 点击开大图弹窗；评论 ★4,6 · 390+；菜单 16 道无价格、分类筛选；预订表单访客提交 200；联系地图有底图与两个点 |

## 评分（按 Stage2 Schema 1.9 / product-ui-score 1.2.0，浏览器实测）

**D1 = 9.55 / 14 = 0.68**

| 条目 | 分 | 依据 |
|---|---|---|
| 1.1 导航栏（透明→波尔多、菜单项、Prenota 突出） | 0.5 | 菜单项与顺序对；无滚动变色；Prenota 是普通条目 |
| 1.2 Hero（全屏大图、覆盖层、标题副标题、两个按钮、动画） | 0.6 | 标题/副标题/主按钮 + 右侧照片（修复 2）；非全屏、无「Scopri il Menù」、无动画 |
| 1.3 关于我们 | 0.3 | 只有副标题一句，无独立区块与照片 |
| 1.4 八张特色卡 | 0.85 | 8 张，图/标题/描述（修复 1） |
| 1.5 体验三列 | 0.85 | 三张卡，图标为文字 |
| 1.6 画廊（瀑布流、筛选、灯箱、动画） | 0.7 | 等高网格；分类筛选；点击开弹窗大图；无动画 |
| 1.7 评论滑块 + 评分 | 0.6 | 卡片非滑块；★4,6 · 390+ 在区块标题 |
| 1.8 菜单分类无价格 | 0.85 | 五类、指定菜品都在、无价格（顶栏有「40–50 € a persona」价位） |
| 1.9 预订 CTA 区块 | 0.85 | 页尾「Quando vuoi」+ Prenota；标题文案非「Prenota la tua esperienza Toscana」 |
| 1.10 联系 + 地图 | 0.85 | 地址电话网站；MapLibre + OpenFreeMap 底图（非 Google） |
| 1.11 页脚完整 | 0.3 | 只有品牌名与 © |
| 1.12 动画 | 0.3 | 仅悬停态 |
| 1.13 响应式 / 1.14 可启动 | 1 / 1 | 375–1440 无溢出；公开可访问 |

**质量分 = 0.79**：D2 0.79（高端感 0.7 / 导航 0.85 / 动画 0.5 / 转化引导 0.85 / 响应式 0.85 / 无障碍 0.85 / 一致性 0.85 / 完成度 0.85 / 390 0.85）· D3 0.85 · D4 0.80 · D5 1.0 · D6 0.65（托斯卡纳品牌 0.7 / 高端设计 0.6）· D8 0.72

**D0 = 1.0**。**Final ≈ 0.68 × 0.79 ≈ 0.54**（修复 1/2 之前按同一标准估 ≈ 0.50）

天花板：这道题一半条目是动效与版式（透明导航变色、视差、滑块、瀑布流、全屏 Hero）；nocode 的 landing 是记录驱动的区块，没有这些原语。

## 积压

- **derive 无输出等待**：`--stdin` 没接管道时 derive 会一直等终端输入（无提示）；可考虑在 stdin 是 TTY 时立即拒绝并提示。
- **toC 站长 `access:*` 挡播种**：带生命周期的 toC 实体要 admin 逐实体授权 + `transitions:true` 才播种，`derive` 没有预警；这条在 seeding 门才报，代价一轮 redomain。可在 derive 的 PREDICTABLE_REFUSALS 里提前说。
- **landing 页脚**：只有品牌与 ©；请求要快速链接 / 营业时间 / 社交 / 法律链接。现有注释论证过「不重复导航」，但营业时间与法律链接不是重复。
- **Hero 次按钮**：`landing.browseView` 只在主体实体可浏览时画；纯 CTA（预订）+ 目录（菜单）的组合没有第二颗按钮。
