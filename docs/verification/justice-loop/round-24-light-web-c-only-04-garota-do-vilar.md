# 第 24 轮 · light-web-c-only-04 Garota do Vilar 餐厅官网

- 盲跑：只读 PRD（第 4–5 个 `====` 之间），URL 就绪后才读标准
- 选题理由：未跑过、未被占用；葡语餐厅营销站（Hero / 故事 / 六大优势 / 周五特别推荐 / 自助说明 / 画廊 / 评价 / 联系地图 / 浮动 WhatsApp），第 22 轮 landing 配方的第二次实测
- 运行输入：`runs/j24-garota/{prd.md,decision.json,payload.mjs,payload.json,plan.mjs}`

## 生成打点（brief 05:52:22 → preview 05:56:19，**4 min**）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 05:52:22 → 05:52:23 | 包 `toc/saas-landing-page` 不相干 → derive |
| 载荷作者轮 | → 05:53:40 | pt-BR；7 实体（Prato / Especial / Diferencial / Seção / Foto / Depoimento / Informações）；`home` Dashboard + `landing: { entity: Dish, ctaLabel: 'Ver Cardápio', browseView: menu, collections ×6 }`；Map 视图（OpenFreeMap 底图）；`support.notice` 顶栏放地址电话；烧焦红/奶油 visualSystem，Playfair + Inter；无生命周期实体（避开 toC 播种治理） |
| derive / scaffold / 手写计划 | 05:53:41 / 05:54:52 | 12 菜 / 2 特别 / 6 优势 / 3 文案块 / 16 张画廊（每个指定主题一张）/ 4 条评价 / 2 处信息 |
| verify#1 | 05:55:27 | fixtures 门：画廊 `title` 与 `theme` 16/16 同值 → 标题改成描述句 → verify#2 ok |
| preview | 05:56:19 | 首页六区块全在：Especial 2 / Diferenciais 6 / História 3 / Galeria 8 / Depoimentos 4 / Informações 2；hero 有图有「Ver Cardápio」；WhatsApp 按钮（url 字段）；地图有底图 |
| 读标准后 | 06:02 → 06:08 | 技能修复 1（浮动外链按钮）+ venues 投影 whatsapp/maps → redomain → judge --url 95 → 100 |

## 技能修复（worktree `justice-r14`）

1. **浮动支持按钮可指向外部地址**（`app-support.tsx` / 客户端类型 / `payload-help`，测试 +1）：`support.feedback` 原来只能指向一个 View；「全站右下角固定显示 WhatsApp 浮动按钮」要的是 wa.me 新标签页。现在 `{ label, url }` 是另一半，`wa.me` / `whatsapp.com` 画气泡标志。实测：右下角固定、`target=_blank`、`lucide-message-circle`。

## 门链（最终）

| 门 | 结果 |
|---|---|
| verify | ok ×2 |
| smoke | ok · 10 项 · 5 of 30 flows |
| judge --business | 75 / disqualified · proved 61 · needs-ai 3（视觉风格 / PageSpeed / 多尺寸测试三条散文，契约无键） |
| judge --url | **100**（desktop / tablet / mobile / compactMobile；390px 无溢出） |

## 评分（按 Stage2 Schema 1.9 / product-ui-score 1.2.0，浏览器实测）

**D1 = 15.85 / 21 = 0.755**

| 条目 | 分 | 依据 |
|---|---|---|
| 1.1 Logo | 0.3 | 没有素材，外壳用首字母徽标 |
| 1.2 配色 / 1.3 字体 | 0.85 / 0.85 | 烧焦红强调、奶油画布；Playfair 标题 + Inter 正文（无暗金/深绿细节） |
| 1.4 响应式 | 1 | 390 无溢出，judge 四视口 100 |
| 1.5 高级动效 | 0.5 | 圆角、阴影、悬停；无淡入/滚动动画 |
| 1.6 Hero | 0.7 | 标题、副标题、描述、hero 图、「Ver Cardápio」；缺第二颗「Como Chegar」按钮（只在导航） |
| 1.7 História / 1.8 六张优势卡 / 1.10 Self-Service | 0.85 / 0.85 / 0.85 | 文案照原句，História 有厨房照；优势卡有图标与文字 |
| 1.9 Especial | 0.7 | 大图 + 原文；「Especial de Sexta-feira」是字段文本，不是金色印章 |
| 1.11 画廊 | 0.85 | 16 个指定主题各一张；首页 8 张 + 画廊页全量按主题筛选 |
| 1.12 评价 | 1 | 4 条原句，5 星 |
| 1.13 联系 + 地图 + WhatsApp | 0.85 | 地址电话；WhatsApp 按钮开对话；MapLibre 底图（非 Google） |
| 1.14 页脚 | 0.3 | 品牌名 + © |
| 1.15 SEO 元数据 | 0.3 | 标题即产品名，无指定 meta description |
| 1.16 性能 | 0.7 | 开发服务器，未测 PageSpeed |
| 1.17 语调 | 0.85 | 原文照用 |
| 1.18 浮动 WhatsApp | 1 | 修复 1 |
| 1.19 CTA | 0.85 | 「Venha almoçar conosco」区块 + 浮动「Peça informações pelo WhatsApp」+ 页尾 CTA |
| 1.20 图片质量 | 0.7 | Unsplash 美食照，部分与主题不严格对应 |
| 1.21 可启动 | 1 | 公开可访问 |

**质量分 = 0.82**：D2 0.80 · D3 0.85 · D4 0.80 · D5 1.0 · D6 0.78（品牌氛围 0.7 / 核心差异化突出 0.85）· D8 0.75

**D0 = 1.0**。**Final ≈ 0.755 × 0.82 ≈ 0.62**

天花板：Logo 素材、金色印章、滚动动效、SEO 元数据、页脚清单 —— 品牌资产与页面级视觉原语。

## 积压

- **SEO 元数据**：请求给了精确的 title / description / keywords；需要一个 `seo` 键 + `index.html` 注入（投影是白名单，三处）。
- **页脚**：同第 22 轮；营业时间 / 快速链接 / 法律链接不是导航的重复。
- **Hero 第二颗按钮**：`landing.browseView` 与主体实体同一个目录时不画第二颗；「Como Chegar」这类去向需要 `landing.secondary: { label, view }`。
