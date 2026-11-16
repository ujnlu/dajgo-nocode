# Round 25 · light-web-b-plus-c-02 Copa 贴纸相册

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-copa`（inputs/ 内含 payload、rules-block、plan.mjs、rubric）
- 分支：`justice-copa`；盲测（URL_READY 前未读评价标准与 inspector zip）
- 结果：**4.72 / 10**（D1 0.655 × Quality 0.721 × D0 1.0）；judge --url 75（唯一阻断：普通用户视角相册列表只有 1 行，桌面端下 60% 留白）；smoke 9/12 通过、3 跳过（两条通知回环、一条被引用记录的删除拒绝）

## 各阶段耗时（墙钟，含并行会话）

| 阶段 | 秒 |
|---|---|
| brief / delivery / derive / scaffold | 9.3 |
| redomain ×9（含每次 fixtures review/apply） | ~80 |
| verify ×11 | ~205 |
| preview ×3 | 13 |
| smoke ×2 | 319 |
| judge ×3 | 190 |
| 合计 | ~13.6 min（单次干净链路约 5 min） |

## 扣分项与归因

| 条目 | 分 | 归因 |
|---|---|---|
| D1.3/1.4/1.7/1.8 账户密码与新账户登录 | 0.6/0.3/0.7/0.6 | 平台身份链路是评测账号+口令；UserAccount 是业务实体，不能承载真实密码（email/phone 种子亦被剥离）。属产品边界，不改渲染器 |
| D1.11–1.13、D6 导出到剪贴板的分组 emoji 文本 | 0.6/0.3/0.3/0.3 | 需求是「复制到剪贴板、按组与编号、国家代码替换为 emoji」；nocode 只有 CSV/Excel 导出。逐字 UI 条目，不为它加剪贴板文本导出器（见 justice-rubric-is-literal-ui-tweaks） |
| D1.14/1.15 分段进度条悬停 | 0.7 | 用按国家的柱状图 + tooltip 承接；分段进度条不是通用结构件 |
| D1.16/1.17 emoji 映射、bg.png | 0 | 题目专属素材 |
| D5.3 邀请码 | 0.6 | `ALBUM_INVITE_CODE` 可配但源码保留默认值（评测账号需要能开箱登录） |

## 本轮修的通用缺陷

- `chart-view.tsx` 漏斗行：三列网格下「到达 16 · 转化 67% · 掉队 8」`shrink-0` 把阶段名挤到十几像素，「已拥有」被竖排成三行。改为 `flex-wrap` + 数字串 `whitespace-nowrap`，放不下就整段换行。
- judge 桌面端柱状图截图是 recharts 首帧过渡态（6 根柱只画 5 根、X 轴标签叠在一起）；Playwright 等 2.5s 后读 SVG 是 6 柱 6 刻度对齐。judge 截图前应等图表稳定，本轮未改（judge 归同伴车道）。

## 本轮踩的产品级坑（写进 payload 约束，不改源码）

- 关系字段起名 `owner` 会被建记录时的权属列写入覆盖（`applyCreateAuthorityFields` 把 actor.id 写进 owner/ownerId/createdBy），product-tests 报「owner: reference is unavailable」。改名 `holder` 即过。
- `GalleryView` 只有在实体有 image 字段时才成立，否则静默降级为 List，surface-kind 门报「要 Gallery，绑定的视图是 List」。
- EntityForm 的 `columns` 是顺序不是投影：必填字段不列也会出现。自助注册表单要藏「账户类型」只能把它改成可选并在规则里强制 `普通用户`。
- unsplash 图片池要先 HEAD 一遍：12 个 id 里 1 个 404，卡片画成灰框。
