# nocode skill 的能力分层：编译什么，交给 AI 什么

> 本文取代 `round-1/score-todo.md` 与 `round-1/action-plan.md` 的**定位**（那两份是缺陷
> 修复排序，仍然有效，但它们回答的是「怎么把现有形态修对」）。本文回答的是
> 「**现有形态本身就不对，skill 该长成什么样**」。

## 一、诊断：所有 PRD 都被投影成 CRUD

现有可生成的形态，来自 `scripts/archetype-map.mjs` 与 `template-fragment/structures/`：

```
List  Detail  Form  Board  Calendar  Chart  Dashboard
Gallery  Map  Timeline  Attachments  Inbox  TOC-landing
period-report  catalog  trash
```

**16 个形态，全部是「一个记录集合的不同呈现」。没有一个是「流程」。**
再叠加一条已知事实：`derive` 每个实体只给一个 `EntityList`（`derived-domains-are-all-list`）。

于是管线实际是：

```
PRD ──→ domain(实体/字段) ──→ 每实体一个 List ──→ 渲染
```

**一个 8 步预订流程和一个后台台账，经过这条管线会得到同一种东西。**
case 09（XITT）`D1 = 0.172`：search→results→room→flight→extras→customer→payment→confirmation
整条不存在，只剩一张扁平的 `BookingOrder` CRUD 表单。这不是少了几个字段，
是**核心产品没有被生成**。

失分公式是乘法（`final = D1 × Quality × D0`），D1 是被乘的那一项。
把 CRUD 的细节修到完美，D1 的天花板仍然是「这不是我要的产品」。

**所以 skill 缺的不是修复，是一层能力编译器。**

## 二、标定：哪些能力值得编译

不凭直觉列能力清单（`calibrate-scanners-against-the-corpus`）。
扫 20 份 PRD 的**盲测段**（生成阶段真正看得到的需求原文，不含评价标准）：

| 能力轴 | 命中 | 现状 | 归属 |
|---|---:|---|---|
| C　多语言 | **9/20** | `translations=[]`，locale 单值 | **编译** |
| B　定价/计费计算 | **8/20** | 金额是手填字段 | **编译** |
| D　定时/自动触发 | **7/20** | 无可声明的定时器 | **编译** |
| F　前台/自助门户 | 4/20 | 只有后台，无匿名路由 | **编译** |
| G　REST 对外接口 | 4/20 | tRPC 单入口，返回 SPA HTML | **编译** |
| A　多步流程/漏斗 | 4/20 | 降级成单张表单 | **编译** |
| E　对话/消息线程 | 3/20 | 普通 EntityList | **编译** |
| H　外部支付网关 | 3/20 | provider 是枚举字符串 | **编译（adapter 壳）** |
| J　地图绘制 | 2/20 | 只有点位 Map | AI / 明确不做 |
| I　可视化编排器 | **1/20** | 无 | **明确不做** |

> 标定过程本身抓到一个假阳性：初版正则里 `builder` 命中 **20/20**，
> 因为它出现在**样板句**里而不是需求里（盲测段实测 0 命中）。
> 一个词进错表就毁掉整类判断 —— `surface-kind-read-the-request` 的同一个坑。
> 「可视化流程编辑器」的真实需求量是 **1 题**，不是 20 题。**不要建它。**

**判据：跨 PRD 复现 ≥ 3 题且形态可参数化 → 编译进 skill；否则走 AI 或明确不做。**

## 三、切分原则：runtime 编译，contract 走 AI

这是你那句「能搞得定的走编译层」的可操作形式。对每个能力，问同一个问题：

> 换一份 PRD，这部分要不要重写？**不要 → 编译。要 → AI。**

| 能力 | **编译进 skill（确定性，一次投入，全部 PRD 复用）** | **AI 输出（受约束的 contract，每 PRD 一次）** |
|---|---|---|
| A 多步流程 | 步骤机、上一步/下一步、每步可达为独立 surface、分步校验、进度指示、端到端 smoke | `{steps:[...], fieldsPerStep:{...}, entryEntity}` |
| B 定价计算 | 公式求值器、依赖图、读时计算、单位/币种、审计留痕、**禁止手填被计算字段** | 这个领域的**公式**（停车计费、预算差异、套餐折扣） |
| C 多语言 | locale 检测、translation scaffold、**完整性 gate（声明 N 语言而 `translations=[]` 直接失败）** | 业务术语的翻译文本 |
| D 定时触发 | cron 声明、outbox、重试/退避、执行留痕、`$now` 语义 | 触发条件与目标动作 |
| F 前台门户 | 匿名路由、公开读投影、访客会话、与后台共用契约 | 哪些实体/字段对外公开 |
| G REST | route generator、JSON content-type、认证、错误码、**「返回 SPA HTML 即失败」的测试** | 接口 → 实体/动作的映射 |
| E 对话线程 | 气泡线程 archetype、按会话分组、输入区、时间轴 | 无（纯形态，AI 不参与） |
| H 支付/外部集成 | adapter 接口、credential **加密存储**、mock 模式开关、缺凭据时的降级提示 | provider 配置与字段映射 |

**永远不交给 AI 的**（这些是地基，AI 临时拼一次下一份 PRD 还要再付一次）：
支付安全、credential 存储、REST/auth 基础设施、状态机语义、wizard runtime、
验收是否通过的判断。

## 四、还要一条「不支持」的出口

现在的失败模式是**静默降级成 CRUD**：要一个预订漏斗，给一张表单，然后所有静态门全绿。
评分器看到的是一个不是它要的产品，我们自己看到的是 98.5 分。

```
PRD ─→ capability detection
        ├─ renderer-native      CRUD / Dashboard / Kanban ……（已有）
        ├─ compiled capability  Wizard / Pricing / Schedule / i18n / REST / Portal / Chat / Adapter
        ├─ AI contract patch    业务规则、领域公式、步骤序列、术语翻译
        └─ unsupported          明确阻断或在交付说明里暴露，**不降级成 CRUD**
```

第四条和前三条一样重要。**一个诚实的「这条没做」比一张假装是它的表单得分高**，
也比让下一轮继续在错误的形态上做微调便宜。这与 `gate-satisfied-by-degrading-the-product`
是同一条纪律的两个方向。

## 五、时间账

这些是**编译期能力，触发才装**（`capabilityPlan` 已有这套机制：识别 OCR/PDF/XLSX/SMTP
并按需装依赖、生成运行模块）。新增能力挂在同一个开关上：

- 不触发的 PRD：**0 秒**。按上面的分布，`I 可视化编排器` 19/20 的题不会触发。
- 触发的 PRD：编译期几秒，不是模型回合。
- 2026-09-09 起 `document.pdf` 那一条**不再现装**：`pdf-lib` / `@pdf-lib/fontkit` 随模板出厂
  （`templates/web-db-user/package.json` + 两份锁文件），`capability-plan.mjs` 的
  `TEMPLATE_SHIPPED_PACKAGES` 让它的回执落在 `install: "not-required"`、`installMs: 0`。
  起因是一次实测：NightPOS（声明 `documents` 的 POS 小票）现场 `pnpm add` 记下
  `installMs: 53127`，占 scaffold 全程 1m04s 的八成，而 derive 路径上凡请求提到
  小票/单据/标签/打印就会走到这里。**发出源文件的那一侧没有变**——能力关掉时
  `record-pdf.ts` / `record-pdfa.ts` 照旧被换成抛错的桩，非文档产品的前端包一字节没多。
  其余三条（OCR 51 MiB 且语言包按 locale 选、XLSX 说明符是 CDN tarball URL、SMTP 1/16 命中）
  仍然是触发才装。
- AI 只出一份受约束的 capability contract，**一次**，不是多轮对话。

而拆掉 `judge-business → repair` 循环每次运行退还 15–25 分钟（`repair` 685s/次，
`judge-business` 72 次调用 72 次退出 1）。**用退还的时间付 AI 那一次，总时长仍下降。**

## 六、建设顺序

按 `命中题数 × 该能力在失分里的权重` 排，同时让每一步都能独立验收：

1. **C 多语言（9/20）** —— 最省力的一条。四层已有三层
   （`product-language-is-total` 记的 locale/标签/chrome/种子），
   缺的是**多 locale 并存 + 完整性 gate**。case 09 的 `translations=[]` 应当直接失败而不是通过。
2. **B 定价计算（8/20）** —— `rollup` / `formula` / `derived` 的求值器已在
   （`rollup-fields-shipped`），缺的是**跨实体的定价规则**和「被计算的字段不许手填」。
   case 05/13 的「停车费用需手填」、case 09 的「套餐价格手填」都在这条上。
3. **A 多步流程（4/20）** —— 单题失分最大（case 09 的 D1 几乎全在这）。
   投入最大，但 wizard runtime 一次建成后覆盖预订/投保/开户/结算/报名一整类。
4. **D 定时触发（7/20）** —— 已有 outbox/retry/backoff，缺**可声明的定时器**。
   case 08 的「逾期自动升级」现在只有静态种子日志。
5. **G REST（4/20）** —— 现在返回 SPA HTML 200，`per-module-rest-api-unreachable` 记过
   这是评审 15 分上限里的 2 分。route generator + 「返回 HTML 即失败」的测试。
6. **F 前台门户（4/20）**、**E 对话线程（3/20）**、**H adapter 壳（3/20）**。
7. **J 地图绘制（2/20）走 AI，I 可视化编排器（1/20）明确不做。**

## 七、这份和另外两份的关系

- 本文 = **形态**（skill 该长成什么样）。决定 D1 的天花板。
- `round-1/action-plan.md` = **缺陷**（现有形态里哪里坏了）。决定 D0 和 Quality。
- 两者不互斥：T0 的三条编译中断、T1 的 runner、T2 的判据失明**仍然要先收** ——
  否则新能力建好了也看不见效果，`judge --url` 会继续给 98.5。

**但如果只能选一条路走：D1 是被乘的那一项，形态比细节值钱。**

---

## 附：C 多语言 —— 第一条已落地（2026-09-04）

**编译层（本次做的）**：`scripts/lib/request-languages.mjs` + `derive` 门
`NOCODE_LANGUAGES_UNDECLARED`。

问题是现有的 `interface-copy` 门只问「**声明的那一门**语言，渲染器的 `pick()` 补齐了没有」，
它从不问「请求**要了几门**」。于是多语言需求被静默降级成单语言，而每一道门都是绿的。

标定（仓库自己的 20 份 PRD **盲测段**，即生成阶段真正读得到的那一段）：**命中 8/20**。

一个反直觉的观测决定了判据的形状：命中的 8 题里有 3 题（`09`/`14`/`20`）**一个语言名都没出现**。
`09` 的盲测段只写「多语言界面」——那句「德/英/荷/法/乌/俄」在评价标准段里，
生成阶段看不到。所以「至少列出一个语言名」这种判据会漏掉最该拦的那一题。
**「要不要多语言」能确定性判出来，「要哪几门」才是 AI 该补的。** 这就是分层的边界本身。

初版判据还有一个「并列出现 ≥2 个语言名」的分支，在 20 份 PRD 上与只用语境词
**逐题同解**（都是同样 8 题），丢失 0、改判 0，却会把「字段名用英文，界面中文」
判成多语言需求 —— 贡献为零的加宽只剩风险，已删（`vocabulary-widening-calibration`）。

**契约新增**：`app.languages`（BCP-47 数组）。`app.locale` 保持原义 —— 默认显示哪一门。
**逃生开关**：`--allow-single-language`，和 `--allow-field-loss` 同形状 ——
把省略记成一个**决定**而不是一次疏忽。CLI **两端都登记了**（转发白名单 + 参数解析），
R16 Lane B 漏的就是转发那一半（`exemption-written-one-end-only`）。

**这一步买到的是「不支持」的出口，不是多语言本身**：产品要 6 门语言而只能给 1 门时，
现在会在 `derive` 显式阻断，而不是交付一个静默降级的单语言产品然后全绿。

**还没做的（下一批）**：多 locale 运行时、语言切换器接线、`translations` 完整性 gate。
门先立住，运行时才有验收依据。
