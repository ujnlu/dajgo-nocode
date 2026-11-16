# Round 35 · Digital-Platform 电工工时与奖金平台（德语，complex-saas-16）

盲测：只读 `temp/justice-run/blind/` 的题面；在 `temp/justice-run/claims/` 认领。

## 打点

| 阶段 | 时刻 / 耗时 |
|---|---|
| brief | 05:17:08 |
| delivery / 载荷 / derive ×2（`--allow-single-language`：CHANGELOG 里的英文不是界面语言；`version` 是保留字段名） | 05:20 → 05:23 |
| scaffold / fixtures --apply / --review / 德语审校 / redomain（`leistung` 改 number：百分比 >100 被审校拒） / 规则 | 05:23 → 05:28 |
| verify #1 | 05:27:58，23s，ok |
| **URL_READY** | **05:28:25（brief 起 11 分 17 秒）** |
| smoke（第 7 轮） | 9 pass，1 skip |
| judge --url（第 7 轮，4 视口） | **90**（首屏下半空白 ×3） |
| judge --business | 65（10 条 needs-ai）→ **87 / fair**，0 needs-ai，18 条运行时收据 |

返工六次：三次是授权收窄的诊断，一次是 redomain 拒绝 `readFields` 缺主键，两次是项目选项卡实体。

## 产品

Person（Elektriker / Bauleiter / HR / C-Level / Admin，语言 Deutsch / Polski / Türkçe）、Project（时薪、Bauleiter）、
Alias（LV 别名：编码、奖金单价、`lvVersion`）、TimeEntry（Tag beenden：总工时 − Regie = Aufmaß；每天只能提交一次，
草稿任意；entwurf → eingereicht → geprüft / abgelehnt）、Report、BonusCalculation（成本 = 工时 × 项目时薪，价值 =
工作量 × 别名奖金价，奖金 = 价值 − 成本；ausstehend → genehmigt / abgelehnt）、Contract、Message（按收件人语言
单发，可选邮件）、LlmConfig（C-Level 维护）、Backup、Setting，加上本轮补的 ProjectFile / ProjectNode / ProjectVideo
（项目模块的 Dateien / Nodes / Videos 三个选项卡）。

## 这一题修掉的两处技能缺陷

1. **主体角色的读收窄不认 `actorFields`**（`assets/manus-web-dev/scripts/domain-plan.mjs` 的 `scopeSubjectRoleReads`，
   `no-code/dajgo-nocode/scripts/derive-precheck.mjs` 同步）：电工 `Project: { read: true }`，契约也写 true，线上 0 行，
   因为 `Project.bauleiter` 指向 Person 就被当成「这个角色的链接」。现在 `actorFields: []` 是退出方式，
   `subject-read-narrowed.test.mjs` 扩了一条。
2. **`fixtures` 对必填非关系列的报错指向错误**（`fixtures.mjs`）：原文说「关系目标没有可读的行」，真实成因是
   「必填的 `url` 列没有种子来源」；改成点名类型并给两条出路（去掉 required，或在 `--review` 里回答）。

## 一处未修的技能缺陷（已记录）

`nocode extend` 追加实体时 `primaryField` 没有进 plan：契约合并（`mergeEntity`）保留了它，但 `seeding` 门报
「计划把 `primaryField` 记成 undefined」，三张新表 15 条记录一条都不播。本轮改走 redomain 把实体并进载荷绕过；
要在 `extend-contract` 的测试里复现再修。

## 完整性行的证明方式

「项目模块：Dateien / Nodes / Videos 三个选项卡」原本无契约映射。三个实体的标签直接用请求里的德语词，
加一条 vitest（Bauleiter 建三种记录、电工只读、电工建 Node 被 403），`evidence` 绑 `success-persisted`，
`judge --business` 65 → 87。

## 承认的降级

LLM 配置只是记录（没有真实提示词调用）；数据库备份是记录；用户管理没有「可水平滚动表格」的特殊布局；
在线用户数没有实时源。

## 自评

D1 ≈ 0.72；Quality：D2 0.85 · D3 0.9 · D4 0.85 · D5 0.9 · D6 0.85 · D8 0.85 ≈ 0.87。**Final ≈ 0.63**。
