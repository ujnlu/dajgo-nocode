# Round 15 — frappe-complex-06 桌椅租赁管理系统

- 状态：**已完成一轮**（盲测生成 → 真浏览器逐条实测 → 载荷/规则/文档修复 → 复验），2026-09-05
- 运行根：`/tmp/jt-rental`（http://127.0.0.1:4335）
- 协议：盲测（只读题目第 4 分隔块；`URL_READY` 后才读评分标准与 inspector 参考）；评分走 Stage2 Schema 1.9
- 选题理由：CRUD + 预算合计（rollup/formula）+ 合同签署 + 公共提交面 + 日历 + 图表 + PDF 单据，零硬件词；同伴未占用

## 生成打点（机器 load ≈ 6–9，四个同伴会话并行）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery 草稿 / `--draft`（读出 7 对象、2 个 Entity 占位名） | 21:14:43 → 21:14:44 | |
| 载荷作者轮（9 实体 / 7 生命周期 / 3 角色（含匿名访客地板）/ 3 命令 3 工作流 / 2 份 PDF 版式 / 14 视图） | → 21:18:03 | 3.3 min |
| derive ×2 / scaffold / fixtures / verify#1 | 1s / 16s / 0s / 30s | |
| preview → **URL_READY** | **21:19:51（brief 后 5m08s）** | |
| 种子审校（9 分片脚本）→ 应用 | → 21:21:33 | |
| CPF `restricted` → redomain#1 → replan/审校 → verify#2（fixtures 门抓到 3 条日期复制）→ 改审校 → verify#3 | → 21:27:53 | |
| 首轮探针 + A 臂门：judge --url 99 / judge --business 75 / smoke blocked（见下） | → 21:33 | **brief → 四门首轮 18 min** |
| `evalAccess.scope: elevated` → redomain#2 → 审校 → 业务规则 + vitest → verify#4 → preview | → 21:36:40 | |

## 评分（浏览器实操 + API + vitest，全部有 readback）

黄金流程三步在真浏览器走通（D 臂）：管理员登录落 /dashboard（客户 6 / 产品 12 / 待办活动 8 / 进行中预算 / 收入瓦片 + 月度收入、月度活动、热租产品三张图）→ 新建预算 → 加两条预算项目 → 小计 R$1,250 / 总计 R$1,530 自动算出 → 详情弹窗「下载 PDF」→「通过 WhatsApp / 邮件发送」→ 已发送；匿名访客直接打开产品根路径落在「提交预算请求」表单，提交后管理员的预算请求队列多出一条「待处理」；合同无 CPF 被拒、`12345` 被拒「CPF 的格式不正确」、合法 CPF 保存、发送签署；出库 999 被拒「库存不足…库存数量不能为负」；删除带 3 合同 2 活动 3 预算的客户被拒并说明；日程月历、报告 7 张图、现金流四项指标；员工登录后预算/合同只读无「新建」；390/320 三页无横向溢出；四角色零控制台错误。

| | D0 | D1 | Quality | **Final** |
|---|---|---|---|---|
| 初版（A 臂 :4335，主工作区技能；公共提交页重定向到登录、删除客户留下孤儿记录、出库不扣库存） | 0.76 | 0.847 | 0.853 | **5.49** |
| 修复后（D 臂 :4340，worktree 技能 + 业务规则） | 1.0 | 0.929 | 0.949 | **8.82** |

Quality = 0.20·D2 + 0.15·D3 + 0.18·D4 + 0.12·D5 + 0.20·D6 + 0.15·D8；D 臂：D2 0.963 / D3 0.90 / D4 1.0 / D5 0.936 / D6 1.0 / D8 0.86。

D1 逐条（17 条等权）：D1.1 1.0；D1.2 产品 CRUD 含照片/库存/状态、无价格 1.0；D1.3 名称/类别/状态筛选 0.85（产品页是卡片网格，搜索结果没按表格核到行）；D1.4 入库/出库/调整后数量更新并留历史 → A 0.3 / D 1.0（business-rules 回写）；D1.5 库存报告与低库存警报 0.7（报告图 ✓，警报只有「高于最低库存」负数的异常标记）；D1.6 客户档案与历史 1.0；D1.7 公共区域提交 → A 0.3 / D 1.0；D1.8 预算自动小计总计 1.0；D1.9 PDF / WhatsApp·邮件发送（mock outbox）/ 历史 0.85；D1.10 合同 CPF/条款/签名/PDF 0.85（签署对话框未在探针里核到）；D1.11 月历含事件客户地址状态、按月与状态过滤 0.85；D1.12 财务指标与图表 1.0；D1.13 报告 PDF 与 Excel 0.7（列表导出 Excel、报告页是图表，无整页 PDF）；D1.14 三张图 1.0；D1.15 预算请求状态流转 1.0；D1.16 员工不能建预算 1.0；D1.17 1.0。A = 14.4/17 = 0.847；D = 15.8/17 = 0.929。

Quality：D2 1.0/1.0/0.85/1.0；D3 分层 0.85 / 复现 0.85 / 测试 1.0（5 条 vitest 真断言）；D4.1 引用完整性 A 0.3 → D 1.0，D4.2 1.0，D4.3 1.0（拒绝都有 toast + 重试）；D5 口令哈希 0.85 / RBAC 1.0 / 输入清理 0.85 / CPF 脱敏 A 0.6 → D 1.0（`restricted`）/ 无泄密 0.85 / 非法输入 1.0 / 评测登录 1.0；D6.1 状态不跳级 1.0 / D6.2 库存不为负 A 0.3 → D 1.0 / D6.3 CPF 必填格式 1.0；D8 0.86。A 臂 D0：黄金流程第二步不通（major 0.8）+ 删除留孤儿（minor 0.95）= 0.76。

四门（D 臂）：verify ok / smoke ok（删除被规则拒绝已认作「规则在工作」）/ judge --url 99（公共表单页 97）/ judge --business 75（剩 3 条 needs-ai：交付散文与授权类）。

## 修复

0. **载荷/产品侧**：CPF 标 `restricted`（脱敏显示）；财务记录 `data`/`vencimento` 三条同日被 fixtures 门抓到后改审校；`business-rules.ts` 手写两条契约表达不了的规则——库存移动回写产品数量（入库 +、出库 −、报废 −、盘点 +），出库超过库存拒绝 400「库存不足…库存数量不能为负」；`acceptance.rental.test.ts` 5 条 vitest（超量出库拒绝与回写、CPF 必填与格式、小计/总计、员工不能建预算、被引用客户不能删）。
1. **`evalAccess.scope: "elevated"` 对 tob 生效**（forge `domain-plan.mjs`）：`hasPublicReader` 对 tob 一律答否（ko-KR 安防控制台那条 blocker 要的），于是作者写的账号表把「公共区域提交预算请求」的表单也关进了门后——101 份请求里 28 份点名公共面。现在作者显式写下 `scope: 'elevated'` 且地板不删不改、地板之上有可提的权时照写；地板会改记录的仍合成 `all`。`payload-help` 补了这一键（此前只在 `persona-authority.ts` 里有）。forge 测试 +1。
2. **删除前的引用完整性**（forge `repository.ts` `removeRecord`）：还有别的记录以**必填**关系指着这一行就答 409「还有 N 条记录引用它（活动 3、预算 2…）」；`referenceFrom` / 授权 `parentScope` 的附属子记录（评论、附件）不算引用者，沿用既有的随父记录消失语义。实测 A 臂删掉带 3 活动 2 预算的客户是 200，子记录关系列从此指向不存在的行。forge 1315/1316（剩一条主工作区本就红的词表测试）。
3. **worktree 取证**：`assets/manus-web-dev/node_modules` 符号链接让 forge `machineChecker` 返回 null，nocode verify 只报「verify-evidence 静态证据不完整」——真实失败门被吞掉，记入记忆；未改代码（nocode 的 verify 在 staticKey 为 null 时应把 forge 的 results 原样报出来，列入积压）。
4. **smoke 认「删除被产品规则拒绝」**（`smoke.mjs`：`COMMIT.delete` + 删除流按回应分类）：引用完整性把删除拒回 409 时，原判「点了没反应」blocker；现在与 create/update 同一条 `refusedByRule` 路，记 `delete-refused-by-rule`（skip），删除流仍不要求表单。nocode 测试 +1。

## 未修积压

1. nocode `verify` 在 forge 的 `staticKey` 为 null 时应报出 forge 自己的失败门而不是一句「refresh verify」；本轮三次盲跑都被这句话挡住，根因是 worktree 里的符号链接。
2. 产品列表按 `entityPresentation` 画成卡片网格后，`smoke`/探针按 `tbody tr` 找不到行；产品页搜索「帐篷」在卡片面上无法用表格判据核对（探针返回 0 行），需要卡片面的 `data-record-id` 判据。
3. 库存「低库存警报」只有 `folga` 负数的「数据异常」标记与报告图；没有单独的警报队列（D1.5 0.85）。
4. 合同「数字签署」的 requireFields 对话框探针没抓到（对话框用 `data-state="open"` 而非 offsetParent 判可见），人工未复核（D1.10 按 0.85 记）。
5. 报告「PDF 与 Excel」：列表有导出 Excel（CSV），报告页是图表，无整页 PDF（D1.13 0.7）。
