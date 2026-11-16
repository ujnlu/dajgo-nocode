# Round 13j — complex-saas-06 MANERVA 建筑行业项目管理平台

- 状态：**已完成一轮**（盲测生成 → 六角色浏览器实操评分 → 载荷层修正），2026-09-06；车道 `justice-r15`
- 运行根：`/tmp/r15-manerva/app`；输入在 `docs/verification/justice-loop/inputs/complex-saas-06-manerva/`，`rebuild.sh` 全量重建 52 秒
- 协议：同 round-13；载荷手写（13 实体 / 8 生命周期 / 7 角色 / 15 视图 / 5 查询 / 3 工作流），**英文界面**（请求点名 en/fr/ar 为界面语言，derive 拒绝 zh-CN）
- 选题理由：最大的一道 complex-saas（10 步黄金流程），量一下「实体多、规则多」时 20 分钟预算与 derive 门的表现

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 04:33:38 → 04:34 | pack `tob/operations-backoffice` 30%，走 derive |
| 载荷作者轮（中文）+ business-rules（~140 行） | → 04:37 | 3.5 min |
| derive 三次拒绝 → 修正 | 04:37 → 04:41 | ① `version` / `createdAt` 是保留字段名；② 请求点名 en/fr/ar，`locale: zh-CN` 不在其中 → **整份载荷字典化译成英文**（226 条）+ `languages`；③ 英文标签不回声中文请求 → 每实体 `requestTerm` |
| scaffold / 播种 / 审校 13 分片 | → 04:44 | scaffold 14s；Payment 的凭证从 image 改 text 释放照片池（Payment 3 → 12 行） |
| verify → preview → **URL_READY** | **04:44:53（brief 后 11m15s）** | verify 当时 surface-kind 红：请求点名 Timeline |
| 加 `Timeline` 视图（Sprint 甘特）、供应商窄读项目、卡片受众对齐 → 三次重建 | → 04:58 | 每次 52s |
| smoke / judge --business / judge --url | 56s / 10s / 77s | **ok 4/4**（41 条流程抽 4；删 BOQ 被引用规则拒 → skip）/ 75 disqualified（13 needs-ai，结构性）/ **99**（4 minor：6 个主按钮争抢） |

## 评分（自评，六角色浏览器实操，全部有 readback）

黄金流程十步里能走通的：**承包商** `role1` 落 `/dashboard`（进行中项目 6 / 预算合计 / 待审批报价 1 / 未关闭 PO / 未付发票余额）；BOQ 列表 12 条含成本 / 单价 / 合计（formula）与锁定标记；编辑已锁定的 BI-0001 报价数量 → 400「locked by an approved quotation; quoted quantity can only change through a change order (VO)」表单内红字；新建 PO → 编号自动 `PO-0013`、金额 formula、状态 Sent，供应商卡片由工作流生成。**工头** `role2`：交货登记 60 > 待交货 50 → 400「exceeds the remaining quantity 50」；改 20 → `DN-0006`，PO-0013 自动转 Partially delivered、已交 20 / 待交 30。**会计** `role3`：付款 999,999 → 400「exceeds the outstanding balance 87000 (overpayment guard)」；1,000 → INV-0003 已付 30,000 / 余额 86,000 / Partially paid。**项目经理** `role4`：QT-0002「Approve (locks BOQ)」→ 不可逆确认 → 必填审批意见 → Approved、批准日期盖章，BI-0002 锁定；VO-0001 批准 → BI-0001 报价数量 1,850 → 2,128（写回）；通知卡片按角色过滤。**供应商** `role6`（Riyadh Steel Works）：只见自己的两张 PO、可确认；市场只见自己的物品可增删改。**管理员** `role5`：组织 12 行、全部实体。访客：`/market` 5 行只读。「Progress timeline」按 Sprint 起止画甘特条。

| 维度 | 分 | 主要扣分 |
|---|---:|---|
| D0 | 0.95 | 1 minor：1280px 下列表行操作按钮在横向滚动区外（首次点击落空） |
| D1 | **0.60** | 20 条等权：0 —— PL 保存回 OL/SL 差异对比、移动端离线 / QR；0.3 —— 多层级范围 WBS、OL/SL 导入、三级联系人、租户 404、S3 上传管线；0.6 —— 报价唯一批准、时间线依赖 / 滑块、市场以图搜图 |
| D2 | 0.67 | 进度滑块 0.3；卡片快速操作 / 3 步交货 / 报价联动 0.6 |
| D3 | 0.72 | RLS / 审计触发器 / S3 无从谈起；无硬编码密钥 ✓ |
| D4 | 0.78 | 超付冲突 ✓、交货刷新不丢 ✓、付款不可改删 ✓；离线同步 0 |
| D5 | 0.95 | 六账号落点、角色边界（工头开 /invoices 被拒）、非法值被拒 |
| D6 | 0.85 | 锁定后报价数量只能经 VO 改 ✓；未锁定条目仍可手改 |
| D8 | ≈0.85 | judge --url 99 |
| Quality | 0.79 | |
| **Final** | **≈0.45** | 天花板在 WBS 层级、库导入 / 差异、离线、S3 这些渲染器之外的形态 |

## 本轮修的技能缺陷

无渲染器 / 运行时改动。

## 载荷层记下的坑

1. **保留字段名**：`version`、`createdAt`（还有 `id/updatedAt/ownerId/tenantId`）会被系统列覆盖，derive 直接拒绝——起名前避开。
2. **界面语言由请求决定**：请求（中文写的）点名 en/fr/ar 为界面语言时 `locale` 必须是其中之一，标签、选项值、状态词全部要用那门语言写，并给每个实体 `requestTerm`（请求里的中文词）过回声门。一次写中文再字典化翻译（226 条）可行，但直接用英文写更省。
3. **`languages` 声明 ≠ 多语言产物**：derive 的多语言门只看 `app.languages`，而语言切换器读的是 `CONTRACT.translations`（`open-shell.mjs` 仅在载荷带 `translations` 时投影），`payload-help` 没有 `translations` 的说明 —— 门过了、切换器不渲染，正是那道门的注释里描述的失败。积压。
4. **`Timeline` 是可用的视图形态**（`archetype-map` 把 Gantt / 里程碑 / 流程时间线都映到它），surface-kind 门点名 Timeline 时加 `{ type: "Timeline", entity }` 即可，按实体的两个日期列画条。
5. 只有几张照片的池：`image` 字段每个实体都要，Payment 3 行 / Delivery 3 行 / MarketItem 3 行；把请求没要照片的那列（付款凭证）改成 text，Payment 立刻回到 12 行。
6. 行级读授权 `record.audience == "X"` 的每个角色都要至少一张种子卡，否则 row-visibility / judge 的 rowScopeUnproven 报红；卡片数 4 撑不起 5 个受众，删掉一条授权比硬凑更诚实。

## 未修积压

1. `languages` → `translations` 的断层（见坑 3）：要么 derive 的门也要求 `translations`，要么 nocode 提供一条翻译命令把标签 / 选项 / 状态词译到声明的语言。
2. 列表行操作按钮在窄视口落在横向滚动区外（judge 记 6 个主按钮争抢），属渲染器版式。
3. `beforeRemove` 不在 `BusinessRules` 类型上（typecheck warn 指向 `repository.ts:4230`，上游同晚的改动）。
4. `judge --business` 在有 capabilityGap 的请求上结构性 disqualified（同 13g–13i）。
