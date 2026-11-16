# Round 17 — BOLAO 彩票结果录入系统（light-web-b-only-02）

盲跑：URL 产生前没读评价标准。产物 `/tmp/jt-bolao/app`，URL `http://127.0.0.1:4331`
（`eval.role1@example.test` / `EvalOnly!2026`），交付说明 `HANDOVER.md`。分支 `justice-r17-bolao`。
产品语言 pt-BR（请求自己的词汇全是葡语：Empresa / Concurso / Resultado / Aposta / Incluir）。

## 打点（主干 nocode `de86ee13`，机器上另有 3–4 个同伴会话）

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief | 1s | pack `tob/project-management` 11% → derive 路径；`--draft` 骨架无用（四实体全是「结果」关系） |
| delivery + 载荷手写 | ~2m | 4 实体、1 命令 + workflow、1 query、`validation.pattern` |
| derive ×2 / scaffold | 1s+2s / 40s | 第一次报 validation 只有 condition（数量规则是跨表的，留给 business-rules） |
| fixtures + 手写种子 | ~2m | 公司配置 15/10、Concurso 编号、15 个十位数、投注 10 个；第一次被「两条公司只差名字」拒 |
| 手写 `business-rules.ts` | ~3m | 数量恰好等于配置、无 Concurso 拒、PROCESSA_PONTOS_APOSTA 计分 |
| verify / preview | 75s / 6s | |
| **brief → URL** | **11m10s** | 其中 ~2 分钟是同时在改 skill；命令本身 ~2.5 分钟 |
| smoke / judge --business / judge --url | 65s / 12s / 37s | 5 流程 2 红（都是 400 校验拒绝 QA 的假值：`Dezenas inválidas: QA-Resultado-…`）· 75 disqualified（8 条 needs-ai）· 100 |
| evidence（vitest 3 条：数量反例+成功、无 Concurso、计分阈值） | 3s | needs-ai 8 → 4，剩 4 条全是布局散文 |

## 按冻结 rubric 逐条打分（探针 `/tmp/jt-bolao/probe.mjs`，`probe/results.json`）

D1 是 22 条等权（各 0.045），其中约一半是原图那一页的形态：黄色高亮区、两行布局、数字逐个点选并即时
反馈、切换 Concurso 清空、未选时控件禁用、dezenas-brinde 的生成时机。共享渲染器给不了这些，也不为它改。

| 条目 | 分 | 证据 |
|---|---|---|
| 1.1 显示公司配置 | 0.6 | Concursos 页两列 `Num. Dezenas para Resultado / Premiacao`；录入表单本身不显示、无黄色区 |
| 1.2 00 有效 · 1.3 允许重复 | 1.0 · 1.0 | `05 12 00 33 47 12 … 00 …` 收下并读回 |
| 1.4 上限由配置决定 | 0.6 | 服务端按配置拒绝不等的数量；输入端不封顶 |
| 1.5 初始为空 · 1.9 保存后清空 | 1.0 · 1.0 | 探针两次打开表单 `dezenas` 皆为空 |
| 1.6 切换 Concurso 清空 | 0 | 文本框不随 Concurso 变化 |
| 1.7 数量校验 | 1.0 | 14 个 → 「Informe exatamente 15 dezenas … Foram informadas 14.」；15 个 → 成功 |
| 1.8 持久化 · 1.10 网格刷新 | 1.0 · 1.0 | 刷新后 5 行，含新记录 |
| 1.11 toast | 1.0 | 「Incluído」在 0.7s 内出现（修复 3 之前为 0） |
| 1.12 · 1.13 两行布局 | 0.3 · 0.3 | 列表页 + 弹窗表单，不是原图布局 |
| 1.14 无 Milhar Brinde | 1.0 | 全站无该文案 |
| 1.15 未选禁用 · 1.16 选后启用 | 0.3 · 0.6 | 必填而非禁用；未选提交被拒 |
| 1.17 自定义确认框 | 1.0 | `[data-confirm-accept]` 产品自己的对话框：「Mover … para "Processado"? Não há caminho de volta.」（修复 2 之前为 0） |
| 1.18 计分阈值用配置 | 1.0 | vitest：阈值 3，命中 3 → Premiada，命中 0 → Processada；探针里 Carlos 1 分 Processada |
| 1.19 进度指示 | 0.3 | 处理 ~100ms，无可见进行中态 |
| 1.20 dezenas-brinde 时机 | 0.6 | 不适用，产品无该概念 |
| 1.21 Concurso 选择器 · 1.22 可启动 | 1.0 · 1.0 | |
| **D1** | **0.755** | |
| D2 | 黄色区 0.3 · 两行对齐 0.6 · 按钮清晰 0.85 · 禁用态 0.3 · 确认框样式 1.0 · 进度 0.3 · toast 自动消失 1.0 · 即时反馈 0.6 · 视觉完成度 1.0 · 响应式 1.0（390px 零溢出） | 0.695 |
| D3 | 交付说明 1.0 · 真实断言 1.0（vitest 3 条含反例） | 1.0 |
| D4 | 一致 1.0 · 稳定 1.0 · 失败路径 0.85 | 0.95 |
| D5 | 1.0 · 0.85 · 1.0 | 0.95 |
| D6 | 上限遵循配置 1.0 · 阈值 1.0 · brinde 时机 0.6 · 移除 brinde 1.0 | 0.90 |
| D8 | 0.75 · 0.85 · 0.75 · 0.5×4 · 1.0 · 0.75 · 0.75 | 0.76 |

Quality ≈ 0.868，D0 = 1.0（控制台只有校验拒绝的 400，不是缺陷）→ **Final ≈ 0.66**。修 skill 之前
（无确认框、无 toast、未处理行带处理时间）约 0.54。这道题的天花板就在 0.6–0.7：见「不做的」。

## 修进 skill 的（全部带测试，`justice-r17-bolao`）

1. **播种器从定义读 `sideEffects`**（`fixtures.mjs`）：上一轮的 `stampedFieldStates` 读的是 contract.ts 投影，
   投影不带 sideEffects，表恒空——BOLAO 的「Processado em」照旧落在每一行未处理记录上。改从
   `final-app-definition.json` 取；测试补了取数钉点。
2. **不可逆命令与迁移按钮同一句确认**（`action-utils.ts` `confirmIrreversibleCommand`）：读命令的 `stateEffects`
   对状态机判单向门，接进 list / adapters / detail / dialog 四处。
3. **新增成功弹「已新增」**（`command-outcome.ts` `reportCreated`，14 语）：接进 9 个 `await create(` 入口；
   编辑早有「已保存」+撤销，新增此前一个字都不说。
4. **种子按 `validation.pattern` 采样**（`scripts/lib/pattern-sample.mjs` + `fixtures.mjs`）：投影契约不带 pattern，
   先从定义带过来；文本列（含主字段）先按格式采样，采不出再走老路。此前一个有格式的列被写成「To be provided」，
   产品自己的行为测试拿它建记录 → `formato incorreto`，product-tests 门红、verify blocked——合并前的主干
   复检抓到的。采样器只认常见语法（锚点、\d\w\s、字符类、分组、量词、交替），看不懂的返回 undefined，
   采完用真 RegExp 复验。

## 不做的

* 数字逐个点选与即时反馈、黄色高亮区、两行布局、切换 Concurso 清空、未选禁用、进度指示：原图那一页的形态，
  一个共享渲染器为它改就是 [[justice-rubric-is-literal-ui-tweaks]]。
* smoke 的两条红是校验规则拒绝 QA 的假值（`Dezenas inválidas: QA-Resultado-…`），400 带业务文案；
  不为过 smoke 放松规则。
* judge --business 剩 4 条 needs-ai 全是布局散文与合并的章节标题，判据无契约键可映射。
