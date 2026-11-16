# Round 28 · complex-saas-22 KantarERP（自评 ≈0.62；4 处模板/工具修复）

> **结论**：产品跑通（verify ok、smoke 8/10 两条合理 skip、judge --url **100**/20 页四视口、judge --business **100 good** 30/30 proved），三种评测账号都落 /dashboard 且按主体行级隔离。按冻结标准自评 **≈0.62**：D1 14 条里 5 条是原系统的实现细节（着陆页三按钮、localStorage `kantar-erp-auth`、角色大写存储、`active_token_jti`、`rodovans_firma_id`），nocode 结构上给不出，其余 9 条全中。本轮真正的产出是 4 处会反复咬人的模板缺陷修复，都有测试。

## 时间线（T0 = brief）

| 环节 | 时刻 | 结果 |
|---|---|---|
| brief → delivery 冻结 → 载荷 → derive | T0+3m04s | derive 首次拒绝：9 个状态字段缺 `category`、`/api/v1/auth/login` 触发 NOCODE_EXTERNAL_API_UNSUPPORTED（`--allow-trpc-only-api` 放行并写进交付说明） |
| derive2 → scaffold → fixtures --review --split | T0+5m12s | 13 实体（含后加的系统公告） |
| 种子回填 → --apply --reviewed → verify | T0+10m17s | 第一版 URL；两次种子返工（自动编号不能删、日期溢出） |
| URL_READY（最终版） | T0+49m | 中间 6 次 redomain 全是修工具/模板：evalAccess 形状、requireFields 关系字段死路、总览可达、账号行编辑登出 |
| smoke / judge --url / judge --business / handover | 78s / 109s / 10s / 0s | ok 8/10 / 100 / 100 good / 3 账号 3 披露 |

纯管线时间（不含我改工具）：brief 1s、derive 1s、scaffold 8s、fixtures 1s、verify 20–26s、preview 3s、smoke 78s、judge 109s ≈ 4 分钟；URL 首次可用 T0+10m17s。

## 探针实证（三角色）

- 管理员：创建运单只填客户/物料/承运商/数量/日期，单价按价格列表自动取 Marmara 协议价 398 → 金额 9,950；发出 → 已发出；发票税额/合计由规则算出；往来账户 rollup 运单数 5 / 已开票 41,916.45 / 已收款 34,520.73；用户与权限列表只有员工（Rödovans 公司在独立页）。
- 外部客户（Marmara İnşaat）：落 /dashboard，只见本公司的 5 张运单、3 张发票、1 个账户，客户门户为本公司详情；/employees 无权访问。
- Rödovans 用户：落 /dashboard，只见本公司 1 张结算单与「我的 Rödovans 账户」；/rodovans-firms 无权访问。

## 按标准自评（不含 D7）

- D1 ≈ 0.73（10.2/14）：中的 9 条 —— 往来账户可选 Rödovans 类型、用户列表不含 Rödovans 用户、独立 Rödovans 管理页、角色下拉、未登录重定向、按角色落点、登出、cariler 内管理 Rödovans 公司、黄金流程可达。部分/缺：着陆页三登录按钮（0.2，只有一个登录页）、localStorage 指定键（0）、角色大写（0.2，存的是角色 id 小写）、用户字段完整（0.7，缺 rodovans_firma_id）、active_token_jti（0.4，有服务端票据与凭证变更撤销，无该字段）。
- Quality ≈ 0.85：D2 0.73（着陆页设计 0.2）、D3 0.95、D4 0.92、D5 0.86（JWT/JTI 0.5）、D6 0.88、D8 0.75。
- Final ≈ 0.73 × 0.85 × 1 ≈ **0.62**。天花板：那 5 条是对原 FastAPI+React 实现的逐字复刻要求，nocode 没有着陆页形态与自定义鉴权存储；不为它们改渲染器（见 [[justice-rubric-is-literal-ui-tweaks]]）。

## 模板 / 工具修复（全部进测试）

1. **改账号行把管理员登出**（`repository.ts` `revokeChangedAccountSessions`）：原来账号主体表的任何写都撤销该行全部票据；smoke 改第一行（管理员自己）的姓名后保存成功、页面自身 list 读回 401。现只在凭证列变化时撤销（`accountSensitiveFields`：roleField / activeWhen / tenantField / stateField / email-phone 登录标识 / 口令 / active 布尔），姓名、部门不算。钉点测试改为要求两个写路径都传「改前的行」。
2. **按名字绑定的评测账号改名后永远登不进**（`router.ts` `rememberedEvaluationActor` + `manus_eval_subjects` 表）：首次解析成功记下行 id，名字对不上时按行 id 走同一个解析器再试（角色/活跃/租户照样复核）。
3. **`requireFields` 里的关系字段没有任何入口**（`open-shell.mjs` `TRANSITION_COLLECTABLE_TYPES`）：创建表单把 `collectedByTransition` 字段收走，而补填框拒绝关系/文件类型，运单永远出不了草稿。现在只有补填框收得了的类型才标记，关系字段留在表单上、边上照旧检查。
4. **`evalAccess` 形状错误被静默丢掉**（`derive-precheck.mjs` `NOCODE_EVAL_ACCESS_SHAPE`）：写成 `{accounts:[{id,password}]}` 时编译器逐键重建丢光，编出随机口令的默认账号，三个评测账号全 401 而 verify/smoke/judge 全绿（走 persona 头）。现在 derive 直接拦并给出正确形状。

另两条产品层结论：Dashboard 的可达性按视图 `entity` 判，三种角色没有共同可读实体时要给一个全角色可读的实体（本例加了「系统公告」）；`integrations` 的 `kind: "sms"` 与 view 级 `roles` 均可用但帮助文本没写（上一轮）。

## 测试

- forge：`node --test new-sKills/tests/*.test.mjs` 1369/1369（新增 evaluation-subject-remembered、account-edit-revokes-only-credential-columns；transition-owned-fields-projection +1 条）。
- nocode：`build.mjs --allow-dirty-forge --allow-unverified-behaviour` 全绿（新增 eval-access-shape-precheck 3 条）。
