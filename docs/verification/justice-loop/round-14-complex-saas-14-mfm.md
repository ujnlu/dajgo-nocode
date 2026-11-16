# Round 14 — complex-saas-14 检验数据库/设备管理系统（MFM）

- 状态：**已完成一轮**（盲测生成 → 四门 → 种子审校 → 规则 → redomain → 浏览器/API 评分 → 技能修复），2026-09-05
- 运行根：`/tmp/j14`（初版 http://127.0.0.1:4326）；技能改动在 worktree `justice-r14`
- 协议：盲测（只读题目第 5 分隔块；URL_READY 之后才读评价标准与 inspector）；评分走 Stage2 Schema 1.9（Final = D1 × Quality × D0，六档判据，逐条以浏览器/API 读回为证据）
- 选题理由：101 题里批量跑失败、手动轮次从未做过；请求块硬件/集成词 1 行（1%）；同伴会话未占用（/tmp 下无同名 user-prompt）

## 生成打点（初版，机器上有 3+ 个同伴会话并行）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| doctor / brief / delivery / prd-payload --draft | 19:27:50 → 19:27:52 | 命令 2s；`--draft` 只读出 §3 一整段散文里的第一个实体（14 个丢 13 个，见积压 1） |
| delivery --file（server 模式，18 条声明） | 19:29:17 | 脚本从草稿标注 |
| 载荷作者轮（手写 14 实体 / 9 生命周期 / 4 角色 / 20 视图 / 2 提醒 / 1 标签文档 / 1 命令工作流） | → 19:33:31 | 4.2 min 模型时间 |
| derive ×3（`NOCODE_LANGUAGES_UNDECLARED` → `--allow-single-language`；补 actions/documents/系统设置实体） | → 19:35:37 | 1s 每次 |
| scaffold | 26s | |
| fixtures --apply / verify#1 | 1s / 35s | verify 全绿，semanticProof needs-ai 8 |
| preview → **URL_READY** | **19:37:01（brief 后 9m09s）** | |
| smoke 9/9 / judge --business 40 disqualified / judge --url 95 | 78s / 15s / 159s | **四门 19:41:31（brief 后 13.7 min）** |

**重建后的最终四门（20:36–20:41）**：verify ok（含产品自带 13 条 + 本轮 6 条 vitest 断言）/ smoke 9/9 / judge --url **100，80/80 页全部可测**（修了被拒面板永远 pending 之后，首页不再被记成 still-loading）/ judge --business 最后一次有分的是 50 disqualified（2 条「邮件自动提醒」capability 结构上不可证 + 8 条 needs-ai，未走 AI 修复轮）。

命令累计 ≈ 5.5 min，其余是作者轮。判分侧：judge --business 的两条 blocker 是「邮件自动提醒」两句（capability 类，结构上不可证，见 [[authorization-receipts-never-bank]] 同族）；judge --url 唯一扣分是维修看板上「故障描述」列全空（种子没填，审校补）。

## 路上修的通用缺陷（worktree `justice-r14`，全部零题目专有词）

1. **非主字段的自动编号落回词表**（`fixtures.mjs withDroppedDeclarations`）：投影契约扔掉 `sourceType`，`unconstrainedValueForField` 靠它才走编号分支；主字段另有一条路径读 `autonumberFormat` 所以一直是对的。实测同一份契约：`Reparatur.orderNo`（主字段）`202609000001` ✓，`Geraet.inventoryNo` → `2026-4838`，`Vertrag.contractNo` → `GBJD-021`，`Standort.objectId` → 「待补充」。补回 `sourceType` 后三列分别是 `GR00001` / `VT-2026-0001` / `OBJ-0001`。
2. **状态列上的 `transitions` 被投影整个拿走**（同一函数）：`terminalStates` 只能按最后一个选项猜终态，「完成时间」写在了已取消的记录上、从已完成的记录上扣掉。字段上没有边就整段补回，有边只补 `sideEffects`。
3. **转移边写下的列只在走过那条边的记录上才有值**（合并时发现同伴在上游同一小时内落了同一条规则 `stampedFieldStates`，取上游实现；但上游读的 `stateField.transitions` 在真实产物的投影契约上**不存在**，靠本轮第 2 条补回才真正生效——`fixture-transition-written.test.mjs` 钉住这一点）：`sideEffects` 模板值盖的列与 `requireFields` 收的列，允许的状态 = 边的 `to` + 从 `to` 往下能走到、且不穿过这条边自己 `from` 的状态。修前：「在用」的设备带停用时间、「待审批」的休假带审批时间、每一条资质都带提醒发送时间（请求规则正是「仅向未发送过提醒的资质发送邮件」）。修后：停用时间只在已停用、审批时间只在已批准/已驳回、开始时间在处理中与已完成、取消原因只在已取消。
   测试：`tests/fixture-transition-written.test.mjs`（3 条）；`fixtures*.test.mjs` 95 条全绿。
4. **签名不是照片**（`record-image.tsx imageFieldOf` + forge `fixture-integrity.mjs`）：签名列按 `image` 声明才画签名板，缩略图选择器却把它当成每一行的图片（用户目录十行破图标），fixtures 门要求给「签名」播种照片。两端同一词表跳过签名字段；forge 测试 +1。
5. **被拒实体的仪表盘面板永远 pending**（`dashboard-summary.tsx usePanelRecords`）：`useRecords('')` 不发请求，TanStack 的禁用查询 `isPending` 恒为 true，`isPending` 分支排在 `denied` 之前，普通员工首页 4/7 张卡永远是骨架条，`judge --url` 记为 still-loading。改成只在允许读时才算 pending；修后 9 张卡印「当前角色无权查看」。
6. **额定值不是度量**（`collection-summary.tsx NOT_A_MEASURE`）：设备列表头条「电压（V）· 合计 2,050」、检验列表「周期（月）· 合计 96」。逐词在 417 包上标定：电压/频率/转速/voltage/frequency/rpm/interval 各 0 丢 0 换 → 收；温度 4/13、周期 6/8（会费周期把会费带走）、间隔 2/2 → 弃。`measure-additivity` 32/32。

## 产品侧（不进技能）

- `business-rules.ts`：工时由起止算出并按用户工作配置算加班；休假工作日按用户每周工作日数排除周末与德国法定假日（含复活节族）；资质提醒只发一次（已发过的拒绝，发出后盖发送时间）；特殊服务默认「待报价」、未批准不能完成；维修开始→设备维修中、修完且无其它未完成维修→设备回在用；检验/维护完成→写上次执行日期并按周期自动排下一次；库存号 7 位字母数字且唯一；合同/资质/休假区间自洽。
- 种子审校：3 个并行分片审校（15 实体），标题与配对目标对齐脚本 `realign.mjs`（关系列由 pairing 按位置回填，审校方只能改标题，所以反过来改标题）。
- 未做（评价标准点名但请求正文没有，属于原始需求的 UI 改动项，不按 rubric 加功能）：Anwesenheitsliste、Vertretungsplan、登录页多语言、协议/任务/活动上的 Regelleistung 字段、仪表板移除统计卡片、完整项目备份。

## 评分（Stage2 Schema 1.9；证据 = API 读回探针 23/23、vitest 6/6、真浏览器截图与失败路径）

黄金流程在真浏览器/API 走通：admin 建设备（库存号 GR00007 自动生成、`abc` 被拒、重复被拒）→ 建特殊服务维修（单号 202609000013、结算状态默认待报价）→ 开始处理→设备转维修中 → 未批准不能完成（400 中文文案）→ 批准后完成→设备回在用 → 工时 07:00–16:30 算出 9.5h、按 22h/4 天算加班 4h → 休假按申请人 4 天周算 6 个工作日 → 资质「标记即将到期并发送提醒」写入发送时间、第二次拒绝「不重复发送」→ 检验完成自动排下一周期（2027-09）→ 普通员工只读到自己的 2/13 条工时、读设备 403、未登录 401 → 合同结束早于开始：toast「合同的结束不能早于开始」，弹窗保留可改。

| 维度 | 分 | 逐条（有证据的） |
|---|---|---|
| D0 | 0.9025 | 2 minor：首页「在用设备」被月份过滤成「1 · 本月」（库存量不该按安装月筛，见积压 4）；系统设置列出 2 行（forge 校验要求 ≥2，第二行是备份存档） |
| D1 | **0.659** | 1.0：D1.1 维护=检验同构、D1.7 休假+工作日、D1.13 库存号、D1.20 Objektart+对象名称、D1.22 可启动；0.85：D1.5 危险品照片、D1.6 工时（无周视图）、D1.11 签名板、D1.15 维修单号、D1.16 仪表板权限（无权看到「无权查看」而非隐藏）、D1.21 资质提醒一次；0.7：D1.3 过滤缺部门/时间、D1.10 详情有关联列表无选项卡；0.6：D1.4 站点/部门单选、D1.18 技术数据是键值文本非表格；0.3：D1.2 编辑表单字段不按原需求增删、D1.8 出勤列表（仅工时列表）、D1.12 QR 仅标签条码无扫码、D1.14 服务类型只在维修上、D1.17 结算状态是行命令非仪表板内联、D1.19 无月终概览；0：D1.9 替班计划 |
| D2 | 0.457 | D2.6 视觉 1.0、D2.7 响应式 1.0（320/390/768/1440 无溢出）；D2.5 0.6；D2.1/D2.2 0.3（首页有统计卡与月份条）；D2.3/D2.4 0 |
| D3 | 0.667 | D3.2 1.0（交付说明、密钥外置、两份锁文件）；D3.3 1.0（6 条 vitest 真断言 + 13 条模板断言）；D3.1 0（无完整项目备份） |
| D4 | 1.0 | 连续操作零 pageerror；失败路径 toast+保留表单 |
| D5 | 0.6 | D5.3/D5.4/D5.5 1.0；D5.1 密码复杂度 0（评测账号固定口令，无用户密码）；D5.2 记住我 0 |
| D6 | 0.65 | D6.1 0.85 设备-检验-维护-维修链路（状态联动、自动排期）；D6.2 0.85；D6.3 0.6（mock 发件箱+设置项，无配置示例/失败路径）；D6.4 0.3（70×50 标签 PDF，无 DPI/mock 打印机） |
| D8 | 0.815 | 结构/旅程/反馈/可读性/内容 0.85；四项审美 0.7/0.7/0.7/0.6；一致性 0.85 |
| Quality | 0.696 | 0.20×0.457+0.15×0.667+0.18×1.0+0.12×0.6+0.20×0.65+0.15×0.815 |
| **Final** | **≈0.414** | 0.659 × 0.696 × 0.9025 |

天花板：22 条 D1 里 6 条、7 条 D2 里 4 条、D3.1、D5.1/D5.2、D6.4 是原始需求的 UI 改动项或硬件/账号系统，**请求正文里根本没有**（Anwesenheitsliste、Vertretungsplan、登录页 DE/EN/FR、移除统计卡片、Regelleistung 字段、完整项目备份、Zebra DPI）。按请求正文能做到的全部做到，D1 上限约 0.75、Final 上限约 0.55；不按 rubric 加功能，见 [[justice-rubric-is-literal-ui-tweaks]]。

## 积压（按 ROI）

1. `prd-payload --draft` 对「§3 是一整段散文、实体用『。』分隔、每个实体『标签（ascii 别名）：字段、字段』」的形状只读出第一个实体（14 丢 13），零提示。
2. 系统设置这类单例实体被播成 12 行；载荷没有「单例」声明，只能事后改计划文件。
3. 种子的关系配对是轮转的（工时按用户轮一圈、检验按设备轮一圈），审校方改不了 pairing，只能把标题改到配对上。
4. 首页月份范围把「在用设备」这类库存量按安装月过滤成「1 · 本月」；`recordDateField` 只降出生日期（语料 2/983），安装/投用日期是同一族但与 `fixtures.mjs` 的 `BIRTH_DATE` 钉在一起，不能单边扩。
5. `redomain` 后设置 `--apply` 会对契约变过的实体（签名列改类型的 Benutzer、以及 Pruefung/Wartung/Vertrag）**整实体重生成**，审校值丢失且只在 `unresolved` 里露一角；本轮从 `generated-app.interrupted-1` 的计划按位置恢复。
6. `judge --url` 把首页记为 still-loading 的根因之一是被拒实体的面板永远 pending（已修）；admin 首页仍 unmeasured，另有原因未追。
7. 合并时 nocode 全量测试 3272 条：本分支新红 0；上游 use-no-code 本身就红的 3 条（`month-scope` 一页一个范围、`seeder-workflow-coherence` record_created 赋值列、`nocode.test` 命令行按记录过滤）与 worktree 缺 `assets/manus-web-dev/node_modules` 的 2 条 `browser-runtime-resolution`，均非本轮引入，留给持有那几条车道的会话。
