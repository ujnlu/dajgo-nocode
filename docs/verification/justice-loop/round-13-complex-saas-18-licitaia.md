# Round 13k — complex-saas-18 LicitaIA 招标信息聚合与管理系统

- 状态：**已完成一轮**（盲测生成 → 双角色浏览器实操评分 → 一处运行时缺陷修复），2026-09-06；车道 `justice-r15`
- 运行根：`/tmp/r15-licita/app`；输入在 `docs/verification/justice-loop/inputs/complex-saas-18-licitaia/`，`rebuild.sh` 全量重建 48 秒
- 协议：同 round-13；载荷手写（6 实体 / 6 生命周期 / 2 角色 / 8 视图 / 5 查询 / 2 工作流 / 1 份 PDF 文档版式）
- 选题理由：核心流程里有一份「按记录生成 PDF」——正好用 `documents` 声明位实测渲染器自带的 PDF 产出，以及 `record_created` 工作流做应用内通知

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 04:58:40 → 04:59 | pack `tob/saas-dashboard` 17%，走 derive |
| 载荷作者轮 + business-rules（~70 行） | → 05:02 | 3 min；同步规则：无 UF 拒绝、速率常量 1/s、无凭证记「失败 401」而不是假装成功 |
| derive / scaffold / 播种 / 审校 6 分片 | 05:02:34 → 05:04 | 一次通过 |
| verify → preview → **URL_READY** | **05:05:15（brief 后 6m35s）** | verify ok |
| 探针发现通知正文印 `initial-tender-1` → 修 `repository.ts` → 重建 | 05:06 → 05:10 | 见下 |
| smoke / judge --business / judge --url | 68s / 9s / 30s | **ok 5/5** / 75 disqualified（6 needs-ai，结构性）/ **90**（1 major：首页首屏下半空） |

## 评分（自评，浏览器实操，全部有 readback）

黄金流程六步全部走通：**管理员** `role1` 落 `/dashboard`；「过滤规则配置」新建（关键词、州 UF 多选复选框、模态、日期区间、客户）→ 列表 7 条；「同步操作记录」新建：不选 UF 被表单挡下（必填），选 SP → `SYNC-0013`、状态失败、API 状态码 401、错误信息「AlertaLicitacao API 未配置：环境变量 ALERTA_LICITACAO_API_KEY 为空…本次同步未发出任何请求」（诚实的失败态，不是伪造成功）；「用户管理」12 家客户含规则数 / 匹配数 / 报告数 rollup。**客户** `role2`（Construtora Horizonte）落 `/dashboard`，瓦片只算自己的机会；「招标机会」只见匹配自己的行（州 / 关键词 / 模态 / 状态筛选可用）；详情弹窗「下载 PDF」→「准备文档」对话框（版式 / 尺寸 / 备注，字段预览含 ç ã º）→ **真实 PDF 106,497 字节、`%PDF-` 魔数、文件名即招标标题**；「生成报告」表单只问选哪条机会 → `RPT-0013`、文件名 / 页数 / 时间由规则盖章，「应用内通知」多一条「报告 RPT-0013 已生成…招标机会「Pavimentação asfáltica de vias urbanas — Lote 2」的 PDF 报告已生成」；客户开 `/syncs` 只见自己客户的同步；深链管理面板被拒。

| 维度 | 分 | 主要扣分 |
|---|---:|---|
| D0 | 0.95 | 1 minor：重复点「生成报告」会产生重复记录（D4.4 明说不该） |
| D1 | **0.68** | 21 条等权：0 —— 提案 / 异议文档模块两条；0.3 —— 忘记密码流程、真实 API 同步与速率限制（只有记录）、第三方集成模块页 |
| D2 | 0.925 | 筛选即时、配置流程短 |
| D3 | 0.75 | 关键路径测试只有自带的通用断言；启动说明有账号与披露、无健康检查 / 迁移说明 |
| D4 | 0.88 | 重复生成不去重 0.6 |
| D5 | 0.96 | 会话、角色边界、环境变量凭证、非法输入 |
| D6 | 0.64 | 匹配逻辑靠种子（0.3）；PDF 版式是通用收据版式（0.6）；集成就绪度：无凭证明确提示 ✓、无 mock 模式 |
| D8 | ≈0.85 | judge --url 90 |
| Quality | 0.83 | |
| **Final** | **≈0.53** | 剩余在真实 API 同步与两个未建模块 |

## 本轮修的技能缺陷（可泛化）

18. **工作流文本模板把关系列印成行 id**（`repository.ts`）：`{{ $record.tender }}` 在通知正文里展开成 `initial-tender-1`，而同一列在标题里是名字（种子写名字、表单写 id）。`readableWorkflowValue` 只修过「值就是一个 `$record.<关系>`」的纯形状。新增 `displaySource`：非关系目标列与 `notify` 的标题 / 正文按目标行 primaryField 印名字，关系目标列仍拿 id（链接就是 id）。`tests/workflow-template-names-relations.test.mjs` 三条；`created-record-workflows.test.mjs` 的夹具补 mock。

## 载荷层记下的坑

- `documents` 声明一份即可：详情弹窗自动出现「下载 PDF」→「准备文档」两步对话框，PDF 在客户端生成（`record-pdf.ts`），Playwright 的 `download` 事件在第二步才触发；`kind: "receipt"` + `filename.fields` 让文件名跟着记录走。
- 仪表盘瓦片对该角色读不到的实体印「当前角色无权查看」——把 SyncRun 给客户一条 `record.client == user.subjectId` 的读就好，顺带满足「用户只读」。
- `multiSelect` 必填会让 mutation-readiness 警告「浏览器过不了」，QA 抽样会记 unverified；业务上真必填的（UF）放在同步实体上用 options 单选。

## 未修积压

1. 「生成报告」重复创建：同一招标机会已有已生成的报告时应复用或提示（需要一条「唯一性」声明或规则）。
2. 忘记密码流程：账号表角色只有管理员改密码这一条路。
3. 首页首屏下半空（judge 记 major）：Dashboard 在瓦片少时的版式。
4. `judge --business` 在有 capabilityGap 的请求上结构性 disqualified（同 13g–13j）。
