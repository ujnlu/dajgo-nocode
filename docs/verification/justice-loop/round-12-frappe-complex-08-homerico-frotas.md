# Round 12 — frappe-complex-08 Homérico Frotas 政府车队管理 SaaS

- 状态：**已完成一轮**（盲测生成 → 浏览器实操评分 → worktree 修复 → 重建 A/B），2026-09-05
- 运行根：初版 `/tmp/jt-frotas`（http://127.0.0.1:4319），重建 `/tmp/jt-frotas2`（worktree `justice-frotas` 技能）
- 协议：盲测（只读题目第 5 分隔块；URL_READY 之后才读评价标准与 inspector）；评分走 Stage2 Schema 1.9（Final = D1 × Quality × D0，六档判据，逐条以浏览器 readback 为证据）
- 选题理由：CRUD + 状态机 + 跨实体不变量的形状，请求块无硬件/外部集成词（0 处），同伴会话未占用

## 生成打点（初版，机器 load 1.9–3.7，有 2 个同伴会话并行）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery / prd-payload --draft | 17:14:02 → 17:14:33 | 命令 2s |
| 载荷作者轮（手写 7 实体 / 4 生命周期 / 4 角色 / 12 视图） | → 17:19:03 | 4.5 min 模型时间；`--draft` 漏了一个实体（见修复 6） |
| derive ×2（第一次被 `NOCODE_EXTERNAL_API_UNSUPPORTED` 挡，`--allow-trpc-only-api` 重跑） | → 17:19:35 | 1s |
| scaffold | 13s | |
| fixtures --apply / verify#1 | 1s / 78s | verify 全绿，semanticProof needs-ai 7 |
| preview → **URL_READY** | **17:23:02（brief 后 9 min）** | |
| 种子审校（7 分片手写）+ `--apply --reviewed` ×2 | → 17:27:40 | 第一次被「已取消状态没有记录」挡回 |
| business-rules.ts（RN01/02/03/07 + 扣库存 + 警报） | 与审校并行 | |
| verify#2 / smoke 9/9 / judge --business 75 / judge --url 100 | 46s / 51s / 12s / 50s | **四门全绿 17:31:22（brief 后 17.3 min）** |
| repair 包 → 手写 6 条 vitest → evidence 绑 5 条 → verify#3 / judge --business#2 | → 17:34:48 | needs-ai 7→2（剩 2 条结构上不可证：授权投影、「响应式 Web」散文） |

命令累计 **4m25s**，其余全是作者轮：载荷 4.5 min、审校+规则 ~5 min、测试 1.5 min。**brief → 四门全绿 17 min，含 AI 修复轮 21 min**，都在 20–30 min 预算内。

## 评分（浏览器实操，全部有 readback）

黄金流程六步全部在真浏览器走通：admin 注册车辆/建用户/入库 → motorista 建请求（自动绑本人）→ frentista 超量确认被拒（toast：「实际加油量 46 L 超过请求量 40 L 的 10%（上限 44 L），需经理批准后才能确认（RN01）」）→ gestor 勾选经理批准 → frentista 确认成功、请求同步已确认、库存 34.2→80.2 出库 → 库存不足确认被拒（RN03，余额 20 L / 出库 58 L）→ 已确认行无编辑/删除入口（RN07）→ 带理由撤销、请求回到待确认、库存回补 → 800 km / 40 L 生成 +100% 偏差警报并推进里程表。

| 维度 | 分 | 扣分项（有证据的） |
|---|---|---|
| D0 | 0.9025 | 2 minor：新建记录编号 `REQ--202609-0001`（双横线，与种子 `REQ-202608-0001` 不同形）；加油确认新建表单出现 确认时间/撤销时间/撤销理由（待确认记录不该有的事实） |
| D1 | 0.943 | D1.13 REST API 0.3（tRPC 单入口，结构缺口，101 份里只有 5 份点名 REST，不做门面）；D1.4 0.85（出库不是独立操作，随确认自动发生） |
| D2 | 0.925 | D2.1 0.85：侧栏把 4 个「详情」视图当顶级目的地（车辆详情/加油请求详情/…），每个角色都看得到 |
| D3 | 0.975 | D3.1 0.85（无独立迁移文件，建表随启动）；D3.4/D3.6 1.0（6 条 vitest 对 RN01–03/07 真断言，3s 全过） |
| D4 | 1.0 | 失败路径有 toast+重试，无 pageerror |
| D5 | 0.95 | D5.2 0.85：非法值（年份 99999、里程 -5、数量 -10）表单即拒，注入串未落库；服务端 min/max 有但未逐项实测 |
| D6 | 0.925 | D6.1 0.85（出库记录=已确认的加油行，没有独立出库流水）；D6.3 0.85（关键车辆列是 是/否 文本，不醒目） |
| D8 | 0.9075 | D8.6 0.6：年份印成 `2,024`、双横线编号；D8.1 0.85 导航冗余 |
| Quality | 0.946 | |
| **Final** | **≈0.806**（严评口径 D1.9/D1.11 各 0.85、D1.4 0.6 时 ≈0.774） | |

## 修复（全部可泛化，零题目专有词；worktree `justice-frotas`，forge 1303/1303、nocode 全量见提交）

1. **自动编号双分隔符**（`autonumber-format.ts` + `fixtures.mjs` 同形）：前缀已以分隔符结尾时不再叠一个。`{prefix:"REQ-", separator:"-"}` 曾把种子与运行时一起写成 `REQ--202609-0001`；只裁一次，`--` 作为前缀仍是 `--`。
2. **年份不加千分位**（`record-fields.tsx` 新 `plainNumberField` + `grouping:false`，三个调用点含 nocode `field-render.tsx`）：语料 417 包里 6 个 number 型年份字段，`年度额度` 一类数量不命中（读标签结尾 / 拉丁整词）。
3. **详情视图不再被塞进导航**（`open-shell.mjs navigationFor`）：派生视图只有 `type` 没有 `archetype`，旧判据 `view.archetype` 读空，4 个 EntityDetail 全部变成每个角色的顶级目的地；改读 `archetype ?? type`。
4. **显式 locale 保住自己的地区**（`generation-locale.mjs`）：载荷写 `zh-CN`、正文提到巴西，旧逻辑合成 `zh-BR`（词表/格式器/翻译表都没有的标签，fixtures 质量检查据此误报）；市场仍决定货币与时区（BRL / Sao_Paulo），只是不再改写作者声明的标签；无地区的 `pt` 仍由市场补成 `pt-BR`。
5. **转移边写的列不再出现在表单上**（`open-shell.mjs` 投影 `stampedByTransition` / `collectedByTransition` → `types.ts` → `entity-form.tsx`）：`sideEffects` 里模板值（`{{ $now }}`、`{{ $user.subjectId }}`）的目标列两种表单都改为「系统写入」说明；`requireFields` 列在新建表单省略（实体自身 required 除外）；字面量侧效不算。
6. **`prd-payload --draft` 漏读带长 ascii 别名的对象**（`prd-prose.mjs`）：`- **RequisicaoAbastecimento（加油请求）**：…` 超过 24 字上限被当成句子丢掉（五个对象丢一个，零提示）；带括号别名的标签上限改为两侧各 40，裸标签仍 24。

7. **详情页左栏 320px 溢出**（`entity-detail-view.tsx`）：lg 以下左栏是隐式 auto 轨道，网格项的自动最小宽度取内容 min-content，`truncate` 的按钮裁的是内部、轨道按外部算；smoke 把一条记录改名成 40 字符 QA 标识后整页横向滚动（judge --url 95→100）。加 `min-w-0`。

考虑过、按数据否掉：REST 门面（101 份请求只有 5 份点名 REST/API 端点，D1 权重 1/15，安全面不小 → 不做，交付说明照旧写明 tRPC 单入口）；库存独立出库流水实体（题目自己的模型是「确认记录影响库存」，加实体是为过条目改产品）。

## 重建 A/B（worktree 技能，同载荷同审校种子同规则文件）

（重建结果在下方补写）

同载荷、同审校种子、同 business-rules.ts 与验收测试，用 worktree 技能从 brief 重建（机器 load ≈10，两个同伴会话并行）：

| 阶段 | 重建 #3 |
|---|---|
| brief / delivery / derive | 1s |
| scaffold | 2–24s（负载相关） |
| fixtures --apply / --review --split / --apply --reviewed | 1s |
| verify | 35s |
| preview → URL | 5s |
| **brief → URL** | **54s** |

浏览器 A/B（同一探针，改前 → 改后）：

| 项 | 改前（/tmp/jt-frotas） | 改后（/tmp/jt-frotas3） |
|---|---|---|
| 侧栏目的地 | 12（含 车辆详情/加油请求详情/加油确认详情/警报详情，每个角色都有） | **8**，只剩载荷声明的 |
| 车辆列表「年份」 | `2,021` | **`2021`**（详情弹窗同） |
| 加油确认新建表单 | 询问 确认时间/撤销时间/撤销理由/加油员 | 确认时间/撤销时间/加油员 标为系统写入；撤销理由不出现（编辑表单仍可填） |
| 司机新建请求编号 | `REQ--202609-0001` | **`REQ-202609-0001`** |
| 契约 locale | `zh-BR` | **`zh-CN`**（currency 仍 BRL） |
| verify / smoke / judge --url | ok / 9 pass / 100 | ok / 9 pass / 95→100（修复 7 之后） |

第 3 条修复走了两步：先改编译器 `ensureRequiredViewNavigation` 跳过「列表旁的详情」，重建时 preflight 以 `REQUIREMENT_CONTRACT_GAP: … references view:veiculo-detail` 拒绝 —— 那道门把「需求点名的视图」等同于「已导航的视图」，删条目就是删键。回退后追到根因：映射器给 `车辆管理` 与 `车辆详情` 打了同分（都只命中实体标签「车辆」），并列按键名字母序，`view:veiculo-detail` 排在 `view:veiculos` 前面，于是每条 §3 实体句都被绑到详情页，编译器再把它们补进导航。改为并列时已导航视图优先，字母序仍是最后一档；点名「详情页」的句子照旧到详情（测试两条）。

## 未修积压（按 ROI）

1. **fixtures 门把 rollup/formula 列报成「column no record fills」**（warn），judge --business 的 `unscored.derivedColumns` 已经会解释，verify 这一侧还没同步。
2. 种子器对同一实体 12 条记录的数值列按 `index×k` 递增（45/90/135…），与关联请求量无关；关系按位置轮转，`Baixa.frentista` 指向司机。这类连贯性只有审校能给，语料级修复要动 `fixtures.mjs` 的分配器。
3. Dashboard 当月无数据时「已确认加油量」显示 `—` 并注「本月没有，全部共 6 条」——正确但第一眼像坏了；可考虑无当月数据时回落到全期。
4. `judge --business` 对「基于角色控制操作权限」类授权句永远 needs-ai（授权收据不入账，见 [[authorization-receipts-never-bank]]），本题 2 条结构不可证 → 75/disqualified，与外部评分无关。
