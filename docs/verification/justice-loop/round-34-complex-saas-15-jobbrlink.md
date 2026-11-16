# Round 34 · JobbrLink 工地与工时表 SaaS（法语，complex-saas-15）

盲测：只读 `temp/justice-run/blind/` 的题面；在 `temp/justice-run/claims/` 认领。

## 打点

| 阶段 | 时刻 / 耗时 |
|---|---|
| brief | 05:10:42 |
| delivery / 载荷 / derive ×2（双语要 `translations`：生成 FR→EN 映射） | 05:13 → 05:16 |
| scaffold / fixtures --apply / --review / 法语审校 ×3（每个声明状态都要有记录；第 5 名员工） / 规则 | 05:16 → 05:23 |
| verify #1 | 05:23:31，27s |
| **URL_READY** | **05:24:02（brief 起 13 分 20 秒）** |
| smoke（第 4 轮） | 91s，9 pass，1 skip |
| judge --url（第 4 轮，4 视口） | **90** |
| judge --business | 55（1 条完整性行无契约映射）→ **80 / fair**，None proved / None needs-ai |

返工三次，都是生成的探针红在被授权的角色身上，而不是产品的缺陷（见下）。

## 产品

Company（slug/缩写/地址/所有者邮箱/工时表管理员收件人/周起始日）、Employee（owner/manager/employé，邀请 7 天有效可重发）、
Client + Contact（默认联系人）、Subcontractor（外部管理员邮箱，无账户）、Job（brouillon → planifié → terminé /
annulé / archivé，取消要写理由）、Timesheet（draft → ready_to_sign → signed → sent → corrected → cancelled；
签名保存签名人与时间戳；「envoyer」把收件人算出来：客户联系人 + 公司管理员 + 分包商管理员）、TimeEntry、
Task（Kanban：A faire / Temporaire / En cours / Terminée）、Invitation。角色六个：owner / manager / employe /
subcontractor / client / admin；租户按 `record.company == user.tenantId` 收窄，客户按 Contact 主体收窄。

## 这一题修掉的三处技能缺陷

1. **日历视图继承了删除**（`new-sKills/scripts/derive-domain.mjs`）：CalendarView 不画行级控件，delete 的
   回填却把它当维护型视图，页面上出现一个删不掉的按钮。回填改用 `drawsRowControls(type)`。
2. **状态探针的作者读不到自己引用的行**（`assets/manus-web-dev/scripts/compile-database-provider.mjs`，
   `resolvesRelations`）：owner 对 Company 是 `record.id == user.tenantId`，探针里没有租户，建 Job 时
   `company: reference is unavailable`。作者只从对每个关系目标都持无条件 read 的角色里挑。
3. **点名的角色全按行收窄时推边的演员没有租户**（同文件，`rowScopeOf` / `mover`）：能推 Employee 的
   owner/manager 都是 `record.company == user.tenantId`，`Role is not allowed to read Employee`。演员带上
   这条记录在那一列的值，作者换成读整张表的人；`generated-tests-cover-state-moves.test.mjs` 新增一条钉住。

第三处是通用的：任何「同一租户内的角色推进状态」的产品都会让 product-tests 门红。

## 完整性行的证明方式

「企业设置：卡片式布局，公司信息、账户所有者、时间表接收人管理，单一保存按钮」没有任何契约键可表达，
`semantic-proof` 的设计是：这类行只能由**绑定的运行时收据**证明。`chantier.acceptance.test.ts` 加一条
「一次保存更新名称/缩写/地址/所有者/收件人，员工改不了」，`evidence` 绑上 `success-persisted`，55 → 80。

## 承认的降级

邀请邮件与工时表发送只进 outbox（无真实 SMTP）；签名是签名人 + 时间戳，没有手绘签名图；没有 PM2 / 一键部署脚本；
RLS 以行级授权表达而不是数据库策略。

## 自评

D1 ≈ 0.70；Quality：D2 0.85 · D3 0.9 · D4 0.85 · D5 0.9 · D6 0.85 · D8 0.85 ≈ 0.87。**Final ≈ 0.61**。
