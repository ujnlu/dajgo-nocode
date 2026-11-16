# Round 32 重跑 — light-web-hard-b-plus-c-03 ESEI 课堂二维码考勤

- 基线：Round 16 修复版 **7.97**（D1 0.875 / Quality 0.911 / D0 1.0）
- 本轮：**8.84**（D0 1.0 / D1 0.925 / Quality 0.9555）
- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/esei-r3`，分支 `rerun-esei`，worktree `/home/ubuntu/lhs/dajago/wt-eseir3`
- 四门：verify ok / smoke ok（17 条声明流程抽样 5 条全过）/ judge --url **90**（零 weakView、零 disqualifying）/ judge --business 75 disqualified
- 证据：23/23 条 API 实测、11/12 条浏览器实测（未过的一条是测试脚本用教师账号看名单页，导入入口按 `canCreate` 归名单准备人员，换账号后实测通过）

## 捡回来的是什么

| 判据 | 上一轮 | 本轮 | 机制 |
|---|---|---|---|
| D1.3 xlsx 名单 | 0.7（「csv-import 明说不解析 zip 装的 XML」） | 1.0 | 这条结论**已经过期**：`xlsx-import.ts` + `import.xlsx` 条件包早已进仓。请求里「上传/导入/解析」× 「xlsx/Excel」共现让 `capabilityPlan` 装上 SheetJS 0.20.3，实测文件选择器 accept 含 `.xlsx` 与 `…spreadsheetml.sheet` |
| D1.10 实时计数 | 0.7（需刷新） | 0.85 | **`refreshSeconds` 是一个可声明的键**，写在 dashboard / session-board / session-detail / checkin-log 四个面上，编成 react-query 的 `refetchInterval` |
| D2.4 计数醒目 | 0.6（表格单元格里的数字） | 1.0 | Dashboard `metrics` 四块大数字瓦片，Confirmed check-ins 居首 |
| D2.2 品牌配色 | 0.3（走解析器默认调色板） | 0.7 | **`visualSystem` 一直可写**：海军蓝 #0b2c66 + 配套画布/文本/边框，Archivo / Inter / IBM Plex Mono 三个字体角色 |
| D1.15 使用步骤 | 0.85（只在 HANDOVER） | 1.0 | `support.guide` 六步全站浮层，每步由真实记录判定完成 |
| D1.13 邮件 | 0.6（mock outbox） | 0.7 | `integrations.kind: "smtp"` 让 nodemailer 真的进产物，环境变量齐时真发信；本机未配 SMTP_* 落回 mock，outbox 实测有一条带班级与日期的消息 |
| D1.12 Excel 报告 | 0.7 | 0.7 | 关闭时工作流写出报告记录，`export.xlsx` 引擎在场；仍不是自动生成的 .xlsx 附件 |

三条契约说不出的规则写在 `business-rules.ts`（会话未开放/已关闭拒签、号码必须在**本班**名单、同班同号只算一次），每条都有一次成功 + 一次被拒的 API 实测。

## 仍未得分的原因

1. **D1.4 学号「随机」0.7** —— `autonumber` 给的是连续序列（ESEI-0001…），rubric 逐字要求「随机且唯一」。契约没有随机分配号码的键。
2. **D1.12 报告 0.7** —— 报告是一条记录 + 列表页的 Excel 导出，不是关闭时自动落盘的 .xlsx 附件。
3. **D1.13 邮件 0.7** —— 真实收信要跨进程的 SMTP 服务，属真天花板。
4. **D2.2 标志 0.7** —— 「界面使用用户附件中的 ESEI 标志」，附件不在题目包里。
5. **judge --business 75 disqualified** —— 10 条 needs-ai 全是同一族：`compiled capability has no requirement-owned runtime evidence`（xlsx 与邮件）。判据要的是需求自有的运行时收据，而管线唯一的收据来源是模型手写测试。这是机制积压，不是这份产品的缺陷。

## 三条踩到的坑（对下一轮有用）

1. **角色 id 叫 `student` 会被按名字推成 `Student` 实体的主体。** `applyActorSubjectRelations` 在 `beforeCreate` **之后**跑，把签到行的 `student` 关系覆写成「这个角色是谁」—— 每一条签到都指向 `initial-student-1`，而号码列是对的。改名 `attendee` 即解。
2. **改了 `business-rules.ts` 必须重启 preview。** 不重启的话每一条规则都像不存在：五种应当被拒的签到全部 200。
3. **`redomain` 会重写 `server/manus-domain/`**，手写的 `business-rules.ts` 要先备份再放回（本轮把它常驻在 `inputs/business-rules.ts`）。
