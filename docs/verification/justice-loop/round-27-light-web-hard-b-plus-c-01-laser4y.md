# Round 27 · light-web-hard-b-plus-c-01 Laser4y 定制品商店与经营管理

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-laser4y`；分支 `justice-laser4y`；盲测
- 结果：**6.82 / 10**（D1 0.815 × Quality 0.838 × D0 1.0）；judge --url 100（9 页 × 4 视口零发现）；smoke 11/11
- 墙钟：brief 04:50:42 → URL_READY 04:57:42（**7 min**）；阶段合计 4.8 min。这轮没有改渲染器，全部时间在载荷与两次重跑（audience、迁移边）。

## 扣分项与归因

| 条目 | 分 | 归因 |
|---|---|---|
| D1.13 Google 登录 | 0 | 平台身份链路是评测口令门，无 OAuth |
| D1.4/1.5/2.1 购物车与结账 | 0.7/0.7/0.6 | 没有「加入购物车」原语：购物车 = 状态为「购物车」的订单 + 明细行，先建单再加行 |
| D1.6 发送到 WhatsApp | 0.6 | webhook 集成走 mock outbox，消息含订单号/件数/合计/备注；没有 wa.me 预填链接 |
| D1.1 / D1.16 品牌标志、社交链接 | 0.7 / 0.6 | 无 logo 素材；通知条里的 Facebook/Instagram 是文字不是链接 |
| D4.1 | 0.7 | smoke/judge 重播种子后活动历史保留旧事件，详情页「流程历史」显示「已提交」而记录仍是「购物车」（见下） |

## 本轮踩的坑（载荷约束）

- `audience: "toc"` 下 Customer / SalesOrder / SalesOrderItem 被计划验证器判成「私人/交易记录，必须 empty-state」，整个演示数据播不出来；商店后台这类产品要写 `tob`（Copa/Brainy 同样是 tob + scope own 播种正常）。上一轮加的 `literalOnlyRead` 只放行公共角色的字面量过滤读，不改这条。
- `record_command` 工作流里的 `set_state` 目标状态必须有同名迁移边（购物车→已提交），否则 verify 的 contract-defects 报「command can only answer 400」。这道门是对的，省了一轮真跑。
- 顾客角色对命令的授权写在实体授权 `actions: true` 里；顾客跑管理员命令（restock）服务端 403，文案「Role is not allowed to run restock on Product」。

## 观察（report-only，未改）

- 种子重播（smoke/judge 之间）只重建记录，不清活动历史表：记录回到 version 1、状态「购物车」，而「流程历史」里还留着上一轮的「已提交」。评测者若在 smoke 之后看详情页会读到自相矛盾的历史。修法在重播种子时同时清 activity feed；归 harness 车道。
