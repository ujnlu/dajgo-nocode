# Round 33 · complex-saas-15 JobbrLink（自评 ≈0.53；2 处模板修复，均在真实产品上实测）

> **结论**：工地 → 计划自动生成周表 → 工作者行/每日工时 → 客户签名 → 发送（接收者清单）这条闭环全部跑通并在浏览器实测；verify ok、smoke **9/10**、judge --url **95**（四视口）、judge --business 47（5 条 needs-ai：授权/Beta/企业设置散文）。按冻结标准自评 **≈0.53**：D1 23 条里 8 条是 nocode 给不出的形态（企业自助注册、邀请链接加入、移动端图标网格、Beta 横幅/引导 checklist/反馈邮件、看板卡片弹窗、批量应用工时、翻周）。
>
> **两处模板修复**（本轮真正的产出，都由这道题逼出来、都有钉点测试）：链式 rollup 恒 0；「准备去签」被当成签名并把 actor id 印成签名人。

## 时间线（T0 = brief）

| 环节 | 时刻 | 结果 |
|---|---|---|
| brief → delivery → 载荷（11 实体，法语）→ derive | T0+7m | derive 连拒三次：多语言未声明 → `languages` + `translations`；译表十一格只写了四格 → 补 name/navigationGroups/roles/actions/transitions/charts/optionLabels；`integrations` 用了 `type` 而不是 `kind` |
| scaffold → 分片 → 种子 → apply → verify | T0+37m | 分片 Employee 只有 6 条，三个状态要压进 6 条；验收红：周合计恒 0 |
| 链式 rollup 修复 → redomain | T0+41m | verify ok，验收 4/4 |
| 签名戳修复 → redomain | T0+49m | 探针确认签名列不再被「Prêt à signer」写脏 |
| 裁掉周历与稀疏的工作者行列表 → redomain | T0+53m | judge 70 → **95** |
| smoke / judge --url / judge --business / handover | 73s / 52s / 65s / 0s | 9/10 / 95 / 47（5 needs-ai）/ 5 账号 |

纯管线时间：brief 1s、derive 0s、scaffold 12s、fixtures 0s、verify 22s、preview 3s、smoke 73s、judge 52s ≈ 2.8 分钟。其余全是这两处模板缺陷的定位与修复。

## 模板修复（都有钉点测试）

1. **合计之上的合计恒 0**（`repository.ts` `calculateRollups`）。周表的「工时合计」加的是每个工作者行的「本周工时」，而后者自己也是 rollup —— 读时算出来、库里没有这一列。子行此前只补过 `formula` 与（条件性的）lookup，被加的是一列 `undefined`：父行恒 0，而声明对、渲染对、子行上的数也对，每一道静态门都是绿的。现在在同一位置递归算一层子行自己的合计，深度封顶 3，环形声明停住而不是把一次读挂死（`withPinnedNow` 只有最外层钉时刻，嵌套安全）。实测：周表 8 h / 1 h 由此出现。
2. **「准备去签」被当成签名**（`repository.ts` 转换的签名证据段）。原判据是对按钮文案做 `sign|签署|assin|firma|approv|批准` 子串匹配，法语的 `Prêt à signer`（准备去签）含同一个词根，于是一张**还没签**的工时表被盖上签名人与签署时间；英文的 `Assign` / `Design` 同样命中。现在按结构分而不是按词表分：真正的签名边，其目标状态不再有含签名词根的出向边；准备那一条到的状态还留着一条（那才是签名）。同时签名人从 `actor.id`（演示登录下是 `account:Employee:initial-employee-1`，印在工时表上读不出是谁）改为 `actor.subjectIdentity ?? actor.id`，即每次请求按绑定行刷新的那个名字。实测：ready_to_sign 后签名列为空，签名后写入「Julie Côté」。

## 探针实证（五角色，界面法语，带语言切换器）

- Owner：新建工地 → 「Planifier」→ 自动生成 FT-2026-A013（周日 06/09 – 周六 12/09，不重复生成）→ 工作者行 + 每日工时 8 h/1 h → 「Prêt à signer」→ 「Signer (client)」补填签名人 → 「Envoyer」；详情里接收者清单为「Julie Côté（默认）/ Louis Bergeron / 两个公司管理员 / Électro-Nord inc.」并注明 Beta 不发真实邮件。
- Employé standard：/employees 拒绝进入（「Aucun accès」）；工作者行只见挂在自己名下的 1 行。
- 分包商管理员 / 客户联系人：各自只见本主体的行；客户看不到签名按钮（该边只给 owner/manager/client 且需 requireFields）。
- 验收测试 4/4：一周一表且同一工地同周唯一、日期必须落在本周；draft→ready_to_sign→signed→sent 的签名人/时间戳与三类接收者、签后工时冻结；brouillon 才可删、计划需开始日期、自动建首周表；邀请 7 天有效期与分包商员工必须挂靠。

## 按标准自评

- D1 ≈ 0.62（14.3/23）：全中 —— 企业信息设置、员工增改、客户与多联系人、分包商、工地创建与状态流转、自动生成周表、周表填写、客户签名、签后接收者弹窗、Kanban 四列、登录登出、权限、黄金流程；部分 —— 时间表翻周（0.3）、批量应用（0）、看板卡片弹窗（0.6，详情弹窗非卡片专属）、Owner 自动成为员工（0.7，种子预置）；缺 —— 企业自助注册、邀请链接加入、移动端图标网格、Beta 横幅/引导 checklist、反馈邮件。
- Quality ≈ 0.86：D2 0.8、D3 0.95、D4 0.95、D5 0.9、D6 0.84、D8 0.78。
- Final ≈ 0.62 × 0.86 × 1 ≈ **0.53**。

## 契约层结论

- 多语言产品要一次写齐：`languages` + `translations[locale]` 的**十一格**（name、subtitle、entities{label,fields,optionLabels}、views、navigation、navigationGroups、metrics、roles、actions、transitions、charts、reports）。`transitions` 与 `metrics` 用**原文标签**作键，不是 id。文档只列了四格，照文档写必被拒。
- `integrations[].kind` 才是编译器认的键；写成 `type` 会在 derive 报 `EXTEND_INVALID`。
- 分片记录数由计划决定（本轮 Employee 6 条），一个实体声明几个状态就要把它们压进这几条，不能靠加行。
- 稀疏页面（6 行列表、8 字段详情、月历只有 6 个事件）在桌面/平板首屏下半留白会被 judge 判 blocker；PRD 没点名的页面直接不建。删掉某实体的唯一页面后，derive 会自动补一个管理页（本轮 `timesheet-worker-management`，仍留两条 major）。
