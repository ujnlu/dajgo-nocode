# Round 20 — ISG Arşiv 职业安全健康档案系统（complex-saas-26）

盲跑：URL 产生前没读评价标准。产物 `/tmp/jt-isg/app`，URL `http://127.0.0.1:4334`（`eval.isg@` 专家、`eval.role2@` 管理员、
`eval.plasiyer@`、`eval.role4@` 普通用户、`eval.role5@` 客户，均 `@example.test`，口令 `EvalOnly!2026`），交付说明 `HANDOVER.md`。
产品语言 tr-TR（brief 自己推出来的），货币 TRY。§7/§9 未由用户约束，所以 rubric 少了「照原图布局」这一类。

## 打点（主干 nocode `6e44fbd1`）

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief | 0s | pack `operations-backoffice` 24%，未报 under-covers；仍走 derive |
| delivery + 载荷手写 | ~2m | 12 实体、5 角色、6 条提醒、2 份 PDF（Kuzey Evraklar）、4 条查询、21 个视图 |
| derive / scaffold | 1s / 14s | 一次过 |
| fixtures + 轻量审校 | ~1m | 12 张表；一次被「两条评审类型只差名字」拒 |
| 手写 `business-rules.ts` | ~2m | 规则化自动审批（签名/页数/关键字）、有效期、同类归档、合同期限、缺训、代表数 |
| verify / preview | 33s / 5s | |
| **brief → URL** | **6m27s** | |
| smoke / judge --business / judge --url | 46s / 12s / 83s | 4/4 + refusal/withheld · 75（8 条 needs-ai 全是「AI 审批」不变量）→ 绑定回执后 **100 good**（38/38 proved）· **100** |
| evidence（vitest 4 条：拒/批/待审+手动送审+管理员独占、归档、派生规则、角色边界） | 见 regate.log | |

## 按冻结 rubric 逐条打分（探针 `/tmp/jt-isg/probe.mjs`）

D1 是 17 条等权（各 0.059）。「AI」在这里做成了按管理员配置的规则跑的确定性检查——评审要的四件事
（签名、页数、内容、拒绝原因、可修正重提、无法判定时手动送审、管理员独占批准）全部成立。

| 条目 | 分 | 证据 |
|---|---|---|
| 1.1 四大模块入口 | 1.0 | 合同 / 评审 / 提醒（铃铛 + 6 条规则）/ 统计报表 |
| 1.2 管理员全见、普通用户只见相关 | 0.6 | 角色菜单与增删改按角色；普通用户只读全部而非「自己的」 |
| 1.3 多文件 ≥100MB、自动识别类型与公司 | 0.3 | 单文件上传，类型与公司手选 |
| 1.4 自动审批/拒绝附原因/重提/手动送审/管理员按钮 | 1.0 | 未签名 → Red「İmza bulunamadı」；改签名后「Düzeltip yeniden gönder」→ Onaylandı；「Manuel onaya gönder」；管理员队列有 Onayla/Reddet |
| 1.5 无专家/医生时自动停用公司 | 0 | 未做 |
| 1.6 15 种类型有效期、到期归档、新文件归旧 | 0.85 | 6 种类型；新批准即归档旧同类（探针「Arşiv」页 2 行）；到期靠提醒不靠 cron |
| 1.7 培训名单 + 表单 + 缺训匹配 | 0.6 | 员工名单、培训表单（参与者文本）、按最后培训日期算缺训；无 TC 比对 |
| 1.8 提醒规则可配置、自动触发、普通用户只读 | 0.6 | 6 条提醒声明在契约里，管理员不能在界面改规则 |
| 1.9 公司列表字段 + NACE 提取 + 过滤 | 0.85 | 列表含地址/危险等级/员工数/NACE，按危险等级筛选；NACE 不从 SGK 号提取 |
| 1.10 员工代表按员工数自动分配 | 0.6 | requiredRepresentatives 按 6331 规则算（120 人 → 3）；代表本人手工登记 |
| 1.11 专家管理搜索过滤 | 1.0 | |
| 1.12 Plasiyer 收款：未付发票、余额、沟通结果 | 1.0 | Tahsilat 7 行；Firma.openInvoices rollup；沟通结果闭集 |
| 1.13 首页 Panelim + 全局公司过滤器联动 | 0.3 | 首页 4 指标 + 图表页；无全局公司过滤器 |
| 1.14 管理员面板：AI 规则配置、NACE Excel、多管理员 | 0.6 | 评审类型页可配签名/页数/关键字规则；无 Excel 上传 |
| 1.15 Kuzey Evraklar 生成 + 打印 + 扫描上传归档 | 0.6 | 合同/代表 PDF 可下载打印；扫描件回传是 Evrak 的 file 字段 |
| 1.16 管理员删除文档 | 1.0 | |
| 1.17 可启动 | 1.0 | |
| **D1** | **0.665** | |
| D2 | 土耳其语 1.0（`lang=tr-TR`，chrome 与数据全土耳其语）· 完成度 1.0（judge --url 100）· 响应式 1.0 | 1.0 |
| D3 | 可复现 1.0 · 真实断言 1.0 | 1.0 |
| D4 | 稳定 1.0（零 console error）· 失败路径 0.85 | 0.93 |
| D5 | 角色隔离 0.85（Plasiyer 开 /evraklar 得「Erişim yok」；普通用户无写按钮）· 无凭证 1.0 · 非法输入 0.85 · 账号落点 1.0 | 0.93 |
| D6 | 规则审批 0.85 · 生命周期归档 0.85 · 缺训匹配 0.6 · Kuzey Evraklar 0.6 · WhatsApp/SMS 适配 0.6（sms kind，凭据外置，mock）· NetGSM 0.6 · Gmail 0.6（smtp）· Paraşüt 0.3（只存了 syncedAt）· ISG Katip Excel 0 | 0.56 |
| D8 | 0.75 · 0.85 · 0.75 · 0.5×4 · 1.0 · 0.85 · 0.75 | 0.77 |

Quality ≈ 0.20·1.0 + 0.15·1.0 + 0.18·0.93 + 0.12·0.93 + 0.20·0.56 + 0.15·0.77 = **0.85**，D0 = 1.0 → **Final ≈ 0.57**。
天花板约 0.65：多文件大上传+自动识别、全局过滤器、cron、Excel/Paraşüt 集成、TC 名单比对是这份 PRD 的四成。

## 这轮没有改 skill

这一题 verify/smoke/judge --url 一次绿；产品级的「AI」全部落在 `business-rules.ts`。记下的：规则化自动审批在 `beforeCreate`
里决定 status 是可行的（状态列虽是 required，规则覆盖用户的选择）；`afterTransition` 里改同一条记录要重读再写。
