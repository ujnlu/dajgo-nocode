# Round 26 — 俱乐部与油漆店综合管理系统（complex-saas-25）

盲跑：URL 产生前没读评价标准。产物 `/tmp/jt-fable-club/app`，URL `http://127.0.0.1:4316`
（`eval.role1@example.test` 俱乐部管理员 / `eval.role2@example.test` 球队代表 / `eval.role3@example.test` 油漆店操作员，
口令 `EvalOnly!2026`，落点 `/dashboard`），交付说明 `HANDOVER.md` 由 `nocode handover` 生成。用的是 `justice-fable3` 里的 nocode。
一个产品两条业务线：足球俱乐部（球队/球员/会费收据）与油漆店（客户余额/送货单/收据/销售排名/库存/供应商支票），
载荷手写：10 实体 / 3 状态机 / 3 角色（代表按 `subject: Team` 行级隔离）/ 15 视图 / 2 版式 / 2 报表 / WhatsApp webhook 集成。

## 打点

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief / delivery | 1s / 0s | pack 覆盖够（无 UNDER-COVERS），仍走 derive |
| 载荷手写 | ~2m | |
| derive / scaffold | 0s / 11s | 能力自动开了 document.pdf / export.xlsx / import.xlsx（请求里有 Excel 与收据 PDF）|
| fixtures apply / review / apply --reviewed | 1s 级 | 确定性审校脚本（10 分片，阿根廷语境的名字与金额）|
| verify | 20s | **首次即绿** |
| preview | 3s | |
| **brief → URL** | **6m17s** | 命令 40s，其余是模型往返 |
| smoke / judge --url / evidence / judge --business | 53s / 113s / 1s / 9s | ok 9/9 / 95 / 9 条绑定 / 75 disqualified |
| 第二圈（余额标签、账户明细计数、看板去空列；判据修复）| ~10m | |

## 四门

| 门 | 首轮 | 修后 |
|---|---|---|
| verify | ok | ok |
| smoke | ok 9/9（1 skip：删球员被引用完整性规则拒绝，是规则在工作）| 同 |
| judge --url（4 视口）| 95（支票看板「已核销金额」整列空 ×3 视口）| **100 / mean 100** |
| judge --business | 75 disqualified（4 needs-ai）| **100 good**（42/42 proved）|

## 按冻结 rubric 自评（探针 `score-probe.mjs` + `acceptance.club.test.ts` 3/3）

* D1 11 条等权：球员缴费记录（月份/金额/方式）1.0；建球队指定代表姓名与手机 1.0；登记支付 1.0；
  销售排名独立页、按数量降序、`pageSize 10`、可按日期筛选 0.85（前 10 的口径靠排序+分页）；送货单「待处理/全部」筛选 1.0；
  每日库存 Excel 导入 + 凭证去重 + 日/周/月视图（日历三种范围 + 月报）0.85（文件级去重只有字段没有强制）；
  库存导出 Excel（列标签「日期（Fecha）」等）0.85；收据金额以输入为准 1.0（测试）；客户余额与账户明细一致 1.0（公式+测试）；
  供应商与支票接收/在库/核销 1.0（测试）；交付说明与黄金流程 1.0 → **D1 ≈ 0.96**
* D2 0.95 · D3 0.925 · D4 1.0（零控制台错误，规则拒绝有真实提示）· D5 0.95 · D6：WhatsApp 收据是手动命令 + webhook 集成
  （无凭证走 mock），消息格式与请求一字不差但不自动、不附 PDF → 0.6；导入送货单→收据核销→余额实时→无效不计 1.0 → D6 0.8 ·
  D8 0.8 → Quality ≈ 0.90
* D0 1.0（未发现 blocker/major）→ **Final ≈ 0.87**（D0 取 0.95 则 0.82）。

## 抓到并修在 skill 里的

* **以比较谓词收尾的短语被当成字段**：「客户余额……列表显示与账户明细一致」抽成 `账户明细一致` → needs-ai → judge --business
  整份 disqualified。在 98 份请求原文上标定：183 个字段短语里以 一致/相符/相同/匹配/同步/无误 收尾的 4 个全是非字段。
  过滤整条丢弃（对称于既有的「一致状态」打头过滤）；`explicitFieldPhrases` 导出以便标定；新测试。75 → 100。

## 没修、记在这里的

* 「球员支付后自动发送 WhatsApp 收据并附 PDF」：现在是列表/详情上的手动命令 + 状态推进；`record_created` 工作流可做成自动，
  PDF 附件要 webhook 那端接收文件，本题没做。
* 库存 Excel 的「文件级去重」只有 `fileHash`/`sourceFile` 两列和按凭证的 unique 规则，没有对整份文件的内容哈希比对。
* 支票看板去掉了「已核销金额」列（只有已核销的票才有值）；台账页仍有。
