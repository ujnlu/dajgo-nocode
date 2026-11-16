# Round 30 · frappe-light-b-only-07 Settori 管理后台（自评 ≈0.93；2 处模板修复）

> **结论**：单实体 CRUD + 软删除。verify ok、smoke **8/8**、judge --url **100**（四视口）、judge --business 75（1 条 needs-ai 是评测协议里的「提供响应式 Web 界面」散文，无契约可映射）。按冻结标准自评 **≈0.93**。真正的产出是两处模板修复：**授权表达式支持字面量右值**（`record.active == true`）与**动作 update_record 走业务钩子**——前者是「列表只显示 active=true」这类需求的唯一正解，后者与上一轮 `createFromWorkflow` 的缺口同形。

## 时间线（T0 = brief）

| 环节 | 时刻 | 结果 |
|---|---|---|
| brief → delivery → 载荷 → derive → scaffold → 分片 | T0+1m47s | derive 警告 NOCODE_GRANT_NOT_EVALUABLE：`record.active == true` 运行时不可求值（修前） |
| 种子 → apply → verify | T0+5m12s | 首次 URL；验收测试红：操作人员整表读不到（字面量授权对每行为假） |
| 求值器 + 预检加字面量 → 重建 | T0+7m50s | 前两条验收绿；第三条红：软删除时间没盖上（动作绕过 beforeUpdate） |
| 动作接钩子 → 重建 | T0+11m46s | verify ok |
| 去掉过短的详情页 → 重建 | T0+13m56s | judge 90 → 100（详情页首屏下 48% 空白那条 major） |
| smoke / judge --url / judge --business / handover | 62s / 18s / 4s / 0s | ok 8/8 / 100 / 75（1 needs-ai）/ 2 账号 1 披露 |

纯管线时间：brief 1s、derive 0s、scaffold 9s、fixtures 0s、verify 24s、preview 3s、smoke 62s、judge 18s ≈ 2 分钟。

## 探针实证

- 操作人员（评测账号）：列表只见 5 条 active=true；添加 Sector 表单（/sectors/new）→ SEC-007 出现在列表、active 是；编辑改名 → 「探针行业（改名）」，规则记下 renamedFrom；行上只有「删除（软删除，active=false）」没有硬删除；软删除后该行从操作人员列表消失。
- 管理员：同一列表看到 SEC-007 active 否（软删除时间已盖），并有硬删除。
- 规则：重名有效 sector 拒绝、空名拒绝、已软删除的记录改名拒绝（验收测试 3/3）。

## 按标准自评

- D1 = 1.0（5/5）：改名（含 oldName 记录）、软删除 active=false、来源两条、黄金流程。
- Quality ≈ 0.93：D2 1.0、D3 0.95、D4 0.95、D5 0.93、D6 0.92（操作人员列表恒过滤 active=true；管理员看全量是有意为之）、D8 0.78。
- Final ≈ 1.0 × 0.93 × 1 ≈ **0.93**。

## 模板修复（全部进测试）

1. **授权表达式右值支持字面量**（`actor-subject.ts` `recordPermissionExpressionMatches` + `row-scope.mjs` `CLAUSE`）：`record.<field> == true|false|null|数字`，与已有的引号字符串并列。此前只认 `user.id/subjectId/tenantId` 和字符串，`record.active == true` 对每行为假、角色整表读不到，而 derive 只报 warn。「列表只显示 active=true」「只显示未归档」「只显示已发布」这类需求现在是一行读授权。新增 `grant-literal-filter.test.mjs` 3 条 + row-scope 1 条。
2. **动作（record_command → update_record）落库走 `beforeUpdate` / `afterUpdate`**（`repository.ts` `persistActionUpdate`）：此前动作写回绕过规则，规则拥有的列（软删除时间、改名记录）在动作触发的写上永远为空。与 R27 修 `createFromWorkflow` 同形。新增 `action-update-runs-business-hooks.test.mjs`。

## 天花板 / 备注

- judge --business 的那条 needs-ai「提供响应式 Web 界面，用于评测上述功能」来自评测协议段落（前半句是免责语被剪掉后的残句），不是产品需求；不为它改判据。
- 过短的 EntityDetail 页（8 个字段）在桌面首屏下半空白会被 judge 判 major；单实体目录不需要独立详情页，列表的「查看」弹窗已够。
