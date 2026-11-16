# Round 30 · complex-saas-16 · Digital-Platform 内部数字平台

试题：`temp/justice/complex-saas-16__Digital-Platform_内部数字平台.txt`（PRD 2634 字，rubric 56 条，D1 23 条）。
盲做：URL 出来之前没有读 rubric。德国电气工程公司的内部平台：15 实体 / 21 视图 / 5 角色（Admin、C-level、Bauleiter、HR、Elektriker）/ 1 报表 / 2 文档 / 3 命令工作流；中文界面保留 Regie / Aufmaß / Leistungsverzeichnis 等术语。

## 时间线（brief → URL 15m56s）

| 阶段 | 用时 | 说明 |
| --- | --- | --- |
| brief / delivery / derive | 3s | derive 首跑拦下 3 个保留字段名（createdAt / version）与 2 个模块式标签，`--allow-single-language` 记下单语言决定 |
| scaffold | 14s | |
| 审校脚本 | ~4 min | 德国项目、别名价目、六态线索……被拦两次：报告缺「已拒绝」态、LV 位置号重复 |
| 业务规则 + 8 条验收测试 | ~5 min | 每日一次提交、奖金公式、删报告连带条目、收件人语言、角色边界 |
| 盲做阶段 4 次 redomain | 12–15s 各 | 电工读项目被自动收窄（`subject.bindRelations:false` 才是正确拼法）、缺图预览、显示名撞「复制值」检查、行级范围要用 `user.subjectId` |
| verify / preview / smoke / judge --url / judge --business | 24s / 30s / 85s / 124s / 7s | ok / ok / 97 → 100 / 75 → 100 |

最终：verify ok、smoke ok、judge --url 97（唯一 major：内部消息页首屏下半空白，种子只有 6 条）、judge --business 100/good（56/56 proved，15 条绑定验收回执）、handover 生成；电工账号登录后只见自己的 1 条时间记录 / 报告 / 奖金 / 消息，报告行没有删除按钮。

## 按 rubric 自评（D1 × Quality × D0）

D1（23 条等权）：Bonus Preis 默认 1 带货币 1、报告列表无工时列 1、Stundenbericht 菜单（总/Regie/Aufmaß）1、在线用户数 0.85、邮件复选框+按语言 0.85、结束日录入（独立页非模态）0.85、奖金公式 1、颜色状态 0.85、草稿与提交组 0.85、删提交/删报告连带 1、额外工作批准按钮 1、HR 昵称优先 0.6、LLM 配置与回退 0.85、备份（可建可删、不可下载）0.6、C-level 改角色 0.85、电工不能删报告 1、LV 两版可滚动 1、Aufmaßdesigner 0、图片文档 A4 0.3、通知测试 0.85、用户表移动端横滚 1、施工经理仪表盘移动端 1、可启动 1 → **19.3/23 = 0.84**。
Quality：D2 0.925、D3 1.0、D4 0.925、D5 1.0、D6 0.69（奖金 0.85 / 工时 1 / LLM 就绪 0.3 / 邮件就绪 0.6）、D8 ≈0.9 → **0.89**。D0 = 1。
**估算总分 ≈ 0.75**。剩余缺口是画布类（Aufmaßdesigner、A4 图片文档）和真实外部依赖（LLM 适配层、邮件网关）。

## 载荷层踩到的坑（本轮没有改生成器）

1. **subject 角色的 `bindRelations: false` 写在 `subject` 对象里**（`derive-domain.mjs:915` 读 `subject.bindRelations`），写在角色顶层会被静默丢弃；不写的话电工对 Project 的 `read` 被改成 `record.manager == user.subjectId`，建报告时 `project: reference is unavailable`。
2. **手写行级范围要用 `user.subjectId`**：`record.staff == user.id` 对评测账号（subject 绑定）比的是账号 id，种子行一条都不匹配，电工登录后四个页面全空；`user.subjectId` 同时认行 id 与标识串。
3. 播种器每次 redomain 给的记录数会变（TimeEntry 16 → 12），审校脚本按固定下标写状态会让某个状态消失、`--apply --reviewed` 拒绝；状态与数值都要按 `i % n` 取。
4. redomain 把 app 目录搬走重建后，旧的预览进程还在从被搬走的目录服务，`preview` 会「附着」到它：smoke blocked、judge 全部 routing blocker。要按 `ps` 列出 `node …/jt-<case>` 逐个 kill 再起。
5. 列表列里不要放 `file` 字段（从不播种）：整列空白被 judge 判 major。

## 测试

- 产品：verify 全绿；vitest 8/8；smoke ok；judge --url 97；judge --business 100。
- 生成器：本轮无改动（上一轮的 owner 关系列修复已合并）。

输入归档：`docs/verification/justice-loop/inputs/complex-saas-16-digital-platform/`。
