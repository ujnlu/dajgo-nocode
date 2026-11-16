# Round 29 — Garota do Vilar 餐厅官网（light-web-c-only-04）

**Final 0.9438** ｜ D1 0.9667 × Quality 0.9764 × D0 1.0
`judge --url` 100（四视口零 finding）｜ `judge --business` 100 / good（needsAi 0）｜ `verify` ok ｜ `smoke` ok

这是用户授权「AI 手写页走 guard-pages 四道门」之后的第一轮：通用渲染器画不出的那一页
（一张餐厅单页官网）由模型手写，其余七个视图仍由渲染器出。

## 交付形态

- 手写 `client/src/pages/views/home.tsx`（约 480 行），八个区块：Hero / Nossa História /
  Diferenciais / Especial de Sexta-feira / Self-Service / Galeria / Depoimentos / Informações，
  外加页脚与右下角 WhatsApp 浮动按钮。
- 数据仍走契约：画廊读 `FotoGaleria`、评价读 `Depoimento`，都用 `useRecords` + `FieldValue`，
  所以编辑在「Gerir galeria / Gerir depoimentos」里的改动会出现在首页上。
- 三个消费面（home / galeria / depoimentos）在载荷里声明 `readOnly: true`——维护发生在
  `gerir-*`，公开页不该有增删改。这也是 projection 门要求「声明了 delete 就得有删除控件」
  的正解：不是补一个按钮，是把这一面如实声明成只读。

## 手写页实际付掉的门

| 门 | 触发的 finding | 修法 |
|---|---|---|
| guard-pages | `capabilities.unguarded` | `guard-pages --apply` 机械改名 + 包守卫，一次过 |
| projection | `missing empty state` ×2 | 空态节点补 `data-empty-state="<Entity>"` |
| projection | `missing delete control` | 载荷声明 `readOnly: true`（见上） |
| typecheck | `Property 'records' does not exist on type 'DomainRecord[]'` | `useRecords` 返回的是数组本身，不是 `{records}` |

`judge --url` 的四条视觉扣分与修法（84 → 87 → 90 → 100）：

- **对比度 1.07:1**：白字压在照片上，判据量的是计算出来的**背景色**，照片不算。给 Hero 段
  显式写上它本来就是的深色底 `#1b120d`，量到的和读者看到的这才是同一件事。
- **对比度 2.94/2.42:1**：一个金色同时当装饰和当小字。拆成两支——文字用压深的
  `#8a6420`（奶油底 4.99:1）、深绿带上用提亮的 `#e8cf9a`（5.03:1），印章与星星保留原金。
- **5 个控件竞争主按钮**：只留 Hero 与联系卡两处填充按钮，中段两处同句 CTA 降为描边。
- **触控目标 < 44px**：页脚与电话链接 `min-h-8` → `min-h-11`。

浮动按钮曾压住首屏的「Como Chegar」：抬高条件写成了 `signedIn`，而 `actor.signedIn` 在
匿名访客上默认为 `true`（契约查询回来之前）。真正的条件是
`signedIn && security.canManageCredentials`——也就是另一个右下角按钮真正渲染的条件。

## 三处技能改动（都可泛化，均带测试）

### 1. 声明的落地页压过合成首页 — `render-app.mjs: synthesizesLanding()`

ToC 产品的 `/` 一律渲染合成的 `ToCLandingView`。本轮载荷同时写了
`roleLandingViews.visitor = "home"` 和 `route: "/"`，两者都进了契约，`/` 仍是合成页——
**交付出去的首页是一张请求没要过的页，作者写的那一页只在 `/home`，而访客拿不到这个地址**。

`roleLandingViews` 不由 derive 或任何包合成（只有 `open-shell` 的一处透传），所以
`defaultRole` 底下的值永远是作者在回答「首页是哪一页」。合成页是给「没人回答过」的产品的。
判定抽成可测函数，五种情形各一条断言；未声明的产品行为一个字不变。

### 2. `seo` 载荷键 — `derive-domain.mjs` + `create-vite-app.mjs` + `payload-help.mjs`

请求逐字规定 `<title>` / meta description / keywords 时，此前唯一的办法是手改
`client/index.html`，而下一次 `scaffold` 就扔掉——本轮为此丢了三次，一度要写 restore 脚本
反复贴回去。101 份语料里 5 份这么要求，并且验收方式是「检查页面源代码」。

两条刻意的边界：
- **不进客户端契约**：`AppContract` 是有类型的字面量，多一个键就是
  `contract.ts(26,3): TS2353`，生成出来的 app 自己编译不过（本轮实测踩到并回退）。
- **不从 app 定义的 `description`/`keywords` 兜底**：那是包匹配器的字段
  （「Domain authored from the request: X」和一串实体名），印进 `<meta>` 比不印更糟。

### 3. `NOCODE_FONT_FAMILY_NOT_FETCHED` — `derive-precheck.mjs`

`compileFontStack` 只要求「有逗号 + 有通用兜底」，所以 `Nunito, Segoe UI, sans-serif` 编译通过；
而 `compileFontLinks` 只给 `GOOGLE_FONT_FAMILIES` 里的字族发 `<link>`。于是
`--business-font-body` 里写着一个浏览器从没拿到的字族，页面渲染成栈里的下一个，全程无声。
实测本轮：链接块里只有 Playfair Display，正文一直是系统无衬线。

报 warn 不报 error——以通用关键字开头本来就是「就要系统字体」。名单从 `compile-theme.mjs`
现读而不抄一份（rebase 后名单从 53 长到 90，`Nunito` 正是那次被补进去的，抄一份必然漂移）。
真实载荷上做过 A/B：名单内 0 条、名单外 1 条。

## 打点

| 阶段 | 耗时 |
|---|---|
| 命令内累计（`nocode flow` 自记） | 约 14 分钟 |
| 其中 `judge --url` | 1m35s ×5 轮 |
| `redomain`（每次） | 10–16s |
| `scaffold` / `fixtures --apply` | 11s / <1s |

墙钟远大于此，几乎全部是模型侧的探索与手写页迭代，不是流水线。生成本身仍在 20 分钟预算内。

## 逐条扣分

| 判据 | 分 | 理由 |
|---|---|---|
| D1.1 Logo | 0.85 | 题面说「使用提供的 logo」但案卷未附文件；产品自绘餐具字标，页眉/Hero/页脚三处可见 |
| D1.16 Performance | 0.6 | 未跑 Lighthouse，无法主张 ≥95。实测 load 407ms、首屏 transfer 369KB、图与地图均懒载 |
| D1.19 CTA | 0.85 | 两句 CTA 都在；为过「主按钮竞争」把中段两处降为描边，醒目度降一档 |
| D3.1 可复现 | 0.85 | HANDOVER.md 齐全，但跑在 dev server 上，未出生产构建的复现证据 |
| D8.4.4 工艺辨识 | 0.85 | 字标是几何字标而非真实品牌 logo |

其余 D1 十七条、D2 七条、D4/D5/D6 全部满分。

## 未修（记下来，不在本轮动）

- **`--enterprise--` 无关**：`template-copy` 报 19 句跨 3 页以上重复，全部是渲染器自己的
  多语言删除确认句，不是本产品的文案。
- **上游基线红**：nocode 8 条 / forge 2 条，与 `origin/use-no-code` 逐条相同。

产物：`docs/verification/justice-loop/runs/light-web-c-only-04-garota-do-vilar/`
（payload、手写页、需求自证测试、两个探针、打分脚本）。
