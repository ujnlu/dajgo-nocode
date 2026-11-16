# Round 24 — frappe-light-b-plus-c-05 RoseSMS V2（zh-CN，土耳其短信面板）

- 状态：**已完成一轮**，2026-09-06。运行根 `/home/ubuntu/lhs/dajago/justice-apps/jt-rosesms`，URL `http://127.0.0.1:4332`，分支 `justice-rosesms`
- 协议：盲测；Stage2 Schema 1.9；`--allow-flattened-journey`。**自评，不是官方成绩。**

## 评分

| | D0 | D1 | Quality | **Final** |
|---|---|---|---|---|
| 当前产物 | 1.0 | 0.877 | 0.876 | **7.68** |

Quality = 0.20·D2 0.86 + 0.15·D3 0.90 + 0.18·D4 1.0 + 0.12·D5 1.0 + 0.20·D6 0.80 + 0.15·D8 0.725。

API 实测：200 字符短信算出 2 段、扣 2 信用并打「≥2 信用」警告；未勾选确认发送被 400 拒绝并把字符数/段数/扣费写进提示；勾选后发送成功、
余额 420→418、信用记录多一条「短信扣费 −2」、usedCredits 同步；余额 1 的用户发 2 信用短信被拒；管理员把余额改到额度之上被契约 refuse 拒绝；
普通用户只见自己的 4 条短信。四个「自动」列（字符数/分段/扣费/警告）建成 derived 由规则写入——探针照抄夹具值撞规则重算这条在这里以建模解决。
D1 扣分：停用用户「无法登录」（登录是评测账号，停用只挡发送 0.6）、实时显示字符数（保存后才显示 0.6）、确认对话框（是复选框+服务端拒绝，不是弹窗 0.6）、
删除后无法登录 0.85。D6：短信 API 走 sms 集成的 mock 投递（0.6），不提供余额查询 ✓。judge --url 90：提供商页两行空白、短信详情页 320px 溢出（200 个无空格字符）。

## 打点

brief 0.5s · derive 0.4s×3（详情页门两次） · scaffold 13s · redomain 16s · fixtures 0.3s · verify 18–20s · preview 5s · smoke 82s · judge 32s；brief → URL_READY 约 10 分钟。
