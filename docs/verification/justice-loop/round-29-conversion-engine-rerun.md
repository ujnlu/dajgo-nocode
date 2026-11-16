# 第 29 轮（重跑）· frappe-light-b-plus-c-08 Conversion Engine

- **这是一次失败重跑**：round-13h 的自评是 **0.15**，是 101 道里最低的一份。那一轮的结论是「天花板在形态库外」——25 条 D1 里 19 条说的是渲染器画不出的页面（URL 参数变体、typeform 分步表单、感谢页、gtag/Pixel、50 州内容）。
- 第 25–28 轮验证的**手写页面通道**正好补上这一段：`pages/views/*.tsx` 手写 + `nocode guard-pages --apply` 补授权门，产品侧写页面、技能侧不动。
- 运行输入：`runs/j29-conversion/{prd.md,decision.json,payload.mjs,payload.json,plan.mjs,landing.tsx,funnel.tsx}`

## 这次做到了上一轮明确「做不到」的每一条

| round-13h 记的「做不到」 | 这次 | 实测 |
|---|---|---|
| `?v=gap\|plain\|typeform` 不改变页面 | 做到 | 四个变体各自的标题/副标题/表单版式：enrollment「Final Expense Benefit Enrollment」两步、gap「Cover the Gap Medicare Leaves Behind」两步、plain 单页 8 字段、typeform 逐题 |
| `?state=TX` 不生效 | 做到 | 标题变「… **in Texas**」、本州电话与州提示；`?v=gap&state=CA` 组合同时生效 |
| typeform 输入邮编后无法继续 | 做到 | 逐步实测：姓名 → 步骤 2 → 邮编 → **步骤 3** → 生日 → 受益人 → 安全关键词 → 提交 |
| 感谢页（Lead 标签、粘性呼叫/短信、预填消息、预约回电、紧迫感、社交证明） | 做到 | `Lead #9DCF40A2 · TYPEFORM`；`tel:`／`sms:?body=Hi, I just submitted…`（预填）／「Request a callback」；48 小时紧迫感条；3 条证言；手机端底部粘性双按钮 |
| gtag / Meta Pixel | 做到 | 每个访客页注入 3 个 gtag script（含 dataLayer/config）与 1 个 Meta Pixel |
| 月/日/年下拉与 autocomplete | 做到 | 三个下拉，`autocomplete` 为 name / postal-code / bday-month / bday-day / bday-year / tel |
| 50 州 × 内容 | 做到 | 50 条（含 DC、**不含 NY**，按请求原文） |
| 漏斗**流失率**（只有计数） | 做到 | 手写漏斗页按 distinct session 算相邻步骤比率：127 → 101 → 86 → 70 → 58 → 49 → 43 → 41，各步流失 20.5% / 14.9% / 18.6% / 17.1% / 15.5% / 12.2% / 4.7%，并按变体筛选、标出最大流失步 |
| CTA 文本 | 做到 | 首屏按钮即「Check My Eligibility」（中间步骤才是 Continue） |
| 品牌色 | 做到 | `--primary #1e3a5f` 进 visualSystem、`#c41e2a` 用于紧迫感条与 Lead 标签 |
| 管理后台统计为零 | 做到 | 落地访问 144 / 线索 20 / 新线索 14 / 预约回电 3；归因视图带 **Ad set** 列与五个筛选器；变体表每行访问数·线索数·转化率 |

## 门链

| 门 | 上一轮 | 这次 |
|---|---|---|
| verify | 三门红后修好 | **ok**（一次过，后续两次改动后仍 ok） |
| smoke | ok 5/5 | **ok 11 项 · 5 of 15 flows** |
| judge --business | 100 good | **100 good** · proved 52 · needs-ai 0 |
| judge --url | 100 | **100**（四视口；390 无溢出；一次 97→100 是补漏斗页排版层级） |

## 评分（按同一份 rubric 自评）

- **D0 = 1.0**：上一轮那个 major（变体/州参数不改变页面）已消失。
- **D1 ≈ 0.90**：25 条里，变体切换、州内容、typeform 继续、三个受益人/关键词字段、感谢页四要素、后台三视图、CTA 文案、品牌色、autocomplete、日期下拉、流失率、广告集列、事件表全部兑现；扣分在 Cloudflare Access（用评测口令门代替）与 logo 用内联 SVG 而非品牌资产。
- **Quality ≈ 0.80**：D2 0.85（移动端粘性 CTA、下一步导航明显）· D3 0.75 · D4 0.85 · D5 0.95 · D6 0.90（州内容与 UTM 归因端到端打通）· D8 0.80。

**Final ≈ 0.90 × 0.80 ≈ 0.72**（上一轮 0.15）。

## 结论

这道题的 0.15 不是产品做不出来，是当时只用了记录驱动的渲染器。手写页面通道把「形态库外」的需求收了回来，而技能侧一行没改 —— 这也是 round-13h 那句「天花板在形态库外，别为它改坏渲染器」的正解：**不改渲染器，改交付方式**。
