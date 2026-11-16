# 第 25 轮 · frappe-light-c-only-04 App Quiz Theraplay

- 盲跑：只读 PRD（第 4–5 个 `====` 之间），URL 就绪后才读标准
- 选题理由：未跑过、未被占用；一页式测验（4 题逐题 → 过滤 → 随机 2–3 条结果 → 放宽回落）——记录驱动的渲染器没有这种原语，用 nocode 的**手写页面通道**（`pages/views/*.tsx` + `guard-pages`）来做
- 运行输入：`runs/j25-theraplay/{prd.md,decision.json,payload.mjs,payload.json,plan.mjs,dashboard.tsx}`

## 生成打点（brief 06:10:06 → preview 06:15:21，**5 min 15 s**，含手写页面）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 06:10:06 → 06:10:07 | 包 `toc/app-promo-portal` 不相干 → derive |
| 载荷作者轮 | → 06:10:55 | it-IT；1 实体 Attività（eta / momento / profiloSensoriale 多选，obiettivo / categoriaTheraplay 单选）；`dashboard` 视图（评测账号落点 /dashboard）作为测验页；`activities` 画廊带四个筛选器；admin 管理列表；#843947 / #fff2ee 调色 + Nunito |
| derive | 06:10:56 → 06:11:36 | #1 被拒：字段名必须驼峰（PRD 给的是 `profilo_sensoriale` 这类 snake_case）→ 改名重跑 |
| scaffold / 手写计划 / 播种 | 06:11:36 → 06:13 | 14 条活动（后扩到 26 条，让每个组合都有 2–3 条） |
| 手写测验页 | → 06:13:58 | 替换生成的 `dashboard.tsx`：4 步逐题、进度条（`role=progressbar`）、返回上一题、淡入过渡、四条件过滤（Misto 规则）、随机取 3、分层放宽（先时段、再感官）并说明、凑足 2–3 条、卡片（名称 / 类别徽章 / 时长徽章 / 分步 / 材料）、「Ricomincia」「Prova altre attività」；`nocode guard-pages --apply` 自动包上授权门 |
| verify#1 | 06:14:17 | typecheck：我的 `pick` 与守卫注入的 `pick`（文案助手）重名；styles 门：`<style>` 里的自定义类不算数 → 改名 + 换 tailwindcss-animate 类 → verify#2 ok |
| preview | 06:15:21 | |
| 读标准后 | 06:18 → 06:22 | 种子扩到 26 条 + 分层放宽；smoke 修复（勾多选组）；Nunito 进字体名单 → redomain → verify#4 ok |

## 技能修复（worktree `justice-r14`）

1. **smoke 学会勾表单里的多选复选框组**（`smoke.mjs`）：`entity-form.tsx` 把 multiSelect 画成 `role="group"` 的复选框组、标记挂在组上，smoke 没有对应的填法，必填的年龄段/时段留空、保存没发请求 → 「点了没反应」误报。现在勾第一项。实测 create/update 从 skip/fail 变 pass（9/9 控件）。
2. **Google 字体名单补上请求点名最多的族**（`compile-theme.mjs`，测试 +1）：名单里只有 Nunito Sans 没有 Nunito，`typography` 写着 Nunito、页面是系统无衬线，每道门都绿。补 Nunito / Poppins / Montserrat / Lato / Raleway / Merriweather / Oswald / Quicksand / Rubik / Josefin Sans / Karla / Mulish / Figtree / Plus Jakarta Sans / Lexend / Urbanist / PT Sans / Noto Sans JP·KR / EB Garamond / 手写体若干（都是 Google Fonts 真实族名）。实测 `index.html` 出现 `family=Nunito`、`computed font-family` 为 Nunito。

手写页面的四道门实录（供下次照抄）：`guard-pages` 会把组件搬进 `*Body` 并注入 `pick` 等助手——页内别用这些名字；`styles` 门只认样式表里的类（tailwindcss-animate 可用，`<style>` 不行）；值要带 `data-field-value`；记录卡带 `data-record-id`。

## 门链（最终）

| 门 | 结果 |
|---|---|
| verify | ok ×3 |
| smoke | ok · 10 项 · 5 of 7 flows（匿名读、admin 增改删活动、角色篡改拒绝、跨上下文读回） |
| judge --business | 75 / disqualified · proved 31 · needs-ai 1（「提交后过滤显示 2–3 条」是页内逻辑，没有服务端收据可绑） |
| judge --url | **100**（desktop / tablet / mobile / compactMobile；390 无溢出） |
| 测验实测 | 场景 1（18 mesi–3 anni · Mattina · Calma · Seeker）→ 3 条；「Prova altre attività」换出不同 3 条；「Ricomincia」回第 1 题进度 0；场景 2 Misto → 3 条含 Misto；场景 3（8+ · Prima di dormire · Energia · Seeker）无精确匹配 → 放宽时段+感官给 3 条并说明 |

## 评分（按 Stage2 Schema 1.9 / product-ui-score 1.2.0，浏览器实测）

**D1 = 9.85 / 10 = 0.985**（1.1–1.4、1.6–1.10 全 1；1.5 放宽回落 0.85——放宽的是时段再感官，说明文案有，但「最接近」没有相似度排序）

**质量分 = 0.81**：D2 0.90（主色用于按钮/进度条/徽章 0.85、次色绿未用于 hover 0.7、Nunito 1、进度条 1、返回 1、中性选项 0.85、移动优先 0.85、意大利语 1、完成度/390 0.85）· D3 0.53（**不是单个 index.html**、**不是 fetch attivita.json** 各 0.3，字段名驼峰 0.7，可复现 0.85，测试 0.5）· D4 0.85 · D5 0.95 · D6 0.85 · D8 0.78

**D0 = 1.0**。**Final ≈ 0.985 × 0.81 ≈ 0.80**

天花板：D3 的「单文件 + fetch JSON」是交付形态，与 nocode 的服务端 + 数据库形态天然相反；其余全部达标。

## 积压

- **手写页面的测试收据**：页内过滤逻辑没有服务端测试可绑，judge --business 永远差一条；可以把 `matches/pickRandom` 抽成可测模块并用 `evidence` 绑。
- **guard-pages 注入的助手名**：`pick` 这类通用名会与页内同名函数冲突；注入时可改用带前缀的别名。
