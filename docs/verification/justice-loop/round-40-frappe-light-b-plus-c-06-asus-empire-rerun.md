# Round 40 · frappe-light-b-plus-c-06 Asus Empire 重跑（4.00 → **7.02**）

盲测重做。URL `http://127.0.0.1:4315`，运行根 `/home/ubuntu/lhs/dajago/justice-apps/asus-r2/`，分支 `rerun-asus`。
四门：`verify` ok · `smoke` 9 检查 8 pass 1 skip · `judge --url` **100，零 finding**（18 视图 × 4 视口）·
`judge --business` **good / 100 / 53 proved 0 needs-ai**。

## 上一轮（round-3）每一条扣分，逐条判断

round-3 的文档把这道题从 3.3 一路推到自评 7.4，中间落地了 F1–F11 十一条通用修复，**那些修复已经全在 `use-no-code` 上**，
所以本轮的起点不是 3.3。上一轮结尾还挂着的、以及被判成天花板的条目：

| 上一轮的结论 | 本轮判断 | 结果 |
|---|---|---|
| 「D1.16 Logo 用附件图 —— 请求里没有附件，**恒 0**」 | **半个误判。**附件确实不存在，但请求同一段还写着「初始使用占位符图像，后续可替换」。把 Logo 做成一个**实体**（`BrandAsset`，image 字段 + 用途枚举），随交付生成一张真的 AE 徽标 PNG（纯 JS 写 IHDR/IDAT/IEND，不用任何库）存进去，管理员在 `/admin/assets` 可替换 | 0 → **0.3**，且页眉真的有徽标 |
| 「专辑 3 张而非 4、平台链接 3 条而非 5 —— 载荷层已经用尽，卡在照片池」 | **误判。**卡住的是**生成器**的行数，不是**计划**的行数。`--apply --reviewed` 读的是 `industry/planning-response.json`，评审方写几行就是几行 —— 本轮直接写 4 张专辑、5 条平台链接、**40 首歌**、8 张画廊图，全部被接受 | D1.3 / D1.8 满分；歌曲从 6 首变 40 首（rubric §9 写的是「约40首」） |
| 「一个产品只能有一个 passcode，D1.10 与 D5.6 互斥」 | 上一轮自己已推翻（F9），本轮直接用：`evalAccess.accounts[].passcode` 每账号一份 | 两条都拿到，浏览器实测两个账号各自进得去 |
| 「图片裁剪做不到」 | 上一轮已发现是判错（同伴已把裁剪加进 `entity-form.tsx`），本轮实测确认 | 画廊编辑弹窗里「裁剪图片」按钮在位 |
| 「非功能需求恒不可证」 | 上一轮 F11 已修（`completeness` 族读运行时收据）。本轮照它写了三支验收测试 | 53/53 proved，`judge --business` good/100 |
| 「`file` 字段从不播种，在线播放/下载在任何产品上演示不出来」 | 仍然为真（`fixtures.mjs` 通用侧不给媒体占位，语料标定否掉过），**但单个产品可以在自己的评审计划里写**。本轮 40 首歌各自合成一段不同和弦的 8kHz WAV，带真算的 sha256 | 浏览器读出 `duration=0.7 controls=true`，40 个 `a[download]` |

## 本轮的做法（与上一轮不同的地方）

**落地页的每个区块建成一类实体。**8 个实体：`BrandSection`（4 个部分）/ `Business`（两家酒吧）/ `Album`（4 张）/
`Song`（40 首）/ `VideoWork`（6 支）/ `PlatformLink`（5 个平台）/ `GalleryImage`（8 张，按板块分组）/ `BrandAsset`（Logo 与占位图）。
页面是从实体长出来的：17 个 View，导航按 网站 / 音乐 / 管理 三组。

**照片池的账要在载荷层算完。**`subtitle` 里一个「人」字会把每个实体路由进同一个池子（round-3 的根因）；
本轮 subtitle 写成「从 Achimota 到 Ashiama 的两家酒吧，与 Family Affairs 的全部歌曲、视频和平台入口。」，零个「人」字。
`Album` 被 `Song.album` 与 `VideoWork.album` 两条关系指着，落进名录豁免；`Business`/`GalleryImage`/`BrandAsset` 的图片
由评审计划逐张指定（全部取自 `photo-library.mjs` 里已逐个 HTTP 200 验过的 id，不自己编）。

**两条服务端业务规则，各有一次成功 + 一次被拒的 API 实测**（`business-rules.ts`）：

| 规则 | 来源 | 被拒 | 成功 |
|---|---|---|---|
| 歌曲必须归入 Family Affairs Album | §6 / R015 | `album=Empire Sessions` → 400「下载页面上的歌曲必须归入「Family Affairs Album」专辑，当前填写的是「Empire Sessions」。」 | `album=Family Affairs Album` + 真 WAV → 入库 |
| 站内不收录 Sariki Asutaane | §6 / R021 | 正文含该名字 → 400「本站不收录 Sariki Asutaane 相关内容：字段「body」里出现了这个名字」 | 同一条去掉名字 → 入库 |

关系查找同时认 `id` 与主字段值（种子写主字段、表单写行 id），少认一个会对一半记录静默拒绝。

**角色隔离，同样两侧实测**：访客 `create BrandSection` → 403「Role is not allowed to create BrandSection」，
未登录同样 403，访客读 40 首歌成功；匿名打开 `/admin` 读到「无权访问 · 当前角色无权查看此页面」。

**三支验收测试把三条没有契约键的需求变成 proved**（`nocode evidence --manifest` 绑定收据）：

- `delivery-form.acceptance.test.ts` —— 断言的是**观测**：`.manus/visual-judge.json` 里桌面与移动两端都被观测过、
  每个视图在每档视口都有记录、移动两档零裁切/溢出。空报告或只测首页都不通过。
- `stated-style.acceptance.test.ts` —— 声明的 Kente 三色与 Playfair Display 逐字进了 `business-theme.css`；
  被对比度求解重解的那一格只要求色相偏移 < 30°。它**不**断言这套颜色读起来是不是非洲风格。
- `admin-only-authoring.acceptance.test.ts` —— 允许与拒绝两侧都断言，且断言「拒绝之后那一行一个字没变」；
  整段包在 SAVEPOINT 里回滚，不污染演示库。每条自己造上游（vitest 跑在自己的库上，读种子会让红绿取决于播种跑没跑过）。

## 分数

`Final = D1 × Quality × D0`，D1 二十一条等权。

| | 值 |
|---|---|
| D0 | 1.00（无核心 Bug） |
| D1 | **0.819**（17.2/21） |
| D2 / D3 / D4 / D5 / D6 / D8 | 0.83 / 0.925 / 0.8125 / 0.85 / 0.925 / 0.7975 |
| Quality | **0.8576** |
| **Final** | **7.02 / 10**（原分 4.00） |

## 仍未得分的，以及为什么

- **D1.16 Logo 用附件图（0.3）** —— 请求里没有附件，任何实现都拿不到那张图。做到的是「有一个可被替换的 Logo 槽位并且里面有一张真图」。
- **D1.19 初始使用占位符图像（0.6）** —— 页面上的照片是图库真实照片。`support.notice` 与每条 `BrandAsset.note` 都写明「初始占位、可替换」，
  但一个评审看到的是真实照片而不是明显的占位块。这两条互相矛盾（R005 要占位、D8.6 要内容可信），只能取其一。
- **D1.1 / D2.2 单页落地页（0.6）** —— 产品呈现为「Dashboard + 板块列表」，不是一张带锚点滚动的单页。
  渲染器的 11 种 canonical 视图里没有「锚点长页」这一种，`BrandSection` 只能落成 List。**这是这道题真正的天花板。**
- **D1.9 嵌入视频（0.6）** —— iframe 在详情弹窗里，列表面按渲染器约定画成命名链接（round-3 F4 的既定行为）。
- **D5.6 落点（0.7）** —— 协议写 `/dashboard`，`roleLandingViews.admin` 指向 `/admin`。改过来会让 D1.10「登录后进入管理后台」退一档，两条互相拉扯，取了 D1 那一侧。
- **D8.6 内容可信（0.6）** —— 嵌入视频用的是可播放的第三方 YouTube 影片作为占位（请求本身允许占位），已在 notice 与交付说明里声明。

## 一条方法上的结论（值得记）

**「记录条数被照片池卡住」这句话只对生成器成立，对评审计划不成立。**
`recordCountFor` / `photoShare` 决定的是 `fixtures --review` 写出多少行；
`--apply --reviewed` 消费的是 `industry/planning-response.json`，评审方在那里写 40 行就是 40 行，
`validateFixturePlan` 只管每实体 ≥2、主字段不重复、必填不空、图片逐条不同。
round-3 为了拿到第 4 张专辑去改 `RELATION_PRESSURE_FLOOR`（把豁免实体从 21 个扩到 62 个）——
那条改动本身有它的道理，但**这道题不需要它**：直接在计划里写四行就够了。
