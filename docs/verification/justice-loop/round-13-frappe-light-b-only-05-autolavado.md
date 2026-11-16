# Round 13 — frappe-light-b-only-05 AutolavadoApp（洗车店管理，西语，移动优先）

- 状态：**已完成一轮**（盲测生成 → 冻结 rubric 逐条评分 → worktree 修复 → 同一产物复验），2026-09-05
- 运行根：`/tmp/jt-autolavado/app`，URL `http://127.0.0.1:4327`；评测账号 `eval.role1@example.test`（dueno）/
  `eval.cliente@…` / `eval.lavador@…`，口令 `EvalOnly!2026`；业务口令 `lavador` / `1234`，`dueno` / `ADMIN2026`
- 协议：URL 产生前只读题目的盲版需求（`temp/justice-run/blind/`），之后才读评价标准；评分走 Stage2 Schema 1.9
  （Final = D1 × Quality × D0），逐条以浏览器 / API readback 为证据
- 选题理由：未跑过、同伴会话未占用；B-only 形状（CRUD + 一条状态机 + 三角色），请求里没有硬件/外部系统词

## 生成打点（机器 load 1.5，开跑时无并行会话；后半段同伴会话陆续启动）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief | 19:27:08 → :09 | 1s；pack 命中 12%，走 derive 路径 |
| delivery 决策 + `prd-payload --draft` + 手写载荷 | → 19:34:53 | **7.7 min 全是作者轮**：草稿只给 4 实体 19 列、状态机 0 条、角色 1 个，4 实体 / 1 生命周期 / 3 角色 / 11 视图 / 2 动作 / 5 查询 / 1 报表都是手写 |
| derive ×2 | 1s + 1s | 第一次被 `NOCODE_VISUAL_SYSTEM_UNCOMPILABLE` 挡（字体要写完整字体栈，不能只写 `Inter`）|
| scaffold / fixtures --apply | 19s / 0s | |
| 夹具审校（车辆/套餐/库存/客户全部手写）+ `--apply --reviewed` | → 19:38:55 | 2.7 min |
| business-rules.ts（票据派生值、前车计数、忠诚度印章）+ 工作流算术 | → 19:40:16 | 1.4 min |
| verify #1 | 51s | **红两道**：`navigation-access`、`product-tests`（见修复 1、2） |
| preview → **URL_READY** | **19:44:22（brief 后 17m13s）** | 命令累计 1m17s，其余全是作者轮 |
| smoke / judge --url | 68s / 62s | 9/9 · 83（mean 96） |

**brief → URL 17 分钟**，在 20 分钟目标内；最贵的一段仍是载荷作者轮（7.7 min）—— `prd-payload --draft`
对这份 PRD 读出的骨架只有一半（状态机一条都没读到，尽管 §3 写着「状态（Recibido → Lavando → Listo →
Entregado）」）。这是下一轮最值得压的时间。

## 盲跑首版在真产物上抓到的（都不是这道题独有的）

1. **`navigation-access` 把「同一实体、别的角色的页面」数成丢掉的模块。** 客户读得到 Servicio，走得到
   「我的服务」「我的票据」；洗车工的队列和老板的看板也是 Servicio 的页面。旧门数出「有权却进不去 5/11」
   fail，给的两条修法一条都不对：把客户加进老板的看板是把两个角色的导航混成一份（persona 那次实测），
   收回客户对 Servicio 的 read 是让「我的服务」变空。
2. **生成的 `domain.behaviour.test.ts` 用推边的角色建记录。** 边写了 `allowedRoles: ["lavador"]`，而
   create 归客户 → 红在 `Role is not allowed to create Servicio`，读起来像权限配错了。
3. **夹具改写状态却不补时间戳。** `reconcileFilteredRollups` 把两条 Recibido 改成 Entregado 好让每位客户
   都有算进「累计消费」的行，`entregadoEn` 仍空；`reports[]` 按 `entregadoEn` 分月，`period-report.ts`
   对一条没日期的计入行整张报表 500 → 「月度收入」页在交付产品上一片空白，fixtures 门只报「有一列没人填」。
4. **`update_record` 说不出「加一」。** 「库存支持增减操作」「印章 +1」只能落到 business-rules.ts，
   verify 看不见。
5. **「每个服务生成唯一 ID」永远 needs-ai。** 契约里 `folio` 就是 `sourceType: autonumber`，唯一性是它的
   定义；判据要一个 hook 去重复运行时已经做了的事。
6. **「请求通知权限」被路由进 authorization 家族**（含「权限」二字），那一族要 allow/deny 两侧证据，
   浏览器许可永远给不出 denied 那半。
7. **「Lavador 和 Dueño 需通过 PIN 访问」凑不出读探针**（contractKeys 里没有实体），永远 needs-ai；
   而 `evalSignIn` 对错口令真的答 401。
8. **年度报表只画有数据的月份**：一行的表在 900px 里读成空页（judge `fill` blocker）。
9. **浏览器通知**：请求点名（注册时请求权限、Listo 时通知），渲染器没有这条能力。
10. 基线三条红测试（zh-TW 380/381、RoleSwitcher 缺 ru、`load-failure` 正则钉死了语言键顺序）—— 让
    `build.mjs` 在干净 worktree 里根本组装不出来。

## 留下的修复（`justice-autolavado`，全部带测试）

| # | 改动 | 文件 | 测试 |
|---|---|---|---|
| 1 | 导航门分 `uncovered` / `shadowed`：一个被挡页面的每个（角色读得到的）实体都已有可达页面在画，只是别人的视角，不计入门槛；`business-score` 的 roleLocked 顺着同一行文字读到的也是 uncovered | `scripts/navigation-access.mjs` | `navigation-access.test.mjs`（+2，门槛夹具改成 12 个各自实体的模块） |
| 2 | 探针记录由一个 `create: true` 的角色建（推边的角色能建就用它），边仍由点名的角色推 | `assets/…/compile-database-provider.mjs` | `generated-tests-cover-state-moves.test.mjs`（+2） |
| 3 | `stampTransitionTimestamps`：改写过状态的种子行补上进入该状态的边所盖的 `{{ $now }}` 戳 | `scripts/fixtures.mjs` | `restated-state-gets-its-timestamp.test.mjs` |
| 4 | 工作流取值 `$record.<field> + N` / `- N`（整串、一列、一运算、一字面量），帮助与参考同步 | `assets/…/workflow-values.ts`、`payload-help.mjs`、`derive-payload.md` | `workflow-authority-and-values.test.mjs`（+1） |
| 5 | 「唯一/不重复 + 编号/ID」句 + 契约里真有 autonumber 列 ⇒ proved | `scripts/lib/semantic-proof.mjs` | `semantic-proof.test.mjs`（+1，含反例） |
| 6 | 「通知/请求/相机…权限」不进 authorization 家族 | 同上 | 同上（+1） |
| 7 | 门探针：同一账号对的口令换到票（allowed）、错的 401（denied）；500/网络不通/错口令也放行都不入账 | `scripts/lib/receipt-prober.mjs`、`scripts/smoke.mjs` | `door-probe-receipts.test.mjs`（5 条，含 3 条反验） |
| 8 | 年度报表补齐 12 个月（无数据的月份为 0） | `template-fragment/structures/period-report-view.tsx` | judge --url 复测 |
| 9 | 浏览器通知：创建带状态机的记录时（用户手势内）请求许可、记住该记录、每 20s 读回服务端状态、每次状态移动一条 Notification；三处创建面 + ViewRenderer 挂载 | `record-notifications.ts` 等 5 个文件 | tsc；smoke 复测无 pageerror |
| 10 | 文案覆盖度量法认双引号键；RoleSwitcher 五张表与布尔词表补 ru；`load-failure` 正则不再钉语言键顺序 | `render-app.mjs`、`RoleSwitcher.tsx`、`record-fields.tsx`、`load-failure.test.mjs` | 三个基线红测试转绿 |

### 没修、记在这里的

* `prd-payload --draft` 读不到 §3 括号里的状态机（「状态（A → B → C）」）与 §2 的三角色 —— 载荷作者轮 7.7 min 里最大的一块。
* 授权过的 accent `#00A3E1` 被对比度求解器改成 `#0074a1`：主按钮上的白字要 4.5:1，请求色达不到。品牌色只该在装饰位保留——待定。
* `evalAccess.credentialAdminRoles` 让老板改洗车工 PIN 的后端在（`changeCredentials`），前端没有入口 —— D1.7 只有「改自己口令」那半。
* 「初始状态无示例数据」与评测协议「必须预置 mock 数据」直接冲突，按协议走。

## 按冻结 rubric 逐条自评（Stage2 Schema 1.9；证据 = API readback / smoke / judge --url，未做人工浏览器逐页实操的条目标 Provisional）

`Final = D1 × Quality × D0`，`Quality = 0.20·D2 + 0.15·D3 + 0.18·D4 + 0.12·D5 + 0.20·D6 + 0.15·D8`。D1 18 条等权。

| D1 | 判 | 证据 / 差距 |
|---|---|---|
| 1.1 三步注册→票据 | 0.6 | 单页表单（无分步）；票据页有 folio/车辆/套餐/预计时间/总价/付款状态/状态阶梯/前车数（API：新建后 total 400 · 50 min · ahead 4 · Pendiente (efectivo)） |
| 1.2 队列蓝 Lavando / 绿 Listo 即时更新 | 0.85 | 迁移按钮按边标签画，颜色取状态极性（info / positive）；smoke 迁移 readback 通过 |
| 1.3 看板 Entregado → 印章 + 收入 | 1.0 | API：Listo→Entregado 后 sellos 7→8、lavadosTotales 0→1、gasto 400、报表 950 |
| 1.4 8 印章第 9 次免费并重置 | 0.85 | business-rules：sellos≥8 → esGratis/total 0；Entregado 时重置；未在 UI 走满 9 次（Provisional） |
| 1.5 4+ 印章「频繁客户」徽章 | 0.6 | `esFrecuente` 公式列在客户表/名片上；洗车工队列行上没有该徽章 |
| 1.6 库存 +/- | 1.0 | API：12→13→12；`validation.min 0` 挡负数 |
| 1.7 安全配置改 PIN | 0.3 | 只有「改自己口令」；老板改洗车工 PIN 的后端在，前端无入口 |
| 1.8 通知权限 + Listo 通知 | 0.6 | 本轮新增：创建时请求许可、每 20s 读回、状态移动即 Notification；未在真浏览器验收（Provisional） |
| 1.9 刷新后数据不丢 | 0.85 | 服务端 SQLite 持久化（smoke cross-context 读回）；rubric 写的是 localStorage |
| 1.10 初始为空、无示例数据 | 0.3 | 与评测协议「必须预置 mock 数据」冲突，按协议走 |
| 1.11 唯一 ID SRV-{timestamp}-{uuid} | 0.6 | autonumber `SRV-20260905-0010` 唯一但格式不同 |
| 1.12 前车计数 | 0.85 | 列「Autos delante de ti」= 早于本车的 Recibido/Lavando 数，每次移动重算；无「Tienes X…」整句 |
| 1.13 进度条随状态更新 | 0.85 | 详情页 LifecycleStepper；看板四列 |
| 1.14 付款状态默认 Pendiente (efectivo) | 1.0 | API readback |
| 1.15 四种洗车包目录 | 1.0 | Básico / Completo / Premium / Detallado Profundo，含描述价格时长与图 |
| 1.16 账户页（改名/头像、历史、总次数、积分） | 0.85 | 客户名片：nombre/avatar 可编辑、关联 Servicio 列表、lavadosTotales、puntos |
| 1.17 登录页装饰社交按钮 + PIN | 0.6 | 标识 + 口令门，1234 / ADMIN2026 可登录、错口令 401；无社交按钮 |
| 1.18 可启动、主流程可达 | 1.0 | smoke 9/9 |

D1 ≈ **0.76**。

| 维度 | 判 | 依据 |
|---|---|---|
| D2 体验 | 0.80 | 视觉：授权色板已编译但 accent 被对比度求解成 #0074a1（非 #00A3E1）；44px 触控与响应式由 judge --url 四视口实测（无溢出、contrast belowAA 0）；即时更新 ✓ |
| D3 技术 | 0.85 | 可复现交付（scaffold 一次到位、npm 锁）；产品自带 12 条真断言（product-tests 12/12） |
| D4 可靠 | 0.95 | 三条刷新持久化（smoke cross-context）、错 PIN 401、连续创建 ID 唯一、零 pageerror |
| D5 安全 | 0.90 | PIN 门、角色分权（洗车工只推 Recibido→Listo、老板才能 Entregado；smoke role-tamper 通过）、必填校验、口令哈希、评测账号全部可登录 |
| D6 领域 | 0.75 | 印章 +1 且只影响该客户 ✓；前车只数 Recibido/Lavando ✓；库存不为负 ✓；manifest display standalone ✓；通知两条 Provisional |
| D8 UI | 0.85 | judge --url 94（mean 99）：剩 ingresos 桌面 fill、registrar 手机层级 |

Quality ≈ 0.20·0.80 + 0.15·0.85 + 0.18·0.95 + 0.12·0.90 + 0.20·0.75 + 0.15·0.85 ≈ **0.845**；D0 未发现 blocker（判 1.0，minor 若干 → 0.95）。
**Final ≈ 0.76 × 0.845 × 0.95 ≈ 0.61**（自评）。

同一产物、修复前后四门对照：

| 门 | 修复前（主树技能） | 修复后（worktree 技能） |
|---|---|---|
| verify | **blocked**（navigation-access、product-tests 红） | ok（product-tests 12/12） |
| semanticProof needs-ai | 9 | 5（剩 3 条浏览器通知、视觉风格、「视觉目录选择」映射） |
| smoke | 9/9 | 9/9，门探针入账 allowed/denied |
| judge --business | 25 / disqualified（3 blocker） | **75 / disqualified**（只剩 needs-ai 这一条 blocker） |
| judge --url | 83 / mean 96 | **94 / mean 99** |

剩下的 5 条 needs-ai 里 3 条是浏览器通知：能力已在渲染器里，但判据要一条运行时回执，而 smoke 没有
「授予通知许可 → 创建 → 看到 watch 列表」这一观察——下一轮该加的是那一条探针，不是放宽判据。
「客户与忠诚度」页给洗车工开了只读入口（rubric 1.5 要在洗车工视图看到频繁客户徽章），顺带消掉了
roleLocked 3/6 的 blocker。

天花板在哪：1.7（无前端改他人 PIN）、1.10（协议冲突）、1.11（格式）、1.17（装饰按钮）四条是这道题的字面 UI 口味，
可泛化的只有 1.1 的「分步表单」与 1.5 的「关系记录上的徽章」—— 两条都记进 renderer backlog，不为过条目改渲染器。

### 基线上还红着、本轮没碰的三条测试（`build.mjs` 因此在哪个树里都组装不出来）

* `tests/nocode.test.mjs` #80「every surface that draws a command row filters it…」：要 `entity-list-view.tsx` 里有 `customActions.length > 0`，主树 HEAD 上就没有。
* `tests/row-level-authority.test.mjs` #6：正则钉着 `: permissions.transitions`，模板在 70e07a8d 就改成了 `: granted`。
* `tests/seeder-workflow-coherence.test.mjs` #1：播种时 `qrCodeUrl` 仍是人像照，不是 valueTemplate 的二维码地址。

都不是这道题引出的；记在这里是因为 dist 是 gitignored 的构建产物，主树里的 vendored forge
（`compile-database-provider.mjs` 779 行 vs 源码 971 行）早已落后源码，本轮对 forge 侧的两处改动
（探针创建者角色、工作流算术）要等一次能过的 `build.mjs` 才进主树的 nocode。

## 2026-09-06 补记：上面「没修」的三件，处置结果

| 遗留 | 处置 |
|---|---|
| `build.mjs` 被三条基线红挡住 | 命令行判据认下 RecordCards 逐行过滤的形状；月份范围断言认下「状态查询瓦片不按月」；播种器让 `record_created` 工作流写的 image 列覆盖照片池的图（unsplash/pexels 裁切参数是造数器签名，评审写的地址不动）。三条转绿。 |
| 浏览器通知只有实现、没有观察 | smoke 在每个 mutation 上下文预装 `window.Notification` spy（许可从 default 起、`requestPermission` 后才 granted），创建流程 pass 后在同一页读「请求过许可 / 记录进 watch」，用 API 以边点名的角色推进状态，派发 `nocode:notifications-tick` 让页面立刻轮询，读到 `new Notification` 才 pass；pass 才给通知句 `success-persisted` 回执。理发店实测：watched=true、notified=true（spy 生来 granted 时 asked=false，已修）。 |
| 哨兵值过不了产品规则 | `lib/seed-shapes.mjs` 从 `industry/fixture-plan.json` 逐列读两种严格形状（等长纯数字保留公共前缀；字母前缀+分隔+等宽数字），非主字段的文本列按形状造值。理发店实测：客户 create 由 refused-by-rule 变 pass，5/5 流程全过。 |
