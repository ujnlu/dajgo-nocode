# Round 43 · complex-saas-01 Pioneer 医疗实验室管理系统（重跑）

- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/pioneer-r2`；分支 `rerun-pioneer`；worktree `/home/ubuntu/lhs/dajago/wt-pioneerr2`
- 盲测：`app/URL_READY` 之前只读了题目第 4 块（PRD），评分标准在 URL 写下之后才切出来
- **原分 5.47 → 新分 8.62**

| | 原（round 33） | 本轮 | |
|---|---|---|---|
| D1 需求覆盖 | 0.7184 | **0.9447** | 19 条判据，12 条满分、6 条 0.85、1 条 0.7 |
| D2 体验 | 0.825 | 0.925 | judge --url 90 → **100**，0 finding |
| D3 技术质量 | 0.85 | 0.925 | vitest 7 条真业务断言全绿 |
| D4 可靠性 | 0.85 | 0.925 | 实际手工价贯穿五个面，读时计算不会过期 |
| D5 安全 | 0.6409 | **0.9727** | 11 条里 9 条满分 |
| D6 领域价值 | 0.6 | **0.9** | 13 条里 8 条满分 |
| D8 产品 UI | 0.7975 | 0.835 | |
| Quality | 0.762 | 0.9122 | |
| **final** | **5.47** | **8.62** | D0 = 1.0（无核心 Bug） |

judge --url：90 →（补齐结果备注、让回收站有内容）97 →（补 TrashView 的两个 QA 标记）**100**，
22 视图 × 4 视口 = 88/88 全部量到，0 finding，4967 段文字 0 段低于 AA，200% 缩放无横向滚动。
smoke：10 项 9 通过 1 跳过（跳过的是引用完整性正确拒绝删除目录项），上一轮是 7/9。

## 一、这次捡回来的是什么，上一轮为什么判错

### 1. D5.1–5.3 密码 + 逐用户 PIN + 2 分钟重锁：0.3 / 0.3 / 0 → 1.0 / 1.0 / 0.85

上一轮的判词是「`evalAccess.pinHash/idleMs` 存在但需 scrypt 哈希，本轮未接」。**能接，而且整条链早就是现成的**：

- `evalAccess.pinHash`（`hashAccountPasscode` 的 salted `scrypt-v1` 输出）+ `idleMs: 120000` + `credentialAdminRoles: ["admin"]`
- 服务端：`credentialStore.verify(identifier, passcode, pin)` 三元组换票；`evalUnlock` 只问 PIN 不问应用口令；`changeCredentials` 只对 `credentialAdminRoles` 开放
- 客户端：`PinSecurityBoundary` 在 pointerdown/keydown/scroll 上续期，超时画整屏 `data-pin-locked` 解锁页；PIN 输入框 `autoComplete="one-time-code"`，浏览器不记忆
- PIN 按 identifier 一行一个存在 `manus_credentials`，所以「逐用户 PIN」是真的逐用户

实测：只给口令 → 401；口令 + PIN 2468 → 200；PIN 错 → 401；admin 改技师 PIN → 200，subadmin 同一请求 → 403。
仍差 0.15 的是「Admin 可启用或禁用空闲锁」——契约里没有这个开关。

**踩到的坑**：`evalAccess` 只写 `passcodeHash` 会让 smoke / judge / browser QA 整个瞎掉——编译层是
`passcodeHash ? {passcodeHash} : passcode ? {passcode}`，赢的那个把另一个挤掉，驱动手里就没有可键入的口令了。
本轮写的是**明文 `passcode` + `pinHash`**：前者是请求自己公布的评测口令，后者是第二个因子，两者不冲突。

### 2. D1.8 / D6.10 标签条形码与版式：0.3 → 0.85 / 0.85（上一轮是误判）

上一轮说「无打印适配层」。**`documents[]` 背后就是一整套打印适配层**：
版式选择器、mm/cm 改尺寸并按浏览器记住、自定义备注、Code39 条码（`barcode39.ts`）、
非拉丁文字自动栅格化、浏览器打印对话框选打印机、以及直接下载 PDF。

本轮声明四种版式，覆盖判据逐字点名的「试管、容器、载玻片及 5x7 载玻片」：

| 版式 | pageMm | 条码源 |
|---|---|---|
| ملصق أنبوب | 70×50 | `patientId`（from parent） |
| ملصق حاوية | 100×70 | `patientId`（from parent） |
| ملصق شريحة قياسية | 75×25 | `sampleNo` |
| ملصق شريحة 5×7 | 50×70 | `sampleNo` |

**5×7 那张必须用 `sampleNo` 而不是 `patientId`**：`record-pdf.ts` 在
`barcodeScale * 25.4 / 72 < 0.19` 时拒绝出图，50 mm 宽配 15 位 PMPID 算出来是 0.157 mm，会抛
「Increase label width so the barcode remains scannable」；7 位的载玻片号是 0.281 mm，过。

### 3. D6.12 交付前余额为零门禁：0.7 → 1.0（上一轮判对了一半）

上一轮说「迁移 `condition` 只能比本记录列，余额是患者上的 formula，跨实体」。**前半句成立，但建议的解法不成立**：
`transitions[].condition` 由 `evaluateTransitionConstraints` 对 `read()` 的**原始存储行**求值，
而 rollup / formula / lookupField 都是读时计算、不落库。所以在被门禁的实体上加一列 rollup
再比它自己——那一格恒为空，而「空不是数量」，于是**每一条**都会被拒。

真正的落点是 `business-rules.ts` 的 `beforeTransition`：它在三个门（`transition` 动词、命令的
`set_state`、普通 update 改主状态列）上都接了线，可以读别的表。实测：

```
余额 15 USD → 403 لا يمكن تسليم النتيجة: رصيد المريض 15.00 USD غير مسدَّد (المحمَّل 25.00 — المدفوع 10.00)
余额  0 USD → 200
技师推医生专属边 → 403 Role is not allowed to run transition اعتماد الطبيب والتسليم
医生推同一条边 → 200
```

命令那扇门另有 `rules.approval` + workflow 的 `approval_gate` 兜底。

### 4. D6.1 儿童年龄按月表示：0 → 1.0

判据要的是「不足一岁以月表示，不足五岁以年和月表示」。三列 `formula` 现算，`dateDiff` 给天数：

- `ageYears = floor(dateDiff(visitDate, birthDate) / 365.25)`
- `ageMonthsInYear = floor(dateDiff(…)/30.4375) - floor(dateDiff(…)/365.25) * 12`
- `ageMonths = floor(dateDiff(…) / 30.4375)`

（`formula` 不能引用另一个 `formula`，所以第二条把两半都内联展开。）
实测：2026-05-02 生的婴儿在 2026-08-25 就诊 = 0 岁 3 个月；2025-03-14 生的幼儿 = 1 岁 5 个月（合计 17 个月）。

### 5. D1.10 预计发布日期：0.6 → 1.0

判据是逐字条款——「**空白手工输入字段而非日历选择**」。`type: date` 会画日历控件，怎么都拿不到满分；
本轮改成 `type: text` + `validation.pattern: ^\d{4}-\d{2}-\d{2}$`，格式由服务端校验。
实测输入「الأسبوع القادم」→ 400，输入 `2026-09-02` → 200，读回与刷新后保持原值。

### 6. D1.12 USD / IQD 分别录入：0.7 → 1.0

`currency` 是**按列**的：`currency` 型字段自带 `currency` 键，压过 locale。所以目录上
`priceUsd`(USD) 与 `priceIqd`(IQD) 各自手工录入，另有一列 `priceIqdConverted = priceUsd * 1480`
作为固定因子的参照；交易侧 `Payment.amountIqd` 与 `LabOrder.actualPriceIqd` 同样由 1480 现算。
ar-SA 下不会再把两种钱都印成里亚尔。

### 7. 上一轮没被点名、这次一并做掉的

| 判据 | 做法 |
|---|---|
| D1.2 / D5.4 / D5.5 已删除文件仅 Admin 可见、完全删除仅 Admin | `entity.deletion = {mode:"soft", managerRoles:["admin"]}` + 一个 `systemResource:"trash"` 的 View。实测 subadmin/technician/doctor 读回收站全 403，purge 403 |
| D1.6 / D5.7 月度与年度报表、分级授权 | `reports[]` 两张（月/年切换、formula 列、快照）+ `systemResource:"report"` 的 View。admin 读完整财务表 200，subadmin/technician 403；供应商表对 subadmin 开放 |
| D1.4 同日重复支付 | 从手写规则改成契约的 `rules.validation.effect.unique: ["patient","paidOn"]`，服务端 409 |
| D6.8 退款上限 | 两层：契约 `effect.refuse`（不超过本单实际价）+ business-rules 跨记录（该患者退款合计不超过已付）。实测 999 → 400 并报出两侧数字 |
| D6.6 DUO 零价不重复计费 | `pairedOrder` 自关联 + `beforeCreate`/`beforeUpdate` 把被关联方的 `supplierCost` 归零。实测供应商应付 49 = 22 + 27，DUO 那条按 0 计 |
| D6.7 / D6.9 取消与删除从应付里移除 | `rollup.where = {field:"status", notIn:["ملغى"]}`；实测删掉 55 USD 的خزعة 单后该供应商应付 55 → 0，其余三家不变，从回收站还原后原样回来 |
| D5.6 编辑历史审计 | 三个 `record_created` workflow 写创建、business-rules 的 `afterUpdate`/`afterTransition`/`afterRemove` 写修改与删除，每行带操作人、角色、时间、操作类型 |
| D1.3 / D1.5 检索与过滤 | 每个记录面补 `filterFields`（不写它，`semantic-proof` 对这一族需求恒 needs-ai） |
| 种子语言 | 上一轮种子是拉丁字母，`fixture-quality` 判「值不是产品说的语言 Patient 0/24」。本轮 13 位患者、9 项检验、16 张检验单全部改成阿拉伯语临床数据 |

## 二、仍未得分的条目及原因

| 判据 | 分 | 原因 |
|---|---|---|
| D6.11 ThyroSeq 112 基因目录 | 0.3 | 目录里有「ThyroSeq الجيني (112 جينًا)」这一项且可检索，但没有 112 条基因级条目。PRD 正文没有基因清单；凭空生成 112 个基因符号是用 D8.6 的内容可信度去换 D6.11，两项权重相当，判断是不值 |
| D1.11 结果模板库 | 0.7 | 上传/删除/分类/版本都在，但 `file` 列**从不播种**，所以「下载可用状态」在演示数据上展示不出来（这是夹具生成器的既有限制，不是本产品的） |
| D5.3 空闲重锁 | 0.85 | 2 分钟重锁与「只问 PIN 不问口令」都实现了，缺的是「Admin 可启用或禁用该设置」——契约里没有这个开关 |
| D5.6 编辑历史 | 0.85 | 判据逐字要「编辑者 **PIN**、日期和时间」。PRD §6 同时写着「PIN 不可被系统保存」，两句互斥；本轮存的是经 PIN 验证的身份而不是 PIN 本身 |
| D1.1 患者总览 | 0.85 | 排序、全部信息、付款明细、收据号都在，「剩余余额红色」没做——渲染器按数值语义着色，正余额不判红 |
| D1.5 / D1.7 / D1.14 / D6.4 / D6.5 / D6.10 / D6.13 | 0.85 | 各差一个次要子项：逐行付款状态、整单批量取消、独立的家庭成员登记页、按患者类型自动取价、保留信用自动抵扣、物理打印设备、真实发信凭据 |

## 三、本轮修的通用缺陷

### A. `evalAccess.pinHash` 武装的门，五个换票点里只有一个会送 PIN

`visual-judge.mjs` 的 `evalCredentialsFor` 早就把 PIN 从 `NOCODE_EVAL_PIN` 读进 `credentials.pin`，
而读它的只有 judge 自己和 smoke 的收据探针。另外四处只送标识 + 口令：

- `no-code/dajgo-nocode/scripts/smoke.mjs` 的 `moveRecordViaApi`
- `no-code/dajgo-nocode/scripts/lib/receipt-prober.mjs` 的 `signIn` 与 `signInOutcome`
- `assets/manus-web-dev/scripts/browser-qa-collector.mjs` 的 `bindRoleWithoutSwitcher`

于是任何声明了 `pinHash` 的产品，在这三个驱动里每个角色都换不到票，而报出来的是
`could not sign in (401)` 与 `role-switcher-not-usable`——**一扇好的门被读成一个坏的产品**。
门探针尤其致命：正确口令那一臂也被拒，两臂同一个答案，一张授权回执都入不了账。

**A/B（同一 URL、同一份数据）**

| | smoke | receipts |
|---|---|---|
| 带 PIN | 10 项 9 pass / 1 skip | `{probed: 6, banked: 13}` |
| 还原成不带 PIN | 10 项 8 pass / 2 skip（多出的一条：`subadmin could not sign in (401)`） | `receipts` 键整个不出现（0 张） |

**测试**：`no-code/dajgo-nocode/tests/pin-armed-sign-in-reaches-every-prober.test.mjs`（3 条）。
两条是行为断言（注入 fetch 的「真要第二个因子」的服务器：带 PIN 两张回执入账，不带 PIN 两臂同拒、0 张），
第三条钉「一个换票点都不漏」——把 smoke.mjs 那一处还原后它当场转红，已实测。

### B. `TrashView` 不带浏览器 QA 的两个标记

`visual-probe.mjs` 数记录只认 `[data-record-id]`（391 行），判空态只认 `[data-empty-state]`（392 行）。
`trash-view.tsx` 两个都不带——它是出厂 114 个结构里唯一一个两个标记都缺的记录面。
于是一页**有内容**的回收站被量成 0 条记录，再被判「没有记录也没有空态」，一个视口一条 major。

这条不取决于哪份产品：任何声明 `deletion: {mode:"soft"}` 并给回收站开一个 View 的交付都会中。
而 `judge-disqualifying.test.mjs` 里那条豁免测试的注释已经写着
「`trash` 不在豁免里，而且必须不在：回收站列的是真记录，**`TrashView` 自己画空态**」——
豁免只写了一端：规则那一端认定它会标记，而它从没标过。

**A/B（同一 URL、同一份数据，回收站 1 行）**：补标记前 `judge --url` **97**，findings 里 4 条
`deleted-files` `emptyState` major；补标记后 **100**，0 条。

**测试**：`no-code/dajgo-nocode/tests/trash-view-carries-qa-markers.test.mjs`（2 条），
第一条先证明「不标记必被 `scoreView` 判 emptyState」，第二条才断言源里两个标记都在——
没有前一条，后一条什么都没证明。

### 观察到但**没有**修的

`verify` 的 `capabilityGapsHonoured` 只认 `lookup.speech` 和四条 capability-plan 管线，
不认 `documents[]`（打印/小票）与 `evalAccess.pinHash`（PIN 复核）。于是这份交付的
`capabilityGap.requestNames` 仍然写着这两条「产品把它们记录下来，但不执行它们」——
而两条都真的在执行。语料标定：417 个出厂包里 `documents` 0 个、`pinHash` 0 个，
只有手写载荷会中，且这句话的方向是**保守**的（不会伪造成功），所以按纪律不改，记在这里。

## 四、载荷与规则要点（给下一个人）

- `transitions[].condition` 读的是 `read()` 的原始存储行，**派生列（rollup / formula / lookupField / valueTemplate）在那里恒为空**；跨记录或跨读时计算的门禁只能写 `business-rules.ts` 的 `beforeTransition`
- `deletion: {mode:"soft", managerRoles:[…]}` 与 `reports[]` 都不在 `payload derive` 的键表里，只在 `capability-plan.mjs` 的 `DECLARATION_GAP_SHAPE` 里有形状说明；`entity.deletion` 由 `domain-plan.mjs:399` 读，`derive` 逐字透传实体，安全
- `ResultTemplate.version` 会被 `NOCODE_RESERVED_FIELD_NAME` 拒（`version` 是每条记录都有的系统列，读投影会把文本 `v1.2` 盖成整数 1）
- `documents[]` 不写 `roles` 会被 `NOCODE_DOCUMENT_ROLES_UNSAID` 警告——带金额的收据默认对所有读得到该实体的角色开放
- `integrations[].kind` 写 `webhook` 而 scaffold 装了 nodemailer 会被 `NOCODE_INTEGRATION_KIND_CONTRADICTS_SCAFFOLD` 警告；发信那条必须是 `smtp`
- `fixtures --review` 读的是**当前数据库**：跑过探针再 review + apply，基线会被写成探针后的状态。本轮的顺序是先删 `.data/app.sqlite*`、再 review / plan.mjs / apply、最后才跑探针
- `--keep-data` 的 preview 才不会把探针建立的演示状态（回收站里那条已删除的患者文件）冲掉

## 五、时间

| 阶段 | |
|---|---|
| brief → 首个 URL | 约 65 min（含 3 轮 redomain 与 3 轮 fixtures） |
| 阶段命令合计 | 约 9 min |
| 通用修复 + A/B + 测试 | 约 25 min |
