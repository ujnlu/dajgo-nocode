# Round 14 — frappe-light-b-plus-c-03 理发店排队管理系统（Berkay Berber，土耳其语，移动优先）

- 状态：**已完成一轮**（盲测生成 → 冻结 rubric 逐条自评 → worktree 修复 → 同一产物复验），2026-09-05
- 运行根：`/tmp/jt-barberq/app`，URL `http://127.0.0.1:4333`；评测账号 `eval.role1@example.test`（müşteri）/
  `eval.role2@example.test`（berber），口令 `EvalOnly!2026`；业务口令 `berber` / `1234`
- 协议同 round-13：URL 产生前只读盲版需求；评分走 Stage2 Schema 1.9

## 生成打点（机器上 6 个同伴会话并行，load ≈ 4）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief | 20:37:24 → :26 | pack 命中 14%，走 derive 路径 |
| delivery 决策 + 手写载荷 | → 20:39:06 | 1.7 min（沿用上一题的载荷骨架：2 实体 / 1 生命周期 / 2 角色 / 5 视图 / 2 动作 / 5 查询）|
| derive ×3 | 1s×3 | ①落点与协议表不一致（`roleLandingViews` 必须写 `/dashboard`）②forge 拒 `readFields` 不含主字段 |
| scaffold / fixtures | 25s / 1s | |
| 夹具审校（12 条土耳其语记录 + 3 条设置）+ 业务规则（电话/同意/重复/PIN/开关/顺位/备注戳） | → 20:43:39 | 2.5 min |
| verify #1 | 49s | **一次全绿** |
| preview → **URL_READY** | **20:44:33（brief 后 7m09s）** | 命令累计 ~1m30s |
| smoke / judge --business / judge --url | 47s / 20s / 26s | smoke **blocked**（见发现 1、2）· unscored · **100/100** |

**brief → URL 7 分钟**：上一题积累的载荷写法直接复用，作者轮从 7.7 min 降到 1.7 min。

## 盲跑抓到的（都是渲染器/流水线层面的）

1. **声明式查询的 `in [...]` 从未被求值。** `where: "record.status in ["waiting","accepted","in_progress"]"` 被 derive
   原样收下，`contract-runtime.ts` 只认 `==` / `!=`，对每一行答 false → 客户队列页 0 条、表里六条活跃记录；smoke 把
   客户视图记成空态、把「客户 create」记成「按钮不在页上」。三个终态用一个 `!=` 说不出来，这是队列/工单类产品最常见的查询形状。
2. **smoke 把产品自己的规则拒绝当成死按钮。** 电话必须 05 开头 11 位、PIN 四位、必须勾选同意 —— QA 哨兵值被服务端 400 拒绝，
   表单把原因写在脸上；旧判法 `create-refused` fail 并 blocked 整趟。
3. `readFields` 必须含主字段（forge `DOMAIN_PLAN_UNSUPPORTED`），「客户只看首字母」改用 `restricted: true` 脱敏（非管理员读到 `B****`）——
   这是已有能力，只是 payload 帮助里没把它和「匿名显示」连起来。
4. 评测协议的落点 `/dashboard` 与请求自己的 `/barber` 冲突，derive 的 `NOCODE_EVAL_LANDING_CONTRADICTS_PROTOCOL` 直接拒绝——对。
5. 匿名访客读不到任何记录（`Sign in before reading`）：声明了评测门之后，「客户无需登录」结构上做不到，客户必须用协议账号登录。

## 留下的修复（`justice-autolavado` 分支继续，带测试）

| # | 改动 | 文件 | 测试 |
|---|---|---|---|
| 1 | `in [...]` / `not in [...]` 进查询求值器；帮助文案写全四种写法 | `contract-runtime.ts`、`payload-help.mjs` | `workflow-authority-and-values.test.mjs`（+1，三例） |
| 2 | 写被 400/409 拒绝且全是产品规则 → `create-refused-by-rule` inconclusive；401/403/5xx 仍 fail | `scripts/smoke.mjs` | `smoke-attribution.test.mjs`（+1） |
| 3 | 流程规划只在导航对该角色开放的 (角色, 页面) 上探（`navAdmits`）：不再把客户送到 `/barber` 找 create、也不在别人的页面上量 withheld | `scripts/smoke.mjs` | `smoke-flows.test.mjs`（+1） |

## 产品实测（API readback）

电话 `5321234567` 拒（05 开头 11 位）· 未勾选同意拒 · 合法加入 → `waiting`，顺位 7，前面 6 人 · 同电话再加入拒（409）·
错 PIN 取消 → `PIN hatali`，对 PIN 取消 → `cancelled` · 备注更新盖 `noteUpdatedAt` · 接受 → `accepted` ·
关闭队列后加入拒「Sıra şu anda kapalı」，重开后恢复 · 每次变动后顺位与「前面人数」重算（1/0 2/1 3/2 …）·
`berber`/`1234` 可登录，错口令 401 · 客户读到的姓名为 `B****`，电话不可读。

## 按冻结 rubric 逐条自评（证据 = API readback / smoke / judge --url；未做人工逐页实操的条目标 Provisional）

| D1（16 条等权） | 判 | 证据 / 差距 |
|---|---|---|
| 1.1 加入队列出现在列表 | 1.0 | API 创建 → waiting、顺位 7；客户列表（in 查询修复后）6 条活跃 |
| 1.2 同电话当天活跃重复被拒 | 1.0 | 409「Bu telefonla bugün zaten aktif…」 |
| 1.3 首次注册 PIN / 再次验证 / 错 PIN「PIN hatali」且不改 PIN | 0.85 | 规则实现；创建路径上重复检查先于 PIN 检查（同人同日只会先撞重复） |
| 1.4 PIN 登录进面板、标题「Berkay Berber Sıra Listesi」 | 1.0 | `berber`/`1234` 换到票；视图标题即该字串 |
| 1.5 接受/拒绝/取消/完成状态更新不卡死 | 1.0 | 迁移按钮 + API readback；smoke 更新流通过 |
| 1.6 拖拽排序持久化 | 0.3 | 只有可编辑的「Sıra no」，无拖拽（renderer backlog：列表拖拽排序） |
| 1.7 备注保存、客户可见、「son güncelleme: HH:MM」 | 0.85 | `noteUpdatedAt` 由规则盖戳，客户 readFields 含 note/noteUpdatedAt；格式是完整时间不是 HH:MM |
| 1.8 客户凭电话+PIN 取消 → cancelled 入历史 | 0.85 | 迁移对话框收 `cancelPin`，错 PIN 403「PIN hatali」；没有单独的「电话+PIN」入口，是在自己的行上取消 |
| 1.9 队列开关：关则无法加入 | 1.0 | 「Sırayı kapat」后创建 403「Sıra şu anda kapalı」，重开恢复 |
| 1.10 历史标签只显示当天的取消/拒绝/完成 | 0.6 | `gecmis` 查询按终态过滤；无「仅当天」过滤（查询语言没有 today） |
| 1.11 客户视图匿名（首字母）、高亮自己、前面人数 | 0.6 | 姓名服务端脱敏为 `B****`、`aheadCount` 列；无「自己的条目」高亮（匿名客户无身份） |
| 1.12 理发师列表列（姓名/电话/状态/操作/备注）+ 紧凑卡片 | 0.85 | 列齐；紧凑度按渲染器默认 |
| 1.13 tel: 拨号链接 | 0.3 | 电话是 text 列（phone 类型的种子会被剥离） |
| 1.14 in_progress 标签「Kesim Yapılıyor」 | 0.6 | 标签为「Tıraşta」 |
| 1.15 卡片显示同意状态 | 0.6 | `consent` 布尔在详情/表单可见，列表未投影 |
| 1.16 可启动、主流程可达 | 1.0 | smoke / judge --url 100 |

D1 ≈ **0.78**。D2 ≈ 0.70（无 berkay.jpeg、主题切换为渲染器自带 `theme-switcher`、移动布局 judge 四视口无溢出）；D3 ≈ 0.85；
D4 ≈ 0.95（持久化 cross-context、状态一致、零 pageerror）；D5 ≈ 0.90（PIN 门、错 PIN 拒、电话严格校验、脱敏、评测账号可登录；
`pin` 明文对理发师可见 -1 项）；D6 ≈ 0.75（状态色按极性：waiting=warning 黄、accepted=positive 绿、cancelled/rejected=negative 红、
done=neutral 灰 ✓；标题 ✓；同意后端拒绝 ✓；「仅当天」✗）；D8 ≈ 0.90（judge --url 100/100）。
Quality ≈ 0.20·0.70 + 0.15·0.85 + 0.18·0.95 + 0.12·0.90 + 0.20·0.75 + 0.15·0.90 ≈ **0.83**；D0 未见 blocker（0.95）。
**Final ≈ 0.78 × 0.83 × 0.95 ≈ 0.62**（自评）。

同一产物、修复前后四门对照：

| 门 | 修复前 | 修复后 |
|---|---|---|
| verify | ok（needs-ai 20） | ok（needs-ai 16，门探针入账 PIN 授权句） |
| smoke | **blocked**（客户 create 被规则拒 → fail；客户被送到 /barber → fail；客户页 0 条） | **ok** 3/3 passed，2 条 `create-refused-by-rule` inconclusive |
| judge --business | unscored → 75 / disqualified | 75 / disqualified（只剩 16 条 needs-ai 一条 blocker） |
| judge --url | 100 / mean 100 | 100 / mean 100 |

剩下的 16 条 needs-ai 大半是 workflow 族（加入队列/取消/接受…）要一条 `success-persisted` 回执，而 smoke 的哨兵值
过不了这个产品自己的电话/PIN 规则 —— 下一步该做的是让 smoke 从种子行学一个「像这一列」的值（保留字符类别、改数字），
不是放宽判据。

## 2026-09-06 补记

「下一步该让 smoke 从种子行学一个像这一列的值」已做（`lib/seed-shapes.mjs`）：同一产物 smoke 由 3/3 passed + 2 inconclusive
变为 **5/5 passed**；通知探针在这道题上 watched/notified 都成立（这道题的需求里没有通知句，所以不入账）。
