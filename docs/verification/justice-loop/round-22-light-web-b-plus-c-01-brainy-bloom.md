# Round 22 — light-web-b-plus-c-01 Brainy Bloom Club 预订系统（zh-CN）

- 状态：**已完成一轮**，2026-09-06。运行根 `/home/ubuntu/lhs/dajago/justice-apps/jt-brainy`，URL `http://127.0.0.1:4325`，分支 `justice-brainy`（无技能改动）
- 协议：盲测；Stage2 Schema 1.9；derive 用 `--allow-flattened-journey` 把家长分步旅程记成「一张表单 + 状态机」的决定。**自评，不是官方成绩。**

## 评分

| | D0 | D1 | Quality | **Final** |
|---|---|---|---|---|
| 当前产物 | 1.0 | 0.918 | 0.860 | **7.89** |

Quality = 0.20·D2 0.8625 + 0.15·D3 0.925 + 0.18·D4 1.0 + 0.12·D5 1.0 + 0.20·D6 0.70 + 0.15·D8 0.725。

D1 十七条里 13 条 1.0（表单字段、课程三选项、必填校验、年龄数值范围 4–17、提交成功、管理端列表/剩余名额/标记完成/状态）。
API 实测：当月已有 7 条时连续预订 3 条成功、第 4 条被拒「Fully Booked — Join Waitlist：2026-09 的 10 个名额已满」，剩余名额 3→0 实时写回配置。
0.85：时段限制靠预置的周五/周六整点时段（16 个）而非日历约束；候补申请是单独的候补名单页。0.6：满员时表单仍显示、提交时才提示（未替换成满员页）。
0.3：邮箱格式无服务端校验（email 类型种子会被剥离，改用 text）。D6：确认/通知邮件与 Google 表格写入都走 smtp/webhook 集成的 **mock 投递**（工作流三步 notify），各 0.6。
D2：品牌深蓝 #2E3A8C 已进 visualSystem 强调色，绿/橙辅助色与「儿童友好」插画风格没有。judge --url 90（配置页两行的大片空白）。

## 教训（进记忆）

business-rules 的跨实体副作用要用**系统身份**：afterCreate 里用家长身份 update 配置表，家长无权，整笔预订被回滚——第一轮四次预订全部
「Role is not allowed to update ClubConfig」。改为 `{ id: 'system-business-rules', role: 'admin' }` 后通过。

## 打点

brief 0.5s · derive 0.4s（一次 STRUCTURAL_VIEW_GAP 后带标志重跑） · scaffold 13.9s · fixtures 0.3s · verify 7–26s · preview 4s · smoke 72–78s · judge 24–26s；
brief → URL_READY 约 9 分钟（两次夹具校验：单例配置要两条、example.com 邮箱被判占位）。
