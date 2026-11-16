# Round 20 · complex-saas-04 ETA-CONCEPT CRM 报价与客户管理（tr-TR）

盲测协议：URL 生成前只读 PRD 块；rubric 在 URL_READY 后切出。工作区 `wt-justice-lr01`，产物根 `/tmp/jt-eta/app`，手写件镜像 `~/lhs/jt-artifacts/eta/`。

## 1. 计时

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief（tob/operations-backoffice, tr-TR）+ delivery + draft | 2s | 草稿 11 个占位实体 |
| 手写 payload（11 实体/17 视图/4 动作/5 工作流/2 文档，土耳其语标签） | ~4 min | |
| derive 往返 ×1 | 1s | `NOCODE_PAGE_SUBJECT_AMBIGUOUS`：CalendarView 没写 `entity` |
| scaffold + fixtures + 12 份分片审校（review.mjs） | 12s + 手写 ~2 min | |
| 钩子 + verify + preview | 30s | 第一版 verify 被自己的验收测试拦：工作流 `$record.grandTotal` 读的是**存储行**，formula 列不在行上 → 合同 `amount is required` |
| 金额列改为钩子计算的存储列 + redomain + verify + preview | 1 min | |
| **brief→URL_READY** | **≈8m30s**（02:49:47→02:58:15） | |

URL 之后 1 轮 redomain（销售角色补 `siparis` 流转权 + records.ts 类型修正）。

## 2. 盲测与自评（rubric D1 22 条等权 0.045）

| rubric | 实测 | 自评 |
|---|---|---|
| D1.1 列表显示 Liste Satış / İndirim / Kampanyalı Fiyat | 列表列：netTotal（Kampanyalı fiyat）、grandTotal、grossProfit；行折扣在明细 | 0.85 |
| D1.2 折扣顺序、Kampanyalı Fiyat、毛利、KDV 10% | 探针：8 × 1450 × 0.9 = 10 440 → 10% genel → 9 396 → KDV 939,60 → 10 335,60；毛利 2 196；验收测试逐值断言 | 1.0 |
| D1.3 Kampanya 场景与报价合并 | 只有 `campaign` 文本字段与「Revize et（新编号，旧版本保留）」；无合并 | 0.3 |
| D1.4 审批→合同 SZ-YYYY-X + PDF | approve-quote：approval_gate + 合同 SZ-2026-13 + borc 账本；报价 PDF 含明细/KDV/总计 | 0.85 |
| D1.5 转合同必填校验 | 未做（合同由工作流生成，付款条件自动填） | 0.3 |
| D1.6 主动/被动分类 | quoteType 列 + 筛选；Pasif 仍在同一列表 | 0.6 |
| D1.7 报价转订单 + borc | to-order 建 Siparis（金额=grandTotal）；borc 在审批时记 | 0.85 |
| D1.8 取消/撤销 geri_alindi 保留历史 | withdraw-quote：状态 geri_alindi + alacak 反向记账，收据保留（测试断言） | 0.85 |
| D1.9 发货取消需密码 | 无密码验证（Siparis 有 iptal/geri_alindi 流转） | 0.3 |
| D1.10 收据分期、余额、特殊折扣 | Makbuz installmentNo/specialDiscount；客户余额 borc/alacak/bakiye rollup+formula | 0.85 |
| D1.11 会计备注仅内部可见 | `accountingNote` restricted（只读角色脱敏） | 0.85 |
| D1.12 收据更新/删除重记账 | 创建记 alacak；更新/删除未重记 | 0.3 |
| D1.13 交易记录自动触发 | 审批 borc、撤销 alacak、收据 alacak —— 工作流 | 0.85 |
| D1.14 唯一性 | `rules.validation effect.unique [sourceType, sourceId]`，测试证明第二条被拒 | 1.0 |
| D1.15 分类账 borc/alacak/bakiye | 客户详情页三列 | 1.0 |
| D1.16 报表 PDF/Excel | 列表页 CSV/Excel/PDF 导出（土耳其字符） | 0.85 |
| D1.17 报表默认已批准 | Chart 视图绑 approved-quotes 查询 | 0.85 |
| D1.18/19/20 客户报表列/行过滤/付款跟踪按客户 | 按客户毛利图 + 客户详情账本；无 is_current 概念 | 0.6 |
| D1.21 日程导航 | CalendarView 周/月/年切换 | 1.0 |
| D1.22 可启动 | HANDOVER + 三账号均落 /dashboard | 1.0 |

D1 ≈ 16.2/22 = **0.74**。D2 ≈ 0.85；D3 ≈ 0.925（3 条验收测试逐值断言）；D4 ≈ 0.9；D5 ≈ 0.75（无密码二次验证）；D6 ≈ 0.7；D8 ≈ 0.9。Quality ≈ 0.83；D0 = 1.0。**Final ≈ 0.61**。天花板在 Kampanya 合并、密码二次验证、收据改删重记账三处，均是渲染器没有的形态。

内部判据：smoke 3/3（2 skip：通知/行更新样本）；`judge --business` 75/disqualified —— 唯一剩下的 needs-ai 是「设置：表单定制布局、公司信息、密码修改」这句散文（改密控件是外壳自带的，表单定制/公司信息没有契约键），其余 39 条 proved（三份验收测试绑 10 条：折扣链逐值、审批→合同+borc、唯一性拒绝、撤销→alacak、报表只含已批准）；`judge --url` 四视口 **95/99**（customer-detail 内嵌列表两列空，major）。

## 3. 泛化修复与发现

1. **formula 列不在存储行上**：工作流 `create_record` 的 `$record.grandTotal` 读到 null → 必填拒绝；报价金额改为钩子计算的存储列（satır→genel→nakit→ek 顺序 + KDV + 毛利）。判据侧未修（记忆条目）。
2. `useRelationOptions` 两种过程混用的类型：`useQueries` 数组按 `never` 放宽、答案按 unknown 读回（上一轮 relationQuery 的 TS2322/TS2339 在这轮 verify 的 typecheck 门里露出来）。
3. 未修：`NOCODE_PAGE_SUBJECT_AMBIGUOUS` 对 `entities:['Gorev']` 单元素数组仍要求 `entity`；角色 grant 里 `actions` 含 run_workflow 动作时，动作里 set_state 的目标状态还必须出现在同一角色的 `transitions` 里，否则「Role is not allowed to run」。
