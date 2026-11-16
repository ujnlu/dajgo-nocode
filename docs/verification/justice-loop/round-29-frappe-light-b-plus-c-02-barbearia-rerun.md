# Round 29 · frappe-light-b-plus-c-02 Barbearia Imperial（重跑，pt-BR）

- 基线：`round-8-frappe-light-b-plus-c-02-barbearia.md` **只记了门，没有最终分**（verify ok / smoke 8 过 1 跳 / judge --url 97 / judge --business 75）。所以本轮是这道题的**第一个分数**。
- 本轮：**8.65**（D0 1.0 / D1 0.906 / Quality 0.955）
- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/barbearia-r2`，worktree `wt-barbeariar2`（分支 `rerun-barbearia-r2`）

## round-8 的那条结论，这一轮的验证

round-8 这道题的全部价值是一句话：**「公开面在架构上不存在，而每一道门都是绿的」**——匿名访客访问 `/`、`/book`、`/services`、`/barbers` 全被弹到 `/sign-in`，而 verify ok、judge 97、judge --business 75。那一轮试着改了三处渲染器又回退了。

现在这条路是通的，靠的是 `evalAccess.scope: "elevated"`（round-15 落地的键）。本轮逐条实测：

| 身份 | 导航 | `/agendar` `/servicos` `/barbeiros` | `/dashboard` `/agenda-hoje` `/agendamentos` |
|---|---|---|---|
| 无会话（`cliente` 地板） | 3 条 | 打得开 | 三条都是 `Sem acesso` |
| `dono`（口令登录） | 10 条 | 打得开 | 打得开，落点 `/dashboard` |

API 一侧同一句话：无会话读 `Servico` 200（公共目录）、读 `Agendamento` 403；**无会话 `POST manusDomain.create` 建预约得 200**，回执 `AG-20260906-001 | 2026-09-15 15:00 | Confirmado`。

把管理面板真正关上还需要第二步：`navigation` 的六条管理入口写 `roles: ["dono"]`。只声明 `scope: "elevated"` 时，`/dashboard` 对匿名身份仍然画得出来（地板角色读得到 `Servico`/`Barbeiro`，Dashboard 就渲染），而请求写的是「管理面板受密码保护」。加了名单之后匿名身份连入口都看不见，深链答 `Sem acesso`。

## 结果

`verify` ok；`smoke` **ok（6 过 2 跳）**；`judge --url` **100**（mean 100、**0 finding**、0 weak、0 disqualifying、对比度 belowAA=0、200% 缩放 10 视图零横向滚动）；自写探针 **19 条零失配**。

| D0 | D1 | D2 | D3 | D4 | D5 | D6 | D8 | Quality | **Final** |
|---|---|---|---|---|---|---|---|---|---|
| 1.0 | 0.906 | 1.00 | 0.925 | 0.925 | 0.963 | 1.00 | 0.895 | 0.955 | **8.65** |

D6 是这道题唯一的领域判据，逐字命中：API 回读 `Corte R$45 / Barba R$35 / Corte+Barba R$70`。

## 扣在哪

- **D1.1 0.85**：`/servicos` 图册三张卡片带价格、时长、照片；但预约表单里的服务下拉只列名称，客户在选的那一刻看不到价格。
- **D1.3 0.85**：日期是日期控件，时间是自由输入，不是按理发师出勤时间算出来的可选时段。契约有 `queries` 可以过滤关系选择器，但没有「按另一条记录的工作时间生成时段」这种表达。
- **D1.4 0.85**：提交后的回执带编号、日期、时间与状态，但没有独立的确认页。试过声明一个 `EntityDetail /agendamento` 做确认页，`judge` 在四个视口上各判一条 `routing major`——「这一页对判官浏览的角色是关着的」：访客读不到 `Agendamento`（这是对的，不然任何人都能读别人的预约），于是这一页对谁都打不开。删掉之后 judge 从 100（带 4 条 major）变成 100（0 finding）。
- **D1.6 / D1.7 0.85**：「今天」与「本周」用的是 `Confirmado` 查询 + 按日期升序的列表和周/月日历，口径接近但不是逐字的两张表。
- **D5.4 0.85**：两个账号都能从 `/login` 登录，店主落 `/dashboard`；客户按产品自己的权限落公开预约页，而评测表给两个角色写的都是 `/dashboard`——客户角色读不到管理面板，这两件事不能同时成立。

## 记下来的两件事（没改代码）

1. **`nocode smoke` 的 update 会把实体的第一条记录改名**。这一轮它把种子里的 `Corte` 改成了 `QA-Servico-1788699401620`——而 `Corte R$45` 正是这道题唯一的领域判据要查的那一行。跑完 smoke 必须重新播种再 judge、再交付，否则 judge 和评审看到的都是被改过的目录。
2. **一个「谁都读不到、只有所有者能读」的 `EntityDetail` 会被 judge 按视口逐条判 `routing major`**。判官以地板角色浏览全部声明过的路由，一条只对某个角色开放的详情路由在它眼里就是一页打不开的页面。

## 实测证据（探针 19 条）

```
无会话读 Servico → 200（4 行，含 1 条「Fora de catálogo」）；读 Agendamento → 403
无会话建预约 → 200，AG-20260906-001 / 2026-09-15 15:00 / Confirmado
同一理发师同一天同一时刻再建 → 409「Esse barbeiro já tem um agendamento nesse dia e horário.」
缺电话 → 400 Agendamento.clienteTelefone is required
指向不存在的服务 → 400 servico: reference is unavailable
<script> 串按文本存储
cliente 推进预约状态 → 403；dono 按「Marcar como atendido」→ 200，回读 Atendido
不填取消理由就取消 → 403 Transition required field is missing: motivoCancelamento
无会话删除预约 → 403
```
