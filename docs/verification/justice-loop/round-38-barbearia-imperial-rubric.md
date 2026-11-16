# Round 38 · frappe-light-b-plus-c-02 · Barbearia Imperial — 8.6 / 10（补 round-8 缺的 rubric 评分）

`round-8` 那一份是缺陷复盘（「四道门全绿而公开预约面在架构上不存在」），只记了门的结果，没有按 rubric 逐条打分 —— 101 道里唯一一道没有分数的。这一轮按 round-8 自己写下的正解重跑，逐条评分。
运行根 `/home/ubuntu/lhs/jt-runs/barbearia`，产物在 `runs/j38-barbearia/`。

## 按 round-8 的正解建载荷（一行技能代码都没改）

round-8 停手回退后写下的两条，这次直接用：

1. **`audience: 'toc'`** —— `domain-plan.mjs` 的 `hasPublicReader` 第一行就是 `if (audience !== 'toc') return false`；`tob` + visitor 角色推出来仍是 `scope: "all"`，公开半边整个消失。
2. **公开面 `create: true` 且不给 `read`** —— 给了 read 等于公开每个提交者的姓名与电话。

3 个实体（Servico / Barbeiro / Agendamento）、7 个视图、两个角色（visitor 默认、owner）。`visualSystem` 写死深色 + 金色（canvas `#0f0d0a`、accent `#c9a227`、Playfair Display 标题）。

## 浏览器取证（手机 390×844 匿名 + 桌面店主）

| 路由 | 匿名访客 | 取证 |
|---|---|---|
| `/` → `/dashboard` | 预约表单，无需登录 | 6 个控件：姓名、电话、服务、理发师、日期、备注 + 时段下拉 |
| `/services` | 3 档真价 | Corte R$45 / Barba R$35 / Corte+Barba R$70 |
| `/barbers` | 3 位理发师 | 姓名、专长、照片、班次 |
| `/appointments` | **Sem acesso** | 边界守住：陌生人不能读别人的预约 |
| 提交 | 200 create + Incluído | 匿名可写 |

店主（`eval.role2`）登录落 `/dashboard`，导航多出 Agenda do dia / Calendário / Histórico；今日 4 条、「Marcar como atendido」200。主题实测 `rgb(15,13,10)` + `#c9a227`，手机端无横向溢出。

**失败路径实测**（`fail-probe.log`）：必填未填 →「Campos a revisar antes de salvar: 3」且留在表单；同一理发师同日同时段 → **400**、无成功 toast；注入文本被存下但 React 转义不执行；终态锁拒绝改期。

## 这次真正修到的一条：关系查找要认两个键

第一轮的时段冲突规则**没有拦住**（200 + Incluído）：种子把 `barbeiro` 存成名字（`primaryField`），表单存成行 id，规则用 `text(a) === text(b)` 比较，两边永远不等。5 条 vitest 全绿——因为测试两边都用 id，盲点正好落在种子那一侧。
修法是把两个引用都解析成同一行再比 id（`sameBarber`），并补一条**用名字引用**的测试。这条坑记忆里已有（`business-rules-relation-lookup-needs-both-keys`），仍然中了一次。

## 四道门

verify ok（28 proved / 2 needs-ai）· smoke ok 8/10（2 跳过：create 就是表单本身、通知回环）· judge --url **100**（7 页 × 4 视口零发现，对比度 AA 全过）· judge --business 75 disqualified · product-tests 5/5。

## 评分（8 条 D1 等权 0.125）

D0 = 1.0。
D1 = 7.0/8 = **0.875**：1.0 ×5（理发师选择、日期时间选择、管理面板密码保护、当天列表、黄金流程）；0.85 ×2（选服务时价格不同屏显示；「本周」靠日历周视图 + 历史列表筛选，没有专属视图）；**0.3 ×1（确认摘要页）**。
D2 1.0 · D3 0.925 · D4 1.0 · D5 0.98 · D6 1.0 · D8 0.95 → Quality **0.979**。
**Final = 0.875 × 0.979 = 0.857 → 8.6/10。**

## 天花板：确认摘要页

D1.4 要「确认后屏幕显示含服务、理发师、日期、时间和价格的摘要」。渲染器的 `EntityForm` 提交后回到空表单 + toast；要跳到摘要页就得让访客读 `Agendamento`，而那等于公开所有提交者的姓名和电话。行级范围（`read: 'own'`）也不成立——匿名提交没有身份可归属。
这是 B+C 形态的结构缺口，不是这一道题的实现疏忽：**可提交、不可读** 与 **提交后看摘要** 在当前的授权模型里互斥。要补，得让契约能声明「提交者在本次会话内可读自己刚建的那一条」。
