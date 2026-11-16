# Round 11 — light-web-hard-b-only-02 JARVIS N40 车辆查询与安保辅助系统（ko-KR）

- 状态：**已完成**（盲测生成 → rubric 逐条实测 → worktree 修复 → 复验四门全绿），2026-09-05
- URL：http://127.0.0.1:4320（运行根 `/tmp/jt-jarvis02`，技能分支 `justice-r11`）
- 协议：盲测（只读题目第 4 分隔块；`URL_READY` 后才读 rubric 与 inspector 参考）；评分走 Stage2 Schema 1.9

## 评分

| | D0 | D1 | Quality | **Final** |
|---|---|---|---|---|
| 初版（技能修复前的产物行为） | 1.0 | 0.985 | 0.895 | **8.82** |
| 修复后 | 1.0 | 0.985 | 0.917 | **9.04** |

Quality = 0.20·D2 0.925 + 0.15·D3 0.925 + 0.18·D4 1.0 + 0.12·D5 0.957 + 0.20·D6 0.95 + 0.15·D8 0.725。

保留的扣分（都有浏览器证据，逐条判断过「改了对其他 100 题成不成立」）：
D1.7 分类页不能直接登记 0.85；D2.2 缺青色第二强调 0.85；D2.3 改密浮层滚动途中短暂重叠 0.85
（滚到底后 elementFromPoint 全部命中按钮本身，不是遮挡）；D3.1 未在干净机实跑 0.85；
D5.5 评测口令明文 0.85；D5.6 注入串存为文本、转义渲染但未拒绝 0.85；D6.2 语音规则与
silent 已渲染文案、无头无声卡未听到音频 0.85；D8 通用表格感 0.725。

实测通过：完整车牌/后四位/동·호·姓名·分类·备注检索；后四位候选按 优先级 → VIP → 最近活动 排序；
重复车牌确认框带既有条数 (3)；多类归一 직원，编辑去掉 직원 退回 공사；保安无删除控件、API 删除 403、
改车牌 403、临时备注 200 且刷新可读；每次检索写检索历史；匿名访问被送到登录页；两个评测账号落点
与协议一致；CSV 样例（예/아니오、직원,입주민）导入 5 行即刻可查；四种视口无页面级横向溢出。

## 修复（全部在 `justice-r11`，零题目专有词）

1. `payload derive` 从未列出实体级 **`lookup`** 键（identityField/suffixLength/priority/sort/flagField/history/speech）——
   服务端、渲染器、投影一直读它，没有一份作者写过。补进 payload-help。
2. `capability-coverage` 冻结日志判据只认 action/workflow 写入者；`lookup.history` 每次检索都 create，仍被报「没人写」。
3. `verify.capabilityGap` 只读请求文本，声明了 `lookup.speech` 的产品仍把「语音播报」写进「记录而不执行」；现在对照
   final-app-definition 报 `honoured`。
4. `normalizeLookupData` 把已存单值也算候选，编辑去掉高优先级类后永远退不回；多选非空时只看集合。
5. handover 把 `access:'*'` 的角色印成「（无授权）」。
6. csv-import：是/否词表只有中英，对话框自己报错却印「예/아니오 값이 아님」；multiSelect 一格多值按单值对表。
   样例 CSV 五行全拒 → 修后 5/5。

未做（主动放弃）：分类页加登记按钮（单产品视图声明）；青色第二强调（visualSystem 只有一个 accent 槽）；
浮层重叠（实测不遮挡）。

## 本轮撞到、上游已修的

- `judge --business` 一直 blocked：`OWN_GATES` 快照缺 `visual-theme`（16:14 加门没跟上），use-no-code 93170507 已修。
- 「交付形态」那句 needs-ai：0ab39ff3 由 smoke 采运行时回执；rebase 后 47/47 proved。
- `fixtures --apply --reviewed` 拒绝多元素 multiSelect：同伴 r9 车道未提交，本轮临时套用其补丁跑审校，未带进本分支。

## 打点

| 阶段 | 耗时 |
|---|---|
| brief / delivery / derive×2 | 1s / 0s / 2s |
| scaffold | 11s |
| fixtures --apply | 1s |
| verify | 35s |
| 夹具审校（手写 24 车 + 8 历史，含一次被拒重跑） | ~3min |
| preview | 6s |
| **brief → URL_READY** | **8m43s** |
| smoke / judge --url | 99s / 63s |
| **brief → 四门首轮跑完** | **12m30s** |

`nocode budget` 报 40m54s 是含评分探针、技能修复、三次 stale 重跑的会话墙钟，不是生成耗时。
慢点只有一个：手写审校（词表是中文键，ko-KR 标识回落成「차량 No. 1」，动/호/姓名全空），
这是已知常态（`identity-counter-fallback-is-the-norm`），本轮没有再推词表加宽。

## 探针教训

- 每页有三个 `input[type=search]`（侧栏页面检索、全页记录检索、主区列检索）；第一版探针填了第一个，
  八种检索全返回 24 行全表，看起来像检索完全失效。写 `main input[type="search"]`。
- 自制确认框：`[data-confirm-dialog]` / `[data-confirm-accept]`；分类选择是 Radix combobox，`selectOption` 不可用；
  多选框 `aria-hidden` 的 input 不可点，点 `[data-qa-field="categories"] label`。
- tRPC 走 superjson：POST body `{ json: input }`，query 走 GET `?input=`；update/remove 必须带 `expectedVersion`。
