# Round 42 · complex-saas-27 · 123can.de 在线处方管理平台（重跑）

**原分 5.40 / 10（Round 21，D1 ≈ 0.685，Quality ≈ 0.79）→ 新分 8.63 / 10（D1 = 0.956，Quality = 0.903，D0 = 1.0）。**

运行根 `/home/ubuntu/lhs/dajago/justice-apps/123can-r2`，分支 `rerun-123can`，
worktree `/home/ubuntu/lhs/dajago/wt-123canr2`。载荷从零重写（9 实体 / 3 角色 / 19 视图 /
6 工作流 / 4 PDF 版式 / 3 条可执行 validation / 1 个 approval gate）。
盲测：`app/URL_READY` 写下之前只读了题目文件的第 4 块。

`smoke` 10/10；`judge --url` 4 视口 90（均分 99，无 disqualifying，200% 缩放全绿，
4310 条文本 0 条低于 AA）；`verify` 全绿。逐条 API 实证在 `evidence-all.txt`
（每条规则一次成功 + 一次被拒），`inputs/evidence*.sh` 可重放。

---

## 一、这次捡回来的是什么，上一轮为什么判错

| 条目 | R21 | R42 | 上一轮的判词错在哪 |
|---|---|---|---|
| D1.2 Webhook 支付状态 | 0.3 | **1.0** | 判词是「无 HTTP 端点与 token，真天花板」。天花板是**契约**给不出 HTTP 端点，不是**产物**给不出——产物是一个 Express 应用。手写 `server/manus-domain/payment-webhook.ts` + `server/_core/index.ts` 两行注册即可。实测：错 token 401、对 token 200 accepted（RZ-2026-0101 → bestaetigt + 自动派医 zugewiesen）、重放 200 duplicate、未知单号 404、production 无 env 时 503；容器里同样实测通过。 |
| D1.7 三份 PDF | 0.6 | **1.0** | 判词是「只做了处方版式」。`documents[]` 是**数组**，同一实体可声明多份版式，渲染器把它们画成「Vorlage」下拉框（`record-document-actions.tsx` 的 `<select id="document-layout">`）。写了 4 份：Rezept / Arztbrief / Medikationsplan（含 `groups` 子表）/ Apothekenetikett（`kind:"label"`, 70×50mm, barcode）。浏览器逐个下载：10996 / 10001 / 10485 / 13434 字节，全部 `%PDF-` 开头，179–394 ms。 |
| D1.12 首选药房检查与通知 | 0.6 | **1.0** | 判词是「不存在时只拒绝不通知医生」。「通知」这一半有三个写法：workflow 的 `notify` 步骤、`integrations` 的 mock 适配器、以及**把通知本身建成实体**。本轮用了第三种（`Notification` 实体 + `/benachrichtigungen` 页面），业务规则在拒绝的同一笔事务里写一条指名医生的记录。实测：RZ-2026-0104 → 400 + 一条「Bevorzugte Apotheke fehlt」发给 arzt。 |
| D1.15 标准化部署 | **0.0** | **1.0** | 不是天花板，是**漏做**：Dockerfile / docker-compose.yml 是交付物，不是契约键。写了两阶段 Dockerfile（运行态无编译器、uid 1000、healthcheck）与 compose（app + backup worker、命名卷、no-new-privileges、cap_drop ALL、read_only、CPU/内存上限、日志轮转）。**真跑过**：`docker compose up -d` 后 app healthy、`/` 200、webhook 通、`touch /app/x` 被 read_only 挡下、`id` = uid 1000。 |
| D1.16 带日期备份 | **0.0** | **1.0** | 同上。`scripts/backup.sh` 产出 `backup-2026-09-06.sqlite` + SHA-256，30 天保留，恢复步骤写进 HANDOVER §2。 |
| D1.13 病历不完整 | 0.6 | 0.85 | 判词是「无 PDF 附件比对」。`file` 字段 + `requiredWhen: len(fehlendeAngaben) > 0` + business-rules 的两段拒绝，是能表达的。实测：标「完整」而有缺项 → 400 并逐字念出缺什么。仍扣 0.15：`fixtures --apply` 从不播种 `file` 列，附件本身在演示数据上看不见。 |
| D1.9 支付页副标题 + 日期列 | 0.6 | 0.85 | 判词是「视图级副标题载荷不支持」——**这一半是对的**，我重新核对了三处：`render-app.mjs` 的操作台 header 只读 `view.title`；payload 顶层的 `subtitle` 是侧栏第二行不是页级；`support.notice` 是全站横幅。真正错的是没找替代出口：把要求的原文放进页面标题（「Zahlungen · offene Zahlungen -Vorkasse」），日期时间列 `Eingegangen am` 同时做了筛选列。 |
| D1.1 / D1.5 / D1.8 / D1.14 | 0.85×4 | **1.0**×4 | 上一轮的扣分理由都是「没验到」而不是「做不到」：仪表盘口径（本轮每个 metric 带 `query` + 口径 label，另加月度报表页）、无空闲医生分支（本轮把所有医生容量压到当前负载再打 webhook，实测落 WARTEND 且不回退 zahlung-offen）、文档数滞后（rollup 读时算，不可能陈旧）、文档表未按患者收窄（`PrescriptionDocument.patient` 关系 + subject 绑定，12 → 4 行）。 |

## 二、仍未得分的条目及原因

- **D1.3 支付确认邮件 0.85** — 出站走 mock 适配器（`MAIL_PATIENT_URL` 未设时），不是真 SMTP。这是环境，不是实现：设了变量就是真发。
- **D1.6 处方与药房选择 0.85** — 三个分支都实现且实测，但「高亮显示」落在订单上的语义状态芯片，不是药房选择器里被高亮的那一行。渲染器的关系选择器不接受按行着色。
- **D1.9 0.85** — 见上，渲染器没有 view 级副标题槽位。
- **D1.10「关闭」按钮 0.85** — 弹窗都是 Schließen，删除确认框仍是 Abbrechen。那里 Abbrechen 语义正确，但需求原文没有全部兑现。
- **D1.13 0.85** — `file` 列不播种。
- **D6.4 支付集成就绪度 0.6** — 有适配层、有 env 凭证、有 mock、未配置时明确 503；缺可运行的 webhook 契约测试与出站的超时/重试策略。
- **D8 工艺/辨识度 0.5** — 渲染器默认水准，没有为这道题做视觉设计（也不该为一道题做）。
- **judge 剩下的两条 whitespace** — `/meine-akte` 与 `/mein-profil` 对患者各只有一行，首屏下半空着。加宽列（各 6 列）后数字没变：一行卡片就是一行卡片。

## 三、本轮修的通用缺陷

### 已修：记录卡的命令组把整页推横（`template-fragment/structures/record-cards.tsx`）

`PrescriptionDocument` 声明了一台两条边的状态机加 create/update/delete，于是 files 面上每张卡画五个命令
「Ansehen · Signatur übernehmen · Signatur ablehnen · Bearbeiten · Löschen」。那一组的 className 是
`ms-auto flex shrink-0 items-center`：既不能在自己内部折行（无 `flex-wrap`），也不能被卡片压窄（`shrink-0`）。

两个窗口带各有各的成因：`sm` 以下卡片行是 `flex-wrap`，命令组已经能整组换行，缺的是**组内**折行；
`sm` 及以上是 `sm:flex-nowrap`，组必须和记录名共用一行，而 `shrink-0` 把它钉在 max-content 上。
只加 `max-w-full` 救不了第二种——上界算的是父级宽度，而父级此刻自己就已经被撑破。

改为 `ms-auto flex min-w-0 max-w-full flex-wrap items-center justify-end`。

**A/B（同一 URL、同一份数据、同一条 judge 命令）**

| | judge score | mean | disqualifying | overflow findings | zoom200 |
|---|---|---|---|---|---|
| 修改前 | 83 | 98 | `dokumentenablage / mobile`：693px 内容装进 390px | 3 | fail |
| 修改后 | 90 | 98 | 无 | 1 | fail（另一条，见下）|

浏览器直接量宽度，五个视口：

| 视口 | 修改前 scrollWidth | 修改后 |
|---|---|---|
| 320 | 320 | 320 |
| 390 | **693** | 390 |
| 720 | **747** | 720 |
| 1024 | 1024 | 1024（组从 664 → 479，换成两行）|
| 1440 | 1440 | 1440（组仍 664，仍与标题同一行——宽处没有任何变化）|

**测试**：`no-code/dajgo-nocode/tests/record-card-actions-wrap.test.mjs`，三条。
在旧的类名串上跑：1 通过 2 失败；在新的上：3 通过。判据读的是规则本身（这一组允不允许折、允不允许被压），
不钉像素也不钉某个产品的按钮文案；宽度算术只用来证明「五个命令的墨宽下界本来就越过 390 与 720 两条线」。

命中面：任何在卡片/画廊/附件面上带四个以上记录命令的实体，与产品无关。

### 已修：`documents[].roles` 声明得出来、编译得进去、运行时没人读

同批次另一道题的会话提醒「documents 每条都要写 roles，否则取件路由只按实体读权限判」。
按这句话去查，发现了比它更糟的一层：**这个键根本没有读者**。

`derive-precheck` 的 `NOCODE_DOCUMENT_ROLES_UNSAID` 在我这一轮的 derive 里报过两次，
我在噪声里漏看了；它的 `fix` 是「在每条 documents 上写 roles」，`doNot` 是「不要靠收紧实体
的读权限来代替它」。但 `router.ts` 里只有 `report` 过程有那道门（`This report is restricted`），
`document` 过程从头到尾只问了记录自己的读权限；`DocumentSpec` 类型里也没有 `roles`。
`domain-plan.mjs` 把 `documents` 整值透传，所以键一路进到 plan 里然后停在那儿。

**A/B（同一 URL、同一个患者账号、同一条取件调用）**

| 臂 | arztbrief-pdf 的 roles | 患者取自己订单的医生信 |
|---|---|---|
| A | 不写 | 200，七行 |
| B | `["admin","arzt"]`，旧运行时 | **200，七行** ← 键没有读者 |
| B2 | 同上 + 本次修复 | **403 This document is restricted** |
| 对照 | 另外三份不写 roles 的版式，同一角色 | 全部仍 200 —— 缺席即开放，零改变 |

修在适配器源码两处加一个共用判据：`document-model.ts` 的 `DocumentSpec` 补 `roles?`，
`router.ts` 的取件过程与发给客户端的版式清单**两端都接**（只挡取件会让选择框里留一个按下去
必 403 的版式；只筛清单挡不住直接发 layoutId 的调用）。缺席或空表即开放，
所以对不声明该键的契约是零改变——417 个出厂包扫过，`documents[]` 一条都没有。

**测试**：`no-code/dajgo-nocode/tests/document-roles-enforced.test.mjs`，三条
（四种形状各答一次 / 两端都接 / 类型里有这个键）。未修的适配器上 3 条全红。

本产品顺带把四份版式的取件权限说清楚了，实测矩阵：

| 版式 | 管理员 | 医生 | 患者 |
|---|---|---|---|
| Rezept (PDF) | 200 | 200 | 200 |
| Arztbrief (PDF) | 200 | 200 | **403** |
| Medikationsplan (PDF) | 200 | 200 | 200 |
| Apothekenetikett | 200 | 200 | **403** |

### 已报未修：模板宣称的 Node 下限比它自己的代码低

`package.json` 写 `engines: >=22.13`，`server/manus-domain/database.ts` 的错误消息也写
「Local SQLite requires Node.js 22.13 or newer」。但 `repository.ts` 的 `inTransaction()` 读
`domainDatabase.isTransaction` 来避免嵌套 `BEGIN IMMEDIATE`，而 `DatabaseSync` 的这个属性
**22.13 还没有**：那里读到 `undefined`，于是每一次内层写入都会再开一次事务。

在 `node:22.13-alpine` 上实测：支付 webhook 答
`{"status":"refused","message":"cannot start a transaction within a transaction"}`，
而同一份代码在开发机（Node 24）上一路通过。命中面是**每一个** business-rules 的副作用、
每一个 workflow 步骤、每一个 aggregate create——只要部署到 22.13。

本次交付把 Dockerfile 钉到 `node:24-alpine` 并把 `engines` 抬到 `>=24.0`。
适配器自己的下限没动：`database.ts` 每次 scaffold 都从 provider 复制回来，改它属于渲染器改动，
需要独立的 A/B 与测试，本轮不做。**建议下一位会话把 `assets/manus-web-dev/ProviderAdapters/local-sqlite`
的 engines 与错误消息一起抬到 24。**

## 四、真跑容器才抓到的三条（静态门一条都看不见）

1. **`vite` 是打包后服务端的运行期依赖。** `server/_core/vite.ts` 在模块层被 `index.ts` 引入
   （`serveStatic` 和 `setupVite` 在同一个文件里），所以 production 分支也会加载它。
   `npm prune --omit=dev` 之后容器起不来：`ERR_MODULE_NOT_FOUND: Cannot find package 'vite'`，
   重启循环。Dockerfile 现在在 prune 之后按 package.json 里的同一个版本单独装回 `vite`。
2. **备份服务的 `/data` 不能挂 `:ro`。** WAL 模式的库读一次也要动 `-wal`/`-shm`，
   `sqlite3 .backup` 于是答 `Error: cannot open "/backups/…"`。改成可写挂载。
3. **上面那条 Node 下限。**
4. **`cap_drop: ALL` 让 root 失去 CAP_DAC_OVERRIDE。** 备份 worker 以 uid 0 运行，在
   uid 1000 拥有的 `drwxrwxr-x` 备份目录上仍然 `touch: Permission denied`。正解不是把
   capability 还回去，是让服务用对的用户跑（`user: "1000:1000"`）。
5. **换成非 root 之后 `apk add sqlite` 也跑不了**（`Unable to lock database`）。改用
   `node:24-alpine` 做 worker：备份脚本本来就有 `VACUUM INTO` 这条路，于是启动时既不需要网
   也不需要包源。实测产出 `backup-2026-09-06.sqlite` 188416 字节、九个实体、校验和相符。

另外，备份脚本的第一版用 `cp` 兜底，实测复制出 4096 字节、零条记录——数据全在 `app.sqlite-wal` 里。
现在的顺序是 `sqlite3 .backup` → node:sqlite `VACUUM INTO` → 最后才是连 `-wal`/`-shm` 一起的三文件拷贝，
并且核对过备份里确实有 74 条、九个实体。

## 五、角色隔离：subject 绑定不覆盖主体实体自己

`roles[].subject` 只把**带有指向主体实体关系**的实体上的 `read`/`update`/`delete` 从 `true` 改写成
`record.<relation> == user.subjectId`。`Patient` 自己不带指向 `Patient` 的关系，所以它**不被改写**：
患者角色可以改任何一位患者的联系方式（受 `updateFields` 限制的那四个字段）。
实测第一轮 §8c 返回 200 修改了 Elif Demir 的电话。

修法是在授权上直接写行范围表达式：`"read": "record.id == user.subjectId"`、`"update": 同上`。
第二轮同一条探针返回 403。**凡是主体实体自己也要按人收窄的产品都会中这一条。**

## 六、计时

| 阶段 | 用时 |
|---|---|
| brief → delivery → 载荷编写 → derive | 约 20 分钟（含读键表与两次 derive 预检修正） |
| scaffold + fixtures（review / plan / apply） | 约 2 分钟 |
| verify（4 次，含两次修正后重跑） | 25 + 25 + 20 + 20 秒 |
| **URL_READY** | 第一次 T0+27 分钟 |
| smoke | 64 秒，10/10 |
| judge --url ×4 | 每次约 115 秒 |
| redomain ×2 + 重播种 + 重验 | 每轮约 4 分钟 |
| docker build + up + 三次修正 | 约 25 分钟 |

## 七、这次的载荷里值得抄的键

- `documents[]` 四份版式（三张 A4 + 一张 70×50 标签带 barcode），渲染器自己画成下拉框。
- `metrics[].query` 指向 `queries[]`，每个口径都有 label——没有它，仪表盘的数字是全表合计印在子集标题下。
- `transitions[].condition`（`zugewiesen → rezept-erstellt` 要求 `zahlungsstatus == bestaetigt`）
  与 `allowedRoles` / `requireFields`：三个键合起来就是「谁、在什么前提下、带着什么」。
- `rules.validation.effect` 三种形状都用上了：`refuse`（两列比较）、`unique`（webhook 幂等）、
  `total`（子表求和不超父行）。全部实测 400/409。
- `rules.approval` + workflow 的 `approval_gate`。注意 `access: "*"` 的角色被 `approval-policy.ts`
  **有意豁免**（语料标定：严格执行会在 349 个动作上拒掉本该放行的超级管理员），所以这道门的拒绝
  要用受限角色去证。
- `roles[].updateFields` 做字段级收窄，一次成功一次被拒都很好取证。
- `reports[]` + `systemResource: "report"` 的视图：月度表回答了「按月过滤」这类需求，
  比在仪表盘上解释口径干净。
