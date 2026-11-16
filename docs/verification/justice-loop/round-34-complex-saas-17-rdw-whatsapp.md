# Round 34 · complex-saas-17 · RDW WhatsApp 客服系统（pt-BR）— 7.2 / 10

盲跑 PRD（`temp/justice-run/blind/complex-saas-17__RDW_WhatsApp-.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；评分标准在 URL 出来之后才读。
运行根 `/home/ubuntu/lhs/jt-runs/rdw17`，产物在 `runs/j34-rdw-whatsapp/`。

## 产品形状

8 个实体（Contact/Tag/ContactTag/Conversation/Message/Broadcast/BroadcastDelivery/AutoReplyFlow）、13 个视图（打开/关闭/全部三个对话页、消息页、联系人、标签、联表、广播 + 排期日历 + 发送记录、自动回复流程、图表）、`layout: bottom-tabs`、pt-BR、两个角色（agent 默认）。
`business-rules.ts`：消息去重（同会话同 WhatsApp ID，或同方向/类型/内容同一分钟）；正文第一个 URL 抽成可点击的 `link` 列；会话的最后消息时间/未读数由规则维护，关闭会话全部标已读；自动化：会话首条来信触发欢迎流程，菜单流程激活时首次无效输入触发「预编程回复」（每会话一次），联系人 WhatsApp 号变更后自动回复暂停；广播：按标签算接收人数，「立即发送」逐人生成发送记录和会话消息，排期必须是未来时间，已发送不可编辑。6 条 vitest；语义证明 43/43 全由 smoke 回执 + 结构键证出，`judge --business` 100。

## 阶段计时（`runs/j34-rdw-whatsapp/timing.txt`）

| 阶段 | 用时 | 说明 |
|---|---|---|
| brief → derive → scaffold → fixtures --apply / --review --split（8 实体） | 31s | |
| redomain（去掉 Message 的 image 列避免图片门）+ 全量重建 + 审校 + verify | 被挡一次：Message 供给从 5 变 6 | 审校脚本按位置更新，行数必须一致 |
| 首次四门（verify/smoke 11/11/judge 100/business 100） | +10 分钟 | |
| 第二轮（客服可管标签、可编辑广播；联系人列表加头像列）全链 + 探针 | 2m04s + 1m10s | |
| T0 → 打分完成 | 15 分钟 | |

## 评分（rubric `product-ui-score 1.2.0`，14 条 D1 等权）

D0 = 1.0。D1 = 12.15/14 = 0.868：1.0 ×9（建/删标签、移除客户标签、标签计数、头像、编辑广播、消息去重、375px 无溢出、黄金流程、编辑广播）；0.85 ×3（广播按标签选接收人并显示数量、链接列、移动端消息输入）；0.6（按标签筛选客户走联表页）；0（左滑手势）。
D2 0.75（无左滑）· D3 0.925 · D4 0.7875（无真实 WhatsApp 连接）· D5 0.95 · D6 0.725（自动回复也显示在消息列表；无真实同步）· D8 0.95 → Quality 0.832。
**Final = 0.868 × 0.832 = 0.72 → 7.2/10。** 天花板：左滑手势、真实 WhatsApp 连接与同步、聊天式输入条、拖拽流程编辑器都不是列表型渲染器能给的。

## 技能侧

没有代码改动。观察到一处 UX 小毛病待查：广播「Enviar agora」成功（200，行变 Enviada）但同时弹出「Operação cancelada · Tentar de novo」的 toast（确认弹窗与结果 toast 的时序）。
