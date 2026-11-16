# Round 28 · complex-saas-24 · PorterOps 企业运营管理平台

试题：`temp/justice/complex-saas-24__PorterOps_-_企业运营管理平台.txt`（PRD 1890 字，rubric 53 条，D1 25 条）。
盲做：URL 出来之前没有读 rubric；评分段在 URL 就绪后才抽出来对照。

## 时间线（brief → URL 11m43s，全部在 20 分钟内）

| 阶段 | 用时 | 说明 |
| --- | --- | --- |
| brief / delivery / derive | 3s | 行业包只覆盖 17%，域全部手写（10 实体 / 15 视图 / 4 角色 / 1 报表 / 2 文档） |
| 载荷微调 + derive2 | ~4 min（人工） | Channel 主字段、清洁伙伴行级范围、维护费用合计 |
| scaffold | 14s | |
| fixtures --apply / --review / 审校脚本 / --apply --reviewed | ~3 min（人工） | 12 处物业、伊比利亚城市；预订日期按状态分布 |
| verify | 25s | 29 道门全绿 |
| 业务规则 + 8 条验收测试 | ~3 min（人工） | vitest 85ms |
| preview 就绪 | ~30s | 03:42 左右（轮询错认端口多等了 3 分钟，未计入产品） |
| smoke / judge --url / judge --business | 128s / 112s / 21s | ok / 100 / 100 good |

后续三次 redomain（每次 12–15s + 播种 1s + verify 20–30s）：把「确认即计费」「只计已入住/已退房收入」「收据上传」「租赁字段」「两份 PDF 文档」「五张声明图表」加进契约。最终：verify ok、smoke ok、judge --url 100（4 视口）、judge --business 100/good（24/24 proved）、handover 生成。

## 按 rubric 自评（公式：D1 × Quality × D0）

D1（25 条等权）：入职向导 0、添加资产+文档 0.85、OTA 自动填充 0、手动预订 1、收件箱解析 0、预订状态 1、跨月预订 1、定价模型 1、清洁任务自动生成 1、手动分配（伙伴或自己）0.85、确认即计费 1、清洁费不回溯 1、损益表 30/90/YTD 0.6（只有按月/全年）、起始月份 0.6、跨月按天分摊 0.3（只有每晚净收入列）、收入状态过滤 1、运营成本+收据 1、摊销 0.6、渠道分组 1、图表 0.85、仪表板 0.85、导出 CSV/PDF 1、租赁字段 1、多租户 0、可启动 1 → **19.5/25 = 0.78**。

Quality：D2 1.0（judge 4 视口 100，移动端无横向溢出）、D3 1.0（HANDOVER.md、锁文件、8 条真断言）、D4 0.925（无控制台错误；校验失败可见，未演示网络失败）、D5 1.0、D6 0.575（财务图表 0.85、闭环 1、数据模型 1、邮件 0.3、iCal 0.3、OTA 0）、D8 ≈0.9 → **0.887**。D0 无 blocker/major → 1。

**估算总分 ≈ 0.78 × 0.887 ≈ 0.69**。天花板卡在四项不可达集成：注册+入职向导、OTA 抓取、Gmail 收件箱解析、多租户 RLS（合计 0.16 的 D1，加 D6 三条）。这些都需要外部服务或整套账号体系，不是渲染器或契约能声明出来的；按用户要求不为它们加时间。

## 这一轮暴露并修掉的生成器缺陷（都在 `wt-justice-fable3`）

1. **规则没有「删除前」的缝**（adapter `business-rules.ts` / `repository.ts`）。预订 afterCreate 生出清洁任务后，生成的行为测试删预订必 409「还有 1 条记录引用它」；任何在 afterCreate 里写从属行的产品都会这样。加 `beforeRemove(record, ctx)`：授权之后、引用检查之前、同一事务；产品用它删掉「待分配/已取消」的清洁任务，已开始的仍挡住删除。测试：`new-sKills/tests/atomic-business-hooks.test.mjs`。
2. **行为测试不认 `rollup.where.in`**（`compile-database-provider.mjs`）。运行时 `rollup-fields.ts` 早就支持 `in`，生成的计入行却落回闭集第一项，`expected +0 to be 10`。补 `includedIn` 与 `in` 的排除半段。测试：`generated-rollup-probe-obeys-where.test.mjs`。
3. `render-brief.mjs` 的钩子清单补上 `beforeRemove`。

## 载荷层学到的（不是缺陷）

- `documents[].fields` 必须是 `{label, field}` 行，字符串会被 contract-defects 拦；`reports[].sources[].where` 支持 `operator: "in"`。
- 清洁费「留空按定价模型算、填了以填写为准」比「永远重算」更稳：生成的行为测试与真实议价都要得到明确金额。
- 审校脚本把状态分布钉死（6 已退房 / 2 已入住 / 3 已确认 / 1 已取消）后损益表从 6 月起有四行真实数字，比随机分布可信得多。

## 测试

- new-sKills：1355/1356，唯一红项是基线已知的「状态词表覆盖每一种语言」。
- nocode：2437 ✔ / 2 ✖，两条都是基线已知（playwright-core 位置、loadChromium）。
- 产品：verify 29 道门 ok；vitest 8/8；smoke ok；judge --url 100；judge --business 100。

输入归档：`docs/verification/justice-loop/inputs/complex-saas-24-porterops/`。
