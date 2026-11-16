# Round 16 — light-web-hard-b-plus-c-03 ESEI 课堂二维码考勤（en-US）

- 状态：**已完成一轮**（盲测生成 → 真浏览器逐条实测 → 载荷/规则/门修复 → 复验），2026-09-05
- 运行根：`/tmp/jt-esei`（worktree `justice-lr01` 技能）
- 协议：盲测（只读题目第 4 分隔块；`URL_READY` 后才读评分标准与 inspector 参考）；评分走 Stage2 Schema 1.9
- 选题理由：公共签到面（上一轮刚落地的 `evalAccess.scope: elevated`）+ 二维码（`valueTemplate` 图片列）+ 名单导入 + 生命周期 + 报告邮件（mock outbox），零硬件词；同伴未占用

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery 草稿 / `--draft`（读出 6 对象、全是 Entity 占位名） | 22:10:53 → 22:10:54 | brief 判出 `en-US` |
| 载荷作者轮（6 实体 / 6 生命周期 / 4 角色（含匿名学生地板 + `scope: elevated`）/ 1 命令工作流（关闭并发报告）/ 二维码 `valueTemplate` 图片列 / 7 视图） | → 22:13:04 | 2.2 min |
| derive / scaffold / fixtures / verify#1（fixtures 门误报二维码列空） | 1s / 15s / 0s / 28s | |
| preview → **URL_READY** | **22:13:52（brief 后 2m59s）** | |
| 审校（6 分片）→ 签到表单不暴露名单（`filledBy`）、学号自动分配、分享链接 → redomain → 规则 → verify → 探针 → smoke ok / judge --url 90 / judge --business 47 | → 22:22:10 | **brief → 四门首轮 11m17s** |
| 报告标题模板、规则限学生角色、写后绑定学生 → redomain#2 → verify → 探针复测 | → 22:3x | |

## 评分（浏览器实操 + API + vitest，全部有 readback）

黄金流程五步在真浏览器走通：名单准备人员建班级（教师邮箱 `marta@gmail.com` 被拒「has an incorrect format」，`@esei.es` 通过）→ 学生名单页「Import」上传 6 行 CSV，映射后导入，每人自动得到唯一学号 ESEI-005…010 → 教师建会话，二维码图片加载（240px，`api.qrserver.com` 编码签到地址）→「Open check-in」→ 手机视口匿名打开 `/checkin`，输入学号提交「Added · Submitted.」两次成功、重复号码被拒「already checked in」、不在名单的号码被拒「not on the roster of …」→ 教师会话行 Live check-ins 2 → 「Close check-in & email report」→ 报告行生成（Present 2，收件 attendance@esei.es）→ 关闭后学生再提交被拒「is closed」。全篇英语，无 CJK；零控制台错误。

| | D0 | D1 | Quality | **Final** |
|---|---|---|---|---|
| 初版（报告标题印成 `$record.code`、签到行的学生绑定丢失） | 0.95 | 0.850 | 0.886 | **7.15** |
| 修复后 | 1.0 | 0.875 | 0.911 | **7.97** |

D1 逐条（16 条等权）：D1.1 1.0；D1.2 邮箱域校验 1.0；D1.3 CSV ✓ xlsx ✗（`csv-import` 明说不解析 zip 装的 XML）0.7；D1.4 学号唯一但顺序而非随机、确认页不显示号码 0.6；D1.5 二维码 1.0；D1.6 扫码进入可操作页 1.0；D1.7 确认后计数增加 1.0；D1.8 重复拒绝 1.0；D1.9 无效号码拒绝 1.0；D1.10 实时计数需刷新 0.7；D1.11 关闭后不能签到 1.0；D1.12 Excel 报告 → 报告记录 + 签到列表导出 Excel，无自动生成文件 0.7；D1.13 邮件 → mock outbox 0.6；D1.14 分享链接 0.85；D1.15 使用步骤在 HANDOVER 0.85；D1.16 1.0 → 14.0/16。

Quality：D2 全英 1.0 / ESEI 品牌配色与标志 0.3（无附件、调色板走解析器默认）/ 手机端按钮 1.0 / 计数醒目 0.6（表格单元格里的数字）/ 0.85 / 1.0 / 1.0 → 0.821；D3 0.85 / 1.0（2 条 vitest 覆盖整条签到规则链）→ 0.925；D4 1.0；D5 0.85 / 1.0 / 1.0 → 0.95；D6.1 确认页只有输入框 1.0 / D6.2 结果按班级与日期关联、逐名状态 0.85 → 0.925；D8 0.86。

四门：verify ok（valueTemplate 图片列不再被 fixtures 门当空照片）/ smoke ok / judge --url 90（签到页桌面端下半屏空白——两字段的公共表单）/ judge --business 47（5 条能力结果：邮件与 Excel 文件生成是外部能力；12 条 needs-ai）。

## 修复

1. **fixtures 门豁免 `valueTemplate` 图片列**（forge `fixture-integrity.mjs` `mediaFieldsOf`）：读时算出来的二维码列从不播种，12/12「空」被当成缺照片，verify 整个 blocked。forge 测试 +1。
2. **载荷/产品侧**：`evalAccess.scope: elevated`（上一轮落地）让学生地板不登录直达 `/checkin`；签到表单用 `filledBy` 藏起学生/确认时间列（D6.1 不暴露他人号码）；学号 `autonumber`；`business-rules.ts` 三条契约说不出的规则——会话未 Open 拒签、号码须在该班名单、写后按号码把学生绑到签到行（地板角色在 beforeCreate 设的关系会被当 bound relation 剥掉，记入记忆）；规则只对 `student` 角色生效，教师/协调员可手工修正且生成的行为探针不被误拒；2 条 vitest。
3. **作者教训**（记入记忆）：工作流 values 里字符串内嵌记录字段要写 `{{ $record.code }}`，裸 `$record.code` 只做整值替换。

## 未修积压

1. 公共 EntityForm 页只有两个字段时桌面端下半屏空白（judge --url 90）：视图没有可声明的说明文字键；给 EntityForm 加 `description`/使用步骤是一个小而通用的特性（D1.15 也要它）。
2. 「已确认人数数字大且易读」——会话行里的 rollup 只是表格数字；会话详情弹窗可以把 `checkInCount` 画成大数字瓦片（D2.4）。
3. xlsx 名单：`csv-import` 有意不解析；语料里 Excel 上传出现多次，值得评估引入 SheetJS。
4. 实时计数靠刷新；react-query 的 refetchInterval 对开放中的会话页是廉价的通用改进（D1.10）。
