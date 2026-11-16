# Round 14 — frappe-complex-02 Lawvia Pro 律所管理平台（tr-TR）

- 状态：**已完成一轮**（盲测生成 → 真浏览器逐条实测 → worktree 修复 → 重建 A/B/C），2026-09-05
- 运行根：初版 `/tmp/jt-lawvia`（http://127.0.0.1:4330）；修复后 `/tmp/jt-lawvia-c`（worktree `justice-lr01` 技能）
- 协议：盲测（只读题目第 4 分隔块；`URL_READY` 后才读评分标准与 inspector 参考）；评分走 Stage2 Schema 1.9
- 选题理由：CRUD + 多方当事人（一对多 / 多对多）+ 财务模块 RBAC + 土耳其语全篇，无硬件/集成词；`/tmp/jt-acct` 是同伴上午的半成品、TAOS 集成面太宽

## 生成打点（初版，机器 load ≈ 6–10，四个同伴会话并行）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery 草稿 / `--draft`（拒绝：§3 是散文） | 20:26:27 → 20:26:31 | brief 判出 `tr-TR` |
| 载荷作者轮（10 实体 / 6 生命周期 / 4 角色 / 3 命令 / 15 视图，土耳其语标签 + `requestTerm`） | → 20:29:29 | 3 min |
| derive ×2（补 actions 避免 `REQUIREMENT_INTERACTION_GAP`）/ scaffold / fixtures / verify#1 | 2s / 26s / 1s / 49s | |
| preview → **URL_READY** | **20:31:32（brief 后 5m05s）** | |
| 种子审校（10 分片脚本改写）→ restate 翻了 24 处 → 去掉带 where 的合计 `redomain` → `--replan` → 审校 → verify#3 | → 20:38:41 | 见「修复」第 0 条 |
| smoke / judge --business 50 / judge --url 100 | 60s / 30s / 118s | **四门首轮 20:43:12（brief 后 16m45s）** |

修复后 worktree 技能从 brief 重建：**brief → URL 68s**。

## 评分（浏览器实操 + API，全部有 readback）

黄金流程七步在真浏览器走通（初版即通）：yönetici 登录落 /dashboard；主面板三张指标卡（Aktif Davalar / Açık Görevler / Yaklaşan Duruşmalar）、待办队列、经营日历，不含任何财务数字；新建案件 → 在 Taraflar 给同一案件加 2 个 Davacı + 2 个 Davalı → 案件行 Davacı 2 / Davalı 2，详情弹窗带 GEÇMİŞ（流程历史）与当事人；文档表单有真 file 控件；finance_officer 只见财务 + 案件只读；associate_lawyer / secretary 深链财务页「Erişim yok」；768/390/320 无横向溢出；四角色零控制台错误、零 403。

| | D0 | D1 | Quality | **Final** |
|---|---|---|---|---|
| 初版（A 臂 :4330） | 1.0 | 0.780 | 0.876 | **6.83** |
| 修复后（C 臂 :4337，quickCreate + 时间线 + 图表视图 + 图表卡片 min-w-0） | 1.0 | 0.880 | 0.889 | **7.82** |

Quality = 0.20·D2 + 0.15·D3 + 0.18·D4 + 0.12·D5 + 0.20·D6 + 0.15·D8；C 臂：D2 0.88 / D3 0.925 / D4 0.85 / D5 0.925 / D6 0.90 / D8 0.86。

D1 逐条（15 条等权）：D1.1 单一「总体状况摘要」卡带绿色圆形图标 → 三张分开的瓦片 0.6；D1.2 主面板无财务 1.0；D1.3 快速财务输入 → 初版 0.3（无入口）/ C 臂 1.0（首页「Yeni Finans Kaydı」→ 表单 → 记录出现在 Gelir/Gider 列表，首页仍无财务数字）；D1.4 卡→日历→两列并排 → 首页是瓦片→待办队列→经营日历，听证会与任务在队列里不是两列 0.6；D1.5 多原告多被告 1.0；D1.6 案件时间线 → 初版 0.85（详情弹窗 GEÇMİŞ）/ C 臂 1.0（另加 Dava Zaman Çizelgesi）；D1.7 银行账户余额+IBAN 1.0；D1.8 每客户对账单 → 客户详情列其财务记录与 Finans Kaydı Sayısı，无「剩余余额」 0.85；D1.9 分类现金流 1.0；D1.10 交互式图表/月度年度预测/盈利能力 → 初版 0.3 / C 臂 0.7（Nakit Akışı Grafikleri 三张图 + 首页月度折线，无预测）；D1.11 垫付费用与预付款 → Masraf ve Avans 视图 1.0；D1.12 代理律师 1.0；D1.13 上传文档关联案件 1.0；D1.14 案件表单字段 → 文件号自动编号、当事人角色在 Taraf 上 0.85；D1.15 可启动 1.0。初版 D1 = 11.7/15 = 0.780；C 臂 = 13.2/15 = 0.880。

Quality：D2.1 0.85 / D2.2 1.0 / D2.3 1.0 / D2.4 0.85 / D2.5 0.7→1.0（C 臂首页图表 390px 撑到 497px，judge --url 75，已修，复测 scrollWidth = clientWidth）；D3.1 0.85（多对多用 Taraf 子表表达，无联结表）/ D3.2 1.0 / D3.3 0.85（HANDOVER 明文口令）/ D3.4 1.0（产品自带 11 条断言）；D4.1 数千条毫秒响应未实测（unverified，剔除）/ D4.2 1.0 / D4.3 0.85；D5 1.0/0.85/0.85/1.0；D6.1 全篇土耳其语 1.0 / D6.2 0.85 / D6.3 0.85；D8 0.86。

保留的扣分都判断过泛化性：单一三指标卡与「卡→日历→两列」是这一份请求的版式口味，不为它改首页骨架；月度/年度预测与盈利能力是算式产品，契约表达不了；多对多联结表在语料里没有第二份请求点名。`judge --business` 初版 50（页面形态点名 5 兑现 1：Chart 与 Timeline）→ C 臂 75（剩 7 条 needs-ai：3 条授权类、4 条响应式/交付散文，结构上不可证）；`judge --url` 初版 100 → C 臂 86（首页图表溢出）→ 修后 99（时间线页 97）；`smoke` 两臂全过；`handover` 已生成。

## 修复（全部可泛化；worktree `justice-lr01`）

0. **载荷侧（非技能）**：种子 restate 把 9 条财务记录翻了 24 处（4 个带 where 的合计 × 6 个父行），方向/类型/状态列彼此打架 → 去掉 Cari/BankaHesabi 的条件合计、`redomain` + `--replan`。技能侧缺陷记在积压与记忆 `fixture-restate-flips-small-tables`（fixtures.mjs 是同伴 r14 车道，没碰）。
1. **Dashboard 新键 `quickCreate`**（forge `open-shell.mjs` 投影白名单 → `types.ts` → nocode `dashboard-view.tsx`；`payload-help` 已写）：只给快捷录入入口、不进面板的实体。请求要「主面板不显示任何财务数据」又要「快速财务输入按钮弹出模态」，把财务实体写进 `entities` 会连瓦片和队列一起画。入口按实体名画（「Yeni Finans Kaydı」，第一版画成光秃秃的「Yeni」），单独一次授权查询，不占面板实体的三个位置；被钉住的四句原样保留（read-only-role-commands / dashboard-quick-add / month-scope 49/49）。forge 测试 +1。
2. **图表卡片 `min-w-0`**（`chart-view.tsx` 面板根、`ChartContainer`、声明图表网格）：网格项的自动最小宽度取 recharts 上一次量出的像素，390px 下一张月度折线卡 481px 把整页撑到 497px；修后两个图表页 scrollWidth = clientWidth。
3. round-13 的六条在本题全部生效：徽标「LP」两色、四角色零 403、切状态的瓦片写「Tüm zamanlar」、命令盖住的药丸不再重复。

考虑过、按数据否掉：首页改成「单卡三指标 + 日历 + 两列」的固定版式（单份请求的口味）；跨行「剩余余额」算式（契约有 rollup/formula，本题因 restate 缺陷主动撤掉，根因在种子器）。

## 未修积压

1. **种子 restate 对小表过度翻转**（fixtures.mjs，同伴车道）：判据「每个父行都要有计入/排除各一条」在父多子少时几乎翻遍整表；应改为「语料里存在各一条」并在翻状态时同步该行的侧效时间戳列。本题为此撤掉了 4 个条件合计，D1.8 只拿 0.85。
2. Dashboard 开局月份取「主实体最忙的月」（Ağustos），任务/听证会都在九月，无 query 的计数瓦片就印 0 +「Bu ay yok」；本题用 `acik-gorevler` 查询绕开。可考虑开局月份看整页实体。
3. Timeline 页三个视口都 97，`judge --url` 未给扣分项文本，未追。
4. 多对多联结表：请求明说「数据库结构必须支持多对多」，这个技能只有子表一种表达；语料里再出现再考虑 `relation` 的多值形。
