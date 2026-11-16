# Round 35 · frappe-light-b-only-06 Ideentopf 想法池页面

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-idee2`；分支 `justice-idee`；盲测
- 结果：**6.73 / 10**；judge --url 90（唯一 major 是看板「未分析」列的两列天然为空）；smoke 10/10
- 墙钟：brief 08:41 → URL_READY 08:43（**2.5 min**），一次过

## 本轮修的通用缺陷：详情页没有主按钮

judge 的 `cta` 判据要求「页面上有动作控件时，必须有一个读起来像主动作的实心按钮」。一张记录详情页上，生命周期的下一步、分享、打印过去全是描边，权重一样，读者无从排序——这条 major 在 round 18（保险对账）、round 21（QrCard）、round 35（本轮）各报过一次，而每一次页面上都**有**一个明确的下一步。

改法（`lifecycle-stepper.tsx`）：第一个「本角色允许走」的步骤实心化，其余保持描边。被拒绝的步骤永远不当主按钮——把一个按不动的控件抬成主动作没有意义；只实心一个——两个就是同一判据的 `competing primaries` 那一支。测试 `lifecycle-primary-action.test.mjs`。

**A/B（同一 URL、同一份数据）**：改前 `idea` 详情页在 desktop/tablet/mobile/compactMobile 四个视口各报一条 `cta` major（4 页 90 分）；改后四条全部消失，只剩看板的 `blankColumn`。

## 本题的实测证据

| 步骤 | 结果 |
|---|---|
| 通过 API 新增想法（不给影响力/投入） | 拿到 `MARJE-10`，接在种子 01–09 之后；`sourceId` 单列保存原始 ID；score 为空、无大小徽章 |
| 补齐影响力 4 / 投入 2 | 分数由公式即时算出 64 |
| 按「自动分析」命令 | status → 已分析，盖 analysedAt，徽章与已分析行一致 |

## 扣分项

- D1.3（0.7）：分析是**按钮触发**的记录命令，不是「展开即自动触发」——契约里没有「展开」这个事件。
- D1.6（0.3）：MARJE Style3 是外部样式规范，未提供。
- D6.1（0.6）：分数是可解释的公式（影响力×20 − 投入×8，口径写在通知条），不是按内容长度/关键词的自动评分。
