# Justice loop round 0：评分缺陷归纳

生成时间：2026-09-04。本文先使用已有有效评分；`11`、`14`、`18` 完成后补齐基线。

## 当前基线

- 已有有效评分：17/20。
- 当前平均分：3.257/10（以结果 JSON 的 `score` 原值计算）。
- 高分样本：`06=8.0`、`20=8.0`、`07=6.2`。
- 低分样本：`09=0.35`、`13=0.38`、`16=0.454`、`01=0.511`、`08=0.605`。

## P0：下一轮优先修复

### 1. 工作流动作没有完整执行副作用

证据：`01` 的 transition RPC 跳过 `notify`；`04` 的撤销/审批动作发生唯一键冲突；多个 case 的 `create_record` 漏金额、日期或签署证据字段。

修复方向：

- transition 与 action 走同一套 workflow step executor。
- 支持并验证 `notify`、`create_record` 等所有声明步骤，不能静默丢弃。
- derive 时校验工作流写入目标实体的 required/关键业务字段。
- 对唯一规则与同一生命周期多次证据写入做静态冲突检测。

候选源码：vendored forge 的 repository/workflow 执行模板、`scripts/derive-precheck.mjs`、`scripts/smoke.mjs`。

### 2. 声明了审计/活动日志，但生命周期不追加日志

证据：`03` 的 `Auditprotokoll`、`Aktivitätsprotokoll` 在动作前后均为 6 行；`15` 的签署动作不写 signer/timestamp。

修复方向：识别 actor/action/timestamp/主体外键构成的 log-shaped entity；生命周期动作必须追加记录，或 verify 阻断“声明但无写入方”的日志实体。

### 3. semantic proof 跨语言与结构证明误判

证据：`03` 中文请求与德文字段裸字符串比较导致永久 disqualified；`17` 已实现的 tag/avatar/count 被判缺失；`20` 自动多步 workflow 被 all-or-nothing 判 needs-ai。

候选源码：`scripts/lib/semantic-proof.mjs`、`scripts/lib/requirement-trace.mjs`。

修复方向：

- 优先按 contract key / provenance 匹配，不以本地化 label 的裸子串为主证据。
- request locale 与 app locale 不同时，词面证明降为 report-only。
- 对 rollup/image/workflow 分解为可独立证明的子声明。

### 4. 结构适配器没有统一记录交互契约

证据：`03` Timeline 缺 `data-record-id`；`20` Calendar 缺 marker；`15` 看板卡片不可点击进入详情。

候选源码：`template-fragment/structures/entity-view-adapters.tsx`、Calendar/Timeline/Board 适配器、`scripts/lib/visual-score.mjs`。

修复方向：所有呈现记录的结构统一提供 `data-record-id`、键盘 focus、详情 click/Enter 契约，并增加结构级回归测试。

### 5. 响应式与 fixed 控件重叠

证据：`03` 200% zoom 横向溢出；`15` 320px 溢出且右下角控件重叠；`19` fixed 改密控件遮挡内容。

候选源码：`scripts/render-app.mjs`、共享 shell、浮动控制组件、`scripts/lib/visual-probe.mjs`。

修复方向：共享浮层使用统一 stack/container；去除内容区固定最小宽度；把 320px 与 200% reflow 纳入测试。

### 6. fixtures 与运行时约束不一致

证据：`01` fileUrl fixtures 被运行时 validator 拒绝；`02` 预算/实际全部相等，无法展示负偏差；`20` relation 与 owner_id 身份不一致；工作流生成记录漏金额/日期。

候选源码：`scripts/fixtures.mjs`、`scripts/fixture-relation-coherence.mjs`、运行时 validator。

修复方向：fixtures 复用运行时 validator；owner/relation 从同一 persona 派生；成对 planned/actual 字段至少生成一个不利偏差；rollup/derived 字段不独立种子写入。

## P1：第二批修复

- 文件字段读侧必须提供下载，并对可预览 MIME 提供预览。
- 命令成功和失败统一写入 `role=status`/toast。
- 创建表单 mutation pending 时禁用提交，避免双击重复记录。
- report/aggregate view 与 EntityList 共用 CSV/XLSX/PDF 导出能力。
- PWA manifest 不应生成空 `icons`。
- 关系 combobox 编辑时显示当前选择值。
- `judge --url` 对 chart animation 的 `still-loading` 误判应改用稳定 DOM/超时降级。

## 实施与验证顺序

1. 等本轮最后三个任务停止读取共享 skill，冻结 20/20 round-0 JSON。
2. 先写失败复现测试，再修改 P0 源码。
3. 运行相关单测、`doctor` 和 skill validator。
4. 构建新的 skill zip。
5. 用新 skill 全量重新生成 20 个 App，再全量评分。
6. 保存 round-1 分数、扣分与均值/中位数变化；无提升的修复回溯原因，有提升则继续下一轮。
