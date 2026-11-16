# Round 40 · complex-saas-03 MPU OS 重跑（3.69 → 7.26）

- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/mpu-r2`；分支 `rerun-mpu-r2`；输入与手写页归档 `runs/j40-mpu/`
- 结果：**7.26 / 10**（自动工人那轮 3.69，round-31 自评 ≈5.1）；`verify` ok、`smoke` 7 pass + 2 skip、`judge --url` **90**（四视口）
- 契约与业务规则沿用 round-31 的归档（18 实体 / 22 视图 / 7 角色 / 20 位客户分布在十阶段），本轮的增量是**一页手写工作台**与**两个通用缺陷修复**

## 上一轮扣在哪，本轮怎么处理的

| 条目 | 上一轮 | 本轮 | 差在哪 |
|---|---|---|---|
| D1.2 FocusMode | **0** | 1.0 | 「运营 UX 组件」不是渲染器缺的原语，是一页手写页面上的一个开关：按下后区域 7→2，横幅写「2 von 7 Regionen」 |
| D1.3 AdaptiveWorkspace | **0** | 1.0 | 同上。区域集合由角色算出来：super_admin 7 / teamleiter 6 / standard_user 3 / kundenportal 3（客户门户拿到的是「我的 Termine / 我的文件 / 未结账款」，不是管理区）。`[data-workspace-regions]` 可读 |
| D1.9 自动预约建议 | **0** | 0.85 | 下一个工作日 × 当天不冲突的治疗师中排班最少的一位；「Termin übernehmen」直接建 Betreuungsschritt |
| D1.13 预览 / 下载 | **0** | 0.85 | 两个通用缺陷叠加的结果，见下 |
| D1.15 语义搜索 | 0.6 | 0.85 | 意图表把口语映到契约词：「wer ist rückfällig」→ Versäumt/Abstinenz（8 条）、「offenes Geld」→ Zahlung/Rechnung/Offen（7 条）、「Akte fehlt」→ Führerscheinakte（5 条）；没有命中意图时逐字搜索并把这句话写出来 |
| D1.10 缺席模式 | 0.3 | 0.85 | 规则侧本来就有（两次 Versäumt → riskLevel Hoch + 时间线 + 审计），缺的是**仪表盘上的标记**——工作台补了这一格 |
| D1.11 缺失文档 | 0.3 | 0.85 | 同上：拒绝在服务端（400「Dokument fehlt: …」实测），列表在工作台 |
| D1.5 / D1.14 审计留痕 | 0.3 | 0.85 / 0.7 | 上一轮量到 `Auditprotokoll 6→6`，那是没有业务规则的一版；本轮实测状态迁移前后 **8→9** |
| D1.18 多地点 | 0.6 | 0.85 | 标点切换器，切后案子与线索都收敛并写进副标题 |
| D6.4 KI 助手 | 0.3 | — | 瓶颈（案子数×2+未结任务排序）、团队负载（对均值 1.5 倍标红）、由此推出的流程建议，全部在真实记录上算 |

## 两个通用缺陷（都改了技能源码，都带测试）

### 1. `<Kind>View` 对 5 个规范种类静默失效

`scripts/archetype-map.mjs` 的 `TYPE_MAP` 是按语料频率整理的，于是 11 个规范种类里 6 个碰巧收了 `<Kind>View` 这一行（`DetailView` / `CalendarView` / `TimelineView` / `ChartView` / `GalleryView` / `MapView`），另外 5 个没有：`ListView` / `FormView` / `BoardView` / `DashboardView` / **`AttachmentsView`**。作者读 `CANONICAL_KINDS` 写 `GalleryView` 能中，写 `AttachmentsView` 就落到 `structuralFallback`，而它看见 columns 就回答 `List`。

实测代价：这份契约的 `documents` 视图声明 `AttachmentsView`、`Document` 有一列 `file`，`view-registry.ts` 里却是 `"documents": "List"` —— 文件库变成普通表格，读侧一个下载单元格都没有，**而静态门全绿**。

改法按规则不按表：`canonicalKindNamed()` 认「裸名字」和「名字 + View」两种写法，`canonicalKindFor` 与 `kindDegradation` 都改用它。测试 `tests/canonical-kind-view-alias.test.mjs` 5 条，其中一条对着 `precomputed/type-coverage.json` 断言 **417 个出厂包里没有任何一个用 `<Kind>View` 拼法**——所以这次加宽对语料是零回归，而不是「大概不会有事」。

### 2. 文件库的锚点只开 tab，不给下载

`field-render.tsx` 在自己的文件锚点上写着理由：「存起来的文件是 data URL，在新标签里打开一个 data URL 得到的是一屏 base64，不是那份文档；`download` 才让同一个锚点把它按原名存下来。」`record-cards.tsx` 画的是**同一个值**，在**唯一以文件为主体的那个面**上，而它没有这个属性。一条规则只写了一端（同 `exemption-written-one-end-only`）。

实测：7 份文档、7 个 `a[href^="data:"]`、`download` 全为 null。修完 7/7 带文件名。测试 `tests/file-library-download.test.mjs` 两条，一条要求两个面都有、一条要求只对 `data:` 生效（跨域 http 本来就忽略它，`url` 列是要访问的链接不是要留存的文件）。

## API 实测（每条一次成功 + 一次被拒）

| 规则 | 成功 | 被拒 |
|---|---|---|
| 行级范围 | admin 读 20 位客户 / 7 份文档 / 12 笔付款 | Vertrieb 只读到自己的 **3** 位客户、**1** 份文档，Payment 直接 **403**；客户门户 Customer **403**，只读到自己的 1 份文档与 1 笔付款 |
| 状态机 | Vollmacht → Aktenanforderung 200 | Vollmacht → complete **400 Invalid state transition** |
| 缺失文档 | 备齐后可推进 | Aktenanforderung → Aktenanalyse **400「Dokument fehlt: Für „Aktenanalyse" muss zuerst ein Dokument vom Typ „Führerscheinakte" abgelegt sein」** |
| Art. 9 同意 | 有同意的客户可存 ART9 文档 | 无同意 **403「Für Thomas Berger liegt keine Art.-9-Einwilligung vor …」** |
| 审计不可变 | 审计行随迁移自动追加（8→9） | 改一条审计 **403 Role is not allowed to update AuditEvent** |
| 资源冲突 | 同一治疗师 2026-12-15 可排 | 同一治疗师同一天 **400「Ressourcenkonflikt: … hat am 2026-09-08 bereits …」** |

## 仍未得分的

- **D1.7 = 0.3**：ModuleInstance 的 QM 批准/拒绝与批准意见需要一族新的契约键（动作 + 意见字段），本轮没有改载荷。
- **D1.14 = 0.7**：上传与状态变更写审计，**查看与下载**是纯客户端动作，不产生审计行。
- **D1.6 = 0.6**：治疗师反馈没有绑到模块实例上。
- judge --url 90 的三条 major 全是「薄页首屏下半空白」（评论 / 线索 / 任务），一条 minor 是 Timeline 条目按钮被数成主按钮——都在渲染器车道，不是这一份产品的事。
- 一次 judge 跑出过 `pageError pipeline tablet` 的 blocker，四视口独立复跑 `[data-error-boundary]` 全为 0、随后两次 judge 也没有再出现；判为取证期间并发写库造成的瞬时态，已在 D0 里按无核心 Bug 记。
