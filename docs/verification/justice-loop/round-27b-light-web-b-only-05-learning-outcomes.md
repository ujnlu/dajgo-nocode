# Round 27b — 课程描述学习成果提取仪表板（light-web-b-only-05），b-only，确定性提取

盲跑：URL 产生前没读评价标准。请求：输入课程描述（含多个科目描述），提取课程层面 3 条知识 / 3 条技能 / 3 条价值观与
责任成果，每个科目不超过 3 条且三类都覆盖，展示结果；评测账号落 `/dashboard`。没有 AI 运行时，提取用 business-rules 里的
**确定性规则**：按「科目：」行切科目、按标点抽主题短语（去句首说明动词）、按类别模板生成；改描述即删旧重提取；删课程级联。
产物 `/home/ubuntu/lhs/dajago/justice-apps/jt-outcomes/app`，URL `http://127.0.0.1:4343`（`eval.role1@example.test` / `EvalOnly!2026`，`/login`）。
全部输入入库在 `runs/light-web-b-only-05-learning-outcomes/`。

## 打点

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief / delivery | 1s / 0.5s | 42 span，35 条 server |
| 载荷 + 规则片段手写 | ~5m | 3 实体 / 6 视图 / 1 角色；规则 128 行（切段、抽主题、模板、级联） |
| derive / scaffold / fixtures | 2s / 13s / 0.2s | 零 block |
| verify ×2（product-tests 撞引用完整性 → 加 `beforeRemove`） | 48s / 29s | 生成的 CRUD 测试删父记录时子行已由钩子生出 |
| preview | 4s | |
| **brief → URL** | **3m31s** | |
| 探针 ×3 + pageSize/主题清洗两处产品调整 | ~12m | 19/19 |
| 三道门 | smoke 52s (10/10) · judge --url 25s (90 → **100** 修复 1 后) · judge --business 25s (**100/good**，无需 receipt) | |

## 按冻结 rubric 逐条打分（`runs/…/probe.mjs` 探针 19/19 + 三道门 + `outcome-extraction.test.ts` 4 条）

`Final = D1 × Quality × D0`，自评，D8 主观。**Final 0.85（8.50/10）**：D1 0.954、D2 0.95、D3 0.925、D4 0.925、D5 0.95、
D6 0.8、D8 0.815 → Quality 0.892。

- **D1**：输入区 1.0；触发是「保存」而非「提取」按钮 0.85；三类固定 1.0；课程层面 3/3/3 各 1.0；课程维度汇总 0.85（详情 +
  按课程筛选，无专门汇总卡）；材料级展示 0.85；每科目 ≤3 且三类 1.0/1.0；同一描述结果稳定 1.0（确定性）；结构化呈现 0.85；可启动 1.0。
- **D6**：相关性 0.7（主题短语来自原文，句式模板化）；教育领域分层 0.85；转换核心价值 0.85。

## 修掉的源码缺陷（带测试，`justice-r27`）

1. **字段很少的表单里长文本撑不起页面**（`entity-form.tsx`）：`<Textarea rows={4}>` 一刀切，独立表单页 /convert（课程名 + 描述）
   首屏下半 46–52% 空白，judge --url 桌面/平板各一条 major；而那段描述正是要人大段粘贴的输入（rubric D2.1「尺寸足够大」）。
   字段 ≤3 时 `rows=10` 且 `min-h-64`（ui 的 Textarea 用 `field-sizing-content`，rows 本身不起作用，实测 64px → 256px），
   字段多的表单仍 4 行，对话框不变高。judge --url 90 → 100。测试：`short-form-long-text-fills-the-page`。

其余扣分项（同页输入即出结果的「工具页」形态、模板化句式）是产品/形态层面的，不做泛化改动。

## 产品侧（不进技能）

- 规则：`splitSections`（科目行：「科目：/模块：/N.」）、`topicsOf`（2–14 字短语、去「系统介绍/帮助学生建立」等前缀）、三类模板
  各 3 句轮转主题；课程 9 条 + 每科目 3 条；`afterUpdate` 描述变化即重提取；`beforeRemove` 级联删科目与成果。
- `outcome-extraction.test.ts`：3/3/3 与每科目三类各一、两次提取形状一致且不含「系统介绍」、重提取 18→21 无残留、删课程级联、空描述被拒。

## 未修 / 天花板

- 渲染器没有「输入 → 同页出结果」的工具页形态；结果在课程详情、提取结果列表与按类别看板里看。
- 成果句式是模板，不是语义生成；评测若看重措辞质量会压 D6.1。
