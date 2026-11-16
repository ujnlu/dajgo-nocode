# Round 15 — frappe-light-b-plus-c-07 App Leripe（依赖人管理，pt-BR）

- 状态：**已完成一轮**，2026-09-06；运行根 `/home/ubuntu/lhs/dajago/runs/jt-leripe/app`（首版建在 `/tmp/jt-leripe`，
  被同伴测试清理扫掉，连同 `/tmp/jt-autolavado`、`/tmp/jt-barberq` 与三台预览服务 —— 从此运行根放在 `/tmp` 之外）
- 账号：`eval.role1@example.test`（titular，绑 `initial-titular-1`）/ `eval.dependente@leripe.example.test`（dependente，绑
  `initial-dependente-1`）/ `eval.admin@leripe.example.test`，口令 `EvalOnly!2026`；`evalAccess.idleMs = 180 min`
- 协议同前两轮：URL 产生前只读盲版需求；评分走 Stage2 Schema 1.9

## 生成打点（首版）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 00:39:51 | pack 命中 3%，走 derive |
| 手写载荷（7 实体 / 2 生命周期 / 3 角色 / 9 视图 / 3 查询） | → 00:41:32 | 1.7 min |
| derive | 5s | 警告 `NOCODE_CORE_JOURNEY_UNCOVERED`：§7 的「依赖人仪表板」是 dashboard 形状 → 用 `extend` 加 `painel-dependente` |
| scaffold / fixtures | 75s（load 高）/ 1s | |
| extend + 手写种子（6 titulares、2 dependentes、3 convites、折扣/网络/Lericoins/文档）+ 业务规则 | → 00:48:45 | 4.7 min |
| verify #1 | 165s | **blocked · verify-evidence**（见发现 1） |
| preview → **URL_READY** | **00:51:39（brief 后 11m48s）** | |
| smoke / judge --url | 126s / 59s | 4/4 · **90**（`carteirinha` 详情页四视口 `cta` major）|

重建版（同一载荷，`/home/ubuntu/lhs/dajago/runs`）：见下方四门表。

## 盲跑抓到的

1. **worktree 的 `assets/manus-web-dev/node_modules` 是指向主树的符号链接，观测身份因此不稳定。** `contentIdentity`
   跟着符号链接走进一棵同伴正在改的树；`machineChecker` 两次哈希不相等 → verify 的封印失效（`Complete current static
   evidence is unavailable`）、judge --business unscored，`verify-machine-evidence.test.mjs` 8 条红。换成真拷贝后 8/8 绿。
   这是环境问题，不是产物问题 —— 但值得记住：**观测身份哈希的根目录里不能有指向活树的符号链接**。
2. `readFields` 必须含主字段（forge `DOMAIN_PLAN_UNSUPPORTED`）—— 与理发店那道相同，`restricted` 是脱敏的正解。
3. 依赖人只授了 `transitions`、且唯一一条出边要 `requireFields`（出生日期）→ 通知探针无边可推，正确地 skip。
4. `carteirinha` 详情页对依赖人「没有一个控件读起来像主动作」（judge `cta` major ×4）：这个角色在自己的卡上只能改三个字段，
   详情页把「编辑」画成次要按钮 —— 待议：只有一个可用动作时它就是主动作。

## 产品实测（API readback，见 `api-check.out`）

仅 Nome+CPF 保存 → 卡 Ativada、`LRP-2026-0000N`、cadastro Pendente、convite Não enviado · CPF 重复允许 · 带 e-mail 保存 →
Convite «MARIANA SOUZA LIMA te convidou para o Leripe Saúde» 同事务落库 · CPF 格式错拒 · 第 6 个依赖人 409
「Você pode adicionar de 0 a 5 membros…」· 依赖人只读到自己一行、create 403、Lericoins 403、折扣表/网络可读 · 移除进隔离区（lixeira）。

## 留下的修复（`justice-autolavado` 分支继续，带测试）

| # | 改动 | 文件 | 测试 |
|---|---|---|---|
| 1 | 生成的领域测试：文本列在运行时按同实体种子行的骨架取值（先读 `industry/fixture-plan.json`，vitest 下库是 `:memory:`）；主字段与有选项的列不走 | `compile-database-provider.mjs` | `generated-tests-cover-state-moves.test.mjs`（+1） |
| 2 | 推边角色：边点名了几个角色时，读得到整张表的先上（行级授权的角色在探针里没有 subjectId） | 同上 | 同上（+1） |
| 3 | smoke 种子形状加 `skeleton`（等长、非数字字符同位、数字随机、公共前缀保留），CPF / 带括号的电话都认 | `lib/seed-shapes.mjs` | `seed-shapes.test.mjs`（+1） |
| 4 | worktree 的 `assets/manus-web-dev/node_modules` 不再是指向主树的符号链接（观测身份不稳的根因） | 环境 | `verify-machine-evidence.test.mjs` 8/8 |

### 没修、记在这里的

* 3 条 needs-ai 全是「会话 180 分钟过期」（capability 族，要运行时回执）。`evalAccess.idleMs` 已编译进 `eval-session.ts`
  （`ResolveOptions.now` 可注入时钟），一条生成的 `session.idle.test.ts` + `nocode evidence` 绑定就能证；没做。
* 隔离区（lixeira）只有 admin 能看（没有声明 `systemResource: "trash"` 的视图给 titular）；移除本身走的是软删除。
* 依赖人的「蓝色」卡、「Vincular ao meu perfil」下方的小字提示：rubric 字面 UI 条目，没为它们改渲染器。

## 四门（重建版，`http://127.0.0.1:4311`，修复后）

| 门 | 首版（00:51） | 重建 + 修复后（02:30–02:50） |
|---|---|---|
| verify | blocked · verify-evidence（符号链接） | **ok**（product-tests 6/6，needs-ai 8 → 3） |
| smoke | 4/4 + titular create 被 CPF 规则拒 | **5/5**（CPF 按种子骨架取值后通过） |
| judge --business | unscored | 65 / disqualified（只剩 3 条会话过期 needs-ai） |
| judge --url | 90（carteirinha `cta` ×4） | **100 / mean 100** |

## 按冻结 rubric 自评（D1 20 条等权；证据 = API readback / smoke / judge --url）

1.1 表单字段 1.0 · 1.2 仅 Nome+CPF 保存且 Pendente 1.0 · 1.3 CPF 重复 1.0 · 1.4 邀请文案「NOME te convidou…」+ 注册按钮 0.85（Convite 落库，非真邮件）·
1.5 无邮箱自动生成卡 0.85 · 1.6 复选框下小字 0.3 · 1.7 计数器实时 0.85（Dashboard 计数 + `dependentesAtivos` rollup）· 1.8 底部说明文本 0.3 ·
1.9 卡在 Nome+CPF 后激活 1.0 · 1.10 持有者可看绑定依赖人的卡 0.85 · 1.11 移除进隔离区 0.85（软删除进 lixeira，只有 admin 看）·
1.12 依赖人卡（蓝、注册号、持有者）0.6 · 1.13 折扣表 1.0 · 1.14 认证网络 1.0 · 1.15 无邀请权限 1.0 · 1.16 无 Lericoins 1.0 · 1.17 视图不切换 0.85 ·
1.18 180 分钟过期消息 0.6（`idleMs` 已编译，文案由外壳给）· 1.19 隐私政策页 1.0 · 1.20 可启动 1.0 → **D1 ≈ 0.84**。
D2 0.90 · D3 0.85 · D4 0.95 · D5 0.90（过期后端强制 ✓、依赖人邀请/Lericoins 403 ✓、CPF 格式 ✓）· D6 0.75 · D8 0.95 → Quality ≈ 0.88；D0 0.95。
**Final ≈ 0.84 × 0.88 × 0.95 ≈ 0.70**（自评）。
