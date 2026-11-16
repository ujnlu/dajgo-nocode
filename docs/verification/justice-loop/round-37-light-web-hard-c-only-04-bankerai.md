# Round 37 · light-web-hard-c-only-04 BankerAi 金融计算器（tr-TR）

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-banker`；分支 `justice-banker`；盲测
- 结果：**7.28 / 10**；judge --url 100；smoke 11/11
- 墙钟：brief 08:58 → URL_READY 09:03（5 min，含两次夹具质量返工）；阶段合计 3.7 min

## 计算链实测（这题的核心）

| 探针 | 结果 |
|---|---|
| 新建：300 万 / 120 月 / 当前费率 2.79% | 利息 837 000、合计 3 837 000、月供 31 975（与手算一致） |
| 加一笔 15 000 佣金 | feeTotal 15 000、合计 3 852 000、月供 32 100 |
| 切「Elle girilen oran」并改为 3.5% | 利息 1 050 000、合计 4 065 000 |
| 期限 0 | 服务端用土耳其语拒绝：Vade (ay) 1 değerinden küçük olamaz |

四个派生列（利息、费用合计、合计、月供）分别是 formula 与 rollup：**formula 不能引用另一个 formula**（一遍求值，无依赖图），所以合计与月供各自把利息表达式内联展开一次；费用合计是 rollup，formula 可以读它。

## 扣分项

- D1.11 / D1.13 / D6.3（0.3 / 0.7 / 0.6）：PDF 是**列表级导出**，能带走参数、费用与结果，但不是单张带 logo 的排版报价单。
- D1.16（0.6）：新闻是预置演示数据，没有实时源，也没有「不可用」状态。
- D1.1（0.85）：五种计算类型是一个枚举字段，选完共用同一张表单，而不是每类一套输入区。

署名 @mcytasarimhizmetleri · @mevlutcanyazici 放在 `support.notice`，每页顶部都在（D1.17 满分）。
