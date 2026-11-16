# Round 25 — 企业内部会计管理系统（frappe-complex-10），b-only，科目累加 / 试算平衡 / 只通知下一审批人

盲跑：URL 产生前没读评价标准。请求：科目表（累计借/贷）、日记账分录与分录行、分录批准后按科目**累加**行金额
（不重算历史）、试算平衡表（balance = credit − debit 按正负分列、不出负数、底部合计）、审批通过只通知下一个审批人；
路由 `/chart-of-account`、`/trial-balance-report`；评测账号落 `/dashboard`。产物 `/home/ubuntu/lhs/dajago/justice-apps/jt-accounting/app`，
URL `http://127.0.0.1:4333`（`eval.role1@example.test` / `accountant@example.test` / `approver@example.test`，口令 `EvalOnly!2026`，`/login`）。
全部输入（载荷、规则片段、种子平衡脚本、探针、手写验收测试、receipt manifest、分数、计时）入库在 `runs/frappe-complex-10-accounting/`。

## 打点

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief / delivery 草稿+标注保存 | 0.5s / 0.5s | 44 span，37 条 server 声明 |
| 载荷手写 + 规则片段手写 | ~5m | 5 实体 / 8 视图 / 3 角色；规则：借贷守卫、累加+余额、只通知下一级 |
| derive / scaffold / fixtures | 1s / 9s / 0.2s | derive 三条 warn（图表误报、结构性缺声明、所有权范围），零 block |
| verify ×3（导入被注释骗过 → **生成测试撞 requiresChildren** → 通过） | 18–21s | 第二条是生成器缺陷，已修（见修复 1） |
| redomain（重生成测试）| 8s | |
| preview | 4s | |
| **brief → URL** | **8m38s** | 命令合计 <1m，其余是手写与两处现场修复 |
| 首版三门 | smoke 66s (10/10) · judge --url 33s (**100**) · judge --business 8s (75/disqualified, 9 needs-ai) | |
| 探针（三版）+ 种子平衡 + 手写 vitest + receipt | ~20m | 探针 25/25；vitest 5 条 52ms |
| 终版 judge --business | 25s (**100/good**, 37/37 proved) | receipt 入账后（首版 9 needs-ai → 0）|

## 按冻结 rubric 逐条打分（`runs/…/probe.mjs` 真浏览器探针 25/25 + 三道门 + `accounting-rules.test.ts`）

`Final = D1 × Quality × D0`，自评，D8 主观。**Final 0.952（9.52/10）**。

- **D0 1.0**：黄金路径零 pageerror/控制台错误；唯一 400 是刻意的失败路径（不平分录被拒）。
- **D1 1.0**（7 条）：`/chart-of-account` 200 且有 debit/credit 列；批准后 ACC-0005 借方累计 0→1,200、ACC-0002 贷方累计 0→1,200
  恰好增量（vitest：第二次批准 1200→1500，草稿 999 不计）；试算表余额与科目累计一致；合计行 ¥2,200/¥2,200；balance 按正负分列
  无负数；恰好 1 条通知给下一级 高振宇；可启动、落点正确。
- **D2 1.0**（judge --url 100；390px 四页 overflow=0）。**D3 0.9**（无迁移文件 0.85、交付可复现 0.85、真实断言 1.0）。
- **D4 1.0**、**D5 0.95**、**D6 1.0**（增量累加 / 负余额取绝对值进借方 / 严格只通知下一级）、**D8 0.82**。

探针覆盖：登录落点 → 科目表 → 新建分录 → 详情里「新建 · 分录行」加两行（1,200 借 / 1,200 贷）→ 行级合计 → 提交审批 →
批准 → 科目表增量 → 试算平衡两列/合计/无负数 → 通知恰好 1 条 → 不平分录被拒 → 手机视口。

## 修掉的源码缺陷（全部带测试，`justice-r25`）

1. **生成的状态推进测试无视 `requiresChildren`**（`compile-database-provider.mjs`）：JournalEntry 声明提交前必须有分录行
   （正确的契约），生成的 `domain.behaviour.test.ts` 直接 `transition(…,'Submitted')`，服务端答「分录行: 0/1」，product-tests
   门红。与 `requireFields` 的 `fillNeeded` 同形，补 `childrenNeeded()`：按 `min` 建 N 条子记录、`via` 指向父记录、其余必填走
   `payloadFor`/`probeRelated`。测试：`generated-tests-create-required-children`（三例：建在推之前、min=3 三条、无声明不建）。
2. **「chart of accounts」被判成「请求点名了图表」**（`derive-precheck.mjs`）：`\bcharts?\b` 命中 `/chart-of-account`。先摘掉
   `chart[-_ ]of[-_ ]accounts?` 再判。测试：`chart-requested-undeclared` 新增两例（科目表不报、科目表+柱状图仍报）。

## 产品侧（不进技能）

- 规则片段：`beforeTransition` 借贷不平/无行/金额 0 拒绝批准；`afterTransition` 按科目累加本分录的行（不重算历史）、
  算试算余额、只给「当前审批人级别之上最近的在岗审批人」建一条通知（无下一级则不通知）、写过账说明。
- 种子分录行随机金额不平衡 → `balance-seeds.mjs`（`node:sqlite`）按分录平衡（单行分录补镜像行）、由已批准分录重算科目累计与余额。
  **smoke 结束时回放种子会冲掉它**（version 回 1），审校分片也不收派生列，所以它必须在 smoke/judge 之后最后跑。
- `accounting-rules.test.ts`（vitest，真跑仓储）5 条：累加与增量、余额分列、只通知下一级、权限拒/放、不平/无行被拒；
  `nocode evidence --manifest` 把它真断言到的 receipt 记到 9+1 条 needs-ai 上。

## 未修 / 天花板

- 夹具审校不接受派生列的值；演示数据的科目累计靠产品侧脚本，回放即失。
- derive 的结构性缺声明告警建议在 Account/Approver 上加 rollup —— 对「累加而非重算」的需求是错的建议，只能留 warn。
- 所有角色导航相同（contract-defects warn）：三个角色读权限一致，未按角色裁剪导航。
