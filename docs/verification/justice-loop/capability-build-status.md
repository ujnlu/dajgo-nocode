# 能力层建设状态：图2 的判断表 / 图3 的两层，逐条对现状

> 每条只有三种状态：**已做**（有代码、有测试、有标定）、**部分**、**未做**。
> 不写「进行中」——那是「未做」的另一种拼法。

## 图2：能力是否适合编译进 dajgo-nocode

| 能力 | 原判断 | 现状 |
|---|---|---|
| capability 检测 | 适合 | **部分** — `capabilityPlan` 已有（OCR/PDF/XLSX/SMTP），未扩到新能力 |
| 缺口报告和阻断 | 适合，**且应优先做** | **已做** — 五道门，见下表 |
| REST 基础 route/schema/auth | 可适合 | **已阻断，未实现** — `NOCODE_EXTERNAL_API_UNSUPPORTED`，标定 2/20 |
| i18n 声明完整性 gate | 适合 | **已做** — 标定 8/20、0 误报 |
| 动态 pricing 规则引擎 | 部分适合 | **已阻断，求值器已在** — `NOCODE_COMPUTED_AMOUNT_MISSING`，标定 7/20 |
| Provider Credential 安全边界 | 部分适合 | **已阻断** — 支付门的 `fix` 明写「凭据不许做成数据列」 |
| Klarna/DOEL adapter 框架 | 适合，但真实联调不能伪造 | **已阻断，未实现** — `NOCODE_PAYMENT_GATEWAY_UNWIRED`，标定 2/20 |
| Wizard/Funnel renderer | 技术上能做，但会改变核心定位 | **未做**（见下） |
| XITT 八步旅程 | 不建议塞进 nocode，应转 forge | **已落成阻断** — 不是实现它，是不再冒充 |
| 品牌首页 / OTA 搜索 / 支付确认 | 应由 forge 页面 authoring + browser QA | **未做** |

## 图2 的 6 步修复顺序

| | 步骤 | 现状 |
|---|---|---|
| 1 | 改 brief/derive：golden_flow 是漏斗型时不再静默生成扁平 CRUD，输出 `STRUCTURAL_VIEW_GAP` | **已做** |
| 2 | 对 REST、i18n、pricing、integration 做能力编译和 gate | **4/4 的 gate 已落；编译层只有 i18n 与 pricing（求值器复用既有）** |
| 3 | 对 XITT 自动建议或切换到 dajgo-forge | **部分** — 门的 `fix` 里写明了转 forge，但没有自动切换 |
| 4 | forge 中由 AI 做页面编排和实现 | **未做** |
| 5 | 用 forge 的 browser QA 验八步旅程 | **未做** |
| 6 | nocode 只保留后台管理面和可确定的后端 contract | **未做**（是 3–5 完成后的收敛动作） |

## 图1：AI 分工与时间控制

| | 现状 |
|---|---|
| 「不走 AI」那 8 类 | **遵守** — 本轮全部改动都是确定性代码，一次 AI 调用都没有 |
| 「走 AI」那 5 类 | **未做** — 一条都还没接上 |
| AI 调用改成一次批量补丁 | **本来就在** — `ai-repair.mjs` 一次一个 packet |
| 不再采用「失败→AI 分析→全量 verify→再失败」 | **本来就在** — 「两轮无进展即停」已实现（`ai-repair.mjs`：`limited to two AI rounds that make no progress`） |
| App 生成后保存 checkpoint | **已做** — `URL_READY` 即 checkpoint，重试不重新生成 |
| verify/smoke/judge 只重跑受影响部分 | **未做** |
| 单项提升不足 0.5 分则暂缓 / 优先影响 ≥3 case | **遵守**（作为取舍原则） |

## 图3：两层建设

**第一层（通用能力编译进 skill）**：6 条里 **1 条已做**（多语言的 gate 那一半），
Wizard/Funnel、动态价格、REST、adapter/credential、通用端到端验收 **未做**。

**第二层（针对缺口的 AI 优化）**：**整层未做**。

**预计成本**：图3 自己写的是「首次开发约 4–6 个工作日」。这个估计是对的 ——
本轮做掉的是其中的第 1 步和第 2 步的四分之一。

## 五道能力门（全部不走 AI，命令耗时增加 0）

| 门 | 标定 | 误报 | 拦的是什么 |
|---|---|---|---|
| `NOCODE_LANGUAGES_UNDECLARED` | 8/20 | 0 | 请求要多语言，产品只有单值 locale |
| `NOCODE_STRUCTURAL_VIEW_GAP` | 1/20 | 0 | 请求是漏斗，payload 全是扁平 CRUD |
| `NOCODE_COMPUTED_AMOUNT_MISSING` | 7/20 | 0 | 请求要系统算钱，一条计算列都没有 |
| `NOCODE_EXTERNAL_API_UNSUPPORTED` | 2/20 | 0 | 请求要对外 REST，只有 tRPC 单入口 |
| `NOCODE_PAYMENT_GATEWAY_UNWIRED` | 2/20 | 0 | 点名支付网关，`integrations` 里没有 |

五道共用同一条纪律，每道的 `fix` 里都写死了：**不许用一个看起来接上了的东西冒充**
（不许改 `type` 骗过漏斗门、不许给无关实体加汇总列、不许用返回 HTML 的路径充数、
不许把凭据做成可编辑的数据列）。每道都有逃生开关，把降级记成一个**决定**而不是一次疏忽。

五道都会在对应能力被建出来的那天**自动退场**：判据的第二半问的是「payload 声明了没有」，
而不是「今天做不做得到」。

## 标定过程里被判据本身挡下来的两次误报

- **漏斗**：初版按箭头链判，命中 4/20。查下去 3 条是状态机（`待处理→进行中→已交付`）、
  工序（`切割→弯曲→组装`）和模型回退链（`Gemini→Anthropic→OpenAI`）——
  这些用「实体 + 状态机 + CRUD」表达本来就是对的。加了状态词形状排除后 1/20。
- **REST**：初版写 `/REST/i`，命中 4/20。多出来的两条是 `WeeklyCa[reSt]ep` 和
  `Fi[rest]ore`——子串跨了词边界，与语料里「Excel 被 `price` 里的 `ce` 判成已覆盖」同一个坑。
  每个拉丁词加 `\b` 后 2/20。

**两次都是「不标定就会上线一个删掉整类正确产品的门」。**

## 本轮实际交付

| | 是否走 AI |
|---|---|
| `chart-view.tsx` 的 `COPY.loading`（每个 app 的 typecheck 中断） | 否 |
| `repository.ts` 的 `field.required` → `nullable`（一段从未执行过的功能） | 否 |
| runner 的 429 退避 / 失败归档 / 动态领题 / 健康探测 | 否 |
| `record_created → notify`（每条这样声明的工作流都是死的） | 否 |
| `NOCODE_LANGUAGES_UNDECLARED`（多语言，标定 8/20） | 否 |
| `NOCODE_STRUCTURAL_VIEW_GAP`（漏斗，标定 1/20） | 否 |
| `NOCODE_COMPUTED_AMOUNT_MISSING`（自动算钱，标定 7/20） | 否 |
| `NOCODE_EXTERNAL_API_UNSUPPORTED`（对外 REST，标定 2/20） | 否 |
| `NOCODE_PAYMENT_GATEWAY_UNWIRED`（支付网关，标定 2/20） | 否 |
| runner 的生成 checkpoint（`URL_READY`，重试不重新生成） | 否 |

**全部不走 AI。** 单次运行的命令耗时增加为 0 —— 五道门都挂在 `derive` 已有的
`forge/user-prompt.md` 读盘上，没有新增任何 I/O 或模型回合。

## 仍然没做的

诚实列全，不写成「进行中」：

- **Wizard/Funnel renderer 本身**。图2 的判断是「技术上能做，但会改变 dajgo-nocode 的
  核心定位和验证体系」，且 XITT 八步旅程「应转 forge」。所以这里做的是**阻断 + 指路**，
  不是实现它 —— 这符合图2 自己的判断，但它确实不是一个能跑的漏斗。
- **REST route generator、pricing 规则的跨实体编排、支付 adapter 与 credential 存储**：
  三道门只把缺口暴露出来，能力本身未建。
- **图2 的第 4/5/6 步**（forge 侧的 AI 页面编排、browser QA 验八步、nocode 收敛到后台面）——
  不在 nocode 这一侧，未动。
- **图3 的第二层（针对缺口的 AI 优化）**：整层未做。
- **`verify/smoke/judge` 只重跑受影响部分**：需要验证阶段的依赖图，风险高于收益（省的是
  时间不是分数），没有草率做。
- **通用端到端验收**：未做。
