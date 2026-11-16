# Round 18 · light-web-hard-b-plus-c-01 Laser4y 定制品商店与经营管理（pt-PT，toc）

盲测协议：URL 生成前只读 PRD 块；rubric 在 URL_READY 后切出。工作区 `wt-justice-lr01`，产物根 `/tmp/jt-laser/app`，预览 `http://127.0.0.1:4343`。

## 1. 计时

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief（tob/retail-product-catalog，zh-PT）+ delivery + prd-payload --draft | ~1s | 草稿骨架 6 实体全是占位名，改用 `--audience toc --locale pt-PT` 手写 |
| 手写 payload（5 实体/8 视图/3 动作/1 工作流/1 文档/mock 集成） | ~4 min | |
| derive 往返 ×2 | 1s ×2 | `NOCODE_STRUCTURAL_VIEW_GAP`（购物车旅程被判多步旅程，`--allow-flattened-journey` 记为决定）、`NOCODE_GRANT_NOT_EVALUABLE`（`read:"own"` 要写成 `{read:true,scope:"own"}`） |
| scaffold | 14s | |
| fixtures --apply（确定性） | 0s **失败** | Customer 三行只差名字 → `FIXTURE_PLAN_INVALID`；pt-PT 词表无值。Order/OrderItem 被 provider 判 `empty-state`（交易/个人记录不造） |
| fixtures --review --split + review.mjs + --apply --reviewed | 1s | 第一次被拒：Product 每个声明状态至少一行 |
| 钩子 + verify + preview | 30s | 第一次 verify 被自己的验收测试拦：`domainDatabase` 未导入（安装脚本把注释里的 import 误判成已导入） |
| **brief→URL_READY** | **15m56s**（23:54:12→00:10:08） | |

URL 之后再 6 轮 redomain（每轮 ≈50s）：订单详情页（EntityDetail `/pedido/:orderNo`）、顾客专属导航、去掉 `requiresChildren`（生成的行为测试会把空订单直接推到 enviado）、去掉 Order→Customer 关系（`deriveActorSubjects` 把 customer 角色推断成 Customer 主体，读授权被改写成 `record.customer == user.subjectId`，vitest 里全拒）、`defaultRole` 从顶层挪进 `roles` 包装（顶层的被静默丢弃，编译成 admin，管理员登录落在 toc 首页）、库存视图加 update 动词回到表格布局。

## 2. 盲测结果与自评（rubric 17 条 D1，等权 0.059）

| rubric | 实测 | 自评 |
|---|---|---|
| D1.1 品牌标志融入 | 顶栏「L」字母标 + 品牌名；toc 首页 hero | 0.85 |
| D1.2 服务范围与全部材料 | 「Serviços e materiais」种子只有 3 行（provider 条数固定，positional merge 不能加行）；商品覆盖 6 材料；管理员可用批量导入补齐 | 0.6 |
| D1.3 管理员加的商品顾客端可见 | 探针：admin 新建 → 顾客 Loja 6→7 | 1.0 |
| D1.4 购物车 | 「Carrinho e pedidos」新建 = 开购物车；`/pedido/:orderNo` 详情页内「Novo · Artigo do pedido」加行，数量、单价、小计、总价随行更新（钩子从产品抄价） | 0.85 |
| D1.5 结账生成订单 | 订单含行、总价、顾客姓名/电话、备注；PDF「Resumo do pedido」 | 1.0 |
| D1.6 发送到 WhatsApp | `wa.me/351916135978?text=Pedido L4Y-… - 顾客 - 行摘要 - Total` 链接列 + 「Finalizar e enviar por WhatsApp」动作（set_state + notify mock） | 0.85 |
| D1.7 管理员加商品 | 表单含名称/服务/材料/价格/库存/描述/照片 | 1.0 |
| D1.8 商品查看/编辑/删除 | 表格行「Ver/Editar/Excluir」+ 状态流转 | 1.0 |
| D1.9 顾客管理 | Customer 被 provider 判 empty-state（个人记录不造），列表空但可新建 | 0.6 |
| D1.10 订单管理 | admin「Pedidos」看到顾客订单：行数、总价、电话、状态；Confirmar/Cancelar | 1.0 |
| D1.11 库存管理 | 「Stock」表格 + `+1/−1 stock` 行命令（工作流一步 `update_record`）：探针 12 → 13 | 1.0 |
| D1.12 顾客→管理闭环 | 顾客发送后 admin 列表立即出现「Enviado por WhatsApp」 | 1.0 |
| D1.13 Google 登录 | 评测门口令登录；Google OAuth 未接（交付说明写明） | 0.3 |
| D1.14 角色分离 | 顾客看不到管理页（无权访问）；管理员的顶栏仍列出 Loja/Carrinho（nav roles 被 derive 并回） | 0.6 |
| D1.15 欧元/科英布拉/邮箱 | 价格 `24,90 €`；`support.notice` 横幅全站显示地点/邮箱/WhatsApp | 1.0 |
| D1.16 社交入口 | 横幅只有文字 `facebook.com/laser4y`，不是可点链接 | 0.6 |
| D1.17 可启动 | HANDOVER + 3 个账号 | 1.0 |

D1 ≈ 15.25/17 = **0.90**。D2 ≈ 0.85；D3 ≈ 0.925（验收测试 4 条真断言）；D4 ≈ 0.9；D5 ≈ 0.9（顾客读不到他人订单、不能确认；admin 落 /dashboard）；D6 ≈ 0.7（服务/材料对应关系只有 3 行种子 0.6，订单可处理性 1.0）；D8 ≈ 0.9。Quality ≈ 0.86；D0 = 1.0。**Final ≈ 0.77**。

内部判据：smoke 4/4（1 skip：Customer 无行）；`judge --business` **90/good**（admin 5/7 可达：两个 EntityDetail 不在导航，report-only）；`judge --url` 四视口 **95/99**（仅 toc 首页 fill 18% major）。

## 3. 泛化修复与发现

1. **顶栏簇 320px 溢出**（render-app.mjs）：`shrink-0` → `min-w-0 flex-wrap … sm:flex-nowrap`，六个视图的 compactMobile 横向溢出（327/320）归零。
2. **`NOCODE_DEFAULT_ROLE_MISPLACED`**（derive 预检，block）：顶层 `defaultRole` 配按 id 的 `roles` 映射时没有读者，默认角色静默落成第一个角色；带测试。
3. **`NOCODE_ACTION_VALUES_NOT_EXECUTED`**（derive 预检，block）：动作级 `values`（`{type:'update_record', values:{stock:'$record.stock + 1'}}`）编译通过、按钮画出、按下 200 而库存不变；只有 workflow 步骤里的 `update_record` 会写值。实测 12→12，改工作流后 12→13；带测试。
4. 未修但已定位：`deriveActorSubjects` 把「创建带关系记录且读不到目标」的角色推断为主体，商店的 customer 角色被绑到 Customer 目录实体，无退出键（记忆 actor-subject-inference-binds-shop-customer）；Order/OrderItem/Customer 在 provider 的 empty-state 政策下永不播种，评审看到的后台订单/顾客全靠流程产生。

## 4. 预存红
`nocode.test`「every surface that draws a command row…」（记忆名单）；「the create-only page submits the opening state」在主工作区 5df6eb09 已绿，工作树落后于主分支，合并后复核。
