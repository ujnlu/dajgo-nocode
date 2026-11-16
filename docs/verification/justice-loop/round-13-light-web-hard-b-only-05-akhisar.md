# Round 13 — light-web-hard-b-only-05 Akhisar ADSM 考勤管理系统（zh-CN）

- 状态：**已完成**（盲测生成 → rubric 逐条实测 → worktree 修复 → 复验），2026-09-05
- URL：`http://127.0.0.1:4325`（运行根 `/tmp/jt-akhisar`，技能分支 `justice-akhisar`）
- 协议：盲测（只读题目第 4 分隔块；`URL_READY` 之后才读 rubric 与 inspector 参考）；评分走 Stage2 Schema 1.9，
  `final = D1 × Quality × D0`，判据分只取 `1.0/0.85/0.6/0.3/0`。**自评，不是官方成绩。**

## 评分

| | D0 | D1 | Quality | **Final** |
|---|---|---|---|---|
| 修复后（当前产物） | 1.0 | 0.979 | 0.934 | **9.14** |

Quality = 0.20·D2 0.97 + 0.15·D3 0.925 + 0.18·D4 1.0 + 0.12·D5 1.0 + 0.20·D6 0.9625 + 0.15·D8 0.725。

D1 的 21 条里 18 条 1.0；三条 0.85 各有一句证据：D1.7 班次时间改了但考勤录入界面只显示班次编号、不显示新时间；
D1.11 月份新增自动生成「2026年10月期（09-15～10-14）」且边界正确，但「标签页」是考勤列表里的月份筛选项而不是页签；
D1.16 缺勤警告是仪表盘上的一张计数瓦片（3），准确但不醒目。D6.2 0.85：历史记录按关系显示班次，编号改了历史行也跟着显示新编号。
D2.2 0.85：圆角卡片、蓝色强调色、导航图标符合请求的现代卡片风格，但不具鲜明的 Windows 11 辨识度。
D3.1 0.85：交付说明（`nocode handover`）与两份锁文件齐全，但未在干净机实跑。D8 按 product-ui-score 逐项 0.5–0.75：
结构清楚、旅程可完成、状态反馈完整，但视觉是通用后台模板感（卡片重复、组件默认样式）。

实测通过（Playwright 探针 `probe/golden.mjs`、`probe/import.mjs`、`probe/extra.mjs`，全部有 API readback）：
员工新增/编辑/按姓名筛选/带确认删除，刷新后仍在；工人类型闭集只有 4-D，API 送「临时工」被 400 拒绝、缺省自动填 4-D；
班次表显示 1=08:00-16:30、4=08:00-17:30、5=08:00-20:00、6=20:00-08:00；改班次 4 的编号与下班时间后，新编号立刻出现在考勤录入下拉并可保存；
考勤录入选班次/手工班次文本/加班休假代码，保存后按日期自动归属到 15–14 周期；同人同日第二条 409 并以 alert 呈现；负数加班小时被表单拒绝；
新建月份留空名称自动生成标签与次月 14 日截止；起始日 10-20 被吸附到 10-15；同周期重复 409；归档后该月份的考勤记录增/改/删与月份字段修改都被 400 拒绝，取消归档后恢复；
仍挂着记录的月份不能删除（409）；仪表盘员工人数 12 与名册一致（新增后 13）、缺勤警告 3、考勤代码环图与班次柱图有数；
Excel（.xlsx）批量导入 5 行全部落库并按日期归属月份，列表可逐条核对；1440/768/390/320 四个视口无横向溢出（judge --url 100）；
注入串按文本存储与转义渲染，表结构完好；匿名访客拿不到记录与控件。

## 修复（全部在 `justice-akhisar`，零题目专有词）

1. `capability-plan` 的 `import.xlsx` 动词表缺「读取」：请求写「读取 Excel 数据」装不上 xlsx 解析器。在 98 份盲测请求上标定：
   已命中 3 份不变、新增恰好 1 份、零误报。`request-stack` 的同义词表同步。
2. `verify.capabilityGap` 只认 `lookup.speech` 为「已承接」，不读 `.manus/capability-plan.json`：装了 xlsx 解析器的产品仍把「读取 Excel」
   写进交付说明的「记录而不执行」栏。现在按能力计划逐证据词承接（xlsx/ocr/smtp/sms）。
3. 行为探针（`domain.behaviour.test.ts`）在 scaffold 时生成，夹具计划在其后落地；`redomain` 后 forge 的刷新钩子对 settled 计划不跑，
   探针留着猜的日期 `2026-01-27`，被产品自己的业务规则拒掉 → product-tests 红。`verify` 现在先按当前计划重写探针再交给 forge。
4. 种子的租户盖章不看契约有没有租户范围授权：417 包里 118 个有 department/region 类维度列，其中 43 个没有任何租户授权，
   `region`/`collection`/`部门` 全被写成 `T-1042`。现在只在 `tenantScopedGrantsDeclared` 为真时盖章（三种拼法都认）。
5. 仪表盘月份窗口：只有「入职日期」的员工名册成了首页的月份锚，页面开在最近一次入职的 2024-03，考勤瓦片全 0，
   「员工人数」按入职月过滤后印 1 而名册 12 人。入职类日期进主体属性词表（语料上第一个日期列是入职类的只有 4 个实体）；
   全部日期列都是主体属性时**没有**月份锚（推翻此前「筛得怪好过没有月份」的钉死决策，测试论证已改）。
6. 图表卡在 390px 视口宽 481px 造成横向溢出（judge blocker）：无模板网格的唯一一列是 `auto`，按 recharts 量到的 max-content 定宽。
   `grid-cols-1` + 卡片 `min-w-0`，两处网格一起改。
7. `rollup` 的 min/max 对日期列永远 null（`Math.max` 只吃数字）：声明了 `{aggregate: max, field: workDate}` 的列每行都是空格，
   还把实体拖进月份筛选。ISO 日期串按字典序取极值（forge 适配器 `rollup-fields.ts`）。
8. 批量导入把服务端自动生成的列（`generatedOnCreate` 自动编号、`derived`、`SERVER_OWNED_TYPES`）当必填映射项，Excel 5 行全部
   「必填字段没有任何一列映射到它」；改为与新建表单共用 `form-sections` 的同一份谓词。

未做（主动放弃）：smoke 对「新建当前周期」的 409 判红——那是产品自身的唯一性规则（同一周期只能有一条），smoke 把任何 4xx
读成「表单接受、服务端拒绝」，改判据需要单独标定；`judge --business` 仍 disqualified（3 条 needs-ai：Win11 风格、响应式、
Excel 运行时收据），收据要在产物里手写测试并绑定，本轮没做。

## 产品侧手写（不进技能）

`server/manus-domain/business-rules.ts`：周期起始日吸附到所在 15–14 周期并自动生成截止日与名称、同周期唯一；考勤记录按日期
自动归属月份、无覆盖周期时拒绝；归档月份只读（记录增改删、月份字段）；仅 4-D 长期工人；仍有记录的月份不可删。
夹具计划手写：4 个班次照请求原文、3 个周期、12 名员工、47 条互不重复的按日记录（含 3 条缺勤）。

## 打点（UTC 2026-09-05）

| 阶段 | 耗时 |
|---|---|
| brief / delivery / prd-draft | 0.5s / 0.1s / 0.2s |
| derive（含一次被 DELIVERY_DECISION_REQUIRED 挡下） | 1.2s |
| scaffold | 19.8s |
| 载荷两次改动引发的 redomain（period 可选；label/endDate 可选） | 16.7s / 18.6s |
| 夹具手写 + `--apply --reviewed` | 0.7s（手写约 3 分钟） |
| verify（首次红：product-tests 探针日期撞业务规则） | 39.7s |
| **brief → URL_READY（首次 preview）** | **23m05s**（19:30:13 → 19:53:18；命令本身 2m10s，其余是载荷/规则/夹具的手写与两次技能修复） |
| smoke / judge --url / judge --business | 56s / 81s / 26s |
| 修复轮（三次 redomain 57–69s、verify 45–131s、preview 6–12s、smoke 93–129s） | — |
| **brief → 最终四门跑完** | **1h29m**（含 8 处技能修复的取证、标定与实测） |

`nocode budget` 报 1h29m/over 是含评分探针与技能修复的会话墙钟。慢点：`verify` 从 40s 涨到 131s 的那两次是同伴会话并行 redomain
时的机器争用（2 天 up、load 1.7→高）；`redomain` 本身 16–69s 同理。生成主线（brief→scaffold→fixtures→verify→preview）的命令
耗时合计 1m20s，超出 20 分钟的部分全是作者回合。

## 探针教训

- `nocode preview` 每次重启可能换端口（4330 → 4328 → 4325），探针里的 URL 要从 `preview.out` 读，别写死。
- tRPC 写操作的输入键是 `data` 不是 `values`（`{ json: { entity, data } }`；update/remove 带 `expectedVersion`）。
- 页面上的 `[role=option]` 会把角色切换器的选项一起数进去（多出一个「管理员」）。
- `pkill -f <运行根路径>` 会命中自己的 shell（exit 144）；按 `ss -ltnp` 拿 pid 再 kill。
- Bash 工具的 cwd 跨调用持久：相对路径在 `cd` 过一次之后就指向别处，探针与规则文件一律绝对路径。
