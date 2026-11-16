# Round 13 — frappe-complex-01 LR Automação 企业管理平台

- 状态：**已完成一轮**（盲测生成 → 真浏览器逐条实测 → worktree 修复 → 四臂重建 A/B），2026-09-05
- 运行根：初版 `/tmp/jt-lr01`（http://127.0.0.1:4325）；修复后 `/tmp/jt-lr01d`（worktree `justice-lr01` 技能）
- 协议：盲测（只读题目第 4 分隔块；`URL_READY` 之后才读评分标准与 inspector 参考）；评分走 Stage2 Schema 1.9（Final = D1 × Quality × D0，六档判据，逐条以浏览器 readback / API / vitest 为证据）
- 选题理由：`/tmp/screen.mjs` 一秒筛法 —— 13 实体、包覆盖 ok、硬件/集成行 0；CRUD + 多级审批状态机 + 四角色模块矩阵，正是这个技能的形状；同伴会话未占用

## 生成打点（初版，机器 load ≈ 8–12，三个同伴会话并行）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery 草稿 / `prd-payload --draft` | 19:27:10 → 19:27:11 | 1s；`--draft` 以 `NOCODE_PRD_NO_OBJECT_SECTION` 拒绝（§3 是散文，不是 `<对象>：<字段>` 行），域是手写的 |
| 载荷作者轮（11 实体 / 10 生命周期 / 4 角色 / 5 命令 5 工作流 / 15 视图 / 2 审批规则） | → 19:32:07 | 5 min 模型时间 |
| derive ×2（第一次 `NOCODE_VISUAL_SYSTEM_UNCOMPILABLE`：字体栈要写 `sans`/`mono` 或带回退的完整栈；顺手补齐命令目标态的转移边） | → 19:34:08 | 2s + 2s |
| scaffold / fixtures --apply / verify#1 | 16s / 0s / 33s | verify 全绿，semanticProof needs-ai 8 |
| preview → **URL_READY** | **19:35:16（brief 后 8m06s）** | |
| 种子审校（`--review --split` 11 分片，脚本一次改写 122 条） | → 19:39:35 | ~4 min；关系重连 50 处 |
| smoke 9/9 / judge --business 75 / judge --url 100 | 66s / 61s / 71s | **四门首轮 19:42:58（brief 后 15m48s）** |

命令累计 3m19s，其余是作者轮与审校。修复后用 worktree 技能从 brief 重建（同载荷、同审校脚本）：**brief → URL 96s**（空闲）/ 110s（load 10）。

## 评分（浏览器实操 + API + vitest，全部有 readback）

黄金流程五步在真浏览器走通（初版即通）：总监登录见 15 个目的地 → 财务建维护部报价、提交、「生成采购订单」→ 采购模块出现 `OC-202609-0013`（来源 预算报价，待财务审批）→ 财务审批 → 已批准 → 生成付款 → `PAG-202609-0013` 待总监审批 → 总监审批（toast「审批已通过（1/1）」）→ 确认支付（支付日期盖上）；管理员建工单「发送采购请求」→ 采购模块多出 `OC-202609-0014`（来源 库存工单）；技术人员登记进度更新 6h → 时间报告实际 12 / 剩余 20。

| | D0 | D1 | Quality | **Final** |
|---|---|---|---|---|
| 初版（技能修复前的产物行为，A 臂 :4325） | 0.8 | 0.884 | 0.867 | **6.13** |
| 修复后（worktree 技能重建，D 臂 :4322） | 1.0 | 0.953 | 0.899 | **8.57** |

Quality = 0.20·D2 + 0.15·D3 + 0.18·D4 + 0.12·D5 + 0.20·D6 + 0.15·D8；D 臂：D2 0.90 / D3 0.925 / D4 0.925 / D5 0.925 / D6 0.867 / D8 0.86。

初版的三处扣分（都有浏览器 readback）：
- **D0 major**：财务持 `transitions: true`，付款行上画着裸转移「总监审批」，按下去 HTTP 200，付款推进到「已批准」——多级审批的第二级被绕过（vitest 第 6 条抓到，服务端 `approvalWouldRefuse` 不问角色）。
- **D1.12 0.3**：库存数量改不了——编辑表单把整条记录送回，派生列「高于最低库存」= 3 − 4 = −1 被计数词表判「不能小于 0」，服务端 400。
- **D1.15 0.3 / D2.1 0.6**：徽标只印产品名首字母「L」，请求写明「Logo 为 LR Automação，字母 R 为橙色」；颜色黑橙是对的。
- D4.1 0.85：技术人员打开自己的服务列表，控制台稳定三条 403（服务的关系目标 客户 与两个子实体 应收/工单——这个角色读不到，列表照发）。

保留的扣分（逐条判断过「改了对其他 100 题成不成立」）：D1.1 / D1.5 / D1.8 / D1.11 各 0.85（服务指导只在详情、应收/已收/逾期是一张带状态列的表而非三个页面、「客户进度报告」是按客户切的服务时间表、报价按部门是列 + 筛选而非分组）；D3.1 0.85（评测口令明文写在 HANDOVER）；D4.2 0.85（服务端拒绝都有 toast，但没有逐项实测每条失败路径）；D5.2 / D5.3 0.85；D6.1 0.6（人力资源只有员工档案，无考勤/工资单——请求只说「人力资源部门所需的所有必要功能」，不为过条目加实体）；D8 通用表格感 0.86。

实测通过：四角色导航与请求矩阵逐字一致（总监 15 / 财务 12 / 管理员 5 / 技术人员 3），越权深链一律「无权访问」+ API 403；技术人员读不到客户、管理员读不到付款/采购/预算（vitest）；报价→采购订单→财务审批→生成付款→总监审批→已支付整条链（浏览器 + vitest，含非审批人被拒）；库存工单「发送采购请求」在采购模块出现来源为库存工单的待审批订单；客户详情弹窗带该客户的服务历史；时间报告三列随进度更新滚动；四种视口无横向溢出；judge --url 100 / smoke 9 通过 / needs-ai 8→1（剩一条「验证不同角色对模块的访问权限」是授权类，结构上不可证）。

## 修复（全部可泛化，零题目专有词；worktree `justice-lr01`）

1. **裸转移进审批目标态先问角色**（forge `repository.ts` `approvalWouldRefuse`）：`transitionPermissionsFor` 对 `transitions: true` 直接答 true，审批目标态也在里面，此前只问记名审批人与自审批；补 `approvalRoleRefusal`，与命令那一侧 `approval_gate` 答同一句话。画药丸与按下去都走这条（`recordTransitionAllowed`），非审批人从此看不到也按不动。forge 测试 +1。
2. **被命令盖住的药丸去掉**（`command-availability.ts` `withoutSupersededTransitions` 加宽 + 接到 `entity-list-view`（表格与卡片）、`record-detail-dialog`、`entity-detail-view`——原来只接在看板卡片，且只按字面减）：非 `stateOnly` 的命令（还建记录 / 过审批门 / 盖字段）盖住的边，药丸不论叫什么都是一条丢东西的近路——实测按到「生成采购订单」的药丸，报价推进了，采购模块里一条订单也没有。`stateOnly` 的命令仍只按字面减。nocode 测试 +3，旧的「字面不同都留着」改成只对 `stateOnly` 成立。
3. **派生列不做界校验**（forge `field-values.ts`）：`formula` / `rollup` / `derived` 列的值是读时算的，表单没有它的输入框，送上来的只是上一次的显示值；计数词表把 −1 判成非法就等于封死了同一行别的列的编辑。forge 测试 +1。
4. **切状态的查询不进首页月份**（`open-shell.mjs` 投影新键 `queries[].narrows`（`where` 切到的列名，谓词仍留服务端）→ `types.ts` → `month-window.ts` `queryNarrowsLifecycle` → `dashboard-summary.tsx`）：「逾期款项合计」按月过滤出来的是「这个月到期的逾期款」，两条逾期全在上月，瓦片印「—」+「本月没有」，账上欠着 R$34,800。切生命周期列的查询数的是现在停在某状态的行，标签旁写「全部」。nocode 测试 +2。
5. **读不到就不要问**（forge `records.ts` `useListsAcross` / `useRelationOptions`）：关系目标、子实体、经营链按 `permissions[entity].canRead` 收窄 targets（不用 `enabled`——禁用的查询永远 pending），读不到的报成 `withheld`，关系标签把它记成「已答、没有行」。四个角色的 403 从 3/1/1 条到 0。
6. **徽标印字母组合**（新 `brand-mark.ts` `brandMonogram` + `render-app.mjs` 侧栏/顶栏 + `eval-sign-in.tsx` + `design-system.ts` `RAIL_MONOGRAM` 改双色）：开头的缩写词整个用（LR / ERP），否则前两个拉丁词首字母，CJK 名字保留一个字；最后一个字母走强调色，徽标底改导轨悬浮色 + 一圈分隔线（强调色实底上画不出第二种颜色）。nocode 测试 +3。

考虑过、按数据否掉：HR 加考勤/工资单实体（请求没点名，为过条目加产品）；应收/已收/逾期拆三个页面（一张表 + 状态筛选 + 首页三块瓦片已覆盖）。同伴 r14 车道正在做「转移侧效列只在走过那条边的记录上播种」，本轮种子里 `iniciadoEm` 落在待开始行的那类由它收，我没碰 `fixtures.mjs`。

nocode 全量测试：本轮新增 9 条全绿，month-scope 那条钉住的句子保住；余下 8 条红在主工作区 5fb1b0b8 上同样红（interface-language ×2 / locale-tables-agree ×2 / load-failure / seeder-workflow-coherence / nocode.test「every surface…」/ row-level-authority），是同伴车道未收口，不在本分支。forge 1308/1308。

## 未修积压

1. 种子器 `reconcileHoppedRollup` 为让父行合计非空会翻子行状态（本轮 5 条付款、2 条应收被改），翻完不动那一行的时间戳/日期列——「已支付」行没有支付日期这类不一致只有审校看得见；与 r14 的侧效列播种同一根因，等它落地后再在 restate 之后补一趟对齐。
2. 关系选择器在目标超过一定条数时变成搜索框（「输入至少两个字符开始搜索」），探针与评审都要先知道这一点；`smoke` 走通了，但交付说明没写。
3. `judge --business` 对「验证不同角色对模块的访问权限」永远 needs-ai（授权收据不入账，见 authorization-receipts-never-bank），本题剩这一条 → 75/disqualified，与外部评分无关。
4. 报价「按部门展示」目前是列 + 筛选；若语料里「按 X 分组」的列表需求够多，值得给 EntityList 加一个声明式 `groupBy`（本轮没量，不做）。
