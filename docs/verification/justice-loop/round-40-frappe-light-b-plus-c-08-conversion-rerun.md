# Round 40 · frappe-light-b-plus-c-08 Conversion Engine 重跑（1.50 → 8.76）

- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/conversion-r2`；分支 `rerun-conversion-r2`；输入归档 `runs/j40-conversion/`
- 结果：**8.76 / 10**（round-13h 自评 1.50）；`verify` ok、`smoke` **11/11**、`judge --url` **100**（四视口）、`judge --business` **100 good**
- 盲测：`app/URL_READY` 写下之前只读了题目文件第 4 块

## 上一轮每一条扣分，本轮怎么处理的

round-13h 把 25 条 D1 里的 19 条判成「渲染器画不出的页面」，D1 = 0.31、Final = 0.15。那个判断在**记录驱动渲染器**的前提下是对的，在**手写页面通道**（`pages/views/<id>.tsx` + `nocode guard-pages --apply`）下全部不成立。

| round-13h 的结论 | 本轮 | 实测证据 |
|---|---|---|
| `?v=` 不改变页面（还被记成 D0 的一个 major） | 四个变体各自的标题/副标题/版式 | `?v=gap` → Cover the Gap…；`?v=plain` → 单页 10 控件；`?v=typeform` → 逐题 5 步 |
| `?state=TX` 不生效 | 生效，且与 `?v=` 可组合 | `?v=gap&state=CA` → 「…in California」+ (814) 555-1004 |
| typeform 输邮编后卡住 | 逐步实测通过 | Step 1 of 5 → 2 → **输邮编 → Step 3 of 5** → 4 → 5 → 提交 |
| 感谢页（Lead 标签/粘性呼叫短信/预填/回电/紧迫感/社交证明） | 全部有 | `Lead #8BC805DB · TYPEFORM`、`sms:…?&body=Hi%2C%20I%20just%20submitted…`、390px 下 `position:fixed` 底栏 |
| gtag / Meta Pixel | 每个访客页 5 个脚本 | `script[data-gtag]` / `[data-gtag-inline]` / `[data-meta-pixel]` / `[data-gtag-geo]` |
| 月/日/年下拉与 autocomplete | 三个下拉 + 每个控件都有 autocomplete | `name/postal-code/bday-month/bday-day/bday-year/tel/off` |
| 50 州 × 内容 | 50 条（49 州 + DC，无 NY，按请求原文） | StateContent 播种 50 |
| 漏斗**流失率**（原来只有计数） | 手写漏斗页按 distinct session 算相邻步骤比率 | 138→102→86→69→57→48→43，26.1%/15.7%/19.8%/17.4%/15.8%/10.4%，并标出最大流失步 |
| 后台统计为零 | 非零 | 落地访问 147 / 线索 22 / 新线索 14 / 已预约 3 |

## 本轮在 round-29 那份基础上又补的（round-29 自评 7.2 的扣分项）

| 补的 | 为什么上一轮丢分 | 实测 |
|---|---|---|
| **电话字段** 进表单（`autoComplete="tel"`），三种版式的最后一组 | R024 点名「even phone」，而上一轮的表单**根本没有电话输入**——Lead 实体有这一列，页面没画 | `#phone` 填 `(512) 555-0177` → 入库；`plain` 版式 10 个控件全部带 autocomplete |
| 每个控件加 `name` 属性 | 上一轮只有 `data-field={name}`（插值），DOM 里 `name` 全是空串，浏览器自动填充与外部判据都看不见（记忆 `authoring-one-page-costs-four-gates` 第 4 条的浏览器侧） | `["","fullName","zip","dobMonth","dobDay","dobYear","phone","beneficiaryName","beneficiaryRelation","safetyKeyword"]` |
| **逐州三条证言**，落地页也有 | D1.24 要的是「所有剩余州的**落地页**各含 3 条」；上一轮只有感谢页上三条通用文案 | `?state=TX` → 「WHAT TEXAS FAMILIES SAY」+ 三条以「— Ray T., 68 — Texas」署名的证言；`?state=FL` 是另一组 |
| 像素 **advanced matching** | R001 的原句是「why does it say unknown us」；上一轮 `fbq('init', ID)` 不带任何地理参数，正是产生 unknown 的写法 | `script[data-meta-pixel]` 的 `data-pixel-state=tx`，脚本正文含 `{country:'us',st:'tx'}`；另发一条 `gtag('set',{country:'US',region:'US-TX'})` |
| **真实 `/logo.svg` 资源** + `--brand-red` 变量 | 上一轮 logo 是页面里内联的 `<svg>`，`--brand-red` 从未定义（D1.23/D3.3/D3.4 都点名了变量名） | `img[data-brand-logo][src="/logo.svg"]`；computed `--primary: #1e3a5f`、`--brand-red: #c41e2a` |
| `utm_term` → Ad set | D1.18 原文是「显示广告集（Ad Set）列，且能正确显示 **utm_term** 值」，上一轮只读 `?adset=`/`?utm_content=` | `?utm_term=AG-brand-exact` → Lead.adSet = `AG-brand-exact`（API 回读） |
| 交付仓库初始提交 | D3.1/D3.2 上一轮 0 分 | `generated-app` 是名为 conversion-engine 的 git 仓库，417 个文件一条初始提交，无 remote（HANDOVER 里给了 `gh repo create --private` 的一行） |

## API 实测（每条一次成功 + 一次被拒）

| 规则 | 成功 | 被拒 |
|---|---|---|
| 访客只能建不能读 Lead | `POST manusDomain.create` 200，返回记录 id | 匿名 `list Lead` → **403 `Role is not allowed to read Lead`** |
| ZIP 格式 | `zip=90210` 入库 | `zip=NOT-A-ZIP` → **400 `ZIP code has an incorrect format`** |
| 注入 | `Robert'); DROP TABLE manus_records;--` 作为纯文本入库 | 表仍在（随后计数不变），值原样返回、未执行 |
| 管理员身份 | `evalSignIn(eval.role1@example.test)` → JWT → `list Lead` 22 条 | 无 token 同一请求 403 |

（三条探针记录用带 `expectedVersion` 的 `remove` 当轮删干净了，交付数据里没有 `Api Probe` / DROP 那行。）

## 仍未满分的

- **D1.15 = 0.6**：像素的 advanced matching 写法对了，但 `META-PIXEL-ID` 是占位符，「unknown us 已消失」只能在 Meta 后台验证，产品这一侧证不到头。
- **D1.11 / D1.13 / D1.22 / D1.24 = 0.85**：回电按钮记的是 `cta_callback` 事件而不是 `Lead.callbackAt`；多步表单中间步骤的按钮文案是 Continue；gtag 的转化 ID 是占位符；逐州证言是按州名从词表派生的，不是逐州手写。
- **D3.1 = 0.7**：仓库名与初始提交都真实，「私有」只能以「没有 remote、从未发布」证明。
- 黄金流程里的「Cloudflare Access」用评测口令门代替——这是本仓库唯一的身份门，已在 D8 计分里扣过。

## 通用缺陷

无。本轮一行渲染器源码没改：所有增量都在这一份产品自己的手写页面、`index.css` 的一个变量和 `public/logo.svg` 上。
