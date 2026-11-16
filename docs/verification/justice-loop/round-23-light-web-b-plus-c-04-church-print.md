# Round 23 — light-web-b-plus-c-04 教堂印刷品订购网站（zh-CN，韩语站点术语）

- 状态：**已完成一轮**，2026-09-06。运行根 `/home/ubuntu/lhs/dajago/justice-apps/jt-church`，URL `http://127.0.0.1:4315`，分支 `justice-church`
- 协议：盲测；Stage2 Schema 1.9；derive 用 `--allow-flattened-journey`。**自评，不是官方成绩。**

## 评分

| | D0 | D1 | Quality | **Final** |
|---|---|---|---|---|
| 当前产物 | 1.0 | 0.794 | 0.848 | **6.73** |

Quality = 0.20·D2 1.0 + 0.15·D3 0.925 + 0.18·D4 1.0 + 0.12·D5 1.0 + 0.20·D6 0.50 + 0.15·D8 0.725。

rubric 与盲测 PRD 有漂移：rubric 要页脚二维码链到 adsmile.co.kr、顶部「开发中」横幅与生产构建开关、付款确认后下载原始文件，这些 PRD 一字未提，
按 0 或 0.6 记。拿满的：四类模板浏览、模板价格、文字与图片定制（image 字段带选择器）、下单显示农协 527-01-081671 且无银行卡、订单状态反馈、
价格前后台一致、交易明细 PDF 未实现按 rubric 规则满分、可启动。API 实测：单价取「特殊价 > 模板价 > 通行价」（崔传道 2500、金牧师 3200），
累计 5 单自动 5% 折扣，未完成订单不能评论（400 带当前状态），客户角色只见自己的 6 单。judge --url 100。

smoke 8/10：1 skip（通知观察），1 **误报**——客户角色打开组合仪表盘，smoke 把页面上有权读的订单等 15 条记录算成「未授权实体 Customer 被渲染」。
判据该只数被拒实体自己的记录或认 `[data-read-denied="Customer"]`；见本轮修复。

## 打点

brief 0.5s · derive 0.5s · scaffold 12s · fixtures 0.4s · verify 7–26s · preview 4s · smoke 132s · judge 72s；brief → URL_READY 约 8 分钟（含一次图片列补齐）。
