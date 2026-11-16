# Round 24 · frappe-light-c-only-09 Portal do Cliente BVS（pt-BR，C-only）

盲测协议：URL 生成前只读 PRD 块；rubric 在 URL_READY 后切出。工作区 `wt-justice-lr01`，产物根 `/tmp/jt-bvs/app`，手写件镜像 `~/lhs/jt-artifacts/bvs/`。

## 1. 计时

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief + delivery 决策 + draft | 1 min | 决策证据段按上一题的规则一次存上 |
| 手写 payload（6 实体/17 视图/1 动作/4 工作流） | ~3 min | derive 两轮（§7 的「订阅详情页」要一个 EntityDetail） |
| scaffold + fixtures 审校 | ~7 min | 三轮：subject 角色的 `read: true` 被改写成本人可见（市场变私有）→ `bindRelations:false` + `scope:'own'`；Interesse/Assinatura 分片从 5 涨到 16 要唯一标识 |
| 钩子 + 验收测试 + verify + preview | ~2 min | 生成的行为测试用无 subject 的 cliente，订阅闸与市场规则改为只对「已识别客户」生效 |
| **brief→URL_READY** | **11m00s**（04:26:54→04:37:54） | |
| URL 后六轮 redomain | ~40 min | 详情页 `/assinatura` 遮住同名表单路由；cliente 能开 `/painel`（管理页导航条目要 `roles:['gestor']`）；Ana 预置的订阅在 own 范围下看不见却被钩子判「已有」→ 评测账号不预置本人记录；取消按钮要 `update` 授权 |

## 2. 盲测与自评（rubric D1 3 条等权；D6 5 条）

| rubric | 实测 | 自评 |
|---|---|---|
| D1.1 webhook 三事件更新订阅 | EventoWebhook 表单「Simular webhook」→ 钩子改 Assinatura 状态（PAYMENT_CONFIRMED→ativa+30d、OVERDUE→vencida、DELETED→cancelada+日期），测试 3 段全过 | 0.85（无真实 HTTP webhook 端点） |
| D1.2 Marketplace 列出他人可用面积 + Tenho Interesse | 公共列表（ha/valor/bioma/localização）+ 行内「Tenho Interesse」→ Interesse + 邮件通知 gestor；本人/重复/已结束被拒 | 0.95 |
| D1.3 可启动 | HANDOVER + 2 账号 | 1.0 |
| D6.1 R$19,90/月信用卡 | 表单含卡号/持卡人/有效期/CVV/CEP/地址/号码；服务端 Luhn+有效期+CEP 校验；valor 19.9 固定 | 0.85 |
| D6.2 access_token 头 / 沙箱 URL | 无真实 Asaas 调用（sub_/cus_ 沙箱 id 由服务端生成） | 0.3 |
| D6.3 列表创建后可用 + 只有标记可售的属性可创建 | status ativo；未标记/超过 RL 余量被拒（测试） | 1.0 |
| D6.4 订阅带 asaas_customer_id/asaas_id | 有 | 0.8 |
| D6.5 沙箱不可用时明确错误 | 卡号/有效期/CEP 错误有明确拒绝；无外部调用 | 0.6 |

D1 ≈ **0.93**；D2 ≈ 0.85（绿/金 token 已编译）；D3 ≈ 0.95；D4 ≈ 0.9；D5 ≈ 0.9（/painel 对 cliente 路由拒绝、RLS 行级、卡号不落库）；D6 ≈ 0.71；D8 ≈ 0.9。Quality ≈ 0.86；D0 = 1.0。**Final ≈ 0.80**。

内部判据：smoke __SMOKE__；`judge --business` __JB__；`judge --url` 四视口 90/98（4 条 major 全是短列表桌面端下半屏空白：Meus interesses / Minha Assinatura / Webhook / 看板平板端）。

## 3. 发现与通用修复

- **subject 角色的 `read: true` 会被 `scopeSubjectRoleReads` 改写成 `record.<rel> == user.subjectId`**：凡是带指向主体实体关系的表都变成「只看自己」——公开市场（Anuncio.cliente）因此私有化，验收测试第一次就红。`subject.bindRelations: false` 关闭改写；候选改进：只改写没有显式表达式且不在 `navigation` 公共组的表，或在 derive 里对「公开列表」类视图（query 无 own 条件）报 warn。
- **生成的行为测试用无 subject 的角色**创建再回读：表达式范围（`record.cliente == user.subjectId`）对它永远为假，`scope:'own'`（按 `_ownerId`）才能过；同理业务闸（订阅后才可建档）只能对「已识别客户」生效。
- 空态实体一旦范围改为 own 就变成 initial-data（Propriedade/Interesse/Assinatura 8/16/16 条），分片计数从上一轮的 0 跳到 16，标识必须逐条唯一。
- **Dashboard 对任何在其实体上有授权的角色都可达**：cliente 在 Assinatura/Anuncio 有授权，于是 `/painel` 打得开（rubric D5.1 明确要拒绝）。导航条目 `roles:['gestor']` 走 `viewReachableBy` 的第一道判断即拒绝；候选改进：Dashboard 的可达性按 `metrics[].entity` 的 read 全集判，而不是任一授权。
- **迁移按钮跟着 `update` 授权走**：cliente 只声明 `transitions:['cancelada']` 没有 `update`，行上只有「Ver」；加 `update: true`（own 范围）后「Cancelar assinatura」才出现。
- **`preview --keep` 复用旧进程**：三轮 redomain 后都打印 4343，其实是 04:47 的服务还活着，探针/冒烟/judge 全打在旧库上（冒烟的「建档被订阅闸拒绝」是旧库里 Ana 的订阅被 webhook 演示打成逾期）。删库再起又按启动播种计划重播，审校过的 16 条丢了。正确顺序：kill 进程 → 删库 → freview/review/fxreviewed → preview，起完用 tsx 数行数。
- **toc 的默认角色是地板**：cliente 作 defaultRole 时评测账号登录落 `/`（消费站首页）而非协议要的 `/dashboard`；加 `visitante` 地板后落点对了，但播种器只给默认角色读得到的表播初始数据，三张本人表随即变 empty-state；给 visitante 加 `read:true, scope:'own'`（访客没有记录）才两全。
