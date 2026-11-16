# Round 28 · frappe-light-b-only-03 · 教练每周训练计划（tr-TR）

盲跑 PRD（`temp/justice-run/blind/frappe-light-b-only-03__-.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；评价标准在 URL 出来之后才读。
运行根 `/home/ubuntu/lhs/jt-runs/plans03`，URL `http://127.0.0.1:4330`。载荷、决策脚本、审校脚本、计时、取证在 `runs/j27-plans/`。

## 计时（brief → 四门全绿 189s；URL 111s）

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief / delivery | 1s | 包 `tob/saas-dashboard` 覆盖 18%，走 derive |
| payload 编写（首轮） | ~3m | Team / WeeklyPlan(draft→published) / Session / Drill，两个 rollup 计数，EntityForm `/app/plans/new`，导航 Planlar/Seanslar/Driller/Takimlar |
| derive ×2 / scaffold | 2s / 9s | 第一次 `NOCODE_CORE_JOURNEY_UNCOVERED` 指出 §7 的表单页，补 EntityForm |
| fixtures + 土耳其语审校（含关系列） | ~60s | 关系值靠 round-26 的修复按作者写的配对，23 处重连全部正确 |
| verify → preview | 19s → 8s | 32/32 结构 proved，7 条 needs-ai |
| smoke ∥ judge --url | 70s | 5/12 流程；judge --url 100 |
| judge --business | 2s | **75/disqualified**：3 条「提交后创建计划…」workflow 句 + 1 条「界面使用土耳其语文案」 |
| 修复后 smoke → verify → judge --business | ~90s | 39/39 proved，**100/good** |

## 技能源码修复

1. **CRUD 回执一族**：判据把「填写…提交后创建计划」归到 workflow 家族、要 `success-persisted`，而 smoke 刚在同一个 preview 上跨上下文读回了同一个动词的写入——那就是回执，只是没人写到这些行上。新增 `crudProbePlan / runCrudProbes / bankableCrudProbes`，按判据自己点名的 `<实体>.<动词>` 对上 smoke 的 mutation / cross-context-persistence 结果；跳过的动词不入账。
2. **语言主张拼写**：`deliveryFormClaim` 补「界面使用…语文案 / …语界面 / …语支持」与常见语种名；页面 `<html lang="tr">` 与契约 tr-TR 对上即回执。

## 评分（冻结 rubric）

D0 = 1.0。D1（9 条）= **0.917**：列表 1.0；新建表单页创建 draft 但未跳转详情 0.85；详情 1.0；Yayinla→Yayinda 1.0；会话列出但未按星期分组 0.85；「Seans ekle」为弹窗「Yeni · Seans」0.85；练习按创建序非 sortOrder 0.85；「Drill ekle」同上 0.85；可启动 1.0。
Quality ≈ 0.868（D2 0.89：列表是表格非 Card；D3 0.667：无 Next.js `actions.ts` 文件；D4 0.97；D5 0.89；D6 1.0 土耳其语术语全部出现；D8 0.73）→ **Final ≈ 0.80**。

## 教训

- judge --business 的 disqualified 先看 needs-ai 的 `reason`：这轮四条里三条是判据点名的 `WeeklyPlan.create`，回执就在同一轮 smoke 的结果里，不是产品缺陷。
