# Round 13n — complex-saas-11 Niro ERP 制造执行（土耳其语界面 + 英语切换）

- 状态：**已完成一轮**（盲测生成 → 六角色浏览器实操评分 → 载荷 / 规则层四处修正），2026-09-06；车道 `justice-r15`
- 运行根：`/tmp/r15-niro/app`；输入在 `docs/verification/justice-loop/inputs/complex-saas-11-niro/`，`rebuild.sh` 全量重建 34–37 秒
- 协议：同 round-13；**土耳其语界面**（请求 §5/§8 点名 i18n 土耳其语 + 英语），`locale: tr-TR` + `languages: [tr-TR, en-US]` + 全量 `translations`；载荷手写（11 实体 / 5 生命周期 / 7 角色，worker 与 operator 共用 Employee 表 / 14 视图 / 2 工作流），business-rules ≈150 行
- 选题理由：压力题（跨模块状态链 + 守恒 + 角色边界 + 逆向流程）；重点看「释放拒绝 + 自动子工单合并」「残料自动入库」「操作前有效 Lot」三条跨实体规则

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 05:58:12 → 05:58:13 | 走 derive；locale 由请求原文判定为 tr-TR |
| 载荷作者轮（土耳其文 + 英译表）+ business-rules | → 06:05 | ≈7 min（11 实体，含 translations 全表） |
| derive / scaffold / 播种 / 审校 11 分片 | → 06:08 | 第一次审校被拒：Product 加 `sku` 主字段后供给 12→6，positional 分片计数不符（同 13m 第 3 条） |
| verify → preview → **URL_READY** | **06:11（brief 后 ≈13 min）** | typecheck 红：模板新增 `beforeRemove` 钩子，手写规则的 `BusinessRules` 类型缺它；fixtures 红：`code` 与 `sku` 5/6 行同值 |
| 四处修正 + 三次重建（每次 34–37s） | → 06:20 | 见下 |
| smoke / judge --business / judge --url / handover | 73s / 3s / 61s / 0s | **smoke ok**（10 条：pass 9、skip 1；ran 10，73s）/ 75 disqualified（4 needs-ai，结构性）/ **100**（四视口零 finding） |

## 评分（自评，六角色浏览器实操 probe1–5，全部有 readback）

页面土耳其字符（ç ğ ı ö ş ü）全线正确，右上语言切换 → 英语。**计划员**（role5）：新建订单 PNL-400 / SN-261000 → 409「Uyarı: «PNL-400» ürünü için «SN-261000» seri numarası SO-0001 siparişinde zaten kullanılmış」，换 SN-269999 → SO-0013 落表；新建工单 999 件，创建即写物料可用性「25 / 999 (eksik)」；「Serbest bırak (malzeme kontrolü)」→ 400「Malzeme yetersiz … Eksik 974 adet için alt iş emri açıldı」，刷新后 **WO-0016（974 件，parentWoNo=WO-0015，Taslak）** 落表、主单 materialsAvailable 变「25 / 999 (eksik 974 — alt iş emri açıldı)」；再点一次拒绝，子单数量保持 974（合并不叠加）；WO-0002（4 件，库存 25）释放 → Serbest「25 / 4 (yeterli)」。产品：同产品重复变体 IP65 → 409「«PNL-400» ürünü için «IP65» varyant kodu zaten var」，GVD-400/IP65 跨产品可建。配方：勾 fantom 不选输出产品可建，不勾则 400「Fantom olmayan reçete için çıktı ürünü zorunludur」。**会计**（role1）：SO-0003 Teslim edildi →「Kapat」→ Kapatıldı 且 closedOn 盖 06.09.2026；计划员再改数量 → 400「Teslim edilen / kapatılan sipariş değiştirilemez (quantity, workOrderCount)」。**工人**（role2，Can Doğan）：只见指派给自己的工单（WO-0001/0013/0015），新建操作记录 08:15–09:40 / 7 良 1 废，绑 WO-0001、Lazer kesim 1、LOT-0001 → 200 落表（时间到分钟）。**操作员**（role3）：只见自己两张工单。**主管**（role4）：NR-0001「Kesimi kaydet」→ Kesiliyor → Kesildi，残料 **LOT-0013（1500×750×2，6 件，receiptNo ARTIK-…，sourceReport NR-0001，Uygun）** 自动入库；切割队列 4 行（Serbest/Kesimde）。**查看者**（role6）：看板 32 卡、首页状态瓦片带「Aç」下钻链接、操作日历。ERRS []。

| 维度 | 分 | 主要扣分 |
|---|---:|---|
| D0 | 0.95 | minor：拒改文案把 rollup 列 workOrderCount 一起列出；工人建操作记录须手填标签（规则能自动填但主字段前端必填） |
| D1 | **0.72** | 27 条等权：0 —— 时段筛选（日/周/月/年）、一键清空测试数据、右键复制库存卡；0.3 —— 发货单跳仪表板、建变体前查库存、历史趋势图、配方树形 UI；0.6 —— 切割队列按状态非按 IsCutting 路由、同尺寸残料合并 |
| D2 | 0.85 | judge --url 100（四视口） |
| D3 | 0.76 | 单机 SQLite（0.6）；BOM 深度靠 RecipeItem 扁平 + parentWoNo（0.6）；交付说明 / 真断言 ✓ |
| D4 | 0.93 | 拒绝路径全部有土耳其语原因 |
| D5 | 0.96 | 六账号落点 /dashboard；角色边界（工人 / 操作员只见自己、会计才有 Kapat）✓ |
| D6 | 0.68 | 计划 vs 实际（板材 / 零件 / 残料）字段齐但无偏差分析；Lot 只回指报告，无成品→原料链 |
| D8 | 0.85 | |
| Quality | 0.775 | |
| **Final** | **≈0.53** | 剩余在时段筛选 / 趋势图（首页无时间模型，同 13k–13m）、数据清空、树形 BOM 三处 |

## 本轮修的技能缺陷

无渲染器 / 运行时改动。13k 的 `displaySource`、13l 的 `probeDateStep`、13j 的 `requiredWhen` 在这题上直接受益（工作流通知印名字、date 列探针通过）。

## 载荷 / 规则层记下的坑

1. **钩子跑在 `BEGIN IMMEDIATE` 里，拒绝会回滚同事务内的副作用**：`beforeTransition` 里先 insert 子工单再 throw，子工单跟着回滚，第一版探针「child WO: undefined」就是它。「拒绝释放 + 自动开子单」这种业务要求副作用活过拒绝，只能把写入排到事务之后（`setTimeout(work, 0)`，同步驱动无并发）；写进记忆 `refusal-side-effects-roll-back`。
2. 模板新增了 `beforeRemove` 钩子：手写 business-rules 的 `BusinessRules` 类型是逐字复制的，模板加一个钩子，所有手写规则文件 typecheck 全红（TS2339 在 repository.ts）。类型应从模板 re-export 而不是复制 —— 未修，报给同伴。
3. 加主字段 `sku` 改变供给（12→6），positional 审校脚本按 `records.length` 截取（同 13m）；`sku` 不能等于 `code`（fixtures 门「一值两列」），必须 `code/variant` 形状。
4. 子单合并语义：重复拒绝时子单数量 = 当前缺口，不是累加；第一版累加成 1948 是错的。
5. 通用查询 `where` 只有状态可写，「按 IsCutting 工作中心路由」需要跨实体条件（WorkOrder → Recipe → WorkCenter.isCutting），契约表达不了。

## 未修积压

1. 首页无时间模型（日/周/月/年、趋势）—— 同 13k–13m，Dashboard 全量汇总。
2. 一键清空测试数据：需要一个 systemResource / 命令；未做。
3. 右键复制记录：渲染器无 duplicate 动作。
4. `judge --business` 在有 capabilityGap 的请求上结构性 disqualified（同 13g–13m）。
