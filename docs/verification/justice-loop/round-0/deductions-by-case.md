# 20 个 Case 扣分项汇总

> 来源：`temp/justice-run/results/*.json` 的真实评分结果。这里记录的是已观察到的扣分/阻断项，不把“评分器误判”与“产品能力缺失”混为一谈。Round-1 重评分后应新增版本，不覆盖本文件。

## 01 Pioneer 医疗实验室

- 2 分钟 idle PIN relock 有服务端能力，但无客户端锁屏/PIN UI。
- WhatsApp/email 通知 step 未从实际 UI 触发，属于死工作流。
- 缺少独立年度聚合视图。
- Dashboard 供应商应付款 KPI 与明细金额不一致。
- 评分器关于患者照片不渲染的 finding 与现场截图相矛盾，疑似误判。

## 02 Ibitu Budget

- 成本会议视图是扁平列表，缺 YTD 聚合、瀑布图和包/月筛选。
- 偏差视图缺 `% DESVIO` 和状态灯，缺层级/计算视图。
- 预算汇总只有 PDF，没有 Excel 导出。
- 预支调整缺过去/未来日期校验。
- 缺少关闭期间/月锁定控制。
- 新建 Usuario 不会创建可登录账号。
- fixtures 没有负预算/实际/偏差值，负值样式无法验证。
- 葡萄牙语错误信息混入中文。

## 03 MPU OS

- 文件字段可上传但无本体预览/下载。
- 缺 FocusMode、AdaptiveWorkspace。
- 状态变更不追加 Auditprotokoll/Aktivitätsprotokoll。
- 缺预约建议、冲突检测、智能分配。
- 缺失文档检测只是人工字段。
- KI 推荐只是记录，不执行外部能力。
- 全局搜索不是语义搜索；地点数据无地点切换/隔离。
- 命令成功后无 toast/`role=status`。
- 角色账号清单不在 UI/交付文档中。
- 200% 缩放横向溢出。

## 04 ETA Concept CRM

- 已审批报价撤销与审批共用唯一键，导致 HTTP 409。
- workflow 创建客户交易缺 `amount`、`transactionDate`。
- 本地化混入英文/中文。
- 浮层控件重叠。
- semantic repair/业务判断存在重复失败和长等待。

## 05 Inspeção Pro

- 停车费用未自动计算，`amountDue` 需手填。
- 配置价格没有消费到前台服务单。
- 缺主票扫描/条码输入。
- 低余额不触发警报。
- 打印主票只改状态，不生成票据文档。
- 轮班结束不自动同步配置。
- 部分验证/评分重复执行。

## 06 MANERVA

- 财务报表默认当前无数据月份，首屏为空；底层报表公式本身正确。
- 日历窄屏使用固定最小宽度，移动端需要横向滚动。
- 少量页面存在多个同等级 primary CTA。
- semantic-proof ledger 因 contract patch 形状和 contract key 不匹配而误判 disqualified，属于流程/追踪问题。

## 07 Crockpay

- 支付回执缺债权人品牌/联系方式。
- 支付历史日历缺要求的预设筛选。
- 唯一键冲突后创建/编辑对话框不关闭。
- 投资者抵押物没有真实可下载办公文档。
- Logo 只有单一格式，缺多种高分辨率透明格式。
- 负支付金额可写入。
- 跨角色读取 InvestorMaterial 出现控制台错误。
- 窄屏/200% 可能存在固定宽度溢出。

## 08 SanadPlatform ERP

- 缺公开注册和注册时角色选择。
- 责任链退化为单一监督人字段。
- 任务状态动作未完整 live 验证。
- 逾期自动升级没有可声明的定时触发器，现有日志可能只是静态种子。
- 通知中心是列表/轮询，未证明实时推送。
- 农场布局没有卫星图标定/绘制编辑器。
- 产量预测页是普通列表，没有预测图表。
- 多项需求只存在数据模型/按钮，缺运行时证据。

## 09 XITT 旅游预订

- 主要扣分集中在预订流程与页面/字段能力未完整映射。
- 评分中出现多轮 verify/smoke/judge，生成到评分间等待过长。
- 需以结果 JSON 的逐项 deductions 为准做 Round-1 对比。

## 10 Cotacoes ECar

- 跨城市读取隔离缺失，触发 blocker。
- 业务评分因单一确认 blocker 受到较大惩罚。
- 视觉评分阶段存在多轮 verify 重试。

## 11 Niro ERP

- 直接 business judge：typecheck 失败。
- 3 条 request-owned requirement 仍需 semantic repair。
- URL/视觉评分 99/100，仅发现 recipe-detail 200% 缩放横向滚动。
- 该 case 的认证授权语义曾被 `auth:primary` 误判，已在 skill 中修复。

## 12 HydroTomate

- 第一轮出现 API/运行失败后补跑，最终有效分数为 4.2。
- 主要需继续核查 fixtures、关系一致性和业务能力证据。

## 13 ANPR Garage

- 停车费用不自动计算。
- 配置价格未传递到服务单。
- 缺主票扫描/条码输入。
- 低余额警报缺失。
- 打印主票不生成文档。
- 轮班结束不自动同步配置。
- 多次 verify/repair 造成极长耗时。

## 14 MFM 设备管理

- 自动邮件/资质提醒没有可执行 adapter/结果记录。
- 15 条需求缺 runtime receipt，business judge disqualified。
- row-scope 无法证明，种子没有不同 owner 的隔离样本。
- actor-subject 不导出可量化授权求值器，导致 row visibility 无法测量。
- URL/视觉评分 98/100，主要问题在业务证据而非视觉。

## 15 JobbrLink

- 看板卡片是纯 DIV，不能点击进入详情。
- 右下角启动面板与改密控件重叠。
- 缺企业注册。
- 项目计划后不自动生成时间表。
- 签署动作不写 `signerName/signerTitle/signedAt`。
- 签署邮件模板出现空插值。
- 缺反馈入口。
- 缺邀请接受链接/加入流程。
- 320px 横向溢出。

## 16 Digital Platform

- notification test 状态是可编辑字段，没有真正测试动作。
- Manager 侧缺额外工作审批动作。
- C-level 角色不能按需求更新用户角色。
- 文件模块滚动异常。
- LLMConfig 只有 CRUD，没有 runtime consumer。
- Run Backup 只创建 Pending 记录，不完成、不生成下载。
- pipeline 不生成 `CHANGELOG.md`，版本不更新。
- Success/Failed 状态与实际未执行相矛盾。

## 17 RDW WhatsApp

- conversations/messages/auto-reply-flows 都是普通 EntityList，缺 chat thread 和可视化 flow builder。
- 缺真实第三方 WhatsApp adapter；当前只是 whatsappId 字段和种子文本。
- 每个 App 无条件携带无关 reminder scheduler/SMTP boilerplate。
- PWA manifest `icons` 为空。
- 通用 create form 无 submit debounce，可双击产生重复记录。
- relation combobox 编辑时不显示当前值。
- 同一 tag 的关联客户数量在 picker 中未展示。
- semantic matcher 把 tag/avatar/count 等已实现能力判成 needs-ai。

## 18 LicitaIA 招标聚合

- 15 条需求仍需 semantic repair，business judge disqualified。
- 缺管理员客户过滤配置、招标搜索/UF 过滤、PDF 生成、in-app 通知等可执行证据。
- row-scope 无法证明。
- URL/视觉评分 95/100。
- 多个详情页 CTA 层级不足。
- sourceUrl 以原始 URL 文本显示，未渲染为命名链接/文件表现。

## 19 AdvTech SaaS

- 缺真实多渠道消息和客户聊天组件。
- Call Agent 只是 CRUD/转写记录，不是真实外呼/自动触发。
- Harvey AI 无实时 TTS/响应 runtime。
- 订阅/支付只是 CRUD，没有支付网关 checkout。
- 未交付 Android APK。
- 缺 Azure/基础设施监控面板。
- 缺 push/email/SMS 通知系统。
- Leads 种子行 company/email 为空。
- Leads 表头显示原始字段名而非声明 label。
- 改密 fixed 控件与内容重叠。
- 被拒绝 KPI 卡显示空 skeleton 而非拒绝说明。

## 20 LifeHelper Recovery

- 空间浏览页没有日期选择或可用性筛选，日历页未接入浏览流程。
- 3 个空间种子缩略图为空。
- OAuth、真实支付网关属于本轮 no-external-services 范围限制，不应当冒充代码缺陷。
- 少量 row-scope relation 与 `owner_id` 不一致，是 fixtures 作者问题；拒绝型越权 smoke 均通过。
- 某些 payment→reservation、host notification 链路未独立验证。
- URL/视觉评分 99/100；chart readiness 误判已识别为评分器问题。

## 高频共性归纳

1. workflow 必填字段、状态迁移副作用和日志记录。
2. semantic-proof/requirement-trace 的跨语言、auth、rollup、workflow 误判。
3. row-scope 多 owner fixtures 与运行时 allow/deny receipt。
4. Board/Calendar/Timeline/Agenda 的 `data-record-id` 和详情交互。
5. 文件下载/预览、命令 `role=status`、表单防双击。
6. 320px/200% reflow、fixed 控件重叠、图表 readiness。
7. derive 对复杂业务能力、定时触发器、外部 adapter 的结构化表达。
8. 把真实能力缺失与评分器误判分开处理：前者补生成器/运行时，后者修 gate/trace。
