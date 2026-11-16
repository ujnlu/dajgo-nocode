# Round 31 · complex-saas-04 ETA-CONCEPT CRM（自评 ≈0.60；全土耳其语产品，无技能改动）

> **结论**：报价 → 审批生成合同（SZ-YYYY-X）+ 客户账户 borc → 分期收据 alacak → 订单撤销 geri_alindi 反向记账，这条财务闭环全部由规则实现并在浏览器实测；verify ok、smoke **10/10**、judge --url **100**（四视口）、judge --business 75（7 条 needs-ai：不变量族不收收据、报表导出/设置/授权散文）。按冻结标准自评 **≈0.60**：D1 22 条里 6 条是对原实现的逐字复刻（Kampanya 合并、拖拽排序、发货取消密码、报表列裁剪、is_current 行过滤、「Geri alınan işlemler」分区），nocode 结构上给不出。首个 URL T0+7m04s，终版 T0+9m49s。

## 时间线（T0 = brief）

| 环节 | 时刻 | 结果 |
|---|---|---|
| brief → delivery → 载荷（10 实体，土耳其语）→ derive | T0+2m39s | 只有 warn |
| scaffold → 分片 | T0+3m09s | scaffold 30s（10 实体） |
| 种子 → apply → verify | T0+7m04s | 首次 URL；apply 拒绝了把 QuoteItem 分片从 6 追加到 18（计划数固定）→ 改为 6 条位置配对 |
| 销售角色补 revise 动作授权 → 重建 | T0+9m49s | verify ok（验收 4/4） |
| smoke / judge --url / judge --business / handover | 71s / 67s / 9s / 0s | 10/10 / 100 / 75（7 needs-ai）/ 3 账号 2 披露 |

纯管线时间：brief 1s、derive 1s、scaffold 30s、fixtures 0s、verify 28s、preview 3s、smoke 71s、judge 67s ≈ 3.5 分钟。

## 探针实证（三角色，界面全土耳其语）

- 销售（role2）：新建报价 ETA-202609-0013（Genel iskonto %10）→ 加一条报价项 LED panel ×10、行折扣 %20：Liste 7.800 → 行折后 6.240 → 总折后 5.616 → KDV %10 = 561,60 → Genel toplam 6.177,60，Brüt kâr 1.316 ✓。「Onayla」→ Onaylandı，合同 SZ-2026-13 自动生成（金额 6.177,60，Peşin），Cari hesap 出现 teklif/borc 6.177,60。
- 财务（role3）：开具收据 MKB-202609-013 2.000 Nakit → 分类账 tahsilat/alacak 2.000；客户列表显示 Toplam borç 31.194,90 / alacak 2.260 / Bakiye 28.934,90；付款（gider）12 条只对 owner/finance 可见。
- 业主（role1）：Siparişe dönüştür → Geri al 弹补填框要 gerekçe → 状态 Geri alındı，分类账出现 teklif-iptal/alacak 6.177,60（反向），收据保留。销售报告按客户毛利/按月/按状态三张图。
- 验收测试 4/4：折扣顺序与 KDV/毛利数字、审批→合同+borc→收据 alacak→撤销反向、唯一性约束（同 source_type+source_id 拒绝）与 balance = borç − alacak、revise 动作复制行且旧版本不动 + 已审批折扣冻结。

## 按标准自评

- D1 ≈ 0.72（15.9/22）：全中 —— 列表字段、折扣顺序、合同生成、订单创建/撤销、收据分期与余额、交易自动触发、唯一性、分类账、日程；部分 —— 合同必填（0.6）、主动/被动（0.7，同一列表用筛选）、会计备注内部可见（0.7）、收据更新重记（0.5，只在作废时反向）、报表导出（0.7，列表级 CSV/Excel/PDF）、默认只显示已批准（0.5）、按客户付款跟踪（0.6）；缺 —— Kampanya 合并（0.2）、发货取消密码（0.2）、报表列裁剪（0.3）、is_current（0.3）。
- Quality ≈ 0.84：D2 0.85（无拖拽排序）、D3 0.95、D4 0.9、D5 0.7（撤销/取消无密码二次验证）、D6 0.8、D8 0.78。
- Final ≈ 0.72 × 0.84 × 1 ≈ **0.60**。

## 契约层结论

- **夹具分片的记录数是计划给的，不能追加**：把 QuoteItem 从 6 条加到 18 条被 `review-merge` 拒绝（「shard has 18 record(s) and the plan has 6」）。行项供给只能靠位置配对把有限的行分给最要紧的父记录；本例 6 条项全给了已审批/已成单的 6 张报价。
- **动作要在角色授权里点名**：`actions: ["revise"]` 不写，销售角色按下「Revize et」就是 FORBIDDEN，静态门全绿。
- **invariant 族不收收据**：三条「唯一性/自动记账」需求即使绑了 counterexample-refused 收据仍 needs-ai（判据要契约级 rules 声明）；本轮不为它改判据。
- 上游一条 finding 的 `fix` 没有节名指向把 nocode 套件打红，本轮顺手补上（rows 属性挪到 fix 之前以满足「引用必须是末句」）。
