# Round 29 · frappe-complex-10 · 企业内部会计管理系统（zh-CN）

盲跑 PRD（`temp/justice-run/blind/frappe-complex-10__-.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；评价标准在 URL 出来之后才读。
运行根 `/home/ubuntu/lhs/jt-runs/acct10`，URL `http://127.0.0.1:4334`。载荷、决策脚本、审校脚本、`business-rules.ts`、验收测试与 evidence 清单在 `runs/j29-accounting/`。

## 计时（brief → 四门全绿 339s；URL 194s；验收测试再 ~4m）

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief / delivery / derive | 2s | 包 `tob/operations-backoffice` 覆盖 23%，走 derive；warn：科目上缺 rollup（刻意：累计列是存储列，由批准钩子增量写入） |
| payload 编写 | ~3m | Account（借/贷累计、借/贷余额）、JournalEntry（Draft→Submitted→Approved/Rejected，`rules.approval`）、JournalLine；`/chart-of-account`、`/trial-balance-report`（readOnly）路由逐字；提交后 notify 工作流 |
| scaffold / fixtures + 会计审校值 | 8s / ~2m | 6 科目、12 凭证、6 分录行；已批准凭证的累计已写入科目 |
| `business-rules.ts` | ~3m | `beforeTransition`：借贷不平衡或无分录行不能批准（400）；`afterTransition`：批准即把该凭证各行累加进科目累计并按 credit−debit 分列余额；`beforeCreate/Update`：余额列由累计推出 |
| verify → preview | 21s → 6s | 27/37 proved，10 条 invariant needs-ai |
| smoke ∥ judge --url | 145s | 4/10；judge --url 100 |
| judge --business | — | **75/disqualified**（9 条 invariant + 1 条「权限：未明确指定」） |
| 验收测试 + `nocode evidence --manifest` | ~4m | `acceptance.accounting.test.ts` 4 条真断言（增量累加两次、不平衡/无行拒绝、会计不能自批、提交恰一条通知）→ 9 条绑定 |
| semantic-proof 修复后 verify / judge --business | 10s | 37/37 proved，**100/good** |

## 技能源码修复

1. **`STATES_A_DEMAND` 的「指定」加否定回顾**：「权限：未明确指定，由 Builder 自主设计」里的「指定」是免责语自己的一半，此前被当作真要求路由进 authorization 家族、永远 needs-ai。语料里「未明确指定 / 未指定 / 没有指定」全是免责句。

## 评分（冻结 rubric）

D0 = 1.0。D1（7 条）= **0.943**：科目表 1.0、批准累加 1.0（增量）、试算平衡表匹配 1.0、总计行 1.0、余额分列无负数 1.0、仅通知下一审批人 0.6（集成级 mock 发件箱，非按人投递）、可启动 1.0。
Quality ≈ 0.878（D2 0.93；D3 0.82：无独立 SQL 命令、验收测试真断言 1.0；D4 1.0：拒绝有原因；D5 0.90；D6 0.87；D8 0.73）→ **Final ≈ 0.83**。

## 教训

- 跨记录的会计不变量（累加入账、借贷平衡）就是 `business-rules.ts` 存在的理由；同伴 TAOS 一轮的写法（`domainDatabase.prepare` 读写 `manus_records`）可以直接照抄。
- invariant 家族的回执只能来自产物内的可执行测试：写 vitest（SAVEPOINT 包裹、测试库为空要自建数据）+ `nocode evidence --manifest`，9 条一次绑定。
