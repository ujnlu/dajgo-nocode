# Round 17 · light-web-hard-b-plus-c-02 SMGA 洪水观测互动地图

盲测协议：URL 生成前只读 PRD 块（分隔线 4–5 之间），rubric 在 URL_READY 之后用 `awk '/^={5,}/{n++} n>=5'` 切出。
工作区：`/home/ubuntu/lhs/dajago/wt-justice-lr01`（分支 justice-lr01），产物根 `/tmp/jt-smga/app`，预览 `http://127.0.0.1:4342`。

## 1. 计时（brief→URL_READY）

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief + delivery + prd-payload --draft | 1s | 22:36:15 |
| 手写 payload（3 实体/9 视图/2 动作） | ~5 min | 含两轮 derive 拒绝：查询 id 非 kebab、charts 放错视图、状态缺 category、`REQUIREMENT_INTERACTION_GAP` 要 actions |
| derive + scaffold + fixtures --apply | 17s | |
| 审校脚本回填（市镇/区域多边形/观测坐标） + redomain + --replan + --reviewed | 16s | |
| verify | 27s | |
| preview → URL_READY | 4s | **22:45:50，brief→URL 9m35s** |

后续每轮修正（redomain 16s + verify 27s + preview 4s ≈ 50s）共 6 轮；judge --url 四视口 45–65s；smoke 50s；judge --business 13s。

## 2. 盲测结果（URL 生成后，按 rubric + 探针实测）

第一版探针（22:47）：**登录页有、账号没有**（手写 payload 把草稿里的 evalAccess 账号丢了）；修正后（22:59）：
地图 **0 个地理要素**、四个下拉全空 —— `queries[].where` 写成了对象 `{status:'published'}`，编译通过、verify 全绿、页面恒空；两条 rollup 的 `where` 同形。

修到可评分的版本（23:10 之后）逐条：

| rubric | 实测 | 自评 |
|---|---|---|
| D1.1 SMGA 边界 | 观测地图上叠加 6 个 Zone 多边形（联合体范围+分区+风险区），桌面/移动均可见；多边形为手绘近似 | 0.85 |
| D1.2 标记渲染 | 5→7 个点，点击打开 RecordDetailDialog（同一组件在列表页验证过，画布点击未单独探） | 0.85 |
| D1.3 姓名/匿名 | 钩子入库前替换：匿名→「匿名」，未署名→「未署名」；详情「观测人 匿名」 | 1.0 |
| D1.4 聚合 | `clusterThreshold: 4`，「点已聚合」；本轮补了聚合计数标签层（需底图 glyphs） | 0.85 |
| D1.5 提交表单 | 14 个控件含附件/照片/匿名 | 1.0 |
| D1.6 提交入库 | 「已新增/已提交」，列表 5→6 | 1.0 |
| D1.7 刷新后标记出现 | 6→7 个地理要素（投稿默认已发布） | 1.0 |
| D1.8 下拉更新 | 新区域「QA 新河段」、年份 2024 进入下拉 | 1.0 |
| D1.9 管理侧导入含附件/观测者 | 「批量导入」CSV：市镇按名解析、照片 https、附件 https（`validation.remoteOrigins:['*']`），回执「成功写入 1 条」 | 1.0 |
| D1.10/11 导入标记与筛选 | 7 个要素、年份 1952 进入下拉 | 1.0 |
| D1.12/13 从「Observatoire des crues」子页面提取 | 无抓取；只能把子页面导出的 CSV 用市镇/区域列表的批量导入进来 | 0.3 |
| D1.14 Saint-Béat-Lez 唯一 | 市镇为关系列，下拉按显示名去重（种子存名字、表单存 id 曾各出现一次） | 1.0 |
| D1.15–18 四个下拉筛选 | 市镇→1、+年份 1875→0（空态）、河流→4、区域→1 | 1.0 |
| D1.19 区域三源合并 | 预定义区域名随种子进入 + 访客新区域；无提取源 | 0.6 |
| D1.20 附件可访问 | 照片 img、PDF 链接（data URL 与 https 两种）；视频同 file 通道未探 | 0.85 |
| D1.21 可启动 | HANDOVER.md + 两个评测账号 | 1.0 |

D1 ≈ 18.75/21 = **0.89**。

D2 ≈ 0.90（下拉+空态 1.0、表单 0.85、边界清晰度 0.85、聚合交互 0.85、视觉 0.85、响应式 1.0）；
D3 ≈ 0.79（数据模型 1.0、提取容错 0.3、交付复现 0.85、真断言测试 1.0：两份 vitest 验收 8 条 + 生成的 domain.behaviour）；
D4 ≈ 0.93（持久 1.0、错误反馈 0.85：空表单列 4 个必填、年份 3000/纬度 95「格式不正确」、`.php` 附件「文件头或文本格式无法识别」）；
D5 ≈ 0.94（校验 1.0、附件安全 1.0、无泄露 0.85、注入 0.85、账号落点 1.0：两账号均落 /dashboard）；
D6 ≈ 0.65（闭环 1.0、子页面整合 0.3）；D8 自评 0.85。
Quality ≈ 0.835；D0 = 1.0（未发现 blocker/major）。**Final ≈ 0.89 × 0.835 ≈ 0.74**。

天花板：D1.12/13/19、D3.2、D6.2 五条都要求从外部网站子页面抓取区域/市镇/日期，离线不可做；这五条封顶约 0.12。

内部判据：smoke 5/5 pass；`judge --business` 75/disqualified → **100/good**（needsAi 15→0）；`judge --url` 四视口 97 →（加底图后）65，根因是 judge 自己的竞态（见 3.7），修 settle 后见「4. 最终数字」。

## 3. 本轮泛化修复（全部进技能源码，非本题特判）

1. **Map 视图 `filterFields`**（renderer）：声明式多下拉筛选，选项来自地图上记录的取值，关系列按显示名去重并按显示名匹配（种子存 primaryField、表单存 id，同一市镇曾出现两次且各筛半边）。`map-features.ts` 的 `filterMapRecords` 加 `values`/`labelOf`。
2. **Map 视图 `overlay`**（renderer + open-shell 投影 + types + payload-help）：第二实体的多边形/线画在同一张地图上，按其自身授权读取，点不画。
3. **`geometry-summary.ts`**：文本列里的 GeoJSON 在详情/表格上读成「纬度 43.11°, 经度 0.72°」/「多边形 · 3 个顶点」，13 种语言；地图仍读原列。
4. **derive 预检 `NOCODE_WHERE_CLAUSE_UNREADABLE`**（block）：`queries[].where` 非表达式字符串、`rollup.where` 缺 `field` 或判据 → 拒绝并给出两种正确拼法；`references/derive-payload.md` 补段。
5. **file 字段 `validation.remoteOrigins`**（adapter upload-values.ts）：声明后接受 https 地址（`['*']` 任意 https 源），历史附件按地址导入不再整列为空；无声明照旧只收字节。
6. **semantic-proof**：(a) 评测协议自述（「仅用于评测交付」「不属于用户新增业务诉求」「基于 EVAL-WEB-nnn」）与「包含：…由 Builder 自主设计」判为「没有提要求」；`应` 排除「响应式」「应用」，`需` 排除「需求」；(b) 媒体/长文本列不被要求成为筛选器。三处都曾让 judge --business 永久 disqualified。
7. **visual-judge `settle`**：先等 `[data-view-id]` 再退回 `main`。地图视图拉 maplibre 分块时 `main` 已在，judge 量到的是外壳（11% 墨迹、最大字 16px）；同一视图下一视口（分块已缓存）100 分。
8. **payload-help**：Map 视图（geometryField/valueTemplate 造点/聚合/overlay/styleUrl/filterFields）与 `remoteOrigins` 两段原本无文档。
9. 聚合计数标签层（有 glyphs 的底图上显示每簇数量）。

测试：nocode +6 文件（map-view 3 例、where-clause 3 例、protocol-prose 2 例、geometry-summary 3 例、semantic-proof-filter-fields +1、superseded 等既有全绿）；forge server-upload-validation +1 例并改写 1 条被钉住的「file 不收地址」断言。

## 4. 最终数字（23:50，最后一次 redomain 之后）

| 指标 | 值 |
|---|---|
| brief→URL_READY | 9m35s（含 ~5 min 手写 payload） |
| smoke --url | 5/5 pass，10 checks |
| judge --business | **100 / good**（proved 57 / needsAi 0；起点 65 / disqualified，needsAi 16） |
| judge --url 四视口 | **97 / mean 99**，无 weak view；剩 6 条 minor「移动端只有 2 个字号」 |
| 探针 | 访客四下拉筛选、投稿即上图、匿名替换、admin CSV 导入（照片 https + 附件 https）、`.php` 拒绝、PDF/PNG 上传与详情链接、GeoJSON 可读摘要、聚合计数标签（底图字体栈）、零 console error |
| rubric 自评 | D1 0.89 × Quality 0.835 × D0 1.0 ≈ **0.74**（天花板受 5 条子页面抓取项限制，见 §2） |

## 5. 预存红（主工作区 ded935f8 同样红，非本轮引入）

nocode：`fix-points-to-doc-section`（同伴的 NOCODE_CHARTS_NOT_DRAWN fix 未指节）、`scratch-hygiene`（chart-requested-undeclared 用 mkdtemp）、`nocode.test` every-surface、`seeder-workflow-coherence`、playwright-core/loadChromium ×2（worktree 环境）；forge：`due-reminders` dedupeKey、`状态词表覆盖`。

## 6. 记忆

新增 `handwritten-payload-drops-eval-accounts`；`where` 两种拼法已进预检与文档，不另记。

## 7. 未做 / 积压

- 子页面抓取（D1.12/13/19、D3.2、D6.2）：需要外网 HTML 解析，超出离线交付。
- 画布标记点击未单独探针（组件与列表详情同一）。
- 表单文件上传无进度条（D2.4 0.85）。
